import "server-only";
import { createClient, getAuth } from "@/lib/supabase/server";

// Podbul Public API — https://docs.podbul.com
const BASE_URL = "https://publicapi.podbul.com/api/v1";

type ApiResult<T> = { success: boolean; data: T | null; message: string | null; error: string | null };

export type PodbulShipment = {
  shipmentDate: string | null;
  trackingNumber: string | null;
  carrierCode: string | null;
  serviceCode: string | null;
  trackingUrl: string | null;
};

export type PodbulExpenseItem = {
  sku: string | null;
  productCost: number;
  printingAreaCost: number;
  quantity: number;
  color: string | null;
  size: string | null;
  garmentName: string | null;
  brand: string | null;
  printArea: string | null;
  mockupImageUrl: string | null;
  options: { name: string | null; value: string | null }[] | null;
};

export type PodbulOrder = {
  id: string;
  podbulOrderId: string | null;
  orderIdFromMarketPlace: string | null;
  orderStatus: string | null;
  marketPlace: string | null;
  storeName: string | null;
  orderCreatedDate: string | null;
  totalPaid: number;
  isFinilized: boolean;
  expense: {
    totalProductCost: number;
    totalShipmentCost: number;
    totalProductAndShipmentCost: number;
    expenseItems: PodbulExpenseItem[] | null;
  } | null;
  orderShipments: PodbulShipment[] | null;
};

export type PodbulOrderPage = {
  items: PodbulOrder[] | null;
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
};

export class PodbulError extends Error {
  constructor(
    message: string,
    public kind: "not_connected" | "auth" | "api" | "network",
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const { token, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(BASE_URL + path, {
      ...rest,
      headers: {
        Accept: "application/json",
        ...(rest.body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new PodbulError("Podbul'a ulaşılamadı. Biraz sonra tekrar dene.", "network");
  }

  let body: ApiResult<T> | null = null;
  try {
    body = (await res.json()) as ApiResult<T>;
  } catch {
    body = null;
  }

  if (res.status === 401 || res.status === 403) {
    throw new PodbulError("Podbul anahtarı geçersiz ya da yetkisiz.", "auth");
  }
  if (!res.ok || !body || !body.success || body.data == null) {
    const msg = body?.error || body?.message || `Podbul hata verdi (${res.status}).`;
    throw new PodbulError(msg, "api");
  }
  return body.data;
}

/** Verilen anahtarla Podbul'a giriş yapmayı dener; başarılıysa token döner. */
export async function podbulLogin(apiKey: string, apiSecret: string) {
  return call<{ accessToken: string; expiresAtUtc: string }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ apiKey, apiSecret }),
  });
}

// Aynı sunucu örneği içinde token'ı kısa süre hatırla (kullanıcı başına)
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

async function currentUid(): Promise<string> {
  const uid = (await getAuth())?.id;
  if (!uid) throw new PodbulError("Giriş yapılmamış.", "auth");
  return uid;
}

async function getToken(): Promise<string> {
  const supabase = await createClient();
  const uid = await currentUid();

  const cached = tokenCache.get(uid);
  if (cached && cached.expiresAt - Date.now() > 60_000) return cached.token;

  const { data, error } = await supabase.rpc("podbul_get_credentials");
  const row = Array.isArray(data) ? data[0] : null;
  if (error || !row?.api_key || !row?.api_secret) {
    throw new PodbulError("Podbul bağlı değil. Ayarlar'dan API anahtarını gir.", "not_connected");
  }

  const login = await podbulLogin(row.api_key, row.api_secret);
  const expiresAt = Date.parse(login.expiresAtUtc) || Date.now() + 10 * 60_000;
  tokenCache.set(uid, { token: login.accessToken, expiresAt });
  return login.accessToken;
}

// Bakiye kısa süre hafızada: her sayfa açılışında Podbul'a gidilmesin
const balanceCache = new Map<string, { at: number; v: number }>();
export async function getWalletBalance(): Promise<number> {
  const uid = await currentUid();
  const c = balanceCache.get(uid);
  if (c && Date.now() - c.at < 60_000) return c.v;
  const token = await getToken();
  const data = await call<{ balance: number; processedDate: string | null }>("/wallet-preference", { token });
  balanceCache.set(uid, { at: Date.now(), v: data.balance });
  return data.balance;
}

export async function listOrders(opts: { page?: number; pageSize?: number; status?: string }) {
  const token = await getToken();
  const q = new URLSearchParams();
  q.set("page", String(opts.page ?? 1));
  q.set("pageSize", String(opts.pageSize ?? 25));
  if (opts.status) q.set("status", opts.status);
  return call<PodbulOrderPage>(`/orders?${q.toString()}`, { token });
}

// Son siparişleri kullanıcı başına kısa süre hafızada tut: filtreler Podbul'a gitmeden çalışsın
const ORDERS_TTL_MS = 60_000;
const MAX_PAGES = 5; // 5 x 100 = son 500 sipariş
const ordersCache = new Map<string, { at: number; items: PodbulOrder[]; truncated: boolean }>();

export async function getRecentOrders(opts: { force?: boolean } = {}) {
  const uid = await currentUid();
  const hit = ordersCache.get(uid);
  if (!opts.force && hit && Date.now() - hit.at < ORDERS_TTL_MS) {
    return { items: hit.items, truncated: hit.truncated, fetchedAt: hit.at };
  }

  const first = await listOrders({ page: 1, pageSize: 100 });
  let items = first.items ?? [];
  const lastPage = Math.min(first.totalPages, MAX_PAGES);
  if (lastPage > 1) {
    const rest = await Promise.all(
      Array.from({ length: lastPage - 1 }, (_, i) => listOrders({ page: i + 2, pageSize: 100 })),
    );
    for (const r of rest) items = items.concat(r.items ?? []);
  }
  const entry = { at: Date.now(), items, truncated: first.totalPages > MAX_PAGES };
  ordersCache.set(uid, entry);
  return { items: entry.items, truncated: entry.truncated, fetchedAt: entry.at };
}

export function clearOrdersCacheFor(uid: string) {
  ordersCache.delete(uid);
}

export async function clearMyOrdersCache() {
  ordersCache.delete(await currentUid());
}

export type ShippingRate = {
  carrierCode: string | null;
  serviceCode: string | null;
  packageType: string | null;
  totalAmount: number;
  deliveryDays: number | null;
  trackable: boolean;
};

/** Siparişin güncel kargo seçenekleri (4 saat geçerli). Para hareketi yok, sadece okuma. */
export async function getShippingRates(orderId: string) {
  const token = await getToken();
  return call<ShippingRate[]>(`/orders/${encodeURIComponent(orderId)}/shipping-rates`, { token });
}

/** Siparişi seçilen kargoyla öder ve üretime gönderir (cüzdandan düşer). */
export async function submitOrder(orderId: string, rate: { carrierCode: string; serviceCode: string; packageType: string | null }) {
  const token = await getToken();
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}/orders/${encodeURIComponent(orderId)}/submit`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(rate),
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new PodbulError("Podbul'a ulaşılamadı. Ödeme yapılmış olabilir; Yenile'ye basıp siparişin durumuna bak.", "network");
  }
  let body: { success?: boolean; message?: string | null; error?: string | null } | null = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.status === 202 || (res.ok && body?.success !== false)) return true;
  throw new PodbulError(body?.error || body?.message || `Podbul ödemeyi kabul etmedi (${res.status}).`, "api");
}

export async function getOrder(id: string, opts: { fresh?: boolean } = {}) {
  const token = await getToken();
  try {
    return await call<PodbulOrder>(`/orders/${encodeURIComponent(id)}`, { token });
  } catch (e) {
    // Etsy'den gelen (ExternalOrder) siparişler tek sipariş ucunda "Order not found" dönebiliyor: listeden bul
    const { items } = await getRecentOrders({ force: opts.fresh ?? true });
    const hit = items.find((o) => o.id === id);
    if (!hit) throw e;
    if (hit.podbulOrderId && hit.podbulOrderId !== id) {
      try {
        return await call<PodbulOrder>(`/orders/${encodeURIComponent(hit.podbulOrderId)}`, { token });
      } catch {
        /* liste kaydı yeterli */
      }
    }
    return hit;
  }
}

/** "PodbulSahinKayaStudio(1561)" -> "SahinKayaStudio" */
export function cleanStoreName(name: string | null | undefined) {
  if (!name) return "—";
  return name.replace(/^Podbul(?=[A-Z])/, "").replace(/\(\d+\)$/, "").trim() || name;
}

const PERSONAL_RE = /personal|name|text|photo|date|location|initial|message|year|yaz|isim/i;

/** Etsy seçeneklerini ikiye ayırır: normal varyasyonlar (renk/beden) ve gerçek kişiselleştirme */
export function splitOptions(o: PodbulOrder) {
  const opts = (o.expense?.expenseItems ?? []).flatMap((it) => it.options ?? []).filter((x) => x.value);
  const personal: string[] = [];
  const variant: string[] = [];
  const variantValues: string[] = [];
  for (const x of opts) {
    const name = x.name ?? "";
    const line = `${name || "Not"}: ${x.value}`;
    const isVariantName = /^(size|color|colour|style|shape|finish|material|beden|renk)\b/i.test(name);
    const isPersonal = PERSONAL_RE.test(name) || (!isVariantName && PERSONAL_RE.test(x.value ?? ""));
    if (isPersonal) personal.push(line);
    else {
      variant.push(line);
      if (x.value) variantValues.push(x.value);
    }
  }
  return { personal, variant, variantValues };
}

export const STATUS_LABELS: Record<string, string> = {
  ExternalOrder: "Harici sipariş",
  Created: "Oluşturuldu",
  PendingCompletion: "Tamamlanmayı bekliyor",
  PendingPayment: "Ödeme bekliyor",
  PaymentComplete: "Ödendi",
  Preparing: "Hazırlanıyor",
  InProduction: "Üretimde",
  Shipped: "Kargoda",
  Delivered: "Teslim edildi",
  Canceled: "İptal",
};

export function statusLabel(s: string | null | undefined) {
  if (!s) return "—";
  return STATUS_LABELS[s] ?? s;
}

// ───────────── Katalog ve sipariş oluşturma (panelden eşleme) ─────────────

export type CatalogColor = { id: number; name: string; colorHexCode: string | null };
export type CatalogSize = { id: number; name: string; shortName: string | null };
export type CatalogArtwork = { side: string; printAreaWidthPx: number; printAreaHeightPx: number };
export type CatalogProduct = {
  id: number;
  name: string;
  stockCode: string | null;
  price: number;
  printAreas: number[] | null;
  colors: CatalogColor[] | null;
  sizes: CatalogSize[] | null;
  artworkSizes: CatalogArtwork[] | null;
  categoryId: number;
  categoryName: string;
};
type CatTree = { id: number; name: string; children?: CatTree[] | null; subCategories?: CatTree[] | null };

// Katalog nadiren değişir: sunucu örneği içinde 6 saat hatırla
let catalogCache: { at: number; items: CatalogProduct[] } | null = null;

/** Tüm kategorilerdeki ürünler (sadece eşlemede kullanılan alanlar) */
export async function getCatalog(): Promise<CatalogProduct[]> {
  if (catalogCache && Date.now() - catalogCache.at < 6 * 3600_000) return catalogCache.items;
  const token = await getToken();
  const tree = await call<CatTree[]>("/categories/tree", { token });
  const cats: { id: number; name: string }[] = [];
  const walk = (n: CatTree[]) => {
    for (const c of n ?? []) {
      cats.push({ id: c.id, name: c.name });
      walk((c.children ?? c.subCategories ?? []) as CatTree[]);
    }
  };
  walk(Array.isArray(tree) ? tree : []);
  const seen = new Map<number, CatalogProduct>();
  // kategoriler aynı anda (HIZ)
  const lists = await Promise.all(
    cats.map((c) =>
      call<{ items: (Omit<CatalogProduct, "categoryId" | "categoryName">)[] }>(`/catalog/list?page=1&pageSize=200`, { method: "POST", body: JSON.stringify({ categoryId: c.id }), token })
        .then((r) => ({ c, items: r.items ?? [] }))
        .catch(() => ({ c, items: [] as Omit<CatalogProduct, "categoryId" | "categoryName">[] })),
    ),
  );
  for (const { c, items } of lists) for (const p of items) if (!seen.has(p.id)) seen.set(p.id, { ...p, categoryId: c.id, categoryName: c.name });
  const items = [...seen.values()];
  catalogCache = { at: Date.now(), items };
  return items;
}

export type CreateOrderItem = {
  name: string;
  categoryId: number;
  productId: number;
  colorId: number;
  sizeId: number;
  printArea: number;
  quantity: number;
  imageUrl1: string;
  imageUrl2?: string | null;
  sku?: string | null;
};
export type ShipTo = { name: string; company?: string | null; street1: string; street2?: string | null; city: string; state: string; postalCode: string; country: string; phone?: string | null };

/** Siparişi Podbul'da "Oluşturuldu" olarak açar (para çekilmez; ödeme ayrı adımda, submitOrder). */
export async function createOrder(o: { storeOrderId: string; customerEmail?: string | null; customerUsername?: string | null; isGift?: boolean; giftMessage?: string | null; shipTo: ShipTo; items: CreateOrderItem[] }) {
  const token = await getToken();
  const r = await call<{ id: string }>("/orders/create", { method: "POST", body: JSON.stringify(o), token });
  return r.id;
}

/** Ödenmemiş bir siparişi iptal eder (para hareketi yok). Sadece panelin kendi açtığı siparişler için kullanılır. */
export async function cancelOrder(id: string) {
  const token = await getToken();
  await call<unknown>(`/orders/${encodeURIComponent(id)}/cancel`, { method: "POST", token });
}
