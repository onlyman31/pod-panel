"use client";

import { useState } from "react";

/** Kenar menüsündeki koyu / açık mod düğmesi (bu tarayıcıda hatırlanır) */
export function ThemeToggle() {
  const [dark, setDark] = useState(() => typeof document !== "undefined" && document.documentElement.classList.contains("dark"));
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("podTema", next ? "koyu" : "acik");
    } catch {}
  };
  return (
    <button type="button" onClick={toggle} className="mb-2 flex min-h-11 w-full cursor-pointer items-center justify-between rounded-lg border border-[#343b48] px-3 text-left text-sm hover:bg-[#232833]">
      <span suppressHydrationWarning>{dark ? "☀️ Açık mod" : "🌙 Koyu mod"}</span>
      <span suppressHydrationWarning className={"relative h-5 w-9 rounded-full transition " + (dark ? "bg-accent" : "bg-[#343b48]")}>
        <span suppressHydrationWarning className={"absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all " + (dark ? "left-[18px]" : "left-0.5")} />
      </span>
    </button>
  );
}
