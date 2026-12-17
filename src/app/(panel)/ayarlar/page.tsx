import { createClient } from "@/lib/supabase/server";
import { CompanyForm } from "./company-form";

export default async function SettingsPage() {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const { data: profile } = await supabase
    .from("profiles")
    .select("company_name")
    .eq("id", userData.user?.id ?? "")
    .maybeSingle();

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Ayarlar</h1>
        <p className="text-sm text-muted">Hesap: {userData.user?.email}</p>
      </header>
      <CompanyForm defaultName={profile?.company_name ?? ""} />
    </>
  );
}
