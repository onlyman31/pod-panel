// Başlık kuralı (saf fonksiyon, test edilebilir):
// [Custom Name] [ana kelimeler + slogan], Comfort Colors <etiket>, <etiket>, ...
// - etiketler AYNEN geçer (puan kartı: en az 3), en çok aranan önce
// - hiçbir kelime iki kez geçmez, en fazla 140 karakter
// - en çok aranan ana kelimeler (mothman, cryptid…) asla düşmez
import { repeatedWords } from "./seo-score";

export type RuleTag = { k: string; searches: number };
// tişört başlığına başka ürün türü girmez (mug, poster, decor…)
const OTHER_PRODUCT = /\b(mugs?|cups?|tumblers?|posters?|decor|ornaments?|stickers?|canvas|blankets?|pillows?|cards?|signs?|prints?|hoodies?|sweatshirts?|sweaters?|jumpers?|crewnecks?|tanks?|totes?|hats?|socks|onesies?|bodysuits?|wall)\b/i;
const tc = (x: string) => x.replace(/\b[a-z]/g, (c) => c.toUpperCase());
const words = (t: string) => t.toLowerCase().split(/[^a-z0-9']+/).filter(Boolean);
export const tagsInTitle = (t: string, tags: RuleTag[]) => tags.filter((x) => (" " + t.toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ").includes(" " + x.k + " ")).length;

export function buildRuleTitle(o: { tags: RuleTag[]; mustWords: string[]; pre: string; hookCands: string[][]; okWord: (w: string) => boolean; usedLeads?: string[]; fillers?: string[]; lead?: string }): string {
  const { tags, pre } = o;
  // ana kelime (mevcut ilanın baş kelimesi): başlık hep bununla başlar
  const leadSeg = o.lead ? tc(o.lead) : "";
  const head0 = leadSeg ? [leadSeg] : [];
  const must = o.mustWords.map((w) => w.toLowerCase());
  const touches = (k: string) => must.some((w) => words(k).includes(w));
  const ordered = [...tags].filter((x) => x.k !== "comfort colors" && x.k !== (o.lead ?? "").toLowerCase() && !OTHER_PRODUCT.test(x.k)).sort((a, b) => Number(touches(b.k)) - Number(touches(a.k)) || b.searches - a.searches);
  const cc = ordered.find((x) => /^comfort colors /.test(x.k));
  const joinAll = (head: string, ss: string[]) => (head ? [head, ...ss] : ss).join(", ");
  const fill = (list: RuleTag[]) => {
    const out: string[] = [];
    for (const x of list) {
      const seg = out.length === 0 && !/^comfort colors/.test(x.k) ? `Comfort Colors ${tc(x.k)}` : tc(x.k);
      const cand = joinAll(pre, [...head0, ...out, seg]);
      if (cand.length > 140 || repeatedWords(cand).length) continue;
      out.push(seg);
    }
    return out;
  };
  // iki yol dene: "Comfort Colors Shirt" etiketiyle başla / onsuz başla ("… shirt" etiketlerini engelliyorsa) → daha çok etiket sığanı seç
  const a = fill(cc ? [cc, ...ordered.filter((y) => y !== cc)] : ordered);
  const b = cc ? fill(ordered.filter((y) => y !== cc)) : a;
  const segs: string[] = b.length > a.length ? b : a;
  const body = () => segs.join(", ");
  const used = () => new Set(words(`${pre} ${leadSeg} ${body()}`));
  // slogan: aday cümlenin kullanılmamış sözcüklerinden oluşan İLK BİTİŞİK parça (en az 2, en fazla 4 sözcük) — cümle bozulmaz
  let extra: string[] = [];
  for (const cand of o.hookCands) {
    let run: string[] = [];
    for (const w of cand) {
      const ok = !/^(custom|personali[sz]ed|name|photo)$/i.test(w) && !OTHER_PRODUCT.test(w) && !used().has(w.toLowerCase()) && o.okWord(w) && !run.some((v) => v.toLowerCase() === w.toLowerCase());
      if (ok) run.push(w);
      else if (run.length >= 2) break;
      else run = [];
      if (run.length === 4) break;
    }
    if (run.length >= 2) {
      extra = run;
      break;
    }
  }
  // etiketlerle ve sloganla girmeyen ana kelimeler sloganın arkasına (asla atılmaz)
  const stem = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w).toLowerCase();
  const have = new Set([...used(), ...extra.map((v) => v.toLowerCase())].map(stem));
  const missMust: string[] = [];
  for (const w of must) {
    if (have.has(stem(w)) || OTHER_PRODUCT.test(w)) continue;
    have.add(stem(w));
    missMust.push(tc(w));
  }
  // kişiye özel etiket (Custom Name…) varsa başa alınır
  const ci = segs.findIndex((x) => /^(custom|personali[sz]ed) /i.test(x));
  if (!pre && ci > 0) segs.unshift(...segs.splice(ci, 1));
  // slogan yoksa eksik ana kelimeler tek başına başa değil, sona ayrı parça olarak gelir
  let tail = !(extra.length || pre) ? missMust.join(" ") : "";
  const make = () => {
    if (leadSeg) {
      const slogan = [...extra, ...missMust].join(" ");
      const first = pre ? `${pre} ${leadSeg}` : leadSeg;
      return joinAll("", [first, ...segs.slice(0, 1), ...(slogan ? [slogan] : []), ...segs.slice(1)]);
    }
    return extra.length || pre ? joinAll([pre, ...extra, ...missMust].filter(Boolean).join(" "), segs) : joinAll("", tail ? [...segs, tail] : segs);
  };
  if (leadSeg) tail = "";
  let t = make();
  // sığdır: önce slogan sözcükleri, sonra en az aranan etiket çıkar (en az 3 etiket kalır)
  while (t.length > 140 || repeatedWords(t).length) {
    if (extra.length > 2) extra = extra.slice(0, -1);
    else if (extra.length) extra = [];
    else if (segs.length > 3) segs.pop();
    else break;
    t = make();
  }
  // Başlık kısa kaldıysa (110'dan az): tasarımı anlatan ek ifadeler eklenir (tekrarsız, başka ürün adı yok, en az 2 sözcük)
  for (const f of o.fillers ?? []) {
    if (t.length >= 110) break;
    const ws = f.split(/\s+/).filter((w) => w && /^[a-z0-9'&-]+$/i.test(w) && !OTHER_PRODUCT.test(w) && o.okWord(w) && !words(t).includes(w.toLowerCase()) && !/^(comfort|colors?|shirts?|tees?|t-?shirts?|tshirts?|gifts?|and|for|with|the|a)$/i.test(w));
    const uniq = ws.filter((w, i) => ws.findIndex((v) => v.toLowerCase() === w.toLowerCase()) === i).slice(0, 4);
    if (uniq.length < 2) continue;
    // tek kalan ana kelime (ör. "Merry") ilk ek ifadenin başına yapışır, tek başına durmaz
    const base = tail && t.endsWith(`, ${tc(tail)}`) ? t.slice(0, -(tc(tail).length + 2)) : t;
    const phrase = tail && base !== t ? `${tc(tail)} ${uniq.join(" ")}` : uniq.join(" ");
    const cand = `${base}, ${phrase}`;
    if (cand.length <= 140 && !repeatedWords(cand).length) {
      t = cand;
      if (base !== t) tail = "";
    }
  }
  // Tek başına kalan kelime ("…, Fox, …" / "…, Animal") okunuşu bozar (Ercan, 30 Ara 2026):
  // önce etiket olmayan bir ek ifadenin sonuna eklenir ("Respect Locals Fox"), olmazsa "…Tee/Shirt" ile biten bir etiketin önüne
  // ("Animal Forest Graphic Tee"); ana kelime değilse ve yer yoksa çıkarılır.
  {
    const isTagSeg = (x: string) => tags.some((g) => g.k === x.toLowerCase().replace(/^comfort colors /, ""));
    const fixLone = (title: string) => {
      const parts = title.split(", ");
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (p.split(" ").length !== 1 || (i === 0 && leadSeg)) continue;
        const w = p;
        const rest = parts.filter((_, j) => j !== i);
        const tries: string[][] = [];
        rest.forEach((q, j) => {
          if (!isTagSeg(q) && !/comfort colors/i.test(q) && q.split(" ").length >= 2 && !(j === 0 && leadSeg)) tries.push(rest.map((x, k) => (k === j ? `${x} ${w}` : x)));
        });
        rest.forEach((q, j) => {
          if (/\b(tee|shirt)s?$/i.test(q) && !/comfort colors/i.test(q) && !(j === 0 && leadSeg)) tries.push(rest.map((x, k) => (k === j ? `${w} ${x}` : x)));
        });
        const ok = tries.map((x) => x.join(", ")).find((x) => x.length <= 140 && !repeatedWords(x).length);
        if (ok) return fixLone(ok);
        if (!must.includes(w.toLowerCase())) return fixLone(rest.join(", "));
      }
      return title;
    };
    t = fixLone(t);
  }
  // Aynı seriden ilanlar aynı sözle başlamasın (her aramada biz olalım): başlangıç doluysa sırayı değiştir
  const lead = (x: string) => x.toLowerCase().split(/[ ,]+/).slice(0, 3).join(" ");
  const taken = new Set(o.usedLeads ?? []);
  if (!leadSeg && taken.size && taken.has(lead(t))) {
    const head = extra.length || pre ? [pre, ...extra, ...missMust].filter(Boolean).join(" ") : missMust.join(" ");
    const variants: string[] = [];
    for (let i = 0; i < segs.length; i++) {
      const rot = [...segs.slice(i), ...segs.slice(0, i)];
      variants.push(joinAll(pre && i === 0 ? head : "", pre ? rot : [head, ...rot].filter(Boolean)));
      if (head) variants.push(joinAll("", [...rot.slice(0, 1), head, ...rot.slice(1)]));
    }
    const v = variants.find((x) => x.length <= 140 && !repeatedWords(x).length && !taken.has(lead(x)) && (!pre || x.startsWith(pre)) && /comfort colors/i.test(x.split(" ").slice(0, 8).join(" ")));
    if (v) t = v;
  }
  return tc(t);
}

/** Rakiplerden öğrenilen kalıp: "Comfort Colors" başlığın sonuna. Tek başına kalan "Shirt/Tee" parçası atılır. Sığmazsa başlık değişmez. */
export function moveCcToEnd(title: string): string {
  if (!/comfort colors/i.test(title)) return title;
  const parts = title
    .split(",")
    .map((p) => p.replace(/comfort colors/gi, " ").replace(/\s+/g, " ").trim())
    .filter((p) => p && !/^(shirts?|tees?|t-?shirts?)$/i.test(p));
  const t = `${parts.join(", ")} Comfort Colors`;
  return t.length <= 140 ? t : title;
}
