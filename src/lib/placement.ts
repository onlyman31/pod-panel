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
    return " PLACEMENT: MINIMALIST CENTER-CHEST PRINT (about 7.5 inches wide on the shirt), in the popular Etsy 'tiny animals in a row' style. LAYOUT MUST BE HORIZONTAL: a single horizontal row of 3 to 5 small versions of the SAME subject from the concept (e.g. 4 little frogs or birds), each in a different cute pose, action or expression, evenly spaced side by side on one baseline, about the same size; optionally a very short lowercase word or phrase in small clean type centered under the row. The whole artwork is a wide, short strip, roughly 3 to 4 times wider than tall, centered on the canvas with empty transparent space above and below. Simple hand-drawn doodle / line-art style with soft flat color fills, few colors (at most 3-4), clean outlines, lots of negative space. No background, no scenery, no frames or badges, no tall stacked layout.";
  if (p === "cep")
    return " PLACEMENT: SMALL LEFT-CHEST POCKET PRINT (printed only about 2.5-3 inches wide). Design it as a compact, bold little emblem: one simple subject or icon with at most 1-3 very short words, thick clean shapes and lines, high contrast, no fine details or small text that would vanish at pocket size, roughly square composition.";
  return "";
}

/** Üretim tuvali: minimalist yatay üretilir (geniş, kısa tasarım) */
export function canvasFor(p: Placement | null | undefined, w: number, h: number): { width: number; height: number } {
  if (p === "orta" && h > w) return { width: h, height: w };
  return { width: w, height: h };
}
