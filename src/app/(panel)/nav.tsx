"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/magazalar", label: "Mağazalarım" },
  { href: "/siparisler", label: "Siparişler" },
  { href: "/eslemeler", label: "Eşleme rehberi" },
  { href: "/trendler", label: "Trend Raporu" },
  { href: "/studyo", label: "Tasarım Stüdyosu" },
  { href: "/tasarimlar", label: "Tasarımlar (Drive)" },
  { href: "/mockuplar", label: "Mockup şablonları" },
  { href: "/marka", label: "Marka kontrolü" },
  { href: "/ayarlar", label: "Ayarlar" },
];

export function Nav() {
  const path = usePathname();
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((it) => {
        const active = path === it.href || path.startsWith(it.href + "/");
        return (
          <li key={it.href}>
            <Link
              href={it.href}
              aria-current={active ? "page" : undefined}
              className={
                "flex min-h-11 items-center rounded-lg px-3 text-sm " +
                (active ? "bg-[#2a303b] font-semibold text-white" : "text-[#c9ced8] hover:bg-[#232833]")
              }
            >
              {it.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
