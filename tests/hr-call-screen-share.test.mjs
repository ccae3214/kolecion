import test from 'node:test';
import assert from 'node:assert/strict';
import { CallClient, normalizeMedia } from '../src/lib/hr-call-client.js';
import { cleanMedia } from '../src/lib/hr-call-signaling.js';

const fakeTrack = () => ({ kind: 'video', enabled: true, stopped: false, stop() { this.stopped = true; } });
function makeClient(getDisplayMedia) {
  const sent = [];
  const client = new CallClient({ api: async () => ({}), wsUrl: () => '', env: { navigator: { mediaDevices: { getDisplayMedia } } } });
  client.call = { phase: 'active' };
  client.localStream = { getTracks: () => [], getVideoTracks: () => [], getAudioTracks: () => [] };
  client.ws = { send: text => sent.push(JSON.parse(text)) };
  client.wsReady = true;
  return { client, sent };
}

test('螢幕分享狀態只在分享時出現在 media 欄位', () => {
  assert.deepEqual(cleanMedia({ mic: 'on', screen: 'on' }, false), { mic: 'on', cam: 'none', speaker: 'on', screen: 'on' });
  assert.equal('screen' in cleanMedia({ screen: 'yes' }, false), false);
  assert.equal(normalizeMedia({ screen: 'on' }).screen, 'on');
  assert.equal('screen' in normalizeMedia({ screen: 1 }), false);
});

test('開始與停止分享：同步狀態給其他人，並停掉螢幕的 track', async () => {
  const track = fakeTrack();
  const { client, sent } = makeClient(async () => ({ getVideoTracks: () => [track], getTracks: () => [track] }));
  assert.equal(client.snapshot().call.canShareScreen, true);
  await client.toggleScreenShare();
  assert.equal(client.snapshot().call.screenSharing, true);
  assert.equal(sent.at(-1).media.screen, 'on');
  track.onended(); // 使用者按瀏覽器的「停止分享」
  await new Promise(done => setTimeout(done, 0));
  assert.equal(client.snapshot().call.screenSharing, false);
  assert.equal(track.stopped, true);
  assert.equal('screen' in sent.at(-1).media, false);
});

test('取消選擇畫面不會出現錯誤提示，其他錯誤會', async () => {
  const cancel = makeClient(async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); });
  await cancel.client.toggleScreenShare();
  assert.equal(cancel.client.notice, null);
  const broken = makeClient(async () => { throw Object.assign(new Error('x'), { name: 'NotReadableError' }); });
  await broken.client.toggleScreenShare();
  assert.deepEqual(broken.client.notice, { type: 'screen-failed' });
});

test('掛斷時會停掉分享中的螢幕', async () => {
  const track = fakeTrack();
  const { client } = makeClient(async () => ({ getVideoTracks: () => [track], getTracks: () => [track] }));
  await client.toggleScreenShare();
  client.leave({ silent: true });
  assert.equal(track.stopped, true);
  assert.equal(client.screenTrack, null);
});

test('瀏覽器不支援 getDisplayMedia（手機）時不提供分享', () => {
  const { client } = makeClient(undefined);
  assert.equal(client.snapshot().call.canShareScreen, false);
});
