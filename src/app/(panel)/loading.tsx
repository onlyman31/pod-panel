/** HIZ: menüde tıklanınca yeni sayfa anında açılır (iskelet), veriler gelince dolar. */
export default function Loading() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-live="polite">
      <div className="h-9 w-64 animate-pulse rounded-lg bg-[#e7eaf0] motion-reduce:animate-none" />
      <div className="h-4 w-96 max-w-full animate-pulse rounded bg-[#eceff4] motion-reduce:animate-none" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-2xl bg-white shadow-[0_1px_3px_rgba(16,24,40,.05)] motion-reduce:animate-none" />
        ))}
      </div>
      <div className="flex flex-col gap-2 rounded-2xl bg-white p-3 shadow-[0_1px_3px_rgba(16,24,40,.05)]">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-11 animate-pulse rounded-lg bg-[#f3f5f9] motion-reduce:animate-none" />
        ))}
      </div>
    </div>
  );
}
