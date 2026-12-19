import "server-only";
import sharp from "sharp";
import { askJson } from "@/lib/openai";
import { buildImagePrompt, ipRulesText } from "@/lib/trend-cards";
import { PRODUCTS, type ProductType } from "@/lib/products";
import type { IpTerm } from "@/lib/trend-analysis";

export type Variant = "style" | "free" | "fresh";
export type RefAnalysis = {
  title_tr: string;
  summary_tr: string;
  style_en: string;
  palette_en: string;
  layout_en: string;
  ip_status: "ok" | "warn" | "red";
  ip_reason_tr: string;
  concepts: { variant: Variant; concept_en: string; concept_tr: string }[];
};

export const VARIANT_LABEL: Record<string, string> = {
  style: "Aynı stil · yeni tasarım",
  free: "Aynı ruh · serbest",
  fresh: "Yeni fikir",
  edit: "Düzenleme",
  dark: "Koyu tişört sürümü",
};

/** Görseli yapay zekâya göndermek için küçültür (en uzun kenar 1024) */
export async function toDataUrl(buf: Buffer) {
  const png = await sharp(buf).resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  return { dataUrl: `data:image/png;base64,${png.toString("base64")}`, png };
}

const EXTRA_RULES =
  'Never use: a red cross / medical cross emblem; any recognizable vehicle silhouette (VW bus or van, Beetle, Airstream, etc.); the phrases "Most Likely To" or "Road Trip".';

/** Referansı okur: stil, renk, düzen; telif kontrolü; 3 özgün konsept */
export async function analyzeRef(dataUrl: string, product: ProductType, custom: IpTerm[]): Promise<RefAnalysis> {
  return askJson<RefAnalysis>({
    images: [dataUrl],
    system: `You are an art director for a US Etsy print-on-demand shop that sells Comfort Colors t-shirts. The image is a REFERENCE (often a product photo of a bestselling shirt). Study ONLY the printed artwork on it.
1) Describe its style precisely in English: illustration technique, line weight, texture, typography feel (style_en); palette with approximate colors (palette_en); composition/layout (layout_en). Write a short Turkish title (title_tr, max 6 words) and a 1-2 sentence Turkish summary (summary_tr).
2) IP check: ip_status = "red" if the artwork shows or names any copyrighted/trademarked character, mascot, brand, logo, team, celebrity, movie/TV/game/song, or a trademarked slogan (e.g. Snoopy, Disney, NFL, Taylor Swift); "warn" if something might be protected or the exact text could be a registered phrase; otherwise "ok". Explain in Turkish (ip_reason_tr).
3) Write 3 ORIGINAL design concepts for ${PRODUCTS[product].hint} that a buyer of this reference would also love — never a copy: never reuse the reference's exact text, character, mascot or exact composition. Each concept must specify the exact English text to print in quotes (or "no text"), the subject, the style, the palette.
 - variant "style": the SAME illustration style/technique, palette feel and layout balance as the reference, but a NEW subject and NEW text.
 - variant "free": same mood and audience, freer interpretation, different subject and text.
 - variant "fresh": a fresh related idea for the same buyer (same occasion/niche), its own style.
 concept_en is the full English brief for an image model; concept_tr is a 1-sentence Turkish summary.
${EXTRA_RULES}
IP rules for the new concepts (mandatory): ${ipRulesText(custom)}
If ip_status is "red", still write concepts but make them clearly free of the protected element.`,
    user: `Product: ${PRODUCTS[product].label}. Analyze the attached reference.`,
    schemaName: "ref_analysis",
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["title_tr", "summary_tr", "style_en", "palette_en", "layout_en", "ip_status", "ip_reason_tr", "concepts"],
      properties: {
        title_tr: { type: "string" },
        summary_tr: { type: "string" },
        style_en: { type: "string" },
        palette_en: { type: "string" },
        layout_en: { type: "string" },
        ip_status: { type: "string", enum: ["ok", "warn", "red"] },
        ip_reason_tr: { type: "string" },
        concepts: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["variant", "concept_en", "concept_tr"],
            properties: { variant: { type: "string", enum: ["style", "free", "fresh"] }, concept_en: { type: "string" }, concept_tr: { type: "string" } },
          },
        },
      },
    },
    timeoutMs: 120000,
  });
}

/** "Aynı stil" için: referans yalnızca stil kaynağı olarak eklenir */
export function stylePrompt(product: ProductType, concept: string, a: RefAnalysis, custom: IpTerm[]) {
  return [
    "The attached image is a STYLE REFERENCE ONLY (it may be a photo of a shirt). Match its illustration technique, line weight, texture, typography feel, palette feel and layout balance:",
    `Style: ${a.style_en}. Palette: ${a.palette_en}. Layout: ${a.layout_en}.`,
    "Create a completely NEW, original artwork — do NOT copy the reference's text, characters, mascot, exact composition, or any logo. Output only the isolated artwork, not a shirt or photo.",
    buildImagePrompt(product, concept, custom),
    EXTRA_RULES,
  ].join("\n");
}

export function freePrompt(product: ProductType, concept: string, a: RefAnalysis | null, custom: IpTerm[]) {
  return [buildImagePrompt(product, concept + (a ? ` Mood reference: ${a.style_en}; palette feel: ${a.palette_en}.` : ""), custom), EXTRA_RULES].join("\n");
}

/** Düzenleme: tasarım aynı kalır, sadece istenen değişir */
export function editPrompt(instruction: string, product: ProductType, custom: IpTerm[]) {
  return [
    `Edit the attached print-ready design. Change ONLY this: ${instruction}`,
    "Keep everything else identical: composition, style, colors, line work, other text and proportions. Keep any text spelled exactly as instructed.",
    PRODUCTS[product].transparent ? "Keep a fully transparent background; output only the isolated artwork." : "",
    `IP safety (mandatory): ${ipRulesText(custom)}`,
    EXTRA_RULES,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Koyu tişört sürümü: şekiller aynı, sadece renkler koyu kumaşa göre */
export function darkPrompt() {
  return [
    "Recolor the attached print-ready design so it prints well on a DARK t-shirt (charcoal, dark brown, black, navy).",
    "Keep the composition, shapes, drawing, text content, spelling, font and layout EXACTLY the same — change colors only.",
    "Black or very dark outlines, lettering and fills become warm cream (#F3EAD7) or another light tone; dark shadows become lighter mid-tones; keep bright accent colors (they may be slightly brightened). Every element must be clearly visible on a dark background; nothing may stay near-black.",
    "Fully transparent background. Output only the isolated artwork.",
  ].join("\n");
}
