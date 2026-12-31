"use client";
import { useState, useTransition } from "react";
import { setErankHelp } from "../actions";

export function ErankHelpToggle({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line px-4 py-3 hover:bg-[#f7f8fa]">
        <input
          type="checkbox"
          checked={on}
          disabled={pending}
          onChange={(e) => {
            const v = e.target.checked;
            start(async () => {
              setErr("");
              const r = await setErankHelp(v);
              if (r.ok) setOn(v);
              else setErr(r.error);
            });
          }}
          className="mt-0.5 h-4 w-4 cursor-pointer accent-[#2563eb]"
        />
        <span className="flex flex-col gap-0.5">
          <span className="text-sm font-semibold">Ürün hesabı boşken kelime havuzuna da yardım etsin</span>
          <span className="text-xs text-muted">
            Bekleyen ürün kelimesi (yeni tasarım, Toplu düzelt) yoksa ürün hesabı havuz kelimelerini de arar. Günlük 200 hakkının son 50&apos;si hep
            ürün işine ve elle aramalarına kalır. Havuz günde 200 yerine ~350 kelime ilerler.
          </span>
        </span>
      </label>
      {err && <p className="text-xs text-[#b91c1c]">{err}</p>}
    </div>
  );
}
