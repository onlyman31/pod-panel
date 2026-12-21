import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildTopics, type IpTerm, type TrendRow } from "@/lib/trend-analysis";
import { writeHotCards } from "@/lib/trend-cards";

/**
 * Saatlik taramadan sonra çalışır (oturum yok, gizli tarama anahtarıyla):
 * son 24 saatte patlayan olayları seçer ve OpenAI bağlı her şirket için "sıcak gündem" kartı yazar.
 */
export async function runHotCards(supabase: SupabaseClient, token: string) {
  const { data: rows, error } = await supabase.rpc("trends_recent_rows", { p_token: token, p_hours: 24 });
  if (error || !rows) return { owners: 0, cards: 0 };
  const topics = buildTopics(rows as TrendRow[], [], 24);
  const maxHeat = Math.max(1, ...topics.map((t) => t.heat));
  const dayAgo = Date.now() - 24 * 3600_000;
  // Patlayan = çok kaynak yazıyor ya da Google'da çok aranıyor, ve son 24 saatte ortaya çıktı
  const hot = topics
    .filter((t) => (t.sources.length >= 5 || (t.traffic ?? 0) >= 10000) && new Date(t.firstSeen).getTime() >= dayAgo)
    .slice(0, 10);
  if (hot.length === 0) return { owners: 0, cards: 0 };

  const { data: owners } = await supabase.rpc("trends_ai_owners", { p_token: token });
  const today = new Date().toISOString().slice(0, 10);
  let total = 0;
  for (const o of (owners ?? []) as { owner_id: string; api_key: string; terms: IpTerm[]; fresh_keys: string[] }[]) {
    const fresh = new Set(o.fresh_keys ?? []);
    const todo = hot.filter((t) => !fresh.has(t.key)).slice(0, 8);
    if (todo.length === 0) continue;
    try {
      const cards = await writeHotCards(todo, o.terms ?? [], today, o.api_key);
      const byKey = new Map(todo.map((t) => [t.key, t]));
      const payload = cards.map((c) => {
        const t = byKey.get(c.key)!;
        return {
          topic_key: c.key,
          title_en: c.title_en,
          title_tr: c.title_tr,
          summary_tr: c.summary_tr,
          category: c.category,
          sources: t.sources,
          headlines: t.headlines.slice(0, 6),
          trend_score: Math.min(99, Math.round(30 + (69 * t.heat) / maxHeat)),
          pod_score: c.pod_score,
          demand: c.demand,
          ip_risk: c.ip_risk,
          ip_note: c.ip_note,
          lifespan: c.lifespan,
          peak_date: /^\d{4}-\d{2}-\d{2}$/.test(c.peak_date) ? c.peak_date : "",
          concepts: c.concepts,
          traffic: t.traffic ?? "",
          first_seen: t.firstSeen,
          fast_tr: c.fast_tr,
          lasting_tr: c.lasting_tr,
        };
      });
      const { data: n } = await supabase.rpc("trends_save_hot", { p_token: token, p_owner: o.owner_id, p_cards: payload });
      total += (n as number) ?? 0;
    } catch {
      // Bir şirketin anahtarı çalışmazsa diğerlerine devam
    }
  }
  return { owners: owners?.length ?? 0, cards: total };
}

/** Günlük POD akışı: 6 saatte bir, OpenAI bağlı her şirket için baştan yazılır */
export async function runPodFeed(supabase: SupabaseClient, token: string) {
  const { data: owners } = await supabase.rpc("trends_ai_owners", { p_token: token });
  const list = (owners ?? []) as { owner_id: string; api_key: string; terms: IpTerm[] }[];
  if (list.length === 0) return 0;
  const due: typeof list = [];
  for (const o of list) {
    const { data } = await supabase.rpc("trends_feed_due", { p_token: token, p_owner: o.owner_id });
    if (data === true) due.push(o);
  }
  if (due.length === 0) return 0;
  const { data: rows } = await supabase.rpc("trends_recent_rows", { p_token: token, p_hours: 36 });
  const { gatherSignals, writePodFeed, feedRow } = await import("@/lib/pod-feed");
  const sig = await gatherSignals((rows ?? []) as TrendRow[]);
  const today = new Date().toISOString().slice(0, 10);
  let total = 0;
  for (const o of due) {
    try {
      const cards = await writePodFeed(sig, o.terms ?? [], today, o.api_key);
      if (!cards.length) continue;
      const { data: n } = await supabase.rpc("trends_save_feed", { p_token: token, p_owner: o.owner_id, p_cards: cards.map(feedRow) });
      total += (n as number) ?? 0;
    } catch {
      // bir şirketin anahtarı çalışmazsa diğerlerine devam
    }
  }
  return total;
}
