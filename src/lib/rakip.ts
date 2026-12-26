/** Rakip mağaza (eRank "Shop listings" CSV) yardımcıları */
export type RakipRow = { listing_id: number; shop: string; title: string; tags: string[]; views: number; favorites: number; est_sales: number; daily_views: number; age_days: number | null; price: number | null };

/** Tırnaklı alanları doğru bölen küçük CSV okuyucu */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      if (row.some((x) => x.trim())) out.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim())) out.push(row);
  return out;
}

const num = (s: string | undefined) => Number(String(s ?? "").replace(/[^\d.]/g, "")) || 0;

/** eRank CSV → satırlar. Sütun adlarına göre okur (sıra değişse de çalışır). */
export function rakipFromCsv(text: string, shop: string): { rows: RakipRow[]; error?: string } {
  const t = parseCsv(text.replace(/^\uFEFF/, ""));
  if (t.length < 2) return { rows: [], error: "Dosyada satır yok." };
  const h = t[0].map((x) => x.trim().toUpperCase());
  const col = (...names: string[]) => h.findIndex((x) => names.includes(x));
  const iT = col("LISTING", "TITLE"), iTags = col("TAGS"), iId = col("LISTING ID"), iV = col("TOTAL VIEWS", "VIEWS"), iF = col("FAVORITES"), iS = col("EST. SALES", "EST SALES", "SALES"), iP = col("PRICE"), iA = col("LISTING AGE", "AGE"), iD = col("DAILY VIEWS");
  if (iT < 0 || iTags < 0 || iId < 0) return { rows: [], error: "Bu dosya eRank mağaza ilan listesine benzemiyor (LISTING, TAGS, LISTING ID sütunları yok)." };
  const rows: RakipRow[] = [];
  const seen = new Set<number>();
  for (const r of t.slice(1)) {
    const id = num(r[iId]);
    if (!id || seen.has(id)) continue; // aynı ilan iki kez geldiyse bir kez sayılır
    seen.add(id);
    rows.push({
      listing_id: id,
      shop,
      title: (r[iT] ?? "").trim().slice(0, 300),
      tags: [...new Set((r[iTags] ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean))].slice(0, 13),
      views: num(r[iV]),
      favorites: num(r[iF]),
      est_sales: num(r[iS]),
      daily_views: num(r[iD]),
      age_days: iA >= 0 ? num(r[iA]) || null : null,
      price: iP >= 0 ? num(r[iP]) || null : null,
    });
  }
  return { rows };
}

/** Kazanan ilan: satışı olan ya da günde 10+ görüntülenen */
export const isWinner = (r: Pick<RakipRow, "est_sales" | "daily_views">) => r.est_sales >= 10 || r.daily_views >= 10;

/** Kazananların başlık kalıbı özeti */
export function titlePattern(rows: RakipRow[]) {
  const w = rows.filter(isWinner);
  if (!w.length) return null;
  const len = Math.round(w.reduce((s, r) => s + r.title.length, 0) / w.length);
  let ccStart = 0, ccEnd = 0, ccNone = 0;
  const firstEnd: Record<string, number> = {};
  const words: Record<string, number> = {};
  for (const r of w) {
    const t = r.title.toLowerCase();
    const i = t.indexOf("comfort colors");
    if (i < 0) ccNone++; else if (i < 25) ccStart++; else ccEnd++;
    const fe = (r.title.split(",")[0].trim().split(/\s+/).pop() ?? "").toLowerCase();
    firstEnd[fe] = (firstEnd[fe] ?? 0) + 1;
    for (const x of new Set(t.split(/[^a-z']+/).filter((x) => x.length > 3))) words[x] = (words[x] ?? 0) + 1;
  }
  const top = (m: Record<string, number>, n: number) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n);
  return { winners: w.length, len, ccStart, ccEnd, ccNone, firstEnd: top(firstEnd, 3), words: top(words, 12).filter(([k]) => !["comfort", "colors"].includes(k)) };
}
