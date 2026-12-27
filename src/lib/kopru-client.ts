"use client";

/** Köprü eklentisiyle konuşma (panel → eklenti). Eklenti yoksa null döner. */
export const KOPRU_ID = "podkkipfohgbgegjgccobokaibajophl";

type ChromeRt = { runtime?: { sendMessage?: (id: string, msg: unknown, cb: (r: unknown) => void) => void; lastError?: unknown } };

export function kopruSend<T>(msg: unknown, timeoutMs = 4000): Promise<T | null> {
  return new Promise((resolve) => {
    const c = (window as unknown as { chrome?: ChromeRt }).chrome;
    if (!c?.runtime?.sendMessage) return resolve(null);
    try {
      c.runtime.sendMessage(KOPRU_ID, msg, (r) => {
        void c.runtime?.lastError;
        resolve((r as T) ?? null);
      });
    } catch {
      resolve(null);
    }
    setTimeout(() => resolve(null), timeoutMs);
  });
}

export type ErankState = { running: boolean; done: number; total: number; msg: string; error?: string | null; at?: number };

/** eRank kuyruğundaki bekleyen aramaları köprüye ŞİMDİ yaptırır; bitene kadar bekler (en fazla ~4 dk).
 *  onProgress ile durum bildirir. Köprü yoksa false döner (kuyruk gece görevine kalır). */
/** eRank Köprüsü (erank-bridge 1.2) eklentisi: arka plan sekmesinde arar; bitince "… arama tamamlandı" der */
async function runBridgeNow(onProgress?: (s: ErankState) => void, maxMs?: number): Promise<{ ok: boolean; reason?: string }> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: { ok: boolean; reason?: string }) => {
      if (done) return;
      done = true;
      window.removeEventListener("message", onMsg);
      clearTimeout(timer);
      resolve(r);
    };
    const onMsg = (e: MessageEvent) => {
      if (e.data?.source !== "erank-bridge" || typeof e.data.text !== "string") return;
      const t = e.data.text as string;
      onProgress?.({ running: !/tamamlandı|hak|giriş|Hata/i.test(t), msg: t, done: 0, total: 0 });
      if (/tamamlandı/i.test(t)) finish({ ok: true });
      else if (/giriş|hak|Hata/i.test(t)) finish({ ok: false, reason: t });
    };
    window.addEventListener("message", onMsg);
    // köprü uzun bir tur yaparken ("önceki tur sürüyor") sayfa dakikalarca beklemesin: süre dolunca eldeki veriyle devam edilir
    const timer = setTimeout(() => finish(maxMs ? { ok: false, reason: "eRank araması sürüyor, bitmesi beklenmedi." } : { ok: true }), maxMs ?? 300_000);
    window.postMessage({ source: "pod-panel", type: "erank-now" }, "*");
  });
}

export async function runErankNow(onProgress?: (s: ErankState) => void, opts?: { maxMs?: number }): Promise<{ ok: boolean; reason?: string }> {
  // yeni eRank Köprüsü kuruluysa onu kullan (eski "POD Panel Köprü" eklentisi kaldırıldı)
  if (typeof document !== "undefined" && document.documentElement.dataset.erankBridge) return runBridgeNow(onProgress, opts?.maxMs);
  let start = await kopruSend<{ ok: boolean; error?: string }>({ type: "erank" });
  if (start && !start.ok) {
    // köprü eRank anahtarını almamış olabilir: eşle ve tekrar dene
    const { getKopruPairing } = await import("@/app/(panel)/analiz/actions");
    const pr = await getKopruPairing();
    if (pr.ok) {
      await kopruSend({ type: "pair", token: pr.token, kwToken: pr.kwToken, shopId: pr.shopId, delaySec: pr.delaySec, nightHour: pr.nightHour });
      start = await kopruSend<{ ok: boolean; error?: string }>({ type: "erank" });
    }
  }
  if (!start) return { ok: false, reason: "eRank Köprüsü eklentisi bu tarayıcıda yok." };
  if (!start.ok) return { ok: false, reason: start.error ?? "Köprü eRank'i başlatamadı." };
  const t0 = Date.now();
  while (Date.now() - t0 < 240_000) {
    await new Promise((r) => setTimeout(r, 2500));
    const p = await kopruSend<{ ok: boolean; erank?: ErankState }>({ type: "ping" });
    const e = p?.erank;
    if (e) onProgress?.(e);
    if (e && !e.running) return e.error ? { ok: false, reason: e.error } : { ok: true };
  }
  return { ok: false, reason: "eRank araması uzun sürdü; sonuçlar gelince bankaya yazılır." };
}
