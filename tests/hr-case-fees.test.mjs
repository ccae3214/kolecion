import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CASE_FEE_DEFAULT_AMOUNT, CASE_FEE_LABELS, CASE_FEE_PAYER, CASE_FEE_TYPES, currencyForFeeType, defaultAmountFor, defaultFeePlan, formatFeeAmount, normalizeFeeBatchInput, normalizeFeeInput, normalizeFeeVoidInput, parseFeeAmount, summarizeFees,
} from '../src/lib/hr-case-fees.js';
import { batchUpdateCaseFees, createCaseFees, ensureDefaultCaseFeesForCase, listCaseFees, listHiredCaseFeesCases, updateCaseFee, voidCaseFee } from '../src/lib/hr-case-fees-store.js';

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

test('批次更新輸入驗證', () => {
  assert.equal(normalizeFeeBatchInput({ caseId: 1, status: 'paid' }).value.status, 'paid');
  assert.deepEqual(normalizeFeeBatchInput({ caseId: 1, status: 'paid', ids: [2, 3], paidOn: '2026-12-17' }).value, { caseId: 1, status: 'paid', ids: [2, 3], paidOn: '2026-12-17' });
  assert.equal(normalizeFeeBatchInput({ caseId: 0, status: 'paid' }).code, 'bad_case');
  assert.equal(normalizeFeeBatchInput({ caseId: 1, status: 'void' }).code, 'bad_action');
  assert.equal(normalizeFeeBatchInput({ caseId: 1, status: 'paid', ids: ['x'] }).code, 'bad_body');
  assert.equal(normalizeFeeBatchInput({ caseId: 1, status: 'paid', paidOn: '2026-02-30' }).code, 'bad_date');
});

const feeRow = (id, extra = {}) => ({ id, case_label: 'C-4', fee_type: 'medical_first', payer: 'worker', amount: 4000, status: 'unpaid', paid_on: null, note: '', ...extra });

test('批次更新只改未作廢的列，收款日可指定或沿用，並逐筆留下明細', async () => {
  const calls = [];
  const db = { query: async (sql, params) => {
    if (/FROM hr_cases/.test(sql)) return { rows: [{ id: 4, case_number: 'C-4' }] };
    if (/SELECT .* FROM hr_case_fees WHERE case_id=\$1/.test(sql)) {
      calls.push({ kind: 'before', sql, params });
      return { rows: [feeRow(1), feeRow(2, { fee_type: 'placement_fee', amount: 60000 })] };
    }
    if (/UPDATE hr_case_fees/.test(sql)) {
      calls.push({ kind: 'update', sql, params });
      return { rows: [feeRow(1, { status: 'paid', paid_on: '2026-12-17' }), feeRow(2, { fee_type: 'placement_fee', amount: 60000, status: 'paid', paid_on: '2026-12-17' })] };
    }
    throw new Error(sql);
  } };
  const result = await batchUpdateCaseFees(db, { role: 'admin' }, { caseId: 4, status: 'paid', paidOn: '2026-12-17' });
  const updates = calls.filter(call => call.kind === 'update');
  assert.equal(result.body.updated, 2);
  assert.match(updates[0].sql, /voided_at IS NULL/);
  assert.deepEqual(updates[0].params, ['paid', '2026-12-17', 4]);
  // 摘要說 2 筆，明細要能查到是哪 2 筆、金額與改後的收款狀態／收款日。
  assert.equal(result.body.auditDetails.length, 2);
  assert.deepEqual(result.body.auditDetails.map(item => item.label), ['C-4 · 體檢費（第一次）', 'C-4 · Placement fee']);
  assert.equal(result.body.auditDetails[0].before['收款狀態'], '未收');
  assert.equal(result.body.auditDetails[0].after['收款狀態'], '已收');
  assert.equal(result.body.auditDetails[0].after['收款日'], '2026-12-17');
  assert.equal(result.body.auditDetails[0].before['金額'], '₱4,000');
  assert.equal(result.body.auditDetails[1].before['金額'], '₱60,000');
  await batchUpdateCaseFees(db, { role: 'admin' }, { caseId: 4, status: 'unpaid', ids: [1] });
  const updates2 = calls.filter(call => call.kind === 'update');
  assert.match(updates2[1].sql, /id=ANY\(\$3::bigint\[\]\)/);
  assert.deepEqual(updates2[1].params, ['unpaid', 4, [1]]);
  assert.equal((await batchUpdateCaseFees(db, { role: 'worker' }, { caseId: 4, status: 'paid' })).status, 403);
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
    if (/pg_advisory_xact_lock/.test(sql)) return { rows: [] };
    if (/FROM hr_cases/.test(sql)) return { rows: [{ id: 7, case_number: 'C-7', job_type: '工廠技術工' }] };
    if (/SELECT fee_type FROM hr_case_fees/.test(sql)) return { rows: [{ fee_type: 'medical_first' }] };
    if (/INSERT INTO hr_case_fees/.test(sql)) { inserts.push(params); return { rows: [{ id: inserts.length }] }; }
    throw new Error(sql);
  } };
  const result = await createCaseFees(db, { role: 'admin' }, { caseId: 7, plan: true }, 'admin');
  assert.equal(result.body.created, 2);
  assert.deepEqual(inserts.map(p => [p[2], p[3], p[4]]), [['chinese_training_fee', 'worker', 20000], ['placement_fee', 'worker', 60000]]);
  assert.equal(result.body.auditDetails.length, 2, '批次建立也要逐筆留下明細');
});


test('listCaseFees 只讀取，不再自動補建（舊案件用依職類按鈕補）', async () => {
  const sqls = [];
  const db = { query: async sql => {
    sqls.push(sql);
    if (/FROM hr_cases/.test(sql)) return { rows: [{ id: 7, case_number: 'C-7', job_type: '家庭看護' }] };
    if (/FROM hr_case_fees WHERE case_id=\$1 ORDER BY id/.test(sql)) return { rows: [{ id: 1, fee_type: 'medical_first', payer: 'worker', amount: 4000, status: 'unpaid', voided_at: null }] };
    throw new Error(sql);
  } };
  const result = await listCaseFees(db, { role: 'admin' }, 7);
  assert.equal(result.status, 200);
  assert.equal(result.body.fees.length, 1);
  assert.equal(result.body.jobType, '家庭看護');
  assert.ok(!sqls.some(sql => /INSERT INTO hr_case_fees/.test(sql)), '讀取不寫入');
  assert.ok(!sqls.some(sql => /SELECT fee_type FROM hr_case_fees/.test(sql)), '讀取不檢查預設費');
});

test('ensureDefaultCaseFeesForCase 可在建案時自動建立預設費用', async () => {
  const inserts = [];
  const db = { query: async (sql, params) => {
    if (/pg_advisory_xact_lock/.test(sql)) return { rows: [] };
    if (/FROM hr_cases/.test(sql)) return { rows: [{ id: 9, case_number: 'C-9', job_type: '工廠技術工' }] };
    if (/SELECT fee_type FROM hr_case_fees/.test(sql)) return { rows: [] };
    if (/INSERT INTO hr_case_fees/.test(sql)) { inserts.push(params); return { rows: [{ id: inserts.length }] }; }
    throw new Error(sql);
  } };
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

test('費用資料只出現在費用專用檔案；只給系統管理員看', () => {
  const src = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return src(path);
    return ['.js', '.jsx', '.mjs', '.css'].includes(path.slice(path.lastIndexOf('.'))) ? [path] : [];
  });
  const needle = /case-fee|case_fees|hr_case_fees|HrCaseFees/i;
  const allowed = new Set(['lib/hr-case-fees.js', 'lib/hr-case-fees-store.js', 'app/api/hr/case-fees/route.js', 'components/HrCaseFees.jsx', 'components/HrCaseFeesAdmin.jsx', 'components/HrCaseFeesAdmin.module.css', 'components/HrCaseFeesMonthly.jsx', 'components/HrManagement.jsx', 'components/HrWorkerHomeCards.jsx', 'lib/hr-expiry-reminders-store.js', 'lib/hr-migrations.js', 'lib/hr-retention.js', 'lib/hr-inbox-store.js', 'app/api/hr/route.js', 'app/api/hr/_post/cases.js']);
  const files = src(SRC).filter(path => needle.test(readFileSync(path, 'utf8'))).map(path => path.slice(SRC.length).replace(/\\/g, '/'));
  for (const f of files) assert.ok(allowed.has(f), 'unexpected file references case fees: ' + f);
  for (const required of ['lib/hr-case-fees-store.js','app/api/hr/case-fees/route.js','components/HrCaseFees.jsx','components/HrCaseFeesAdmin.jsx']) assert.ok(files.includes(required), 'missing: '+required);

  // 錄用建案時自動建立預設費用；首頁只經 listMyCaseFees 讀付款人自己應付，
  // 不可直接查 hr_case_fees 或用管理員的 listCaseFees。
  // 錄用／手動建案時可自動建立預設費用（伺服器內部，第四輪第 11 項手動建案共用副作用），但 route.js 不可讀取/回傳費用資料。
  const hrRoute = readFileSync(join(SRC, 'app/api/hr/route.js'), 'utf8');
  assert.match(hrRoute, /ensureDefaultCaseFeesForCase\(client, caseId, actor\)/);
  assert.doesNotMatch(hrRoute, /listMyCaseFees|myFees|myPayments/, '主 payload 不可下費用給非管理員');
  assert.doesNotMatch(hrRoute, /listCaseFees|createCaseFees|voidCaseFee|hr_case_fees/);
  const store = readFileSync(join(SRC, 'lib/hr-case-fees-store.js'), 'utf8');
  assert.match(store, /if \(!isAdminPrincipal\(principal\)\) return fail\(403, 'forbidden'\);\n  const role/, 'mine 非管理員先擋下');

  const mgmt = readFileSync(join(SRC, 'components/HrManagement.jsx'), 'utf8');
  assert.match(mgmt, /<HrCaseFeesAdmin admin=\{data\.role==='admin'\}\/?>/);
  assert.match(mgmt, /caseFees/);
  assert.doesNotMatch(mgmt, /<HrBilling/);

  const admin = readFileSync(join(SRC, 'components/HrCaseFeesAdmin.jsx'), 'utf8');
  assert.match(admin, /export default function HrCaseFeesAdmin\(\{ admin = false \}\)/);
  assert.match(admin, /\/api\/hr\/case-fees/);
  assert.match(admin, /<HrCaseFees caseId=\{caseFees\.selectedId\}\/>/);
  assert.match(admin, /<HrCaseFeesMonthly onOpenCase=\{openCase\}\/>/);
  assert.doesNotMatch(admin, /\/api\/hr\/billing/);

  const portal = readFileSync(join(SRC, 'components/HrMemberPortal.jsx'), 'utf8');
  assert.doesNotMatch(portal, /HrBilling|HrCaseFeesAdmin|hr-billing/);

  const route = readFileSync(join(SRC, 'app/api/hr/case-fees/route.js'), 'utf8');
  assert.match(route, /listHiredCaseFeesCases/);
  assert.match(route, /isAdminPrincipal\(principal\)/);
  assert.match(route, /voidCaseFee/);
  assert.match(route, /type === 'void-fee'/);
  assert.doesNotMatch(route, /export async function DELETE/);
  assert.equal((route.match(/requestIsSameOrigin/g) || []).length, 3);
});

test('每種費用操作都把被改到的紀錄放進操作紀錄明細，而不是只有筆數', () => {
  const store = readFileSync(join(SRC, 'lib/hr-case-fees-store.js'), 'utf8');
  assert.match(store, /auditDetail\(row, null, paymentFields\(row\)\)/, '建立');
  assert.match(store, /auditDetail\(after, diff\.before, diff\.after\)/, '單筆更新');
  assert.match(store, /auditDetail\(row, paymentFields\(before\), paymentFields\(row\)\)/, '批次更新');
  assert.match(store, /auditDetail\(after, voidFields\(current\), voidFields\(after\)\)/, '作廢');
  const route = readFileSync(join(SRC, 'app/api/hr/case-fees/route.js'), 'utf8');
  assert.match(route, /details: body\.auditDetails/, 'API 把明細寫進管理員操作紀錄');
});


test('認證費幣別為 TWD（雇主），其他案件費用為 PHP', () => {
  assert.equal(currencyForFeeType('certification_fee'), 'TWD');
  for (const type of ['chinese_training_fee', 'cav_training_fee', 'medical_first', 'medical_recheck', 'placement_fee']) assert.equal(currencyForFeeType(type), 'PHP');
  assert.equal(formatFeeAmount(6000, 'certification_fee'), 'NT$6,000');
  assert.equal(formatFeeAmount(20000, 'chinese_training_fee'), '₱20,000');
  assert.equal(formatFeeAmount(29000, 'cav_training_fee'), '₱29,000');
});
test('畫面文案中英文成對，且不再用 window.prompt', () => {
  const text = readFileSync(join(SRC, 'components/HrCaseFees.jsx'), 'utf8');
  for (const key of ['title:', 'lead:', 'markPaid:', 'voidAction:', 'voidTitle:', 'editTitle:', 'labels:']) assert.equal(text.split(key).length - 1, 3, key); // zh／en／tl 三語
  assert.doesNotMatch(text, /confirmDelete|刪除這筆費用/);
  assert.doesNotMatch(text, /window\.prompt|\bprompt\(/);
  assert.match(text, /type: 'batch'/);
  assert.match(text, /feeType: 'medical_recheck'/);
});
