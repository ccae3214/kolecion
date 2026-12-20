// 預生成訓練課程語音 MP3（離線批次，內容變更後重跑）：
//   node scripts/generate-tts-audio.mjs
// 需要本機 TTS 工具 /opt/hatch/bin/tts 與 ffmpeg。設定 zh_TW、語速 85、
// 聲音 avocado_v2:vd3_vd2_brittle_fan（使用者 2026-12-20 試聽核准）。
// 產出 public/tts/<hash>.mp3.b64（base64 文字，push 工具不能推二進位）
// 與 src/lib/tts-audio-manifest.js；hash 用 src/lib/hr-tts-audio.js 的 ttsTextKey。
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import course from '../src/data/mandarin-a1-course.js';
import { parseVocabularyEntries } from '../src/lib/hr-vocabulary.js';
import { parseLessonLines } from '../src/lib/hr-learning.js';
import { ttsTextKey } from '../src/lib/hr-tts-audio.js';

const run = promisify(execFile);
const cards = JSON.parse(readFileSync(new URL('../src/lib/mandarin-a1-cards.json', import.meta.url), 'utf8')).cards;
const tutorSrc = readFileSync(new URL('../src/lib/mandarin-tutor.js', import.meta.url), 'utf8');
const templates = [...tutorSrc.matchAll(/zh: '([^']+)'/g)].map(m => m[1]);

const texts = new Set();
const add = t => { const s = String(t || '').replace(/\s+/g, ' ').trim(); if (s) texts.add(s); };
for (const unit of course) {
  for (const v of parseVocabularyEntries(unit.vocabulary)) { add(v.zh); v.examples.forEach(e => add(e.zh)); }
  parseLessonLines(unit.examples).forEach(r => add(r.zh));
  parseLessonLines(unit.dialogue, { speaker: true }).forEach(r => add(r.zh));
}
for (const c of cards) { add(c.zh); add(c.sentence?.zh); }
templates.forEach(t => add(t.replace(/____/g, '')));

const outDir = new URL('../public/tts/', import.meta.url);
mkdirSync(outDir, { recursive: true });
const list = [...texts];
let done = 0;
const failed = [];
async function one(text) {
  const key = ttsTextKey(text);
  const dest = new URL(`${key}.mp3.b64`, outDir);
  if (existsSync(dest)) { done += 1; return; }
  const raw = `/tmp/tts-${key}.mp3`;
  const small = `/tmp/tts-${key}-32k.mp3`;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await run('/opt/hatch/bin/tts', ['--text', text, '--voice', 'avocado_v2:vd3_vd2_brittle_fan', '--language', 'zh_TW', '--speed', '85', '--output', raw], { timeout: 120000 });
      await run('ffmpeg', ['-y', '-v', 'error', '-i', raw, '-ac', '1', '-ar', '22050', '-b:a', '32k', small]);
      writeFileSync(dest, readFileSync(small).toString('base64'));
      done += 1;
      if (done % 100 === 0) console.log(done, '/', list.length);
      return;
    } catch (error) {
      if (attempt === 2) failed.push({ text, error: String(error).slice(0, 200) });
      else await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
}
let i = 0;
await Promise.all(Array.from({ length: 12 }, async () => { while (i < list.length) { const t = list[i]; i += 1; await one(t); } }));
const manifest = list.filter(t => existsSync(new URL(`${ttsTextKey(t)}.mp3.b64`, outDir))).map(ttsTextKey).sort();
writeFileSync(new URL('../src/lib/tts-audio-manifest.js', import.meta.url), `// 預生成語音 manifest：scripts/generate-tts-audio.mjs 產生，勿手改。\nexport default ${JSON.stringify(manifest)};\n`);
console.log('texts', list.length, 'generated', manifest.length, 'failed', failed.length);
if (failed.length) console.log(JSON.stringify(failed.slice(0, 10), null, 1));
