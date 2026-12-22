/** Tasarımın tişörtteki yeri: üretimde prompt'a, mockupta yerleşime yansır */
export const PLACEMENTS = [
  { id: "buyuk", label: "Büyük", hint: "Ön yüzün tamamı (~30 cm)" },
  { id: "orta", label: "Minimalist", hint: "Göğüs ortası (~19 cm)" },
  { id: "cep", label: "Cep", hint: "Sol göğüs (~7 cm)" },
] as const;
export type Placement = (typeof PLACEMENTS)[number]["id"];
export const isPlacement = (x: unknown): x is Placement => PLACEMENTS.some((p) => p.id === x);

/** Görsel üretim prompt'una eklenecek yerleşim yönergesi */
export function placementPrompt(p: Placement | null | undefined): string {
  if (p === "orta")
    return " PLACEMENT: MINIMALIST CENTER-CHEST PRINT (about 7.5 inches wide on the shirt). Keep it simple and clean: few elements, generous negative space, text-forward or one small icon with short text, thin to medium lines, at most 3 colors. No busy background shapes or full scenes.";
  if (p === "cep")
    return " PLACEMENT: SMALL LEFT-CHEST POCKET PRINT (printed only about 2.5-3 inches wide). Design it as a compact, bold little emblem: one simple subject or icon with at most 1-3 very short words, thick clean shapes and lines, high contrast, no fine details or small text that would vanish at pocket size, roughly square composition.";
  return "";
}
