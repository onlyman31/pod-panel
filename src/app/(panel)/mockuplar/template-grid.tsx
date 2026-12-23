"use client";

import { useState, useTransition } from "react";
import { deleteTemplates, setTemplateList } from "./actions";
import { TemplateCard, type TemplateItem } from "./template-row";

/** Şablon ızgarası + toplu seçim/silme */
export function TemplateGrid({ items }: { items: TemplateItem[] }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  // Listeler: üstte süzme, seçiliyken "listeye ekle / çıkar"
  const lists = [...new Set(items.flatMap((t) => t.lists ?? []))].sort((x, y) => x.localeCompare(y, "tr"));
  const [view, setView] = useState<string | null>(null);
  const [listName, setListName] = useState("");
  const shownItems = view ? items.filter((t) => (t.lists ?? []).includes(view)) : items;
  const listAction = (add: boolean) => {
    const name = add ? listName.trim() : view ?? "";
    if (!name) return setMsg("Önce liste adını yaz ya da seç.");
    start(async () => {
      const r = await setTemplateList([...sel], name, add);
      setMsg(r.ok ? (add ? `${r.n} şablon “${name}” listesine eklendi.` : `${r.n} şablon “${name}” listesinden çıkarıldı.`) : r.error ?? "Olmadı.");
      if (r.ok) setSel(new Set());
    });
  };
  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const pick = (f: (t: TemplateItem) => boolean) => {
    setConfirm(false);
    setSel(new Set(items.filter(f).map((t) => t.id)));
  };
  const btn = "h-8 cursor-pointer rounded-lg border border-line-strong px-3 text-xs font-semibold hover:border-ink";
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Listeler:</span>
        <button type="button" onClick={() => setView(null)} className={"h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold " + (view === null ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}>
          Tümü ({items.length})
        </button>
        {lists.map((l) => (
          <button key={l} type="button" onClick={() => setView(view === l ? null : l)} className={"h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold " + (view === l ? "border-[#2f6fdb] bg-[#2f6fdb] text-white" : "border-line-strong bg-white hover:border-ink")}>
            {l} ({items.filter((t) => (t.lists ?? []).includes(l)).length})
          </button>
        ))}
        {lists.length === 0 && <span className="text-xs text-muted">Henüz liste yok: şablonları seç, aşağıdan liste adı yazıp “Listeye ekle”ye bas.</span>}
      </div>
      {sel.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[#f6f9ff] px-3 py-2 text-sm">
          <span className="font-semibold">{sel.size} seçili →</span>
          <input
            list="tpl-lists"
            value={listName}
            onChange={(e) => setListName(e.target.value)}
            placeholder="Liste adı (ör. Katlılar)"
            className="h-8 w-48 rounded-lg border border-line-strong bg-white px-2 text-xs"
          />
          <datalist id="tpl-lists">
            {lists.map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
          <button type="button" disabled={pending} onClick={() => listAction(true)} className="h-8 cursor-pointer rounded-lg bg-[#2f6fdb] px-3 text-xs font-semibold text-white hover:bg-[#2459b8] disabled:opacity-50">
            ＋ Listeye ekle
          </button>
          {view && (
            <button type="button" disabled={pending} onClick={() => listAction(false)} className={btn}>
              “{view}” listesinden çıkar
            </button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Toplu seç:</span>
        <button type="button" className={btn} onClick={() => pick((t) => !view || (t.lists ?? []).includes(view))}>
          {view ? "Bu listedekiler" : "Tümü"}
        </button>
        <button type="button" className={btn} onClick={() => pick((t) => !t.enabled)}>
          Kapalılar
        </button>
        <button type="button" className={btn} onClick={() => pick((t) => !!t.draft)}>
          Çerçevesi çizilmemişler
        </button>
        {sel.size > 0 && (
          <>
            <button type="button" className={btn} onClick={() => pick(() => false)}>
              Seçimi temizle
            </button>
            {confirm ? (
              <>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await deleteTemplates([...sel]);
                      setMsg(r.error ?? `${r.n} şablon silindi.`);
                      setSel(new Set());
                      setConfirm(false);
                    })
                  }
                  className="h-8 cursor-pointer rounded-lg bg-warn px-3 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {pending ? "Siliniyor…" : `Evet, ${sel.size} şablonu kalıcı sil`}
                </button>
                <button type="button" className={btn} onClick={() => setConfirm(false)}>
                  Vazgeç
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setConfirm(true)} className="h-8 cursor-pointer rounded-lg bg-ink px-3 text-xs font-semibold text-white">
                🗑 Seçilenleri sil ({sel.size})
              </button>
            )}
          </>
        )}
        {msg && <span className="text-muted">{msg}</span>}
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
        {shownItems.map((t) => (
          <TemplateCard key={t.id} t={t} selected={sel.has(t.id)} onToggle={() => toggle(t.id)} />
        ))}
      </ul>
    </>
  );
}
