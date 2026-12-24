"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { runErankNow } from "@/lib/kopru-client";
import { useMemo, useRef, useState, useTransition } from "react";
import { repeatedWords } from "@/lib/seo-score";
import { scoreListing } from "@/lib/shop-analysis";
import { applyImageDelete, applyImageOrder, applyTextEdit, askErank, type EditData, type EditImage } from "../../edit-actions";

const nf = new Intl.NumberFormat("tr-TR");
const norm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, " ");
const KIND: Record<string, string> = { metin: "Başlık / etiket", gorsel_sira: "Görsel sırası", gorsel_sil: "Görsel çıkarıldı", gorsel_ekle: "Görsel eklendi" };

type Confirm = { title: string; body: React.ReactNode; warn?: string; run: () => Promise<void> } | null;

export function EditView({ initial }: { initial: EditData }) {
  const d = initial;
  const [title, setTitle] = useState(d.title);
  const [tags, setTags] = useState<string[]>(d.tags);
  const [newTag, setNewTag] = useState("");
  const [images, setImages] = useState<EditImage[]>(d.images);
  const [order, setOrder] = useState<number[]>(d.images.map((i) => i.id));
  const [saved, setSaved] = useState({ title: d.title, tags: d.tags });
  const [pending, setPending] = useState<string[]>(d.pending);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [erank, setErank] = useState<string | null>(null);

  const live = useMemo(() => scoreListing({ title, tags }), [title, tags]);
  const old = useMemo(() => scoreListing(saved), [saved]);
  const rep = repeatedWords(title);
  const textChanged = title.trim() !== saved.title.trim() || tags.join("|") !== saved.tags.join("|");
  const orderChanged = order.join() !== images.map((i) => i.id).join();
  const byId = new Map(images.map((i) => [i.id, i]));
  const ordered = order.map((id) => byId.get(id)).filter(Boolean) as EditImage[];
  const coverChanged = orderChanged && order[0] !== images[0]?.id;
  const unknown = tags.filter((t) => !d.bank[norm(t)] && !pending.includes(norm(t)));

  const done = (text: string, ok = true) => {
    setMsg({ ok, text });
    setConfirm(null);
  };

  const move = (k: number, dir: -1 | 1) => {
    const j = k + dir;
    if (j < 0 || j >= order.length) return;
    const o = [...order];
    [o[k], o[j]] = [o[j], o[k]];
    setOrder(o);
  };
  const makeCover = (k: number) => {
    const o = [...order];
    const [x] = o.splice(k, 1);
    setOrder([x, ...o]);
  };
  const addTag = (t: string) => {
    const c = t.replace(/[^\p{L}\p{N}\s'&-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 20);
    if (!c || tags.length >= 13 || tags.some((x) => norm(x) === norm(c))) return;
    setTags([...tags, c]);
    setNewTag("");
  };

  const askText = () =>
    setConfirm({
      title: "Başlık ve etiketler Etsy'de değişsin mi?",
      warn: d.favorites > 0 || d.views > 50 ? "Bu ilan görüntülenme/favori almış. Değişiklik sıralamasını etkileyebilir." : undefined,
      body: (
        <div className="flex flex-col gap-3 text-[13px]">
          {title.trim() !== saved.title.trim() && (
            <div>
              <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted">Başlık</div>
              <div className="rounded-lg bg-warn-bg px-3 py-2 text-[#7c2d12] line-through decoration-warn/40">{saved.title}</div>
              <div className="mt-1.5 rounded-lg bg-ok-bg px-3 py-2 font-semibold text-ok">{title.trim()}</div>
            </div>
          )}
          {tags.join("|") !== saved.tags.join("|") && (
            <div>
              <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted">Etiketler</div>
              <div className="flex flex-wrap gap-1.5">
                {saved.tags.filter((t) => !tags.includes(t)).map((t) => (
                  <span key={"-" + t} className="rounded-md bg-warn-bg px-2 py-0.5 text-warn line-through">{t}</span>
                ))}
                {tags.filter((t) => !saved.tags.includes(t)).map((t) => (
                  <span key={"+" + t} className="rounded-md bg-ok-bg px-2 py-0.5 font-semibold text-ok">+ {t}</span>
                ))}
              </div>
            </div>
          )}
          <div className="text-muted">
            SEO puanı: <b>{old.score}</b> → <b className={live.score >= old.score ? "text-ok" : "text-warn"}>{live.score}</b>
          </div>
        </div>
      ),
      run: async () => {
        const r = await applyTextEdit(d.listingId, title, tags, true);
        if (!r.ok) return done(r.error, false);
        setSaved({ title: title.trim(), tags });
        done("Başlık ve etiketler Etsy'de güncellendi. Eski hali kayıtlarda duruyor.");
      },
    });

  const askOrder = () =>
    setConfirm({
      title: "Görsel sırası Etsy'de değişsin mi?",
      warn: coverChanged ? "Kapak (ilk görsel) değişiyor. Satış yapan ilanlarda kapak değişimi satışı etkileyebilir." : undefined,
      body: (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {ordered.map((i, k) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i.id} src={i.url} alt="" className={"h-16 w-16 shrink-0 rounded-lg object-cover " + (k === 0 ? "ring-2 ring-accent" : "")} />
          ))}
        </div>
      ),
      run: async () => {
        const r = await applyImageOrder(d.listingId, order, true);
        if (!r.ok) return done(r.error, false);
        setImages(r.data);
        setOrder(r.data.map((i) => i.id));
        done("Görsel sırası Etsy'de güncellendi.");
      },
    });

  const askDelete = (img: EditImage) =>
    setConfirm({
      title: "Bu görsel ilandan çıkarılsın mı?",
      warn: img.id === images[0]?.id ? "Bu görsel şu an kapak. Çıkarınca ikinci görsel kapak olur." : undefined,
      body: (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={img.url} alt="" className="mx-auto h-40 w-40 rounded-xl object-cover" />
      ),
      run: async () => {
        const r = await applyImageDelete(d.listingId, img.id, true);
        if (!r.ok) return done(r.error, false);
        setImages(r.data);
        setOrder(r.data.map((i) => i.id));
        done("Görsel ilandan çıkarıldı.");
      },
    });

  const askUpload = (file: File) => {
    const url = URL.createObjectURL(file);
    let rank = images.length + 1;
    setConfirm({
      title: "Bu görsel ilana eklensin mi?",
      warn: file.size > 4 * 1024 * 1024 ? "Görsel 4 MB'tan büyük; yüklenemeyebilir. Daha küçük bir dosya seç." : undefined,
      body: (
        <div className="flex flex-col items-center gap-3 text-[13px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="" className="h-40 w-40 rounded-xl object-cover" />
          <label className="flex items-center gap-2">
            Sıra:
            <select defaultValue={String(rank)} onChange={(e) => (rank = Number(e.target.value))} className="h-9 rounded-lg border border-line-strong px-2">
              {Array.from({ length: images.length + 1 }, (_, k) => (
                <option key={k} value={k + 1}>
                  {k === 0 ? "1 (kapak)" : k + 1}
                </option>
              ))}
            </select>
          </label>
        </div>
      ),
      run: async () => {
        const fd = new FormData();
        fd.append("listingId", String(d.listingId));
        fd.append("image", file);
        fd.append("rank", String(rank));
        fd.append("onay", "1");
        const res = await fetch("/api/analiz/image", { method: "POST", body: fd }).catch(() => null);
        const r = (await res?.json().catch(() => null)) as { ok: boolean; data?: EditImage[]; error?: string } | null;
        URL.revokeObjectURL(url);
        if (!r?.ok || !r.data) return done(r?.error ?? (res?.status === 413 ? "Görsel çok büyük (en fazla ~4 MB)." : "Görsel eklenemedi."), false);
        setImages(r.data);
        setOrder(r.data.map((i) => i.id));
        done("Görsel ilana eklendi.");
      },
    });
  };

  const ring = (score: number, size = "h-24 w-24", inner = "h-[76px] w-[76px] text-2xl") => {
    const c = score >= 70 ? "#16a34a" : score >= 50 ? "#d99a00" : "#dc4c1f";
    return (
      <span className={"inline-flex items-center justify-center rounded-full " + size} style={{ background: `conic-gradient(${c} ${score * 3.6}deg, #eceef2 0)` }}>
        <span className={"flex items-center justify-center rounded-full bg-white font-bold " + inner} style={{ color: c }}>
          {score}
        </span>
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Üst */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link href="/analiz" className="text-sm font-semibold text-muted hover:text-accent">
            ← Mağaza analizi
          </Link>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">İlanı düzelt</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
            <span className="rounded-full bg-ok-bg px-2.5 py-0.5 text-xs font-semibold text-ok">{d.state === "active" ? "Yayında" : d.state}</span>
            <span className="rounded-full bg-[#f1ecfd] px-2.5 py-0.5 text-xs font-semibold text-[#6d4ad8]">👁 {nf.format(d.views)} görüntülenme</span>
            <span className="rounded-full bg-[#fdeef3] px-2.5 py-0.5 text-xs font-semibold text-[#c2416e]">♥ {nf.format(d.favorites)} favori</span>
            <span className="rounded-full bg-[#eef1f6] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#4b5563]">#{d.listingId}</span>
            {d.url && (
              <a href={d.url} target="_blank" rel="noreferrer" className="font-semibold text-accent hover:underline">
                Etsy&apos;de aç ↗
              </a>
            )}
          </p>
        </div>
        <div className="rounded-xl bg-[#fff6dc] px-4 py-2.5 text-[13px] font-medium text-[#92650a]">🔒 Yayındaki ilan · Etsy&apos;de hiçbir şey senin onayın olmadan değişmez</div>
      </div>

      {msg && <div className={"rounded-xl px-4 py-2.5 text-sm font-medium " + (msg.ok ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn")}>{msg.text}</div>}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-5">
          {/* Mockup'lar */}
          <section className="rounded-2xl border border-line bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,.06)]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold">🖼 Mockup&apos;lar</h2>
                <p className="text-xs text-muted">İlk görsel kapaktır. Okla sırala, &quot;Kapak yap&quot; ile öne al.</p>
              </div>
              <div className="flex gap-2">
                <input ref={fileRef} type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) askUpload(f); e.target.value = ""; }} />
                <button type="button" onClick={() => fileRef.current?.click()} disabled={images.length >= 20} className="h-9 cursor-pointer rounded-xl border border-line-strong bg-white px-3.5 text-sm font-semibold hover:border-accent hover:text-accent disabled:opacity-50">
                  ＋ Görsel ekle
                </button>
                {orderChanged && (
                  <>
                    <button type="button" onClick={() => setOrder(images.map((i) => i.id))} className="h-9 cursor-pointer rounded-xl border border-line-strong bg-white px-3.5 text-sm font-semibold">Geri al</button>
                    <button type="button" onClick={askOrder} className="h-9 cursor-pointer rounded-xl bg-accent px-3.5 text-sm font-semibold text-white">Sırayı kaydet…</button>
                  </>
                )}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-5">
              {ordered.map((img, k) => (
                <div key={img.id} className={"group relative overflow-hidden rounded-xl border-2 bg-[#f7f8fa] " + (k === 0 ? "border-accent" : "border-transparent")}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.url} alt="" className="aspect-square w-full object-cover" />
                  <span className={"absolute left-1.5 top-1.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold " + (k === 0 ? "bg-accent text-white" : "bg-white/90 text-ink")}>{k === 0 ? "KAPAK" : k + 1}</span>
                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-black/70 to-transparent p-1.5 opacity-0 transition group-hover:opacity-100">
                    <span className="flex gap-1">
                      <button type="button" onClick={() => move(k, -1)} disabled={k === 0} className="h-7 w-7 cursor-pointer rounded-md bg-white/90 text-xs font-bold disabled:opacity-40" title="Sola">←</button>
                      <button type="button" onClick={() => move(k, 1)} disabled={k === ordered.length - 1} className="h-7 w-7 cursor-pointer rounded-md bg-white/90 text-xs font-bold disabled:opacity-40" title="Sağa">→</button>
                    </span>
                    <span className="flex gap-1">
                      {k > 0 && <button type="button" onClick={() => makeCover(k)} className="h-7 cursor-pointer rounded-md bg-white/90 px-1.5 text-[11px] font-bold">Kapak yap</button>}
                      <button type="button" onClick={() => askDelete(img)} disabled={orderChanged} title={orderChanged ? "Önce sırayı kaydet ya da geri al" : "İlandan çıkar"} className="h-7 w-7 cursor-pointer rounded-md bg-white/90 text-xs font-bold text-warn disabled:opacity-40">✕</button>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Başlık */}
          <section className="rounded-2xl border border-line bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,.06)]">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-base font-bold">✍️ Başlık</h2>
              <span className={"text-xs font-semibold " + (title.length > 140 ? "text-warn" : "text-muted")}>{title.length}/140</span>
            </div>
            <textarea value={title} onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))} rows={3} className="w-full resize-none rounded-xl border border-line-strong px-3.5 py-3 text-[15px] leading-relaxed outline-none focus:border-accent" />
            {rep.length > 0 && <p className="mt-1.5 text-xs font-semibold text-warn">Tekrar eden kelime: {rep.map((w) => `"${w}"`).join(", ")}</p>}
          </section>

          {/* Etiketler */}
          <section className="rounded-2xl border border-line bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,.06)]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold">🏷 Etiketler <span className="text-sm font-semibold text-muted">{tags.length}/13</span></h2>
                <p className="text-xs text-muted">Her etiketin yanında eRank&apos;teki aylık aranma sayısı yazar.</p>
              </div>
              {unknown.length > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    start(async () => {
                      const r = await askErank(unknown);
                      if (!r.ok) return setMsg({ ok: false, text: r.error });
                      setPending([...pending, ...unknown.map(norm)]);
                      setErank("eRank'te aranıyor…");
                      const res = await runErankNow((st) => setErank(st.running ? `${st.msg} (${st.done}/${st.total})` : st.msg));
                      setErank(null);
                      if (res.ok) {
                        setMsg({ ok: true, text: "eRank'te arandı; rakamlar ve öneriler güncellendi." });
                        router.refresh();
                      } else setMsg({ ok: false, text: `${res.reason ?? "eRank'e ulaşılamadı."} Kelimeler kuyrukta; gece görevi arayacak.` });
                    })
                  }
                  className="h-9 cursor-pointer rounded-xl border border-line-strong bg-white px-3.5 text-sm font-semibold hover:border-accent hover:text-accent"
                >
                  {erank ?? <>🔎 Bakılmamış {unknown.length} kelimeyi eRank&apos;te şimdi ara</>}
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {tags.map((t) => {
                const b = d.bank[norm(t)];
                const wait = pending.includes(norm(t));
                return (
                  <span key={t} className={"inline-flex items-center gap-2 rounded-xl border py-1.5 pl-3 pr-1.5 text-[13px] font-semibold " + (b ? (b.searches >= 20 ? "border-[#bfe3cf] bg-ok-bg text-ok" : "border-[#f3c7b1] bg-warn-bg text-warn") : "border-line-strong bg-white text-ink")}>
                    {t}
                    <span className="text-[11px] font-medium opacity-80">{b ? (b.searches >= 20 ? `${nf.format(b.searches)}/ay` : "<20/ay") : wait ? "sırada" : "bakılmadı"}</span>
                    <button type="button" onClick={() => setTags(tags.filter((x) => x !== t))} className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg hover:bg-black/5" title="Çıkar">✕</button>
                  </span>
                );
              })}
              {tags.length < 13 && (
                <input
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addTag(newTag))}
                  maxLength={20}
                  placeholder="＋ etiket yaz, Enter"
                  className="h-10 w-48 rounded-xl border border-dashed border-line-strong px-3 text-[13px] outline-none focus:border-accent"
                />
              )}
            </div>

            <div className="mt-5 border-t border-line pt-4">
              <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted">Öneriler · eRank&apos;te doğrulanmış (aylık ≥ 20 arama), bu tasarımı anlatan kelimeler</div>
              {d.ideas.length ? (
                <div className="flex flex-wrap gap-2">
                  {d.ideas.map((i) => {
                    const used = tags.some((t) => norm(t) === norm(i.keyword));
                    return (
                      <button
                        key={i.keyword}
                        type="button"
                        disabled={used || tags.length >= 13}
                        onClick={() => addTag(i.keyword)}
                        title={tags.length >= 13 ? "13 etiket dolu; önce zayıf bir etiketi çıkar" : "Etikete ekle"}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-[#c9b8f5] bg-[#f6f2fe] px-3 py-1.5 text-[13px] font-semibold text-[#6d4ad8] hover:bg-[#ede5fd] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        ＋ {i.keyword}
                        <span className="text-[11px] font-medium opacity-80">{nf.format(i.searches)}/ay</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[13px] text-muted">Bu tasarımın kelimeleri için eRank bankasında henüz veri yok. &quot;eRank&apos;e sor&quot; ile kuyruğa ekleyebilirsin.</p>
              )}
            </div>
          </section>
        </div>

        {/* Sağ: puan + onay */}
        <aside className="sticky top-4 flex flex-col gap-4">
          <div className="rounded-2xl border border-line bg-white p-5 shadow-[0_4px_16px_rgba(16,24,40,.08)]">
            <div className="flex items-center gap-4">
              {ring(live.score)}
              <div>
                <div className="text-sm font-bold">SEO puanı</div>
                <div className="text-xs text-muted">
                  Önceki: <b>{old.score}</b>
                  {live.score !== old.score && <b className={"ml-1 " + (live.score > old.score ? "text-ok" : "text-warn")}>{live.score > old.score ? `▲ ${live.score - old.score}` : `▼ ${old.score - live.score}`}</b>}
                </div>
              </div>
            </div>
            <div className="mt-4">
              {live.checks.map((c) => (
                <div key={c.label} className="flex items-center justify-between gap-2 border-b border-dashed border-line py-2 text-[13px] last:border-0">
                  <span>{c.label}</span>
                  <span className={"whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold " + (c.ok ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn")}>
                    {c.ok ? "✓ " : ""}
                    {c.info}
                  </span>
                </div>
              ))}
            </div>
            <button type="button" disabled={!textChanged || title.length > 140 || busy} onClick={askText} className="mt-4 h-11 w-full cursor-pointer rounded-xl bg-accent text-sm font-semibold text-white shadow-sm hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40">
              {textChanged ? "Onayla, Etsy'de uygula…" : "Değişiklik yok"}
            </button>
            {textChanged && (
              <button type="button" onClick={() => { setTitle(saved.title); setTags(saved.tags); }} className="mt-2 w-full cursor-pointer text-xs font-semibold text-muted hover:text-ink">
                Değişiklikleri geri al
              </button>
            )}
            <p className="mt-3 text-[11.5px] leading-relaxed text-muted">Materyaller, fiyat, varyantlar ve açıklama olduğu gibi kalır. Her değişikliğin eski hali kayıtlarda saklanır.</p>
          </div>

          {d.history.length > 0 && (
            <div className="rounded-2xl border border-line bg-white p-4">
              <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted">Bu ilanda yapılan düzeltmeler</div>
              {d.history.map((h, k) => (
                <div key={k} className="flex justify-between border-b border-line py-1.5 text-[12.5px] last:border-0">
                  <span>{KIND[h.kind] ?? h.kind}</span>
                  <span className="text-muted">{new Date(h.at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</span>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>

      {/* Onay penceresi */}
      {confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !busy && setConfirm(null)}>
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold">{confirm.title}</h3>
            {confirm.warn && <div className="mt-3 rounded-xl bg-[#fff6dc] px-3 py-2 text-[13px] font-medium text-[#92650a]">⚠️ {confirm.warn}</div>}
            <div className="mt-4">{confirm.body}</div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setConfirm(null)} className="h-10 cursor-pointer rounded-xl border border-line-strong px-4 text-sm font-semibold">
                Vazgeç
              </button>
              <button type="button" disabled={busy} onClick={() => start(confirm.run)} className="h-10 cursor-pointer rounded-xl bg-accent px-4 text-sm font-semibold text-white disabled:opacity-60">
                {busy ? "Uygulanıyor…" : "Onayla, Etsy'de uygula"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
