import "server-only";
import { COLORS, colorFromName } from "@/lib/shirt-colors";

/**
 * Etsy linkiyle eklenen rakip ilanın piyasa bilgisi (Ercan'ın kuralları, Aralık 2026):
 * - Kapak tipi rakibinkiyle aynı (manken → manken, katlı → katlı).
 * - Tişört rengi rakibinkiyle aynı: önce mockup listemiz, sonra liste dışı şablonlar; kütüphanede hiç yoksa uyarı.
 * - Kanca fiyatı: rakibin kancası hangi beden+renkteyse bizimki de o beden+renkte, rakipten 0,20 $ aşağı (sormadan).
 *   Rakibin kancası tişört değilse (dijital ürün vb.) S beden + o tasarımda en az satacak renk.
 * - Normal fiyat: kuyrukta "Fiyat hesapla" ile kâr/zarar görülür; "Rakibin fiyatları" seçilirse rakipten 0,20 $ aşağı.
 */

export const UNDERCUT = 0.2;
/** Podbul tişört kargosu ortalaması (Ercan, Aralık 2026) */
export const SHIP_COST = 6;

export type MarketVariant = { size: string | null; color: string | null; price: number; label: string };
export type RakipMarket = {
  listing_id: number;
  at: string;
  price: number | null;
  variants: MarketVariant[];
  hook: { size: string | null; color: string | null; price: number; shirt: boolean; label: string } | null;
  /** beden → rakibin normal fiyatı (o bedende en sık görülen fiyat, kanca hariç) */
  bySize: Record<string, number>;
  cover?: { kind: "katli" | "model" | "duz" | "diger"; color: string | null; worst: string | null };
  match?: { where: "liste" | "kutuphane" | "yok"; template: string | null; color: string | null };
  note?: string;
};

export const SIZES = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL"];

/** "Small", "S", "X-Large", "XXL", "2X", "Adult S / Blossom" … → standart beden */
export function normSize(v: string): string | null {
  const t = v.toUpperCase().replace(/X[\s-]+(LARGE|SMALL)/g, "X$1").replace(/EXTRA[\s-]*(LARGE|SMALL)/g, "X$1");
  const map: Record<string, string> = {
    XS: "XS", XSMALL: "XS", S: "S", SM: "S", SMALL: "S", M: "M", MED: "M", MEDIUM: "M", L: "L", LG: "L", LARGE: "L",
    XL: "XL", XLARGE: "XL", "2XL": "2XL", XXL: "2XL", "2X": "2XL", "3XL": "3XL", XXXL: "3XL", "3X": "3XL",
    "4XL": "4XL", XXXXL: "4XL", "4X": "4XL", "5XL": "5XL", "5X": "5XL",
  };
  for (const tok of t.split(/[^A-Z0-9]+/)) if (map[tok]) return map[tok];
  return null;
}

const NOT_SHIRT = /digital|download|png|svg|pdf|file|sticker|mug|tote|hoodie|sweat|crewneck|onesie|bodysuit|toddler|youth|kids?\b|baby|infant/i;

type RawInv = { products: { property_values: { property_name: string; values: string[] }[]; offerings: { price: { amount: number; divisor: number }; is_enabled: boolean; quantity?: number }[]; is_deleted?: boolean }[] };

/** Rakip ilanın fiyat/varyant yapısı (resmî API, sadece okuma). Envanter okunamazsa ilan fiyatı kanca sayılır. */
export async function readMarket(lid: string, listingPrice: { amount: number; divisor: number } | undefined): Promise<RakipMarket> {
  const { etsyFetch } = await import("@/lib/etsy");
  const price = listingPrice ? Math.round((listingPrice.amount / listingPrice.divisor) * 100) / 100 : null;
  const m: RakipMarket = { listing_id: Number(lid), at: new Date().toISOString(), price, variants: [], hook: null, bySize: {} };
  try {
    // başka satıcının ilanında /inventory kapalı olabilir: önce ilanla birlikte (includes=Inventory) dene
    const withInv = await etsyFetch<{ inventory?: RawInv }>(`/listings/${lid}?includes=Inventory`).catch(() => null);
    const inv = withInv?.inventory?.products?.length ? withInv.inventory : await etsyFetch<RawInv>(`/listings/${lid}/inventory`);
    for (const p of inv.products ?? []) {
      if (p.is_deleted) continue;
      const o = (p.offerings ?? []).find((x) => x.is_enabled !== false && (x.quantity ?? 1) > 0);
      if (!o) continue;
      const vals = p.property_values.flatMap((v) => v.values);
      const label = vals.join(" / ");
      let size: string | null = null;
      let color: string | null = null;
      for (const pv of p.property_values) {
        const txt = pv.values.join(" ");
        if (/size/i.test(pv.property_name)) size = size ?? normSize(txt);
        if (/colou?r/i.test(pv.property_name)) color = color ?? colorFromName(txt);
      }
      size = size ?? normSize(label);
      color = color ?? colorFromName(label);
      m.variants.push({ size, color, price: Math.round((o.price.amount / o.price.divisor) * 100) / 100, label });
    }
  } catch {
    m.note = "Rakibin varyant fiyatları okunamadı; ilan fiyatı kanca sayıldı.";
  }
  if (m.variants.length) {
    const min = Math.min(...m.variants.map((v) => v.price));
    // tişört olan en ucuz varyant önce; aynı fiyatta S bedene öncelik
    const cheap = m.variants.filter((v) => v.price === min).sort((a, b) => Number(!!b.size && !NOT_SHIRT.test(b.label)) - Number(!!a.size && !NOT_SHIRT.test(a.label)) || (a.size === "S" ? -1 : 1));
    const h = cheap[0];
    m.hook = { size: h.size, color: h.color, price: h.price, shirt: !!h.size && !NOT_SHIRT.test(h.label), label: h.label };
    for (const sz of SIZES) {
      const ps = m.variants.filter((v) => v.size === sz && !NOT_SHIRT.test(v.label) && !(v.price === min && m.variants.filter((x) => x.price === min).length <= 2)).map((v) => v.price);
      if (!ps.length) continue;
      const cnt = new Map<number, number>();
      for (const p of ps) cnt.set(p, (cnt.get(p) ?? 0) + 1);
      m.bySize[sz] = [...cnt.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
    }
  } else if (price != null) {
    m.hook = { size: null, color: null, price, shirt: false, label: "ilan fiyatı" };
  }
  return m;
}

/** Rakibin kapak görseli: mockup tipi, tişört rengi ve bu tasarımda en az satacak renk (kanca rengi için) */
export async function readCover(imageUrl: string): Promise<RakipMarket["cover"]> {
  const { askJson } = await import("@/lib/openai");
  const r = await askJson<{ kind: "katli" | "model" | "duz" | "diger"; color: string; worst: string }>({
    system:
      "You look at the main (cover) photo of an Etsy t-shirt listing. Answer only what you actually see. " +
      "kind: 'model' if a person or mannequin wears the shirt, 'katli' if the shirt is folded, 'duz' if it lies flat or hangs unfolded, 'diger' otherwise. " +
      "color: the shirt color as the closest name from this Comfort Colors list. " +
      "worst: from the same list, the shirt color on which THIS design would look worst / sell least (low contrast, clashing) — used as a cheap 'hook' variant nobody buys.",
    user: "Comfort Colors list: " + COLORS.join(", "),
    schemaName: "rakip_kapak",
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["kind", "color", "worst"],
      properties: { kind: { type: "string", enum: ["katli", "model", "duz", "diger"] }, color: { type: "string", enum: COLORS }, worst: { type: "string", enum: COLORS } },
    },
    images: [imageUrl],
    timeoutMs: 60000,
  });
  return { kind: r.kind, color: r.color ?? null, worst: r.worst ?? null };
}

type Tpl = { name: string; color: string; kind: string; enabled: boolean; product: string; cfg?: { approved?: boolean } | null };

/** Rakibin rengi + kapak tipi: önce mockup listemiz (açık şablonlar), sonra liste dışı şablonlar, hiç yoksa uyarı */
export function matchTemplate(cover: NonNullable<RakipMarket["cover"]>, tpls: Tpl[]): NonNullable<RakipMarket["match"]> {
  const color = cover.color;
  const tees = tpls.filter((t) => t.product === "tshirt" && !!t.cfg?.approved);
  const same = (t: Tpl) => !!color && (t.color || colorFromName(t.name) || "").toLowerCase() === color.toLowerCase();
  const pick = (list: Tpl[]) => list.find((t) => same(t) && t.kind === cover.kind) ?? list.find(same);
  const inList = pick(tees.filter((t) => t.enabled));
  if (inList) return { where: "liste", template: inList.name, color };
  const inLib = pick(tees.filter((t) => !t.enabled));
  if (inLib) return { where: "kutuphane", template: inLib.name, color };
  return { where: "yok", template: null, color };
}

/** Etsy kesintileri (ABD): işlem %6,5 + ödeme işleme %3 + 0,25 $ + ilan 0,20 $ */
export function etsyFees(price: number) {
  return price * 0.065 + price * 0.03 + 0.25 + 0.2;
}

/** Bir fiyattan net kâr: fiyat − Etsy kesintisi − Podbul ürün+baskı − kargo */
export function profitAt(price: number, cost: number) {
  return Math.round((price - etsyFees(price) - cost - SHIP_COST) * 100) / 100;
}

/** Podbul ürün+baskı maliyeti beden başına (son siparişlerin ortalaması, kargo hariç) */
export async function podbulCostBySize(): Promise<{ bySize: Record<string, number>; avg: number | null; n: number }> {
  try {
    const { getRecentOrders } = await import("@/lib/podbul");
    const { items } = await getRecentOrders();
    const acc = new Map<string, { s: number; n: number }>();
    let all = 0;
    let n = 0;
    for (const o of items) {
      for (const it of o.expense?.expenseItems ?? []) {
        if (!/1717|t-?shirt|tee/i.test(`${it.garmentName ?? ""} ${it.sku ?? ""}`) || /6014|long/i.test(`${it.garmentName ?? ""}`)) continue;
        const q = Math.max(1, it.quantity || 1);
        const c = (it.productCost + it.printingAreaCost) / q;
        if (!(c > 0)) continue;
        const sz = normSize(it.size ?? "") ?? "?";
        const a = acc.get(sz) ?? { s: 0, n: 0 };
        a.s += c;
        a.n += 1;
        acc.set(sz, a);
        all += c;
        n += 1;
      }
    }
    const bySize: Record<string, number> = {};
    for (const [k, v] of acc) if (k !== "?") bySize[k] = Math.round((v.s / v.n) * 100) / 100;
    return { bySize, avg: n ? Math.round((all / n) * 100) / 100 : null, n };
  } catch {
    return { bySize: {}, avg: null, n: 0 };
  }
}

type Inv = { products: { sku: string; property_values: { property_name: string; values: string[] }[]; offerings: { price: number; quantity: number; is_enabled: boolean }[] }[] };

const sizeOf = (p: Inv["products"][number]) => normSize(p.property_values.filter((v) => /size/i.test(v.property_name)).flatMap((v) => v.values).join(" ") || p.property_values.flatMap((v) => v.values).join(" "));
const colorOf = (p: Inv["products"][number]) => colorFromName(p.property_values.filter((v) => /colou?r/i.test(v.property_name)).flatMap((v) => v.values).join(" ") || p.property_values.flatMap((v) => v.values).join(" "));

/**
 * Şablon envanterine rakip kurallarını uygular (fiyat yapısının geri kalanı aynen kalır):
 * - Kanca: bizim kanca varyant(lar)ımız o bedenin normal fiyatına döner; rakibin kanca beden+rengi rakipten 0,20 $ aşağı olur.
 * - mode "rakip": her bedenin normal fiyatı rakibin o bedendeki fiyatından 0,20 $ aşağı (rakipte o beden yoksa bizimki kalır).
 */
export function applyMarket<T extends Inv>(inv: T, m: RakipMarket | null | undefined, mode: "bizim" | "rakip" | null | undefined): { inv: T; min: number; notes: string[] } {
  const notes: string[] = [];
  const products = inv.products.map((p) => ({ ...p, offerings: p.offerings.map((o) => ({ ...o })) }));
  const out = { ...inv, products } as T;
  const prices = () => products.flatMap((p) => p.offerings.filter((o) => o.is_enabled).map((o) => o.price));
  if (!m?.hook) return { inv: out, min: Math.min(...prices()), notes };
  const r2 = (x: number) => Math.round(x * 100) / 100;
  // bedenin normal fiyatı (en sık)
  const normal = (sz: string | null) => {
    const ps = products.filter((p) => sizeOf(p) === sz).flatMap((p) => p.offerings.filter((o) => o.is_enabled).map((o) => o.price));
    const cnt = new Map<number, number>();
    for (const x of ps) cnt.set(x, (cnt.get(x) ?? 0) + 1);
    return [...cnt.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0];
  };
  const oldMin = Math.min(...prices());
  const normals = new Map(SIZES.map((s) => [s, normal(s)] as const));
  // 1) normal fiyatlar (seçildiyse rakipten 0,20 aşağı)
  if (mode === "rakip") {
    for (const p of products) {
      const sz = sizeOf(p);
      const rp = sz ? m.bySize[sz] : undefined;
      if (rp == null) continue;
      for (const o of p.offerings) o.price = r2(rp - UNDERCUT);
    }
    notes.push("Normal fiyatlar rakipten 0,20 $ aşağı ayarlandı.");
  } else {
    // eski kancalar bedeninin normal fiyatına döner
    for (const p of products) for (const o of p.offerings) if (o.price === oldMin) o.price = normals.get(sizeOf(p) ?? "") ?? o.price;
  }
  // 2) kanca: rakibin beden+rengi (tişört değilse S + en az satacak renk), rakipten 0,20 aşağı
  const hookSize = m.hook.shirt && m.hook.size ? m.hook.size : "S";
  const hookColor = (m.hook.shirt && m.hook.color) || m.cover?.worst || null;
  const hookPrice = r2(m.hook.price - UNDERCUT);
  const target = products.filter((p) => sizeOf(p) === hookSize && (!hookColor || colorOf(p) === hookColor));
  if (target.length && hookPrice > 0) {
    for (const p of target) for (const o of p.offerings) o.price = hookPrice;
    notes.push(`Kanca: ${hookSize}${hookColor ? " " + hookColor : ""} ${hookPrice.toFixed(2)} $ (rakip ${m.hook.price.toFixed(2)} $).`);
  } else {
    notes.push(`Kanca uygulanamadı: ${hookSize}${hookColor ? " " + hookColor : ""} varyantı bizim yapıda yok; fiyatlar şablondaki gibi.`);
    if (mode !== "rakip") return { inv, min: oldMin, notes };
  }
  return { inv: out, min: Math.min(...prices()), notes };
}
