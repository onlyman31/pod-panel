"use client";

import { useState } from "react";

/** Araştırma linki: tıklanınca siteyi açar ve aranacak kelimeyi panoya kopyalar (site kutuyu doldurmazsa yapıştırılır) */
export function RLink({ href, term, children }: { href: string; term: string; children: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={`"${term}" kopyalanır`}
      onClick={() => {
        navigator.clipboard?.writeText(term).then(
          () => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          },
          () => {},
        );
      }}
      className="relative text-accent hover:underline"
    >
      {children}
      {copied && (
        <span className="absolute -top-6 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded bg-ink px-1.5 py-0.5 text-[10px] font-semibold text-white">
          ✓ kopyalandı
        </span>
      )}
    </a>
  );
}
