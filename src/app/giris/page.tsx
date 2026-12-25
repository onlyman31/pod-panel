"use client";

import { useActionState } from "react";
import { signIn, type LoginState } from "./actions";

const initial: LoginState = { error: null };

export default function LoginPage() {
  const [state, action, pending] = useActionState(signIn, initial);

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <form
        action={action}
        className="flex w-full max-w-[400px] flex-col gap-4 rounded-2xl border border-line bg-white p-9"
      >
        <div className="text-[13px] font-bold tracking-[0.08em] text-accent">POD PANEL</div>
        <h1 className="font-display text-[28px] font-bold">Şirket hesabına giriş</h1>
        <p className="text-sm leading-relaxed text-muted">
          Her şirket kendi hesabıyla girer. Hesaplar birbirinin mağazasını, siparişini ve tasarımını göremez.
        </p>

        <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
          E-posta
          <input
            name="email"
            type="email"
            autoComplete="username"
            required
            className="h-11 rounded-lg border border-line-strong px-3 text-[15px] font-normal outline-none focus:border-accent"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
          Şifre
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className="h-11 rounded-lg border border-line-strong px-3 text-[15px] font-normal outline-none focus:border-accent"
          />
        </label>

        {state.error && (
          <p role="alert" className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">
            {state.error}
          </p>
        )}

        <button
          type="submit"
          disabled={pending}
          className="h-12 cursor-pointer rounded-[10px] bg-accent text-[15px] font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
        >
          {pending ? "Giriş yapılıyor…" : "Giriş yap"}
        </button>
        <a href="/giris/sifre" className="text-center text-[13px] font-semibold text-muted hover:text-accent">
          Şifremi unuttum
        </a>
      </form>
    </main>
  );
}
