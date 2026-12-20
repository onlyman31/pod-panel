// Tarayıcıda da çalışan saf SEO yardımcıları (puan kartı, malzemeler)
import type { SeoResult } from "./seo";

const normKw = (s: string) => s.toLowerCase().replace(/[^a-z0-9' &-]+/g, " ").replace(/\s+/g, " ").trim();

/** Etsy "Malzemeler" alanı (her ilanda aynı) */
export const MATERIALS = ["Comfort Colors 1717", "Comfort Colors 6014", "100% ring-spun cotton", "Garment-dyed cotton", "Water-based ink"];

const TITLE_STOP = new Set(["and", "for", "the", "a", "an", "of", "with", "in", "on", "to", "&"]);
/** Başlıkta birden fazla geçen kelimeler (küçük bağlaçlar hariç) */
export function repeatedWords(title: string) {
  const seen = new Map<string, number>();
  for (const w of title.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(Boolean)) {
    if (TITLE_STOP.has(w)) continue;
    seen.set(w, (seen.get(w) ?? 0) + 1);
  }
  return [...seen].filter(([, n]) => n > 1).map(([w]) => w);
}

/** Açıklamada etiketlerden kaçı geçiyor */
export function tagsInText(text: string, tags: string[]) {
  const t = " " + normKw(text) + " ";
  return tags.filter((k) => t.includes(" " + normKw(k) + " "));
}

/** Etsy SEO puanı (Ercan'ın kullandığı puan kartının kuralları) */
export function seoScore(seo: SeoResult | null, images: number) {
  const title = seo?.title ?? "";
  const tags = (seo?.tags ?? []).map((t) => t.k);
  const desc = seo?.description ?? "";
  const rep = repeatedWords(title);
  const used = tagsInText(desc, tags).length;
  const words = desc.split(/\s+/).filter(Boolean).length;
  const mats = seo?.materials?.length ?? 0;
  const longTail = tags.filter((k) => k.includes(" ")).length;
  type C = { label: string; state: "ok" | "warn" | "bad"; info: string };
  const checks: C[] = [
    { label: "Başlık uzunluğu", state: title.length >= 70 && title.length <= 140 ? "ok" : title.length ? "warn" : "bad", info: `${title.length}/140 karakter` },
    { label: "Kelime tekrarı yok", state: rep.length ? "warn" : "ok", info: rep.length ? `Tekrar: ${rep.join(", ")}` : "Tekrar yok" },
    { label: "Etiketler dolu", state: tags.length >= 13 ? "ok" : tags.length >= 8 ? "warn" : "bad", info: `${tags.length}/13` },
    { label: "Etiket çeşitliliği", state: longTail >= 10 ? "ok" : "warn", info: `${longTail} long-tail etiket` },
    { label: "Açıklama uzunluğu", state: words >= 300 ? "ok" : words >= 150 ? "warn" : "bad", info: `${words} kelime` },
    { label: "Açıklamada keyword", state: used >= 7 ? "ok" : used >= 3 ? "warn" : "bad", info: `${used}/${tags.length || 13} etiket kullanıldı` },
    { label: "Görseller", state: images >= 10 ? "ok" : images >= 5 ? "warn" : "bad", info: `${images} görsel` },
    { label: "Malzemeler", state: mats > 0 ? "ok" : "bad", info: `${mats} malzeme` },
  ];
  const pts = checks.reduce((a, c) => a + (c.state === "ok" ? 1 : c.state === "warn" ? 0.5 : 0), 0);
  return { score: Math.round((pts / checks.length) * 100), checks };
}
