"use server";
import { createClient } from "@/lib/supabase/server";

/* Toplu düzeltme: kapak kontrolünde "sorun" çıkan ilanlar için öneri hazırlar ve saklar.
   Etsy'ye burada HİÇBİR ŞEY gitmez; uygulama, kullanıcı seçip onayladığında mevcut Düzelt işlemleriyle olur. */

export type BulkTag = { k: string; searches: number; competition: number | null; low?: boolean };
export type BulkItem = {
  listingId: number;
  title: string;
  tags: string[];
  image: string | null;
  notes: string[];
  sold: number;
  coverStatus: string | null;
  coverUrl: string | null;
  coverPath: string | null;
  coverNote: string | null;
  seoStatus: string | null;
  seoPrep: { seeds: string[]; words: string[]; brief: string } | null;
  newTitle: string | null;
  newTags: BulkTag[] | null;
  seoNote: string | null;
};

type Row = {
  listing_id: number;
  cover_status: string | null;
  cover_path: string | null;
  cover_note: string | null;
  seo_status: string | null;
  seo_prep: BulkItem["seoPrep"];
  new_title: string | null;
  new_tags: BulkTag[] | null;
  seo_note: string | null;
};

/** Sorunlu kapaklı aktif ilanlar + hazırlanmış öneriler (sadece okur) */
export async function loadBulk(): Promise<{ ok: true; items: BulkItem[] } | { ok: false; error: string }> {
  try {
    const supabase = await createClient();
    const { data: checks } = await supabase.from("listing_cover_checks").select("listing_id, notes").eq("verdict", "sorun");
    const ids = ((checks ?? []) as { listing_id: number }[]).map((c) => Number(c.listing_id));
    if (!ids.length) return { ok: true, items: [] };
    const notes = new Map(((checks ?? []) as { listing_id: number; notes: string[] }[]).map((c) => [Number(c.listing_id), c.notes ?? []]));
    const [{ data: ls }, { data: tx }, { data: fx }] = await Promise.all([
      supabase.from("shop_listings").select("listing_id, title, tags, image_url, state").in("listing_id", ids).eq("state", "active"),
      supabase.from("etsy_tx").select("listing_id, quantity").in("listing_id", ids),
      supabase.from("bulk_fixes").select("*").in("listing_id", ids),
    ]);
    const sold = new Map<number, number>();
    for (const t of (tx ?? []) as { listing_id: number; quantity: number }[]) sold.set(Number(t.listing_id), (sold.get(Number(t.listing_id)) ?? 0) + (t.quantity ?? 1));
    const fixes = new Map(((fx ?? []) as Row[]).map((f) => [Number(f.listing_id), f]));
    const paths = [...fixes.values()].map((f) => f.cover_path).filter((p): p is string => !!p);
    const signed = new Map<string, string>();
    if (paths.length) {
      const { data: s } = await supabase.storage.from("designs").createSignedUrls(paths, 3600);
      for (const x of s ?? []) if (x.path && x.signedUrl) signed.set(x.path, x.signedUrl);
    }
    const items = ((ls ?? []) as { listing_id: number; title: string; tags: string[] | null; image_url: string | null }[]).map((l) => {
      const id = Number(l.listing_id);
      const f = fixes.get(id);
      return {
        listingId: id,
        title: l.title,
        tags: l.tags ?? [],
        image: l.image_url ? l.image_url.replace(/il_\d+x\w+\./, "il_570xN.") : null,
        notes: notes.get(id) ?? [],
        sold: sold.get(id) ?? 0,
        coverStatus: f?.cover_status ?? null,
        coverUrl: f?.cover_path ? (signed.get(f.cover_path) ?? null) : null,
        coverPath: f?.cover_path ?? null,
        coverNote: f?.cover_note ?? null,
        seoStatus: f?.seo_status ?? null,
        seoPrep: f?.seo_prep ?? null,
        newTitle: f?.new_title ?? null,
        newTags: f?.new_tags ?? null,
        seoNote: f?.seo_note ?? null,
      } satisfies BulkItem;
    });
    items.sort((a, b) => a.listingId - b.listingId);
    return { ok: true, items };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Liste okunamadı." };
  }
}

/** Bir ilanın hazırlık sonucunu saklar (Etsy'ye dokunmaz) */
export async function saveBulk(listingId: number, patch: Partial<Omit<Row, "listing_id">>): Promise<{ ok: boolean }> {
  const supabase = await createClient();
  const { error } = await supabase.from("bulk_fixes").upsert({ listing_id: listingId, ...patch, updated_at: new Date().toISOString() }, { onConflict: "owner_id,listing_id" });
  return { ok: !error };
}

/** Hazır kapağın kalıcı yolu için imzalı adresi verir (Etsy'ye yüklemeden hemen önce) */
export async function coverSigned(path: string): Promise<string | null> {
  const supabase = await createClient();
  return (await supabase.storage.from("designs").createSignedUrl(path, 900)).data?.signedUrl ?? null;
}
