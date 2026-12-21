import type { SupabaseClient } from "@supabase/supabase-js";

/** Her ilanda mockuplardan sonra eklenen sabit görseller (beden/renk tabloları): mockups deposunda <uid>/charts/ */
export async function listCharts(supabase: SupabaseClient, uid: string) {
  const { data } = await supabase.storage.from("mockups").list(`${uid}/charts`, { limit: 50, sortBy: { column: "name", order: "asc" } });
  return (data ?? [])
    .filter((f) => f.name && !f.name.startsWith("."))
    .map((f) => ({ name: f.name, path: `${uid}/charts/${f.name}`, updated: String(f.updated_at ?? f.created_at ?? "") }));
}
