/** Ayarlar merkezi (gizli olmayan): Chrome profilleri, mağaza eşleme, takip edilen mailler, tarayıcı işleri */
export type ChromeProfile = { id: string; label: string; dir: string; email: string };
export type ShopMap = { etsy?: string; erank?: string; podbul?: string };
export type WatchMail = { email: string; note?: string };
export type BrowserJobs = { delaySec: number; nightHour: number };
export type AppSettings = {
  profiles: ChromeProfile[];
  shopMap: Record<string, ShopMap>;
  mails: WatchMail[];
  browser: BrowserJobs;
  /** Başlık kalıbı: benim kuralım (Comfort Colors başta) ya da rakiplerin kazanan ilanlarından öğrenilen */
  titleMode: "benim" | "rakip";
};

export const DEFAULT_SETTINGS: AppSettings = {
  profiles: [],
  shopMap: {},
  mails: [],
  browser: { delaySec: 8, nightHour: 3 },
  titleMode: "benim",
};

export function normalizeSettings(raw: unknown): AppSettings {
  const d = (raw ?? {}) as Partial<AppSettings>;
  const b = (d.browser ?? {}) as Partial<BrowserJobs>;
  return {
    profiles: Array.isArray(d.profiles) ? d.profiles.filter((p) => p && typeof p.id === "string") : [],
    shopMap: d.shopMap && typeof d.shopMap === "object" ? d.shopMap : {},
    mails: Array.isArray(d.mails) ? d.mails.filter((m) => m && typeof m.email === "string") : [],
    titleMode: d.titleMode === "rakip" ? "rakip" : "benim",
    browser: {
      delaySec: Math.min(60, Math.max(5, Number(b.delaySec) || DEFAULT_SETTINGS.browser.delaySec)),
      nightHour: Math.min(23, Math.max(0, Number.isFinite(Number(b.nightHour)) ? Number(b.nightHour) : DEFAULT_SETTINGS.browser.nightHour)),
    },
  };
}
