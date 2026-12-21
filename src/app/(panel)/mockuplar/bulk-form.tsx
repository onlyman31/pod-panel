"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { createBrowser } from "@/lib/supabase/browser";
import { COLORS, colorFromName, colorFromRgb } from "@/lib/shirt-colors";
import { addBulkTemplate, refreshMockups } from "./actions";

const PRODUCTS = [
  { key: "tshirt", label: "Kısa kol tişört" },
  { key: "longsleeve", label: "Uzun kol tişört" },
  { key: "sweatshirt", label: "Sweatshirt" },
];
const KIND_TR: Record<string, string> = { katli: "Katlı", model: "Mankenli", duz: "Düz serili" };
const MAX_SIDE = 3000; // daha büyük fotoğraflar yüklemeden önce küçültülür (ayarlar da aynı oranda)
const POOL = 3;

type Cfg = { areas?: Record<string, unknown>[]; hide?: number[][][]; [k: string]: unknown };
type Row = {
  key: string;
  file: File;
  thumb: string;
  name: string; // şablon adı (alt klasördekiler klasör adıyla başlar)
  color: string;
  kind: string;
  cfg: Cfg | null;
  exists: boolean;
  skip: boolean;
  state: "" | "wait" | "run" | "ok" | "err";
  msg: string;
  id?: string;
  draft?: boolean;
};

const clean = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "_");

/** Mockup Studio ayarındaki piksel koordinatlarını yeni boya göre ölçekler */
function scaleCfg(cfg: Cfg, k: number): Cfg {
  if (k === 1) return cfg;
  const c = structuredClone(cfg);
  const sc = (v: unknown): unknown => (typeof v === "number" ? Math.round(v * k * 10) / 10 : Array.isArray(v) ? v.map(sc) : v);
  for (const a of c.areas ?? []) for (const key of ["rect", "collar", "corners", "quad"]) if (key in a) a[key] = sc(a[key]);
  if (Array.isArray(c.hide)) c.hide = sc(c.hide) as number[][][];
  return c;
}

async function centerColor(file: File): Promise<string> {
  try {
    const bmp = await createImageBitmap(file, { resizeWidth: 96, resizeHeight: 96 });
    const cv = document.createElement("canvas");
    cv.width = cv.height = 96;
    const x = cv.getContext("2d")!;
    x.drawImage(bmp, 0, 0);
    bmp.close();
    const d = x.getImageData(34, 34, 28, 28).data;
    const ch: number[][] = [[], [], []];
    for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) ch[j].push(d[i + j]);
    const med = ch.map((a) => a.sort((p, q) => p - q)[a.length >> 1]) as [number, number, number];
    return colorFromRgb(med);
  } catch {
    return "";
  }
}

export function BulkForm({ uid, existing }: { uid: string; existing: { product: string; name: string; color: string; kind: string }[] }) {
  const router = useRouter();
  const [product, setProduct] = useState("tshirt");
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const have = useMemo(() => new Map(existing.filter((e) => e.product === product).map((e) => [e.name, e])), [existing, product]);

  const pick = async (list: FileList | null) => {
    if (!list?.length) return;
    setNote("Dosyalar okunuyor…");
    const files = [...list];
    const rel = (f: File) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    // mockup_ayarlari.json: klasör başına ayar
    const cfgs = new Map<string, Record<string, Cfg>>();
    for (const f of files.filter((x) => x.name.toLowerCase() === "mockup_ayarlari.json")) {
      try {
        cfgs.set(rel(f).split("/").slice(0, -1).join("/"), JSON.parse(await f.text()));
      } catch {
        /* bozuk ayar dosyası yok sayılır */
      }
    }
    const imgs = files.filter((f) => /\.(jpe?g|png|webp)$/i.test(f.name));
    const out: Row[] = [];
    for (const f of imgs) {
      const parts = rel(f).split("/");
      const dir = parts.slice(0, -1).join("/");
      const sub = parts.length > 2 ? parts.slice(1, -1).join("_") : ""; // seçilen klasörün içindeki alt klasör
      const name = (sub ? sub + "_" : "") + f.name;
      const cfg = cfgs.get(dir)?.[f.name] ?? null;
      const lower = rel(f).toLowerCase();
      const lib = have.get(name);
      const kind = lib?.kind ? lib.kind : /manken|model/.test(lower) ? "model" : /folded|katl|kolyeli/.test(lower) ? "katli" : cfg ? (cfg.areas?.[0]?.folded ? "katli" : "model") : "katli";
      const color = lib?.color || colorFromName(f.name) || (await centerColor(f));
      const exists = !!lib;
      out.push({ key: rel(f), file: f, thumb: URL.createObjectURL(f), name, color, kind, cfg, exists, skip: exists, state: "", msg: "" });
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    setRows(out);
    setNote(`${out.length} fotoğraf · ${out.filter((r) => r.cfg).length} tanesinin baskı alanı ayarı hazır · ${out.filter((r) => r.exists).length} tanesi kütüphanede zaten var`);
  };

  const patch = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  const prepare = async (r: Row): Promise<{ blob: Blob; w: number; h: number; k: number; type: string }> => {
    const bmp = await createImageBitmap(r.file);
    const { width: w, height: h } = bmp;
    const k = Math.max(w, h) > MAX_SIDE ? MAX_SIDE / Math.max(w, h) : 1;
    if (k === 1) {
      bmp.close();
      return { blob: r.file, w, h, k, type: r.file.type || "image/jpeg" };
    }
    const cv = document.createElement("canvas");
    cv.width = Math.round(w * k);
    cv.height = Math.round(h * k);
    cv.getContext("2d")!.drawImage(bmp, 0, 0, cv.width, cv.height);
    bmp.close();
    const blob = await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("küçültülemedi"))), "image/jpeg", 0.92));
    return { blob, w: cv.width, h: cv.height, k, type: "image/jpeg" };
  };

  const uploadOne = async (r: Row) => {
    patch(r.key, { state: "run", msg: "" });
    try {
      const { blob, w, h, k, type } = await prepare(r);
      const base = clean(r.name).replace(/\.(png|webp)$/i, type === "image/jpeg" && k !== 1 ? ".jpg" : "$&");
      const path = `${uid}/templates/${product}/${base}`;
      const up = await createBrowser().storage.from("mockups").upload(path, blob, { upsert: true, contentType: type });
      if (up.error) throw new Error("dosya yüklenemedi");
      const res = await addBulkTemplate({ product, name: r.name, storagePath: path, color: r.color, kind: r.kind, w, h, cfg: r.cfg ? scaleCfg(r.cfg, k) : undefined });
      if (res.error || !res.id) throw new Error(res.error ?? "kaydedilemedi");
      patch(r.key, { state: "ok", id: res.id, draft: res.draft, msg: res.draft ? "çerçeve çizilecek" : "hazır" });
    } catch (e) {
      patch(r.key, { state: "err", msg: e instanceof Error ? e.message : "olmadı" });
    }
  };

  const run = async (only?: Row[]) => {
    const jobs = (only ?? rows).filter((r) => (overwrite || !r.skip) && r.state !== "ok" && r.color);
    if (!jobs.length) return setNote("Yüklenecek fotoğraf yok (rengi seçilmemiş ya da hepsi atlanıyor).");
    setBusy(true);
    for (const j of jobs) patch(j.key, { state: "wait", msg: "" });
    let i = 0;
    const worker = async () => {
      while (i < jobs.length) await uploadOne(jobs[i++]);
    };
    await Promise.all(Array.from({ length: Math.min(POOL, jobs.length) }, worker));
    await refreshMockups();
    setBusy(false);
    router.refresh();
  };

  const done = rows.filter((r) => r.state === "ok").length;
  const failed = rows.filter((r) => r.state === "err");
  const drafts = rows.filter((r) => r.state === "ok" && r.draft && r.id);
  const todo = rows.filter((r) => (overwrite || !r.skip) && r.state !== "ok").length;
  const noColor = rows.filter((r) => !r.color && (overwrite || !r.skip)).length;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4">
      <h2 className="font-display text-base font-bold">➕ Toplu mockup yükle</h2>
      <p className="text-sm text-muted">
        Klasörü ya da fotoğrafları seç. Renk dosya adından (yoksa fotoğraftaki tişörtten), tür klasör adından tahmin edilir; yanlış olanı listeden düzelt. Yanında{" "}
        <strong>mockup_ayarlari.json</strong> varsa baskı alanı da hazır gelir; olmayanların çerçevesini yüklemeden sonra sırayla çizersin.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select value={product} onChange={(e) => setProduct(e.target.value)} disabled={busy} className="h-10 rounded-lg border border-line-strong bg-white px-3 text-sm">
          {PRODUCTS.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>
        <label className={"flex h-10 cursor-pointer items-center rounded-lg px-4 text-sm font-semibold text-white " + (busy ? "bg-muted" : "bg-ink hover:bg-black")}>
          📁 Klasör seç
          <input type="file" multiple className="hidden" disabled={busy} {...{ webkitdirectory: "" }} onChange={(e) => pick(e.target.files)} />
        </label>
        <label className={"flex h-10 cursor-pointer items-center rounded-lg border border-line-strong px-4 text-sm font-semibold " + (busy ? "opacity-50" : "hover:border-ink")}>
          🖼 Fotoğrafları seç
          <input type="file" multiple accept=".jpg,.jpeg,.png,.webp,.json" className="hidden" disabled={busy} onChange={(e) => pick(e.target.files)} />
        </label>
        {rows.some((r) => r.exists) && (
          <label className="flex items-center gap-1.5 text-xs">
            <input type="checkbox" checked={overwrite} disabled={busy} onChange={(e) => setOverwrite(e.target.checked)} />
            Kütüphanede olanların üzerine yaz
          </label>
        )}
      </div>
      {note && <p className="text-xs text-muted">{note}</p>}

      {rows.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => run()} disabled={busy || !todo} className="h-10 cursor-pointer rounded-lg bg-accent px-5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
              {busy ? `Yükleniyor… ${done}/${done + todo}` : `${todo} fotoğrafı yükle`}
            </button>
            {busy && (
              <div className="h-2 w-60 overflow-hidden rounded bg-[#eef0f3]">
                <div className="h-full bg-accent transition-all" style={{ width: `${Math.round((done / Math.max(1, done + todo)) * 100)}%` }} />
              </div>
            )}
            {noColor > 0 && <span className="text-xs font-semibold text-warn">{noColor} fotoğrafın rengini seç</span>}
            {!busy && failed.length > 0 && (
              <button type="button" onClick={() => run(failed)} className="h-9 cursor-pointer rounded-lg border border-warn px-3 text-xs font-semibold text-warn">
                ↻ Olmayan {failed.length} tanesini tekrar dene
              </button>
            )}
            {!busy && drafts.length > 0 && (
              <Link href={`/mockuplar/${drafts[0].id}`} className="flex h-9 items-center rounded-lg bg-[#efe9ff] px-3 text-xs font-semibold text-[#5b3cc4]">
                ✏️ {drafts.length} şablonun çerçevesini çiz → ilkini aç
              </Link>
            )}
          </div>
          <ul className="grid max-h-[560px] grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2 overflow-y-auto pr-1">
            {rows.map((r) => (
              <li key={r.key} className={"flex flex-col gap-1 rounded-lg border p-1.5 text-[11px] " + (r.skip && !overwrite ? "border-line opacity-50" : r.state === "err" ? "border-warn" : r.state === "ok" ? "border-ok" : "border-line")}>
                <div className="relative aspect-square overflow-hidden rounded bg-[#f2f3f5]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={r.thumb} alt={r.name} loading="lazy" className="h-full w-full object-cover" />
                  {r.cfg && <span className="absolute left-1 top-1 rounded bg-ok-bg px-1 py-0.5 text-[9px] font-semibold text-ok">ayar hazır</span>}
                  {r.exists && <span className="absolute right-1 top-1 rounded bg-white/90 px-1 py-0.5 text-[9px] font-semibold">kütüphanede var</span>}
                  {r.state && (
                    <span className={"absolute inset-x-1 bottom-1 rounded px-1 py-0.5 text-center text-[10px] font-semibold " + (r.state === "ok" ? "bg-ok-bg text-ok" : r.state === "err" ? "bg-white text-warn" : "bg-white/90")}>
                      {r.state === "wait" ? "Sırada…" : r.state === "run" ? "⏳ Yükleniyor" : r.state === "ok" ? `✓ ${r.msg}` : `✕ ${r.msg}`}
                    </span>
                  )}
                </div>
                <span className="line-clamp-1 font-semibold" title={r.name}>
                  {r.name}
                </span>
                <div className="flex gap-1">
                  <select value={r.color} disabled={busy || r.state === "ok"} onChange={(e) => patch(r.key, { color: e.target.value })} className={"h-7 min-w-0 flex-1 rounded border bg-white px-1 " + (r.color ? "border-line-strong" : "border-warn")}>
                    <option value="">Renk?</option>
                    {COLORS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  <select value={r.kind} disabled={busy || r.state === "ok"} onChange={(e) => patch(r.key, { kind: e.target.value })} className="h-7 rounded border border-line-strong bg-white px-1">
                    {Object.entries(KIND_TR).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                {r.exists && !overwrite && (
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={!r.skip} disabled={busy} onChange={(e) => patch(r.key, { skip: !e.target.checked })} />
                    yine de yükle
                  </label>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
