# -*- coding: utf-8 -*-
"""Mockup Studio - gercekci mockup motoru.

Desteklenen urun tipleri:
  tisort   : tisort / sweatshirt (knock-out, kumas kivrimi displacement, golge, doku)
  kupa     : kupa (silindir bukme, parlama/golge)
  poster   : poster / cerceve (4 kose perspektif, cam yansimasi korunur)
  ornament : seramik / cam ornament (sekil otomatik algilanir: kalp, yuvarlak, yildiz,
             zil...; tasarim bozulmadan sekle en dengeli sekilde sigdirilir)
"""
import math
import numpy as np
from PIL import Image
from scipy import ndimage

PRODUCT_TYPES = ["tisort", "kupa", "poster", "ornament", "mum"]

DEFAULTS = {
    "type": "tisort",
    "rect": None,          # [x0, y0, x1, y1] mockup pikselleri
    "quad": None,          # poster icin [[x,y] x4] sol-ust, sag-ust, sag-alt, sol-alt
    "wrinkle": 1.0,        # kivrim / kirisiklik siddeti (0-3)
    "curvature": 0.6,      # kupa / ornament kavisi (0-1)
    "opacity": 0.94,
    "knockout": "auto",    # auto / on / off
    "align": "top",        # top / center
    "light_text": True,
    "occlusion": True,     # kolye/sac/el gibi one gecen nesneleri koru
    "body_curve": 0.35,    # govde kavisi (0-1)
    "angle": 0.0,          # baski acisi (derece, + = saat yonu); yakaya gore
    "folded": False,       # katlanmis/yarim tisort: genislige gore olcekle, tasani kes
    "collar": None,        # [[x,y],[x,y]] yakanin sol/sag koseleri (arayuz icin)
    # mum etiketi sabit yazilari (programin genel ayarindan gelir)
    "top_on": True, "top_text": "",
    "bottom_on": True, "bottom_text": "",
    "text_scale": 1.0,
    # ornament
    "shape": "auto",       # auto (sekli algila) / elips / kutu
    "margin": 0.07,        # ornament kenarindan ic bosluk (olcunun orani)
    "glass": "auto",       # auto / on / off (cam ornament)
    # v2 (2026-11): gercekci DTG + standart yerlesim
    "look": "v2",          # v2 = isik/doku/emilim ; v1 = eski gorunum
    "place": "auto",       # auto = standart yerlesim (kesilmez) ; manual = eski davranis
    "print_scale": 1.0,    # baski genisligi = cizilen kutu genisligi x bu deger
}


def _lum(a):
    return a[..., 0] * 0.299 + a[..., 1] * 0.587 + a[..., 2] * 0.114


def _smooth(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3.0 - 2.0 * x)


def _persp_coeffs(dst, src):
    """PIL PERSPECTIVE katsayilari: cikti (dst) noktasi -> girdi (src) noktasi."""
    A, B = [], []
    for (x, y), (u, v) in zip(dst, src):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.append(u)
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y]); B.append(v)
    return np.linalg.solve(np.array(A, float), np.array(B, float)).tolist()


PRINT_RATIO = 16.0 / 12.0   # standart DTG baski alani 12x16 inc (yukseklik/genislik)
VIS_MIN = 0.90              # tasarimin en az %90'i gorunmeli
LOW_MAX = 0.45              # tasarimin en fazla %45'i kumasla ayni tonda olabilir
KO_MAX = 0.40               # koyu tisortte tasarimin en fazla %40'i kaybolabilir
LOW_DIST = 40.0             # bu renk farkinin alti 'kumasla ayni ton' sayilir
TOP_GAP = 0.0               # yakadan bosluk (kutu genisliginin orani) - normal
TOP_GAP_FOLDED = 0.03       # katlanmis tisortte yakadan bosluk
BLEED_FOLDED = 0.0          # bestseller kurali: katlanmista tasarimin alti ASLA kesilmez
FOLD_FRAC = 0.84            # bestseller olcumu: katlanmista baski = tisort genisliginin ~%84'u
FOLDED_SCALE = 1.0          # katlanmista genislik carpani
SALES = True                # satis modu: yazilar net/canli kalir (mobil kucuk resimde okunur)
MAX_FRAC = 0.75             # baski genisligi tisort gogus genisliginin en fazla %75'i olabilir


def rotate_points(pts, angle_deg, pivot):
    """Noktalari pivot etrafinda dondurur (goruntu koordinati, + = saat yonu)."""
    a = math.radians(angle_deg)
    ca, sa = math.cos(a), math.sin(a)
    p = np.asarray(pts, float) - pivot
    return np.stack([p[:, 0] * ca - p[:, 1] * sa, p[:, 0] * sa + p[:, 1] * ca], 1) + pivot


# (u0, u1, v0, v1) cercevenin icinde, cerceve genisligi/yuksekligi oraninda
# minimalist: gogus ortasi, yakadan biraz asagi; cep: giyenin sol gogsu (fotografta sag ust)
PLACEMENTS = {
    "orta": (0.225, 0.775, 0.05, 0.60),
    "cep": (0.735, 0.925, 0.05, 0.24),
}


def _sub_quad(q, u0, u1, v0, v1):
    tl, tr, br, bl = [np.asarray(p, float) for p in q]

    def at(u, v):
        top = tl + (tr - tl) * u
        bot = bl + (br - bl) * u
        return top + (bot - top) * v

    return np.array([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)])


def full_cfg(cfg):
    c = dict(DEFAULTS)
    c.update({k: v for k, v in (cfg or {}).items() if v is not None})
    return c


def is_configured(cfg):
    if not cfg:
        return False
    c = full_cfg(cfg)
    if c["type"] == "poster":
        return bool(c.get("quad")) and len(c["quad"]) == 4
    if c.get("fill") and c.get("corners") and len(c["corners"]) == 4:
        return True
    return bool(c.get("rect"))


def _fit(dw, dh, rw, rh, mode="contain"):
    s = min(rw / dw, rh / dh) if mode == "contain" else max(rw / dw, rh / dh)
    return max(1, round(dw * s)), max(1, round(dh * s))


def prepare(mockup, cfg):
    """Mockup basina bir kez hesaplanan haritalar (tum tasarimlar icin ortak)."""
    c = full_cfg(cfg)
    m = np.asarray(mockup.convert("RGB")).astype(np.float32)
    H, W = m.shape[:2]
    if c["type"] == "poster":
        quad = np.array(c["quad"], float)
    elif c["type"] == "tisort" and c.get("fill") and c.get("corners") and len(c["corners"]) == 4:
        # TAM DOLDUR: 4 serbest kose (sol-ust, sag-ust, sag-alt, sol-alt); aci koselerden gelir
        quad = np.array(c["corners"], float)
        # HAZIR YERLESIMLER: cerceve = buyuk baski alani; minimalist ve cep ondan otomatik turetilir
        pk = str(c.get("placement") or "buyuk")
        own = (c.get("place_corners") or {}).get(pk) if isinstance(c.get("place_corners"), dict) else None
        pl = PLACEMENTS.get(pk)
        # Genislet ile tek yone uzatilan alan: tasarim alana esnetilerek yerlesir
        if pk != "buyuk":
            c["stretch"] = bool((c.get("place_stretch") or {}).get(pk)) if isinstance(c.get("place_stretch"), dict) else False
        if own and len(own) == 4:
            # Sablon onayinda bu yerlesim icin ayri cizilmis alan
            quad = np.array(own, float)
            c["corners"] = quad.tolist()
        elif pl:
            quad = _sub_quad(quad, *pl)
            c["corners"] = quad.tolist()
        c["rect"] = [float(quad[:, 0].min()), float(quad[:, 1].min()), float(quad[:, 0].max()), float(quad[:, 1].max())]
        c["angle"] = 0.0
        c["body_curve"] = 0.0
        c["folded"] = False
        x0, y0, x1, y1 = c["rect"]
    else:
        x0, y0, x1, y1 = c["rect"]
        x0, x1 = sorted((x0, x1)); y0, y1 = sorted((y0, y1))
        c["rect"] = [x0, y0, x1, y1]
        quad = np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], float)
    margin = 80
    if c["type"] == "tisort":
        # dondurulmus (ve katlanmis modda asagi uzayan) baski alaninin kapsami
        ext = quad.copy()
        if c.get("fill") and c.get("corners"):
            # tasarim cerceveden uzunsa asagi uzar: kapsami ayni egimle asagi genislet
            ext[2] = ext[1] + (ext[2] - ext[1]) * 2.2
            ext[3] = ext[0] + (ext[3] - ext[0]) * 2.2
        elif c.get("folded"):
            ext[2:, 1] = ext[2:, 1] + 3 * H
        elif c.get("align", "top") == "top":
            ext[2:, 1] = max(y1, y0 + (x1 - x0) * PRINT_RATIO)
        ext = rotate_points(ext, c.get("angle", 0.0), ((x0 + x1) / 2, y0))
        bx0 = int(max(0, math.floor(ext[:, 0].min()) - margin))
        by0 = int(max(0, math.floor(ext[:, 1].min()) - margin))
        bx1 = int(min(W, math.ceil(ext[:, 0].max()) + margin))
        by1 = int(min(H, math.ceil(ext[:, 1].max()) + margin))
    else:
        bx0 = int(max(0, math.floor(quad[:, 0].min()) - margin))
        by0 = int(max(0, math.floor(quad[:, 1].min()) - margin))
        bx1 = int(min(W, math.ceil(quad[:, 0].max()) + margin))
        by1 = int(min(H, math.ceil(quad[:, 1].max()) + margin))
    reg = m[by0:by1, bx0:bx1]
    gray = _lum(reg)
    rh, rw = gray.shape
    ctx = {"cfg": c, "m": m, "bbox": (bx0, by0, bx1, by1), "quad": quad - [bx0, by0]}

    if c["type"] == "tisort":
        w = float(c["wrinkle"])
        q = np.clip(ctx["quad"], 0, [rw - 1, rh - 1]).astype(int)
        inner = gray[q[0, 1]:max(q[2, 1], q[0, 1] + 2), q[0, 0]:max(q[2, 0], q[0, 0] + 2)]
        fabL = float(np.median(inner)) if inner.size else float(np.median(gray))
        ctx["fabL"] = fabL
        ko = c["knockout"]
        ctx["dark"] = fabL < 85          # gercekten koyu: siyah, pepper, lacivert
        ctx["light"] = fabL > 170        # beyaz, krem, ivory
        ctx["knock"] = (ko == "on") or (ko == "auto" and ctx["dark"])

        # 0) One gecen nesneler (kolye, sac, el...) maskesi - once bu hesaplanir
        if c.get("occlusion", True):
            fabric = _fabric_mask(reg, gray, q, fabL, ctx["light"])
            fabric = _clean_occluders(fabric)
        else:
            fabric = np.ones_like(gray)
        # tisortun silueti: baski tisortun disina (zemin, kol, sapka...) tasmaz
        q0 = ctx["quad"]
        seed = ((q0[0, 0] + q0[2, 0]) / 2.0, q0[0, 1] + (q0[2, 1] - q0[0, 1]) * 0.15)
        seed = rotate_points([seed], c.get("angle", 0.0), ((q0[0, 0] + q0[2, 0]) / 2.0, q0[0, 1]))[0]
        def bgf():
            try:
                full = _background_mask(m)
                return full[by0:by1, bx0:bx1] if full is not None else None
            except Exception:
                return None
        sil = _shirt_silhouette(reg, gray, q, fabL, seed, bgf)
        ctx["avail_h"] = _avail_height(sil, q, H - by0)
        ctx["shirt_w"] = _shirt_width(sil, q)
        fabric = fabric * sil
        ctx["fabric"] = fabric
        core = reg[q[0, 1]:max(q[2, 1], q[0, 1] + 2), q[0, 0]:max(q[2, 0], q[0, 0] + 2)]
        ctx["fabc"] = np.median(core.reshape(-1, 3), axis=0) if core.size else np.array([fabL] * 3)
        # CERCEVE MODU: tasarim tisortun disina (zemin, sapka, yaprak) asla basilmaz -> kumas RENGIYLE
        # ikinci bir tisort maskesi; tasan kisim burada kesilir
        if c.get("fill") and c.get("corners"):
            cm = _color_shirt_mask(reg, ctx["fabc"], seed)
            if cm is not None:
                ctx["fabric"] = ctx["fabric"] * cm
                ctx["shirtmask"] = cm
        # silüet bazen benzer tondaki zemine (yaprak, hasir) tasar: alt siniri kumasin RENGIYLE de olc
        ah2 = _avail_by_color(reg, q, ctx["fabc"])
        if ah2 and ctx.get("avail_h"):
            ctx["avail_h"] = int(min(ctx["avail_h"], ah2))
        # Haritalar sadece KUMASTAN uretilir: kolye/sac bolgesi cevresindeki
        # kumasla doldurulur, boylece takinin kenarlari baskiyi carpitmaz.
        mm = np.clip(fabric, 0, 1)
        edge_px = max(4, int(W / 250))
        mm = ndimage.binary_erosion(mm > 0.5, iterations=edge_px).astype(np.float32)
        num = ndimage.gaussian_filter(gray * mm, 8)
        den = ndimage.gaussian_filter(mm, 8)
        filled = np.where(den > 1e-3, num / np.maximum(den, 1e-3), fabL)
        gray_f = gray * mm + filled * (1 - mm)

        # 1) Displacement haritasi (PS: gri kopya + levels + blur -> Displace)
        gb = ndimage.gaussian_filter(gray_f, 3.0 if w > 1.5 else 4.0)
        loc = ndimage.gaussian_filter(gray_f, 60)
        dev = gb - loc
        gy, gx = np.gradient(ndimage.gaussian_filter(gray_f, 6))
        amt = 0.12 * w
        dx = np.clip(-dev * amt - gx * 1.0 * w, -30, 30)
        dy = np.clip(-dev * amt - gy * 1.0 * w, -30, 30)
        dx = ndimage.gaussian_filter(dx, 2)
        dy = ndimage.gaussian_filter(dy, 2)
        yy, xx = np.mgrid[0:rh, 0:rw].astype(np.float32)
        # tisort kenarina yakin bolgede kivrim bukmesi sifira iner (tasarim kenardan disari kaymasin)
        inner_d = ndimage.distance_transform_edt(sil > 0.5)
        fade = np.clip(inner_d / float(edge_px * 4), 0, 1).astype(np.float32)
        dx, dy = dx * fade, dy * fade
        X, Y = xx + dx, yy + dy
        # 2) Aci: baski yakanin ortasindan (ust-orta nokta) tisortle birlikte doner
        qq = ctx["quad"]
        cxr, py = (qq[0, 0] + qq[2, 0]) / 2.0, qq[0, 1]
        ang = math.radians(float(c.get("angle", 0.0)))
        if abs(ang) > 1e-4:
            ca, sa = math.cos(ang), math.sin(ang)
            X, Y = cxr + ca * (X - cxr) + sa * (Y - py), py - sa * (X - cxr) + ca * (Y - py)
        # 3) Govde kavisi: baski kenarlara dogru vucudun yuvarlakligiyla daralir
        bc = 0.0 if c.get("folded") else float(c.get("body_curve", 0.35))
        if bc > 0.01:
            half = (qq[2, 0] - qq[0, 0]) / 2.0 * 1.25
            th = bc * math.pi / 2 * 0.9
            u = np.clip((X - cxr) / half, -1, 1)
            X = cxr + np.arcsin(u * math.sin(th)) / th * half
        ctx["sx"], ctx["sy"] = X.astype(np.float32), Y.astype(np.float32)
        ctx["ink_sigma"] = max(0.8, W / 2600.0 * 1.1)

        # 3) Golge: kivrim golgesi + genel isik (ust aydinlik / alt golge vb.)
        expo = 0.9 + 0.3 * w
        mid = ndimage.gaussian_filter(gray_f, 18)
        # ince lekeler (pigment boya dalgalanmasi) murekkebin altinda zayif gorunur,
        # buyuk kivrimlar tam gorunur
        fold = (np.clip(gb / np.maximum(mid, 1.0), 0.6, 1.4) ** 0.45) * \
               (np.clip(mid / np.maximum(loc, 1.0), 0.45, 1.5) ** expo)
        light = np.clip(loc / max(fabL, 1.0), 0.55, 1.4) ** 0.8
        ctx["shade"] = fold * light
        ctx["grain"] = gray_f - ndimage.gaussian_filter(gray_f, 1.5)

        # 4) Blend If (alttaki katman): en koyu kumas noktalarinda murekkep hafif incelir
        ctx["blendif"] = 0.92 + 0.08 * _smooth((ndimage.gaussian_filter(gray_f, 2.0) - 0.3 * fabL) / (0.6 * fabL + 1))

        # 5) v2 ISIK HARITASI: mockup fotografinin kendi isigi/golgesi/dokusu.
        #    Baski bununla carpilir (PS: Multiply + Linear Light doku), boylece
        #    kivrimdaki golge, parlak taraf ve kumas dokusu aynen baskinin ustune gecer.
        sc = max(1.0, W / 2500.0)
        lum_s = ndimage.gaussian_filter(gray_f, 0.6 * sc)
        big = ndimage.gaussian_filter(gray_f, 40 * sc)
        ctx["lmap"] = np.clip(lum_s / max(fabL, 1.0), 0.25, 1.8).astype(np.float32)      # tam isik (doku+kivrim+genel)
        ctx["tex"] = np.clip(lum_s / np.maximum(ndimage.gaussian_filter(gray_f, 6 * sc), 1.0), 0.6, 1.5).astype(np.float32)  # ince doku
        ctx["broad"] = np.clip(big / max(fabL, 1.0), 0.4, 1.6).astype(np.float32)
    elif c["type"] == "ornament" and c.get("shape", "auto") != "elips_eski":
        q = ctx["quad"]
        om, glass = ornament_mask(reg, gray, q, c)
        ctx["omask"] = om
        ctx["glass"] = glass
        gl = ndimage.gaussian_filter(gray, 1.5)
        inside = om > 0.5
        ref = float(np.percentile(gl[inside], 90)) if inside.any() else 230.0
        ref = max(ref, 60.0)
        ctx["ratio"] = np.clip(gl / ref, 0.35, 1.08)
        hi = gl - ndimage.gaussian_filter(gl, 14)
        ctx["spec"] = np.clip(hi, 0, None) * (gl > ref * 0.85)
        # yerlesim (tasarimdan bagimsiz kisim): ic bosluklu maske, kucuk cozunurlukte
        ctx["ofit"] = _fit_prep(om, float(c.get("margin", 0.07)))
    else:
        gl = ndimage.gaussian_filter(gray, 1.5)
        mask = np.zeros_like(gray, bool)
        q = ctx["quad"]
        xs0, ys0 = int(max(0, q[:, 0].min())), int(max(0, q[:, 1].min()))
        xs1, ys1 = int(q[:, 0].max()), int(q[:, 1].max())
        mask[ys0:ys1, xs0:xs1] = True
        ref = float(np.percentile(gl[mask], 92)) if mask.any() else 230.0
        ref = max(ref, 60.0)
        ctx["ratio"] = np.clip(gl / ref, 0.25, 1.12)
        hi = gl - ndimage.gaussian_filter(gl, 18)
        ctx["spec"] = np.clip(hi, 0, None) * (gl > ref * 0.88)
    ctx["keep"] = _hide_keep(c.get("hide"), ctx["bbox"], gray.shape)
    # gizlenen alan (ornegin tisortun alt kenari) baski icin kullanilabilir yuksekligi sinirlar:
    # tasarim gizli bolgeye girip kesilmesin, kutu yukari sigdirilsin
    try:
        if c["type"] == "tisort" and ctx["keep"] is not None and ctx.get("avail_h"):
            q = np.clip(ctx["quad"], 0, [rw - 1, rh - 1]).astype(int)
            x0, y0, x1 = q[0, 0], q[0, 1], q[2, 0]
            runs = []
            for x in range(x0 + (x1 - x0) // 5, x1 - (x1 - x0) // 5, 6):
                col = ctx["keep"][y0:, x] > 0.5
                off = np.nonzero(~col)[0]
                runs.append(int(off[0]) if len(off) else len(col))
            if runs:
                ctx["avail_h"] = int(min(ctx["avail_h"], np.percentile(runs, 20)))
    except Exception:
        pass
    return ctx


def _clean_occluders(fabric):
    """Kolye/takı/saç: üstte kalan nesneler TAM ve keskin kalsın.
    - kumaştaki küçük koyu benekler nesne sayılmaz (baskıda delik açmasın)
    - nesnenin içindeki boşluklar doldurulur (kolye ucunun parlak/kumaş tonlu yeri)
    - nesne kenarı 2-3 px genişletilir (kolye ucunun alt kenarı tasarımın altında kalmasın)"""
    try:
        occ = fabric < 0.5
        if not occ.any():
            return fabric
        lab, n = ndimage.label(occ)
        if n:
            sizes = ndimage.sum(occ, lab, range(1, n + 1))
            minA = max(80, int(occ.size * 0.00003))
            keep = np.zeros(n + 1, bool)
            keep[1:] = sizes >= minA
            occ = keep[lab]
        occ = ndimage.binary_fill_holes(occ)
        r = max(1, int(round(min(occ.shape) * 0.0008)))
        occ = ndimage.binary_dilation(occ, iterations=r)
        soft = ndimage.gaussian_filter(occ.astype(np.float32), 1.0)
        return np.clip(1.0 - soft, 0.0, 1.0).astype(np.float32)
    except Exception:
        return fabric


def _fabric_mask(reg, gray, q, fabL, light=False):
    """1 = kumas (baski buraya gelir), 0 = kumasin onundeki nesne
    (kolye, kolye ucu, sac, el/ten). PS'te elle yapilan maskenin otomatigi.
    Kumasin kendi kivrim ve golgeleri ASLA nesne sayilmaz."""
    x0, y0, x1, y1 = q[0, 0], q[0, 1], q[2, 0], q[2, 1]
    cw, chh = x1 - x0, y1 - y0
    core = reg[int(y0 + chh * 0.2):int(y1 - chh * 0.2), int(x0 + cw * 0.2):int(x1 - cw * 0.2)]
    if core.size == 0:
        core = reg
    c0 = np.median(core.reshape(-1, 3), axis=0)
    # renk tonu: ten, altin, renkli sac kumastan farkli tondadir.
    s = reg.sum(axis=2, keepdims=True) + 3.0
    chroma = reg / s
    ch0 = c0 / (c0.sum() + 3.0)
    dch = np.sqrt(((chroma - ch0) ** 2).sum(axis=2))
    hue_off = _smooth((dch - 0.05) / 0.04)
    if light:
        # acik tisort: ten ve sac kumastan koyu ama belirgin farkli tonda
        obj = _smooth((dch - 0.07) / 0.04)
    else:
        # koyu/orta tisort: kivrim golgeleri de ton degistirir ama hep kumastan KOYUDUR.
        # Ten ve takilar ise kumastan aydinliktir -> sadece aydinlik + farkli ton = nesne
        gate = _smooth((gray - fabL * 1.15) / (fabL * 0.25 + 5))
        obj = hue_off * gate
    # parlak nesneler: gumus zincir, kolye ucu, tasli takilar
    rel = gray - ndimage.gaussian_filter(gray, 10)
    bright = np.maximum(_smooth((gray - max(fabL * 1.7, fabL + 60)) / 25.0),
                        _smooth((rel - max(30.0, 0.4 * fabL)) / 15.0))
    obj = np.maximum(obj, bright)
    # acik tisortte koyu nesneler (sac telleri)
    if light:
        obj = np.maximum(obj, _smooth((fabL * 0.45 - gray) / 20.0))
    nonfab = obj > 0.5
    lab, n = ndimage.label(nonfab)
    if n:
        sizes = ndimage.sum(nonfab, lab, index=np.arange(1, n + 1))
        keep = np.zeros(n + 1, bool); keep[1:] = sizes >= 10
        nonfab = keep[lab]
    nonfab = ndimage.binary_dilation(nonfab, iterations=1)
    return ndimage.gaussian_filter((~nonfab).astype(np.float32), 0.7)


def _shirt_silhouette(reg, gray, q, fabL, seed, bg_full=None):
    """Tisortun kendisini (kumas rengine benzeyen, tohum noktasina bagli bolge)
    bulur. Zemin, kollar, sapka, yapraklar vb. disarida kalir. Bulunamazsa 1 dondurur."""
    h, w = gray.shape
    core = reg[q[0, 1]:max(q[2, 1], q[0, 1] + 2), q[0, 0]:max(q[2, 0], q[0, 0] + 2)]
    c0 = np.median(core.reshape(-1, 3), axis=0) if core.size else reg.reshape(-1, 3).mean(0)
    sm = ndimage.gaussian_filter(reg, (2, 2, 0))
    chroma = sm / (sm.sum(axis=2, keepdims=True) + 3.0)
    ch0 = c0 / (c0.sum() + 3.0)
    dch = np.sqrt(((chroma - ch0) ** 2).sum(axis=2))
    g = ndimage.gaussian_filter(gray, 2)
    # golgede ton kayar -> koyu bolgelerde tolerans daha genis
    sat0 = float((c0.max() - c0.min()) / max(c0.max(), 1.0))
    # doygun kumaslarda (crimson, yam...) golgede ton daha cok kayar -> tolerans buyur
    tol = (0.06 + 0.06 * _smooth((fabL - g) / (fabL * 0.6 + 1))) * (1.0 + 1.5 * sat0)
    sim = (dch < tol) & (g > fabL * 0.12) & (g < max(fabL * 1.6, fabL + 70))
    sim = ndimage.binary_opening(sim, iterations=1)
    sim = ndimage.binary_closing(sim, iterations=3)   # ince dikis/kivrim cizgileri bolmesin
    lab, n = ndimage.label(sim)
    if n == 0:
        return np.ones_like(gray)
    # baski alaniyla belirgin ortusen tum parcalar tisorte aittir (+ tohum noktasi)
    sx, sy = int(np.clip(seed[0], 0, w - 1)), int(np.clip(seed[1], 0, h - 1))
    region = np.zeros_like(sim)
    region[q[0, 1]:max(q[2, 1], q[0, 1] + 2), q[0, 0]:max(q[2, 0], q[0, 0] + 2)] = True
    area = max(1, region.sum())
    counts = np.bincount(lab[region].ravel(), minlength=n + 1)
    keep = counts >= area * 0.05
    keep[0] = False
    if lab[sy, sx] > 0:
        keep[lab[sy, sx]] = True
    if not keep.any():
        return np.ones_like(gray)
    shirt = keep[lab]
    shirt = ndimage.binary_closing(shirt, iterations=4)
    shirt = ndimage.binary_fill_holes(shirt)
    # Renk yontemi baski kutusunun icinde belirgin alan atiyorsa (golgeli/doygun kumas:
    # crimson, yam...) sadece ZEMIN oldugu kesin yerleri at: kenarlara bagli, zemin renginde alan.
    inbox = region
    lost = (inbox & ~shirt).sum() / float(max(1, inbox.sum()))
    if lost > 0.04:
        bg = bg_full() if callable(bg_full) else bg_full
        if bg is not None:
            # tisort fotografin kenarina degiyorsa kumas rengi de "zemin" sanilabilir: ayikla
            bg = bg & ~(dch < max(0.12, tol.mean() * 1.6) if hasattr(tol, "mean") else dch < 0.12)
            alt = ~bg
            alt = ndimage.binary_fill_holes(alt)
            shirt = shirt | (alt & ndimage.binary_dilation(inbox, iterations=int(max(h, w) * 0.15)))
            shirt = ndimage.binary_fill_holes(shirt)
    rect_area = max(1, (q[2, 0] - q[0, 0]) * (q[2, 1] - q[0, 1]))
    if shirt.sum() < rect_area * 0.25:
        return np.ones_like(gray)
    shirt = ndimage.binary_dilation(shirt, iterations=1)
    return ndimage.gaussian_filter(shirt.astype(np.float32), 1.2)


def _avail_height(sil, q, img_rest):
    """Baski kutusunun ustunden asagi, tisortun (silüet) kesintisiz devam ettigi yukseklik.
    Kutunun orta %60'lik sutunlarinin medyani alinir."""
    try:
        x0, y0, x1 = int(q[0, 0]), int(q[0, 1]), int(q[2, 0])
        h = sil.shape[0]
        y0 = max(0, min(h - 1, y0))
        cols = range(max(0, x0 + (x1 - x0) // 5), min(sil.shape[1], x1 - (x1 - x0) // 5), 4)
        runs = []
        for x in cols:
            col = sil[y0:, x] > 0.5
            off = np.nonzero(~col)[0]
            runs.append(int(off[0]) if len(off) else len(col))
        if not runs:
            return None
        return int(min(np.median(runs), img_rest - y0))
    except Exception:
        return None


def _kmeans(x, k, it=15):
    """Kucuk numpy k-means (OpenCV sunucuda yok)."""
    rng = np.random.default_rng(0)
    c = x[rng.choice(len(x), size=min(k, len(x)), replace=False)].copy()
    for _ in range(it):
        lab = np.argmin(((x[:, None, :] - c[None]) ** 2).sum(-1), 1)
        for j in range(len(c)):
            if (lab == j).any():
                c[j] = x[lab == j].mean(0)
    return c


def _color_shirt_mask(reg, fabc, seed, tol=32.0):
    """Tisort maskesi (cerceve modu icin). Kumas rengine (ton/doygunluk agirlikli) yakin, tohuma
    bagli bolge bulunur; sonra DIS BUKEY ORTUSU alinir: tisortun icinde asla delik/girinti olmaz
    (tasarim icten bozulmaz), yalnizca tisortun disina tasan kisim kesilir.
    Tisortu zeminden ayiramiyorsa None doner."""
    try:
        r = reg.astype(np.float32)
        cl = r.mean(axis=2)
        cc = r - cl[..., None]
        # kumasin birkac tonu (isik gecisi, golge): tohum cevresinden ornek alip 4 kumeye ayir
        h, w = cl.shape
        sx0 = int(np.clip(seed[0], 0, w - 1)); sy0 = int(np.clip(seed[1], 0, h - 1))
        rad = max(20, int(min(h, w) * 0.12))
        patch = r[max(0, sy0 - rad):sy0 + rad, max(0, sx0 - rad):sx0 + rad].reshape(-1, 3)
        refs = [np.asarray(fabc, np.float32)]
        if len(patch) > 50:
            refs += list(_kmeans(patch[:: max(1, len(patch) // 4000)].astype(np.float32), 4))
        d = None
        for f in refs:
            dd = np.sqrt(((cc - (f - f.mean())) ** 2).sum(axis=2)) * 3.0 + np.abs(cl - float(f.mean())) * 0.5
            d = dd if d is None else np.minimum(d, dd)
        ok = d < tol
        # isik/golge ile koyulasan ya da doygunlasan kumas (fotografin alt kismi) da tisorttur:
        # renk TONU (hue) ayni, yeterince renkli ve cok karanlik degilse kabul
        ref = np.asarray(fabc, np.float32)
        rc = ref - ref.mean()
        rch = float(np.sqrt((rc ** 2).sum()))
        if rch > 18:  # renkli tisort (beyaz/gri/siyahta ton guvenilmez)
            def _hue(a):
                rr, gg, bb = a[..., 0], a[..., 1], a[..., 2]
                return np.degrees(np.arctan2(np.sqrt(3.0) * (gg - bb), 2 * rr - gg - bb))
            hr = float(_hue(ref[None, None, :])[0, 0])
            dh = np.abs((_hue(r) - hr + 180.0) % 360.0 - 180.0)
            chroma = np.sqrt((cc ** 2).sum(axis=2))
            ok = ok | ((dh < 16.0) & (chroma > rch * 0.45) & (cl > 35))
        ok = ndimage.binary_opening(ok, iterations=2)
        lab, n = ndimage.label(ok)
        if n == 0:
            return None
        sx = int(np.clip(seed[0], 0, reg.shape[1] - 1)); sy = int(np.clip(seed[1], 0, reg.shape[0] - 1))
        k = lab[sy, sx]
        if k == 0:
            k = int(np.argmax(ndimage.sum(ok, lab, range(1, n + 1)))) + 1
        sh = (lab == k).astype(np.uint8)
        frac = sh.mean()
        if frac > 0.97 or frac < 0.02:
            return None
        # dis bukey ortu (yalnizca kenar pikselleri yeter)
        edge = sh.astype(bool) & ~ndimage.binary_erosion(sh.astype(bool))
        ys, xs = np.nonzero(edge)
        if len(xs) < 3:
            return None
        from scipy.spatial import ConvexHull
        from PIL import ImageDraw
        pts = np.stack([xs, ys], 1)
        hv = pts[ConvexHull(pts).vertices]
        im = Image.new("L", (sh.shape[1], sh.shape[0]), 0)
        ImageDraw.Draw(im).polygon([tuple(map(float, q)) for q in hv], fill=255)
        out = np.asarray(im, np.float32) / 255.0
        if out.mean() > 0.97:
            return None
        return np.clip(ndimage.gaussian_filter(out, 1.5), 0, 1)
    except Exception:
        return None


def _avail_by_color(reg, q, fabc, tol=None):
    """Kutunun ustunden asagi, piksellerin tisort kumasi rengine yakin kaldigi kesintisiz yukseklik.
    Kisa kesintiler (kivrim golgesi, kolye) atlanir; sutunlarin 30. yuzdeligi alinir."""
    try:
        x0, y0, x1 = int(q[0, 0]), int(q[0, 1]), int(q[2, 0])
        h = reg.shape[0]
        y0 = max(0, min(h - 1, y0))
        f = np.asarray(fabc, np.float32)
        fc, fl = f - f.mean(), float(f.mean())
        if tol is None:
            tol = 26.0
        gap_max = max(6, h // 60)
        runs = []
        for x in range(max(0, x0 + (x1 - x0) // 5), min(reg.shape[1], x1 - (x1 - x0) // 5), 6):
            col = reg[y0:, x].astype(np.float32)
            cl = col.mean(axis=1)
            # renk tonu (doygunluk/ton) farki agir, aydinlik farki hafif: golgeler kumas sayilir,
            # ayni aydinlikta beyaz zemin / yaprak sayilmaz
            dc = np.sqrt((((col - cl[:, None]) - fc) ** 2).sum(axis=1))
            d = dc * 3.0 + np.abs(cl - fl) * 0.3
            ok = d < tol
            last, miss = 0, 0
            for i, v in enumerate(ok):
                if v:
                    last, miss = i, 0
                else:
                    miss += 1
                    if miss > gap_max and i > h // 20:
                        break
            runs.append(last + 1)
        if not runs:
            return None
        return int(np.percentile(runs, 30))
    except Exception:
        return None


def _shirt_width(sil, q):
    """Baski kutusunun ust kismi hizasinda tisortun (silüet) genisligi.
    Kutunun ortasindan saga/sola kesintisiz kumas kosusu; birkac satirin medyani."""
    try:
        h, w = sil.shape
        x0, y0, x1, y1 = int(q[0, 0]), int(q[0, 1]), int(q[2, 0]), int(q[2, 1])
        cx = int(np.clip((x0 + x1) // 2, 0, w - 1))
        vals = []
        for f in (0.10, 0.20, 0.30, 0.40):
            y = int(np.clip(y0 + (y1 - y0) * f, 0, h - 1))
            row = sil[y] > 0.5
            if not row[cx]:
                continue
            off_r = np.nonzero(~row[cx:])[0]
            off_l = np.nonzero(~row[:cx + 1][::-1])[0]
            r = off_r[0] if len(off_r) else w - cx
            l = off_l[0] if len(off_l) else cx + 1
            vals.append(r + l)
        if not vals:
            return None
        sw = float(np.median(vals))
        # silüet bulunamadiysa (tum alan 1) anlamsiz genislik -> kullanma
        if sw >= w * 0.98:
            return None
        return sw
    except Exception:
        return None


def _background_mask(m):
    """Fotograf kenarlarina bagli, kenar rengine benzeyen alan (masa/duvar zemini)."""
    h, w = m.shape[:2]
    pre = max(1, int(max(h, w) / 900))
    sm = ndimage.gaussian_filter(m[::pre, ::pre], (1.5, 1.5, 0))
    H0, W0 = h, w
    h, w = sm.shape[:2]
    b = max(2, int(min(h, w) * 0.01))
    border = np.concatenate([sm[:b].reshape(-1, 3), sm[-b:].reshape(-1, 3),
                             sm[:, :b].reshape(-1, 3), sm[:, -b:].reshape(-1, 3)])
    if len(border) < 10:
        return None
    # kenarda birden fazla zemin rengi olabilir: en yakin kenar rengine uzaklik
    cols = border[np.random.default_rng(1).choice(len(border), min(400, len(border)), replace=False)]
    step = max(1, int(max(h, w) / 450))
    small = sm[::step, ::step]
    d = np.full(small.shape[:2], 1e9, np.float32)
    for cc in cols[::4]:
        d = np.minimum(d, np.sqrt(((small - cc) ** 2).sum(axis=2)))
    cand = d < 28
    lab, n = ndimage.label(cand)
    if n == 0:
        return None
    edge_ids = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    edge_ids = edge_ids[edge_ids > 0]
    bgs = np.isin(lab, edge_ids)
    bgs = ndimage.binary_opening(bgs, iterations=1)
    k = step * pre
    full = np.repeat(np.repeat(bgs, k, 0), k, 1)[:H0, :W0]
    if full.shape != (H0, W0):
        pad = np.zeros((H0, W0), bool); pad[:full.shape[0], :full.shape[1]] = full; full = pad
    return full


def _place_flat(design, rw, rh, align, mode="contain"):
    """Tasarimi rw x rh tuvale sigdirir, RGBA float dizi dondurur."""
    dw, dh = design.size
    nw, nh = _fit(dw, dh, rw, rh, mode)
    d = design.resize((nw, nh), Image.LANCZOS)
    canvas = Image.new("RGBA", (rw, rh), (0, 0, 0, 0))
    ox = (rw - nw) // 2
    oy = 0 if align == "top" else (rh - nh) // 2
    canvas.paste(d, (ox, oy), d) if mode == "contain" else canvas.paste(d, (ox, oy))
    return np.asarray(canvas).astype(np.float32)


def _warp(arr, sx, sy):
    out = np.empty(sx.shape + (arr.shape[2],), np.float32)
    for ch in range(arr.shape[2]):
        out[..., ch] = ndimage.map_coordinates(arr[..., ch], [sy, sx], order=1, mode="constant", cval=0)
    return out


CREAM = np.array([236, 222, 198], np.float32)


def _lighten_isolated_dark(rgb, a, L, fabL):
    """Bos (seffaf) alanda tek basina duran koyu parcalari (yazilar, imza)
    koyu tisortte kaybolmasinlar diye krem renge cevirir. Resmin icindeki
    koyu alanlara (gozler, golgeler) dokunmaz."""
    dark = (L < max(70.0, fabL * 0.5 + 10)) & (a > 0.3)
    if not dark.any():
        return rgb, a, L
    # yakin harfler/cizgiler tek parca sayilsin (el yazisi "the world" gibi)
    joined = ndimage.binary_closing(dark, iterations=3) & (a > 0.1)
    lab, n = ndimage.label(joined, structure=np.ones((3, 3)))
    if n == 0:
        return rgb, a, L
    transparent = a < 0.1
    sel = np.zeros(n + 1, bool)
    for i, sl in enumerate(ndimage.find_objects(lab), start=1):
        if sl is None:
            continue
        ys = slice(max(0, sl[0].start - 6), sl[0].stop + 6)
        xs = slice(max(0, sl[1].start - 6), sl[1].stop + 6)
        comp = lab[ys, xs] == i
        size = comp.sum()
        if size < 4:
            continue
        ring = ndimage.binary_dilation(comp, iterations=4) & ~comp
        tr = transparent[ys, xs][ring].mean() if ring.any() else 0.0
        # ince (cizgi/yazi) mi? alan / cevre orani kucukse cizgi sanatidir
        er = ndimage.binary_erosion(comp, iterations=3).sum() / float(size)
        if tr > 0.35 or (tr > 0.2 and er < 0.35):
            sel[i] = True
    m = sel[lab] & dark
    if not m.any():
        return rgb, a, L
    m = ndimage.binary_dilation(m, iterations=1)
    w = (np.clip((fabL + 25 - L) / (fabL + 25), 0, 1) * m)[..., None]
    w = np.clip(w * 1.6, 0, 1)
    rgb = rgb * (1 - w) + CREAM * w
    return rgb, a, _lum(rgb)


def _vintage(design):
    """Vintage baski gorunumu (mockup basina secilir): belirgin soluk ve sicak tonlu (yikanmis retro baski),
    kontrast duser, acik renkler koyulasir, catlak agi ve asinma net gorunur. Sabit tohum: hep ayni gorunur."""
    d = design.convert("RGBA")
    a = np.asarray(d).astype(np.float32)
    rgb, al = a[..., :3], a[..., 3]
    lum = rgb @ np.array([0.299, 0.587, 0.114], np.float32)
    rgb = rgb * 0.55 + lum[..., None] * 0.45  # %45 soldur
    rgb = rgb * np.array([1.0, 0.93, 0.80], np.float32)  # sepya / eskimis murekkep
    m = rgb.mean()
    rgb = (rgb - m) * 0.82 + m  # kontrast duser (yikanmis)
    rgb = rgb * (1.0 - 0.18 * (lum / 255.0))[..., None]  # acik renkler koyulasir
    h, w = al.shape
    rs = np.random.RandomState(1717)
    gh, gw = max(2, h // 60), max(2, w // 60)
    blot = ndimage.zoom(rs.rand(gh, gw).astype(np.float32), (h / gh, w / gw), order=1)
    blot = np.pad(blot, ((0, max(0, h - blot.shape[0])), (0, max(0, w - blot.shape[1]))), mode="edge")[:h, :w]
    # catlak agi: iki olcekte sifir gecisleri (kalin + ince catlaklar)
    def cracks(sig, width):
        f = ndimage.gaussian_filter(rs.rand(h, w).astype(np.float32), sig)
        f = (f - f.mean()) / (f.std() + 1e-6)
        return np.clip(1.0 - np.abs(f) * width, 0, 1)
    crack = np.maximum(cracks(max(1.5, w / 320), 4.5), cracks(max(1.0, w / 700), 4.0) * 0.8)
    speck = ndimage.gaussian_filter(rs.rand(h, w).astype(np.float32), 1.0)
    speck = np.clip((speck - 0.55) * 7.0, 0, 1)
    wear = 1.0 - 0.25 * np.clip((blot - 0.4) * 2.0, 0, 1) - 0.6 * crack - 0.3 * speck
    al = al * np.clip(wear, 0.15, 1.0) * 0.93
    out = np.dstack([np.clip(rgb, 0, 255), np.clip(al, 0, 255)]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def _style_strength(orig, styled, k):
    """Baski stilinin gucu: 1 = normal, <1 hafif (orijinale yakin), >1 daha belirgin (en fazla 1.5)."""
    try:
        k = float(k)
    except (TypeError, ValueError):
        return styled
    k = max(0.0, min(1.5, k))
    if abs(k - 1.0) < 0.01 or styled.size != orig.size:
        return styled
    a = np.asarray(orig.convert("RGBA"), dtype=np.float32)
    b = np.asarray(styled.convert("RGBA"), dtype=np.float32)
    out = np.clip(a + (b - a) * k, 0, 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def _dtg_style(design, mode):
    """MockupListing'deki DTG karakterleri: dtg2 = garment-dyed yuksek lif dokusu, dtg3 = cift beyaz astarli tok
    (canli, dolu), dtg4 = yikanmis hafif soluk mat. dtg1 = standart (degisiklik yok). Sabit tohum."""
    d = design.convert("RGBA")
    if mode not in ("dtg2", "dtg3", "dtg4"):
        return d
    a = np.asarray(d).astype(np.float32)
    rgb, al = a[..., :3], a[..., 3]
    lum = (rgb @ np.array([0.299, 0.587, 0.114], np.float32))[..., None]
    h, w = al.shape
    rs = np.random.RandomState(6014)
    if mode == "dtg2":
        # lif dokusu: baski kumasin ipliklerine yer yer daha az oturur (ince, yatay-dikey lif deseni)
        rgb = rgb * 0.92 + lum * 0.08
        n = rs.rand(h, w).astype(np.float32)
        fib = 0.5 * ndimage.gaussian_filter(n, (0.6, 2.2)) + 0.5 * ndimage.gaussian_filter(rs.rand(h, w).astype(np.float32), (2.2, 0.6))
        fib = (fib - fib.mean()) / (fib.std() + 1e-6)
        al = al * np.clip(0.9 + 0.1 * fib, 0.68, 1.0)
        rgb = rgb * np.clip(0.97 + 0.04 * fib, 0.9, 1.02)[..., None]
    elif mode == "dtg3":
        # beyaz astar: renkler canli ve dolu, kumas alttan az gorunur
        rgb = lum + (rgb - lum) * 1.18
        rgb = (rgb - 128.0) * 1.06 + 128.0
        al = np.clip(al * 1.05, 0, 255)
    else:
        # yikanmis: renkler geri cekilir, hafif acilir, baski kumasa daha cok emilir
        rgb = rgb * 0.8 + lum * 0.2
        rgb = rgb * 0.94 + 255.0 * 0.04
        al = al * 0.86
    out = np.dstack([np.clip(rgb, 0, 255), np.clip(al, 0, 255)]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def render(ctx, design, base=None):
    """Tek bir baski alanini isler. base: uzerine basilacak goruntu dizisi
    (coklu mockupta onceki alanlarin sonucu); yoksa orijinal mockup."""
    c = ctx["cfg"]
    if isinstance(design, dict):
        if c["type"] != "mum":
            design = text_image(design, 1600, 1000)
    else:
        design = design.convert("RGBA")
        pm = c.get("print_mode")
        if pm in ("vintage", "dtg2", "dtg3", "dtg4"):
            orig = design
            design = _vintage(design) if pm == "vintage" else _dtg_style(design, pm)
            design = _style_strength(orig, design, c.get("print_strength"))
    bx0, by0, bx1, by1 = ctx["bbox"]
    m = ctx["m"]
    reg = m[by0:by1, bx0:bx1]
    rh, rw = reg.shape[:2]
    t = c["type"]
    layer = np.zeros((rh, rw, 4), np.float32)
    q = ctx["quad"]

    if t == "poster":
        tl, tr, br, bl = q
        pw = (np.linalg.norm(tr - tl) + np.linalg.norm(br - bl)) / 2
        ph = (np.linalg.norm(bl - tl) + np.linalg.norm(br - tr)) / 2
        # tasarimi poster oranina kirp (cover)
        dw, dh = design.size
        target = pw / ph
        if dw / dh > target:
            nw = int(dh * target); x = (dw - nw) // 2; design = design.crop((x, 0, x + nw, dh))
        else:
            nh = int(dw / target); y = (dh - nh) // 2; design = design.crop((0, y, dw, y + nh))
        # arka plani beyaz yap (seffaf poster olmaz)
        bg = Image.new("RGBA", design.size, (255, 255, 255, 255))
        bg.alpha_composite(design); design = bg
        dw, dh = design.size
        coeffs = _persp_coeffs([tuple(p) for p in q], [(0, 0), (dw, 0), (dw, dh), (0, dh)])
        warped = design.transform((rw, rh), Image.PERSPECTIVE, coeffs, Image.BICUBIC)
        layer = np.asarray(warped).astype(np.float32)
    else:
        x0, y0, x1, y1 = [int(round(v)) for v in (q[0, 0], q[0, 1], q[2, 0], q[2, 1])]
        pw, ph = x1 - x0, y1 - y0
        if t == "tisort":
            # tasarimin etrafindaki seffaf bosluk kirpilir: konum/boyut gercek cizime gore olur
            design = _trim(design)
            avail = ctx.get("avail_h")
            if c.get("fill") and c.get("corners"):
                # cizilen cerceveye sigabilecek en buyuk boy (oran korunur, ustten), sonra 4 koseye perspektif
                tl, tr, br, bl = q
                fw = max(10, int(round((np.linalg.norm(tr - tl) + np.linalg.norm(br - bl)) / 2)))
                fh = max(10, int(round((np.linalg.norm(bl - tl) + np.linalg.norm(br - tr)) / 2)))
                # HER TASARIM AYNI GENISLIKTE: genislik = cerceve genisligi, boy tasarimin oranina gore (asagi uzayabilir)
                dw0, dh0 = design.size
                nh_full = max(1, int(round(dh0 * fw / dw0)))
                # KESILMESIN: tasarim tisortun gorunen kismindan (katlanma yeri / fotograf alti) asagi tasiyorsa
                # ust kenar ayni kalir, oran korunarak kucultulur ve ortalanir. Kalite kontrolu kesilme gorurse
                # (fit_scale) ayrica kucultur.
                # CERCEVE NE GOSTERIYORSA O: tasarim cerceve genisliginde, ustten basilir.
                # Kucultme yok; tisortun disina tasan kisimlar (katlanma yeri, zemin) silüetle kesilir.
                # CERCEVEYE SIGDIR (Mockup Studio gibi): tasarim cercevenin icine oran korunarak sigar,
                # ustten ve ortadan hizalanir; hic kesilmez, hic sundurulmez. Cerceveyi daraltinca/kisaltinca
                # tasarim kuculur, diger kenarlar yerinde kalir.
                k = min(1.0, fh / float(nh_full))
                if c.get("stretch"):
                    # GENISLET: tasarim cerceveyi tam doldurur (oran esner), ustten
                    nh_full = fh
                    k = 1.0
                # KATLANMA: tasarim tisortun altindan (katlanma yeri) tasabilir; tasan kisim katlanmis gibi
                # gorunmez (tisort maskesiyle kesilir). Kucultme yok: ayarda gordugun boy = baski.
                nw = max(1, int(round(fw * k)))
                nh = fh if c.get("stretch") else max(1, int(round(dh0 * nw / dw0)))
                # CERCEVE = baski alaninin siniri: alt kenarindan asagi tasan kisim kesilir (asagi uzamaz)
                fh_eff = fh
                flat = np.asarray(design.resize((nw, nh), Image.LANCZOS)).astype(np.float32)
                canvas = np.zeros((fh_eff, fw, 4), np.float32)
                ox = (fw - nw) // 2
                canvas[:min(nh, fh_eff), ox:ox + nw] = flat[:fh_eff]
                flat = canvas
                ctx["fillinfo"] = {"u0": round(ox / fw, 4), "u1": round((ox + nw) / fw, 4), "v0": 0.0, "v1": round(nh / fh, 4), "k": round(k, 3)}
                # cerceve asagi dogru uzatilir (ayni egim/aci ile), tasarim ustten baslar
                tl, tr, br, bl = q
                k = fh_eff / fh
                bl2 = tl + (bl - tl) * k
                br2 = tr + (br - tr) * k
                q = np.array([tl, tr, br2, bl2])
                fh = fh_eff
                fimg = Image.fromarray(np.clip(flat, 0, 255).astype(np.uint8), "RGBA")
                coeffs = _persp_coeffs([tuple(p) for p in q], [(0, 0), (fw, 0), (fw, fh), (0, fh)])
                layer = np.asarray(fimg.transform((rw, rh), Image.PERSPECTIVE, coeffs, Image.BICUBIC)).astype(np.float32)
                ctx["placed"] = (int(q[:, 0].min()), int(q[:, 1].min()), fw, fh)
            elif c.get("place", "auto") == "auto":
                # STANDART YERLESIM (v2): gercek DTG baski olcusu.
                # Genislik = tisort genisliginin print_frac'i (12 inc / ~20 inc gogus),
                # cizilen kutudan genis olamaz. Yukseklik 12x16 oranini ve tisortun
                # gorunen kismini asamaz -> tasarim asla kesilmez, hep ayni olcude durur.
                # Genislik = senin cizdigin kutunun genisligi (x print_scale). Guvenlik siniri:
                # tisort gogus genisliginin %75'ini gecemez (asiri buyuk baski olmasin).
                shirt_w = ctx.get("shirt_w")
                tw = pw * float(c.get("print_scale", 1.0))
                if shirt_w:
                    tw = min(tw, shirt_w * float(c.get("max_frac", MAX_FRAC)))
                if c.get("folded"):
                    # bestseller standardi: genislik cizilen kutudan degil tisortun kendisinden
                    if shirt_w:
                        tw = shirt_w * float(c.get("fold_frac", FOLD_FRAC)) * float(c.get("print_scale", 1.0))
                    tw = tw * float(c.get("folded_scale", FOLDED_SCALE))
                k = float(ctx.get("fit_scale", 1.0))
                tw = max(10, int(round(tw * k)))
                bh = int(round(tw * PRINT_RATIO))
                # yakadan bosluk: kutunun ust kenarindan top_gap x genislik kadar asagi
                gap = float(c.get("top_gap", TOP_GAP_FOLDED if c.get("folded") else TOP_GAP))
                yo = int(round((gap + ctx.get("y_off", 0.0)) * pw))
                bleed = float(c.get("bottom_bleed", BLEED_FOLDED if c.get("folded") else 0.0))
                if avail:
                    bh = max(10, min(bh, int((avail - yo) * (0.95 + bleed))))
                dw, dh = design.size
                s = min(tw / dw, bh / dh)
                nw, nh = max(1, int(round(dw * s))), max(1, int(round(dh * s)))
                d = np.asarray(design.resize((nw, nh), Image.LANCZOS)).astype(np.float32)
                cx = (x0 + x1) // 2
                ox, oy = cx - nw // 2, y0 + yo
                layer = np.zeros((max(rh, oy + nh + 2), max(rw, ox + nw + 2, x1 + 2), 4), np.float32)
                layer[oy:oy + nh, ox:ox + nw] = d
                ctx["placed"] = (ox, oy, nw, nh)
            elif c.get("folded"):
                # gercek baski boyutu: genislige gore olcekle, asagi tasan kisim kesilir.
                # Ama tasarimin cogu gorunmeyecekse (alttaki yazi vb.) en fazla %25 kucult.
                dw, dh = design.size
                tw = pw
                nh = max(1, round(dh * tw / dw))
                if avail and nh > avail and c.get("fold_fit", True):
                    k = max(0.75, avail * 0.97 / nh)
                    tw = max(1, int(round(tw * k))); nh = max(1, round(dh * tw / dw))
                d = np.asarray(design.resize((tw, nh), Image.LANCZOS)).astype(np.float32)
                layer = np.zeros((max(rh, y0 + nh + 2), max(rw, x1 + 2), 4), np.float32)
                ox = x0 + (pw - tw) // 2
                layer[y0:y0 + nh, ox:ox + tw] = d
            elif c.get("align", "top") == "top":
                # gercek baski boyutu: genislik = kutu genisligi; yukseklik en fazla
                # standart 12x16 alan kadar (cok uzun tasarimlar o orana sigdirilir)
                bh = int(round(pw * PRINT_RATIO))
                # tisortun gorunen kismindan uzun olamaz (cok tisortlu mockuplarda tasma olmasin)
                if avail and c.get("fold_fit", True):
                    bh = max(10, min(bh, int(avail * 0.97)))
                flat = _place_flat(design, pw, bh, "top")
                layer = np.zeros((max(rh, y0 + bh + 2), max(rw, x1 + 2), 4), np.float32)
                layer[y0:y0 + bh, x0:x1] = flat
            else:
                # "Kutuya sigdir": eski davranis, cizilen kutunun icine ortalanir
                flat = _place_flat(design, pw, ph, "center")
                layer = np.zeros((max(rh, y1 + 2), max(rw, x1 + 2), 4), np.float32)
                layer[y0:y1, x0:x1] = flat
        elif t == "ornament" and "omask" in ctx:
            layer = _ornament_layer(ctx, design, rh, rw)
        else:
            if t == "mum":
                flat = candle_label(design, pw, ph, c)
            else:
                flat = _place_flat(design, pw, ph, "center")
            yy, xx = np.mgrid[0:ph, 0:pw].astype(np.float32)
            nx = (xx + 0.5) / pw * 2 - 1
            ny = (yy + 0.5) / ph * 2 - 1
            curv = float(c["curvature"])
            if t in ("kupa", "mum"):
                th = max(curv, 0.01) * math.pi / 2 * 0.98
                s = np.arcsin(np.clip(nx * math.sin(th), -1, 1)) / th
                sx = (s + 1) / 2 * pw - 0.5
                warped = _warp(flat, sx, yy)
                fade = _smooth((1 - np.abs(nx)) / 0.05)
                warped[..., 3] *= fade
            else:  # ornament
                r = np.sqrt(nx ** 2 + ny ** 2)
                k = r ** (curv * 0.8)
                sx = ((nx * k) + 1) / 2 * pw - 0.5
                sy = ((ny * k) + 1) / 2 * ph - 0.5
                warped = _warp(flat, sx, sy)
                warped[..., 3] *= _smooth((1 - r) / 0.02)
            layer[y0:y1, x0:x1] = warped

    rgb = layer[..., :3]
    a = layer[..., 3] / 255.0

    if t == "tisort":
        L = _lum(rgb)
        fabL = ctx["fabL"]
        # koyu VE renkli (bordo, yesil...) tisortlerde boslukta duran siyah yazilar
        # kaybolmasin diye krem renge cevrilir; acik tisortlerde siyah kalir
        conv = None
        if (c.get("light_text", True) and not ctx["light"]) or ctx.get("force_light"):
            rgb0 = rgb.copy()
            rgb, a, L = _lighten_isolated_dark(rgb, a, L, max(fabL, 90.0) if ctx.get("force_light") else fabL)
            # kreme cevrilen yazilar (alt baskili gibi) tam kapatici kalmali
            conv = np.clip(np.abs(rgb - rgb0).sum(axis=2) / 60.0, 0, 1)
            if not conv.any():
                conv = None
        a_pre = float(a.sum()) + 1e-6
        if ctx["knock"]:
            lo, hi = fabL * 0.15, fabL * 0.5
            a = a * _smooth((L - lo) / (hi - lo))
        ko_loss = 1.0 - float(a.sum()) / a_pre
        g = L[..., None]
        v2 = c.get("look", "v2") == "v2"
        if v2:
            # --- v2 GERCEKCI DTG ---
            # a) pigment kumasa emilir: doygunluk ve kontrast hafif duser
            S = bool(c.get("sales", SALES))
            rgb = g + (rgb - g) * ((0.98 if ctx["light"] else 0.95) if S else (0.90 if ctx["light"] else 0.84))
            # b) kumas rengi murekkebe karisir (garment-dyed / Comfort Colors havasi)
            fcn = ctx["fabc"] / max(float(ctx["fabc"].max()), 1.0)
            mix = 0.16 if ctx["light"] else (0.14 if ctx["dark"] else 0.38)
            if S: mix *= 0.4
            rgb = rgb * (1 - mix) + rgb * fcn * mix
            # c) murekkep asla saf beyaz/saf siyah olmaz
            rgb = (rgb * 0.985 + 1) if S else (rgb * 0.95 + 3)
            # kreme cevrilen yazilar kumasla karismaz: alt baskili parlak krem kalir
            if conv is not None:
                cw = conv[..., None]
                rgb = rgb * (1 - cw) + (CREAM * 0.98) * cw
        elif ctx["light"]:
            rgb = g + (rgb - g) * 0.93
            rgb = rgb * 0.97
        else:
            # renkli/koyu kumas: murekkep kumasin soluk pigment havasini alir
            rgb = g + (rgb - g) * (0.84 if ctx["dark"] else 0.92)
            fc = ctx["fabc"] / max(float(_lum(ctx["fabc"][None])[0]), 1.0)
            rgb = rgb * (0.9 + 0.1 * fc)
            rgb = rgb * 0.94 + (6 if ctx["dark"] else 4)
        a_total = float(a.sum()) + 1e-6   # siyah ayiklamadan SONRAKI tasarim miktari
        both = np.dstack([rgb * a[..., None], a[..., None]] + ([(conv * a)[..., None]] if conv is not None else []))
        both = _warp(both, ctx["sx"], ctx["sy"])
        conv_w = None
        if conv is not None:
            conv_w = np.clip(both[..., 4] / np.maximum(both[..., 3], 1e-3), 0, 1)
            conv_w = ndimage.gaussian_filter(conv_w, 1.0)
            both = both[..., :4]
        # murekkep yayilmasi: ince cizgiler kumasa hafifce dagilir (premultiplied blur)
        s_ink = ctx["ink_sigma"]
        prem = ndimage.gaussian_filter(both[..., :3], (s_ink * 0.7, s_ink * 0.7, 0))
        a = ndimage.gaussian_filter(both[..., 3], s_ink)
        rgb = prem / np.maximum(ndimage.gaussian_filter(both[..., 3], s_ink * 0.7)[..., None], 1e-3)
        # Blend If + one gecen nesneler (kolye/sac ustte kalir)
        a = a * ctx["blendif"] * ctx["fabric"]
        a_geo = a.copy()   # gorunurluk kontrolu icin (saydamlik efektlerinden ONCE)
        if v2:
            # d) ISIK: fotografin kendi isik haritasi (kivrim golgesi, parlak taraf, doku) carpilir
            lm = ctx["lmap"]
            tk = float(np.clip(ctx["fabL"] / 150.0, 0.35, 1.0))
            gam = 0.95 if ctx["light"] else (0.75 if ctx["dark"] else 0.9)
            # koyu kumasta ince doku isik haritasindan ayiklanir (sadece kivrim + genel isik kalir)
            if ctx["fabL"] < 120:
                lm = lm / np.clip(1 + (ctx["tex"] - 1) * (1 - tk), 0.6, 1.5)
            rgb = rgb * (lm ** gam)[..., None]
            # e) ince kumas dokusu murekkebin icinden gecer (Linear Light hissi)
            tx = ctx["tex"]
            # koyu kumasta goreli doku gurultusu buyuktur -> doku etkisi kumas tonuyla olceklenir
            tk = float(np.clip(ctx["fabL"] / 150.0, 0.35, 1.0))
            rgb = rgb * (1 + (tx - 1) * float(c.get("tex_amt", 0.22 if bool(c.get("sales", SALES)) else 0.35)) * tk)[..., None]
            # f) ACIK MUREKKEP KUMASI ICINDEN GOSTERIR (vintage DTG, Dynamic Mockups gorunumu):
            #    kumastan acik murekkep (krem, beyaz) yari saydam durur, kumas rengi icinden
            #    gecer; kumastan koyu murekkep (kirmizi, siyah) tam kapatir. Koyu tisortte
            #    beyaz alt baski (underbase) var sayilir -> acik murekkep daha guclu kalir.
            Lk = _lum(rgb)
            Lf = ctx["lmap"] * ctx["fabL"]
            wl = np.clip((Lk - Lf) / np.maximum(255.0 - Lf, 30.0), 0, 1)
            if ctx.get("boost_ink") or S and not ctx["light"] and not ctx["dark"] and False:
                keep_l = 1.0
            elif ctx["dark"]:
                keep_l = float(c.get("light_ink_dark", 0.88))
            elif ctx["light"]:
                keep_l = float(c.get("light_ink_light", 0.85))
            else:
                keep_l = float(c.get("light_ink", 0.46))
            if S:
                keep_l = max(keep_l, 0.97 if ctx["dark"] else (0.95 if ctx["light"] else 0.85))
            if conv_w is not None:
                wl = wl * (1 - conv_w)
            a = a * (1 - wl * (1 - keep_l))
            # g) gozenek: dokunun koyu noktalarinda murekkep hafif incelir (kumas gorunur)
            por = np.clip(1 - np.clip(1 - tx, 0, 1) * float(c.get("porosity", 0.5 if S else 1.2)) * tk, 0.85 if S else 0.75, 1)
            if conv_w is not None:
                por = por * (1 - conv_w) + np.maximum(por, 0.92) * conv_w
            a = a * por
            op = (min(float(c["opacity"]) + (0.04 if c.get("print_mode") == "dtg3" else 0.0), 0.99 if c.get("print_mode") == "dtg3" else 0.95)) if not S else max(min(float(c["opacity"]), 0.98), 0.97)
        else:
            rgb = rgb * ctx["shade"][..., None]
            if ctx["light"]:
                tint = reg / np.maximum(_lum(reg)[..., None], 1.0)
                rgb = rgb * np.clip(tint, 0.85, 1.15)
            gr = ctx["grain"][..., None]
            rgb = rgb * (1 + gr / max(ctx["fabL"], 40.0) * 0.45) + gr * 0.3
            op = float(c["opacity"])
    elif t == "ornament" and ctx.get("glass"):
        # cam: arka plan isigi baskiyi koyulastirmaz, sadece parlama yansimalari ustte
        rgb = rgb * 0.97 + ctx["spec"][..., None] * 0.7
        op = 0.97
    else:
        rgb = rgb * (ctx["ratio"][..., None] ** 0.95) + ctx["spec"][..., None] * 0.9
        op = 1.0 if t == "poster" else min(1.0, float(c["opacity"]) + 0.06)

    rgb = np.clip(rgb, 0, 255)
    if ctx.get("keep") is not None:
        a = a * ctx["keep"]
    # --- kalite kontrolu (otomasyon icin olcumler + uyarilar)
    warns = []
    qa = {}
    try:
        if t == "tisort":
            ag = a_geo if v2 else a
            if ctx.get("keep") is not None:
                ag = ag * ctx["keep"]
            vis = float(ag.sum()) / (a_total * 0.93)
            vis = vis + float(c.get("bottom_bleed", BLEED_FOLDED if c.get("folded") else 0.0))
            qa["vis"] = round(min(vis, 1.0), 3)
            if vis < VIS_MIN:
                warns.append(f"tasarımın %{int(round((1 - min(vis, 1)) * 100))}'i görünmüyor (taşma/kesilme)")
            ink = (a > 0.5)
            if ink.sum() > 200:
                al_ = np.clip(a * op, 0, 1)[..., None]
                comp = reg * (1 - al_) + rgb * al_
                dist = np.sqrt(((comp[ink] - reg[ink]) ** 2).sum(axis=1))
                low = float((dist < LOW_DIST).mean())
                qa["low"] = round(low, 3)
                if low > LOW_MAX:
                    warns.append(f"düşük kontrast: tasarımın %{int(low * 100)}'i kumaşla aynı tonda"
                                 + (" (açık tişörtte açık tasarım: bu renk tişört bu tasarıma uygun değil)" if ctx["light"] else ""))
            qa["ko_loss"] = round(ko_loss, 3)
            if ko_loss > KO_MAX:
                warns.append(f"tasarımın %{int(ko_loss * 100)}'i koyu kumaşta kayboluyor (siyah kısımlar)")
            if ctx.get("placed"):
                qa["width_ratio"] = round(ctx["placed"][2] / max(1.0, float(pw)), 3)
    except Exception:
        pass
    ctx["qa"] = qa
    ctx["warnings"] = warns
    al = np.clip(a * op, 0, 1)[..., None]
    out = (m if base is None else base).copy()
    under = out[by0:by1, bx0:bx1]
    out[by0:by1, bx0:bx1] = under * (1 - al) + rgb * al
    if base is not None:
        return out
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB")


# ---------------------------------------------------------------------------
# Coklu baski alani (2'li, 5'li mockuplar) + baski olmayacak alanlar
# ---------------------------------------------------------------------------
def area_list(cfg):
    """Mockup ayarindan alan listesini dondurur (eski tek alanli ayarlarla uyumlu)."""
    if not cfg:
        return []
    if cfg.get("areas"):
        return [dict(a) for a in cfg["areas"]]
    one = {k: v for k, v in cfg.items() if k not in ("areas", "hide")}
    return [one]


def is_configured_all(cfg):
    areas = area_list(cfg)
    return bool(areas) and all(is_configured(a) for a in areas)


# ---------------------------------------------------------------------------
# Ornament: sekil algilama + tasarimi bozmadan sekle sigdirma
# ---------------------------------------------------------------------------
def _largest_touching(mask, seed_box):
    lab, n = ndimage.label(mask)
    if n == 0:
        return np.zeros_like(mask)
    y0, y1, x0, x1 = seed_box
    ids, cnt = np.unique(lab[y0:y1, x0:x1][lab[y0:y1, x0:x1] > 0], return_counts=True)
    if not len(ids):
        return np.zeros_like(mask)
    return lab == ids[np.argmax(cnt)]


def _remove_string(reg, m, thin_only=False):
    """Altin/renkli ip ve kurdeleleri maskeden cikarir (ustte kalsinlar).
    thin_only: sadece ince-uzun yapilar (ip) cikarilir; cam arkasindaki genis
    renkli isik lekeleri (bokeh) baski alanindan dusulmez."""
    sm = ndimage.gaussian_filter(reg, (1, 1, 0))
    mx, mn = sm.max(axis=2), sm.min(axis=2)
    sat = (mx - mn) / np.maximum(mx, 1)
    colored = (sat > 0.28) & (mx > 60)
    colored = ndimage.binary_opening(colored, iterations=1)
    if thin_only:
        ys, xs = np.nonzero(m)
        size = max(ys.max() - ys.min(), xs.max() - xs.min()) if len(ys) else 100
        r = max(3, int(size * 0.025))
        blobs = ndimage.binary_opening(colored, iterations=r)
        colored = colored & ~ndimage.binary_dilation(blobs, iterations=2)
        # ip: uzun bagli parcalar
        lab, n = ndimage.label(colored)
        if n:
            keep = np.zeros(n + 1, bool)
            for i, sl in enumerate(ndimage.find_objects(lab), start=1):
                if sl is None:
                    continue
                ext = max(sl[0].stop - sl[0].start, sl[1].stop - sl[1].start)
                keep[i] = ext > size * 0.12
            colored = keep[lab]
    colored = ndimage.binary_dilation(colored, iterations=2)
    return m & ~colored


_BELL_R = [(0.5, 0.0), (0.615, 0.013), (0.673, 0.035), (0.719, 0.062), (0.763, 0.10), (0.80, 0.16),
           (0.82, 0.25), (0.84, 0.31), (0.85, 0.40), (0.86, 0.50), (0.875, 0.575), (0.905, 0.665),
           (0.935, 0.72), (0.97, 0.79), (1.0, 0.835), (0.89, 0.91), (0.79, 0.953), (0.65, 0.988), (0.5, 1.0)]


def shape_polygon(shape, n=180):
    """Normalize (0..1 kutu icinde) sekil konturu."""
    if shape == "kalp":
        t = np.linspace(0, 2 * np.pi, n, endpoint=False)
        x = 16 * np.sin(t) ** 3
        y = -(13 * np.cos(t) - 5 * np.cos(2 * t) - 2 * np.cos(3 * t) - np.cos(4 * t))
    elif shape == "yildiz":
        k = np.arange(10)
        r = np.where(k % 2 == 0, 1.0, 0.43)
        a = -np.pi / 2 + k * np.pi / 5
        x, y = r * np.cos(a), r * np.sin(a)
    elif shape == "zil":
        pts = _BELL_R + [(1 - px, py) for px, py in reversed(_BELL_R[1:-1])]
        x = np.array([p[0] for p in pts]); y = np.array([p[1] for p in pts])
    else:  # elips / yuvarlak
        t = np.linspace(0, 2 * np.pi, n, endpoint=False)
        x, y = np.cos(t), np.sin(t)
    x = (x - x.min()) / (x.max() - x.min()); y = (y - y.min()) / (y.max() - y.min())
    return np.stack([x, y], 1)


def _poly_mask(poly01, box, shape_hw):
    from PIL import ImageDraw
    x0, y0, x1, y1 = box
    im = Image.new("L", (shape_hw[1], shape_hw[0]), 0)
    pts = [(x0 + px * (x1 - x0), y0 + py * (y1 - y0)) for px, py in poly01]
    ImageDraw.Draw(im).polygon(pts, fill=255)
    return np.asarray(im) > 127


def _snap_template(gray, poly01, box):
    """Sablonu fotograftaki kenarlara oturtur (konum/olcek ince ayari, chamfer eslestirme)."""
    x0, y0, x1, y1 = box
    bw, bh = x1 - x0, y1 - y0
    k = min(1.0, 320.0 / max(bw, bh))
    g = ndimage.gaussian_filter(gray, 1.5)
    grad = np.hypot(*np.gradient(g))
    gsm = ndimage.zoom(grad, k, order=1)
    gsm = ndimage.gaussian_filter(gsm, 1.2)
    H, W = gsm.shape
    P = poly01
    # kontur uzerinde yogun ornekleme
    seg = np.concatenate([P, P[:1]])
    pts = []
    for a, b in zip(seg[:-1], seg[1:]):
        for t in np.linspace(0, 1, 8, endpoint=False):
            pts.append(a + (b - a) * t)
    pts = np.array(pts)
    best, bb = -1, box
    for ds in (0.9, 0.94, 0.97, 1.0, 1.03, 1.06, 1.1):
        for da in (0.95, 1.0, 1.05):
            w2, h2 = bw * ds * da, bh * ds / da
            cx0, cy0 = (x0 + x1) / 2, (y0 + y1) / 2
            for dx in np.linspace(-0.06, 0.06, 7) * bw:
                for dy in np.linspace(-0.06, 0.06, 7) * bh:
                    cx, cy = cx0 + dx, cy0 + dy
                    xs = ((cx - w2 / 2) + pts[:, 0] * w2) * k
                    ys = ((cy - h2 / 2) + pts[:, 1] * h2) * k
                    ok = (xs >= 0) & (xs < W - 1) & (ys >= 0) & (ys < H - 1)
                    if ok.mean() < 0.7:
                        continue
                    v = ndimage.map_coordinates(gsm, [ys[ok], xs[ok]], order=1).mean() * ok.mean()
                    if v > best:
                        best, bb = v, (cx - w2 / 2, cy - h2 / 2, cx + w2 / 2, cy + h2 / 2)
    return bb


def ornament_mask(reg, gray, q, c):
    """Ornamentin baski yuzeyini bulur. Doner: (maske 0..1, cam_mi)."""
    h, w = gray.shape
    x0, y0, x1, y1 = [int(round(v)) for v in (q[0, 0], q[0, 1], q[2, 0], q[2, 1])]
    x0, y0 = max(0, x0), max(0, y0); x1, y1 = min(w, x1), min(h, y1)
    bw, bh = max(2, x1 - x0), max(2, y1 - y0)
    shape = c.get("shape", "auto")
    box = np.zeros((h, w), bool); box[y0:y1, x0:x1] = True
    yy, xx = np.mgrid[0:h, 0:w]
    ell = (((xx - (x0 + x1) / 2) / (bw / 2)) ** 2 + ((yy - (y0 + y1) / 2) / (bh / 2)) ** 2) <= 1
    if shape in ("elips", "kalp", "yildiz", "zil"):
        poly = shape_polygon(shape)
        bb = _snap_template(gray, poly, (x0, y0, x1, y1)) if c.get("snap", True) else (x0, y0, x1, y1)
        m = _poly_mask(poly, bb, (h, w))
        glass = c.get("glass", "auto") != "off"
        if c.get("glass", "auto") == "auto":
            cy, cx = int((bb[1] + bb[3]) / 2), int((bb[0] + bb[2]) / 2)
            glass = True  # sablon secildiyse genelde cam ornament
        # cam kenar pahi: biraz iceriden basilir
        if glass:
            bev = max(2, int(min(bb[2] - bb[0], bb[3] - bb[1]) * 0.035))
            m = ndimage.binary_erosion(m, iterations=bev)
        m = _remove_string(reg, m, thin_only=glass)
        return ndimage.gaussian_filter(m.astype(np.float32), 1.0), glass
    if shape == "kutu":
        return ndimage.gaussian_filter(box.astype(np.float32), 1.0), c.get("glass") == "on"
    # merkez bolgesi (tohum)
    cy0, cy1 = y0 + int(bh * 0.4), y0 + int(bh * 0.6)
    cx0, cx1 = x0 + int(bw * 0.4), x0 + int(bw * 0.6)
    seed_box = (cy0, max(cy1, cy0 + 1), cx0, max(cx1, cx0 + 1))
    g = ndimage.gaussian_filter(gray, 1.2)
    Ls = float(np.median(g[cy0:cy1, cx0:cx1]))
    grad = np.hypot(*np.gradient(ndimage.gaussian_filter(gray, 1.5)))
    pad = int(max(bw, bh) * 0.04)
    roi = np.zeros((h, w), bool)
    roi[max(0, y0 - pad):min(h, y1 + pad), max(0, x0 - pad):min(w, x1 + pad)] = True
    area_box = bw * bh

    def ok(m):
        a = m.sum()
        if a < area_box * 0.18 or a > area_box * 1.02:
            return False
        # cercevenin kenarina yapisma orani (tasma kontrolu)
        edge = np.zeros_like(m)
        e0, e1 = max(0, y0 - pad), min(h, y1 + pad)
        f0, f1 = max(0, x0 - pad), min(w, x1 + pad)
        edge[e0, f0:f1] = edge[e1 - 1, f0:f1] = True
        edge[e0:e1, f0] = edge[e0:e1, f1 - 1] = True
        return (m & edge).sum() < edge.sum() * 0.08

    glass_cfg = c.get("glass", "auto")
    cand = None
    gc = _grabcut_mask(reg, (x0, y0, x1, y1), pad)
    if gc is not None and gc.sum() > area_box * 0.15:
        inner = gc & ~_remove_string(reg, np.ones_like(gc))
        face_L = float(np.median(g[gc])) if gc.any() else Ls
        glass = (glass_cfg == "on") or (glass_cfg == "auto" and face_L < 150)
        m = _remove_string(reg, gc)
        if not glass:
            # aski deligi: yuzeyden belirgin koyu, kucuk lekeler acik kalsin
            dark = gc & (g < face_L * 0.6)
            lab, n = ndimage.label(dark)
            if n:
                sizes = ndimage.sum(dark, lab, index=np.arange(1, n + 1))
                hole = np.zeros(n + 1, bool); hole[1:] = sizes < gc.sum() * 0.02
                m = m & ~ndimage.binary_dilation(hole[lab], iterations=2)
        m = ndimage.binary_opening(m, iterations=2)
        m = _largest_touching(m, seed_box) if m[seed_box[0]:seed_box[1], seed_box[2]:seed_box[3]].any() else m
        return ndimage.gaussian_filter(m.astype(np.float32), 1.0), glass
    # A) opak acik yuzey (seramik): parlaklik + dusuk doygunluk, kenar bariyeri
    if glass_cfg != "on" and Ls > 140:
        sm = ndimage.gaussian_filter(reg, (1.2, 1.2, 0))
        mx, mn = sm.max(axis=2), sm.min(axis=2)
        sat = (mx - mn) / np.maximum(mx, 1)
        for thr in (0.92, 0.85, 0.75):
            gthr = np.percentile(grad[roi], 100 * thr)
            sim = (g > max(Ls * 0.6, 100)) & (sat < 0.16) & (grad < gthr) & roi
            sim = ndimage.binary_opening(sim, iterations=1)
            m = _largest_touching(sim, seed_box)
            m = ndimage.binary_closing(m, iterations=3)
            if ok(m):
                cand = m
                break
    glass = False
    # B) kenar cevresi (cam ve opak icin yedek): parlak kenar halkasinin ici
    if cand is None:
        for thr, it in ((88, 2), (82, 3), (75, 4)):
            e = (grad > np.percentile(grad[roi], thr)) & roi
            e = ndimage.binary_dilation(e, iterations=it)
            filled = ndimage.binary_fill_holes(e)
            m = _largest_touching(filled & roi, seed_box)
            m = ndimage.binary_erosion(m, iterations=it)
            if ok(m):
                cand = m
                glass = glass_cfg != "off" and (Ls < 140 or glass_cfg == "on")
                break
        if cand is not None and glass_cfg == "auto" and Ls >= 140:
            glass = False
    if glass_cfg == "on":
        glass = True
    if cand is None:
        cand = ell
    # kucuk bosluklari kapat (parlama lekeleri), askı deligi/ip gibi buyukler acik kalsin
    holes = ndimage.binary_fill_holes(cand) & ~cand
    lab, n = ndimage.label(holes)
    if n:
        sizes = ndimage.sum(holes, lab, index=np.arange(1, n + 1))
        small = np.zeros(n + 1, bool); small[1:] = sizes < cand.sum() * 0.0008
        cand = cand | small[lab]
    cand = _remove_string(reg, cand)
    return ndimage.gaussian_filter(cand.astype(np.float32), 1.0), glass


def auto_locate_ornament(img):
    """Fotograftaki ornamenti otomatik bulur, cevreleyen kutuyu [x0,y0,x1,y1] dondurur (yoksa None)."""
    im = img.convert("RGB")
    W, H = im.size
    k = 512.0 / max(W, H)
    sm = np.asarray(im.resize((max(1, int(W * k)), max(1, int(H * k))), Image.BILINEAR)).astype(np.float32)
    g = _lum(sm)
    h, w = g.shape
    mx, mn = sm.max(axis=2), sm.min(axis=2)
    sat = (mx - mn) / np.maximum(mx, 1)
    grad = np.hypot(*np.gradient(ndimage.gaussian_filter(g, 1.0)))
    yy, xx = np.mgrid[0:h, 0:w]
    best, bscore = None, 0
    cands = []
    # seramik: parlak, renksiz, puruzsuz
    m = (g > 175) & (sat < 0.12) & (grad < np.percentile(grad, 80))
    m = ndimage.binary_opening(m, iterations=2)
    cands.append(m)
    # cam / kenar: kapali parlak kenar halkasinin ici
    for p in (88, 80):
        e = ndimage.binary_dilation(grad > np.percentile(grad, p), iterations=2)
        f = ndimage.binary_fill_holes(e) & ~ndimage.binary_dilation(e, iterations=0)
        f = ndimage.binary_opening(ndimage.binary_fill_holes(e), iterations=3)
        cands.append(f)
    for m in cands:
        lab, n = ndimage.label(m)
        for i, sl in enumerate(ndimage.find_objects(lab), start=1):
            if sl is None:
                continue
            comp = lab[sl] == i
            area = comp.sum()
            bh, bw = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
            if area < h * w * 0.01 or bh * bw > h * w * 0.85:
                continue
            if sl[0].start <= 1 and sl[0].stop >= h - 1 or sl[1].start <= 1 and sl[1].stop >= w - 1:
                continue
            fill = ndimage.binary_fill_holes(comp).sum() / float(bh * bw)
            aspect = min(bh, bw) / float(max(bh, bw))
            cyc, cxc = (sl[0].start + sl[0].stop) / 2 / h, (sl[1].start + sl[1].stop) / 2 / w
            central = 1.0 - 0.8 * min(1.0, math.hypot(cyc - 0.5, cxc - 0.5) / 0.6)
            score = math.sqrt(area) * (fill ** 1.5) * aspect * central
            if 0.4 < fill and aspect > 0.55 and score > bscore:
                bscore, best = score, (sl[1].start, sl[0].start, sl[1].stop, sl[0].stop)
    if best is None:
        return None
    x0, y0, x1, y1 = best
    padx, pady = (x1 - x0) * 0.04, (y1 - y0) * 0.04
    return [max(0, (x0 - padx) / k), max(0, (y0 - pady) / k), min(W, (x1 + padx) / k), min(H, (y1 + pady) / k)]


def _grabcut_mask(reg, box, pad):
    """OpenCV GrabCut (Photoshop 'Nesne Sec' benzeri) ile kutudaki nesneyi ayirir. cv2 yoksa None."""
    try:
        import cv2
    except Exception:
        return None
    h, w = reg.shape[:2]
    x0, y0, x1, y1 = box
    p = int(max(x1 - x0, y1 - y0) * 0.08)
    cx0, cy0, cx1, cy1 = max(0, x0 - p), max(0, y0 - p), min(w, x1 + p), min(h, y1 + p)
    crop = reg[cy0:cy1, cx0:cx1]
    ch, cw = crop.shape[:2]
    k = min(1.0, 560.0 / max(ch, cw))
    small = cv2.resize(np.clip(crop, 0, 255).astype(np.uint8)[..., ::-1], (max(2, int(cw * k)), max(2, int(ch * k))),
                       interpolation=cv2.INTER_AREA)
    sh, sw = small.shape[:2]
    rx0, ry0 = int((x0 - cx0) * k), int((y0 - cy0) * k)
    rx1, ry1 = int((x1 - cx0) * k), int((y1 - cy0) * k)
    rect = (max(1, rx0), max(1, ry0), max(2, min(sw - 2, rx1) - max(1, rx0)), max(2, min(sh - 2, ry1) - max(1, ry0)))
    mask = np.zeros((sh, sw), np.uint8)
    bgd, fgd = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
    try:
        cv2.grabCut(small, mask, rect, bgd, fgd, 6, cv2.GC_INIT_WITH_RECT)
    except Exception:
        return None
    fg = (mask == 1) | (mask == 3)
    fg = ndimage.binary_opening(fg, iterations=1)
    lab, n = ndimage.label(fg)
    if n == 0:
        return None
    cyc, cxc = (ry0 + ry1) // 2, (rx0 + rx1) // 2
    win = lab[max(0, cyc - sh // 10):cyc + sh // 10, max(0, cxc - sw // 10):cxc + sw // 10]
    ids, cnt = np.unique(win[win > 0], return_counts=True)
    if not len(ids):
        sizes = ndimage.sum(fg, lab, index=np.arange(1, n + 1)); keep = int(np.argmax(sizes)) + 1
    else:
        keep = ids[np.argmax(cnt)]
    fg = lab == keep
    fg = ndimage.binary_closing(fg, iterations=2)
    fg = ndimage.binary_fill_holes(fg)
    up = cv2.resize(fg.astype(np.uint8) * 255, (cw, ch), interpolation=cv2.INTER_LINEAR) > 127
    out = np.zeros((h, w), bool)
    out[cy0:cy1, cx0:cx1] = up
    return out


def _fit_prep(om, margin):
    """Yerlestirme icin kucuk, ic bosluklu maske + merkez adaylari."""
    m = om > 0.5
    ys, xs = np.nonzero(m)
    if not len(ys):
        return None
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    size = max(y1 - y0, x1 - x0)
    k = min(1.0, 240.0 / size)
    sub = m[y0:y1, x0:x1].astype(np.float32)
    small = ndimage.zoom(sub, k, order=1) > 0.5
    dt = ndimage.distance_transform_edt(small)
    inset = dt > max(1.0, margin * max(small.shape))
    if inset.sum() < small.sum() * 0.2:
        inset = dt > 1
    # gorsel merkez: en buyuk ic dairenin merkezi ile agirlik merkezinin karisimi
    py, px = np.unravel_index(np.argmax(ndimage.gaussian_filter(dt, 2)), dt.shape)
    cy, cx = ndimage.center_of_mass(inset)
    return {"k": k, "off": (y0, x0), "inset": inset, "centers": [(0.5 * py + 0.5 * cy, 0.5 * px + 0.5 * cx),
                                                                   (cy, cx), (py, px)]}


def _trim(design):
    a = np.asarray(design.getchannel("A"))
    ys, xs = np.nonzero(a > 8)
    if not len(ys):
        return design
    return design.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))


def _ornament_layer(ctx, design, rh, rw):
    """Tasarimi (kesilmeden, orani bozulmadan) ornament sekline en buyuk ve dengeli sigdirir."""
    fit = ctx["ofit"]
    layer = np.zeros((rh, rw, 4), np.float32)
    if fit is None:
        return layer
    if isinstance(design, dict):
        ys, xs = np.nonzero(ctx["omask"] > 0.5)
        bw, bh = xs.max() - xs.min(), ys.max() - ys.min()
        design = text_image(design, max(50, int(bw * 0.7)), max(50, int(bh * 0.55)))
    design = _trim(design.convert("RGBA"))
    inset = fit["inset"]
    sh, sw = inset.shape
    da = np.asarray(design.getchannel("A")).astype(np.float32) / 255.0
    dh, dw = da.shape
    best = (0, None)
    for (cy, cx) in fit["centers"]:
        lo, hi = 0.05, 1.5
        for _ in range(14):
            mid = (lo + hi) / 2
            tw = max(2, int(sw * mid)); th = max(2, int(tw * dh / dw))
            small_a = ndimage.zoom(da, (th / dh, tw / dw), order=1) if (th < dh or tw < dw) else \
                np.asarray(Image.fromarray((da * 255).astype(np.uint8)).resize((tw, th))).astype(np.float32) / 255
            oy, ox = int(round(cy - th / 2)), int(round(cx - tw / 2))
            tot = small_a.sum() + 1e-6
            yy0, xx0 = max(0, oy), max(0, ox)
            yy1, xx1 = min(sh, oy + th), min(sw, ox + tw)
            inside = 0.0
            if yy1 > yy0 and xx1 > xx0:
                inside = (small_a[yy0 - oy:yy1 - oy, xx0 - ox:xx1 - ox] * inset[yy0:yy1, xx0:xx1]).sum()
            if (tot - inside) / tot <= 0.004:
                lo = mid
            else:
                hi = mid
        if lo > best[0]:
            best = (lo, (cy, cx))
    scale, (cy, cx) = best[0], best[1]
    k = fit["k"]; oy0, ox0 = fit["off"]
    tw = max(2, int(round(sw * scale / k))); th = max(2, int(round(tw * dh / dw)))
    d = np.asarray(design.resize((tw, th), Image.LANCZOS)).astype(np.float32)
    py = int(round(oy0 + cy / k - th / 2)); px = int(round(ox0 + cx / k - tw / 2))
    yy0, xx0 = max(0, py), max(0, px)
    yy1, xx1 = min(rh, py + th), min(rw, px + tw)
    if yy1 > yy0 and xx1 > xx0:
        layer[yy0:yy1, xx0:xx1] = d[yy0 - py:yy1 - py, xx0 - px:xx1 - px]
    layer[..., 3] *= ctx["omask"]
    return layer


# ---------------------------------------------------------------------------
# Mum etiketi: ust (magaza adi) + tasarim + alt sabit yazi
# ---------------------------------------------------------------------------
_FONT_CACHE = {}
FONT_TOP = ["segoeuil.ttf", "segoeui.ttf", "arial.ttf", "Montserrat-Light.ttf",
            "DejaVuSans-ExtraLight.ttf", "DejaVuSans.ttf"]
FONT_BOTTOM = ["segoeui.ttf", "arial.ttf", "Montserrat-Regular.ttf", "DejaVuSans.ttf"]


def _font(names, size):
    from PIL import ImageFont
    import os
    key = (tuple(names), size)
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]
    here = os.path.dirname(os.path.abspath(__file__))
    dirs = [os.path.join(here, "fonts"), os.path.join(os.environ.get("WINDIR", "C:\\Windows"), "Fonts"),
            "/usr/share/fonts/truetype/dejavu", "/Library/Fonts", "/System/Library/Fonts"]
    f = None
    for n in names:
        for d in dirs:
            p = os.path.join(d, n)
            if os.path.exists(p):
                try:
                    f = ImageFont.truetype(p, size); break
                except Exception:
                    pass
        if f:
            break
    if f is None:
        try:
            f = ImageFont.load_default(size)
        except Exception:
            f = ImageFont.load_default()
    _FONT_CACHE[key] = f
    return f


def _draw_spaced(draw, cx, y, text, font, fill, spacing):
    """Harf aralikli, ortalanmis tek satir yazi."""
    widths = [draw.textlength(ch, font=font) for ch in text]
    total = sum(widths) + spacing * max(0, len(text) - 1)
    x = cx - total / 2.0
    for ch, w in zip(text, widths):
        draw.text((x, y), ch, font=font, fill=fill)
        x += w + spacing


def candle_label(design, pw, ph, c):
    """Etiketin duz halini (RGBA, seffaf zemin) olusturur."""
    from PIL import ImageDraw
    canvas = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
    d = ImageDraw.Draw(canvas)
    ink = (38, 35, 33, 255)
    sc = float(c.get("text_scale", 1.0) or 1.0)
    pad = ph * 0.06
    top = pad
    bottom = ph - pad
    top_txt = (c.get("top_text") or "").strip() if c.get("top_on", True) else ""
    if top_txt:
        size = max(8, int(min(ph * 0.05, pw * 0.07) * sc))
        f = _font(FONT_TOP, size)
        txt = top_txt.upper()
        _draw_spaced(d, pw / 2.0, top, txt, f, ink, size * 0.28)
        top += size * 1.9
    bot_txt = (c.get("bottom_text") or "").strip() if c.get("bottom_on", True) else ""
    if bot_txt:
        lines = [l.strip() for l in bot_txt.replace("\\n", "|").split("|") if l.strip()]
        size = max(8, int(min(ph * 0.043, pw * 0.055) * sc))
        f = _font(FONT_BOTTOM, size)
        lh = size * 1.35
        y = bottom - lh * len(lines)
        for l in lines:
            w = d.textlength(l, font=f)
            d.text((pw / 2.0 - w / 2.0, y), l, font=f, fill=ink)
            y += lh
        bottom = bottom - lh * len(lines) - size * 0.8
    # tasarim ortadaki alana
    zx, zw = int(pw * 0.08), int(pw * 0.84)
    zy, zh = int(top + ph * 0.015), int(max(10, bottom - top - ph * 0.03))
    if isinstance(design, dict):
        canvas.alpha_composite(text_image(design, zw, zh), (zx, zy))
        return np.asarray(canvas).astype(np.float32)
    dw, dh = design.size
    s = min(zw / dw, zh / dh)
    nw, nh = max(1, int(dw * s)), max(1, int(dh * s))
    dd = design.resize((nw, nh), Image.LANCZOS)
    canvas.alpha_composite(dd, (zx + (zw - nw) // 2, zy + (zh - nh) // 2))
    return np.asarray(canvas).astype(np.float32)


TEXT_COLORS = {
    "Siyah": (30, 28, 27), "Koyu kahve": (78, 52, 36), "Antrasit": (60, 62, 66),
    "Altın": (166, 128, 62), "Bordo": (110, 30, 38), "Zeytin yeşili": (78, 88, 52),
}


def _split_lines(words, n):
    """Kelimeleri n satira, satir uzunluklari dengeli olacak sekilde boler."""
    if n <= 1:
        return [" ".join(words)]
    total = sum(len(w) for w in words) + len(words) - 1
    target = total / n
    lines, cur, cur_len = [], [], 0
    for i, w in enumerate(words):
        remaining_words = len(words) - i
        remaining_lines = n - len(lines)
        add = len(w) + (1 if cur else 0)
        if cur and (cur_len + add / 2 > target) and remaining_lines > 1 and remaining_words >= remaining_lines - 1:
            lines.append(" ".join(cur)); cur, cur_len = [], 0; add = len(w)
        cur.append(w); cur_len += add
    lines.append(" ".join(cur))
    return [l for l in lines if l]


def text_image(spec, w, h):
    """Metni (soz/deyim) secilen fontla w x h alana en buyuk ve dengeli sekilde yerlestirir.
    spec: {"text", "font_path", "color", "upper", "scale"}; '|' elle satir boler."""
    from PIL import ImageDraw, ImageFont
    text = (spec.get("text") or "").strip()
    if spec.get("upper"):
        text = text.upper()
    color = tuple(spec.get("color") or (30, 28, 27)) + (255,)
    fp = spec.get("font_path")

    def font(sz):
        try:
            return ImageFont.truetype(fp, sz) if fp else _font(FONT_BOTTOM, sz)
        except Exception:
            return _font(FONT_BOTTOM, sz)

    probe = Image.new("L", (10, 10)); pd = ImageDraw.Draw(probe)
    ref = 100
    fr = font(ref)
    if "|" in text:
        layouts = [[l.strip() for l in text.split("|") if l.strip()]]
    else:
        words = text.split()
        layouts = [_split_lines(words, n) for n in range(1, min(7, len(words)) + 1)] or [[text]]
    best, best_size = None, 0
    spacing = 0.22
    for lines in layouts:
        bb = pd.multiline_textbbox((0, 0), "\n".join(lines), font=fr, align="center", spacing=int(ref * spacing))
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        size = min(w * 0.92 / max(tw, 1), h * 0.86 / max(th, 1)) * ref
        # dengeli bloklari tercih et: son satirda tek basina kisa kelime kalmasin
        lens = [len(l) for l in lines]
        bal = min(lens) / max(max(lens), 1)
        score = size * (0.8 + 0.2 * min(1.0, bal / 0.55))
        if len(lines) == 1 and len(text) > 18:
            score *= 0.92
        if score > best_size:
            best_size, best = score, (lines, size)
    lines, size = best
    size = int(max(8, size * float(spec.get("scale", 1.0) or 1.0)))
    f = font(size)
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    txt = "\n".join(lines)
    while size > 8:
        bb = d.multiline_textbbox((0, 0), txt, font=f, align="center", spacing=int(size * spacing))
        if bb[2] - bb[0] <= w and bb[3] - bb[1] <= h:
            break
        size = int(size * 0.95); f = font(size)
    bb = d.multiline_textbbox((0, 0), txt, font=f, align="center", spacing=int(size * spacing))
    x = (w - (bb[2] - bb[0])) / 2 - bb[0]
    y = (h - (bb[3] - bb[1])) / 2 - bb[1]
    d.multiline_text((x, y), txt, font=f, fill=color, align="center", spacing=int(size * spacing))
    return img


def prepare_all(mockup, cfg, extra=None):
    hide = (cfg or {}).get("hide") or []
    ctxs = []
    for a in area_list(cfg):
        if not is_configured(a):
            continue
        a = dict(a); a["hide"] = hide
        if extra and a.get("type") == "mum":
            a.update(extra)
        ctxs.append(prepare(mockup, a))
    return ctxs


def render_all(ctxs, design, design_dark=None):
    """design_dark: koyu tisort alanlari ("dark": true) icin tasarimin koyu surumu (renk tablosu gibi cok renkli sablonlar)."""
    if not ctxs:
        raise ValueError("Bu mockup icin baski alani yok")
    out = ctxs[0]["m"].copy()
    warns = []
    for i, ctx in enumerate(ctxs):
        use = design_dark if (design_dark is not None and ctx.get("cfg", {}).get("dark")) else design
        out = render(ctx, use, base=out)
        for w in ctx.get("warnings", []):
            warns.append((f"Alan {i + 1}: " if len(ctxs) > 1 else "") + w)
    img = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB")
    img.info["warnings"] = warns
    return img


def _hide_keep(hide, bbox, shape):
    """Baski olmayacak alan cokgenlerinden 0/1 'birak' maskesi (bbox koordinatinda)."""
    if not hide:
        return None
    from PIL import ImageDraw
    bx0, by0 = bbox[0], bbox[1]
    h, w = shape
    im = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(im)
    any_poly = False
    for poly in hide:
        if poly and len(poly) >= 3:
            d.polygon([(x - bx0, y - by0) for x, y in poly], fill=255)
            any_poly = True
    if not any_poly:
        return None
    msk = np.asarray(im).astype(np.float32) / 255.0
    if not msk.any():
        return None
    return 1.0 - ndimage.gaussian_filter(msk, 1.0)


# ---------------------------------------------------------------------------
# OTOMATIK KALITE KONTROL + KENDINI DUZELTME (v2)
# ---------------------------------------------------------------------------
def render_auto(ctxs, design, max_tries=5):
    """render_all + kontrol. Sorun varsa ayari degistirip tekrar dener:
      - tasarim kesiliyor/tasiyor  -> %8 kucult, gerekirse biraz yukari al
      - kumasla ayni tonda (okunmuyor) -> koyu yazilari krem yap, sonra murekkebi guclendir
    Duzelmezse son hali + kalan uyarilar doner (app bunu _kontrol_et'e koyar).
    Donus: (resim, rapor) ; rapor = {"fixes": [...], "warnings": [...], "tries": n}"""
    if not ctxs:
        raise ValueError("Bu mockup icin baski alani yok")
    fixes = []
    for c in ctxs:
        for k in ("fit_scale", "y_off", "force_light", "boost_ink"):
            c.pop(k, None)
    img = None
    for attempt in range(1, max_tries + 1):
        out = ctxs[0]["m"].copy()
        problems = []
        for i, ctx in enumerate(ctxs):
            out = render(ctx, design, base=out)
            if ctx["cfg"].get("type") != "tisort":
                continue
            qa = ctx.get("qa", {})
            tag = (f"Alan {i + 1}: " if len(ctxs) > 1 else "")
            if qa.get("vis", 1.0) < VIS_MIN and not ctx["cfg"].get("fill"):
                # cerceve modunda kesilme bilerek: kullanici cercevesine gore tasan kisim kesilir
                problems.append(("cut", i, tag))
            if qa.get("low", 0.0) > LOW_MAX or qa.get("ko_loss", 0.0) > KO_MAX:
                problems.append(("low", i, tag))
        img = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB")
        if not problems or attempt == max_tries:
            break
        for kind, i, tag in problems:
            ctx = ctxs[i]
            if kind == "cut":
                vis = ctx.get("qa", {}).get("vis", 0.9)
                ctx["fit_scale"] = round(ctx.get("fit_scale", 1.0) * max(0.55, min(0.92, vis * 0.97)), 3)
                fixes.append(f"{tag}kesilme -> tasarım %{int(round((1 - ctx['fit_scale']) * 100))} küçültüldü")
            elif kind == "low":
                if ctx.get("light"):
                    # acik tisortte acik tasarim: ayarla duzelmez -> raporlanir
                    ctx.setdefault("warnings", [])
                    continue
                if not ctx.get("force_light"):
                    ctx["force_light"] = True
                    fixes.append(f"{tag}düşük kontrast -> koyu yazılar açık renge çevrildi")
                elif not ctx.get("boost_ink"):
                    ctx["boost_ink"] = True
                    fixes.append(f"{tag}düşük kontrast -> mürekkep güçlendirildi (alt baskı)")
    warns = []
    for i, ctx in enumerate(ctxs):
        for w in ctx.get("warnings", []):
            warns.append((f"Alan {i + 1}: " if len(ctxs) > 1 else "") + w)
    img.info["warnings"] = warns
    img.info["fixes"] = fixes
    return img, {"fixes": fixes, "warnings": warns, "tries": attempt,
                 "qa": [c.get("qa", {}) for c in ctxs]}

