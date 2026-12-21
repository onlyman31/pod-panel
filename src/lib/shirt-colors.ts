/** Podbul'un bastığı Comfort Colors 1717 renkleri (Aralık 2026, podbul.com katalog) ve yaklaşık tonları */
export const SHIRT_COLORS: Record<string, [number, number, number]> = {
  Ivory: [242, 235, 221], Pepper: [74, 74, 72], "Blue Jean": [94, 120, 148], Moss: [107, 127, 94], Espresso: [110, 86, 73],
  Yam: [192, 112, 60], Black: [34, 34, 34], White: [247, 247, 245], Blossom: [242, 201, 214], Seafoam: [95, 166, 156],
  "Washed Denim": [143, 166, 196], Crunchberry: [212, 91, 138], "Flo Blue": [91, 118, 198], Violet: [138, 136, 192],
  Watermelon: [213, 68, 82], "Island Reef": [159, 221, 192], Lagoon: [63, 164, 184], Gray: [111, 111, 111],
  Bay: [185, 194, 180], Berry: [124, 78, 102], "Blue Spruce": [63, 93, 90], Brick: [138, 58, 58], "Bright Salmon": [242, 107, 91],
  "Burnt Orange": [226, 112, 58], Butter: [246, 222, 149], "Chalky Mint": [158, 217, 200], Chambray: [201, 217, 227],
  Chili: [126, 42, 54], "China Blue": [79, 106, 154], Crimson: [155, 47, 59], Emerald: [62, 127, 120], Granite: [168, 169, 170],
  Graphite: [58, 59, 62], Hemp: [75, 79, 59], "Ice Blue": [110, 143, 166], "Island Green": [31, 184, 160],
  "Light Green": [108, 142, 124], Melon: [240, 133, 80], Midnight: [46, 58, 87], Mustard: [229, 181, 92], Navy: [43, 48, 69],
  "Neon Pink": [242, 85, 125], "Neon Red Orange": [243, 109, 85], Orchid: [216, 195, 216], Peachy: [242, 195, 168],
  Red: [210, 45, 61], "Royal Caribe": [30, 104, 160], Sage: [90, 95, 74], Sandstone: [163, 156, 136], Sapphire: [28, 143, 198],
  Terracotta: [238, 148, 128], Wine: [126, 95, 114],
};
export const COLORS = Object.keys(SHIRT_COLORS);

const squash = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const ALIAS: Record<string, string> = { grey: "Gray", lagoonblue: "Lagoon", truenavy: "Navy", royalcaribbean: "Royal Caribe" };

/** Dosya adından renk: adın içinde geçen son renk (ör. "Watermelon_Mocks_..._Pepper_1" → Pepper) */
export function colorFromName(name: string): string | null {
  let s = squash(name);
  // uzun adlar önce: "watermelon" içindeki "melon" ayrıca sayılmaz
  const all: [string, string][] = [...COLORS.map((c) => [squash(c), c] as [string, string]), ...Object.entries(ALIAS)].sort((a, b) => b[0].length - a[0].length);
  const hits: { c: string; at: number }[] = [];
  for (const [k, c] of all) {
    let at = s.indexOf(k);
    while (at >= 0) {
      hits.push({ c, at });
      s = s.slice(0, at) + "#".repeat(k.length) + s.slice(at + k.length);
      at = s.indexOf(k);
    }
  }
  hits.sort((a, b) => b.at - a.at);
  return hits[0]?.c ?? null;
}

/** Ortadaki kumaş renginden en yakın renk */
export function colorFromRgb(rgb: [number, number, number]): string {
  let best = COLORS[0];
  let d = Infinity;
  for (const [c, v] of Object.entries(SHIRT_COLORS)) {
    const e = (v[0] - rgb[0]) ** 2 * 0.3 + (v[1] - rgb[1]) ** 2 * 0.59 + (v[2] - rgb[2]) ** 2 * 0.11;
    if (e < d) {
      d = e;
      best = c;
    }
  }
  return best;
}
