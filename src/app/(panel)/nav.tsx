"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

const groups: { title: string | null; items: { href: string; label: string; tip?: string }[] }[] = [
  {
    title: "Üret",
    items: [
      { href: "/trendler", label: "📈 Trend Raporu" },
      { href: "/studyo", label: "🎨 Tasarım Stüdyosu" },
      { href: "/studyo/otomatik", label: "🤖 Otomatik tasarım" },
    ],
  },
  {
    title: "Sat",
    items: [
      { href: "/kuyruk", label: "📥 Kuyrukta bekleyen" },
      { href: "/taslaklar", label: "📝 Etsy taslakları" },
      { href: "/siparisler", label: "📦 Siparişler" },
      { href: "/magazalar", label: "🏪 Mağazalarım" },
      { href: "/analiz", label: "📊 Mağaza analizi" },
      { href: "/finans", label: "💵 Finans" },
    ],
  },
  {
    title: "Veri yükleme",
    items: [
      { href: "/veri?tur=istatistik", label: "📊 İstatistik yükle", tip: "Her gün · Etsy → Stats, tarih \"Yesterday\": üstteki özet + ziyareti olan ilan sayfaları. Ziyaret, favori, sepet buradan gelir." },
      { href: "/veri?tur=reklam", label: "📣 Reklam yükle", tip: "Haftada bir · Etsy Ads, Last 30 days, Spend'e göre sırala: ilk iki sayfa. Hangi ilan reklamda para yakıyor." },
      { href: "/veri?tur=kelime", label: "🔑 Reklam kelimeleri", tip: "Haftada bir · Etsy Ads'te para harcayıp satmayan ilanın kelime tablosu. Kapatılacak kelimeleri bulur." },
      { href: "/veri?tur=arama", label: "🔍 Arama terimleri", tip: "Haftada bir · Etsy → Stats → Etsy search terms (Last 7 days). Kelime havuzunu gerçek aramalarla doldurur." },
    ],
  },
  {
    title: "Araçlar",
    items: [
      { href: "/marka", label: "Marka kontrolü" },
      { href: "/mockuplar", label: "Mockup şablonları" },
      { href: "/eslemeler", label: "Eşleme rehberi" },
      { href: "/tasarimlar", label: "Drive klasörleri" },
      { href: "/harcama", label: "💸 Yapay zekâ harcaması" },
    ],
  },
  { title: null, items: [{ href: "/ayarlar", label: "⚙ Ayarlar" }] },
];

/** Tıklanan menü öğesinde küçük "yükleniyor" işareti (sayfa boş ekrana dönmeden eski sayfa yerinde kalır) */
function Pending() {
  const { pending } = useLinkStatus();
  return pending ? <span aria-hidden className="ml-auto h-3 w-3 animate-spin rounded-full border-2 border-[#c9ced8] border-t-transparent" /> : null;
}

export function Nav() {
  const path = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  return (
    <div className="flex flex-col gap-4">
      {groups.map((g) => (
        <div key={g.title ?? "x"} className="flex flex-col gap-1">
          {g.title && <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-[#7d8593]">{g.title}</div>}
          <ul className="flex flex-col gap-0.5">
            {g.items.map((it) => {
              const [hp, hq] = it.href.split("?");
              // daha özel bir menü öğesi (ör. /studyo/otomatik) eşleşiyorsa üstteki (/studyo) seçili görünmez
              const deeper = g.items.some((o) => o.href !== it.href && o.href.startsWith(it.href + "/") && (path === o.href || path.startsWith(o.href + "/")));
              const active = hq ? path === hp && (search.get("tur") ?? "istatistik") === new URLSearchParams(hq).get("tur") : !deeper && (path === it.href || path.startsWith(it.href + "/"));
              return (
                <li key={it.href} className="group relative">
                  <Link
                    href={it.href}
                    aria-current={active ? "page" : undefined}
                    // HIZ: fare menüye gelince sayfa arkadan hazırlanır; tıklayınca anında açılır
                    onMouseEnter={() => router.prefetch(it.href)}
                    onFocus={() => router.prefetch(it.href)}
                    className={"flex min-h-10 items-center rounded-lg px-3 text-sm " + (active ? "bg-[#2a303b] font-semibold text-white" : "text-[#c9ced8] hover:bg-[#232833]")}
                  >
                    {it.label}
                    <Pending />
                  </Link>
                  {it.tip && (
                    <span role="tooltip" className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden w-72 -translate-y-1/2 rounded-xl bg-[#1f2430] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-white shadow-xl group-hover:block">
                      {it.tip}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
