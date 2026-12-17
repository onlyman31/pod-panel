import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { cleanStoreName, getOrder, listOrders, PodbulError, splitOptions, statusLabel, type PodbulOrder } from "@/lib/podbul";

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

  const supabase = await createClient();
  const { data: conn } = await supabase.from("podbul_connections").select("owner_id").maybeSingle();

  let errorText: string | null = null;
  let result: Awaited<ReturnType<typeof listOrders>> | null = null;

  if (!conn) {
    errorText = "not_connected";
  } else {
    try {
      result = await listOrders({ page: pageNum, pageSize: 25, status: validStatus || undefined });
    } catch (e) {
      errorText = e instanceof PodbulError ? e.message : "Siparişler alınamadı. Biraz sonra tekrar dene.";
    }
  }

  let orders = result?.items ?? [];

  // Liste yanıtında kargo bilgisi boş gelebiliyor: kargodaki siparişlerin detayını ayrıca çek
  const needDetail = orders.filter(
    (o) => (o.orderStatus === "Shipped" || o.orderStatus === "Delivered") && !(o.orderShipments ?? []).some((s) => s.trackingNumber),
  );
  if (needDetail.length > 0) {
    const details = await Promise.allSettled(needDetail.map((o) => getOrder(o.id)));
    const byId = new Map<string, PodbulOrder>();
    details.forEach((d, i) => {
      if (d.status === "fulfilled" && d.value) byId.set(needDetail[i].id, d.value);
    });
    orders = orders.map((o) => {
      const d = byId.get(o.id);
      return d && (d.orderShipments ?? []).length > 0 ? { ...o, orderShipments: d.orderShipments } : o;
    });
  }
  const href = (p: number, s = validStatus) => {
    const q = new URLSearchParams();
    if (s) q.set("durum", s);
    if (p > 1) q.set("sayfa", String(p));
    const qs = q.toString();
    return qs ? `/siparisler?${qs}` : "/siparisler";
  };

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Siparişler</h1>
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
          <nav aria-label="Durum filtresi" className="flex flex-wrap gap-2">
            {FILTERS.map((f) => {
              const on = f.value === validStatus;
              return (
                <Link
                  key={f.value || "all"}
                  href={href(1, f.value)}
                  aria-current={on ? "page" : undefined}
                  className={
                    "flex h-11 items-center rounded-lg border px-4 text-sm font-semibold " +
                    (on ? "border-accent bg-accent text-white" : "border-line-strong bg-white text-ink hover:border-accent")
                  }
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

          {result && result.totalPages > 1 && (
            <nav aria-label="Sayfalar" className="flex items-center gap-3 text-sm">
              {pageNum > 1 && (
                <Link href={href(pageNum - 1)} className="flex h-11 items-center rounded-lg border border-line-strong bg-white px-4 font-semibold">
                  ← Önceki
                </Link>
              )}
              <span className="text-muted">
                Sayfa {result.page} / {result.totalPages} · toplam {result.totalCount} sipariş
              </span>
              {pageNum < result.totalPages && (
                <Link href={href(pageNum + 1)} className="flex h-11 items-center rounded-lg border border-line-strong bg-white px-4 font-semibold">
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
