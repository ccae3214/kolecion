import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  parseClassDays, formatClassDays, weekdayOfDate, isClassDay, selfCheckinDecision,
  validateAttendanceDecisions, attendanceCountsTowardEvidence, confirmedAttendanceSummaryOfRows,
} from '../src/lib/hr-tc-attendance.js';
import { newClassPrefill } from '../src/lib/hr-form-prefill.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

// ---- 上課日設定：星期串解析、未設定＝任一天（舊班別相容） ----
test('上課日：parse/format 去重排序、擋非法值；未設定視為每天都是上課日', () => {
  assert.deepEqual(parseClassDays('5,1,3,1'), [1, 3, 5]);
  assert.deepEqual(parseClassDays([2, '4', 9, -1, 'x']), [2, 4]);
  assert.deepEqual(parseClassDays(''), []);
  assert.deepEqual(parseClassDays(null), []);
  assert.equal(formatClassDays([5, 1, 1]), '1,5');
  assert.equal(weekdayOfDate('2026-12-22'), 2); // 週二
  assert.equal(weekdayOfDate('bogus'), null);
  assert.equal(isClassDay({ date: '2026-12-26', classDays: '' }), true); // 週六、未設定可簽
  assert.equal(isClassDay({ date: '2026-12-26', classDays: '1,2,3,4,5' }), false); // 週六非上課日
  assert.equal(isClassDay({ date: '2026-12-22', classDays: '1,2,3,4,5' }), true);
});

// ---- 自簽判定：當日、期間內、上課日、已有紀錄不覆寫 ----
test('自簽判定：期間外／非上課日擋下；待確認／已記錄／已駁回不覆寫', () => {
  const base = { today: '2026-12-22', startDate: '2026-12-01', endDate: '2026-12-31', examDate: '', classDays: '1,2,3,4,5' };
  assert.deepEqual(selfCheckinDecision(base), { ok: true });
  assert.equal(selfCheckinDecision({ ...base, today: '2026-11-30' }).code, 'outside_period');
  assert.equal(selfCheckinDecision({ ...base, today: '2027-01-01' }).code, 'outside_period');
  // 考證日延長期：結束日後、考證日當天可簽。
  assert.deepEqual(selfCheckinDecision({ ...base, today: '2027-01-05', examDate: '2027-01-05', classDays: '' }), { ok: true });
  assert.equal(selfCheckinDecision({ ...base, today: '2026-12-26' }).code, 'not_class_day'); // 週六
  assert.equal(selfCheckinDecision({ ...base, existing: { status: 'present', source: 'self', confirm_status: 'pending' } }).code, 'already_pending');
  assert.equal(selfCheckinDecision({ ...base, existing: { status: 'absent', source: 'center', confirm_status: 'confirmed' } }).code, 'already_recorded');
  assert.equal(selfCheckinDecision({ ...base, existing: { status: 'present', source: 'self', confirm_status: 'rejected' } }).code, 'rejected');
});

// ---- 出席口徑：自簽未確認不計證據、確認後計入、駁回不計、舊資料相容 ----
test('口徑：pending／rejected 不計出席率，confirmed 與舊資料（無欄位）計入', () => {
  assert.equal(attendanceCountsTowardEvidence({ confirm_status: 'pending' }), false);
  assert.equal(attendanceCountsTowardEvidence({ confirm_status: 'rejected' }), false);
  assert.equal(attendanceCountsTowardEvidence({ confirm_status: 'confirmed' }), true);
  assert.equal(attendanceCountsTowardEvidence({}), true); // 舊資料
  const stat = confirmedAttendanceSummaryOfRows([
    { status: 'present', confirm_status: 'confirmed' },
    { status: 'present', confirm_status: 'pending' }, // 自簽未確認：不灌水
    { status: 'present', confirm_status: 'rejected' },
    { status: 'absent' }, // 舊中心點名
  ]);
  assert.equal(stat.sessions, 2);
  assert.equal(stat.percent, 50);
});

// ---- 中心確認／駁回送出驗證 ----
test('確認驗證：decision 與更正 status 合法性、重複擋下', () => {
  assert.deepEqual(validateAttendanceDecisions({ decisions: [{ workerId: 7, decision: 'confirm' }, { workerId: 8, decision: 'reject', status: 'late' }] }),
    { decisions: [{ workerId: 7, decision: 'confirm', status: null }, { workerId: 8, decision: 'reject', status: null }] });
  assert.equal(validateAttendanceDecisions({ decisions: [{ workerId: 7, decision: 'confirm', status: 'late' }] }).decisions[0].status, 'late');
  assert.ok(validateAttendanceDecisions({ decisions: [] }).error);
  assert.ok(validateAttendanceDecisions({ decisions: [{ workerId: 7, decision: 'maybe' }] }).error);
  assert.ok(validateAttendanceDecisions({ decisions: [{ workerId: 7, decision: 'confirm', status: 'bogus' }] }).error);
  assert.ok(validateAttendanceDecisions({ decisions: [{ workerId: 7, decision: 'confirm' }, { workerId: 7, decision: 'reject' }] }).error);
});

// ---- 新增班別預填沿用上一班上課日 ----
test('預填：上一班上課日帶入新班，未設定維持空', () => {
  const prefill = newClassPrefill({
    courses: [{ id: 1, active: true }],
    classes: [{ id: 9, course_id: 1, training_start_date: '2026-12-01', class_days: '1,3,5' }],
  });
  assert.deepEqual(prefill.classDays, [1, 3, 5]);
  const empty = newClassPrefill({ courses: [{ id: 1, active: true }], classes: [] });
  assert.deepEqual(empty.classDays, []);
});

// ---- 後端接線：所有出席口徑只計 confirmed、自簽只能簽自己當日、中心確認有操作紀錄 ----
test('接線：證據／提醒／彙總／學員端口徑一致只計已確認', async () => {
  const evidence = await read('../src/lib/hr-training-evidence.js');
  assert.equal((evidence.match(/a\.confirm_status='confirmed'/g) || []).length, 3);
  const reminders = await read('../src/lib/hr-tc-reminders-store.js');
  assert.equal((reminders.match(/a\.confirm_status='confirmed'/g) || []).length, 3);
  const tcRoute = await read('../src/app/api/hr/training-center/route.js');
  assert.ok(tcRoute.includes("COUNT(*) FILTER (WHERE a.confirm_status='confirmed' AND a.status='present')"));
  assert.ok(tcRoute.includes("a.session_date=$2::date AND a.confirm_status='confirmed'"));
  assert.ok(tcRoute.includes("a.confirm_status='confirmed' AND a.status<>'leave') AS attendance_sessions"));
  const learning = await read('../src/app/api/hr/learning/route.js');
  assert.equal((learning.match(/confirm_status='confirmed' GROUP BY class_id, worker_id/g) || []).length, 2);
});

test('接線：自簽以登入身分與伺服器日期寫入 pending，不接受指定他人／日期', async () => {
  const learning = await read('../src/app/api/hr/learning/route.js');
  assert.ok(learning.includes("body?.action === 'self-checkin'"));
  assert.ok(learning.includes("VALUES($1,$2,$3,'present','self','pending',$4,$5)"));
  assert.ok(learning.includes('[row.class_id, ctx.workerId, today,'));
  assert.ok(learning.includes('ON CONFLICT(class_id, worker_id, session_date) DO NOTHING'));
  // 報名檢查：查不到本人報名就 404，不能簽別人的班。
  assert.ok(learning.includes('WHERE e.worker_id=$1 AND cl.id=$2'));
});

test('接線：中心確認只處理 self+pending、中心點名覆寫即確認、操作紀錄留痕', async () => {
  const tcRoute = await read('../src/app/api/hr/training-center/route.js');
  assert.ok(tcRoute.includes("resource === 'attendance-confirm'"));
  assert.equal((tcRoute.match(/AND source='self' AND confirm_status='pending'/g) || []).length, 2);
  assert.ok(tcRoute.includes("detail: `${date} 自簽：${summary}`"));
  // 中心點名 upsert：來源 center、確認狀態 confirmed（更正自簽入口）。
  assert.ok(tcRoute.includes("DO UPDATE SET status=EXCLUDED.status,source='center',confirm_status='confirmed'"));
  // 待確認清單與今天待辦資料來源。
  assert.ok(tcRoute.includes('attendancePending'));
  assert.ok(tcRoute.includes("WHERE cl.center_id=$1 AND a.confirm_status='pending'"));
});

test('接線：schema 新欄位預設值讓舊資料口徑不變（center／confirmed／未設定上課日）', async () => {
  const schema = await read('../src/lib/hr-training-center.js');
  assert.ok(schema.includes("ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'center'"));
  assert.ok(schema.includes("ADD COLUMN IF NOT EXISTS confirm_status TEXT NOT NULL DEFAULT 'confirmed'"));
  assert.ok(schema.includes("CHECK (source IN ('self','center','teacher'))"));
  assert.ok(schema.includes("ADD COLUMN IF NOT EXISTS class_days TEXT NOT NULL DEFAULT ''"));
});

// ---- Promise.all 解構順序與查詢順序一致（先前三欄位輪轉的迴歸） ----
test('接線：訓練中心 GET 解構順序對齊查詢順序', async () => {
  const tcRoute = await read('../src/app/api/hr/training-center/route.js');
  assert.ok(tcRoute.includes('attendance, enrollmentRequests, attendanceToday, completionCertificates, attendancePending] = await Promise.all(['));
});
