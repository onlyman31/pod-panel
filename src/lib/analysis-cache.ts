import "server-only";

/**
 * Mağaza analizi sayfasının hesaplanmış verisi 5 dakika hatırlanır (Ercan: "her şey çok takılıyor").
 * Veri değişince (Etsy'den çekim, yeni sipariş, düzeltme, veri yükleme, kapak kontrolü, rozet) "sürüm" değişir ve
 * hafıza kullanılmaz; ayrıca yazan işlemler clearAnalysisCache() çağırır.
 */
type Entry = { at: number; version: string; props: unknown };
const TTL = 5 * 60_000;
const g = globalThis as unknown as { __analysisCache?: Map<string, Entry> };
const cache = (g.__analysisCache ??= new Map());

export function getAnalysisCache<T>(key: string, version: string): T | null {
  const e = cache.get(key);
  if (!e || e.version !== version || Date.now() - e.at > TTL) return null;
  return e.props as T;
}

export function setAnalysisCache(key: string, version: string, props: unknown) {
  cache.set(key, { at: Date.now(), version, props });
  // eski kayıtlar birikmesin
  if (cache.size > 40) for (const [k, v] of cache) if (Date.now() - v.at > TTL) cache.delete(k);
}

export function clearAnalysisCache() {
  cache.clear();
}
