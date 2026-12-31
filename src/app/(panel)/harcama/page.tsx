import { createClient } from "@/lib/supabase/server";
import { SourceSwitch, TextSwitch } from "./source-switch";

export const dynamic = "force-dynamic";

type Row = {
  id: number;
  created_at: string;
  kind: string;
  model: string | null;
  quality: string | null;
  ok: boolean;
  ref: string | null;
  purpose: string | null;
  cost_usd: number | string;
};

const ist = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(d);
const usd = (n: number) => "$" + n.toFixed(n < 1 ? 3 : 2);
const KIND: Record<string, string> = {
  gorsel: "Görsel üretim",
  duzenleme: "Görsel düzenleme",
  yazi: "Yazı (SEO, fikir, kontrol)",
};

function Card({ t, v, s }: { t: string; v: string; s: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-line bg-white p-4">
      <div className="text-xs font-semibold text-muted">{t}</div>
      <div className="font-display text-2xl font-bold">{v}</div>
      <div className="text-xs text-muted">{s}</div>
    </div>
  );
}

export default async function HarcamaPage() {
  const supabase = await createClient();
  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 7);
  const [{ data: pref }, { data: q }, { data: cl }] = await Promise.all([
    supabase.from("ai_prefs").select("image_source, text_source").maybeSingle(),
    supabase.from("gpt_jobs").select("status").in("status", ["bekliyor", "calisiyor", "hata"]).gte("created_at", weekAgo.toISOString()),
    supabase.from("claude_connections").select("owner_id").maybeSingle(),
  ]);
  const queue = {
    waiting: (q ?? []).filter((x) => x.status === "bekliyor").length,
    working: (q ?? []).filter((x) => x.status === "calisiyor").length,
    failed: (q ?? []).filter((x) => x.status === "hata").length,
  };
  const now = new Date();
  const today = ist(now);
  const monthStart = new Date(
    today.slice(0, 8) + "01T00:00:00+03:00",
  ).toISOString();
  const rows: Row[] = [];
  for (let a = 0; a < 20_000; a += 1000) {
    const { data } = await supabase
      .from("ai_usage")
      .select("id,created_at,kind,model,quality,ok,ref,purpose,cost_usd")
      .gte("created_at", monthStart)
      .order("created_at", { ascending: false })
      .range(a, a + 999);
    if (!data?.length) break;
    rows.push(...(data as Row[]));
    if (data.length < 1000) break;
  }
  const cost = (r: Row) => Number(r.cost_usd) || 0;
  const isImg = (r: Row) => r.kind !== "yazi";
  const todayRows = rows.filter((r) => ist(new Date(r.created_at)) === today);
  const sum = (xs: Row[]) => xs.reduce((s, r) => s + cost(r), 0);

  // gün gün
  const days = new Map<string, { img: number; cost: number }>();
  for (const r of rows) {
    const d = ist(new Date(r.created_at));
    const v = days.get(d) ?? { img: 0, cost: 0 };
    if (isImg(r) && r.ok) v.img++;
    v.cost += cost(r);
    days.set(d, v);
  }
  // türe göre
  const kinds = Object.keys(KIND).map((k) => {
    const xs = rows.filter((r) => r.kind === k);
    return { k, n: xs.length, cost: sum(xs) };
  });
  // tasarım başına deneme
  const perRef = new Map<
    string,
    {
      n: number;
      ok: number;
      cost: number;
      purpose: string | null;
      last: string;
    }
  >();
  for (const r of rows.filter((r) => isImg(r) && r.ref)) {
    const v = perRef.get(r.ref!) ?? {
      n: 0,
      ok: 0,
      cost: 0,
      purpose: r.purpose,
      last: r.created_at,
    };
    v.n++;
    if (r.ok) v.ok++;
    v.cost += cost(r);
    perRef.set(r.ref!, v);
  }
  const refs = [...perRef.entries()].slice(0, 60);

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">
          Yapay zekâ harcaması
        </h1>
        <p className="text-sm text-muted">
          Panelin OpenAI&apos;a yaptığı her istek burada sayılır (30 Aralık
          2026&apos;dan itibaren). Tutarlar OpenAI fiyatlarıyla hesaplanmış
          yaklaşık rakamlardır; kesin fatura ve kalan bakiye için
          platform.openai.com → Usage / Billing.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <SourceSwitch initial={(pref?.image_source as "api" | "chatgpt") ?? "api"} queue={queue} />
        <TextSwitch initial={pref?.text_source === "claude" ? "claude" : "openai"} claudeConnected={!!cl} />
      </div>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card
          t="Bugün"
          v={usd(sum(todayRows))}
          s={`${todayRows.filter((r) => isImg(r) && r.ok).length} görsel · ${todayRows.length} istek`}
        />
        <Card
          t="Bu ay"
          v={usd(sum(rows))}
          s={`${rows.filter((r) => isImg(r) && r.ok).length} görsel · ${rows.length} istek`}
        />
        <Card
          t="Görsel başına ortalama"
          v={(() => {
            const im = rows.filter((r) => isImg(r) && r.ok);
            return im.length ? usd(sum(rows.filter(isImg)) / im.length) : "—";
          })()}
          s="başarısız denemeler dahil"
        />
        <Card
          t="Yazı işleri (ay)"
          v={usd(sum(rows.filter((r) => !isImg(r))))}
          s={`${rows.filter((r) => !isImg(r)).length} istek`}
        />
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-line bg-white p-4">
          <h2 className="mb-3 text-sm font-bold">Gün gün (bu ay)</h2>
          {days.size === 0 ? (
            <p className="text-sm text-muted">
              Henüz kayıt yok. Bir sonraki üretimden itibaren dolacak.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="py-1 font-semibold">Gün</th>
                  <th className="py-1 text-right font-semibold">Görsel</th>
                  <th className="py-1 text-right font-semibold">Tutar</th>
                </tr>
              </thead>
              <tbody>
                {[...days.entries()].map(([d, v]) => (
                  <tr key={d} className="border-t border-line">
                    <td className="py-1.5">
                      {d.slice(8)}.{d.slice(5, 7)}
                    </td>
                    <td className="py-1.5 text-right">{v.img}</td>
                    <td className="py-1.5 text-right font-semibold">
                      {usd(v.cost)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="rounded-xl border border-line bg-white p-4">
          <h2 className="mb-3 text-sm font-bold">Türe göre (bu ay)</h2>
          <table className="w-full text-sm">
            <tbody>
              {kinds.map((x) => (
                <tr key={x.k} className="border-t border-line first:border-t-0">
                  <td className="py-1.5">{KIND[x.k]}</td>
                  <td className="py-1.5 text-right text-muted">{x.n} istek</td>
                  <td className="py-1.5 text-right font-semibold">
                    {usd(x.cost)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="mb-3 text-sm font-bold">
          Tasarım başına deneme (son 60)
        </h2>
        {refs.length === 0 ? (
          <p className="text-sm text-muted">Henüz kayıt yok.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="py-1 font-semibold">Zaman</th>
                <th className="py-1 font-semibold">İş</th>
                <th className="py-1 font-semibold">Tasarım / ilan</th>
                <th className="py-1 text-right font-semibold">Deneme</th>
                <th className="py-1 text-right font-semibold">Tutar</th>
              </tr>
            </thead>
            <tbody>
              {refs.map(([ref, v]) => (
                <tr key={ref} className="border-t border-line">
                  <td className="py-1.5 whitespace-nowrap text-muted">
                    {new Intl.DateTimeFormat("tr-TR", {
                      timeZone: "Europe/Istanbul",
                      day: "2-digit",
                      month: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    }).format(new Date(v.last))}
                  </td>
                  <td className="py-1.5">{v.purpose ?? "—"}</td>
                  <td className="py-1.5 font-mono text-xs">
                    {ref.startsWith("ilan") ? ref : ref.slice(0, 8)}
                  </td>
                  <td className="py-1.5 text-right">
                    {v.n}
                    {v.ok < v.n ? (
                      <span className="text-xs text-muted">
                        {" "}
                        ({v.n - v.ok} boş)
                      </span>
                    ) : null}
                  </td>
                  <td className="py-1.5 text-right font-semibold">
                    {usd(v.cost)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
