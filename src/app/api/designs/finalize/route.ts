import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { darkShirtVersion, fitToPrint, PRINT_W, PRINT_H, PRINT_DPI } from "@/lib/print-prep";
import { listImagesDeep, downloadFile, DriveError } from "@/lib/drive";
import { accessToken, createFolder, deleteFile, uploadLarge, DriveWriteError } from "@/lib/drive-oauth";
import { applyPrintStyle, isPrintStyle, PRINT_STYLE_TR } from "@/lib/print-style";

export const maxDuration = 300;

const PER_CALL = 4;
const TIME_BUDGET = 200_000;

const safeName = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "") || "Genel";

/**
 * "Büyütülenleri tamamla": Upscayl'ın "Büyütülmüş" klasörüne bıraktığı dosyaları bulur,
 * 4200×4800 · 300 DPI son haline getirir ve "Baskı Dosyaları/<Mağaza>" klasörüne koyar.
 */
export async function POST() {
  const started = Date.now();
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });

  const { data: dw } = await supabase.from("drive_oauth").select("upscaled_folder_id, print_folder_id, shop_folders").maybeSingle();
  if (!dw?.upscaled_folder_id || !dw.print_folder_id)
    return NextResponse.json({ ok: false, error: "Drive klasörleri kurulmamış. Ayarlar'dan Drive'a yazmayı bağla." });

  const { data: waiting } = await supabase
    .from("designs")
    .select("id, shop_id, drive_todo_id, drive_print_id, prep_report, print_path, dark_of")
    .eq("print_status", "clean")
    .order("created_at", { ascending: true })
    .limit(200);
  const rows = waiting ?? [];
  if (rows.length === 0) return NextResponse.json({ ok: true, done: 0, remaining: 0, missing: 0, notes: ["Büyütme bekleyen tasarım yok."] });

  let files;
  try {
    files = await listImagesDeep(dw.upscaled_folder_id as string);
  } catch (e) {
    const msg = e instanceof DriveError ? e.message : "Büyütülmüş klasörü okunamadı.";
    return NextResponse.json({ ok: false, error: msg + " (Panelin okuma bağlantısı Ayarlar'da bağlı olmalı.)" });
  }

  // Her tasarım için dosya adında "-<ilk 8 hane>" geçen en büyük dosyayı seç
  const matches: { row: (typeof rows)[number]; file: (typeof files)[number] }[] = [];
  let notPng = 0;
  for (const r of rows) {
    const key = "-" + r.id.slice(0, 8);
    const cands = files.filter((f) => f.name.includes(key));
    const png = cands.filter((f) => f.mimeType === "image/png").sort((a, b) => (b.size ?? 0) - (a.size ?? 0));
    if (png[0]) matches.push({ row: r, file: png[0] });
    else if (cands.length) notPng++;
  }

  const shopNames = new Map<string, string>();
  const shopIds = [...new Set(rows.map((r) => r.shop_id).filter(Boolean))] as string[];
  if (shopIds.length) {
    const { data: shops } = await supabase.from("shops").select("id, name").in("id", shopIds);
    for (const s of shops ?? []) shopNames.set(s.id as string, s.name as string);
  }
  const folders = { ...((dw.shop_folders as Record<string, string>) ?? {}) };

  let token: string;
  try {
    token = await accessToken();
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof DriveWriteError ? e.message : "Drive'a yazma izni alınamadı." });
  }

  const notes: string[] = [];
  let done = 0;
  for (const { row, file } of matches.slice(0, PER_CALL)) {
    if (Date.now() - started > TIME_BUDGET) break;
    const shop = row.shop_id ? (shopNames.get(row.shop_id) ?? "Genel") : "Genel";
    try {
      const src = await downloadFile(file.id);
      const { png, scale } = await fitToPrint(src);

      let folderId = folders[shop];
      if (!folderId) {
        folderId = await createFolder(token, shop, dw.print_folder_id as string);
        folders[shop] = folderId;
        await supabase.rpc("drive_oauth_set_shop_folder", { p_shop: shop, p_folder: folderId });
      }
      // Yapay zekâ ile yapılmış KOYU sürüm: kendi baskı dosyası olmaz, ana tasarımın KOYU dosyası olur
      if (row.dark_of) {
        const { data: parent } = await supabase.from("designs").select("id, prep_report").eq("id", row.dark_of as string).maybeSingle();
        if (!parent) throw new Error("Ana tasarım bulunamadı");
        const prevDark = (parent.prep_report as { dark?: { driveId?: string | null } | null } | null)?.dark?.driveId ?? null;
        if (prevDark) await deleteFile(token, prevDark);
        if (row.drive_print_id && row.drive_print_id !== prevDark) await deleteFile(token, row.drive_print_id as string);
        const darkPath = `${u.user.id}/${parent.id}-print-dark.png`;
        await supabase.storage.from("designs").upload(darkPath, png, { contentType: "image/png", upsert: true });
        const upD = await uploadLarge(token, folderId, `${safeName(shop)}-${(parent.id as string).slice(0, 8)}-KOYU.png`, png);
        await supabase
          .from("designs")
          .update({ prep_report: { ...((parent.prep_report as object) ?? {}), dark: { path: darkPath, driveId: upD.id, recolored: 0, ai: true, from: row.id } } })
          .eq("id", parent.id);
        if (row.drive_todo_id) await deleteFile(token, row.drive_todo_id as string);
        await supabase
          .from("designs")
          .update({
            print_status: "ready",
            print_path: darkPath,
            drive_print_id: upD.id,
            drive_todo_id: null,
            prep_report: { ...((row.prep_report as object) ?? {}), drive: `Ana tasarımın KOYU dosyası olarak kondu`, driveLink: upD.webViewLink, finishedAt: new Date().toISOString() },
          })
          .eq("id", row.id);
        done++;
        continue;
      }

      // yeniden tamamlanıyorsa önce eski dosyaları sil: aynı adla iki dosya olunca Drive "(1)" ekliyor
      if (row.drive_print_id) await deleteFile(token, row.drive_print_id as string);
      const prevDarkObj = (row.prep_report as { dark?: { driveId?: string | null; ai?: boolean; path?: string; recolored?: number } | null } | null)?.dark ?? null;
      const keepAiDark = !!prevDarkObj?.ai; // yapay zekâ koyu sürümü varsa otomatik renk değişimi yapılmaz
      const oldDarkFirst = keepAiDark ? null : (prevDarkObj?.driveId ?? null);
      if (oldDarkFirst) await deleteFile(token, oldDarkFirst);
      // mockupta Vintage / DTG 3 / DTG 4 seçildiyse basılacak dosya da o stilde (panel kopyası orijinal kalır)
      const pst = (row.prep_report as { print_style?: string } | null)?.print_style;
      const style = isPrintStyle(pst) ? pst : null;
      const pstr = Number((row.prep_report as { print_strength?: number } | null)?.print_strength ?? 1) || 1;
      const tag = style ? `-${PRINT_STYLE_TR[style]}` : "";
      const up = await uploadLarge(token, folderId, `${safeName(shop)}-${row.id.slice(0, 8)}${tag}.png`, style ? await applyPrintStyle(png, style, pstr) : png);

      const printPath = (row.print_path as string | null) ?? `${u.user.id}/${row.id}-print.png`;
      const st = await supabase.storage.from("designs").upload(printPath, png, { contentType: "image/png", upsert: true });

      // Koyu tişört sürümü: koyu tişörtte okunmayan yazılar krem
      let dark: { path: string; driveId: string | null; recolored: number; ai?: boolean } | null = keepAiDark ? (prevDarkObj as { path: string; driveId: string | null; recolored: number; ai?: boolean }) : null;
      const dv = keepAiDark ? { recolored: 0, png } : await darkShirtVersion(png);
      if (!keepAiDark && dv.recolored > 0) {
        const darkPath = `${u.user.id}/${row.id}-print-dark.png`;
        await supabase.storage.from("designs").upload(darkPath, dv.png, { contentType: "image/png", upsert: true });
        let darkDrive: string | null = null;
        try {
          darkDrive = (await uploadLarge(token, folderId, `${safeName(shop)}-${row.id.slice(0, 8)}-KOYU${tag}.png`, style ? await applyPrintStyle(dv.png, style, pstr) : dv.png)).id;
        } catch {
          darkDrive = null;
        }
        dark = { path: darkPath, driveId: darkDrive, recolored: dv.recolored };
      }

      if (row.drive_todo_id) await deleteFile(token, row.drive_todo_id as string);


      await supabase
        .from("designs")
        .update({
          print_status: "ready",
          print_path: printPath,
          drive_print_id: up.id,
          drive_todo_id: null,
          prep_report: {
            ...((row.prep_report as object) ?? {}),
            upscayl: { source: file.name, finalScale: Math.round(scale * 100) / 100, size: `${PRINT_W}×${PRINT_H}`, dpi: PRINT_DPI },
            drive: `Baskı Dosyaları/${shop} klasörüne kondu`,
            dark,
            driveLink: up.webViewLink,
            finishedAt: new Date().toISOString(),
            ...(st.error ? { storageNote: "Panel kopyası kaydedilemedi" } : {}),
          },
        })
        .eq("id", row.id);
      done++;
    } catch (e) {
      notes.push(`${row.id.slice(0, 8)}: ${e instanceof Error ? e.message : "tamamlanamadı"}`);
    }
  }

  const remaining = Math.max(0, matches.length - done - notes.length);
  const missing = rows.length - matches.length;
  if (notPng) notes.push(`${notPng} dosya PNG değil — Upscayl Ayarlar'da "Save Image As: PNG" seçili olmalı.`);
  return NextResponse.json({ ok: true, done, remaining, missing, notes });
}
