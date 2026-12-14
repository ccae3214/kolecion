// 由 content/mandarin-a1/vocabulary-master.json 產生前端字卡資料
// src/lib/mandarin-a1-cards.json。
//
// 用法：node scripts/build-mandarin-a1-cards.mjs
// 更新 1000 單內容後重新執行，字卡／複習／測驗／模擬考都會同步。
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const masterPath = path.join(root, 'content', 'mandarin-a1', 'vocabulary-master.json');
const outPath = path.join(root, 'src', 'lib', 'mandarin-a1-cards.json');

function fail(message) {
  console.error(`[mandarin-cards] ${message}`);
  process.exit(1);
}

const master = JSON.parse(fs.readFileSync(masterPath, 'utf8'));
const vocab = master.vocabulary;
const examples = master.examples;

if (!Array.isArray(vocab) || vocab.length === 0) fail('vocabulary-master.json: vocabulary must be a non-empty array');
if (!Array.isArray(examples) || examples.length === 0) fail('vocabulary-master.json: examples must be a non-empty array');

const exById = new Map(examples.map((ex) => [ex.id, ex]));
const seenIds = new Set();
const seenZh = new Set();
const cards = [];
const missingExample = [];
let fallbackSentence = 0;

for (const v of vocab) {
  if (!v.id || !v.zh) fail(`vocabulary entry missing id/zh: ${JSON.stringify(v).slice(0, 80)}`);
  if (seenIds.has(v.id)) fail(`duplicate vocabulary id: ${v.id}`);
  if (seenZh.has(v.zh)) fail(`duplicate Chinese term: ${v.zh}`);
  seenIds.add(v.id);
  seenZh.add(v.zh);

  const linked = (v.examples || []).map((id) => exById.get(id)).filter(Boolean);
  const ex = linked[0] || null;
  if (!ex) {
    missingExample.push(v.id);
    fallbackSentence += 1;
  }

  const sentence = ex
    ? {
        zh: ex.zh,
        pinyin: ex.pinyin,
        en: ex.en,
        tl: ex.tl,
        reviewStatus: ex.reviewStatus,
        noteEn: ex.noteEn || '',
        noteTl: ex.noteTl || '',
      }
    : {
        zh: v.zh,
        pinyin: v.pinyin,
        en: v.en,
        tl: v.tl,
        reviewStatus: v.reviewStatus,
        noteEn: '',
        noteTl: '',
      };

  cards.push({
    id: v.id,
    level: 'A1',
    zh: v.zh,
    pinyin: v.pinyin,
    en: v.en,
    tl: v.tl,
    category: v.category || '',
    scene: v.category || '',
    noteEn: v.noteEn || '',
    noteTl: v.noteTl || '',
    reviewStatus: v.reviewStatus || '',
    sourceUnit: Number(v.sourceUnit) || 0,
    sentence,
  });
}

const payload = {
  generatedAt: master.generatedAt || new Date().toISOString(),
  source: 'content/mandarin-a1/vocabulary-master.json',
  count: cards.length,
  cards,
};

fs.writeFileSync(outPath, `${JSON.stringify(payload)}\n`, 'utf8');

console.log(`[mandarin-cards] wrote ${cards.length} cards -> ${path.relative(root, outPath)}`);
if (missingExample.length) {
  console.warn(`[mandarin-cards] ${missingExample.length} words had no linked example; used the word as fallback sentence:`);
  for (const id of missingExample.slice(0, 10)) console.warn(`  - ${id}`);
}
if (master.counts && master.counts.vocabulary !== cards.length) {
  console.warn(`[mandarin-cards] master counts.vocabulary=${master.counts.vocabulary} but generated ${cards.length}`);
}
