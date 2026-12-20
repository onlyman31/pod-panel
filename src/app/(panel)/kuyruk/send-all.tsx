"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function SendAll({ ids }: { ids: string[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!ids.length) return null;
  const go = async () => {
    setBusy(true);
    const r = await fetch("/api/etsy/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) })
      .then((x) => x.json())
      .catch(() => null);
    setBusy(false);
    setMsg(r?.ok ? `${r.started} tasarım sırayla Etsy'ye taslak gönderiliyor. Sayfayı kapatsan da devam eder.` : (r?.error ?? "Gönderilemedi."));
    router.refresh();
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white p-4">
      <button type="button" onClick={go} disabled={busy} className="h-10 cursor-pointer rounded-lg bg-[#f1641e] px-4 text-sm font-semibold text-white hover:bg-[#d4541a] disabled:opacity-60">
        🟠 Hepsini Etsy&apos;ye taslak gönder ({ids.length})
      </button>
      <span className="text-sm text-muted">Sadece taslak açılır; yayınlamayı sen yaparsın.</span>
      {msg && <span className="text-sm font-semibold text-ink">{msg}</span>}
    </div>
  );
}
