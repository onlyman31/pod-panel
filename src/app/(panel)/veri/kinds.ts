/** Veri yükleme türleri: ne, nereden, ne sıklıkla, ne işe yarar (menüde ve sayfada aynı metin) */
export type VeriKind = "istatistik" | "reklam" | "kelime" | "arama";
export const KINDS: { id: VeriKind; emoji: string; label: string; often: string; where: string; why: string; steps: string[] }[] = [
  {
    id: "istatistik",
    emoji: "📊",
    label: "İstatistik (ziyaret, favori, sepet)",
    often: "Her gün · sabah",
    where: "Etsy → Shop Manager → Stats. Tarihi \"Yesterday\" (Dün) seç. Üstteki özet + aşağıdaki Listings tablosu (sıfıra kadar olan sayfalar).",
    why: "İlan ilan ziyaret, favori, sipariş, gelir ve sepette bırakılanlar. Mağaza analizi kartları, dönüşüm ve durumlar bundan beslenir.",
    steps: [
      "Etsy'de Stats sayfasını aç, tarihi \"Yesterday\" yap.",
      "Üstteki özetin ekran görüntüsünü al (Win+Shift+S) ve burada Ctrl+V yap.",
      "Aşağıdaki listings tablosunda ziyareti 0 olan satırlara kadar her sayfanın görüntüsünü al, hepsini yapıştır.",
      "\"Oku ve kaydet\"e bas. Panel her görüntüyü iki kez okur; iki okumada aynı çıkmayan satırları kaydetmez.",
    ],
  },
  {
    id: "reklam",
    emoji: "📣",
    label: "Reklam (ilanlar)",
    often: "Haftada bir",
    where: "Etsy → Shop Manager → Marketing → Etsy Ads. Etsy'de seçtiğin tarihi (Last 30 days, This year, Yesterday…) aşağıda da aynı seç; listeyi Spend'e (harcama) göre sırala.",
    why: "Hangi ilan reklamda para yakıyor, hangisi satış getiriyor. Reklamlar sekmesine yazılır.",
    steps: ["Etsy Ads sayfasında Spend'e göre sırala.", "İlk sayfanın görüntüsünü al, Ctrl+V. Sonra ikinci sayfa.", "\"Oku ve kaydet\"."],
  },
  {
    id: "kelime",
    emoji: "🔑",
    label: "Reklam kelimeleri",
    often: "Haftada bir",
    where: "Etsy Ads'te para harcayıp satış getirmeyen bir ilana tıkla; altta açılan arama kelimeleri (search queries) tablosu.",
    why: "Para yakıp satış getirmeyen kelimeleri bulur; panel hangi kelimeyi kapatman gerektiğini listeler, sen Etsy'de iki tıkla kapatırsın.",
    steps: ["En çok harcayan, satışı olmayan ilk 5-10 ilanın kelime tablosunu aç.", "Her birinin görüntüsünü (ilan başlığı görünsün) yapıştır.", "\"Oku ve kaydet\"."],
  },
  {
    id: "arama",
    emoji: "🔍",
    label: "Arama terimleri",
    often: "Haftada bir",
    where: "Etsy → Stats → aşağıda \"Etsy search terms\" bölümü (Last 7 days).",
    why: "Müşteriler mağazana hangi aramalarla geliyor. Kelime havuzu gerçek veriyle dolar, etiket önerileri güçlenir.",
    steps: ["Stats'ta tarihi \"Last 7 days\" yap, search terms bölümünü aç.", "Görüntüsünü yapıştır.", "\"Oku ve kaydet\"."],
  },
];
