import { createClient } from "@/lib/supabase/server";
import { isBlocked } from "@/lib/seo";
import { loadIpTerms } from "@/lib/trend-data";

type R = {
  kind: string;
  verdict: string | null;
  etsy_signal: string | null;
  pod_fit: string | null;
  interest: string | null;
  idea: string | null;
  msg_id: number;
  posted_at: string | null;
  title: string;
  url: string;
  favorites: number | null;
  price: string | null;
  fav_per_hour: number | null;
  reviews_7d: number | null;
  reviews_24h: number | null;
  first_listed: string | null;
};
const OTHER =
  /\b(hoodies?|sweatshirts?|sweaters?|crewnecks?|mugs?|tumblers?|posters?|stickers?|ornaments?|blankets?|pillows?|totes?|hats?|socks|onesies?|necklaces?|earrings?|rings?|bracelets?|prints?|canvas)\b/i;
const time = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Istanbul",
});

// Pod Trend Radar (Podbul'un Telegram kanalı) → son 7 günün yükselen ürünleri, bizim telif ve ürün kurallarımızdan geçerek
const sinceDays = (d: number) =>
  new Date(Date.now() - d * 86400_000).toISOString();

export async function RadarBox() {
  const supabase = await createClient();
  const since = sinceDays(7);
  const { data, error } = await supabase
    .from("trend_radar")
    .select(
      "kind, verdict, etsy_signal, pod_fit, interest, idea, msg_id, posted_at, title, url, favorites, price, fav_per_hour, reviews_7d, reviews_24h, first_listed",
    )
    .gte("posted_at", since)
    .order("posted_at", { ascending: false })
    .limit(500);
  if (error || !data?.length) return null;
  const custom = await loadIpTerms(supabase);
  // aynı ilan birden çok mesajda geçer: en son ölçümü al
  const byKey = new Map<string, R>();
  const topicMap = new Map<string, R>();
  for (const r of (data as R[]).filter((x) => x.kind === "konu"))
    if (!topicMap.has(r.title.toLowerCase()))
      topicMap.set(r.title.toLowerCase(), r);
  const RANK: Record<string, number> = {
    "KÜÇÜK TEST YAP": 0,
    TASARLA: 0,
    İZLE: 1,
    GEÇ: 3,
  };
  const topics = [...topicMap.values()]
    .map((r) => ({ ...r, risk: isBlocked(r.title, custom) }))
    .sort(
      (a, b) =>
        Number(a.risk) - Number(b.risk) ||
        (RANK[(a.verdict ?? "").toUpperCase()] ?? 2) -
          (RANK[(b.verdict ?? "").toUpperCase()] ?? 2),
    );
  for (const r of (data as R[]).filter((x) => x.kind !== "konu")) {
    const k = r.url || r.title.toLowerCase();
    if (!byKey.has(k)) byKey.set(k, r);
  }
  const rows = [...byKey.values()]
    .map((r) => ({
      ...r,
      risk: isBlocked(r.title, custom),
      notTee: OTHER.test(r.title),
    }))
    .sort(
      (a, b) =>
        Number(a.risk || a.notTee) - Number(b.risk || b.notTee) ||
        (b.fav_per_hour ?? 0) - (a.fav_per_hour ?? 0),
    );
  const last = (data as R[])[0]?.posted_at;
  return (
    <details className="group overflow-hidden rounded-xl border border-line bg-white">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 group-open:border-b group-open:border-line [&::-webkit-details-marker]:hidden">
        <div>
          <div className="flex items-center gap-2 text-sm font-bold">
            <span
              className="text-muted transition-transform group-open:rotate-90"
              aria-hidden
            >
              ›
            </span>
            📡 Pod Trend Radar{" "}
            <span className="font-normal text-muted">
              · {rows.filter((r) => !r.risk && !r.notTee).length} uygun ürün,{" "}
              {topics.length} konu — açmak için tıkla
            </span>
          </div>
          <div className="text-xs text-muted">
            Kaynak: Podbul ekibinin Telegram kanalı · son 7 gün · yükselen
            ürünler favori artış hızına göre, konular radar kararına göre ·
            telif riski, tişört dışı ve “GEÇ” olanlar en altta
          </div>
        </div>
        {last && (
          <div className="text-xs text-muted">
            son mesaj: {time.format(new Date(last))}
          </div>
        )}
      </summary>
      {rows.length > 0 && (
        <table className="w-full text-sm">
          <thead className="bg-[#f6f7fb] text-left text-xs text-muted">
            <tr>
              <th className="px-3 py-2">Ürün</th>
              <th className="px-3 py-2 text-right">Favori</th>
              <th className="px-3 py-2 text-right">Hız</th>
              <th className="px-3 py-2 text-right">Yorum (7g / 24s)</th>
              <th className="px-3 py-2">Durum</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 25).map((r) => (
              <tr
                key={r.url || r.title}
                className={
                  "border-t border-line " +
                  (r.risk || r.notTee ? "opacity-60" : "")
                }
              >
                <td className="max-w-[520px] px-3 py-2">
                  {r.url ? (
                    <a
                      href={r.url}
                      target="_blank"
                      rel="noreferrer"
                      className="line-clamp-2 font-medium hover:underline"
                    >
                      {r.title}
                    </a>
                  ) : (
                    <span className="line-clamp-2 font-medium">{r.title}</span>
                  )}
                  <div className="text-[11px] text-muted">
                    {[
                      r.price,
                      r.first_listed ? `ilk yayın ${r.first_listed}` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap">
                  {r.favorites?.toLocaleString("tr-TR") ?? "—"}
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap font-semibold">
                  {r.fav_per_hour != null
                    ? `+${r.fav_per_hour.toLocaleString("tr-TR")}/saat`
                    : "—"}
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap">
                  {r.reviews_7d ?? "—"} / {r.reviews_24h ?? "—"}
                </td>
                <td className="px-3 py-2 whitespace-nowrap text-xs">
                  {r.risk ? (
                    <span className="rounded-full bg-[#fdecec] px-2 py-0.5 font-semibold text-[#a12a2a]">
                      telif riski
                    </span>
                  ) : r.notTee ? (
                    <span className="rounded-full bg-[#eef1f6] px-2 py-0.5 font-semibold text-muted">
                      tişört değil
                    </span>
                  ) : (
                    <span className="rounded-full bg-[#e7f6ec] px-2 py-0.5 font-semibold text-[#1d7a3c]">
                      uygun
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {topics.length > 0 && (
        <>
          <div className="border-t border-line px-4 pb-1 pt-3 text-sm font-bold">
            💡 Konular (POD trend fırsatları)
          </div>
          <div className="divide-y divide-line">
            {topics.slice(0, 20).map((t) => {
              const v = (t.verdict ?? "").toUpperCase();
              const bad = t.risk || v === "GEÇ";
              return (
                <div
                  key={t.title}
                  className={"px-4 py-2.5 text-sm " + (bad ? "opacity-60" : "")}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{t.title}</span>
                    {t.risk ? (
                      <span className="rounded-full bg-[#fdecec] px-2 py-0.5 text-xs font-semibold text-[#a12a2a]">
                        telif riski
                      </span>
                    ) : (
                      <span
                        className={
                          "rounded-full px-2 py-0.5 text-xs font-semibold " +
                          (v === "GEÇ"
                            ? "bg-[#eef1f6] text-muted"
                            : v === "İZLE"
                              ? "bg-[#fff4e0] text-[#8a5a00]"
                              : "bg-[#e7f6ec] text-[#1d7a3c]")
                        }
                      >
                        {t.verdict ?? "—"}
                      </span>
                    )}
                    <span className="text-xs text-muted">
                      {[
                        t.etsy_signal && `Etsy: ${t.etsy_signal}`,
                        t.pod_fit && `POD uyumu: ${t.pod_fit}`,
                        t.interest && `ilgi: ${t.interest}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                  {t.idea && (
                    <div className="mt-0.5 line-clamp-2 text-xs text-muted">
                      {t.idea}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </details>
  );
}
