import { NextResponse, type NextRequest } from "next/server";
import { createClient, getAuth } from "@/lib/supabase/server";

export const maxDuration = 60;

// Mockup motoru için tasarımın küçültülmüş kopyaları: her mockup üretiminde yeniden yazılır, yoksa baskı dosyasından yeniden üretilir
const MOCK_CACHE = /-(mock|mock-dark|mock-light|mock-lightm|mockraw|mockraw2)\.png$/;

type Obj = { bucket: string; path: string; size: number; at: string };

// Depolama raporu: kendi klasöründeki tüm dosyaları sayar (SADECE OKUR, hiçbir şey silmez)
export async function GET() {
  const me = await getAuth();
  if (!me) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const supabase = await createClient();
  const out: Obj[] = [];
  const walk = async (bucket: string, prefix: string, depth: number): Promise<void> => {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
      if (error || !data?.length) return;
      const dirs: string[] = [];
      for (const f of data) {
        const p = `${prefix}/${f.name}`;
        if (f.id == null) dirs.push(p);
        else out.push({ bucket, path: p, size: Number((f.metadata as { size?: number } | null)?.size ?? 0), at: f.created_at ?? f.updated_at ?? "" });
      }
      if (depth < 6) for (let i = 0; i < dirs.length; i += 8) await Promise.all(dirs.slice(i, i + 8).map((d) => walk(bucket, d, depth + 1)));
      if (data.length < 1000) return;
    }
  };
  await Promise.all(["designs", "mockups"].map((b) => walk(b, me.id, 0)));
  const now = Date.now();
  const groups = new Map<string, { files: number; bytes: number; old30: number; old30b: number }>();
  for (const o of out) {
    const seg = o.path.split("/").slice(1, -1);
    const key = `${o.bucket}/${seg.slice(0, 2).join("/") || "(kök)"}`;
    const g = groups.get(key) ?? { files: 0, bytes: 0, old30: 0, old30b: 0 };
    g.files++;
    g.bytes += o.size;
    if (o.at && now - new Date(o.at).getTime() > 30 * 86_400_000) {
      g.old30++;
      g.old30b += o.size;
    }
    groups.set(key, g);
  }
  const kindOf = (p: string) => {
    const n = p.split("/").pop() ?? "";
    if (MOCK_CACHE.test(n)) return "Mockup motoru kopyası (yeniden üretilir)";
    if (/-print(-dark)?\.png$/.test(n)) return "Baskı dosyası";
    if (/-s\.png$/.test(n)) return "Küçük önizleme";
    return "Diğer";
  };
  const kinds = new Map<string, { files: number; bytes: number; old14: number; old14b: number }>();
  for (const o of out.filter((x) => x.bucket === "designs")) {
    const k = kindOf(o.path);
    const g = kinds.get(k) ?? { files: 0, bytes: 0, old14: 0, old14b: 0 };
    g.files++;
    g.bytes += o.size;
    if (o.at && now - new Date(o.at).getTime() > 14 * 86_400_000) {
      g.old14++;
      g.old14b += o.size;
    }
    kinds.set(k, g);
  }
  const total = out.reduce((s, o) => s + o.size, 0);
  return NextResponse.json({
    ok: true,
    total,
    files: out.length,
    byBucket: ["designs", "mockups"].map((b) => ({ bucket: b, bytes: out.filter((o) => o.bucket === b).reduce((s, o) => s + o.size, 0), files: out.filter((o) => o.bucket === b).length })),
    kinds: [...kinds.entries()].map(([kind, g]) => ({ kind, ...g })).sort((a, b) => b.bytes - a.bytes),
    groups: [...groups.entries()].map(([k, g]) => ({ folder: k, ...g })).sort((a, b) => b.bytes - a.bytes).slice(0, 60),
    largest: [...out].sort((a, b) => b.size - a.size).slice(0, 25).map((o) => ({ ...o, path: o.path.split("/").slice(1).join("/") })),
  });
}

// Temizlik: SADECE yeniden üretilebilen önizleme önbelleği (mockups/<uid>/prev) ve indirilmiş sipariş baskı dosyaları (designs/<uid>/siparis).
// Başka hiçbir klasöre dokunmaz. Onay (confirm) olmadan çalışmaz.
export async function POST(req: NextRequest) {
  const me = await getAuth();
  if (!me) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { what?: string[]; confirm?: boolean } | null;
  if (!b?.confirm) return NextResponse.json({ ok: false, error: "Onay yok." });
  const ALLOWED: Record<string, { bucket: string; prefix: string }> = {
    prev: { bucket: "mockups", prefix: `${me.id}/prev` },
    siparis: { bucket: "designs", prefix: `${me.id}/siparis` },
  };
  const supabase = await createClient();
  const result: Record<string, { files: number; bytes: number }> = {};
  // Mockup motoru kopyaları: Etsy'ye yüklenmiş ya da 14 günden eski tasarımlarınki (yeni, yüklenmemiş tasarımlara dokunmaz)
  if ((b.what ?? []).includes("mockcache")) {
    // Etsy'ye yüklenmiş tasarımlar: mockupları bitti, motor kopyasına artık gerek yok
    const onEtsy = new Set<string>();
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from("designs").select("id").not("etsy->>listingId", "is", null).range(from, from + 999);
      for (const x of (data ?? []) as { id: string }[]) onEtsy.add(x.id);
      if (!data || data.length < 1000) break;
    }
    const files: { path: string; size: number }[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data } = await supabase.storage.from("designs").list(me.id, { limit: 1000, offset });
      if (!data?.length) break;
      for (const f of data) {
        const at = f.created_at ?? f.updated_at ?? "";
        const did = f.name.match(/^([0-9a-f-]{36})-/)?.[1] ?? "";
        if (f.id != null && MOCK_CACHE.test(f.name) && ((at && Date.now() - new Date(at).getTime() > 14 * 86_400_000) || onEtsy.has(did)))
          files.push({ path: `${me.id}/${f.name}`, size: Number((f.metadata as { size?: number } | null)?.size ?? 0) });
      }
      if (data.length < 1000) break;
    }
    let done = 0;
    let bytes = 0;
    for (let i = 0; i < files.length; i += 100) {
      const part = files.slice(i, i + 100);
      const { error } = await supabase.storage.from("designs").remove(part.map((f) => f.path));
      if (error) return NextResponse.json({ ok: false, error: `Silinirken hata: ${error.message}`, result });
      done += part.length;
      bytes += part.reduce((s, f) => s + f.size, 0);
    }
    result.mockcache = { files: done, bytes };
  }
  for (const w of (b.what ?? []).filter((x) => x in ALLOWED)) {
    const { bucket, prefix } = ALLOWED[w];
    const files: { path: string; size: number }[] = [];
    const walk = async (pre: string, depth: number): Promise<void> => {
      for (let offset = 0; ; offset += 1000) {
        const { data } = await supabase.storage.from(bucket).list(pre, { limit: 1000, offset });
        if (!data?.length) return;
        for (const f of data) {
          if (f.id == null) {
            if (depth < 4) await walk(`${pre}/${f.name}`, depth + 1);
          } else files.push({ path: `${pre}/${f.name}`, size: Number((f.metadata as { size?: number } | null)?.size ?? 0) });
        }
        if (data.length < 1000) return;
      }
    };
    await walk(prefix, 0);
    let done = 0;
    let bytes = 0;
    for (let i = 0; i < files.length; i += 100) {
      const part = files.slice(i, i + 100);
      const { error } = await supabase.storage.from(bucket).remove(part.map((f) => f.path));
      if (error) return NextResponse.json({ ok: false, error: `Silinirken hata: ${error.message}`, result });
      done += part.length;
      bytes += part.reduce((s, f) => s + f.size, 0);
    }
    result[w] = { files: done, bytes };
  }
  return NextResponse.json({ ok: true, result });
}
