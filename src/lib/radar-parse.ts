// Pod Trend Radar mesajlarını ayıklar (saf fonksiyon). İki tür mesaj var:
//  1) "Talep takibi / Yükselen ürünler" → ürünler (favori, hız, yorum)
//  2) "POD TREND FIRSATI" kartları → konular (radar kararı, Etsy sinyali, POD uyumu, ne tasarlanabilir)
// Mesaj düzeni değişirse boş döner → panel uyarı gönderir.
export type RadarItem = {
  kind: "urun" | "konu";
  pos: number;
  title: string;
  url: string;
  favorites: number | null;
  price: string | null;
  fav_per_hour: number | null;
  reviews_7d: number | null;
  reviews_24h: number | null;
  first_listed: string | null;
  verdict: string | null;
  interest: string | null;
  speed: string | null;
  etsy_signal: string | null;
  pod_fit: string | null;
  idea: string | null;
};

const num = (s: string | undefined) => (s == null ? null : Number(s.replace(/\./g, "").replace(",", ".")));
const blank = { url: "", favorites: null, price: null, fav_per_hour: null, reviews_7d: null, reviews_24h: null, first_listed: null, verdict: null, interest: null, speed: null, etsy_signal: null, pod_fit: null, idea: null };

export function parseRadar(raw: string): { items: RadarItem[]; looksLikeRadar: boolean } {
  const text = raw.replace(/\*\*|__/g, "");
  const items: RadarItem[] = [];
  const isProducts = /Yükselen ürünler|Talep takibi/i.test(text) && /favori/i.test(text);
  const isTopic = /POD TREND FIRSATI/i.test(text);
  if (isProducts) {
    for (const b of text.split(/\n(?=\s*\d{1,2}\.\s)/)) {
      const head = b.match(/^\s*(\d{1,2})\.\s*(?:\[([^\]]+)\]\((https?:[^)\s]+)\)|(.+))/);
      if (!head) continue;
      const title = (head[2] ?? head[4] ?? "").trim();
      if (title.length < 6) continue;
      const fav = b.match(/([\d.]+)\s*favori\s*·\s*([^\n]+)/i);
      const hiz = b.match(/favori hızı:[^\n]*?→\s*([\d,]+)\s*\/\s*saat/i);
      const son = b.match(/([\d,]+)\s*saatte\s*\+(\d+)\s*favori/i);
      const fph = hiz ? num(hiz[1]) : son ? (num(son[2]) ?? 0) / Math.max(0.1, num(son[1]) ?? 1) : null;
      const rev = b.match(/önceki 7 günde\s*(\d+)\s*ürün\s*yorumu[^\n]*?önceki 24 saatte\s*(\d+)/i);
      const first = b.match(/İlk yayın:\s*([\d.]+)/i);
      items.push({
        ...blank,
        kind: "urun",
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
  } else if (isTopic) {
    const lines = text.split("\n").map((l) => l.trim());
    const i = lines.findIndex((l) => /POD TREND FIRSATI/i.test(l));
    const topic = lines.slice(i + 1).find((l) => l.length > 0) ?? "";
    const val = (re: RegExp) => {
      const m = text.match(re);
      return m ? m[1].replace(/^[^\p{L}\p{N}]+/u, "").trim().slice(0, 400) : null;
    };
    if (topic && topic.length <= 200)
      items.push({
        ...blank,
        kind: "konu",
        pos: 0,
        title: topic,
        verdict: val(/Radar Kararı:\s*([^\n]+)/i),
        interest: val(/İnternet ilgisi:\s*([^\n]+)/i),
        speed: val(/Trend hızı:\s*([^\n]+)/i),
        etsy_signal: val(/Etsy:\s*([^\n]+)/i),
        pod_fit: val(/POD uyumu:\s*([^\n]+)/i),
        idea: val(/Ne tasarlanabilir\?\s*([^\n]+)/i),
      });
  }
  return { items, looksLikeRadar: isProducts || isTopic };
}
