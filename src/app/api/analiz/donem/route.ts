import { NextResponse } from "next/server";
import { analysisProps, normPeriod } from "@/app/(panel)/analiz/compute";

export const dynamic = "force-dynamic";

/** Mağaza analizi: sadece döneme bağlı rakamlar (ilan listesi sayfada zaten var) — dönem düğmeleri anında geçsin diye */
export async function GET(req: Request) {
  const period = normPeriod(new URL(req.url).searchParams.get("donem"));
  try {
    const p = await analysisProps(period);
    return NextResponse.json({ period: p.period, base: p.base, baseDay: p.baseDay, stats: p.stats, all: p.all, statDay: p.statDay, totals: p.totals, soldCount: p.soldCount ?? null, lastLoaded: Date.now() });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Okunamadı" }, { status: 500 });
  }
}
