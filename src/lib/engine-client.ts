"use client";

/**
 * Mockup önizlemesi: "Bilgisayarımda çalıştır" açıksa ve bilgisayardaki motor açıksa çizimi orada yaptırır;
 * değilse (ya da bir sorun olursa) her zamanki gibi sunucudaki motor çizer. Sonuç ikisinde de aynıdır.
 */
export const LOCAL_ENGINE = "http://127.0.0.1:8765";
const KEY = "podMotorYerel";

export function localEngineOn(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
export function setLocalEngine(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {}
  alive = null;
}

let alive: { ok: boolean; at: number } | null = null;
export async function localEngineAlive(force = false): Promise<boolean> {
  if (!force && alive && Date.now() - alive.at < 20000) return alive.ok;
  const ok = await fetch(LOCAL_ENGINE + "/", { signal: AbortSignal.timeout(1500) })
    .then((r) => r.ok)
    .catch(() => false);
  alive = { ok, at: Date.now() };
  return ok;
}

/** fetch("/api/mockups/preview", init) yerine kullanılır; aynı cevabı döndürür */
export async function previewFetch(init: RequestInit): Promise<Response> {
  if (localEngineOn() && (await localEngineAlive())) {
    try {
      const body = JSON.parse(String(init.body ?? "{}"));
      const r = await fetch("/api/mockups/preview", { ...init, body: JSON.stringify({ ...body, plan: true }) });
      const ct = r.headers.get("content-type") ?? "";
      if (ct.startsWith("image/")) return r; // önbellekte hazır görsel
      const j = (await r.json().catch(() => null)) as { ok?: boolean; engine?: unknown; error?: string } | null;
      if (j?.engine) {
        const lr = await fetch(LOCAL_ENGINE + "/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(j.engine),
          signal: init.signal ?? AbortSignal.timeout(120000),
        }).catch(() => null);
        if (lr && lr.ok && (lr.headers.get("content-type") ?? "").startsWith("image/")) return lr;
        alive = null; // motor cevap vermedi: bir dahaki sefere yeniden yoklanır
      } else if (j) {
        return new Response(JSON.stringify(j), { status: r.status, headers: { "Content-Type": "application/json" } });
      }
    } catch {
      /* aşağıda sunucuya düşer */
    }
  }
  return fetch("/api/mockups/preview", init);
}
