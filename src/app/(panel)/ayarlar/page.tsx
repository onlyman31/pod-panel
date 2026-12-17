import { createClient } from "@/lib/supabase/server";
import { deleteDriveKey, deleteOpenAiKey, deletePodbulCredentials } from "../actions";
import { OpenAiForm } from "./openai-form";
import { DriveForm } from "./drive-form";
import { CompanyForm } from "./company-form";
import { PodbulForm } from "./podbul-form";

export default async function SettingsPage() {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const uid = userData.user?.id ?? "";

  const [{ data: profile }, { data: conn }, { data: drive }, { data: ai }] = await Promise.all([
    supabase.from("profiles").select("company_name").eq("id", uid).maybeSingle(),
    supabase.from("podbul_connections").select("key_hint, updated_at").eq("owner_id", uid).maybeSingle(),
    supabase.from("drive_connections").select("client_email").eq("owner_id", uid).maybeSingle(),
    supabase.from("openai_connections").select("key_hint").eq("owner_id", uid).maybeSingle(),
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

        <section className="flex w-full max-w-md flex-col gap-3 rounded-xl border border-line bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold">Google Drive bağlantısı</h2>
            {drive ? (
              <span className="rounded-full bg-ok-bg px-2 py-1 text-xs font-semibold text-ok">Bağlı</span>
            ) : (
              <span className="rounded-full bg-[#f0f2f5] px-2 py-1 text-xs font-semibold text-muted">Bağlı değil</span>
            )}
          </div>
          {drive ? (
            <div className="flex flex-col gap-2 text-sm leading-relaxed text-muted">
              <p>Panelin Drive&apos;a giriş adresi (robot hesap):</p>
              <p className="break-all rounded-lg bg-[#f0f2f5] px-3 py-2 font-mono text-xs text-ink">{drive.client_email}</p>
              <p>
                Panelin görmesini istediğin her mağaza klasörünü Drive&apos;da bu adresle <strong className="text-ink">&quot;Görüntüleyen&quot;</strong>{" "}
                olarak paylaş, sonra klasör linkini Mağazalarım&apos;daki karta yapıştır. Panel sadece okur; hiçbir dosyayı
                silemez ya da değiştiremez.
              </p>
            </div>
          ) : (
            <p className="text-sm leading-relaxed text-muted">
              Google Cloud&apos;dan indirdiğin servis hesabı anahtar dosyasını (.json) Not Defteri ile aç, içeriğin tamamını
              kopyalayıp aşağıya yapıştır. Panel önce Google&apos;da dener, çalışırsa şifreli kaydeder.
            </p>
          )}
          <DriveForm connected={!!drive} />
          {drive && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted">Bağlantıyı kaldır</summary>
              <form action={deleteDriveKey} className="mt-2 flex items-center gap-2">
                <span className="text-xs text-muted">Anahtar panelden silinir. Drive dosyalarına dokunulmaz.</span>
                <button type="submit" className="h-11 shrink-0 cursor-pointer rounded-lg bg-warn px-3 text-sm font-semibold text-white">
                  Evet, kaldır
                </button>
              </form>
            </details>
          )}
        </section>

        <section className="flex w-full max-w-md flex-col gap-3 rounded-xl border border-line bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold">Yapay zekâ (OpenAI)</h2>
            {ai ? (
              <span className="rounded-full bg-ok-bg px-2 py-1 text-xs font-semibold text-ok">Bağlı · ••••{ai.key_hint}</span>
            ) : (
              <span className="rounded-full bg-[#f0f2f5] px-2 py-1 text-xs font-semibold text-muted">Bağlı değil</span>
            )}
          </div>
          <p className="text-sm leading-relaxed text-muted">
            Trend kartlarını, tasarım konseptlerini ve tasarımları OpenAI üretir. Harcama senin OpenAI bakiyenden düşer;
            aylık sınırı OpenAI&apos;da (Settings → Limits) belirlersin. Anahtarı sadece buraya yapıştır, başka yere yazma.
          </p>
          <OpenAiForm connected={!!ai} />
          {ai && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted">Bağlantıyı kaldır</summary>
              <form action={deleteOpenAiKey} className="mt-2 flex items-center gap-2">
                <span className="text-xs text-muted">Anahtar panelden silinir. OpenAI hesabına dokunulmaz.</span>
                <button type="submit" className="h-11 shrink-0 cursor-pointer rounded-lg bg-warn px-3 text-sm font-semibold text-white">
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
