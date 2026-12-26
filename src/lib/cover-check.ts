export type CoverCheck = { listing_id: number; verdict: "iyi" | "sorun"; notes: string[]; checked_at: string };

// Mağazanın bilerek yaptığı şeyler sorun değildir: renk adı etiketi, karışık mockup tipleri, üstte kalan kolye/saç,
// katta / kadrajda / belde kalan tasarım kısmı. Yapay zekâ yine de yazarsa bu notlar atılır; not kalmazsa kapak "iyi" sayılır.
const NOT_A_PROBLEM = /renk ad|renk etiket|köşe(deki)? (renk|yazı)|\b(moss|ivory|espresso|blossom|white|pepper|black|sage|graphite|navy|butter|bay|khaki|chambray|flo blue|grey|gray)\b yazı|filigran|askı|katlı|manken|mockup tip|kolye|zincir|saç|kesil|kesik|kadraj|bel çizgi|kıvrım/i;
export function cleanCover(c: CoverCheck): CoverCheck {
  if (c.verdict !== "sorun") return c;
  const notes = c.notes.filter((n) => !NOT_A_PROBLEM.test(n));
  return notes.length ? { ...c, notes } : { ...c, verdict: "iyi", notes: ["Kapak iyi → sorun büyük ihtimalle fiyat, etiket ya da talep"] };
}
