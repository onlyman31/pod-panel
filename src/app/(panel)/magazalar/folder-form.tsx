"use client";

import { useActionState } from "react";
import { saveShopFolder, type FormState } from "../actions";

const initial: FormState = { error: null };

export function FolderForm({ shopId, defaultValue }: { shopId: string; defaultValue: string }) {
  const [state, action, pending] = useActionState(saveShopFolder.bind(null, shopId), initial);
  return (
    <form action={action} className="flex flex-col gap-1.5">
      <label className="text-[13px] font-semibold" htmlFor={`drive-${shopId}`}>
        Drive klasör linki
      </label>
      <div className="flex gap-2">
        <input
          id={`drive-${shopId}`}
          name="drive_folder"
          defaultValue={defaultValue}
          placeholder="https://drive.google.com/drive/folders/…"
          className="h-11 min-w-0 flex-1 rounded-lg border border-line-strong px-3 text-sm outline-none focus:border-accent"
        />
        <button
          type="submit"
          disabled={pending}
          className="h-11 cursor-pointer rounded-lg border border-line-strong bg-white px-4 text-sm font-semibold hover:border-accent disabled:opacity-60"
        >
          {pending ? "…" : "Kaydet"}
        </button>
      </div>
      {state.error && <p role="alert" className="text-xs font-semibold text-warn">{state.error}</p>}
      {state.ok && <p className="text-xs font-semibold text-ok">Klasör kaydedildi.</p>}
    </form>
  );
}
