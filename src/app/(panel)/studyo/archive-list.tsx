"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { unarchiveRefs } from "./actions";

/** Arşivlenen referanslar: tek tıkla geri al */
export function ArchiveList({ items }: { items: { id: string; title: string | null; view: string | null }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  if (!items.length) return <p className="text-sm text-muted">Arşiv boş.</p>;
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
      {items.map((r) => (
        <div key={r.id} className="flex flex-col gap-2 rounded-xl border border-line bg-white p-2.5">
          <div className="aspect-[4/3] overflow-hidden rounded-lg bg-[#f2f3f5]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {r.view && <img src={r.view} alt={r.title ?? "referans"} className="h-full w-full object-contain opacity-80" />}
          </div>
          <strong className="text-sm leading-tight">{r.title ?? "Referans"}</strong>
          <button
            type="button"
            disabled={!!busy}
            onClick={async () => {
              setBusy(r.id);
              await unarchiveRefs([r.id]);
              setBusy("");
              router.refresh();
            }}
            className="h-9 cursor-pointer rounded-lg border border-line-strong text-sm font-semibold hover:border-ink disabled:opacity-50"
          >
            {busy === r.id ? "Geri alınıyor…" : "↩ Arşivden geri al"}
          </button>
        </div>
      ))}
    </div>
  );
}
