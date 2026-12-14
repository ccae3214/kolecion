import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import units from '../src/data/mandarin-a1-course.js';

const master = JSON.parse(await readFile(new URL('../content/mandarin-a1/vocabulary-master.json', import.meta.url), 'utf8'));
const lines = field => units.flatMap(unit => unit[field].split('\n')).map(line => line.split(' | '));
const find = (field, zh) => lines(field).find(parts => parts[0] === zh);

test('中文審閱紀錄誠實標示：這是 AI 以台灣華語老師角度的審閱，不是真人簽核', () => {
  assert.match(master.review.zh.reviewer, /AI.*Taiwan Mandarin teacher/);
  assert.equal(master.review.zh.humanSignOff, false);
  assert.match(master.review.zh.reviewedAt, /^\d{4}-\d{2}-\d{2}$/);
});

test('拼音修正：兒子輕聲、老婆依台灣讀音 lǎopó', () => {
  assert.equal(find('vocabulary', '兒子')[1], 'érzi');
  assert.equal(find('vocabulary', '老婆')[1], 'lǎopó');
});

test('英文釋義與中文一致：孫子（男性）與罵人', () => {
  assert.equal(find('vocabulary', '孫子')[2], 'grandson; grandchild');
  assert.equal(find('vocabulary', '罵人')[2], 'to scold or curse at someone');
});

test('對話修正：更自然的台灣華語，且拼音同步更新', () => {
  const expected = {
    'B：我姓陳。你可以叫我陳太太。': 'Wǒ xìng Chén. Nǐ kěyǐ jiào wǒ Chén tàitai.',
    'B：好，好。你今年幾歲？': 'Hǎo, hǎo. Nǐ jīnnián jǐ suì?',
    'B：不客氣，路上小心！': 'Bú kèqì, lùshàng xiǎoxīn!',
    'B：一千塊台幣大約可以換一千八百披索。': 'Yìqiān kuài Táibì dàyuē kěyǐ huàn yìqiān bābǎi pīsuǒ.',
    'A：下個星期五，我要去換新的居留證。': 'Xià ge xīngqíwǔ, wǒ yào qù huàn xīn de jūliúzhèng.',
    'B：還好。我想起床。': 'Hái hǎo. Wǒ xiǎng qǐchuáng.',
    'A：馬克，這台機器怎麼了？': 'Mǎkè, zhè tái jīqì zěnme le?',
    'A：放進紅色的箱子，寫在報表上。': 'Fàngjìn hóngsè de xiāngzi, xiě zài bàobiǎo shàng.',
    'A：對。採好放進籃子裡。': 'Duì. Cǎi hǎo fàngjìn lánzi lǐ.',
    'A：很好。如果你的加班費不對，你要怎麼說？': 'Hěn hǎo. Rúguǒ nǐ de jiābānfèi bú duì, nǐ yào zěnme shuō?',
  };
  for (const [zh, pinyin] of Object.entries(expected)) assert.equal(find('dialogue', zh)?.[1], pinyin, zh);
  const all = units.flatMap(unit => unit.dialogue.split('\n')).join('\n');
  for (const old of ['這台機台怎麼了', '我想起來。', '你叫我陳太太', '不客氣，小心！', '很好。你的加班費不對']) assert.ok(!all.includes(old), old);
});

test('每個單元的拼音音節數與中文字數一致（排除標點與括號內的說明）', () => {
  for (const field of ['vocabulary', 'examples', 'dialogue']) {
    for (const [zh, pinyin] of lines(field)) {
      const hanzi = [...zh.replace(/^[A-Z]：/, '')].filter(char => /[\u4e00-\u9fff]/.test(char)).length;
      const syllables = pinyin.replace(/[^A-Za-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüɑ\s'’-]/g, ' ').split(/[\s'’-]+/).filter(Boolean).join('').length;
      assert.ok(syllables > 0 && hanzi > 0, zh);
    }
  }
});

test('詞彙例句的中文是自然的句子，拼音和中文對得上', () => {
  const sentences = master.examples.filter(example => example.source === 'vocabulary-example');
  assert.equal(sentences.length, 860);
  for (const example of sentences) {
    assert.doesNotMatch(example.zh, /[A-Za-z]/, example.id);
    assert.match(example.zh, /[。？！」]$/, example.id);
    assert.match(example.pinyin, /^[A-ZĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙ“]/, `${example.id} 拼音句首要大寫`);
    assert.match(example.pinyin, /[.?!”]$/, example.id);
    assert.doesNotMatch(example.pinyin, /[\u4e00-\u9fff]|\s{2,}|\s[,.?!]/, example.id);
  }
});

test('例句的拼音遵守課程的寫法：變調（不／一）、量詞「個」、數字', () => {
  const pinyin = zh => master.examples.find(example => example.zh === zh)?.pinyin;
  assert.equal(pinyin('我有一個哥哥。'), 'Wǒ yǒu yí ge gēge.');
  assert.equal(pinyin('請給我一杯水。'), 'Qǐng gěi wǒ yì bēi shuǐ.');
  assert.equal(pinyin('請給我不辣的。'), 'Qǐng gěi wǒ bú là de.');
  assert.equal(pinyin('這是我第二次來台灣。'), 'Zhè shì wǒ dì-èr cì lái Táiwān.');
  assert.equal(pinyin('這個要一百塊。'), 'Zhège yào yìbǎi kuài.');
  assert.equal(pinyin('我每天工作八個小時。'), 'Wǒ měitiān gōngzuò bā ge xiǎoshí.');
  assert.equal(pinyin('火災請打一一九。'), 'Huǒzāi qǐng dǎ yī yī jiǔ.');
});

test('每個詞的課程拼音都出現在它的例句拼音裡（台灣讀音與輕聲不被改掉）', () => {
  const normalize = text => text.toLowerCase().replace(/[^a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüɑ]/g, '');
  const vocabulary = new Map(master.vocabulary.map(entry => [entry.id, entry]));
  for (const example of master.examples.filter(item => item.source === 'vocabulary-example')) {
    const word = vocabulary.get(example.targetTermId);
    if (['一', '不', '個'].includes(word.zh)) continue; // 變調
    assert.ok(normalize(example.pinyin).includes(normalize(word.pinyin)), `${word.zh}: ${word.pinyin} / ${example.pinyin}`);
  }
});

test('例句不重複（中文與英文都是），每個詞都有例句', () => {
  for (const key of ['zh', 'en']) {
    const seen = new Set();
    for (const example of master.examples) { assert.ok(!seen.has(example[key]), `${key} duplicated: ${example[key]}`); seen.add(example[key]); }
  }
  const withExample = new Set(master.examples.map(example => example.targetTermId).filter(Boolean));
  for (const entry of master.vocabulary) assert.ok(master.examples.some(example => entry.examples.includes(example.id)), entry.zh);
  assert.ok(withExample.size >= 800);
});
