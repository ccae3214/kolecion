import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizePaymentInstructions, paymentInstructionsText, PAYMENT_INSTRUCTIONS_MAX } from '../src/lib/hr-tc-payment.js';
import { nudgeNoticeText } from '../src/lib/hr-tc-nudge.js';
import { TC_AUDIT_TYPE_ZH, TC_AUDIT_TYPE_EN } from '../src/lib/hr-tc-audit-shared.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const ROW = {
  class_name: 'A1-1', course_name: '中文 A1', center_name: '克雷迅訓練中心',
  fee: 35000, currency: 'PHP', training_start_date: '2027-01-09',
};
const HOW = 'GCash: 0917-123-4567（Kolecion Training Center）\n或到中心櫃檯繳現金';

test('繳費方式正規化：去頭尾空白、壓多餘空行、限長；非字串視為未設定', () => {
  assert.equal(normalizePaymentInstructions(`  ${HOW}  \n\n\n`), HOW);
  assert.equal(normalizePaymentInstructions(''), '');
  assert.equal(normalizePaymentInstructions('   \n  '), '');
  assert.equal(normalizePaymentInstructions(null), '');
  assert.equal(normalizePaymentInstructions(undefined), '');
  assert.equal(normalizePaymentInstructions(123), '');
  assert.equal(normalizePaymentInstructions('x'.repeat(PAYMENT_INSTRUCTIONS_MAX + 50)).length, PAYMENT_INSTRUCTIONS_MAX);
  assert.equal(paymentInstructionsText('', 'zh'), '');
  assert.equal(paymentInstructionsText(HOW, 'zh'), `繳費方式：\n${HOW}`);
  assert.equal(paymentInstructionsText(HOW, 'en'), `How to pay:\n${HOW}`);
  assert.equal(paymentInstructionsText(HOW, 'tl'), `Paano magbayad:\n${HOW}`);
});

test('催繳文案三語：中心有填繳費方式就帶入，未填維持聯絡中心文案', () => {
  const withHow = { ...ROW, payment_instructions: HOW };
  const zh = nudgeNoticeText('tuition', withHow, 'zh', '2026-12-22');
  assert.match(zh, /應繳金額：₱35,000/);
  assert.ok(zh.includes(`繳費方式：\n${HOW}`), '中文催繳要帶繳費方式');
  assert.match(zh, /繳費後請通知訓練中心確認/);
  const en = nudgeNoticeText('tuition', withHow, 'en', '2026-12-22');
  assert.ok(en.includes(`How to pay:\n${HOW}`), '英文催繳要帶繳費方式');
  assert.match(en, /let the training center know/);
  const tl = nudgeNoticeText('tuition', withHow, 'tl', '2026-12-22');
  assert.ok(tl.includes(`Paano magbayad:\n${HOW}`), '他加祿催繳要帶繳費方式');
  assert.match(tl, /ipagbigay-alam sa training center/);

  for (const language of ['zh', 'en', 'tl']) {
    const without = nudgeNoticeText('tuition', { ...ROW, payment_instructions: '' }, language, '2026-12-22');
    assert.ok(!without.includes('GCash'), `${language} 未設定不編造繳費方式`);
    assert.ok(!/繳費方式|How to pay|Paano magbayad/.test(without), `${language} 未設定不顯示繳費方式標題`);
  }
  assert.match(nudgeNoticeText('tuition', ROW, 'zh', '2026-12-22'),
    /收到學費後才能開始上課。如已繳費或有疑問，請聯絡訓練中心或 Kolecion。/, '未填維持原聯絡中心文案');
  // 落後提醒不受繳費方式影響。
  assert.ok(!nudgeNoticeText('lagging', withHow, 'zh', '2026-12-22').includes('GCash'));
});

test('欄位與設定入口接線：migration 冪等、中心範圍、催繳查詢帶入', async () => {
  const entity = await read('../src/lib/hr-training-center-entity.js');
  assert.match(entity, /payment_instructions TEXT NOT NULL DEFAULT ''/);
  assert.match(entity, /ADD COLUMN IF NOT EXISTS payment_instructions/, '舊 DB 補欄位要冪等');
  const schema = await read('../src/lib/hr-training-center.js');
  assert.match(schema, /CREATE_CENTERS_SQL/, '工作區 schema 保證中心表存在，不依賴啟動順序');
  assert.match(schema, /ADD_PAYMENT_INSTRUCTIONS_SQL/);

  const route = await read('../src/app/api/hr/training-center/route.js');
  assert.match(route, /COALESCE\(tc\.payment_instructions,''\) AS payment_instructions/, '催繳/中心查詢帶繳費方式');
  assert.match(route, /resource === 'center-payment-instructions'/);
  assert.match(route, /requireCenter\(ctx\.self \? ctx\.centerId : body\.centerId\)/, '中心只能改自己中心');
  assert.match(route, /normalizePaymentInstructions\(body\.paymentInstructions\)/);
  assert.match(route, /ON CONFLICT\(id\) DO UPDATE SET payment_instructions/, '中心資料列不存在也要能存');

  const ui = await read('../src/components/HrTrainingCenterWorkspace.jsx');
  assert.match(ui, /paymentInstructionsModal/, '中心設定入口');
  assert.match(ui, /resource: 'center-payment-instructions'/);
  assert.match(ui, /center\.payment_instructions/);

  assert.equal(TC_AUDIT_TYPE_ZH['center-settings'], '中心設定');
  assert.equal(TC_AUDIT_TYPE_EN['center-settings'], 'Center settings');
});

test('學員端未繳提示帶繳費方式（平行面）', async () => {
  const api = await read('../src/app/api/hr/route.js');
  assert.match(api, /COALESCE\(tc\.payment_instructions,''\) AS payment_instructions/);
  const workerUi = await read('../src/components/HrWorkerTraining.jsx');
  assert.match(workerUi, /paymentInstructionsText\(course\.payment_instructions, lang\)/);
});

test('course-content-refresh 水位：已跑過同版本就跳過 UPDATE，版本不同才重跑', async () => {
  const { refreshDefaultCourseContent, COURSE_REFRESH_VERSION } =
    await import('../src/lib/hr-tc-course-refresh-store.js');
  const fakePool = storedVersion => {
    const calls = [];
    const client = {
      query: async sql => {
        calls.push(sql);
        if (/FROM hr_migration_watermarks/.test(sql)) {
          return { rows: storedVersion ? [{ version: storedVersion }] : [], rowCount: storedVersion ? 1 : 0 };
        }
        return { rows: [], rowCount: /^UPDATE/.test(sql.trim()) ? 1 : 0 };
      },
      release: () => {},
    };
    return { calls, pool: { connect: async () => client } };
  };

  const done = fakePool(COURSE_REFRESH_VERSION);
  assert.equal(await refreshDefaultCourseContent(done.pool), 0, '水位已是同版本：不更新');
  assert.ok(!done.calls.some(sql => /^UPDATE/.test(sql.trim())), '已跑過就不再跑 UPDATE');
  assert.ok(done.calls.some(sql => /CREATE TABLE IF NOT EXISTS hr_migration_watermarks/.test(sql)));

  const older = fakePool('older-version');
  assert.equal(await refreshDefaultCourseContent(older.pool), 23, '版本不同要重跑（未來新版內容更新）');
  assert.equal(older.calls.filter(sql => /^UPDATE/.test(sql.trim())).length, 23);

  // 匯入來源已是新版：之後匯入的中心不需要 refresh，水位先寫也不會漏更新。
  const units = (await import('../src/data/mandarin-a1-course.js')).default;
  const { COURSE_CONTENT_REFRESH } = await import('../src/lib/hr-tc-course-content-refresh.js');
  for (const unit of COURSE_CONTENT_REFRESH) {
    const imported = units.find(item => item.name === unit.name);
    assert.ok(imported, unit.name);
    assert.equal(imported.examples, unit.newExamples, `${unit.name} 匯入來源應已是新版例句`);
    assert.equal(imported.dialogue, unit.newDialogue, `${unit.name} 匯入來源應已是新版對話`);
  }
});

test('course-content-refresh 失敗不寫水位（rollback，下次啟動再試）', async () => {
  const { refreshDefaultCourseContent } = await import('../src/lib/hr-tc-course-refresh-store.js');
  const calls = [];
  const client = {
    query: async sql => {
      calls.push(sql);
      if (/FROM hr_migration_watermarks/.test(sql)) return { rows: [], rowCount: 0 };
      if (/^UPDATE/.test(sql.trim())) throw new Error('db_down');
      return { rows: [], rowCount: 0 };
    },
    release: () => {},
  };
  await assert.rejects(refreshDefaultCourseContent({ connect: async () => client }), /db_down/);
  assert.ok(calls.includes('ROLLBACK'));
  assert.ok(!calls.some(sql => /INSERT INTO hr_migration_watermarks/.test(sql)), '失敗不可寫水位');
});
