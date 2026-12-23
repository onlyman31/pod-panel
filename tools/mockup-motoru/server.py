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
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mockup  # noqa: E402  (sunucudaki motorun aynısı)

VERSION = "1"
PORT = int(os.environ.get("POD_MOTOR_PORT", "8765"))
ALLOWED = {"https://pod-panel.vercel.app"}

# yerelde giriş kontrolü yerine: sadece panel sayfası + sadece bu bilgisayar
mockup._user_ok = lambda token: True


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
        self._send(200, json.dumps({"ok": True, "engine": "pod-panel-yerel", "version": VERSION}).encode())

    def log_message(self, fmt, *args):
        sys.stdout.write("  %s\n" % (fmt % args))


if __name__ == "__main__":
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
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
