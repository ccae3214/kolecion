import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  NOTICE_REQUIRED, PLACEMENT_END_STATUSES, PLACEMENT_ERRORS, PLACEMENT_STATUSES, RENEWAL_STATUSES, buildPlacementView, canAccessAgency, endNotice,
  normalizeEndInput, normalizeNoticeInput, normalizePermitInput, normalizeReopenInput, placementActor, placementAttention, renewalPhase, sortPlacements, summarizePlacements,
} from '../src/lib/hr-placement.js';
import { endPlacement, ensurePlacementSchema, listPlacements, recordNotice, reopenPlacement, savePermit } from '../src/lib/hr-placement-store.js';
import { POST_ARRIVAL_STEP_KEYS } from '../src/lib/hr-post-arrival.js';
import { resetMigrationJobs } from '../src/lib/migrate-once.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const TODAY = '2026-12-06';

// ---- 純函式 ----
test('設定聘僱許可：日期、範圍、清除、續聘進度規則', () => {
  const ok = normalizePermitInput({ caseId: '3', permitEndOn: '2027-09-30', renewalStatus: 'filed' }, TODAY);
  assert.deepEqual(ok.value, { caseId: 3, permitEndOn: '2027-09-30', renewalStatus: 'filed' });
  assert.deepEqual(normalizePermitInput({ caseId: 3, permitEndOn: '' }, TODAY).value, { caseId: 3, permitEndOn: null, renewalStatus: 'pending' }, '留空＝清除，進度預設尚未處理');
  assert.equal(normalizePermitInput(null, TODAY).error, 'bad_body');
  assert.equal(normalizePermitInput({ caseId: 'x', permitEndOn: '2027-01-01' }, TODAY).error, 'bad_case');
  assert.equal(normalizePermitInput({ caseId: 3, permitEndOn: '2027-02-30' }, TODAY).error, 'bad_date');
  assert.equal(normalizePermitInput({ caseId: 3, permitEndOn: '2014-12-31' }, TODAY).error, 'permit_date_range');
  assert.equal(normalizePermitInput({ caseId: 3, permitEndOn: '2031-12-07' }, TODAY).error, 'permit_date_range', '超過未來 5 年');
  assert.equal(normalizePermitInput({ caseId: 3, permitEndOn: '2031-12-06' }, TODAY).value.permitEndOn, '2031-12-06');
  assert.equal(normalizePermitInput({ caseId: 3, permitEndOn: '2027-01-01', renewalStatus: 'maybe' }, TODAY).error, 'bad_renewal');
  for (const status of ['filed', 'approved', 'declined']) assert.equal(normalizePermitInput({ caseId: 3, renewalStatus: status }, TODAY).error, 'permit_required', status);
});

test('登記聘僱結束：原因、結束日（不能晚於今天）、備註長度', () => {
  const ok = normalizeEndInput({ caseId: 3, status: 'absconded', endedOn: '2026-12-05', note: ' 工廠主管回報 ' }, TODAY);
  assert.deepEqual(ok.value, { caseId: 3, status: 'absconded', endedOn: '2026-12-05', note: '工廠主管回報' });
  assert.equal(normalizeEndInput({ caseId: 3, status: 'active', endedOn: '2026-12-05' }, TODAY).error, 'bad_status');
  assert.equal(normalizeEndInput({ caseId: 3, status: 'terminated', endedOn: '' }, TODAY).error, 'bad_date');
  assert.equal(normalizeEndInput({ caseId: 3, status: 'terminated', endedOn: '2026-02-30' }, TODAY).error, 'bad_date');
  assert.equal(normalizeEndInput({ caseId: 3, status: 'terminated', endedOn: '2026-12-07' }, TODAY).error, 'end_in_future');
  assert.equal(normalizeEndInput({ caseId: 3, status: 'terminated', endedOn: TODAY }, TODAY).value.endedOn, TODAY, '今天可以');
  assert.equal(normalizeEndInput({ caseId: 3, status: 'terminated', endedOn: TODAY, note: 'x'.repeat(301) }, TODAY).error, 'note_long');
  assert.equal(normalizeEndInput({ caseId: 0, status: 'terminated', endedOn: TODAY }, TODAY).error, 'bad_case');
});

test('登記已通報：預設今天、不能晚於今天；改回在職一定要有原因', () => {
  assert.deepEqual(normalizeNoticeInput({ caseId: 3 }, TODAY).value, { caseId: 3, noticeSentOn: TODAY });
  assert.equal(normalizeNoticeInput({ caseId: 3, noticeSentOn: '2026-12-07' }, TODAY).error, 'notice_in_future');
  assert.equal(normalizeNoticeInput({ caseId: 3, noticeSentOn: 'abc' }, TODAY).error, 'bad_date');
  assert.deepEqual(normalizeReopenInput({ caseId: 3, reason: ' 登記錯人 ' }).value, { caseId: 3, reason: '登記錯人' });
  assert.equal(normalizeReopenInput({ caseId: 3, reason: '  ' }).error, 'reason_required');
  assert.equal(normalizeReopenInput({ caseId: 3, reason: 'a'.repeat(301) }).error, 'reason_long');
});

test('續聘階段：屆滿前 4 至 2 個月是申請期間，之後是最後補行，到期後過期；已處理的不再催', () => {
  const permit = { permitEndOn: '2027-09-30' }; // 申請期間起 2027-05-30、建議最晚 2027-07-30
  const at = (today, extra = {}) => renewalPhase({ ...permit, ...extra }, today);
  assert.equal(at('2027-05-29').phase, 'upcoming');
  assert.equal(at('2027-05-30').phase, 'window');
  assert.equal(at('2027-07-30').phase, 'window', '建議最晚日當天仍在申請期間');
  assert.equal(at('2027-07-31').phase, 'late');
  assert.equal(at('2027-09-30').phase, 'late', '到期當天仍可補行');
  assert.equal(at('2027-09-30').daysLeft, 0);
  assert.equal(at('2027-10-01').phase, 'expired');
  assert.deepEqual([at('2027-05-30').windowStart, at('2027-05-30').recommendedBy], ['2027-05-30', '2027-07-30']);
  for (const [status, phase] of [['filed', 'filed'], ['approved', 'approved'], ['declined', 'declined']]) {
    for (const day of ['2027-06-01', '2027-08-15', '2027-10-15']) assert.equal(at(day, { renewalStatus: status }).phase, phase, `${status} ${day}`);
  }
  assert.equal(renewalPhase({}, TODAY).phase, 'no_permit');
  assert.equal(renewalPhase({ permitEndOn: 'bad' }, TODAY).phase, 'no_permit');
  // 月底：6/30 往前 4 個月是 2 月底（不會溢位到 3 月）
  assert.equal(renewalPhase({ permitEndOn: '2027-06-30' }, '2027-01-01').windowStart, '2027-02-28');
  assert.equal(renewalPhase({ permitEndOn: '2027-05-31' }, '2027-01-01').recommendedBy, '2027-03-31');
});

test('通報期限：結束日加 3 日，準時、逾期、未通報；期滿返國不需要通報；可跨年', () => {
  const day = (status, endedOn, noticeSentOn, today) => endNotice({ status, endedOn, noticeSentOn }, today);
  assert.deepEqual(day('transferred', '2026-12-01', null, '2026-12-03'), { state: 'pending', dueOn: '2026-12-04', sentOn: null, daysLeft: 1 });
  assert.equal(day('terminated', '2026-12-01', null, '2026-12-04').state, 'pending', '期限當天還沒逾期');
  assert.equal(day('terminated', '2026-12-01', null, '2026-12-04').daysLeft, 0);
  assert.deepEqual(day('absconded', '2026-12-01', null, '2026-12-05'), { state: 'overdue', dueOn: '2026-12-04', sentOn: null, daysLeft: -1 });
  assert.equal(day('transferred', '2026-12-01', '2026-12-04', '2026-12-06').state, 'sent');
  assert.equal(day('transferred', '2026-12-01', '2026-12-02', '2026-12-06').state, 'sent');
  assert.equal(day('transferred', '2026-12-01', '2026-12-05', '2026-12-06').state, 'sent_late');
  assert.equal(day('completed', '2026-12-01', null, TODAY), null);
  assert.equal(day('active', '2026-12-01', null, TODAY), null);
  assert.equal(day('transferred', 'bad', null, TODAY), null);
  assert.equal(day('terminated', '2026-12-30', null, '2026-12-31').dueOn, '2027-01-02');
  assert.deepEqual(Object.keys(NOTICE_REQUIRED).sort(), [...PLACEMENT_END_STATUSES].sort());
});

test('權限：只有管理者與台灣仲介；菲律賓仲介、雇主、工作者都不行', () => {
  assert.deepEqual(placementActor({ role: 'admin' }), { agencyId: null });
  assert.deepEqual(placementActor({ role: 'agency', agency_type: 'taiwan', agency_id: 11 }), { agencyId: 11 });
  for (const principal of [{ role: 'agency', agency_type: 'philippines', agency_id: 2 }, { role: 'agency', agency_type: 'taiwan' }, { role: 'employer' }, { role: 'worker' }, { role: 'training_center' }, null, undefined]) {
    assert.equal(placementActor(principal), null, JSON.stringify(principal));
  }
  assert.equal(canAccessAgency({ agencyId: null }, 5), true);
  assert.equal(canAccessAgency({ agencyId: 5 }, 5), true);
  assert.equal(canAccessAgency({ agencyId: 5 }, 6), false);
  assert.equal(canAccessAgency(null, 5), false);
});

const baseRow = (extra = {}) => ({
  case_id: 3, case_number: 'C-2026-001', case_status: 'open', worker_id: 7, worker_name: 'Maria', nationality: '菲律賓', employer_name: '王先生', agency_id: 11,
  step_dates: { actual_entry: '2026-12-01', work_start: '2026-12-10' }, medical_status: 'not_scheduled',
  placement_status: null, permit_end_on: null, renewal_status: null, ended_on: null, end_note: null, notice_sent_on: null, updated_by: null, updated_at: null, ...extra,
});

test('名單的一筆：在職者帶續聘階段與入境後期限；已結束者帶通報期限；沒有紀錄一律當在職', () => {
  const active = buildPlacementView(baseRow({ permit_end_on: '2027-09-30' }), TODAY);
  assert.equal(active.status, 'active');
  assert.equal(active.entryOn, '2026-12-01');
  assert.equal(active.renewal.phase, 'upcoming');
  assert.equal(active.notice, null);
  const entryNotice = active.reminders.find(reminder => reminder.kind === 'entry_notification');
  assert.ok(entryNotice && entryNotice.overdue, '入境 12/01 的入國通報期限 12/04 已過');
  assert.equal(active.attention, 'urgent');

  const ended = buildPlacementView(baseRow({ placement_status: 'transferred', ended_on: '2026-12-05', end_note: '換新雇主' }), TODAY);
  assert.equal(ended.status, 'transferred');
  assert.deepEqual(ended.reminders, []);
  assert.equal(ended.renewal, null);
  assert.deepEqual(ended.notice, { state: 'pending', dueOn: '2026-12-08', sentOn: null, daysLeft: 2 });
  assert.equal(ended.attention, 'soon');

  const unknown = buildPlacementView(baseRow({ placement_status: 'weird', step_dates: null }), TODAY);
  assert.equal(unknown.status, 'active');
  assert.deepEqual(unknown.reminders, []);
  assert.equal(unknown.renewal.phase, 'no_permit');
  assert.equal(unknown.attention, 'none', '沒有進度日期、沒有許可日期：不提醒');
});

test('注意程度與排序：逾期的在最前面，在職依許可到期日，已結束依結束日由新到舊', () => {
  const view = extra => buildPlacementView(baseRow({ step_dates: { actual_entry: '2026-01-01', work_start: '2026-01-10' }, ...extra }), TODAY);
  const late = view({ case_id: 1, permit_end_on: '2026-12-20' }); // 12/20 到期、已過建議時間 → late
  const window = view({ case_id: 2, permit_end_on: '2027-03-10' }); // 申請期間 2026-11-10 起 → window
  const quiet = view({ case_id: 3, permit_end_on: '2028-01-01' });
  const noPermit = view({ case_id: 4, permit_end_on: null });
  const overdueEnd = view({ case_id: 5, placement_status: 'absconded', ended_on: '2026-12-01' });
  const sentEnd = view({ case_id: 6, placement_status: 'terminated', ended_on: '2026-11-20', notice_sent_on: '2026-11-21' });
  const doneEnd = view({ case_id: 7, placement_status: 'completed', ended_on: '2026-12-02' });
  assert.equal(late.renewal.phase, 'late');
  assert.equal(window.renewal.phase, 'window');
  assert.equal(quiet.renewal.phase, 'upcoming');
  assert.equal(overdueEnd.attention, 'urgent');
  assert.equal(sentEnd.attention, 'none');
  assert.equal(doneEnd.attention, 'none');
  assert.equal(placementAttention({ status: 'active', renewal: { phase: 'filed' }, reminders: [] }), 'none');
  assert.equal(placementAttention({ status: 'active', renewal: { phase: 'expired' }, reminders: [] }), 'urgent');
  const order = sortPlacements([quiet, doneEnd, noPermit, sentEnd, window, overdueEnd, late]).map(item => item.caseId);
  assert.deepEqual(order.slice(0, 2).sort(), [1, 5], '逾期／最後補行的排最前面');
  assert.ok(order.indexOf(2) < order.indexOf(3), '申請期間的排在沒事的前面');
  assert.ok(order.indexOf(3) < order.indexOf(4), '有許可日期的在沒填的前面');
  assert.ok(order.indexOf(4) < order.indexOf(7), '在職的在已結束的前面');
  assert.ok(order.indexOf(7) < order.indexOf(6), '已結束依結束日由新到舊');
});

test('總覽數字', () => {
  const view = extra => buildPlacementView(baseRow({ step_dates: { actual_entry: '2026-01-01', work_start: '2026-01-10' }, ...extra }), TODAY);
  const views = [
    view({ case_id: 1, permit_end_on: '2026-12-20' }), view({ case_id: 2, permit_end_on: '2027-03-10' }), view({ case_id: 3, permit_end_on: null }),
    view({ case_id: 4, placement_status: 'absconded', ended_on: '2026-12-01' }), view({ case_id: 5, placement_status: 'transferred', ended_on: '2026-12-05' }),
    view({ case_id: 6, placement_status: 'terminated', ended_on: '2026-11-20', notice_sent_on: '2026-11-21' }),
  ];
  const summary = summarizePlacements(views);
  assert.equal(summary.active, 3);
  assert.equal(summary.ended, 3);
  assert.equal(summary.renewalOpen, 2);
  assert.equal(summary.noPermit, 1);
  assert.equal(summary.noticeOpen, 2, '失聯逾期、轉換雇主還在期限內；已通報的不算');
  assert.ok(summary.urgent >= 2);
  assert.deepEqual(summarizePlacements([]), { active: 0, ended: 0, urgent: 0, renewalOpen: 0, noticeOpen: 0, noPermit: 0 });
});

// ---- 資料庫操作（假的連線池，記錄每一句 SQL）----
const CASE = { id: 3, case_number: 'C-2026-001', worker_name: 'Maria', employer_name: '王先生', agency_id: 11, arrived: true };
function fakePool({ caseRow = CASE, placement = null } = {}) {
  const calls = [];
  const client = {
    async query(sql, params) {
      const text = sql.replace(/\s+/g, ' ').trim();
      calls.push({ sql: text, params });
      if (text.startsWith('SELECT c.id,c.case_number')) return { rowCount: caseRow ? 1 : 0, rows: caseRow ? [caseRow] : [] };
      if (text.startsWith('SELECT id,status,to_char(ended_on')) return { rowCount: placement ? 1 : 0, rows: placement ? [placement] : [] };
      return { rowCount: 1, rows: [] };
    },
    release() { calls.push({ sql: 'release' }); },
  };
  return { calls, connect: async () => client };
}
const taiwan = { role: 'agency', agency_type: 'taiwan', agency_id: 11, id: 5 };
const sqlOf = (pool, prefix) => pool.calls.find(call => call.sql.startsWith(prefix));
const ended = pool => pool.calls.filter(call => call.sql === 'COMMIT' || call.sql === 'ROLLBACK').map(call => call.sql);
const active = { id: 1, status: 'active', ended_on: null, notice_sent_on: null };
const gone = (status, endedOn, noticeSentOn = null) => ({ id: 1, status, ended_on: endedOn, notice_sent_on: noticeSentOn });

test('沒有權限一律 403，而且完全不碰資料庫', async () => {
  for (const principal of [{ role: 'employer' }, { role: 'worker' }, { role: 'agency', agency_type: 'philippines', agency_id: 2 }, null]) {
    const pool = fakePool();
    for (const result of [
      await savePermit(pool, principal, { caseId: 3, permitEndOn: '2027-09-30' }),
      await endPlacement(pool, principal, { caseId: 3, status: 'terminated', endedOn: '2026-12-01' }),
      await recordNotice(pool, principal, { caseId: 3 }),
      await reopenPlacement(pool, principal, { caseId: 3, reason: 'x' }),
      await listPlacements(pool, principal, TODAY),
    ]) {
      assert.equal(result.status, 403);
      assert.equal(result.body.code, 'forbidden');
    }
    assert.equal(pool.calls.length, 0);
  }
});

test('欄位不合法時 400，不會開交易', async () => {
  const pool = fakePool();
  assert.equal((await savePermit(pool, taiwan, { caseId: 3, permitEndOn: '2027-02-30' })).status, 400);
  assert.equal((await endPlacement(pool, taiwan, { caseId: 3, status: 'active', endedOn: '2026-12-01' })).body.code, 'bad_status');
  assert.equal((await recordNotice(pool, taiwan, { caseId: 'x' })).body.code, 'bad_case');
  assert.equal((await reopenPlacement(pool, taiwan, { caseId: 3, reason: '' })).body.code, 'reason_required');
  assert.equal(pool.calls.length, 0);
});

test('設定許可：鎖定案件、寫入並 COMMIT；已結束、未入境、別的機構都不寫入', async () => {
  const pool = fakePool();
  const done = await savePermit(pool, taiwan, { caseId: 3, permitEndOn: '2027-09-30', renewalStatus: 'filed' }, 'broker@example.com');
  assert.equal(done.status, 200);
  assert.equal(done.body.case_label, 'C-2026-001 · Maria · 王先生');
  assert.match(sqlOf(pool, 'SELECT c.id,c.case_number').sql, /FOR UPDATE OF c$/);
  assert.match(sqlOf(pool, 'SELECT id,status,to_char(ended_on').sql, /FOR UPDATE$/);
  assert.deepEqual(sqlOf(pool, 'INSERT INTO hr_placements(').params, [3, '2027-09-30', 'filed', 'broker@example.com']);
  assert.deepEqual(ended(pool), ['COMMIT']);
  assert.equal(pool.calls.at(-1).sql, 'release');

  const cases = [
    [fakePool({ placement: gone('terminated', '2026-12-01') }), 409, 'ended'],
    [fakePool({ caseRow: { ...CASE, arrived: false } }), 409, 'not_arrived'],
    [fakePool({ caseRow: { ...CASE, agency_id: 99 } }), 404, 'case_not_found'],
    [fakePool({ caseRow: { ...CASE, agency_id: null } }), 409, 'no_agency'],
    [fakePool({ caseRow: null }), 404, 'case_not_found'],
  ];
  for (const [pool2, status, code] of cases) {
    const result = await savePermit(pool2, taiwan, { caseId: 3, permitEndOn: '2027-09-30' });
    assert.equal(result.status, status, code);
    assert.equal(result.body.code, code);
    assert.ok(!sqlOf(pool2, 'INSERT INTO hr_placements('), code);
    assert.deepEqual(ended(pool2), ['ROLLBACK']);
    assert.equal(pool2.calls.at(-1).sql, 'release');
  }
  // 已經有在台紀錄的案件，即使進度日期被清掉也還能改（不會因為未入境被擋）
  const kept = await savePermit(fakePool({ caseRow: { ...CASE, arrived: false }, placement: active }), taiwan, { caseId: 3, permitEndOn: '2027-09-30' });
  assert.equal(kept.status, 200);
  // 管理者不限機構
  const admin = await savePermit(fakePool({ caseRow: { ...CASE, agency_id: 99 } }), { role: 'admin' }, { caseId: 3, permitEndOn: '2027-09-30' });
  assert.equal(admin.status, 200);
});

test('登記結束：寫入結束原因與日期；需通報的帶 notice_required；已結束要先改回在職', async () => {
  const pool = fakePool();
  const done = await endPlacement(pool, taiwan, { caseId: 3, status: 'terminated', endedOn: '2026-12-05', note: '合意終止' }, 'broker@example.com');
  assert.equal(done.status, 201);
  assert.equal(done.body.notice_required, true);
  assert.deepEqual(sqlOf(pool, 'INSERT INTO hr_placements(').params, [3, 'terminated', '2026-12-05', '合意終止', 'broker@example.com']);
  assert.match(sqlOf(pool, 'INSERT INTO hr_placements(').sql, /notice_sent_on=NULL/, '重新登記會清掉舊的通報日');
  assert.deepEqual(ended(pool), ['COMMIT']);
  assert.equal((await endPlacement(fakePool(), taiwan, { caseId: 3, status: 'completed', endedOn: '2026-12-05' })).body.notice_required, false);

  const again = fakePool({ placement: gone('transferred', '2026-12-01') });
  assert.equal((await endPlacement(again, taiwan, { caseId: 3, status: 'terminated', endedOn: '2026-12-05' })).body.code, 'already_ended');
  assert.ok(!sqlOf(again, 'INSERT INTO hr_placements('));
  assert.equal((await endPlacement(fakePool({ caseRow: { ...CASE, arrived: false } }), taiwan, { caseId: 3, status: 'terminated', endedOn: '2026-12-05' })).body.code, 'not_arrived');
  assert.equal((await endPlacement(fakePool({ caseRow: { ...CASE, agency_id: 99 } }), taiwan, { caseId: 3, status: 'terminated', endedOn: '2026-12-05' })).status, 404);
});

test('登記通報：只有需通報的結束原因；通報日不能早於結束日；在職與沒紀錄 409', async () => {
  const pool = fakePool({ placement: gone('transferred', '2026-12-01') });
  const done = await recordNotice(pool, taiwan, { caseId: 3, noticeSentOn: '2026-12-03' }, 'broker@example.com');
  assert.equal(done.status, 200);
  assert.deepEqual(sqlOf(pool, 'UPDATE hr_placements SET notice_sent_on').params, [3, '2026-12-03', 'broker@example.com']);
  assert.deepEqual(ended(pool), ['COMMIT']);

  const early = await recordNotice(fakePool({ placement: gone('transferred', '2026-12-05') }), taiwan, { caseId: 3, noticeSentOn: '2026-12-03' });
  assert.equal(early.status, 400);
  assert.equal(early.body.code, 'notice_before_end');
  assert.equal((await recordNotice(fakePool({ placement: gone('completed', '2026-12-01') }), taiwan, { caseId: 3, noticeSentOn: '2026-12-03' })).body.code, 'notice_not_required');
  assert.equal((await recordNotice(fakePool({ placement: active }), taiwan, { caseId: 3 })).body.code, 'not_ended');
  assert.equal((await recordNotice(fakePool({ placement: null }), taiwan, { caseId: 3 })).body.code, 'not_ended');
  assert.equal((await recordNotice(fakePool({ caseRow: { ...CASE, agency_id: 99 }, placement: gone('transferred', '2026-12-01') }), taiwan, { caseId: 3 })).status, 404);
});

test('改回在職：清除結束日、結束備註與通報日，回傳原本的結束原因給操作紀錄；在職的不能改', async () => {
  const pool = fakePool({ placement: gone('absconded', '2026-12-01', '2026-12-02') });
  const done = await reopenPlacement(pool, taiwan, { caseId: 3, reason: '工人其實在住院' }, 'broker@example.com');
  assert.equal(done.status, 200);
  assert.equal(done.body.previous_status, 'absconded');
  assert.equal(done.body.reason, '工人其實在住院');
  const update = sqlOf(pool, "UPDATE hr_placements SET status='active'");
  assert.match(update.sql, /ended_on=NULL/);
  assert.match(update.sql, /notice_sent_on=NULL/);
  assert.deepEqual(update.params, [3, 'broker@example.com']);
  assert.equal((await reopenPlacement(fakePool({ placement: active }), taiwan, { caseId: 3, reason: 'x' })).body.code, 'not_ended');
  assert.equal((await reopenPlacement(fakePool({ placement: null }), taiwan, { caseId: 3, reason: 'x' })).body.code, 'not_ended');
  // 所有操作都不會刪除資料
  for (const call of pool.calls) assert.ok(!/DELETE/i.test(call.sql), call.sql);
});

test('名單：台灣仲介只查自己機構、管理者不限；進度日期用入境後期限用到的那些步驟', async () => {
  const queries = [];
  const db = {
    async query(sql, params) {
      queries.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      return { rows: [
        baseRow({ case_id: 1, permit_end_on: '2027-09-30', step_dates: { actual_entry: '2026-01-01', work_start: '2026-01-10' } }),
        baseRow({ case_id: 2, placement_status: 'absconded', ended_on: '2026-12-01' }),
      ] };
    },
  };
  const result = await listPlacements(db, taiwan, TODAY);
  assert.equal(result.status, 200);
  assert.equal(result.body.canManage, true);
  assert.equal(result.body.placements.length, 2);
  assert.equal(result.body.placements[0].caseId, 2, '失聯已逾期（需立即處理）排在沒事的在職者前面');
  assert.equal(result.body.summary.active, 1);
  assert.equal(result.body.summary.ended, 1);
  assert.deepEqual(queries[0].params[0], 11);
  assert.deepEqual(queries[0].params[1], POST_ARRIVAL_STEP_KEYS);
  assert.match(queries[0].sql, /hr_placements p ON p\.case_id=m\.case_id/);
  assert.match(queries[0].sql, /m\.case_status<>'closed' OR m\.case_id=\(SELECT MAX\(c3\.id\)/, '舊的已結案案件不重複列出');
  queries.length = 0;
  await listPlacements(db, { role: 'admin' }, TODAY);
  assert.equal(queries[0].params[0], null);
});

test('資料表：案件刪除時一併刪除、結束狀態與結束日必須一致，並登記到啟動遷移；全模組不寫 DELETE', async () => {
  resetMigrationJobs();
  const statements = [];
  await ensurePlacementSchema({ query: async sql => { statements.push(sql.replace(/\s+/g, ' ')); return { rows: [] }; } });
  const text = statements.join('\n');
  assert.match(text, /CREATE TABLE IF NOT EXISTS hr_placements/);
  assert.match(text, /case_id BIGINT NOT NULL UNIQUE REFERENCES hr_cases\(id\) ON DELETE CASCADE/);
  for (const status of PLACEMENT_STATUSES) assert.ok(text.includes(`'${status}'`), status);
  for (const status of RENEWAL_STATUSES) assert.ok(text.includes(`'${status}'`), status);
  assert.match(text, /CONSTRAINT hr_placements_end_consistent CHECK\(\(status='active' AND ended_on IS NULL AND notice_sent_on IS NULL\) OR \(status<>'active' AND ended_on IS NOT NULL\)\)/);
  const registry = await read('../src/lib/hr-migrations.js');
  assert.ok(registry.includes("['placements', () => ensurePlacementSchema(pool)]"));
  const store = await read('../src/lib/hr-placement-store.js');
  assert.ok(!/DELETE\s+FROM/i.test(store), '在台紀錄只能改回在職，不能刪除');
  resetMigrationJobs();
});

test('路由、頁面都接上了：權限、同源檢查、操作紀錄、台灣仲介工作區與管理者案件管理', async () => {
  const route = await read('../src/app/api/hr/post-arrival/route.js');
  assert.ok(route.includes("if (!placementActor(principal, requestedAgencyId)) return { error: fail('forbidden', 403) };"));
  assert.ok(route.includes("resolveDelegatedAgency(pool, principal, requestedAgencyId, 'taiwan')"), '管理者代辦要驗證台灣仲介');
  assert.ok(route.includes('agency: agency ? { ...agency, action, zh, en } : null'), '代辦要寫入機構操作紀錄');
  assert.equal((route.match(/requestIsSameOrigin\(request\)/g) || []).length, 2, 'POST 與 PATCH 都要檢查同源');
  assert.ok(!/export async function DELETE/.test(route), '在台紀錄不提供刪除');
  for (const type of ["'permit'", "'end'", "'notice'", "'reopen'"]) assert.ok(route.includes(`body.type === ${type}`), type);
  assert.ok(route.includes('recordAdminAction') && route.includes('recordAgencyAction'));
  const tabs = await read('../src/components/HrAgencyWorkspaceTabs.jsx');
  assert.ok(tabs.includes("import HrPostArrival from '@/components/HrPostArrival';"));
  assert.ok(tabs.includes("{!editingEmployer && <HrPostArrival key={scopedKey('post-arrival')} agencyId={scopedAgencyId} />}"));
  const management = await read('../src/components/HrManagement.jsx');
  assert.ok(management.includes("{ id: 'postArrival', label: '在台工作者管理' }"));
  assert.ok(management.includes("caseView==='postArrival'?<HrPostArrival/>"));
  assert.ok(management.includes("active === 'cases' && caseView === 'cases' ? 'cases'"), '新增案件按鈕只在案件清單檢視顯示');
});

test('英文：每個項目、每個伺服器錯誤代碼、狀態都有中英文，欄位一一對應，頁籤標籤已接進翻譯', async () => {
  const source = await read('../src/components/HrPostArrival.jsx');
  const zh = source.slice(source.indexOf('  zh: {'), source.indexOf('  en: {'));
  const en = source.slice(source.indexOf('  en: {'), source.indexOf('const blankPermit'));
  assert.ok(zh.length > 2000 && en.length > 2000);
  for (const code of [...Object.keys(PLACEMENT_ERRORS), 'origin']) {
    assert.ok(new RegExp(`\\b${code}:`).test(zh), `zh 缺少錯誤：${code}`);
    assert.ok(new RegExp(`\\b${code}:`).test(en), `en 缺少錯誤：${code}`);
  }
  for (const key of [...PLACEMENT_STATUSES, ...RENEWAL_STATUSES, 'no_permit', 'upcoming', 'window', 'late', 'expired', 'urgent', 'soon', 'overdue', 'sentLate']) {
    assert.ok(new RegExp(`\\b${key}:`).test(zh), `zh 缺少：${key}`);
    assert.ok(new RegExp(`\\b${key}:`).test(en), `en 缺少：${key}`);
  }
  // 中英文文案用到的每個鍵名都要成對出現。
  const keysOf = block => new Set([...block.matchAll(/(?<![\w'"`.$])([a-zA-Z_]+):/g)].map(match => match[1]));
  const zhKeys = keysOf(zh), enKeys = keysOf(en);
  zhKeys.delete('zh'); enKeys.delete('en'); // 區塊自己的標頭
  assert.deepEqual([...zhKeys].filter(key => !enKeys.has(key)), [], 'zh 有但 en 沒有的鍵');
  assert.deepEqual([...enKeys].filter(key => !zhKeys.has(key)), [], 'en 有但 zh 沒有的鍵');
  // 畫面用到的 t.xxx 都存在於文案。
  const used = new Set([...source.slice(source.indexOf('export default function')).matchAll(/\bt\.([a-zA-Z_]+)/g)].map(match => match[1]));
  assert.ok(used.size > 30);
  assert.deepEqual([...used].filter(key => !zhKeys.has(key)), [], '畫面用到、但文案沒有的鍵');
  const postArrival = await read('../src/lib/hr-post-arrival.js');
  assert.ok(postArrival.includes("'在台工作者管理': 'Workers in Taiwan'"));
  const dictionary = await read('../src/data/tl-dictionary.js');
  assert.ok(dictionary.includes('"Workers in Taiwan": "Mga manggagawa sa Taiwan"'));
});
