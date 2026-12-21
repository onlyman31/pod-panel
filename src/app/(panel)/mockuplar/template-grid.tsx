"use client";

import { useState, useTransition } from "react";
import { deleteTemplates } from "./actions";
import { TemplateCard, type TemplateItem } from "./template-row";

/** Şablon ızgarası + toplu seçim/silme */
export function TemplateGrid({ items }: { items: TemplateItem[] }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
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
        <span className="text-muted">Toplu seç:</span>
        <button type="button" className={btn} onClick={() => pick(() => true)}>
          Tümü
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
        {items.map((t) => (
          <TemplateCard key={t.id} t={t} selected={sel.has(t.id)} onToggle={() => toggle(t.id)} />
        ))}
      </ul>
    </>
  );
}
