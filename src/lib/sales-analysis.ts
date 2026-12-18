import "server-only";
import { cleanStoreName, type PodbulOrder } from "@/lib/podbul";

export type Count = { key: string; now: number; prev: number; img?: string | null; lastAt?: string | null; store?: string };

const DAY = 86400_000;

function bump(m: Map<string, Count>, key: string, inNow: boolean, extra?: Partial<Count>) {
  if (!key) return;
  const c = m.get(key) ?? { key, now: 0, prev: 0 };
  if (inNow) c.now++;
  else c.prev++;
  if (extra?.img && !c.img) c.img = extra.img;
  if (extra?.lastAt && (!c.lastAt || extra.lastAt > c.lastAt)) c.lastAt = extra.lastAt;
  if (extra?.store) c.store = extra.store;
  m.set(key, c);
}

const top = (m: Map<string, Count>, n: number) =>
  [...m.values()].sort((a, b) => b.now - a.now || b.prev - a.prev).slice(0, n);

/** Son `days` gün ile ondan önceki aynı uzunluktaki dönemi karşılaştırır (iptaller hariç, ürün adedi bazında) */
export function analyzeSales(orders: PodbulOrder[], days = 30, now = Date.now(), store?: string) {
  const only = store?.trim().toLowerCase();
  const nowStart = now - days * DAY;
  const prevStart = now - 2 * days * DAY;
  const stores = new Map<string, Count>();
  const products = new Map<string, Count>();
  const colors = new Map<string, Count>();
  const sizes = new Map<string, Count>();
  const skus = new Map<string, Count>();
  const weeks = new Array(12).fill(0) as number[];
  let ordersNow = 0;
  let ordersPrev = 0;
  let unitsNow = 0;
  let unitsPrev = 0;

  for (const o of orders) {
    if (o.orderStatus === "Canceled" || !o.orderCreatedDate) continue;
    if (only && cleanStoreName(o.storeName).toLowerCase() !== only) continue;
    const t = new Date(o.orderCreatedDate).getTime();
    const w = Math.floor((now - t) / (7 * DAY));
    if (w >= 0 && w < 12) weeks[11 - w]++;
    if (t < prevStart) continue;
    const inNow = t >= nowStart;
    if (inNow) ordersNow++;
    else ordersPrev++;
    const store = cleanStoreName(o.storeName);
    bump(stores, store, inNow);
    for (const it of o.expense?.expenseItems ?? []) {
      const q = Math.max(1, it.quantity || 1);
      for (let i = 0; i < q; i++) {
        if (inNow) unitsNow++;
        else unitsPrev++;
        const g = (it.garmentName ?? "").trim();
        const b = (it.brand ?? "").trim();
        bump(products, (b && !g.toLowerCase().startsWith(b.toLowerCase()) ? `${b} ${g}` : g || b) || "Bilinmiyor", inNow);
        if (it.color) bump(colors, it.color, inNow);
        if (it.size) bump(sizes, it.size, inNow);
        if (it.sku) bump(skus, it.sku, inNow, { img: it.mockupImageUrl, lastAt: o.orderCreatedDate, store });
      }
    }
  }

  return {
    days,
    ordersNow,
    ordersPrev,
    unitsNow,
    unitsPrev,
    weeks,
    stores: top(stores, 20),
    products: top(products, 12),
    colors: top(colors, 15),
    sizes: top(sizes, 10),
    skus: top(skus, 24),
  };
}
