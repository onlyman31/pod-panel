export type AliasRule = {
  id: string;
  store: string;
  keywords: string;
  alias: string;
  note: string;
  design_file_id?: string;
  design_name?: string;
};

const norm = (s: string) =>
  s
    .toLocaleLowerCase("tr-TR")
    .replace(/[_\-·,/:()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function splitKeywords(k: string) {
  return k
    .split(",")
    .map((x) => norm(x))
    .filter(Boolean);
}

/**
 * Siparişin metninde (ürün + seçenekler) kuralın TÜM anahtar kelimeleri geçiyorsa eşleşir.
 * Mağazaya özel kural, genel kuraldan önce gelir; daha çok anahtar kelimeli kural öncelikli.
 */
export function findAlias(rules: AliasRule[], store: string, text: string): AliasRule | null {
  const hay = " " + norm(text) + " ";
  const candidates = rules
    .filter((r) => !r.store || r.store === store)
    .map((r) => ({ r, kws: splitKeywords(r.keywords) }))
    .filter(({ kws }) => kws.length > 0 && kws.every((k) => hay.includes(" " + k + " ")))
    .sort((a, b) => Number(!!b.r.store) - Number(!!a.r.store) || b.kws.length - a.kws.length);
  return candidates[0]?.r ?? null;
}
