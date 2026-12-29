import { BulkProvider, TileSelect } from "./bulk";
import { DatePick, DayGroup } from "./day-group";
import { signedUrls } from "@/lib/signed-cache";
import Link from "next/link";
import { listCharts } from "@/lib/charts";
import { createClient, getAuth } from "@/lib/supabase/server";
import { DesignTile, type DesignItem } from "./design-tile";
import { FinalizeButton } from "./finalize-button";

const PRODUCT_LABEL: Record<string, string> = {
  tshirt: "Kısa kol tişört",
  longsleeve: "Uzun kol tişört",
  sweatshirt: "Sweatshirt",
  ornament: "Ağaç süsü",
  mug: "Kupa",
  poster: "Poster",
};

function isStale(status: string, createdAt: string) {
  return status === "pending" && Date.now() - new Date(createdAt).getTime() > 10 * 60_000;
}

const dayFmt = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", year: "numeric", weekday: "long" });

export async function DesignsTab({ cardId, onlySaved, refOnly = false, base = "/trendler?sekme=tasarimlar", savedHref, hideFinalize = false, byDate = false, onlyQueued = false, queueState, automation = false, source, day = null }: { queueState?: "pending" | "draft"; day?: string | null; source?: "ref" | "trend"; cardId: string | null; onlySaved: boolean; onlyQueued?: boolean; automation?: boolean; refOnly?: boolean; base?: string; savedHref?: string; hideFinalize?: boolean; byDate?: boolean }) {
  const supabase = await createClient();
  // sayaçlar ve şablon listesi ana sorguyla aynı anda (sırayla beklemek sayfayı yavaşlatıyordu)
  const sidePromise = Promise.all([
    supabase.from("designs").select("id", { count: "exact", head: true }).eq("print_status", "clean"),
    supabase.from("designs").select("id", { count: "exact", head: true }).eq("print_status", "ready"),
    supabase.from("mockup_templates").select("id, product").eq("enabled", true),
    getAuth().then(async (me) => ({ me, charts: me ? (await listCharts(supabase, me.id)).length : 0 })),
  ]);
  let qb = supabase
    .from("designs")
    .select("id, card_id, group_title, product_type, concept, quality, width, height, storage_path, status, error, saved, model, created_at, clean_path, print_path, print_status, prep_report, seo, variant, dark_of, ref_id, parent_id, queued_at, etsy, studio, auto_paused, auto, video, mock_tpls")
    .order(onlyQueued ? "queued_at" : "created_at", { ascending: false })
    .limit(240);
  if (cardId) qb = qb.eq("card_id", cardId);
  if (onlySaved) qb = qb.eq("saved", true);
  // Stüdyo: referanstan üretilen + stüdyoya aktarılan + nereden gelirse gelsin saklanan
  if (refOnly) qb = qb.or("ref_id.not.is.null,studio.eq.true,saved.eq.true");
  if (source === "ref") qb = qb.not("ref_id", "is", null);
  if (source === "trend") qb = qb.is("ref_id", null);
  if (onlyQueued) qb = qb.not("queued_at", "is", null);
  // Takvimden seçilen gün (Türkiye saatiyle)
  if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
    const from = new Date(day + "T00:00:00+03:00");
    qb = qb.gte("created_at", from.toISOString()).lt("created_at", new Date(from.getTime() + 86400_000).toISOString());
  }
  const { data } = await qb;
  // Renk sürümleri (koyu/açık tişört) ayrı kart değil: ana tasarımın kartına bağlanır (aynı ilan)
  const isColorVersion = (r: { dark_of?: unknown; variant?: unknown; parent_id?: unknown }) => !!r.dark_of || (r.variant === "light" && !!r.parent_id);
  let rows = (data ?? []).filter((r) => !isColorVersion(r));
  // Kuyruk: Etsy'ye gönderilmemişler · Taslaklar: Etsy'de taslak duranlar (Etsy'de aktife alınınca, sonraki "Etsy'den çek"te buradan düşer)
  if (onlyQueued && queueState) {
    const lid = (r: { etsy?: unknown }) => (r.etsy as { listingId?: number } | null)?.listingId ?? null;
    if (queueState === "pending") rows = rows.filter((r) => !lid(r));
    else {
      const sent = rows.filter((r) => !!lid(r));
      const lids = sent.map((r) => lid(r) as number);
      const { data: st } = lids.length ? await supabase.from("shop_listings").select("listing_id, state").in("listing_id", lids) : { data: [] };
      const live = new Set(((st ?? []) as { listing_id: number; state: string | null }[]).filter((x) => x.state && x.state !== "draft").map((x) => Number(x.listing_id)));
      rows = sent.filter((r) => !live.has(Number(lid(r))));
    }
  }
  const parentIds = rows.map((r) => r.id as string);
  // renk sürümleri, referanslar ve mockup satırları tek seferde (paralel)
  const refIds = [...new Set(rows.map((r) => r.ref_id as string | null).filter((x): x is string => !!x))];
  const ids = rows.filter((r) => r.print_status && r.print_status !== "none").map((r) => r.id);
  const [{ data: colorRows }, { data: refRows }, { data: mrows }] = await Promise.all([
    parentIds.length
      ? supabase
          .from("designs")
          .select("id, parent_id, dark_of, variant, storage_path, status")
          .or(`dark_of.in.(${parentIds.join(",")}),and(variant.eq.light,parent_id.in.(${parentIds.join(",")}))`)
          .eq("status", "ok")
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    refIds.length ? supabase.from("design_refs").select("id, storage_path, title").in("id", refIds) : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    ids.length
      ? supabase.from("design_mockups").select("design_id, template_name, storage_path, sort").in("design_id", ids).order("sort")
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
  ]);
  const colorPaths = (colorRows ?? []).map((c) => c.storage_path as string).filter(Boolean);
  const { data: colorSigned } = colorPaths.length ? await signedUrls(supabase, "designs", colorPaths).then((data) => ({ data })) : { data: [] };
  const colorView = new Map((colorSigned ?? []).map((x) => [x.path, x.signedUrl]));
  // Referans görselleri (büyütünce yan yana)
  const { data: refSigned } = (refRows ?? []).length
    ? await signedUrls(supabase, "designs", (refRows ?? []).map((x) => x.storage_path as string)).then((data) => ({ data }))
    : { data: [] };
  const refPathView = new Map((refSigned ?? []).map((x) => [x.path, x.signedUrl]));
  const refView = new Map((refRows ?? []).map((x) => [x.id as string, refPathView.get(x.storage_path as string) ?? null]));
  const refTitle = new Map((refRows ?? []).map((x) => [x.id as string, (x.title as string | null) ?? null]));
  const colorMap = new Map<string, { id: string; kind: "dark" | "light"; view: string | null }[]>();
  for (const c of colorRows ?? []) {
    const pid = (c.dark_of ?? c.parent_id) as string;
    const list = colorMap.get(pid) ?? [];
    list.push({ id: c.id as string, kind: c.dark_of ? "dark" : "light", view: colorView.get(c.storage_path as string) ?? null });
    colorMap.set(pid, list);
  }

  const paths = [
    ...rows.filter((r) => r.status === "ok" && r.storage_path).map((r) => r.storage_path as string),
    ...rows.filter((r) => r.clean_path).map((r) => r.clean_path as string),
    ...rows.filter((r) => r.print_path).map((r) => r.print_path as string),
    ...rows.map((r) => (r.prep_report as { dark?: { path?: string } | null } | null)?.dark?.path).filter((x): x is string => !!x),
  ];
  const [view, dl] = paths.length
    ? await Promise.all([
        signedUrls(supabase, "designs", paths).then((data) => ({ data })),
        signedUrls(supabase, "designs", paths, { download: true }).then((data) => ({ data })),
      ])
    : [{ data: [] }, { data: [] }];
  const mpaths = (mrows ?? []).map((m) => m.storage_path as string);
  const [mv, md] = mpaths.length
    ? await Promise.all([
        signedUrls(supabase, "mockups", mpaths).then((data) => ({ data })),
        signedUrls(supabase, "mockups", mpaths, { download: true }).then((data) => ({ data })),
      ])
    : [{ data: [] }, { data: [] }];
  const mvMap = new Map((mv.data ?? []).map((v) => [v.path, v.signedUrl]));
  const vpaths = rows.map((r) => (r.video as { path?: string } | null)?.path).filter((x): x is string => !!x);
  const { data: vs } = vpaths.length ? await signedUrls(supabase, "mockups", vpaths).then((data) => ({ data })) : { data: [] };
  const videoView = new Map((vs ?? []).map((v) => [v.path, v.signedUrl]));
  const mdMap = new Map((md.data ?? []).map((v) => [v.path, v.signedUrl]));
  const mockMap = new Map<string, DesignItem["mockups"]>();
  for (const m of mrows ?? []) {
    const list = mockMap.get(m.design_id as string) ?? [];
    list.push({ name: m.template_name as string, view: mvMap.get(m.storage_path as string) ?? null, download: mdMap.get(m.storage_path as string) ?? null });
    mockMap.set(m.design_id as string, list);
  }
  const viewMap = new Map((view.data ?? []).map((v) => [v.path, v.signedUrl]));
  const dlMap = new Map((dl.data ?? []).map((v) => [v.path, v.signedUrl]));

  const groups = new Map<string, { title: string; cardId: string | null; at: string; items: DesignItem[] }>();
  for (const r of rows) {
    const day = dayFmt.format(new Date(r.created_at));
    const key = byDate ? "gun:" + day : (r.card_id ?? "serbest:" + r.group_title);
    const g = groups.get(key) ?? { title: byDate ? day : r.group_title, cardId: byDate ? null : r.card_id, at: r.created_at, items: [] as DesignItem[] };
    const stale = isStale(r.status, r.created_at);
    g.items.push({
      id: r.id,
      status: stale ? "error" : (r.status as DesignItem["status"]),
      error: stale ? "Zaman aşımı" : r.error,
      saved: r.saved,
      queuedAt: (r.queued_at as string | null) ?? null,
      etsy: (r.etsy ?? null) as DesignItem["etsy"],
      inStudio: !!r.ref_id || !!r.studio || !!r.saved,
      showStudioBtn: !refOnly && !onlyQueued,
      automation,
      autoPaused: !!r.auto_paused,
      auto: (r.auto ?? null) as DesignItem["auto"],
      video: r.video ? { ...(r.video as { path: string; seconds: number; at: string }), view: videoView.get((r.video as { path: string }).path) ?? null } : null,
      concept: r.concept,
      product: PRODUCT_LABEL[r.product_type] ?? r.product_type,
      productType: r.product_type as string,
      hasTemplates: true,
      charts: 0,
      tplCount: 0,
      mockTpls: (r.mock_tpls as string[] | null) ?? null,
      placement: (r.prep_report as { placement?: string } | null)?.placement ?? null,
      size: r.width && r.height ? `${r.width}×${r.height}` : "",
      quality: r.quality,
      model: r.model,
      view: r.storage_path ? (viewMap.get(r.storage_path) ?? null) : null,
      download: r.storage_path ? (dlMap.get(r.storage_path) ?? null) : null,
      printStatus: (r.print_status as DesignItem["printStatus"]) ?? "none",
      cleanView: r.clean_path ? (viewMap.get(r.clean_path) ?? null) : null,
      cleanDownload: r.clean_path ? (dlMap.get(r.clean_path) ?? null) : null,
      printDownload: r.print_path ? (dlMap.get(r.print_path) ?? null) : null,
      darkDownload: (() => {
        const dp = (r.prep_report as { dark?: { path?: string } | null } | null)?.dark?.path;
        return dp ? (dlMap.get(dp) ?? null) : null;
      })(),
      report: (() => {
        const rep = { ...((r.prep_report ?? {}) as DesignItem["report"]) };
        // 6 dakikadan uzun "çalışıyor" kalan akış takılmıştır
        // eslint-disable-next-line react-hooks/purity
        if (rep.flow?.status === "running" && Date.now() - new Date(rep.flow.at).getTime() > 6 * 60_000)
          rep.flow = { ...rep.flow, status: "error", error: "Yarıda kaldı; ▶ Devam et ile sürdür." };
        return rep;
      })(),
      createdAt: r.created_at,
      mockups: mockMap.get(r.id) ?? [],
      colorVersions: colorMap.get(r.id as string) ?? [],
      refView: r.ref_id ? (refView.get(r.ref_id as string) ?? null) : null,
      refTitle: byDate && r.ref_id ? (refTitle.get(r.ref_id as string) ?? null) : null,
      seo: (r.seo ?? null) as DesignItem["seo"],
      variant: (r.variant as string | null) ?? null,
      darkOf: (r.dark_of as string | null) ?? null,
      hasDark: (colorMap.get(r.id as string) ?? []).some((c) => c.kind === "dark"),
    });
    groups.set(key, g);
  }

  const [{ count: waitingCount }, { count: readyCount }, { data: tplProducts }, { charts: chartCount }] = await sidePromise;
  const enabledIds = new Set((tplProducts ?? []).map((t) => t.id as string));
  const withTpl = new Set((tplProducts ?? []).map((t) => t.product as string));
  const tplCount = new Map<string, number>();
  for (const t of tplProducts ?? []) tplCount.set(t.product as string, (tplCount.get(t.product as string) ?? 0) + 1);
  for (const g of groups.values())
    for (const it of g.items) {
      it.charts = chartCount;
      it.tplCount = it.mockTpls ? it.mockTpls.filter((x) => enabledIds.has(x)).length : tplCount.get(it.productType) || tplCount.get("tshirt") || 0;
    }
  for (const g of groups.values()) for (const it of g.items) it.hasTemplates = withTpl.has(it.productType) || (withTpl.has("tshirt") && ["longsleeve", "sweatshirt"].includes(it.productType));

  const pill = (on: boolean) => "rounded-full border px-3 py-1 text-sm font-semibold " + (on ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink");
  const timeFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

  return (
    <div className="flex flex-col gap-4">
      {!hideFinalize && (waitingCount ?? 0) + (readyCount ?? 0) > 0 && <FinalizeButton waiting={waitingCount ?? 0} ready={readyCount ?? 0} />}
      {!onlyQueued && <div className="flex flex-wrap items-center gap-2 text-sm">
        {refOnly ? (
          <>
            {(
              [
                ["Tümü", "", ""],
                ["♥ Saklananlar", "1", ""],
                ["Referanstan", "", "ref"],
                ["Trendden", "", "trend"],
              ] as const
            ).map(([label, sv, src]) => (
              <Link
                key={label}
                href={base + (sv ? "&saklanan=1" : "") + (src ? `&kaynak=${src}` : "")}
                className={pill((sv === "1") === onlySaved && (src || undefined) === source)}
              >
                {label}
              </Link>
            ))}
            <DatePick base={base + (onlySaved ? "&saklanan=1" : "") + (source ? `&kaynak=${source}` : "")} day={day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null} />
          </>
        ) : (
          <>
            <Link href={base} className={pill(!onlySaved && !cardId)}>
              Tümü
            </Link>
            <Link href={savedHref ?? base + (base.includes("?") ? "&" : "?") + "saklanan=1"} className={pill(onlySaved)}>
              ♥ Saklananlar
            </Link>
          </>
        )}
        {cardId && <span className="text-muted">· tek trendin tasarımları gösteriliyor</span>}
        <span className="text-muted">
          · Beğendiğine ♡ Sakla de: temizlik, mockup ve SEO kendiliğinden yapılır.
        </span>
      </div>}

      {groups.size === 0 ? (
        <div className="rounded-xl border border-line bg-white p-8 text-center text-muted">
          {onlyQueued ? (
            queueState === "draft" ? <>Etsy&apos;de taslak bekleyen tasarım yok.</> : <>Kuyruk boş. Hazır bir tasarımın kartında <strong className="text-ink">📥 Kuyruğa ekle</strong>&apos;ye bas.</>
          ) : (
            <>Henüz tasarım yok. Trendler sekmesinde bir kartta <strong className="text-ink">Tasarım üret</strong>&apos;e bas.</>
          )}
        </div>
      ) : (
        <BulkProvider allIds={[...groups.values()].flatMap((g) => g.items.map((d) => d.id as string))}>
        {[...groups.values()].map((g) => (
          <section key={(g.cardId ?? "") + g.title} className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4">
            <DayGroup
              header={<h3 className="font-display text-base font-bold">{g.title}</h3>}
              count={`${g.items.length} tasarım${byDate ? "" : ` · ${timeFmt.format(new Date(g.at))}`}`}
              tiles={g.items.map((d) => ({
                key: d.id as string,
                place: (d.placement as string | null) ?? null,
                node: (
                  <TileSelect id={d.id as string}>
                    <DesignTile d={d} />
                  </TileSelect>
                ),
              }))}
            />
          </section>
        ))}
        </BulkProvider>
      )}
    </div>
  );
}
