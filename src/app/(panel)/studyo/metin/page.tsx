import { createClient } from "@/lib/supabase/server";
import { TextDesigner } from "./text-designer";
import { SHIRT_COLORS, colorFromName } from "@/lib/shirt-colors";

export const dynamic = "force-dynamic";

export default async function MetinPage() {
  const supabase = await createClient();
  const [{ data: shops }, { data: tpls }] = await Promise.all([
    supabase.from("shops").select("id, name").order("name"),
    supabase.from("mockup_templates").select("name, color, enabled, cfg").eq("product", "tshirt"),
  ]);
  // önizleme renkleri: mockup listemizdeki (açık + onaylı) tişört renklerinin hepsi
  const names = [
    ...new Set(
      ((tpls ?? []) as { name: string; color: string; enabled: boolean; cfg: { approved?: boolean } | null }[])
        .filter((t) => t.enabled && t.cfg?.approved)
        .map((t) => t.color || colorFromName(t.name) || "")
        .filter((c) => !!SHIRT_COLORS[c]),
    ),
  ];
  const lum = ([r, g, b]: [number, number, number]) => 0.299 * r + 0.587 * g + 0.114 * b;
  const hex = (v: [number, number, number]) => "#" + v.map((x) => x.toString(16).padStart(2, "0")).join("");
  const colors = names
    .map((n) => ({ name: n, bg: hex(SHIRT_COLORS[n]), dark: lum(SHIRT_COLORS[n]) < 140 }))
    .sort((a, b) => lum(SHIRT_COLORS[b.name]) - lum(SHIRT_COLORS[a.name]));
  return <TextDesigner shops={((shops ?? []) as { id: string; name: string }[])} colors={colors.length ? colors : null} />;
}
