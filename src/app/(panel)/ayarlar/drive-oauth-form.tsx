"use client";

import { useActionState, useEffect, useRef } from "react";
import { saveDriveOAuthClient, type FormState } from "../actions";

const field = "h-11 rounded-lg border border-line-strong px-3 font-mono text-sm font-normal outline-none focus:border-accent";

export function DriveOAuthForm({ hasClient }: { hasClient: boolean }) {
  const [state, action, pending] = useActionState(saveDriveOAuthClient, { error: null } as FormState);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3" autoComplete="off">
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        İstemci kimliği (Client ID)
        <input name="client_id" required spellCheck={false} autoComplete="off" placeholder="1234…apps.googleusercontent.com" className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        İstemci gizli anahtarı (Client secret)
        <input name="client_secret" type="password" required spellCheck={false} autoComplete="new-password" className={field} />
      </label>
      {state.error && <p className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">{state.error}</p>}
      {state.ok && <p className="rounded-lg bg-ok-bg px-3 py-2 text-sm font-semibold text-ok">Kaydedildi. Şimdi &quot;Google ile bağlan&quot;a bas.</p>}
      <button type="submit" disabled={pending} className="h-11 cursor-pointer rounded-lg border border-line-strong text-sm font-semibold hover:border-ink disabled:opacity-60">
        {pending ? "Kaydediliyor…" : hasClient ? "İstemci bilgisini değiştir" : "İstemci bilgisini kaydet"}
      </button>
    </form>
  );
}
