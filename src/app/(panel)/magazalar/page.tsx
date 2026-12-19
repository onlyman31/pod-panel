import Link from "next/link";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { getWalletBalance, PodbulError } from "@/lib/podbul";
import { deleteShop } from "../actions";
import { FolderForm } from "./folder-form";
import { AddShopForm } from "./add-shop-form";
import { ProductsForm } from "./products-form";

type Shop = {
  id: string;
  name: string;
  producer: string;
  drive_folder: string;
  order_mode: "auto" | "manual";
  products: string[];
  created_at: string;
};

export default async function ShopsPage() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("shops")
    .select("id, name, producer, drive_folder, order_mode, products, created_at")
    .order("created_at", { ascending: true });

  const shops = (data ?? []) as Shop[];

  const { data: conn } = await supabase.from("podbul_connections").select("owner_id").maybeSingle();
  const connected = !!conn;

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Mağazalarım</h1>
        <p className="text-sm text-muted">Bu hesaba bağlı Podbul mağazaları ve sipariş modları</p>
      </header>

      <section className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
        <div className="rounded-xl border border-line bg-white p-[18px]">
          <div className="text-[13px] text-muted">Podbul cüzdan bakiyesi</div>
          <Suspense fallback={<div className="mt-1.5 h-8 w-28 animate-pulse rounded bg-[#eef0f3] motion-reduce:animate-none" />}>
            <Balance connected={connected} />
          </Suspense>
        </div>
        <div className="rounded-xl border border-line bg-white p-[18px]">
          <div className="text-[13px] text-muted">Podbul bağlantısı</div>
          <div className={"mt-1.5 font-display text-[26px] font-bold " + (connected ? "text-ok" : "text-muted")}>
            {connected ? "Bağlı" : "Bağlı değil"}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-white p-[18px]">
          <div className="text-[13px] text-muted">Mağaza sayısı</div>
          <div className="mt-1.5 font-display text-[26px] font-bold">{shops.length}</div>
        </div>
      </section>

      {error && (
        <p role="alert" className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">
          Mağazalar yüklenemedi. Sayfayı yenile.
        </p>
      )}

      <section className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
        {shops.map((shop) => (
          <article key={shop.id} className="flex flex-col gap-3.5 rounded-xl border border-line bg-white p-5">
            <div className="flex flex-col items-start gap-1.5">
              <h2 className="font-display text-[19px] font-bold break-all">{shop.name}</h2>
              {connected ? (
                <span className="whitespace-nowrap rounded-full bg-ok-bg px-2 py-1 text-xs font-semibold text-ok">
                  Podbul bağlı
                </span>
              ) : (
                <span className="whitespace-nowrap rounded-full bg-[#f0f2f5] px-2 py-1 text-xs font-semibold text-muted">
                  Podbul bağlı değil
                </span>
              )}
            </div>

            <FolderForm shopId={shop.id} defaultValue={shop.drive_folder} />

            <ProductsForm shopId={shop.id} selected={shop.products ?? []} />

            <p className="text-xs leading-relaxed text-muted">
              Siparişler manuel: eşlemeyi Podbul&apos;da sen yaparsın, panel hangi eşlemeyi seçeceğini gösterir.
            </p>

            <details className="text-sm">
              <summary className="cursor-pointer text-muted">Mağazayı sil</summary>
              <form action={deleteShop.bind(null, shop.id)} className="mt-2 flex items-center gap-2">
                <span className="text-xs text-muted">Bu mağaza panelden silinir (Etsy&apos;deki mağazana dokunulmaz).</span>
                <button
                  type="submit"
                  className="h-11 shrink-0 cursor-pointer rounded-lg bg-warn px-3 text-sm font-semibold text-white"
                >
                  Evet, sil
                </button>
              </form>
            </details>
          </article>
        ))}

        <AddShopForm />
      </section>
    </>
  );
}

/** Podbul bakiyesi dış servisten gelir; sayfa onu beklemeden açılır, bakiye sonra yerine oturur */
async function Balance({ connected }: { connected: boolean }) {
  let balanceText = "—";
  let balanceNote: string | null = null;
  if (connected) {
    try {
      const balance = await getWalletBalance();
      balanceText = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(balance);
    } catch (e) {
      balanceNote = e instanceof PodbulError ? e.message : "Bakiye alınamadı.";
    }
  } else {
    balanceNote = "Podbul bağlı değil — Ayarlar'dan bağla.";
  }
  return (
    <>
      <div className="mt-1.5 font-display text-[26px] font-bold">{balanceText}</div>
      {balanceNote && (
        <div className="mt-1 text-xs text-muted">
          {connected ? balanceNote : <Link href="/ayarlar" className="text-accent underline">{balanceNote}</Link>}
        </div>
      )}
    </>
  );
}
