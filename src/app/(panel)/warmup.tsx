"use client";

import { useEffect } from "react";
import { loadTemplates } from "@/lib/templates-client";

/** HIZ: panel açıkken mockup şablonlarını ve önizleme servisini hazır tutar (ilk tıklamada 10 sn "uyanma" beklemesi olmaz) */
export function Warmup() {
  useEffect(() => {
    const run = () => {
      if (document.visibilityState !== "visible") return;
      void loadTemplates("tshirt", true);
      void fetch("/api/mockups/preview", { method: "GET" }).catch(() => null);
    };
    const t0 = setTimeout(run, 1500);
    const iv = setInterval(run, 4 * 60_000);
    return () => {
      clearTimeout(t0);
      clearInterval(iv);
    };
  }, []);
  return null;
}
