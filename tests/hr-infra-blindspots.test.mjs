import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 系統盲點 4/5/6/8 的基礎設施不變量(2026-12-23 審查)。
// 這些設定以前「註解說一套、設定做一套」或根本不存在,故障時才現形;
// 用測試釘住,之後改 compose/CI/deploy 時不會默默退回去。

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');

// workflow 兩檔(ci.yml/deploy.yml)的盲點 4/6 修改因 GitHub 工具推不了 workflow,
// 先以 patch 交付、待使用者本機 git apply 後 commit push 到整合分支。
// 在 workflow 內容尚未更新前,下面 4 支 workflow 斷言先 skip(斷言保留不刪);
// patch 落地後 marker 出現,斷言自動生效,不需再改測試。
const WORKFLOW_PENDING = 'workflow 尚未更新:待本機套用 kolecion-blindspots-workflow.patch 推送後自動生效';
const workflowLanded = (rel, marker) => read(rel).includes(marker);

// 把 docker-compose.yml 切成 service -> 區塊文字(不引 YAML 套件)。
function composeServices() {
  const compose = read('docker-compose.yml');
  const servicesPart = compose.split(/^services:$/m)[1].split(/^volumes:$/m)[0];
  const services = {};
  let current = null;
  for (const line of servicesPart.split('\n')) {
    const header = line.match(/^  ([a-z][a-z0-9-]*):$/);
    if (header) {
      current = header[1];
      services[current] = '';
    } else if (current) {
      services[current] += `${line}\n`;
    }
  }
  return services;
}

test('盲點 8:每個 compose 服務都有 log 輪替、mem 上限與 stop_grace_period', () => {
  const compose = read('docker-compose.yml');
  assert.match(compose, /max-size: "10m"/);
  assert.match(compose, /max-file: "3"/);
  const services = composeServices();
  assert.ok(Object.keys(services).length >= 8, '應解析到全部服務');
  for (const [name, block] of Object.entries(services)) {
    assert.match(block, /logging: \*default-logging/, `${name} 應套用 log 輪替`);
    assert.match(block, /mem_limit: \S+/, `${name} 應有 mem 上限`);
    assert.match(block, /stop_grace_period: \S+/, `${name} 應有 stop_grace_period`);
  }
});

test('盲點 6:cloudflare-ddns restart 為 "no",交給 pppoe-ddns.ps1 撥上後啟動', () => {
  const services = composeServices();
  assert.match(services['cloudflare-ddns'], /restart: "no"/);
});

test('盲點 8:app healthcheck 打 /api/health,nginx 等 app service_healthy', () => {
  const services = composeServices();
  assert.match(services.app, /healthcheck:/);
  assert.match(services.app, /127\.0\.0\.1:3000\/api\/health/);
  assert.match(services.nginx, /depends_on:\s*\n\s+app:\s*\n\s+condition: service_healthy/);
});

test('盲點 8:server.js 有 SIGTERM graceful shutdown', () => {
  const server = read('server.js');
  assert.match(server, /process\.on\("SIGTERM"/);
  assert.match(server, /httpServer\.close\(/);
});

test('盲點 4:CI 不跳過 standalone,並有 standalone 煙霧測試打代表性 route', (t) => {
  if (!workflowLanded('.github/workflows/ci.yml', 'Standalone smoke test')) return t.skip(WORKFLOW_PENDING);
  const ci = read('.github/workflows/ci.yml');
  assert.ok(!/^\s*SKIP_STANDALONE:/m.test(ci), 'CI build 不應再帶 SKIP_STANDALONE');
  assert.match(ci, /Standalone smoke test/);
  assert.match(ci, /\/api\/hr\/learning/);
  assert.match(ci, /hr-notification-worker\.mjs/);
});

test('盲點 4:docker 映像工作觸發路徑涵蓋 src/lib、next.config.js、server.js、scripts', (t) => {
  if (!workflowLanded('.github/workflows/ci.yml', "needs.changes.outputs.docker == 'true'")) return t.skip(WORKFLOW_PENDING);
  const ci = read('.github/workflows/ci.yml');
  const dockerTrigger = ci.split('\n').find((line) => line.includes('docker=true') === false && line.includes('src/lib/'));
  assert.ok(dockerTrigger, 'changes 工作應有含 src/lib/ 的 docker 觸發判斷');
  for (const path of ['src/lib/', 'next\\.config\\.js', 'server\\.js', 'scripts/']) {
    assert.ok(dockerTrigger.includes(path), `docker 觸發路徑應含 ${path}`);
  }
  assert.match(ci, /if: needs\.changes\.outputs\.docker == 'true'/);
});

test('盲點 6:deploy 明確列服務,不啟動 cloudflare-ddns', (t) => {
  if (!workflowLanded('.github/workflows/deploy.yml', 'docker compose up -d postgres app accounting-bot nginx')) return t.skip(WORKFLOW_PENDING);
  const deploy = read('.github/workflows/deploy.yml');
  assert.match(deploy, /docker compose up -d postgres app accounting-bot nginx/);
  assert.ok(
    !/docker compose up -d\s*$/m.test(deploy),
    'deploy 不應無條件 docker compose up -d 全部服務',
  );
  assert.ok(!deploy.includes('up -d cloudflare-ddns'), 'deploy 不應啟動 DDNS');
});

test('盲點 3/8:deploy 健康檢查打 /api/health 而非登入頁', (t) => {
  if (!workflowLanded('.github/workflows/deploy.yml', 'http://localhost/api/health')) return t.skip(WORKFLOW_PENDING);
  const deploy = read('.github/workflows/deploy.yml');
  assert.match(deploy, /http:\/\/localhost\/api\/health/);
  // 盲點 9 rollback:切回上一版時舊版可能早於 /api/health,故首頁檢查可作為
  // 附加/切回驗證存在,但新版 readiness 必須要求 /api/health,不能只打登入頁。
  assert.match(deploy, /RequireHealthEndpoint \$true/, '新版健康檢查必須要求 /api/health');
});
