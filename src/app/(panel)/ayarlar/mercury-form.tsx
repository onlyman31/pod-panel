"use client";

import { useActionState, useEffect, useRef } from "react";
import { saveMercuryToken, type FormState } from "../actions";

const initial: FormState = { error: null };

export function MercuryForm({ connected }: { connected: boolean }) {
  const [state, action, pending] = useActionState(saveMercuryToken, initial);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-3" autoComplete="off">
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Mercury API anahtarı (sadece okuma)
        <input
          name="token"
          type="password"
          required
          autoComplete="new-password"
          spellCheck={false}
          placeholder="secret-token:…"
          className="h-11 rounded-lg border border-line-strong px-3 font-mono text-sm font-normal outline-none focus:border-accent"
        />
      </label>
      {state.error && (
        <p role="alert" className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">
          {state.error}
        </p>
      )}
      {state.ok && (
        <p className="rounded-lg bg-ok-bg px-3 py-2 text-sm font-semibold text-ok">
          Mercury bağlandı. Anahtar şifreli olarak kaydedildi; panel sadece bakiye ve hareketleri okur.
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="h-11 cursor-pointer rounded-lg bg-accent text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
      >
        {pending ? "Mercury'de deneniyor…" : connected ? "Anahtarı değiştir" : "Bağla"}
      </button>
    </form>
  );
}
