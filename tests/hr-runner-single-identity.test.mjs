import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

// 第一性審查第 14 項：runner 只留一種啟動方式、一個身分，防漂移。
test('compose 不再有 Linux runner profile 與 docker.sock', async () => {
  const compose = await read('../docker-compose.yml');
  assert.doesNotMatch(compose, /profiles:\s*\["runner"\]/);
  assert.doesNotMatch(compose, /docker\.sock/);
  assert.doesNotMatch(compose, /runner_work/);
});

test('pppoe 腳本不再啟動 runner', async () => {
  const script = await read('../scripts/windows/pppoe-ddns.ps1');
  assert.doesNotMatch(script, /Start-Runner/);
  assert.doesNotMatch(script, /run\.cmd/);
});

test('deploy 只派 Windows self-hosted runner', async () => {
  const deploy = await read('../.github/workflows/deploy.yml');
  assert.match(deploy, /runs-on: \[self-hosted, Windows, X64\]/);
});
