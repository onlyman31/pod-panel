# POD Panel

Etsy POD mağazalarını (Podbul üretimli) tek yerden yönetme paneli.

- Her şirket ayrı bir hesapla girer; veritabanındaki satır bazlı güvenlik (RLS) sayesinde hesaplar birbirinin verisini göremez.
- Altyapı: Next.js (Vercel) + Supabase (veritabanı ve giriş).

## Adımlar
1. Altyapı ve giriş ✅ (bu sürüm)
2. Podbul bağlantısı
3. Sipariş yönetimi
4. Google Drive
5. Trend raporu
6. Tasarım ve kopya kontrolü

## Ortam değişkenleri
`.env.example` dosyasına bak. Veritabanı şeması: `supabase/migrations/`.
