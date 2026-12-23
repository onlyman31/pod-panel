"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { GroupSelect } from "./bulk";

const PLACES = [
  ["buyuk", "Büyük"],
  ["orta", "Minimalist"],
  ["cep", "Cep"],
] as const;

/** Gün grubu: başlıktaki Büyük / Minimalist / Cep düğmeleriyle o günün kartlarını süzer (tekrar tıklayınca hepsi görünür) */
export function DayGroup({
  header,
  count,
  tiles,
}: {
  header: React.ReactNode;
  count: React.ReactNode;
  tiles: { key: string; place: string | null; node: React.ReactNode }[];
}) {
  const [only, setOnly] = useState<string | null>(null);
  const shown = only ? tiles.filter((t) => (t.place ?? "buyuk") === only) : tiles;
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          {header}
          {/* "Bu günü seç": süzme açıksa sadece görünenleri (ör. o günün cepleri) seçer */}
          <GroupSelect ids={shown.map((t) => t.key)} />
          <div className="flex items-center gap-1 text-xs">
            {PLACES.map(([k, l]) => {
              const n = tiles.filter((t) => (t.place ?? "buyuk") === k).length;
              return (
                <button
                  key={k}
                  type="button"
                  disabled={n === 0}
                  onClick={() => setOnly((v) => (v === k ? null : k))}
                  title={only === k ? "Hepsini göster" : `Sadece ${l.toLocaleLowerCase("tr")} tasarımları göster`}
                  className={
                    "h-7 cursor-pointer rounded-full border px-2.5 font-semibold disabled:cursor-default disabled:opacity-40 " +
                    (only === k ? "border-ink bg-ink text-white" : "border-line-strong bg-white text-muted hover:border-ink hover:text-ink")
                  }
                >
                  {l} ({n})
                </button>
              );
            })}
          </div>
        </div>
        <span className="text-xs text-muted">{count}</span>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
        {shown.map((t) => (
          <li key={t.key} className="contents">
            {t.node}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Küçük takvim düğmesi: tıklayınca tarayıcının takvimi açılır, gün seçilince liste o güne süzülür, takvim kapanır */
export function DatePick({ base, day }: { base: string; day: string | null }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const label = day
    ? new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(day + "T00:00:00Z"))
    : null;
  return (
    <span className="relative inline-flex items-center gap-1">
      <button
        type="button"
        onClick={() => {
          const el = ref.current;
          if (!el) return;
          try {
            el.showPicker();
          } catch {
            el.focus();
            el.click();
          }
        }}
        className={"rounded-full border px-3 py-1 text-sm font-semibold " + (day ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}
      >
        📅 {label ?? "Tarih seç"}
      </button>
      {day && (
        <button type="button" onClick={() => router.push(base)} title="Tarih süzmesini kaldır" className="cursor-pointer rounded-full px-1.5 text-sm text-muted hover:text-ink">
          ✕
        </button>
      )}
      <input
        ref={ref}
        type="date"
        value={day ?? ""}
        max={new Date().toISOString().slice(0, 10)}
        onChange={(e) => e.target.value && router.push(base + "&tarih=" + e.target.value)}
        className="pointer-events-none absolute bottom-0 left-0 h-0 w-0 opacity-0"
        tabIndex={-1}
        aria-hidden
      />
    </span>
  );
}
