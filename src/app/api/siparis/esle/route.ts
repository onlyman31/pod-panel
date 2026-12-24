// Panelden sipariş eşleme (Podbul'daki "Ürünü Eşle" + "Tasarım Editörü" akışının aynısı):
// GET: siparişin bilgileri, Etsy'deki varyasyon ve adres, katalogdaki ürünler, Drive'da tasarım önerileri
// POST: yerleşimi baskı dosyasına işler (300 DPI), Podbul'da siparişi "Oluşturuldu" olarak açar. PARA ÇEKİLMEZ;
//       ödeme Siparişler sayfasındaki "Kargo seç ve öde" ile, senin onayınla yapılır.
import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { createClient, getAuth } from "@/lib/supabase/server";
import { createOrder, getCatalog, getOrder, PodbulError, type CatalogProduct } from "@/lib/podbul";
import { etsyFetch } from "@/lib/etsy";
import { downloadFile, searchDesignsWide, FILE_ID_RE } from "@/lib/drive";

export const maxDuration = 300;

/** Comfort Colors 1717 / 6014 göğüs genişliği (inç). Podbul'un baskı kutusu L bedene göre; küçük bedende tasarım bu oranda küçülür. */
const CHEST: Record<string, number> = { S: 18.25, M: 20.25, L: 22, XL: 24, "2XL": 26, "3XL": 27.75, "4XL": 29.75 };
const sizeKey = (s: string) => {
  const t = s.toUpperCase().replace(/\s+/g, " ");
  if (/\b(4XL|XXXXL)\b/.test(t)) return "4XL";
  if (/\b(3XL|XXXL)\b/.test(t)) return "3XL";
  if (/\b(2XL|XXL)\b/.test(t)) return "2XL";
  if (/\b(XL|X-LARGE|EXTRA LARGE)\b/.test(t)) return "XL";
  if (/\b(L|LARGE)\b/.test(t)) return "L";
  if (/\b(M|MEDIUM)\b/.test(t)) return "M";
  if (/\b(S|SMALL)\b/.test(t)) return "S";
  return null;
};
/** L'ye göre küçültme oranı (L ve üstü 1) */
const sizeFactor = (k: string | null) => (k && CHEST[k] && CHEST[k] < CHEST.L ? CHEST[k] / CHEST.L : 1);

type Receipt = {
  receipt_id: number;
  name: string;
  first_line: string;
  second_line: string | null;
  city: string;
  state: string | null;
  zip: string;
  country_iso: string;
  buyer_email: string | null;
  is_gift: boolean;
  gift_message: string | null;
  transactions: { transaction_id: number; listing_id: number; title: string; quantity: number; sku: string | null; variations: { formatted_name: string; formatted_value: string }[] }[];
};

const trimProduct = (p: CatalogProduct) => ({
  id: p.id,
  name: /DTF/i.test(p.name) ? p.name : /comfort colors/i.test(p.name) ? `${p.name} (DTG)` : p.name,
  stockCode: p.stockCode,
  categoryId: p.categoryId,
  categoryName: p.categoryName,
  printAreas: p.printAreas ?? [0],
  colors: (p.colors ?? []).map((c) => ({ id: c.id, name: c.name, hex: c.colorHexCode })),
  sizes: (p.sizes ?? []).map((s) => ({ id: s.id, name: s.name, short: s.shortName })),
  artwork: (p.artworkSizes ?? []).map((a) => ({ side: a.side, w: a.printAreaWidthPx, h: a.printAreaHeightPx })),
});

export async function GET(req: NextRequest) {
  if (!(await getAuth())) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id") ?? "";
  try {
    const supabase = await createClient();
    const order = await getOrder(id);
    const receiptId = order.orderIdFromMarketPlace ?? "";
    // Etsy siparişi: adres, varyasyon, ilan başlığı
    let receipt: Receipt | null = null;
    let etsyErr: string | null = null;
    try {
      const { data: c } = await supabase.from("etsy_oauth").select("shop_id").maybeSingle();
      receipt = await etsyFetch<Receipt>(`/shops/${c?.shop_id}/receipts/${encodeURIComponent(receiptId)}`);
    } catch (e) {
      etsyErr = e instanceof Error ? e.message : "Etsy siparişi okunamadı.";
    }
    const tx = receipt?.transactions?.[0] ?? null;
    const variations = tx?.variations?.map((v) => `${v.formatted_name}: ${v.formatted_value}`) ?? (order.expense?.expenseItems ?? []).flatMap((it) => (it.options ?? []).map((o) => `${o.name}: ${o.value}`));
    const varText = variations.join(" · ");
    const { data: lst } = tx?.listing_id ? await supabase.from("shop_listings").select("listing_id, title, image_url, sku").eq("listing_id", tx.listing_id).maybeSingle() : { data: null };
    const title = (lst?.title as string) ?? tx?.title ?? "";

    // Katalog: Comfort Colors ürünleri üstte (1717, 6014)
    const cat = (await getCatalog()).map(trimProduct);
    const rank = (p: { name: string; stockCode: string | null }) => (/1717|6014/.test(p.name + p.stockCode) ? 2 : 0) + (/DTF/i.test(p.name + p.stockCode) ? 0 : 1);
    cat.sort((a, b) => rank(b) - rank(a));

    // Ön seçim: uzun kollu mu, beden, renk (Etsy varyasyonundan)
    const longSleeve = /long\s*sleeve|uzun/i.test(varText);
    // Ercan DTG baskı kullanıyor: adında "DTF" geçmeyen sürüm önce
    const want = longSleeve ? /6014/ : /1717/;
    const product = cat.find((p) => want.test(p.name + (p.stockCode ?? "")) && !/DTF/i.test(p.name + (p.stockCode ?? ""))) ?? cat.find((p) => want.test(p.name + (p.stockCode ?? ""))) ?? null;
    const sk = sizeKey(varText.replace(/comfort colors|long sleeve|t-?shirt/gi, " "));
    const size = product?.sizes.find((s) => sizeKey(s.name) === sk || sizeKey(s.short ?? "") === sk) ?? null;
    const color = product?.colors.slice().sort((a, b) => b.name.length - a.name.length).find((c) => new RegExp(`\\b${c.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(varText)) ?? null;

    // Drive'da tasarım önerisi: başlığın ayırt edici kelimeleri tek tek aranır, dosya adı en çok kelimeyi tutan öne gelir
    const STOP = new Set(["comfort", "colors", "shirt", "shirts", "tee", "tees", "tshirt", "gift", "gifts", "vintage", "for", "and", "the", "with", "present", "graphic", "lover", "owner", "cute", "funny", "sleeve", "long", "unisex", "women", "men", "womens", "mens"]);
    const allWords = [...new Set(title.toLowerCase().replace(/®|™/g, " ").split(/[^a-z0-9']+/).filter((w) => w.length > 2 && !STOP.has(w)))];
    const norm = (n: string) => " " + n.toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9']+/g, " ") + " ";
    const pool = new Map<string, { id: string; name: string; score: number; t: number }>();
    let hits: Awaited<ReturnType<typeof searchDesignsWide>> = [];
    try {
      hits = await searchDesignsWide(allWords.slice(0, 8));
    } catch {
      hits = [];
    }
    // Az dosyada geçen kelime daha ayırt edici (ör. "valentine" > "australian"); klasör adı da sayılır (ör. Valentine_2026-12-20)
    const docs = hits.map((h) => ({ h, n: norm(h.name), f: norm(h.folder) }));
    const df = new Map(allWords.map((w) => [w, docs.filter((d) => d.n.includes(` ${w}`) || d.f.includes(` ${w}`)).length]));
    for (const { h, n, f } of docs) {
      let score = 0;
      for (const w of allWords) {
        const wt = 1 + 3 / Math.max(1, df.get(w) ?? 1);
        if (n.includes(` ${w}`)) score += wt;
        else if (f.includes(` ${w}`)) score += wt * 0.8;
      }
      if (/mockup|preview|onizleme|önizleme/i.test(h.name)) score -= 3;
      pool.set(h.id, { id: h.id, name: h.name, score, t: Date.parse(h.modifiedTime ?? "") || 0 });
    }
    const designs = [...pool.values()].filter((d) => d.score > 0).sort((a, b) => b.score - a.score || b.t - a.t).slice(0, 12).map((d) => ({ id: d.id, name: d.name }));

    // 1) Bu ilan için daha önce seçilen tasarım  2) İlan panelden yüklendiyse kendi tasarımı
    let known: { kind: "drive"; id: string; name: string; source: string } | { kind: "upload"; path: string; url: string; name: string; source: string } | null = null;
    if (tx?.listing_id) {
      const { data: ld } = await supabase.from("listing_designs").select("drive_id, storage_path, name").eq("listing_id", tx.listing_id).maybeSingle();
      if (ld?.drive_id) known = { kind: "drive", id: ld.drive_id as string, name: (ld.name as string) || "Kayıtlı tasarım", source: "Bu ilan için daha önce seçtiğin tasarım" };
      else if (ld?.storage_path) {
        const { data: su } = await supabase.storage.from("designs").createSignedUrl(ld.storage_path as string, 3600);
        if (su?.signedUrl) known = { kind: "upload", path: ld.storage_path as string, url: su.signedUrl, name: (ld.name as string) || "Kayıtlı tasarım", source: "Bu ilan için daha önce seçtiğin tasarım" };
      }
      if (!known) {
        const { data: dz } = await supabase.from("designs").select("storage_path, concept").eq("etsy->>listingId", String(tx.listing_id)).not("storage_path", "is", null).limit(1).maybeSingle();
        if (dz?.storage_path) {
          const { data: su } = await supabase.storage.from("designs").createSignedUrl(dz.storage_path as string, 3600);
          if (su?.signedUrl) known = { kind: "upload", path: dz.storage_path as string, url: su.signedUrl, name: (dz.concept as string) || "Panelde üretilen tasarım", source: "Bu ilan panelden yüklendi, tasarımı panelde" };
        }
      }
    }

    return NextResponse.json({
      known,
      ok: true,
      order: { id: order.id, podbulNo: order.podbulOrderId, receiptId, status: order.orderStatus, store: order.storeName },
      etsy: receipt
        ? { name: receipt.name, address: [receipt.first_line, receipt.second_line, `${receipt.city} ${receipt.state ?? ""} ${receipt.zip}`, receipt.country_iso].filter(Boolean).join(", "), isGift: receipt.is_gift, giftMessage: receipt.gift_message, quantity: tx?.quantity ?? 1 }
        : null,
      etsyErr,
      listing: { id: tx?.listing_id ?? null, title, image: (lst?.image_url as string) ?? null, sku: (lst?.sku as string) ?? tx?.sku ?? null },
      variations,
      catalog: cat,
      pre: { productId: product?.id ?? null, sizeId: size?.id ?? null, colorId: color?.id ?? null, sizeKey: sk, factor: sizeFactor(sk) },
      designs,
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof PodbulError ? e.message : e instanceof Error ? e.message : "Hata" });
  }
}

type Body = {
  id: string;
  productId: number;
  colorId: number;
  sizeId: number;
  printArea: number;
  design: { driveId?: string; storagePath?: string };
  listingId?: number | null;
  designName?: string;
  /** Yerleşim, L bedendeki baskı kutusuna göre: tasarım genişliği kutu genişliğinin oranı (1 = tam genişlik), üst kenar ve merkez (kutuya oranla) */
  place: { w: number; top: number; cx: number };
  autoSize: boolean;
  confirm: boolean;
};

export async function POST(req: NextRequest) {
  const me = await getAuth();
  if (!me) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as Body | null;
  if (!b?.id || !b.productId || !b.colorId || !b.sizeId) return NextResponse.json({ ok: false, error: "Ürün, renk ve beden seçilmeli." });
  if (!b.confirm) return NextResponse.json({ ok: false, error: "Onay yok." });
  try {
    const supabase = await createClient();
    const order = await getOrder(b.id);
    if (order.orderStatus !== "ExternalOrder") return NextResponse.json({ ok: false, error: `Bu sipariş "Eşleme bekliyor" durumunda değil (${order.orderStatus}). İkinci kez gönderilmez.` });
    const receiptId = order.orderIdFromMarketPlace ?? "";
    // Aynı Etsy siparişi için panelden daha önce sipariş açılmış mı? (çift sipariş olmasın)
    const { data: prev } = await supabase.from("podbul_panel_orders").select("podbul_id").eq("receipt_id", receiptId).maybeSingle();
    if (prev) return NextResponse.json({ ok: false, error: `Bu Etsy siparişi için panelden zaten sipariş açılmış (Podbul: ${prev.podbul_id}). İkinci kez gönderilmez.` });

    const product = (await getCatalog()).find((p) => p.id === b.productId);
    if (!product) return NextResponse.json({ ok: false, error: "Ürün katalogda bulunamadı." });
    const size = (product.sizes ?? []).find((s) => s.id === b.sizeId);
    const color = (product.colors ?? []).find((c) => c.id === b.colorId);
    if (!size || !color) return NextResponse.json({ ok: false, error: "Renk ya da beden bu ürüne ait değil." });

    // Tasarım dosyası
    let src: Buffer;
    if (b.design.driveId && FILE_ID_RE.test(b.design.driveId)) src = await downloadFile(b.design.driveId);
    else if (b.design.storagePath && b.design.storagePath.startsWith(`${me.id}/`)) {
      const { data, error } = await supabase.storage.from("designs").download(b.design.storagePath);
      if (error || !data) return NextResponse.json({ ok: false, error: "Yüklenen tasarım okunamadı." });
      src = Buffer.from(await data.arrayBuffer());
    } else return NextResponse.json({ ok: false, error: "Tasarım seçilmedi." });

    // Baskı dosyası: Podbul'un kutusuyla aynı oran, 300 DPI. Kutu ölçüsü katalogdan (yoksa 14×16 inç).
    const art = (product.artworkSizes ?? []).find((a) => /front/i.test(a.side)) ?? null;
    const ratio = art && art.printAreaWidthPx > 0 && art.printAreaHeightPx > 0 ? art.printAreaHeightPx / art.printAreaWidthPx : 16 / 14;
    const W = 4200;
    const H = Math.round(W * ratio);
    const meta = await sharp(src).metadata();
    const sw = meta.width ?? 0;
    const sh = meta.height ?? 0;
    if (!sw || !sh) return NextResponse.json({ ok: false, error: "Tasarım görseli okunamadı." });
    const f = b.autoSize ? sizeFactor(sizeKey(size.name) ?? sizeKey(size.shortName ?? "")) : 1;
    const w = Math.max(50, Math.round(W * Math.min(2, Math.max(0.05, b.place.w)) * f));
    const h = Math.round((w * sh) / sw);
    const left = Math.round(W * b.place.cx - w / 2);
    const top = Math.round(H * b.place.top);
    // Kutunun dışına taşan kısım kesilir (Podbul da kutu dışını basmaz)
    const scaled = await sharp(src).resize(w, h, { kernel: "lanczos3" }).png().toBuffer();
    const cx0 = Math.max(0, -left), cy0 = Math.max(0, -top);
    const cw = Math.min(w - cx0, W - Math.max(0, left)), ch = Math.min(h - cy0, H - Math.max(0, top));
    if (cw <= 0 || ch <= 0) return NextResponse.json({ ok: false, error: "Tasarım baskı kutusunun dışında kalıyor." });
    const piece = await sharp(scaled).extract({ left: cx0, top: cy0, width: cw, height: ch }).png().toBuffer();
    const png = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: piece, left: Math.max(0, left), top: Math.max(0, top) }])
      .withMetadata({ density: 300 })
      .png()
      .toBuffer();
    // Tasarımın baskıdaki gerçek çözünürlüğü: kaynak piksel ÷ basılan inç (Podbul 300 DPI istiyor)
    const dpi = Math.round(sw / (w / 300));

    // Podbul dosyayı internetten indirir: 7 gün geçerli imzalı bağlantı
    const path = `${me.id}/siparis/baski-${receiptId}-${Date.now()}.png`;
    const up = await supabase.storage.from("designs").upload(path, png, { contentType: "image/png", upsert: true });
    if (up.error) return NextResponse.json({ ok: false, error: "Baskı dosyası kaydedilemedi." });
    const { data: signed } = await supabase.storage.from("designs").createSignedUrl(path, 7 * 86400);
    if (!signed?.signedUrl) return NextResponse.json({ ok: false, error: "Baskı dosyası bağlantısı oluşturulamadı." });

    // Adres Etsy'den
    const { data: c } = await supabase.from("etsy_oauth").select("shop_id").maybeSingle();
    const r = await etsyFetch<Receipt>(`/shops/${c?.shop_id}/receipts/${encodeURIComponent(receiptId)}`);
    const tx = r.transactions?.[0];
    const podbulId = await createOrder({
      storeOrderId: receiptId,
      customerEmail: r.buyer_email,
      customerUsername: r.name,
      isGift: !!r.is_gift,
      giftMessage: r.gift_message,
      shipTo: { name: r.name, street1: r.first_line, street2: r.second_line, city: r.city, state: r.state ?? "", postalCode: r.zip, country: r.country_iso },
      items: [
        {
          name: tx?.title?.slice(0, 200) ?? product.name,
          categoryId: product.categoryId,
          productId: product.id,
          colorId: color.id,
          sizeId: size.id,
          printArea: b.printArea ?? 0,
          quantity: tx?.quantity ?? 1,
          imageUrl1: signed.signedUrl,
          sku: tx?.sku ?? null,
        },
      ],
    });
    // Seçilen tasarımı ilana bağla: aynı ilanın sonraki siparişinde kendiliğinden gelir
    if (b.listingId && Number.isFinite(b.listingId)) {
      await supabase.from("listing_designs").upsert({ listing_id: b.listingId, drive_id: b.design.driveId ?? null, storage_path: b.design.driveId ? null : (b.design.storagePath ?? null), name: String(b.designName ?? "").slice(0, 300), updated_at: new Date().toISOString() });
    }
    await supabase.from("podbul_panel_orders").insert({ receipt_id: receiptId, podbul_id: podbulId, external_id: order.id, print_path: path, product_id: product.id, color_id: color.id, size_id: size.id, place: { ...b.place, factor: f } });
    return NextResponse.json({ ok: true, podbulId, dpi, factor: f });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof PodbulError ? e.message : e instanceof Error ? e.message : "Hata" });
  }
}
