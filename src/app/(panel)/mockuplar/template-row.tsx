"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { COLORS } from "@/lib/shirt-colors";
import { deleteTemplate, updateTemplate } from "./actions";

export type TemplateItem = { id: string; name: string; color: string; kind: string; enabled: boolean; sort: number; view: string | null; draft?: boolean; lists?: string[] };

export { COLORS };

export function TemplateCard({ t, selected, onToggle }: { t: TemplateItem; selected?: boolean; onToggle?: () => void }) {
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  return (
    <li className={"relative flex flex-col gap-2 rounded-lg border p-2 " + (selected ? "border-warn ring-2 ring-warn" : "border-line") + (t.enabled || selected ? "" : " opacity-50")}>
      {onToggle && (
        <label className="absolute left-3 top-3 z-10 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md bg-white/90 shadow" title="Toplu silmek için seç">
          <input type="checkbox" checked={!!selected} onChange={onToggle} className="h-4 w-4 cursor-pointer accent-[#c2410c]" />
        </label>
      )}
      <div className="aspect-square overflow-hidden rounded-md bg-[#f2f3f5]">
        {t.view && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={t.view} alt={t.name} loading="lazy" className="h-full w-full object-cover" />
        )}
      </div>
      {(t.lists ?? []).length > 0 && (
        <div className="flex flex-wrap gap-1">
          {(t.lists ?? []).map((l) => (
            <span key={l} className="rounded-full bg-[#eef4ff] px-2 py-0.5 text-[10px] font-semibold text-[#2f6fdb]">
              {l}
            </span>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between gap-1 text-xs">
        <span className="truncate font-semibold" title={t.name}>
          {t.name}
        </span>
        <label className="flex items-center gap-1 text-muted">
          sıra
          <input
            type="number"
            defaultValue={t.sort}
            className="h-7 w-14 rounded border border-line-strong px-1"
            onBlur={(e) => Number(e.target.value) !== t.sort && start(() => updateTemplate(t.id, { sort: Number(e.target.value) }))}
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-1">
        <select
          defaultValue={t.color}
          disabled={pending}
          onChange={(e) => start(() => updateTemplate(t.id, { color: e.target.value }))}
          className="h-8 rounded border border-line-strong bg-white px-1 text-xs"
        >
          <option value="">Renk?</option>
          {COLORS.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select
          defaultValue={t.kind}
          disabled={pending}
          onChange={(e) => start(() => updateTemplate(t.id, { kind: e.target.value }))}
          className="h-8 rounded border border-line-strong bg-white px-1 text-xs"
        >
          <option value="katli">Katlı</option>
          <option value="model">Modelli</option>
          <option value="duz">Düz serili</option>
        </select>
      </div>
      <Link href={`/mockuplar/onay?t=${t.id}`} className="flex h-8 items-center justify-center rounded border border-line-strong text-xs font-semibold hover:border-ink">
        ✏️ Baskı alanını düzenle
      </Link>
      <div className="flex gap-1">
        <button
          type="button"
          disabled={pending}
          onClick={() => start(() => updateTemplate(t.id, { enabled: !t.enabled }))}
          className="h-8 flex-1 cursor-pointer rounded border border-line-strong text-xs font-semibold hover:border-ink"
        >
          {t.enabled ? "✓ Kullanılıyor" : "Kapalı"}
        </button>
        {confirm ? (
          <button type="button" onClick={() => start(() => deleteTemplate(t.id))} className="h-8 cursor-pointer rounded bg-warn px-2 text-xs font-semibold text-white">
            Sil?
          </button>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className="h-8 cursor-pointer rounded border border-line-strong px-2 text-xs hover:border-warn">
            🗑
          </button>
        )}
      </div>
    </li>
  );
}
