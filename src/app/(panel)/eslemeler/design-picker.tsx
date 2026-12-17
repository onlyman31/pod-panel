"use client";

import { useState, useTransition } from "react";
import { findDesigns, type DesignSearchResult } from "../actions";

export type PickedDesign = { id: string; name: string };

const dateFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", year: "numeric" });

export function DesignThumb({ id, name, size = 56 }: { id: string; name: string; size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/drive/file-thumb?id=${encodeURIComponent(id)}&s=${size * 2}`}
      alt={name}
      width={size}
      height={size}
      loading="lazy"
      className="shrink-0 rounded-md border border-line bg-[#1b1e24] object-contain"
      style={{ width: size, height: size }}
    />
  );
}

/** Drive'daki tasarımlar arasında adla arayıp birini seçtirir */
export function DesignPicker({ onPick, onCancel }: { onPick: (d: PickedDesign) => void; onCancel?: () => void }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<DesignSearchResult | null>(null);
  const [pending, start] = useTransition();

  const search = () => {
    if (q.trim().length < 2) return;
    start(async () => setRes(await findDesigns(q)));
  };

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-ground p-3">
      <div className="flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              search();
            }
          }}
          placeholder="Dosya adından ara: tiger, highland cow…"
          className="h-10 min-w-0 flex-1 rounded-lg border border-line-strong bg-white px-3 text-sm outline-none focus:border-accent"
          autoFocus
        />
        <button
          type="button"
          onClick={search}
          disabled={pending || q.trim().length < 2}
          className="h-10 cursor-pointer rounded-lg bg-accent px-3 text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
        >
          {pending ? "Aranıyor…" : "Ara"}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="h-10 cursor-pointer rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold">
            Vazgeç
          </button>
        )}
      </div>
      {res && !res.ok && <p className="rounded-md bg-warn-bg px-3 py-2 text-xs font-semibold text-warn">{res.error}</p>}
      {res?.ok && res.items.length === 0 && <p className="text-xs text-muted">Bu adla tasarım bulunamadı.</p>}
      {res?.ok && res.items.length > 0 && (
        <ul className="grid max-h-80 grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2 overflow-y-auto">
          {res.items.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                onClick={() => onPick({ id: d.id, name: d.name })}
                className="flex w-full cursor-pointer flex-col items-center gap-1 rounded-lg border border-line bg-white p-1.5 text-left hover:border-accent"
                title={d.name}
              >
                <DesignThumb id={d.id} name={d.name} size={96} />
                <span className="line-clamp-2 w-full break-all text-[11px] leading-tight">{d.name}</span>
                {d.date && <span className="w-full text-[10px] text-muted">{dateFmt.format(new Date(d.date))}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Formun içinde: seçilen tasarımı gizli alanlara yazar */
export function DesignField() {
  const [picked, setPicked] = useState<PickedDesign | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-1.5 text-[13px] font-semibold">
      Tasarım (Drive, isteğe bağlı)
      <input type="hidden" name="design_id" value={picked?.id ?? ""} />
      <input type="hidden" name="design_name" value={picked?.name ?? ""} />
      {picked ? (
        <div className="flex items-center gap-3 rounded-lg border border-line p-2 font-normal">
          <DesignThumb id={picked.id} name={picked.name} />
          <span className="min-w-0 flex-1 break-all text-xs">{picked.name}</span>
          <button type="button" onClick={() => setPicked(null)} className="cursor-pointer text-xs font-semibold text-warn">
            Kaldır
          </button>
        </div>
      ) : open ? (
        <div className="font-normal">
          <DesignPicker
            onPick={(d) => {
              setPicked(d);
              setOpen(false);
            }}
            onCancel={() => setOpen(false)}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="h-11 cursor-pointer rounded-lg border border-dashed border-line-strong bg-white text-sm font-semibold text-accent hover:border-accent"
        >
          + Drive&apos;dan tasarım seç
        </button>
      )}
    </div>
  );
}
