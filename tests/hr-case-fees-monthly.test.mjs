import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { TL_DICTIONARY } from '../src/data/tl-dictionary.js';
import { assembleMonthlyFeeReport, CASE_FEE_ERRORS, buildMonthlyFeeCsv, filterMonthlyRowsUnpaid, formatMoney, normalizeFeeMonth, taipeiMonth } from '../src/lib/hr-case-fees.js';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
const kase = (id, hiredOn, extra = {}) => ({ id, case_number: `C-${id}`, job_type: '工廠技術工', hired_on: hiredOn, worker_name: `W${id}`, employer_name: `E${id}`, ...extra });
const fee = (id, caseId, feeType, payer, amount, extra = {}) => ({ id, case_id: caseId, fee_type: feeType, payer, amount, status: 'unpaid', paid_on: null, note: '', voided_at: null, ...extra });
const zero = { total: 0, paid: 0, outstanding: 0 };

test('normalizeFeeMonth：只接受 YYYY-MM（01–12），其他一律 null', () => {
  assert.equal(normalizeFeeMonth('2026-03'), '2026-03');
  assert.equal(normalizeFeeMonth(' 2026-12 '), '2026-12');
  for (const bad of ['2026-13', '2026-00', '2026-3', '26-03', 'abc', '', null, undefined, 202603, '2026-03-01', "2026-03'; DROP TABLE x;--", {}, []]) assert.equal(normalizeFeeMonth(bad), null, String(bad));
  assert.ok(CASE_FEE_ERRORS.bad_month.includes('YYYY-MM'));
});

test('taipeiMonth：以台灣時間（UTC+8）決定月份', () => {
  assert.equal(taipeiMonth(new Date('2026-03-31T15:59:59Z')), '2026-03');
  assert.equal(taipeiMonth(new Date('2026-03-31T16:00:00Z')), '2026-04');
  assert.equal(taipeiMonth(new Date('2026-12-31T16:00:00Z')), '2027-01');
});

test('formatMoney：TWD 用 NT$、PHP 用 ₱', () => {
  assert.equal(formatMoney(6000, 'TWD'), 'NT$6,000');
  assert.equal(formatMoney(84000.5, 'PHP'), '₱84,000.5');
  assert.equal(formatMoney(null, 'PHP'), '₱0');
});

test('月報：月份由新到舊、預設最新有錄用的月份、列出當月工人與費用、作廢的不計入、新台幣與披索分開合計', () => {
  const cases = [kase(1, '2026-03-01'), kase(2, '2026-03-31', { job_type: '家庭看護' }), kase(3, '2026-04-01'), kase(4, '2026-01-15'), kase(5, 'bad-date')];
  const fees = [
    fee(1, 1, 'chinese_training_fee', 'worker', 20000), fee(2, 1, 'medical_first', 'worker', 4000, { status: 'paid', paid_on: '2026-03-05' }), fee(3, 1, 'placement_fee', 'worker', 60000, { voided_at: '2026-03-06' }),
    fee(4, 2, 'certification_fee', 'employer', 6000), fee(5, 2, 'chinese_training_fee', 'worker', 29000),
    fee(6, 3, 'chinese_training_fee', 'worker', 20000), fee(7, 4, 'medical_first', 'worker', 4000),
  ];
  const latest = assembleMonthlyFeeReport({ cases, fees });
  assert.deepEqual(latest.months.map(item => item.month), ['2026-04', '2026-03', '2026-01']);
  assert.equal(latest.month, '2026-04');
  assert.equal(latest.rows.length, 1);

  const march = assembleMonthlyFeeReport({ cases, fees, month: '2026-03' });
  assert.deepEqual(march.rows.map(row => row.caseNumber), ['C-1', 'C-2']);
  const first = march.rows[0];
  assert.equal(first.workerName, 'W1');
  assert.equal(first.employerName, 'E1');
  assert.deepEqual(first.fees.map(item => item.feeType), ['chinese_training_fee', 'medical_first'], '作廢的 Placement fee 不列出');
  assert.deepEqual(first.byCurrency, { PHP: { total: 24000, paid: 4000, outstanding: 20000 }, TWD: zero });

  const family = march.rows[1];
  assert.equal(family.fees.find(item => item.feeType === 'certification_fee').currency, 'TWD');
  assert.equal(family.fees.find(item => item.feeType === 'chinese_training_fee').currency, 'PHP');
  assert.deepEqual(family.byCurrency, { PHP: { total: 29000, paid: 0, outstanding: 29000 }, TWD: { total: 6000, paid: 0, outstanding: 6000 } }, '認證費（NT$）與其他費用（₱）不加在一起');

  assert.deepEqual(march.summary, { hired: 2, byCurrency: { PHP: { total: 53000, paid: 4000, outstanding: 49000 }, TWD: { total: 6000, paid: 0, outstanding: 6000 } },
    byPayerCurrency: { employer: { PHP: zero, TWD: { total: 6000, paid: 0, outstanding: 6000 } }, worker: { PHP: { total: 53000, paid: 4000, outstanding: 49000 }, TWD: zero } } });
  const marchMonth = march.months.find(item => item.month === '2026-03');
  assert.equal(marchMonth.hired, 2);
  assert.deepEqual(marchMonth.byCurrency, march.summary.byCurrency, '月份清單的金額與當月合計一致');
  assert.ok(!march.months.some(item => item.month === 'bad-date'), '錄用日格式不對的案件不會產生月份');
  assert.ok(!('total' in march.summary), '不提供把兩種幣別加在一起的總額');
});

test('月報：沒有錄用的月份回空清單與 0；完全沒有資料時預設本月；金額四捨五入到分', () => {
  const empty = assembleMonthlyFeeReport({ cases: [kase(1, '2026-03-10')], fees: [], month: '2020-05' });
  assert.deepEqual(empty.rows, []);
  assert.deepEqual(empty.summary, { hired: 0, byCurrency: { PHP: zero, TWD: zero }, byPayerCurrency: { employer: { PHP: zero, TWD: zero }, worker: { PHP: zero, TWD: zero } } });
  assert.equal(empty.month, '2020-05');
  assert.equal(empty.months.length, 1);

  const none = assembleMonthlyFeeReport({ now: new Date('2026-07-20T00:00:00Z') });
  assert.deepEqual(none.months, []);
  assert.equal(none.month, '2026-07');
  assert.equal(none.summary.hired, 0);

  const rounding = assembleMonthlyFeeReport({ cases: [kase(1, '2026-03-10')], fees: [fee(1, 1, 'medical_first', 'worker', 0.1), fee(2, 1, 'placement_fee', 'worker', 0.2)], month: '2026-03' });
  assert.equal(rounding.rows[0].byCurrency.PHP.total, 0.3, '0.1 + 0.2 不會變成 0.30000000000000004');
  assert.equal(rounding.summary.byCurrency.PHP.total, 0.3);
});

test('API 與畫面：月報只給系統管理員；「案件費用」多一個「每月應收」分頁；三語文字齊全', async () => {
  const route = await read('../src/app/api/hr/case-fees/route.js');
  assert.match(route, /params\.get\('report'\) === 'monthly'\) return respond\(await monthlyCaseFeeReport\(pool, ctx\.principal, params\.get\('month'\)\)\)/);
  const store = await read('../src/lib/hr-case-fees-store.js');
  assert.match(store, /if \(!isAdminPrincipal\(principal\)\) return fail\(403, 'forbidden'\)/);
  assert.match(store, /AT TIME ZONE 'Asia\/Taipei'/);
  assert.match(store, /cand\.status='passed'/, '只列出已錄用的案件');
  const monthlyStore = store.slice(store.indexOf('export async function monthlyCaseFeeReport'));
  assert.doesNotMatch(monthlyStore, /INSERT INTO hr_case_fees/, '月報讀取不補建費用');

  const admin = await read('../src/components/HrCaseFeesAdmin.jsx');
  assert.match(admin, /import HrCaseFeesMonthly from '@\/components\/HrCaseFeesMonthly'/);
  assert.match(admin, /byCase: '依案件', monthly: '每月應收'/);
  assert.match(admin, /byCase: 'By case', monthly: 'Monthly receivables'/);
  assert.match(admin, /tab === 'monthly' \? <HrCaseFeesMonthly onOpenCase=\{openCase\}\/>/);
  for (const english of ['By case', 'Monthly receivables']) assert.ok(TL_DICTIONARY[english], `缺菲律賓語：${english}`);

  const monthly = await read('../src/components/HrCaseFeesMonthly.jsx');
  for (const lang of ['zh', 'en', 'tl']) assert.match(monthly, new RegExp(`\\n  ${lang}: \\{`), `缺 ${lang} 文字`);
  assert.match(monthly, /errors: \{ forbidden: '只有系統管理員可以管理案件費用。'/);
  assert.match(monthly, /t\.errors\[json\.code\]/, '錯誤依代碼顯示對應語言');
  assert.match(monthly, /report=monthly/);
  assert.match(monthly, /formatFeeAmount\(fee\.amount, fee\.feeType\)/, '每項費用依費用類型顯示 NT$ 或 ₱');
  assert.doesNotMatch(monthly, /formatPeso/, '合計不可一律當披索');
  assert.match(monthly, /buildMonthlyFeeCsv\(\{ \.\.\.data, rows: visibleRows \}, t\.labels\)/, 'CSV 跟隨目前篩選匯出');
  assert.match(monthly, /filterMonthlyRowsUnpaid\(data\?\.rows\)/, '可只看未收');
  assert.match(monthly, /onOpenCase\?\.\(row\)/, '可按案件跳轉');
});

test('每月應收：未收篩選與 CSV 匯出', () => {
  const cases = [kase(1, '2026-03-01'), kase(2, '2026-03-02')];
  const fees = [fee(1, 1, 'certification_fee', 'employer', 6000), fee(2, 2, 'medical_first', 'worker', 4000, { status: 'paid', paid_on: '2026-03-05' })];
  const report = assembleMonthlyFeeReport({ cases, fees, month: '2026-03' });
  const unpaid = filterMonthlyRowsUnpaid(report.rows);
  assert.deepEqual(unpaid.map(row => row.caseNumber), ['C-1']);
  const csv = buildMonthlyFeeCsv(report);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /"month","hired_on","case_number"/);
  assert.match(csv, /"2026-03","2026-03-01","C-1".*"certification_fee".*"TWD","6000","unpaid"/);
  assert.match(csv, /"C-2".*"paid","2026-03-05"/);
});
