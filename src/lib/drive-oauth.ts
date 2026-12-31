import "server-only";
import { createClient } from "@/lib/supabase/server";

export const OAUTH_SCOPES = ["https://www.googleapis.com/auth/drive.file", "openid", "email"];
export const REDIRECT_PATH = "/api/drive/oauth/callback";
const FOLDER_MIME = "application/vnd.google-apps.folder";

export class DriveWriteError extends Error {
  constructor(message: string, public kind: "not_connected" | "auth" | "api" | "network") {
    super(message);
  }
}

export function redirectUri(origin: string) {
  return origin.replace(/\/$/, "") + REDIRECT_PATH;
}

async function creds() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("drive_oauth_get");
  const row = (data as { client_id: string; client_secret: string; refresh_token: string | null }[] | null)?.[0];
  if (!row) throw new DriveWriteError("Drive yazma bağlantısı kurulmamış. Ayarlar'dan bağla.", "not_connected");
  return row;
}

export async function clientIdOnly() {
  return (await creds()).client_id;
}

export async function exchangeCode(code: string, origin: string) {
  const c = await creds();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: c.client_id,
      client_secret: c.client_secret,
      redirect_uri: redirectUri(origin),
      grant_type: "authorization_code",
    }),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => null)) as { refresh_token?: string; access_token?: string; id_token?: string; scope?: string; error?: string } | null;
  if (!res.ok || !body?.access_token) throw new DriveWriteError(`Google izni tamamlanamadı (${body?.error ?? res.status}).`, "auth");
  let email = "";
  if (body.id_token) {
    try {
      email = JSON.parse(Buffer.from(body.id_token.split(".")[1], "base64url").toString()).email ?? "";
    } catch {
      email = "";
    }
  }
  return { refresh: body.refresh_token ?? null, access: body.access_token, email, scope: body.scope ?? "" };
}

const cache = new Map<string, { token: string; exp: number }>();

export async function accessToken(): Promise<string> {
  const c = await creds();
  if (!c.refresh_token) throw new DriveWriteError("Drive'a izin verilmemiş. Ayarlar'dan 'Google ile bağlan'a bas.", "not_connected");
  const hit = cache.get(c.refresh_token);
  if (hit && hit.exp - Date.now() > 120_000) return hit.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c.client_id, client_secret: c.client_secret, refresh_token: c.refresh_token, grant_type: "refresh_token" }),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string } | null;
  if (!res.ok || !body?.access_token)
    throw new DriveWriteError("Google Drive izni geçersiz olmuş. Ayarlar'dan tekrar 'Google ile bağlan'a bas.", "auth");
  cache.set(c.refresh_token, { token: body.access_token, exp: Date.now() + (body.expires_in ?? 3600) * 1000 });
  return body.access_token;
}

async function api<T>(token: string, url: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) }, cache: "no-store", signal: AbortSignal.timeout(120000) });
  } catch {
    throw new DriveWriteError("Google Drive'a ulaşılamadı.", "network");
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!res.ok || !body) throw new DriveWriteError(`Google Drive hata verdi (${res.status})${body?.error?.message ? ": " + body.error.message : ""}`, "api");
  return body;
}

export async function createFolder(token: string, name: string, parent?: string) {
  const r = await api<{ id: string }>(token, "https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}) }),
  });
  return r.id;
}

/** Adıyla klasör bulur (yalnız panelin açtığı klasörleri görür: drive.file izni), yoksa açar */
export async function findOrCreateFolder(token: string, name: string, parent?: string) {
  const q = `mimeType='${FOLDER_MIME}' and trashed=false and name='${name.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}' and '${parent ?? "root"}' in parents`;
  const r = await api<{ files?: { id: string }[] }>(token, `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1&orderBy=createdTime`);
  return r.files?.[0]?.id ?? (await createFolder(token, name, parent));
}

/** Klasördeki, adı verilen önekle başlayan (panelin yüklediği) dosyaları çöpe atar: aynı siparişin eski baskı dosyaları birikmesin */
export async function trashByPrefix(token: string, folderId: string, prefix: string) {
  const q = `trashed=false and '${folderId}' in parents and name contains '${prefix.replace(/'/g, "\\'")}'`;
  const r = await api<{ files?: { id: string; name: string }[] }>(token, `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=50`);
  for (const f of r.files ?? []) {
    if (!f.name.startsWith(prefix)) continue;
    await api(token, `https://www.googleapis.com/drive/v3/files/${f.id}?fields=id`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) }).catch(() => null);
  }
}

/** Klasörü robot (servis) hesapla "görüntüleyen" olarak paylaşır — sadece o klasör */
export async function shareWith(token: string, fileId: string, email: string) {
  await api(token, `https://www.googleapis.com/drive/v3/files/${fileId}/permissions?sendNotificationEmail=false`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "reader", type: "user", emailAddress: email }),
  });
}

/** Dosya yükler (aynı adla varsa üzerine yazmaz, yeni dosya oluşturur) */
export async function uploadFile(token: string, folderId: string, name: string, data: Buffer, mime = "image/png") {
  const boundary = "podpanel" + Math.random().toString(36).slice(2);
  const meta = JSON.stringify({ name, parents: [folderId] });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`),
    data,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const r = await api<{ id: string; webViewLink?: string }>(
    token,
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink",
    { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body },
  );
  return r;
}

/** Büyük dosyalar için parça parça olmayan "resumable" yükleme (tek PUT) */
export async function uploadLarge(token: string, folderId: string, name: string, data: Buffer, mime = "image/png") {
  let init: Response;
  try {
    init = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,webViewLink", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mime,
        "X-Upload-Content-Length": String(data.length),
      },
      body: JSON.stringify({ name, parents: [folderId] }),
      cache: "no-store",
    });
  } catch {
    throw new DriveWriteError("Google Drive'a ulaşılamadı.", "network");
  }
  const loc = init.headers.get("location");
  if (!init.ok || !loc) throw new DriveWriteError(`Google Drive yüklemeyi başlatmadı (${init.status}).`, "api");
  let res: Response;
  try {
    res = await fetch(loc, { method: "PUT", headers: { "Content-Type": mime }, body: new Uint8Array(data), cache: "no-store", signal: AbortSignal.timeout(180000) });
  } catch {
    throw new DriveWriteError("Yükleme yarıda kesildi.", "network");
  }
  const body = (await res.json().catch(() => null)) as { id?: string; webViewLink?: string } | null;
  if (!res.ok || !body?.id) throw new DriveWriteError(`Dosya Drive'a yüklenemedi (${res.status}).`, "api");
  return { id: body.id, webViewLink: body.webViewLink ?? null };
}

export async function deleteFile(token: string, id: string) {
  await fetch(`https://www.googleapis.com/drive/v3/files/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
}

/** Bağlantı sonrası: POD Panel klasörlerini kurar, Büyütülmüş klasörünü robotla paylaşır */
export async function setupFolders(serviceEmail: string | null) {
  const token = await accessToken();
  const root = await createFolder(token, "POD Panel");
  const todo = await createFolder(token, "Büyütülecek", root);
  const upscaled = await createFolder(token, "Büyütülmüş", root);
  const print = await createFolder(token, "Baskı Dosyaları", root);
  if (serviceEmail) await shareWith(token, upscaled, serviceEmail);
  return { root, todo, upscaled, print };
}
