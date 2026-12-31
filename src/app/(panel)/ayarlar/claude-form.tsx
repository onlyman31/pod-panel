"use client";

import { useActionState, useEffect, useRef } from "react";
import { saveClaudeKey, type FormState } from "../actions";

export function ClaudeForm({ connected }: { connected: boolean }) {
  const [state, action, pending] = useActionState(saveClaudeKey, { error: null } as FormState);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3" autoComplete="off">
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Claude API anahtarı (sk-ant-…)
        <input
          name="key"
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
      {state.ok && <p className="rounded-lg bg-ok-bg px-3 py-2 text-sm font-semibold text-ok">Claude bağlandı. Anahtar şifreli kaydedildi.</p>}
      <button type="submit" disabled={pending} className="h-11 cursor-pointer rounded-lg bg-accent text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-60">
        {pending ? "Claude'da deneniyor…" : connected ? "Anahtarı değiştir" : "Bağla"}
      </button>
    </form>
  );
}
