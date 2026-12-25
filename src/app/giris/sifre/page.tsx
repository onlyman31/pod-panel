"use client";

import { useActionState } from "react";
import { sendReset, type ResetState } from "../actions";

const initial: ResetState = { error: null, sent: false };

export default function ResetPage() {
  const [state, action, pending] = useActionState(sendReset, initial);
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <form
        action={action}
        className="flex w-full max-w-[400px] flex-col gap-4 rounded-2xl border border-line bg-white p-9"
      >
        <div className="text-[13px] font-bold tracking-[0.08em] text-accent">POD PANEL</div>
        <h1 className="font-display text-[28px] font-bold">Şifremi unuttum</h1>
        {state.sent ? (
          <p className="rounded-lg bg-ok-bg px-3 py-2.5 text-sm font-semibold text-ok">
            E-postana şifre yenileme bağlantısı gönderildi. Gelen kutunu (ve istenmeyen klasörünü) kontrol et, bağlantıya tıklayıp yeni şifreni belirle.
          </p>
        ) : (
          <>
            <p className="text-sm leading-relaxed text-muted">Panel hesabının e-posta adresini yaz; şifreni yenilemen için bağlantı gönderelim.</p>
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
              E-posta
              <input name="email" type="email" autoComplete="username" required className="h-11 rounded-lg border border-line-strong px-3 text-[15px] font-normal outline-none focus:border-accent" />
            </label>
            {state.error && <p role="alert" className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">{state.error}</p>}
            <button type="submit" disabled={pending} className="h-12 cursor-pointer rounded-[10px] bg-accent text-[15px] font-semibold text-white hover:bg-accent-dark disabled:opacity-60">
              {pending ? "Gönderiliyor…" : "Bağlantı gönder"}
            </button>
          </>
        )}
        <a href="/giris" className="text-center text-[13px] font-semibold text-muted hover:text-accent">← Girişe dön</a>
      </form>
    </main>
  );
}
