export function ComingSoon({ title, subtitle, step }: { title: string; subtitle: string; step: number }) {
  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">{title}</h1>
        <p className="text-sm text-muted">{subtitle}</p>
      </header>
      <div className="rounded-xl border border-line bg-white p-8 text-center text-muted">
        Bu bölüm <strong className="text-ink">Adım {step}</strong>&apos;de eklenecek.
      </div>
    </>
  );
}
