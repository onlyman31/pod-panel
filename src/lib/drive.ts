import "server-only";
import { createSign } from "node:crypto";
import { createClient } from "@/lib/supabase/server";

const SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const FOLDER_MIME = "application/vnd.google-apps.folder";

export class DriveError extends Error {
  constructor(
    message: string,
    public kind: "not_connected" | "auth" | "not_found" | "api" | "network",
  ) {
    super(message);
  }
}

type ServiceKey = { client_email: string; private_key: string; token_uri?: string };

export function parseServiceKey(json: string): ServiceKey {
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(json);
  } catch {
    throw new DriveError("Anahtar dosyası okunamadı. JSON dosyasının içeriğinin tamamını yapıştır.", "auth");
  }
  if (obj.type !== "service_account" || typeof obj.client_email !== "string" || typeof obj.private_key !== "string") {
    throw new DriveError("Bu bir servis hesabı anahtarı değil. Google Cloud'dan indirdiğin JSON dosyasını yapıştır.", "auth");
  }
  return { client_email: obj.client_email, private_key: obj.private_key, token_uri: obj.token_uri as string | undefined };
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

async function fetchAccessToken(key: ServiceKey): Promise<{ token: string; expiresAt: number }> {
  const now = Math.floor(Date.now() / 1000);
  const aud = key.token_uri || "https://oauth2.googleapis.com/token";
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: key.client_email, scope: SCOPE, aud, iat: now, exp: now + 3600 }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  let signature: string;
  try {
    signature = signer.sign(key.private_key).toString("base64url");
  } catch {
    throw new DriveError("Anahtar dosyasındaki özel anahtar bozuk.", "auth");
  }
  const assertion = `${header}.${claims}.${signature}`;

  let res: Response;
  try {
    res = await fetch(aud, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new DriveError("Google'a ulaşılamadı.", "network");
  }
  const body = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
  if (!res.ok || !body?.access_token) {
    throw new DriveError("Google bu anahtarı kabul etmedi (anahtar silinmiş ya da Drive API kapalı olabilir).", "auth");
  }
  return { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
}

/** Anahtar kaydedilmeden önce: Google'dan token alınabiliyor mu? */
export async function testServiceKey(json: string) {
  const key = parseServiceKey(json);
  await fetchAccessToken(key);
  return key.client_email;
}

const tokenCache = new Map<string, { token: string; expiresAt: number }>();

async function getToken(): Promise<string> {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  const uid = u.user?.id;
  if (!uid) throw new DriveError("Giriş yapılmamış.", "auth");
  const hit = tokenCache.get(uid);
  if (hit && hit.expiresAt - Date.now() > 120_000) return hit.token;

  const { data, error } = await supabase.rpc("drive_get_key");
  if (error || !data) throw new DriveError("Google Drive bağlı değil. Ayarlar'dan bağla.", "not_connected");
  const t = await fetchAccessToken(parseServiceKey(data as string));
  tokenCache.set(uid, t);
  return t.token;
}

async function driveGet<T>(path: string, params: Record<string, string>): Promise<T> {
  const token = await getToken();
  const q = new URLSearchParams({ supportsAllDrives: "true", ...params });
  let res: Response;
  try {
    res = await fetch(`https://www.googleapis.com/drive/v3/${path}?${q.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new DriveError("Google Drive'a ulaşılamadı.", "network");
  }
  if (res.status === 404) {
    throw new DriveError("Klasör bulunamadı ya da panelle paylaşılmamış.", "not_found");
  }
  if (!res.ok) throw new DriveError(`Google Drive hata verdi (${res.status}).`, "api");
  return (await res.json()) as T;
}

/** Drive linkinden ya da çıplak kimlikten klasör kimliğini çıkarır */
export function folderIdFrom(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  const m = s.match(/\/folders\/([A-Za-z0-9_-]{10,})/) || s.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
  if (m) return m[1];
  if (/^[A-Za-z0-9_-]{10,}$/.test(s)) return s;
  return null;
}

export type DriveItem = {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  createdTime: string | null;
  modifiedTime: string | null;
  size: number | null;
  thumbnailLink: string | null;
  width: number | null;
  height: number | null;
  webViewLink: string | null;
};

export async function getFolder(id: string) {
  const f = await driveGet<{ id: string; name: string; mimeType: string; parents?: string[] }>(`files/${encodeURIComponent(id)}`, {
    fields: "id,name,mimeType,parents",
  });
  if (f.mimeType !== FOLDER_MIME) throw new DriveError("Bu link bir klasör değil.", "not_found");
  return f;
}

export async function listFolder(id: string): Promise<DriveItem[]> {
  type Raw = {
    id: string;
    name: string;
    mimeType: string;
    createdTime?: string;
    modifiedTime?: string;
    size?: string;
    thumbnailLink?: string;
    webViewLink?: string;
    imageMediaMetadata?: { width?: number; height?: number };
  };
  const out: DriveItem[] = [];
  let pageToken = "";
  for (let i = 0; i < 10; i++) {
    const r = await driveGet<{ files: Raw[]; nextPageToken?: string }>("files", {
      q: `'${id.replace(/'/g, "")}' in parents and trashed = false`,
      fields:
        "nextPageToken,files(id,name,mimeType,createdTime,modifiedTime,size,thumbnailLink,webViewLink,imageMediaMetadata(width,height))",
      pageSize: "1000",
      orderBy: "folder,createdTime desc",
      includeItemsFromAllDrives: "true",
      ...(pageToken ? { pageToken } : {}),
    });
    for (const f of r.files ?? []) {
      out.push({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        isFolder: f.mimeType === FOLDER_MIME,
        createdTime: f.createdTime ?? null,
        modifiedTime: f.modifiedTime ?? null,
        size: f.size ? Number(f.size) : null,
        thumbnailLink: f.thumbnailLink ?? null,
        width: f.imageMediaMetadata?.width ?? null,
        height: f.imageMediaMetadata?.height ?? null,
        webViewLink: f.webViewLink ?? null,
      });
    }
    if (!r.nextPageToken) break;
    pageToken = r.nextPageToken;
  }
  return out;
}

/** Küçük resmi, panelin anahtarıyla Google'dan çekip döndürür (sadece Google küçük resim adresleri) */
export async function fetchThumbnail(url: string): Promise<Response> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new DriveError("Geçersiz adres.", "api");
  }
  if (u.protocol !== "https:" || !/(^|\.)googleusercontent\.com$/.test(u.hostname)) {
    throw new DriveError("İzin verilmeyen adres.", "api");
  }
  const token = await getToken();
  return fetch(u.toString(), { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(15000) });
}

export type DesignHit = { id: string; name: string; modifiedTime: string | null; createdTime: string | null };

/** Panelle paylaşılmış tüm klasörlerde, adında aranan metin geçen görselleri bulur */
export async function searchDesigns(query: string): Promise<DesignHit[]> {
  const q = query.replace(/['\\]/g, " ").trim().slice(0, 100);
  if (q.length < 2) return [];
  const r = await driveGet<{ files: { id: string; name: string; modifiedTime?: string; createdTime?: string }[] }>("files", {
    q: `name contains '${q}' and mimeType contains 'image/' and trashed = false`,
    fields: "files(id,name,modifiedTime,createdTime)",
    pageSize: "30",
    includeItemsFromAllDrives: "true",
    corpora: "allDrives",
  });
  return (r.files ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    modifiedTime: f.modifiedTime ?? null,
    createdTime: f.createdTime ?? null,
  }));
}

export const FILE_ID_RE = /^[A-Za-z0-9_-]{10,200}$/;

/** Dosya kimliğinden güncel küçük resmi çeker (Drive küçük resim linkleri kısa ömürlü olduğu için her seferinde sorulur) */
export async function fetchFileThumbnail(id: string, size = 200): Promise<Response> {
  if (!FILE_ID_RE.test(id)) throw new DriveError("Geçersiz dosya.", "api");
  const f = await driveGet<{ thumbnailLink?: string }>(`files/${id}`, { fields: "thumbnailLink" });
  if (!f.thumbnailLink) throw new DriveError("Küçük resim yok.", "not_found");
  return fetchThumbnail(f.thumbnailLink.replace(/=s\d+$/, `=s${size}`));
}

export type UpscaledFile = { id: string; name: string; mimeType: string; size: number | null };

/** Büyütülmüş klasöründeki görselleri alt klasörleriyle (Upscayl kendi alt klasörünü açar) listeler */
export async function listImagesDeep(folderId: string, depth = 2): Promise<UpscaledFile[]> {
  const out: UpscaledFile[] = [];
  const walk = async (id: string, d: number) => {
    const items = await listFolder(id);
    for (const it of items) {
      if (it.isFolder) {
        if (d > 0) await walk(it.id, d - 1);
      } else if (it.mimeType.startsWith("image/")) {
        out.push({ id: it.id, name: it.name, mimeType: it.mimeType, size: it.size });
      }
    }
  };
  await walk(folderId, depth);
  return out;
}

/** Dosyanın içeriğini servis hesabıyla indirir */
export async function downloadFile(id: string): Promise<Buffer> {
  if (!FILE_ID_RE.test(id)) throw new DriveError("Geçersiz dosya.", "api");
  const token = await getToken();
  let res: Response;
  try {
    res = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    throw new DriveError("Google Drive'a ulaşılamadı.", "network");
  }
  if (!res.ok) throw new DriveError(`Dosya indirilemedi (${res.status}).`, res.status === 404 ? "not_found" : "api");
  return Buffer.from(await res.arrayBuffer());
}

/** Bağlantı testi: okuma anahtarı çalışıyor mu */
export async function checkDriveRead(): Promise<string> {
  const j = await driveGet<{ user?: { emailAddress?: string } }>("about", { fields: "user(emailAddress)" });
  return j.user?.emailAddress ?? "";
}

/** Sipariş eşleme için geniş arama: dosya adında kelime geçen görseller (100'e kadar) + adında kelime geçen klasörlerin içindeki görseller. */
export type WideHit = DesignHit & { folder: string };
export async function searchDesignsWide(words: string[]): Promise<WideHit[]> {
  const out = new Map<string, WideHit>();
  const esc = (w: string) => w.replace(/['\\]/g, " ").trim().slice(0, 60);
  await Promise.all(
    words.map(async (w0) => {
      const w = esc(w0);
      if (w.length < 3) return;
      const [files, folders] = await Promise.all([
        driveGet<{ files: { id: string; name: string; modifiedTime?: string; createdTime?: string }[] }>("files", {
          q: `name contains '${w}' and mimeType contains 'image/' and trashed = false`,
          fields: "files(id,name,modifiedTime,createdTime)",
          pageSize: "100",
          includeItemsFromAllDrives: "true",
          supportsAllDrives: "true",
          corpora: "allDrives",
        }).catch(() => ({ files: [] })),
        driveGet<{ files: { id: string; name: string }[] }>("files", {
          q: `name contains '${w}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
          fields: "files(id,name)",
          pageSize: "10",
          includeItemsFromAllDrives: "true",
          supportsAllDrives: "true",
          corpora: "allDrives",
        }).catch(() => ({ files: [] })),
      ]);
      for (const f of files.files ?? []) if (!out.has(f.id)) out.set(f.id, { id: f.id, name: f.name, modifiedTime: f.modifiedTime ?? null, createdTime: f.createdTime ?? null, folder: "" });
      await Promise.all(
        (folders.files ?? []).slice(0, 5).map(async (fo) => {
          const r = await driveGet<{ files: { id: string; name: string; modifiedTime?: string; createdTime?: string }[] }>("files", {
            q: `'${fo.id}' in parents and mimeType contains 'image/' and trashed = false`,
            fields: "files(id,name,modifiedTime,createdTime)",
            pageSize: "300",
            includeItemsFromAllDrives: "true",
            supportsAllDrives: "true",
            corpora: "allDrives",
          }).catch(() => ({ files: [] }));
          for (const f of r.files ?? []) {
            const prev = out.get(f.id);
            out.set(f.id, { id: f.id, name: f.name, modifiedTime: f.modifiedTime ?? null, createdTime: f.createdTime ?? null, folder: `${prev?.folder ?? ""} ${fo.name}`.trim() });
          }
        }),
      );
    }),
  );
  return [...out.values()];
}
