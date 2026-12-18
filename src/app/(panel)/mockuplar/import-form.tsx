"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createBrowser } from "@/lib/supabase/browser";
import { addTemplate } from "./actions";

const PRODUCTS = [
  { key: "tshirt", label: "Kısa kol tişört" },
  { key: "longsleeve", label: "Uzun kol tişört" },
  { key: "sweatshirt", label: "Sweatshirt" },
];

export function ImportForm({ uid }: { uid: string }) {
  const [product, setProduct] = useState("tshirt");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const router = useRouter();

  const run = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const lines: string[] = [];
    const all = [...files];
    const json = all.find((f) => f.name.toLowerCase() === "mockup_ayarlari.json");
    if (!json) {
      setLog(["mockup_ayarlari.json dosyasını da seç (fotoğraflarla aynı klasörde)."]);
      setBusy(false);
      return;
    }
    let cfgs: Record<string, unknown> = {};
    try {
      cfgs = JSON.parse(await json.text());
    } catch {
      setLog(["mockup_ayarlari.json okunamadı."]);
      setBusy(false);
      return;
    }
    const supabase = createBrowser();
    for (const f of all.filter((x) => /\.(jpe?g|png|webp)$/i.test(x.name))) {
      const cfg = cfgs[f.name];
      if (!cfg) {
        lines.push(`${f.name}: ayarı yok, atlandı`);
        continue;
      }
      const path = `${uid}/templates/${product}/${f.name.replace(/[^A-Za-z0-9._-]+/g, "_")}`;
      const up = await supabase.storage.from("mockups").upload(path, f, { upsert: true, contentType: f.type || "image/jpeg" });
      if (up.error) {
        lines.push(`${f.name}: yüklenemedi`);
        continue;
      }
      const r = await addTemplate({ product, name: f.name, storagePath: path, cfg });
      lines.push(r.error ? r.error : `${f.name}: eklendi ✓`);
      setLog([...lines]);
    }
    setLog(lines);
    setBusy(false);
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4">
      <h2 className="font-display text-base font-bold">Mockup Studio klasöründen içe aktar</h2>
      <p className="text-sm text-muted">
        Klasördeki boş mockup fotoğraflarını ve yanındaki <strong>mockup_ayarlari.json</strong> dosyasını birlikte seç. Baskı alanı, yaka, açı,
        kırışıklık ve gizlenen alanlar Mockup Studio&apos;daki gibi aynen gelir.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <select value={product} onChange={(e) => setProduct(e.target.value)} className="h-10 rounded-lg border border-line-strong bg-white px-3 text-sm">
          {PRODUCTS.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>
        <label className="flex h-10 cursor-pointer items-center rounded-lg bg-ink px-4 text-sm font-semibold text-white hover:bg-black">
          {busy ? "Yükleniyor…" : "📁 Dosyaları seç"}
          <input type="file" multiple accept=".jpg,.jpeg,.png,.webp,.json" className="hidden" disabled={busy} onChange={(e) => run(e.target.files)} />
        </label>
      </div>
      {log.length > 0 && (
        <ul className="max-h-48 overflow-y-auto text-xs text-muted">
          {log.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
