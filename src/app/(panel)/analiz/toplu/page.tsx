import { loadBulk } from "./actions";
import { BulkView } from "./bulk-view";

export const dynamic = "force-dynamic";

export default async function BulkFixPage() {
  const r = await loadBulk();
  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Toplu düzelt</h1>
        <p className="text-sm text-muted">
          Kapak kontrolünde sorun çıkan ilanlar. Ne düzeltileceğini seç, panel önerileri hazırlasın; beğenmediğinin tikini kaldır,
          kalanları tek tuşla Etsy&apos;de uygula. <strong className="text-ink">Sen onaylamadan Etsy&apos;de hiçbir şey değişmez.</strong>
        </p>
      </header>
      {r.ok ? <BulkView initial={r.items} /> : <div className="rounded-xl bg-warn-bg px-4 py-3 text-sm font-semibold text-warn">{r.error}</div>}
    </>
  );
}
