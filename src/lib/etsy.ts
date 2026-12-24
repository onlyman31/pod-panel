import "server-only";
import { createClient } from "@/lib/supabase/server";

export const ETSY_SCOPES = ["listings_r", "listings_w", "listings_d", "shops_r", "shops_w", "profile_r", "transactions_r"];
export const ETSY_REDIRECT_PATH = "/api/etsy/callback";
const API = "https://api.etsy.com/v3";

export class EtsyError extends Error {
  constructor(message: string, public kind: "not_connected" | "auth" | "api" | "network", public status = 0) {
    super(message);
  }
}

export const etsyRedirectUri = (origin: string) => origin.replace(/\/$/, "") + ETSY_REDIRECT_PATH;

type Creds = { keystring: string; secret: string; refresh_token: string | null; access_token: string | null; access_expires: string | null; shop_id: number | null; etsy_user_id: number | null };

export async function etsyCreds(): Promise<Creds> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("etsy_oauth_get");
  const row = (data as Creds[] | null)?.[0];
  if (!row) throw new EtsyError("Etsy bağlantısı kurulmamış. Ayarlar'dan bağla.", "not_connected");
  return row;
}

const apiKey = (c: Creds) => `${c.keystring}:${c.secret}`;

async function tokenCall(c: Creds, body: Record<string, string>) {
  const res = await fetch(`${API}/public/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "x-api-key": apiKey(c) },
    body: new URLSearchParams({ client_id: c.keystring, ...body }),
    cache: "no-store",
  }).catch(() => null);
  if (!res) throw new EtsyError("Etsy'ye ulaşılamadı.", "network");
  const j = (await res.json().catch(() => null)) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string } | null;
  if (!res.ok || !j?.access_token || !j.refresh_token) throw new EtsyError(`Etsy izni alınamadı (${j?.error_description ?? j?.error ?? res.status}).`, "auth", res.status);
  return { access: j.access_token, refresh: j.refresh_token, expiresIn: j.expires_in ?? 3600 };
}

async function saveToken(t: { access: string; refresh: string; expiresIn: number }, userId: number | null, shopId: number | null, shopName: string | null) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("etsy_oauth_save_token", {
    p_refresh: t.refresh,
    p_access: t.access,
    p_expires_in: t.expiresIn,
    p_user_id: userId,
    p_shop_id: shopId,
    p_shop_name: shopName,
  });
  if (error) throw new EtsyError("Etsy izni kaydedilemedi.", "api");
}

/** OAuth dönüşü: kodu anahtara çevirir, mağazayı bulur, kaydeder */
export async function etsyExchangeCode(code: string, verifier: string, origin: string) {
  const c = await etsyCreds();
  const t = await tokenCall(c, { grant_type: "authorization_code", redirect_uri: etsyRedirectUri(origin), code, code_verifier: verifier });
  const userId = Number(t.access.split(".")[0]) || null;
  let shopId: number | null = null;
  let shopName: string | null = null;
  if (userId) {
    const r = await fetch(`${API}/application/users/${userId}/shops`, { headers: { "x-api-key": apiKey(c), authorization: `Bearer ${t.access}` }, cache: "no-store" }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { shop_id?: number; shop_name?: string; results?: { shop_id: number; shop_name: string }[] } | null;
    const s = j?.results?.[0] ?? j;
    if (s?.shop_id) {
      shopId = s.shop_id;
      shopName = s.shop_name ?? null;
    }
  }
  await saveToken(t, userId, shopId, shopName);
  return { shopId, shopName };
}

/** Geçerli erişim anahtarı (süresi dolmuşsa yeniler; yeni yenileme anahtarını saklar) */
export async function etsyAccess(): Promise<{ c: Creds; token: string }> {
  const c = await etsyCreds();
  if (!c.refresh_token) throw new EtsyError("Etsy bağlantısı tamamlanmamış. Ayarlar'da 'Etsy ile bağlan'a bas.", "not_connected");
  if (c.access_token && c.access_expires && new Date(c.access_expires).getTime() > Date.now()) return { c, token: c.access_token };
  const t = await tokenCall(c, { grant_type: "refresh_token", refresh_token: c.refresh_token });
  await saveToken(t, null, null, null);
  return { c, token: t.access };
}

/** Etsy API çağrısı (JSON ya da form/multipart gövde) */
export async function etsyFetch<T = unknown>(path: string, init: { method?: string; json?: unknown; form?: Record<string, string>; body?: FormData } = {}): Promise<T> {
  const { c, token } = await etsyAccess();
  const headers: Record<string, string> = { "x-api-key": apiKey(c), authorization: `Bearer ${token}` };
  let body: BodyInit | undefined;
  if (init.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(init.json);
  } else if (init.form) {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(init.form);
  } else if (init.body) body = init.body;
  const res = await fetch(`${API}/application${path}`, { method: init.method ?? "GET", headers, body, cache: "no-store" }).catch(() => null);
  if (!res) throw new EtsyError("Etsy'ye ulaşılamadı.", "network");
  const text = await res.text().catch(() => "");
  let j: (T & { error?: string; error_description?: string }) | null = null;
  try {
    j = text ? JSON.parse(text) : null;
  } catch {
    j = null;
  }
  if (!res.ok) {
    const raw = j?.error ?? j?.error_description ?? text.slice(0, 300);
    const why = /lacks scope/i.test(String(raw)) ? "İzin eksik — Ayarlar → Etsy bağlantısı → 'Yeniden bağlan' ile izni yenile." : raw;
    throw new EtsyError(`Etsy ${res.status}: ${why || "bilinmeyen hata"}`, res.status === 401 ? "auth" : "api", res.status);
  }
  return j as T;
}
