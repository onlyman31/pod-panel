"use client";

import { useActionState, useEffect, useRef } from "react";
import { addShop, type FormState } from "../actions";

const initial: FormState = { error: null };

export function AddShopForm() {
  const [state, action, pending] = useActionState(addShop, initial);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form
      ref={formRef}
      action={action}
      className="flex flex-col gap-3 rounded-xl border-2 border-dashed border-line-strong p-5"
    >
      <h2 className="font-display text-[17px] font-bold">+ Mağaza ekle</h2>
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Mağaza adı
        <input
          name="name"
          required
          maxLength={80}
          placeholder="Örn. SahinKayaStudio"
          className="h-11 rounded-lg border border-line-strong bg-white px-3 text-sm font-normal outline-none focus:border-accent"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Drive klasör linki (isteğe bağlı)
        <input
          name="drive_folder"
          placeholder="https://drive.google.com/drive/folders/…"
          className="h-11 rounded-lg border border-line-strong bg-white px-3 text-sm font-normal outline-none focus:border-accent"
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
        className="h-11 cursor-pointer rounded-lg bg-accent text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
      >
        {pending ? "Ekleniyor…" : "Mağazayı ekle"}
      </button>
    </form>
  );
}
