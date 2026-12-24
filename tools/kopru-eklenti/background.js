// POD Panel Köprü — Etsy İstatistik sayfasını kullanıcının kendi oturumuyla, arka planda ve insan hızında okur.
// Sadece OKUR: Etsy'de hiçbir şey değiştirmez. Yazdığı tek yer POD Panel'dir.
const PANEL = "https://pod-panel.vercel.app";
const RANGES = ["today", "yesterday", "last_7", "last_30", "all_time"];
const VERSION = chrome.runtime.getManifest().version;

const get = (k) => chrome.storage.local.get(k);
const set = (o) => chrome.storage.local.set(o);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (sec) => (sec + Math.random() * Math.max(2, sec * 0.5)) * 1000;

async function progress(p) {
  await set({ progress: { ...p, at: Date.now() } });
}

async function scheduleNight() {
  const { nightHour = 3 } = await get("nightHour");
  const now = new Date();
  const next = new Date(now);
  next.setHours(nightHour, Math.floor(Math.random() * 40), 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  await chrome.alarms.clear("gece");
  chrome.alarms.create("gece", { when: next.getTime() });
}

chrome.runtime.onInstalled.addListener(scheduleNight);
chrome.runtime.onStartup.addListener(scheduleNight);
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== "gece") return;
  await scheduleNight();
  const { token } = await get("token");
  if (token) runJob(RANGES, "gece");
});

function waitTabLoaded(tabId) {
  return new Promise((resolve) => {
    const done = () => {
      chrome.tabs.onUpdated.removeListener(fn);
      resolve();
    };
    const fn = (id, info) => id === tabId && info.status === "complete" && done();
    chrome.tabs.onUpdated.addListener(fn);
    setTimeout(done, 45000);
  });
}

// Etsy sekmesinin içinde çalışır (kullanıcının oturumu, aynı site)
function fetchPage(shopId, range, offset) {
  const q = new URLSearchParams({
    date_range: range,
    channel: "etsy-retail",
    limit: "100",
    offset: String(offset),
    sort_direction: "DESC",
    sort_by: "visits",
    selected_listings_filter: "all",
    currency_filter: "USD",
    include_header: "false",
  });
  return fetch(`/api/v3/ajax/bespoke/shop/${shopId}/shop-analytics-stats/listings?${q}`, {
    credentials: "include",
    headers: { "x-requested-with": "XMLHttpRequest", accept: "application/json" },
  })
    .then(async (r) => ({ status: r.status, body: r.ok ? await r.json() : null }))
    .catch((e) => ({ status: 0, error: String(e) }));
}

// Sepette bırakılanlar (dükkan geneli)
function fetchCarts(shopId, range) {
  const day = 86400;
  const now = new Date();
  const loc = new Date(now);
  loc.setHours(0, 0, 0, 0);
  const l0 = Math.floor(loc.getTime() / 1000);
  const u0 = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 1000);
  const span = { yesterday: [l0 - day, l0], last_7: [u0 - 6 * day, u0 + day], last_30: [u0 - 29 * day, u0 + day] }[range];
  const q = new URLSearchParams({ start_ts: String(span[0]), end_ts: String(span[1]), date_range: range });
  q.append("insight_types[]", "abandoned_carts");
  return fetch(`/api/v3/ajax/shop/${shopId}/customer-insights/stats-summary?${q}`, {
    credentials: "include",
    headers: { "x-requested-with": "XMLHttpRequest", accept: "application/json" },
  })
    .then(async (r) => ({ status: r.status, body: r.ok ? await r.json() : null }))
    .catch((e) => ({ status: 0, error: String(e) }));
}

// Etsy İstatistik sayfasının kendi toplamları (sayfadaki rakamla birebir) + o dönemin favori sayısı
async function fetchTotals(shopId, range) {
  const h = await fetch(`/your/shops/me/stats?date_range=${range}`, { credentials: "include" }).then((r) => (r.ok ? r.text() : ""));
  const g = (k) => {
    const m = h.match(new RegExp('"' + k + '":\\{"total":"([^"]*)"'));
    return m ? m[1] : null;
  };
  let favorites = null;
  // Etsy'nin kendi pencereleri: bugün/dün yerel gece yarısından, 7/30 gün UTC gün sınırından
  const day = 86400;
  const now = new Date();
  const loc = new Date(now);
  loc.setHours(0, 0, 0, 0);
  const l0 = Math.floor(loc.getTime() / 1000);
  const u0 = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 1000);
  const span = { today: [l0, Math.floor(now.getTime() / 1000)], yesterday: [l0 - day, l0], last_7: [u0 - 6 * day, u0 + day], last_30: [u0 - 29 * day, u0 + day] }[range];
  if (span) {
    const q = new URLSearchParams({ start_ts: String(span[0]), end_ts: String(span[1]), date_range: range });
    q.append("insight_types[]", "favorited_items");
    const j = await fetch(`/api/v3/ajax/shop/${shopId}/customer-insights/stats-summary?${q}`, { credentials: "include", headers: { "x-requested-with": "XMLHttpRequest" } })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    const f = j?.[0]?.favorited_items;
    if (f && !f.unsupported_date_range) favorites = f.item_favorite_count ?? null;
  }
  return { ok: !!h, visits: g("visits"), orders: g("orders"), revenue: g("revenue"), conversion: g("conversion_rate"), favorites };
}

const num = (s) => Number(String(s ?? "0").replace(/[^0-9.\-]/g, "")) || 0;

// İlan sayfasında çalışır: ilanın kendi rozetleri (önerilen başka ilan kartlarındakiler sayılmaz)
function readBadges() {
  const out = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    const v = (n.nodeValue || "").trim();
    if (!v || v.length > 60) continue;
    const e = n.parentElement;
    if (!e || e.closest("[data-listing-id], [data-listing-card-v2], footer, header")) continue;
    if (/^Bestseller$/i.test(v)) out.add("Bestseller");
    else if (/^Popular now$/i.test(v)) out.add("Popular now");
    else if (/^Etsy's Pick$/i.test(v)) out.add("Etsy's Pick");
    else {
      const m = v.match(/^In (\d+\+?) carts?$/i) || v.match(/^(\d+\+?) people have this in their carts?$/i);
      if (m) out.add(`In ${m[1]} carts`);
    }
  }
  return [...out];
}

async function postPanel(body) {
  const r = await fetch(`${PANEL}/api/kopru`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Panel ${r.status}`);
  return j;
}

let running = false;
async function runJob(ranges, why) {
  if (running) return;
  running = true;
  const { token, shopId, delaySec = 8 } = await get(["token", "shopId", "delaySec"]);
  let tabId = null;
  try {
    if (!token || !shopId) throw new Error("Köprü panelle eşleşmemiş. Panelde Mağaza analizi → Köprü'den eşleştir.");
    await progress({ state: "running", why, msg: "Etsy açılıyor…", done: 0, total: 0 });
    // Arka planda, odak çalmadan bir Etsy sekmesi
    // önce panel ilanları Etsy API'sinden tazelesin (günlük görüntülenme kaydı için); panel oturumu yoksa atlanır
    await progress({ state: "running", why, msg: "İlanlar Etsy API'sinden tazeleniyor…" });
    await fetch(`${PANEL}/api/analiz/sync`, { method: "POST", credentials: "include" }).catch(() => null);
    const tab = await chrome.tabs.create({ url: "https://www.etsy.com/your/shops/me/stats", active: false });
    tabId = tab.id;
    await waitTabLoaded(tabId);
    await sleep(jitter(delaySec));
    const yesterday = new Date(Date.now() - 86400000);
    const day = new Date(yesterday.getTime() - yesterday.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    let pagesDone = 0;
    const sellers = new Set();
    for (const range of ranges) {
      let offset = 0;
      let total = 1;
      let rows = 0;
      while (offset < total) {
        const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: fetchPage, args: [shopId, range, offset] });
        if (!result || result.status !== 200 || !result.body) {
          if (result?.status === 401 || result?.status === 403) throw new Error("Etsy oturumu kapalı ya da izin yok. Bu Chrome'da SahinKayaStudio'ya giriş yap.");
          throw new Error(`Etsy cevap vermedi (${result?.status ?? "?"}). Sonra tekrar denenecek.`);
        }
        const b = result.body;
        total = Number(b.pagination?.total_count ?? 0);
        const list = (b.listings ?? []).map((l) => ({ id: l.id, visits: num(l.visits), favorites: num(l.favorites), orders: num(l.orders), revenue: num(l.revenue) }));
        // rozet taraması için: tüm zamanlarda 10'dan fazla satışı olan ilanlar (Bestseller/Popular için gereken seviye)
        if (range === "all_time") for (const l of list) if (l.orders > 10) sellers.add(String(l.id));
        if (list.length) await postPanel({ token, action: "ingest", range, day: range === "yesterday" ? day : null, rows: list });
        rows += list.length;
        offset += 100;
        pagesDone++;
        await progress({ state: "running", why, msg: `${range}: ${Math.min(offset, total)}/${total}`, done: pagesDone, range });
        if (!list.length) break;
        await sleep(jitter(delaySec)); // insan hızı: her sayfa arasında bekle
      }
      await postPanel({ token, action: "done", range, rowsCount: rows });
    }
    // mağaza toplamları (Etsy'deki rakamla birebir)
    for (const range of ranges) {
      const [{ result: t }] = await chrome.scripting.executeScript({ target: { tabId }, func: fetchTotals, args: [shopId, range] });
      if (t?.ok && t.orders != null) {
        await postPanel({ token, action: "totals", range, visits: num(t.visits), orders: num(t.orders), revenue: num(t.revenue), conversion: t.conversion == null ? null : num(t.conversion), favorites: t.favorites });
      }
      await progress({ state: "running", why, msg: `toplamlar: ${range}` });
      await sleep(jitter(delaySec));
    }
    // sepette bırakılanlar: dün (gün kaydı), son 7 ve 30 gün
    for (const range of ["yesterday", "last_7", "last_30"]) {
      const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: fetchCarts, args: [shopId, range] });
      const a = result?.body?.[0]?.abandoned_carts;
      if (a && !a.unsupported_date_range) {
        await postPanel({ token, action: "carts", period: range === "yesterday" ? `gun:${day}` : range, carts: num(a.abandoned_cart_count), listings: num(a.listing_count_formatted), revenue: num(a.total_revenue_formatted) });
      }
      await progress({ state: "running", why, msg: `sepetler: ${range}` });
      await sleep(jitter(delaySec));
    }
    // Etsy rozetleri: satış alan ilanların sayfası tek tek, insan hızında (Bestseller / Popular now / sepette)
    // haftada bir (her gece değil): son taramadan 7 gün geçmediyse atlanır
    const { lastBadges = 0 } = await get("lastBadges");
    if (sellers.size && Date.now() - lastBadges > 7 * 86400000) {
      await set({ lastBadges: Date.now() });
      const ids = [...sellers].slice(0, 60);
      const found = [];
      let k = 0;
      for (const id of ids) {
        k++;
        await progress({ state: "running", why, msg: `rozetler: ${k}/${ids.length}` });
        try {
          await chrome.tabs.update(tabId, { url: `https://www.etsy.com/listing/${id}` });
          await waitTabLoaded(tabId);
          await sleep(1500);
          const [{ result: bd }] = await chrome.scripting.executeScript({ target: { tabId }, func: readBadges });
          found.push({ id, badges: bd ?? [] });
        } catch {
          /* tek ilan okunamadı: atla */
        }
        if (found.length >= 40) {
          await postPanel({ token, action: "badges", rows: found.splice(0) }).catch(() => null);
        }
        await sleep(jitter(delaySec));
      }
      if (found.length) await postPanel({ token, action: "badges", rows: found }).catch(() => null);
    }
    await set({ lastRun: Date.now(), lastError: null });
    await progress({ state: "done", why, msg: "Bitti", done: pagesDone });
  } catch (e) {
    await set({ lastError: String(e.message || e) });
    await progress({ state: "error", why, msg: String(e.message || e) });
  } finally {
    if (tabId) chrome.tabs.remove(tabId).catch(() => null);
    running = false;
  }
}

// ---------- eRank: bekleyen aramaları ŞİMDİ, kullanıcının eRank oturumuyla, arka planda ara ----------
const ERANK_API = `${PANEL}/api/keywords/erank`;

// eRank sayfasının içinde çalışır: bir aramanın ilgili kelimeleri (en fazla 2 sayfa) + rekabet
async function erankSearch(seed) {
  const sleepIn = (ms) => new Promise((r) => setTimeout(r, ms));
  const counter = (document.body.innerText.match(/Searches:\s*(\d+)\s*\/\s*(\d+)/) || []).slice(1).map(Number);
  if (counter.length === 2 && counter[1] - counter[0] < 5) return { stop: true, error: `eRank günlük arama hakkı doldu (${counter[0]}/${counter[1]})` };
  const items = [];
  for (let page = 1; page <= 2; page++) {
    const q = new URLSearchParams({
      keyword: seed, marketplace: "etsy", country: "USA",
      "opensearch_filters[exact_match]": "false", "opensearch_filters[phrase_match]": "false",
      "opensearch_filters[default_match]": "true", "opensearch_filters[broad_match]": "false",
      page: String(page), per_page: "100",
    });
    const r = await fetch("/api/keyword-tool/related-searches?" + q, { headers: { accept: "application/json", "x-requested-with": "XMLHttpRequest" }, credentials: "include" });
    if (r.status === 401 || r.status === 403 || r.status === 419) return { stop: true, error: "eRank oturumu kapalı; bu Chrome'da eRank'e giriş yap." };
    if (!r.ok) return { error: "eRank " + r.status };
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
    if (page * 100 >= (j.meta?.total ?? 0)) break;
    await sleepIn(1500 + Math.random() * 1500);
  }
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
    await sleepIn(800 + Math.random() * 800);
  }
  return { items };
}

let erankRunning = false;
async function runErank(kwToken) {
  if (erankRunning) return;
  erankRunning = true;
  const state = { running: true, done: 0, total: 0, msg: "eRank açılıyor…", error: null, at: Date.now() };
  const save = () => set({ erank: { ...state, at: Date.now() } });
  await save();
  let tabId = null;
  const post = (b) => fetch(ERANK_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: kwToken, ...b }) }).then((r) => r.json());
  try {
    const first = await post({ action: "pending", limit: 15 });
    const seeds = first.seeds || [];
    if (first.error) throw new Error("Panel: " + first.error);
    state.total = seeds.length;
    if (!seeds.length) {
      state.msg = "Bekleyen arama yok";
      return;
    }
    const tab = await chrome.tabs.create({ url: "https://members.erank.com/keyword-tool", active: false });
    tabId = tab.id;
    await waitTabLoaded(tabId);
    await sleep(2500);
    for (const seed of seeds) {
      state.msg = `eRank'te aranıyor: ${seed}`;
      await save();
      const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: erankSearch, args: [seed] });
      if (result?.stop) throw new Error(result.error);
      if (result?.error) await post({ action: "ingest", seed, items: [], failed: true, note: result.error });
      else await post({ action: "ingest", seed, items: result?.items ?? [] });
      state.done++;
      await save();
      await sleep(2000 + Math.random() * 2000);
    }
    state.msg = "Bitti";
  } catch (e) {
    state.error = String(e.message || e);
    state.msg = state.error;
  } finally {
    if (tabId) chrome.tabs.remove(tabId).catch(() => null);
    state.running = false;
    await save();
    erankRunning = false;
  }
}

// Panelden gelen mesajlar (sadece pod-panel.vercel.app)
chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
  if (!sender.origin || !sender.origin.startsWith(PANEL)) return;
  (async () => {
    if (msg?.type === "ping") {
      const s = await get(["token", "kwToken", "lastRun", "lastError", "progress", "delaySec", "nightHour", "erank"]);
      return reply({ ok: true, version: VERSION, paired: !!s.token, kw: !!s.kwToken, erank: s.erank ?? null, lastRun: s.lastRun ?? null, lastError: s.lastError ?? null, progress: s.progress ?? null, running });
    }
    if (msg?.type === "pair") {
      if (!/^[0-9a-f]{48}$/.test(msg.token || "") || !msg.shopId) return reply({ ok: false, error: "Geçersiz eşleşme" });
      if (/^[0-9a-f]{48}$/.test(msg.kwToken || "")) await set({ kwToken: msg.kwToken });
      await set({ token: msg.token, shopId: String(msg.shopId), delaySec: Math.min(60, Math.max(5, Number(msg.delaySec) || 8)), nightHour: Math.min(23, Math.max(0, Number(msg.nightHour) || 3)) });
      await scheduleNight();
      return reply({ ok: true });
    }
    if (msg?.type === "erank") {
      const { kwToken } = await get("kwToken");
      if (!kwToken) return reply({ ok: false, error: "Köprü eRank anahtarını almamış; Mağaza analizi sayfasını bir kez aç." });
      runErank(kwToken);
      return reply({ ok: true, started: true });
    }
    if (msg?.type === "run") {
      const ranges = Array.isArray(msg.ranges) ? msg.ranges.filter((r) => RANGES.includes(r)) : RANGES;
      runJob(ranges.length ? ranges : RANGES, "panel");
      return reply({ ok: true, started: true });
    }
    reply({ ok: false, error: "Bilinmeyen istek" });
  })();
  return true;
});
