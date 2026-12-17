"use client";

import { useState, useTransition } from "react";
import { startTrendScan } from "../actions";

export function ScanButton() {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => setMsg((await startTrendScan()).message))}
        className="h-10 cursor-pointer rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
      >
        {pending ? "Başlatılıyor…" : "↻ Şimdi tara"}
      </button>
      {msg && <span className="font-semibold text-ink">{msg}</span>}
    </div>
  );
}
