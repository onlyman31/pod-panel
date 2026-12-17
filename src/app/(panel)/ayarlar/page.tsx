import { createClient } from "@/lib/supabase/server";
import { deletePodbulCredentials } from "../actions";
import { CompanyForm } from "./company-form";
import { PodbulForm } from "./podbul-form";

export default async function SettingsPage() {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const uid = userData.user?.id ?? "";

  const [{ data: profile }, { data: conn }] = await Promise.all([
    supabase.from("profiles").select("company_name").eq("id", uid).maybeSingle(),
    supabase.from("podbul_connections").select("key_hint, updated_at").eq("owner_id", uid).maybeSingle(),
  ]);

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Ayarlar</h1>
        <p className="text-sm text-muted">Hesap: {userData.user?.email}</p>
      </header>

      <div className="flex flex-wrap items-start gap-4">
        <section className="flex w-full max-w-md flex-col gap-3 rounded-xl border border-line bg-white p-5">
          <h2 className="font-display text-lg font-bold">Şirket</h2>
          <CompanyForm defaultName={profile?.company_name ?? ""} />
        </section>

        <section className="flex w-full max-w-md flex-col gap-3 rounded-xl border border-line bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold">Podbul bağlantısı</h2>
            {conn ? (
              <span className="rounded-full bg-ok-bg px-2 py-1 text-xs font-semibold text-ok">Bağlı</span>
            ) : (
              <span className="rounded-full bg-[#f0f2f5] px-2 py-1 text-xs font-semibold text-muted">Bağlı değil</span>
            )}
          </div>
          {conn ? (
            <p className="text-sm leading-relaxed text-muted">
              Kayıtlı anahtar: <span className="font-mono text-ink">••••{conn.key_hint}</span>
              <br />
              Anahtar şifreli kasada duruyor; panel onu kimseye göstermez. Değiştirmek için yeni anahtarı aşağıya gir.
            </p>
          ) : (
            <p className="text-sm leading-relaxed text-muted">
              Podbul panelinden aldığın API key ve API secret&apos;ı gir. Panel önce Podbul&apos;da dener, çalışırsa şifreli
              olarak kaydeder.
            </p>
          )}
          <PodbulForm connected={!!conn} />
          {conn && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted">Bağlantıyı kaldır</summary>
              <form action={deletePodbulCredentials} className="mt-2 flex items-center gap-2">
                <span className="text-xs text-muted">Anahtar paneldan silinir. Podbul hesabına dokunulmaz.</span>
                <button
                  type="submit"
                  className="h-11 shrink-0 cursor-pointer rounded-lg bg-warn px-3 text-sm font-semibold text-white"
                >
                  Evet, kaldır
                </button>
              </form>
            </details>
          )}
        </section>
      </div>
    </>
  );
}
