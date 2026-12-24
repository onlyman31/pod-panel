"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type R<T = null> = { ok: true; data: T } | { ok: false; error: string };
const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: e instanceof Error ? e.message : "Bilinmeyen hata" });
const money = (m: { amount?: number; divisor?: number } | null | undefined) => (m && m.divisor ? Number(m.amount ?? 0) / m.divisor : 0);
const START = Date.parse("2025-01-01T00:00:00Z") / 1000; // mağazanın açılışından önce (ilan ücretleri, Etsy Plus satıştan önce başlar)
const OLD_START = Date.parse("2026-07-01T00:00:00Z") / 1000; // ilk sürüm buradan başlatıyordu

/** Etsy (satış kalemleri + ödeme hesabı kayıtları), Podbul maliyetleri ve günün kurunu çeker. Sadece okur. */
export async function syncFinance(): Promise<R<{ tx: number; ledger: number; costs: number; rate: number | null; mercury: number }>> {
  try {
    const supabase = await createClient();
    const { etsyCreds, etsyFetch } = await import("@/lib/etsy");
    const c = await etsyCreds();
    if (!c.shop_id) return { ok: false, error: "Etsy mağazası bulunamadı." };

    // 1) satış kalemleri: en yeniden geriye, kayıtlı en son kaleme kadar
    const { data: lastTx } = await supabase.from("etsy_tx").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle();
    const stopAt = lastTx?.created_at ? new Date(lastTx.created_at as string).getTime() - 3 * 86_400_000 : 0;
    type RawTx = { transaction_id: number; receipt_id: number; listing_id: number | null; title?: string; quantity?: number; price?: { amount: number; divisor: number }; shipping_cost?: { amount: number; divisor: number }; created_timestamp?: number; create_timestamp?: number };
    let txN = 0;
    for (let off = 0; off < 5000; off += 100) {
      const { results } = await etsyFetch<{ results: RawTx[] }>(`/shops/${c.shop_id}/transactions?limit=100&offset=${off}`);
      if (!results?.length) break;
      const rows = results.map((t) => ({
        transaction_id: t.transaction_id,
        receipt_id: t.receipt_id,
        listing_id: t.listing_id ?? null,
        title: (t.title ?? "").slice(0, 300),
        quantity: t.quantity ?? 1,
        price: money(t.price),
        shipping: money(t.shipping_cost),
        created_at: new Date(((t.created_timestamp ?? t.create_timestamp ?? 0) as number) * 1000).toISOString(),
      }));
      await supabase.from("etsy_tx").upsert(rows, { onConflict: "owner_id,transaction_id" });
      txN += rows.length;
      const oldest = Math.min(...rows.map((r) => new Date(r.created_at).getTime()));
      if (results.length < 100 || oldest < stopAt) break;
    }

    // 2) ödeme hesabı kayıtları: 30 günlük pencerelerle
    const { data: lastL } = await supabase.from("etsy_ledger").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle();
    const now = Math.floor(Date.now() / 1000);
    // ilk sürüm 1 Temmuz'dan önceki kayıtları (ilk ilan ücretleri, Etsy Plus) çekmemişti: bir kereye mahsus geriye doldur
    const { data: firstL } = await supabase.from("etsy_ledger").select("created_at").order("created_at", { ascending: true }).limit(1).maybeSingle();
    const firstTs = firstL?.created_at ? Math.floor(new Date(firstL.created_at as string).getTime() / 1000) : null;
    const windows: [number, number][] = [];
    if (firstTs != null && firstTs >= OLD_START && firstTs < OLD_START + 5 * 86400) windows.push([START, OLD_START + 86400]);
    const fromNew = lastL?.created_at ? Math.floor(new Date(lastL.created_at as string).getTime() / 1000) - 3 * 86400 : START;
    windows.push([fromNew, now]);
    type RawL = { entry_id: number; amount: number; currency?: string; description?: string; balance?: number; create_date?: number; created_timestamp?: number; ledger_type?: string; reference_type?: string; reference_id?: string | number };
    let lN = 0;
    for (const [wFrom, wTo] of windows) for (let from = wFrom; from < wTo; ) {
      const to = Math.min(wTo, from + 30 * 86400);
      for (let off = 0; off < 10000; off += 100) {
        const { results } = await etsyFetch<{ results: RawL[] }>(`/shops/${c.shop_id}/payment-account/ledger-entries?min_created=${from}&max_created=${to}&limit=100&offset=${off}`);
        if (!results?.length) break;
        const rows = results.map((l) => ({
          entry_id: l.entry_id,
          created_at: new Date(((l.created_timestamp ?? l.create_date ?? 0) as number) * 1000).toISOString(),
          description: (l.description ?? "").slice(0, 300),
          ledger_type: (l.ledger_type ?? "").slice(0, 100),
          reference_type: (l.reference_type ?? "").slice(0, 100),
          reference_id: String(l.reference_id ?? ""),
          amount: Number(l.amount ?? 0) / 100,
          balance: l.balance == null ? null : Number(l.balance) / 100,
        }));
        await supabase.from("etsy_ledger").upsert(rows, { onConflict: "owner_id,entry_id" });
        lN += rows.length;
        if (results.length < 100) break;
      }
      from = to;
    }

    // 3) üretim maliyetleri (Podbul: son 500 sipariş)
    let cN = 0;
    try {
      const { getRecentOrders } = await import("@/lib/podbul");
      const { items } = await getRecentOrders({ force: true });
      // sadece bu Etsy mağazasının (SahinKayaStudio) siparişleri: Podbul'a bağlı diğer mağazalar karışmasın
      const mine = new Set<string>();
      for (let off = 0; ; off += 1000) {
        const { data } = await supabase.from("etsy_tx").select("receipt_id").range(off, off + 999);
        for (const r of (data ?? []) as { receipt_id: number }[]) mine.add(String(r.receipt_id));
        if (!data || data.length < 1000) break;
      }
      const rows = items
        .filter((o) => o.expense && o.orderIdFromMarketPlace && mine.has(String(o.orderIdFromMarketPlace)) && o.orderStatus !== "Canceled")
        .map((o) => ({
          supplier: "Podbul",
          order_ref: o.podbulOrderId ?? o.id,
          receipt_id: o.orderIdFromMarketPlace ?? null,
          cost: Number(o.expense?.totalProductAndShipmentCost ?? 0),
          status: o.orderStatus ?? "",
          created_at: o.orderCreatedDate,
        }));
      if (rows.length) await supabase.from("prod_costs").upsert(rows, { onConflict: "owner_id,supplier,order_ref", ignoreDuplicates: false });
      // önceki sürümün kaydettiği başka mağaza / iptal siparişlerini temizle
      const { data: old } = await supabase.from("prod_costs").select("order_ref, receipt_id, status").eq("supplier", "Podbul");
      const drop = ((old ?? []) as { order_ref: string; receipt_id: string | null; status: string }[])
        .filter((r) => !r.receipt_id || !mine.has(r.receipt_id) || r.status === "Canceled")
        .map((r) => r.order_ref);
      for (let i = 0; i < drop.length; i += 200) await supabase.from("prod_costs").delete().eq("supplier", "Podbul").in("order_ref", drop.slice(i, i + 200));
      cN = rows.length;
    } catch {
      /* Podbul bağlı değilse atla */
    }

    // 4) Mercury hareketleri (bağlıysa, salt okunur): son kayıttan itibaren, ilk seferde mağaza açılışından
    let mN = 0;
    try {
      const { getMercuryToken, listAccounts, listTransactions } = await import("@/lib/mercury");
      const token = await getMercuryToken();
      const { data: lastM } = await supabase.from("mercury_tx").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle();
      const start = lastM?.created_at ? new Date(new Date(lastM.created_at as string).getTime() - 7 * 86_400_000).toISOString().slice(0, 10) : "2025-01-01";
      const end = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
      for (const a of await listAccounts(token)) {
        const txs = await listTransactions(token, a.id, start, end);
        const rows = txs.map((t) => ({
          id: t.id,
          account_id: a.id,
          account_name: (a.name ?? "").slice(0, 100),
          amount: Number(t.amount ?? 0),
          status: t.status ?? "",
          kind: t.kind ?? "",
          counterparty: (t.counterpartyName ?? "").slice(0, 200),
          description: (t.bankDescription ?? t.note ?? "").slice(0, 300),
          category: t.mercuryCategory ?? "",
          note: (t.note ?? "").slice(0, 300),
          created_at: t.createdAt,
          posted_at: t.postedAt,
        }));
        for (let i = 0; i < rows.length; i += 500) await supabase.from("mercury_tx").upsert(rows.slice(i, i + 500), { onConflict: "owner_id,id" });
        mN += rows.length;
      }
    } catch {
      /* Mercury bağlı değilse atla */
    }

    // 5) günün kuru (TCMB)
    const rate = await todayRate(supabase);
    revalidatePath("/finans");
    return { ok: true, data: { tx: txN, ledger: lN, costs: cN, rate, mercury: mN } };
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    if (/scope|izin eksik|insufficient/i.test(m)) return { ok: false, error: "Etsy satış ve ödeme kayıtlarını okumak için izin gerekiyor: Ayarlar → Etsy → \"Yeniden bağlan\"a bas, Etsy'de onayla." };
    return fail(e);
  }
}

async function todayRate(supabase: Awaited<ReturnType<typeof createClient>>): Promise<number | null> {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const { data: had } = await supabase.from("fx_rates").select("usd_try").eq("day", day).maybeSingle();
  if (had) return Number(had.usd_try);
  try {
    const xml = await fetch("https://www.tcmb.gov.tr/kurlar/today.xml", { cache: "no-store", signal: AbortSignal.timeout(10000) }).then((r) => r.text());
    const m = xml.match(/CurrencyCode="USD"[\s\S]*?<ForexSelling>([\d.]+)<\/ForexSelling>/);
    if (!m) return null;
    const v = Number(m[1]);
    await supabase.from("fx_rates").upsert({ day, usd_try: v }, { onConflict: "day" });
    return v;
  } catch {
    return null;
  }
}

export async function saveExpense(e: { id?: number; day: string; description: string; amount: number; currency: "USD" | "TRY"; recurring: boolean; company: string }): Promise<R> {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.day) || !e.description.trim() || !(e.amount > 0)) return { ok: false, error: "Tarih, açıklama ve tutar gerekli." };
    const supabase = await createClient();
    const row = { day: e.day, description: e.description.trim().slice(0, 200), amount: e.amount, currency: e.currency, recurring: e.recurring, company: e.company.trim() || "SahinKayaStudio" };
    const { error } = e.id ? await supabase.from("expenses").update(row).eq("id", e.id) : await supabase.from("expenses").insert(row);
    if (error) return { ok: false, error: "Kaydedilemedi." };
    revalidatePath("/finans");
    return { ok: true, data: null };
  } catch (x) {
    return fail(x);
  }
}

export async function deleteExpense(id: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.from("expenses").delete().eq("id", id);
  revalidatePath("/finans");
  return error ? { ok: false, error: "Silinemedi." } : { ok: true, data: null };
}

export async function saveGoals(g: { daily_orders: number; monthly_profit: number; low_wallet: number }): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.from("finance_goals").upsert({ daily_orders: Math.max(1, Math.round(g.daily_orders)), monthly_profit: Math.max(0, g.monthly_profit), low_wallet: Math.max(0, g.low_wallet) }, { onConflict: "owner_id" });
  revalidatePath("/finans");
  return error ? { ok: false, error: "Kaydedilemedi." } : { ok: true, data: null };
}
