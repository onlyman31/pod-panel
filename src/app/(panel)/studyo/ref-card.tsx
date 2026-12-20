"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { archiveRef, deleteRef } from "./actions";

export type RefItem = {
  id: string;
  view: string | null;
  product: string;
  title: string | null;
  ip: "pending" | "ok" | "warn" | "red";
  analysis: { summary_tr: string; ip_reason_tr: string; concepts: { variant: string; concept_tr: string }[] } | null;
};

const IP = {
  pending: { t: "Okunuyor…", c: "bg-[#eef0f3]" },
  ok: { t: "✅ Telif riski görünmüyor", c: "bg-ok-bg text-ok" },
  warn: { t: "⚠ Dikkat", c: "bg-[#fff6e0] text-[#8a5a00]" },
  red: { t: "⛔ Telifli öğe var", c: "bg-[#fdecea] text-warn" },
};
const VARIANTS: { key: string; label: string }[] = [
  { key: "style", label: "Aynı stil · yeni tasarım" },
  { key: "free", label: "Aynı ruh · serbest" },
  { key: "fresh", label: "Yeni fikir" },
];

export function RefCard({ r }: { r: RefItem }) {
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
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
    const list = only ? VARIANTS.filter((v) => v.key === only) : VARIANTS;
    const fails: string[] = [];
    for (const [i, v] of list.entries()) {
      setBusy(`Üretiliyor ${i + 1}/${list.length}: ${v.label} (~1 dk)`);
      const x = await fetch("/api/studio/similar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refId: r.id, variant: v.key }) })
        .then((y) => y.json())
        .catch(() => null);
      if (!x?.ok) fails.push(`${v.label}: ${x?.error ?? "olmadı"}`);
      router.refresh();
    }
    setBusy("");
    setMsg(fails.length ? fails.join(" · ") : "Tasarımlar aşağıda ✓");
  };

  const ip = IP[r.ip] ?? IP.pending;
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-white p-3">
      <div className="aspect-square overflow-hidden rounded-lg bg-[#f2f3f5]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {r.view && <img src={r.view} alt={r.title ?? "referans"} className="h-full w-full object-contain" />}
      </div>
      <div className="flex items-start justify-between gap-2">
        <strong className="text-sm">{r.title ?? "Referans"}</strong>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => archiveRef(r.id)} className="cursor-pointer text-xs text-muted hover:text-ink" title="Arşivle (listeden kaldırır, silmez)">
            🗃 Arşivle
          </button>
          {confirmDel ? (
            <button
              type="button"
              onClick={async () => {
                await deleteRef(r.id);
                router.refresh();
              }}
              onMouseLeave={() => setConfirmDel(false)}
              className="cursor-pointer rounded bg-warn px-1.5 py-0.5 text-xs font-semibold text-white"
              title="Referans görseli kalıcı olarak silinir; ondan üretilen tasarımlar silinmez"
            >
              Emin misin? Sil
            </button>
          ) : (
            <button type="button" onClick={() => setConfirmDel(true)} className="cursor-pointer text-xs text-muted hover:text-warn" title="Sil">
              🗑 Sil
            </button>
          )}
        </div>
      </div>
      <span className={"w-fit rounded px-2 py-0.5 text-xs font-semibold " + ip.c}>{ip.t}</span>
      {r.analysis && (
        <>
          <p className="text-xs text-muted">{r.analysis.summary_tr}</p>
          {r.ip !== "ok" && <p className="text-xs font-semibold">{r.analysis.ip_reason_tr}</p>}
          <ul className="flex flex-col gap-1 text-xs">
            {VARIANTS.map((v) => {
              const c = r.analysis!.concepts.find((x) => x.variant === v.key);
              return (
                <li key={v.key} className="rounded bg-[#f7f8fa] p-1.5">
                  <strong>{v.label}:</strong> {c?.concept_tr ?? "—"}
                  {r.ip !== "red" && (
                    <button type="button" disabled={!!busy} onClick={() => make(v.key)} className="ml-1 cursor-pointer font-semibold text-accent disabled:opacity-50">
                      üret
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {r.ip === "red" ? (
        <p className="text-xs font-semibold text-warn">Bu referansın benzeri üretilmez (telifli karakter/marka). Başka referans dene.</p>
      ) : r.analysis ? (
        <button type="button" disabled={!!busy} onClick={() => make()} className="h-10 cursor-pointer rounded-lg bg-accent text-sm font-semibold text-white disabled:opacity-60">
          ✨ 3 benzer üret
        </button>
      ) : (
        <button type="button" disabled={!!busy} onClick={reanalyze} className="h-10 cursor-pointer rounded-lg border border-line-strong text-sm font-semibold">
          Tekrar oku
        </button>
      )}
      {busy && <p className="text-xs font-semibold">{busy}</p>}
      {msg && <p className="text-xs">{msg}</p>}
    </div>
  );
}
