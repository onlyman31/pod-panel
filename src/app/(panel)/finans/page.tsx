import { createClient, getAuth } from "@/lib/supabase/server";
import { expandExpenses, ledgerKind, listingProfit, type CostRow, type Expense, type LedgerRow, type TxRow } from "@/lib/finance";
import { FinansView } from "./finans-view";

export const dynamic = "force-dynamic";

const ist = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(d);

/** Supabase 1000 satır sınırı: sayfaları 4'erli paralel çeker (sıra korunur) */
async function fetchAll<T>(q: (a: number, b: number) => PromiseLike<{ data: T[] | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let a = 0; a < 50_000; a += 4000) {
    const pages = await Promise.all([0, 1, 2, 3].map((k) => q(a + k * 1000, a + k * 1000 + 999)));
    let done = false;
    for (const { data } of pages) {
      if (!data?.length) {
        done = true;
        break;
      }
      out.push(...data);
      if (data.length < 1000) {
        done = true;
        break;
      }
    }
    if (done) break;
  }
  return out;
}

const chunk = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

export default async function FinansPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; sekme?: string }> }) {
  const sp = await searchParams;
  const today = ist();
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const from = sp.from && re.test(sp.from) ? sp.from : today.slice(0, 8) + "01";
  const to = sp.to && re.test(sp.to) ? sp.to : today;
  const fromTs = new Date(from + "T00:00:00+03:00").toISOString();
  const toTs = new Date(new Date(to + "T00:00:00+03:00").getTime() + 86_400_000).toISOString();
  const supabase = await createClient();
  // kasa + Mercury: dış servisler aynı anda (HIZ: biri diğerini beklemez)
  const extP = Promise.all([
    import("@/lib/podbul").then((m) => m.getWalletBalance()).catch(() => null),
    (async () => {
      try {
        const { getMercuryBalance } = await import("@/lib/mercury");
        const me = await getAuth();
        const m = await getMercuryBalance(me?.id ?? "");
        return { mercury: m ? { total: m.total, accounts: m.accounts.map((x) => ({ name: x.name, availableBalance: Number(x.availableBalance ?? 0) })) } : null, mercuryErr: null as string | null };
      } catch (e) {
        return { mercury: null, mercuryErr: e instanceof Error ? e.message : "Mercury okunamadı" };
      }
    })(),
    supabase.from("mercury_tx").select("id, created_at, amount, status, kind, counterparty, description, category, account_name").gte("created_at", fromTs).lte("created_at", toTs).order("created_at", { ascending: false }).limit(500),
  ]);

  const day0 = new Date(today + "T00:00:00+03:00").getTime();
  const [tx, ledger, { data: exp }, { data: goals }, { data: fx }, { data: lastBal }, { data: ads }, { data: syncRow }, { data: wk }] = await Promise.all([
    fetchAll<TxRow>((a, b) => supabase.from("etsy_tx").select("transaction_id, receipt_id, listing_id, title, quantity, price, shipping, created_at").gte("created_at", fromTs).lt("created_at", toTs).order("created_at").range(a, b)),
    fetchAll<LedgerRow>((a, b) => supabase.from("etsy_ledger").select("entry_id, created_at, description, ledger_type, reference_type, reference_id, amount, balance").gte("created_at", fromTs).lt("created_at", toTs).order("created_at").range(a, b)),
    supabase.from("expenses").select("id, company, day, description, amount, currency, recurring, source").order("day", { ascending: false }),
    supabase.from("finance_goals").select("daily_orders, monthly_profit, low_wallet").maybeSingle(),
    supabase.from("fx_rates").select("day, usd_try").order("day", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("etsy_ledger").select("balance, created_at").not("balance", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("ad_listings").select("listing_id, spend, period").not("listing_id", "is", null),
    supabase.from("etsy_tx").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("etsy_tx").select("receipt_id, created_at").gte("created_at", new Date(day0 - 7 * 86_400_000).toISOString()),
  ]);
  const receipts = [...new Set(tx.map((t) => String(t.receipt_id)))];
  // maliyetler ve ilan görselleri aynı anda (parçalar paralel)
  const lids = [...new Set(tx.map((t) => t.listing_id))];
  const [costParts, imgParts] = await Promise.all([
    Promise.all(chunk(receipts, 300).map((c) => supabase.from("prod_costs").select("receipt_id, cost, refund, created_at, supplier").in("receipt_id", c))),
    Promise.all(chunk(lids, 300).map((c) => supabase.from("shop_listings").select("listing_id, image_url").in("listing_id", c))),
  ]);
  const costs: CostRow[] = costParts.flatMap(({ data }) => ((data ?? []) as CostRow[]).map((c) => ({ ...c, cost: Number(c.cost), refund: Number(c.refund) })));
  const imgs: Record<number, string | null> = {};
  for (const { data } of imgParts) for (const r of (data ?? []) as { listing_id: number; image_url: string | null }[]) imgs[r.listing_id] = r.image_url;
  const rate = fx ? Number(fx.usd_try) : 0;

  // reklam: ekran görüntüsünden gelen ilan harcamaları (son 30 gün yüklemesi), dönem uzunluğuna göre oranlanır
  const days = Math.max(1, Math.round((new Date(toTs).getTime() - new Date(fromTs).getTime()) / 86_400_000));
  // Dönem 31 günden uzunsa "Bu yıl" yüklemesi (yıl başından bugüne) kullanılır; kısaysa son 30 / son 7 gün yüklemesi.
  // Seçili dönem yüklemenin kapsadığı süreden kısaysa harcama gün oranıyla bölünür.
  const yearDays = Math.max(1, Math.round((new Date(today + "T12:00:00+03:00").getTime() - new Date(today.slice(0, 4) + "-01-01T00:00:00+03:00").getTime()) / 86_400_000));
  const allAds = (ads ?? []) as { listing_id: number; spend: number; period: string }[];
  const has = (p: string) => allAds.some((a) => a.period === p);
  // tek günlük dönemde o günün yüklemesi (Bugün / Dün) varsa o kullanılır
  const yday = new Date(new Date(today + "T12:00:00+03:00").getTime() - 86_400_000).toISOString().slice(0, 10);
  const oneDay = days <= 1 ? (from === today && has("bugun") ? "bugun" : from === yday && has("dun") ? "dun" : null) : null;
  const src = oneDay ?? (days > 31 && has("yil") ? "yil" : has("son30") ? "son30" : has("son7") ? "son7" : has("yil") ? "yil" : null);
  const span = src === "bugun" || src === "dun" ? 1 : src === "yil" ? yearDays : src === "son7" ? 7 : 30;
  const adSpend: Record<number, number> = {};
  for (const a of allAds.filter((x) => x.period === src)) {
    adSpend[a.listing_id] = (adSpend[a.listing_id] ?? 0) + (Number(a.spend) * Math.min(days, span)) / span;
  }

  const num = (x: unknown) => Number(x ?? 0);
  const L = ledger.map((l) => ({ ...l, amount: num(l.amount) }));
  const T = tx.map((t) => ({ ...t, price: num(t.price), shipping: num(t.shipping) }));
  const byKind = (k: string) => L.filter((l) => ledgerKind(l) === k).reduce((s, l) => s + l.amount, 0);
  // gelir: Etsy ödeme hesabındaki brüt tahsilat (indirim sonrası) eksi müşteriden toplanan vergi.
  // Ödeme kaydı yoksa liste fiyatlarına düşer. İlan gelirleri aynı orana çekilir (indirim payı).
  const listTotal = T.reduce((s, t) => s + t.price * t.quantity + t.shipping, 0);
  const gross = byKind("satis");
  const revenue = gross > 0 ? gross + byKind("vergi") : listTotal;
  const scale = gross > 0 && listTotal > 0 ? revenue / listTotal : 1;
  const rows = listingProfit(T, L, costs, adSpend, scale);

  // özet
  const orders = receipts.length;
  const cost = rows.reduce((s, r) => s + r.cost, 0);
  const fees = -byKind("kesinti");
  const adsLedger = -byKind("reklam");
  const refunds = -byKind("iade");
  const external = expandExpenses(((exp ?? []) as Expense[]).map((e) => ({ ...e, amount: num(e.amount) })), from, to, rate);
  const extUsd = external.reduce((s, e) => s + e.usd, 0);
  const net = revenue - cost - fees - adsLedger - refunds - extUsd;

  // hedefler: bugün ve son 7 gün sipariş, bu ayın kârı (ay içindeyse)
  const wkRows = (wk ?? []) as { receipt_id: number; created_at: string }[];
  const todayOrders = new Set(wkRows.filter((r) => new Date(r.created_at).getTime() >= day0).map((r) => r.receipt_id)).size;
  const week = new Set(wkRows.filter((r) => new Date(r.created_at).getTime() < day0).map((r) => r.receipt_id)).size;

  // tabloda olup görseli gelmemiş ilan kaldıysa (ör. sadece iadesi olan) onları da al
  const missingImg = rows.map((r) => r.listing_id).filter((id) => !(id in imgs));
  if (missingImg.length) {
    for (const { data } of await Promise.all(chunk(missingImg, 300).map((c) => supabase.from("shop_listings").select("listing_id, image_url").in("listing_id", c))))
      for (const r of (data ?? []) as { listing_id: number; image_url: string | null }[]) imgs[r.listing_id] = r.image_url;
  }
  const [podbul, mres, { data: mtx }] = await extP;
  const { mercury, mercuryErr } = mres;


  // Tabloda görünmeyen reklam: (1) bu dönemde satış yapmamış ilanların reklamı, (2) hiçbir ilana bağlanamayan kısım
  const inTable = new Set(rows.map((r) => r.listing_id));
  const adsNoSale = Object.entries(adSpend).reduce((a, [id, v]) => a + (inTable.has(Number(id)) ? 0 : v), 0);
  const adsUnassigned = Math.max(0, adsLedger - rows.reduce((a, r) => a + r.ads, 0) - adsNoSale);

  return (
    <FinansView
      from={from}
      to={to}
      tab={sp.sekme ?? "ilan"}
      rate={rate}
      rateDay={(fx?.day as string) ?? null}
      synced={(syncRow?.created_at as string) ?? null}
      hasData={T.length > 0 || L.length > 0}
      summary={{ revenue, orders, cost, fees, ads: adsLedger, refunds, external: extUsd, net, adsNoSale, adsUnassigned }}
      goals={{ daily_orders: goals?.daily_orders ?? 10, monthly_profit: num(goals?.monthly_profit ?? 2000), low_wallet: num(goals?.low_wallet ?? 50) }}
      progress={{ todayOrders, weekAvg: week / 7 }}
      cash={{ podbul, etsy: lastBal ? num(lastBal.balance) : null, mercury, mercuryErr }}
      mercuryTx={((mtx ?? []) as { id: string; created_at: string; amount: number; status: string; kind: string; counterparty: string; description: string; category: string; account_name: string }[]).map((t) => ({ ...t, amount: num(t.amount) }))}
      rows={rows.map((r) => ({ ...r, image: imgs[r.listing_id] ?? null }))}
      expenses={((exp ?? []) as Expense[]).map((e) => ({ ...e, amount: num(e.amount) }))}
      external={external.map((e) => ({ id: e.id, date: e.date, description: e.description, usd: e.usd, amount: e.amount, currency: e.currency, recurring: e.recurring, company: e.company, source: e.source }))}
      ledger={L.slice(-300).reverse().map((l) => ({ ...l, kind: ledgerKind(l) }))}
    />
  );
}
