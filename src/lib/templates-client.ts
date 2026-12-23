"use client";

/**
 * "Mockup seç" şablon listesi: tarayıcıda 10 dk saklanır, böylece pencere anında açılır.
 * Panel açıkken arka planda tazelenir (sunucu da "uyumaz", ilk açılışta 10 sn beklemez).
 */
type Resp = { ok?: boolean; templates?: unknown[]; listTotals?: Record<string, number>; error?: string };
const cache = new Map<string, { at: number; p: Promise<Resp> }>();
const TTL = 10 * 60_000;

export function loadTemplates(product: string, fresh = false): Promise<Resp> {
  const hit = cache.get(product);
  if (!fresh && hit && Date.now() - hit.at < TTL) return hit.p;
  const p = fetch(`/api/mockups/templates?product=${encodeURIComponent(product)}`)
    .then((r) => r.json() as Promise<Resp>)
    .catch(() => ({ ok: false, error: "Şablonlar alınamadı." }));
  // hatalı cevap saklanmaz
  p.then((r) => {
    if (!r?.ok) cache.delete(product);
  });
  cache.set(product, { at: Date.now(), p });
  return p;
}
