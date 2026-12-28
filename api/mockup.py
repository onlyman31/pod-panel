# -*- coding: utf-8 -*-
"""POD Panel — mockup motoru (Mockup Studio engine.py'nin birebir aynısı, sunucuda).

POST /api/mockup
  Authorization: Bearer <Supabase oturum anahtarı>
  {"design_url": "...", "template_url": "...", "cfg": {...mockup_ayarlari.json'daki kayıt...}, "quality": 90}
Cevap: image/jpeg (mockup), başlık X-Mockup-Report: json (düzeltmeler/uyarılar)
"""
import io
import numpy as np
import json
import os
import sys
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler

sys.path.insert(0, os.path.dirname(__file__))
import _mockup_engine as engine  # noqa: E402
from PIL import Image  # noqa: E402

Image.MAX_IMAGE_PIXELS = 60_000_000

SUPA_URL = (os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or "").rstrip("/")
SUPA_KEY = os.environ.get("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") or ""
SUPA_HOST = urllib.parse.urlparse(SUPA_URL).hostname or ""


def _user_ok(token: str) -> bool:
    if not token or not SUPA_URL:
        return False
    req = urllib.request.Request(SUPA_URL + "/auth/v1/user", headers={"Authorization": "Bearer " + token, "apikey": SUPA_KEY})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status == 200
    except Exception:
        return False


def _fetch(url: str) -> bytes:
    u = urllib.parse.urlparse(url)
    if u.scheme != "https" or u.hostname != SUPA_HOST or "/storage/v1/object/sign/" not in u.path:
        raise ValueError("izin verilmeyen adres")
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.read()


OUTLINE_RGB = (238, 230, 214)   # krem: saf beyaz degil, baskida yumusak durur


def _outline_layer(design: Image.Image, width_frac: float, skip=None) -> Image.Image:
    """Tasarimin KOYU parcalarinin disina ince, yumusak kenarli krem kontur katmani.
    Agir isler yarim cozunurlukte; sonuc tam boya buyutulur (kenar puruzsuz)."""
    from scipy import ndimage
    W, H = design.size
    f = max(1, int(np.ceil(max(W, H) / 2000.0)))
    sm = design.resize((max(1, W // f), max(1, H // f)), Image.LANCZOS) if f > 1 else design
    arr = np.asarray(sm).astype(np.float32) / 255.0
    a = arr[..., 3]
    lum = arr[..., 0] * 0.2126 + arr[..., 1] * 0.7152 + arr[..., 2] * 0.0722
    dark = (a > 0.45) & (lum < 0.30)
    if skip is not None:
        dark &= ~skip   # acik renge cevrilen yazilar kontur almaz
    # kumlanma/lekeler kontur almasin: cok kucuk koyu parcalar atilir
    lab, n = ndimage.label(dark)
    if n:
        sizes = ndimage.sum(dark, lab, np.arange(1, n + 1))
        keep = np.zeros(n + 1, bool)
        keep[1:] = sizes >= (max(sm.size) * 0.006) ** 2
        dark = keep[lab]
    if not dark.any():
        return Image.new("RGBA", (W, H), OUTLINE_RGB + (0,))
    # kenar yumusatma: maske hafif bulanik esiklenir (merdiven kenar olmaz)
    dark = ndimage.gaussian_filter(dark.astype(np.float32), 1.0) > 0.5
    dist = ndimage.distance_transform_edt(~dark).astype(np.float32)
    r = max(1.5, max(sm.size) * width_frac)
    oa = np.clip(r + 0.75 - dist, 0.0, 1.0)
    oa = ndimage.gaussian_filter(oa, 0.6)
    al = Image.fromarray((oa * 255).astype(np.uint8))
    if f > 1:
        al = al.resize((W, H), Image.BICUBIC)
    lay = Image.new("RGBA", (W, H), OUTLINE_RGB + (0,))
    lay.putalpha(al)
    return lay


TEXT_RGB = {"krem": (236, 226, 204), "beyaz": (246, 244, 238), "siyah": (26, 26, 28)}


def _row_fill(lab, objs, sel, lightfill):
    """Koyu yazi: secilen harflerin satir bandinda kalip secilemeyen parcalar (bir figure degen harf,
    yazinin yanindaki sus cizgisi) da yazi sayilir. Banda tamamen sigan parca butun alinir; banttan
    tasan parcanin (harf + boynuz gibi) sadece satir icindeki kismi alinir."""
    from scipy import ndimage
    H, W = lab.shape
    out = np.zeros((H, W), bool)
    ids = [i for i in range(1, len(sel)) if sel[i] and objs[i - 1] is not None]
    if len(ids) < 2:
        return out
    bx = {i: (objs[i - 1][0].start, objs[i - 1][0].stop, objs[i - 1][1].start, objs[i - 1][1].stop) for i in ids}
    # satirlar: dikeyde cogu ortusen harfler
    rows = []
    for i in sorted(ids, key=lambda k: bx[k][0]):
        y0, y1, x0, x1 = bx[i]
        for r in rows:
            ov = min(y1, r[1]) - max(y0, r[0])
            if ov >= 0.6 * min(y1 - y0, r[1] - r[0]):
                r[0], r[1] = min(r[0], y0), max(r[1], y1)
                r[2], r[3] = min(r[2], x0), max(r[3], x1)
                r[4].append(y1 - y0)
                r[5] += 1
                break
        else:
            rows.append([y0, y1, x0, x1, [y1 - y0], 1])
    for ry0, ry1, rx0, rx1, hs, cnt in rows:
        if cnt < 2:
            continue
        med = sorted(hs)[len(hs) // 2]
        tol = max(2, int(0.12 * med))
        a0, a1 = max(0, ry0 - tol), min(H, ry1 + tol)
        b0, b1 = max(0, rx0 - 2 * med), min(W, rx1 + 2 * med)
        for j in np.unique(lab[a0:a1, b0:b1]):
            if j == 0 or sel[j] or objs[j - 1] is None:
                continue
            sl = objs[j - 1]
            if sl[0].start >= a0 and sl[0].stop <= a1:
                pieces = [(lab[sl] == j, sl[0], sl[1], 0.6)]   # tamamen satirda: butun parca (sus cizgisi)
            else:
                # satirdan tasan parca (harf + boynuz cizgisi gibi): satir ici kismi alinir, ince baglanti
                # cizgileri kesilip kalin harf govdesi ayrilir; sadece satirdaki harflere bitisik olan alinir
                part0 = lab[a0:a1, b0:b1] == j
                if not part0.any():
                    continue
                k = max(1, int(round(0.05 * med)))
                # sadece 1 px'lik gravur deliklerini kapat (yan yana duran ince cizgiler kaynasmasin), sonra ince cizgileri kes
                core = ndimage.binary_opening(ndimage.binary_closing(part0, iterations=1), iterations=k)
                cl, cn = ndimage.label(core, structure=np.ones((3, 3)))
                pieces = []
                cand = []
                for q, qs in enumerate(ndimage.find_objects(cl), 1):
                    if qs is None:
                        continue
                    qy, qx = qs[0].stop - qs[0].start, qs[1].stop - qs[1].start
                    fill = float((cl[qs] == q).sum()) / max(1, qy * qx)
                    if qy >= 0.6 * med and qx <= 2.6 * med and fill >= 0.25:
                        cand.append((q, b0 + qs[1].start, b0 + qs[1].stop))
                # harf harf ilerle: kabul edilen harf satiri uzatir, yanindaki harf de bitisik sayilir (W-I-L zinciri)
                lo, hi, grew = rx0, rx1, True
                while grew and cand:
                    grew = False
                    for c in list(cand):
                        q, px0, px1 = c
                        if max(lo - px1, px0 - hi, 0) <= 0.35 * med:
                            pc = part0 & ndimage.binary_dilation(cl == q, iterations=k + 1)
                            # harfin kendi kutusundaki ince govde parcalari da (W'nin orta ucu gibi) harfe dahil
                            qs2 = ndimage.find_objects((cl == q).astype(np.int32))[0]
                            bx = np.zeros_like(part0)
                            bx[qs2[0].start:qs2[0].stop, max(0, qs2[1].start - k):qs2[1].stop + k] = True
                            # boynuz ucu gibi acik dolguya yapisik ince cizgiler harfe katilmaz
                            near_light = ndimage.binary_dilation(lightfill[a0:a1, b0:b1], iterations=2)
                            pc = pc | (part0 & bx & ~near_light)
                            pieces.append((pc, slice(a0, a1), slice(b0, b1), 0.45))
                            lo, hi = min(lo, px0), max(hi, px1)
                            cand.remove(c)
                            grew = True
            for part, ys, xs, lim in pieces:
                # figurun icindeki koyu cizgiler (boynuz, bas dokusu) acik dolguyla cevrili: yazi degil, dokunma
                cm = ndimage.binary_fill_holes(np.pad(part, 3))
                ring = ndimage.binary_dilation(cm, iterations=2) & ~cm
                lf = np.pad(lightfill[ys, xs], 3)
                rn = int(ring.sum())
                if rn and float((lf & ring).sum()) / rn < lim:
                    out[ys, xs] |= part
    return out


def _text_layer(design: Image.Image, rgb, light_mode: bool = False):
    """Koyu tisortte kaybolan KOYU YAZILAR: tek basina duran, kucuk (harf boyu), acik dolguya degmeyen
    koyu parcalar acik renge cevrilir (dokusu korunur). Figurler, gozler, cizgiler degismez.
    Doner: (tam boy renk katmani [atop ile bindirilir], yarim cozunurlukte secim maskesi)."""
    from scipy import ndimage
    W, H = design.size
    f = max(1, int(np.ceil(max(W, H) / 2000.0)))
    sm = design.resize((max(1, W // f), max(1, H // f)), Image.LANCZOS) if f > 1 else design
    arr = np.asarray(sm).astype(np.float32) / 255.0
    a = arr[..., 3]
    lum = arr[..., 0] * 0.2126 + arr[..., 1] * 0.7152 + arr[..., 2] * 0.0722
    solid = a > 0.45
    if light_mode:
        # ACIK TISORT: beyaz / cok acik (renksiz) yazilar koyulasir
        chroma = arr[..., :3].max(-1) - arr[..., :3].min(-1)
        dark = solid & (lum > 0.60) & (chroma < 0.32)
    else:
        dark = solid & (lum < 0.36)
    # yazinin kendi orta tonlu dokusu (gravur, eskitme) "acik dolgu" sayilmaz; sadece belirgin acik alanlar (goz, figur dolgusu)
    lightfill = solid & ~dark if light_mode else solid & (lum > 0.55)
    if light_mode:
        # harf kenarindaki biraz koyu (yari ton) pikseller baska bir dolgu sayilmaz; sadece belirgin koyu figurler
        lightfill = solid & (lum < 0.42)
    ys, xs = np.nonzero(solid)
    if not len(ys):
        return None, None
    ch = float(ys.max() - ys.min() + 1)
    target = dark
    # eskitilmis/gravur harfler parca parca olabilir: kucuk bosluklar kapatilip harf butun sayilir
    it = max(1, int(round(max(sm.size) * 0.002)))
    if light_mode:
        dark = ndimage.binary_closing(dark, structure=np.ones((3, 3)), iterations=it) & ndimage.binary_dilation(solid, iterations=it)
    else:
        dark = ndimage.binary_closing(dark, structure=np.ones((3, 3)), iterations=it) & solid
    lab, n = ndimage.label(dark, structure=np.ones((3, 3)))
    if not n:
        return None, None
    objs = ndimage.find_objects(lab)
    sel = np.zeros(n + 1, bool)
    minpx = (max(sm.size) * 0.002) ** 2
    for i, sl in enumerate(objs, 1):
        if sl is None:
            continue
        hgt = sl[0].stop - sl[0].start
        comp = lab[sl] == i
        area = int(comp.sum())
        if area < minpx or hgt > ch * (0.16 if light_mode else 0.26):
            continue
        if light_mode and (sl[1].stop - sl[1].start) > 2.2 * hgt:
            continue   # uzun ince parca (dalga, cizgi) harf degildir
        # cevresindeki 2 px bant: acik renkli dolguya degiyorsa (goz, kontur cizgisi) yazi degildir
        y0, y1 = max(0, sl[0].start - 3), min(lab.shape[0], sl[0].stop + 3)
        x0, x1 = max(0, sl[1].start - 3), min(lab.shape[1], sl[1].stop + 3)
        cm = ndimage.binary_fill_holes(lab[y0:y1, x0:x1] == i)   # ic bosluklar (gravur delikleri) halka sayilmaz
        ring = ndimage.binary_dilation(cm, iterations=2) & ~cm
        rn = int(ring.sum())
        if rn and float((lightfill[y0:y1, x0:x1] & ring).sum()) / rn < 0.25:
            sel[i] = True
    if light_mode and sel.any():
        # acik renkli yildiz, kivilcim, cizgi parcalari siyaha donmesin: sadece YAZI SATIRI olusturan parcalar
        # (ayni hizada, benzer boyda en az 3 parca = harfler)
        cand = [i for i in range(1, n + 1) if sel[i]]
        boxes = {i: (objs[i - 1][0].start, objs[i - 1][0].stop, objs[i - 1][1].start, objs[i - 1][1].stop) for i in cand}
        # komsu harfler zinciri: ayni hizada, benzer boyda, yakin duran parcalar birlesir; 3+ parcalik zincir = yazi
        par = {i: i for i in cand}

        def root(i):
            while par[i] != i:
                par[i] = par[par[i]]
                i = par[i]
            return i

        for ii, i in enumerate(cand):
            y0, y1, x0, x1 = boxes[i]
            h = max(1, y1 - y0)
            for j in cand[ii + 1:]:
                a0, a1, b0, b1 = boxes[j]
                hj = max(1, a1 - a0)
                ci, cj = (y0 + y1) / 2.0, (a0 + a1) / 2.0
                gap = max(b0 - x1, x0 - b1, 0)
                if abs(ci - cj) <= 0.5 * max(h, hj) and 0.35 <= hj / h <= 2.8 and gap <= 1.6 * max(h, hj):
                    par[root(i)] = root(j)
        groups = {}
        for i in cand:
            groups.setdefault(root(i), []).append(i)
        for g in groups.values():
            hs = sorted(boxes[i][1] - boxes[i][0] for i in g)
            med = max(1, hs[len(hs) // 2])
            # yazi satiri: harfler ayni boyda (yildiz/suslerin boyu farkli) ve yatayda yayilir
            keep = [i for i in g if 0.6 <= (boxes[i][1] - boxes[i][0]) / med <= 1.7]
            # harfler ayni cizgide durur: ust ya da alt kenarlari hizali (yildiz, kivrim, damla daginiktir)
            if keep:
                tops = sorted(boxes[i][0] for i in keep)
                bots = sorted(boxes[i][1] for i in keep)
                mt, mb = tops[len(tops) // 2], bots[len(bots) // 2]
                aligned = [i for i in keep if abs(boxes[i][0] - mt) <= 0.2 * med or abs(boxes[i][1] - mb) <= 0.2 * med]
                keep = aligned if len(aligned) >= 0.7 * len(keep) else []
            ok = len(keep) >= 4
            if ok:
                xs0 = min(boxes[i][2] for i in keep)
                xs1 = max(boxes[i][3] for i in keep)
                ok = (xs1 - xs0) >= 3.0 * med
            for i in g:
                if not ok or i not in keep:
                    sel[i] = False
    if not sel.any():
        return None, None
    mask = sel[lab] & (ndimage.binary_dilation(target, iterations=1) if light_mode else True)
    if not light_mode:
        mask = mask | _row_fill(lab, objs, sel, lightfill)
    # kenar yumusakligi: secime 1 px kenar payi (harf kenarindaki yari saydam pikseller de donsun)
    soft = ndimage.gaussian_filter(ndimage.binary_dilation(mask, iterations=1).astype(np.float32), 0.7)
    al = Image.fromarray(np.clip(soft * 255, 0, 255).astype(np.uint8))
    if f > 1:
        al = al.resize((W, H), Image.BICUBIC)
    # doku korunur: orijinal koyulugun hafif farki acik renkte de gorunur
    full = np.asarray(design).astype(np.float32) / 255.0
    fl = full[..., 0] * 0.2126 + full[..., 1] * 0.7152 + full[..., 2] * 0.0722
    shade = (1.0 + 0.0 * fl) if light_mode else (0.88 + 0.12 * np.clip(fl / 0.36, 0, 1))
    col = (np.array(rgb, np.float32)[None, None, :] * shade[..., None])
    col[np.asarray(al) == 0] = rgb   # bos yerler tek renk: dosya kucuk kalir
    lay = Image.fromarray(np.clip(col, 0, 255).astype(np.uint8), "RGB").convert("RGBA")
    lay.putalpha(al)
    return lay, mask


# HIZ: sicak sunucuda ayni sablon fotografi ve ayni ayarla hazirlanan kumas/kirisik haritalari bellekte tutulur.
# Ayni sablona ikinci tasarim (onay ekrani, mockup sec, toplu uretim) dosya indirmeden ve hazirlik yapmadan cizilir.
# Sonuc birebir ayni: sadece tekrar hesaplanmaz. Bellek siniri asilinca en eskisi atilir.
from collections import OrderedDict  # noqa: E402

_IMG = OrderedDict()
_CTX = OrderedDict()
_IMG_BUDGET = 150_000_000
_CTX_BUDGET = 350_000_000


def _key_path(url: str) -> str:
    return urllib.parse.urlparse(url).path


def _trim_cache(cache, budget):
    tot = sum(v[1] for v in cache.values())
    while cache and tot > budget:
        _, v = cache.popitem(last=False)
        tot -= v[1]


def _template(url: str):
    k = _key_path(url)
    hit = _IMG.get(k)
    if hit is not None:
        _IMG.move_to_end(k)
        return hit[0].copy()
    im = Image.open(io.BytesIO(_fetch(url)))
    im.load()
    _IMG[k] = (im, im.width * im.height * len(im.getbands()))
    _trim_cache(_IMG, _IMG_BUDGET)
    return im.copy()


def _prepared(url: str, mock, cfg):
    try:
        k = (_key_path(url), mock.size, mock.mode, json.dumps(cfg, sort_keys=True, default=str))
    except Exception:
        return engine.prepare_all(mock, cfg)
    hit = _CTX.get(k)
    if hit is not None:
        _CTX.move_to_end(k)
        return hit[0]
    ctxs = engine.prepare_all(mock, cfg)
    size = 0
    for c in ctxs or []:
        if isinstance(c, dict):
            size += sum(v.nbytes for v in c.values() if isinstance(v, np.ndarray))
    if size < _CTX_BUDGET:
        _CTX[k] = (ctxs, size)
        _trim_cache(_CTX, _CTX_BUDGET)
    return ctxs


class handler(BaseHTTPRequestHandler):
    def _send(self, code, body: bytes, ctype="application/json", extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _err(self, code, msg):
        self._send(code, json.dumps({"ok": False, "error": msg}).encode("utf-8"))

    def do_POST(self):
        auth = self.headers.get("Authorization", "")
        if not _user_ok(auth.replace("Bearer ", "", 1).strip()):
            return self._err(401, "Giriş yapılmamış.")
        try:
            n = int(self.headers.get("Content-Length", "0"))
            req = json.loads(self.rfile.read(min(n, 200_000)) or b"{}")
            if req.get("outline"):
                # koyu tisort konturu: sadece kontur katmani doner (krem renk + seffaflik); tasarimin kendisine dokunulmaz
                design = Image.open(io.BytesIO(_fetch(str(req.get("design_url", ""))))).convert("RGBA")
                import base64
                txt = req.get("text")
                tl, tmask = (None, None)
                if txt:
                    tl, tmask = _text_layer(design, TEXT_RGB.get(str(txt), TEXT_RGB["krem"]), str(txt) == "siyah")
                w = float(req.get("width") or 0)
                lay = _outline_layer(design, w, tmask) if w > 0 else None
                out = {"ok": True}
                for k, im in (("outline", lay), ("text", tl)):
                    if im is not None:
                        b = io.BytesIO()
                        im.save(b, "PNG", compress_level=6)
                        out[k] = base64.b64encode(b.getvalue()).decode("ascii")
                return self._send(200, json.dumps(out).encode("utf-8"))
            cfg = req.get("cfg") or {}
            design = Image.open(io.BytesIO(_fetch(str(req.get("design_url", ""))))).convert("RGBA")
            # cok renkli sablon (renk tablosu): koyu tisort alanlari tasarimin koyu surumunu kullanir
            design_dark = None
            if req.get("design_dark_url") and any((a or {}).get("dark") for a in (cfg.get("areas") or [])):
                try:
                    design_dark = Image.open(io.BytesIO(_fetch(str(req.get("design_dark_url"))))).convert("RGBA")
                except Exception:  # noqa: BLE001
                    design_dark = None
            mock = _template(str(req.get("template_url", "")))
            # HIZLI ONIZLEME: kucuk boyutta calis (kare kare ayni yerlesim, ~4-6 kat hizli)
            # kucuk sablon kopyasi verildiyse: kayitli koordinatlar bu oranla kuculur
            cs = float(req.get("cfg_scale") or 0)
            if 0 < cs < 1:
                cfg = json.loads(json.dumps(cfg))
                for a in cfg.get("areas") or []:
                    if isinstance(a.get("corners"), list):
                        a["corners"] = [[p[0] * cs, p[1] * cs] for p in a["corners"]]
                    if isinstance(a.get("place_corners"), dict):
                        a["place_corners"] = {k: [[p[0] * cs, p[1] * cs] for p in v] for k, v in a["place_corners"].items() if isinstance(v, list)}
                    if isinstance(a.get("rect"), list):
                        a["rect"] = [v * cs for v in a["rect"]]
            ms = int(req.get("max_side") or 0)
            if ms and not req.get("occluder") and max(mock.size) > ms:
                sc = ms / float(max(mock.size))
                mock = mock.resize((max(1, round(mock.width * sc)), max(1, round(mock.height * sc))), Image.LANCZOS)
                cfg = json.loads(json.dumps(cfg))
                for a in cfg.get("areas") or []:
                    if isinstance(a.get("corners"), list):
                        a["corners"] = [[p[0] * sc, p[1] * sc] for p in a["corners"]]
                    if isinstance(a.get("place_corners"), dict):
                        a["place_corners"] = {k: [[p[0] * sc, p[1] * sc] for p in v] for k, v in a["place_corners"].items() if isinstance(v, list)}
                    if isinstance(a.get("rect"), list):
                        a["rect"] = [v * sc for v in a["rect"]]
                if design.width > ms * 1.2:
                    dsc = ms * 1.2 / float(design.width)
                    design = design.resize((round(design.width * dsc), round(design.height * dsc)), Image.LANCZOS)
                if design_dark is not None and design_dark.width > ms * 1.2:
                    dsc = ms * 1.2 / float(design_dark.width)
                    design_dark = design_dark.resize((round(design_dark.width * dsc), round(design_dark.height * dsc)), Image.LANCZOS)
            if req.get("occluder"):
                # editör için: baskının ÜSTÜNDE kalan şeyler (kolye, saç, takı, tişört dışı) şeffaf PNG
                ctxs = engine.prepare_all(mock, cfg)
                W, H = mock.size
                alpha = np.zeros((H, W), np.uint8)
                fab_any = np.zeros((H, W), np.float32)
                for c in ctxs or []:
                    if not isinstance(c, dict) or "fabric" not in c:
                        continue
                    bx0, by0, bx1, by1 = c["bbox"]
                    a = np.clip((1.0 - c["fabric"]) * 255.0, 0, 255).astype(np.uint8)
                    # bolge kenarlarinda maske hatasi ince cizgi/cerceve gibi gorunmesin: kenar bandi sifirlanir
                    bw = max(4, int(min(a.shape[:2]) * 0.012))
                    a[:bw, :] = 0
                    a[-bw:, :] = 0
                    a[:, :bw] = 0
                    a[:, -bw:] = 0
                    alpha[by0:by1, bx0:bx1] = np.maximum(alpha[by0:by1, bx0:bx1], a[: by1 - by0, : bx1 - bx0])
                    fab_any[by0:by1, bx0:bx1] = np.maximum(fab_any[by0:by1, bx0:bx1], c["fabric"][: by1 - by0, : bx1 - bx0].astype(np.float32))
                # cok alanli sablon (renk tablosu): bir alanin kumasi, baska alanin "tisort disi" sayilip ortulmesin
                if len(ctxs or []) > 1:
                    alpha = np.minimum(alpha, np.clip((1.0 - fab_any) * 255.0, 0, 255).astype(np.uint8))
                out = mock.convert("RGBA")
                out.putalpha(Image.fromarray(alpha))
                s = 1400.0 / max(W, H)
                if s < 1:
                    out = out.resize((int(W * s), int(H * s)), Image.LANCZOS)
                buf = io.BytesIO()
                out.save(buf, "PNG", compress_level=6)
                return self._send(200, buf.getvalue(), "image/png")
            # Gerçek baskı renkleri: koyu tişörtte koyuyu çıkarma / kreme çevirme kuralları kapalı.
            # Baskı makinesi tasarımı kendi renkleriyle basar; mockup da öyle göstermeli.
            if req.get("true_color", True):
                for a in (cfg.get("areas") or []):
                    a["light_text"] = False
                    a["knockout"] = "off"
                ctxs = _prepared(str(req.get("template_url", "")), mock, cfg)
                img = engine.render_all(ctxs, design, design_dark)
                rep = {"fixes": [], "warnings": [], "tries": 1}
            else:
                ctxs = engine.prepare_all(mock, cfg)
                img, rep = engine.render_auto(ctxs, design)
            buf = io.BytesIO()
            q = int(req.get("quality") or 90)
            img.convert("RGB").save(buf, "JPEG", quality=max(70, min(95, q)), optimize=False, progressive=True)
            report = json.dumps({"fixes": rep.get("fixes", []), "warnings": rep.get("warnings", []), "tries": rep.get("tries", 1)}, ensure_ascii=True)
            extra = {"X-Mockup-Report": report}
            fi = next((c.get("fillinfo") for c in (ctxs or []) if isinstance(c, dict) and c.get("fillinfo")), None)
            if fi:
                extra["X-Mockup-Fill"] = json.dumps(fi)
            self._send(200, buf.getvalue(), "image/jpeg", extra)
        except ValueError as e:
            self._err(400, str(e))
        except Exception as e:  # noqa: BLE001
            self._err(500, "Mockup yapılamadı: " + type(e).__name__)

    def do_GET(self):
        self._send(200, json.dumps({"ok": True, "engine": "mockup-studio"}).encode())
