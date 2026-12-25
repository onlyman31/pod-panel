// Pod Trend Radar mesajlarını ürünlere ayırır (saf fonksiyon). Mesaj düzeni değişirse boş döner → uyarı.
export type RadarItem = { pos: number; title: string; url: string; favorites: number | null; price: string | null; fav_per_hour: number | null; reviews_7d: number | null; reviews_24h: number | null; first_listed: string | null };

const num = (s: string | undefined) => (s == null ? null : Number(s.replace(/\./g, "").replace(",", ".")));

export function parseRadar(text: string): { items: RadarItem[]; looksLikeRadar: boolean } {
  const looksLikeRadar = /favori/i.test(text) && /(Talep takibi|Yükselen|Pod Trend Radar|ölçüm)/i.test(text);
  const items: RadarItem[] = [];
  // her ürün "N. [Başlık](url)" ya da "N. Başlık" satırıyla başlar
  const blocks = text.split(/\n(?=\s*\d{1,2}\.\s)/);
  for (const b of blocks) {
    const head = b.match(/^\s*(\d{1,2})\.\s+(?:\[([^\]]+)\]\((https?:[^)\s]+)\)|(.+))/);
    if (!head) continue;
    const title = (head[2] ?? head[4] ?? "").replace(/\*+/g, "").trim();
    if (title.length < 6) continue;
    const fav = b.match(/([\d.]+)\s*favori\s*·\s*([^\n]+)/i);
    const speed = b.match(/favori hızı:[^\n]*?→\s*([\d,]+)\s*\/\s*saat/i) ?? b.match(/([\d,]+)\s*saatte\s*\+(\d+)\s*favori/i);
    let fph: number | null = null;
    if (speed && /hızı/i.test(speed[0])) fph = num(speed[1]);
    else if (speed) fph = (num(speed[2]) ?? 0) / Math.max(0.1, num(speed[1]) ?? 1);
    const rev = b.match(/önceki 7 günde\s*(\d+)\s*ürün\s*yorumu[^\n]*?önceki 24 saatte\s*(\d+)/i);
    const first = b.match(/İlk yayın:\s*([\d.]+)/i);
    items.push({
      pos: Number(head[1]),
      title,
      url: head[3] ?? "",
      favorites: fav ? num(fav[1]) : null,
      price: fav ? fav[2].trim().slice(0, 30) : null,
      fav_per_hour: fph != null && Number.isFinite(fph) ? Math.round(fph * 10) / 10 : null,
      reviews_7d: rev ? Number(rev[1]) : null,
      reviews_24h: rev ? Number(rev[2]) : null,
      first_listed: first ? first[1] : null,
    });
  }
  return { items, looksLikeRadar };
}
