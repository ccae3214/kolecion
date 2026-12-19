import test from 'node:test';
import assert from 'node:assert/strict';
import { sendLineAnnouncementOnce, ANNOUNCEMENT_MESSAGES } from '../src/lib/hr-line-announcement.js';

const fakeDb = (claimed = true) => {
  const calls = [];
  return { calls, query: async sql => { calls.push(sql); return { rows: claimed && sql.startsWith('INSERT') ? [{ key: 'x' }] : [] }; } };
};

test('第一次啟動廣播三語公告給所有 LINE 好友', async () => {
  let sent = null;
  const fetchImpl = async (url, options) => { sent = { url, body: JSON.parse(options.body) }; return { ok: true, status: 200 }; };
  const result = await sendLineAnnouncementOnce({ token: 'token', fetchImpl, db: fakeDb() });
  assert.deepEqual(result, { sent: true });
  assert.equal(sent.url, 'https://api.line.me/v2/bot/message/broadcast');
  assert.equal(sent.body.messages.length, 3);
  assert.match(sent.body.messages[0].text, /kolecion\.cc/);
  assert.equal(ANNOUNCEMENT_MESSAGES.length, 3);
});

test('已送過就不重複廣播；沒 token 略過；廣播失敗會清掉記錄下次重試', async () => {
  let called = 0;
  const fetchImpl = async () => { called += 1; return { ok: true, status: 200 }; };
  assert.deepEqual(await sendLineAnnouncementOnce({ token: 'token', fetchImpl, db: fakeDb(false) }), { skipped: 'already_sent' });
  assert.equal(called, 0);
  assert.deepEqual(await sendLineAnnouncementOnce({ token: '', fetchImpl, db: fakeDb() }), { skipped: 'no_token' });
  const db = fakeDb();
  await assert.rejects(sendLineAnnouncementOnce({ token: 'token', fetchImpl: async () => ({ ok: false, status: 500 }), db }), /line_broadcast_failed_500/);
  assert.ok(db.calls.some(sql => sql.startsWith('DELETE')));
});

test('自動回覆的 5 張圖文步驟指向 kolecion.cc', async () => {
  const { GUIDE_IMAGE_MESSAGES } = await import('../src/lib/hr-line-announcement.js');
  assert.equal(GUIDE_IMAGE_MESSAGES.length, 5);
  for (const [i, m] of GUIDE_IMAGE_MESSAGES.entries()) {
    assert.equal(m.type, 'image');
    assert.equal(m.originalContentUrl, `https://kolecion.cc/guide-img/${i + 1}`);
  }
});
