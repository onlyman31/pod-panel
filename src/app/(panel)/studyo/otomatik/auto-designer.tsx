"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";

export type TplList = { product: string; name: string; ids: string[]; count: number };
type Idea = { title_tr: string; text: string; concept_en: string; keyword: string; why_tr: string };
type Row = { idea: Idea; id?: string; step: string; state: "wait" | "run" | "ok" | "err"; note?: string };

const post = async <T,>(url: string, body: object): Promise<({ ok?: boolean; error?: string } & T) | null> => {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  return ((await r?.json().catch(() => null)) as ({ ok?: boolean; error?: string } & T) | null) ?? null;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function AutoDesigner({ shops, lists, occasions, products }: { shops: { id: string; name: string }[]; lists: TplList[]; occasions: { id: string; name: string; days: number; date: string }[]; products: { id: string; label: string }[] }) {
  const [mode, setMode] = useState<"ozel" | "trend">("ozel");
  const [occ, setOcc] = useState(occasions[0]?.id ?? "");
  const [count, setCount] = useState(5);
  const [product, setProduct] = useState(products[0]?.id ?? "tshirt");
  const myLists = useMemo(() => lists.filter((l) => l.product === product), [lists, product]);
  const [listName, setListName] = useState(myLists[0]?.name ?? "");
  const list = myLists.find((l) => l.name === listName) ?? myLists[0];
  const [shop, setShop] = useState(shops[0]?.id ?? "");
  const [rows, setRows] = useState<Row[]>([]);
  const [phase, setPhase] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const stop = useRef(false);
  const busy = !!phase;
  const occName = occasions.find((o) => o.id === occ)?.name ?? "";

  const set = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...p } : r)));

  const start = async () => {
    stop.current = false;
    setMsg(null);
    setRows([]);
    setPhase("Araştırılıyor: Etsy'de satanlar ve eRank aramaları (insan hızında, 1-2 dk)…");
    const r = await post<{ ideas?: Idea[] }>("/api/otomatik", { action: "ideas", mode, occasion: occ, count, product });
    if (!r?.ok || !r.ideas?.length) {
      setPhase(null);
      return setMsg({ ok: false, text: r?.error ?? "Fikir çıkarılamadı." });
    }
    const list0: Row[] = r.ideas.map((idea) => ({ idea, step: "Sırada", state: "wait" }));
    setRows(list0);
    const label = mode === "ozel" ? occName : "Şu an satanlar";
    const ids: (string | undefined)[] = [];

    // 1) üretim + kontrol (sırayla)
    for (let i = 0; i < list0.length; i++) {
      if (stop.current) break;
      setPhase(`Tasarlanıyor ${i + 1} / ${list0.length}`);
      set(i, { state: "run", step: "Tasarlanıyor + kontrol" });
      let p = await post<{ id?: string; attempts?: number; pending?: boolean }>("/api/otomatik", { action: "produce", idea: list0[i].idea, product, shopId: shop || null, tpls: list?.ids ?? [], label });
      // ChatGPT köprüsü sıradaysa hata sayma: aynı kayıtla 45 sn arayla tekrar sor (en çok ~40 dk)
      for (let w = 0; p?.pending && p.id && w < 50 && !stop.current; w++) {
        set(i, { state: "run", step: "ChatGPT sırasında bekliyor", id: p.id });
        await new Promise((r) => setTimeout(r, 45000));
        p = await post<{ id?: string; attempts?: number; pending?: boolean }>("/api/otomatik", { action: "produce", id: p.id, idea: list0[i].idea, product, shopId: shop || null, tpls: list?.ids ?? [], label });
      }
      if (!p?.ok || !p.id) {
        set(i, { state: "err", step: "Tasarım", note: p?.error ?? "Üretilemedi", id: p?.id });
        continue;
      }
      ids[i] = p.id;
      set(i, { id: p.id, step: p.attempts && p.attempts > 1 ? "Tasarım hazır (2. denemede geçti)" : "Tasarım hazır" });
    }

    // 2) temizlik → mockup → SEO → kuyruk
    const ready: string[] = [];
    for (let i = 0; i < list0.length; i++) {
      const id = ids[i];
      if (!id || stop.current) continue;
      try {
        setPhase(`Hazırlanıyor ${i + 1} / ${list0.length}`);
        set(i, { state: "run", step: "Baskı dosyası" });
        const a = await post("/api/designs/prepare", { id });
        if (!a?.ok) throw new Error(a?.error ?? "Baskı dosyası hazırlanamadı");
        set(i, { step: "Mockup" });
        const m = await post<{ noTemplates?: boolean }>("/api/designs/mockups", { id });
        if (!m?.ok && !m?.noTemplates) throw new Error(m?.error ?? "Mockup yapılamadı");
        set(i, { step: "SEO (eRank)" });
        type Seo = { status?: string; partial?: boolean; tags?: unknown[]; title?: string };
        const ok = (s?: Seo | null) => !!s && s.status === "ready" && (s.tags?.length ?? 0) >= 13 && !!s.title;
        let s = (await post<{ seo?: Seo }>("/api/designs/seo", { designId: id }))?.seo ?? null;
        // eRank kelimeleri gelene kadar pes etmeden bekler (en fazla 90 dk), sonra kuyruğa ve taslağa kendisi devam eder
        for (let k = 0; k < 120 && !ok(s) && s && (s.status === "waiting" || s.partial) && !stop.current; k++) {
          set(i, { step: `SEO: eRank kelimeleri bekleniyor (${Math.round(((k + 1) * 45) / 60)} dk)` });
          await sleep(45_000);
          s = (await post<{ seo?: Seo }>("/api/designs/seo", { designId: id }))?.seo ?? s;
        }
        if (!ok(s)) throw new Error("SEO 90 dakikada tamamlanamadı (eRank köprüsü çalışıyor mu?); kelimeler gelince Stüdyo'dan tamamlanır");
        const q = await post("/api/otomatik", { action: "queue", id });
        if (!q?.ok) throw new Error(q?.error ?? "Kuyruğa alınamadı");
        ready.push(id);
        set(i, { step: "Kuyrukta" });
      } catch (e) {
        set(i, { state: "err", note: e instanceof Error ? e.message : "Hata" });
      }
    }

    // 3) Etsy'ye taslak (yayınlama yok)
    if (ready.length && !stop.current) {
      setPhase("Etsy'ye taslak gönderiliyor…");
      for (let k = 0; k < ready.length; k += 25) {
        const d = await post("/api/etsy/draft", { ids: ready.slice(k, k + 25) });
        if (!d?.ok) setMsg({ ok: false, text: d?.error ?? "Taslak gönderilemedi." });
      }
      setRows((rs) => rs.map((r) => (r.id && ready.includes(r.id) ? { ...r, state: "ok", step: "Etsy'ye taslak gönderiliyor" } : r)));
    }
    setPhase(null);
    setMsg((m) => m ?? { ok: true, text: stop.current ? "Durduruldu." : `${ready.length} tasarım kuyruğa alındı ve Etsy'ye taslak olarak gönderiliyor. Durumu Etsy taslakları sayfasında görürsün.` });
  };

  const sel = "h-10 rounded-lg border border-line-strong bg-white px-3 text-sm";
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-xl border border-line bg-white p-5">
        <div className="flex flex-wrap gap-2">
          {([["ozel", "🎉 Özel günler"], ["trend", "🔥 Şu an satanlar"]] as const).map(([k, t]) => (
            <button key={k} type="button" disabled={busy} onClick={() => setMode(k)} className={"h-10 cursor-pointer rounded-lg border px-4 text-sm font-semibold disabled:opacity-60 " + (mode === k ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}>
              {t}
            </button>
          ))}
        </div>

        {mode === "ozel" ? (
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold">Özel gün</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {occasions.map((o) => (
                <button key={o.id} type="button" disabled={busy} onClick={() => setOcc(o.id)} className={"flex cursor-pointer flex-col items-start rounded-lg border px-3 py-2 text-left disabled:opacity-60 " + (occ === o.id ? "border-accent bg-[#eaf0fd]" : "border-line hover:border-ink")}>
                  <span className="text-[13px] font-semibold leading-tight">{o.name}</span>
                  <span className={"text-[11.5px] " + (o.days <= 45 ? "font-semibold text-warn" : "text-muted")}>{o.days} gün kaldı</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-[13px] text-muted">Panel Etsy&apos;de şu an en çok favori alan ve satan tişörtlere bakar (aramalar arasında bekleyerek, insan gibi), eRank&apos;teki çok aranan kelimelerle birleştirip özgün fikirler çıkarır.</p>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-[13px] font-semibold">
            Kaç tasarım
            <input type="number" min={1} max={20} value={count} disabled={busy} onChange={(e) => setCount(Math.min(20, Math.max(1, Number(e.target.value) || 1)))} className={sel} />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold">
            Ürün
            <select value={product} disabled={busy} onChange={(e) => { setProduct(e.target.value); setListName(lists.find((l) => l.product === e.target.value)?.name ?? ""); }} className={sel}>
              {products.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold">
            Mockup listesi
            <select value={list?.name ?? ""} disabled={busy} onChange={(e) => setListName(e.target.value)} className={sel}>
              {myLists.map((l) => <option key={l.name} value={l.name}>{l.name} ({l.count})</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold">
            Mağaza
            <select value={shop} disabled={busy} onChange={(e) => setShop(e.target.value)} className={sel}>
              {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {busy ? (
            <>
              <span className="text-sm font-semibold text-accent-dark">{phase}</span>
              <button type="button" onClick={() => (stop.current = true)} className="h-10 cursor-pointer rounded-lg border border-line-strong bg-white px-4 text-sm font-semibold hover:border-warn">Durdur</button>
            </>
          ) : (
            <button type="button" disabled={!list || (mode === "ozel" && !occ)} onClick={start} className="h-11 cursor-pointer rounded-lg bg-accent px-6 text-sm font-bold text-white disabled:opacity-50">
              ▶ Başlat ({count} tasarım{mode === "ozel" && occName ? ` · ${occName}` : ""})
            </button>
          )}
          <span className="text-xs text-muted">Bu sekme açık kaldıkça çalışır; başka işler için yeni sekme aç. Tasarım başına birkaç dakika sürer.</span>
        </div>
        {msg && <div className={"rounded-lg px-3 py-2 text-sm font-semibold " + (msg.ok ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn")}>{msg.text}</div>}
      </div>

      {rows.length > 0 && (
        <div className="flex flex-col divide-y divide-line rounded-xl border border-line bg-white">
          {rows.map((r, i) => (
            <div key={i} className="flex flex-wrap items-start gap-3 px-4 py-3">
              <span className={"mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold " + (r.state === "ok" ? "bg-ok-bg text-ok" : r.state === "err" ? "bg-warn-bg text-warn" : r.state === "run" ? "bg-[#eaf0fd] text-accent-dark" : "bg-[#f0f2f5] text-muted")}>
                {r.state === "ok" ? "✓" : r.state === "err" ? "!" : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-semibold">{r.idea.title_tr}{r.idea.text && <span className="font-normal text-muted"> · &quot;{r.idea.text}&quot;</span>}</p>
                <p className="text-[12px] text-muted">{r.idea.why_tr}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-0.5 text-right">
                <span className={"text-[12.5px] font-semibold " + (r.state === "err" ? "text-warn" : r.state === "ok" ? "text-ok" : "text-ink")}>{r.step}</span>
                {r.note && <span className="max-w-[320px] text-[11.5px] text-warn">{r.note}</span>}
              </div>
            </div>
          ))}
          <div className="px-4 py-2.5 text-[12px] text-muted">
            Hazır olanlar <Link href="/kuyruk" className="font-semibold text-accent">Kuyrukta</Link> ve <Link href="/taslaklar" className="font-semibold text-accent">Etsy taslakları</Link>nda; yarım kalanlar <Link href="/studyo?sekme=tasarim" className="font-semibold text-accent">Tasarım Stüdyosu</Link>&apos;nda otomasyonla tamamlanabilir.
          </div>
        </div>
      )}
    </div>
  );
}
