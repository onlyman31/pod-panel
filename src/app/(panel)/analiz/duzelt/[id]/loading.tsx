/** Düzelt sayfası açılırken anında görünen iskelet (Etsy'den güncel ilan okunurken) */
export default function Loading() {
  return (
    <div className="flex flex-col gap-4">
      <div className="h-8 w-64 animate-pulse rounded-lg bg-[#eceef2]" />
      <div className="text-sm text-muted">İlan Etsy&apos;den okunuyor…</div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="h-[420px] animate-pulse rounded-2xl bg-white" />
        <div className="h-[420px] animate-pulse rounded-2xl bg-white" />
      </div>
    </div>
  );
}
