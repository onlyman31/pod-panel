export const metadata = { title: "POD Panel — Gizlilik / Privacy" };

export default function PrivacyPage() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-6 py-12 text-sm leading-relaxed">
      <h1 className="font-display text-2xl font-bold">POD Panel — Gizlilik Politikası</h1>
      <p>
        POD Panel, sahibinin kendi Etsy/print-on-demand mağazalarını yönetmek için kullandığı özel bir araçtır. Herkese açık
        kayıt yoktur.
      </p>
      <p>
        <strong>Google Drive:</strong> Panel yalnızca <code>drive.file</code> iznini ister. Bu izinle sadece kendi oluşturduğu
        &quot;POD Panel&quot; klasörüne ve içindeki dosyalara erişebilir; Drive&apos;daki diğer dosyaları göremez, okuyamaz,
        silemez. Panel tasarım dosyalarını bu klasöre yazar.
      </p>
      <p>
        <strong>Veriler:</strong> Google hesabından yalnızca hangi hesabın bağlı olduğunu göstermek için hesap adresi alınır.
        Erişim anahtarları şifreli saklanır, hiçbir üçüncü tarafla paylaşılmaz, satılmaz ve reklam için kullanılmaz. Bağlantı
        panelin Ayarlar sayfasından ya da Google hesabının güvenlik ayarlarından her an kaldırılabilir.
      </p>
      <hr />
      <h2 className="font-display text-xl font-bold">Privacy Policy</h2>
      <p>
        POD Panel is a private tool used by its owner to manage their own print-on-demand shops. There is no public sign-up.
        The app requests only the <code>drive.file</code> scope: it can access only the &quot;POD Panel&quot; folder and files it
        created itself, and cannot see or modify any other Drive files. Only the account address is read, to show which account
        is connected. Tokens are stored encrypted, never shared with third parties, never sold and never used for advertising.
        Access can be revoked at any time from the panel settings or the Google Account security page.
      </p>
    </main>
  );
}
