import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getWalletBalance, PodbulError } from "@/lib/podbul";
import { deleteShop, setOrderMode, updateDriveFolder } from "../actions";
import { AddShopForm } from "./add-shop-form";

type Shop = {
  id: string;
  name: string;
  producer: string;
  drive_folder: string;
  order_mode: "auto" | "manual";
  created_at: string;
};

const pill = (on: boolean) =>
  "h-11 cursor-pointer rounded-lg px-4 text-sm font-semibold border " +
  (on ? "border-accent bg-accent text-white" : "border-line-strong bg-white text-ink hover:border-accent");

export default async function ShopsPage() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("shops")
    .select("id, name, producer, drive_folder, order_mode, created_at")
    .order("created_at", { ascending: true });

  const shops = (data ?? []) as Shop[];

  const { data: conn } = await supabase.from("podbul_connections").select("owner_id").maybeSingle();
  const connected = !!conn;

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
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Mağazalarım</h1>
        <p className="text-sm text-muted">Bu hesaba bağlı Podbul mağazaları ve sipariş modları</p>
      </header>

      <section className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
        <div className="rounded-xl border border-line bg-white p-[18px]">
          <div className="text-[13px] text-muted">Podbul cüzdan bakiyesi</div>
          <div className="mt-1.5 font-display text-[26px] font-bold">{balanceText}</div>
          {balanceNote && (
            <div className="mt-1 text-xs text-muted">
              {connected ? balanceNote : <Link href="/ayarlar" className="text-accent underline">{balanceNote}</Link>}
            </div>
          )}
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

            <form action={updateDriveFolder.bind(null, shop.id)} className="flex flex-col gap-1.5">
              <label className="text-[13px] font-semibold" htmlFor={`drive-${shop.id}`}>
                Drive klasörü
              </label>
              <div className="flex gap-2">
                <input
                  id={`drive-${shop.id}`}
                  name="drive_folder"
                  defaultValue={shop.drive_folder}
                  placeholder="Örn. Mağazadakiler / Mağazadaki Tasarımlar"
                  className="h-11 min-w-0 flex-1 rounded-lg border border-line-strong px-3 text-sm outline-none focus:border-accent"
                />
                <button type="submit" className={pill(false)}>
                  Kaydet
                </button>
              </div>
            </form>

            <div className="flex flex-col gap-2">
              <div className="text-[13px] font-semibold">Sipariş modu</div>
              <div className="flex gap-2">
                <form action={setOrderMode.bind(null, shop.id, "auto")}>
                  <button type="submit" className={pill(shop.order_mode === "auto")} aria-pressed={shop.order_mode === "auto"}>
                    Otomatik
                  </button>
                </form>
                <form action={setOrderMode.bind(null, shop.id, "manual")}>
                  <button type="submit" className={pill(shop.order_mode === "manual")} aria-pressed={shop.order_mode === "manual"}>
                    Manuel
                  </button>
                </form>
              </div>
              <p className="text-xs leading-relaxed text-muted">
                {shop.order_mode === "auto"
                  ? "Siparişler bakiye kontrolünden sonra en ucuz kargoyla hemen üretime gidecek. Kişiselleştirilmiş siparişler yine onayına düşecek."
                  : "Her sipariş onayını bekleyecek. Mockup, adres ve maliyeti görüp \"Onayla ve üret\"e basacaksın."}
              </p>
            </div>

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
