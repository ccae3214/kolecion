import test from 'node:test';
import assert from 'node:assert/strict';
import { notifyMembersWeb } from '../src/lib/hr-web-notify.js';
import { buildNoticePayload, inboxText, INBOX_KINDS } from '../src/lib/hr-inbox.js';

test('收件匣 notice kind：三語文案存取與語言挑選', () => {
  assert.ok(INBOX_KINDS.includes('notice'));
  const payload = buildNoticePayload({ zh: '標題\n內文', en: 'Title\nBody', tl: '' }, { url: '/hr', tag: 'x' });
  assert.deepEqual(Object.keys(payload.texts), ['zh', 'en']);
  assert.deepEqual(inboxText('notice', payload, 'en'), { title: 'Title', body: 'Body' });
  assert.deepEqual(inboxText('notice', payload, 'tl'), { title: '標題', body: '內文' });
});

function fakeDeps({ subs = {}, failPush = {} } = {}) {
  const inboxRows = []; const pushes = []; const mails = []; const removed = [];
  return {
    inboxRows, pushes, mails, removed,
    deps: {
      inbox: { create: async (memberId, kind, payload) => { inboxRows.push({ memberId, kind, payload }); return 1; } },
      webPush: {
        subscriptionsFor: async keys => new Map(keys.filter(k => subs[k]).map(k => [k, subs[k]])),
        sendPush: async (sub, payload) => { if (failPush[sub.endpoint]) throw Object.assign(new Error('x'), { statusCode: failPush[sub.endpoint] }); pushes.push({ endpoint: sub.endpoint, notice: JSON.parse(payload) }); },
        removeSubscription: async endpoint => { removed.push(endpoint); },
      },
      mail: async (to, text, language) => { mails.push({ to, text, language }); },
    },
  };
}
const build = language => ({ zh: '通知標題\n中文內文', en: 'Notice title\nEnglish body', tl: 'Pamagat\nNilalaman' })[language];

test('通用通知：寫收件匣＋依裝置語言推播；有推播不寄 email；重複會員只收一則', async () => {
  const { deps, inboxRows, pushes, mails } = fakeDeps({ subs: { 'member:1': [{ endpoint: 'e1', lang: 'tl' }] } });
  const sent = await notifyMembersWeb(
    [{ id: 1, role: 'worker', email: 'a@example.invalid' }, { id: 1, role: 'worker', email: 'a@example.invalid' }],
    build, { deps, tag: 'hr-test' });
  assert.equal(sent, 1);
  assert.equal(inboxRows.length, 1);
  assert.equal(inboxRows[0].kind, 'notice');
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].notice.title, 'Pamagat');
  assert.equal(pushes[0].notice.url, '/hr');
  assert.equal(mails.length, 0);
});

test('通用通知：沒開推播的人在收件匣看得到，並收到 email 備援；失效訂閱會清除', async () => {
  const { deps, inboxRows, mails, removed } = fakeDeps({
    subs: { 'member:2': [{ endpoint: 'gone', lang: 'en' }] }, failPush: { gone: 410 },
  });
  const sent = await notifyMembersWeb([{ id: 2, role: 'agency', email: 'b@example.invalid' }], build, { deps });
  assert.equal(sent, 1);
  assert.equal(inboxRows.length, 1);
  assert.deepEqual(removed, ['gone']);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].language, 'zh');
});

test('通用通知：沒有會員 id 的人只寄 email；沒有文字不發', async () => {
  const { deps, inboxRows, mails } = fakeDeps();
  assert.equal(await notifyMembersWeb([{ email: 'c@example.invalid', role: 'worker' }], build, { deps }), 1);
  assert.equal(inboxRows.length, 0);
  assert.equal(mails[0].language, 'en');
  assert.equal(await notifyMembersWeb([{ id: 3, role: 'worker' }], () => '', { deps }), 0);
});
