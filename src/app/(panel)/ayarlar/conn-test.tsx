"use client";

import { useState, useTransition } from "react";
import { testConnections, type ConnTest } from "../actions";
import { chromeProfiles, localEngineAlive } from "@/lib/engine-client";

/** Bağlantılar başlığındaki "Hepsini test et": sadece okur, hiçbir şeyi değiştirmez */
export function ConnTestButton() {
  const [rows, setRows] = useState<ConnTest[] | null>(null);
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      setRows(null);
      const [server, motor] = await Promise.all([
        testConnections().catch((): ConnTest[] => [{ id: "x", label: "Panel", ok: false, message: "Test çalıştırılamadı, sayfayı yenileyip tekrar dene." }]),
        (async (): Promise<ConnTest> => {
          const alive = await localEngineAlive(true).catch(() => false);
          if (!alive) return { id: "motor", label: "Mockup motoru + Chrome profilleri", ok: false, message: "Bilgisayardaki motor kapalı ya da ulaşılamıyor." };
          const p = await chromeProfiles().catch(() => null);
          return p?.ok
            ? { id: "motor", label: "Mockup motoru + Chrome profilleri", ok: true, message: `Motor açık · ${p.profiles?.length ?? 0} Chrome profili okundu` }
            : { id: "motor", label: "Mockup motoru + Chrome profilleri", ok: false, message: "Motor açık ama profiller okunamadı (eski sürüm olabilir)." };
        })(),
      ]);
      setRows([...server, motor]);
    });
  const okCount = rows?.filter((r) => r.ok).length ?? 0;
  const badCount = rows?.filter((r) => r.ok === false).length ?? 0;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">Bağlantılar</h2>
        <div className="flex items-center gap-3">
          {rows && !pending && (
            <span className={"text-xs font-semibold " + (badCount ? "text-warn" : "text-ok")}>
              {okCount} çalışıyor{badCount ? ` · ${badCount} sorunlu` : ""}
            </span>
          )}
          <button
            type="button"
            onClick={run}
            disabled={pending}
            className="h-9 cursor-pointer whitespace-nowrap rounded-lg border border-line-strong bg-white px-3.5 text-sm font-semibold text-ink hover:border-accent hover:text-accent disabled:cursor-wait disabled:opacity-60"
          >
            {pending ? "Test ediliyor…" : "⟳ Hepsini test et"}
          </button>
        </div>
      </div>
      {rows && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
          {rows.map((r) => (
            <li key={r.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
              <span className={"mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold " + (r.ok ? "bg-ok-bg text-ok" : r.ok === false ? "bg-warn-bg text-warn" : "bg-line text-muted")}>
                {r.ok ? "✓" : r.ok === false ? "!" : "–"}
              </span>
              <span className="w-48 shrink-0 font-semibold">{r.label}</span>
              <span className={"min-w-0 flex-1 break-words " + (r.ok === false ? "text-warn" : "text-muted")}>{r.message}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
