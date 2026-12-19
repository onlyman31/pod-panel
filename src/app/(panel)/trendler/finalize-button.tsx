"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Res = { ok?: boolean; error?: string; done?: number; remaining?: number; missing?: number; notes?: string[] };

export function FinalizeButton({ waiting, ready }: { waiting: number; ready: number }) {
  const [run, setRun] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; notes: string[] } | null>(null);
  const router = useRouter();

  const go = async () => {
    setRun(true);
    setMsg(null);
    let total = 0;
    let last: Res | null = null;
    const notes: string[] = [];
    try {
      for (let i = 0; i < 25; i++) {
        const res = await fetch("/api/designs/finalize", { method: "POST" });
        last = (await res.json().catch(() => null)) as Res | null;
        if (!last?.ok) break;
        total += last.done ?? 0;
        notes.push(...(last.notes ?? []));
        router.refresh();
        if (!last.remaining || !last.done) break;
      }
      if (!last?.ok) setMsg({ ok: false, text: last?.error ?? "Tamamlanamadı.", notes: [] });
      else {
        const miss = last.missing ?? 0;
        setMsg({
          ok: true,
          text:
            (total ? `${total} tasarım baskıya hazır, Drive'da "Baskı Dosyaları" altında mağaza klasörüne kondu.` : "Yeni büyütülmüş dosya bulunamadı.") +
            (miss ? ` ${miss} tasarım hâlâ Upscayl'da büyütülmeyi bekliyor.` : ""),
          notes: [...new Set(notes)],
        });
      }
    } catch {
      setMsg({ ok: false, text: "Bağlantı koptu, tekrar bas.", notes: [] });
    }
    setRun(false);
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={go}
          disabled={run}
          className="h-10 cursor-pointer rounded-lg bg-ink px-4 text-sm font-semibold text-white hover:bg-black disabled:opacity-60"
        >
          {run ? "Tamamlanıyor… (dosya başına ~20 sn)" : "🖨 Baskı dosyalarını keskinleştir"}
        </button>
        <span className="text-sm text-muted">
          <strong className="text-ink">{waiting}</strong> geçici baskı dosyası · <strong className="text-ink">{ready}</strong> keskin
        </span>
      </div>
      <p className="text-xs text-muted">
        Mockup ve SEO bunu beklemez; sadece baskı dosyası için. Ara sıra Upscayl&apos;da Büyütülecek → Büyütülmüş klasörünü toplu büyüt, sonra bu butona bas. Panel dosyayı 4200×4800 · 300 DPI yapıp
        Drive&apos;da <strong>POD Panel / Baskı Dosyaları / mağaza adı</strong> klasörüne koyar.
      </p>
      {msg && (
        <div className={"rounded-lg px-3 py-2 text-sm font-semibold " + (msg.ok ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn")}>
          {msg.text}
          {msg.notes.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-xs font-normal">
              {msg.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
