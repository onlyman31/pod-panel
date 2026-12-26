"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createBrowser } from "@/lib/supabase/browser";
import { addRef, addRefFromUrl } from "./actions";

const PRODUCTS = [
  { key: "tshirt", label: "Kısa kol tişört" },
  { key: "longsleeve", label: "Uzun kol tişört" },
  { key: "sweatshirt", label: "Sweatshirt" },
];

/** Referans ekleme: Ctrl+V ile ekran görüntüsü, sürükle-bırak, dosya seç ya da görsel adresi */
export function RefAdd({ uid, shops }: { uid: string; shops: { id: string; name: string }[] }) {
  const [product, setProduct] = useState("tshirt");
  const [shop, setShop] = useState(shops[0]?.id ?? "");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [over, setOver] = useState(false);
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);

  const analyze = async (id: string) => {
    setMsg("Yapay zekâ referansı okuyor (stil + telif kontrolü, ~20 sn)…");
    const r = await fetch("/api/studio/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refId: id }) })
      .then((x) => x.json())
      .catch(() => null);
    setMsg(r?.ok ? "Referans eklendi ✓ Aşağıdan '✨ 3 benzer üret'e bas." : (r?.error ?? "Okunamadı; kartta 'Tekrar oku'ya bas."));
    router.refresh();
  };

  const uploadFiles = async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith("image/")).slice(0, 6); // tek seferde en fazla 6
    if (!imgs.length) return setMsg("Görsel bulunamadı.");
    setBusy(true);
    for (const f of imgs) {
      if (f.size > 20 * 1024 * 1024) {
        setMsg("Görsel 20 MB'tan büyük.");
        continue;
      }
      setMsg("Yükleniyor…");
      const ext = f.type.includes("png") ? "png" : f.type.includes("webp") ? "webp" : "jpg";
      const path = `${uid}/refs/${crypto.randomUUID()}.${ext}`;
      const up = await createBrowser().storage.from("designs").upload(path, f, { contentType: f.type });
      if (up.error) {
        setMsg("Yüklenemedi.");
        continue;
      }
      const r = await addRef({ storagePath: path, product, shopId: shop || null });
      if (r.id) await analyze(r.id);
      else setMsg(r.error ?? "Kaydedilemedi.");
    }
    setBusy(false);
  };

  // Sayfanın herhangi bir yerinde Ctrl+V: panodaki görseli referans olarak ekle
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) {
        e.preventDefault();
        uploadFiles(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  // birden çok adres: her satıra (ya da boşlukla ayrılmış) bir adres
  const fromUrl = async () => {
    const list = [...new Set(url.split(/[\s,]+/).map((x) => x.trim()).filter((x) => /^https?:\/\//.test(x)))].slice(0, 6); // tek seferde en fazla 6
    if (!list.length) return;
    setBusy(true);
    let ok = 0;
    const bad: string[] = [];
    for (let i = 0; i < list.length; i++) {
      setMsg(`Görsel indiriliyor… ${i + 1}/${list.length}`);
      const r = await addRefFromUrl({ url: list[i], product, shopId: shop || null });
      if (r.id) {
        ok++;
        await analyze(r.id);
      } else bad.push(list[i]);
    }
    setUrl(bad.join("\n"));
    setMsg(`${ok} referans eklendi.` + (bad.length ? ` ${bad.length} adres eklenemedi (kutuda kaldı).` : ""));
    setBusy(false);
  };

  return (
    <section
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        uploadFiles([...e.dataTransfer.files]);
      }}
      className={"flex flex-col gap-3 rounded-xl border-2 border-dashed p-5 " + (over ? "border-accent bg-[#eef4ff]" : "border-line-strong bg-white")}
    >
      <h2 className="font-display text-base font-bold">➕ Referans ekle</h2>
      <p className="text-sm text-muted">
        Etsy&apos;de beğendiğin tişörtün <strong>ekran görüntüsünü al ve burada Ctrl+V</strong> yap — ya da görselleri buraya sürükle, birden çok dosya seç veya görsele sağ
        tıklayıp &quot;Resim adresini kopyala&quot; ile aldığın adresi yapıştır.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select value={product} onChange={(e) => setProduct(e.target.value)} className="h-10 rounded-lg border border-line-strong bg-white px-3 text-sm">
          {PRODUCTS.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>
        {shops.length > 0 && (
          <select value={shop} onChange={(e) => setShop(e.target.value)} className="h-10 rounded-lg border border-line-strong bg-white px-3 text-sm">
            {shops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="h-10 cursor-pointer rounded-lg bg-ink px-4 text-sm font-semibold text-white disabled:opacity-50">
          📁 Dosya seç
        </button>
        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => uploadFiles([...(e.target.files ?? [])])} />
      </div>
      <div className="flex flex-wrap gap-2">
        <textarea
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          rows={Math.min(6, Math.max(1, url.split("\n").length))}
          placeholder="Etsy ilan linki (etsy.com/listing/…) ya da görsel adresi — birden çok linki alt alta yapıştırabilirsin"
          className="min-h-10 min-w-0 flex-1 resize-y rounded-lg border border-line-strong px-3 py-2 text-sm"
        />
        <button type="button" disabled={busy || !url.trim()} onClick={fromUrl} className="h-10 cursor-pointer rounded-lg border border-line-strong px-4 text-sm font-semibold hover:border-ink disabled:opacity-50">
          {url.split(/[\s,]+/).filter((x) => /^https?:\/\//.test(x)).length > 1 ? `${url.split(/[\s,]+/).filter((x) => /^https?:\/\//.test(x)).length} adresten ekle` : "Adresten ekle"}
        </button>
      </div>
      {msg && <p className="text-sm font-semibold">{msg}</p>}
    </section>
  );
}
