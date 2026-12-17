"use client";

import { useMemo, useState } from "react";
import { CATEGORY_LABELS, researchLinks, type Topic } from "@/lib/trend-analysis";

const num = new Intl.NumberFormat("tr-TR");
const time = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short", timeZone: "Europe/Istanbul" });

type Sort = "heat" | "fit" | "new";
type RiskFilter = "all" | "safe" | "nored";

const chip = (on: boolean) =>
  "cursor-pointer rounded-full border px-3 py-1 text-sm font-semibold " +
  (on ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink");

function RiskBadge({ t }: { t: Topic }) {
  const cls =
    t.risk === "red" ? "bg-warn-bg text-warn" : t.risk === "orange" ? "bg-[#fff6d6] text-[#9a6700]" : "bg-ok-bg text-ok";
  const label = t.risk === "red" ? "Telifli" : t.risk === "orange" ? "Dikkat" : "Temiz";
  return (
    <span className={"whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold " + cls} title={t.riskReasons.join("\n")}>
      {label}
    </span>
  );
}

function FitBar({ v }: { v: number }) {
  const color = v >= 70 ? "bg-ok" : v >= 45 ? "bg-[#d4a017]" : "bg-warn";
  return (
    <div className="flex items-center gap-2" title={`Tişörte uygunluk: ${v}/100`}>
      <div className="h-2 w-16 overflow-hidden rounded-full bg-line">
        <div className={"h-full " + color} style={{ width: `${v}%` }} />
      </div>
      <span className="w-7 text-xs font-semibold tabular-nums">{v}</span>
    </div>
  );
}

export function TrendView({ topics }: { topics: Topic[] }) {
  const [cat, setCat] = useState<string>("all");
  const [risk, setRisk] = useState<RiskFilter>("nored");
  const [sort, setSort] = useState<Sort>("heat");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(50);

  const catCounts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const t of topics) m[t.category] = (m[t.category] ?? 0) + 1;
    return m;
  }, [topics]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = topics.filter(
      (t) =>
        (cat === "all" || t.category === cat) &&
        (risk === "all" || (risk === "safe" ? t.risk === "ok" : t.risk !== "red")) &&
        (!needle || t.label.toLowerCase().includes(needle) || t.headlines.some((h) => h.title.toLowerCase().includes(needle))),
    );
    if (sort === "fit") out.sort((a, b) => b.fit - a.fit || b.heat - a.heat);
    else if (sort === "new") out.sort((a, b) => (a.firstSeen < b.firstSeen ? 1 : -1));
    return out;
  }, [topics, cat, risk, sort, q]);

  if (topics.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-white p-8 text-center text-muted">
        Bu zaman aralığında henüz konu yok. Sağ üstten <strong className="text-ink">Şimdi tara</strong>&apos;ya bas, 30 saniye sonra
        sayfayı yenile.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={chip(cat === "all")} onClick={() => setCat("all")}>
          Tümü ({topics.length})
        </button>
        {Object.entries(catCounts)
          .sort((a, b) => b[1] - a[1])
          .map(([c, n]) => (
            <button key={c} type="button" className={chip(cat === c)} onClick={() => setCat(c)}>
              {CATEGORY_LABELS[c] ?? c} ({n})
            </button>
          ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setLimit(50);
          }}
          placeholder="Konu ya da başlıkta ara"
          className="h-10 w-64 rounded-lg border border-line-strong bg-white px-3 outline-none focus:border-accent"
        />
        <label className="flex items-center gap-2">
          Telif:
          <select value={risk} onChange={(e) => setRisk(e.target.value as RiskFilter)} className="h-10 rounded-lg border border-line-strong bg-white px-2">
            <option value="nored">Telifliler gizli</option>
            <option value="safe">Sadece temiz</option>
            <option value="all">Hepsi</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          Sırala:
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-10 rounded-lg border border-line-strong bg-white px-2">
            <option value="heat">En sıcak</option>
            <option value="fit">Tişörte en uygun</option>
            <option value="new">En yeni</option>
          </select>
        </label>
        <span className="text-muted">{list.length} konu</span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="border-b border-line bg-ground text-xs text-muted">
            <tr>
              <th className="px-4 py-2.5 font-semibold">#</th>
              <th className="px-4 py-2.5 font-semibold">Konu</th>
              <th className="px-4 py-2.5 font-semibold">Kategori</th>
              <th className="px-4 py-2.5 font-semibold" title="Kaç farklı yayıncı yazdı / toplam haber">Kaynak</th>
              <th className="px-4 py-2.5 font-semibold" title="Google'da yaklaşık günlük arama">Google arama</th>
              <th className="px-4 py-2.5 font-semibold">Sıcaklık</th>
              <th className="px-4 py-2.5 font-semibold">Uygunluk</th>
              <th className="px-4 py-2.5 font-semibold">Telif</th>
              <th className="px-4 py-2.5 font-semibold">Araştır</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, limit).map((t, i) => {
              const l = researchLinks(t.label);
              const isOpen = open === t.key;
              return (
                <FragmentRow key={t.key}>
                  <tr className="border-b border-line align-top last:border-0">
                    <td className="px-4 py-3 text-muted tabular-nums">{i + 1}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setOpen(isOpen ? null : t.key)}
                        className="cursor-pointer text-left font-semibold hover:text-accent"
                        aria-expanded={isOpen}
                      >
                        {isOpen ? "▾ " : "▸ "}
                        {t.label}
                      </button>
                      {t.headlines[0] && <div className="mt-0.5 line-clamp-1 max-w-[380px] text-xs text-muted">{t.headlines[0].title}</div>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{CATEGORY_LABELS[t.category] ?? t.category}</td>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums" title={t.sources.join(", ")}>
                      {t.sources.length} / {t.mentions}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums">{t.traffic ? num.format(t.traffic) + "+" : "—"}</td>
                    <td className="px-4 py-3 font-semibold tabular-nums">{t.heat}</td>
                    <td className="px-4 py-3">
                      <FitBar v={t.fit} />
                    </td>
                    <td className="px-4 py-3">
                      <RiskBadge t={t} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs font-semibold">
                      <a href={l.erank} target="_blank" rel="noreferrer" className="text-accent hover:underline">eRank</a>
                      {" · "}
                      <a href={l.etsy} target="_blank" rel="noreferrer" className="text-accent hover:underline">Etsy</a>
                      {" · "}
                      <a href={l.uspto} target="_blank" rel="noreferrer" className="text-accent hover:underline">USPTO</a>
                      {" · "}
                      <a href={l.gtrends} target="_blank" rel="noreferrer" className="text-accent hover:underline">Trends</a>
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="border-b border-line bg-ground">
                      <td />
                      <td colSpan={8} className="px-4 py-3">
                        <div className="flex flex-col gap-2 text-xs">
                          {t.riskReasons.length > 0 && (
                            <div>
                              <strong>Telif notu:</strong> {t.riskReasons.join(" · ")}
                            </div>
                          )}
                          {t.fitReasons.length > 0 && (
                            <div>
                              <strong>Puan notu:</strong> {t.fitReasons.join(" · ")}
                            </div>
                          )}
                          <div>
                            <strong>Yazan kaynaklar:</strong> {t.sources.join(", ")}
                          </div>
                          {t.headlines.length > 0 && (
                            <ul className="flex flex-col gap-1">
                              {t.headlines.map((h) => (
                                <li key={h.link}>
                                  <span className="text-muted">{time.format(new Date(h.at))} · {h.source}:</span>{" "}
                                  <a href={h.link} target="_blank" rel="noreferrer" className="hover:underline">
                                    {h.title}
                                  </a>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </FragmentRow>
              );
            })}
          </tbody>
        </table>
      </div>
      {list.length > limit && (
        <button type="button" onClick={() => setLimit(limit + 50)} className="h-10 w-fit cursor-pointer rounded-lg border border-line-strong bg-white px-4 text-sm font-semibold hover:border-ink">
          Daha fazla göster (+{Math.min(50, list.length - limit)})
        </button>
      )}
    </div>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
