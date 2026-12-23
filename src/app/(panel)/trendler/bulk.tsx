"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useState } from "react";
import { deleteDesigns, setDesignsSaved } from "../actions";
import { bulkRefs } from "../studyo/actions";

type Ctx = { sel: Set<string>; toggle: (id: string) => void; setMany: (ids: string[], on: boolean) => void; clear: () => void };
const BulkCtx = createContext<Ctx | null>(null);

/** Tasarım listesinde toplu seçim (tek tek, günün hepsi, tümü) ve toplu işlemler */
export function BulkProvider({ allIds, kind = "design", children }: { allIds: string[]; kind?: "design" | "ref"; children: React.ReactNode }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const ctx: Ctx = {
    sel,
    toggle: (id) =>
      setSel((s) => {
        const n = new Set(s);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
    setMany: (ids, on) =>
      setSel((s) => {
        const n = new Set(s);
        for (const id of ids) {
          if (on) n.add(id);
          else n.delete(id);
        }
        return n;
      }),
    clear: () => setSel(new Set()),
  };
  return (
    <BulkCtx.Provider value={ctx}>
      <BulkBar allIds={allIds} kind={kind} />
      {children}
    </BulkCtx.Provider>
  );
}

function BulkBar({ allIds, kind }: { allIds: string[]; kind: "design" | "ref" }) {
  const c = useContext(BulkCtx)!;
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [ask, setAsk] = useState(false);
  const [msg, setMsg] = useState("");
  const ids = [...c.sel].filter((x) => allIds.includes(x));
  const all = allIds.length > 0 && ids.length === allIds.length;
  const btn = "h-8 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-sm font-semibold hover:border-ink disabled:opacity-40";

  const clean = async () => {
    setBusy("clean");
    let done = 0;
    const queue = [...ids];
    const worker = async () => {
      while (queue.length) {
        const id = queue.shift()!;
        await fetch("/api/designs/prepare", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => null);
        done++;
        setMsg(`🧹 Temizleniyor… ${done}/${ids.length}`);
      }
    };
    await Promise.all([worker(), worker()]);
    setMsg(`🧹 ${ids.length} tasarım temizlendi.`);
    setBusy("");
    router.refresh();
  };

  return (
    <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white/95 p-2.5 shadow-sm backdrop-blur">
      <label className="flex cursor-pointer items-center gap-2 px-1 text-sm font-semibold">
        <input type="checkbox" className="h-4 w-4 accent-[#1a1d24]" checked={all} onChange={(e) => c.setMany(allIds, e.target.checked)} />
        Tümünü seç
      </label>
      <span className="text-sm text-muted">{ids.length ? `${ids.length} seçili` : kind === "ref" ? "Kartların köşesindeki kutudan seç" : "Kartların köşesindeki kutudan ya da gün başlığından seç"}</span>
      {ids.length > 0 && (
        <>
          {kind === "ref" ? (
            <button
              type="button"
              className={btn}
              disabled={!!busy}
              onClick={async () => {
                setBusy("arch");
                const r = await bulkRefs(ids, "archive");
                setBusy("");
                c.clear();
                setMsg(r.ok ? `🗄 ${r.n} referans arşivlendi.` : "Arşivlenemedi.");
                router.refresh();
              }}
            >
              🗄 Arşivle
            </button>
          ) : (
          <>
          <button type="button" className={btn} disabled={!!busy} onClick={clean}>
            🧹 Arka planı temizle
          </button>
          <button
            type="button"
            className={btn}
            disabled={!!busy}
            onClick={async () => {
              setBusy("save");
              await setDesignsSaved(ids, true);
              // tek tek "Sakla" gibi: temizlik → mockup → SEO hemen başlar (arka planda sürer)
              let n = 0;
              for (const id of ids) {
                await fetch("/api/designs/flow", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, prep: true, mock: true, seo: true }) }).catch(() => null);
                setMsg(`♥ Saklandı, işler başlatılıyor… ${++n}/${ids.length}`);
              }
              setBusy("");
              c.clear();
              setMsg(`♥ ${ids.length} tasarım saklandı; temizlik, mockup ve SEO başladı.`);
              router.refresh();
            }}
          >
            ♥ Sakla
          </button>
          </>
          )}
          {!ask ? (
            <button type="button" className={btn + " text-warn"} disabled={!!busy} onClick={() => setAsk(true)}>
              🗑 Sil
            </button>
          ) : (
            <span className="flex items-center gap-1.5 rounded-md bg-[#fdecec] px-2 py-1 text-sm">
              {ids.length} {kind === "ref" ? "referans" : "tasarım"} kalıcı silinsin mi?
              <button
                type="button"
                className="h-7 cursor-pointer rounded bg-[#c0392b] px-2.5 font-semibold text-white disabled:opacity-50"
                disabled={!!busy}
                onClick={async () => {
                  setBusy("del");
                  const r = kind === "ref" ? await bulkRefs(ids, "delete") : await deleteDesigns(ids);
                  setBusy("");
                  setAsk(false);
                  c.clear();
                  setMsg(r.ok ? `🗑 ${r.n} ${kind === "ref" ? "referans" : "tasarım"} silindi.` : "Silinemedi.");
                  router.refresh();
                }}
              >
                {busy === "del" ? "Siliniyor…" : "Evet, sil"}
              </button>
              <button type="button" className="h-7 cursor-pointer rounded border border-line-strong bg-white px-2" onClick={() => setAsk(false)}>
                Vazgeç
              </button>
            </span>
          )}
          <button type="button" className="text-sm text-muted hover:text-ink" onClick={c.clear}>
            Seçimi kaldır
          </button>
        </>
      )}
      {msg && <span className="ml-auto text-sm font-semibold">{msg}</span>}
    </div>
  );
}

/** Gün (grup) başlığındaki "hepsini seç" kutusu */
export function GroupSelect({ ids }: { ids: string[] }) {
  const c = useContext(BulkCtx);
  if (!c) return null;
  const on = ids.length > 0 && ids.every((x) => c.sel.has(x));
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink">
      <input type="checkbox" className="h-4 w-4 accent-[#1a1d24]" checked={on} onChange={(e) => c.setMany(ids, e.target.checked)} />
      Bu günü seç
    </label>
  );
}

/** Kartın sol üst köşesindeki seçim kutusu */
export function TileSelect({ id, children }: { id: string; children: React.ReactNode }) {
  const c = useContext(BulkCtx);
  if (!c) return <>{children}</>;
  const on = c.sel.has(id);
  return (
    <div className={"relative h-full rounded-xl " + (on ? "ring-2 ring-[#1a1d24] ring-offset-2" : "")}>
      <label className="absolute left-2 top-2 z-10 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md bg-white/95 shadow" title="Seç">
        <input type="checkbox" className="h-4 w-4 cursor-pointer accent-[#1a1d24]" checked={on} onChange={() => c.toggle(id)} />
      </label>
      {children}
    </div>
  );
}
