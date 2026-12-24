import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["ffmpeg-static"],
  // HIZ: ziyaret edilen sayfalar 30 sn tarayıcı hafızasında kalır; menüde geri dönüş anında açılır.
  // Kaydet/güncelle işlemleri (revalidatePath, router.refresh) bu hafızayı zaten yeniler.
  experimental: { staleTimes: { dynamic: 30, static: 300 } },
  outputFileTracingIncludes: {
    "/api/designs/video": ["./node_modules/ffmpeg-static/ffmpeg"],
    "/api/automation/step": ["./node_modules/ffmpeg-static/ffmpeg"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
