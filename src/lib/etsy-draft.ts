import "server-only";
import { createClient } from "@/lib/supabase/server";
import { EtsyError, etsyCreds, etsyFetch } from "@/lib/etsy";
import type { SeoResult } from "@/lib/seo";
import { askJson } from "@/lib/openai";
import { listCharts } from "@/lib/charts";
import { getAuth } from "@/lib/supabase/server";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Etsy'yi yormamak için her istek arası */
const GAP = 300;

type RawInv = {
  products: {
    sku: string;
    property_values: { property_id: number; property_name: string; scale_id: number | null; value_ids: number[]; values: string[] }[];
    offerings: { price: { amount: number; divisor: number }; quantity: number; is_enabled: boolean; readiness_state_id?: number | null }[];
  }[];
  price_on_property: number[];
  quantity_on_property: number[];
  sku_on_property: number[];
};

export type EtsyTemplate = {
  chartListingId: number;
  priceListingId: number;
  chartImageIds: number[];
  base: {
    shipping_profile_id: number;
    readiness_state_id: number | null;
    return_policy_id: number | null;
    taxonomy_id: number;
    who_made: string;
    when_made: string;
    is_supply: boolean;
    quantity: number;
    production_partner_ids: number[];
  };
  inventory: {
    products: { sku: string; property_values: RawInv["products"][number]["property_values"]; offerings: { price: number; quantity: number; is_enabled: boolean; readiness_state_id?: number }[] }[];
    price_on_property: number[];
    quantity_on_property: number[];
    sku_on_property: number[];
  };
  minPrice: number;
  savedAt: string;
  /** panel kütüphanesindeki chartlar → Etsy görsel no (bir kez yüklenir, sonra yeniden kullanılır) */
  chartLib?: { name: string; updated: string; img: number }[];
};

type L = {
  listing_id: number; shipping_profile_id: number | null; readiness_state_id?: number | null; return_policy_id?: number | null; taxonomy_id: number | null;
  who_made: string; when_made: string; is_supply: boolean; quantity: number; production_partners?: { production_partner_id: number }[];
};

/** Şablonu Etsy'den okuyup kaydeder (salt okuma): chartlar + temel alanlar bir ilandan, varyant/fiyat başka ilandan */
export async function saveTemplate(chartListingId: number, priceListingId: number): Promise<EtsyTemplate> {
  const l = await etsyFetch<L>(`/listings/${chartListingId}`);
  await sleep(GAP);
  const imgs = await etsyFetch<{ results: { listing_image_id: number; rank: number }[] }>(`/listings/${chartListingId}/images`);
  await sleep(GAP);
  const inv = await etsyFetch<RawInv>(`/listings/${priceListingId}/inventory`);
  if (!l.shipping_profile_id || !l.taxonomy_id) throw new EtsyError("Şablon ilanda kargo profili ya da kategori yok.", "api");
  const products = inv.products.map((p) => ({
    sku: p.sku ?? "",
    property_values: p.property_values.map((v) => ({ property_id: v.property_id, property_name: v.property_name, scale_id: v.scale_id, value_ids: v.value_ids, values: v.values })),
    offerings: p.offerings.map((o) => ({
      price: Math.round((o.price.amount / o.price.divisor) * 100) / 100,
      quantity: o.quantity,
      is_enabled: o.is_enabled,
      ...(o.readiness_state_id ? { readiness_state_id: o.readiness_state_id } : {}),
    })),
  }));
  const prices = products.flatMap((p) => p.offerings.filter((o) => o.is_enabled).map((o) => o.price));
  const t: EtsyTemplate = {
    chartListingId,
    priceListingId,
    chartImageIds: imgs.results.sort((a, b) => a.rank - b.rank).map((i) => i.listing_image_id),
    base: {
      shipping_profile_id: l.shipping_profile_id,
      readiness_state_id: l.readiness_state_id ?? null,
      return_policy_id: l.return_policy_id ?? null,
      taxonomy_id: l.taxonomy_id,
      who_made: l.who_made,
      when_made: l.when_made,
      is_supply: l.is_supply,
      quantity: l.quantity || 99,
      production_partner_ids: (l.production_partners ?? []).map((p) => p.production_partner_id),
    },
    inventory: { products, price_on_property: inv.price_on_property, quantity_on_property: inv.quantity_on_property, sku_on_property: inv.sku_on_property },
    minPrice: Math.min(...prices),
    savedAt: new Date().toISOString(),
  };
  const supabase = await createClient();
  const { error } = await supabase.from("etsy_template").upsert({ data: t, updated_at: t.savedAt });
  if (error) throw new EtsyError("Şablon kaydedilemedi.", "api");
  return t;
}

export async function loadTemplate(): Promise<EtsyTemplate | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("etsy_template").select("data").maybeSingle();
  return (data?.data as EtsyTemplate | undefined) ?? null;
}

export type EtsyState = { status: "running" | "done" | "error"; at: string; step?: string; listingId?: number; error?: string; notes?: string[]; cover?: string; sku?: string; section?: string; media?: EtsyMedia };

/** Etsy'ye ne yüklendi: mockup adı → { Etsy görsel no, panel mockup kaydı } + video */
export type EtsyMedia = { mocks: Record<string, { img: number; v: string }>; videoAt?: string | null };

type MockRow = { id?: string; template_name: string; storage_path: string; sort: number };
type TplRow = { name: string; color: string; kind: string };

/**
 * Kapak kuralı (tisort-analizden-uretime / rakip-magaza-uretim):
 * çoğu Ivory katlı, ikinci sıklıkta Ivory manken, birkaçı farklı (yam kapak olmaz). Seçilen elle değiştirilebilir.
 */
/** Chart şablonları (renk/beden tablosu vb., renk "Chart"): kapak olmaz, galeride hep en sonda durur */
export const isChartTpl = (name: string, tpls: { name: string; color: string }[]) =>
  (tpls.find((t) => t.name === name)?.color ?? "") === "Chart" || /^Chart \d+ - /.test(name);
/** Kapak önde, mockuplar arada, chart şablonları sıralarıyla (Chart 1, 2, 3…) en sonda */
export function galleryOrder<T extends { template_name: string }>(mocks: T[], tpls: { name: string; color: string }[], cover: T | null): T[] {
  const ch = mocks.filter((m) => isChartTpl(m.template_name, tpls)).sort((a, b) => a.template_name.localeCompare(b.template_name, "tr", { numeric: true }));
  const rest = mocks.filter((m) => !isChartTpl(m.template_name, tpls));
  return [...(cover && !ch.includes(cover) ? [cover, ...rest.filter((m) => m !== cover)] : rest), ...ch];
}

export function pickCover(allMocks: MockRow[], tpls: TplRow[], n: number, chosen?: string | null): MockRow | null {
  const mocks = allMocks.filter((m) => !isChartTpl(m.template_name, tpls));
  if (!mocks.length) return null;
  if (chosen) {
    const c = mocks.find((m) => m.template_name === chosen);
    if (c) return c;
  }
  const info = (m: MockRow) => tpls.find((t) => t.name === m.template_name);
  const isIvory = (m: MockRow) => /ivory/i.test(info(m)?.color ?? m.template_name);
  const ivoryFold = mocks.find((m) => isIvory(m) && info(m)?.kind === "katli");
  const ivoryModel = mocks.find((m) => isIvory(m) && info(m)?.kind === "model");
  const other = mocks.filter((m) => !isIvory(m) && info(m)?.kind === "katli" && !/yam/i.test(info(m)?.color ?? m.template_name));
  const slot = n % 10;
  if (slot >= 8 && other.length) return other[n % other.length];
  if (slot >= 6 && ivoryModel) return ivoryModel;
  return ivoryFold ?? ivoryModel ?? mocks[0];
}

/** Etsy kuralları: malzeme sadece harf/rakam/boşluk; etiket harf/rakam/boşluk/-'; başlıkta % : & en fazla birer kez */
const cleanMaterial = (m: string) => m.replace(/100%/g, "100 percent").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 45);
const cleanTag = (t: string) => t.replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 20);
function cleanTitle(t: string) {
  let out = t.replace(/[^\p{L}\p{N}\s,.'&:%\-|/()!]/gu, " ");
  for (const ch of ["%", ":", "&"]) {
    let seen = false;
    out = out.split("").map((c) => (c === ch ? (seen ? " " : ((seen = true), c)) : c)).join("");
  }
  return out.replace(/\s+/g, " ").trim().slice(0, 140);
}

/** Sıradaki SKU: SKS-0001, SKS-0002… (SahinKayaStudio; eski ERC numaraları sayılmaz) (panelden gönderilen her ilan bir numara) */
export async function nextSku(): Promise<string> {
  const supabase = await createClient();
  const { data } = await supabase.from("designs").select("etsy").not("etsy->sku", "is", null);
  let max = 0;
  for (const r of data ?? []) {
    const m = /^SKS-(\d+)$/.exec(String((r.etsy as EtsyState | null)?.sku ?? ""));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `SKS-${String(max + 1).padStart(4, "0")}`;
}

type Section = { shop_section_id: number; title: string; active_listing_count?: number };
const MAX_SECTIONS = 20;

/**
 * Bölüm: ürünü ifade eden bölüm varsa ona; yoksa yer varsa yeni bölüm açar; yer yoksa bölümsüz bırakır.
 */
export async function chooseSection(shop: number, seo: SeoResult, concept: string): Promise<{ id: number | null; title: string | null; note?: string }> {
  const { results: secs } = await etsyFetch<{ results: Section[] }>(`/shops/${shop}/sections`);
  const list = secs.map((x) => `${x.shop_section_id}: ${x.title} (${x.active_listing_count ?? 0} listings)`).join("\n") || "(none)";
  const pick = await askJson<{ choice: "existing" | "new"; section_id: number; new_title: string }>({
    system:
      "You organise an Etsy t-shirt shop into sections. Pick the existing section that clearly describes this product's theme/subject (who it is for or what it shows). " +
      "Only if none clearly fits, propose a NEW short section title (max 24 characters, Title Case, plural shopper-friendly theme like 'Dad Shirts', 'Custom Photo Shirts', 'Bird Shirts'). Never a generic title like 'T-Shirts' or 'New'.",
    user: `Existing sections:\n${list}\n\nProduct title: ${seo.title}\nTags: ${(seo.tags ?? []).map((t) => t.k).join(", ")}\nDesign: ${concept}\nPersonalized: ${seo.personal ?? "none"}`,
    schemaName: "section_pick",
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["choice", "section_id", "new_title"],
      properties: {
        choice: { type: "string", enum: ["existing", "new"] },
        section_id: { type: "integer", description: "chosen existing id, 0 when new" },
        new_title: { type: "string", description: "new section title, empty when existing" },
      },
    },
  });
  if (pick.choice === "existing") {
    const hit = secs.find((x) => x.shop_section_id === pick.section_id);
    if (hit) return { id: hit.shop_section_id, title: hit.title };
  }
  const title = pick.new_title.replace(/[^\p{L}\p{N}\s&'-]/gu, "").trim().slice(0, 24);
  const same = secs.find((x) => x.title.toLowerCase() === title.toLowerCase());
  if (same) return { id: same.shop_section_id, title: same.title };
  if (!title) return { id: null, title: null, note: "Uygun bölüm bulunamadı; bölümsüz bırakıldı." };
  if (secs.length >= MAX_SECTIONS) return { id: null, title: null, note: `Bölüm yeri dolu (${secs.length}/${MAX_SECTIONS}); bölümsüz bırakıldı.` };
  try {
    const created = await etsyFetch<Section>(`/shops/${shop}/sections`, { method: "POST", form: { title } });
    return { id: created.shop_section_id, title: created.title, note: `Yeni bölüm açıldı: ${created.title}` };
  } catch (e) {
    const scope = e instanceof EtsyError && (e.status === 403 || e.status === 401);
    return { id: null, title: null, note: scope ? "Yeni bölüm açma izni yok: Ayarlar'da Etsy'yi 'Yeniden bağlan' ile yenile." : `Bölüm açılamadı (${e instanceof Error ? e.message : "hata"}).` };
  }
}

/** Tasarımın referansı (koyu sürüm / alt tasarım ise ana tasarımınki) */
export async function refOf(d: { ref_id?: string | null; parent_id?: string | null; dark_of?: string | null }): Promise<string | null> {
  if (d.ref_id) return d.ref_id;
  const up = d.dark_of ?? d.parent_id;
  if (!up) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("designs").select("ref_id, parent_id, dark_of").eq("id", up).maybeSingle();
  return data?.ref_id ? (data.ref_id as string) : data?.parent_id && data.parent_id !== up ? ((await supabase.from("designs").select("ref_id").eq("id", data.parent_id).maybeSingle()).data?.ref_id as string | null) ?? null : null;
}

/** Tasarımın referansı Etsy linkinden geldiyse rakip piyasa bilgisi */
export async function marketFor(refId: string | null): Promise<import("@/lib/rakip-market").RakipMarket | null> {
  if (!refId) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("design_refs").select("market").eq("id", refId).maybeSingle();
  return (data?.market as import("@/lib/rakip-market").RakipMarket | null) ?? null;
}

/** Kapak rakibinkiyle aynı tip + aynı renk (bu tasarımın mockupları arasında varsa) */
function rakipCover(mocks: MockRow[], tpls: TplRow[], mk: import("@/lib/rakip-market").RakipMarket | null): string | null {
  const c = mk?.cover;
  if (!c?.color) return null;
  const info = (m: MockRow) => tpls.find((t) => t.name === m.template_name);
  const same = (m: MockRow) => (info(m)?.color ?? "").toLowerCase() === c.color!.toLowerCase();
  const hit = mocks.find((m) => same(m) && info(m)?.kind === c.kind) ?? mocks.find(same);
  return hit?.template_name ?? null;
}

/** Varyant/fiyat yapısını SKU ile yazar */
export async function putInventory(lid: number, tpl: EtsyTemplate, sku: string, base: EtsyTemplate["inventory"] = tpl.inventory) {
  const inv = { ...base, products: base.products.map((p) => ({ ...p, sku })) };
  await etsyFetch(`/listings/${lid}/inventory`, { method: "PUT", json: inv });
}

/** Önceden gönderilmiş taslağa SKU + bölüm uygular (eksikse) */
export async function fixDraft(designId: string) {
  const supabase = await createClient();
  const tpl = await loadTemplate();
  const { shop_id: shop } = await etsyCreds();
  const { data: d } = await supabase.from("designs").select("id, seo, etsy, concept").eq("id", designId).maybeSingle();
  const st = (d?.etsy as EtsyState | null) ?? null;
  if (!d || !st?.listingId || !tpl || !shop) throw new EtsyError("Taslak bulunamadı.", "api");
  const notes: string[] = [];
  const sku = st.sku ?? (await nextSku());
  await putInventory(st.listingId, tpl, sku);
  const sec = await chooseSection(shop, d.seo as SeoResult, (d.concept as string) ?? "");
  if (sec.note) notes.push(sec.note);
  if (sec.id) {
    await etsyFetch(`/shops/${shop}/listings/${st.listingId}`, { method: "PATCH", form: { shop_section_id: String(sec.id) } });
  }
  const next = { ...st, sku, section: sec.title ?? undefined, notes: [...(st.notes ?? []), ...notes], at: new Date().toISOString() };
  await supabase.from("designs").update({ etsy: next }).eq("id", designId);
  return next;
}

const PERSONAL_NOTE: Record<"photo" | "text", string> = {
  photo: "Please send your photo through Etsy messages after you place your order. Tell us anything we should know (names, date).",
  text: "Please enter the name or text you want printed exactly as it should appear.",
};

/** Bir tasarımı Etsy'ye TASLAK olarak gönderir. Yayınlamaz. */
export async function sendDraft(designId: string, setState: (s: Partial<EtsyState>) => Promise<void>, n: number) {
  const supabase = await createClient();
  const tpl = await loadTemplate();
  if (!tpl) throw new EtsyError("Etsy şablonu kurulmamış.", "api");
  const { shop_id: shop } = await etsyCreds();
  if (!shop) throw new EtsyError("Etsy mağazası bulunamadı. Ayarlar'dan yeniden bağlan.", "not_connected");

  const { data: d } = await supabase.from("designs").select("id, seo, etsy, product_type, concept, video, ref_id, parent_id, dark_of").eq("id", designId).maybeSingle();
  if (!d) throw new EtsyError("Tasarım bulunamadı.", "api");
  const mk = await marketFor(await refOf(d as { ref_id?: string | null; parent_id?: string | null; dark_of?: string | null }));
  const seo = d.seo as SeoResult | null;
  const prev = (d.etsy as EtsyState | null) ?? null;
  if (prev?.listingId) throw new EtsyError(`Bu tasarım zaten Etsy'de taslak (#${prev.listingId}).`, "api");
  if (!seo || seo.status !== "ready" || !seo.title || !seo.description) throw new EtsyError("SEO hazır değil.", "api");
  const tags = [...new Set((seo.tags ?? []).map((t) => cleanTag(t.k)).filter(Boolean))].slice(0, 13);
  if (tags.length < 13) throw new EtsyError(`Etiket ${tags.length}/13; SEO tamamlanmadan gönderilmez.`, "api");

  const { data: mrows } = await supabase.from("design_mockups").select("id, template_name, storage_path, sort").eq("design_id", designId).order("sort");
  const mocks = (mrows ?? []) as MockRow[];
  if (!mocks.length) throw new EtsyError("Mockup yok.", "api");
  // Video şart (Ercan, 1 Oca 2027): videosu yoksa önce üretilir; üretilemezse Etsy'ye hiç gönderilmez
  let video = d.video as { path?: string; at?: string } | null;
  if (!video?.path) {
    await setState({ step: "Video üretiliyor" });
    try {
      const { buildDesignVideo } = await import("@/lib/design-video");
      video = await buildDesignVideo(designId);
    } catch (e) {
      throw new EtsyError(`Video üretilemedi (${e instanceof Error ? e.message : "hata"}); videosuz Etsy'ye gönderilmez.`, "api");
    }
  }
  const { data: trows } = await supabase.from("mockup_templates").select("name, color, kind");
  const cover = pickCover(mocks, (trows ?? []) as TplRow[], n, prev?.cover ?? rakipCover(mocks, (trows ?? []) as TplRow[], mk));
  const ordered = galleryOrder(mocks, (trows ?? []) as TplRow[], cover);
  const notes: string[] = [];
  // rakip indirim kuralı: sadece bu ilanda fiyatlar %X indirime göre yükseltilir (indirimden sonra normal fiyatımız)
  const { applyDiscount } = await import("@/lib/rakip-market");
  const disc = mk?.discount ?? null;
  const inv = applyDiscount(tpl.inventory, disc);
  const minP = disc ? Math.min(...inv.products.flatMap((p) => p.offerings.filter((o) => o.is_enabled).map((o) => o.price))) : tpl.minPrice;
  if (disc) notes.push(`Rakip %${disc} indirimde: fiyatlar %${disc} indirime göre yükseltildi. Etsy'de %${disc} indirim kampanyası (Sale) kurup bu ilanı ekle; yoksa ilan pahalı görünür.`);

  // 0) SKU + bölüm
  await setState({ step: "Bölüm seçiliyor" });
  const sku = prev?.sku ?? (await nextSku());
  const sec = await chooseSection(shop, seo, (d.concept as string) ?? "").catch((e) => ({ id: null, title: null, note: `Bölüm seçilemedi (${e instanceof Error ? e.message : "hata"}).` }));
  if (sec.note) notes.push(sec.note);

  // 1) taslak
  await setState({ step: "Taslak açılıyor", sku });
  const personal = seo.personal && seo.personal !== "none" ? seo.personal : null;
  const form: Record<string, string> = {
    quantity: String(tpl.base.quantity),
    title: cleanTitle(seo.title),
    description: seo.description,
    price: minP.toFixed(2),
    who_made: tpl.base.who_made,
    when_made: tpl.base.when_made,
    taxonomy_id: String(tpl.base.taxonomy_id),
    shipping_profile_id: String(tpl.base.shipping_profile_id),
    is_supply: String(tpl.base.is_supply),
    tags: tags.join(","),
    type: "physical",
  };
  if (sec.id) form.shop_section_id = String(sec.id);
  if (tpl.base.readiness_state_id) form.readiness_state_id = String(tpl.base.readiness_state_id);
  if (tpl.base.return_policy_id) form.return_policy_id = String(tpl.base.return_policy_id);
  if (tpl.base.production_partner_ids.length) form.production_partner_ids = tpl.base.production_partner_ids.join(",");
  const mats = [...new Set((seo.materials ?? []).map(cleanMaterial).filter(Boolean))].slice(0, 13);
  if (mats.length) form.materials = mats.join(",");
  const listing = await etsyFetch<{ listing_id: number }>(`/shops/${shop}/listings`, { method: "POST", form });
  const lid = listing.listing_id;
  await setState({ listingId: lid, cover: cover?.template_name, sku, section: sec.title ?? undefined });
  // Mağaza analizi (Kaynaklar) bir sonraki "Etsy'den çek"i beklemeden bu taslağı görsün — sadece panelin kendi kaydı
  try {
    await supabase.from("shop_listings").upsert(
      [{ listing_id: lid, shop_id: Number(shop), state: "draft", title: form.title, tags, price: minP, sku, section_id: sec.id ?? null, etsy_created_at: new Date().toISOString(), synced_at: new Date().toISOString() }],
      { onConflict: "owner_id,listing_id" },
    );
  } catch {}

  // kişiselleştirme: fotoğraf yükleme sorusu (Etsy'nin yeni çoklu soru yapısı); olmazsa tek metin kutusu
  if (personal) {
    await setState({ step: "Kişiselleştirme" });
    const multi =
      personal === "photo"
        ? [
            { question_text: "Your photo", instructions: "Upload the photo you want printed. A clear, well-lit photo works best.", question_type: "unlabeled_upload", required: true, max_allowed_files: 1 },
            { question_text: "Notes (optional)", instructions: "Names, date or anything we should know.", question_type: "text_input", required: false, max_allowed_characters: 256 },
          ]
        : [{ question_text: "Personalization", instructions: PERSONAL_NOTE.text, question_type: "text_input", required: true, max_allowed_characters: 256 }];
    try {
      await etsyFetch(`/shops/${shop}/listings/${lid}/personalization?supports_multiple_personalization_questions=true`, { method: "POST", json: { personalization_questions: multi } });
    } catch {
      try {
        await etsyFetch(`/shops/${shop}/listings/${lid}/personalization`, {
          method: "POST",
          json: { personalization_questions: [{ question_text: "Personalization", instructions: PERSONAL_NOTE[personal], question_type: "text_input", required: true, max_allowed_characters: 256 }] },
        });
        if (personal === "photo") notes.push("Fotoğraf yükleme sorusu açılamadı; müşteri fotoğrafı mesajla gönderecek (kişiselleştirme kutusu açık).");
      } catch (e) {
        notes.push(`Kişiselleştirme açılamadı (${e instanceof Error ? e.message : "hata"}); Etsy'de taslakta Personalization'ı aç.`);
      }
    }
    await sleep(GAP);
  }

  // 2) mockuplar (kapak önce) + chartlar + video
  const tcolor = new Map(((trows ?? []) as TplRow[]).map((t) => [t.name, t.color]));
  const pushed = await pushMedia(shop, lid, ordered, tpl, video, setState, cleanTitle(seo.title), (nm) => tcolor.get(nm));
  notes.push(...pushed.notes);
  await setState({ media: pushed.media });

  // 3c) özellikler (attributes)
  await setState({ step: "Özellikler" });
  await applyProperties(shop, lid, tpl.base.taxonomy_id, seo, (d.concept as string) ?? "", notes);

  // 4) varyantlar + fiyatlar (aktif ilandaki yapı aynen)
  await setState({ step: "Varyant ve fiyatlar" });
  await putInventory(lid, tpl, sku, inv);

  await setState({ step: "Etsy'den kontrol" });
  await verifyListing(lid, { title: form.title, tags, materials: mats, images: pushed.want, sku }, notes);

  return { listingId: lid, notes, cover: cover?.template_name, sku, section: sec.title ?? undefined };
}


/** "Göndermek bitti demek değil": yazılanlar Etsy'den geri okunur; tutmayan alan not olarak bildirilir (değişiklik yapılmaz) */
async function verifyListing(lid: number, exp: { title: string; tags: string[]; materials?: string[]; images?: number[]; sku?: string }, notes: string[]) {
  const norm = (x: string) => x.replace(/&amp;/g, "&").replace(/&#39;|&#039;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
  const bad: string[] = [];
  try {
    await sleep(GAP);
    const l = await etsyFetch<{ title?: string; tags?: string[]; materials?: string[] }>(`/listings/${lid}`);
    if (norm(l.title ?? "") !== norm(exp.title)) bad.push("başlık");
    const have = new Set((l.tags ?? []).map(norm));
    const miss = exp.tags.filter((t) => !have.has(norm(t)));
    if (miss.length) bad.push(`etiket (${miss.length} eksik: ${miss.slice(0, 3).join(", ")})`);
    if (exp.materials?.length) {
      const hm = new Set((l.materials ?? []).map(norm));
      if (exp.materials.some((m) => !hm.has(norm(m)))) bad.push("malzeme");
    }
    if (exp.images?.length) {
      await sleep(GAP);
      const { results } = await etsyFetch<{ results: { listing_image_id: number; rank: number }[] }>(`/listings/${lid}/images`);
      const got = [...results].sort((a, b) => a.rank - b.rank).map((i) => i.listing_image_id);
      const want = exp.images.slice(0, 20);
      if (want.some((id, k) => got[k] !== id)) bad.push("görsel sırası");
    }
    if (exp.sku) {
      await sleep(GAP);
      const inv = await etsyFetch<{ products?: { sku?: string }[] }>(`/listings/${lid}/inventory`);
      if ((inv.products ?? []).some((p) => (p.sku ?? "") !== exp.sku)) bad.push("SKU");
    }
  } catch (e) {
    notes.push(`Kontrol: Etsy'den geri okunamadı (${e instanceof Error ? e.message : "hata"}); ilanı Etsy'de bir kez kontrol et.`);
    return false;
  }
  if (bad.length) notes.push(`Kontrol: Etsy'de tutmayan alan var: ${bad.join(", ")}. Gönderim tamam sayılmadı, ilanı kontrol et.`);
  return !bad.length;
}

type Ordered = MockRow[];

async function uploadMock(shop: number, lid: number, m: MockRow, rank?: number, alt?: string): Promise<number> {
  const supabase = await createClient();
  const { data: blob } = await supabase.storage.from("mockups").download(m.storage_path);
  if (!blob) throw new Error(`${m.template_name} indirilemedi`);
  const fd = new FormData();
  fd.append("image", new File([blob], m.storage_path.split("/").pop() || "mockup.jpg", { type: "image/jpeg" }));
  if (rank) fd.append("rank", String(rank));
  if (alt) fd.append("alt_text", alt);
  const r = await etsyFetch<{ listing_image_id: number }>(`/shops/${shop}/listings/${lid}/images`, { method: "POST", body: fd });
  return r.listing_image_id;
}

/** Görselleri istenen sıraya koyar (silme/yükleme yok); eksik olan (ör. başka ilandaki chart) bu ilana takılır */
async function rerank(shop: number, lid: number, want: number[], notes: string[], alts: Map<number, string> = new Map()) {
  const { results } = await etsyFetch<{ results: { listing_image_id: number; rank: number; alt_text?: string | null }[] }>(`/listings/${lid}/images`);
  const have = [...results].sort((x, y) => x.rank - y.rank);
  const haveIds = have.map((i) => i.listing_image_id);
  const needAlt = new Set(have.filter((i) => !i.alt_text && alts.has(i.listing_image_id)).map((i) => i.listing_image_id));
  const target = want.slice(0, 20);
  const same = target.filter((id) => haveIds.includes(id)).join() === haveIds.filter((id) => target.includes(id)).join() && target.every((id) => haveIds.includes(id));
  if (same && !needAlt.size) return;
  for (let k = 0; k < target.length; k++) {
    const id = target[k];
    if (same && !needAlt.has(id)) continue;
    const fd = new FormData();
    fd.append("listing_image_id", String(id));
    fd.append("rank", String(k + 1));
    const a = alts.get(id);
    if (a) fd.append("alt_text", a);
    await etsyFetch(`/shops/${shop}/listings/${lid}/images`, { method: "POST", body: fd }).catch((e) => notes.push(`Görsel sırası/açıklaması: ${e instanceof Error ? e.message : "hata"}`));
    await sleep(GAP);
  }
}

async function uploadVideo(shop: number, lid: number, path: string) {
  const supabase = await createClient();
  const { data: vb } = await supabase.storage.from("mockups").download(path);
  if (!vb) throw new Error("video indirilemedi");
  const fd = new FormData();
  fd.append("video", new File([vb], "video.mp4", { type: "video/mp4" }));
  fd.append("name", "video.mp4");
  await etsyFetch(`/shops/${shop}/listings/${lid}/videos`, { method: "POST", body: fd });
}

/** İlk gönderim: kapak + mockuplar (açıklamalı), sonra kütüphane chartları, varsa video */
async function pushMedia(
  shop: number,
  lid: number,
  ordered: Ordered,
  tpl: EtsyTemplate,
  video: { path?: string; at?: string } | null,
  setState: (s: Partial<EtsyState>) => Promise<void>,
  title: string,
  colorOf: (name: string) => string | undefined,
) {
  const notes: string[] = [];
  const media: EtsyMedia = { mocks: {}, videoAt: null };
  const n = ordered.length;
  let k = 1;
  for (const m of ordered) {
    await setState({ step: `Görsel ${k}/${n}` });
    try {
      const img = await uploadMock(shop, lid, m, k, mockAlt(title, colorOf(m.template_name), k, n));
      media.mocks[m.template_name] = { img, v: m.id ?? "" };
      k++;
    } catch (e) {
      notes.push(`${m.template_name}: ${e instanceof Error ? e.message : "yüklenemedi"}`);
    }
    await sleep(GAP);
  }
  await setState({ step: "Chartlar" });
  // chart şablonları mockup olarak geldiyse (sonda duruyorlar) şablon ilanın eski chartları eklenmez; panelde kalan sabit görseller en sona
  const chartMocks = ordered.some((m) => colorOf(m.template_name) === "Chart" || /^Chart \d+ - /.test(m.template_name));
  const charts = await libraryChartIds(shop, lid, tpl, notes, chartMocks);
  const want = [...ordered.map((m) => media.mocks[m.template_name]?.img).filter((x): x is number => !!x), ...charts];
  const alts = chartAlts(tpl);
  ordered.forEach((m, k) => {
    const img = media.mocks[m.template_name]?.img;
    if (img) alts.set(img, mockAlt(title, colorOf(m.template_name), k + 1, n));
  });
  await rerank(shop, lid, want, notes, alts);
  if (video?.path) {
    await setState({ step: "Video" });
    try {
      await uploadVideo(shop, lid, video.path);
      media.videoAt = video.at ?? null;
    } catch (e) {
      notes.push(`Video eklenemedi (${e instanceof Error ? e.message : "hata"}).`);
    }
  }
  return { notes, media, want };
}

/** Sadece TASLAK ilana dokunulur; yayındaysa (ya da satıştaysa) reddedilir */
export const SCOPE_HINT = "Etsy silme izni eksik: Ayarlar → Etsy bağlantısı → 'Yeniden bağlan' ile izni yenile.";
async function assertDraft(lid: number) {
  const l = await etsyFetch<{ state: string }>(`/listings/${lid}`);
  if (l.state !== "draft") throw new EtsyError(`Bu ilan artık taslak değil (${l.state}); panelden değiştirilmez/silinmez.`, "api");
}

/**
 * ↻ Etsy taslağını güncelle: başlık, açıklama, etiket, malzeme, bölüm, görseller (kapak dahil), video, varyant/fiyat, SKU
 * panelde ne varsa ona eşitlenir. Sadece taslakta.
 */
export async function syncDraft(designId: string, setState: (s: Partial<EtsyState>) => Promise<void>) {
  const supabase = await createClient();
  const tpl = await loadTemplate();
  const { shop_id: shop } = await etsyCreds();
  const { data: d } = await supabase.from("designs").select("id, seo, etsy, concept, video").eq("id", designId).maybeSingle();
  const st = (d?.etsy as EtsyState | null) ?? null;
  if (!d || !st?.listingId || !tpl || !shop) throw new EtsyError("Etsy taslağı bulunamadı.", "api");
  const lid = st.listingId;
  await setState({ step: "Kontrol" });
  await assertDraft(lid);
  const seo = d.seo as SeoResult | null;
  if (!seo || !seo.title || !seo.description) throw new EtsyError("SEO hazır değil.", "api");
  const notes: string[] = [];

  // metinler
  await setState({ step: "Başlık, açıklama, etiketler" });
  const tags = [...new Set((seo.tags ?? []).map((t) => cleanTag(t.k)).filter(Boolean))].slice(0, 13);
  const mats = [...new Set((seo.materials ?? []).map(cleanMaterial).filter(Boolean))].slice(0, 13);
  const form: Record<string, string> = { title: cleanTitle(seo.title), description: seo.description, tags: tags.join(",") };
  if (mats.length) form.materials = mats.join(",");
  await etsyFetch(`/shops/${shop}/listings/${lid}`, { method: "PATCH", form });
  await sleep(GAP);

  // ── görseller: sadece değişen ──
  const { results: cur0 } = await etsyFetch<{ results: { listing_image_id: number; rank: number }[] }>(`/listings/${lid}/images`);
  const onEtsy = new Set(cur0.map((i) => i.listing_image_id));
  const chartSet = new Set([...tpl.chartImageIds, ...(tpl.chartLib ?? []).map((c) => c.img)]);
  const { data: mrows } = await supabase.from("design_mockups").select("id, template_name, storage_path, sort").eq("design_id", designId).order("sort");
  const mocks = (mrows ?? []) as MockRow[];
  const { data: trows } = await supabase.from("mockup_templates").select("name, color, kind");
  const cover = pickCover(mocks, (trows ?? []) as TplRow[], 0, st.cover);
  const ordered = galleryOrder(mocks, (trows ?? []) as TplRow[], cover);

  // eski gönderimlerde kayıt yok: Etsy'deki mockup görsellerini sırayla eşleştir (sayılar tutarsa)
  let media: EtsyMedia = st.media ?? { mocks: {}, videoAt: null };
  if (!st.media) {
    const nonChart = [...cur0].sort((x, y) => x.rank - y.rank).filter((i) => !chartSet.has(i.listing_image_id));
    if (nonChart.length === ordered.length) ordered.forEach((m, k) => (media.mocks[m.template_name] = { img: nonChart[k].listing_image_id, v: m.id ?? "" }));
    media = { ...media, videoAt: (d.video as { at?: string } | null)?.at ?? null };
  }

  const toDelete: number[] = [];
  const next: EtsyMedia = { mocks: {}, videoAt: media.videoAt ?? null };
  for (const m of ordered) {
    const rec = media.mocks[m.template_name];
    if (rec && rec.v === (m.id ?? "") && onEtsy.has(rec.img)) {
      next.mocks[m.template_name] = rec;
      continue;
    }
    await setState({ step: `Yeni mockup: ${m.template_name}` });
    try {
      const img = await uploadMock(shop, lid, m);
      next.mocks[m.template_name] = { img, v: m.id ?? "" };
      if (rec && onEtsy.has(rec.img)) toDelete.push(rec.img);
    } catch (e) {
      notes.push(`${m.template_name}: ${e instanceof Error ? e.message : "yüklenemedi"}`);
      if (rec) next.mocks[m.template_name] = rec;
    }
    await sleep(GAP);
  }
  // panelde artık olmayan mockuplar + eşleşmeyen eski görseller (chart değil) kaldırılır
  const keepIds = new Set(Object.values(next.mocks).map((x) => x.img));
  for (const i of cur0) if (!chartSet.has(i.listing_image_id) && !keepIds.has(i.listing_image_id)) toDelete.push(i.listing_image_id);
  // chartlar: önce ilanda gereksiz duranlar (eski chartlar vb.) çıkarılır — Etsy 20 görsel sınırı; ilanda mockup kaldığı için boş kalmaz
  const mockKeep = new Set(Object.values(next.mocks).map((x) => x.img));
  // kopya modunda yalnızca şablon ilanın chartları korunur; daha önce yüklenmiş (AI etiketli) kütüphane chartları kalkar
  // chart şablonları mockup olarak geldiyse eski sabit chartlar korunmaz (yenileri sonda)
  const chartMocks = ordered.some((m) => isChartTpl(m.template_name, (trows ?? []) as TplRow[]));
  const libKnown = new Set(chartMocks ? (tpl.chartLib ?? []).map((c) => c.img) : tpl.chartImageIds.length ? tpl.chartImageIds : (tpl.chartLib ?? []).map((c) => c.img));
  if (mockKeep.size) {
    const { results: curP } = await etsyFetch<{ results: { listing_image_id: number }[] }>(`/listings/${lid}/images`);
    for (const i of curP) {
      if (mockKeep.has(i.listing_image_id) || libKnown.has(i.listing_image_id)) continue;
      await setState({ step: "Eski görsel kaldırılıyor" });
      await etsyFetch(`/shops/${shop}/listings/${lid}/images/${i.listing_image_id}`, { method: "DELETE" }).catch(() => null);
      await sleep(GAP);
    }
  }
  // kütüphane chartları (gerekirse bir kez yüklenir)
  await setState({ step: "Chartlar" });
  const libIds = await libraryChartIds(shop, lid, tpl, notes, chartMocks);
  const keepAll = new Set([...Object.values(next.mocks).map((x) => x.img), ...libIds]);
  const { results: curC } = await etsyFetch<{ results: { listing_image_id: number }[] }>(`/listings/${lid}/images`);
  for (const i of curC) if (!keepAll.has(i.listing_image_id)) toDelete.push(i.listing_image_id);
  // önce sıralama/eksik chart takma (ilan hiç boş kalmaz), sonra silme
  const tcolor = new Map(((trows ?? []) as TplRow[]).map((t) => [t.name, t.color]));
  const alts = chartAlts(tpl);
  const tClean = cleanTitle(seo.title);
  ordered.forEach((m, k) => {
    const img = next.mocks[m.template_name]?.img;
    if (img) alts.set(img, mockAlt(tClean, tcolor.get(m.template_name), k + 1, ordered.length));
  });
  const want = [...ordered.map((m) => next.mocks[m.template_name]?.img).filter((x): x is number => !!x), ...libIds];
  await setState({ step: "Görsel sırası" });
  await rerank(shop, lid, [...want, ...[...new Set(toDelete)].filter((id) => !want.includes(id))], notes, alts);
  for (const id of [...new Set(toDelete)]) {
    if (want.includes(id)) continue;
    await setState({ step: "Eski görsel kaldırılıyor" });
    await etsyFetch(`/shops/${shop}/listings/${lid}/images/${id}`, { method: "DELETE" }).catch((e) => notes.push(`Eski görsel kaldırılamadı (${e instanceof Error ? e.message : "hata"}).`));
    await sleep(GAP);
  }

  // ── video: sadece değiştiyse ──
  const vid = d.video as { path?: string; at?: string } | null;
  if ((vid?.at ?? null) !== (media.videoAt ?? null) || (!st.media && !vid)) {
    await setState({ step: "Video" });
    const { results: vids } = await etsyFetch<{ results: { video_id: number }[] }>(`/listings/${lid}/videos`).catch(() => ({ results: [] as { video_id: number }[] }));
    for (const v of vids) {
      await etsyFetch(`/shops/${shop}/listings/${lid}/videos/${v.video_id}`, { method: "DELETE" }).catch(() => null);
      await sleep(GAP);
    }
    if (vid?.path) {
      try {
        await uploadVideo(shop, lid, vid.path);
      } catch (e) {
        notes.push(`Video eklenemedi (${e instanceof Error ? e.message : "hata"}).`);
      }
    }
    next.videoAt = vid?.at ?? null;
  }
  await setState({ media: next });

  // özellikler (attributes)
  await setState({ step: "Özellikler" });
  await applyProperties(shop, lid, tpl.base.taxonomy_id, seo, (d.concept as string) ?? "", notes);

  // varyant/fiyat + SKU
  await setState({ step: "Varyant ve fiyatlar" });
  const sku = st.sku ?? (await nextSku());
  await putInventory(lid, tpl, sku);
  await setState({ step: "Etsy'den kontrol" });
  await verifyListing(lid, { title: form.title, tags, materials: mats, images: want, sku }, notes);
  return { notes, cover: cover?.template_name, sku, media: next };
}

/** 🗑 Etsy'den sil: sadece taslak ilan silinir; SKU numarası tasarımda kalır */
export async function deleteDraft(designId: string) {
  const supabase = await createClient();
  const { data: d } = await supabase.from("designs").select("etsy").eq("id", designId).maybeSingle();
  const st = (d?.etsy as EtsyState | null) ?? null;
  if (!st?.listingId) throw new EtsyError("Etsy taslağı yok.", "api");
  await assertDraft(st.listingId);
  await etsyFetch(`/listings/${st.listingId}`, { method: "DELETE" });
  await supabase.from("designs").update({ etsy: { sku: st.sku, cover: st.cover, at: new Date().toISOString() } }).eq("id", designId);
}


// ───────── chart kütüphanesi (Mockup şablonları → Sabit görseller) ─────────

const chartAlt = (name: string) =>
  name
    .replace(/\.[a-z]+$/i, "")
    .replace(/^\d+[-_]\d*[-_]?/, "")
    .replace(/[_-]+/g, " ")
    .trim() + " for Comfort Colors 1717 and 6014 shirts";

export const chartAlts = (tpl: EtsyTemplate) => new Map((tpl.chartLib ?? []).map((c) => [c.img, chartAlt(c.name).slice(0, 250)] as [number, string]));

/** Kütüphanedeki chartların Etsy görsel numaraları (sırayla). Yeni/değişen chart bu ilana yüklenir ve kaydedilir. */
export async function libraryChartIds(shop: number, lid: number, tpl: EtsyTemplate, notes: string[], libOnly = false): Promise<number[]> {
  // Chartlar şablon ilandan KOPYALANIR (yeniden yüklenmez): Etsy yeni yüklenen chart dosyalarına
  // "Uses AI" etiketi koyuyor; mağazadaki eski chart görselleri etiketsiz. Şablon ilanda chart varsa onlar kullanılır.
  // libOnly: chart şablonları mockup olarak geldiğinde şablon ilanın eski chartları alınmaz, sadece panelde kalan sabit görseller (ör. 6014 beden tablosu)
  if (tpl.chartImageIds.length && !libOnly) return tpl.chartImageIds.slice(0, 10);
  const supabase = await createClient();
  const me = await getAuth();
  if (!me) return libOnly ? [] : tpl.chartImageIds;
  const lib = await listCharts(supabase, me.id);
  if (!lib.length) return libOnly ? [] : tpl.chartImageIds;
  const cache = tpl.chartLib ?? [];
  const out: { name: string; updated: string; img: number }[] = [];
  let changed = false;
  for (const c of lib.slice(0, 10)) {
    const hit = cache.find((x) => x.name === c.name && x.updated === c.updated);
    if (hit) {
      out.push(hit);
      continue;
    }
    const { data: blob } = await supabase.storage.from("mockups").download(c.path);
    if (!blob) {
      notes.push(`chart ${c.name} indirilemedi`);
      continue;
    }
    const fd = new FormData();
    fd.append("image", new File([blob], c.name, { type: c.name.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg" }));
    fd.append("alt_text", chartAlt(c.name).slice(0, 250));
    try {
      const r = await etsyFetch<{ listing_image_id: number }>(`/shops/${shop}/listings/${lid}/images`, { method: "POST", body: fd });
      out.push({ name: c.name, updated: c.updated, img: r.listing_image_id });
      changed = true;
    } catch (e) {
      notes.push(`chart ${c.name}: ${e instanceof Error ? e.message : "yüklenemedi"}`);
    }
    await sleep(GAP);
  }
  if (changed || out.length !== cache.length) {
    tpl.chartLib = out;
    await supabase.from("etsy_template").update({ data: tpl, updated_at: new Date().toISOString() }).not("owner_id", "is", null);
  }
  return out.map((x) => x.img);
}

// ───────── özellikler (attributes) ─────────

type TaxProp = { property_id: number; name: string; possible_values: { value_id: number; name: string }[]; is_multivalued?: boolean };
let taxCache: { id: number; props: TaxProp[] } | null = null;
async function taxProps(taxonomyId: number) {
  if (taxCache?.id === taxonomyId) return taxCache.props;
  const r = await etsyFetch<{ results: TaxProp[] }>(`/seller-taxonomy/nodes/${taxonomyId}/properties`);
  taxCache = { id: taxonomyId, props: r.results };
  return r.results;
}

/** Sabit: Material=Cotton, Neckline=Crew, Sleeve length=Short sleeve. Tasarıma göre (Etsy listesinden): Clothing style, Occasion, Holiday, Clothing graphic */
export async function applyProperties(shop: number, lid: number, taxonomyId: number, seo: SeoResult, concept: string, notes: string[]) {
  const props = await taxProps(taxonomyId);
  const byName = (n: string) => props.find((p) => p.name.toLowerCase() === n.toLowerCase());
  const pick: Record<string, string[]> = { "Material multi": ["Cotton"], Neckline: ["Crew"], "Sleeve length": ["Short sleeve"] };
  const list = (n: string) => (byName(n)?.possible_values ?? []).map((v) => v.name);
  try {
    const ai = await askJson<{ clothing_style: string; occasion: string; holiday: string; clothing_graphic: string[] }>({
      system:
        "You fill Etsy listing attributes for a graphic t-shirt. Choose ONLY from the given lists, copying the value exactly. For clothing_graphic always pick the 1-2 closest options (e.g. a phrase design → 'Phrase & saying'). For the others use an empty string unless the value clearly fits this design. Never guess a holiday or occasion that the design and title do not clearly state.",
      user: `Title: ${seo.title}\nTags: ${(seo.tags ?? []).map((t) => t.k).join(", ")}\nDesign: ${concept}\n\nClothing style options: ${list("Clothing style").join(" | ")}\nOccasion options: ${list("Occasion").join(" | ")}\nHoliday options: ${list("Holiday").join(" | ")}\nClothing graphic options (pick 1-2): ${list("Clothing graphic").join(" | ")}`,
      schemaName: "listing_attributes",
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["clothing_style", "occasion", "holiday", "clothing_graphic"],
        properties: {
          clothing_style: { type: "string" },
          occasion: { type: "string" },
          holiday: { type: "string" },
          clothing_graphic: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 2 },
        },
      },
    });
    if (ai.clothing_style) pick["Clothing style"] = [ai.clothing_style];
    if (ai.occasion) pick.Occasion = [ai.occasion];
    if (ai.holiday) pick.Holiday = [ai.holiday];
    if (ai.clothing_graphic?.length) pick["Clothing graphic"] = ai.clothing_graphic.slice(0, 2);
  } catch {
    notes.push("Tasarıma özel özellikler seçilemedi; sabit olanlar eklendi.");
  }
  for (const [name, vals] of Object.entries(pick)) {
    const p = byName(name);
    if (!p) continue;
    const hits = vals.map((v) => p.possible_values.find((x) => x.name.toLowerCase() === v.toLowerCase())).filter((x): x is { value_id: number; name: string } => !!x);
    if (!hits.length) continue;
    const use = p.is_multivalued === false ? hits.slice(0, 1) : hits;
    try {
      await etsyFetch(`/shops/${shop}/listings/${lid}/properties/${p.property_id}`, {
        method: "PUT",
        form: { value_ids: use.map((h) => h.value_id).join(","), values: use.map((h) => h.name).join(",") },
      });
    } catch (e) {
      notes.push(`Özellik ${name}: ${e instanceof Error ? e.message : "eklenemedi"}`);
    }
    await sleep(GAP);
  }
}

/** Mockup görsel açıklaması (alt text) */
export function mockAlt(title: string, tplColor: string | undefined, k: number, n: number) {
  const color = (tplColor ?? "").trim();
  const art = /^[aeiou]/i.test(color || "Comfort") ? "an" : "a";
  return `${title} on ${art} ${color ? color + " " : ""}Comfort Colors t-shirt, photo ${k} of ${n}`.slice(0, 250);
}
