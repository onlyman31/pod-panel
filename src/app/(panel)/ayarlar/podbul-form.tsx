"use client";

import { useActionState, useEffect, useRef } from "react";
import { savePodbulCredentials, type FormState } from "../actions";

const initial: FormState = { error: null };

export function PodbulForm({ connected }: { connected: boolean }) {
  const [state, action, pending] = useActionState(savePodbulCredentials, initial);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-3" autoComplete="off">
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        API key
        <input
          name="api_key"
          required
          autoComplete="off"
          spellCheck={false}
          className="h-11 rounded-lg border border-line-strong px-3 font-mono text-sm font-normal outline-none focus:border-accent"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        API secret
        <input
          name="api_secret"
          type="password"
          required
          autoComplete="new-password"
          spellCheck={false}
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
          Podbul bağlandı. Anahtar şifreli olarak kaydedildi.
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="h-11 cursor-pointer rounded-lg bg-accent text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
      >
        {pending ? "Podbul'da deneniyor…" : connected ? "Anahtarı değiştir" : "Bağla"}
      </button>
    </form>
  );
}
