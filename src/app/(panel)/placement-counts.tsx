"use client";

import { PLACEMENTS } from "@/lib/placement";

export type PlaceCounts = Record<string, number>;
export const defaultCounts = (): PlaceCounts => ({ buyuk: 1, orta: 0, cep: 0 });

/** Her konsept için hangi yerleşimden kaçar tane üretileceği (Büyük / Minimalist / Cep, 0–3) */
export function PlacementCounts({ value, onChange, compact }: { value: PlaceCounts; onChange: (v: PlaceCounts) => void; compact?: boolean }) {
  const set = (id: string, n: number) => onChange({ ...value, [id]: Math.max(0, Math.min(3, n)) });
  return (
    <div className={"flex flex-wrap gap-1.5 " + (compact ? "text-[11px]" : "text-xs")}>
      {PLACEMENTS.map((p) => {
        const n = value[p.id] ?? 0;
        return (
          <div key={p.id} title={p.hint} className={"flex items-center gap-1 rounded-md border px-1.5 py-1 " + (n ? "border-accent bg-[#fff6f1]" : "border-line")}>
            <span className="font-semibold">{p.label}</span>
            <button type="button" onClick={() => set(p.id, n - 1)} className="h-5 w-5 cursor-pointer rounded border border-line-strong leading-none">
              −
            </button>
            <span className="w-3 text-center font-bold">{n}</span>
            <button type="button" onClick={() => set(p.id, n + 1)} className="h-5 w-5 cursor-pointer rounded border border-line-strong leading-none">
              +
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Sayımları üretim listesine açar: [{placement}, ...] */
export const expandCounts = (c: PlaceCounts) => PLACEMENTS.flatMap((p) => Array.from({ length: c[p.id] ?? 0 }, () => p.id as string));
