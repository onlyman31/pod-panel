import { upcomingEvents } from "@/lib/us-calendar";

const fmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const short = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" });

const STATUS = {
  devam: { label: "Şu an sürüyor", cls: "bg-ink text-white" },
  geç: { label: "Geç kalındı — hazır tasarımları öne çıkar", cls: "bg-warn-bg text-warn" },
  şimdi: { label: "Tasarım zamanı: şimdi", cls: "bg-ok-bg text-ok" },
  yakında: { label: "Yakında başla", cls: "bg-[#fff6d6] text-[#9a6700]" },
  erken: { label: "Erken", cls: "bg-ground text-muted" },
} as const;

export function CalendarTab() {
  const events = upcomingEvents(new Date(), 150);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        Önümüzdeki 5 aydaki ABD özel günleri. Etsy&apos;de ürünün aramalarda yükselmesi zaman aldığı için tasarıma her
        günün &quot;başlama tarihinde&quot; başlamak gerekir.
      </p>
      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead className="border-b border-line bg-ground text-xs text-muted">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Özel gün</th>
              <th className="px-4 py-2.5 font-semibold">Tarih</th>
              <th className="px-4 py-2.5 font-semibold">Kalan</th>
              <th className="px-4 py-2.5 font-semibold">Tasarıma başla</th>
              <th className="px-4 py-2.5 font-semibold">Durum</th>
              <th className="px-4 py-2.5 font-semibold">Fikirler</th>
              <th className="px-4 py-2.5 font-semibold">Araştır</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => {
              const st = STATUS[e.status];
              const q = encodeURIComponent(e.name.replace(/ season| \/.*$/i, "") + " shirt");
              return (
                <tr key={e.name + e.date.toISOString()} className="border-b border-line align-top last:border-0">
                  <td className="px-4 py-3">
                    <div className="font-semibold">{e.tr}</div>
                    <div className="text-xs text-muted">
                      {e.name} · {e.size}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {fmt.format(e.date)}
                    {e.endDate && <span className="text-muted"> – {short.format(e.endDate)}</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">{e.daysLeft > 0 ? `${e.daysLeft} gün` : "—"}</td>
                  <td className="whitespace-nowrap px-4 py-3">{short.format(e.designBy)}</td>
                  <td className="px-4 py-3">
                    <span className={"whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold " + st.cls}>{st.label}</span>
                  </td>
                  <td className="max-w-[320px] px-4 py-3 text-xs leading-relaxed">{e.ideas}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold">
                    <a href={`https://members.erank.com/keyword-tool?keywords=${q}&country=USA&source=etsy`} target="_blank" rel="noreferrer" className="text-accent hover:underline">eRank</a>
                    {" · "}
                    <a href={`https://www.etsy.com/search?q=${q}`} target="_blank" rel="noreferrer" className="text-accent hover:underline">Etsy</a>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
