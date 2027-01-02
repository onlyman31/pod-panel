import { createClient, getAuth } from "@/lib/supabase/server";
import { deleteDriveKey, deleteDriveOAuth, deleteEtsyOAuth, deleteOpenAiKey, deleteClaudeKey, deletePodbulCredentials, deleteTelegram, deleteMercuryToken } from "../actions";
import { BrowserJobsForm, MailsForm, ProfilesForm, ShopMapForm, TitleModeForm } from "./accounts-form";
import { loadPoolPattern } from "@/lib/rakip";
import { TelegramForm } from "./telegram-form";
import { ConnTestButton } from "./conn-test";
import { normalizeSettings } from "@/lib/app-settings";
import { EtsyForm } from "./etsy-form";
import { OpenAiForm } from "./openai-form";
import { ClaudeForm } from "./claude-form";
import { ErankHelpToggle } from "./erank-help";
import { PoolRun } from "./pool-run";
import { DriveOAuthForm } from "./drive-oauth-form";
import { DriveForm } from "./drive-form";
import { CompanyForm } from "./company-form";
import { PodbulForm } from "./podbul-form";
import { MercuryForm } from "./mercury-form";
import { EngineForm } from "./engine-form";

export default async function SettingsPage({ searchParams }: PageProps<"/ayarlar">) {
  const sp = await searchParams;
  const supabase = await createClient();
  const me = await getAuth();
  const uid = me?.id ?? "";
  const radarKey = (await supabase.rpc("kopru_token_get")).data as string | null;

  const [{ data: profile }, { data: conn }, { data: drive }, { data: ai }, { data: dw }, { data: et }, { data: appRow }, { data: shopRows }, { data: tg }, { data: merc }] = await Promise.all([
    supabase.from("profiles").select("company_name").eq("id", uid).maybeSingle(),
    supabase.from("podbul_connections").select("key_hint, updated_at").eq("owner_id", uid).maybeSingle(),
    supabase.from("drive_connections").select("client_email").eq("owner_id", uid).maybeSingle(),
    supabase.from("openai_connections").select("key_hint").eq("owner_id", uid).maybeSingle(),
    supabase.from("drive_oauth").select("client_id, google_email, root_folder_id, connected_at").eq("owner_id", uid).maybeSingle(),
    supabase.from("etsy_oauth").select("keystring, shop_id, shop_name, connected_at").eq("owner_id", uid).maybeSingle(),
    supabase.from("app_settings").select("data").eq("owner_id", uid).maybeSingle(),
    supabase.from("shops").select("id, name").order("created_at", { ascending: true }),
    supabase.from("telegram_connections").select("token_hint, chat_id").eq("owner_id", uid).maybeSingle(),
    supabase.from("mercury_connections").select("token_hint, updated_at").eq("owner_id", uid).maybeSingle(),
  ]);
  const { data: cl } = await supabase.from("claude_connections").select("key_hint").eq("owner_id", uid).maybeSingle();
  const [{ data: kwUse }, { data: prefRow }, { count: poolWaiting }] = await Promise.all([
    supabase.rpc("kw_usage_today"),
    supabase.from("ai_prefs").select("erank_help, pool_on").eq("owner_id", uid).maybeSingle(),
    supabase.from("keyword_seeds").select("seed", { count: "exact", head: true }).eq("status", "pending").lt("priority", 20),
  ]);
  const kwRows = (kwUse ?? []) as { role: string; used: number }[];
  const kwUsed = (r: string) => kwRows.filter((x) => x.role === r).reduce((a, x) => a + x.used, 0);
  const hasHavuz = kwRows.some((x) => x.role === "havuz");
  const st = normalizeSettings(appRow?.data);
  const pool = await loadPoolPattern(supabase);
  const shops = (shopRows ?? []) as { id: string; name: string }[];
  const mapped = shops.filter((s) => st.shopMap[s.id]?.etsy).length;
  const etsyMsgs: Record<string, [boolean, string]> = {
    bagli: [true, "Etsy bağlandı."],
    reddedildi: [false, "Etsy izin ekranında izin verilmedi."],
    gecersiz: [false, "Bağlantı yarıda kaldı ya da süresi doldu. Tekrar dene."],
    "anahtar-yok": [false, "Önce Keystring ve Shared Secret'ı kaydet."],
    hata: [false, typeof sp.m === "string" ? sp.m : "Bir hata oldu."],
  };
  const emsg = typeof sp.etsy === "string" ? etsyMsgs[sp.etsy] : undefined;
  const driveMsg: Record<string, [boolean, string]> = {
    bagli: [true, "Google Drive bağlandı. POD Panel klasörleri kuruldu."],
    reddedildi: [false, "Google izin ekranında izin verilmedi."],
    gecersiz: [false, "Bağlantı yarıda kaldı ya da süresi doldu. Tekrar dene."],
    kutu: [false, "Google izin ekranında Drive izninin yanındaki kutu işaretlenmedi. 'Google ile bağlan'a tekrar bas ve izin ekranında Drive kutusunu işaretle."],
    "yenileme-yok": [false, "Google kalıcı izin vermedi. Tekrar 'Google ile bağlan'a bas."],
    "istemci-yok": [false, "Önce istemci kimliği ve gizli anahtarı kaydet."],
    "kayit-hatasi": [false, "İzin kaydedilemedi. Tekrar dene."],
    hata: [false, typeof sp.m === "string" ? sp.m : "Bir hata oldu."],
  };
  const dmsg = typeof sp.drive === "string" ? driveMsg[sp.drive] : undefined;

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Ayarlar</h1>
        <p className="text-sm text-muted">Hesap: {me?.email}</p>
      </header>

      <div className="flex max-w-3xl flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">Genel</h2>
        <details id="radar" className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Pod Trend Radar okuyucusu</h2>
            <span className="flex items-center gap-3">
              <span className="text-xs text-muted">Podbul&apos;un Telegram kanalı → Trendler</span>
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4 text-sm">
            <p className="text-muted">Bilgisayarındaki küçük program kendi Telegram hesabınla &quot;Pod Trend Radar&quot; kanalının yeni mesajlarını okur ve buraya gönderir. Sadece okur, hiçbir mesaj göndermez. Ürünler Trendler sayfasında ayrı kaynak olarak, telif kontrolünden geçmiş görünür. Mesaj düzeni değişirse Telegram&apos;dan uyarı gelir.</p>
            <div>
              <div className="text-xs font-semibold text-muted">Panel anahtarı (programa bir kez yapıştırılır, kimseyle paylaşma)</div>
              <code className="mt-1 block select-all break-all rounded-lg bg-[#f6f7fb] px-3 py-2 font-mono text-[12px]">{radarKey ?? "—"}</code>
            </div>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Drive&apos;da <b>POD Panel → Telegram Okuyucu</b> klasöründeki <b>baslat.bat</b> dosyasına çift tıkla.</li>
              <li>İlk seferde senden api_id ve api_hash ister: <b>my.telegram.org</b> → telefon numaranla gir → <b>API development tools</b> → uygulama adı yaz → çıkan iki değeri programa yapıştır.</li>
              <li>Sonra yukarıdaki panel anahtarını yapıştır, telefon numaranı ve Telegram&apos;a gelen kodu programa yaz.</li>
              <li>Bitti. Pencereyi küçült; açık kaldıkça 2 saatte bir aradaki tüm yeni mesajları toplu alır.</li>
            </ol>
          </div>
        </details>
        <details id="motor" className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Mockup motoru</h2>
            <span className="flex items-center gap-3">
              <span className="text-xs text-muted">Önizlemeler nerede çizilsin</span>
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
            <EngineForm />
          </div>
        </details>
        <details className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Şirket</h2>
            <span className="flex items-center gap-3">
              <span className="text-xs font-semibold text-ink">{profile?.company_name || "—"}</span>
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
            <CompanyForm defaultName={profile?.company_name ?? ""} />
          </div>
        </details>
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">Tarayıcı ve hesaplar</h2>
        <details id="profiller" className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Chrome profilleri</h2>
            <span className="flex items-center gap-3">
              <span className="text-xs text-muted">{st.profiles.length} profil</span>
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
            <ProfilesForm initial={st.profiles} />
          </div>
        </details>
        <details className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Mağaza eşleme</h2>
            <span className="flex items-center gap-3">
              <span className="text-xs text-muted">{mapped}/{shops.length} mağaza eşli</span>
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
            <ShopMapForm shops={shops} profiles={st.profiles} initial={st.shopMap} />
          </div>
        </details>
        <details className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Takip edilen mailler</h2>
            <span className="flex items-center gap-3">
              <span className="text-xs text-muted">{st.mails.length} adres</span>
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
            <MailsForm initial={st.mails} />
          </div>
        </details>
        <details className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Tarayıcı işleri</h2>
            <span className="flex items-center gap-3">
              <span className="text-xs text-muted">{st.browser.delaySec} sn · {String(st.browser.nightHour).padStart(2, "0")}:00</span>
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
            <BrowserJobsForm initial={st.browser} />
          </div>
        </details>
        <details className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Başlık kalıbı</h2>
            <span className="flex items-center gap-3">
              <span className="text-xs text-muted">{st.titleMode === "rakip" ? "Rakiplerden öğrenilen" : "Benim kuralım"} · {pool.shops.length} rakip mağaza</span>
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
            <TitleModeForm initial={st.titleMode} pool={pool} />
          </div>
        </details>
        </div>
        <div className="flex flex-col gap-2">
          <ConnTestButton />
        <details id="etsy" open={!!emsg} className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Etsy bağlantısı (taslak ilan)</h2>
            <span className="flex items-center gap-3">
              {et?.connected_at ? (
                <span className="rounded-full bg-ok-bg px-2 py-1 text-xs font-semibold text-ok">Bağlı</span>
              ) : (
                <span className="rounded-full bg-[#f0f2f5] px-2 py-1 text-xs font-semibold text-muted">Bağlı değil</span>
              )}
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
            {emsg && <p className={"rounded-lg px-3 py-2 text-sm font-semibold " + (emsg[0] ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn")}>{emsg[1]}</p>}
            <p className="text-sm leading-relaxed text-muted">
              Kuyruktaki tasarımları Etsy&apos;ye <strong className="text-ink">taslak</strong> olarak gönderir. Panel yayınlamaz; taslağı sen kontrol edip yayınlarsın.
            </p>
            {et?.connected_at ? (
              <div className="flex flex-col gap-2 text-sm">
                <p>
                  Mağaza: <strong>{et.shop_name || "—"}</strong> {et.shop_id ? <span className="text-muted">(#{et.shop_id})</span> : null}
                </p>
                <a href="/api/etsy/start" className="text-xs text-muted underline">
                  Yeniden bağlan
                </a>
              </div>
            ) : (
              <>
                <p className="rounded-lg bg-[#f0f2f5] px-3 py-2 text-xs">
                  Etsy Developer Portal&apos;da uygulamanın Callback URL&apos;i (birebir bu olmalı):
                  <br />
                  <span className="break-all font-mono text-ink">https://pod-panel.vercel.app/api/etsy/callback</span>
                </p>
                <EtsyForm hasApp={!!et} />
                {et && (
                  <a href="/api/etsy/start" className="flex h-11 items-center justify-center rounded-lg bg-accent text-sm font-semibold text-white hover:bg-accent-dark">
                    Etsy ile bağlan
                  </a>
                )}
              </>
            )}
            {et && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">Bağlantıyı kaldır</summary>
                <form action={deleteEtsyOAuth} className="mt-2">
                  <button type="submit" className="h-9 cursor-pointer rounded-lg border border-warn px-3 text-sm font-semibold text-warn">
                    Etsy bağlantısını kaldır
                  </button>
                </form>
              </details>
            )}
          </div>
        </details>
        <details className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Podbul bağlantısı</h2>
            <span className="flex items-center gap-3">
              {conn ? (
                <span className="rounded-full bg-ok-bg px-2 py-1 text-xs font-semibold text-ok">Bağlı</span>
              ) : (
                <span className="rounded-full bg-[#f0f2f5] px-2 py-1 text-xs font-semibold text-muted">Bağlı değil</span>
              )}
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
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
          </div>
        </details>
        <details className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Mercury bağlantısı (banka, sadece okuma)</h2>
            <span className="flex items-center gap-3">
              {merc ? (
                <span className="rounded-full bg-ok-bg px-2 py-1 text-xs font-semibold text-ok">Bağlı</span>
              ) : (
                <span className="rounded-full bg-[#f0f2f5] px-2 py-1 text-xs font-semibold text-muted">Bağlı değil</span>
              )}
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
            {merc ? (
              <p className="text-sm leading-relaxed text-muted">
                Kayıtlı anahtar: <span className="font-mono text-ink">••••{merc.token_hint}</span>
                <br />
                Panel bu anahtarla sadece bakiyeyi ve hesap hareketlerini okur; para göndermez, transfer yapmaz.
              </p>
            ) : (
              <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-muted">
                <li>Mercury&apos;de sağ üstten <b>Settings → Developers (API Tokens)</b> sayfasını aç.</li>
                <li><b>Create new token</b> de, izin olarak <b>Read Only</b> seç. IP kısıtlaması sorarsa boş bırak (panel Vercel&apos;den çalışıyor).</li>
                <li>Oluşan anahtarı kopyala, aşağıya yapıştır ve <b>Bağla</b>&apos;ya bas. Anahtarı sohbete yazma.</li>
              </ol>
            )}
            <MercuryForm connected={!!merc} />
            {merc && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">Bağlantıyı kaldır</summary>
                <form action={deleteMercuryToken} className="mt-2 flex items-center gap-2">
                  <span className="text-xs text-muted">Anahtar panelden silinir. Mercury hesabına dokunulmaz.</span>
                  <button type="submit" className="h-11 shrink-0 cursor-pointer rounded-lg bg-warn px-3 text-sm font-semibold text-white">
                    Evet, kaldır
                  </button>
                </form>
              </details>
            )}
          </div>
        </details>
        <details className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Google Drive bağlantısı</h2>
            <span className="flex items-center gap-3">
              {drive ? (
                <span className="rounded-full bg-ok-bg px-2 py-1 text-xs font-semibold text-ok">Bağlı</span>
              ) : (
                <span className="rounded-full bg-[#f0f2f5] px-2 py-1 text-xs font-semibold text-muted">Bağlı değil</span>
              )}
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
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
          </div>
        </details>
        <details className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Yapay zekâ (OpenAI)</h2>
            <span className="flex items-center gap-3">
              {ai ? (
                <span className="rounded-full bg-ok-bg px-2 py-1 text-xs font-semibold text-ok">Bağlı · ••••{ai.key_hint}</span>
              ) : (
                <span className="rounded-full bg-[#f0f2f5] px-2 py-1 text-xs font-semibold text-muted">Bağlı değil</span>
              )}
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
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
          </div>
        </details>
        <details className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">eRank hesapları</h2>
            <span className="flex items-center gap-3">
              <span className="rounded-full bg-[#f0f2f5] px-2 py-1 text-xs font-semibold text-muted">
                Bugün: ürün {kwUsed("urun") + kwUsed("hepsi")}/200{hasHavuz ? ` · havuz ${kwUsed("havuz")}/200` : ""}
              </span>
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
            <p className="text-sm leading-relaxed text-muted">
              Ürün hesabı (yeni eRank) önce yeni tasarımların ve Toplu düzelt&apos;in kelimelerini arar. Havuz hesabı (eski eRank) kelime havuzunu
              doldurur. Her hesap günde en fazla 200 arama yapar; aramalar görünmeyen bir sekmede, insan hızında yapılır.
            </p>
            <PoolRun initial={!!prefRow?.pool_on} waiting={poolWaiting ?? 0} />
            <ErankHelpToggle initial={!!prefRow?.erank_help} />
          </div>
        </details>
        <details className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Yapay zekâ (Claude) · yazı işleri</h2>
            <span className="flex items-center gap-3">
              {cl ? (
                <span className="rounded-full bg-ok-bg px-2 py-1 text-xs font-semibold text-ok">Bağlı · ••••{cl.key_hint}</span>
              ) : (
                <span className="rounded-full bg-[#f0f2f5] px-2 py-1 text-xs font-semibold text-muted">Bağlı değil</span>
              )}
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
            <p className="text-sm leading-relaxed text-muted">
              Bağlanınca fikir bulma, SEO ve kalite kontrolü gibi yazı işleri Claude&apos;da (Claude Haiku 5.5) çalışabilir; harcama Claude
              kredinden düşer. Hangisinin kullanılacağını &quot;Yapay zekâ harcaması&quot; sayfasından seçersin. Anahtarı
              (console.anthropic.com → API Keys) sadece buraya yapıştır, başka yere yazma.
            </p>
            <ClaudeForm connected={!!cl} />
            {cl && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">Bağlantıyı kaldır</summary>
                <form action={deleteClaudeKey} className="mt-2 flex items-center gap-2">
                  <span className="text-xs text-muted">Anahtar panelden silinir, yazı işleri OpenAI&apos;a döner. Claude hesabına dokunulmaz.</span>
                  <button type="submit" className="h-11 shrink-0 cursor-pointer rounded-lg bg-warn px-3 text-sm font-semibold text-white">
                    Evet, kaldır
                  </button>
                </form>
              </details>
            )}
          </div>
        </details>
        <details open={!!dmsg} className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Drive&apos;a yazma (tasarım klasörleri)</h2>
            <span className="flex items-center gap-3">
              {dw?.connected_at && dw.root_folder_id ? (
                <span className="rounded-full bg-ok-bg px-2 py-1 text-xs font-semibold text-ok">Bağlı</span>
              ) : (
                <span className="rounded-full bg-[#f0f2f5] px-2 py-1 text-xs font-semibold text-muted">Bağlı değil</span>
              )}
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
            {dmsg && (
              <p className={"rounded-lg px-3 py-2 text-sm font-semibold " + (dmsg[0] ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn")}>{dmsg[1]}</p>
            )}
            <p className="text-sm leading-relaxed text-muted">
              Panel, baskıya hazırlanan tasarımları Drive&apos;ındaki <strong className="text-ink">POD Panel</strong> klasörüne yazar
              (Büyütülecek, Büyütülmüş, Baskı Dosyaları). İzin sadece panelin kendi oluşturduğu dosyalar içindir; Drive&apos;ındaki
              diğer dosyaları göremez.
            </p>
            {dw?.connected_at && dw.root_folder_id ? (
              <div className="flex flex-col gap-2 text-sm">
                <p>
                  Hesap: <strong>{dw.google_email || "—"}</strong>
                </p>
                {dw.root_folder_id && (
                  <a href={`https://drive.google.com/drive/folders/${dw.root_folder_id}`} target="_blank" rel="noreferrer" className="font-semibold text-accent underline">
                    POD Panel klasörünü Drive&apos;da aç
                  </a>
                )}
                <a href="/api/drive/oauth/start" className="text-xs text-muted underline">
                  Yeniden bağlan
                </a>
              </div>
            ) : (
              <>
                <p className="rounded-lg bg-[#f0f2f5] px-3 py-2 text-xs">
                  Google Cloud&apos;daki yönlendirme adresi (birebir bu olmalı):
                  <br />
                  <span className="break-all font-mono text-ink">https://pod-panel.vercel.app/api/drive/oauth/callback</span>
                </p>
                {!dw?.connected_at && <DriveOAuthForm hasClient={!!dw} />}
                {dw && (
                  <a href="/api/drive/oauth/start" className="flex h-11 items-center justify-center rounded-lg bg-accent text-sm font-semibold text-white hover:bg-accent-dark">
                    Google ile bağlan
                  </a>
                )}
              </>
            )}
            {dw && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">Bağlantıyı kaldır</summary>
                <form action={deleteDriveOAuth} className="mt-2 flex items-center gap-2">
                  <span className="text-xs text-muted">İzin panelden silinir. Drive&apos;daki dosyalara dokunulmaz.</span>
                  <button type="submit" className="h-11 shrink-0 cursor-pointer rounded-lg bg-warn px-3 text-sm font-semibold text-white">
                    Evet, kaldır
                  </button>
                </form>
              </details>
            )}
          </div>
        </details>
        <details id="telegram" className="group rounded-xl border border-line bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-base font-bold">Telegram botu</h2>
            <span className="flex items-center gap-3">
              {tg ? (
                <span className="rounded-full bg-ok-bg px-2 py-1 text-xs font-semibold text-ok">Bağlı · ••••{tg.token_hint}</span>
              ) : (
                <span className="rounded-full bg-[#f0f2f5] px-2 py-1 text-xs font-semibold text-muted">Bağlı değil</span>
              )}
              <span className="text-muted transition-transform group-open:rotate-90" aria-hidden>›</span>
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
            <p className="text-sm leading-relaxed text-muted">
              İleride onaylar ve bildirimler (sipariş, uyarı, yeni tasarım onayı) Telegram&apos;dan gelecek. Telegram&apos;da <strong className="text-ink">@BotFather</strong>&apos;a /newbot yazıp bot oluştur, verdiği anahtarı buraya yapıştır. Sonra kendi botuna /start yaz; sohbet numaranı <strong className="text-ink">@userinfobot</strong> söyler. Anahtar şifreli kasada durur.
            </p>
            <TelegramForm connected={!!tg} chatId={tg?.chat_id ?? ""} />
            {tg && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">Bağlantıyı kaldır</summary>
                <form action={deleteTelegram} className="mt-2 flex items-center gap-2">
                  <span className="text-xs text-muted">Bot anahtarı panelden silinir. Telegram&apos;daki bota dokunulmaz.</span>
                  <button type="submit" className="h-11 shrink-0 cursor-pointer rounded-lg bg-warn px-3 text-sm font-semibold text-white">
                    Evet, kaldır
                  </button>
                </form>
              </details>
            )}
          </div>
        </details>
        </div>
      </div>
    </>
  );
}
