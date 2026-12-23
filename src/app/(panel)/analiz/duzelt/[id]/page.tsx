import Link from "next/link";
import { loadListingForEdit } from "../../edit-actions";
import { EditView } from "./edit-view";

export const dynamic = "force-dynamic";

export default async function EditListingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const lid = Number(id);
  const r = Number.isFinite(lid) && lid > 0 ? await loadListingForEdit(lid) : ({ ok: false, error: "Geçersiz ilan." } as const);
  if (!r.ok)
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-2xl border border-line bg-white px-6 py-14 text-center">
        <div className="text-3xl">⚠️</div>
        <h1 className="text-lg font-bold">İlan açılamadı</h1>
        <p className="text-sm text-muted">{r.error}</p>
        <Link href="/analiz" className="mt-2 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white">
          ← Mağaza analizine dön
        </Link>
      </div>
    );
  return <EditView initial={r.data} />;
}
