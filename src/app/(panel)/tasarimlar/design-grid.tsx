"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

type Item = {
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

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });

function sizeText(b: number | null) {
  if (b == null) return "";
  if (b > 1024 * 1024) return (b / 1024 / 1024).toFixed(1) + " MB";
  return Math.round(b / 1024) + " KB";
}

function thumbSrc(link: string | null) {
  if (!link) return null;
  // Google küçük resim boyutunu büyüt (=s220 → =s400)
  const bigger = link.replace(/=s\d+(-c)?$/, "=s400");
  return `/api/drive/thumb?u=${encodeURIComponent(bigger)}`;
}

export function DesignGrid({ items, folderHref }: { items: Item[]; folderHref: [string, string][] }) {
  const [q, setQ] = useState("");
  const hrefs = useMemo(() => new Map(folderHref), [folderHref]);
  const needle = q.trim().toLocaleLowerCase("tr-TR");
  const shown = needle ? items.filter((i) => i.name.toLocaleLowerCase("tr-TR").includes(needle)) : items;
  const folders = shown.filter((i) => i.isFolder);
  const files = shown.filter((i) => !i.isFolder);

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-w-[260px] flex-1 flex-col gap-1 text-[13px] font-semibold sm:max-w-md">
          Bu klasörde ara
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="örn. highland cow"
            className="h-11 rounded-lg border border-line-strong bg-white px-3 text-sm font-normal outline-none focus:border-accent"
          />
        </label>
        <span className="self-end pb-3 text-sm text-muted">
          {folders.length} klasör · {files.length} dosya
        </span>
      </div>

      {folders.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
          {folders.map((f) => (
            <Link
              key={f.id}
              href={hrefs.get(f.id) ?? "#"}
              className="flex min-h-14 items-center gap-3 rounded-xl border border-line bg-white px-4 py-3 text-sm font-semibold hover:border-accent"
            >
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-muted">
                <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
              </svg>
              <span className="break-all">{f.name}</span>
            </Link>
          ))}
        </div>
      )}

      {files.length === 0 ? (
        folders.length === 0 && (
          <div className="rounded-xl border border-line bg-white p-8 text-center text-muted">
            {needle ? "Aramaya uyan dosya yok." : "Bu klasör boş."}
          </div>
        )
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
          {files.map((f) => {
            const src = thumbSrc(f.thumbnailLink);
            return (
              <a
                key={f.id}
                href={f.webViewLink ?? "#"}
                target="_blank"
                rel="noreferrer"
                className="flex flex-col overflow-hidden rounded-xl border border-line bg-white hover:border-accent"
              >
                <div className="flex aspect-square items-center justify-center bg-[repeating-conic-gradient(#eef1f5_0_25%,#fff_0_50%)] bg-[length:20px_20px]">
                  {src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={src} alt={f.name} loading="lazy" className="h-full w-full object-contain" />
                  ) : (
                    <span className="px-3 text-center text-xs text-muted">Önizleme yok</span>
                  )}
                </div>
                <div className="flex flex-col gap-1 p-3">
                  <div className="break-all text-sm font-semibold">{f.name}</div>
                  <div className="text-xs text-muted">
                    Tasarlandı: {f.createdTime ? dateFmt.format(new Date(f.createdTime)) : "—"}
                  </div>
                  <div className="text-xs text-muted">
                    {[f.width && f.height ? `${f.width}×${f.height}` : "", sizeText(f.size)].filter(Boolean).join(" · ")}
                  </div>
                </div>
              </a>
            );
          })}
        </div>
      )}
    </>
  );
}
