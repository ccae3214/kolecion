// 測驗閉環（第 11 項）＋學習雙軌合一（第 15 項）：單元小測驗不及格時，自動把該單元詞彙派成字卡複習。
// 字卡以詞為主鍵（card_id＝來源 id，不帶等級前綴），同一詞在家教與單元共用一份進度。
import { createRequire } from 'node:module';
import { parseVocabularyEntries } from './hr-vocabulary.js';

// 用 createRequire 載入字卡 JSON：Next（webpack）與 node:test 都能跑，不必用 import attribute。
const a1Data = createRequire(import.meta.url)('./mandarin-a1-cards.json');

export const TUTOR_LEVEL_IDS = ['N1', 'N2', 'A1', 'A2'];
export const DEFAULT_REVIEW_LEVEL = 'A1';

// 詞彙文字 → 家教字卡來源 id 清單（以中文詞對照；對不到的詞跳過，不亂派）。
export function reviewSourceIdsForVocabulary(vocabularyText, cards = a1Data.cards || []) {
  const words = new Set(parseVocabularyEntries(vocabularyText).map(entry => entry.zh).filter(Boolean));
  if (!words.size) return [];
  const seen = new Set();
  const ids = [];
  for (const card of cards) {
    if (words.has(card.zh) && !seen.has(card.id)) { seen.add(card.id); ids.push(card.id); }
  }
  return ids;
}

// 既有字卡 card_id 清單 → 學員在練的等級（去重、只認已知等級）；沒有就用預設等級。
export function reviewLevelsForExistingCards(cardIds = []) {
  const levels = [...new Set((cardIds || [])
    .map(id => String(id || '').split('-')[0])
    .filter(level => TUTOR_LEVEL_IDS.includes(level)))];
  return levels.length ? levels : [DEFAULT_REVIEW_LEVEL];
}

export function reviewCardIdsForVocabulary(vocabularyText, { cards } = {}) {
  return reviewSourceIdsForVocabulary(vocabularyText, cards);
}

const rowsOf = result => (Array.isArray(result) ? result : result.rows || []);

// 把單元詞彙字卡拉回複習（到期＝現在）。runner 可以是 pool／client／run 函式。回傳派出的字卡數。
export async function assignUnitVocabularyReview(runner, workerId, unit) {
  if (!workerId || !unit?.vocabulary) return 0;
  const query = typeof runner === 'function' ? runner : (sql, params) => runner.query(sql, params);
  const cardIds = reviewCardIdsForVocabulary(unit.vocabulary);
  if (!cardIds.length) return 0;
  await query(`INSERT INTO hr_flashcard_progress(worker_id,card_id,status,interval_days,correct_streak,next_review_at,updated_at)
    SELECT $1,card_id,'review',1,0,NOW(),NOW() FROM unnest($2::text[]) AS card_id
    ON CONFLICT(worker_id,card_id) DO UPDATE SET status='review',interval_days=1,correct_streak=0,
      next_review_at=NOW(),updated_at=NOW()`, [workerId, cardIds]);
  return cardIds.length;
}
