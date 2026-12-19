/** Menüde tıklanınca anında görünen bekleme ekranı (sayfa verisi gelene kadar) */
export default function Loading() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-live="polite">
      <div className="h-9 w-64 animate-pulse rounded-lg bg-white motion-reduce:animate-none" />
      <div className="h-4 w-96 max-w-full animate-pulse rounded bg-white motion-reduce:animate-none" />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-32 animate-pulse rounded-xl bg-white motion-reduce:animate-none" />
        ))}
      </div>
    </div>
  );
}
