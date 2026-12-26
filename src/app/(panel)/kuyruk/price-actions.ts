"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type PriceRow = { size: string; ours: number | null; rakip: number | null; under: number | null; cost: number; profitOurs: number | null; profitRakip: number | null };
export type PriceCalcResult =
  | {
      ok: true;
      mode: "bizim" | "rakip" | null;
      rows: PriceRow[];
      hook: { label: string; rakip: number; ours: number; cost: number; profit: number } | null;
      ship: number;
      costNote: string;
      draft: number | null;
    }
  | { ok: false; error: string };

type D = { id: string; ref_id: string | null; parent_id: string | null; dark_of: string | null; price_mode: "bizim" | "rakip" | null; etsy: { listingId?: number } | null };

/** Kuyruktaki tasarım için: rakibin fiyatıyla ve bizim fiyatımızla beden başına kâr/zarar */
export async function calcPrices(designId: string): Promise<PriceCalcResult> {
  try {
    const supabase = await createClient();
    const { data } = await supabase.from("designs").select("id, ref_id, parent_id, dark_of, price_mode, etsy").eq("id", designId).maybeSingle();
    const d = data as D | null;
    if (!d) return { ok: false, error: "Tasarım bulunamadı." };
    const { marketFor, refOf, loadTemplate } = await import("@/lib/etsy-draft");
    const rm = await import("@/lib/rakip-market");
    const mk = await marketFor(await refOf(d));
    if (!mk?.hook) return { ok: false, error: "Bu tasarımın rakip fiyat bilgisi yok (referans Etsy linkiyle eklenmemiş)." };
    const tpl = await loadTemplate();
    if (!tpl) return { ok: false, error: "Etsy şablonu kayıtlı değil." };
    const costs = await rm.podbulCostBySize();
    const costOf = (sz: string) => costs.bySize[sz] ?? costs.avg ?? 0;
    // bizim normal fiyatımız beden başına (kanca uygulanmış yapıdan)
    const ours = rm.applyMarket(tpl.inventory, mk, "bizim").inv;
    const oursBySize: Record<string, number> = {};
    for (const sz of rm.SIZES) {
      const ps = ours.products.filter((p) => rm.normSize(p.property_values.filter((v) => /size/i.test(v.property_name)).flatMap((v) => v.values).join(" ")) === sz).flatMap((p) => p.offerings.filter((o) => o.is_enabled).map((o) => o.price));
      if (!ps.length) continue;
      const cnt = new Map<number, number>();
      for (const x of ps) cnt.set(x, (cnt.get(x) ?? 0) + 1);
      oursBySize[sz] = [...cnt.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
    }
    const rows: PriceRow[] = rm.SIZES.filter((sz) => oursBySize[sz] != null || mk.bySize[sz] != null).map((sz) => {
      const o = oursBySize[sz] ?? null;
      const r = mk.bySize[sz] ?? null;
      const under = r != null ? Math.round((r - rm.UNDERCUT) * 100) / 100 : null;
      const c = costOf(sz);
      return { size: sz, ours: o, rakip: r, under, cost: c, profitOurs: o != null ? rm.profitAt(o, c) : null, profitRakip: under != null ? rm.profitAt(under, c) : null };
    });
    const hs = mk.hook.shirt && mk.hook.size ? mk.hook.size : "S";
    const hc = (mk.hook.shirt && mk.hook.color) || mk.cover?.worst || "";
    const hp = Math.round((mk.hook.price - rm.UNDERCUT) * 100) / 100;
    const hook = { label: `${hs}${hc ? " " + hc : ""}`, rakip: mk.hook.price, ours: hp, cost: costOf(hs), profit: rm.profitAt(hp, costOf(hs)) };
    const costNote = costs.n ? `Podbul ürün+baskı maliyeti son ${costs.n} siparişin ortalaması.` : "Podbul maliyeti okunamadı; maliyet 0 sayıldı.";
    return { ok: true, mode: d.price_mode, rows, hook, ship: rm.SHIP_COST, costNote, draft: d.etsy?.listingId ?? null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Hesaplanamadı." };
  }
}

/** Normal fiyat seçimi: "bizim" ya da "rakip" (rakipten 0,20 $ aşağı). Etsy'de taslak varsa (yayında değilse) fiyatları taslağa da yazar. */
export async function setPriceMode(designId: string, mode: "bizim" | "rakip"): Promise<{ ok: boolean; note?: string; error?: string }> {
  try {
    const supabase = await createClient();
    const { data } = await supabase.from("designs").select("id, ref_id, parent_id, dark_of, price_mode, etsy").eq("id", designId).maybeSingle();
    const d = data as (D & { etsy: { listingId?: number; sku?: string } | null }) | null;
    if (!d) return { ok: false, error: "Tasarım bulunamadı." };
    const { error } = await supabase.from("designs").update({ price_mode: mode }).eq("id", designId);
    if (error) return { ok: false, error: "Kaydedilemedi." };
    revalidatePath("/kuyruk");
    const lid = d.etsy?.listingId;
    if (!lid) return { ok: true, note: "Seçim kaydedildi; taslak gönderilirken bu fiyatlar kullanılacak." };
    const { etsyFetch } = await import("@/lib/etsy");
    const l = await etsyFetch<{ state: string }>(`/listings/${lid}`);
    if (l.state !== "draft") return { ok: true, note: "Seçim kaydedildi. İlan artık taslak değil; Etsy'deki fiyatlara dokunulmadı." };
    const { marketFor, refOf, loadTemplate, putInventory, nextSku } = await import("@/lib/etsy-draft");
    const { applyMarket } = await import("@/lib/rakip-market");
    const tpl = await loadTemplate();
    if (!tpl) return { ok: true, note: "Seçim kaydedildi; Etsy şablonu olmadığı için taslağa yazılamadı." };
    const mk = await marketFor(await refOf(d));
    const priced = applyMarket(tpl.inventory, mk, mode);
    await putInventory(lid, tpl, d.etsy?.sku ?? (await nextSku()), priced.inv);
    return { ok: true, note: "Fiyatlar Etsy taslağına yazıldı." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Kaydedilemedi." };
  }
}
