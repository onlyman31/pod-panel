import { createClient } from "@/lib/supabase/server";

/** "Çalışıyor görünmek yetmez": arka plan işlerinin en son ne zaman veri ürettiğine bakar,
 *  uzun süre sessiz kalan varsa panelin üstünde küçük bir uyarı gösterir (her şey yolundaysa hiçbir şey göstermez). */
const RADAR_H = 8; // okuyucu 2 saatte bir bakar; 8 saat yeni veri yoksa uyar
const SEED_H = 12; // eRank kuyruğunda bekleyen varken 12 saat ilerleme yoksa uyar

const hoursSince = (t: string | null | undefined) => (t ? (Date.now() - new Date(t).getTime()) / 3_600_000 : null);
const fmt = (h: number) => (h >= 48 ? `${Math.round(h / 24)} gündür` : `${Math.round(h)} saattir`);

async function staleWarnings(): Promise<string[]> {
  try {
    const supabase = await createClient();
    const [radar, seed, pending] = await Promise.all([
      supabase.from("trend_radar").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("keyword_seeds").select("done_at").not("done_at", "is", null).order("done_at", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("keyword_seeds").select("seed", { count: "exact", head: true }).eq("status", "pending"),
    ]);
    const warns: string[] = [];
    const rh = hoursSince(radar.data?.created_at as string | undefined);
    if (rh != null && rh > RADAR_H) warns.push(`Pod Trend Radar okuyucu ${fmt(rh)} yeni veri göndermedi. Bilgisayarda okuyucu açık mı?`);
    const sh = hoursSince(seed.data?.done_at as string | undefined);
    const waiting = pending.count ?? 0;
    if (waiting > 0 && sh != null && sh > SEED_H) warns.push(`eRank kuyruğu ${fmt(sh)} ilerlemiyor (${waiting.toLocaleString("tr-TR")} kelime bekliyor). eRank köprüsü açık mı?`);
    return warns;
  } catch {
    return [];
  }
}

export async function HealthStrip() {
  const warns = await staleWarnings();
  if (!warns.length) return null;
  return (
    <div role="status" className="flex flex-col gap-1 rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">
      {warns.map((w) => (
        <span key={w}>⚠ {w}</span>
      ))}
    </div>
  );
}
