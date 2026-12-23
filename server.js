import { createServer } from "node:http";
import next from "next";
import { attachCallSignaling } from "./src/lib/hr-call-signaling.js";
import { callSecret } from "./src/lib/hr-call-ticket.js";

const dev = process.env.NODE_ENV !== "production";

// Fail fast: there is no default database connection string (see src/lib/db.js).
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Refusing to start without a database connection string (see .env.example).");
  process.exit(1);
}
const hostname = "0.0.0.0";
const port = parseInt(process.env.PORT || "3000", 10);
const app = next({ dev, hostname, port });
const handler = app.getRequestHandler();

let httpServer = null;
let shuttingDown = false;

// Graceful shutdown（盲點 8）：docker compose 部署重建時送 SIGTERM。以前沒有 handler，
// 程序被硬砍、進行中的請求與通話直接斷。現在先停止接受新連線、等進行中請求完成再退出；
// WebSocket（通話信令）不會自己結束，所以設 25 秒強制退出上限，必須小於 compose 的
// stop_grace_period（30 秒），否則 Docker 會先 SIGKILL。
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`> ${signal} received, shutting down gracefully`);
  const forceExit = setTimeout(() => {
    console.error("> Graceful shutdown timed out after 25s, forcing exit");
    process.exit(1);
  }, 25_000);
  forceExit.unref();
  if (!httpServer) {
    clearTimeout(forceExit);
    process.exit(0);
  }
  httpServer.close(() => {
    clearTimeout(forceExit);
    process.exit(0);
  });
  // 空閒 keep-alive 連線不該擋住 close()；進行中的請求不受影響。
  httpServer.closeIdleConnections?.();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

app.prepare().then(() => {
  httpServer = createServer(handler);

  // 聊天室通話的信令（WebSocket：/api/hr/call/ws）。沒有設定密鑰時不啟用，網站其他功能不受影響。
  const callSigningSecret = callSecret();
  if (callSigningSecret) attachCallSignaling(httpServer, { secret: callSigningSecret });
  else console.warn("Call signaling is disabled: set NEXTAUTH_SECRET (or HR_CALL_SECRET).");

  httpServer.listen(port, () => {
    console.log(`> Ready on http://${hostname}:${port}`);
  });
}).catch((error) => {
  console.error("> Failed to prepare Next.js app", error);
  process.exit(1);
});
