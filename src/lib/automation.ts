import "server-only";
import { createClient } from "@/lib/supabase/server";

export type AutoState = { run: string; status: "running" | "done" | "waiting" | "error"; step?: string; at: string; error?: string; note?: string };

/** Stüdyodaki tasarım: referanstan üretilen ya da stüdyoya aktarılan */
export const STUDIO_OR = "ref_id.not.is.null,studio.eq.true,saved.eq.true";

export async function setAuto(id: string, s: Partial<AutoState>) {
  const supabase = await createClient();
  const { data: cur } = await supabase.from("designs").select("auto").eq("id", id).maybeSingle();
  const next = { ...((cur?.auto as AutoState | null) ?? {}), ...s, at: new Date().toISOString() };
  await supabase.from("designs").update({ auto: next }).eq("id", id);
}
