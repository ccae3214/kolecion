// 字卡間隔複習（SRS）規則：答錯或標記複習 → 1 天後；複習答對依序 3、7、14 天；答錯重置 1 天。
export const SRS_INTERVALS = [1, 3, 7, 14];
const DAY_MS = 86400000;

// current: { status, intervalDays, correctStreak } | null；result: 'known' | 'review' | 'correct' | 'wrong'
export function nextFlashcardSchedule(current, result, now = new Date()) {
  const streak = Number(current?.correctStreak) || 0;
  if (result === 'wrong' || result === 'review') {
    return { status: 'review', intervalDays: 1, correctStreak: 0, nextReviewAt: new Date(now.getTime() + DAY_MS).toISOString() };
  }
  if (result === 'known') {
    // 手動標記「我會了」：視為已掌握，14 天後再確認一次。
    return { status: 'known', intervalDays: 14, correctStreak: Math.max(streak, 3), nextReviewAt: new Date(now.getTime() + 14 * DAY_MS).toISOString() };
  }
  // correct：依連續答對次數拉長間隔
  const nextStreak = streak + 1;
  const intervalDays = SRS_INTERVALS[Math.min(nextStreak, SRS_INTERVALS.length - 1)];
  return { status: nextStreak >= 3 ? 'known' : 'review', intervalDays, correctStreak: nextStreak, nextReviewAt: new Date(now.getTime() + intervalDays * DAY_MS).toISOString() };
}

export const isDue = (card, now = new Date()) => Boolean(card?.nextReviewAt) && new Date(card.nextReviewAt).getTime() <= now.getTime();
export const dueCards = (cards, now = new Date()) => (cards || []).filter(card => isDue(card, now));

// 拼音聲調：āáǎà → 1-4，輕聲（無符號）→ 5。取第一個有聲調符號的母音。
const TONE_MARKS = { 'ā':1,'ē':1,'ī':1,'ō':1,'ū':1,'ǖ':1,'á':2,'é':2,'í':2,'ó':2,'ú':2,'ǘ':2,'ǎ':3,'ě':3,'ǐ':3,'ǒ':3,'ǔ':3,'ǚ':3,'à':4,'è':4,'ì':4,'ò':4,'ù':4,'ǜ':4 };
export function toneOfPinyin(pinyin) {
  for (const ch of String(pinyin || '').toLowerCase()) if (TONE_MARKS[ch]) return TONE_MARKS[ch];
  return 5;
}

// 小測驗混合題型：意思（看中文選英文）、聽力（聽發音選意思）、聲調（看拼音選聲調）、填空（例句挖空選詞）。
export function buildFlashcardQuiz(words, { count = 5, optionCount = 4, random = Math.random, types: typeList } = {}) {
  const pool = (words || []).filter((w) => w.zh && w.en);
  const shuffled = [...pool].sort(() => random() - 0.5);
  const types = typeList?.length ? typeList : ['meaning', 'listening', 'tone', 'cloze'];
  const questions = [];
  shuffled.slice(0, count).forEach((word, i) => {
    let type = types[i % types.length];
    if (type === 'cloze' && !(word.sentence?.zh || '').includes(word.zh)) type = 'meaning';
    if (type === 'tone' && !word.pinyin) type = 'meaning';
    const wrongWords = [...pool].filter((w) => w.id !== word.id).sort(() => random() - 0.5).slice(0, optionCount - 1);
    if (type === 'tone') {
      const tone = toneOfPinyin(word.pinyin);
      const options = [1, 2, 3, 4].map(n => `第${n}聲`).sort(() => random() - 0.5);
      questions.push({ id: word.id, type, zh: word.zh, pinyin: word.pinyin, prompt: word.pinyin, answer: `第${tone}聲`, options });
    } else if (type === 'cloze') {
      const options = [...wrongWords.map((w) => w.zh), word.zh].sort(() => random() - 0.5);
      questions.push({ id: word.id, type, zh: word.zh, pinyin: word.pinyin, prompt: word.sentence.zh.replace(word.zh, '＿＿'), answer: word.zh, options });
    } else {
      const options = [...wrongWords.map((w) => w.en), word.en].sort(() => random() - 0.5);
      questions.push({ id: word.id, type, zh: word.zh, pinyin: word.pinyin, prompt: word.zh, answer: word.en, options });
    }
  });
  return questions;
}

