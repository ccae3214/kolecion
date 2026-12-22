import a1Data from "@/lib/mandarin-a1-cards.json";
import { buildFlashcardQuiz } from "@/lib/hr-flashcard-srs";
export const buildTutorQuiz = buildFlashcardQuiz;

// TOCFL-aligned levels (Taiwan Mandarin proficiency).
// Content source: content/mandarin-a1 (1000 words/examples, TOCFL Band A / CEFR A2 range).
export const TUTOR_LEVELS = [
  { id: "N1", name: "TOCFL N1", zh: "準備級一級 N1（Pre-A1）", en: "Novice 1 (Pre-A1)", tl: "Novice 1 (Pre-A1)", goalZh: "150-160 詞：問候、自我介紹、數字時間、基本稱謂、簡單生活情境。", goalEn: "150-160 words: greetings, self-intro, numbers/time, titles, simple daily situations.", goalTl: "150-160 salita: pagbati, pagpapakilala, numero/oras, tawag, simpleng sitwasyon." },
  { id: "N2", name: "TOCFL N2", zh: "準備級二級 N2（Pre-A1+）", en: "Novice 2 (Pre-A1+)", tl: "Novice 2 (Pre-A1+)", goalZh: "約 300 詞：延伸 N1，能做更多日常生活與基礎溝通。", goalEn: "~300 words: extends N1 for more daily-life and basic communication.", goalTl: "~300 salita: dagdag sa N1 para sa mas maraming pang-araw-araw na komunikasyon." },
  { id: "A1", name: "TOCFL A1", zh: "入門級 A1（Band A Level 1）", en: "Band A Level 1 (A1)", tl: "Band A Level 1 (A1)", goalZh: "500 詞：日常生活常用詞彙與基礎職場溝通。", goalEn: "500 words: core daily vocabulary and basic workplace communication.", goalTl: "500 salita: pangunahing bokabularyo at batayang komunikasyon sa trabaho." },
  { id: "A2", name: "TOCFL A2", zh: "基礎級 A2（Band A Level 2）", en: "Band A Level 2 (A2 / CEFR A2)", tl: "Band A Level 2 (A2 / CEFR A2)", goalZh: "1000 詞：日常生活與基礎職場溝通（CEFR A2）。", goalEn: "1000 words: daily life and basic workplace communication (CEFR A2).", goalTl: "1000 salita: pang-araw-araw na buhay at batayang komunikasyon sa trabaho (CEFR A2)." },
];

function toCard(c, level) {
  return {
    id: c.id, // 同一詞一份進度：字卡 id 以詞為主鍵，不再帶 level 前綴（舊進度由 migration 合併）
    sourceId: c.id,
    level,
    zh: c.zh,
    pinyin: c.pinyin,
    en: c.en,
    tl: c.tl,
    scene: c.category || c.scene || '',
    noteEn: c.noteEn || '',
    noteTl: c.noteTl || '',
    reviewStatus: c.reviewStatus,
    sourceUnit: c.sourceUnit,
    sentence: c.sentence || { zh: c.zh, pinyin: c.pinyin, en: c.en, tl: c.tl },
  };
}

// Stable order: by source unit then original order (basics first).
const BAND_A_POOL = [...(a1Data.cards || [])].sort((a, b) => (Number(a.sourceUnit) || 999) - (Number(b.sourceUnit) || 999));

const LEVEL_SIZES = { N1: 160, N2: 300, A1: 500, A2: 1000 };
const byLevel = {
  N1: BAND_A_POOL.slice(0, LEVEL_SIZES.N1).map((c) => toCard(c, 'N1')),
  N2: BAND_A_POOL.slice(0, LEVEL_SIZES.N2).map((c) => toCard(c, 'N2')),
  A1: BAND_A_POOL.slice(0, LEVEL_SIZES.A1).map((c) => toCard(c, 'A1')),
  A2: BAND_A_POOL.slice(0, LEVEL_SIZES.A2).map((c) => toCard(c, 'A2')),
};

const TUTOR_WORDS = [...byLevel.N1, ...byLevel.N2, ...byLevel.A1, ...byLevel.A2];

export function getTutorWords(level) {
  return TUTOR_WORDS.filter((item) => item.level === level);
}

export function getDailyTutorItem(level, date = new Date()) {
  const list = getTutorWords(level);
  if (!list.length) return null;
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const dayNumber = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  const index = ((dayNumber % list.length) + list.length) % list.length;
  return { item: list[index], index, total: list.length, dateKey: `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}` };
}

export function scoreTutorQuiz(questions = [], answers = {}) {
  const total = questions.length;
  let correct = 0;
  questions.forEach((q, i) => { if (answers[i] === q.answer) correct += 1; });
  const percent = total ? Math.round((correct / total) * 100) : 0;
  return { total, correct, percent, passed: percent >= 60 };
}

export const SELF_INTRO_TEMPLATES = [
  { id: 'intro1', zh: '雇主好，我叫____，來自菲律賓。', pinyin: 'Gùzhǔ hǎo, wǒ jiào ____, láizì Fēilǜbīn.', en: 'Hello employer, my name is ____, I am from the Philippines.', tl: 'Kumusta po employer, ako po si ____, mula sa Pilipinas.' },
  { id: 'intro2', zh: '我有____年的工作經驗。', pinyin: 'Wǒ yǒu ____ nián de gōngzuò jīngyàn.', en: 'I have ____ years of work experience.', tl: 'Mayroon po akong ____ taong karanasan sa trabaho.' },
  { id: 'intro3', zh: '我會____，也會____。', pinyin: 'Wǒ huì ____, yě huì ____.', en: 'I can ____ and also ____.', tl: 'Marunong po akong ____ at ____.' },
  { id: 'intro4', zh: '如果有問題，請告訴我，我會努力做好。', pinyin: 'Rúguǒ yǒu wèntí, qǐng gàosù wǒ, wǒ huì nǔlì zuò hǎo.', en: 'If there is any problem, please tell me. I will do my best.', tl: 'Kung may problema po, pakisabi lang sa akin. Gagawin ko po ang aking makakaya.' },
];

export const WORKPLACE_TEMPLATES = [
  { id: 'work1', zh: '雇主，請問今天要先做什麼？', pinyin: 'Gùzhǔ, qǐngwèn jīntiān yào xiān zuò shénme?', en: 'Employer, what should I do first today?', tl: 'Employer, ano po ang uunahin ko ngayong araw?' },
  { id: 'work2', zh: '我完成了，還有什麼要做嗎？', pinyin: 'Wǒ wánchéng le, hái yǒu shénme yào zuò ma?', en: 'I finished. Is there anything else to do?', tl: 'Tapos na po ako. May iba pa po bang gagawin?' },
  { id: 'work3', zh: '對不起，我不太懂，可以再說一次嗎？', pinyin: 'Duìbuqǐ, wǒ bú tài dǒng, kěyǐ zài shuō yí cì ma?', en: 'Sorry, I do not quite understand. Can you say it again?', tl: 'Pasensya po, hindi ko masyadong naintindihan. Pwede po bang ulitin?' },
  { id: 'work4', zh: '我可以休息一下嗎？', pinyin: 'Wǒ kěyǐ xiūxi yíxià ma?', en: 'May I take a short rest?', tl: 'Pwede po ba akong magpahinga sandali?' },
];

// 舊字卡 id 帶 level 前綴（N1-zh-...），同一詞在不同 level 是不同進度列；
// 統一正規化為詞主鍵（sourceId），讓家教與 23 單元共用同一份進度。
export function normalizeFlashcardId(cardId) {
  return String(cardId || '').replace(/^(N1|N2|A1|A2)-/, '');
}

const CARD_BY_WORD = new Map();
for (const c of BAND_A_POOL) if (!CARD_BY_WORD.has(c.zh)) CARD_BY_WORD.set(c.zh, toCard(c, 'A2'));

// 單元詞彙 → 家教字卡（同一詞同一張卡）；找不到回 null（該詞不在家教 1000 字內）。
export function getTutorCardByWord(zh) {
  return CARD_BY_WORD.get(String(zh || '').trim()) || null;
}

// 某單元（sourceUnit）對應的家教字卡，家教複習優先派已學單元詞彙時用。
export function getUnitTutorWords(unitNumber) {
  return BAND_A_POOL.filter((c) => Number(c.sourceUnit) === Number(unitNumber)).map((c) => toCard(c, 'A2'));
}
