/** Tasarımın tişörtteki yeri: üretimde prompt'a, mockupta yerleşime yansır */
export const PLACEMENTS = [
  { id: "buyuk", label: "Büyük", hint: "Ön yüzün tamamı (~30 cm)" },
  { id: "orta", label: "Minimalist", hint: "Göğüs ortası (~19 cm)" },
  { id: "cep", label: "Cep", hint: "Sol göğüs (~7 cm)" },
] as const;
export type Placement = (typeof PLACEMENTS)[number]["id"];
export const isPlacement = (x: unknown): x is Placement => PLACEMENTS.some((p) => p.id === x);

/** Görsel üretim prompt'una eklenecek yerleşim yönergesi */
// Tişörte basılmış gibi dursun: arkada dolu blok/çerçeve yok, kenarlar dağınık, renkler hafif kısık
const PRINT_LOOK =
  " PRINT LOOK: the artwork must look printed directly onto the fabric, not like a framed picture or sticker. NO solid background shape, panel, frame, vignette or filled sky block behind the subject; leave the surroundings fully transparent so the shirt color shows through. NO dark night-sky fill, no dark clouds, smoke, mist or shadow masses filling the space around the subject: sky elements (moon, stars, aurora, clouds) appear only as sparse, separate light details with transparent space between them. If there is scenery, let its outer edges break up into organic, slightly distressed edges (scattered stars, brush strokes, grass tips) instead of a hard outline or a filled blob. Do not use semi-transparent haze or glow fills. Colors slightly muted and vintage-washed, not neon or oversaturated. The design must stay visible on BOTH light and dark shirts: never draw the main subject in near-black or dark grey alone — give dark shapes a light outline or light details so they don't vanish on a dark shirt.";

export function placementPrompt(p: Placement | null | undefined): string {
  return placementRule(p) + (p ? PRINT_LOOK : "");
}

function placementRule(p: Placement | null | undefined): string {
  if (p === "orta")
    return " PLACEMENT: MINIMALIST CENTER-CHEST PRINT (about 7.5-9 inches wide on the shirt, sitting mid-chest), in the popular Etsy minimalist style. LAYOUT MUST BE HORIZONTAL and wide. Pick the variant that best fits the concept: (A) a single horizontal row of 3 to 5 small versions of the SAME subject (e.g. 4 little birds or frogs), each in a different pose, action or expression, evenly spaced side by side on one baseline, same size; or (B) a SHORT TEXT LINE: one short lowercase word or phrase (1-4 words) set in ONE single horizontal line of clean elegant type (serif, typewriter or simple handwriting), optionally with one small simple illustration beside or under it; or (C) one simple continuous line-art drawing that runs horizontally (e.g. a boot, mountains and a tree in one line). Text is never stacked into several big lines and never fills the chest. The whole artwork is a wide, short strip, roughly 3 to 5 times wider than tall, centered on the canvas with empty transparent space above and below. Simple doodle / line-art look with soft flat fills, at most 3-4 colors, clean outlines, lots of negative space. No background, no scenery, no frames or badges, no tall stacked layout.";
  if (p === "cep")
    return " PLACEMENT: SMALL LEFT-CHEST POCKET PRINT (printed only about 2.5-3 inches wide). Design it as a compact, bold little EMBLEM that reads instantly at tiny size: ONE simple subject or icon, optionally with 1-3 very short words in thick bold letters (never a sentence, never more than one short line of small text). Thick clean shapes and outlines, high contrast, 2-4 flat colors, no fine details, no thin lines, no photos, no textures, no small decorations. Compact and roughly SQUARE or round overall (width and height about equal), centered on the canvas with transparent margin around it. Not tall, not a stacked poster layout.";
  if (p === "buyuk")
    return " PLACEMENT: STANDARD FULL-FRONT PRINT. The whole artwork (all text and images together) must form a compact block whose overall proportion is about 4:5 (width about 80% of the height) - like a classic t-shirt front graphic. It must NOT be tall and narrow: no long vertical stacks of many text lines, no tall poster layout; if there is a lot of text, use fewer, wider lines. Use the full width of the artwork block; keep the block centered with transparent space above and below it.";
  return "";
}

/** Üretim tuvali: minimalist yatay üretilir (geniş, kısa tasarım) */
export function canvasFor(p: Placement | null | undefined, w: number, h: number): { width: number; height: number } {
  if (p === "orta" && h > w) return { width: h, height: w };
  // cep: kare tuval (amblem)
  if (p === "cep") return { width: Math.min(w, h), height: Math.min(w, h) };
  return { width: w, height: h };
}
