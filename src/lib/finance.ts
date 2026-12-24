// Finans hesapları (sunucu ve tarayıcıda aynı): Etsy ödeme hesabı kayıtlarını sınıflar, ilan kârını hesaplar

export type LedgerRow = { entry_id: number; created_at: string; description: string; ledger_type: string; reference_type: string; reference_id: string; amount: number; balance: number | null };
export type TxRow = { transaction_id: number; receipt_id: number; listing_id: number | null; title: string; quantity: number; price: number; shipping: number; created_at: string };
export type CostRow = { receipt_id: string | null; cost: number; refund: number; created_at: string | null; supplier: string };
export type Expense = { id: number; company: string; day: string; description: string; amount: number; currency: "USD" | "TRY"; recurring: boolean; source: string };

export type LedgerKind = "satis" | "reklam" | "iade" | "odeme" | "kesinti" | "vergi";
/** Etsy ödeme hesabı kaydının türü (açıklama + tip metninden) */
export function ledgerKind(l: Pick<LedgerRow, "description" | "ledger_type" | "amount">): LedgerKind {
  const t = `${l.ledger_type} ${l.description}`.toLowerCase();
  // para giriş-çıkışı (banka yatışı, Etsy faturasını kartla ödeme, bankadan tahsilat): gelir/gider değil
  if (/deposit|disburse|transfer to|withdraw|payout|billing_payment|fee_payment|recoup/.test(t)) return "odeme";
  // Etsy Plus aboneliği: Etsy bunu "Marketing" altında gösteriyor
  if (/tier_\d_subscription|plus_subscription|plus subscription/.test(t)) return "reklam";
  // müşteriden toplanan satış vergisi: Etsy eyalete öder, bizim gelirimiz değil (gelirden düşülür, ayrı gösterilmez)
  // buyer_fee: alıcıdan alınan ek vergi/ücret; Etsy hepsini "Duties, fees, and taxes" altında satıştan düşer
  if (/sales_tax|sales tax|buyer_fee|\bvat\b|\bgst\b/.test(t)) return "vergi";
  // prolist = Etsy Ads, offsite_ads_fee = Offsite Ads
  if (/prolist|ads|advertis|promoted|offsite/.test(t) && !/offsite.*refund/.test(t)) return l.amount < 0 ? "reklam" : "kesinti";
  // müşteri iadesi sadece REFUND_GROSS (ve itirazlar); diğer *refund* kayıtları Etsy'nin geri verdiği ücretlerdir (kesinti)
  if (/refund_gross|chargeback|reversal|\bcase\b/.test(t)) return "iade";
  if (/refund/.test(t)) return "kesinti";
  // satış: brüt ödeme (PAYMENT_GROSS = indirim sonrası ürün + kargo + vergi); billing_payment gibi fatura ödemeleri satış değil
  if (l.amount > 0 && /payment_gross|\bsale\b|^sale/.test(t)) return "satis";
  return "kesinti"; // işlem / ödeme işleme / ilan / vergi / Etsy Plus vb. (+ olanlar geri iade edilen kesintidir)
}

/** Dönem içindeki harici giderler: aylık tekrar edenler her ayın aynı gününe yayılır. USD'ye çevrilmiş tutar döner. */
export function expandExpenses(list: Expense[], from: string, to: string, usdTry: number) {
  const out: (Expense & { usd: number; date: string })[] = [];
  for (const e of list) {
    const usd = e.currency === "USD" ? e.amount : e.amount / (usdTry || 1);
    if (!e.recurring) {
      if (e.day >= from && e.day <= to) out.push({ ...e, usd, date: e.day });
      continue;
    }
    const d0 = new Date(e.day + "T12:00:00Z");
    for (let k = 0; k < 120; k++) {
      const d = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + k, Math.min(d0.getUTCDate(), 28), 12));
      const s = d.toISOString().slice(0, 10);
      if (s > to) break;
      if (s >= from) out.push({ ...e, usd, date: s });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}

export type ListingProfit = { listing_id: number; title: string; qty: number; revenue: number; cost: number; fees: number; ads: number; refunds: number; net: number; orders: number; firstSale: string; suggestion: string };

/** İlan bazında kâr: gelir − üretim maliyeti − Etsy kesintisi − reklam − iade. Sipariş bazlı tutarlar ilanlara fiyat payına göre dağıtılır. */
export function listingProfit(tx: TxRow[], ledger: LedgerRow[], costs: CostRow[], adSpend: Record<number, number>, scale = 1): ListingProfit[] {
  const byReceipt = new Map<string, TxRow[]>();
  for (const t of tx) {
    const k = String(t.receipt_id);
    byReceipt.set(k, [...(byReceipt.get(k) ?? []), t]);
  }
  const m = new Map<number, ListingProfit>();
  const get = (t: TxRow) => {
    const id = t.listing_id ?? 0;
    let p = m.get(id);
    if (!p) {
      p = { listing_id: id, title: t.title, qty: 0, revenue: 0, cost: 0, fees: 0, ads: 0, refunds: 0, net: 0, orders: 0, firstSale: t.created_at, suggestion: "" };
      m.set(id, p);
    }
    return p;
  };
  for (const t of tx) {
    const p = get(t);
    p.qty += t.quantity;
    p.revenue += (t.price * t.quantity + t.shipping) * scale; // scale: liste fiyatından indirim sonrası gerçek tahsilata
    if (t.created_at < p.firstSale) p.firstSale = t.created_at;
  }
  for (const [, list] of byReceipt) for (const id of new Set(list.map((t) => t.listing_id ?? 0))) m.get(id)!.orders++;
  // sipariş tutarını ilanlara paylaştır
  const share = (receipt: string, amount: number, field: "cost" | "fees" | "refunds" | "ads") => {
    const list = byReceipt.get(receipt);
    if (!list?.length) return false;
    const total = list.reduce((s, t) => s + t.price * t.quantity, 0) || list.length;
    for (const t of list) get(t)[field] += amount * ((t.price * t.quantity) / total || 1 / list.length);
    return true;
  };
  for (const c of costs) if (c.receipt_id) share(c.receipt_id, c.cost - c.refund, "cost");
  const txById = new Map(tx.map((t) => [String(t.transaction_id), t]));
  // müşteri iadesi (REFUND_GROSS) sipariş numarası taşımıyor: aynı anda düşen ücret/vergi iadesi kaydından siparişi bul
  const refundTarget = (l: LedgerRow): { tx?: TxRow; receipt?: string } | null => {
    const t0 = new Date(l.created_at).getTime();
    const near = ledger.filter((x) => x !== l && Math.abs(new Date(x.created_at).getTime() - t0) <= 10 * 60_000 && /refund/i.test(x.ledger_type) && !/refund_gross/i.test(x.ledger_type));
    for (const x of near) {
      const rt = x.reference_type.toLowerCase();
      if (rt.includes("transaction") && txById.has(x.reference_id)) return { tx: txById.get(x.reference_id) };
    }
    for (const x of near) if (byReceipt.has(x.reference_id)) return { receipt: x.reference_id };
    return null;
  };
  for (const l of ledger) {
    const k = ledgerKind(l);
    if (k === "satis" || k === "odeme" || k === "vergi") continue;
    const amt = -l.amount; // kesinti pozitif gider olsun
    const rt = l.reference_type.toLowerCase();
    // reklam: Offsite Ads sipariş bazında gelir; Etsy Ads (prolist) ilana bağlı değil, "Reklam yükle" ekran görüntüsünden eklenir
    if (k === "reklam") {
      if (rt.includes("receipt")) share(l.reference_id, amt, "ads");
      continue;
    }
    if (k === "iade" && !rt.includes("transaction") && !rt.includes("receipt")) {
      const tg = refundTarget(l);
      if (tg?.tx) get(tg.tx).refunds += amt;
      else if (tg?.receipt) share(tg.receipt, amt, "refunds");
      continue;
    }
    const field = k === "iade" ? "refunds" : "fees";
    if (rt.includes("transaction") && txById.has(l.reference_id)) get(txById.get(l.reference_id)!)[field] += amt;
    else if (rt.includes("receipt") || rt.includes("order")) share(l.reference_id, amt, field);
    else if (rt.includes("listing")) {
      const p = m.get(Number(l.reference_id));
      if (p) p[field] += amt;
    }
  }
  for (const [id, spend] of Object.entries(adSpend)) {
    const p = m.get(Number(id));
    if (p) p.ads += spend;
  }
  const out = [...m.values()].filter((p) => p.listing_id);
  for (const p of out) {
    p.net = p.revenue - p.cost - p.fees - p.ads - p.refunds;
    const perSale = p.qty ? p.net / p.qty : 0;
    const days = (Date.now() - new Date(p.firstSale).getTime()) / 86_400_000;
    // öneriler (fiyata panel asla dokunmaz)
    if (p.ads > 0 && p.net < 0) p.suggestion = "⚠ Reklam kârı yiyor: kelimeleri kontrol et";
    else if (p.refunds > 0) p.suggestion = "↩ İade var: tasarım / beden tablosunu kontrol et";
    else if (p.qty >= 2 && perSale >= 3) p.suggestion = "💡 Fiyat testi zamanı: indirimi biraz düşür ya da +$1 dene, 14 gün izle";
    else if (p.qty === 1 && days < 14) p.suggestion = "İlk satış · 14 gün bekle";
    else if (perSale > 0 && perSale < 3) p.suggestion = "Kâr satış başı $3'ün altında: fiyatı kontrol et";
  }
  return out.sort((a, b) => b.net - a.net);
}
