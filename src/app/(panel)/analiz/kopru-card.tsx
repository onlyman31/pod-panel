"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { getKopruPairing } from "./actions";

// Eklentinin sabit kimliği (manifest'teki key'den gelir)
export const KOPRU_ID = "podkkipfohgbgegjgccobokaibajophl";

type Ping = { ok: boolean; version: string; paired: boolean; lastRun: number | null; lastError: string | null; progress: { state: string; msg: string } | null; running: boolean };
type ChromeRt = { runtime?: { sendMessage?: (id: string, msg: unknown, cb: (r: unknown) => void) => void; lastError?: unknown } };

function send<T>(msg: unknown): Promise<T | null> {
  return new Promise((resolve) => {
    const c = (window as unknown as { chrome?: ChromeRt }).chrome;
    if (!c?.runtime?.sendMessage) return resolve(null);
    try {
      c.runtime.sendMessage(KOPRU_ID, msg, (r) => {
        void c.runtime?.lastError;
        resolve((r as T) ?? null);
      });
    } catch {
      resolve(null);
    }
    setTimeout(() => resolve(null), 4000);
  });
}

export function KopruCard({ lastPanelRun }: { lastPanelRun: string | null }) {
  const router = useRouter();
  const [st, setSt] = useState<"bakiliyor" | "yok" | "hazir" | "hata">("bakiliyor");
  const [ping, setPing] = useState<Ping | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const wasRunning = useRef(false);

  const check = useCallback(async () => {
    const p = await send<Ping>({ type: "ping" });
    if (!p?.ok) {
      setSt("yok");
      return null;
    }
    if (!p.paired) {
      const pr = await getKopruPairing();
      if (!pr.ok) {
        setErr(pr.error);
        setSt("hata");
        return p;
      }
      await send({ type: "pair", token: pr.token, shopId: pr.shopId, delaySec: pr.delaySec, nightHour: pr.nightHour });
      const p2 = await send<Ping>({ type: "ping" });
      setPing(p2);
      setSt(p2?.paired ? "hazir" : "hata");
      return p2;
    }
    setPing(p);
    setSt("hazir");
    if (wasRunning.current && !p.running) router.refresh();
    wasRunning.current = p.running;
    return p;
  }, [router]);

  useEffect(() => {
    let alive = true;
    const loop = async () => {
      const p = await check();
      if (alive && p?.running) setTimeout(loop, 3000);
    };
    loop();
    return () => {
      alive = false;
    };
  }, [check]);

  const run = async () => {
    setErr(null);
    // ayarlar değişmiş olabilir: her çekimden önce yeniden eşle
    const pr = await getKopruPairing();
    if (pr.ok) await send({ type: "pair", token: pr.token, shopId: pr.shopId, delaySec: pr.delaySec, nightHour: pr.nightHour });
    const r = await send<{ ok: boolean }>({ type: "run" });
    if (!r?.ok) {
      setErr("Köprüye ulaşılamadı.");
      return;
    }
    wasRunning.current = true;
    const poll = async () => {
      const p = await check();
      if (p?.running) setTimeout(poll, 3000);
    };
    setTimeout(poll, 1500);
  };

  const running = !!ping?.running;
  const last = ping?.lastRun ? new Date(ping.lastRun) : lastPanelRun ? new Date(lastPanelRun) : null;

  return (
    <div className={"rounded-2xl border px-4 py-3 " + (st === "hazir" ? "border-[#c7d7f6] bg-gradient-to-r from-[#edf3fe] to-white" : "border-[#f1dc9c] bg-[#fffaf0]")}>
      <div className="flex flex-wrap items-center gap-3">
        <span className={"flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg text-white shadow-sm " + (st === "hazir" ? "bg-accent" : "bg-[#d99a00]")}>🔗</span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold">
            Köprü {st === "hazir" ? <span className="text-ok">· bağlı</span> : st === "yok" ? <span className="text-[#92650a]">· kurulu değil</span> : st === "hata" ? <span className="text-warn">· sorun var</span> : "· bakılıyor…"}
          </div>
          <div className="text-xs text-muted">
            {running
              ? `Etsy istatistikleri arka planda, insan hızında okunuyor · ${ping?.progress?.msg ?? ""}`
              : st === "hazir"
                ? `Ziyaret, sipariş, gelir Etsy İstatistik sayfasından gelir · her gece kendiliğinden çeker${last ? ` · son çekim ${last.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}` : " · henüz çekilmedi"}`
                : st === "yok"
                  ? "Ziyaret, sipariş ve gelir için Chrome'a POD Panel Köprü eklentisi kurulmalı (bir kerelik)."
                  : err ?? ""}
          </div>
          {st === "hazir" && ping?.lastError && !running && <div className="mt-1 text-xs font-semibold text-warn">Son hata: {ping.lastError}</div>}
          {err && st === "hazir" && <div className="mt-1 text-xs font-semibold text-warn">{err}</div>}
        </div>
        {st === "hazir" && (
          <button type="button" onClick={run} disabled={running} className="h-10 cursor-pointer whitespace-nowrap rounded-xl bg-accent px-4 text-sm font-semibold text-white shadow-sm hover:brightness-105 disabled:cursor-wait disabled:opacity-70">
            {running ? "Çekiliyor…" : "⟳ Etsy istatistiklerini çek"}
          </button>
        )}
        {st === "yok" && (
          <button type="button" onClick={() => setOpen(!open)} className="h-10 cursor-pointer whitespace-nowrap rounded-xl border border-line-strong bg-white px-4 text-sm font-semibold hover:border-accent hover:text-accent">
            {open ? "Kapat" : "Nasıl kurulur?"}
          </button>
        )}
      </div>
      {st === "yok" && open && (
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-[13px] leading-relaxed">
          <li>Eklenti klasörü bilgisayarında: <b>POD Panel → Köprü Eklentisi</b>.</li>
          <li>SahinKayaStudio&apos;nun açık olduğu Chrome&apos;da adres çubuğuna <b>chrome://extensions</b> yaz.</li>
          <li>Sağ üstte <b>Geliştirici modu</b>nu aç.</li>
          <li><b>Paketlenmemiş öğe yükle</b>&apos;ye bas ve Köprü Eklentisi klasörünü seç.</li>
          <li>Bu sayfayı yenile: köprü kendiliğinden panele bağlanır.</li>
        </ol>
      )}
    </div>
  );
}
