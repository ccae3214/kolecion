import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

// 在假的 Service Worker 環境執行 public/hr-push-sw.js，取出 pushsubscriptionchange 的處理函式。
async function loadWorker({ oldSubscription, newSubscription, fetchImpl }) {
  const listeners = {};
  const calls = { subscribe: [], fetch: [] };
  const self = {
    navigator: { userAgent: 'Mozilla/5.0 Firefox/130.0' },
    location: { origin: 'https://example.test' },
    addEventListener: (name, handler) => { listeners[name] = handler; },
    skipWaiting() {}, clients: { claim() {}, matchAll: async () => [] },
    registration: { pushManager: { getSubscription: async () => oldSubscription || null, subscribe: async options => { calls.subscribe.push(options); return newSubscription; } }, showNotification: async () => {} },
  };
  const context = vm.createContext({ self, URL, Uint8Array, atob, console, fetch: async (url, init) => { calls.fetch.push({ url, init }); return fetchImpl(url, init); } });
  vm.runInContext(await read('../public/hr-push-sw.js'), context);
  return { listeners, calls };
}

const subscriptionOf = endpoint => ({ endpoint, toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }) });
const run = async (listeners, event) => { let pending; listeners.pushsubscriptionchange({ ...event, waitUntil: promise => { pending = promise; } }); await pending; };

test('訂閱被瀏覽器換掉時，Service Worker 重新訂閱並把新網址連同舊網址交給伺服器', async () => {
  const key = new Uint8Array([1, 2, 3]);
  const { listeners, calls } = await loadWorker({
    oldSubscription: { endpoint: 'https://old.example/1', options: { applicationServerKey: key.buffer } },
    newSubscription: subscriptionOf('https://new.example/2'),
    fetchImpl: async () => ({ ok: true, json: async () => ({}) }),
  });
  await run(listeners, { oldSubscription: { endpoint: 'https://old.example/1', options: { applicationServerKey: key.buffer } } });
  assert.equal(calls.subscribe.length, 1);
  assert.equal(calls.subscribe[0].userVisibleOnly, true);
  assert.equal(calls.fetch.length, 1);
  const body = JSON.parse(calls.fetch[0].init.body);
  assert.equal(calls.fetch[0].init.method, 'POST');
  assert.equal(body.type, 'subscribe');
  assert.equal(body.subscription.endpoint, 'https://new.example/2');
  assert.equal(body.oldEndpoint, 'https://old.example/1');
});

test('瀏覽器已經幫忙訂好新的（newSubscription）時不重複訂閱；失敗不會丟出錯誤', async () => {
  const done = await loadWorker({ newSubscription: subscriptionOf('https://new.example/3'), fetchImpl: async () => ({ ok: true }) });
  await run(done.listeners, { oldSubscription: { endpoint: 'https://old.example/1' }, newSubscription: subscriptionOf('https://new.example/3') });
  assert.equal(done.calls.subscribe.length, 0);
  assert.equal(JSON.parse(done.calls.fetch[0].init.body).subscription.endpoint, 'https://new.example/3');
  const broken = await loadWorker({ newSubscription: subscriptionOf('https://new.example/4'), fetchImpl: async () => { throw new Error('offline'); } });
  await run(broken.listeners, { oldSubscription: { endpoint: 'https://old.example/1' }, newSubscription: subscriptionOf('https://new.example/4') });
});

test('伺服器：換訂閱時沿用舊裝置的語言並刪掉舊網址', async () => {
  const route = await read('../src/app/api/hr/push/route.js');
  assert.ok(route.includes('replaceSubscription(who.key,body.oldEndpoint,subscription,meta)'));
  const store = await read('../src/lib/hr-call-notify-store.js');
  assert.ok(store.includes('export async function replaceSubscription('));
  assert.ok(store.includes('SELECT lang FROM hr_push_subscriptions WHERE endpoint=$1 AND member_key=$2'), '只能換自己名下的舊訂閱');
  assert.ok(store.includes('await deleteSubscription(memberKey, oldEndpoint)'));
});

test('頁面：開過通知的裝置在訂閱消失時自動補訂閱，回到前景會再確認，使用者關閉後不再補', async () => {
  const source = await read('../src/components/HrCallNotify.jsx');
  assert.ok(source.includes("const WANT_KEY = 'hr-push-wanted'"));
  assert.ok(source.includes('async function syncSubscription('));
  assert.ok(source.includes("document.addEventListener('visibilitychange', onVisible)"));
  assert.ok(source.includes('rememberPush(false)'), '關閉通知要清掉「想要通知」的記錄');
  assert.ok(source.indexOf('Notification.requestPermission') < source.indexOf('async function syncSubscription') || !source.slice(source.indexOf('async function syncSubscription'), source.indexOf('export default function')).includes('requestPermission'), '自動補訂閱不能跳權限詢問');
});

test('通知開啟後顯示「怎麼保持收得到通知」，中文、英文、Filipino 都有', async () => {
  const core = await read('../src/lib/hr-call-notify-client-core.js');
  assert.equal((core.match(/keep: \{ title:/g) || []).length, 3);
  const component = await read('../src/components/HrCallNotify.jsx');
  assert.ok(component.includes('{!compact && subscribed && <details className={styles.keep}>') && component.includes('t.keep.steps.map'));
  const { NOTIFY_COPY } = await import('../src/lib/hr-call-notify-client-core.js');
  for (const lang of ['zh', 'en', 'tl']) assert.equal(NOTIFY_COPY[lang].keep.steps.length, 5, lang);
  assert.notEqual(NOTIFY_COPY.tl.keep.title, NOTIFY_COPY.en.keep.title);
});
