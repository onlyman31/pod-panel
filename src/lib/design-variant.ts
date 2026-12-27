import sharp from "sharp";

/** Kontür kalınlığı (tasarım boyuna oranla) — "Koyu tişört konturu" ile aynı ölçüler */
export const OUTLINE_W: Record<string, number> = { ince: 0.0045 * 0.7, orta: 0.0045, kalin: 0.0045 * 1.5 };

/**
 * Tek mockup için tasarım kopyası: yazı rengi değişir (krem / beyaz / siyah) ve/veya koyu parçaların
 * dışına krem kontür çizilir. Tasarımın kendi pikselleri değişmez; kontür altta kalır.
 */
export async function makeVariant(
  origin: string,
  jwt: string,
  srcUrl: string,
  src: Buffer,
  text: string | null,
  outline: string | null,
): Promise<{ ok: true; png: Buffer } | { ok: false; error: string }> {
  const width = outline && OUTLINE_W[outline] ? OUTLINE_W[outline] : 0;
  const res = await fetch(`${origin}/api/mockup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
    body: JSON.stringify({ outline: true, design_url: srcUrl, width, text }),
    signal: AbortSignal.timeout(110000),
  }).catch(() => null);
  const j = res && res.ok ? ((await res.json().catch(() => null)) as { ok?: boolean; outline?: string; text?: string } | null) : null;
  if (!j?.ok) return { ok: false, error: "Çizilemedi, bir daha dene." };
  if (text && !j.text) return { ok: false, error: text === "siyah" ? "Bu tasarımda beyaz / açık yazı bulunamadı." : "Bu tasarımda koyu yazı bulunamadı." };
  if (width && !j.outline) return { ok: false, error: "Bu tasarımda kontür çizilecek koyu parça bulunamadı." };
  let img = src;
  if (j.text) img = await sharp(img).composite([{ input: Buffer.from(j.text, "base64"), blend: "atop" }]).png().toBuffer();
  const png = j.outline
    ? await sharp(Buffer.from(j.outline, "base64")).composite([{ input: img }]).png({ compressionLevel: 6 }).toBuffer()
    : await sharp(img).png({ compressionLevel: 6 }).toBuffer();
  return { ok: true, png };
}
