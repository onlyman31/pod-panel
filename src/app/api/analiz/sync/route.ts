import { NextResponse } from "next/server";
import { getAuth } from "@/lib/supabase/server";
import { finishSync, syncListingsPage } from "@/app/(panel)/analiz/actions";

export const maxDuration = 300;

/** Köprü eklentisi her gece buraya (panel oturumuyla) gelir: ilanlar Etsy API'sinden yeniden okunur,
 *  günlük görüntülenme/favori kaydı alınır. Sadece okur, Etsy'de hiçbir şey değişmez. */
export async function POST() {
  const user = await getAuth();
  if (!user) return NextResponse.json({ ok: false, error: "Panel oturumu yok" }, { status: 401 });
  const startedAt = new Date().toISOString();
  let got = 0;
  for (const state of ["active", "draft"] as const) {
    for (let off = 0; off < 20_000; off += 100) {
      const r = await syncListingsPage(state, off);
      if (!r.ok) return NextResponse.json({ ok: false, error: r.error, got }, { status: 502 });
      got += r.got;
      if (r.got < 100) break;
    }
  }
  await finishSync(startedAt);
  return NextResponse.json({ ok: true, got });
}
