"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CAT_TR, FONTS, fontFile } from "@/lib/text-fonts";
import { draw, H, SHIRTS, STYLES, W, type Style } from "@/lib/text-draw";

export function TextDesigner({ shops }: { shops: { id: string; name: string }[] }) {
  const [text, setText] = useState("");
  const [shirt, setShirt] = useState(SHIRTS[0]);
  const [ready, setReady] = useState(false);
  const [custom, setCustom] = useState<string[]>([]);
  const [picked, setPicked] = useState<Record<string, [string, string?]>>({});
  const [shop, setShop] = useState(shops[0]?.id ?? "");
  const [msg, setMsg] = useState<Record<string, string>>({});
  const [fontMsg, setFontMsg] = useState("");
  const [license, setLicense] = useState(false);
  const refs = useRef<Record<string, HTMLCanvasElement | null>>({});
  const lines = useMemo(() => text.split("\n").map((x) => x.trim()).slice(0, 6), [text]);
  const ink = shirt.dark ? "#f3ead7" : "#2b2621";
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
      if (c) draw(c, st, lines.length && lines.some(Boolean) ? lines : ["Your Text", "Goes Here"], picked[st.id] ?? st.fonts, ink, accent);
    }
  }, [ready, lines, picked, ink, accent]);

  const save = async (st: Style) => {
    if (!lines.some(Boolean)) return setMsg((m) => ({ ...m, [st.id]: "Önce metni yaz." }));
    setMsg((m) => ({ ...m, [st.id]: "Kaydediliyor…" }));
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const fonts = picked[st.id] ?? st.fonts;
    draw(c, st, lines, fonts, ink, accent);
    const blob: Blob | null = await new Promise((ok) => c.toBlob(ok, "image/png"));
    if (!blob) return setMsg((m) => ({ ...m, [st.id]: "Görsel oluşturulamadı." }));
    const fd = new FormData();
    fd.append("png", blob, "metin.png");
    fd.append("text", lines.filter(Boolean).join(" / "));
    fd.append("style", `${st.label} · ${fonts.filter(Boolean).join(" + ")} · ${shirt.name} için`);
    if (shop) fd.append("shopId", shop);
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

      <section className="grid gap-4 rounded-2xl border border-line bg-white p-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder={"Mama Needs Coffee\nBefore Talking"} className="w-full resize-none rounded-xl border border-line-strong p-3 text-lg outline-none focus:border-accent" />
        <div className="flex flex-col gap-3">
          <div className="text-[12px] font-bold uppercase tracking-wide text-muted">Önizleme tişört rengi</div>
          <div className="flex flex-wrap gap-1.5">
            {SHIRTS.map((s) => (
              <button key={s.name} type="button" title={s.name} onClick={() => setShirt(s)} className={"h-8 cursor-pointer rounded-full border-2 px-2.5 text-[11px] font-bold " + (shirt.name === s.name ? "border-accent" : "border-line")} style={{ background: s.bg, color: s.dark ? "#fff" : "#222" }}>
                {s.name}
              </button>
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

      <section className="flex flex-col gap-2 rounded-2xl border border-line bg-white p-5">
        <h2 className="text-[15px] font-bold">Kendi fontunu ekle</h2>
        <p className="text-[13px] text-muted">Lisansını aldığın bir fontu (.ttf, .otf, .woff2) ekleyebilirsin; sadece sen görürsün. Kişisel kullanım lisanslı fontlar (ör. çoğu DaFont fontu) tişörtte kullanılamaz.</p>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={license} onChange={(e) => setLicense(e.target.checked)} className="accent-[#2f6fdb]" /> Bu fontun ticari (tişört satışı) lisansı bende var
        </label>
        <input type="file" accept=".ttf,.otf,.woff,.woff2" onChange={(e) => uploadFont(e.target.files?.[0] ?? null)} className="text-sm" />
        {fontMsg && <div className="text-[12.5px] font-semibold text-muted">{fontMsg}</div>}
        <div className="text-[12px] text-muted">Panelde hazır {allFamilies.length} font var.</div>
      </section>
    </div>
  );
}
