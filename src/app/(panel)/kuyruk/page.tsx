import Link from "next/link";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { DesignsTab } from "../trendler/designs-tab";
import { SendAll } from "./send-all";

export default async function QueuePage() {
  const supabase = await createClient();
  const [{ data: q }, { data: tpl }, { data: et }] = await Promise.all([
    supabase.from("designs").select("id, etsy").not("queued_at", "is", null),
    supabase.from("etsy_template").select("updated_at").maybeSingle(),
    supabase.from("etsy_oauth").select("connected_at, shop_name").maybeSingle(),
  ]);
  const pending = (q ?? []).filter((r) => !(r.etsy as { listingId?: number } | null)?.listingId).map((r) => r.id as string);
  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Kuyrukta bekleyen</h1>
        <p className="text-sm text-muted">
          Listelemek için seçtiğin tasarımlar. Mockupları ve SEO&apos;su hazır bir tasarımın kartında <strong className="text-ink">📥 Kuyruğa ekle</strong>&apos;ye
          bastığında buraya gelir; ✕ ile kuyruktan çıkarabilirsin. Buradan tek tek ya da toplu Etsy&apos;ye <strong className="text-ink">taslak</strong> gönderilir; gönderilenler <Link href="/taslaklar" className="font-semibold text-accent underline">Etsy taslakları</Link> sayfasına geçer.
        </p>
      </header>
      {!et?.connected_at ? (
        <p className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">
          Etsy bağlı değil. <Link href="/ayarlar#etsy" className="underline">Ayarlar&apos;dan bağla</Link>.
        </p>
      ) : !tpl ? (
        <p className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">Etsy şablonu (chartlar, varyant/fiyat, kargo) henüz kaydedilmedi.</p>
      ) : (
        <SendAll ids={pending} />
      )}
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-white" />}>
        <DesignsTab cardId={null} onlySaved={false} onlyQueued queueState="pending" byDate hideFinalize base="/kuyruk" />
      </Suspense>
    </>
  );
}
