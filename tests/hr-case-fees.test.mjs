import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CASE_FEE_DEFAULT_AMOUNT, CASE_FEE_LABELS, CASE_FEE_PAYER, CASE_FEE_TYPES, defaultAmountFor, defaultFeePlan, normalizeFeeInput, parseFeeAmount, summarizeFees,
} from '../src/lib/hr-case-fees.js';
import { createCaseFees, deleteCaseFee, listCaseFees, listHiredCaseFeesCases, updateCaseFee } from '../src/lib/hr-case-fees-store.js';

test('金額預設值符合約定', () => {
  assert.deepEqual(CASE_FEE_DEFAULT_AMOUNT, { certification_fee: 6000, chinese_training_fee: 20000, medical_first: 4000, medical_recheck: 2000, placement_fee: 60000 });
  assert.equal(CASE_FEE_PAYER.certification_fee, 'employer');
  for (const type of ['chinese_training_fee', 'medical_first', 'medical_recheck', 'placement_fee']) assert.equal(CASE_FEE_PAYER[type], 'worker');
});

test('家庭類預設有認證費、沒有 Placement fee；工廠有 6 萬 Placement fee、沒有認證費', () => {
  for (const job of ['家庭看護', '家庭幫傭']) {
    const types = defaultFeePlan(job).map(row => row.feeType);
    assert.deepEqual(types, ['certification_fee', 'chinese_training_fee', 'medical_first']);
    assert.equal(defaultAmountFor('placement_fee', job), null);
  }
  const factory = defaultFeePlan('工廠技術工');
  assert.deepEqual(factory.map(row => row.feeType), ['chinese_training_fee', 'medical_first', 'placement_fee']);
  assert.equal(factory.find(row => row.feeType === 'placement_fee').amount, 60000);
  assert.equal(defaultAmountFor('placement_fee', '工廠技術工'), 60000);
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
});

test('合計依付款人與已收／未收分開計算', () => {
  const s = summarizeFees([
    { payer: 'employer', amount: 6000, status: 'paid' }, { payer: 'worker', amount: 20000, status: 'unpaid' }, { payer: 'worker', amount: 4000, status: 'paid' },
  ]);
  assert.equal(s.total, 30000); assert.equal(s.paid, 10000); assert.equal(s.outstanding, 20000);
  assert.equal(s.byPayer.worker.outstanding, 20000);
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
      await updateCaseFee(db, principal, { id: 1, amount: 5 }), await deleteCaseFee(db, principal, 1),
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
  const allowed = new Set(['lib/hr-case-fees.js', 'lib/hr-case-fees-store.js', 'app/api/hr/case-fees/route.js', 'components/HrCaseFees.jsx', 'components/HrBilling.jsx']);
  for (const file of walk(SRC)) {
    const rel = file.slice(SRC.length).replace(/\\/g, '/');
    if (allowed.has(rel)) continue;
    const text = readFileSync(file, 'utf8');
    if (rel === 'lib/hr-migrations.js') continue;
    assert.ok(!/hr_case_fees|case-fees|HrCaseFees/.test(text), `${rel} 不可碰案件費用`);
  }
  const mgmt = readFileSync(join(SRC, 'components/HrManagement.jsx'), 'utf8');
  assert.doesNotMatch(mgmt, /HrCaseFees|case-fees/);
  assert.match(mgmt, /<HrBilling admin=\{data\.role==='admin'\}/);
  const billing = readFileSync(join(SRC, 'components/HrBilling.jsx'), 'utf8');
  assert.match(billing, /export default function HrBilling\(\{ admin = false \}\)/);
  assert.match(billing, /\{admin && <section className=\{styles\.caseFees\}/);
  assert.match(billing, /<HrCaseFees caseId=\{caseFees\.selectedId\}/);
  const portal = readFileSync(join(SRC, 'components/HrMemberPortal.jsx'), 'utf8');
  assert.match(portal, /<HrBilling\/>/);
  const route = readFileSync(join(SRC, 'app/api/hr/case-fees/route.js'), 'utf8');
  assert.match(route, /listHiredCaseFeesCases/);
  assert.match(route, /isAdminPrincipal\(principal\)/);
  assert.equal((route.match(/requestIsSameOrigin/g) || []).length, 4);
});

test('畫面文案中英文成對', () => {
  const text = readFileSync(join(SRC, 'components/HrCaseFees.jsx'), 'utf8');
  for (const key of ['title:', 'lead:', 'markPaid:', 'confirmDelete:', 'labels:']) assert.equal(text.split(key).length - 1, 2, key);
});
