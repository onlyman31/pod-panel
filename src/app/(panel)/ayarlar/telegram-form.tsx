"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { saveTelegram, testTelegram } from "../actions";

/** Telegram botu: onay ve bildirimler için (anahtar şifreli kasada) */
export function TelegramForm({ connected, chatId }: { connected: boolean; chatId: string }) {
  const [state, action, pending] = useActionState(saveTelegram, { ok: false, message: "" });
  const ref = useRef<HTMLFormElement>(null);
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, start] = useTransition();
  useEffect(() => {
    if (state.ok) ref.current?.querySelector<HTMLInputElement>("input[name=token]")?.form?.reset();
  }, [state]);
  const field = "h-11 rounded-lg border border-line-strong px-3 font-mono text-sm font-normal outline-none focus:border-accent";
  return (
    <div className="flex flex-col gap-3">
      <form ref={ref} action={action} className="flex flex-col gap-3" autoComplete="off">
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
          Bot anahtarı (BotFather&apos;dan)
          <input name="token" type="password" autoComplete="new-password" spellCheck={false} placeholder={connected ? "Değiştirmek için yeni anahtarı gir" : "123456789:AA…"} className={field} />
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
          Sohbet numarası (chat id)
          <input name="chat" defaultValue={chatId} inputMode="numeric" spellCheck={false} placeholder="ör. 123456789" className={field} />
        </label>
        {state.message && <p className={"rounded-lg px-3 py-2 text-sm font-semibold " + (state.ok ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn")}>{state.message}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={pending} className="h-11 flex-1 cursor-pointer rounded-lg bg-accent text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-60">
            {pending ? "Kaydediliyor…" : connected ? "Kaydet" : "Bağla"}
          </button>
          {connected && (
            <button
              type="button"
              disabled={testing}
              onClick={() => start(async () => setTest(await testTelegram()))}
              className="h-11 cursor-pointer rounded-lg border border-line-strong px-4 text-sm font-semibold hover:border-ink disabled:opacity-60"
            >
              {testing ? "Deneniyor…" : "Test et"}
            </button>
          )}
        </div>
      </form>
      {test && <p className={"rounded-lg px-3 py-2 text-sm font-semibold " + (test.ok ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn")}>{test.message}</p>}
    </div>
  );
}
