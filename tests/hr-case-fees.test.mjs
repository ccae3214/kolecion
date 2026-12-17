import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CASE_FEE_DEFAULT_AMOUNT, CASE_FEE_LABELS, CASE_FEE_PAYER, CASE_FEE_TYPES, currencyForFeeType, defaultAmountFor, defaultFeePlan, formatFeeAmount, normalizeFeeInput, normalizeFeeVoidInput, parseFeeAmount, summarizeFees,
} from '../src/lib/hr-case-fees.js';
import { createCaseFees, listCaseFees, listHiredCaseFeesCases, updateCaseFee, voidCaseFee } from '../src/lib/hr-case-fees-store.js';

test('金額預設值符合約定', () => {
  assert.deepEqual(CASE_FEE_DEFAULT_AMOUNT, { certification_fee: 6000, chinese_training_fee: 20000, cav_training_fee: 29000, medical_first: 4000, medical_recheck: 2000, placement_fee: 60000 });
  assert.equal(CASE_FEE_PAYER.certification_fee, 'employer');
  for (const type of ['chinese_training_fee', 'cav_training_fee', 'medical_first', 'medical_recheck', 'placement_fee']) assert.equal(CASE_FEE_PAYER[type], 'worker');
});

test('家庭類收 CAV(Q8) 29000 + Kolecion中文訓練費20000，無辦件費；非家庭類收6萬PHP辦件費+中文訓練費20000', () => {
  for (const job of ['家庭看護', '家庭幫傭']) {
    const plan = defaultFeePlan(job);
    assert.deepEqual(plan.map(row => row.feeType), ['certification_fee', 'cav_training_fee', 'chinese_training_fee', 'medical_first']);
    assert.equal(plan.find(row => row.feeType === 'cav_training_fee').amount, 29000);
    assert.equal(plan.find(row => row.feeType === 'chinese_training_fee').amount, 20000);
    assert.ok(!plan.some(row => row.feeType === 'placement_fee'));
    assert.equal(defaultAmountFor('placement_fee', job), null);
    assert.equal(defaultAmountFor('cav_training_fee', job), 29000);
    assert.equal(defaultAmountFor('chinese_training_fee', job), 20000);
  }
  for (const job of ['工廠技術工', '餐廳服務', '']) {
    const plan = defaultFeePlan(job);
    assert.deepEqual(plan.map(row => row.feeType), ['chinese_training_fee', 'medical_first', 'placement_fee']);
    assert.equal(plan.find(row => row.feeType === 'placement_fee').amount, 60000);
    assert.equal(plan.find(row => row.feeType === 'chinese_training_fee').amount, 20000);
    assert.equal(defaultAmountFor('placement_fee', job), 60000);
    assert.equal(defaultAmountFor('chinese_training_fee', job), 20000);
  }
});

test('金額與輸入驗證', () => {
  assert.equal(parseFeeAmount('6,000'), 6000);
  assert.equal(parseFeeAmount('0'), null);
  assert.equal(parseFeeAmount('-5'), null);
  assert.equal(parseFeeAmount('abc'), null);
  assert.equal(normalizeFeeInput({ feeType: 'x', amount: 1 }).code, 'bad_type');
  assert.equal(normalizeFeeInput({ feeType: 'medical_first', amount: 'x' }).code, 'bad_amount');
  assert.equal(normalizeFeeInput({ feeType: 'medical_first', amount: 4000 }).value.payer, 'worker');
  assert.equal(normalizeFeeInput({ id: 1, paidOn: '2026-02-30' }, { partial: true }).code, 'bad_date');
  assert.equal(normalizeFeeInput({ note: 'x'.repeat(301) }, { partial: true }).code, 'note_long');
  assert.equal(normalizeFeeVoidInput({ id: 1, reason: '' }).code, 'reason_required');
  assert.equal(normalizeFeeVoidInput({ id: 1, reason: 'x'.repeat(301) }).code, 'reason_long');
  assert.deepEqual(normalizeFeeVoidInput({ id: 9, reason: ' 誤植 ' }).value, { id: 9, reason: '誤植' });
});

test('合計依付款人與已收／未收分開計算', () => {
  const s = summarizeFees([
    { payer: 'employer', amount: 6000, status: 'paid' }, { payer: 'worker', amount: 20000, status: 'unpaid' }, { payer: 'worker', amount: 4000, status: 'paid' },
  ]);
  assert.equal(s.total, 30000); assert.equal(s.paid, 10000); assert.equal(s.outstanding, 20000);
  assert.equal(s.byPayer.worker.outstanding, 20000);
});

test('作廢的費用不計入合計，但紀錄仍可保留', () => {
  const s = summarizeFees([
    { payer: 'worker', amount: 20000, status: 'unpaid' },
    { payer: 'worker', amount: 4000, status: 'paid', voided_at: '2026-12-15T00:00:00Z' },
  ]);
  assert.equal(s.total, 20000);
  assert.equal(s.paid, 0);
  assert.equal(s.outstanding, 20000);
});

test('中英文費用名稱齊全', () => {
  for (const type of CASE_FEE_TYPES) { assert.ok(CASE_FEE_LABELS.zh[type]); assert.ok(CASE_FEE_LABELS.en[type]); }
});

test('非系統管理員一律被擋，連資料庫都不會碰', async () => {
  const db = { query: async () => { throw new Error('不應查詢資料庫'); } };
  for (const role of ['employer', 'worker', 'agency', 'training_center', undefined]) {
    const principal = { role };
    for (const result of [
      await listCaseFees(db, principal, 1), await listHiredCaseFeesCases(db, principal), await createCaseFees(db, principal, { caseId: 1, plan: true }, 'x'),
      await updateCaseFee(db, principal, { id: 1, amount: 5 }), await voidCaseFee(db, principal, { id: 1, reason: '誤植' }, 'x'),
    ]) { assert.equal(result.status, 403); assert.equal(result.body.code, 'forbidden'); }
  }
});

test('管理員依職類一鍵建立，已存在的項目不重複', async () => {
  const inserts = [];
  const db = { query: async (sql, params) => {
    if (/FROM hr_cases/.test(sql)) return { rows: [{ id: 7, case_number: 'C-7', job_type: '工廠技術工' }] };
    if (/SELECT fee_type FROM hr_case_fees/.test(sql)) return { rows: [{ fee_type: 'medical_first' }] };
    if (/INSERT INTO hr_case_fees/.test(sql)) { inserts.push(params); return { rows: [{ id: inserts.length }] }; }
    throw new Error(sql);
  } };
  const result = await createCaseFees(db, { role: 'admin' }, { caseId: 7, plan: true }, 'admin');
  assert.equal(result.body.created, 2);
  assert.deepEqual(inserts.map(p => [p[2], p[3], p[4]]), [['chinese_training_fee', 'worker', 20000], ['placement_fee', 'worker', 60000]]);
});


test('listCaseFees auto-creates default fees by job type (idempotent)', async () => {
  const inserts = [];
  let feeTypes = [];
  const db = { query: async (sql, params) => {
    if (/FROM hr_cases/.test(sql)) return { rows: [{ id: 7, case_number: 'C-7', job_type: '家庭看護' }] };
    if (/SELECT fee_type FROM hr_case_fees/.test(sql)) return { rows: feeTypes.map(fee_type => ({ fee_type })) };
    if (/INSERT INTO hr_case_fees/.test(sql)) { inserts.push(params); feeTypes.push(params[2]); return { rows: [{ id: inserts.length }] }; }
    if (/FROM hr_case_fees WHERE case_id=\$1 ORDER BY id/.test(sql)) return { rows: feeTypes.map((fee_type, i) => ({ id: i+1, case_id: 7, fee_type, payer: 'worker', amount: 1, status: 'unpaid', voided_at: null })) };
    throw new Error(sql);
  } };
  const result = await listCaseFees(db, { role: 'admin' }, 7);
  assert.equal(result.status, 200);
  assert.deepEqual(inserts.map(p => p[2]), ['certification_fee', 'cav_training_fee', 'chinese_training_fee', 'medical_first']);
  inserts.length = 0;
  const result2 = await listCaseFees(db, { role: 'admin' }, 7);
  assert.equal(result2.status, 200);
  assert.deepEqual(inserts, []);
});

test('voided fee type is not auto-recreated', async () => {
  const inserts = [];
  const db = { query: async (sql, params) => {
    if (/FROM hr_cases/.test(sql)) return { rows: [{ id: 8, case_number: 'C-8', job_type: '家庭看護' }] };
    // cav_training_fee was voided but still exists -> must NOT be recreated
    if (/SELECT fee_type FROM hr_case_fees/.test(sql)) return { rows: [{ fee_type: 'certification_fee' }, { fee_type: 'cav_training_fee' }, { fee_type: 'chinese_training_fee' }, { fee_type: 'medical_first' }] };
    if (/INSERT INTO hr_case_fees/.test(sql)) { inserts.push(params); return { rows: [{ id: 99 }] }; }
    if (/FROM hr_case_fees WHERE case_id=\$1 ORDER BY id/.test(sql)) return { rows: [] };
    throw new Error(sql);
  } };
  const result = await listCaseFees(db, { role: 'admin' }, 8);
  assert.equal(result.status, 200);
  assert.deepEqual(inserts, []);
});

test('ensureDefaultCaseFeesForCase 可在建案時自動建立預設費用', async () => {
  const inserts = [];
  const db = { query: async (sql, params) => {
    if (/FROM hr_cases/.test(sql)) return { rows: [{ id: 9, case_number: 'C-9', job_type: '工廠技術工' }] };
    if (/SELECT fee_type FROM hr_case_fees/.test(sql)) return { rows: [] };
    if (/INSERT INTO hr_case_fees/.test(sql)) { inserts.push(params); return { rows: [{ id: inserts.length }] }; }
    throw new Error(sql);
  } };
  const { ensureDefaultCaseFeesForCase } = await import('../src/lib/hr-case-fees-store.js');
  const out = await ensureDefaultCaseFeesForCase(db, 9, 'admin');
  assert.deepEqual(out, { created: 3, label: 'C-9' });
  assert.deepEqual(inserts.map(p => [p[2], p[4], String(p[5])]), [['chinese_training_fee', 20000, 'admin'], ['medical_first', 4000, 'admin'], ['placement_fee', 60000, 'admin']]);
});
test('管理員只取得已錄用案件（人選 passed 且綁定案件）', async () => {
  const sqls = [];
  const db = { query: async sql => {
    sqls.push(sql);
    return { rows: [{ id: 7, case_number: 'C-7', worker_name: 'Ana', employer_name: 'Acme', job_type: '家庭看護' }] };
  } };
  const result = await listHiredCaseFeesCases(db, { role: 'admin' });
  assert.equal(result.status, 200);
  assert.equal(result.body.cases.length, 1);
  assert.match(sqls[0], /cand\.case_id=c\.id/);
  assert.match(sqls[0], /cand\.status='passed'/);
});

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) { const full = join(dir, name); if (statSync(full).isDirectory()) walk(full, out); else if (/\.(jsx?|mjs)$/.test(name)) out.push(full); }
  return out;
}

test('費用資料只出現在管理員專用檔案，不外洩到工人／雇主／其他 API', () => {
  const src = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return src(path);
    return ['.js', '.jsx', '.mjs', '.css'].includes(path.slice(path.lastIndexOf('.'))) ? [path] : [];
  });
  const needle = /case-fee|case_fees|hr_case_fees|HrCaseFees/i;
  const allowed = new Set(['lib/hr-case-fees.js', 'lib/hr-case-fees-store.js', 'app/api/hr/case-fees/route.js', 'components/HrCaseFees.jsx', 'components/HrBilling.jsx', 'components/HrBilling.module.css', 'components/HrCaseFeesMonthly.jsx', 'lib/hr-migrations.js', 'app/api/hr/route.js']);
  const files = src(SRC).filter(path => needle.test(readFileSync(path, 'utf8'))).map(path => path.slice(SRC.length).replace(/\\/g, '/'));
  for (const f of files) assert.ok(allowed.has(f), 'unexpected file references case fees: ' + f);
  for (const required of ['lib/hr-case-fees-store.js','app/api/hr/case-fees/route.js','components/HrCaseFees.jsx','components/HrBilling.jsx']) assert.ok(files.includes(required), 'missing: '+required);

  // 錄用建案時可自動建立預設費用（伺服器內部），但 route.js 不可讀取/回傳費用資料。
  const hrRoute = readFileSync(join(SRC, 'app/api/hr/route.js'), 'utf8');
  assert.match(hrRoute, /ensureDefaultCaseFeesForCase\(client, caseId, actor\)/);
  assert.doesNotMatch(hrRoute, /listCaseFees|createCaseFees|voidCaseFee|hr_case_fees/);

  const mgmt = readFileSync(join(SRC, 'components/HrManagement.jsx'), 'utf8');
  assert.match(mgmt, /<HrBilling admin=\{data\.role==='admin'\}\/?>/);
  assert.match(mgmt, /caseFees/);
  assert.doesNotMatch(mgmt, /<HrBilling\/>/);

  const billing = readFileSync(join(SRC, 'components/HrBilling.jsx'), 'utf8');
  assert.match(billing, /export default function HrBilling\(\{ admin = false \}\)/);
  assert.match(billing, /\/api\/hr\/case-fees/);
  assert.match(billing, /<HrCaseFees caseId=\{caseFees\.selectedId\}\/>/);
  assert.doesNotMatch(billing, /\/api\/hr\/billing/);

  const portal = readFileSync(join(SRC, 'components/HrMemberPortal.jsx'), 'utf8');
  assert.doesNotMatch(portal, /HrBilling|hr-billing/);

  const route = readFileSync(join(SRC, 'app/api/hr/case-fees/route.js'), 'utf8');
  assert.match(route, /listHiredCaseFeesCases/);
  assert.match(route, /isAdminPrincipal\(principal\)/);
  assert.match(route, /voidCaseFee/);
  assert.match(route, /type === 'void-fee'/);
  assert.doesNotMatch(route, /export async function DELETE/);
  assert.equal((route.match(/requestIsSameOrigin/g) || []).length, 3);
});


test('認證費幣別為 TWD（雇主），其他案件費用為 PHP', () => {
  assert.equal(currencyForFeeType('certification_fee'), 'TWD');
  for (const type of ['chinese_training_fee', 'cav_training_fee', 'medical_first', 'medical_recheck', 'placement_fee']) assert.equal(currencyForFeeType(type), 'PHP');
  assert.equal(formatFeeAmount(6000, 'certification_fee'), 'NT$6,000');
  assert.equal(formatFeeAmount(20000, 'chinese_training_fee'), '₱20,000');
  assert.equal(formatFeeAmount(29000, 'cav_training_fee'), '₱29,000');
});
test('畫面文案中英文成對', () => {
  const text = readFileSync(join(SRC, 'components/HrCaseFees.jsx'), 'utf8');
  for (const key of ['title:', 'lead:', 'markPaid:', 'voidAction:', 'voidPrompt:', 'labels:']) assert.equal(text.split(key).length - 1, 2, key);
  assert.doesNotMatch(text, /confirmDelete|刪除這筆費用/);
});
