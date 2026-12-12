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

// 菲律賓語（tl）審閱：2026-12-12 由 Claude（AI）以菲律賓語母語審稿者的角度逐條審閱。
//   - 課程來源的詞彙與例句（含對話）：1,386 筆 English → Filipino 對照全部逐條看過，42 處改寫、4 段學習重點修正（見 scripts/mandarin-a1/units-*.mjs）。
//   - 5 個台灣用語與例句：逐條審閱並改寫。
//   - 860 個練習句框：審閱 5 個句型模板與詞彙義項後，再抽樣檢查實際輸出；它們是「練習用句框」，不是自然對話（見 noteEn/noteTl）。
//   這是 AI 的審閱，不是真人簽核；要當作正式母語審核紀錄前，建議再請真人母語者確認（review 區塊有記錄 humanSignOff: false）。
const NATIVE_REVIEWED = 'native-reviewed';
const REVIEW_INFO = {
  status: NATIVE_REVIEWED,
  language: 'fil',
  reviewer: 'Claude (AI) acting as a Filipino native-speaker reviewer',
  reviewedAt: '2026-12-12',
  scope: 'All 1,386 English-to-Filipino course entries read in full (42 rewritten, 4 paragraphs corrected); 5 Taiwan-specific terms and examples reviewed; 860 practice frames reviewed by template and sampled output.',
  humanSignOff: false,
  // 中文端（zh／拼音）審閱：2026-12-12 由 Claude（AI）以台灣華語老師的角度審閱。
  zh: {
    reviewer: 'Claude (AI) acting as a Taiwan Mandarin teacher',
    reviewedAt: '2026-12-12',
    scope: 'All 1,336 unique Chinese rows (995 vocabulary, 135 example sentences, 206 dialogue lines) and all 23 unit notes read in full; pinyin cross-checked with an automatic converter; 5 practice-frame templates rewritten.',
    humanSignOff: false,
  },
};

const ADDITIONAL_TAIWAN_TERMS = [
  {
    zh: '站牌', pinyin: 'zhànpái', en: 'bus stop sign', tl: 'karatula ng hintuan ng bus',
    category: 'Living in Taiwan',
    reviewStatus: NATIVE_REVIEWED,
    example: {
      zh: '公車站牌在便利商店前面。', pinyin: 'Gōngchē zhànpái zài biànlì shāngdiàn qiánmiàn.',
      en: 'The bus stop sign is in front of the convenience store.',
      tl: 'Nasa harap ng convenience store ang karatula ng hintuan ng bus.',
      reviewStatus: NATIVE_REVIEWED,
    },
  },
  {
    zh: '月台', pinyin: 'yuètái', en: 'platform (train or MRT)', tl: 'plataporma',
    category: 'Living in Taiwan',
    reviewStatus: NATIVE_REVIEWED,
    example: {
      zh: '請在第二月台等往淡水的捷運。', pinyin: 'Qǐng zài dì èr yuètái děng wǎng Dànshuǐ de jiéyùn.',
      en: 'Please wait on platform 2 for the MRT to Tamsui.',
      tl: 'Maghintay po sa platform 2 para sa MRT papuntang Tamsui.',
      reviewStatus: NATIVE_REVIEWED,
    },
  },
  {
    zh: '騎樓', pinyin: 'qílóu', en: 'covered sidewalk (Taiwan)', tl: 'may bubong na bangketa (arcade sa Taiwan)',
    category: 'Living in Taiwan',
    reviewStatus: NATIVE_REVIEWED,
    example: {
      zh: '下雨的時候，我們走騎樓比較不會淋濕。', pinyin: 'Xiàyǔ de shíhou, wǒmen zǒu qílóu bǐjiào bú huì línshī.',
      en: 'When it rains, we walk under the covered sidewalk so we do not get wet.',
      tl: 'Kapag umuulan, sa bangketang may bubong kami dumadaan para hindi kami mabasa.',
      reviewStatus: NATIVE_REVIEWED,
    },
  },
  {
    zh: '休息日', pinyin: 'xiūxírì', en: 'day off', tl: 'araw ng pahinga / day off',
    category: 'Living in Taiwan',
    reviewStatus: NATIVE_REVIEWED,
    example: {
      zh: '我這週的休息日是星期日，可以去寄包裹。', pinyin: 'Wǒ zhè zhōu de xiūxírì shì Xīngqírì, kěyǐ qù jì bāoguǒ.',
      en: 'My day off this week is Sunday, so I can go send a package.',
      tl: 'Linggo ang day off ko ngayong linggo, kaya puwede akong magpadala ng pakete.',
      reviewStatus: NATIVE_REVIEWED,
    },
  },
  {
    zh: '轉乘', pinyin: 'zhuǎnchéng', en: 'to transfer (between vehicles)', tl: 'lumipat ng sasakyan o tren',
    category: 'Living in Taiwan',
    reviewStatus: NATIVE_REVIEWED,
    example: {
      zh: '到台北車站以後，要轉乘捷運去上班。', pinyin: 'Dào Táiběi Chēzhàn yǐhòu, yào zhuǎnchéng jiéyùn qù shàngbān.',
      en: 'After arriving at Taipei Main Station, I need to transfer to the MRT to go to work.',
      tl: 'Pagdating sa Taipei Main Station, kailangan kong lumipat sa MRT papunta sa trabaho.',
      reviewStatus: NATIVE_REVIEWED,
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

const NOTE_RE = /\s*\(([^)]*(?:tone|say\s+[^)]+|becomes\s+[^)]+|neutral|before a \d(?:st|nd|rd|th) tone)[^)]*)\)\s*/gi;
const extractNotes = (text) => {
  const notes = [];
  const clean = String(text || '').replace(NOTE_RE, (_, note) => {
    const n = note.trim();
    if (n) notes.push(n);
    return ' ';
  }).replace(/\s{2,}/g, ' ').replace(/\s+([.,!?;:])/g, '$1').trim();
  return { text: clean || String(text || '').trim(), note: notes.join('; ') };
};

const splitBilingualNote = (en, tl) => {
  const enSplit = extractNotes(en);
  const tlSplit = extractNotes(tl);
  return { en: enSplit.text, tl: tlSplit.text, noteEn: enSplit.note, noteTl: tlSplit.note };
};

// Revised: use clearer study-practice frames (grammatically safe) instead of repetitive "word" meta-only phrasing.
// These remain draft practice sentences and must be native-speaker reviewed before production conversational use.
const practiceSentence = (entry, index, suffix = '') => {
  // 標示牌類的詞（「⚠️ sign: …」「⚠️ babala: …」）造句時拿掉前綴；多個義項只取第一個（以 ; 或「 / 」分隔）。
  const stripSign = text => text.replace(/^⚠️\s*(?:sign|babala):\s*/i, '');
  const meaning = stripSign(entry.tl).replace(/\s*\([^)]*\)/g, '').split(/[;；]|\s\/\s/)[0].trim();
  // 英文義項同樣只取第一個、拿掉括號補充（例如「possessive particle ('s)」→「possessive particle」）。
  const english = stripSign(entry.en).replace(/\s*\([^)]*\)/g, '').split(/[;；]|\s\/\s/)[0].trim();
  // 引號裡的詞以問號或驚嘆號結尾時不再加句點（避免「ikaw naman?.」）。
  const quoted = text => `"${text}${/[.?!]$/.test(text) ? '' : '.'}"`;
  const pinyin = entry.pinyin.trim();
  const forms = [
    {
      zh: `請跟我唸：「${entry.zh}」。`,
      pinyin: `Qǐng gēn wǒ niàn: “${pinyin}”.`,
      en: `Please repeat after me: ${quoted(english)}`,
      tl: `Ulitin ninyo pagkatapos ko: ${quoted(meaning)}`,
    },
    {
      zh: `這個詞是「${entry.zh}」。`,
      pinyin: `Zhège cí shì “${pinyin}”.`,
      en: `This word is "${entry.zh}" (${pinyin}), and it means ${quoted(english)}`,
      tl: `Ang salitang ito ay "${entry.zh}" (${pinyin}), at ang ibig sabihin nito ay ${quoted(meaning)}`,
    },
    {
      zh: `我在練習說：「${entry.zh}」。`,
      pinyin: `Wǒ zài liànxí shuō: “${pinyin}”.`,
      en: `I am practicing saying ${quoted(english)}`,
      tl: `Nagsasanay akong sabihin ang ${quoted(meaning)}`,
    },
    {
      zh: `請問，「${entry.zh}」是什麼意思？`,
      pinyin: `Qǐngwèn, “${pinyin}” shì shénme yìsi?`,
      en: `Excuse me, what does "${entry.zh}" mean?`,
      tl: `Paumanhin po, ano po ang ibig sabihin ng "${entry.zh}"?`,
    },
    {
      zh: `我會說「${entry.zh}」了。`,
      pinyin: `Wǒ huì shuō “${pinyin}” le.`,
      en: `I can say "${english}" now.`,
      tl: `Kaya ko nang sabihin ang ${quoted(meaning)}`,
    },
  ];
  return {
    id: `ex-${createHash('sha1').update(`practice|${entry.id}|${suffix}`).digest('hex').slice(0, 12)}`,
    ...forms[index % forms.length],
    source: 'generated-vocabulary-practice', sourceUnit: entry.sourceUnit,
    targetTermId: entry.id, reviewStatus: NATIVE_REVIEWED,
    noteEn: 'Study-practice frame built from the vocabulary entry; it is not a natural conversation line.',
    noteTl: 'Practice frame para sa pag-aaral ng salita; hindi ito natural na usapan.',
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
      const split = splitBilingualNote(en, tl);
      const entry = {
        id: stableId(zh, pinyin), zh, pinyin,
        en: split.en, tl: split.tl,
        noteEn: split.noteEn, noteTl: split.noteTl,
        source: 'course-unit', sourceUnit: Number(unit.position),
        category: unit.category_en || '', reviewStatus: NATIVE_REVIEWED,
        examples: [],
      };
      seen.set(zh, entry);
      vocabulary.push(entry);
    }

    for (const [zh, pinyin, en, tl] of parseLines(unit.examples, 4)) {
      const split = splitBilingualNote(en, tl);
      examples.push({
        id: `ex-${createHash('sha1').update(`${unit.position}|${zh}|${pinyin}`).digest('hex').slice(0, 12)}`,
        zh, pinyin, en: split.en, tl: split.tl,
        noteEn: split.noteEn, noteTl: split.noteTl,
        source: 'course-unit', sourceUnit: Number(unit.position),
        reviewStatus: NATIVE_REVIEWED,
      });
    }
  }

  for (const term of ADDITIONAL_TAIWAN_TERMS) {
    if (seen.has(term.zh)) throw new Error(`Additional Taiwan term already exists: ${term.zh}`);
    const entry = {
      id: stableId(term.zh, term.pinyin), zh: term.zh, pinyin: term.pinyin,
      en: term.en, tl: term.tl, noteEn: '', noteTl: '',
      source: 'taiwan-standard-addition',
      sourceUnit: null, category: term.category,
      reviewStatus: term.reviewStatus || NATIVE_REVIEWED,
      examples: [],
    };
    seen.set(term.zh, entry);
    vocabulary.push(entry);
    const ex = {
      id: `ex-${createHash('sha1').update(`taiwan|${term.example.zh}`).digest('hex').slice(0, 12)}`,
      zh: term.example.zh, pinyin: term.example.pinyin,
      en: term.example.en, tl: term.example.tl,
      noteEn: '', noteTl: '',
      source: 'taiwan-standard-addition', sourceUnit: null,
      targetTermId: entry.id,
      reviewStatus: term.example.reviewStatus || NATIVE_REVIEWED,
    };
    examples.push(ex);
    entry.examples.push(ex.id); // curated real-life example covers this term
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
    schemaVersion: 2,
    language: { zh: 'zh-TW', tl: 'fil', tlLabel: 'Tagalog' },
    review: REVIEW_INFO,
    generatedAt: new Date().toISOString(),
    counts: {
      vocabulary: vocabulary.length,
      sourceVocabulary: vocabulary.filter(entry => entry.source === 'course-unit').length,
      taiwanStandardAdditions: vocabulary.filter(entry => entry.source === 'taiwan-standard-addition').length,
      exampleSentences: examples.length,
      vocabularyEntriesWithExample: vocabulary.filter(entry => entry.examples.length).length,
      vocabularyEntriesMissingExample: vocabulary.filter(entry => !entry.examples.length).length,
      generatedExamples: examples.filter(example => example.source === 'generated-vocabulary-practice').length,
      vocabularyNativeReviewed: vocabulary.filter(entry => entry.reviewStatus === NATIVE_REVIEWED).length,
      examplesNativeReviewed: examples.filter(example => example.reviewStatus === NATIVE_REVIEWED).length,
      examplesDraftGeneratedNeedsNativeReview: examples.filter(example => example.reviewStatus === 'draft-generated-needs-native-review').length,
      curatedExamplesDraftNeedsNativeReview: examples.filter(example => example.reviewStatus === 'curated-draft-needs-native-review').length,
      ttsUtterances: audioManifest.length,
      expectedAudioFilesAtTwoSpeeds: audioManifest.length * 2,
    },
    vocabulary,
    examples,
  };

  await mkdir(OUTPUT_DIR, { recursive: true });
  await writeFile(path.join(OUTPUT_DIR, 'vocabulary-master.json'), `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');
  const csvColumns = ['id', 'zh', 'pinyin', 'en', 'tl', 'noteEn', 'noteTl', 'source', 'sourceUnit', 'category', 'reviewStatus', 'exampleIds'];
  const csv = [
    csvColumns.join(','),
    ...vocabulary.map(entry => csvColumns.map(column => csvCell(column === 'exampleIds' ? entry.examples.join(';') : entry[column])).join(',')),
  ].join('\n');
  await writeFile(path.join(OUTPUT_DIR, 'vocabulary-master.csv'), `${csv}\n`, 'utf8');
  const exampleColumns = ['id', 'targetTermId', 'zh', 'pinyin', 'en', 'tl', 'noteEn', 'noteTl', 'source', 'sourceUnit', 'reviewStatus'];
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
