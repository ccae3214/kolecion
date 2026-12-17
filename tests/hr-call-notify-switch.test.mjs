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

// 手機版進入對話後上方標題會收起（連同「通知」開關），所以對話框標題列要有自己的開關。
test('對話框標題列有精簡版通知開關：只在手機版、進入對話後顯示，各處開關狀態同步', async () => {
  const chat = await read('../src/components/HrChat.jsx');
  assert.ok(chat.includes('{narrow&&mobileChat&&<div className={styles.notifyHost}><HrCallNotify compact/></div>}'));
  assert.ok(chat.indexOf('<HrCallNotify compact/>') > chat.indexOf('className={styles.conversationHeader}'), '開關在對話框標題列裡');
  assert.ok(chat.includes("window.matchMedia?.('(max-width: 680px)')"), '只在手機版掛載，電腦版不會多一個同名開關');
  const chatCss = await read('../src/components/HrChat.module.css');
  assert.ok(chatCss.includes('.notifyHost{display:none;position:relative;flex:none}') && chatCss.includes('@media(max-width:680px){.notifyHost{display:block}}'));
  const source = await read('../src/components/HrCallNotify.jsx');
  assert.ok(source.includes("compact = false") && source.includes('styles.switchCompact') && source.includes('styles.feedbackCompact'));
  assert.ok(source.includes('{compact ? <><Bell size={16}') && source.includes(': t.button}<span className={styles.dot}'), '一般版的內容不變');
  assert.ok(source.includes('aria-label={compact ? t.button : undefined}'), '文字在手機版會隱藏，開關要有固定的名稱');
  assert.ok(source.includes('{!compact && subscribed && <details') && source.includes('{!compact && subscribed && <button type="button" className={styles.test}'), '測試通知與保持收到通知的說明只放在完整版，精簡版不常駐浮動視窗');
  assert.ok(source.includes('if (!compact || !message) return undefined;'), '精簡版的訊息幾秒後自動收起');
  assert.ok(source.includes("const CHANGED_EVENT = 'hr-push-changed'"));
  assert.ok(source.includes("kind === 'enable' || kind === 'disable'") && source.includes('detail: { source: self.current }'), '開啟或關閉後通知其他開關');
  assert.ok(source.includes('event.detail?.source !== self.current') && source.includes('setSubscriptionState(null)'), '自己發出的事件不處理，其他開關重新確認');
  const css = await read('../src/components/HrCallNotify.module.css');
  for (const rule of ['.switchCompact{', '.feedbackCompact{position:absolute', '@media(max-width:680px){.compactLabel{display:none}}']) assert.ok(css.includes(rule), rule);
});
