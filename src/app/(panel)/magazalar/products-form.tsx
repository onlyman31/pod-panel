"use client";

import { useActionState } from "react";
import { saveShopProducts, type FormState } from "../actions";
import { PRODUCTS, PRODUCT_KEYS } from "@/lib/products";

export function ProductsForm({ shopId, selected }: { shopId: string; selected: string[] }) {
  const [state, action, pending] = useActionState(saveShopProducts.bind(null, shopId), { error: null } as FormState);
  return (
    <form action={action} className="flex flex-col gap-2">
      <span className="text-[13px] font-semibold">Bu mağazada sattığın ürünler</span>
      <div className="flex flex-col gap-1.5">
        {PRODUCT_KEYS.map((k) => (
          <label key={k} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="products" value={k} defaultChecked={selected.includes(k)} />
            {PRODUCTS[k].label}
          </label>
        ))}
      </div>
      {state.error && <p className="text-xs font-semibold text-warn">{state.error}</p>}
      {state.ok && <p className="text-xs font-semibold text-ok">Kaydedildi. Trend önerileri bu ürünlere göre yapılacak.</p>}
      <button type="submit" disabled={pending} className="h-9 w-fit cursor-pointer rounded-lg border border-line-strong px-3 text-sm font-semibold hover:border-ink disabled:opacity-60">
        {pending ? "Kaydediliyor…" : "Ürünleri kaydet"}
      </button>
    </form>
  );
}
