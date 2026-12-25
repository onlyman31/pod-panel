"use client";

import { useActionState } from "react";
import { setNewPassword, type NewPassState } from "../actions";

const initial: NewPassState = { error: null };

export default function NewPasswordPage() {
  const [state, action, pending] = useActionState(setNewPassword, initial);
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <form
        action={action}
        className="flex w-full max-w-[400px] flex-col gap-4 rounded-2xl border border-line bg-white p-9"
      >
        <div className="text-[13px] font-bold tracking-[0.08em] text-accent">POD PANEL</div>
        <h1 className="font-display text-[28px] font-bold">Yeni şifre</h1>
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
          Yeni şifre
          <input name="password" type="password" autoComplete="new-password" minLength={8} required className="h-11 rounded-lg border border-line-strong px-3 text-[15px] font-normal outline-none focus:border-accent" />
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
          Yeni şifre (tekrar)
          <input name="password2" type="password" autoComplete="new-password" minLength={8} required className="h-11 rounded-lg border border-line-strong px-3 text-[15px] font-normal outline-none focus:border-accent" />
        </label>
        {state.error && <p role="alert" className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">{state.error}</p>}
        <button type="submit" disabled={pending} className="h-12 cursor-pointer rounded-[10px] bg-accent text-[15px] font-semibold text-white hover:bg-accent-dark disabled:opacity-60">
          {pending ? "Kaydediliyor…" : "Şifreyi kaydet ve gir"}
        </button>
      </form>
    </main>
  );
}
