"use client";

import { useState } from "react";
import type { SeoResult } from "@/lib/seo";
import { MATERIALS, seoScore } from "@/lib/seo-score";
import { runErankNow } from "@/lib/kopru-client";

const fmt = (n: number) => n.toLocaleString("tr-TR");

/** Tasarım kartındaki "✍️ SEO" düğmesi ve penceresi */
export function SeoButton({ designId, initial, images = 0 }: { designId: string; initial: SeoResult | null; images?: number }) {
  const [seo, setSeo] = useState<SeoResult | null>(initial);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState("");
  const [tpl, setTpl] = useState<string | null>(null);
  const [tplSaved, setTplSaved] = useState(false);
  const [erank, setErank] = useState<string | null>(null);

  const run = async (fresh = false, personal?: "none" | "photo" | "text") => {
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/designs/seo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ designId, fresh, ...(personal ? { personal } : {}) }) });
      let j = (await r.json()) as { ok: boolean; seo?: SeoResult; error?: string };
      // eRank verisi yoksa: eRank Köprüsü eklentisi (arka plan sekmesi) şimdi arasın; gelince SEO kendiliğinden yeniden yazılır
      if (j.ok && j.seo?.status === "waiting" && document.documentElement.dataset.erankBridge) {
        setSeo(j.seo);
        setErank("eRank'te aranıyor… (arka planda, birkaç dakika sürebilir)");
        const onMsg = (e: MessageEvent) => {
          if (e.data?.source === "erank-bridge" && typeof e.data.text === "string") setErank(e.data.text);
        };
        window.addEventListener("message", onMsg);
        window.postMessage({ source: "pod-panel", type: "erank-now" }, "*");
        // her 15 sn kontrol; en fazla ~8 dk. Eklenti bir turda 10 kelime arar, kalan varsa yeni tur istenir
        for (let i = 0; i < 32 && j.ok && j.seo?.status === "waiting"; i++) {
          await new Promise((ok) => setTimeout(ok, 15000));
          if (i % 6 === 5) window.postMessage({ source: "pod-panel", type: "erank-now" }, "*");
          const r2 = await fetch("/api/designs/seo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ designId, ...(personal ? { personal } : {}) }) });
          j = (await r2.json()) as { ok: boolean; seo?: SeoResult; error?: string };
          if (j.ok && j.seo) setSeo(j.seo);
        }
        window.removeEventListener("message", onMsg);
        setErank(null);
        if (j.ok && j.seo?.status === "waiting") setErr("eRank araması henüz bitmedi; birkaç dakika sonra tekrar bas (eklenti arka planda devam ediyor).");
      } else
      for (let round = 0; round < 2 && j.ok && j.seo?.status === "waiting"; round++) {
        setSeo(j.seo);
        setErank("eRank'te şimdi aranıyor…");
        const res = await runErankNow((st) => setErank(st.running ? `${st.msg}${st.total ? ` (${st.done}/${st.total})` : ""}` : st.msg));
        setErank(null);
        if (!res.ok) {
          setErr(`${res.reason ?? "eRank'e ulaşılamadı."} Aramalar kuyrukta; eRank Köprüsü eklentisi kurulu Chrome'da tekrar bas.`);
          break;
        }
        const r2 = await fetch("/api/designs/seo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ designId, ...(personal ? { personal } : {}) }) });
        j = (await r2.json()) as { ok: boolean; seo?: SeoResult; error?: string };
      }
      if (j.ok && j.seo) setSeo(j.seo);
      else setErr(j.error ?? "Yazılamadı.");
    } catch {
      setErr("Bağlantı koptu, tekrar dene.");
    }
    setBusy(false);
  };

  const copy = async (what: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(what);
    setTimeout(() => setCopied(""), 1500);
  };

  const label = busy ? "SEO yazılıyor…" : seo?.status === "ready" ? "✍️ SEO · gör" : seo?.status === "waiting" ? "⏳ SEO · eRank bekleniyor" : "✍️ SEO yaz";

  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setOpen(true);
          if (!seo || seo.status === "error" || seo.status === "waiting") run();
        }}
        className={
          "h-8 cursor-pointer rounded-md border text-xs font-semibold disabled:opacity-60 " +
          (seo?.status === "ready" ? "border-[#9fd9b4] bg-ok-bg text-ok" : "border-line-strong bg-white hover:border-ink")
        }
      >
        {label}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 pt-10" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="flex w-full max-w-3xl flex-col gap-4 rounded-xl bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">SEO · eRank doğrulamalı</h2>
              <button type="button" onClick={() => setOpen(false)} className="cursor-pointer text-sm text-muted hover:text-ink">
                Kapat ✕
              </button>
            </div>

            <label className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-[#f7f8fa] px-3 py-2 text-sm">
              <span className="font-semibold">Kişiye özel ilan:</span>
              <select
                value={seo?.personal ?? "none"}
                disabled={busy}
                onChange={(e) => run(false, e.target.value as "none" | "photo" | "text")}
                className="h-8 rounded-md border border-line-strong bg-white px-2 text-sm"
              >
                <option value="none">Hayır</option>
                <option value="photo">Evet · alıcının fotoğrafı (custom photo)</option>
                <option value="text">Evet · alıcının ismi/yazısı (custom name)</option>
              </select>
              <span className="text-xs text-muted">Değiştirince SEO yeniden yazılır: başlık &quot;Custom/Personalized&quot; ile başlar, açıklamaya kişiselleştirme bölümü girer.</span>
            </label>
            {busy && <p className="text-sm">{erank ? `🔎 ${erank}` : "Yazılıyor… (yaklaşık 30 sn)"}</p>}
            {err && <p className="text-sm font-semibold text-warn">{err}</p>}

            {!busy && seo?.status === "waiting" && (
              <div className="rounded-lg border border-line bg-[#fff6e0] p-3 text-sm">
                <p className="font-semibold">Bu konu için eRank verisi henüz yok.</p>
                <p className="mt-1">
                  Şu aramalar eRank kuyruğuna eklendi; günlük eRank görevi bunları senin hesabında arayıp bankaya yazar. Sonra bu düğmeye tekrar bas:
                </p>
                <ul className="mt-2 list-inside list-disc">
                  {seo.seeds.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
            )}

            {!busy && seo?.status === "error" && <p className="text-sm text-warn">{seo.error}</p>}

            {!busy && seo?.status === "ready" && (
              <>
                {(() => {
                  const sc = seoScore(seo, images);
                  const color = sc.score >= 85 ? "#1f9d55" : sc.score >= 65 ? "#d97706" : "#c53030";
                  return (
                    <section className="flex flex-col gap-2 rounded-xl border border-line p-3">
                      <div className="flex items-baseline justify-between">
                        <h3 className="text-sm font-bold">📈 SEO Skoru</h3>
                        <span className="text-2xl font-bold" style={{ color }}>
                          {sc.score}
                          <span className="text-sm font-normal text-muted">/100</span>
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[#eef0f3]">
                        <div className="h-full rounded-full" style={{ width: `${sc.score}%`, background: color }} />
                      </div>
                      <ul className="flex flex-col gap-1 text-xs">
                        {sc.checks.map((c) => (
                          <li key={c.label} className="flex justify-between gap-2">
                            <span>
                              {c.state === "ok" ? "✅" : c.state === "warn" ? "⚠️" : "❌"} {c.label}
                            </span>
                            <span className="text-muted">{c.info}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="text-[10px] text-muted">Fiyat Etsy&apos;de girilir. Görseller: mockuplar + sabit görseller (chartlar, Mockup şablonları sayfasından yüklenir). Etsy en fazla 20 görsel alır.</p>
                    </section>
                  );
                })()}
                <section className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold">Başlık ({seo.title?.split(" ").length ?? 0} kelime · {seo.title?.length ?? 0} karakter)</h3>
                    <button type="button" onClick={() => copy("title", seo.title ?? "")} className="cursor-pointer text-xs font-semibold text-accent">
                      {copied === "title" ? "Kopyalandı ✓" : "Kopyala"}
                    </button>
                  </div>
                  <p className="rounded-lg border border-line bg-[#f7f8fa] p-2 text-sm">{seo.title}</p>
                </section>

                <section className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold">Etiketler ({seo.tags?.length ?? 0}/13) · eRank aylık arama / rekabet</h3>
                    <button type="button" onClick={() => copy("tags", (seo.tags ?? []).map((t) => t.k).join(", "))} className="cursor-pointer text-xs font-semibold text-accent">
                      {copied === "tags" ? "Kopyalandı ✓" : "Hepsini kopyala"}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(seo.tags ?? []).map((t) => (
                      <span key={t.k} className="rounded-full border border-line-strong bg-white px-2.5 py-1 text-xs">
                        <strong>{t.k}</strong> <span className="text-muted">· {fmt(t.searches)}{t.peak ? " (sezon zirvesi)" : ""}{t.low ? " (az aranan)" : ""} / {t.competition != null ? fmt(t.competition) : "?"}</span>
                      </span>
                    ))}
                  </div>
                </section>

                <section className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold">Açıklama</h3>
                    <button type="button" onClick={() => copy("desc", seo.description ?? "")} className="cursor-pointer text-xs font-semibold text-accent">
                      {copied === "desc" ? "Kopyalandı ✓" : "Kopyala"}
                    </button>
                  </div>
                  <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-lg border border-line bg-[#f7f8fa] p-2 font-sans text-sm">{seo.description}</pre>
                </section>

                <section className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold">Malzemeler (Etsy &quot;Materials&quot; alanı)</h3>
                    <button type="button" onClick={() => copy("mat", (seo.materials ?? MATERIALS).join(", "))} className="cursor-pointer text-xs font-semibold text-accent">
                      {copied === "mat" ? "Kopyalandı ✓" : "Kopyala"}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(seo.materials ?? MATERIALS).map((m) => (
                      <span key={m} className="rounded-full border border-line-strong bg-white px-2.5 py-1 text-xs">{m}</span>
                    ))}
                  </div>
                </section>

                {!!seo.notes?.length && (
                  <ul className="list-inside list-disc text-xs text-muted">
                    {seo.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                )}
                <p className="text-xs text-muted">
                  Kullanılan eRank aramaları: {seo.seeds.join(" · ")} — havuzda {seo.pool} doğrulanmış kelime vardı.
                </p>
              </>
            )}

            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              <button type="button" disabled={busy} onClick={() => run(false)} className="h-9 cursor-pointer rounded-lg bg-ink px-3 text-sm font-semibold text-white disabled:opacity-50">
                ↻ Yeniden yaz
              </button>
              <button type="button" disabled={busy} onClick={() => run(true)} className="h-9 cursor-pointer rounded-lg border border-line-strong px-3 text-sm font-semibold disabled:opacity-50">
                Yeni kelimelerle yeniden
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (tpl !== null) return setTpl(null);
                  const r = await fetch("/api/designs/seo");
                  setTpl(((await r.json()) as { template: string }).template);
                }}
                className="h-9 cursor-pointer rounded-lg px-3 text-sm text-muted hover:text-ink"
              >
                📄 Açıklama şablonu
              </button>
            </div>
            {tpl !== null && (
              <div className="flex flex-col gap-2">
                <p className="text-xs text-muted">Her ilanda aynı kalan bölümler. {"{INTRO}"} yazan yere tasarıma özel giriş cümleleri (etiketler doğal cümlelerle), {"{PRINT}"} yazan yere baskı tarzı gelir.</p>
                <textarea value={tpl} onChange={(e) => (setTpl(e.target.value), setTplSaved(false))} rows={12} className="rounded-lg border border-line-strong p-2 font-mono text-xs" />
                <button
                  type="button"
                  onClick={async () => {
                    const r = await fetch("/api/designs/seo", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ template: tpl }) });
                    setTplSaved(((await r.json()) as { ok: boolean }).ok);
                  }}
                  className="h-9 w-fit cursor-pointer rounded-lg bg-ink px-3 text-sm font-semibold text-white"
                >
                  {tplSaved ? "Kaydedildi ✓" : "Şablonu kaydet"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
