"use client";
import { useState, useTransition } from "react";
import { setPoolOn } from "../actions";

/** Kelime havuzu araması: elle Başlat / Durdur */
export function PoolRun({ initial, waiting }: { initial: boolean; waiting: number }) {
  const [on, setOn] = useState(initial);
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const toggle = () =>
    start(async () => {
      setErr("");
      const r = await setPoolOn(!on);
      if (r.ok) setOn(!on);
      else setErr(r.error);
    });
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-4 rounded-lg border border-line px-4 py-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-semibold">
            Kelime havuzu araması: {on ? <span className="text-[#15803d]">çalışıyor</span> : <span className="text-muted">durdu</span>}
          </span>
          <span className="text-xs text-muted">
            {waiting > 0 ? `${waiting.toLocaleString("tr-TR")} kelime aranmayı bekliyor. ` : "Aranacak kelime kalmadı. "}
            Havuz sadece sen başlatınca aranır; yeni tasarım ve Toplu düzelt kelimeleri bundan etkilenmez, hep aranır.
          </span>
        </div>
        <button
          type="button"
          onClick={toggle}
          disabled={pending}
          className={`h-10 shrink-0 whitespace-nowrap rounded-lg px-5 text-sm font-semibold text-white disabled:opacity-60 ${on ? "bg-[#b91c1c] hover:bg-[#991b1b]" : "bg-[#2563eb] hover:bg-[#1d4ed8]"}`}
        >
          {pending ? "…" : on ? "■ Durdur" : "▶ Başlat"}
        </button>
      </div>
      {err && <p className="text-xs text-[#b91c1c]">{err}</p>}
    </div>
  );
}
