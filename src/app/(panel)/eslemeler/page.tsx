import { createClient } from "@/lib/supabase/server";
import { cleanStoreName, getRecentOrders } from "@/lib/podbul";
import { deleteAlias } from "../actions";
import { AliasForm } from "./alias-form";
import { RowDesign } from "./row-design";

export default async function AliasesPage({ searchParams }: PageProps<"/eslemeler">) {
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: rules }, { data: conn }] = await Promise.all([
    supabase.from("mapping_aliases").select("id, store, keywords, alias, note, design_file_id, design_name").order("created_at", { ascending: false }),
    supabase.from("podbul_connections").select("owner_id").maybeSingle(),
  ]);

  // Mağaza listesini Podbul siparişlerinden çıkar (hafızadaki listeyi kullanır)
  let stores: string[] = [];
  if (conn) {
    try {
      const r = await getRecentOrders();
      stores = [...new Set(r.items.map((o) => cleanStoreName(o.storeName)))].filter((s) => s !== "—").sort();
    } catch {
      stores = [];
    }
  }

  const list = rules ?? [];

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Eşleme rehberi</h1>
        <p className="max-w-3xl text-sm leading-relaxed text-muted">
          Podbul&apos;da kayıtlı eşlemelerini (alias) buraya kural olarak yaz. Eşleme bekleyen bir sipariş geldiğinde panel,
          siparişin ürün ve seçenek metninde anahtar kelimelerin <strong className="text-ink">hepsi</strong> geçiyorsa
          &quot;Podbul&apos;da şu eşlemeyi seç&quot; diye gösterir. Örnek: anahtar kelimeler{" "}
          <span className="font-mono text-ink">blue jean, small</span> → eşleme adı{" "}
          <span className="font-mono text-ink">Blue Jean Tshirt S</span>.
        </p>
      </header>

      <div className="flex flex-wrap items-start gap-4">
        <section className="flex w-full max-w-md flex-col gap-3 rounded-xl border border-line bg-white p-5">
          <h2 className="font-display text-lg font-bold">+ Kural ekle</h2>
          <AliasForm
            stores={stores}
            defaultStore={typeof sp.magaza === "string" ? sp.magaza : ""}
            defaultKeywords={typeof sp.anahtar === "string" ? sp.anahtar : ""}
          />
        </section>

        <section className="flex min-w-0 flex-[1_1_480px] flex-col gap-3 rounded-xl border border-line bg-white p-5">
          <h2 className="font-display text-lg font-bold">Kurallar ({list.length})</h2>
          {list.length === 0 ? (
            <p className="text-sm text-muted">Henüz kural yok. Soldan ilk kuralını ekle.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-line text-xs text-muted">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">Mağaza</th>
                    <th className="py-2 pr-3 font-semibold">Anahtar kelimeler</th>
                    <th className="py-2 pr-3 font-semibold">Podbul eşlemesi</th>
                    <th className="py-2 pr-3 font-semibold">Tasarım</th>
                    <th className="py-2 font-semibold">
                      <span className="sr-only">Sil</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.id} className="border-b border-line align-top last:border-0">
                      <td className="py-2.5 pr-3">{r.store || <span className="text-muted">Tümü</span>}</td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{r.keywords}</td>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold">{r.alias}</div>
                        {r.note && <div className="text-xs text-muted">{r.note}</div>}
                      </td>
                      <td className="py-2.5 pr-3">
                        <RowDesign ruleId={r.id} fileId={r.design_file_id ?? ""} name={r.design_name ?? ""} />
                      </td>
                      <td className="py-2.5 text-right">
                        <form action={deleteAlias.bind(null, r.id)}>
                          <button
                            type="submit"
                            className="h-9 cursor-pointer rounded-lg border border-line-strong px-3 text-xs font-semibold text-warn hover:border-warn"
                          >
                            Sil
                          </button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
