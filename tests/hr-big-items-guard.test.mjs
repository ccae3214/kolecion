import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

// 第一性審查第 18 項（階段一）：DDL 只由啟動 migration 負責，
// request 路徑（src/app/api）不再呼叫 ensure*Schema。
test('request 路徑不再 ensure schema', async () => {
  const base = new URL('../src/app/api/', import.meta.url);
  const files = await readdir(base, { recursive: true });
  const offenders = [];
  for (const file of files.filter(name => name.endsWith('.js'))) {
    const source = await readFile(new URL(file, base), 'utf8');
    if (/ensure[A-Za-z]*Schema\(|ensure[A-Za-z]*LogTable\(/.test(source)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

// 第一性審查第 20 項：/api/hr 只刪不加。行數與 body.type 種類設天花板，
// 新增功能請開獨立 route；要調高天花板必須先刪掉等量舊碼並在 PR 說明。
test('/api/hr 行數與 dispatch 種類不超過天花板', async () => {
  const source = await read('../src/app/api/hr/route.js');
  const lines = source.split('\n').length;
  assert.ok(lines <= 1960, `route.js ${lines} 行，超過 1960 天花板`);
  const types = new Set([...source.matchAll(/body\.type ?=== ?'([a-z-]+)'/g)].map(match => match[1]));
  assert.ok(types.size <= 35, `body.type ${types.size} 種，超過 35 天花板`);
});

// 第一性審查第 16 項：compose 映像可由環境變數指定 registry 路徑，
// 正式機 pull GHCR 指定 SHA 時不改 compose 檔。
test('compose 映像路徑可由環境變數覆寫', async () => {
  const compose = await read('../docker-compose.yml');
  assert.match(compose, /image: \$\{APP_IMAGE:-kolecion-app\}:\$\{APP_IMAGE_TAG:-latest\}/);
  assert.match(compose, /image: \$\{ACCOUNTING_BOT_IMAGE:-kolecion-accounting-bot\}:\$\{ACCOUNTING_BOT_IMAGE_TAG:-latest\}/);
});
