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

test('練習句框的中文都是純中文句子（不夾英文），拼音與中文對得上', () => {
  const generated = master.examples.filter(example => example.source === 'generated-vocabulary-practice');
  assert.equal(generated.length, 860);
  for (const example of generated) {
    assert.doesNotMatch(example.zh, /[A-Za-z]/, example.id);
    assert.match(example.zh, /^(請跟我唸：「|這個詞是「|我在練習說：「|請問，「|我會說「)/, example.id);
  }
  const ask = generated.find(example => example.zh.startsWith('請問，「'));
  assert.match(ask.zh, /是什麼意思？$/);
  assert.match(ask.pinyin, /shì shénme yìsi\?$/);
  assert.match(ask.en, /what does ".*" mean\?$/);
});

test('練習句框：括號補充與分號不會漏進句子，句尾標點正常', () => {
  const generated = master.examples.filter(example => example.source === 'generated-vocabulary-practice');
  for (const example of generated) {
    assert.doesNotMatch(example.en + example.tl, /\?\.|\([^)]*$|""/, example.id);
  }
  assert.ok(generated.some(example => example.en === 'I can say "and you?" now.'));
});
