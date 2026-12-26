/** Düzeltme takibi: Düzelt sayfasından yapılan değişikliğin öncesi ve sonrası karşılaştırılır. */
export type FixRes = "bekle" | "iyi" | "ayni" | "kotu";
export type FixTrack = { at: string; kinds: string[]; res: FixRes; info: string; since?: { sales: number; views: number | null; favs: number | null } };

const DAY = 86_400_000;
const KIND_TR: Record<string, string> = { metin: "başlık/etiket", gorsel_sira: "görsel sırası", gorsel_ekle: "görsel eklendi", gorsel_sil: "görsel silindi" };

/**
 * Son düzeltmeden sonraki günler (en az 7, en çok 14) ile hemen önceki aynı sayıda gün karşılaştırılır.
 * Önce günlük görüntülenmeye bakılır (Etsy API kayıtları); öncesine ait kayıt yoksa satışa bakılır.
 */
export function trackFix(opts: {
  edits: { created_at: string; kind: string }[];
  snaps: { day: string; views: number }[]; // bu ilanın günlük API kayıtları
  sales: number[]; // bu ilanın satış zamanları (ms)
  now: number;
}): FixTrack | null {
  if (!opts.edits.length) return null;
  const last = opts.edits.reduce((a, b) => (a.created_at > b.created_at ? a : b));
  const at = new Date(last.created_at).getTime();
  const kinds = [...new Set(opts.edits.filter((e) => at - new Date(e.created_at).getTime() < 14 * DAY).map((e) => KIND_TR[e.kind] ?? e.kind))];
  const daysAfter = Math.floor((opts.now - at) / DAY);
  if (daysAfter < 7) return { at: last.created_at, kinds, res: "bekle", info: `Düzeltileli ${daysAfter} gün oldu; sonuç için en az 7 gün veri gerekiyor (${7 - daysAfter} gün kaldı).` };
  const n = Math.min(daysAfter, 14);
  const viewsAt = (t: number) => {
    // t gününe en yakın (o gün ya da öncesi, en fazla 1 gün geriden) kayıt
    const d = new Date(t).toISOString().slice(0, 10);
    const d1 = new Date(t - DAY).toISOString().slice(0, 10);
    return opts.snaps.find((s) => s.day === d)?.views ?? opts.snaps.find((s) => s.day === d1)?.views ?? null;
  };
  const vB0 = viewsAt(at - n * DAY);
  const vE = viewsAt(at);
  const vA1 = viewsAt(at + n * DAY);
  const sB = opts.sales.filter((t) => t >= at - n * DAY && t < at).length;
  const sA = opts.sales.filter((t) => t >= at && t < at + n * DAY).length;
  if (vB0 != null && vE != null && vA1 != null) {
    const before = vE - vB0;
    const after = vA1 - vE;
    const res: FixRes = sA > sB || after > before * 1.2 + 2 ? "iyi" : sA < sB || after < before * 0.8 - 2 ? "kotu" : "ayni";
    return { at: last.created_at, kinds, res, info: `${n} gün önce → sonra: görüntülenme ${before} → ${after}, satış ${sB} → ${sA}.` };
  }
  const res: FixRes = sA > sB ? "iyi" : sA < sB ? "kotu" : "ayni";
  return { at: last.created_at, kinds, res, info: `${n} gün önce → sonra: satış ${sB} → ${sA}. (Düzeltme öncesine ait günlük görüntülenme kaydı yok; sadece satışa bakıldı.)` };
}
