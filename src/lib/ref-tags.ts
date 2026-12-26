import "server-only";

/** Rakibin sweatshirt/hoodie/sweater etiketleri bizim ürünümüze (tişört) çevrilir: "love sweatshirt" → "love shirt" */
export const toShirt = (t: string) =>
  t
    .replace(/\b(sweat ?shirts?|hoodies?|hoody|sweaters?|crew ?necks?|pullovers?|jumpers?)\b/g, (m) => (m.endsWith("s") ? "shirts" : "shirt"))
    .replace(/\bshirt shirt\b/g, "shirt")
    .replace(/\s+/g, " ")
    .trim();

/** Referans Etsy ilanının etiketleri + başlığı (resmî API). Kayıtlıysa oradan, değilse ilan numarasından okunur. */
export async function refListing(sourceUrl: string | null | undefined, market: { tags?: string[]; title?: string } | null | undefined) {
  if (market?.tags?.length) return { tags: market.tags, title: market.title ?? "", fetched: false };
  const lid = sourceUrl?.match(/etsy\.com\/(?:[a-z-]+\/)?listing\/(\d{6,})/i)?.[1];
  if (!lid) return null;
  try {
    const { etsyFetch } = await import("@/lib/etsy");
    const l = await etsyFetch<{ title?: string; tags?: string[] }>(`/listings/${lid}`);
    return { tags: l.tags ?? [], title: l.title ?? "", fetched: true };
  } catch {
    return null;
  }
}
