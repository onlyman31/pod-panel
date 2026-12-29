import { Suspense } from "react";
import { DesignsTab } from "../trendler/designs-tab";

export default function DraftsPage() {
  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Etsy taslakları</h1>
        <p className="text-sm text-muted">
          Kuyruktan Etsy&apos;ye taslak olarak gönderilen tasarımlar. Etsy&apos;de yayına aldığında, Mağaza analizinde <strong className="text-ink">⟳ Etsy&apos;den çek</strong> sonrası buradan kendiliğinden düşer.
        </p>
      </header>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-white" />}>
        <DesignsTab cardId={null} onlySaved={false} onlyQueued queueState="draft" byDate hideFinalize base="/taslaklar" />
      </Suspense>
    </>
  );
}
