"use client";

import { useActionState, useEffect, useRef } from "react";
import { saveEtsyApp, type FormState } from "../actions";

const field = "h-11 rounded-lg border border-line-strong px-3 font-mono text-sm font-normal outline-none focus:border-accent";

export function EtsyForm({ hasApp }: { hasApp: boolean }) {
  const [state, action, pending] = useActionState(saveEtsyApp, { error: null } as FormState);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3" autoComplete="off">
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Keystring
        <input name="keystring" required spellCheck={false} autoComplete="off" placeholder="d9pnq6…" className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Shared Secret
        <input name="secret" type="password" required spellCheck={false} autoComplete="new-password" className={field} />
      </label>
      {state.error && <p className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">{state.error}</p>}
      {state.ok && <p className="rounded-lg bg-ok-bg px-3 py-2 text-sm font-semibold text-ok">Kaydedildi. Şimdi &quot;Etsy ile bağlan&quot;a bas.</p>}
      <button type="submit" disabled={pending} className="h-11 cursor-pointer rounded-lg border border-line-strong text-sm font-semibold hover:border-ink disabled:opacity-60">
        {pending ? "Kaydediliyor…" : hasApp ? "Anahtarı değiştir" : "Anahtarı kaydet"}
      </button>
    </form>
  );
}
