"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createBrowser } from "@/lib/supabase/browser";
import { addPhotoTemplate } from "./actions";
import { COLORS } from "./template-row";

const PRODUCTS = [
  { key: "tshirt", label: "Kısa kol tişört" },
  { key: "longsleeve", label: "Uzun kol tişört" },
  { key: "sweatshirt", label: "Sweatshirt" },
];

/** Etsy'den alınmış boş mockup fotoğrafını ekler, sonra baskı alanı düzenleyicisini açar */
export function PhotoForm({ uid }: { uid: string }) {
  const [product, setProduct] = useState("tshirt");
  const [color, setColor] = useState("");
  const [kind, setKind] = useState("katli");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const router = useRouter();

  const run = async (f: File | undefined) => {
    if (!f) return;
    if (!color) return setMsg("Önce tişörtün rengini seç.");
    if (f.size > 25 * 1024 * 1024) return setMsg("Dosya 25 MB'tan büyük.");
    setBusy(true);
    setMsg("Yükleniyor…");
    try {
      const bmp = await createImageBitmap(f);
      const { width: w, height: h } = bmp;
      bmp.close();
      const clean = f.name.replace(/[^A-Za-z0-9._-]+/g, "_");
      const path = `${uid}/templates/${product}/${clean}`;
      const up = await createBrowser().storage.from("mockups").upload(path, f, { upsert: true, contentType: f.type || "image/jpeg" });
      if (up.error) throw new Error("Dosya yüklenemedi.");
      const r = await addPhotoTemplate({ product, name: f.name, storagePath: path, color, kind, w, h });
      if (r.error || !r.id) throw new Error(r.error ?? "Kaydedilemedi.");
      router.push(`/mockuplar/${r.id}`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Hata oluştu.");
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4">
      <h2 className="font-display text-base font-bold">➕ Fotoğraftan yeni şablon</h2>
      <p className="text-sm text-muted">
        Boş mockup fotoğrafını (JPG/PNG) seç; açılan ekranda baskı alanını fareyle çizip kaydet. Kaydedene kadar mockup üretiminde kullanılmaz.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select value={product} onChange={(e) => setProduct(e.target.value)} className="h-10 rounded-lg border border-line-strong bg-white px-3 text-sm">
          {PRODUCTS.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>
        <select value={color} onChange={(e) => setColor(e.target.value)} className="h-10 rounded-lg border border-line-strong bg-white px-3 text-sm">
          <option value="">Tişört rengi?</option>
          {COLORS.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select value={kind} onChange={(e) => setKind(e.target.value)} className="h-10 rounded-lg border border-line-strong bg-white px-3 text-sm">
          <option value="katli">Katlı</option>
          <option value="model">Modelli (mankende)</option>
          <option value="duz">Düz serili</option>
        </select>
        <label className={"flex h-10 cursor-pointer items-center rounded-lg px-4 text-sm font-semibold text-white " + (busy ? "bg-muted" : "bg-ink hover:bg-black")}>
          {busy ? "Yükleniyor…" : "📷 Fotoğrafı seç"}
          <input type="file" accept=".jpg,.jpeg,.png,.webp" className="hidden" disabled={busy} onChange={(e) => run(e.target.files?.[0])} />
        </label>
      </div>
      {msg && <p className="text-sm">{msg}</p>}
    </div>
  );
}
