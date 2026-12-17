"use client";

import { useState, useTransition } from "react";
import { setAliasDesign } from "../actions";
import { DesignPicker, DesignThumb } from "./design-picker";

/** Kurallar tablosunda: bağlı tasarımı gösterir, bağla/değiştir/kaldır */
export function RowDesign({ ruleId, fileId, name }: { ruleId: string; fileId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = (id: string, n: string) =>
    start(async () => {
      const r = await setAliasDesign(ruleId, id, n);
      setErr(r.error);
      if (!r.error) setOpen(false);
    });

  return (
    <div className="flex flex-col gap-1.5">
      {fileId && !open && (
        <a
          href={`https://drive.google.com/file/d/${fileId}/view`}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-2 hover:underline"
          title={name}
        >
          <DesignThumb id={fileId} name={name} size={48} />
          <span className="line-clamp-2 max-w-[160px] break-all text-[11px]">{name}</span>
        </a>
      )}
      {open ? (
        <DesignPicker onPick={(d) => save(d.id, d.name)} onCancel={() => setOpen(false)} />
      ) : (
        <div className="flex gap-3 text-xs font-semibold">
          <button type="button" disabled={pending} onClick={() => setOpen(true)} className="cursor-pointer text-accent hover:underline">
            {fileId ? "Değiştir" : "+ Tasarım bağla"}
          </button>
          {fileId && (
            <button type="button" disabled={pending} onClick={() => save("", "")} className="cursor-pointer text-warn hover:underline">
              Kaldır
            </button>
          )}
        </div>
      )}
      {pending && <span className="text-xs text-muted">Kaydediliyor…</span>}
      {err && <span className="text-xs font-semibold text-warn">{err}</span>}
    </div>
  );
}
