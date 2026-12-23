# -*- coding: utf-8 -*-
"""POD Panel — BİLGİSAYARDA ÇALIŞAN MOCKUP MOTORU

Panelin sunucudaki motoruyla (api/mockup.py + _mockup_engine.py) birebir aynı kod; sadece senin bilgisayarında çalışır.
- Sadece bu bilgisayardan (127.0.0.1) ve sadece pod-panel.vercel.app sayfasından gelen isteklere cevap verir.
- Şablon ayarları panelin veritabanında durur; motor her seferinde oradan gelen ayarla çizer, hiçbir ayarı değiştirmez.
Kapatmak için bu pencereyi kapat. Panel o zaman kendiliğinden sunucudaki motora döner.
"""
import os
import sys
import json
from http.server import ThreadingHTTPServer

os.environ.setdefault("NEXT_PUBLIC_SUPABASE_URL", "https://woivztioitonpybfnjso.supabase.co")

# Pencere olmadan (arka planda, pythonw ile) çalışırken yazılar bir dosyaya gider
if sys.stdout is None or sys.stderr is None:
    _logdir = os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "PODPanelMotor")
    os.makedirs(_logdir, exist_ok=True)
    _log = os.path.join(_logdir, "motor.log")
    try:
        if os.path.exists(_log) and os.path.getsize(_log) > 5_000_000:
            os.remove(_log)
    except OSError:
        pass
    _f = open(_log, "a", encoding="utf-8", buffering=1)
    sys.stdout = _f
    sys.stderr = _f
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mockup  # noqa: E402  (sunucudaki motorun aynısı)

VERSION = "4"
PORT = int(os.environ.get("POD_MOTOR_PORT", "8765"))
ALLOWED = {"https://pod-panel.vercel.app"}

# yerelde giriş kontrolü yerine: sadece panel sayfası + sadece bu bilgisayar
mockup._user_ok = lambda token: True

# HIZ: bilgisayarda bellek bol — şablon fotoğrafları ve kumaş haritaları daha çok saklanır
mockup._IMG_BUDGET = 1_500_000_000
mockup._CTX_BUDGET = 2_000_000_000

# HIZ: şablon fotoğrafları diske de kaydedilir; motor kapanıp açılsa bile bir daha indirilmez
import hashlib  # noqa: E402
import urllib.parse  # noqa: E402

CACHE_DIR = os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "PODPanelMotor", "sablon-onbellek")
os.makedirs(CACHE_DIR, exist_ok=True)
_orig_fetch = mockup._fetch


def _cached_fetch(url: str) -> bytes:
    path = urllib.parse.urlparse(url).path
    if "/object/sign/mockups/" not in path:   # sadece şablonlar (tasarımlar her seferinde güncel alınır)
        return _orig_fetch(url)
    fn = os.path.join(CACHE_DIR, hashlib.sha1(path.encode("utf-8")).hexdigest())
    if os.path.exists(fn):
        with open(fn, "rb") as f:
            return f.read()
    data = _orig_fetch(url)
    tmp = fn + ".tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, fn)
    return data


mockup._fetch = _cached_fetch


def _chrome_profiles():
    """Chrome'un kendi listesi (Local State): hangi profil klasörü hangi Gmail'e ait. Sadece okunur, hiçbir şey değiştirilmez."""
    base = os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "Google", "Chrome", "User Data")
    path = os.path.join(base, "Local State")
    try:
        with open(path, "r", encoding="utf-8") as f:
            st = json.load(f)
    except Exception as e:
        return {"ok": False, "error": "Chrome profil listesi okunamadı: %s" % e.__class__.__name__}
    cache = ((st.get("profile") or {}).get("info_cache") or {})
    out = []
    for d, info in cache.items():
        out.append({
            "dir": d,
            "name": info.get("name") or "",
            "email": (info.get("user_name") or "").strip().lower(),
            "person": info.get("gaia_name") or "",
            "exists": os.path.isdir(os.path.join(base, d)),
        })
    out.sort(key=lambda x: (x["dir"] != "Default", x["dir"]))
    return {"ok": True, "base": base, "profiles": out}


class Handler(mockup.handler):
    def _origin_ok(self):
        o = self.headers.get("Origin", "")
        return o in ALLOWED or o.startswith("http://localhost")

    def end_headers(self):
        o = self.headers.get("Origin", "")
        if o in ALLOWED or o.startswith("http://localhost"):
            self.send_header("Access-Control-Allow-Origin", o)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Expose-Headers", "X-Mockup-Fill, X-Mockup-Report")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_POST(self):
        if not self._origin_ok():
            return self._err(403, "izin yok")
        return super().do_POST()

    def do_GET(self):
        if self.path.split("?")[0] == "/chrome-profiles":
            if not self._origin_ok():
                return self._err(403, "izin yok")
            return self._send(200, json.dumps(_chrome_profiles()).encode("utf-8"))
        self._send(200, json.dumps({"ok": True, "engine": "pod-panel-yerel", "version": VERSION, "chrome": True}).encode())

    def log_message(self, fmt, *args):
        sys.stdout.write("  %s\n" % (fmt % args))


if __name__ == "__main__":
    try:
        srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        print("")
        print("  Motor zaten calisiyor (arka planda ya da baska bir pencerede). Bu pencereyi kapatabilirsin.")
        print("")
        sys.exit(0)
    srv.daemon_threads = True
    print("")
    print("  POD Panel mockup motoru calisiyor  ->  http://127.0.0.1:%d" % PORT)
    print("  Bu pencere acik kaldikca panel mockuplari bu bilgisayarda cizer.")
    print("  Kapatinca panel kendiliginden sunucudaki motora doner.")
    print("")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
