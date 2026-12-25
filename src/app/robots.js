// 搜尋引擎抓取規則：公開頁可索引，API 不索引。
// /hr 是登入入口，不擋——擋了 Google 只能保留舊的 URL-only 摘要，
// 反而無法用新標題刷新索引；登入頁本身無私人資料外洩風險。
export default function robots() {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: "/api/",
    },
    sitemap: "https://kolecion.cc/sitemap.xml",
  };
}
