"use client";

import { useEffect, useState } from "react";

type Diag = {
  ok: boolean;
  stopped?: boolean;
  error?: string;
  lastDays?: number;
  orders?: number;
  cover?: { changed: boolean; currentUrl: string | null; currentSince: string | null; saleUrl: string | null; saleImageGone: boolean };
  tags?: { tag: string; searches: number | null; change: number | null; dropped: boolean }[];
  missing?: string[];
  season?: { seasonal: boolean; name: string | null; months: string[]; byMonth: { m: string; n: number }[]; inSeasonNow: boolean; monthsToSeason: number | null; salesShare: number | null };
  advice?: string[];
};

const nf = new Intl.NumberFormat("tr-TR");

/** Sadece "Satışı durdu" ilanlarında görünür: kapak, etiket araması ve sezon teşhisi (Etsy'de hiçbir şey değiştirmez) */
export function StoppedBox({ lid }: { lid: number }) {
  const [d, setD] = useState<Diag | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/analiz/durdu?id=${lid}`)
      .then((r) => r.json())
      .then((x: Diag) => live && setD(x))
      .catch(() => live && setD({ ok: false, error: "Teşhis alınamadı." }));
    return () => {
      live = false;
    };
  }, [lid]);
  if (!d || (d.ok && !d.stopped)) return null;
  if (!d.ok) return <div className="rounded-xl bg-warn-bg px-4 py-2.5 text-[13px] font-medium text-warn">🩺 Satış teşhisi yapılamadı: {d.error}</div>;
  const s = d.season!;
  const max = Math.max(1, ...s.byMonth.map((x) => x.n));
  const row = "flex flex-col gap-2 rounded-xl border border-line bg-[#fafbfc] p-3.5";
  const badge = (bad: boolean) => "rounded-md px-2 py-0.5 text-[11.5px] font-bold " + (bad ? "bg-[#fdeeee] text-[#b42323]" : "bg-ok-bg text-ok");
  return (
    <section className="rounded-2xl border border-[#f2d48a] bg-gradient-to-br from-[#fffaeb] to-[#fff6e0] p-5 shadow-[0_1px_3px_rgba(16,24,40,.06)]">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold">🩺 Satış neden durdu?</h2>
        <span className="text-xs font-semibold text-[#92650a]">
          Toplam {d.orders} satış · son satış {d.lastDays} gün önce
        </span>
      </div>
      <p className="mb-3 text-[12.5px] text-[#7a5a0a]">Bu tasarım bir zamanlar sattı, yani tasarım çalışıyor. Önce sebebi bulalım, sonra tek değişiklik yapalım.</p>
      <div className="grid gap-3 lg:grid-cols-3">
        <div className={row}>
          <div className="flex items-center justify-between gap-2">
            <b className="text-[13.5px]">🖼 Kapak</b>
            <span className={badge(d.cover!.changed)}>{d.cover!.changed ? "Satıştan sonra değişti" : "Aynı kapak"}</span>
          </div>
          <div className="flex justify-center gap-2">
            {d.cover!.saleUrl && d.cover!.changed && (
              <figure className="w-[140px]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={d.cover!.saleUrl} alt="" className="aspect-square w-full rounded-lg border border-line object-cover" />
                <figcaption className="mt-1 text-center text-[11px] font-semibold text-ok">Sattığı kapak</figcaption>
              </figure>
            )}
            {d.cover!.currentUrl && (
              <figure className="w-[140px]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={d.cover!.currentUrl} alt="" className="aspect-square w-full rounded-lg border border-line object-cover" />
                <figcaption className="mt-1 text-center text-[11px] font-semibold text-muted">Şu anki kapak</figcaption>
              </figure>
            )}
          </div>
          {d.cover!.changed && d.cover!.saleImageGone && <p className="text-[11.5px] text-[#92650a]">Sattığı kapak ilandan silinmiş; elindeki eski mockup&apos;ı geri yüklemen gerekir.</p>}
        </div>
        <div className={row}>
          <div className="flex items-center justify-between gap-2">
            <b className="text-[13.5px]">🏷 Etiket aramaları</b>
            <span className={badge(d.tags!.some((t) => t.dropped))}>{d.tags!.filter((t) => t.dropped).length ? `${d.tags!.filter((t) => t.dropped).length} etiket düştü` : "Düşüş yok"}</span>
          </div>
          <p className="text-[11px] text-muted">Sattığı aylara göre son 2 ayın eRank araması</p>
          <div className="flex flex-col gap-1">
            {d.tags!.map((t) => (
              <div key={t.tag} className="flex items-center justify-between gap-2 text-[12px]">
                <span className="min-w-0 truncate">{t.tag}</span>
                <span className={"shrink-0 font-semibold tabular-nums " + (t.dropped ? "text-[#b42323]" : t.change != null && t.change >= 20 ? "text-ok" : "text-muted")}>
                  {t.change == null ? "—" : `${t.change > 0 ? "+" : ""}${t.change}%`} <span className="font-normal text-muted">· {t.searches != null ? nf.format(t.searches) : "?"}/ay</span>
                </span>
              </div>
            ))}
            {!!d.missing?.length && <p className="text-[11px] text-muted">{d.missing.length} etiketin eRank verisi henüz yok (sırada).</p>}
          </div>
        </div>
        <div className={row}>
          <div className="flex items-center justify-between gap-2">
            <b className="text-[13.5px]">📅 Sezon</b>
            <span className={badge(false) + (s.seasonal ? " !bg-[#eaf1ff] !text-[#1d4ed8]" : "")}>{s.seasonal ? `Sezonluk${s.name ? ` · ${s.name}` : ""}` : "Sezonluk değil"}</span>
          </div>
          <div className="flex h-16 items-end gap-1">
            {s.byMonth.map((x) => (
              <div key={x.m} className="flex flex-1 flex-col items-center gap-0.5">
                <i className="block w-full rounded-sm bg-[#f0b429]" style={{ height: `${Math.max(2, (x.n / max) * 48)}px`, opacity: x.n ? 1 : 0.25 }} />
                <span className="text-[9px] text-muted">{x.m}</span>
              </div>
            ))}
          </div>
          <p className="text-[11.5px] text-[#4a5263]">
            {s.seasonal
              ? s.inSeasonNow
                ? "Şu an tam sezonunda."
                : `Satış ayları: ${s.months.join(", ")} · sezona ${s.monthsToSeason} ay var.`
              : "Satışlar yıla yayılmış."}
            {s.salesShare != null && ` Satışların %${s.salesShare}'i bu 3 ayda.`}
          </p>
        </div>
      </div>
      <div className="mt-3 rounded-xl bg-white/80 px-3.5 py-2.5 text-[13px] leading-relaxed">
        <b>Ne yapalım:</b>
        <ul className="mt-1 list-disc pl-5">
          {d.advice!.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
