import { unEntity } from "@/lib/shop-analysis";

/** Etsy ekranında görünen (kesik) başlık ile ilan başlığını karşılaştırmak için: harf ve rakamlar aynen, büyük/küçük harf ve noktalama hariç */
export const titleNorm = (s: string) => unEntity(s).toLowerCase().replace(/[®™]/g, "").replace(/[…]|\.\.\.$/g, "").replace(/[^a-z0-9]+/g, " ").trim();
