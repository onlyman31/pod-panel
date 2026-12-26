"use client";

import { useState } from "react";
import { calcPrices, setPriceMode, type PriceCalcResult } from "./price-actions";

const $ = (x: number | null) => (x == null ? "—" : `${x.toFixed(2)} $`);
const pl = (x: number | null) =>
  x == null ? <span className="text-muted">—</span> : <span className={x >= 0 ? "font-bold text-ok" : "font-bold text-warn"}>{x >= 0 ? "+" : ""}{x.toFixed(2)} $</span>;

/** Kuyrukta: rakibin fiyatıyla kâr mı zarar mı — beden başına. Kanca her zaman rakipten 0,20 $ aşağı. */
export function PriceCalc({ designId }: { designId: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<PriceCalcResult | null>(null);
  const [msg, setMsg] = useState("");

  const run = async () => {
    setOpen(true);
    setBusy(true);
    setMsg("");
    setR(await calcPrices(designId));
    setBusy(false);
  };
  const choose = async (mode: "bizim" | "rakip") => {
    setBusy(true);
    const x = await setPriceMode(designId, mode);
    setMsg(x.ok ? (x.note ?? "Kaydedildi.") : (x.error ?? "Kaydedilemedi."));
    if (x.ok && r?.ok) setR({ ...r, mode });
    setBusy(false);
  };

  return (
    <>
      <button type="button" onClick={run} className="h-8 cursor-pointer rounded-md border border-[#c9d6ff] bg-[#eef3ff] text-xs font-semibold text-[#2f4fb8] hover:bg-[#e2eaff]">
        💲 Fiyat hesapla
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setOpen(false)}>
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col gap-3 overflow-y-auto rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-lg font-bold">Fiyat hesabı · rakibe göre</h3>
              <button type="button" onClick={() => setOpen(false)} className="h-8 w-8 cursor-pointer rounded-md border border-line text-sm hover:border-ink">✕</button>
            </div>
            {busy && !r ? (
              <p className="text-sm text-muted">Hesaplanıyor…</p>
            ) : r && !r.ok ? (
              <p className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">{r.error}</p>
            ) : r && r.ok ? (
              <>
                {r.hook && (
                  <div className="rounded-xl bg-[#f4f6fb] px-3 py-2 text-sm">
                    <span className="font-bold">Kanca ({r.hook.label}):</span> rakip {$(r.hook.rakip)} → bizim {$(r.hook.ours)} · net {pl(r.hook.profit)}
                    <span className="block text-xs text-muted">Kanca her zaman rakipten 0,20 $ aşağı uygulanır.</span>
                  </div>
                )}
                <div className="overflow-x-auto rounded-xl border border-line">
                  <table className="w-full text-sm">
                    <thead className="bg-[#f7f8fa] text-xs text-muted">
                      <tr>
                        <th className="px-2 py-1.5 text-left">Beden</th>
                        <th className="px-2 py-1.5 text-right">Bizim fiyat</th>
                        <th className="px-2 py-1.5 text-right">Net</th>
                        <th className="px-2 py-1.5 text-right">Rakip</th>
                        <th className="px-2 py-1.5 text-right">Rakip −0,20</th>
                        <th className="px-2 py-1.5 text-right">Net</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.rows.map((x) => (
                        <tr key={x.size} className="border-t border-line">
                          <td className="px-2 py-1.5 font-semibold">{x.size}</td>
                          <td className="px-2 py-1.5 text-right">{$(x.ours)}</td>
                          <td className="px-2 py-1.5 text-right">{pl(x.profitOurs)}</td>
                          <td className="px-2 py-1.5 text-right">{$(x.rakip)}</td>
                          <td className="px-2 py-1.5 text-right">{$(x.under)}</td>
                          <td className="px-2 py-1.5 text-right">{pl(x.profitRakip)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-muted">
                  Net = fiyat − Etsy kesintisi (%6,5 + %3 + 0,45 $) − Podbul ürün+baskı − {r.ship} $ kargo. {r.costNote}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" disabled={busy} onClick={() => choose("bizim")} className={`h-10 cursor-pointer rounded-lg text-sm font-semibold disabled:opacity-50 ${r.mode !== "rakip" ? "bg-ink text-white" : "border border-line-strong hover:border-ink"}`}>
                    Bizim fiyatlar{r.mode !== "rakip" ? " ✓" : ""}
                  </button>
                  <button type="button" disabled={busy} onClick={() => choose("rakip")} className={`h-10 cursor-pointer rounded-lg text-sm font-semibold disabled:opacity-50 ${r.mode === "rakip" ? "bg-ink text-white" : "border border-line-strong hover:border-ink"}`}>
                    Rakibin fiyatları (−0,20){r.mode === "rakip" ? " ✓" : ""}
                  </button>
                </div>
                {msg && <p className="text-sm font-semibold">{msg}</p>}
              </>
            ) : null}
          </div>
        </div>
      )}
    </>
  );
}
