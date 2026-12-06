FROM node:20-alpine AS base

# 0. Rust 履歷 PDF 解析器（rust/resume-pdf）：musl 靜態執行檔，runner 階段直接複製使用
FROM rust:1-alpine AS pdfparser
RUN apk add --no-cache musl-dev
WORKDIR /build
COPY rust/resume-pdf ./
RUN cargo build --release --locked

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
COPY --from=pdfparser /build/target/release/resume-pdf /usr/local/bin/resume-pdf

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
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/migrate-once.js ./src/lib/migrate-once.js
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/hr-call-ticket.js ./src/lib/hr-call-ticket.js
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/hr-call-signaling.js ./src/lib/hr-call-signaling.js
COPY --from=builder --chown=nextjs:nodejs /app/scripts/hr-notification-worker.mjs ./scripts/hr-notification-worker.mjs
# 測試寄信：docker-compose exec app node scripts/send-test-email.mjs 收件信箱
COPY --from=builder --chown=nextjs:nodejs /app/scripts/send-test-email.mjs ./scripts/send-test-email.mjs

USER nextjs

EXPOSE 3000
ENV PORT 3000

# Start from the custom server.js
CMD ["node", "server.js"]
