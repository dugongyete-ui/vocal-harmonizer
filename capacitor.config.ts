import type { CapacitorConfig } from "@capacitor/cli";

/* Konfigurasi pembungkus APK: web statis (out/) dibungkus WebView Android.
   Build APK dijalankan otomatis oleh GitHub Actions (.github/workflows/android.yml). */
const config: CapacitorConfig = {
  appId: "id.mashvox.app",
  appName: "Mashvox",
  webDir: "out",
  server: {
    androidScheme: "https",
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
