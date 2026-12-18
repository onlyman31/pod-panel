/** Panelin üretebildiği ürün tipleri (sunucu ve tarayıcı ortak) */
export const PRODUCTS = {
  tshirt: { label: "Kısa kol tişört (Comfort Colors)", width: 1536, height: 1536, transparent: true, hint: "a t-shirt front chest print: a WIDE, square-format composition (like a framed vignette scene or a wide badge) that fills the full width edge to edge, roughly as wide as it is tall; never a tall, narrow column of stacked text" },
  longsleeve: { label: "Uzun kol tişört (Comfort Colors)", width: 1536, height: 1536, transparent: true, hint: "a long-sleeve t-shirt front chest print: a WIDE, square-format composition (like a framed vignette scene or a wide badge) that fills the full width edge to edge, roughly as wide as it is tall; never a tall, narrow column of stacked text" },
  sweatshirt: { label: "Sweatshirt (ön baskı)", width: 1536, height: 1536, transparent: true, hint: "a sweatshirt front chest print: a WIDE, square-format composition (like a framed vignette scene or a wide badge) that fills the full width edge to edge, roughly as wide as it is tall; never a tall, narrow column of stacked text" },
  ornament: { label: "Yuvarlak ağaç süsü", width: 1536, height: 1536, transparent: true, hint: "a round Christmas ornament: circular composition that fills a circle, important elements away from the edge" },
  mug: { label: "Kupa (sarmal)", width: 2560, height: 1088, transparent: true, hint: "an 11oz mug wrap: wide horizontal composition, main artwork centered, nothing important at the far left/right edges" },
  poster: { label: "Poster (dik)", width: 1536, height: 1920, transparent: false, hint: "a full-bleed vertical wall art poster with a designed background" },
} as const;
export type ProductType = keyof typeof PRODUCTS;
export const PRODUCT_KEYS = Object.keys(PRODUCTS) as ProductType[];
export const isProduct = (x: unknown): x is ProductType => typeof x === "string" && x in PRODUCTS;
