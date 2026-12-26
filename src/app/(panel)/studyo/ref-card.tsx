"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { archiveRef, deleteRef, setRefDiscount } from "./actions";
import { PlacementCounts, defaultCounts, expandCounts, type PlaceCounts } from "../placement-counts";

export type RefItem = {
  id: string;
  view: string | null;
  product: string;
  title: string | null;
  ip: "pending" | "ok" | "warn" | "red";
  analysis: { summary_tr: string; ip_reason_tr: string; concepts: { variant: string; concept_tr: string }[] } | null;
  market?: import("@/lib/rakip-types").RakipMarketView | null;
};

const KIND_TR: Record<string, string> = { katli: "Katlı", model: "Mankenli", duz: "Düz", diger: "Diğer" };

/** Etsy linkinden gelen rakip bilgisi: kapak tipi, renk, kanca fiyatı ve kütüphane uyarısı */
function RakipStrip({ m, refId }: { m: NonNullable<RefItem["market"]>; refId: string }) {
  const [pct, setPct] = useState(m.discount ? String(m.discount) : "");
  const [saved, setSaved] = useState("");
  const saveDisc = async () => {
    const n = pct.trim() ? Number(pct.replace(",", ".")) : null;
    const r = await setRefDiscount(refId, n);
    setSaved(r.ok ? (n ? `✓ %${Math.round(n)} kaydedildi` : "✓ İndirim yok") : "Kaydedilemedi");
  };
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-[#f4f6fb] px-2.5 py-2 text-xs">
      <div className="flex flex-wrap gap-1.5">
        <span className="font-bold text-ink">Rakip kuralı</span>
        {m.cover && <span className="rounded-full bg-white px-2 py-0.5 font-semibold">Kapak: {KIND_TR[m.cover.kind] ?? m.cover.kind}</span>}
        {m.cover?.color && <span className="rounded-full bg-white px-2 py-0.5 font-semibold">Renk: {m.cover.color}</span>}
      </div>
      {m.match?.where === "kutuphane" && <p className="font-semibold text-[#8a5a00]">Renk mockup listemizde yok; liste dışı şablondan eklenecek: {m.match.template}</p>}
      {m.match?.where === "yok" && <p className="font-semibold text-warn">⚠ {m.match.color ?? "Bu renk"} kütüphanemizde hiç yok — kapak rakibinkiyle aynı renkte olamaz.</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-ink">Rakip indirimi</span>
        <span className="inline-flex h-7 items-center rounded-md border border-line-strong bg-white px-1.5">
          %<input value={pct} onChange={(e) => { setPct(e.target.value.replace(/[^\d.,]/g, "")); setSaved(""); }} inputMode="numeric" placeholder="0" className="w-9 bg-transparent px-0.5 text-right outline-none" />
        </span>
        <button type="button" onClick={saveDisc} className="h-7 cursor-pointer rounded-md bg-ink px-2.5 text-[11px] font-semibold text-white hover:opacity-90">Kaydet</button>
        {saved && <span className="font-semibold text-ok">{saved}</span>}
      </div>
      <p className="text-[11px] text-muted">Rakip indirimdeyse oranı yaz: bu referanstan çıkan ilanda fiyat o orana göre yükseltilir, indirimden sonra normal fiyatımız kalır.</p>
    </div>
  );
}

const IP = {
  pending: { t: "Okunuyor…", c: "bg-[#eef0f3]" },
  ok: { t: "✅ Telif riski görünmüyor", c: "bg-ok-bg text-ok" },
  warn: { t: "⚠ Dikkat", c: "bg-[#fff6e0] text-[#8a5a00]" },
  red: { t: "⛔ Telifli öğe var", c: "bg-[#fdecea] text-warn" },
};
const VARIANTS: { key: string; label: string; short: string }[] = [
  { key: "style", label: "Aynı stil · yeni tasarım", short: "Aynı stil" },
  { key: "free", label: "Aynı ruh · serbest", short: "Aynı ruh" },
  { key: "fresh", label: "Yeni fikir", short: "Yeni fikir" },
];

export function RefCard({ r }: { r: RefItem }) {
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState<PlaceCounts>(defaultCounts());
  // fikir türü seçimi: tıklayınca işaretlenir, üretim mavi düğmeyle başlar
  const [vsel, setVsel] = useState<string[]>(["style"]);
  const router = useRouter();

  const reanalyze = async () => {
    setBusy("Okunuyor…");
    const x = await fetch("/api/studio/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refId: r.id }) })
      .then((y) => y.json())
      .catch(() => null);
    setMsg(x?.ok ? "" : (x?.error ?? "Okunamadı."));
    setBusy("");
    router.refresh();
  };

  const make = async (only?: string) => {
    const places = expandCounts(counts);
    if (!places.length) return setMsg("Yerleşimden en az 1 tane seç.");
    const chosen = only ? VARIANTS.filter((v) => v.key === only) : VARIANTS.filter((v) => vsel.includes(v.key));
    if (!chosen.length) return setMsg("Aynı stil / Aynı ruh / Yeni fikir'den en az birini seç.");
    const list = chosen.flatMap((v) => places.map((pl) => ({ ...v, pl })));
    const fails: string[] = [];
    for (const [i, v] of list.entries()) {
      setBusy(`Üretiliyor ${i + 1}/${list.length}: ${v.label} · ${PL_TR[v.pl]} (~1 dk)`);
      const x = await fetch("/api/studio/similar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refId: r.id, variant: v.key, placement: v.pl, safe: r.ip === "red" }) })
        .then((y) => y.json())
        .catch(() => null);
      if (!x?.ok) fails.push(`${v.label} · ${PL_TR[v.pl]}: ${x?.error ?? "olmadı"}`);
      router.refresh();
    }
    setBusy("");
    setMsg(fails.length ? fails.join(" · ") : "done");
  };

  const ip = IP[r.ip] ?? IP.pending;
  const canMake = r.ip !== "red" && !!r.analysis;
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-white p-2.5">
      <button type="button" onClick={() => setOpen(true)} title="Ayrıntılar için tıkla" className="group relative aspect-[4/3] cursor-pointer overflow-hidden rounded-lg bg-[#f2f3f5]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {r.view && <img src={r.view} alt={r.title ?? "referans"} className="h-full w-full object-contain" />}
        <span className="absolute bottom-1 right-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white opacity-0 group-hover:opacity-100">ℹ Ayrıntılar</span>
      </button>
      <div className="flex items-start justify-between gap-2">
        <strong className="text-sm leading-tight">{r.title ?? "Referans"}</strong>
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" onClick={() => archiveRef(r.id)} className="cursor-pointer text-xs text-muted hover:text-ink" title="Arşivle (listeden kaldırır, silmez)">
            🗃
          </button>
          {confirmDel ? (
            <button
              type="button"
              onClick={async () => {
                await deleteRef(r.id);
                router.refresh();
              }}
              onMouseLeave={() => setConfirmDel(false)}
              className="cursor-pointer rounded bg-warn px-1.5 py-0.5 text-[11px] font-semibold text-white"
              title="Referans kalıcı olarak silinir; ondan üretilen tasarımlar silinmez"
            >
              Sil?
            </button>
          ) : (
            <button type="button" onClick={() => setConfirmDel(true)} className="cursor-pointer text-xs text-muted hover:text-warn" title="Sil">
              🗑
            </button>
          )}
        </div>
      </div>
      <span className={"w-fit rounded px-2 py-0.5 text-[11px] font-semibold " + ip.c}>{ip.t}</span>
      {r.market && <RakipStrip m={r.market} refId={r.id} />}
      {r.ip === "warn" && r.analysis?.ip_reason_tr && <p className="text-xs font-semibold text-[#8a5a00]">⚠ Neden dikkat: {r.analysis.ip_reason_tr}</p>}
      {r.ip === "red" && <p className="text-xs font-semibold text-warn">Telifli öğe var: {r.analysis?.ip_reason_tr ?? "benzeri olduğu gibi üretilmez."}</p>}
      {r.ip === "red" && r.analysis && (
        <p className="text-[11px] text-muted">🛡 Aşağıdaki düğmeler aynı temayı markasız/telifsiz öğelerle üretir (ör. markalı konsol yerine logosuz retro konsol, kaset, disket).</p>
      )}
      {r.analysis ? (
        <>
          <PlacementCounts value={counts} onChange={setCounts} compact />
          <div className="grid grid-cols-3 gap-1">
            {VARIANTS.map((v) => (
              <button
                key={v.key}
                type="button"
                disabled={!!busy}
                onClick={() => setVsel((x) => (x.includes(v.key) ? x.filter((k) => k !== v.key) : [...x, v.key]))}
                title={r.analysis!.concepts.find((x) => x.variant === v.key)?.concept_tr ?? v.label}
                className={
                  "min-h-8 cursor-pointer rounded-md border px-1 py-0.5 text-[11px] font-semibold leading-tight disabled:opacity-50 " +
                  (vsel.includes(v.key) ? "border-accent bg-[#eef4ff] text-accent" : "border-line-strong hover:border-ink")
                }
              >
                {vsel.includes(v.key) ? "✓ " : ""}
                {v.short}
              </button>
            ))}
          </div>
          <button type="button" disabled={!!busy || !vsel.length || !expandCounts(counts).length} onClick={() => make()} className="min-h-9 cursor-pointer rounded-lg bg-accent py-1 text-sm font-semibold leading-tight text-white disabled:opacity-60">
            {r.ip === "red" ? "🛡" : "✨"} {vsel.length * expandCounts(counts).length} {r.ip === "red" ? "telifsiz tasarım üret" : "tasarım üret"}
            <span className="block text-[10px] font-normal opacity-90">
              {vsel.length} fikir × {expandCounts(counts).length} yerleşim
            </span>
          </button>
        </>
      ) : (
        <button type="button" disabled={!!busy} onClick={reanalyze} className="h-9 cursor-pointer rounded-lg border border-line-strong text-sm font-semibold">
          Tekrar oku
        </button>
      )}
      {busy && <p className="text-xs font-semibold">{busy}</p>}
      {msg === "done" ? (
        <Link href="/studyo?sekme=tasarim" className="text-xs font-semibold text-accent underline">
          ✓ Tasarımlar hazır → Oluşturulan tasarımlar
        </Link>
      ) : (
        msg && <p className="text-xs">{msg}</p>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setOpen(false)}>
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col gap-3 overflow-y-auto rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-display text-lg font-bold">{r.title ?? "Referans"}</h2>
              <button type="button" onClick={() => setOpen(false)} className="cursor-pointer text-sm text-muted hover:text-ink">
                Kapat ✕
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {r.view && <img src={r.view} alt={r.title ?? "referans"} className="max-h-[45vh] w-full rounded-lg bg-[#f2f3f5] object-contain" />}
            <span className={"w-fit rounded px-2 py-0.5 text-xs font-semibold " + ip.c}>{ip.t}</span>
            {r.analysis && (
              <>
                <p className="text-sm text-muted">{r.analysis.summary_tr}</p>
                {r.ip !== "ok" && <p className="text-sm font-semibold">{r.analysis.ip_reason_tr}</p>}
                <ul className="flex flex-col gap-1.5 text-sm">
                  {VARIANTS.map((v) => {
                    const c = r.analysis!.concepts.find((x) => x.variant === v.key);
                    return (
                      <li key={v.key} className="flex items-start justify-between gap-2 rounded-lg bg-[#f7f8fa] p-2">
                        <span>
                          <strong>{v.label}:</strong> {c?.concept_tr ?? "—"}
                        </span>
                        {canMake && (
                          <button
                            type="button"
                            disabled={!!busy}
                            onClick={() => (setOpen(false), make(v.key))}
                            className="h-8 shrink-0 cursor-pointer rounded-md bg-ink px-3 text-xs font-semibold text-white disabled:opacity-50"
                          >
                            Üret
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            {canMake && (
              <button type="button" disabled={!!busy} onClick={() => (setOpen(false), make())} className="h-10 cursor-pointer rounded-lg bg-accent text-sm font-semibold text-white disabled:opacity-60">
                {r.ip === "red" ? "🛡" : "✨"} {vsel.length * expandCounts(counts).length} {r.ip === "red" ? "telifsiz tasarım üret" : "tasarım üret"}
            <span className="block text-[10px] font-normal opacity-90">
              {vsel.length} fikir × {expandCounts(counts).length} yerleşim
            </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const PL_TR: Record<string, string> = { buyuk: "Büyük", orta: "Minimalist", cep: "Cep" };
