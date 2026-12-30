"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { applyTextEdit, buildSuggest, prepareSuggest } from "../edit-actions";
import { coverSigned, saveBulk, type BulkItem } from "./actions";

type Mode = "kapak" | "etiket" | "ikisi";
const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "kapak", label: "🖼 Kapak", hint: "Sadece sorunlu kapaklar: yeni mockup ilk görsel olur, eski kapak 2. sıraya geçer" },
  { id: "etiket", label: "🏷 Başlık + etiket", hint: "Sadece başlık ve 13 etiket (eRank'te doğrulanmış kelimelerle)" },
  { id: "ikisi", label: "✨ İkisi birden", hint: "Hem kapak hem başlık + etiket" },
];
const wantCover = (m: Mode) => m !== "etiket";
const wantSeo = (m: Mode) => m !== "kapak";

/** imzalı adresten kovadaki yolu çıkarır (…/object/sign/designs/<yol>?token=…) */
const pathOf = (url: string) => {
  const m = url.match(/\/object\/sign\/designs\/([^?]+)/);
  return m ? decodeURIComponent(m[1]) : null;
};

async function coverApi<T>(listingId: number, b: Record<string, unknown>): Promise<{ ok: boolean; error?: string } & T> {
  const r = await fetch("/api/analiz/cover", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ listingId, ...b }) }).catch(() => null);
  return ((await r?.json().catch(() => null)) as ({ ok: boolean; error?: string } & T) | null) ?? ({ ok: false, error: "Sunucu cevap vermedi." } as { ok: boolean; error?: string } & T);
}

export function BulkView({ initial }: { initial: BulkItem[] }) {
  const [items, setItems] = useState(initial);
  const [mode, setMode] = useState<Mode>("ikisi");
  const [run, setRun] = useState<{ done: number; total: number; label: string } | null>(null);
  const stop = useRef(false);
  const [stopping, setStopping] = useState(false);
  const [off, setOff] = useState<Set<number>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const patch = (id: number, p: Partial<BulkItem>) => setItems((xs) => xs.map((x) => (x.listingId === id ? { ...x, ...p } : x)));

  const coverReady = (x: BulkItem) => x.coverStatus === "hazir" && x.sold === 0 && !!x.coverPath;
  const seoReady = (x: BulkItem) => x.seoStatus === "hazir" && !!x.newTitle && (x.newTags?.length ?? 0) > 0;
  const readyFor = (x: BulkItem) => (wantCover(mode) && coverReady(x)) || (wantSeo(mode) && seoReady(x));
  const todoFor = (x: BulkItem) =>
    (wantCover(mode) && x.sold === 0 && !["hazir", "uygulandi"].includes(x.coverStatus ?? "")) || (wantSeo(mode) && !["hazir", "uygulandi"].includes(x.seoStatus ?? ""));

  const todo = useMemo(() => items.filter(todoFor), [items, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = useMemo(() => items.filter(readyFor), [items, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = ready.filter((x) => !off.has(x.listingId));
  const nCover = chosen.filter((x) => wantCover(mode) && coverReady(x)).length;
  const nSeo = chosen.filter((x) => wantSeo(mode) && seoReady(x)).length;
  const soldCount = items.filter((x) => x.sold > 0).length;

  /* ---------- hazırlık (Etsy'ye dokunmaz) ---------- */
  const prepOne = async (x: BulkItem) => {
    if (wantCover(mode)) {
      if (x.sold > 0) {
        if (x.coverStatus !== "atlandi") {
          await saveBulk(x.listingId, { cover_status: "atlandi", cover_note: "Satış yapmış ilan: kapağa dokunulmaz" });
          patch(x.listingId, { coverStatus: "atlandi", coverNote: "Satış yapmış ilan: kapağa dokunulmaz" });
        }
      } else if (!["hazir", "uygulandi"].includes(x.coverStatus ?? "")) {
        const fail = async (e: string) => {
          await saveBulk(x.listingId, { cover_status: "hata", cover_note: e });
          patch(x.listingId, { coverStatus: "hata", coverNote: e });
        };
        const s1 = await coverApi<{ url?: string }>(x.listingId, { action: "source" });
        if (stop.current) return;
        if (!s1.ok) await fail(s1.error ?? "Tasarım dosyası bulunamadı.");
        else {
          const s2 = await coverApi<{ template?: { id: string } }>(x.listingId, { action: "suggest", skip: [] });
          if (stop.current) return;
          if (!s2.ok || !s2.template) await fail(s2.error ?? "Şablon seçilemedi.");
          else {
            const s3 = await coverApi<{ url?: string }>(x.listingId, { action: "render", templateId: s2.template.id });
            const path = s3.url ? pathOf(s3.url) : null;
            if (!s3.ok || !s3.url || !path) await fail(s3.error ?? "Mockup çizilemedi.");
            else {
              await saveBulk(x.listingId, { cover_status: "hazir", cover_path: path, cover_note: null });
              patch(x.listingId, { coverStatus: "hazir", coverPath: path, coverUrl: s3.url, coverNote: null });
            }
          }
        }
      }
    }
    if (stop.current) return;
    if (wantSeo(mode) && !["hazir", "uygulandi"].includes(x.seoStatus ?? "")) {
      let prep = x.seoPrep;
      if (!prep) {
        const p = await prepareSuggest(x.listingId, x.title, x.tags, x.image);
        if (!p.ok) {
          await saveBulk(x.listingId, { seo_status: "hata", seo_note: p.error });
          patch(x.listingId, { seoStatus: "hata", seoNote: p.error });
          return;
        }
        prep = { seeds: p.data.seeds, words: p.data.words, brief: p.data.brief };
        await saveBulk(x.listingId, { seo_prep: prep });
        patch(x.listingId, { seoPrep: prep });
      }
      if (stop.current) return;
      const b = await buildSuggest(x.listingId, x.title, x.tags, prep.seeds, prep.words, prep.brief);
      if (!b.ok) {
        const wait = /eRank/i.test(b.error);
        const note = wait ? "eRank'te kelimeler henüz aranmadı; köprü arayınca tekrar hazırla" : b.error;
        await saveBulk(x.listingId, { seo_status: wait ? "bekliyor" : "hata", seo_note: note });
        patch(x.listingId, { seoStatus: wait ? "bekliyor" : "hata", seoNote: note });
      } else if (b.data.tags.length < 13) {
        const note = `Sadece ${b.data.tags.length}/13 doğrulanmış etiket çıktı; köprü kelimeleri arayınca tekrar hazırla`;
        await saveBulk(x.listingId, { seo_status: "bekliyor", seo_note: note });
        patch(x.listingId, { seoStatus: "bekliyor", seoNote: note });
      } else {
        await saveBulk(x.listingId, { seo_status: "hazir", new_title: b.data.title, new_tags: b.data.tags, seo_note: null });
        patch(x.listingId, { seoStatus: "hazir", newTitle: b.data.title, newTags: b.data.tags, seoNote: null });
      }
    }
  };

  const prepare = async () => {
    stop.current = false;
    setStopping(false);
    setMsg(null);
    const list = todo;
    let done = 0;
    setRun({ done, total: list.length, label: "Hazırlanıyor" });
    const queue = [...list];
    const worker = async () => {
      while (queue.length && !stop.current) {
        const x = queue.shift()!;
        try {
          await prepOne(x);
        } catch {
          /* tek ilanın hatası diğerlerini durdurmasın */
        }
        if (stop.current) break; // yarıda kalan ilan sayılmaz; tekrar basınca kaldığı yerden devam eder
        done++;
        setRun({ done, total: list.length, label: "Hazırlanıyor" });
      }
    };
    await Promise.all([worker(), worker()]);
    setRun(null);
    setStopping(false);
    setMsg({ ok: true, text: stop.current ? `Durduruldu: ${done} ilan hazırlandı. Kaldığı yerden devam etmek için tekrar bas.` : "Hazırlık bitti. Önerilere bak, beğenmediklerinin tikini kaldır." });
  };

  /* ---------- Etsy'de uygula (sadece onayla) ---------- */
  const apply = async () => {
    setConfirm(false);
    stop.current = false;
    setStopping(false);
    const list = chosen;
    let ok = 0;
    const errs: string[] = [];
    setRun({ done: 0, total: list.length, label: "Etsy'de uygulanıyor" });
    for (let i = 0; i < list.length; i++) {
      if (stop.current) break;
      const x = list[i];
      try {
        if (wantCover(mode) && coverReady(x) && x.coverPath) {
          const url = await coverSigned(x.coverPath);
          const blob = url ? await fetch(url).then((r) => r.blob()).catch(() => null) : null;
          if (!blob) throw new Error("kapak görseli indirilemedi");
          const fd = new FormData();
          fd.append("listingId", String(x.listingId));
          fd.append("image", new File([blob], `kapak-${x.listingId}.jpg`, { type: "image/jpeg" }));
          fd.append("rank", "1");
          fd.append("onay", "1");
          const res = await fetch("/api/analiz/image", { method: "POST", body: fd }).catch(() => null);
          const r = (await res?.json().catch(() => null)) as { ok: boolean; error?: string } | null;
          if (!r?.ok) throw new Error(r?.error ?? "kapak eklenemedi");
          await saveBulk(x.listingId, { cover_status: "uygulandi" });
          patch(x.listingId, { coverStatus: "uygulandi" });
        }
        if (wantSeo(mode) && seoReady(x)) {
          const r = await applyTextEdit(x.listingId, x.newTitle!, x.newTags!.map((t) => t.k), true);
          if (!r.ok) throw new Error(r.error);
          await saveBulk(x.listingId, { seo_status: "uygulandi" });
          patch(x.listingId, { seoStatus: "uygulandi", title: x.newTitle!, tags: x.newTags!.map((t) => t.k) });
        }
        ok++;
      } catch (e) {
        errs.push(`${x.listingId}: ${e instanceof Error ? e.message : "hata"}`);
      }
      setRun({ done: i + 1, total: list.length, label: "Etsy'de uygulanıyor" });
      await new Promise((r) => setTimeout(r, 600));
    }
    setRun(null);
    setStopping(false);
    setMsg({ ok: errs.length === 0, text: `${ok} ilan Etsy'de güncellendi.${errs.length ? ` ${errs.length} ilanda hata: ${errs.slice(0, 3).join(" · ")}` : ""}` });
  };

  const busy = !!run;
  const toggle = (id: number) => setOff((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  if (!items.length)
    return <div className="rounded-xl border border-line bg-white px-5 py-6 text-sm text-muted">Kapak kontrolünde sorun çıkan aktif ilan yok. Önce Mağaza analizinde &quot;Kapakları kontrol et&quot;e bas.</div>;

  return (
    <div className="flex flex-col gap-4">
      {/* seçim + işlemler */}
      <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4">
        <div className="flex flex-wrap gap-2">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              disabled={busy}
              onClick={() => setMode(m.id)}
              className={"h-10 cursor-pointer rounded-lg border px-4 text-sm font-semibold disabled:opacity-60 " + (mode === m.id ? "border-ink bg-ink text-white" : "border-line-strong bg-white text-ink hover:border-ink")}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className="text-[13px] text-muted">
          {MODES.find((m) => m.id === mode)!.hint}. {items.length} sorunlu ilan
          {wantCover(mode) && soldCount > 0 && ` · ${soldCount} tanesi satış yapmış, onların kapağına dokunulmaz`}.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {busy ? (
            <>
              <span className="text-sm font-semibold tabular-nums text-accent-dark">
                {run!.label}… {run!.done} / {run!.total}
              </span>
              <button
                type="button"
                disabled={stopping}
                onClick={() => {
                  stop.current = true;
                  setStopping(true);
                }}
                className="h-10 cursor-pointer rounded-lg border border-line-strong bg-white px-4 text-sm font-semibold hover:border-warn disabled:cursor-wait disabled:opacity-70"
              >
                {stopping ? "Durduruluyor… (işlenen ilan bitince durur)" : "Durdur"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={todo.length === 0}
                onClick={prepare}
                className="h-10 cursor-pointer rounded-lg bg-accent px-4 text-sm font-semibold text-white disabled:cursor-default disabled:opacity-50"
              >
                {todo.length ? `⚙ Önerileri hazırla (${todo.length} ilan)` : "✓ Hepsi hazırlandı"}
              </button>
              <button
                type="button"
                disabled={chosen.length === 0}
                onClick={() => setConfirm(true)}
                className="h-10 cursor-pointer rounded-lg bg-ink px-4 text-sm font-semibold text-white disabled:cursor-default disabled:opacity-40"
              >
                Seçilenleri Etsy&apos;de uygula ({chosen.length})
              </button>
              {ready.length > 0 && (
                <button type="button" onClick={() => setOff(off.size ? new Set() : new Set(ready.map((x) => x.listingId)))} className="h-10 cursor-pointer rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold hover:border-ink">
                  {off.size ? "Hepsini seç" : "Hiçbirini seçme"}
                </button>
              )}
            </>
          )}
        </div>
        {wantCover(mode) && !busy && todo.some((x) => x.sold === 0 && x.coverStatus !== "hazir") && (
          <p className="text-xs text-muted">Kapak hazırlığı ilan başına 1–3 dakika sürebilir (tasarım bulunur ya da birebir yeniden üretilip test edilir). Sayfa açık kaldıkça devam eder; kapatırsan kaldığı yerden sürer.</p>
        )}
        {confirm && (
          <div className="flex flex-col gap-2 rounded-lg border border-warn bg-warn-bg px-4 py-3 text-sm">
            <strong className="text-warn">
              {chosen.length} yayındaki ilan Etsy&apos;de değişecek
              {nCover > 0 && ` · ${nCover} kapak (eski kapak 2. sıraya geçer, silinmez)`}
              {nSeo > 0 && ` · ${nSeo} başlık + etiket`}. Onaylıyor musun?
            </strong>
            <div className="flex gap-2">
              <button type="button" onClick={apply} className="h-9 cursor-pointer rounded-lg bg-ink px-4 text-sm font-semibold text-white">
                Onayla, Etsy&apos;de uygula
              </button>
              <button type="button" onClick={() => setConfirm(false)} className="h-9 cursor-pointer rounded-lg border border-line-strong bg-white px-4 text-sm font-semibold">
                Vazgeç
              </button>
            </div>
          </div>
        )}
        {msg && <div className={"rounded-lg px-3 py-2 text-sm font-semibold " + (msg.ok ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn")}>{msg.text}</div>}
      </div>

      {/* ilanlar */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {items.map((x) => {
          const can = readyFor(x);
          const on = can && !off.has(x.listingId);
          const showCover = wantCover(mode);
          const showSeo = wantSeo(mode);
          return (
            <div key={x.listingId} className={"flex flex-col gap-3 rounded-xl border bg-white p-3 " + (on ? "border-accent" : "border-line")}>
              <div className="flex items-start gap-2">
                <input type="checkbox" checked={on} disabled={!can || busy} onChange={() => toggle(x.listingId)} className="mt-1 h-4 w-4 shrink-0 cursor-pointer disabled:cursor-default" />
                <div className="min-w-0 flex-1">
                  <Link href={`/analiz/duzelt/${x.listingId}`} className="line-clamp-2 text-[13px] font-semibold text-ink hover:underline">
                    {x.title}
                  </Link>
                  <p className="mt-0.5 text-[11.5px] text-warn">⚠ {x.notes.join(" · ")}</p>
                </div>
                {x.sold > 0 && <span className="shrink-0 rounded-md bg-ok-bg px-1.5 py-0.5 text-[11px] font-bold text-ok">{x.sold} satış</span>}
              </div>

              {showCover && (
                <div className="grid grid-cols-2 gap-2 text-center text-[11.5px] font-semibold text-muted">
                  <div className="flex flex-col gap-1">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {x.image ? <img src={x.image} alt="" className="aspect-square w-full rounded-lg object-cover" /> : <div className="aspect-square w-full rounded-lg bg-[#f0f2f5]" />}
                    Şimdiki kapak
                  </div>
                  <div className="flex flex-col gap-1">
                    {x.coverUrl && ["hazir", "uygulandi"].includes(x.coverStatus ?? "") ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={x.coverUrl} alt="" className="aspect-square w-full rounded-lg object-cover" />
                    ) : (
                      <div className="flex aspect-square w-full items-center justify-center rounded-lg bg-[#f7f8fa] px-3 text-[11.5px] font-normal">
                        {x.coverStatus === "atlandi" || x.sold > 0 ? "Satış yapmış: kapağa dokunulmaz" : x.coverStatus === "hata" ? `✗ ${x.coverNote}` : "Hazırlanmadı"}
                      </div>
                    )}
                    {x.coverStatus === "uygulandi" ? "✓ Etsy'de kapak yapıldı" : "Yeni kapak"}
                  </div>
                </div>
              )}

              {showSeo && (
                <div className="flex flex-col gap-1.5 rounded-lg bg-[#f7f8fa] px-3 py-2 text-[12px]">
                  {x.seoStatus === "hazir" || x.seoStatus === "uygulandi" ? (
                    <>
                      {x.seoStatus === "hazir" && <p className="text-muted line-through">{x.title}</p>}
                      <p className="font-semibold text-ink">{x.newTitle}</p>
                      <div className="flex flex-wrap gap-1">
                        {(x.newTags ?? []).map((t) => (
                          <span key={t.k} className={"rounded-md border px-1.5 py-0.5 text-[11px] " + (t.low ? "border-line text-muted" : "border-[#bfe3cf] bg-ok-bg text-ok")} title={`${t.searches} arama`}>
                            {t.k}
                          </span>
                        ))}
                      </div>
                      {x.seoStatus === "uygulandi" && <p className="font-semibold text-ok">✓ Etsy&apos;de güncellendi</p>}
                    </>
                  ) : (
                    <p className="text-muted">{x.seoStatus === "bekliyor" || x.seoStatus === "hata" ? `${x.seoStatus === "hata" ? "✗" : "⏳"} ${x.seoNote}` : "Başlık + etiket hazırlanmadı"}</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
