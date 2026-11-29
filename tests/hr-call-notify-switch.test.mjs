import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

// 支援推播的裝置直接切換；互動與錯誤復原另由 scripts/test-hr-chat-ui.mjs 實測。
test('聊天室通知按鈕直接切換，不開設定對話框', async () => {
  const source = await read('../src/components/HrCallNotify.jsx');
  assert.ok(source.includes("role={available ? 'switch' : undefined}"));
  assert.ok(source.includes('aria-checked={available ? subscribed : undefined}'));
  assert.ok(source.includes('onClick={touchToggle}') && source.includes("subscribed ? run('disable', disable) : run('enable', enable)"));
  assert.ok(source.includes('disabled={checking || !!busy}'), '只在確認狀態或操作期間暫停切換');
  assert.ok(!source.includes('!subscribed && !config'), '讀不到伺服器設定時不能默默停用開關（Safari／Firefox 會變成點不動）');
  assert.ok(source.includes("run('test', sendTest)"), '開啟後仍可傳送測試通知');
  assert.ok(!source.includes('role="dialog"') && !source.includes('{t.disable}'));
});

test('開關狀態文字有中文、英文、Filipino', async () => {
  const core = await read('../src/lib/hr-call-notify-client-core.js');
  assert.ok(core.includes("stateOn: '開啟', stateOff: '關閉',"));
  assert.ok(core.includes("stateOn: 'On', stateOff: 'Off',"));
  assert.ok(core.includes("stateOn: 'Naka-on', stateOff: 'Naka-off',"));
  assert.equal((core.match(/stateOn:/g) || []).length, 3);
});

test('開關樣式：關閉是空心，開啟是實心綠燈；有鍵盤焦點與停用樣式', async () => {
  const css = await read('../src/components/HrCallNotify.module.css');
  for (const rule of ['.switch{', '.dot{', '.switch[aria-checked="true"] .dot{', '.switch:focus-visible', '.switch:disabled', 'min-height:44px']) assert.ok(css.includes(rule), rule);
});

test('Safari／Firefox：先要權限再讀設定、有逾時、錯誤會顯示出來', async () => {
  const source = await read('../src/components/HrCallNotify.jsx');
  assert.ok(source.indexOf('askPermission()') < source.indexOf('await loadConfig()'), '權限詢問要在使用者按下的當下發出');
  assert.ok(source.includes("withTimeout(askPermission(), 60000, 'PermissionTimeout')"));
  assert.ok(source.includes("withTimeout(registerWorker(), 20000, 'ServiceWorkerTimeout')"));
  assert.ok(source.includes('Notification.requestPermission(resolve)'), '支援舊版 Safari 的 callback 寫法');
  const core = await read('../src/lib/hr-call-notify-client-core.js');
  assert.equal((core.match(/permissionHint:/g) || []).length, 3, '中文、英文、Filipino 都要有提示');
  assert.equal((core.match(/permissionTimeout:/g) || []).length, 3);
  assert.equal((core.match(/config: '/g) || []).length, 3);
});
