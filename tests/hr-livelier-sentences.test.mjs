import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// 字卡例句必須是生活化真實句子，且與 content master 同步。
// 背景：master 例句改成自然句後，cards.json 曾漏重新產生，
// 網站顯示「請跟我唸」等練習框架句；這個測試防止再次脫鉤。
const master = JSON.parse(await readFile(new URL('../content/mandarin-a1/vocabulary-master.json', import.meta.url), 'utf8'));
const cards = JSON.parse(await readFile(new URL('../src/lib/mandarin-a1-cards.json', import.meta.url), 'utf8')).cards;

test('字卡例句沒有練習框架句（請跟我唸／這個詞是／我在練習說／是什麼意思／我會說）', () => {
  assert.equal(cards.length, 1000);
  for (const card of cards) {
    assert.doesNotMatch(
      card.sentence.zh,
      /請跟我唸|這個詞是|我在練習說|是什麼意思|我會說「/,
      `${card.zh}: ${card.sentence.zh}`,
    );
  }
});

test('字卡例句與 master 連結的例句一致（改 master 後要跑 build-mandarin-a1-cards）', () => {
  const examples = new Map(master.examples.map((ex) => [ex.id, ex]));
  const vocab = new Map(master.vocabulary.map((v) => [v.id, v]));
  for (const card of cards) {
    const linked = examples.get((vocab.get(card.id)?.examples || [])[0]);
    assert.ok(linked, card.id);
    assert.equal(card.sentence.zh, linked.zh, card.zh);
    assert.equal(card.sentence.pinyin, linked.pinyin, card.zh);
    assert.equal(card.sentence.en, linked.en, card.zh);
    assert.equal(card.sentence.tl, linked.tl, card.zh);
  }
});

test('DB 更新：只更新仍是舊版內容的預設課程單元', async () => {
  const { refreshDefaultCourseContent, DEFAULT_COURSE_NAME } = await import('../src/lib/hr-tc-course-refresh-store.js');
  const { COURSE_CONTENT_REFRESH } = await import('../src/lib/hr-tc-course-content-refresh.js');
  assert.equal(COURSE_CONTENT_REFRESH.length, 23);
  const calls = [];
  const pool = { query: async (sql, params) => { calls.push({ sql, params }); return { rowCount: 1 }; } };
  const updated = await refreshDefaultCourseContent(pool);
  assert.equal(updated, 23);
  for (const call of calls) {
    assert.match(call.sql, /u\.examples = \$4 AND u\.dialogue = \$6/);
    assert.equal(call.params[0], DEFAULT_COURSE_NAME);
    assert.ok(call.params[2] !== call.params[3] || call.params[4] !== call.params[5]);
  }
});
