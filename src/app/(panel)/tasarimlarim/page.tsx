import { Suspense } from "react";
import { DesignsTab } from "../trendler/designs-tab";

export default async function MyDesignsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const all = sp.saklanan === "0";
  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Tasarımlarım</h1>
        <p className="text-sm text-muted">
          Trendlerden ve stüdyodan çıkan tüm tasarımlar. ♡ Sakla dediğin tasarım kendiliğinden temizlenir, mockupları yapılır ve SEO&apos;su yazılır;
          kartta <strong className="text-ink">✅ Listelemeye hazır</strong> yazınca Etsy&apos;ye koyabilirsin.
        </p>
      </header>
      <Suspense key={String(all)} fallback={<div className="h-40 animate-pulse rounded-xl bg-white" />}>
        <DesignsTab cardId={null} onlySaved={!all} byDate base="/tasarimlarim?saklanan=0" savedHref="/tasarimlarim" />
      </Suspense>
    </>
  );
}
