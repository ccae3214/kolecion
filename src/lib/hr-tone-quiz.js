// 「聽音選聲調」練習：用單元詞彙裡的單字（一個漢字、拼音一個音節）出題，
// 學員先聽瀏覽器唸出的中文，再選出聽到的是第幾聲。只用單元原有的詞彙欄位，不需要新增題庫或資料庫欄位。
// 這裡只放純函式，方便用 node 測試；畫面在 src/components/HrToneQuiz.jsx。
import { parseVocabularyEntries } from './hr-vocabulary.js';

export const TONE_QUIZ_COUNT = 5;
export const TONE_QUIZ_MIN_ENTRIES = 3;

// 聲調符號 → 第幾聲（0 代表輕聲，沒有聲調符號）。
const TONE_MARKS = {
  ā: 1, ē: 1, ī: 1, ō: 1, ū: 1, ǖ: 1,
  á: 2, é: 2, í: 2, ó: 2, ú: 2, ǘ: 2,
  ǎ: 3, ě: 3, ǐ: 3, ǒ: 3, ǔ: 3, ǚ: 3,
  à: 4, è: 4, ì: 4, ò: 4, ù: 4, ǜ: 4,
};
const SYLLABLE = /^[a-zA-ZüÜāēīōūǖáéíóúǘǎěǐǒǔǚàèìòùǜĀĒĪŌŪÁÉÍÓÚǍĚǏǑǓÀÈÌÒÙ]+$/;
const ONE_HAN = /^[一-鿿]$/;

// 一個音節的聲調：1～4，輕聲回傳 0；不是單一音節（有空白、隔音符號、數字等）回傳 null。
export function toneOfSyllable(pinyin) {
  const syllable = String(pinyin || '').trim().normalize('NFC');
  if (!SYLLABLE.test(syllable)) return null;
  const tones = [...syllable.toLowerCase()].map(ch => TONE_MARKS[ch]).filter(Boolean);
  if (tones.length > 1) return null;
  return tones[0] || 0;
}

// 能出題的詞彙：一個漢字＋一個音節的拼音。同一個字只取一次。
export function toneQuizEntries(vocabulary) {
  const seen = new Set();
  const entries = [];
  for (const entry of parseVocabularyEntries(vocabulary)) {
    const zh = entry.zh.trim();
    const tone = toneOfSyllable(entry.pinyin);
    if (!ONE_HAN.test(zh) || tone === null || seen.has(zh)) continue;
    seen.add(zh);
    entries.push({ zh, pinyin: entry.pinyin.trim(), meaning: entry.senses[0] || '', tone });
  }
  return entries;
}

// 至少 3 個單字、而且至少有兩種聲調，才值得練習。
export function toneQuizAvailable(vocabulary) {
  const entries = toneQuizEntries(vocabulary);
  return entries.length >= TONE_QUIZ_MIN_ENTRIES && new Set(entries.map(entry => entry.tone)).size >= 2;
}

function shuffle(list, random) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// 出題：每題的選項固定是 1～4 聲；單元裡有輕聲單字時才多一個「輕聲」選項。
// answer 是正確的聲調（0～4），作答時 answers[題號] 也存聲調，可以直接用 scoreQuiz 計分。
export function buildToneQuiz(vocabulary, { count = TONE_QUIZ_COUNT, random = Math.random } = {}) {
  if (!toneQuizAvailable(vocabulary)) return [];
  const entries = toneQuizEntries(vocabulary);
  const options = entries.some(entry => entry.tone === 0) ? [1, 2, 3, 4, 0] : [1, 2, 3, 4];
  return shuffle(entries, random).slice(0, count).map(entry => ({ ...entry, options, answer: entry.tone }));
}
