import { createClient } from "@/lib/supabase/server";
import { TextDesigner } from "./text-designer";

export const dynamic = "force-dynamic";

export default async function MetinPage() {
  const supabase = await createClient();
  const { data: shops } = await supabase.from("shops").select("id, name").order("name");
  return <TextDesigner shops={((shops ?? []) as { id: string; name: string }[])} />;
}
