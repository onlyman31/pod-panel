"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Tasarım kartındaki "✏️ Düzenle" ve "🎨 Renk sürümü" (koyu/açık tişörtte kaybolan yazıyı düzelten) düğmeleri */
export function StudioActions({ id, isDarkVersion, hasDark, onDarkMade }: { id: string; isDarkVersion: boolean; hasDark: boolean; onDarkMade?: (newId: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"" | "edit" | "dark" | "notext">("");
  const [msg, setMsg] = useState("");
  const router = useRouter();

  const run = async (mode: "edit" | "dark", preset?: string) => {
    setBusy(preset ? "notext" : mode);
    setMsg("");
    try {
      const res = await fetch("/api/studio/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ designId: id, mode, instruction: preset ?? text }),
      });
      const r = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; id?: string; side?: string } | null;
      if (!r?.ok) setMsg(r?.error ?? "Olmadı, tekrar dene.");
      else {
        if (!preset) setText("");
        setOpen(false);
        setMsg(mode === "dark" ? (r.side === "light" ? "Beyaz yazılar açık tişörtler için koyulaştırıldı, sürüm yanına eklendi ✓" : "Siyah yazılar koyu tişörtler için açıldı, sürüm yanına eklendi ✓") : preset ? "Yazısız sürüm yanına eklendi ✓ (orijinal duruyor)" : "Yeni sürüm yanına eklendi ✓");
        router.refresh();
        if (mode === "dark" && r.id) onDarkMade?.(r.id);
      }
    } catch {
      setMsg("Bağlantı koptu, tekrar dene.");
    }
    setBusy("");
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex gap-1">
        <button
          type="button"
          disabled={!!busy}
          onClick={() => setOpen(!open)}
          className="h-8 flex-1 cursor-pointer rounded-md border border-line-strong text-xs font-semibold hover:border-ink disabled:opacity-50"
        >
          {busy === "edit" ? "Düzenleniyor… (~1 dk)" : "✏️ Düzenle"}
        </button>
        {!isDarkVersion && (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => run("dark")}
            title="Tasarımı aynı bırakır; koyu tişörtte kaybolan siyah yazıları açar, açık tişörtte (Ivory) kaybolan beyaz yazıları koyulaştırır"
            className="h-8 flex-1 cursor-pointer rounded-md border border-line-strong bg-[#2b2f36] text-xs font-semibold text-white hover:bg-black disabled:opacity-50"
          >
            {busy === "dark" ? "Yapılıyor…" : "🎨 Renk sürümü"}
          </button>
        )}
      </div>
      {!isDarkVersion && (
        <button
          type="button"
          disabled={!!busy}
          onClick={() => run("edit", NO_TEXT)}
          title="Tasarımdaki bütün yazıları siler, çizimi aynen bırakır; sonuç yeni bir sürüm olarak yanına eklenir, orijinal silinmez"
          className="h-8 cursor-pointer rounded-md border border-line-strong text-xs font-semibold hover:border-ink disabled:opacity-50"
        >
          {busy === "notext" ? "Yazı siliniyor… (~1 dk)" : "🧽 Yazıyı kaldır"}
        </button>
      )}
      {open && (
        <div className="flex flex-col gap-1">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            placeholder='Ne değişsin? Örn: Üstteki yazı "COFFEE CLUB" olsun · köpeği golden retriever yap'
            className="rounded-md border border-line-strong p-1.5 text-xs"
          />
          <button type="button" disabled={!!busy || text.trim().length < 3} onClick={() => run("edit")} className="h-8 cursor-pointer rounded-md bg-ink text-xs font-semibold text-white disabled:opacity-50">
            Yeni sürümü üret
          </button>
        </div>
      )}
      {msg && <p className="text-[10px] font-semibold text-muted">{msg}</p>}
    </div>
  );
}

const NO_TEXT =
  "Remove ALL text from the design: every letter, word, number, slogan and caption, including text on banners, ribbons and badges. Where text was removed, fill the area naturally with the surrounding artwork or leave it transparent so nothing looks erased or empty-patched. Do not add any new text. Keep every illustrated element, character, color, line work, texture and the overall composition exactly identical."
