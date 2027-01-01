/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // 不送 X-Powered-By，避免洩漏框架資訊。
  poweredByHeader: false,
  // CI 只檢查 build 會不會壞，不需要 Docker 用的 standalone 打包（省約 15 秒）。
  ...(process.env.SKIP_STANDALONE ? {} : { output: 'standalone' }),
  // hr-tc-quiz-review 以 createRequire 載 JSON 而被留待 runtime 載入，
  // 明確要求 standalone 追蹤包入它與相依檔，避免正式站 MODULE_NOT_FOUND。
  outputFileTracingIncludes: {
    '/api/hr/learning': [
      './src/lib/hr-tc-quiz-review.js',
      './src/lib/hr-vocabulary.js',
      './src/lib/mandarin-a1-cards.json',
    ],
  },
  // lint 門檻在 CI 的 lint-type job（npm run lint），
  // build 內不重跑，避免 Docker build 與 CI build job 重複掃描、拉長打包時間。
  eslint: {
    ignoreDuringBuilds: true,
  },
  // 不設 typescript.ignoreBuildErrors：目前沒有 .ts/.tsx 與 tsconfig，
  // 若日後加入 TS，build 的型別錯誤要直接擋下。
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
    ],
  },
  async headers() {
    return [
      // 影片／語音長快取（第四輪第 14 項）：public/videos 117MB 全經 Next 代理，
      // 以前沒有 Cache-Control，每次看都重下載。檔名不是 hash（unit01.mp4），
      // 所以不用 immutable：快取 7 天＋背景更新，換影片最多 7 天後生效，
      // 急換時改檔名即可。語音 /tts-audio/<hash> 已是 immutable（route 自帶）。
      {
        source: "/videos/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=604800, stale-while-revalidate=86400",
          },
        ],
      },
      {
        source: "/guide/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=604800, stale-while-revalidate=86400",
          },
        ],
      },
      {
        source: "/:path*",
        headers: [
          // 同源可嵌入：文件預覽用同源 iframe 顯示 PDF／圖片，DENY 會讓預覽被瀏覽器擋掉。
          // 與 nginx.conf、CSP frame-ancestors 'self' 的設定一致。
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "geolocation=(), microphone=(self), camera=(self), payment=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
