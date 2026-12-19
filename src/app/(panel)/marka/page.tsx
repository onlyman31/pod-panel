import { isClothing, searchMarks, type Mark } from "@/lib/uspto";

export const dynamic = "force-dynamic";

const d = (s: string | null) => (s ? new Date(s).toLocaleDateString("tr-TR", { year: "numeric", month: "short", day: "numeric" }) : "—");

/** Marka kontrolü: USPTO kayıtlarını panelin içinde arar (link kelimeyle dolu açılır) */
export default async function TrademarkPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const term = q.trim().slice(0, 100);
  let res: { total: number; marks: Mark[] } | null = null;
  let err = "";
  if (term) {
    try {
      res = await searchMarks(term);
    } catch {
      err = "USPTO şu an cevap vermedi. Biraz sonra tekrar dene.";
    }
  }
  const live = res?.marks.filter((m) => m.alive) ?? [];
  const liveClothing = live.filter(isClothing);
  const exactClothing = liveClothing.filter((m) => m.exact);
  // Önce canlı + giyim, sonra canlı, sonra ölü
  const rows = [...(res?.marks ?? [])].sort((a, b) => Number(b.alive && isClothing(b)) - Number(a.alive && isClothing(a)) || Number(b.alive) - Number(a.alive) || Number(b.exact) - Number(a.exact));

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[26px] font-bold">Marka kontrolü (USPTO)</h1>
        <p className="text-sm text-muted">
          ABD marka kayıtlarını arar. Tişört için önemli olan <strong>canlı</strong> ve <strong>IC 025 (giyim)</strong> sınıfındaki markalardır; bunlar
          kırmızı gösterilir. Kesin hukuki görüş değildir, şüphede tasarımı kullanma.
        </p>
      </header>
      <form className="flex gap-2" action="/marka">
        <input
          name="q"
          defaultValue={term}
          placeholder="Kelime ya da ifade (ör. love letter)"
          className="h-11 w-full max-w-xl rounded-lg border border-line-strong bg-white px-3 text-sm"
        />
        <button className="h-11 cursor-pointer rounded-lg bg-ink px-5 text-sm font-semibold text-white">Ara</button>
      </form>

      {err && <p className="text-sm font-semibold text-warn">{err}</p>}

      {res && (
        <>
          <div
            className={
              "rounded-xl border p-4 text-sm " +
              (exactClothing.length ? "border-[#f2b8b5] bg-[#fdecea]" : liveClothing.length ? "border-[#f5d48a] bg-[#fff6e0]" : "border-[#9fd9b4] bg-ok-bg")
            }
          >
            {exactClothing.length ? (
              <p className="font-semibold">
                ⛔ &quot;{term}&quot; ifadesi giyimde (IC 025) canlı marka olarak kayıtlı/başvurulu ({exactClothing.length}). Bu ifadeyi tişörtte kullanma.
              </p>
            ) : liveClothing.length ? (
              <p className="font-semibold">
                ⚠ Giyimde benzer {liveClothing.length} canlı marka var; aynı ifade değil ama listeye bak, çok benziyorsa kullanma.
              </p>
            ) : (
              <p className="font-semibold">✅ Giyimde (IC 025) bu ifadeyle canlı marka bulunmadı.</p>
            )}
            <p className="mt-1 text-xs text-muted">
              Toplam {res.total.toLocaleString("tr-TR")} kayıt eşleşti; en alakalı {res.marks.length} tanesine bakıldı · canlı {live.length} · canlı + giyim {liveClothing.length}
            </p>
          </div>

          <div className="overflow-x-auto rounded-xl border border-line bg-white">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-[#f7f8fa] text-left text-xs text-muted">
                <tr>
                  <th className="px-3 py-2">Durum</th>
                  <th className="px-3 py-2">Marka</th>
                  <th className="px-3 py-2">Sınıflar</th>
                  <th className="px-3 py-2">Sahibi</th>
                  <th className="px-3 py-2">Başvuru / tescil</th>
                  <th className="px-3 py-2">Kayıt</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 60).map((m) => {
                  const danger = m.alive && isClothing(m);
                  return (
                    <tr key={m.serial} className={"border-b border-line align-top last:border-0 " + (danger ? "bg-[#fdecea]" : m.alive ? "" : "text-muted")}>
                      <td className="whitespace-nowrap px-3 py-2 text-xs font-semibold">{m.alive ? (danger ? "⛔ Canlı · giyim" : "Canlı") : "Ölü"}</td>
                      <td className="px-3 py-2 font-semibold">
                        {m.wordmark}
                        <div className="max-w-[420px] text-xs font-normal text-muted">{m.goods}</div>
                      </td>
                      <td className="px-3 py-2 text-xs">
                        {m.classes.map((c) => (
                          <span key={c} className={"mr-1 inline-block rounded px-1.5 py-0.5 " + (c === "025" ? "bg-[#f2b8b5] font-bold" : "bg-[#eef0f3]")}>
                            {c}
                          </span>
                        ))}
                      </td>
                      <td className="px-3 py-2 text-xs">{m.owner}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs">
                        {d(m.filed)} / {d(m.registered)}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        <a className="text-accent hover:underline" target="_blank" rel="noreferrer" href={`https://tsdr.uspto.gov/#caseNumber=${m.serial}&caseType=SERIAL_NO&searchType=statusSearch`}>
                          USPTO&apos;da aç
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
