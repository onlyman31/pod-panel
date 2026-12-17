"use client";

import { useActionState, useEffect, useRef } from "react";
import { addIpTerm, type FormState } from "../actions";

const field = "h-11 rounded-lg border border-line-strong bg-white px-3 text-sm font-normal outline-none focus:border-accent";

export function IpTermForm() {
  const [state, action, pending] = useActionState(addIpTerm, { error: null } as FormState);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Kelime / ifade
        <input name="term" required maxLength={100} placeholder="Yellowstone" className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Seviye
        <select name="level" className={field} defaultValue="red">
          <option value="red">Kırmızı: telifli, kullanma</option>
          <option value="orange">Turuncu: dikkat</option>
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Not (isteğe bağlı)
        <input name="note" maxLength={200} placeholder="Paramount dizisi" className={field} />
      </label>
      {state.error && <p className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">{state.error}</p>}
      {state.ok && <p className="rounded-lg bg-ok-bg px-3 py-2 text-sm font-semibold text-ok">Eklendi.</p>}
      <button type="submit" disabled={pending} className="h-11 cursor-pointer rounded-lg bg-accent text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-60">
        {pending ? "Kaydediliyor…" : "Ekle"}
      </button>
    </form>
  );
}
