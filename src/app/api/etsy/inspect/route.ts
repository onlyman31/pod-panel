import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { EtsyError, etsyCreds, etsyFetch } from "@/lib/etsy";

export const maxDuration = 60;

type Listing = {
  listing_id: number; title: string; state: string; shipping_profile_id: number | null; readiness_state_id?: number | null;
  taxonomy_id: number | null; who_made: string; when_made: string; is_supply: boolean; quantity: number; tags: string[]; materials: string[];
  price: { amount: number; divisor: number }; num_favorers: number; views?: number; processing_min?: number | null; processing_max?: number | null;
  return_policy_id?: number | null; production_partners?: { production_partner_id: number; partner_name: string }[]; is_personalizable?: boolean;
  shop_section_id?: number | null; has_variations?: boolean; should_auto_renew?: boolean; style?: string[];
};
type Inv = { products: { property_values: { property_name: string; values: string[] }[]; offerings: { price: { amount: number; divisor: number }; quantity: number; is_enabled: boolean }[] }[]; price_on_property: number[] };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** SADECE OKUMA: taslak/aktif ilanların yapısı (şablon seçimi için) */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ error: "giriş yok" }, { status: 401 });
  try {
    const c = await etsyCreds();
    const shop = c.shop_id;
    const state = req.nextUrl.searchParams.get("state") ?? "draft";
    const limit = Math.min(50, Number(req.nextUrl.searchParams.get("limit")) || 25);
    const sort = req.nextUrl.searchParams.get("sort") ?? "updated";
    const one = req.nextUrl.searchParams.get("id");
    const list = one
      ? { results: [await etsyFetch<Listing>(`/listings/${one}?includes=Images`)] }
      : await etsyFetch<{ results: Listing[]; count: number }>(`/shops/${shop}/listings?state=${state}&limit=${limit}&sort_on=${sort}&sort_order=desc`);
    const full = req.nextUrl.searchParams.get("full") === "1";
    const out = [];
    for (const l of list.results) {
      const row: Record<string, unknown> = {
        id: l.listing_id, title: l.title, state: l.state, ship: l.shipping_profile_id, ready: l.readiness_state_id ?? null, tax: l.taxonomy_id,
        who: l.who_made, when: l.when_made, supply: l.is_supply, qty: l.quantity, price: l.price.amount / l.price.divisor, fav: l.num_favorers, views: l.views,
        ret: l.return_policy_id ?? null, partners: l.production_partners ?? [], pers: l.is_personalizable, section: l.shop_section_id, tags: l.tags.length, mats: l.materials,
      };
      if (full) {
        const inv = await etsyFetch<Inv>(`/listings/${l.listing_id}/inventory`);
        await sleep(150);
        const imgs = await etsyFetch<{ results: { listing_image_id: number; url_570xN: string; rank: number; full_width?: number; full_height?: number }[] }>(`/listings/${l.listing_id}/images`);
        await sleep(150);
        const props = new Map<string, Set<string>>();
        const prices = new Map<string, number>();
        for (const p of inv.products) {
          for (const pv of p.property_values) {
            const s = props.get(pv.property_name) ?? new Set();
            pv.values.forEach((v) => s.add(v));
            props.set(pv.property_name, s);
          }
          const key = p.property_values.map((pv) => pv.values.join("/")).join(" | ");
          const o = p.offerings[0];
          if (o) prices.set(key, o.price.amount / o.price.divisor);
        }
        row.props = Object.fromEntries([...props].map(([k, v]) => [k, [...v]]));
        row.variants = inv.products.length;
        row.priceOn = inv.price_on_property;
        row.prices = Object.fromEntries([...prices].slice(0, 400));
        row.images = imgs.results.map((i) => ({ id: i.listing_image_id, rank: i.rank, url: i.url_570xN }));
      }
      out.push(row);
    }
    return NextResponse.json({ shop, count: (list as { count?: number }).count ?? out.length, listings: out });
  } catch (e) {
    return NextResponse.json({ error: e instanceof EtsyError ? e.message : String(e) }, { status: 500 });
  }
}
