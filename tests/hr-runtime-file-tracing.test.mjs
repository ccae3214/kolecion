import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

// 2026-12-23 正式站 MODULE_NOT_FOUND: /app/src/lib/hr-tc-quiz-review.js
// 該檔以 createRequire 載 JSON,webpack 將它留待 runtime 外部載入,
// Next standalone 追蹤沒包進 Docker 映像,learning route 一載入就掛,
// 學員讀不到學習內容。CI build 用 SKIP_STANDALONE,抓不到這類漏檔。
// 防漏:凡 src/lib 內使用 createRequire 的檔案,其本身與它以相對路徑
// import/require 的檔案,都必須同時出現在 Dockerfile 手動複製清單與
// next.config.js outputFileTracingIncludes 中。

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');

test('createRequire 的 lib 檔與其相依檔都有包進正式映像', () => {
  const dockerfile = read('Dockerfile');
  const nextConfig = read('next.config.js');
  const libFiles = readdirSync(new URL('src/lib/', root)).filter((f) => f.endsWith('.js'));
  const runtimeLoaded = libFiles.filter((f) => read(`src/lib/${f}`).includes('createRequire'));
  assert.ok(runtimeLoaded.length > 0, '應至少有 hr-tc-quiz-review.js 使用 createRequire');
  for (const file of runtimeLoaded) {
    const source = read(`src/lib/${file}`);
    const deps = new Set([file]);
    for (const match of source.matchAll(/(?:from\s+|require\(|createRequire\([^)]*\)\()\s*['"]\.\/([\w.-]+)['"]/g)) {
      deps.add(match[1]);
    }
    for (const dep of deps) {
      assert.ok(existsSync(new URL(`src/lib/${dep}`, root)), `src/lib/${dep} 應存在於 repo`);
      assert.ok(
        dockerfile.includes(`/app/src/lib/${dep} ./src/lib/${dep}`),
        `Dockerfile 必須手動複製 src/lib/${dep} 進 runner 映像`,
      );
      assert.ok(
        nextConfig.includes(`./src/lib/${dep}`),
        `next.config.js outputFileTracingIncludes 必須包含 ./src/lib/${dep}`,
      );
    }
  }
});
