"use client";

import { useRef, useState, useTransition } from "react";
import { saveAppSettings } from "../actions";
import { chromeProfiles, type LocalChromeProfile } from "@/lib/engine-client";
import type { AppSettings, ChromeProfile, ShopMap } from "@/lib/app-settings";

const input = "h-9 w-full rounded-lg border border-line-strong bg-white px-2.5 text-sm outline-none focus:border-accent";
const btn = "h-9 cursor-pointer rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold hover:border-ink disabled:opacity-50";
const primary = "h-9 cursor-pointer rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-50";
const rid = () => Math.random().toString(36).slice(2, 10);

function useSaver() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = (patch: Partial<AppSettings>) =>
    start(async () => {
      const r = await saveAppSettings(patch);
      setMsg(r.ok ? { ok: true, text: "Kaydedildi ✓" } : { ok: false, text: r.error ?? "Olmadı." });
    });
  const note = msg && <span className={"text-sm font-semibold " + (msg.ok ? "text-ok" : "text-warn")}>{msg.text}</span>;
  return { pending, save, note, setMsg };
}

/** Chrome profilleri: klasör ↔ Gmail eşlemesi. Bilgisayardan otomatik getirilir; klasör değişirse Gmail'den bulunup düzeltilir. */
export function ProfilesForm({ initial }: { initial: ChromeProfile[] }) {
  const [rows, setRows] = useState<ChromeProfile[]>(initial);
  const [local, setLocal] = useState<LocalChromeProfile[] | null>(null);
  const [scan, setScan] = useState("");
  const { pending, save, note } = useSaver();
  const set = (id: string, k: keyof ChromeProfile, v: string) => setRows((l) => l.map((r) => (r.id === id ? { ...r, [k]: v } : r)));

  const fetchLocal = async () => {
    setScan("Bilgisayardan okunuyor…");
    const r = await chromeProfiles();
    if (!r) return setScan("Bilgisayardaki motor açık değil. Motoru başlatıp tekrar dene.");
    if (r.ok && !Array.isArray(r.profiles)) return setScan("Motorun yeni sürümü gerekiyor: Mockup Motoru klasöründeki Otomatik-Baslat-Kur.bat'a bir kez çift tıkla.");
    if (!r.ok) return setScan(r.error === "eski" ? "Motorun yeni sürümü gerekiyor: Mockup Motoru klasöründeki Otomatik-Baslat-Kur.bat'a bir kez çift tıkla." : r.error ?? "Okunamadı.");
    const list = r.profiles ?? [];
    setLocal(list);
    // Gmail'e göre eşle: varsa klasörü güncelle, yoksa yeni satır ekle
    let updated = 0;
    let added = 0;
    setRows((cur) => {
      const next = [...cur];
      for (const p of list) {
        const i = p.email ? next.findIndex((r) => r.email && r.email === p.email) : next.findIndex((r) => r.dir === p.dir);
        if (i >= 0) {
          if (next[i].dir !== p.dir) {
            next[i] = { ...next[i], dir: p.dir };
            updated++;
          }
        } else {
          next.push({ id: rid(), label: p.name || p.dir, dir: p.dir, email: p.email });
          added++;
        }
      }
      return next;
    });
    setScan(`${list.length} profil bulundu${added ? `, ${added} yeni eklendi` : ""}${updated ? `, ${updated} klasör güncellendi` : ""}. Kaydet'e basmayı unutma.`);
  };

  const status = (r: ChromeProfile) => {
    if (!local) return null;
    const byDir = local.find((p) => p.dir === r.dir);
    if (!byDir) return <span className="text-warn">klasör yok</span>;
    if (r.email && byDir.email && byDir.email !== r.email) return <span className="text-warn">Gmail uyuşmuyor ({byDir.email})</span>;
    return <span className="text-ok">✓ doğru</span>;
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-muted">
        Panel tarayıcıda iş yaparken (Etsy, eRank, Podbul) doğru Chrome oturumunu bu listeden bulur. Kimlik Gmail&apos;dir; profil klasörü değişse bile Gmail&apos;den doğru profil bulunur ve klasör kendiliğinden güncellenir.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn} onClick={() => void fetchLocal()}>
          ⟳ Bilgisayardan getir ve kontrol et
        </button>
        {scan && <span className="text-xs text-muted">{scan}</span>}
      </div>
      <div className="overflow-hidden rounded-lg border border-line">
        <div className="grid grid-cols-[1.1fr_1fr_1.4fr_auto_auto] gap-2 bg-[#f6f7f9] px-3 py-2 text-xs font-semibold text-muted">
          <span>Ad (sen ver)</span>
          <span>Profil klasörü</span>
          <span>Gmail</span>
          <span>Durum</span>
          <span />
        </div>
        {rows.length === 0 && <p className="px-3 py-3 text-sm text-muted">Henüz profil yok. “Bilgisayardan getir”e bas ya da elle ekle.</p>}
        {rows.map((r) => (
          <div key={r.id} className="grid grid-cols-[1.1fr_1fr_1.4fr_auto_auto] items-center gap-2 border-t border-line px-3 py-2">
            <input className={input} value={r.label} onChange={(e) => set(r.id, "label", e.target.value)} placeholder="ör. SahinKayaStudio" />
            <input className={input + " font-mono text-xs"} value={r.dir} onChange={(e) => set(r.id, "dir", e.target.value)} placeholder="Profile 3" />
            <input className={input} value={r.email} onChange={(e) => set(r.id, "email", e.target.value)} placeholder="hesap@gmail.com" />
            <span className="min-w-20 text-xs font-semibold">{status(r)}</span>
            <button type="button" onClick={() => setRows((l) => l.filter((x) => x.id !== r.id))} className="h-9 w-9 cursor-pointer rounded-lg text-muted hover:bg-warn-bg hover:text-warn" title="Satırı sil">
              ✕
            </button>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" className={btn} onClick={() => setRows((l) => [...l, { id: rid(), label: "", dir: "", email: "" }])}>
          ＋ Profil ekle
        </button>
        <button type="button" disabled={pending} className={primary} onClick={() => save({ profiles: rows })}>
          {pending ? "Kaydediliyor…" : "Kaydet"}
        </button>
        {note}
      </div>
    </div>
  );
}

/** Mağaza eşleme: her mağazanın Etsy, eRank ve Podbul işleri hangi Chrome profilinde açılacak */
export function ShopMapForm({ shops, profiles, initial }: { shops: { id: string; name: string }[]; profiles: ChromeProfile[]; initial: Record<string, ShopMap> }) {
  const [map, setMap] = useState<Record<string, ShopMap>>(initial);
  const { pending, save, note } = useSaver();
  const set = (shop: string, k: keyof ShopMap, v: string) => setMap((m) => ({ ...m, [shop]: { ...(m[shop] ?? {}), [k]: v || undefined } }));
  const opt = (
    <>
      <option value="">— seç —</option>
      {profiles.map((p) => (
        <option key={p.id} value={p.id}>
          {p.label || p.dir} {p.email ? `· ${p.email}` : ""}
        </option>
      ))}
    </>
  );
  if (!shops.length) return <p className="text-sm text-muted">Önce Mağazalarım&apos;dan mağaza ekle.</p>;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-muted">Aynı bilgisayarda birden çok Etsy mağazası kullanabilirsin; panel her mağazanın işini kendi Chrome oturumunda açar.</p>
      {profiles.length === 0 && <p className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">Önce yukarıdaki “Chrome profilleri”ne profil ekle.</p>}
      <div className="overflow-hidden rounded-lg border border-line">
        <div className="grid grid-cols-[1fr_1.3fr_1.3fr_1.3fr] gap-2 bg-[#f6f7f9] px-3 py-2 text-xs font-semibold text-muted">
          <span>Mağaza</span>
          <span>Etsy profili</span>
          <span>eRank profili</span>
          <span>Podbul profili</span>
        </div>
        {shops.map((s) => (
          <div key={s.id} className="grid grid-cols-[1fr_1.3fr_1.3fr_1.3fr] items-center gap-2 border-t border-line px-3 py-2">
            <span className="truncate text-sm font-semibold">{s.name}</span>
            {(["etsy", "erank", "podbul"] as const).map((k) => (
              <select key={k} className={input} value={map[s.id]?.[k] ?? ""} onChange={(e) => set(s.id, k, e.target.value)}>
                {opt}
              </select>
            ))}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" disabled={pending} className={primary} onClick={() => save({ shopMap: map })}>
          {pending ? "Kaydediliyor…" : "Kaydet"}
        </button>
        {note}
      </div>
    </div>
  );
}

/** Takip edilen mailler: sadece Etsy ve Podbul'dan gelenler gösterilecek */
export function MailsForm({ initial }: { initial: { email: string; note?: string }[] }) {
  const [rows, setRows] = useState(initial);
  const [add, setAdd] = useState("");
  const { pending, save, note, setMsg } = useSaver();
  const addRef = useRef<HTMLInputElement>(null);
  const push = () => {
    // Chrome otomatik doldurması bazen React state'ine yansımaz; kutunun gerçek değerini oku
    const e = (addRef.current?.value || add).trim().toLowerCase();
    if (!/.+@.+\..+/.test(e)) return setMsg({ ok: false, text: "Geçerli bir e-posta yaz." });
    if (rows.some((r) => r.email === e)) return setMsg({ ok: false, text: "Bu adres zaten listede." });
    setRows((l) => [...l, { email: e }]);
    setAdd("");
    setMsg(null);
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-muted">
        Panel bu hesaplara gelen maillerden <strong className="text-ink">sadece Etsy ve Podbul</strong>&apos;dan gelenleri gösterecek (sipariş, uyarı, telif bildirimi); gerisi hiç gösterilmez. Hesapları Google girişiyle bağlama adımı mağaza analiziyle birlikte gelecek.
      </p>
      <div className="flex flex-wrap gap-2">
        {rows.length === 0 && <span className="text-sm text-muted">Henüz adres yok.</span>}
        {rows.map((r) => (
          <span key={r.email} className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-white py-1 pl-3 pr-1.5 text-sm">
            {r.email}
            <button type="button" onClick={() => setRows((l) => l.filter((x) => x.email !== r.email))} className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-warn-bg hover:text-warn" title="Çıkar">
              ✕
            </button>
          </span>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <input
          ref={addRef}
          type="email"
          name="email"
          autoComplete="email"
          className={input + " max-w-sm"}
          value={add}
          onChange={(e) => setAdd(e.target.value)}
          onInput={(e) => setAdd((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), push())}
          placeholder="hesap@gmail.com"
        />
        <button type="button" className={btn} onClick={push}>
          ＋ Ekle
        </button>
        <button type="button" disabled={pending} className={primary} onClick={() => save({ mails: rows })}>
          {pending ? "Kaydediliyor…" : "Kaydet"}
        </button>
        {note}
      </div>
    </div>
  );
}

/** Tarayıcı işleri: insan hızı ve gece veri çekme saati */
export function BrowserJobsForm({ initial }: { initial: { delaySec: number; nightHour: number } }) {
  const [delay, setDelay] = useState(initial.delaySec);
  const [hour, setHour] = useState(initial.nightHour);
  const { pending, save, note } = useSaver();
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm leading-relaxed text-muted">
        Tarayıcı işleri senin önüne açılmaz; arka planda ayrı sekmede, insan hızında yürür. Bilgisayarı kullanmaya devam edebilirsin.
      </p>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-semibold">
          Sayfalar arası bekleme: <span className="text-accent">{delay} saniye</span>
        </span>
        <input type="range" min={5} max={30} value={delay} onChange={(e) => setDelay(Number(e.target.value))} className="max-w-sm accent-[#2f6fdb]" />
        <span className="text-xs text-muted">Az bekleme hızlıdır ama Etsy&apos;nin bot kontrolüne takılma riski artar. 8–12 saniye önerilir.</span>
      </label>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-semibold">Günlük veri çekme saati</span>
        <select className={input + " max-w-[160px]"} value={hour} onChange={(e) => setHour(Number(e.target.value))}>
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {String(h).padStart(2, "0")}:00
            </option>
          ))}
        </select>
        <span className="text-xs text-muted">Mağaza istatistikleri her gün bu saatte, Türkiye saatiyle çekilir (bilgisayar ve Chrome açık olmalı).</span>
      </label>
      <div className="flex items-center gap-3">
        <button type="button" disabled={pending} className={primary} onClick={() => save({ browser: { delaySec: delay, nightHour: hour } })}>
          {pending ? "Kaydediliyor…" : "Kaydet"}
        </button>
        {note}
      </div>
    </div>
  );
}

type PoolShop = { shop: string; winners: number; len: number; ccStart: number; ccEnd: number; ccNone: number };
/** Başlık kalıbı: benim kuralım ya da rakiplerin kazanan ilanlarından öğrenilen (sadece seçince değişir) */
export function TitleModeForm({ initial, pool }: { initial: "benim" | "rakip"; pool: { shops: PoolShop[]; ccEnd: boolean; ccEndShops: string[]; medianLen: number | null } }) {
  const [mode, setMode] = useState(initial);
  const { pending, save, note } = useSaver();
  const opt = (id: "benim" | "rakip", title: string, desc: string, disabled = false) => (
    <label className={"flex cursor-pointer gap-3 rounded-xl border p-3.5 text-sm transition " + (mode === id ? "border-accent bg-[#edf3fe]" : "border-line hover:border-line-strong") + (disabled ? " cursor-not-allowed opacity-50" : "")}>
      <input type="radio" name="titleMode" className="mt-0.5 accent-[#2f6fdb]" checked={mode === id} disabled={disabled} onChange={() => setMode(id)} />
      <span className="flex flex-col gap-0.5">
        <b>{title}</b>
        <span className="text-xs text-muted">{desc}</span>
      </span>
    </label>
  );
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm leading-relaxed text-muted">
        Yüklediğin rakip mağazaların kazanan ilanları (satışı olan ya da günde 10+ görüntülenen) tek havuzda toplanır. Bir kalıp en az 2 mağazada çoğunluksa güçlü sayılır. Sen seçmeden başlık kuralın değişmez; kelimeler, etiket kuralları ve en çok aranan kelimeyi başlıkta tutma kuralı her iki seçenekte de aynen kalır.
      </p>
      {pool.shops.length ? (
        <div className="overflow-hidden rounded-xl border border-line text-[12.5px]">
          <table className="w-full">
            <thead className="bg-[#f6f7f9] text-left text-[11px] uppercase text-muted">
              <tr><th className="px-3 py-2">Mağaza</th><th className="px-3">Kazanan</th><th className="px-3">Ort. başlık</th><th className="px-3">Comfort Colors başta / sonda / yok</th></tr>
            </thead>
            <tbody>
              {pool.shops.map((s) => (
                <tr key={s.shop} className="border-t border-line"><td className="px-3 py-1.5 font-semibold">{s.shop}</td><td className="px-3">{s.winners}</td><td className="px-3">{s.len}</td><td className="px-3">{s.ccStart} / {s.ccEnd} / {s.ccNone}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-xl bg-[#f6f7f9] px-3.5 py-3 text-sm text-muted">Henüz rakip mağaza yüklenmedi. Veri yükleme → Rakip mağaza sekmesinden eRank CSV&apos;lerini yükle (en az 3–5 mağaza önerilir).</div>
      )}
      <div className="grid gap-2 md:grid-cols-2">
        {opt("benim", "Benim kuralım", "Comfort Colors başlığın başında (şu anki kural).")}
        {opt("rakip", "Rakiplerden öğrenilen", pool.ccEnd ? `Comfort Colors başlığın sonunda (${pool.ccEndShops.length} mağazada güçlü: ${pool.ccEndShops.join(", ")}).` : "Henüz güçlü kalıp yok: en az 2 mağazada aynı kalıp görülmeli.", !pool.ccEnd && initial !== "rakip")}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" disabled={pending || mode === initial} className={primary} onClick={() => save({ titleMode: mode })}>
          {pending ? "Kaydediliyor…" : "Kaydet"}
        </button>
        {note}
      </div>
    </div>
  );
}
