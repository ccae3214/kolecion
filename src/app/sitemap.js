// 公開頁 sitemap：首頁（redirect /hr 登入入口）與隱私政策。
export default function sitemap() {
  return [
    { url: "https://kolecion.cc/", changeFrequency: "monthly", priority: 1 },
    { url: "https://kolecion.cc/privacy", changeFrequency: "yearly", priority: 0.5 },
  ];
}
