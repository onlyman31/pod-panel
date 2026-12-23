"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";

const groups: { title: string | null; items: { href: string; label: string }[] }[] = [
  {
    title: "Üret",
    items: [
      { href: "/trendler", label: "📈 Trend Raporu" },
      { href: "/studyo", label: "🎨 Tasarım Stüdyosu" },
    ],
  },
  {
    title: "Sat",
    items: [
      { href: "/kuyruk", label: "📥 Kuyrukta bekleyen" },
      { href: "/siparisler", label: "📦 Siparişler" },
      { href: "/magazalar", label: "🏪 Mağazalarım" },
      { href: "/analiz", label: "📊 Mağaza analizi" },
    ],
  },
  {
    title: "Araçlar",
    items: [
      { href: "/marka", label: "Marka kontrolü" },
      { href: "/mockuplar", label: "Mockup şablonları" },
      { href: "/eslemeler", label: "Eşleme rehberi" },
      { href: "/tasarimlar", label: "Drive klasörleri" },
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
  return (
    <div className="flex flex-col gap-4">
      {groups.map((g) => (
        <div key={g.title ?? "x"} className="flex flex-col gap-1">
          {g.title && <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-[#7d8593]">{g.title}</div>}
          <ul className="flex flex-col gap-0.5">
            {g.items.map((it) => {
              const active = path === it.href || path.startsWith(it.href + "/");
              return (
                <li key={it.href}>
                  <Link
                    href={it.href}
                    aria-current={active ? "page" : undefined}
                    className={"flex min-h-10 items-center rounded-lg px-3 text-sm " + (active ? "bg-[#2a303b] font-semibold text-white" : "text-[#c9ced8] hover:bg-[#232833]")}
                  >
                    {it.label}
                    <Pending />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
