/** USPTO marka araması — USPTO'nun kendi arama sitesinin kullandığı açık servis (giriş gerektirmez) */
export type Mark = {
  serial: string;
  wordmark: string;
  alive: boolean;
  classes: string[]; // "025" gibi
  owner: string;
  filed: string | null;
  registered: string | null;
  goods: string;
  exact: boolean; // aranan ifadeyi aynen içeriyor mu
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

export async function searchMarks(term: string): Promise<{ total: number; marks: Mark[] }> {
  const q = term.trim().slice(0, 100);
  const body = {
    query: {
      bool: {
        must: [
          {
            bool: {
              should: [
                { match_phrase: { WM: { query: q, boost: 5 } } },
                { match: { WM: { query: q, boost: 2 } } },
                { match_phrase: { PM: { query: q, boost: 2 } } },
              ],
            },
          },
        ],
      },
    },
    size: 100,
    from: 0,
    track_total_hits: true,
    _source: ["alive", "wordmark", "internationalClass", "ownerName", "registrationDate", "filedDate", "goodsAndServices", "id"],
  };
  const r = await fetch("https://tmsearch.uspto.gov/prod-stage-v1-0-0/tmsearch", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/plain, */*", Origin: "https://tmsearch.uspto.gov", Referer: "https://tmsearch.uspto.gov/search/search-results" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`USPTO ${r.status}`);
  const j = (await r.json()) as {
    hits?: { totalValue?: number; hits?: { source?: Record<string, unknown> }[] };
  };
  const nq = norm(q);
  const marks: Mark[] = (j.hits?.hits ?? [])
    .map((h) => h.source ?? {})
    .filter((s) => typeof s.wordmark === "string" && s.wordmark)
    .map((s) => {
      const wm = String(s.wordmark);
      return {
        serial: String(s.id ?? ""),
        wordmark: wm,
        alive: s.alive === true,
        classes: ((s.internationalClass as string[] | undefined) ?? []).map((c) => c.replace(/^IC\s*/i, "")),
        owner: ((s.ownerName as string[] | undefined) ?? [])[0]?.replace(/\s*\(.*$/, "") ?? "",
        filed: (s.filedDate as string | null) ?? null,
        registered: (s.registrationDate as string | null) ?? null,
        goods: ((s.goodsAndServices as string[] | undefined) ?? []).join(" ").slice(0, 300),
        exact: (" " + norm(wm) + " ").includes(" " + nq + " "),
      };
    });
  return { total: j.hits?.totalValue ?? marks.length, marks };
}

/** Giyim sınıfı (IC 025) */
export const isClothing = (m: Mark) => m.classes.includes("025");
