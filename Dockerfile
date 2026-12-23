# base image 走 AWS ECR Public 鏡像：Docker Hub 的 production.cloudfront.docker.com
# 在正式站網路反覆 dial timeout（部署多次失敗）。ECR 是 Docker 官方 library 的同步鏡像，
# 內容相同。想切回 Docker Hub：build 時 --build-arg REGISTRY=docker.io/library
ARG REGISTRY=public.ecr.aws/docker/library
FROM ${REGISTRY}/node:20-alpine AS base

# 0. Rust 履歷 PDF 解析器（rust/resume-pdf）：musl 靜態執行檔，runner 階段直接複製使用
FROM ${REGISTRY}/rust:1-alpine AS pdfparser
RUN apk add --no-cache musl-dev
WORKDIR /build
# 控制記憶體：正式站的 Docker VM 只有幾 GB，而且 BuildKit 會同時跑 npm ci / next build。
# Cargo.toml 的 codegen-units = 1 + LTO 在 musl 上會把 VM 撐爆（2026-12-06 曾讓 Docker 引擎卡死），
# 所以 Docker 建置限制平行編譯 4 個、codegen-units 改回 16、關掉 LTO（16 頁 PDF 只要 0.2 秒，執行速度不是瓶頸）。
# 想要極致效能的設定留給 cargo test / 本機 release 建置用。
ENV CARGO_BUILD_JOBS=4 \
    CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 \
    CARGO_PROFILE_RELEASE_LTO=false
COPY rust/resume-pdf ./
# registry 與 target 用 BuildKit 快取，只改 Rust 程式碼時不必重編 200 多個相依套件
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/build/target \
    cargo build --release --locked \
    && cp target/release/resume-pdf /usr/local/bin/resume-pdf

# 1. Install dependencies only when needed
FROM base AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# 2. Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED 1
RUN npm run build

# 3. Production image, copy all the files and run next
FROM base AS runner
WORKDIR /app

ENV NODE_ENV production
ENV NEXT_TELEMETRY_DISABLED 1

# 掃描檔 PDF 的文字辨識（OCR）：Tesseract 與英文、繁體中文語言檔
RUN apk add --no-cache tesseract-ocr tesseract-ocr-data-eng tesseract-ocr-data-chi_tra
COPY --from=pdfparser /usr/local/bin/resume-pdf /usr/local/bin/resume-pdf

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Copy node_modules from builder for socket.io and other runtime dependencies
COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/public ./public
# Copy crypto keys
# Optional crypto keys are not required for local builds; skip if absent
# COPY --from=builder /app/public.pem ./public.pem
# COPY --from=builder /app/private.pem ./private.pem
# Automatically leverage output traces to reduce image size
# https://nextjs.org/docs/advanced-features/output-file-tracing
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/server.js ./server.js
COPY --from=builder --chown=nextjs:nodejs /app/package.json ./package.json
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/hr-notifications.js ./src/lib/hr-notifications.js
# 通知 worker 用 node 直接載入 hr-notifications.js，它 import 的檔案也要一起複製
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/hr-mail.js ./src/lib/hr-mail.js
# hr-notifications.js 的其餘相依（遞迴）：hr-inbox/vapid-key，以及 hr-inbox 再 import 的
# hr-interview-time/hr-chat-link。少任何一檔，通知 worker 在正式映像就 MODULE_NOT_FOUND
# （2026-12-23 盲點 5）。防漏測試 tests/hr-runtime-file-tracing.test.mjs 遞迴追 entrypoint 相對 import。
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/hr-inbox.js ./src/lib/hr-inbox.js
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/vapid-key.js ./src/lib/vapid-key.js
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/hr-interview-time.js ./src/lib/hr-interview-time.js
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/hr-chat-link.js ./src/lib/hr-chat-link.js
# hr-notifications.js 還以動態 import 載入 hr-inbox-store.js(遞迴測試抓到的第 5 檔,
# 盲點報告只列靜態 import 的 4 檔);它的相依 migrate-once/hr-inbox 已在清單內。
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/hr-inbox-store.js ./src/lib/hr-inbox-store.js
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/migrate-once.js ./src/lib/migrate-once.js
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/hr-call-ticket.js ./src/lib/hr-call-ticket.js
# server.js 啟動設定檢查（盲點 16）與 hr-notifications 共用；少了它 app 啟動就 MODULE_NOT_FOUND。
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/hr-config.js ./src/lib/hr-config.js
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/hr-call-signaling.js ./src/lib/hr-call-signaling.js
# hr-tc-quiz-review 用 createRequire 載 JSON，webpack 將它留待 runtime 外部載入，
# standalone 追蹤不會包進映像（2026-12-23 正式站 MODULE_NOT_FOUND，學員讀不到學習內容），
# 連同它 import 的 hr-vocabulary 與字卡 JSON 一起手動複製。
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/hr-tc-quiz-review.js ./src/lib/hr-tc-quiz-review.js
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/hr-vocabulary.js ./src/lib/hr-vocabulary.js
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/mandarin-a1-cards.json ./src/lib/mandarin-a1-cards.json
COPY --from=builder --chown=nextjs:nodejs /app/scripts/hr-notification-worker.mjs ./scripts/hr-notification-worker.mjs
# 測試寄信：docker-compose exec app node scripts/send-test-email.mjs 收件信箱
COPY --from=builder --chown=nextjs:nodejs /app/scripts/send-test-email.mjs ./scripts/send-test-email.mjs
# 檢查文件加密金鑰：docker compose exec app node scripts/check-document-key.mjs
COPY --from=builder --chown=nextjs:nodejs /app/scripts/check-document-key.mjs ./scripts/check-document-key.mjs

USER nextjs

EXPOSE 3000
ENV PORT 3000

# Start from the custom server.js
CMD ["node", "server.js"]
