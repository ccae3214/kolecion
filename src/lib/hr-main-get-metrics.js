// 主 GET（/api/hr 全量 payload，Promise.all 17 查詢）耗時與大小量測（盲點 19 第 2 項）。
// 這條是高頻輪詢路徑，設計原則：
// - 每請求只做記憶體彙總（count／avg／max duration、max payload bytes、304 數、
//   超門檻數），不寫 DB、不 log，量測本身成本趨近零。
// - 60 秒窗滿後，由下一個請求觸發 flush：一窗最多寫一筆 hr_job_runs
//   （job_name='main-get-metrics'，detail 存彙總數字），fire-and-forget 不 await，
//   不增加回應延遲。流量停止時最後一窗不會 flush（趨勢量測可接受，不另掛 timer）。
// - 超門檻即時 console.warn（沿用 outbox backlog warn 模式：事件名＋JSON），
//   但節流每分鐘最多一次，避免系統變慢時 log 洪水；被節流的次數仍計入彙總
//   warnSamples，flush 後在 hr_job_runs 看得到。
// - 量測／記錄任何失敗都吞掉只留 log，絕不影響主 GET 回應。
// 門檻 env 可調，未設／無效用預設：duration 3000ms（17 查詢＋組裝＋序列化，
// 正常應遠低於此，超過代表 DB 或資料量出問題）、payload 2MiB（輪詢整包傳輸，
// 超過代表該拆分／分頁了）。payload bytes 以 jsonWithEtag 已 stringify 的
// text 算 UTF-8 byte length，不重複序列化；304 也計（伺服器已做完整工作，
// bytes 是原本要送的 body 大小）。
import { recordJobOutcome } from './hr-job-runs-store.js';

export const MAIN_GET_METRICS_JOB_NAME = 'main-get-metrics';
export const DEFAULT_MAIN_GET_WARN_DURATION_MS = 3000;
export const DEFAULT_MAIN_GET_WARN_PAYLOAD_BYTES = 2 * 1024 * 1024;
export const MAIN_GET_METRICS_WINDOW_MS = 60 * 1000;

const positiveIntEnv = (env, key, fallback) => {
  const value = Number(env?.[key]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
};

export function mainGetWarnDurationMs(env = process.env) {
  return positiveIntEnv(env, 'HR_MAIN_GET_WARN_DURATION_MS', DEFAULT_MAIN_GET_WARN_DURATION_MS);
}

export function mainGetWarnPayloadBytes(env = process.env) {
  return positiveIntEnv(env, 'HR_MAIN_GET_WARN_PAYLOAD_BYTES', DEFAULT_MAIN_GET_WARN_PAYLOAD_BYTES);
}

const emptyWindow = startedAt => ({
  startedAt, count: 0, durationSumMs: 0, maxDurationMs: 0,
  payloadSumBytes: 0, maxPayloadBytes: 0, notModified: 0, warnSamples: 0,
});

// 可注入 now／logger／env／record 供測試。record(summary) 負責落 DB，
// 預設寫 hr_job_runs；recordSample 永遠不丟錯，回傳 flush 的 promise（或 null）
// 供測試等待，正式路徑忽略它。
export function createMainGetMetrics({
  windowMs = MAIN_GET_METRICS_WINDOW_MS,
  now = () => Date.now(),
  env = process.env,
  logger = console,
  record = summary => recordJobOutcome(MAIN_GET_METRICS_JOB_NAME, {
    ok: true,
    durationMs: summary.maxDurationMs,
    sent: summary.count,
    detail: JSON.stringify(summary),
  }),
} = {}) {
  let window = null;
  let lastWarnAt = null;

  const flush = current => {
    const summary = {
      count: current.count,
      avgDurationMs: Math.round(current.durationSumMs / current.count),
      maxDurationMs: Math.round(current.maxDurationMs),
      avgPayloadBytes: Math.round(current.payloadSumBytes / current.count),
      maxPayloadBytes: current.maxPayloadBytes,
      notModified: current.notModified,
      warnSamples: current.warnSamples,
      warnDurationMs: mainGetWarnDurationMs(env),
      warnPayloadBytes: mainGetWarnPayloadBytes(env),
      windowMs,
    };
    // fire-and-forget：記錄失敗只留 log，不擋、不拖慢觸發 flush 的那個請求。
    return Promise.resolve()
      .then(() => record(summary))
      .catch(error => {
        try {
          logger.error('hr_main_get_metrics_record_failed', error?.code || error?.message || 'error');
        } catch { /* logger 本身壞掉也不能影響回應 */ }
      });
  };

  function recordSample({ durationMs, payloadBytes, text, notModified = false } = {}) {
    try {
      const bytes = Number.isFinite(payloadBytes)
        ? Math.max(0, Math.floor(payloadBytes))
        : Buffer.byteLength(String(text ?? ''), 'utf8');
      const duration = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
      const at = now();
      let flushed = null;
      if (!window) window = emptyWindow(at);
      else if (at - window.startedAt >= windowMs && window.count > 0) {
        flushed = flush(window);
        window = emptyWindow(at);
      }
      const warnDurationMs = mainGetWarnDurationMs(env);
      const warnPayloadBytes = mainGetWarnPayloadBytes(env);
      const overDuration = duration > warnDurationMs;
      const overPayload = bytes > warnPayloadBytes;
      window.count += 1;
      window.durationSumMs += duration;
      window.maxDurationMs = Math.max(window.maxDurationMs, duration);
      window.payloadSumBytes += bytes;
      window.maxPayloadBytes = Math.max(window.maxPayloadBytes, bytes);
      if (notModified) window.notModified += 1;
      if (overDuration || overPayload) {
        window.warnSamples += 1;
        if (lastWarnAt === null || at - lastWarnAt >= windowMs) {
          lastWarnAt = at;
          logger.warn('hr_main_get_warn', JSON.stringify({
            durationMs: Math.round(duration),
            payloadBytes: bytes,
            warnDurationMs,
            warnPayloadBytes,
            overDuration,
            overPayload,
            notModified: !!notModified,
          }));
        }
      }
      return flushed;
    } catch (error) {
      try {
        logger.error('hr_main_get_metrics_failed', error?.code || error?.message || 'error');
      } catch { /* 同上 */ }
      return null;
    }
  }

  return { recordSample };
}

// 行程內單例（globalThis 防 HMR／多模組實例各一份彙總）。
export function recordMainGetSample(sample) {
  if (!globalThis.__hrMainGetMetrics) globalThis.__hrMainGetMetrics = createMainGetMetrics();
  return globalThis.__hrMainGetMetrics.recordSample(sample);
}
