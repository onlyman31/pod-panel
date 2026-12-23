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

/** Sunucudaki (Vercel) motor yedek olarak kullanılsın mı? Varsayılan: evet */
const KEY_VERCEL = "podMotorVercelKapali";
export function vercelEngineOn(): boolean {
  try {
    return localStorage.getItem(KEY_VERCEL) !== "1";
  } catch {
    return true;
  }
}
export function setVercelEngine(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY_VERCEL);
    else localStorage.setItem(KEY_VERCEL, "1");
  } catch {}
}

function noEngine(): Response {
  return new Response(
    JSON.stringify({ ok: false, error: "Bilgisayardaki mockup motoru açık değil, Vercel de kapalı (Ayarlar → Mockup motoru)." }),
    { status: 503, headers: { "Content-Type": "application/json" } },
  );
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
  if (!vercelEngineOn()) {
    // Vercel kapalı: sunucudaki motoru çalıştırma. Önbellekte hazır görsel varsa onu ver, yoksa hata.
    try {
      const body = JSON.parse(String(init.body ?? "{}"));
      const r = await fetch("/api/mockups/preview", { ...init, body: JSON.stringify({ ...body, plan: true }) });
      if ((r.headers.get("content-type") ?? "").startsWith("image/")) return r;
      const j = (await r.json().catch(() => null)) as { engine?: unknown } | null;
      if (j && !j.engine) return new Response(JSON.stringify(j), { status: r.status, headers: { "Content-Type": "application/json" } });
    } catch {}
    return noEngine();
  }
  return fetch("/api/mockups/preview", init);
}

export type LocalChromeProfile = { dir: string; name: string; email: string; person: string; exists: boolean };
/** Bilgisayardaki motor: Chrome'un profil listesini okur (hangi klasör hangi Gmail). Motor kapalıysa null. */
export async function chromeProfiles(): Promise<{ ok: boolean; profiles?: LocalChromeProfile[]; error?: string } | null> {
  return fetch(LOCAL_ENGINE + "/chrome-profiles", { signal: AbortSignal.timeout(4000) })
    .then((r) => (r.ok ? r.json() : r.status === 404 ? { ok: false, error: "eski" } : null))
    .catch(() => null);
}
