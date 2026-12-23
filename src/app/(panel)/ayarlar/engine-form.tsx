"use client";

import { useEffect, useState } from "react";
import { localEngineAlive, localEngineOn, setLocalEngine, setVercelEngine, vercelEngineOn } from "@/lib/engine-client";

/** Mockup motoru: sunucu (her zaman hazır) ya da bu bilgisayar (hızlı, kota yemez) */
export function EngineForm() {
  const [on, setOn] = useState(false);
  const [vercel, setVercel] = useState(true);
  const [alive, setAlive] = useState<boolean | null>(null);

  const check = async () => {
    setAlive(null);
    setAlive(await localEngineAlive(true));
  };
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOn(localEngineOn());
    setVercel(vercelEngineOn());
    void check();
  }, []);

  const toggle = (v: boolean) => {
    setLocalEngine(v);
    setOn(v);
    void check();
  };

  const toggleVercel = (v: boolean) => {
    setVercelEngine(v);
    setVercel(v);
  };

  return (
    <div className="flex flex-col gap-2 text-sm">
      <label className="flex cursor-pointer items-center gap-2 font-semibold">
        <input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} className="h-4 w-4" />
        Mockupları bu bilgisayarda çiz
      </label>
      <label className="flex cursor-pointer items-center gap-2 font-semibold">
        <input type="checkbox" checked={vercel} onChange={(e) => toggleVercel(e.target.checked)} className="h-4 w-4" />
        Vercel (sunucudaki motor) kullanılsın
      </label>
      {!vercel && (
        <p className="text-xs text-warn">
          Vercel kapalı: bilgisayardaki motor açık değilse önizlemeler çizilmez, &quot;motor açık değil&quot; uyarısı çıkar. Önceden çizilip saklanmış önizlemeler yine görünür.
        </p>
      )}
      <p className="text-xs text-muted">
        Durum:{" "}
        {alive === null ? (
          "bakılıyor…"
        ) : alive ? (
          <b className="text-ok">bu bilgisayardaki motor çalışıyor ✓</b>
        ) : (
          <b className="text-warn">bu bilgisayarda motor açık değil</b>
        )}{" "}
        <button type="button" onClick={() => void check()} className="ml-1 cursor-pointer underline">
          yeniden dene
        </button>
      </p>
      <p className="text-xs leading-relaxed text-muted">
        Açıkken önizlemeler ve ayar ekranı bu bilgisayarın gücüyle çizilir; sunucu kotası harcanmaz. Motor kapalıysa ya da cevap vermezse, &quot;Vercel kullanılsın&quot; işaretliyse panel kendiliğinden sunucudaki motorla devam eder. Şablon ayarların değişmez; ikisi de aynı ayarla, aynı görüntüyü çizer.
      </p>
      <p className="text-xs leading-relaxed text-muted">
        Çalıştırmak için: <b>H:\Drive&apos;ım\POD Panel\Mockup Motoru</b> klasöründeki <b>Motoru-Baslat.bat</b> dosyasına çift tıkla. Açılan siyah pencere açık kaldıkça motor çalışır. Tarayıcı &quot;yerel ağdaki cihazlara erişim&quot; izni sorarsa <b>İzin ver</b> de.
      </p>
    </div>
  );
}
