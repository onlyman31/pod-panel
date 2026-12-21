"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export function AutomationBar({ status, note, done }: { status: string; note: string; done: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const running = status === "running";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => router.refresh(), 6000);
    return () => clearInterval(t);
  }, [running, router]);
  const act = async (action: "start" | "stop") => {
    setBusy(true);
    await fetch("/api/automation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) }).catch(() => null);
    setBusy(false);
    router.refresh();
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white p-4">
      {running ? (
        <button type="button" onClick={() => act("stop")} disabled={busy} className="h-10 cursor-pointer rounded-lg border border-warn px-4 text-sm font-semibold text-warn disabled:opacity-60">
          ■ Otomasyonu durdur
        </button>
      ) : (
        <button type="button" onClick={() => act("start")} disabled={busy} className="h-10 cursor-pointer rounded-lg bg-[#5b3cc4] px-4 text-sm font-semibold text-white hover:bg-[#4a2fa6] disabled:opacity-60">
          ▶ Otomasyonu başlat
        </button>
      )}
      <span className="text-sm text-muted">
        {running ? `⏳ Çalışıyor · ${done} tasarım bitti · ${note}` : status === "done" ? `✓ Son çalışma bitti (${done} tasarım)` : status === "stopped" ? "Durduruldu" : "Aktif tasarımların eksiklerini tamamlar: temizlik → mockup → SEO → video → kuyruk. Pasif tasarımlara dokunmaz."}
      </span>
    </div>
  );
}
