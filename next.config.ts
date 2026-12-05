import type { NextConfig } from "next";

/* NEXT_STATIC=1 -> export statis ke out/ (dipakai CI/Capacitor untuk bungkus APK).
   Default tetap standalone untuk menjalankan dev/produksi sandbox. */
const isStatic = process.env.NEXT_STATIC === "1";

const nextConfig: NextConfig = {
  output: isStatic ? "export" : "standalone",
  images: { unoptimized: true },
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
};

export default nextConfig;
