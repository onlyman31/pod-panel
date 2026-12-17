"use client";

import { useActionState } from "react";
import { updateCompanyName, type FormState } from "../actions";

const initial: FormState = { error: null };

export function CompanyForm({ defaultName }: { defaultName: string }) {
  const [state, action, pending] = useActionState(updateCompanyName, initial);

  return (
    <form action={action} className="flex max-w-md flex-col gap-3 rounded-xl border border-line bg-white p-5">
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Şirket adı (menüde görünür)
        <input
          name="company_name"
          defaultValue={defaultName}
          required
          maxLength={80}
          className="h-11 rounded-lg border border-line-strong px-3 text-sm font-normal outline-none focus:border-accent"
        />
      </label>
      {state.error && (
        <p role="alert" className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">
          {state.error}
        </p>
      )}
      {state.ok && <p className="rounded-lg bg-ok-bg px-3 py-2 text-sm font-semibold text-ok">Kaydedildi.</p>}
      <button
        type="submit"
        disabled={pending}
        className="h-11 cursor-pointer rounded-lg bg-accent text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
      >
        {pending ? "Kaydediliyor…" : "Kaydet"}
      </button>
    </form>
  );
}
