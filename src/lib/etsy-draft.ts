import "server-only";
import { createClient } from "@/lib/supabase/server";
import { EtsyError, etsyCreds, etsyFetch } from "@/lib/etsy";
import type { SeoResult } from "@/lib/seo";
import { askJson } from "@/lib/openai";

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
export function pickCover(mocks: MockRow[], tpls: TplRow[], n: number, chosen?: string | null): MockRow | null {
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

/** Sıradaki SKU: ERC-0001, ERC-0002… (panelden gönderilen her ilan bir numara) */
export async function nextSku(): Promise<string> {
  const supabase = await createClient();
  const { data } = await supabase.from("designs").select("etsy").not("etsy->sku", "is", null);
  let max = 0;
  for (const r of data ?? []) {
    const m = /^ERC-(\d+)$/.exec(String((r.etsy as EtsyState | null)?.sku ?? ""));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `ERC-${String(max + 1).padStart(4, "0")}`;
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

/** Varyant/fiyat yapısını SKU ile yazar */
export async function putInventory(lid: number, tpl: EtsyTemplate, sku: string) {
  const inv = { ...tpl.inventory, products: tpl.inventory.products.map((p) => ({ ...p, sku })) };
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

  const { data: d } = await supabase.from("designs").select("id, seo, etsy, product_type, concept, video").eq("id", designId).maybeSingle();
  if (!d) throw new EtsyError("Tasarım bulunamadı.", "api");
  const seo = d.seo as SeoResult | null;
  const prev = (d.etsy as EtsyState | null) ?? null;
  if (prev?.listingId) throw new EtsyError(`Bu tasarım zaten Etsy'de taslak (#${prev.listingId}).`, "api");
  if (!seo || seo.status !== "ready" || !seo.title || !seo.description) throw new EtsyError("SEO hazır değil.", "api");
  const tags = [...new Set((seo.tags ?? []).map((t) => cleanTag(t.k)).filter(Boolean))].slice(0, 13);
  if (tags.length < 13) throw new EtsyError(`Etiket ${tags.length}/13; SEO tamamlanmadan gönderilmez.`, "api");

  const { data: mrows } = await supabase.from("design_mockups").select("id, template_name, storage_path, sort").eq("design_id", designId).order("sort");
  const mocks = (mrows ?? []) as MockRow[];
  if (!mocks.length) throw new EtsyError("Mockup yok.", "api");
  const { data: trows } = await supabase.from("mockup_templates").select("name, color, kind");
  const cover = pickCover(mocks, (trows ?? []) as TplRow[], n, prev?.cover);
  const ordered = cover ? [cover, ...mocks.filter((m) => m !== cover)] : mocks;
  const notes: string[] = [];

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
    price: tpl.minPrice.toFixed(2),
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
  const pushed = await pushMedia(shop, lid, ordered, tpl, d.video as { path?: string; at?: string } | null, setState);
  notes.push(...pushed.notes);
  await setState({ media: pushed.media });

  // 4) varyantlar + fiyatlar (aktif ilandaki yapı aynen)
  await setState({ step: "Varyant ve fiyatlar" });
  await putInventory(lid, tpl, sku);

  return { listingId: lid, notes, cover: cover?.template_name, sku, section: sec.title ?? undefined };
}


type Ordered = MockRow[];

async function uploadMock(shop: number, lid: number, m: MockRow, rank?: number): Promise<number> {
  const supabase = await createClient();
  const { data: blob } = await supabase.storage.from("mockups").download(m.storage_path);
  if (!blob) throw new Error(`${m.template_name} indirilemedi`);
  const fd = new FormData();
  fd.append("image", new File([blob], m.storage_path.split("/").pop() || "mockup.jpg", { type: "image/jpeg" }));
  if (rank) fd.append("rank", String(rank));
  const r = await etsyFetch<{ listing_image_id: number }>(`/shops/${shop}/listings/${lid}/images`, { method: "POST", body: fd });
  return r.listing_image_id;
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

/** İlk gönderim: kapak + mockuplar, sonra chartlar, varsa video; neyin hangi numarayla yüklendiğini döndürür */
async function pushMedia(shop: number, lid: number, ordered: Ordered, tpl: EtsyTemplate, video: { path?: string; at?: string } | null, setState: (s: Partial<EtsyState>) => Promise<void>) {
  const notes: string[] = [];
  const media: EtsyMedia = { mocks: {}, videoAt: null };
  const total = ordered.length + tpl.chartImageIds.length;
  let rank = 1;
  for (const m of ordered) {
    await setState({ step: `Görsel ${rank}/${total}` });
    try {
      const img = await uploadMock(shop, lid, m, rank);
      media.mocks[m.template_name] = { img, v: m.id ?? "" };
      rank++;
    } catch (e) {
      notes.push(`${m.template_name}: ${e instanceof Error ? e.message : "yüklenemedi"}`);
    }
    await sleep(GAP);
  }
  for (const imgId of tpl.chartImageIds) {
    if (rank > 20) break;
    await setState({ step: `Görsel ${rank}/${total}` });
    try {
      const fd = new FormData();
      fd.append("listing_image_id", String(imgId));
      fd.append("rank", String(rank));
      await etsyFetch(`/shops/${shop}/listings/${lid}/images`, { method: "POST", body: fd });
      rank++;
    } catch (e) {
      notes.push(`chart ${imgId}: ${e instanceof Error ? e.message : "eklenemedi"}`);
    }
    await sleep(GAP);
  }
  if (video?.path) {
    await setState({ step: "Video" });
    try {
      await uploadVideo(shop, lid, video.path);
      media.videoAt = video.at ?? null;
    } catch (e) {
      notes.push(`Video eklenemedi (${e instanceof Error ? e.message : "hata"}).`);
    }
  }
  return { notes, media };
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
  const chartSet = new Set(tpl.chartImageIds);
  const { data: mrows } = await supabase.from("design_mockups").select("id, template_name, storage_path, sort").eq("design_id", designId).order("sort");
  const mocks = (mrows ?? []) as MockRow[];
  const { data: trows } = await supabase.from("mockup_templates").select("name, color, kind");
  const cover = pickCover(mocks, (trows ?? []) as TplRow[], 0, st.cover);
  const ordered = cover ? [cover, ...mocks.filter((m) => m !== cover)] : mocks;

  // eski gönderimlerde kayıt yok: Etsy'deki mockup görsellerini sırayla eşleştir (sayılar tutarsa)
  let media: EtsyMedia = st.media ?? { mocks: {}, videoAt: null };
  if (!st.media) {
    const nonChart = [...cur0].sort((x, y) => x.rank - y.rank).filter((i) => !chartSet.has(i.listing_image_id));
    if (nonChart.length === ordered.length) ordered.forEach((m, k) => (media.mocks[m.template_name] = { img: nonChart[k].listing_image_id, v: m.id ?? "" }));
    media = { ...media, videoAt: (d.video as { at?: string } | null)?.at ?? null };
  }

  const toDelete: number[] = [];
  const next: EtsyMedia = { mocks: {}, videoAt: media.videoAt ?? null };
  let changed = 0;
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
      changed++;
    } catch (e) {
      notes.push(`${m.template_name}: ${e instanceof Error ? e.message : "yüklenemedi"}`);
      if (rec) next.mocks[m.template_name] = rec;
    }
    await sleep(GAP);
  }
  // panelde artık olmayan mockuplar + eşleşmeyen eski görseller (chart değil) kaldırılır
  const keepIds = new Set(Object.values(next.mocks).map((x) => x.img));
  for (const i of cur0) if (!chartSet.has(i.listing_image_id) && !keepIds.has(i.listing_image_id)) toDelete.push(i.listing_image_id);
  // eksik chart varsa eklenir
  for (const c of tpl.chartImageIds) {
    if (onEtsy.has(c)) continue;
    const fd = new FormData();
    fd.append("listing_image_id", String(c));
    await etsyFetch(`/shops/${shop}/listings/${lid}/images`, { method: "POST", body: fd }).catch(() => notes.push(`chart ${c} eklenemedi`));
    await sleep(GAP);
  }
  for (const id of [...new Set(toDelete)]) {
    await setState({ step: "Eski görsel kaldırılıyor" });
    await etsyFetch(`/shops/${shop}/listings/${lid}/images/${id}`, { method: "DELETE" }).catch((e) => notes.push(`Eski görsel kaldırılamadı (${e instanceof Error ? e.message : "hata"}).`));
    await sleep(GAP);
  }

  // sıra: kapak + mockuplar, sonra chartlar — sadece farklıysa yeniden sıralanır (silme/yükleme yok)
  const want = [...ordered.map((m) => next.mocks[m.template_name]?.img).filter((x): x is number => !!x), ...tpl.chartImageIds];
  const { results: cur1 } = await etsyFetch<{ results: { listing_image_id: number; rank: number }[] }>(`/listings/${lid}/images`);
  const have = [...cur1].sort((x, y) => x.rank - y.rank).map((i) => i.listing_image_id);
  const wantOnEtsy = want.filter((id) => have.includes(id));
  if (wantOnEtsy.join() !== have.filter((id) => wantOnEtsy.includes(id)).join()) {
    await setState({ step: "Görsel sırası" });
    for (let k = 0; k < wantOnEtsy.length; k++) {
      const fd = new FormData();
      fd.append("listing_image_id", String(wantOnEtsy[k]));
      fd.append("rank", String(k + 1));
      await etsyFetch(`/shops/${shop}/listings/${lid}/images`, { method: "POST", body: fd }).catch((e) => notes.push(`Sıra ayarlanamadı (${e instanceof Error ? e.message : "hata"}).`));
      await sleep(GAP);
    }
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
  if (!changed && notes.length === 0) notes.length = 0;

  // varyant/fiyat + SKU
  await setState({ step: "Varyant ve fiyatlar" });
  const sku = st.sku ?? (await nextSku());
  await putInventory(lid, tpl, sku);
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
