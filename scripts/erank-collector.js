// eRank günlük toplayıcı — members.erank.com/keyword-tool sayfasında, Ercan'ın eRank oturumuyla çalışır.
// Her çağrı: bekleyen aramalardan BİRİNİ eRank'te arar (ilgili kelimeler, en fazla 3 sayfa = 300 kelime)
// ve panelin kelime bankasına yazar. Görev bunu aralıklarla tekrar tekrar çağırır (insan hızı).
// Kullanım: window.__PODPANEL_TOKEN = "<48 haneli anahtar>"; sonra bu dosyanın içeriğini çalıştır.
(async () => {
  const PANEL = "https://pod-panel.vercel.app/api/keywords/erank";
  const token = window.__PODPANEL_TOKEN;
  const post = (b) => fetch(PANEL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, ...b }) }).then((r) => r.json());
  const counter = () => (document.body.innerText.match(/Searches:\s*(\d+)\s*\/\s*(\d+)/) || []).slice(1).map(Number);
  const [used, limit] = counter();
  if (used != null && limit - used < 15) return { done: true, reason: `eRank günlük hakkı azaldı (${used}/${limit})` };
  const { seeds, error } = await post({ action: "pending", limit: 1 });
  if (error) return { done: true, reason: "panel: " + error };
  if (!seeds || !seeds.length) return { done: true, reason: "bekleyen arama yok" };
  const seed = seeds[0];
  const items = [];
  try {
    for (let page = 1; page <= 3; page++) {
      const q = new URLSearchParams({
        keyword: seed, marketplace: "etsy", country: "USA",
        "opensearch_filters[exact_match]": "false", "opensearch_filters[phrase_match]": "false",
        "opensearch_filters[default_match]": "true", "opensearch_filters[broad_match]": "false",
        page: String(page), per_page: "100",
      });
      const r = await fetch("/api/keyword-tool/related-searches?" + q, { headers: { accept: "application/json", "x-requested-with": "XMLHttpRequest" }, credentials: "include" });
      if (!r.ok) throw new Error("eRank " + r.status);
      const j = await r.json();
      for (const k of j.data || []) {
        items.push({
          keyword: k.keyword,
          searches: k.avg_searches?.order_value ?? 0,
          clicks: k.avg_clicks?.order_value ?? 0,
          ctr: k.ctr?.order_value ?? 0,
          competition: k.competition?.order_value ? k.competition.order_value : null,
          chars: k.character_count ?? (k.keyword || "").length,
          trend: (k.search_trend || []).map((t) => ({ date: t.date, value: t.value })),
        });
      }
      const total = j.meta?.total ?? 0;
      if (page * 100 >= total) break;
      await new Promise((res) => setTimeout(res, 1500 + Math.random() * 1500));
    }
    // Rekabet (Etsy'de kaç ilan) ayrı istekle gelir; sadece aranan (>=20) kelimeler için, 100'erli
    const xsrf = decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/) || [])[1] || "");
    const need = items.filter((i) => i.searches >= 20).map((i) => i.keyword);
    for (let k = 0; k < need.length; k += 100) {
      const r = await fetch("/api/keyword-tool/competition", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", accept: "application/json", "x-requested-with": "XMLHttpRequest", "X-XSRF-TOKEN": xsrf },
        body: JSON.stringify({ keyword: seed, marketplace: "etsy", country: "USA", keywords: need.slice(k, k + 100) }),
      });
      if (r.ok) {
        const c = await r.json();
        for (const it of items) if (c[it.keyword] && c[it.keyword].order_value != null) it.competition = c[it.keyword].order_value;
      }
      await new Promise((res) => setTimeout(res, 1000 + Math.random() * 1000));
    }
  } catch (e) {
    await post({ action: "ingest", seed, items: [], failed: true, note: String(e.message || e) });
    return { done: false, seed, failed: String(e.message || e) };
  }
  const res = await post({ action: "ingest", seed, items });
  return { done: false, seed, fetched: items.length, saved: res.saved, eRank: counter().join("/") };
})();
