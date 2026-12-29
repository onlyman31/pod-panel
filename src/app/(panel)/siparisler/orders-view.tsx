"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { findAlias, type AliasRule } from "@/lib/alias-match";
import { PayBox } from "./pay-box";
import { toggleOrderMessage, type MsgKind } from "./msg-actions";

/** Müşteri mesajları: hangi aşamada hangi mesaj gitmeli (Podbul durumundan) */
const MSG: { kind: MsgKind; label: string; tip: string }[] = [
  { kind: "alindi", label: "Alındı", tip: "Sipariş alındı mesajı" },
  { kind: "kargo", label: "Kargo", tip: "Kargoya verildi mesajı (Podbul: Kargoda)" },
  { kind: "teslim", label: "Teslim", tip: "Teslim edildi mesajı (Podbul: Teslim edildi)" },
];
function msgDue(status: string): MsgKind[] {
  if (status === "Canceled") return [];
  if (status === "Delivered") return ["alindi", "kargo", "teslim"];
  if (status === "Shipped") return ["alindi", "kargo"];
  return ["alindi"];
}

export type OrderRow = {
  id: string;
  no: string;
  podbulNo: string | null;
  store: string;
  created: string | null;
  items: string;
  variant: string[];
  variantValues: string[];
  personal: string[];
  status: string;
  statusLabel: string;
  cost: number;
  productCost: number | null;
  shipCost: number | null;
  tracking: { number: string; url: string | null; carrier: string | null } | null;
};

const FILTERS: { value: string; label: string }[] = [
  { value: "", label: "Tümü" },
  { value: "ExternalOrder", label: "Eşleme bekliyor" },
  { value: "PendingCompletion", label: "Tamamlanmayı bekliyor" },
  { value: "PendingPayment", label: "Ödeme bekliyor" },
  { value: "PaymentComplete", label: "Ödendi" },
  { value: "Preparing", label: "Hazırlanıyor" },
  { value: "InProduction", label: "Üretimde" },
  { value: "Shipped", label: "Kargoda" },
  { value: "Delivered", label: "Teslim edildi" },
  { value: "Canceled", label: "İptal" },
];

const PAGE_SIZE = 25;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const timeFmt = new Intl.DateTimeFormat("tr-TR", { timeStyle: "short", timeZone: "Europe/Istanbul" });
const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });

function chipClass(status: string) {
  switch (status) {
    case "Shipped":
      return "bg-ok-bg text-ok";
    case "Delivered":
      return "bg-[#eaf0fd] text-accent-dark";
    case "Canceled":
      return "bg-[#f0f2f5] text-muted";
    case "PendingPayment":
    case "PendingCompletion":
    case "Created":
      return "bg-warn-bg text-warn";
    default:
      return "bg-[#eaf0fd] text-accent-dark";
  }
}

const pill = (on: boolean) =>
  "flex h-11 cursor-pointer items-center gap-2 rounded-lg border px-4 text-sm font-semibold " +
  (on ? "border-accent bg-accent text-white" : "border-line-strong bg-white text-ink hover:border-accent");

export function OrdersView({
  rows,
  sent: sent0,
  rules,
  truncated,
  fetchedAt,
  initialStatus,
  initialStore,
}: {
  rows: OrderRow[];
  sent: Record<string, string[]>;
  rules: AliasRule[];
  truncated: boolean;
  fetchedAt: number;
  initialStatus: string;
  initialStore: string;
}) {
  const [status, setStatus] = useState(FILTERS.some((f) => f.value === initialStatus) ? initialStatus : "");
  const [store, setStore] = useState(initialStore);
  const [page, setPage] = useState(1);
  const [sent, setSent] = useState(sent0);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [, startMsg] = useTransition();
  const missingOf = (r: OrderRow) => msgDue(r.status).filter((k) => !(sent[r.id] ?? []).includes(k));
  const missingCount = rows.filter((r) => missingOf(r).length > 0).length;
  const toggleMsg = (r: OrderRow, k: MsgKind) => {
    const on = !(sent[r.id] ?? []).includes(k);
    setSent((p) => ({ ...p, [r.id]: on ? [...(p[r.id] ?? []), k] : (p[r.id] ?? []).filter((x) => x !== k) }));
    startMsg(async () => {
      const res = await toggleOrderMessage(r.id, k, on);
      if (!res.ok) setSent((p) => ({ ...p, [r.id]: on ? (p[r.id] ?? []).filter((x) => x !== k) : [...(p[r.id] ?? []), k] }));
    });
  };

  // Seçimi adres çubuğuna da yaz (sayfa yenilenince filtre kalsın), sunucuya gitmeden
  function syncUrl(s: string, m: string) {
    const q = new URLSearchParams();
    if (s) q.set("durum", s);
    if (m) q.set("magaza", m);
    const qs = q.toString();
    window.history.replaceState(null, "", qs ? `/siparisler?${qs}` : "/siparisler");
  }

  const statusCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.status, (m.get(r.status) ?? 0) + 1);
    return m;
  }, [rows]);

  const byStatus = useMemo(() => (status ? rows.filter((r) => r.status === status) : rows), [rows, status]);
  const stores = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of byStatus) m.set(r.store, (m.get(r.store) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [byStatus]);
  const filtered = useMemo(() => {
    const a = store ? byStatus.filter((r) => r.store === store) : byStatus;
    return onlyMissing ? a.filter((r) => msgDue(r.status).some((k) => !(sent[r.id] ?? []).includes(k))) : a;
  }, [byStatus, store, onlyMissing, sent]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const visible = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const pickStatus = (s: string) => {
    setStatus(s);
    setPage(1);
    syncUrl(s, store);
  };
  const pickStore = (m: string) => {
    setStore(m);
    setPage(1);
    syncUrl(status, m);
  };

  const refreshHref = (() => {
    const q = new URLSearchParams({ yenile: "1" });
    if (status) q.set("durum", status);
    if (store) q.set("magaza", store);
    return `/siparisler?${q.toString()}`;
  })();

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-3 text-xs text-muted">
        <button
          type="button"
          onClick={() => (setOnlyMissing(!onlyMissing), setPage(1))}
          aria-pressed={onlyMissing}
          title="Gönderilmesi gereken ama işaretlenmemiş müşteri mesajı olan siparişler"
          className={
            "mr-auto flex h-11 cursor-pointer items-center gap-2 rounded-lg border px-4 text-sm font-semibold " +
            (onlyMissing ? "border-warn bg-warn text-white" : missingCount ? "border-warn bg-white text-warn hover:bg-warn-bg" : "border-line-strong bg-white text-ink")
          }
        >
          ✉ Mesajı eksik <span className="text-xs opacity-80">{missingCount}</span>
        </button>
        {fetchedAt > 0 && <span>Son güncelleme: {timeFmt.format(new Date(fetchedAt))}</span>}
        <a
          href={refreshHref}
          className="flex h-11 items-center rounded-lg border border-line-strong bg-white px-4 text-sm font-semibold text-ink hover:border-accent"
        >
          ↻ Yenile
        </a>
      </div>

      <div role="group" aria-label="Mağaza filtresi" className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm font-semibold text-muted">Mağaza:</span>
        <button type="button" onClick={() => pickStore("")} aria-pressed={!store} className={pill(!store)}>
          Tümü <span className="text-xs opacity-80">{byStatus.length}</span>
        </button>
        {stores.map(([name, count]) => (
          <button
            type="button"
            key={name}
            onClick={() => pickStore(name)}
            aria-pressed={store === name}
            className={pill(store === name)}
          >
            {name} <span className="text-xs opacity-80">{count}</span>
          </button>
        ))}
      </div>

      <div role="group" aria-label="Durum filtresi" className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm font-semibold text-muted">Durum:</span>
        {FILTERS.filter((f) => !f.value || f.value === "ExternalOrder" || (statusCounts.get(f.value) ?? 0) > 0).map((f) => {
          const n = f.value ? (statusCounts.get(f.value) ?? 0) : rows.length;
          const urgent = f.value === "ExternalOrder" && n > 0 && status !== f.value;
          return (
            <button
              type="button"
              key={f.value || "all"}
              onClick={() => pickStatus(f.value)}
              aria-pressed={status === f.value}
              className={pill(status === f.value) + (urgent ? " border-warn text-warn" : "")}
            >
              {f.label} <span className="text-xs opacity-80">{n}</span>
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-xl border border-line bg-white p-8 text-center text-muted">Bu filtrede sipariş yok.</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="ptable w-full min-w-[1080px] text-left text-sm">
            <thead className="border-b border-line text-xs text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Sipariş</th>
                <th className="px-4 py-3 font-semibold">Mağaza</th>
                <th className="px-4 py-3 font-semibold">Tarih</th>
                <th className="px-4 py-3 font-semibold">Ürün</th>
                <th className="px-4 py-3 font-semibold">Durum</th>
                <th className="px-4 py-3 font-semibold">Müşteri mesajı</th>
                <th className="px-4 py-3 text-right font-semibold">Podbul maliyeti</th>
                <th className="px-4 py-3 font-semibold">Kargo takip</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((o) => (
                <tr key={o.id} className="border-b border-line align-top last:border-0">
                  <td className="px-4 py-3">
                    <div className="font-semibold">{o.no}</div>
                    {o.podbulNo && <div className="text-xs text-muted">Podbul: {o.podbulNo}</div>}
                  </td>
                  <td className="px-4 py-3">{o.store}</td>
                  <td className="whitespace-nowrap px-4 py-3">{o.created ? dateFmt.format(new Date(o.created)) : "—"}</td>
                  <td className="px-4 py-3">
                    <div>{o.items}</div>
                    {o.variant.length > 0 && <div className="mt-1 text-xs text-muted">{o.variant.join(", ")}</div>}
                    {o.personal.length > 0 && (
                      <div className="mt-1 text-xs font-semibold text-warn">Kişiselleştirme: {o.personal.join(", ")}</div>
                    )}
                    {o.status === "ExternalOrder" && (
                      <Link href={`/siparisler/esle/${encodeURIComponent(o.id)}`} className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#4f46e5] px-3 text-[12.5px] font-semibold text-white hover:brightness-110">
                        🖼 Baskı dosyasını hazırla
                      </Link>
                    )}
                    {o.status === "ExternalOrder" && <MappingHint row={o} rules={rules} />}
                    {(o.status === "PendingPayment" || o.status === "Created") && <PayBox orderId={o.id} productCost={o.productCost} />}
                  </td>
                  <td className="px-4 py-3">
                    <span className={"whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold " + chipClass(o.status)}>
                      {o.statusLabel}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {MSG.map((m) => {
                        const due = msgDue(o.status).includes(m.kind);
                        const done = (sent[o.id] ?? []).includes(m.kind);
                        const cls = done
                          ? "border-[#bfe3cf] bg-ok-bg text-ok"
                          : due
                            ? "border-[#f3b8b8] bg-[#fdeeee] text-[#b42323]"
                            : "border-line bg-white text-muted opacity-60";
                        return (
                          <button
                            type="button"
                            key={m.kind}
                            onClick={() => toggleMsg(o, m.kind)}
                            title={`${m.tip} · ${done ? "gönderildi (geri almak için tıkla)" : due ? "gönderilmedi, gönderince tıkla" : "henüz zamanı gelmedi"}`}
                            className={"inline-flex h-7 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border px-2 text-[11.5px] font-semibold " + cls}
                          >
                            {done ? "✓" : due ? "!" : "·"} {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <div className="font-semibold">{usd.format(o.cost)}</div>
                    {o.productCost != null && o.shipCost != null && (
                      <div className="text-xs text-muted">
                        ürün {usd.format(o.productCost)} + kargo {usd.format(o.shipCost)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {o.tracking ? (
                      o.tracking.url ? (
                        <a href={o.tracking.url} target="_blank" rel="noreferrer" className="text-accent underline">
                          {o.tracking.carrier ? o.tracking.carrier.toUpperCase() + " " : ""}
                          {o.tracking.number}
                        </a>
                      ) : (
                        <span>{o.tracking.number}</span>
                      )
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {filtered.length > 0 && (
        <nav aria-label="Sayfalar" className="flex flex-wrap items-center gap-3 text-sm">
          {current > 1 && (
            <button type="button" onClick={() => setPage(current - 1)} className={pill(false)}>
              ← Önceki
            </button>
          )}
          <span className="text-muted">
            Sayfa {current} / {totalPages} · {filtered.length} sipariş
            {truncated && " (son 500 sipariş içinden)"}
          </span>
          {current < totalPages && (
            <button type="button" onClick={() => setPage(current + 1)} className={pill(false)}>
              Sonraki →
            </button>
          )}
        </nav>
      )}
    </>
  );
}

function MappingHint({ row, rules }: { row: OrderRow; rules: AliasRule[] }) {
  const text = [row.items, ...row.variant, ...row.personal].join(" ");
  const hit = findAlias(rules, row.store, text);
  if (hit) {
    return (
      <div className="mt-2 flex items-center gap-3 rounded-lg bg-ok-bg px-3 py-2 text-xs text-ok">
        {hit.design_file_id && (
          <a href={`https://drive.google.com/file/d/${hit.design_file_id}/view`} target="_blank" rel="noreferrer" title={hit.design_name}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/drive/file-thumb?id=${encodeURIComponent(hit.design_file_id)}&s=128`}
              alt={hit.design_name ?? ""}
              width={56}
              height={56}
              loading="lazy"
              className="h-14 w-14 shrink-0 rounded-md border border-line bg-[#1b1e24] object-contain"
            />
          </a>
        )}
        <div>
          Podbul&apos;da şu eşlemeyi seç: <strong className="text-sm">{hit.alias}</strong>
          {hit.note && <span className="text-muted"> · {hit.note}</span>}
          {hit.design_file_id && (
            <div className="mt-0.5 break-all text-[11px] text-muted">
              Tasarım:{" "}
              <a href={`https://drive.google.com/file/d/${hit.design_file_id}/view`} target="_blank" rel="noreferrer" className="underline">
                {hit.design_name}
              </a>
            </div>
          )}
        </div>
      </div>
    );
  }
  const q = new URLSearchParams({ magaza: row.store, anahtar: row.variantValues.join(", ").toLocaleLowerCase("tr-TR") });
  return (
    <div className="mt-2 rounded-lg bg-warn-bg px-3 py-2 text-xs text-warn">
      Kayıtlı eşleme kuralı yok.{" "}
      <Link href={`/eslemeler?${q.toString()}`} className="font-semibold underline">
        Bu sipariş için kural ekle
      </Link>
    </div>
  );
}
