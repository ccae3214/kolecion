// 宙黑體 Zev Hei TC（SIL OFL 1.1）：依 Unicode 範圍分檔，瀏覽器只下載頁面用到的字。
import "@chiron-fonts/zev-hei-tc-webfont-truetype/css/zevheitc_f.css";
import "./globals.css";
import "./hr-portal.css";
import Providers from "./providers";
import { headers } from "next/headers";

export const viewport = { viewportFit: "cover" };

// 分享預覽圖（og:image）要用絕對網址：有設 APP_ORIGIN 就用它，沒設或格式不對就不設 metadataBase。
const siteOrigin = (() => {
  try {
    return process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN) : undefined;
  } catch {
    return undefined;
  }
})();

// 網站縮圖（分頁圖示與 LINE／FB 等分享預覽）。<head> 在伺服器端產生、不隨語言切換，所以中英文並列。
const siteTitle = "克雷迅人力仲介管理系統 Kolecion HR";
const siteDescription = "克雷迅人力仲介管理與工作者服務平台 / Kolecion HR management and worker service platform";

export const metadata = {
  ...(siteOrigin ? { metadataBase: siteOrigin } : {}),
  title: siteTitle,
  description: siteDescription,
  applicationName: "克雷迅 Kolecion",
  alternates: { canonical: "https://kolecion.cc/" },
  robots: { index: true, follow: true },
  manifest: "/manifest.json",
  openGraph: {
    type: "website",
    siteName: "克雷迅 Kolecion",
    title: siteTitle,
    description: siteDescription,
    locale: "zh_TW",
    alternateLocale: ["en_US"],
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "克雷迅 Kolecion HR" }],
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
    images: ["/og-image.png"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "克雷迅 Kolecion",
  },
};

export default async function RootLayout({ children }) {
  const nonce = (await headers()).get("x-nonce");

  return (
    <html lang="zh">
      <head>
        <link rel="manifest" href="/manifest.json" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="theme-color" content="#176f5b" />
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "WebSite",
              name: "克雷迅人力仲介管理系統",
              alternateName: "Kolecion HR",
              url: "https://kolecion.cc/",
            }),
          }}
        />
        <script nonce={nonce}>
          {`
            window.addEventListener('error', (event) => {
              console.error('[Global Error Listener]', {
                message: event.message,
                filename: event.filename,
                lineno: event.lineno,
                colno: event.colno,
                error: event.error,
                stack: event.error?.stack
              });
            });
            
            window.addEventListener('unhandledrejection', (event) => {
              console.error('[Unhandled Promise Rejection]', {
                reason: event.reason,
                promise: event.promise
              });
            });
          `}
        </script>
      </head>
      <body>
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  );
}
