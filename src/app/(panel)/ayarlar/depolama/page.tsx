"use client";
import { useEffect, useState } from "react";

type R = {
  ok: boolean;
  error?: string;
  total: number;
  files: number;
  byBucket: { bucket: string; bytes: number; files: number }[];
  kinds?: { kind: string; files: number; bytes: number; old14: number; old14b: number }[];
  groups: { folder: string; files: number; bytes: number; old30: number; old30b: number }[];
  largest: { bucket: string; path: string; size: number; at: string }[];
};
const mb = (b: number) => (b / 1048576).toLocaleString("tr-TR", { maximumFractionDigits: 1 }) + " MB";

export default function Depolama() {
  const [r, setR] = useState<R | null>(null);
  useEffect(() => {
    fetch("/api/depolama")
      .then((x) => x.json())
      .then(setR)
      .catch(() => setR({ ok: false, error: "Rapor alınamadı." } as R));
  }, []);
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-6">
      <div>
        <h1 className="text-xl font-bold">🗄 Depolama raporu</h1>
        <p className="text-sm text-muted">Supabase dosya alanında neyin ne kadar yer tuttuğu. Bu sayfa sadece okur, hiçbir dosyayı silmez.</p>
      </div>
      {!r && <div className="rounded-xl border border-line bg-white p-4 text-sm">Dosyalar sayılıyor… (birkaç saniye)</div>}
      {r && !r.ok && <div className="rounded-xl bg-[#fdecec] p-4 text-sm text-[#a12a2a]">{r.error}</div>}
      {r?.ok && (
        <>
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-line bg-white p-4">
              <div className="text-xs text-muted">Toplam</div>
              <div className="text-2xl font-bold">{mb(r.total)}</div>
              <div className="text-xs text-muted">{r.files.toLocaleString("tr-TR")} dosya · ücretsiz plan sınırı 1.024 MB</div>
            </div>
            {r.byBucket.map((b) => (
              <div key={b.bucket} className="rounded-xl border border-line bg-white p-4">
                <div className="text-xs text-muted">{b.bucket === "designs" ? "Tasarımlar (designs)" : "Mockuplar (mockups)"}</div>
                <div className="text-2xl font-bold">{mb(b.bytes)}</div>
                <div className="text-xs text-muted">{b.files.toLocaleString("tr-TR")} dosya</div>
              </div>
            ))}
          </div>
          {!!r.kinds?.length && (
            <div className="overflow-hidden rounded-xl border border-line bg-white">
              <div className="px-3 py-2 text-sm font-bold">Tasarımlar klasörü: dosya türlerine göre</div>
              <table className="w-full text-sm">
                <thead className="bg-[#f6f7fb] text-left text-xs text-muted">
                  <tr>
                    <th className="px-3 py-2">Tür</th>
                    <th className="px-3 py-2 text-right">Dosya</th>
                    <th className="px-3 py-2 text-right">Boyut</th>
                    <th className="px-3 py-2 text-right">14 günden eski</th>
                  </tr>
                </thead>
                <tbody>
                  {r.kinds.map((k) => (
                    <tr key={k.kind} className="border-t border-line">
                      <td className="px-3 py-2">{k.kind}</td>
                      <td className="px-3 py-2 text-right">{k.files.toLocaleString("tr-TR")}</td>
                      <td className="px-3 py-2 text-right font-semibold">{mb(k.bytes)}</td>
                      <td className="px-3 py-2 text-right text-muted">{k.old14 ? `${k.old14} · ${mb(k.old14b)}` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="overflow-hidden rounded-xl border border-line bg-white">
            <table className="w-full text-sm">
              <thead className="bg-[#f6f7fb] text-left text-xs text-muted">
                <tr>
                  <th className="px-3 py-2">Klasör</th>
                  <th className="px-3 py-2 text-right">Dosya</th>
                  <th className="px-3 py-2 text-right">Boyut</th>
                  <th className="px-3 py-2 text-right">30 günden eski</th>
                </tr>
              </thead>
              <tbody>
                {r.groups.map((g) => (
                  <tr key={g.folder} className="border-t border-line">
                    <td className="px-3 py-2 font-mono text-[12px]">{g.folder}</td>
                    <td className="px-3 py-2 text-right">{g.files.toLocaleString("tr-TR")}</td>
                    <td className="px-3 py-2 text-right font-semibold">{mb(g.bytes)}</td>
                    <td className="px-3 py-2 text-right text-muted">{g.old30 ? `${g.old30} · ${mb(g.old30b)}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="overflow-hidden rounded-xl border border-line bg-white">
            <div className="px-3 py-2 text-sm font-bold">En büyük 25 dosya</div>
            <table className="w-full text-sm">
              <tbody>
                {r.largest.map((f) => (
                  <tr key={f.bucket + f.path} className="border-t border-line">
                    <td className="px-3 py-1.5 font-mono text-[12px] break-all">{f.bucket}/{f.path}</td>
                    <td className="px-3 py-1.5 text-right whitespace-nowrap">{mb(f.size)}</td>
                    <td className="px-3 py-1.5 text-right whitespace-nowrap text-muted">{f.at ? new Date(f.at).toLocaleDateString("tr-TR") : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
