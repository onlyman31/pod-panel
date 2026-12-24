import { createClient } from "@/lib/supabase/server";
import { KINDS, type VeriKind } from "./kinds";
import { VeriView } from "./veri-view";

export const dynamic = "force-dynamic";

export default async function VeriPage({ searchParams }: { searchParams: Promise<{ tur?: string }> }) {
  const sp = await searchParams;
  const kind = (KINDS.find((k) => k.id === sp.tur)?.id ?? "istatistik") as VeriKind;
  const supabase = await createClient();
  const { data: ups } = await supabase.from("data_uploads").select("kind, period, summary, created_at").order("created_at", { ascending: false }).limit(12);
  const { data: days } = await supabase.from("shop_daily").select("day").order("day", { ascending: false }).limit(14);
  const { data: done } = await supabase.from("reminder_done").select("day, kind").order("day", { ascending: false }).limit(30);
  return (
    <VeriView
      kind={kind}
      uploads={(ups ?? []) as { kind: string; period: string; summary: { okRows?: number; unsure?: number; unmatched?: number; images?: number }; created_at: string }[]}
      days={((days ?? []) as { day: string }[]).map((d) => d.day)}
      done={((done ?? []) as { day: string; kind: string }[]).map((d) => `${d.kind}:${d.day}`)}
    />
  );
}
