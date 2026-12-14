import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const dir = path.join(root, 'content', 'mandarin-a1');
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const fail = (errors, msg) => errors.push(msg);
const ok = (label, cond, errors, msg) => { if (!cond) fail(errors, `${label}: ${msg}`); };

function main() {
  const errors = [];
  const warnings = [];
  const master = readJson('vocabulary-master.json');
  const manifest = readJson('tts-manifest.json');
  const vocab = master.vocabulary || [];
  const examples = master.examples || [];
  const items = manifest.items || [];

  const allowedVocabStatus = new Set(['course-source', 'curated-draft-needs-native-review', 'native-reviewed']);
  const allowedExampleStatus = new Set(['existing-course-content', 'new-curated-content', 'curated-draft-needs-native-review', 'draft-generated-needs-native-review', 'native-reviewed']);
  const allowedExampleSource = new Set(['course-unit', 'taiwan-standard-addition', 'vocabulary-example', 'generated-vocabulary-practice']);

  ok('master', Array.isArray(vocab), errors, 'vocabulary must be an array');
  ok('master', Array.isArray(examples), errors, 'examples must be an array');
  ok('manifest', Array.isArray(items), errors, 'items must be an array');

  const vocabIds = new Set();
  const exampleIds = new Set();
  const exById = new Map();
  const zhSeen = new Map();

  for (const ex of examples) {
    ok('example', typeof ex.id === 'string' && ex.id, errors, 'example missing id');
    if (exampleIds.has(ex.id)) fail(errors, `example duplicate id: ${ex.id}`);
    exampleIds.add(ex.id);
    exById.set(ex.id, ex);
    for (const f of ['zh','pinyin','en','tl','source','reviewStatus']) {
      if (!String(ex[f] ?? '').trim()) fail(errors, `example ${ex.id} missing ${f}`);
    }
    if (!allowedExampleStatus.has(ex.reviewStatus)) fail(errors, `example ${ex.id} invalid reviewStatus: ${ex.reviewStatus}`);
    if (!allowedExampleSource.has(ex.source)) fail(errors, `example ${ex.id} invalid source: ${ex.source}`);
    if (ex.targetTermId !== null && ex.targetTermId !== undefined && typeof ex.targetTermId !== 'string') {
      fail(errors, `example ${ex.id} targetTermId must be string|null`);
    }
  }

  for (const v of vocab) {
    ok('vocab', typeof v.id === 'string' && /^zh-[a-f0-9]+$/.test(v.id), errors, `bad vocab id: ${v.id}`);
    if (vocabIds.has(v.id)) fail(errors, `vocab duplicate id: ${v.id}`);
    vocabIds.add(v.id);
    for (const f of ['zh','pinyin','en','tl','source','category','reviewStatus']) {
      if (!String(v[f] ?? '').trim() && !(f === 'category' && v.category === '')) fail(errors, `vocab ${v.id} missing ${f}`);
    }
    if (!allowedVocabStatus.has(v.reviewStatus)) fail(errors, `vocab ${v.id} invalid reviewStatus: ${v.reviewStatus}`);
    const z = String(v.zh);
    if (zhSeen.has(z)) fail(errors, `duplicate zh term: ${z} (${zhSeen.get(z)} / ${v.id})`);
    zhSeen.set(z, v.id);
    if (!Array.isArray(v.examples) || v.examples.length === 0) fail(errors, `vocab ${v.id} has no examples`);
    for (const exId of (v.examples || [])) {
      if (!exById.has(exId)) fail(errors, `vocab ${v.id} references missing example ${exId}`);
    }
    if ('noteEn' in v && typeof v.noteEn !== 'string') fail(errors, `vocab ${v.id} noteEn must be string`);
    if ('noteTl' in v && typeof v.noteTl !== 'string') fail(errors, `vocab ${v.id} noteTl must be string`);
  }

  // reverse: every example's targetTermId should exist when present
  for (const ex of examples) {
    if (ex.targetTermId && !vocabIds.has(ex.targetTermId)) fail(errors, `example ${ex.id} targetTermId missing vocab ${ex.targetTermId}`);
  }

  // counts
  const counts = master.counts || {};
  if (counts.vocabulary !== vocab.length) fail(errors, `counts.vocabulary ${counts.vocabulary} != ${vocab.length}`);
  if (counts.exampleSentences !== examples.length) fail(errors, `counts.exampleSentences ${counts.exampleSentences} != ${examples.length}`);
  if (counts.vocabularyEntriesMissingExample !== 0) fail(errors, `counts.vocabularyEntriesMissingExample should be 0`);
  if (counts.ttsUtterances !== items.length) fail(errors, `counts.ttsUtterances ${counts.ttsUtterances} != ${items.length}`);
  if (counts.expectedAudioFilesAtTwoSpeeds !== items.length * 2) fail(errors, `counts.expectedAudioFilesAtTwoSpeeds mismatch`);

  // manifest
  const uttIds = new Set();
  const seenPaths = new Set();
  for (const it of items) {
    for (const f of ['utteranceId','kind','zh','pinyin','language','normal','slow']) {
      if (!String(it[f] ?? '').trim()) fail(errors, `manifest item missing ${f} (${it.utteranceId || '?'})`);
    }
    if (uttIds.has(it.utteranceId)) fail(errors, `manifest duplicate utteranceId: ${it.utteranceId}`);
    uttIds.add(it.utteranceId);
    if (!['word','sentence'].includes(it.kind)) fail(errors, `manifest invalid kind: ${it.kind}`);
    if (it.kind === 'word') {
      if (!vocabIds.has(it.termId)) fail(errors, `manifest word termId missing vocab: ${it.termId}`);
      const expectedN = `audio/mandarin-a1/normal/words/${it.termId}.wav`;
      const expectedS = `audio/mandarin-a1/slow/words/${it.termId}.wav`;
      if (it.normal !== expectedN) fail(errors, `manifest path mismatch normal for ${it.utteranceId}`);
      if (it.slow !== expectedS) fail(errors, `manifest path mismatch slow for ${it.utteranceId}`);
    } else {
      if (it.termId !== null && it.termId !== undefined && !vocabIds.has(it.termId)) fail(errors, `manifest sentence termId missing vocab: ${it.termId}`);
      if (!exampleIds.has(it.utteranceId)) fail(errors, `manifest sentence utteranceId missing example: ${it.utteranceId}`);
      const expectedN = `audio/mandarin-a1/normal/sentences/${it.utteranceId}.wav`;
      const expectedS = `audio/mandarin-a1/slow/sentences/${it.utteranceId}.wav`;
      if (it.normal !== expectedN) fail(errors, `manifest path mismatch normal for ${it.utteranceId}`);
      if (it.slow !== expectedS) fail(errors, `manifest path mismatch slow for ${it.utteranceId}`);
    }
    for (const p of [it.normal, it.slow]) {
      if (seenPaths.has(p)) fail(errors, `manifest duplicate output path: ${p}`);
      seenPaths.add(p);
    }
  }

  const wordItems = items.filter(i=>i.kind==='word').length;
  const sentenceItems = items.filter(i=>i.kind==='sentence').length;
  if (wordItems !== vocab.length) fail(errors, `manifest word items ${wordItems} != vocab ${vocab.length}`);
  if (sentenceItems !== examples.length) fail(errors, `manifest sentence items ${sentenceItems} != examples ${examples.length}`);

  // coverage: every vocab and example has manifest entry
  for (const v of vocab) { if (!uttIds.has(`word-${v.id}`)) fail(errors, `missing manifest word for ${v.id}`); }
  for (const ex of examples) { if (!uttIds.has(ex.id)) fail(errors, `missing manifest sentence for ${ex.id}`); }

  // warnings for review backlog
  const needsReview = examples.filter(e => e.reviewStatus === 'draft-generated-needs-native-review').length;
  const curatedNeeds = examples.filter(e => e.reviewStatus === 'curated-draft-needs-native-review').length;
  if (needsReview > 0) warnings.push(`${needsReview} generated practice examples are draft quality and still need native-speaker review`);
  if (curatedNeeds > 0) warnings.push(`${curatedNeeds} curated Taiwan-term entries/examples are draft quality and still need native-speaker review`);

  const result = {
    ok: errors.length === 0,
    errors,
    warnings,
    summary: {
      vocabulary: vocab.length,
      examples: examples.length,
      manifestItems: items.length,
      wordItems,
      sentenceItems,
      draftGeneratedNeedsNativeReview: needsReview,
      curatedDraftNeedsNativeReview: curatedNeeds,
    }
  };
  console.log(JSON.stringify(result, null, 2));
  if (errors.length) process.exit(1);
}

main();
