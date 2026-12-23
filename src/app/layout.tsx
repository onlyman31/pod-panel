import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "./globals.css";

export const metadata: Metadata = {
  title: "POD Panel",
  description: "Etsy POD mağazalarını tek yerden yönetme paneli",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="tr" className="h-full antialiased" suppressHydrationWarning>
      <head>
        {/* Koyu mod: sayfa çizilmeden önce uygula (beyaz parlama olmasın) */}
        <script dangerouslySetInnerHTML={{ __html: `try{if(localStorage.getItem("podTema")==="koyu")document.documentElement.classList.add("dark")}catch(e){}` }} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
