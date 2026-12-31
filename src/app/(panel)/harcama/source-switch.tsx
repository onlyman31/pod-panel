"use client";
import { useState, useTransition } from "react";
import { setImageSource } from "./actions";

const OPTS = [
  { id: "api" as const, t: "OpenAI API", s: "Hızlı · görsel başına ~3–8 sent" },
  { id: "chatgpt" as const, t: "ChatGPT köprüsü", s: "Ücretsiz · yavaş, insan hızında (saatte en fazla 15)" },
];

export function SourceSwitch({ initial, queue }: { initial: "api" | "chatgpt"; queue: { waiting: number; working: number; failed: number } }) {
  const [src, setSrc] = useState(initial);
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-bold">Görsel üretimi nerede yapılsın?</h2>
        {src === "chatgpt" && (
          <span className="text-xs text-muted">
            Sırada {queue.waiting} · üretiliyor {queue.working}
            {queue.failed ? ` · hatalı ${queue.failed}` : ""}
          </span>
        )}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {OPTS.map((o) => (
          <button
            key={o.id}
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                setErr("");
                const r = await setImageSource(o.id);
                if (r.ok) setSrc(o.id);
                else setErr(r.error);
              })
            }
            className={
              "flex cursor-pointer flex-col items-start gap-0.5 rounded-lg border px-4 py-3 text-left transition " +
              (src === o.id ? "border-[#2563eb] bg-[#eff6ff]" : "border-line hover:bg-[#f7f8fa]")
            }
          >
            <span className="text-sm font-semibold">{o.t}</span>
            <span className="text-xs text-muted">{o.s}</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-muted">
        ChatGPT köprüsü seçiliyken tasarım, otomatik tasarım ve kapaklar ETSY-SAHINKAYA Chrome profilindeki ChatGPT&apos;de, görünmeyen bir sekmede sırayla üretilir. Yazı işleri (SEO, kontrol) yine API&apos;den gider, çok ucuzdur.
      </p>
      {err && <p className="text-xs text-[#b91c1c]">{err}</p>}
    </section>
  );
}
