import "server-only";
import { createClient, getAuth } from "@/lib/supabase/server";
import { galleryOrder, pickCover, type EtsyState } from "@/lib/etsy-draft";
import { makeSlideshow } from "@/lib/slideshow";

export type VideoInfo = { path: string; at: string; seconds: number; size: number };

/** Tasarımın mockuplarından slayt video üretir (kapak önce) ve kaydeder */
export async function buildDesignVideo(id: string): Promise<VideoInfo> {
  const supabase = await createClient();
  const me = await getAuth();
  if (!me) throw new Error("Giriş yapılmamış.");
  const { data: d } = await supabase.from("designs").select("id, etsy").eq("id", id).maybeSingle();
  if (!d) throw new Error("Tasarım bulunamadı.");
  const { data: mrows } = await supabase.from("design_mockups").select("template_name, storage_path, sort").eq("design_id", id).order("sort");
  const mocks = (mrows ?? []) as { template_name: string; storage_path: string; sort: number }[];
  if (mocks.length < 3) throw new Error("Önce mockuplar bitmeli.");
  const { data: trows } = await supabase.from("mockup_templates").select("name, color, kind");
  const { count } = await supabase.from("designs").select("id", { count: "exact", head: true }).not("etsy->listingId", "is", null);
  const cover = pickCover(mocks, (trows ?? []) as { name: string; color: string; kind: string }[], count ?? 0, (d.etsy as EtsyState | null)?.cover);
  const ordered = galleryOrder(mocks, (trows ?? []) as { name: string; color: string }[], cover);
  const bufs: Buffer[] = [];
  for (const m of ordered) {
    const { data: blob } = await supabase.storage.from("mockups").download(m.storage_path);
    if (blob) bufs.push(Buffer.from(await blob.arrayBuffer()));
  }
  const { mp4, seconds } = await makeSlideshow(bufs);
  const path = `${me.id}/out/${id}/video.mp4`;
  const up = await supabase.storage.from("mockups").upload(path, mp4, { contentType: "video/mp4", upsert: true });
  if (up.error) throw new Error("Video kaydedilemedi.");
  const info: VideoInfo = { path, at: new Date().toISOString(), seconds, size: mp4.length };
  await supabase.from("designs").update({ video: info }).eq("id", id);
  return info;
}

export async function deleteDesignVideo(id: string) {
  const supabase = await createClient();
  const { data: d } = await supabase.from("designs").select("video").eq("id", id).maybeSingle();
  const p = (d?.video as VideoInfo | null)?.path;
  if (p) await supabase.storage.from("mockups").remove([p]);
  await supabase.from("designs").update({ video: null }).eq("id", id);
}
