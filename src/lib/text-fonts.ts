/** Metin tasarım fontları: Google Fonts / Fontsource, OFL 1.1 ya da Apache 2.0 — ticari kullanım (tişört baskısı) serbest */
export type FontDef = { family: string; cat: "retro" | "balon" | "script" | "kalin" | "kolej" | "western" | "serif"; weight?: number };
/** Panelin kendi sunucusundaki font dosyası (public/fonts, Fontsource'tan indirildi) */
export const fontFile = (f: FontDef) => `/fonts/${f.family.toLowerCase().replace(/ /g, "-")}-latin-${f.weight ?? 400}-normal.woff2`;
export const FONTS: FontDef[] = [
  { family: "Fraunces", cat: "retro", weight: 900 },
  { family: "Caprasimo", cat: "retro" },
  { family: "Shrikhand", cat: "retro" },
  { family: "Righteous", cat: "retro" },
  { family: "Sansita Swashed", cat: "retro", weight: 800 },
  { family: "Titan One", cat: "balon" },
  { family: "Bagel Fat One", cat: "balon" },
  { family: "Rubik Bubbles", cat: "balon" },
  { family: "Chango", cat: "balon" },
  { family: "Pacifico", cat: "script" },
  { family: "Yellowtail", cat: "script" },
  { family: "Sacramento", cat: "script" },
  { family: "Dancing Script", cat: "script", weight: 700 },
  { family: "Kaushan Script", cat: "script" },
  { family: "Caveat", cat: "script", weight: 700 },
  { family: "Bebas Neue", cat: "kalin" },
  { family: "Anton", cat: "kalin" },
  { family: "Archivo Black", cat: "kalin" },
  { family: "League Gothic", cat: "kalin" },
  { family: "Graduate", cat: "kolej" },
  { family: "Alfa Slab One", cat: "kolej" },
  { family: "Rye", cat: "western" },
  { family: "Sancreek", cat: "western" },
  { family: "Abril Fatface", cat: "serif" },
  { family: "Ultra", cat: "serif" },
];
export const CAT_TR: Record<FontDef["cat"], string> = { retro: "Retro / 70'ler", balon: "Balon / Y2K", script: "El yazısı", kalin: "Kalın sade", kolej: "Kolej", western: "Western", serif: "Serif" };
