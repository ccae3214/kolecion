import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIR = path.join(ROOT, 'scripts', 'mandarin-a1');
const OUTPUT_DIR = path.join(ROOT, 'content', 'mandarin-a1');
const SOURCE_FILES = [
  'units-01-05.mjs',
  'units-06-10.mjs',
  'units-11-15.mjs',
  'units-16-20.mjs',
  'units-extra.mjs',
];

const ADDITIONAL_TAIWAN_TERMS = [
  {
    zh: '站牌', pinyin: 'zhànpái', en: 'bus stop sign', tl: 'karatula ng hintuan ng bus',
    category: 'Taiwan daily life',
    example: {
      zh: '公車站牌在路口旁邊。', pinyin: 'Gōngchē zhànpái zài lùkǒu pángbiān.',
      en: 'The bus stop sign is next to the intersection.', tl: 'Nasa tabi ng kanto ang karatula ng hintuan ng bus.',
    },
  },
  {
    zh: '月台', pinyin: 'yuètái', en: 'platform (train or MRT)', tl: 'plataporma',
    category: 'Taiwan daily life',
    example: {
      zh: '請在月台等捷運。', pinyin: 'Qǐng zài yuètái děng jiéyùn.',
      en: 'Please wait for the MRT on the platform.', tl: 'Maghintay po ng MRT sa plataporma.',
    },
  },
  {
    zh: '騎樓', pinyin: 'qílóu', en: 'covered sidewalk (Taiwan)', tl: 'bangketang may bubong',
    category: 'Taiwan daily life',
    example: {
      zh: '下雨時可以走騎樓。', pinyin: 'Xiàyǔ shí kěyǐ zǒu qílóu.',
      en: 'When it rains, you can walk under the covered sidewalk.', tl: 'Kapag umuulan, puwede kang maglakad sa bangketang may bubong.',
    },
  },
  {
    zh: '休息日', pinyin: 'xiūxírì', en: 'day off', tl: 'araw ng pahinga',
    category: 'Taiwan daily life',
    example: {
      zh: '我的休息日是星期天。', pinyin: 'Wǒ de xiūxírì shì xīngqítiān.',
      en: 'My day off is Sunday.', tl: 'Linggo ang araw ng pahinga ko.',
    },
  },
  {
    zh: '轉乘', pinyin: 'zhuǎnchéng', en: 'to transfer (between vehicles)', tl: 'lumipat ng sasakyan o tren',
    category: 'Taiwan daily life',
    example: {
      zh: '我在台北車站轉乘捷運。', pinyin: 'Wǒ zài Táiběi chēzhàn zhuǎnchéng jiéyùn.',
      en: 'I transfer to the MRT at Taipei Main Station.', tl: 'Lilipat ako sa MRT sa Taipei Main Station.',
    },
  },
];

const parseLines = (value, expectedColumns) => String(value || '')
  .split(/\r?\n/)
  .map(line => line.trim())
  .filter(Boolean)
  .map((line, index) => {
    const columns = line.split('|').map(column => column.trim());
    if (columns.length < expectedColumns || columns.slice(0, expectedColumns).some(column => !column)) {
      throw new Error(`Invalid ${expectedColumns}-column source row ${index + 1}: ${line}`);
    }
    return columns;
  });

const stableId = (zh, pinyin) => `zh-${createHash('sha1').update(`${zh}|${pinyin}`).digest('hex').slice(0, 12)}`;
const csvCell = value => `"${String(value ?? '').replaceAll('"', '""')}"`;

const practiceSentence = (entry, index, suffix = '') => {
  const meaning = entry.tl.split(/[;；]/)[0].replace(/\s*\([^)]*\)/g, '').trim();
  const pinyin = entry.pinyin.trim();
  const forms = [
    {
      zh: `今天我學了「${entry.zh}」這個詞。`,
      pinyin: `Jīntiān wǒ xué le “${pinyin}” zhège cí.`,
      en: `Today I learned the word “${entry.en}.”`,
      tl: `Ngayon ko natutuhan ang salitang “${meaning}.”`,
    },
    {
      zh: `老師教我們「${entry.zh}」的用法。`,
      pinyin: `Lǎoshī jiāo wǒmen “${pinyin}” de yòngfǎ.`,
      en: `The teacher taught us how to use “${entry.en}.”`,
      tl: `Itinuro sa amin ng guro kung paano gamitin ang salitang “${meaning}.”`,
    },
    {
      zh: `我現在知道「${entry.zh}」的意思了。`,
      pinyin: `Wǒ xiànzài zhīdào “${pinyin}” de yìsi le.`,
      en: `Now I know what “${entry.en}” means.`,
      tl: `Alam ko na ngayon ang ibig sabihin ng “${meaning}.”`,
    },
    {
      zh: `請問，「${entry.zh}」是什麼意思？`,
      pinyin: `Qǐngwèn, “${pinyin}” shì shénme yìsi?`,
      en: `Excuse me, what does “${entry.en}” mean?`,
      tl: `Ano po ang ibig sabihin ng “${meaning}”?`,
    },
    {
      zh: `我會用「${entry.zh}」造句了。`,
      pinyin: `Wǒ huì yòng “${pinyin}” zàojù le.`,
      en: `I can make a sentence with “${entry.en}” now.`,
      tl: `Magagamit ko na ang salitang “${meaning}” sa pangungusap.`,
    },
  ];
  return {
    id: `ex-${createHash('sha1').update(`practice|${entry.id}|${suffix}`).digest('hex').slice(0, 12)}`,
    ...forms[index % forms.length],
    source: 'generated-vocabulary-practice', sourceUnit: entry.sourceUnit,
    targetTermId: entry.id, reviewStatus: 'needs-native-speaker-review',
  };
};

async function main() {
  const units = [];
  for (const file of SOURCE_FILES) {
    const { default: sourceUnits } = await import(pathToFileURL(path.join(SOURCE_DIR, file)));
    units.push(...sourceUnits);
  }

  const vocabulary = [];
  const examples = [];
  const seen = new Map();

  for (const unit of units) {
    for (const [zh, pinyin, en, tl] of parseLines(unit.vocabulary, 4)) {
      const existing = seen.get(zh);
      if (existing) {
        if (existing.pinyin !== pinyin || existing.en !== en || existing.tl !== tl) {
          throw new Error(`Conflicting duplicate vocabulary entry: ${zh}`);
        }
        continue;
      }
      const entry = {
        id: stableId(zh, pinyin), zh, pinyin, en, tl,
        source: 'course-unit', sourceUnit: Number(unit.position),
        category: unit.category_en || '', examples: [],
      };
      seen.set(zh, entry);
      vocabulary.push(entry);
    }

    for (const [zh, pinyin, en, tl] of parseLines(unit.examples, 4)) {
      examples.push({
        id: `ex-${createHash('sha1').update(`${unit.position}|${zh}|${pinyin}`).digest('hex').slice(0, 12)}`,
        zh, pinyin, en, tl, source: 'course-unit', sourceUnit: Number(unit.position),
        reviewStatus: 'existing-course-content',
      });
    }
  }

  for (const term of ADDITIONAL_TAIWAN_TERMS) {
    if (seen.has(term.zh)) throw new Error(`Additional Taiwan term already exists: ${term.zh}`);
    const entry = {
      id: stableId(term.zh, term.pinyin), zh: term.zh, pinyin: term.pinyin,
      en: term.en, tl: term.tl, source: 'taiwan-standard-addition',
      sourceUnit: null, category: term.category, examples: [],
    };
    seen.set(term.zh, entry);
    vocabulary.push(entry);
    examples.push({
      id: `ex-${createHash('sha1').update(`taiwan|${term.example.zh}`).digest('hex').slice(0, 12)}`,
      ...term.example, source: 'taiwan-standard-addition', sourceUnit: null,
      targetTermId: entry.id, reviewStatus: 'new-curated-content',
    });
  }

  const examIndex = new Map();
  for (const example of examples) {
    if (example.targetTermId) continue;
    const sourceUnit = units.find(unit => Number(unit.position) === example.sourceUnit);
    for (const [zh] of parseLines(sourceUnit.vocabulary, 4)) {
      if (zh.length > 1 && example.zh.includes(zh) && seen.has(zh)) examIndex.set(seen.get(zh).id, example.id);
    }
  }
  const coveredTermIds = new Set();
  for (const entry of vocabulary) {
    const exampleId = examIndex.get(entry.id);
    if (exampleId) {
      entry.examples.push(exampleId);
      coveredTermIds.add(entry.id);
    }
  }

  const missingEntries = vocabulary.filter(entry => !coveredTermIds.has(entry.id));
  const extraExamplesNeeded = 1000 - examples.length - missingEntries.length;
  if (extraExamplesNeeded < 0) {
    throw new Error(`Source already has too many examples to reach exactly 1,000: ${examples.length}`);
  }
  const generatedEntries = [
    ...missingEntries,
    ...vocabulary.filter(entry => coveredTermIds.has(entry.id)).slice(0, extraExamplesNeeded),
  ];
  generatedEntries.forEach((entry, index) => {
    const example = practiceSentence(entry, index, entry.examples.length ? 'additional' : 'first');
    entry.examples.push(example.id);
    examples.push(example);
  });

  if (vocabulary.length !== 1000) {
    throw new Error(`Expected exactly 1,000 vocabulary entries; got ${vocabulary.length}`);
  }
  if (examples.length !== 1000 || vocabulary.some(entry => !entry.examples.length)) {
    throw new Error(`Expected 1,000 example sentences and at least one per word; got ${examples.length}`);
  }

  const audioManifest = [
    ...vocabulary.map(entry => ({
      utteranceId: `word-${entry.id}`, termId: entry.id, kind: 'word',
      zh: entry.zh, pinyin: entry.pinyin, language: 'zh-TW',
      normal: `audio/mandarin-a1/normal/words/${entry.id}.wav`,
      slow: `audio/mandarin-a1/slow/words/${entry.id}.wav`,
    })),
    ...examples.map(example => ({
      utteranceId: example.id, termId: example.targetTermId || null, kind: 'sentence',
      zh: example.zh, pinyin: example.pinyin, language: 'zh-TW',
      sourceUnit: example.sourceUnit,
      normal: `audio/mandarin-a1/normal/sentences/${example.id}.wav`,
      slow: `audio/mandarin-a1/slow/sentences/${example.id}.wav`,
    })),
  ];

  const metadata = {
    schemaVersion: 1,
    language: { zh: 'zh-TW', tl: 'fil', tlLabel: 'Tagalog' },
    generatedAt: new Date().toISOString(),
    counts: {
      vocabulary: vocabulary.length,
      sourceVocabulary: vocabulary.filter(entry => entry.source === 'course-unit').length,
      taiwanStandardAdditions: vocabulary.filter(entry => entry.source === 'taiwan-standard-addition').length,
      exampleSentences: examples.length,
      vocabularyEntriesWithExample: vocabulary.filter(entry => entry.examples.length).length,
      vocabularyEntriesMissingExample: vocabulary.filter(entry => !entry.examples.length).length,
      generatedExamples: examples.filter(example => example.source === 'generated-vocabulary-practice').length,
      examplesNeedingNativeSpeakerReview: examples.filter(example => example.reviewStatus === 'needs-native-speaker-review').length,
      ttsUtterances: audioManifest.length,
      expectedAudioFilesAtTwoSpeeds: audioManifest.length * 2,
    },
    vocabulary,
    examples,
  };

  await mkdir(OUTPUT_DIR, { recursive: true });
  await writeFile(path.join(OUTPUT_DIR, 'vocabulary-master.json'), `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');
  const csvColumns = ['id', 'zh', 'pinyin', 'en', 'tl', 'source', 'sourceUnit', 'category', 'exampleIds'];
  const csv = [
    csvColumns.join(','),
    ...vocabulary.map(entry => csvColumns.map(column => csvCell(column === 'exampleIds' ? entry.examples.join(';') : entry[column])).join(',')),
  ].join('\n');
  await writeFile(path.join(OUTPUT_DIR, 'vocabulary-master.csv'), `${csv}\n`, 'utf8');
  const exampleColumns = ['id', 'targetTermId', 'zh', 'pinyin', 'en', 'tl', 'source', 'sourceUnit', 'reviewStatus'];
  const examplesCsv = [
    exampleColumns.join(','),
    ...examples.map(example => exampleColumns.map(column => csvCell(example[column])).join(',')),
  ].join('\n');
  await writeFile(path.join(OUTPUT_DIR, 'example-review.csv'), `${examplesCsv}\n`, 'utf8');
  await writeFile(path.join(OUTPUT_DIR, 'tts-manifest.json'), `${JSON.stringify({ schemaVersion: 1, items: audioManifest }, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify(metadata.counts, null, 2));
  console.log(`Wrote ${path.relative(ROOT, path.join(OUTPUT_DIR, 'vocabulary-master.json'))}`);
  console.log(`Wrote ${path.relative(ROOT, path.join(OUTPUT_DIR, 'vocabulary-master.csv'))}`);
  console.log(`Wrote ${path.relative(ROOT, path.join(OUTPUT_DIR, 'example-review.csv'))}`);
  console.log(`Wrote ${path.relative(ROOT, path.join(OUTPUT_DIR, 'tts-manifest.json'))}`);
}

main().catch(error => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
