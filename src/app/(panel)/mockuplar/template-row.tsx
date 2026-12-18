"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { deleteTemplate, updateTemplate } from "./actions";

export type TemplateItem = { id: string; name: string; color: string; kind: string; enabled: boolean; sort: number; view: string | null };

export const COLORS = ["Ivory", "Blue Jean", "Pepper", "Espresso", "Yam", "Black", "White", "Moss", "Bay", "Chalky Mint", "Watermelon", "Butter", "Crimson", "Graphite", "Navy", "Sandstone", "Seafoam", "Grey"];

export function TemplateCard({ t }: { t: TemplateItem }) {
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  return (
    <li className={"flex flex-col gap-2 rounded-lg border p-2 " + (t.enabled ? "border-line" : "border-line opacity-50")}>
      <div className="aspect-square overflow-hidden rounded-md bg-[#f2f3f5]">
        {t.view && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={t.view} alt={t.name} loading="lazy" className="h-full w-full object-cover" />
        )}
      </div>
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
      <Link href={`/mockuplar/${t.id}`} className="flex h-8 items-center justify-center rounded border border-line-strong text-xs font-semibold hover:border-ink">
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
