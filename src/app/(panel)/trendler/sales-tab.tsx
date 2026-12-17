import Link from "next/link";
import { getRecentOrders, PodbulError } from "@/lib/podbul";
import { analyzeSales, type Count } from "@/lib/sales-analysis";

function Change({ now, prev }: { now: number; prev: number }) {
  if (prev === 0 && now === 0) return <span className="text-muted">—</span>;
  if (prev === 0) return <span className="font-semibold text-ok">yeni</span>;
  const pct = Math.round(((now - prev) / prev) * 100);
  const cls = pct > 0 ? "text-ok" : pct < 0 ? "text-warn" : "text-muted";
  return <span className={"font-semibold tabular-nums " + cls}>{pct > 0 ? "+" : ""}{pct}%</span>;
}

function Table({ title, rows }: { title: string; rows: Count[] }) {
  const max = Math.max(1, ...rows.map((r) => r.now));
  return (
    <section className="flex min-w-0 flex-[1_1_300px] flex-col gap-2 rounded-xl border border-line bg-white p-4">
      <h3 className="font-display text-base font-bold">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">Veri yok.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 text-left font-semibold">&nbsp;</th>
              <th className="py-1 text-right font-semibold">Bu dönem</th>
              <th className="py-1 text-right font-semibold">Önceki</th>
              <th className="py-1 text-right font-semibold">Değişim</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-line">
                <td className="py-1.5 pr-2">
                  <div className="truncate">{r.key}</div>
                  <div className="mt-1 h-1.5 rounded-full bg-accent/70" style={{ width: `${(r.now / max) * 100}%` }} />
                </td>
                <td className="py-1.5 text-right font-semibold tabular-nums">{r.now}</td>
                <td className="py-1.5 text-right text-muted tabular-nums">{r.prev}</td>
                <td className="py-1.5 text-right">
                  <Change now={r.now} prev={r.prev} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const PERIODS = [7, 30, 90] as const;
const dateFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "Europe/Istanbul" });

export async function SalesTab({ days, connected }: { days: number; connected: boolean }) {
  if (!connected) {
    return <div className="rounded-xl border border-line bg-white p-8 text-center text-muted">Podbul bağlı değil.</div>;
  }
  let data;
  try {
    data = analyzeSales((await getRecentOrders()).items, days);
  } catch (e) {
    return (
      <p className="rounded-lg bg-warn-bg px-4 py-3 text-sm font-semibold text-warn">
        {e instanceof PodbulError ? e.message : "Siparişler alınamadı."}
      </p>
    );
  }
  const maxW = Math.max(1, ...data.weeks);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Dönem:</span>
        {PERIODS.map((p) => (
          <Link
            key={p}
            href={`/trendler?sekme=satis&gun=${p}`}
            className={"rounded-full border px-3 py-1 font-semibold " + (p === days ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}
          >
            Son {p} gün
          </Link>
        ))}
        <span className="text-muted">· önceki {days} günle karşılaştırılır · iptaller hariç · son 500 sipariş</span>
      </div>

      <div className="flex flex-wrap gap-4">
        <div className="flex min-w-[180px] flex-col gap-1 rounded-xl border border-line bg-white p-4">
          <span className="text-xs text-muted">Sipariş</span>
          <span className="font-display text-2xl font-bold tabular-nums">{data.ordersNow}</span>
          <span className="text-xs">önceki: {data.ordersPrev} · <Change now={data.ordersNow} prev={data.ordersPrev} /></span>
        </div>
        <div className="flex min-w-[180px] flex-col gap-1 rounded-xl border border-line bg-white p-4">
          <span className="text-xs text-muted">Satılan ürün (adet)</span>
          <span className="font-display text-2xl font-bold tabular-nums">{data.unitsNow}</span>
          <span className="text-xs">önceki: {data.unitsPrev} · <Change now={data.unitsNow} prev={data.unitsPrev} /></span>
        </div>
        <div className="flex min-w-[320px] flex-1 flex-col gap-2 rounded-xl border border-line bg-white p-4">
          <span className="text-xs text-muted">Haftalık sipariş (son 12 hafta)</span>
          <div className="flex h-20 items-end gap-1.5">
            {data.weeks.map((w, i) => (
              <div key={i} className="flex flex-1 flex-col items-center gap-1" title={`${w} sipariş`}>
                <span className="text-[10px] tabular-nums text-muted">{w}</span>
                <div className={"w-full rounded-sm " + (i === 11 ? "bg-accent" : "bg-accent/50")} style={{ height: `${(w / maxW) * 56}px` }} />
              </div>
            ))}
          </div>
        </div>
      </div>

      {data.skus.length >= 3 && (
      <section className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4">
          <h3 className="font-display text-base font-bold">En çok satan ürünler (SKU)</h3>
          {data.skus.length === 0 ? (
            <p className="text-sm text-muted">Bu dönemde satış yok.</p>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
              {data.skus.map((s) => (
                <li key={s.key} className="flex flex-col gap-1 rounded-lg border border-line p-2 text-xs">
                  {s.img ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.img} alt={s.key} loading="lazy" className="aspect-square w-full rounded-md bg-ground object-cover" />
                  ) : (
                    <div className="flex aspect-square w-full items-center justify-center rounded-md bg-ground text-muted">görsel yok</div>
                  )}
                  <span className="break-all font-semibold">{s.key}</span>
                  <span className="text-muted">{s.store}</span>
                  <span>
                    <strong className="tabular-nums">{s.now}</strong> adet · önceki {s.prev} · <Change now={s.now} prev={s.prev} />
                  </span>
                  {s.lastAt && <span className="text-muted">son satış {dateFmt.format(new Date(s.lastAt))}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="flex flex-wrap gap-4">
        <Table title="Mağazalar (sipariş)" rows={data.stores} />
        <Table title="Ürün tipi (adet)" rows={data.products} />
      </div>
      <div className="flex flex-wrap gap-4">
        <Table title="Renkler (adet)" rows={data.colors} />
        <Table title="Bedenler (adet)" rows={data.sizes} />
      </div>
    </div>
  );
}
