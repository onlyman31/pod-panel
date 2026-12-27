import Link from "next/link";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { cleanStoreName, getRecentOrders, PodbulError, splitOptions, statusLabel, type PodbulOrder } from "@/lib/podbul";
import { OrdersView, type OrderRow } from "./orders-view";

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

// Tarayıcıya sadece tabloda gereken alanları gönder (hafif kalsın)
function toRow(o: PodbulOrder): OrderRow {
  const ship = (o.orderShipments ?? []).find((s) => s.trackingNumber) ?? null;
  const { personal, variant, variantValues } = splitOptions(o);
  return {
    id: o.id,
    no: o.orderIdFromMarketPlace || o.podbulOrderId || o.id,
    podbulNo: o.podbulOrderId && o.orderIdFromMarketPlace ? o.podbulOrderId : null,
    store: cleanStoreName(o.storeName),
    created: o.orderCreatedDate,
    items: itemsText(o),
    variant,
    variantValues,
    personal,
    status: o.orderStatus ?? "",
    statusLabel: statusLabel(o.orderStatus),
    cost: o.expense?.totalProductAndShipmentCost ?? o.totalPaid ?? 0,
    productCost: o.expense?.totalProductCost ?? null,
    shipCost: o.expense?.totalShipmentCost ?? null,
    tracking: ship
      ? { number: ship.trackingNumber ?? "", url: ship.trackingUrl, carrier: ship.carrierCode }
      : null,
  };
}

export default async function OrdersPage({ searchParams }: PageProps<"/siparisler">) {
  const sp = await searchParams;
  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Siparişler</h1>
        <p className="text-sm text-muted">
          Podbul&apos;daki siparişlerin (en yeniler üstte). Eşleme bekleyenlerde hangi eşlemeyi seçeceğin, ödeme
          bekleyenlerde &quot;Kargo seç ve öde&quot; düğmesi görünür. Hiçbir şey sen onaylamadan ödenmez.
        </p>
      </header>
      {/* HIZ: sayfa hemen açılır; Podbul'dan gelen liste hazır olunca yerine oturur */}
      <Suspense fallback={<div className="rounded-xl border border-line bg-white p-8 text-center text-sm text-muted">Siparişler Podbul&apos;dan alınıyor…</div>}>
        <OrdersBody yenile={sp.yenile === "1"} durum={typeof sp.durum === "string" ? sp.durum : ""} magaza={typeof sp.magaza === "string" ? sp.magaza : ""} />
      </Suspense>
    </>
  );
}

async function OrdersBody({ yenile, durum, magaza }: { yenile: boolean; durum: string; magaza: string }) {
  const supabase = await createClient();
  const [{ data: conn }, { data: rules }, { data: profile }, { data: msgs }] = await Promise.all([
    supabase.from("podbul_connections").select("owner_id").maybeSingle(),
    supabase.from("mapping_aliases").select("id, store, keywords, alias, note, design_file_id, design_name"),
    supabase.from("profiles").select("company_name").maybeSingle(),
    supabase.from("order_messages").select("order_id, kind").limit(5000),
  ]);
  const sentMsgs: Record<string, string[]> = {};
  for (const m of (msgs ?? []) as { order_id: string; kind: string }[]) (sentMsgs[m.order_id] ??= []).push(m.kind);
  // Bu hesap sadece kendi mağazasının siparişlerini görür (Podbul'a bağlı diğer mağazalar ayrı hesaplarda):
  // Hesabın adı (sol üstteki "Hesap", ör. SahinKayaStudio) Podbul'daki mağaza adıyla eşleşir.
  const key = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  const mine = new Set([(profile?.company_name as string) ?? ""].map((x) => key(cleanStoreName(x))).filter((x) => x.length > 2));

  let errorText: string | null = null;
  let rows: OrderRow[] = [];
  let truncated = false;
  let fetchedAt = 0;

  if (conn) {
    try {
      const r = await getRecentOrders({ force: yenile });
      rows = r.items.map(toRow).filter((o) => !mine.size || mine.has(key(o.store)));
      truncated = r.truncated;
      fetchedAt = r.fetchedAt;
    } catch (e) {
      errorText = e instanceof PodbulError ? e.message : "Siparişler alınamadı. Biraz sonra tekrar dene.";
    }
  }

  return !conn ? (
    <div className="rounded-xl border border-line bg-white p-8 text-center text-muted">
      Podbul bağlı değil.{" "}
      <Link href="/ayarlar" className="font-semibold text-accent underline">
        Ayarlar&apos;dan API anahtarını gir
      </Link>
      .
    </div>
  ) : errorText ? (
    <p role="alert" className="rounded-lg bg-warn-bg px-4 py-3 text-sm font-semibold text-warn">
      {errorText}
    </p>
  ) : (
    <OrdersView rows={rows} sent={sentMsgs} rules={rules ?? []} truncated={truncated} fetchedAt={fetchedAt} initialStatus={durum} initialStore={magaza} />
  );
}
