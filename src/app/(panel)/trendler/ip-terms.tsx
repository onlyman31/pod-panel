import { BUILTIN_RED, TEAM_NAMES } from "@/lib/trend-analysis";
import { deleteIpTerm } from "../actions";
import { IpTermForm } from "./ip-term-form";

export function IpTermsPanel({
  terms,
}: {
  terms: { id: string; term: string; level: "red" | "orange"; note: string }[];
  builtinCount: number;
}) {
  return (
    <div className="flex flex-wrap items-start gap-4">
      <section className="flex w-full max-w-md flex-col gap-3 rounded-xl border border-line bg-white p-5">
        <h2 className="font-display text-lg font-bold">+ Kelime ekle</h2>
        <p className="text-sm text-muted">
          Bir kelime ya da ifade ekle. <strong className="text-warn">Kırmızı</strong> olanı içeren trend &quot;Telifli&quot; olur;{" "}
          <strong className="text-[#9a6700]">turuncu</strong> &quot;Dikkat&quot; olarak işaretlenir.
        </p>
        <IpTermForm />
      </section>

      <section className="flex min-w-0 flex-[1_1_420px] flex-col gap-4 rounded-xl border border-line bg-white p-5">
        <div>
          <h2 className="font-display text-lg font-bold">Senin eklediklerin ({terms.length})</h2>
          {terms.length === 0 ? (
            <p className="mt-2 text-sm text-muted">Henüz eklemedin.</p>
          ) : (
            <ul className="mt-2 flex flex-col divide-y divide-line">
              {terms.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-2 text-sm">
                  <span
                    className={
                      "rounded-full px-2 py-0.5 text-xs font-semibold " +
                      (t.level === "red" ? "bg-warn-bg text-warn" : "bg-[#fff6d6] text-[#9a6700]")
                    }
                  >
                    {t.level === "red" ? "Kırmızı" : "Turuncu"}
                  </span>
                  <span className="font-semibold">{t.term}</span>
                  {t.note && <span className="text-xs text-muted">{t.note}</span>}
                  <form action={deleteIpTerm.bind(null, t.id)} className="ml-auto">
                    <button type="submit" className="cursor-pointer text-xs font-semibold text-warn hover:underline">
                      Sil
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </div>
        <details>
          <summary className="cursor-pointer text-sm font-semibold">
            Hazır liste: senin kuralların + markalar ({BUILTIN_RED.length}) ve spor takımları ({TEAM_NAMES.length})
          </summary>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            {BUILTIN_RED.map((t) => t.term).join(", ")}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            <strong>Takımlar (sadece spor konularında):</strong> {TEAM_NAMES.map((t) => t.term).join(", ")}
          </p>
        </details>
      </section>
    </div>
  );
}
