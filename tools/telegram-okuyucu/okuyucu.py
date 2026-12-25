# -*- coding: utf-8 -*-
"""
POD Panel — Pod Trend Radar okuyucu
Kendi Telegram hesabınla "Pod Trend Radar" kanalındaki YENİ mesajları okur ve panele gönderir.
SADECE OKUR: hiçbir mesaj göndermez, kimseye yazmaz, kanalda hiçbir şeyi değiştirmez.
Bilgisayar kapalıyken çalışmaz; açılınca kaçırdığı mesajları geriye dönüp çeker.
"""
import asyncio, json, os, sys, time
import requests
from telethon import TelegramClient

KLASOR = os.path.dirname(os.path.abspath(__file__))
AYAR = os.path.join(KLASOR, "ayar.json")
PANEL = "https://pod-panel.vercel.app/api/trends/radar"
KANAL = "Pod Trend Radar"
ARALIK_DK = 120  # kaç dakikada bir bakılsın (2 saat; aradaki tüm mesajlar toplu alınır)


def ayar_oku():
    try:
        with open(AYAR, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def ayar_yaz(a):
    with open(AYAR, "w", encoding="utf-8") as f:
        json.dump(a, f, ensure_ascii=False, indent=2)


def sor(a, anahtar, soru):
    while not a.get(anahtar):
        a[anahtar] = input(soru).strip()
    ayar_yaz(a)


async def kanal_bul(client):
    async for d in client.iter_dialogs():
        if (d.name or "").strip().lower() == KANAL.lower():
            return d.entity
    return None


async def main():
    print("POD Panel · Pod Trend Radar okuyucu (sadece okur)\n")
    a = ayar_oku()
    sor(a, "api_id", "Telegram api_id (my.telegram.org → API development tools): ")
    sor(a, "api_hash", "Telegram api_hash: ")
    sor(a, "panel_anahtari", "Panel anahtarı (panelde Ayarlar → Pod Trend Radar sayfasında yazıyor): ")
    client = TelegramClient(os.path.join(KLASOR, "oturum"), int(a["api_id"]), a["api_hash"])
    await client.start()  # ilk seferde telefon numaranı ve Telegram'a gelen kodu buraya yazarsın
    kanal = await kanal_bul(client)
    if kanal is None:
        print(f'"{KANAL}" kanalı bulunamadı. Telegram hesabın o kanala üye mi?')
        return
    print(f'Bağlandı: "{KANAL}". 2 saatte bir yeni mesajlar toplu alınıyor. Bu pencereyi küçültebilirsin.\n')
    while True:
        try:
            r = requests.get(PANEL, params={"token": a["panel_anahtari"]}, timeout=30).json()
            if not r.get("ok"):
                print("Panel anahtarı kabul edilmedi:", r.get("error"))
            else:
                son = int(r.get("last") or 0)
                mesajlar = []
                if son == 0:
                    # ilk çalışma: kanalın EN SON 150 mesajı (eskiden yeniye)
                    async for m in client.iter_messages(kanal, limit=150):
                        if m.text:
                            mesajlar.append({"id": m.id, "date": m.date.isoformat(), "text": m.text})
                    mesajlar.reverse()
                else:
                    async for m in client.iter_messages(kanal, min_id=son, reverse=True, limit=300):
                        if m.text:
                            mesajlar.append({"id": m.id, "date": m.date.isoformat(), "text": m.text})
                if mesajlar:
                    # örnek: son mesajlar düz yazı olarak kaydedilir (okunamazsa düzeltmek için)
                    with open(os.path.join(KLASOR, "ornek_mesajlar.txt"), "w", encoding="utf-8") as f:
                        urun = [m for m in mesajlar if "favori" in m["text"]][-3:]
                        for m in urun + mesajlar[-3:]:
                            f.write(f"===== {m['id']} {m['date']}\n{m['text']}\n\n")
                for i in range(0, len(mesajlar), 40):
                    parca = mesajlar[i : i + 40]
                    s = requests.post(PANEL, json={"token": a["panel_anahtari"], "messages": parca}, timeout=60).json()
                    print(time.strftime("%H:%M"), f"{len(parca)} mesaj gönderildi → {s.get('items', 0)} ürün", "" if s.get("ok") else s)
                if not mesajlar:
                    print(time.strftime("%H:%M"), "yeni mesaj yok")
        except Exception as e:
            print(time.strftime("%H:%M"), "hata (birazdan tekrar denenecek):", e)
        await asyncio.sleep(ARALIK_DK * 60)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        sys.exit(0)
