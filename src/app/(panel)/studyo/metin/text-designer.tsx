"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CAT_TR, FONTS, fontFile } from "@/lib/text-fonts";
import { draw, H, SHIRTS, STYLES, W, type Style } from "@/lib/text-draw";

type Shirt = { name: string; bg: string; dark: boolean };

/** Baskıda iyi duran yazı renkleri */
const INKS = [
  { name: "Siyah", hex: "#1f1d1b" }, { name: "Koyu kahve", hex: "#3b2a20" }, { name: "Krem", hex: "#f3ead7" }, { name: "Beyaz", hex: "#ffffff" },
  { name: "Kırmızı", hex: "#c8323a" }, { name: "Turuncu", hex: "#d9653b" }, { name: "Hardal", hex: "#d7a53a" }, { name: "Yeşil", hex: "#4f6b3a" },
  { name: "Lacivert", hex: "#24345a" }, { name: "Mavi", hex: "#3d6fb6" }, { name: "Pembe", hex: "#e06b93" }, { name: "Mor", hex: "#6c4a9e" },
];

export function TextDesigner({ shops, colors }: { shops: { id: string; name: string }[]; colors: Shirt[] | null }) {
  const palette = colors ?? SHIRTS;
  const [text, setText] = useState("");
  const [shirt, setShirt] = useState<Shirt>(palette.find((s) => s.name === "Ivory") ?? palette[0]);
  // Hazır yazı: yazıyı biz yazarız (normal ilan). Custom: müşterinin yazısı (kişiselleştirmeli ilan), kapakta örnek yazı.
  const [mode, setMode] = useState<"hazir" | "custom">("hazir");
  const [even, setEven] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [ready, setReady] = useState(false);
  const [custom, setCustom] = useState<string[]>([]);
  const [picked, setPicked] = useState<Record<string, [string, string?]>>({});
  const [shop, setShop] = useState(shops[0]?.id ?? "");
  const [msg, setMsg] = useState<Record<string, string>>({});
  const [fontMsg, setFontMsg] = useState("");
  const [license, setLicense] = useState(false);
  const refs = useRef<Record<string, HTMLCanvasElement | null>>({});
  const lines = useMemo(() => text.split("\n").map((x) => x.trim()).slice(0, 6), [text]);
  // yazı rengi: "Otomatik" tişört rengine göre (açık tişörtte koyu, koyu tişörtte krem)
  const [inkSel, setInkSel] = useState<string | null>(null);
  const ink = inkSel ?? (shirt.dark ? "#f3ead7" : "#2b2621");
  const accent = shirt.dark ? "#d9653b" : "#d9653b";
  const allFamilies = [...FONTS.map((f) => f.family), ...custom];

  // fontlar panelin kendi sunucusundan yüklenir
  const loadFonts = useCallback(async () => {
    await Promise.all(
      FONTS.map(async (f) => {
        if ([...document.fonts].some((x) => x.family.replace(/"/g, "") === f.family)) return;
        const ff = new FontFace(f.family, `url(${fontFile(f)})`, { weight: String(f.weight ?? 400) });
        try {
          document.fonts.add(await ff.load());
        } catch {}
      }),
    );
    try {
      const r = await fetch("/api/fonts").then((x) => x.json());
      const mine: string[] = [];
      for (const f of (r.fonts ?? []) as { family: string; url: string }[]) {
        try {
          document.fonts.add(await new FontFace(f.family, `url(${f.url})`).load());
          mine.push(f.family);
        } catch {}
      }
      setCustom(mine);
    } catch {}
    setReady(true);
  }, []);
  useEffect(() => {
    // fontları sayfa açılınca bir kez yükle (setState işin sonunda, asenkron)
    const t = setTimeout(() => void loadFonts(), 0);
    return () => clearTimeout(t);
  }, [loadFonts]);

  useEffect(() => {
    if (!ready) return;
    for (const st of STYLES) {
      const c = refs.current[st.id];
      if (c) draw(c, st, lines.length && lines.some(Boolean) ? lines : ["Your Text", "Goes Here"], picked[st.id] ?? st.fonts, ink, accent, even);
    }
  }, [ready, lines, picked, ink, accent, even]);

  const save = async (st: Style) => {
    if (!lines.some(Boolean)) return setMsg((m) => ({ ...m, [st.id]: "Önce metni yaz." }));
    setMsg((m) => ({ ...m, [st.id]: "Kaydediliyor…" }));
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const fonts = picked[st.id] ?? st.fonts;
    draw(c, st, lines, fonts, ink, accent, even);
    const blob: Blob | null = await new Promise((ok) => c.toBlob(ok, "image/png"));
    if (!blob) return setMsg((m) => ({ ...m, [st.id]: "Görsel oluşturulamadı." }));
    const fd = new FormData();
    fd.append("png", blob, "metin.png");
    fd.append("text", lines.filter(Boolean).join(" / "));
    fd.append("style", `${st.label} · ${fonts.filter(Boolean).join(" + ")} · ${shirt.name} için${inkSel ? ` · yazı ${INKS.find((c) => c.hex === inkSel)?.name ?? inkSel}` : ""}`);
    if (shop) fd.append("shopId", shop);
    if (mode === "custom") fd.append("custom", "1");
    const r = await fetch("/api/designs/text", { method: "POST", body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: "Bağlantı hatası." }));
    setMsg((m) => ({ ...m, [st.id]: r.ok ? "✓ Kaydedildi — Oluşturulan tasarımlar'da" : (r.error ?? "Kaydedilemedi.") }));
  };

  const uploadFont = async (file: File | null) => {
    if (!file) return;
    if (!license) return setFontMsg("Önce ticari lisans kutusunu işaretle.");
    setFontMsg("Yükleniyor…");
    const fd = new FormData();
    fd.append("file", file);
    fd.append("license", "1");
    const r = await fetch("/api/fonts", { method: "POST", body: fd }).then((x) => x.json()).catch(() => ({ ok: false }));
    setFontMsg(r.ok ? `✓ ${r.family} eklendi` : (r.error ?? "Yüklenemedi."));
    if (r.ok) loadFonts();
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1.5">
        <div className="flex items-center gap-3">
          <Link href="/studyo" className="text-sm font-semibold text-accent hover:underline">← Tasarım Stüdyosu</Link>
        </div>
        <h1 className="font-display text-[30px] font-bold">🔤 Metin tasarım</h1>
        <p className="text-sm text-muted">Metni yaz (her satır ayrı satır olur). Panel çok satan yazılı tişört tarzlarında hazır yerleşimleri gösterir; beğendiğinin fontunu değiştirip &quot;Tasarım olarak kaydet&quot;e bas. Yapay zekâ kullanılmaz, ücret yok. Fontların hepsi ticari kullanıma serbest (OFL / Apache).</p>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-xl border border-line bg-white p-1">
          {([
            ["hazir", "Hazır yazı", "Yazıyı biz yazarız: İncil sözü, sevgililer, mizah… Normal ilan olur."],
            ["custom", "Custom (müşterinin yazısı)", "Kapakta örnek yazı olur; ilana kişiselleştirme kutusu açılır, müşteri kendi yazısını girer."],
          ] as const).map(([k, t, tip]) => (
            <button key={k} type="button" title={tip} onClick={() => { setMode(k); if (k === "custom" && !text.trim()) setText("Your Text\nGoes Here"); }} className={"h-9 cursor-pointer rounded-lg px-4 text-sm font-semibold " + (mode === k ? "bg-ink text-white" : "text-muted hover:text-ink")}>
              {t}
            </button>
          ))}
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-[13px] font-semibold">
          <input type="checkbox" checked={even} onChange={(e) => setEven(e.target.checked)} className="accent-[#2f6fdb]" /> Satırlar eşit boy
        </label>
        <span className="text-[12.5px] text-muted">
          {mode === "custom" ? "Custom: kapakta örnek yazı (Your Text Here gibi) olur; kaydedilen tasarım kişiselleştirmeli ilan olarak hazırlanır." : "Her satır kendi genişliğini doldurur; kısa satır büyük görünür. Eşit istersen kutuyu işaretle."}
        </span>
      </div>

      <section className="grid gap-4 rounded-2xl border border-line bg-white p-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder={"Mama Needs Coffee\nBefore Talking"} className="w-full resize-none rounded-xl border border-line-strong p-3 text-lg outline-none focus:border-accent" />
        <div className="flex flex-col gap-3">
          <div className="text-[12px] font-bold uppercase tracking-wide text-muted">Önizleme tişört rengi</div>
          <div className="flex max-h-[168px] flex-wrap gap-1.5 overflow-y-auto pr-1">
            {palette.map((s) => (
              <button key={s.name} type="button" title={s.name} onClick={() => setShirt(s)} className={"h-8 cursor-pointer rounded-full border-2 px-2.5 text-[11px] font-bold " + (shirt.name === s.name ? "border-accent" : "border-line")} style={{ background: s.bg, color: s.dark ? "#fff" : "#222" }}>
                {s.name}
              </button>
            ))}
          </div>
          <div className="text-[12px] font-bold uppercase tracking-wide text-muted">Yazı rengi</div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setInkSel(null)} className={"h-8 cursor-pointer rounded-full border-2 px-2.5 text-[11px] font-bold " + (inkSel === null ? "border-accent" : "border-line")}>Otomatik</button>
            {INKS.map((c) => (
              <button key={c.hex} type="button" title={c.name} onClick={() => setInkSel(c.hex)} className={"h-8 w-8 cursor-pointer rounded-full border-2 " + (inkSel === c.hex ? "border-accent ring-2 ring-[#cfe0ff]" : "border-line")} style={{ background: c.hex }} />
            ))}
          </div>
          {shops.length > 1 && (
            <label className="flex items-center gap-2 text-[13px] font-semibold text-muted">
              Mağaza
              <select value={shop} onChange={(e) => setShop(e.target.value)} className="h-9 rounded-lg border border-line-strong px-2 text-sm text-ink">
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      </section>

      {!ready && <div className="text-sm text-muted">Fontlar yükleniyor…</div>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
        {STYLES.map((st) => {
          const fonts = picked[st.id] ?? st.fonts;
          return (
            <div key={st.id} className="flex flex-col gap-2 rounded-2xl border border-line bg-white p-3">
              <div className="flex items-center justify-between">
                <b className="text-[13.5px]">{st.label}</b>
              </div>
              <div className="overflow-hidden rounded-xl" style={{ background: shirt.bg }}>
                <canvas ref={(el) => { refs.current[st.id] = el; }} width={384} height={480} className="block h-auto w-full" />
              </div>
              {[0, 1].slice(0, st.fonts[1] ? 2 : 1).map((i) => (
                <select
                  key={i}
                  value={fonts[i] ?? ""}
                  onChange={(e) => setPicked((p) => { const cur: [string, string?] = [...(p[st.id] ?? st.fonts)] as [string, string?]; cur[i] = e.target.value; return { ...p, [st.id]: cur }; })}
                  className="h-9 rounded-lg border border-line-strong px-2 text-[13px]"
                  style={{ fontFamily: `"${fonts[i]}"` }}
                  title={i === 0 ? "Ana font" : "İkinci satırların fontu"}
                >
                  {(["retro", "balon", "script", "kalin", "kolej", "western", "serif"] as const).map((cat) => (
                    <optgroup key={cat} label={CAT_TR[cat]}>
                      {FONTS.filter((f) => f.cat === cat).map((f) => (
                        <option key={f.family} value={f.family}>{f.family}</option>
                      ))}
                    </optgroup>
                  ))}
                  {custom.length > 0 && (
                    <optgroup label="Kendi fontların">
                      {custom.map((f) => (
                        <option key={f} value={f}>{f}</option>
                      ))}
                    </optgroup>
                  )}
                </select>
              ))}
              <button type="button" onClick={() => save(st)} className="h-10 cursor-pointer rounded-xl bg-accent text-sm font-semibold text-white hover:brightness-105">Tasarım olarak kaydet</button>
              {msg[st.id] && <div className={"text-[12px] font-semibold " + (msg[st.id].startsWith("✓") ? "text-ok" : "text-muted")}>{msg[st.id]}</div>}
            </div>
          );
        })}
      </div>

      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-[15px] font-bold">Kendi fontunu ekle</h2>
            <p className="max-w-2xl text-[13px] text-muted">Lisansını aldığın bir fontu (.ttf, .otf, .woff2) ekleyebilirsin; sadece sen görürsün. Kişisel kullanım lisanslı fontlar (ör. çoğu DaFont fontu) tişörtte kullanılamaz.</p>
          </div>
          <span className="rounded-full bg-[#f4f6fb] px-3 py-1 text-[12px] font-semibold text-muted">Panelde hazır {allFamilies.length} font</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line-strong px-3 py-2 text-[13px] font-semibold">
            <input type="checkbox" checked={license} onChange={(e) => setLicense(e.target.checked)} className="accent-[#2f6fdb]" /> Bu fontun ticari (tişört satışı) lisansı bende var
          </label>
          <button type="button" disabled={!license} onClick={() => fileRef.current?.click()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-ink px-4 text-sm font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
            📁 Font dosyası seç
          </button>
          <input ref={fileRef} type="file" accept=".ttf,.otf,.woff,.woff2" onChange={(e) => { uploadFont(e.target.files?.[0] ?? null); e.target.value = ""; }} className="hidden" />
          {!license && <span className="text-[12.5px] text-muted">Önce lisans kutusunu işaretle.</span>}
          {fontMsg && <span className={"text-[12.5px] font-semibold " + (fontMsg.startsWith("✓") ? "text-ok" : "text-muted")}>{fontMsg}</span>}
        </div>
        {custom.length > 0 && <div className="text-[12.5px] text-muted">Senin fontların: {custom.join(", ")}</div>}
      </section>
    </div>
  );
}
