import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { cleanStoreName, getRecentOrders, PodbulError, splitOptions, statusLabel, type PodbulOrder } from "@/lib/podbul";

const FILTERS: { value: string; label: string }[] = [
  { value: "", label: "Tümü" },
  { value: "PendingPayment", label: "Ödeme bekliyor" },
  { value: "PaymentComplete", label: "Ödendi" },
  { value: "Preparing", label: "Hazırlanıyor" },
  { value: "InProduction", label: "Üretimde" },
  { value: "Shipped", label: "Kargoda" },
  { value: "Delivered", label: "Teslim edildi" },
  { value: "Canceled", label: "İptal" },
];

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const timeFmt = new Intl.DateTimeFormat("tr-TR", { timeStyle: "short", timeZone: "Europe/Istanbul" });
const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });

function chipClass(status: string | null) {
  switch (status) {
    case "Shipped":
    case "Delivered":
      return "bg-ok-bg text-ok";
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

function itemsText(o: PodbulOrder) {
  const items = o.expense?.expenseItems ?? [];
  if (items.length === 0) return "—";
  return items
    .map((it) => {
      const parts = [it.garmentName || it.sku, it.color, it.size, it.printArea].filter(Boolean).join(" · ");
      return `${it.quantity > 1 ? it.quantity + "× " : ""}${parts}`;
    })
    .join(" / ");
}


export default async function OrdersPage({ searchParams }: PageProps<"/siparisler">) {
  const sp = await searchParams;
  const status = typeof sp.durum === "string" ? sp.durum : "";
  const pageNum = Math.max(1, Number(typeof sp.sayfa === "string" ? sp.sayfa : "1") || 1);
  const validStatus = FILTERS.some((f) => f.value === status) ? status : "";
  const storeParam = typeof sp.magaza === "string" ? sp.magaza : "";

  const supabase = await createClient();
  const { data: conn } = await supabase.from("podbul_connections").select("owner_id").maybeSingle();


  let errorText: string | null = null;
  let all: PodbulOrder[] = [];
  let truncated = false;
  let fetchedAt = 0;

  if (!conn) {
    errorText = "not_connected";
  } else {
    try {
      const r = await getRecentOrders({ force: sp.yenile === "1" });
      all = r.items;
      truncated = r.truncated;
      fetchedAt = r.fetchedAt;
    } catch (e) {
      errorText = e instanceof PodbulError ? e.message : "Siparişler alınamadı. Biraz sonra tekrar dene.";
    }
  }

  // Durum filtresi (panelde)
  const byStatus = validStatus ? all.filter((o) => o.orderStatus === validStatus) : all;

  // Mağaza listesi ve sayıları (seçili duruma göre)
  const storeCounts = new Map<string, number>();
  for (const o of byStatus) {
    const name = cleanStoreName(o.storeName);
    storeCounts.set(name, (storeCounts.get(name) ?? 0) + 1);
  }
  const stores = [...storeCounts.entries()].sort((a, b) => b[1] - a[1]);
  const validStore = storeParam;

  const filtered = validStore ? byStatus.filter((o) => cleanStoreName(o.storeName) === validStore) : byStatus;
  const PAGE_SIZE = 25;
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(pageNum, totalPages);
  const orders = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const href = (p: number, s = validStatus, m = validStore, refresh = false) => {
    const q = new URLSearchParams();
    if (refresh) q.set("yenile", "1");
    if (s) q.set("durum", s);
    if (m) q.set("magaza", m);
    if (p > 1) q.set("sayfa", String(p));
    const qs = q.toString();
    return qs ? `/siparisler?${qs}` : "/siparisler";
  };

  const chip = (on: boolean) =>
    "flex h-11 items-center gap-2 rounded-lg border px-4 text-sm font-semibold " +
    (on ? "border-accent bg-accent text-white" : "border-line-strong bg-white text-ink hover:border-accent");

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-[30px] font-bold">Siparişler</h1>
          {conn && (
            <div className="flex items-center gap-3 text-xs text-muted">
              {fetchedAt > 0 && <span>Son güncelleme: {timeFmt.format(new Date(fetchedAt))}</span>}
              <Link
                href={href(page, validStatus, validStore, true)}
                className="flex h-11 items-center rounded-lg border border-line-strong bg-white px-4 text-sm font-semibold text-ink hover:border-accent"
              >
                ↻ Yenile
              </Link>
            </div>
          )}
        </div>
        <p className="text-sm text-muted">
          Podbul&apos;daki siparişlerin (en yeniler üstte). Bu adımda sadece görüntüleme var; onaylama ve üretime gönderme
          Adım 3&apos;te gelecek.
        </p>
      </header>

      {errorText === "not_connected" ? (
        <div className="rounded-xl border border-line bg-white p-8 text-center text-muted">
          Podbul bağlı değil.{" "}
          <Link href="/ayarlar" className="font-semibold text-accent underline">
            Ayarlar&apos;dan API anahtarını gir
          </Link>
          .
        </div>
      ) : (
        <>
          <nav aria-label="Mağaza filtresi" className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-sm font-semibold text-muted">Mağaza:</span>
            <Link href={href(1, validStatus, "")} aria-current={!validStore ? "page" : undefined} className={chip(!validStore)}>
              Tümü <span className="text-xs opacity-80">{byStatus.length}</span>
            </Link>
            {stores.map(([name, count]) => (
              <Link
                key={name}
                href={href(1, validStatus, name)}
                aria-current={validStore === name ? "page" : undefined}
                className={chip(validStore === name)}
              >
                {name} <span className="text-xs opacity-80">{count}</span>
              </Link>
            ))}
          </nav>

          <nav aria-label="Durum filtresi" className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-sm font-semibold text-muted">Durum:</span>
            {FILTERS.map((f) => {
              const on = f.value === validStatus;
              return (
                <Link
                  key={f.value || "all"}
                  href={href(1, f.value)}
                  aria-current={on ? "page" : undefined}
                  className={chip(on)}
                >
                  {f.label}
                </Link>
              );
            })}
          </nav>

          {errorText ? (
            <p role="alert" className="rounded-lg bg-warn-bg px-4 py-3 text-sm font-semibold text-warn">
              {errorText}
            </p>
          ) : orders.length === 0 ? (
            <div className="rounded-xl border border-line bg-white p-8 text-center text-muted">Bu filtrede sipariş yok.</div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-line bg-white">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="border-b border-line text-xs text-muted">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Sipariş</th>
                    <th className="px-4 py-3 font-semibold">Mağaza</th>
                    <th className="px-4 py-3 font-semibold">Tarih</th>
                    <th className="px-4 py-3 font-semibold">Ürün</th>
                    <th className="px-4 py-3 font-semibold">Durum</th>
                    <th className="px-4 py-3 text-right font-semibold">Podbul maliyeti</th>
                    <th className="px-4 py-3 font-semibold">Kargo takip</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => {
                    const ship = (o.orderShipments ?? []).find((s) => s.trackingNumber);
                    const { personal, variant } = splitOptions(o);
                    const cost = o.expense?.totalProductAndShipmentCost ?? o.totalPaid ?? 0;
                    return (
                      <tr key={o.id} className="border-b border-line align-top last:border-0">
                        <td className="px-4 py-3">
                          <div className="font-semibold">{o.orderIdFromMarketPlace || o.podbulOrderId || o.id}</div>
                          {o.podbulOrderId && o.orderIdFromMarketPlace && (
                            <div className="text-xs text-muted">Podbul: {o.podbulOrderId}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">{cleanStoreName(o.storeName)}</td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {o.orderCreatedDate ? dateFmt.format(new Date(o.orderCreatedDate)) : "—"}
                        </td>
                        <td className="px-4 py-3">
                          <div>{itemsText(o)}</div>
                          {variant.length > 0 && <div className="mt-1 text-xs text-muted">{variant.join(", ")}</div>}
                          {personal.length > 0 && (
                            <div className="mt-1 text-xs font-semibold text-warn">Kişiselleştirme: {personal.join(", ")}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={"whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold " + chipClass(o.orderStatus)}
                          >
                            {statusLabel(o.orderStatus)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="font-semibold">{usd.format(cost)}</div>
                          {o.expense && (
                            <div className="text-xs text-muted">
                              ürün {usd.format(o.expense.totalProductCost)} + kargo {usd.format(o.expense.totalShipmentCost)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {ship ? (
                            ship.trackingUrl ? (
                              <a href={ship.trackingUrl} target="_blank" rel="noreferrer" className="text-accent underline">
                                {ship.carrierCode ? ship.carrierCode.toUpperCase() + " " : ""}
                                {ship.trackingNumber}
                              </a>
                            ) : (
                              <span>{ship.trackingNumber}</span>
                            )
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {!errorText && filtered.length > 0 && (
            <nav aria-label="Sayfalar" className="flex flex-wrap items-center gap-3 text-sm">
              {page > 1 && (
                <Link href={href(page - 1)} className="flex h-11 items-center rounded-lg border border-line-strong bg-white px-4 font-semibold">
                  ← Önceki
                </Link>
              )}
              <span className="text-muted">
                Sayfa {page} / {totalPages} · {filtered.length} sipariş
                {truncated && " (son 500 sipariş içinden)"}
              </span>
              {page < totalPages && (
                <Link href={href(page + 1)} className="flex h-11 items-center rounded-lg border border-line-strong bg-white px-4 font-semibold">
                  Sonraki →
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </>
  );
}
