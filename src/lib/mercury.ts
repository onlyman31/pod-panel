// Mercury Public API (https://docs.mercury.com) — SADECE OKUMA: hesaplar ve hareketler. Panel para göndermez.
import { createClient } from "@/lib/supabase/server";

const BASE = "https://api.mercury.com/api/v1";

export type MercuryAccount = { id: string; name: string; kind: string; status: string; availableBalance: number; currentBalance: number };
export type MercuryTx = {
  id: string;
  amount: number;
  status: string;
  kind: string;
  counterpartyName: string;
  bankDescription: string | null;
  note: string | null;
  mercuryCategory: string | null;
  createdAt: string;
  postedAt: string | null;
};

export class MercuryError extends Error {
  constructor(message: string, public kind: "not_connected" | "auth" | "network" | "api") {
    super(message);
  }
}

/** Belgeye göre başlık: "Bearer secret-token:<token>". Anahtar ön ekle yapıştırıldıysa tekrar eklenmez. */
const authHeader = (token: string) => `Bearer ${token.startsWith("secret-token:") ? token : `secret-token:${token}`}`;

export async function mercuryGet<T>(token: string, path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { headers: { Accept: "application/json", Authorization: authHeader(token) }, cache: "no-store", signal: AbortSignal.timeout(20000) });
  } catch {
    throw new MercuryError("Mercury'ye ulaşılamadı. Biraz sonra tekrar dene.", "network");
  }
  if (res.status === 401 || res.status === 403) throw new MercuryError("Mercury bu anahtarı kabul etmedi (ya da IP kısıtlaması var).", "auth");
  if (!res.ok) throw new MercuryError(`Mercury hata verdi (${res.status}).`, "api");
  return (await res.json()) as T;
}

export async function getMercuryToken(): Promise<string> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mercury_get_token");
  if (error || !data) throw new MercuryError("Mercury bağlı değil.", "not_connected");
  return data as string;
}

export async function listAccounts(token: string): Promise<MercuryAccount[]> {
  const r = await mercuryGet<{ accounts: MercuryAccount[] }>(token, "/accounts");
  return (r.accounts ?? []).filter((a) => a.status !== "deleted" && a.status !== "archived");
}

export async function listTransactions(token: string, accountId: string, start: string, end: string): Promise<MercuryTx[]> {
  const out: MercuryTx[] = [];
  for (let offset = 0; offset < 20000; offset += 500) {
    const r = await mercuryGet<{ total: number; transactions: MercuryTx[] }>(token, `/account/${encodeURIComponent(accountId)}/transactions?limit=500&offset=${offset}&start=${start}&end=${end}&order=desc`);
    out.push(...(r.transactions ?? []));
    if (!r.transactions || r.transactions.length < 500) break;
  }
  return out;
}

// bakiye kısa süre hafızada
const balCache = new Map<string, { at: number; v: number; accounts: MercuryAccount[] }>();
/** Toplam kullanılabilir bakiye; bağlı değilse null */
export async function getMercuryBalance(uid: string): Promise<{ total: number; accounts: MercuryAccount[] } | null> {
  const hit = balCache.get(uid);
  if (hit && Date.now() - hit.at < 5 * 60_000) return { total: hit.v, accounts: hit.accounts };
  let token: string;
  try {
    token = await getMercuryToken();
  } catch {
    return null;
  }
  const accounts = await listAccounts(token);
  const total = accounts.reduce((s, a) => s + Number(a.availableBalance ?? 0), 0);
  balCache.set(uid, { at: Date.now(), v: total, accounts });
  return { total, accounts };
}
export function clearMercuryCache(uid: string) {
  balCache.delete(uid);
}
