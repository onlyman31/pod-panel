"use server";
import { clearAnalysisCache } from "@/lib/analysis-cache";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

/* Kelime havuzu → değiştirme önerileri. Kontrol: eRank (aylık ≥ 20 arama) + her ilanın görseli ve başlığına bakılarak
   "bu kelime bu tasarımı gerçekten anlatıyor mu". Uygulama SADECE kullanıcı onayıyla (confirmed=true). */

export type SwapCheckItem = { id: number; title: string; image: string | null; fits: boolean; reason: string; before: string[]; after: string[] };
export type SwapCheck = { strong: string; weak: string; searches: number | null; erankOk: boolean; erankNote: string; items: SwapCheckItem[] };
type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const norm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, " ");
const MAX = 40;

export async function checkSwap(weak: string, strong: string, ids: number[]): Promise<Result<SwapCheck>> {
  try {
    const supabase = await createClient();
    const w = norm(weak);
    const st = norm(strong);
    // 1) eRank: güçlü kelime gerçekten aranıyor mu
    const { data: b } = await supabase.from("keyword_bank").select("avg_searches").eq("keyword", st).maybeSingle();
    const searches = (b?.avg_searches as number | undefined) ?? null;
    if (searches == null) await supabase.from("keyword_seeds").upsert([{ seed: st, status: "pending" }], { onConflict: "owner_id,seed", ignoreDuplicates: true });
    const erankOk = searches != null && searches >= 20 && st.length <= 20;
    const erankNote =
      st.length > 20 ? "Etsy etiketi en fazla 20 karakter olabilir." : searches == null ? "eRank'te henüz bakılmamış; aranmak üzere sıraya alındı." : searches < 20 ? `eRank'te ayda ${searches} arama — 20'nin altında, önerilmez.` : `eRank'te ayda ${searches} arama.`;

    // 2) İlanlar
    const { data: rows } = await supabase.from("shop_listings").select("listing_id, title, tags, image_url").in("listing_id", ids.slice(0, MAX));
    const list = ((rows ?? []) as { listing_id: number; title: string; tags: string[]; image_url: string | null }[]).filter((r) => (r.tags ?? []).map(norm).includes(w) && !(r.tags ?? []).map(norm).includes(st));
    const items: SwapCheckItem[] = list.map((r) => ({ id: r.listing_id, title: r.title, image: r.image_url, fits: false, reason: "", before: r.tags, after: r.tags.map((t) => (norm(t) === w ? strong : t)) }));
    if (!erankOk || !items.length) return { ok: true, data: { strong, weak, searches, erankOk, erankNote, items } };

    // 3) Tasarıma uyuyor mu: görsel + başlık (8'erli gruplar)
    const { askJson } = await import("@/lib/openai");
    for (const it of items) if (!it.image) it.reason = "Görseli yok, kontrol edilemedi.";
    const withImg = items.filter((it) => !!it.image);
    for (let k = 0; k < withImg.length; k += 8) {
      const chunk = withImg.slice(k, k + 8);
      const r = await askJson<{ results: { n: number; fits: boolean; reason_tr: string }[] }>({
        system: `You check Etsy tags for a t-shirt shop. For each numbered listing (its cover image is attached in the same order, plus its title), decide if the tag "${st}" truthfully describes THAT shirt's design and buyer — the subject, text, theme or recipient must really be on/for this design. A tag that only shares letters or a loose association is false (e.g. "cow gift" for a coworker shirt). reason_tr: one short Turkish sentence.`,
        user: JSON.stringify(chunk.map((c, i) => ({ n: i + 1, title: c.title }))),
        images: chunk.map((c) => c.image as string),
        schemaName: "tag_fit",
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["results"],
          properties: { results: { type: "array", items: { type: "object", additionalProperties: false, required: ["n", "fits", "reason_tr"], properties: { n: { type: "number" }, fits: { type: "boolean" }, reason_tr: { type: "string" } } } } },
        },
        timeoutMs: 90000,
      });
      for (const x of r.results ?? []) {
        const it = chunk[x.n - 1];
        if (it) {
          it.fits = !!x.fits;
          it.reason = x.reason_tr;
        }
      }
    }
    return { ok: true, data: { strong, weak, searches, erankOk, erankNote, items } };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Kontrol yapılamadı." };
  }
}

/** Onaylanan ilanlarda zayıf etiketi güçlüyle değiştirir (Etsy'deki güncel hali tekrar okunur; eski hali kayda geçer) */
export async function applySwap(weak: string, strong: string, ids: number[], confirmed: boolean): Promise<Result<{ done: number; skipped: number }>> {
  if (!confirmed) return { ok: false, error: "Onay olmadan Etsy'de değişiklik yapılmaz." };
  try {
    const { etsyCreds, etsyFetch } = await import("@/lib/etsy");
    const c = await etsyCreds();
    if (!c.shop_id) return { ok: false, error: "Etsy mağazası bulunamadı." };
    const supabase = await createClient();
    const w = norm(weak);
    let done = 0;
    let skipped = 0;
    for (const lid of ids.slice(0, MAX)) {
      const l = await etsyFetch<{ title: string; tags?: string[] }>(`/listings/${lid}`);
      const tags = l.tags ?? [];
      if (!tags.map(norm).includes(w) || tags.map(norm).includes(norm(strong))) {
        skipped++;
        continue;
      }
      const next = tags.map((t) => (norm(t) === w ? strong : t));
      await supabase.from("listing_edits").insert({ listing_id: lid, kind: "metin", before: { title: l.title, tags }, after: { title: l.title, tags: next } });
      await etsyFetch(`/shops/${c.shop_id}/listings/${lid}`, { method: "PATCH", form: { tags: next.join(",") } });
      await supabase.from("shop_listings").update({ tags: next }).eq("listing_id", lid);
      done++;
      await new Promise((r) => setTimeout(r, 1200));
    }
    clearAnalysisCache();
    revalidatePath("/analiz");
    return { ok: true, data: { done, skipped } };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Uygulanamadı." };
  }
}
