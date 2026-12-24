"use client";

// Podbul'daki "Ürünü Eşle" + "Tasarım Editörü" akışının panel sürümü.
// Yerleşim L bedendeki baskı kutusuna göre ayarlanır; küçük bedende panel tasarımı göğüs genişliği oranında küçültür.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { DesignPicker, type PickedDesign } from "../../../eslemeler/design-picker";
import { PayBox } from "../../pay-box";
import { createBrowser } from "@/lib/supabase/browser";

type Product = {
  id: number;
  name: string;
  stockCode: string | null;
  categoryId: number;
  categoryName: string;
  printAreas: number[];
  colors: { id: number; name: string; hex: string | null }[];
  sizes: { id: number; name: string; short: string | null }[];
  artwork: { side: string; w: number; h: number }[];
};
export type Data = {
  ok: true;
  order: { id: string; podbulNo: string | null; receiptId: string; status: string | null; store: string | null };
  etsy: { name: string; address: string; isGift: boolean; giftMessage: string | null; quantity: number } | null;
  etsyErr: string | null;
  listing: { id: number | null; title: string; image: string | null; sku: string | null };
  variations: string[];
  catalog: Product[];
  pre: { productId: number | null; sizeId: number | null; colorId: number | null; sizeKey: string | null; factor: number };
  designs: { id: string; name: string }[];
};

const AREAS: Record<number, string> = { 0: "Ön", 1: "Arka", 2: "Ön ve Arka", 3: "Ön Cep", 4: "Ön Cep ve Arka" };
const CHEST: Record<string, number> = { S: 18.25, M: 20.25, L: 22, XL: 24, "2XL": 26, "3XL": 27.75, "4XL": 29.75 };
const sizeKey = (s: string) => {
  const t = ` ${s.toUpperCase()} `;
  if (/\b(4XL|XXXXL)\b/.test(t)) return "4XL";
  if (/\b(3XL|XXXL)\b/.test(t)) return "3XL";
  if (/\b(2XL|XXL)\b/.test(t)) return "2XL";
  if (/\b(XL|X-LARGE)\b/.test(t)) return "XL";
  if (/\b(L|LARGE)\b/.test(t)) return "L";
  if (/\b(M|MEDIUM)\b/.test(t)) return "M";
  if (/\b(S|SMALL)\b/.test(t)) return "S";
  return null;
};
const factorOf = (k: string | null) => (k && CHEST[k] < CHEST.L ? CHEST[k] / CHEST.L : 1);
const sel = "h-11 w-full rounded-lg border border-line-strong bg-white px-3 text-sm outline-none focus:border-accent disabled:bg-[#f3f4f6]";
const lbl = "mb-1.5 block text-[11.5px] font-bold uppercase tracking-wide text-muted";

export function EsleView({ id }: { id: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/siparis/esle?id=${encodeURIComponent(id)}`)
      .then((r) => r.json())
      .then((j) => live && (j.ok ? setD(j) : setErr(j.error ?? "Sipariş okunamadı.")))
      .catch(() => live && setErr("Sipariş okunamadı."));
    return () => {
      live = false;
    };
  }, [id]);

  if (err) return <p className="rounded-lg bg-warn-bg px-4 py-3 text-sm font-semibold text-warn">{err}</p>;
  if (!d) return <div className="rounded-2xl border border-line bg-white p-10 text-center text-sm text-muted">Sipariş, Etsy adresi ve Podbul kataloğu yükleniyor…</div>;
  return <Editor d={d} />;
}

export function Editor({ d }: { d: Data }) {
  const cats = useMemo(() => [...new Map(d.catalog.map((p) => [p.categoryId, p.categoryName])).entries()], [d.catalog]);
  const pre = d.catalog.find((p) => p.id === d.pre.productId) ?? null;
  const [catId, setCatId] = useState<number | null>(pre?.categoryId ?? null);
  const [productId, setProductId] = useState<number | null>(pre?.id ?? null);
  const [sizeId, setSizeId] = useState<number | null>(d.pre.sizeId);
  const [colorId, setColorId] = useState<number | null>(d.pre.colorId);
  const [area, setArea] = useState(0);
  const product = d.catalog.find((p) => p.id === productId) ?? null;
  const size = product?.sizes.find((s) => s.id === sizeId) ?? null;
  const color = product?.colors.find((c) => c.id === colorId) ?? null;
  const sk = size ? (sizeKey(size.name) ?? sizeKey(size.short ?? "")) : null;
  const factor = factorOf(sk);
  const [autoSize, setAutoSize] = useState(true);

  // Tasarım
  const [design, setDesign] = useState<{ kind: "drive"; id: string; name: string } | { kind: "upload"; path: string; url: string; name: string } | null>(d.designs[0] ? { kind: "drive", id: d.designs[0].id, name: d.designs[0].name } : null);
  const [picking, setPicking] = useState(false);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [upMsg, setUpMsg] = useState<string | null>(null);
  const designUrl = design ? (design.kind === "drive" ? `/api/drive/file-thumb?id=${encodeURIComponent(design.id)}&s=1200` : design.url) : null;

  // Yerleşim (L kutusuna göre): w = tasarım genişliği / kutu genişliği; top = üst kenar / kutu yüksekliği; cx = merkez / kutu genişliği
  const [place, setPlace] = useState({ w: 1, top: 0, cx: 0.5 });
  const art = product?.artwork.find((a) => /front/i.test(a.side)) ?? null;
  const ratio = art && art.w > 0 ? art.h / art.w : 16 / 14;
  const BOX_H = Math.round(BOX_W * ratio);
  const aspect = nat ? nat.h / nat.w : 1;
  const fillH = () => setPlace((p) => ({ ...p, w: Math.min(2, ratio / aspect), top: 0 }));
  const boxRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  // Görsel sayfa açılmadan yüklendiyse onLoad kaçabilir: boyutu buradan da oku
  useEffect(() => {
    const im = imgRef.current;
    if (im?.complete && im.naturalWidth && !nat) setNat({ w: im.naturalWidth, h: im.naturalHeight });
  }, [nat, designUrl]);
  const drag = useRef<{ x: number; y: number; cx: number; top: number } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, cx: place.cx, top: place.top };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const dx = (e.clientX - drag.current.x) / BOX_W;
    const dy = (e.clientY - drag.current.y) / BOX_H;
    setPlace((p) => ({ ...p, cx: Math.round((drag.current!.cx + dx) * 1000) / 1000, top: Math.round((drag.current!.top + dy) * 1000) / 1000 }));
  };
  const onUp = () => (drag.current = null);

  // Bedene göre küçülmüş hali (önizlemede kesik çizgiyle de gösterilir)
  const f = autoSize ? factor : 1;
  const dw = BOX_W * place.w * f;
  const dh = dw * aspect;
  const dl = BOX_W * place.cx - dw / 2;
  const dt = BOX_H * place.top;
  // Baskıdaki çözünürlük tahmini: kaynak piksel ÷ basılan inç (kutu 14 inç genişlik varsayımı). Drive önizlemesi küçük olduğu için gerçek dosyadan hesaplanır; burada sadece yaklaşık.
  const inches = 14 * place.w * f;

  const upload = async (file: File) => {
    setUpMsg("Yükleniyor…");
    const sb = createBrowser();
    const { data: u } = await sb.auth.getUser();
    if (!u.user) return setUpMsg("Giriş yapılmamış.");
    const ext = file.type.includes("png") ? "png" : "jpg";
    const path = `${u.user.id}/siparis/kaynak-${Date.now()}.${ext}`;
    const up = await sb.storage.from("designs").upload(path, file, { contentType: file.type });
    if (up.error) return setUpMsg("Yüklenemedi.");
    setNat(null);
    setDesign({ kind: "upload", path, url: URL.createObjectURL(file), name: file.name });
    setUpMsg(null);
  };

  const [busy, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; error?: string; podbulId?: string; dpi?: number; factor?: number } | null>(null);
  const ready = !!(product && size && color && design && d.etsy);
  const send = () =>
    start(async () => {
      setRes(null);
      const r = await fetch("/api/siparis/esle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: d.order.id,
          productId,
          colorId,
          sizeId,
          printArea: area,
          design: design?.kind === "drive" ? { driveId: design.id } : { storagePath: design?.kind === "upload" ? design.path : undefined },
          place,
          autoSize,
          confirm: true,
        }),
      })
        .then((x) => x.json())
        .catch(() => ({ ok: false, error: "Sunucuya ulaşılamadı." }));
      setRes(r);
      setConfirm(false);
    });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <Link href="/siparisler" className="hover:text-accent">Siparişler</Link> › <span>#{d.order.receiptId}</span> › <b className="text-ink">Ürünü eşle</b>
      </div>
      <h1 className="font-display text-[28px] font-bold">Ürünü eşle ve tasarımı yerleştir</h1>
      {d.etsyErr && <p className="rounded-lg bg-warn-bg px-4 py-2.5 text-sm font-semibold text-warn">Etsy siparişi okunamadı: {d.etsyErr}</p>}

      <div className="grid items-start gap-5 xl:grid-cols-[300px_minmax(0,1fr)_320px]">
        {/* Sipariş ürünü */}
        <section className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4">
          <div className={lbl}>🛍 Sipariş ürünü</div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {d.listing.image && <img src={d.listing.image} alt="" className="w-full rounded-xl object-cover" />}
          <div className="text-[13px] font-semibold leading-snug">{d.listing.title}</div>
          <div className="flex flex-wrap gap-1.5">
            {d.variations.map((v) => (
              <span key={v} className="rounded-full bg-[#eef1fb] px-2.5 py-1 text-[11.5px] font-semibold text-[#3b4a8a]">{v}</span>
            ))}
          </div>
          {d.etsy && (
            <div className="rounded-lg bg-[#f7f8fa] p-2.5 text-[12px] leading-relaxed text-muted">
              <b className="text-ink">{d.etsy.name}</b>
              <br />
              {d.etsy.address}
              {d.etsy.isGift && <><br />🎁 Hediye{d.etsy.giftMessage ? `: ${d.etsy.giftMessage}` : ""}</>}
            </div>
          )}
        </section>

        {/* Editör */}
        <section className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-white p-4">
          <div className="relative" style={{ width: SHIRT_W, height: SHIRT_H }}>
            <Shirt long={!!product && /6014|long/i.test(product.name)} color={color?.hex ?? "#d9d9d9"} />
            <div ref={boxRef} className="absolute overflow-hidden border-2 border-dashed border-white/80" style={{ left: BOX_LEFT, top: BOX_TOP, width: BOX_W, height: BOX_H, boxShadow: "0 0 0 1px rgba(0,0,0,.25)" }}>
              {designUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  ref={imgRef}
                  src={designUrl}
                  alt=""
                  draggable={false}
                  onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                  onPointerDown={onDown}
                  onPointerMove={onMove}
                  onPointerUp={onUp}
                  className="absolute cursor-move select-none"
                  style={{ left: dl, top: dt, width: dw, height: dh }}
                />
              )}
              {f < 1 && <div className="pointer-events-none absolute border border-dashed border-[#f59e0b]" style={{ left: BOX_W * place.cx - (BOX_W * place.w) / 2, top: dt, width: BOX_W * place.w, height: BOX_W * place.w * aspect }} />}
            </div>
          </div>
          <div className="text-[12px] text-muted">Kesik çizgili kutu Podbul&apos;un baskı alanı (L bedene göre). Tasarımı sürükleyerek taşı.</div>

          <div className="grid w-full max-w-[520px] grid-cols-2 gap-2">
            <label className="col-span-2 flex items-center gap-3 text-[12.5px] font-semibold">
              Boyut
              <input type="range" min={0.2} max={1.4} step={0.01} value={place.w} onChange={(e) => setPlace((p) => ({ ...p, w: Number(e.target.value) }))} className="flex-1" />
              <span className="w-14 text-right tabular-nums">{Math.round(place.w * 100)}%</span>
            </label>
            <button type="button" onClick={() => setPlace((p) => ({ ...p, w: 1, cx: 0.5 }))} className="h-9 cursor-pointer rounded-lg border border-line-strong text-[12.5px] font-semibold hover:border-accent">↔ Genişliği doldur</button>
            <button type="button" onClick={fillH} disabled={!nat} className="h-9 cursor-pointer rounded-lg border border-line-strong text-[12.5px] font-semibold hover:border-accent disabled:opacity-50">↕ Yüksekliği doldur</button>
            <button type="button" onClick={() => setPlace((p) => ({ ...p, top: 0 }))} className="h-9 cursor-pointer rounded-lg border border-line-strong text-[12.5px] font-semibold hover:border-accent">⤒ Üste yasla</button>
            <button type="button" onClick={() => setPlace((p) => ({ ...p, cx: 0.5 }))} className="h-9 cursor-pointer rounded-lg border border-line-strong text-[12.5px] font-semibold hover:border-accent">⇹ Yatay ortala</button>
          </div>
          {sk && factor < 1 && (
            <label className="flex w-full max-w-[520px] items-start gap-2 rounded-lg bg-[#fff7e6] p-2.5 text-[12.5px] text-[#7a5a0a]">
              <input type="checkbox" checked={autoSize} onChange={(e) => setAutoSize(e.target.checked)} className="mt-0.5" />
              <span>
                <b>Bedene göre küçült ({sk}): %{Math.round(factor * 100)}</b> · Podbul&apos;un kutusu L bedene göre. {sk} göğüs genişliği {CHEST[sk]}&quot;, L {CHEST.L}&quot;; tasarım bu oranda küçülür, üst kenar ve orta hizası aynı kalır. Turuncu kesik çizgi L bedendeki boyutu gösterir.
              </span>
            </label>
          )}
          <div className="text-[11.5px] text-muted">Baskıda yaklaşık genişlik: {inches.toFixed(1)} inç · dosya 300 DPI olarak hazırlanır</div>
        </section>

        {/* Seçimler */}
        <section className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4">
          <div className={lbl}>🔗 Katalog ile eşleştir</div>
          <div>
            <span className={lbl}>Kategori</span>
            <select className={sel} value={catId ?? ""} onChange={(e) => { setCatId(Number(e.target.value) || null); setProductId(null); setSizeId(null); setColorId(null); }}>
              <option value="">Kategori seç</option>
              {cats.map(([cid, n]) => <option key={cid} value={cid}>{n}</option>)}
            </select>
          </div>
          <div>
            <span className={lbl}>Ürün</span>
            <select className={sel} value={productId ?? ""} disabled={!catId} onChange={(e) => { setProductId(Number(e.target.value) || null); setSizeId(null); setColorId(null); }}>
              <option value="">Ürün seç</option>
              {d.catalog.filter((p) => p.categoryId === catId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className={lbl}>Beden</span>
              <select className={sel} value={sizeId ?? ""} disabled={!product} onChange={(e) => setSizeId(Number(e.target.value) || null)}>
                <option value="">Seç</option>
                {product?.sizes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <span className={lbl}>Renk</span>
              <select className={sel} value={colorId ?? ""} disabled={!product} onChange={(e) => setColorId(Number(e.target.value) || null)}>
                <option value="">Seç</option>
                {product?.colors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </div>
          <div>
            <span className={lbl}>Baskı alanı</span>
            <select className={sel} value={area} disabled={!product} onChange={(e) => setArea(Number(e.target.value))}>
              {(product?.printAreas ?? [0]).map((a) => <option key={a} value={a} disabled={a !== 0}>{AREAS[a] ?? a}{a !== 0 ? " (yakında)" : ""}</option>)}
            </select>
          </div>

          <div className="mt-1 border-t border-line pt-3">
            <div className={lbl}>🎨 Tasarım</div>
            {design ? (
              <div className="flex items-center gap-2 rounded-lg border border-line p-2 text-[12px]">
                <span className="line-clamp-2 min-w-0 flex-1 break-all font-semibold">{design.name}</span>
                <button type="button" onClick={() => setPicking(true)} className="cursor-pointer text-accent">değiştir</button>
              </div>
            ) : (
              <p className="text-[12px] text-muted">Drive&apos;da otomatik bulunamadı. Aşağıdan ara ya da bilgisayardan yükle.</p>
            )}
            {d.designs.length > 1 && !picking && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {d.designs.slice(0, 8).map((x) => (
                  <button key={x.id} type="button" title={x.name} onClick={() => { setNat(null); setDesign({ kind: "drive", id: x.id, name: x.name }); }} className={"cursor-pointer rounded-md border p-0.5 " + (design?.kind === "drive" && design.id === x.id ? "border-accent" : "border-line")}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/drive/file-thumb?id=${encodeURIComponent(x.id)}&s=120`} alt="" className="h-12 w-12 rounded object-contain" />
                  </button>
                ))}
              </div>
            )}
            {picking && <div className="mt-2"><DesignPicker onPick={(p: PickedDesign) => { setNat(null); setDesign({ kind: "drive", id: p.id, name: p.name }); setPicking(false); }} onCancel={() => setPicking(false)} /></div>}
            <label className="mt-2 flex h-9 cursor-pointer items-center justify-center rounded-lg border border-dashed border-line-strong text-[12.5px] font-semibold text-muted hover:border-accent hover:text-accent">
              ⬆ Bilgisayardan yükle
              <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            </label>
            {upMsg && <p className="mt-1 text-[12px] text-muted">{upMsg}</p>}
          </div>

          <div className="mt-1 border-t border-line pt-3">
            {res?.ok ? (
              <div className="flex flex-col gap-2">
                <div className="rounded-lg bg-ok-bg px-3 py-2 text-[12.5px] font-semibold text-ok">
                  ✓ Sipariş Podbul&apos;da açıldı (Oluşturuldu). Para çekilmedi.
                  {res.dpi ? <span className="block font-normal">Baskı çözünürlüğü: {res.dpi} DPI{res.dpi < 250 ? " · düşük, kontrol et" : ""}</span> : null}
                </div>
                <PayBox orderId={res.podbulId!} productCost={null} />
              </div>
            ) : (
              <>
                {res && !res.ok && <p className="mb-2 rounded-lg bg-warn-bg px-3 py-2 text-[12.5px] font-semibold text-warn">{res.error}</p>}
                {!confirm ? (
                  <button type="button" disabled={!ready || busy} onClick={() => setConfirm(true)} className="h-11 w-full cursor-pointer rounded-lg bg-accent text-sm font-semibold text-white hover:brightness-105 disabled:opacity-50">
                    Kaydet ve Podbul&apos;a gönder
                  </button>
                ) : (
                  <div className="flex flex-col gap-2 rounded-lg border border-accent bg-[#f3f7ff] p-3 text-[12.5px]">
                    <b>Podbul&apos;da sipariş açılsın mı?</b>
                    <span>{product?.name} · {size?.name} · {color?.name} · {AREAS[area]}{f < 1 ? ` · tasarım %${Math.round(f * 100)}` : ""}</span>
                    <span className="text-muted">Sipariş &quot;Oluşturuldu&quot; olarak düşer, para çekilmez. Ödeme bir sonraki adımda kargo seçince ve sen onaylayınca yapılır.</span>
                    <div className="flex gap-2">
                      <button type="button" disabled={busy} onClick={send} className="h-9 flex-1 cursor-pointer rounded-lg bg-accent font-semibold text-white disabled:opacity-60">{busy ? "Hazırlanıyor…" : "Evet, gönder"}</button>
                      <button type="button" disabled={busy} onClick={() => setConfirm(false)} className="h-9 cursor-pointer rounded-lg border border-line-strong px-3 font-semibold">Vazgeç</button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

// Podbul editörünün tişört çizimiyle aynı ölçüler (Podbul ekranındaki piksel koordinatları; baskı kutusu x 1022–1522, y 427–997)
const VB = { x: 750, y: 185, w: 1035, h: 1065 };
const SHIRT_W = 640;
const K = SHIRT_W / VB.w;
const SHIRT_H = Math.round(VB.h * K);
const BOX_W = Math.round(500 * K);
const BOX_LEFT = Math.round((1268 - VB.x) * K - BOX_W / 2);
const BOX_TOP = Math.round((427 - VB.y) * K);

type Pt = [number, number];
// Sol yarı: [komut, noktalar]; sağ yarı ayna (x → 2536 - x)
const LONG: [string, Pt[]][] = [
  ["C", [[1060, 215], [980, 250], [930, 290]]],
  ["C", [[900, 320], [880, 360], [860, 430]]],
  ["L", [[790, 700]]],
  ["C", [[770, 760], [765, 800], [765, 840]]],
  ["L", [[790, 1237]]],
  ["L", [[920, 1207]]],
  ["L", [[932, 840]]],
  ["C", [[935, 820], [942, 805], [950, 798]]],
  ["L", [[947, 1237]]],
];
const TEE: [string, Pt[]][] = [
  ["C", [[1060, 215], [980, 250], [930, 290]]],
  ["C", [[880, 330], [815, 430], [758, 575]]],
  ["L", [[885, 655]]],
  ["C", [[915, 625], [935, 605], [950, 590]]],
  ["L", [[947, 1237]]],
];
function shirtPath(half: [string, Pt[]][]) {
  const m = (p: Pt): Pt => [2536 - p[0], p[1]];
  let d = "M1160 198";
  for (const [c, pts] of half) d += ` ${c}${pts.map((p) => p.join(" ")).join(" ")}`;
  // sağ yarı: aynı noktalar ters sırayla (eğri kontrol noktaları da ters)
  const flat: { c: string; pts: Pt[]; end: Pt }[] = [];
  let prev: Pt = [1160, 198];
  for (const [c, pts] of half) {
    flat.push({ c, pts, end: prev });
    prev = pts[pts.length - 1];
  }
  d += ` L${m(prev).join(" ")}`;
  for (let k = flat.length - 1; k >= 0; k--) {
    const { c, pts, end } = flat[k];
    if (c === "C") d += ` C${m(pts[1]).join(" ")} ${m(pts[0]).join(" ")} ${m(end).join(" ")}`;
    else d += ` L${m(end).join(" ")}`;
  }
  return d + " Z";
}
const LONG_D = shirtPath(LONG);
const TEE_D = shirtPath(TEE);

function Shirt({ long, color }: { long: boolean; color: string }) {
  return (
    <svg viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`} className="absolute inset-0 h-full w-full">
      <path d={long ? LONG_D : TEE_D} fill={color} stroke="#1f2430" strokeWidth="2.5" strokeLinejoin="round" />
      {/* yaka */}
      <ellipse cx="1268" cy="284" rx="138" ry="87" fill={color} stroke="#1f2430" strokeWidth="2.5" />
      <ellipse cx="1268" cy="272" rx="116" ry="70" fill={color} stroke="#1f2430" strokeWidth="2.5" />
      <ellipse cx="1268" cy="272" rx="116" ry="70" fill="#000" opacity=".14" />
      <path d="M1160 205 Q1268 225 1376 205" fill="none" stroke="#1f2430" strokeWidth="2" opacity=".6" />
      {/* etek ve manşet çizgileri */}
      <line x1="949" y1="1213" x2="1587" y2="1213" stroke="#1f2430" strokeWidth="2" opacity=".5" />
      {long && (
        <>
          <line x1="787" y1="1212" x2="918" y2="1188" stroke="#1f2430" strokeWidth="2" opacity=".5" />
          <line x1="1749" y1="1212" x2="1618" y2="1188" stroke="#1f2430" strokeWidth="2" opacity=".5" />
        </>
      )}
    </svg>
  );
}
