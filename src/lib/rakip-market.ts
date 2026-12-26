import "server-only";
import { COLORS, colorFromName } from "@/lib/shirt-colors";

/**
 * Etsy linkiyle eklenen rakip ilanın piyasa bilgisi (Ercan'ın kuralları, Aralık 2026):
 * - Kapak tipi rakibinkiyle aynı (manken → manken, katlı → katlı).
 * - Tişört rengi rakibinkiyle aynı: önce mockup listemiz, sonra liste dışı şablonlar; kütüphanede hiç yoksa uyarı.
 * (Fiyat/kanca kuralı 26 Ara 2026'da kaldırıldı: Etsy başka mağazanın varyant fiyatlarını vermiyor.)
 */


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
  /** rakip ilanın etiketleri ve başlığı (SEO bunlara benzer yazılır) */
  tags?: string[];
  title?: string;
  /** rakibin indirim oranı (%), Ercan referans kartına yazar; Etsy bu oranı vermez */
  discount?: number | null;
  note?: string;
};

/**
 * İndirim kuralı (Ercan, 26 Ara 2026 — "birinci yol"): rakip %X indirimdeyse SADECE o ilanda fiyatlar yükseltilir,
 * %X indirimden sonra müşteri yine bizim normal fiyatımızı öder (kâr değişmez). İndirimi Etsy'de kampanya (Sale) olarak Ercan kurar.
 */
export function applyDiscount<T extends { products: { offerings: { price: number }[] }[] }>(inv: T, pct: number | null | undefined): T {
  if (!pct || pct <= 0 || pct >= 90) return inv;
  const k = 1 - pct / 100;
  return {
    ...inv,
    products: inv.products.map((p) => ({ ...p, offerings: p.offerings.map((o) => ({ ...o, price: Math.ceil((o.price / k) * 100) / 100 })) })),
  };
}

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

