import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { posix } from 'node:path';

// 2026-12-23 正式站 MODULE_NOT_FOUND: /app/src/lib/hr-tc-quiz-review.js
// 該檔以 createRequire 載 JSON,webpack 將它留待 runtime 外部載入,
// Next standalone 追蹤沒包進 Docker 映像,learning route 一載入就掛,
// 學員讀不到學習內容。CI build 用 SKIP_STANDALONE,抓不到這類漏檔。
// 防漏:凡 src/lib 內使用 createRequire 的檔案,其本身與它以相對路徑
// import/require 的檔案,都必須同時出現在 Dockerfile 手動複製清單與
// next.config.js outputFileTracingIncludes 中。
//
// 盲點 5 擴大:通知 worker 的相依是傳遞的(hr-notification-worker ->
// hr-notifications -> hr-inbox/vapid-key -> hr-interview-time/hr-chat-link),
// 後 4 檔不在 Dockerfile 清單,worker 在正式映像疑似 MODULE_NOT_FOUND,
// 只掃一層 import 抓不到。現在遞迴追每個「node 直接載入的 entrypoint」
// (server.js 與 Dockerfile 複製進映像的 scripts)的全部相對 import,
// 每個被追到的檔案都必須在 Dockerfile 手動複製清單裡。

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');
const exists = (rel) => existsSync(new URL(rel, root));

// Dockerfile runner 階段手動複製的檔案(repo 相對路徑集合)。
// COPY --from=builder --chown=nextjs:nodejs /app/src/lib/x.js ./src/lib/x.js
function dockerfileCopiedFiles() {
  const copied = new Set();
  for (const match of read('Dockerfile').matchAll(
    /^COPY --from=builder(?: --chown=\S+)? \/app\/(\S+) \.\/(\S+)$/gm,
  )) {
    copied.add(match[2]);
  }
  return copied;
}

// 一個檔案以相對路徑 import/require 的 specifier 清單。
function relativeSpecifiers(source) {
  const specs = new Set();
  const patterns = [
    /(?:from\s+|import\s*\(\s*|require\(\s*|createRequire\([^)]*\)\(\s*)['"](\.[^'"]+)['"]/g,
    /^\s*import\s+['"](\.[^'"]+)['"]/gm,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) specs.add(match[1]);
  }
  return [...specs];
}

// 把相對 specifier 解析成 repo 相對路徑(補副檔名/index)。
function resolveRelative(fromFile, spec) {
  const base = posix.normalize(posix.join(posix.dirname(fromFile), spec));
  const candidates = [base, `${base}.js`, `${base}.mjs`, `${base}.json`, `${base}/index.js`];
  return candidates.find((candidate) => exists(candidate)) || null;
}

// 從 entrypoint 遞迴收集全部相對相依(含 entrypoint 本身)。
function collectRecursive(entrypoint) {
  const seen = new Set();
  const queue = [entrypoint];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(js|mjs)$/.test(file)) continue; // JSON 等資料檔沒有再往下的 import
    for (const spec of relativeSpecifiers(read(file))) {
      const resolved = resolveRelative(file, spec);
      assert.ok(resolved, `${file} import 的 ${spec} 應存在於 repo`);
      queue.push(resolved);
    }
  }
  return seen;
}

test('createRequire 的 lib 檔與其遞迴相依都有包進正式映像', () => {
  const copied = dockerfileCopiedFiles();
  const nextConfig = read('next.config.js');
  const libFiles = readdirSync(new URL('src/lib/', root)).filter((f) => f.endsWith('.js'));
  const runtimeLoaded = libFiles.filter((f) => read(`src/lib/${f}`).includes('createRequire'));
  assert.ok(runtimeLoaded.length > 0, '應至少有 hr-tc-quiz-review.js 使用 createRequire');
  for (const file of runtimeLoaded) {
    for (const dep of collectRecursive(`src/lib/${file}`)) {
      assert.ok(
        copied.has(dep),
        `Dockerfile 必須手動複製 ${dep} 進 runner 映像(createRequire 遞迴相依)`,
      );
      assert.ok(
        nextConfig.includes(`./${dep}`),
        `next.config.js outputFileTracingIncludes 必須包含 ./${dep}`,
      );
    }
  }
});

test('node 直接載入的 entrypoint 遞迴相依都在 Dockerfile 複製清單', () => {
  const copied = dockerfileCopiedFiles();
  // server.js 與 scripts/* 是在 runner 映像裡用 node 直接跑的,不經 Next 打包,
  // 它們 import 的每個檔案都必須實體存在於映像,也就是要在手動複製清單裡。
  const entrypoints = [...copied].filter(
    (file) => file === 'server.js' || (file.startsWith('scripts/') && file.endsWith('.mjs')),
  );
  assert.ok(entrypoints.includes('server.js'), 'Dockerfile 應複製 server.js');
  assert.ok(
    entrypoints.includes('scripts/hr-notification-worker.mjs'),
    'Dockerfile 應複製通知 worker',
  );
  for (const entrypoint of entrypoints) {
    for (const dep of collectRecursive(entrypoint)) {
      assert.ok(
        copied.has(dep),
        `${entrypoint} 的遞迴相依 ${dep} 必須在 Dockerfile 手動複製清單,否則正式映像 MODULE_NOT_FOUND`,
      );
    }
  }
});
