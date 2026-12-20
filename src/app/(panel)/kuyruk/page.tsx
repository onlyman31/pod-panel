import { Suspense } from "react";
import { DesignsTab } from "../trendler/designs-tab";

export default function QueuePage() {
  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Kuyrukta bekleyen</h1>
        <p className="text-sm text-muted">
          Listelemek için seçtiğin tasarımlar. Mockupları ve SEO&apos;su hazır bir tasarımın kartında <strong className="text-ink">📥 Kuyruğa ekle</strong>&apos;ye
          bastığında buraya gelir; ✕ ile kuyruktan çıkarabilirsin.
        </p>
      </header>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-white" />}>
        <DesignsTab cardId={null} onlySaved={false} onlyQueued byDate hideFinalize base="/kuyruk" />
      </Suspense>
    </>
  );
}
