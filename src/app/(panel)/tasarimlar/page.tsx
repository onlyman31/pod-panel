import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { DriveError, folderIdFrom, getFolder, listFolder, type DriveItem } from "@/lib/drive";
import { DesignGrid } from "./design-grid";

export default async function DesignsPage({ searchParams }: PageProps<"/tasarimlar">) {
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: shops }, { data: drive }] = await Promise.all([
    supabase.from("shops").select("id, name, drive_folder").order("created_at", { ascending: true }),
    supabase.from("drive_connections").select("client_email").maybeSingle(),
  ]);

  const withFolder = (shops ?? [])
    .map((s) => ({ ...s, folderId: folderIdFrom(s.drive_folder ?? "") }))
    .filter((s) => s.folderId);

  const header = (
    <header className="flex flex-col gap-1.5">
      <h1 className="font-display text-[30px] font-bold">Tasarımlar</h1>
      <p className="text-sm text-muted">Mağazalarının Google Drive klasörleri. Panel sadece okur.</p>
    </header>
  );

  if (!drive) {
    return (
      <>
        {header}
        <div className="rounded-xl border border-line bg-white p-8 text-center text-muted">
          Google Drive bağlı değil.{" "}
          <Link href="/ayarlar" className="font-semibold text-accent underline">
            Ayarlar&apos;dan bağla
          </Link>
          .
        </div>
      </>
    );
  }

  if (withFolder.length === 0) {
    return (
      <>
        {header}
        <div className="rounded-xl border border-line bg-white p-8 text-center text-muted">
          Henüz hiçbir mağazaya Drive klasörü eklenmemiş.{" "}
          <Link href="/magazalar" className="font-semibold text-accent underline">
            Mağazalarım&apos;dan klasör linkini ekle
          </Link>
          .
        </div>
      </>
    );
  }

  const shopId = typeof sp.magaza === "string" ? sp.magaza : withFolder[0].id;
  const shop = withFolder.find((s) => s.id === shopId) ?? withFolder[0];
  const rootId = shop.folderId as string;
  const folderParam = typeof sp.klasor === "string" ? sp.klasor : "";
  const currentId = folderParam && /^[A-Za-z0-9_-]{10,}$/.test(folderParam) ? folderParam : rootId;

  let items: DriveItem[] = [];
  let currentName = "";
  let parentId: string | null = null;
  let errorText: string | null = null;
  try {
    const [folder, list] = await Promise.all([getFolder(currentId), listFolder(currentId)]);
    currentName = folder.name;
    parentId = folder.parents?.[0] ?? null;
    items = list;
  } catch (e) {
    errorText =
      e instanceof DriveError && e.kind === "not_found"
        ? `Panel bu klasörü göremiyor. Klasörü Drive'da ${drive.client_email} adresiyle "Görüntüleyen" olarak paylaş.`
        : e instanceof DriveError
          ? e.message
          : "Klasör açılamadı.";
  }

  const link = (folder?: string) => {
    const q = new URLSearchParams({ magaza: shop.id });
    if (folder && folder !== rootId) q.set("klasor", folder);
    return `/tasarimlar?${q.toString()}`;
  };
  const inSub = currentId !== rootId;

  return (
    <>
      {header}

      {withFolder.length > 1 && (
        <nav aria-label="Mağaza" className="flex flex-wrap gap-2">
          {withFolder.map((s) => (
            <Link
              key={s.id}
              href={`/tasarimlar?magaza=${s.id}`}
              aria-current={s.id === shop.id ? "page" : undefined}
              className={
                "flex h-11 items-center rounded-lg border px-4 text-sm font-semibold " +
                (s.id === shop.id ? "border-accent bg-accent text-white" : "border-line-strong bg-white hover:border-accent")
              }
            >
              {s.name}
            </Link>
          ))}
        </nav>
      )}

      <nav aria-label="Klasör yolu" className="flex flex-wrap items-center gap-2 text-sm">
        <Link href={link()} className="font-semibold text-accent underline">
          {shop.name} (ana klasör)
        </Link>
        {inSub && (
          <>
            <span className="text-muted">/</span>
            <span className="font-semibold">{currentName || "…"}</span>
            {parentId && (
              <Link
                href={link(parentId)}
                className="ml-2 flex h-9 items-center rounded-lg border border-line-strong bg-white px-3 text-xs font-semibold hover:border-accent"
              >
                ← Üst klasör
              </Link>
            )}
          </>
        )}
      </nav>

      {errorText ? (
        <p role="alert" className="rounded-lg bg-warn-bg px-4 py-3 text-sm font-semibold text-warn">
          {errorText}
        </p>
      ) : (
        <DesignGrid
          items={items}
          folderHref={items.filter((i) => i.isFolder).map((f) => [f.id, link(f.id)] as [string, string])}
        />
      )}
    </>
  );
}
