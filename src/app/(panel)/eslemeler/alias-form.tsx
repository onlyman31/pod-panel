"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { addAlias, type FormState } from "../actions";
import { DesignField } from "./design-picker";

const initial: FormState = { error: null };
const field =
  "h-11 rounded-lg border border-line-strong bg-white px-3 text-sm font-normal outline-none focus:border-accent";

export function AliasForm({
  stores,
  defaultStore,
  defaultKeywords,
}: {
  stores: string[];
  defaultStore: string;
  defaultKeywords: string;
}) {
  const [formKey, setFormKey] = useState(0);
  const [state, action, pending] = useActionState(async (prev: FormState, fd: FormData) => {
    const r = await addAlias(prev, fd);
    if (r.ok) setFormKey((k) => k + 1); // seçilen tasarımı da sıfırla
    return r;
  }, initial);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Mağaza
        <select name="store" defaultValue={defaultStore} className={field}>
          <option value="">Tüm mağazalar</option>
          {stores.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
          {defaultStore && !stores.includes(defaultStore) && <option value={defaultStore}>{defaultStore}</option>}
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Anahtar kelimeler (virgülle ayır, hepsi geçmeli)
        <input name="keywords" required maxLength={300} defaultValue={defaultKeywords} placeholder="blue jean, small" className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Podbul&apos;daki eşleme (alias) adı
        <input name="alias" required maxLength={200} placeholder="Blue Jean Tshirt S" className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Not (isteğe bağlı)
        <input name="note" maxLength={300} placeholder="Ön baskı, sol göğüs yok" className={field} />
      </label>
      <DesignField key={formKey} />
      {state.error && (
        <p role="alert" className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-semibold text-warn">
          {state.error}
        </p>
      )}
      {state.ok && <p className="rounded-lg bg-ok-bg px-3 py-2 text-sm font-semibold text-ok">Kural eklendi.</p>}
      <button
        type="submit"
        disabled={pending}
        className="h-11 cursor-pointer rounded-lg bg-accent text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
      >
        {pending ? "Kaydediliyor…" : "Kuralı ekle"}
      </button>
    </form>
  );
}
