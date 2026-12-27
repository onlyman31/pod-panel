"use client";

import Link from "next/link";
import { StoppedBox } from "./stopped-box";
import { useRouter } from "next/navigation";
import { kopruSend, runErankNow, type ErankState } from "@/lib/kopru-client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { repeatedWords } from "@/lib/seo-score";
import { nudgeQuad } from "@/lib/tpl-override";
import { Quick, type ApproveItem } from "../../../mockuplar/onay/approve-grid";
import { PRINT_MODES } from "../../../trendler/mockup-picker";
import { scoreListing } from "@/lib/shop-analysis";
import { applyImageDelete, applyImageOrder, applyTextEdit, askErank, buildSuggest, prepareSuggest, type EditData, type EditImage, type Suggestion } from "../../edit-actions";

const nf = new Intl.NumberFormat("tr-TR");
/** Arama/rekabet oranı rengi (sadece gösterim): rakip ÷ aylık arama */
type Fit = "iyi" | "orta" | "uzak" | "az" | null;
const fitOf = (n: number | null | undefined, comp: number | null | undefined): Fit => {
  if (n == null || comp == null) return null;
  if (n < 50) return "az";
  const r = comp / Math.max(1, n);
  return r <= 100 ? "iyi" : r <= 300 ? "orta" : "uzak";
};
const FIT_CHIP: Record<Exclude<Fit, null>, string> = {
  iyi: "border-[#bfe3cf] bg-ok-bg text-ok",
  orta: "border-[#f1dc9a] bg-[#fdf6e0] text-[#8a6a00]",
  uzak: "border-[#f3b8b8] bg-[#fdeeee] text-[#b42323]",
  az: "border-line-strong bg-[#f3f4f6] text-muted",
};
const FIT_DOT: Record<Exclude<Fit, null>, string> = { iyi: "bg-[#22a06b]", orta: "bg-[#e0a800]", uzak: "bg-[#d64545]", az: "bg-[#9aa0a6]" };
const FIT_TIP: Record<Exclude<Fit, null>, string> = {
  iyi: "Girilir: rakip, aramanın en fazla 100 katı",
  orta: "Orta: rakip, aramanın 100–300 katı",
  uzak: "Uzak dur: rakip, aramanın 300 katından fazla",
  az: "Az aranıyor: ayda 50'den az",
};
const norm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, " ");
const KIND: Record<string, string> = { metin: "Başlık / etiket", gorsel_sira: "Görsel sırası", gorsel_sil: "Görsel çıkarıldı", gorsel_ekle: "Görsel eklendi" };

type Confirm = { title: string; body: React.ReactNode; warn?: string; run: () => Promise<void> } | null;

export function EditView({ initial }: { initial: EditData }) {
  const d = initial;
  const [title, setTitle] = useState(d.title);
  const [tags, setTags] = useState<string[]>(d.tags);
  // 13 dolu iken öneri seçme: önce öneriye, sonra yerine geçeceği etikete tıklanır
  const [pick, setPick] = useState<string | null>(null);
  const [newTag, setNewTag] = useState("");
  const [images, setImages] = useState<EditImage[]>(d.images);
  const [order, setOrder] = useState<number[]>(d.images.map((i) => i.id));
  const [saved, setSaved] = useState({ title: d.title, tags: d.tags });
  const [pending, setPending] = useState<string[]>(d.pending);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Uzun işler (eRank beklemesi 60 sn–5 dk, öneri) React geçişi (useTransition) içinde çalışmaz: bekleyen geçiş varken
  // sayfadan çıkış (Link / menü) de bir geçiş olduğu için iş bitene kadar hiçbir tıklama tepki vermiyordu. Düz async + sayaç.
  const [work, setWork] = useState(0);
  const busy = work > 0;
  const start = (fn: () => unknown) => {
    void Promise.resolve()
      .then(() => {
        setWork((w) => w + 1);
        return fn();
      })
      .catch(() => {})
      .finally(() => setWork((w) => w - 1));
  };
  const fileRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLElement>(null);
  const tagsRef = useRef<HTMLElement>(null);
  const router = useRouter();
  const [erank, setErank] = useState<string | null>(null);
  const [sug, setSug] = useState<Suggestion | null>(null);
  const [sugStep, setSugStep] = useState<string | null>(null);
  const [showSugTitle, setShowSugTitle] = useState(false);
  const [fresh, setFresh] = useState<string[]>([]);
  type CoverMeta = { source: "drive" | "ai"; name?: string; checks?: { attempt: number; textSame: boolean; elementsSame: boolean; color: number; layout: number; pixel: number | null; differences: string[]; passed: boolean }[] };
  type CoverOv = { quads: number[][][]; stretch: boolean[]; print?: string; opacity?: number; strength?: number; text?: string; outline?: string };
  const [coverOpOpen, setCoverOpOpen] = useState(false);
  const [coverStOpen, setCoverStOpen] = useState(false);
  const [cover, setCover] = useState<{ step: string | null; design?: string; meta?: CoverMeta; tpl?: { id: string; name: string; color: string; kind: string; url?: string | null; size?: number[] | null; areas?: { corners: number[][]; stretch: boolean }[] }; mock?: string; skip: string[]; error?: string; ov?: CoverOv; draft?: boolean; real?: boolean } | null>(null);
  // önerilen kapağın büyütme penceresi + sadece bu kapak için baskı yeri ayarı
  const [coverBig, setCoverBig] = useState(false);
  const [coverAi, setCoverAi] = useState(0);
  const [coverRendering, setCoverRendering] = useState(false);

  // "Sonraki ilan": mağaza analizindeki filtrenin sırası (listeye dönmeden arka arkaya düzeltmek için)
  const queueRaw = useSyncExternalStore(
    () => () => {},
    () => {
      try {
        return sessionStorage.getItem("podDuzeltSira");
      } catch {
        return null;
      }
    },
    () => null,
  );
  const queue = useMemo(() => {
    try {
      const q = JSON.parse(queueRaw ?? "null") as { label: string; ids: number[] } | null;
      const i = q?.ids.indexOf(d.listingId) ?? -1;
      return q && i >= 0 ? { label: q.label, next: q.ids[i + 1] ?? null, pos: i + 1, total: q.ids.length } : null;
    } catch {
      return null;
    }
  }, [queueRaw, d.listingId]);

  const live = useMemo(() => scoreListing({ title, tags }), [title, tags]);
  const old = useMemo(() => scoreListing(saved), [saved]);
  const rep = repeatedWords(title);
  const textChanged = title.trim() !== saved.title.trim() || tags.join("|") !== saved.tags.join("|");
  const orderChanged = order.join() !== images.map((i) => i.id).join();
  const byId = new Map(images.map((i) => [i.id, i]));
  const ordered = order.map((id) => byId.get(id)).filter(Boolean) as EditImage[];
  const coverChanged = orderChanged && order[0] !== images[0]?.id;
  // eRank rakamı bankadan ya da az önce gelen öneriden biliniyorsa etiket "bakılmış" sayılır
  const hasData = (t: string) => !!d.bank[norm(t)] || !!sug?.tags.some((x) => norm(x.k) === norm(t));
  const unknown = tags.filter((t) => !hasData(t) && !pending.includes(norm(t)));
  // sıraya alınmış ama henüz eRank'te aranmamış etiketler (köprü o an çalışmadıysa "sırada" kalır)
  const waitingTags = tags.filter((t) => !hasData(t) && pending.includes(norm(t)));
  const noData = unknown.length + waitingTags.length;
  // eRank aramasının durumu (köprü eklentisinden): sıradaki etiket varken birkaç saniyede bir sorulur
  const [bridge, setBridge] = useState<{ ok: boolean; st: ErankState | null } | null>(null);
  const watch = waitingTags.length > 0 || unknown.length > 0 || !!erank;
  const wasRunning = useRef(false);
  useEffect(() => {
    if (!watch) return;
    let live = true;
    // yeni eRank Köprüsü (erank-bridge): ping'e cevap vermez, sayfaya kendini işaretler ve durumunu mesajla bildirir
    if (document.documentElement.dataset.erankBridge) {
      setBridge({ ok: true, st: null });
      const onMsg = (e: MessageEvent) => {
        if (e.data?.source !== "erank-bridge" || typeof e.data.text !== "string") return;
        const t = e.data.text as string;
        const running = !/tamamlandı|hak|giriş|Hata/i.test(t);
        setBridge({ ok: true, st: { running, done: 0, total: 0, msg: t, error: /hak|giriş|Hata/i.test(t) ? t : null } });
        if (wasRunning.current && !running) router.refresh();
        wasRunning.current = running;
      };
      window.addEventListener("message", onMsg);
      return () => {
        live = false;
        window.removeEventListener("message", onMsg);
      };
    }
    const tick = async () => {
      const p = await kopruSend<{ ok: boolean; erank?: ErankState }>({ type: "ping" }, 2500);
      if (!live) return;
      const st = p?.erank ?? null;
      setBridge({ ok: !!p, st });
      if (wasRunning.current && st && !st.running) router.refresh(); // arama bitti: rakamlar gelsin
      wasRunning.current = !!st?.running;
    };
    void tick();
    const t = setInterval(tick, 3000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [watch, router]);
  const erankRunning = !!erank || !!bridge?.st?.running;
  // Sıradaki / bakılmamış etiketleri eRank'te ara (düğme ve sayfa açılışı aynı işi yapar)
  const searchNow = () =>
    start(async () => {
      if (unknown.length) {
        const r = await askErank(unknown);
        if (!r.ok) return setMsg({ ok: false, text: r.error });
        setPending([...pending, ...unknown.map(norm)]);
      }
      setErank("eRank'te aranıyor…");
      const res = await runErankNow((st) => setErank(st.running && st.total ? `${st.msg} (${st.done}/${st.total})` : st.msg));
      setErank(null);
      if (res.ok) {
        setMsg({ ok: true, text: "eRank'te arandı; rakamlar ve öneriler güncellendi." });
        router.refresh();
      } else setMsg({ ok: false, text: `${res.reason ?? "eRank'e ulaşılamadı."} Kelimeler sırada bekliyor; "eRank'te şimdi ara" ile tekrar dene.` });
    });
  // Sayfa açılınca sırada bekleyen etiket varsa ve köprü hazırsa arama kendiliğinden başlar (bir kez)
  const autoRan = useRef(false);
  useEffect(() => {
    if (autoRan.current || busy || erankRunning || !bridge?.ok || bridge.st?.running) return;
    if (waitingTags.length === 0 && unknown.length === 0) return;
    autoRan.current = true;
    searchNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridge?.ok, noData]);

  const done = (text: string, ok = true) => {
    setMsg({ ok, text });
    setConfirm(null);
  };

  /** eRank'te anlık arayıp (köprü) yapay zekâyla başlık + etiket önerisi hazırlar; Etsy'ye dokunmaz */
  const getSuggestion = async (): Promise<Suggestion | null> => {
    if (sug) return sug;
    setMsg(null);
    setSugStep("Ürüne ve etiketlere bakılıyor…");
    // Öneri her zaman Etsy'deki (kayıtlı) başlık ve etiketlere bakar; ekranda yapılan değişiklikler tasarımın ana kelimelerini (ör. fishing, cryptid) kaybettirmesin
    const p = await prepareSuggest(d.listingId, saved.title, saved.tags, images[0]?.full ?? images[0]?.url ?? null);
    if (!p.ok) {
      setSugStep(null);
      setMsg({ ok: false, text: p.error });
      return null;
    }
    if (p.data.waiting) {
      setSugStep("eRank'te şimdi aranıyor…");
      // en fazla 60 sn beklenir; köprü uzun bir tur yapıyorsa eldeki eRank verisiyle devam edilir. Sayaç sadece gerçek sayı varsa yazılır (0/0 yazmaz)
      const res = await runErankNow((st) => setSugStep(st.running ? `eRank: ${st.msg}${st.total ? ` (${st.done}/${st.total})` : ""}` : st.msg), { maxMs: 60_000 });
      if (!res.ok) setMsg({ ok: false, text: `${res.reason ?? "eRank'e ulaşılamadı."} Eldeki eRank verisiyle öneriliyor.` });
    }
    setSugStep("Doğrulanmış kelimelerle öneri yazılıyor…");
    const b = await buildSuggest(d.listingId, saved.title, saved.tags, p.data.seeds, p.data.words, p.data.brief);
    setSugStep(null);
    if (!b.ok) {
      setMsg({ ok: false, text: b.error });
      return null;
    }
    setSug(b.data);
    return b.data;
  };
  const suggestTitle = () =>
    start(async () => {
      const s2 = await getSuggestion();
      if (s2) setShowSugTitle(true);
    });
  /** Zayıf etiketleri (eRank'te < 20/ay ya da verisi olmayan) önerilenlerle değiştirir; güçlüler kalır */
  const applySuggestedTags = () =>
    start(async () => {
      const s2 = await getSuggestion();
      if (!s2) return;
      // Zayıf: eRank'te bakılmış ve ayda 100'den az aranan. Verisi olmayan (sırada/bakılmadı) etiketlere dokunulmaz.
      // Aynı anlamdaki etiketler ("alien shirt" ↔ "alien t shirt", "funny bigfoot" ↔ "funny bigfoot shirt") bir kez kalır, çok aranan seçilir.
      // "shirt/tee/t-shirt" ve çoğul eki anlamı değiştirmez; "gift" değiştirir (hediye arayan ≠ tişört arayan)
      const core = (t: string) => norm(t).split(" ").filter((w) => !/^(shirts?|tees?|tshirts?|t)$/.test(w)).map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)).join(" ");
      const sOf = (t: string) => d.bank[norm(t)]?.searches ?? s2.tags.find((x) => norm(x.k) === norm(t))?.searches ?? null;
      // kelime kuralı (Ercan, 26 Ara): 100+ arama; ya da 30–100 ve rakip < 5.000; ya da 5–30 ve rakip < 1.000
      const eligible = (n: number | null | undefined, c: number | null | undefined) => n != null && (n >= 100 || (n >= 30 && c != null && c < 5000) || (n >= 5 && c != null && c < 1000));
      const cOf = (t: string) => d.bank[norm(t)]?.competition ?? s2.tags.find((x) => norm(x.k) === norm(t))?.competition ?? null;
      const isWeak = (t: string) => {
        const n = sOf(t);
        return d.bank[norm(t)] != null && n != null && !eligible(n, cOf(t));
      };
      // ana konu kelimeleri (başlıktaki bear, mothman gibi): bu kelimeyi taşıyan son etiket asla çıkmaz
      const GENERIC = new Set(["comfort", "colors", "color", "shirt", "shirts", "tee", "tees", "tshirt", "gift", "gifts", "vintage", "retro", "funny", "cute", "unisex", "oversized", "graphic", "for", "and", "the", "with"]);
      const topic = new Set(norm(title || d.title).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !GENERIC.has(w)).map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)));
      const wordsOf = (t: string) => core(t).split(" ").filter((w) => topic.has(w));
      const lastCarrier = (list: string[], t: string) => wordsOf(t).some((w) => !list.some((m) => m !== t && core(m).split(" ").includes(w)));
      const untouched = tags.filter((t) => !d.bank[norm(t)]).length;
      const merged: string[] = [];
      const put = (t: string) => {
        const c = core(t);
        const at = merged.findIndex((m) => core(m) === c);
        if (at < 0) return merged.push(t);
        if ((sOf(t) ?? 0) > (sOf(merged[at]) ?? 0)) merged[at] = t;
      };
      tags.filter((t) => !isWeak(t)).forEach(put);
      // yeni eklenen etiket de ayda en az 100 aranmalı; zayıf yeni etiket eski zayıf etiketin yerine geçmez
      s2.tags.filter((x) => eligible(x.searches, x.competition)).map((x) => x.k).forEach(put);
      // fazlaysa en az arananı çıkar (ürün etiketi "comfort colors…" hariç); eksikse en iyi zayıf eskilerle tamamla
      while (merged.length > 13) {
        const idx = merged.reduce((lo, t, k) => (/comfort colors/.test(t) || lastCarrier(merged, t) ? lo : lo < 0 || (sOf(t) ?? 0) < (sOf(merged[lo]) ?? 0) ? k : lo), -1);
        if (idx < 0) break;
        merged.splice(idx, 1);
      }
      while (merged.length > 13) merged.splice(merged.reduce((lo, t, k) => (lo < 0 || (sOf(t) ?? 0) < (sOf(merged[lo]) ?? 0) ? k : lo), -1), 1);
      for (const t of tags.filter(isWeak).sort((a, b) => (sOf(b) ?? 0) - (sOf(a) ?? 0))) if (merged.length < 13 && !merged.some((m) => core(m) === core(t))) merged.push(t);
      const next = merged;
      const added = next.filter((t) => !tags.some((x) => norm(x) === norm(t)));
      setTags(next);
      setFresh(added.map(norm));
      const weakLeft = next.filter(isWeak).length;
      const note = (weakLeft ? ` ${weakLeft} etiket için kurala uyan (arama/rakip) uygun kelime bulunamadı, eskisi kaldı.` : "") + (untouched ? ` eRank verisi henüz gelmemiş ${untouched} etikete dokunulmadı; "eRank'te şimdi ara" ile arat, sonra tekrar bas.` : "");
      setMsg({ ok: true, text: (added.length ? `${added.length} zayıf etiket eRank'te aranan etiketlerle değişti (mor olanlar). Beğenirsen sağdan onayla.` : "Değiştirilecek zayıf etiket yok.") + note });
    });

  const coverApi = async <T,>(b: Record<string, unknown>) => {
    const r = await fetch("/api/analiz/cover", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ listingId: d.listingId, ...b }) }).catch(() => null);
    return ((await r?.json().catch(() => null)) ?? { ok: false, error: "Sunucuya ulaşılamadı." }) as T & { ok: boolean; error?: string };
  };
  /** Kapak öner: tasarım (Drive ya da birebir yeniden üretim + test) → şablon önerisi → mockup */
  const suggestCover = async (skip: string[] = []) => {
    let cur = { ...(cover ?? {}), skip, step: "Tasarım dosyası aranıyor…", error: undefined, mock: undefined, ov: undefined } as NonNullable<typeof cover>;
    setCoverBig(false);
    setCoverAi(0);
    setCover(cur);
    if (!cur.design) {
      setCover({ ...cur, step: "Tasarım Drive'da aranıyor; yoksa mockup'tan birebir üretilip test ediliyor (1–3 dk)…" });
      const s1 = await coverApi<{ url?: string; meta?: CoverMeta }>({ action: "source" });
      if (!s1.ok || !s1.url) return setCover({ ...cur, step: null, error: s1.error ?? "Tasarım bulunamadı." });
      cur = { ...cur, design: s1.url, meta: s1.meta };
    }
    setCover({ ...cur, step: "Şablon kütüphanesinden kapak seçiliyor…" });
    const s2 = await coverApi<{ template?: { id: string; name: string; color: string; kind: string; url?: string | null; size?: number[] | null; areas?: { corners: number[][]; stretch: boolean }[] } }>({ action: "suggest", skip });
    if (!s2.ok || !s2.template) return setCover({ ...cur, step: null, error: s2.error ?? "Şablon bulunamadı." });
    cur = { ...cur, tpl: s2.template };
    setCover({ ...cur, step: "Mockup çiziliyor…" });
    const s3 = await coverApi<{ url?: string }>({ action: "render", templateId: s2.template.id });
    if (!s3.ok || !s3.url) return setCover({ ...cur, step: null, error: s3.error ?? "Mockup çizilemedi." });
    setCover({ ...cur, mock: s3.url, step: null });
  };
  const coverBase = (): CoverOv | null => {
    const a = cover?.tpl?.areas ?? [];
    if (!a.some((x) => x.corners.length === 4)) return null;
    return { quads: a.map((x) => x.corners), stretch: a.map((x) => x.stretch) };
  };
  // ayar durunca gerçek motor sessizce küçük boy çizer ve önizlemenin yerine koyar (bekleme yazısı yok)
  const coverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const coverSeq = useRef(0);
  const coverRefresh = (ov: CoverOv, delay = 1200) => {
    if (!cover?.tpl) return;
    const tid = cover.tpl.id;
    if (coverTimer.current) clearTimeout(coverTimer.current);
    const seq = ++coverSeq.current;
    coverTimer.current = setTimeout(async () => {
      if (seq !== coverSeq.current) return;
      const r = await coverApi<{ url?: string }>({ action: "render", templateId: tid, draft: true, override: { place: "buyuk", ...ov } });
      if (seq !== coverSeq.current) return;
      if (!r.ok || !r.url) {
        // yazı rengi / kontür hazırlanamadıysa sebebi görünsün
        if (r.error) setCover((c) => (c && c.tpl?.id === tid ? { ...c, error: r.error } : c));
        return;
      }
      setCover((c) => (c && c.tpl?.id === tid ? { ...c, mock: r.url, real: true, error: undefined } : c));
    }, delay);
  };
  const coverNudge = (op: string) => {
    const cur = cover?.ov ?? coverBase();
    const q = cur?.quads[coverAi];
    if (!cur || !q || q.length !== 4) return;
    const n: CoverOv = {
      ...cur,
      quads: cur.quads.map((x, i) => (i === coverAi && op !== "oran" ? nudgeQuad(x, op) : x)),
      stretch: cur.stretch.map((x, i) => (i === coverAi && (op.startsWith("gen_") || op.startsWith("dar_")) ? true : op === "oran" && i === coverAi ? false : x)),
    };
    // anlık önizleme (tarayıcıda); durunca gerçek motor sessizce çizer, tam boy "Kapak yap"ta
    setCover((c) => (c ? { ...c, ov: n, draft: true, real: false } : c));
    coverRefresh(n);
  };
  const coverPrint = (mode: string) => {
    const cur = cover?.ov ?? coverBase();
    if (!cur) return;
    const n: CoverOv = { ...cur, print: mode === "dtg1" ? undefined : mode };
    setCover((c) => (c ? { ...c, ov: n, draft: true, real: false } : c));
    coverRefresh(n);
  };
  const coverOpacity = (v: number | null) => {
    const cur = cover?.ov ?? coverBase();
    if (!cur) return;
    const n: CoverOv = { ...cur, opacity: v ?? undefined };
    setCover((c) => (c ? { ...c, ov: n, draft: true, real: false } : c));
    coverRefresh(n);
  };
  // bu kapakta yazı rengi / kontür (tasarımın ayarlı kopyasıyla çizilir)
  const coverVariant = (patch: { text?: string | null; outline?: string | null }) => {
    const cur = cover?.ov ?? coverBase();
    if (!cur) return;
    const n: CoverOv = { ...cur };
    if ("text" in patch) n.text = patch.text ?? undefined;
    if ("outline" in patch) n.outline = patch.outline ?? undefined;
    setCover((c) => (c ? { ...c, ov: n, draft: true, real: false } : c));
    coverRefresh(n, 0);
  };
  const coverStrength = (v: number | null) => {
    const cur = cover?.ov ?? coverBase();
    if (!cur) return;
    const n: CoverOv = { ...cur, strength: v == null || Math.abs(v - 1) < 0.005 ? undefined : v };
    setCover((c) => (c ? { ...c, ov: n, draft: true, real: false } : c));
    coverRefresh(n);
  };
  const coverReset = () => {
    // şablon ayarındaki kapak zaten çizili: yeniden çizim gerekmez
    coverSeq.current++;
    setCover((c) => (c ? { ...c, ov: undefined, draft: false, real: false } : c));
  };
  const askCover = async () => {
    if (!cover?.mock) return;
    let mock = cover.mock;
    if (cover.draft && cover.tpl) {
      // önizleme taslaktı: Etsy'ye gidecek kapak tam boy çizilir
      setCoverRendering(true);
      const r = await coverApi<{ url?: string }>({ action: "render", templateId: cover.tpl.id, ...(cover.ov ? { override: { place: "buyuk", ...cover.ov } } : {}) });
      setCoverRendering(false);
      if (!r.ok || !r.url) return setCover((c) => (c ? { ...c, error: r.error ?? "Mockup çizilemedi." } : c));
      mock = r.url;
      setCover((c) => (c ? { ...c, mock: r.url, draft: false } : c));
    }
    setConfirm({
      title: "Bu görsel kapak yapılsın mı?",
      warn: d.favorites > 0 || d.views > 0 ? "Yayındaki ilanın kapağı değişecek. Satış yapan bir ilansa satışları etkileyebilir; eski kapak ilanda 2. sıraya geçer, silinmez." : undefined,
      body: (
        <div className="grid grid-cols-2 gap-3 text-center text-[12px] font-semibold text-muted">
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={images[0]?.url} alt="" className="aspect-square w-full rounded-xl object-cover" />
            Şimdiki kapak
          </div>
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={mock} alt="" className="aspect-square w-full rounded-xl object-cover" />
            Yeni kapak
          </div>
        </div>
      ),
      run: async () => {
        const blob = await fetch(mock).then((r) => r.blob()).catch(() => null);
        if (!blob) return done("Görsel indirilemedi.", false);
        const fd = new FormData();
        fd.append("listingId", String(d.listingId));
        fd.append("image", new File([blob], `kapak-${d.listingId}.jpg`, { type: "image/jpeg" }));
        fd.append("rank", "1");
        fd.append("onay", "1");
        const res = await fetch("/api/analiz/image", { method: "POST", body: fd }).catch(() => null);
        const r = (await res?.json().catch(() => null)) as { ok: boolean; data?: EditImage[]; error?: string } | null;
        if (!r?.ok || !r.data) return done(r?.error ?? "Kapak eklenemedi.", false);
        setImages(r.data);
        setOrder(r.data.map((i) => i.id));
        setCover(null);
        done("Yeni kapak Etsy'de ilk sıraya kondu.");
      },
    });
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

  const cleanTag = (t: string) => t.replace(/[^\p{L}\p{N}\s'&-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 20);
  const swapTag = (old: string) => {
    if (!pick) return;
    const c = cleanTag(pick);
    if (c && !tags.some((x) => norm(x) === norm(c))) setTags(tags.map((x) => (x === old ? c : x)));
    setPick(null);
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
        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-xl bg-[#fff6dc] px-4 py-2.5 text-[13px] font-medium text-[#92650a]">🔒 Yayındaki ilan · Etsy&apos;de hiçbir şey senin onayın olmadan değişmez</div>
          {queue?.next && (
            <Link href={`/analiz/duzelt/${queue.next}`} title={`${queue.label}: ${queue.pos}/${queue.total}`} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#6d4ad8] to-[#2f6fdb] px-4 text-sm font-semibold text-white shadow-sm hover:brightness-110">
              Sonraki ilan → <span className="text-[11px] font-medium opacity-80">{queue.pos}/{queue.total}</span>
            </Link>
          )}
        </div>
      </div>

      {msg && <div className={"rounded-xl px-4 py-2.5 text-sm font-medium " + (msg.ok ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn")}>{msg.text}</div>}
      {d.effects[0] && d.effects[0].days < 14 && (
        <div className="rounded-xl bg-[#fff6dc] px-4 py-2.5 text-[13px] font-medium text-[#92650a]">
          ⏳ Bu ilanda {d.effects[0].days === 0 ? "bugün" : `${d.effects[0].days} gün önce`} <b>{d.effects[0].what.toLowerCase()}</b> değişti. Sonucu temiz görmek için 14 gün başka bir şey değiştirme — tek seferde tek değişiklik (7. günde ilk sonuç gelir).
        </div>
      )}

      <StoppedBox lid={d.listingId} />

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
                <button type="button" disabled={!!cover?.step || images.length >= 20} onClick={() => suggestCover()} className="h-9 cursor-pointer rounded-xl bg-gradient-to-r from-[#f0752f] to-[#e0457b] px-3.5 text-sm font-semibold text-white shadow-sm hover:brightness-105 disabled:opacity-60">
                  {cover?.step ? "⏳ Kapak hazırlanıyor…" : "✨ Kapak öner"}
                </button>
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
            {cover && (
              <div className="mb-4 rounded-2xl border border-[#f6cdb3] bg-gradient-to-br from-[#fff5ee] to-[#fdeef4] p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-[#c2410c]">✨ Kapak önerisi · şablon kütüphanenden</span>
                  <button type="button" onClick={() => setCover(null)} disabled={!!cover.step} className="cursor-pointer text-xs font-semibold text-muted hover:text-ink">Kapat</button>
                </div>
                {cover.step && <p className="text-sm font-medium">⏳ {cover.step}</p>}
                {cover.error && <p className="text-sm font-semibold text-warn">{cover.error}</p>}
                {cover.meta && (
                  <p className="mb-2 text-[12.5px] text-muted">
                    {cover.meta.source === "drive"
                      ? `Tasarım: Drive'daki orijinal dosya (${cover.meta.name}) — birebir.`
                      : (() => {
                          const c = cover.meta.checks?.find((x) => x.passed);
                          return c ? `Tasarım mockup'tan yeniden üretildi ve test geçti (${c.attempt}. deneme): yazı harfi harfine aynı, öğeler aynı, renk %${c.color}, yerleşim %${c.layout}${c.pixel != null ? `, piksel %${c.pixel}` : ""}.` : "Tasarım mockup'tan yeniden üretildi.";
                        })()}
                  </p>
                )}
                {(cover.design || cover.mock) && (
                  <div className="flex flex-wrap items-end gap-4">
                    {cover.design && (
                      <div className="text-center text-[11px] font-semibold text-muted">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={cover.design} alt="" className="h-36 w-28 rounded-lg bg-[repeating-conic-gradient(#eee_0_25%,#fff_0_50%)] bg-[length:16px_16px] object-contain" />
                        Tasarım
                      </div>
                    )}
                    {cover.mock && (
                      <div className="text-center text-[11px] font-semibold text-muted">
                        <button type="button" onClick={() => setCoverBig(true)} title="Büyüt ve baskı yerini ayarla" className="group/zoom relative block cursor-zoom-in">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={cover.mock} alt="" className="h-56 w-56 rounded-xl object-cover shadow" />
                          <span className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-lg font-bold leading-none text-ink shadow transition group-hover/zoom:scale-110">+</span>
                        </button>
                        {cover.tpl?.name}
                        {cover.ov && <span className="ml-1 text-[#c2410c]">· bu kapağa özel ayar</span>}
                      </div>
                    )}
                    {cover.mock && !cover.step && (
                      <div className="flex flex-col gap-2">
                        <button type="button" onClick={askCover} className="h-10 cursor-pointer rounded-xl bg-accent px-4 text-sm font-semibold text-white">Kapak yap…</button>
                        <button type="button" onClick={() => suggestCover([...cover.skip, ...(cover.tpl ? [cover.tpl.id] : [])])} className="h-10 cursor-pointer rounded-xl border border-line-strong bg-white px-4 text-sm font-semibold hover:border-accent hover:text-accent">Başka şablon öner</button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            {cover?.mock && coverBig && (
              <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4" onClick={() => setCoverBig(false)}>
                <div className="flex max-h-full max-w-[min(100%,1100px)] flex-col gap-2 rounded-xl bg-white p-3" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-between gap-3 text-sm font-semibold">
                    <span>
                      {cover.tpl?.name}
                      {cover.tpl?.color ? ` · ${cover.tpl.color}` : ""}
                    </span>
                    <button type="button" onClick={() => setCoverBig(false)} className="cursor-pointer rounded-md border border-line-strong px-2 py-0.5">
                      ✕ Kapat
                    </button>
                  </div>
                  <div className="relative self-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={cover.mock} alt="" className="max-h-[calc(100vh-300px)] w-auto rounded-lg object-contain" />
                    {cover.ov && cover.draft && !cover.real && cover.tpl?.url && cover.tpl.size && cover.design && (
                      <div className="absolute inset-0 overflow-hidden rounded-lg">
                        <Quick
                          it={{ id: cover.tpl.id, name: cover.tpl.name, color: cover.tpl.color, kind: cover.tpl.kind, approved: true, thumb: cover.tpl.url, size: cover.tpl.size as [number, number], corners: null, placeCorners: {}, areas: [], approvedPlaces: {} } as unknown as ApproveItem}
                          quads={cover.ov.quads.filter((q) => q.length === 4)}
                          ds={{ light: cover.design, dark: cover.design }}
                          place="buyuk"
                          active={coverAi}
                          stretch={cover.ov.stretch}
                          look={{ print: cover.ov.print, opacity: cover.ov.opacity, strength: cover.ov.strength }}
                        />
                      </div>
                    )}
                  </div>
                  {coverBase() && (
                    <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-[#fafbfc] p-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="mr-1 font-semibold">Sadece bu kapak için ayarla</span>
                        {(cover.ov ?? coverBase())!.quads.length > 1 &&
                          (cover.ov ?? coverBase())!.quads.map((_, i) => (
                            <button key={i} type="button" onClick={() => setCoverAi(i)} className={"h-7 cursor-pointer rounded-md border px-2 font-semibold " + (i === coverAi ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}>
                              Alan {i + 1}
                            </button>
                          ))}
                        <span className="ml-auto text-muted">Şablon kütüphanesi değişmez.</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {[
                          ["buyut", "Büyüt"],
                          ["kucult", "Küçült"],
                          ["yukari", "↑"],
                          ["asagi", "↓"],
                          ["sola", "←"],
                          ["saga", "→"],
                          ["sol_don", "↺"],
                          ["sag_don", "↻"],
                        ].map(([k, t]) => (
                          <button key={k} type="button" onClick={() => coverNudge(k)} className="h-8 min-w-8 cursor-pointer rounded-md border border-line-strong bg-white px-2 text-xs font-semibold hover:border-ink">
                            {t}
                          </button>
                        ))}
                        <span className="ml-2 text-muted">Genişlet:</span>
                        {[
                          ["gen_sol", "⇤ Sol"],
                          ["gen_sag", "Sağ ⇥"],
                          ["gen_ust", "⤒ Üst"],
                          ["gen_alt", "⤓ Alt"],
                        ].map(([k, t]) => (
                          <button key={k} type="button" onClick={() => coverNudge(k)} className="h-8 cursor-pointer rounded-md border border-line-strong bg-white px-2 text-xs font-semibold hover:border-ink">
                            {t}
                          </button>
                        ))}
                        <span className="ml-2 text-muted">Daralt:</span>
                        {[
                          ["dar_sol", "Sol ⇥"],
                          ["dar_sag", "⇤ Sağ"],
                          ["dar_ust", "⤓ Üst"],
                          ["dar_alt", "⤒ Alt"],
                        ].map(([k, t]) => (
                          <button key={k} type="button" onClick={() => coverNudge(k)} className="h-8 cursor-pointer rounded-md border border-line-strong bg-white px-2 text-xs font-semibold hover:border-ink">
                            {t}
                          </button>
                        ))}
                        {cover.ov?.stretch[coverAi] && (
                          <button type="button" onClick={() => coverNudge("oran")} className="h-8 cursor-pointer rounded-md border border-line-strong bg-white px-2 text-xs font-semibold hover:border-ink">
                            Oranı koru
                          </button>
                        )}
                        <span className="basis-full" aria-hidden />
                        <span className="mr-1 text-muted">Yazı rengi:</span>
                        {[
                          ["yok", "Aynı"],
                          ["krem", "Krem"],
                          ["beyaz", "Beyaz"],
                          ["siyah", "Siyah"],
                        ].map(([k, t]) => (
                          <button
                            key={"t" + k}
                            type="button"
                            onClick={() => coverVariant({ text: k === "yok" ? null : k })}
                            className={"h-8 cursor-pointer rounded-md border px-2 text-xs font-semibold " + ((cover.ov?.text ?? "yok") === k ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}
                          >
                            {t}
                          </button>
                        ))}
                        <span className="ml-2 mr-1 text-muted">Kontür:</span>
                        {[
                          ["yok", "Yok"],
                          ["ince", "İnce"],
                          ["orta", "Orta"],
                          ["kalin", "Kalın"],
                        ].map(([k, t]) => (
                          <button
                            key={"o" + k}
                            type="button"
                            title="Tasarımın koyu parçalarının dışına krem kontür (sadece bu kapak)"
                            onClick={() => coverVariant({ outline: k === "yok" ? null : k })}
                            className={"h-8 cursor-pointer rounded-md border px-2 text-xs font-semibold " + ((cover.ov?.outline ?? "yok") === k ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}
                          >
                            {t}
                          </button>
                        ))}
                        <span className="ml-2 mr-1 text-muted">Baskı:</span>
                        {PRINT_MODES.map(([v, t, d]) => (
                          <button
                            key={v}
                            type="button"
                            title={d}
                            onClick={() => coverPrint(v)}
                            className={"h-8 cursor-pointer rounded-md border px-2 text-xs font-semibold " + ((cover.ov?.print ?? "dtg1") === v ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}
                          >
                            {t}
                          </button>
                        ))}
                        {(cover.ov?.print ?? "dtg1") !== "dtg1" && (
                          <button
                            type="button"
                            onClick={() => setCoverStOpen((x) => !x)}
                            title="Seçili baskı stilinin etkisini azalt / artır"
                            className={"ml-2 h-8 cursor-pointer rounded-md border px-2 text-xs font-semibold " + (coverStOpen || cover.ov?.strength != null ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}
                          >
                            Etki{cover.ov?.strength != null ? ` %${Math.round(cover.ov!.strength! * 100)}` : ""}
                          </button>
                        )}
                        {coverStOpen && (cover.ov?.print ?? "dtg1") !== "dtg1" && (
                          <span className="flex items-center gap-2 rounded-md border border-line-strong bg-white px-2 py-1">
                            <input type="range" min={10} max={150} step={5} value={Math.round((cover.ov?.strength ?? 1) * 100)} onChange={(e) => coverStrength(Number(e.target.value) / 100)} className="w-40 cursor-pointer accent-[#1f2937]" aria-label="Stil etkisi" />
                            <span className="w-10 text-right tabular-nums">%{Math.round((cover.ov?.strength ?? 1) * 100)}</span>
                            {cover.ov?.strength != null && (
                              <button type="button" onClick={() => coverStrength(null)} className="cursor-pointer text-muted hover:text-ink" title="Normal etkiye dön">
                                ↺
                              </button>
                            )}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setCoverOpOpen((x) => !x)}
                          className={"ml-2 h-8 cursor-pointer rounded-md border px-2 text-xs font-semibold " + (coverOpOpen || cover.ov?.opacity != null ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}
                        >
                          Opaklık{cover.ov?.opacity != null ? ` %${Math.round(cover.ov!.opacity! * 100)}` : ""}
                        </button>
                        {coverOpOpen && (
                          <span className="flex items-center gap-2 rounded-md border border-line-strong bg-white px-2 py-1">
                            <input type="range" min={40} max={100} step={1} value={Math.round((cover.ov?.opacity ?? 0.94) * 100)} onChange={(e) => coverOpacity(Number(e.target.value) / 100)} className="w-40 cursor-pointer accent-[#1f2937]" aria-label="Opaklık" />
                            <span className="w-9 text-right tabular-nums">%{Math.round((cover.ov?.opacity ?? 0.94) * 100)}</span>
                            {cover.ov?.opacity != null && (
                              <button type="button" onClick={() => coverOpacity(null)} className="cursor-pointer text-muted hover:text-ink" title="Şablon ayarına dön">
                                ↺
                              </button>
                            )}
                          </span>
                        )}
                        {cover.ov && (
                          <button type="button" onClick={coverReset} className="ml-auto h-8 cursor-pointer rounded-md border border-line-strong bg-white px-2 text-xs hover:border-warn">
                            ↺ Şablon ayarına dön
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={coverRendering}
                    onClick={() => {
                      setCoverBig(false);
                      askCover();
                    }}
                    className="h-10 cursor-pointer rounded-lg bg-accent text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {coverRendering ? "Çiziliyor…" : "Kapak yap…"}
                  </button>
                </div>
              </div>
            )}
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
          <section ref={titleRef} className="rounded-2xl border border-line bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,.06)]">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-base font-bold">✍️ Başlık</h2>
              <span className="flex items-center gap-3">
                <span className={"text-xs font-semibold " + (title.length > 140 ? "text-warn" : "text-muted")}>{title.length}/140</span>
                <button type="button" disabled={busy} onClick={suggestTitle} className="h-9 cursor-pointer rounded-xl bg-gradient-to-r from-[#7c5cf0] to-[#4f7cf7] px-3.5 text-sm font-semibold text-white shadow-sm hover:brightness-105 disabled:opacity-60">
                  {sugStep && !showSugTitle ? `⏳ ${sugStep}` : "✨ Başlık öner"}
                </button>
              </span>
            </div>
            <textarea value={title} onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))} rows={3} className="w-full resize-none rounded-xl border border-line-strong px-3.5 py-3 text-[15px] leading-relaxed outline-none focus:border-accent" />
            {rep.length > 0 && <p className="mt-1.5 text-xs font-semibold text-warn">Tekrar eden kelime: {rep.map((w) => `"${w}"`).join(", ")} — başlıkta birden fazla geçiyor; birini çıkar, yerine yeni bir arama kelimesi koy.</p>}
            {showSugTitle && sug && (
              <div className="mt-3 rounded-xl border border-[#d9ccfa] bg-[#f6f2fe] p-3.5">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-[#6d4ad8]">✨ Önerilen başlık · eRank&apos;te doğrulanmış kelimelerle</span>
                  <span className="text-xs font-semibold text-muted">{sug.title.length}/140 · puan {scoreListing({ title: sug.title, tags }).score}</span>
                </div>
                <p className="text-[15px] font-medium leading-relaxed">{sug.title}</p>
                {sug.notes.filter((n) => n.startsWith("UYARI")).map((n) => (
                  <p key={n} className="mt-2 rounded-lg bg-warn-bg px-3 py-2 text-[12.5px] font-semibold text-warn">⚠ {n.replace(/^UYARI:\s*/, "")}</p>
                ))}
                <div className="mt-2.5 flex gap-2">
                  <button type="button" onClick={() => { setTitle(sug.title); setShowSugTitle(false); setMsg({ ok: true, text: "Önerilen başlık yazıldı. Beğenirsen sağdan onayla; Etsy'de ancak o zaman değişir." }); }} className="h-9 cursor-pointer rounded-xl bg-[#6d4ad8] px-3.5 text-sm font-semibold text-white hover:brightness-110">
                    ✓ Kabul et
                  </button>
                  <button type="button" onClick={() => setShowSugTitle(false)} className="h-9 cursor-pointer rounded-xl border border-line-strong bg-white px-3.5 text-sm font-semibold">
                    Kapat
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Etiketler */}
          <section ref={tagsRef} className="rounded-2xl border border-line bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,.06)]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold">🏷 Etiketler <span className="text-sm font-semibold text-muted">{tags.length}/13</span></h2>
                <p className="text-xs text-muted">Her etiketin yanında eRank&apos;teki aylık aranma sayısı, parantez içinde rekabet (rakip ilan sayısı) yazar. Renk: yeşil girilir · sarı orta · kırmızı uzak dur · gri az aranıyor.</p>
              </div>
              <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || erankRunning} title={erankRunning ? "eRank araması bitince açılır" : undefined} onClick={applySuggestedTags} className="h-9 cursor-pointer rounded-xl bg-gradient-to-r from-[#7c5cf0] to-[#4f7cf7] px-3.5 text-sm font-semibold text-white shadow-sm hover:brightness-105 disabled:opacity-60">
                {sugStep && !showSugTitle ? `⏳ ${sugStep}` : erankRunning ? "⏳ eRank bitince açılır" : "✨ Önerilen etiketleri kullan"}
              </button>
              {noData > 0 && (
                <button
                  type="button"
                  disabled={busy || erankRunning}
                  onClick={searchNow}
                  className="h-9 cursor-pointer rounded-xl border border-line-strong bg-white px-3.5 text-sm font-semibold hover:border-accent hover:text-accent"
                >
                  {erank ?? <>🔎 {noData} kelimeyi eRank&apos;te şimdi ara</>}
                </button>
              )}
              </div>
            </div>
            {(erankRunning || noData > 0) && (
              <div className={"mb-3 flex items-center gap-2 rounded-xl px-3 py-2 text-[12.5px] font-semibold " + (erankRunning ? "bg-[#eef3ff] text-[#2f4fb3]" : "bg-[#fff7e6] text-[#7a5a0a]")}>
                {erankRunning ? (
                  <>
                    <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                    <span>
                      eRank&apos;te aranıyor{bridge?.st?.total ? ` · ${bridge.st.done}/${bridge.st.total}` : ""}
                      {bridge?.st?.msg ? ` · ${bridge.st.msg}` : erank ? ` · ${erank}` : ""}
                    </span>
                  </>
                ) : (
                  <span>
                    ⏸ {noData} etiketin eRank verisi yok, arama şu an çalışmıyor
                    {bridge && !bridge.ok ? " (köprü eklentisi bu tarayıcıda yanıt vermiyor)" : bridge?.st?.error ? ` (son hata: ${bridge.st.error})` : ""}. &quot;eRank&apos;te şimdi ara&quot;ya bas. Köprü hazır olunca arama kendiliğinden başlar.
                  </span>
                )}
              </div>
            )}
            {pick && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#c9b8f5] bg-[#f6f2fe] px-3 py-2 text-[13px] text-[#4b2fb0]">
                <span>
                  <b>&quot;{pick}&quot;</b> hangi etiketin yerine geçsin? Aşağıda çıkarmak istediğin etikete tıkla.
                </span>
                <button type="button" onClick={() => setPick(null)} className="h-7 cursor-pointer rounded-lg border border-[#c9b8f5] bg-white px-2.5 text-xs font-semibold hover:border-[#6d4ad8]">
                  Vazgeç
                </button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {tags.map((t) => {
                const b = d.bank[norm(t)];
                const wait = pending.includes(norm(t));
                const sg = sug?.tags.find((x) => norm(x.k) === norm(t));
                const isNew = fresh.includes(norm(t));
                const idea = d.ideas.find((x) => norm(x.keyword) === norm(t));
                const n = b?.searches ?? sg?.searches ?? idea?.searches;
                const comp = b?.competition ?? sg?.competition ?? idea?.competition ?? null;
                const fit = fitOf(n, comp);
                return (
                  <span
                    key={t}
                    role={pick ? "button" : undefined}
                    onClick={pick ? () => swapTag(t) : undefined}
                    title={pick ? `"${t}" yerine "${pick}" gelsin` : fit ? FIT_TIP[fit] : undefined}
                    className={"inline-flex items-center gap-2 rounded-xl border py-1.5 pl-3 pr-1.5 text-[13px] font-semibold transition " + (pick ? "cursor-pointer ring-2 ring-[#c9b8f5] ring-offset-1 hover:ring-[#6d4ad8] hover:line-through " : "") + (isNew ? "border-[#c9b8f5] bg-[#f1ecfd] text-[#6d4ad8]" : fit ? FIT_CHIP[fit] : n != null ? (n >= 20 ? "border-[#bfe3cf] bg-ok-bg text-ok" : "border-[#f3c7b1] bg-warn-bg text-warn") : "border-line-strong bg-white text-ink")}>
                    {isNew && <span className="rounded-md bg-[#6d4ad8] px-1.5 py-0.5 text-[10px] font-bold text-white">YENİ</span>}
                    {t}
                    <span className="text-[11px] font-medium opacity-80">{n != null ? (n >= 20 ? `${nf.format(n)}/ay` : "<20/ay") + (comp != null ? ` (rek. ${nf.format(comp)})` : "") : wait ? "sırada" : "bakılmadı"}</span>
                    <button type="button" onClick={(e) => { e.stopPropagation(); if (pick) swapTag(t); else setTags(tags.filter((x) => x !== t)); }} className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg hover:bg-black/5" title="Çıkar">✕</button>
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
              <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted">
                {tags.length >= 13 ? "Öneriler · 13 etiket dolu: öneriye tıkla, sonra yerine geçeceği etikete tıkla" : sug ? "Öneriler · bu tasarıma bakılarak seçildi, eRank'te doğrulanmış" : "Öneriler · eRank'te doğrulanmış (aylık ≥ 20 arama) · tek tek eklemek için tıkla, hepsi için \"Önerilen etiketleri kullan\""}
              </div>
              {(sug ? sug.tags.length : d.ideas.length) ? (
                <div className="flex flex-wrap gap-2">
                  {(sug ? sug.tags.map((x) => ({ keyword: x.k, searches: x.searches, competition: x.competition })) : d.ideas)
                    // kırmızı (uzak dur) ve gri (az aranıyor) öneriler gösterilmez; havuzdan silinmez
                    .filter((i) => { const f = fitOf(i.searches, i.competition); return f !== "uzak" && f !== "az"; })
                    .map((i) => {
                    const used = tags.some((t) => norm(t) === norm(i.keyword));
                    return (
                      <button
                        key={i.keyword}
                        type="button"
                        disabled={used}
                        onClick={() => (tags.length >= 13 ? setPick(pick === i.keyword ? null : i.keyword) : addTag(i.keyword))}
                        title={tags.length >= 13 ? "Seç, sonra yerine geçeceği etikete tıkla" : "Etikete ekle"}
                        className={"inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-40 " + (pick === i.keyword ? "border-[#6d4ad8] bg-[#6d4ad8] text-white" : "border-dashed border-[#c9b8f5] bg-[#f6f2fe] text-[#6d4ad8] hover:bg-[#ede5fd]")}
                      >
                        {tags.length >= 13 ? "⇄" : "＋"} {i.keyword}
                        {(() => {
                          const f = fitOf(i.searches, i.competition);
                          return f ? <span title={FIT_TIP[f]} className={"h-2 w-2 shrink-0 rounded-full " + FIT_DOT[f]} /> : null;
                        })()}
                        <span className="text-[11px] font-medium opacity-80">
                          {nf.format(i.searches)}/ay{i.competition != null ? ` (rek. ${nf.format(i.competition)})` : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
              {(() => {
                const all = sug ? sug.tags.map((x) => ({ searches: x.searches, competition: x.competition })) : d.ideas;
                const hid = all.filter((i) => { const f = fitOf(i.searches, i.competition); return f === "uzak" || f === "az"; }).length;
                return all.length && hid ? (
                  <p className="mt-2 text-[11px] text-muted">{hid === all.length ? "Önerilerin hepsi zayıf (kırmızı/gri) olduğu için gizlendi." : `${hid} zayıf öneri (kırmızı/gri) gizlendi.`} Kelimeler havuzda duruyor.</p>
                ) : null;
              })()}
              {(sug ? sug.tags.length : d.ideas.length) ? null : (
                <p className="text-[13px] text-muted">Henüz öneri yok. &quot;✨ Önerilen etiketleri kullan&quot;a bas: eRank&apos;te şimdi arar ve bu tasarıma uygun etiketleri getirir.</p>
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
                  <span>
                    {c.label}
                    {c.goal && <span className="block text-[11px] leading-snug text-muted">{c.goal}</span>}
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className={"whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold " + (c.infoOnly ? "bg-[#eef1f6] text-[#4b5563]" : c.ok ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn")}>
                      {c.ok && !c.infoOnly ? "✓ " : ""}
                      {c.info}
                    </span>
                    {!c.ok && !c.infoOnly && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          // etiket sayısı / uzun kuyruk → etiketler; başlıkla ilgili her şey → başlık önerisi
                          const toTags = /13 etiket|uzun kuyruk/.test(c.label);
                          (toTags ? tagsRef : titleRef).current?.scrollIntoView({ behavior: "smooth", block: "center" });
                          if (toTags) applySuggestedTags();
                          else suggestTitle();
                        }}
                        className="cursor-pointer whitespace-nowrap rounded-lg bg-gradient-to-r from-[#7c5cf0] to-[#4f7cf7] px-2 py-0.5 text-[11px] font-bold text-white hover:brightness-110 disabled:opacity-50"
                      >
                        ✨ Düzelt
                      </button>
                    )}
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

          {d.effects.length > 0 && (
            <div className="rounded-2xl border border-line bg-white p-4">
              <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted">Düzeltmeler işe yaradı mı? · 7. gün ilk, 14. gün kesin</div>
              {d.effects.map((e) => (
                <div key={e.at} className="border-b border-line py-2 text-[12.5px] last:border-0">
                  <div className="flex justify-between gap-2">
                    <b>{e.what}</b>
                    <span className="text-muted">{new Date(e.at).toLocaleDateString("tr-TR", { day: "numeric", month: "short" })} · {e.days}. gün</span>
                  </div>
                  {e.before && (e.after14 ?? e.after7) && (
                    <div className="mt-0.5 tabular-nums text-muted">
                      Önce 7 gün: {e.before.visits} ziyaret · Sonra {e.after14 ? "14" : "7"} gün: {(e.after14 ?? e.after7)!.visits} ziyaret, {(e.after14 ?? e.after7)!.orders} sipariş
                    </div>
                  )}
                  <div className={"mt-1 font-semibold " + (e.verdict.startsWith("✓") ? "text-ok" : e.verdict.startsWith("✕") ? "text-warn" : "text-ink")}>{e.verdict}</div>
                  <div className="mt-0.5 text-[11.5px] text-[#1e4fb8]">💡 {e.next}</div>
                </div>
              ))}
            </div>
          )}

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
