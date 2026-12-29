"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KINDS, type VeriKind } from "./kinds";
import { enableReminders, markDone, setAdListing } from "./actions";

type Report = { okRows: number; dup?: number; ambiguous?: string[]; unsure: string[]; unmatched: string[]; warnings: string[]; period: string; day?: string | null; totals?: { visits: number | null; orders: number | null; revenue: number | null; favorites: number | null; carts: number | null } | null };
type Upload = { kind: string; period: string; summary: { okRows?: number; ozet?: boolean; unsure?: number; unmatched?: number; images?: number }; created_at: string };

const RANGES: Record<VeriKind, { id: string; label: string }[]> = {
  istatistik: [
    { id: "dun", label: "Dün (her gün)" },
    { id: "iki", label: "Eksik gün (Custom: o gün + ertesi gün)" },
    { id: "son7", label: "Son 7 gün (haftalık kontrol)" },
    { id: "son30", label: "Son 30 gün" },
    { id: "tum", label: "Tüm zamanlar" },
  ],
  reklam: [{ id: "son30", label: "Son 30 gün" }, { id: "son7", label: "Son 7 gün" }, { id: "yil", label: "Bu yıl (This year)" }, { id: "dun", label: "Dün (Yesterday)" }, { id: "bugun", label: "Bugün (Today)" }],
  kelime: [{ id: "son30", label: "Son 30 gün" }, { id: "son7", label: "Son 7 gün" }],
  arama: [{ id: "son7", label: "Son 7 gün" }, { id: "son30", label: "Son 30 gün" }],
  trend: [{ id: "son30", label: "Son 30 gün (ilk yükleme)" }, { id: "son7", label: "Son 7 gün (haftalık)" }, { id: "dun", label: "Dün (Yesterday)" }],
  rakip: [{ id: "tum", label: "Mağazanın tüm ilanları" }],
};
const istToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const shift = (d: string, n: number) => new Date(new Date(d + "T12:00:00Z").getTime() + n * 86400_000).toISOString().slice(0, 10);
const trDay = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("tr-TR", { day: "numeric", month: "short", weekday: "short" });
const START = "2026-12-24"; // günlük yüklemelerin başladığı gün

export type Ambig = { id: number; title: string; spend: number; orders: number; period: string; candidates: { id: number; title: string; image: string | null; state: string }[] };

export function VeriView({ kind, uploads, days, done, ambig = [], rakip = [] }: { kind: VeriKind; uploads: Upload[]; days: string[]; done: string[]; ambig?: Ambig[]; rakip?: RakipShop[] }) {
  const k = KINDS.find((x) => x.id === kind)!;
  const router = useRouter();
  const [range, setRange] = useState(RANGES[kind][0].id);
  const [day, setDay] = useState(() => shift(istToday(), -1));
  const [again, setAgain] = useState(false);
  const [files, setFiles] = useState<{ file: File; url: string }[]>([]);
  const [busy, start] = useTransition();
  const [res, setRes] = useState<{ ok: boolean; error?: string; report?: Report } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [tg, setTg] = useState<{ ok: boolean; message: string } | null>(null);

  // tek seferde en fazla 6 görüntü; fazlası eklenmez ve uyarı çıkar (sessizce atlanmaz)
  const [over, setOver] = useState(0);
  const add = useCallback((list: File[]) => {
    const imgs = list.filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) return;
    setFiles((cur) => {
      const next = [...cur, ...imgs.map((file) => ({ file, url: URL.createObjectURL(file) }))];
      setOver(Math.max(0, next.length - 6));
      next.slice(6).forEach((f) => URL.revokeObjectURL(f.url));
      return next.slice(0, 6);
    });
  }, []);
  // Ctrl+V: panoda ekran görüntüsü varsa doğrudan eklenir (indirmeye gerek yok)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = [...(e.clipboardData?.items ?? [])].filter((i) => i.type.startsWith("image/"));
      if (!items.length) return;
      e.preventDefault();
      add(items.map((i, n) => {
        const f = i.getAsFile()!;
        return new File([f], `ekran-${Date.now()}-${n}.png`, { type: f.type || "image/png" });
      }));
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [add]);

  const send = () =>
    start(async () => {
      setRes(null);
      const fd = new FormData();
      fd.append("kind", kind);
      fd.append("range", range);
      fd.append("day", day);
      if (again) fd.append("yeniden", "1");
      for (const f of files) fd.append("images", f.file);
      const r = await fetch("/api/veri", { method: "POST", body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: "Sunucuya ulaşılamadı (görüntüler çok büyük olabilir)." }));
      setRes(r);
      if (r.ok) {
        files.forEach((f) => URL.revokeObjectURL(f.url));
        setFiles([]);
        setOver(0);
        setAgain(false);
        router.refresh();
      }
    });

  // son 7 gün: atıldı mı, yapıldı işaretlendi mi
  const today = istToday();
  const last = Array.from({ length: 7 }, (_, i) => shift(today, -(i + 1))).filter((d) => d >= START);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">📥 Veri yükleme</h1>
        <p className="mt-1 text-sm text-muted">Etsy&apos;nin sayfalarını sen açıp ekran görüntüsünü buraya yapıştırırsın; panel rakamları okur. Etsy&apos;ye hiçbir otomatik bağlantı yok, Etsy kurallarına uygun.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {KINDS.map((x) => (
          <Link
            key={x.id}
            href={`/veri?tur=${x.id}`}
            title={`${x.often} · Nereden: ${x.where}`}
            className={"inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-sm font-semibold transition " + (x.id === kind ? "border-accent bg-accent text-white shadow-sm" : "border-line-strong bg-white hover:border-accent hover:text-accent")}
          >
            {x.emoji} {x.label}
            <span className={"rounded-full px-2 py-0.5 text-[10.5px] font-bold " + (x.id === kind ? "bg-white/20" : "bg-[#eef1f6] text-muted")}>{x.often}</span>
          </Link>
        ))}
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,.06)]">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl bg-[#edf3fe] p-3.5 text-[13px] leading-relaxed text-[#1e4fb8]">
              <div className="mb-1 font-bold">📍 Nereden?</div>
              {k.where}
            </div>
            <div className="rounded-xl bg-[#e9f7ef] p-3.5 text-[13px] leading-relaxed text-[#0f5e3a]">
              <div className="mb-1 font-bold">🎯 Ne işe yarar?</div>
              {k.why}
            </div>
          </div>
          <ol className="flex flex-col gap-1.5 text-[13px]">
            {k.steps.map((s, i) => (
              <li key={s} className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-accent text-[11px] font-bold text-white">{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>

          {kind === "rakip" ? (
            <RakipUpload />
          ) : (
          <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-[12px] font-semibold text-muted">
              Etsy&apos;de seçtiğin dönem
              <select value={range} onChange={(e) => setRange(e.target.value)} className="h-10 rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold text-ink">
                {RANGES[kind].map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </select>
            </label>
            {kind === "istatistik" && (range === "dun" || range === "iki") && (
              <>
                <label className="flex flex-col gap-1 text-[12px] font-semibold text-muted">
                  {range === "iki" ? "Eksik gün (Etsy'de başlangıç)" : "Hangi gün?"}
                  <input type="date" value={day} max={shift(today, range === "iki" ? -2 : -1)} onChange={(e) => setDay(e.target.value)} className="h-10 rounded-lg border border-line-strong px-3 text-sm font-semibold text-ink" />
                </label>
                <label className="flex h-10 items-center gap-2 text-[13px] font-medium">
                  <input type="checkbox" checked={again} onChange={(e) => setAgain(e.target.checked)} className="h-4 w-4" /> Bu günü yeniden yükle
                </label>
              </>
            )}
          </div>

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              add([...e.dataTransfer.files]);
            }}
            onClick={() => fileRef.current?.click()}
            className="flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#c7d7f6] bg-[#f7f9fe] p-5 text-center hover:border-accent"
          >
            <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ""; }} />
            <div className="text-3xl">📋</div>
            <div className="text-sm font-bold">Ekran görüntüsünü al, buraya <kbd className="rounded border border-line-strong bg-white px-1.5 py-0.5 font-mono text-xs">Ctrl</kbd> + <kbd className="rounded border border-line-strong bg-white px-1.5 py-0.5 font-mono text-xs">V</kbd> yap</div>
            <div className="text-xs text-muted">İstersen sürükle bırak ya da tıkla, dosya seç · tek seferde en fazla 6 görüntü</div>
          </div>

          {over > 0 && (
            <div className="rounded-xl bg-[#fff6dc] px-4 py-2.5 text-[13px] font-semibold text-[#92650a]">⚠ Tek seferde en fazla 6 görüntü: {over} görüntü eklenmedi. Önce bu 6&apos;yı gönder, sonra kalanları yapıştır (30 dakika içinde aynı listeye eklenir).</div>
          )}
          {files.length > 0 && (
            <div className="flex flex-wrap gap-3">
              {files.map((f, i) => (
                <div key={f.url} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f.url} alt="" className="h-28 w-40 rounded-lg border border-line object-cover object-top" />
                  <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 text-[11px] font-bold text-white">{i + 1}</span>
                  <button type="button" onClick={() => { setFiles(files.filter((x) => x !== f)); setOver(0); }} className="absolute right-1 top-1 h-6 w-6 cursor-pointer rounded-md bg-white/90 text-xs font-bold text-warn">✕</button>
                </div>
              ))}
            </div>
          )}

          <button type="button" disabled={!files.length || busy} onClick={send} className="h-11 cursor-pointer rounded-xl bg-accent text-sm font-semibold text-white shadow-sm hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40">
            {busy ? `⏳ Okunuyor… (${files.length} görüntü, her biri iki kez)` : `Oku ve kaydet${files.length ? ` · ${files.length} görüntü` : ""}`}
          </button>

          {res && !res.ok && <div className="rounded-xl bg-warn-bg px-4 py-3 text-sm font-semibold text-warn">{res.error}</div>}
          {res?.ok && res.report && (
            <div className="flex flex-col gap-2 rounded-xl border border-[#bfe3cf] bg-ok-bg/60 p-4 text-[13px]">
              <div className="font-bold text-ok">✓ {res.report.okRows === 0 && res.report.totals ? "Mağaza özeti kaydedildi" : `${res.report.okRows} ilan satırı kaydedildi${res.report.totals ? " + mağaza özeti" : ""}`}{res.report.dup ? ` (${res.report.dup} tekrar eden satır bir kez sayıldı)` : ""} {res.report.period ? `· Etsy'de görünen dönem: ${res.report.period}` : ""}{res.report.day ? ` · gün: ${trDay(res.report.day)}` : ""}</div>
              {res.report.totals && (
                <div className="text-ink">
                  Özet: {res.report.totals.visits ?? "—"} ziyaret · {res.report.totals.orders ?? "—"} sipariş · ${res.report.totals.revenue ?? "—"} gelir · {res.report.totals.favorites ?? "—"} favori · {res.report.totals.carts ?? "—"} sepet
                </div>
              )}
              {res.report.warnings.map((w) => (
                <div key={w} className={w.startsWith("✓") ? "font-semibold text-ok" : "rounded-lg bg-[#fff6dc] px-3 py-2 font-medium text-[#92650a]"}>{w.startsWith("✓") ? w : `⚠ ${w}`}</div>
              ))}
              {res.report.unsure.length > 0 && (
                <div className="rounded-lg bg-warn-bg px-3 py-2 text-warn">
                  <b>{res.report.unsure.length} satır kaydedilmedi</b> (iki okumada farklı çıktı, görüntüyü daha net/yakın alıp yeniden yapıştır): {res.report.unsure.slice(0, 6).join(" · ")}
                </div>
              )}
              {(res.report.ambiguous?.length ?? 0) > 0 && (
                <div className="rounded-lg bg-[#fff6dc] px-3 py-2 text-[#92650a]">
                  <b>{res.report.ambiguous!.length} satırın başlığı birden fazla ilana uyuyor</b>, panel tahmin etmedi. Aşağıdaki &quot;Hangisi?&quot; kutusundan doğru ilanı seç.
                </div>
              )}
              {res.report.unmatched.length > 0 && (
                <div className="rounded-lg bg-[#eef1f6] px-3 py-2 text-[#4b5563]">
                  <b>{res.report.unmatched.length} başlık panelde bir ilanla eşleşmedi</b> (başlık görüntüde çok kısa kesilmiş olabilir): {res.report.unmatched.slice(0, 6).join(" · ")}
                </div>
              )}
            </div>
          )}
          </>
          )}
        </section>
        {kind === "reklam" && ambig.length > 0 && <AmbigBox rows={ambig} />}
        {kind === "rakip" && <RakipShops shops={rakip} />}

        <aside className="flex flex-col gap-4">
          {kind === "istatistik" && (
            <div className="rounded-2xl border border-line bg-white p-4">
              <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted">Günlük takip · son günler</div>
              {last.length === 0 && <p className="text-[13px] text-muted">İlk günlük yükleme 25 Aralık sabahı (24 Aralık için).</p>}
              {last.map((d) => {
                const up = days.includes(d);
                const ok = done.includes(`gunluk:${d}`);
                return (
                  <div key={d} className="flex items-center justify-between gap-2 border-b border-dashed border-line py-1.5 text-[13px] last:border-0">
                    <span className="font-semibold">{trDay(d)}</span>
                    <span className="flex items-center gap-1.5">
                      <span className={"rounded-full px-2 py-0.5 text-[11px] font-bold " + (up ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn")}>{up ? "atıldı" : "atılmadı"}</span>
                      <button
                        type="button"
                        onClick={() => start(async () => { await markDone("gunluk", d, !ok); router.refresh(); })}
                        className={"h-7 cursor-pointer rounded-lg px-2 text-[11px] font-bold " + (ok ? "bg-ok text-white" : "border border-line-strong bg-white hover:border-accent hover:text-accent")}
                      >
                        {ok ? "✓ Yapıldı" : "Yapıldı"}
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="rounded-2xl border border-[#c7d7f6] bg-[#f7f9fe] p-4">
            <div className="mb-1 text-[13px] font-bold">🔔 Telegram hatırlatmaları</div>
            <p className="text-[12px] leading-relaxed text-muted">Her sabah 10:00 ve akşam 20:00: atılmayan ve &quot;Yapıldı&quot; işaretlenmeyen günler (birikir). Pazartesi haftalık işler ve haftalık özet. Düzeltmelerin 7. ve 14. gün sonucu.</p>
            <button type="button" disabled={busy} onClick={() => start(async () => setTg(await enableReminders()))} className="mt-2 h-9 w-full cursor-pointer rounded-lg bg-accent text-[13px] font-semibold text-white hover:brightness-105 disabled:opacity-60">
              Aç / şimdi dene
            </button>
            {tg && <p className={"mt-2 text-[12px] font-semibold " + (tg.ok ? "text-ok" : "text-warn")}>{tg.message}</p>}
          </div>
          <div className="rounded-2xl border border-line bg-white p-4">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted">Son yüklemeler</div>
            {uploads.length === 0 && <p className="text-[13px] text-muted">Henüz yükleme yok.</p>}
            {uploads.map((u) => (
              <div key={u.created_at} className="flex justify-between gap-2 border-b border-line py-1.5 text-[12.5px] last:border-0">
                <span>
                  {KINDS.find((x) => x.id === u.kind)?.emoji} {KINDS.find((x) => x.id === u.kind)?.label ?? u.kind} · {!u.summary.okRows && u.summary.ozet ? "mağaza özeti" : `${u.summary.okRows ?? 0} satır`}
                </span>
                <span className="text-muted">{new Date(u.created_at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</span>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

/** Reklam satırı hangi ilana ait? Görünen başlık birden fazla ilanın başıyla aynıysa panel tahmin etmez, sen seçersin. */
function AmbigBox({ rows }: { rows: Ambig[] }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [done, setDone] = useState<Record<number, number>>({});
  const [copied, setCopied] = useState<number | null>(null);
  const [num, setNum] = useState<Record<number, string>>({});
  const [err, setErr] = useState<Record<number, string>>({});
  const multi = rows.filter((r) => r.candidates.length > 1 && !done[r.id]);
  const none = rows.filter((r) => r.candidates.length === 0);
  if (!multi.length && !none.filter((r) => !done[r.id]).length) return null;
  const pick = (adId: number, lid: number) =>
    start(async () => {
      const r = await setAdListing(adId, lid);
      if (r.ok) {
        setDone((d) => ({ ...d, [adId]: lid }));
        router.refresh();
      }
    });
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-[#f1dc9c] bg-[#fffbeb] p-5">
      {multi.length > 0 && (
        <>
          <div className="text-[15px] font-bold">🤔 Hangisi? · {multi.length} reklam satırı birden fazla ilana uyuyor</div>
          <p className="text-[12.5px] text-[#7a5a0a]">Etsy reklam tablosunda başlık kesik görünüyor ve görünen kısım bu ilanların başıyla harfi harfine aynı. Panel tahmin etmedi; doğru ilanı sen seç (Etsy Ads&apos;te küçük resme bakarak).</p>
          {multi.map((r) => (
            <div key={r.id} className="rounded-xl border border-[#f1dc9c] bg-white p-3">
              <div className="mb-2 text-[13px]">
                <b>{r.title}</b> <span className="text-muted">· harcama ${r.spend.toFixed(2)} · {r.orders} sipariş</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {r.candidates.map((c) => (
                  <div key={c.id} className="flex w-[280px] flex-col gap-1.5 rounded-lg border border-line-strong bg-white p-2 text-[12px]">
                    <div className="flex items-center gap-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {c.image ? <img src={c.image} alt="" className="h-12 w-12 shrink-0 rounded-md object-cover" /> : <span className="h-12 w-12 shrink-0 rounded-md bg-[#eef0f4]" />}
                      <span className="line-clamp-2 min-w-0 font-semibold" title={c.title}>{c.title}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(String(c.id));
                          setCopied(c.id);
                          setTimeout(() => setCopied((x) => (x === c.id ? null : x)), 1500);
                        }}
                        title="İlan numarasını kopyala"
                        className="cursor-pointer rounded-md bg-[#eef1f6] px-2 py-1 font-mono text-[11px] font-semibold text-[#4b5563] hover:bg-[#e2e7ef]"
                      >
                        {copied === c.id ? "✓ kopyalandı" : `📋 ${c.id}`}
                      </button>
                      <a href={`https://www.etsy.com/listing/${c.id}`} target="_blank" rel="noreferrer" className="rounded-md px-1.5 py-1 text-[11px] font-semibold text-accent hover:underline">
                        Etsy&apos;de aç ↗
                      </a>
                      <span className="text-[11px] text-muted">{c.state === "active" ? "aktif" : c.state}</span>
                    </div>
                    <button type="button" disabled={busy} onClick={() => pick(r.id, c.id)} className="h-8 cursor-pointer rounded-md bg-accent text-[12px] font-semibold text-white hover:brightness-105 disabled:opacity-60">
                      Bu ilan
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </>
      )}
      {none.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg bg-white px-3 py-2.5 text-[12.5px] text-[#4b5563]">
          <div>
            <b>{none.filter((r) => !done[r.id]).length} reklam satırı hiçbir ilanla eşleşmedi</b> (ilan silinmiş, başlığı değişmiş ya da görüntüde bir harf yanlış okunmuş olabilir). İlan Etsy&apos;de duruyorsa numarasını yaz, bağla.
          </div>
          {none.filter((r) => !done[r.id]).map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
              <span className="min-w-0 flex-1 truncate" title={r.title}>{r.title} <span className="text-muted">· ${r.spend.toFixed(2)}</span></span>
              <input
                inputMode="numeric"
                placeholder="İlan numarası"
                value={num[r.id] ?? ""}
                onChange={(e) => setNum((n) => ({ ...n, [r.id]: e.target.value.replace(/\D/g, "") }))}
                className="h-9 w-40 rounded-lg border border-line-strong px-2 font-mono text-[12px] outline-none focus:border-accent"
              />
              <button
                type="button"
                disabled={busy || !num[r.id]}
                onClick={() =>
                  start(async () => {
                    const x = await setAdListing(r.id, Number(num[r.id]));
                    if (x.ok) {
                      setDone((d) => ({ ...d, [r.id]: Number(num[r.id]) }));
                      setErr((e) => ({ ...e, [r.id]: "" }));
                      router.refresh();
                    } else setErr((e) => ({ ...e, [r.id]: x.error ?? "Bağlanamadı." }));
                  })
                }
                className="h-9 cursor-pointer rounded-lg bg-accent px-3 text-[12px] font-semibold text-white disabled:opacity-50"
              >
                Bağla
              </button>
              {err[r.id] && <span className="w-full text-[11.5px] font-semibold text-warn">{err[r.id]}</span>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}


export type RakipShop = { shop: string; listings: number; winners: number; uploaded_at: string; sales30: number | null; active: boolean; pattern: { len: number; ccStart: number; ccEnd: number; ccNone: number; firstEnd: [string, number][]; words: [string, number][] } | null };

function RakipUpload() {
  type Item = { file: File; shop: string; sales30: string; state?: string; ok?: boolean; report?: { shop: string; skipped?: number; rows: number; fresh: number; updated: number; winners: number; tags: number; blocked: number; inBank: number; already: number; queued: number; pasif?: string } };
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const shopOf = (f: File) => f.name.replace(/\.csv$/i, "").split(/\s*[-_]\s*shop/i)[0].trim();
  // birden fazla CSV aynı anda seçilebilir / bırakılabilir; aynı dosya iki kez eklenmez
  const add = (fl: FileList | null) => {
    if (!fl) return;
    const fs = [...fl].filter((f) => /\.csv$/i.test(f.name));
    setItems((cur) => [...cur, ...fs.filter((f) => !cur.some((c) => c.file.name === f.name)).map((f) => ({ file: f, shop: shopOf(f), sales30: "" }))]);
  };
  const set = (i: number, p: Partial<Item>) => setItems((cur) => cur.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const sendAll = async () => {
    setBusy(true);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.ok) continue;
      set(i, { state: "Yükleniyor…" });
      const fd = new FormData();
      fd.append("file", it.file);
      fd.append("shop", it.shop);
      fd.append("sales30", it.sales30);
      try {
        const r = await (await fetch("/api/rakip", { method: "POST", body: fd })).json();
        set(i, r.ok ? { ok: true, report: r.report, state: undefined } : { state: r.error ?? "Yüklenemedi." });
      } catch {
        set(i, { state: "Bağlantı hatası, tekrar dene." });
      }
    }
    setBusy(false);
    router.refresh();
  };
  return (
    <div className="flex flex-col gap-3">
      <label
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}
        className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-line-strong bg-[#fafbfc] px-4 py-6 text-center text-sm text-muted hover:border-accent"
      >
        <input type="file" accept=".csv,text/csv" multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        <span className="text-2xl">🏪</span>
        <span>eRank&apos;ten indirdiğin CSV dosyalarını buraya bırak ya da tıklayıp seç — <b className="text-ink">birden fazla dosya aynı anda olur</b></span>
      </label>
      {items.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="text-[12px] text-muted">Her mağaza için eRank Shop Info&apos;daki &quot;30 Day Sales&quot; sayısını yaz (30&apos;un altıysa mağaza pasif sayılır: saklanır ama kalıba ve kelime bankasına katılmaz). Boş bırakırsan panel günlük görüntülenmeye bakar.</div>
          {items.map((it, i) => (
            <div key={it.file.name} className="flex flex-col gap-1.5 rounded-xl border border-line p-3">
              <div className="flex flex-wrap items-center gap-2">
                <input value={it.shop} disabled={busy || it.ok} onChange={(e) => set(i, { shop: e.target.value })} title="Mağaza adı" className="h-9 w-52 rounded-lg border border-line-strong px-3 text-sm font-semibold text-ink outline-none focus:border-accent" />
                <input value={it.sales30} disabled={busy || it.ok} onChange={(e) => set(i, { sales30: e.target.value.replace(/\D/g, "") })} placeholder="30 Day Sales" className="h-9 w-32 rounded-lg border border-line-strong px-3 text-sm text-ink outline-none focus:border-accent" />
                <span className="truncate text-[12px] text-muted">{it.file.name}</span>
                {!busy && !it.ok && <button type="button" onClick={() => setItems((c) => c.filter((_, k) => k !== i))} className="ml-auto h-7 w-7 cursor-pointer rounded-md text-sm font-bold text-warn hover:bg-warn-bg">✕</button>}
              </div>
              {it.state && <div className="text-[12.5px] font-semibold text-muted">{it.state}</div>}
              {it.ok && it.report && (
                <div className="flex flex-col gap-0.5 text-[12.5px] text-ink">
                  <div className="font-bold text-ok">✓ {it.report.rows} tişört ilanı kaydedildi ({it.report.fresh} yeni, {it.report.updated} güncellendi){it.report.skipped ? ` · ${it.report.skipped} tişört olmayan ilan alınmadı` : ""}</div>
                  {it.report.pasif ? (
                    <div className="font-semibold text-[#92650a]">⚠ Pasif mağaza: {it.report.pasif}. Kalıba ve kelime bankasına katılmadı.</div>
                  ) : (
                    <div>{it.report.winners} kazanan ilan · {it.report.queued} yeni kelime eRank sırasına girdi · {it.report.inBank} zaten bankada · {it.report.already} zaten sırada · {it.report.blocked} marka / telif diye alınmadı</div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <button type="button" disabled={!items.some((x) => !x.ok) || busy || items.some((x) => !x.ok && !x.shop.trim())} onClick={sendAll} className="h-11 cursor-pointer rounded-xl bg-accent text-sm font-semibold text-white shadow-sm hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40">
        {busy ? "⏳ Yükleniyor…" : `Hepsini yükle ve kaydet${items.filter((x) => !x.ok).length ? ` · ${items.filter((x) => !x.ok).length} mağaza` : ""}`}
      </button>
    </div>
  );
}

function RakipShops({ shops }: { shops: RakipShop[] }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,.06)]">
      <h2 className="text-[15px] font-bold">🏪 Hafızadaki rakip mağazalar</h2>
      {!shops.length && <div className="text-[13px] text-muted">Henüz yükleme yok.</div>}
      {shops.map((s) => (
        <div key={s.shop} className="flex flex-col gap-1.5 rounded-xl border border-line p-3 text-[12.5px]">
          <div className="flex items-baseline justify-between gap-2">
            <b className="text-[13.5px]">{s.shop}</b>
            <span className="text-muted">{new Date(s.uploaded_at).toLocaleDateString("tr-TR")}</span>
          </div>
          <div className="text-muted">
            {s.listings} ilan · <b className="text-ink">{s.winners} kazanan</b>
            {s.sales30 != null && ` · son 30 gün ${s.sales30} satış`}
            {!s.active && <span className="ml-1.5 rounded bg-[#fff6dc] px-1.5 py-0.5 text-[11px] font-bold text-[#92650a]">Pasif · kullanılmıyor</span>}
          </div>
          {s.pattern && (
            <div className="flex flex-col gap-1 rounded-lg bg-[#f6f7f9] p-2.5 text-ink">
              <div>Başlık ort. <b>{s.pattern.len}</b> karakter · ilk parça çoğunlukla <b>&quot;… {s.pattern.firstEnd[0]?.[0]}&quot;</b> ile bitiyor</div>
              <div>Comfort Colors: başta {s.pattern.ccStart} · sonda {s.pattern.ccEnd} · yok {s.pattern.ccNone}</div>
              <div className="text-muted">Sık kelimeler: {s.pattern.words.map(([w]) => w).join(", ")}</div>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
