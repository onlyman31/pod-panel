/** İstemcide gösterilen rakip piyasa bilgisi (rakip-market.ts RakipMarket'in alt kümesi) */
export type RakipMarketView = {
  hook: { size: string | null; color: string | null; price: number; shirt: boolean; label: string } | null;
  bySize: Record<string, number>;
  cover?: { kind: string; color: string | null; worst: string | null };
  match?: { where: "liste" | "kutuphane" | "yok"; template: string | null; color: string | null };
  discount?: number | null;
  note?: string;
};
