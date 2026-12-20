import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ttsTextKey, ttsAudioUrl, pregeneratedAudioUrl, TTS_AUDIO_MANIFEST } from '../src/lib/hr-tts-audio.js';
import { GET } from '../src/app/tts-audio/[hash]/route.js';

test('ttsTextKey 穩定且忽略多餘空白', () => {
  assert.equal(ttsTextKey('捷運'), ttsTextKey(' 捷運 '));
  assert.match(ttsTextKey('捷運'), /^[0-9a-f]{16}$/);
  assert.notEqual(ttsTextKey('媽'), ttsTextKey('麻'));
});

test('ttsAudioUrl 只在 manifest 有該文本時回傳網址', () => {
  const manifest = [ttsTextKey('捷運')];
  assert.equal(ttsAudioUrl('捷運', manifest), `/tts-audio/${ttsTextKey('捷運')}`);
  assert.equal(ttsAudioUrl('不存在的詞', manifest), null);
  assert.equal(ttsAudioUrl('', manifest), null);
});

test('manifest 內的課程詞彙有預生成語音', () => {
  assert.ok(TTS_AUDIO_MANIFEST.length > 2000);
  assert.ok(pregeneratedAudioUrl('捷運'));
  assert.ok(pregeneratedAudioUrl('請問，捷運站在哪裡？') || pregeneratedAudioUrl('謝謝'));
});

test('tts-audio route：合法 hash 回傳 MP3，不合法或不存在回 404', async () => {
  const key = TTS_AUDIO_MANIFEST[0];
  const ok = await GET(new Request('http://localhost/tts-audio/' + key), { params: Promise.resolve({ hash: key }) });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'audio/mpeg');
  const bytes = Buffer.from(await ok.arrayBuffer());
  assert.ok(bytes.length > 1000);
  const bad = await GET(new Request('http://localhost/tts-audio/xyz'), { params: Promise.resolve({ hash: 'xyz' }) });
  assert.equal(bad.status, 404);
  const missing = await GET(new Request('http://localhost/tts-audio/0000000000000000'), { params: Promise.resolve({ hash: '0000000000000000' }) });
  assert.equal(missing.status, 404);
});

test('前端朗讀優先 MP3、失敗 fallback 瀏覽器 TTS', async () => {
  const hook = await readFile(new URL('../src/lib/use-lesson-speech.js', import.meta.url), 'utf8');
  assert.match(hook, /pregeneratedAudioUrl\(item\.text\)/);
  assert.match(hook, /speakItem\(item\)/);
  const tutor = await readFile(new URL('../src/components/HrMandarinTutor.jsx', import.meta.url), 'utf8');
  assert.match(tutor, /playPregeneratedAudio/);
  assert.match(tutor, /speakBrowser/);
});
