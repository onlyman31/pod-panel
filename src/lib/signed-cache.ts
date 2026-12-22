import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * İmzalı adresleri bir süre aynı tutar: her sayfa yenilemede yeni adres üretilince tarayıcı
 * görselleri baştan indiriyor (kartlar boş görünüp tek tek doluyordu). Aynı adres = tarayıcı önbelleği.
 */
const TTL = 3600; // saniye
const MIN_LEFT = 15 * 60 * 1000; // en az 15 dk ömrü kalan adres yeniden kullanılır
const cache = new Map<string, { url: string; until: number }>();

export async function signedUrls(
  supabase: SupabaseClient,
  bucket: string,
  paths: string[],
  opts?: { download?: boolean },
): Promise<{ path: string; signedUrl: string | null }[]> {
  // görüntüleme adresleri: sabit /api/img adresi (tarayıcı önbelleği her sunucu örneğinde çalışır)
  // sunucuda imza beklemeden anında döner (indirme bağlantıları da &d=1 ile aynı yoldan)
  if (bucket === "designs" || bucket === "mockups")
    return paths.map((p) => ({ path: p, signedUrl: p ? `/api/img?b=${bucket}&p=${encodeURIComponent(p)}${opts?.download ? "&d=1" : ""}` : null }));
  const now = Date.now();
  const key = (p: string) => `${bucket}|${opts?.download ? "d" : "v"}|${p}`;
  const miss = [...new Set(paths.filter((p) => p && !((cache.get(key(p))?.until ?? 0) - now > MIN_LEFT)))];
  if (miss.length) {
    const { data } = await supabase.storage.from(bucket).createSignedUrls(miss, TTL, opts?.download ? { download: true } : undefined);
    for (const d of data ?? []) if (d.path && d.signedUrl) cache.set(key(d.path), { url: d.signedUrl, until: now + TTL * 1000 });
    if (cache.size > 20000) for (const [k, v] of cache) if (v.until < now + MIN_LEFT) cache.delete(k);
  }
  return paths.map((p) => ({ path: p, signedUrl: cache.get(key(p))?.url ?? null }));
}
