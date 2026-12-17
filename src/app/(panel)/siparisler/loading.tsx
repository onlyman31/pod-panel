export default function Loading() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-live="polite">
      <h1 className="font-display text-[30px] font-bold">Siparişler</h1>
      <p className="text-sm text-muted">Siparişler Podbul&apos;dan yükleniyor…</p>
      <div className="flex flex-col gap-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-14 animate-pulse rounded-lg bg-white motion-reduce:animate-none" />
        ))}
      </div>
    </div>
  );
}
