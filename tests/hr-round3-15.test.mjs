// 第三輪改善第 15 項：表單複製預填與草稿保存。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  derivedTrainingEndDate, latestEmployerOrder, newClassPrefill,
  orderFormCopyPatch, previousClassDurationDays,
} from '../src/lib/hr-form-prefill.js';
import {
  clearFormDraft, formChanged, readFormDraft, sanitizeDraft, writeFormDraft,
} from '../src/lib/hr-form-draft.js';
import { consentCoursesForEnrollments, consentPrefill } from '../src/lib/hr-student-consent.js';
import { readConsent } from '../src/lib/hr-student-consent-store.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const fakeStorage = () => {
  const map = new Map();
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), removeItem: key => map.delete(key), map };
};

// ---- 1. 需求單複製上一張 ----

const orders = [
  { id: 3, employer_id: 7, job_type: '家庭看護', headcount: 2, description: '照顧阿嬤', monthly_salary: 30000, work_months: 12, work_days: 0, expected_start_date: '2026-01-01', issue_date: '2025-12-01', status: 'filled', created_at: '2026-11-01T00:00:00Z', care_recipient: { relation: 'mother', age: '80', gender: 'female', conditions: ['mobility_aid', 'night_care'], diagnosis: '膝蓋不好' } },
  { id: 9, employer_id: 8, job_type: '工廠技術工', headcount: 5, created_at: '2026-12-01T00:00:00Z', care_recipient: {} },
  { id: 5, employer_id: 7, job_type: '家庭幫傭', headcount: 1, created_at: '2026-10-01T00:00:00Z', care_recipient: {} },
];

test('複製上一張：只挑同一雇主最近一張，不跨雇主', () => {
  assert.equal(latestEmployerOrder(orders, 7).id, 3);
  assert.equal(latestEmployerOrder(orders, 8).id, 9);
  assert.equal(latestEmployerOrder(orders, 99), null);
  assert.equal(latestEmployerOrder(null, 7), null);
  assert.equal(latestEmployerOrder(orders, ''), null);
});

test('複製上一張：帶被照顧人與條件，不帶人選／狀態／訂金／日期／業務', () => {
  const patch = orderFormCopyPatch({ ...orders[0], deposit: 5000, broker_member_id: 42, candidate_worker_id: 11 });
  assert.deepEqual(patch, {
    jobType: '家庭看護', headcount: '2', description: '照顧阿嬤',
    monthlySalary: '30000', workMonths: '12', workDays: '0',
    careRecipient: { relation: 'mother', age: '80', ageMonths: '', gender: 'female', conditions: ['mobility_aid', 'night_care'], diagnosis: '膝蓋不好' },
    expectedStartDate: '', issueDate: '',
  });
  for (const key of ['status', 'deposit', 'brokerMemberId', 'candidate_worker_id', 'id']) assert.ok(!(key in patch), key);
  assert.equal(orderFormCopyPatch(null), null);
  // 舊格式被照顧人（newborn 布林）正規化成新格式
  assert.deepEqual(orderFormCopyPatch({ job_type: '家庭看護', care_recipient: { relation: 'child', age: '0', gender: 'male', newborn: true, conditions: ['healthy'] } }).careRecipient.conditions, ['healthy', 'newborn']);
});

test('複製上一張：共用表單有按鈕，雇主／台仲代雇主／管理員三處共用', async () => {
  const tabs = await read('../src/components/HrAgencyWorkspaceTabs.jsx');
  assert.match(tabs, /latestEmployerOrder\(data\.jobOrders, employer\?\.id\)/);
  assert.match(tabs, /複製上一張需求單/);
  assert.match(tabs, /orderFormCopyPatch\(previousOrder\)/);
});

// ---- 2. 建工作者草稿保存＋未儲存提醒＋國籍預設 ----

test('草稿：存取清除 round-trip，敏感欄位永不落盤', () => {
  const storage = fakeStorage();
  writeFormDraft('k', { name: 'Ana', password: 'secret123', resumeProfile: { photoDataUrl: 'data:image/png;base64,AAAA', address: 'Manila', signatureImage: 'data:x' } }, storage);
  const raw = [...storage.map.values()].join('');
  assert.doesNotMatch(raw, /secret123|base64|signatureImage/);
  assert.deepEqual(readFormDraft('k', storage), { name: 'Ana', resumeProfile: { address: 'Manila' } });
  clearFormDraft('k', storage);
  assert.equal(readFormDraft('k', storage), null);
  storage.setItem('hr-form-draft:壞掉的', '{json');
  assert.equal(readFormDraft('壞掉的', storage), null);
  assert.deepEqual(sanitizeDraft({ a: 'data:text/plain,x', b: [{ token: 't', c: 1 }] }), { a: '', b: [{ c: 1 }] });
});

test('未儲存比對：改了才算 dirty，照片非同步載入不算，密碼算', () => {
  const blank = { name: '', nationality: '菲律賓', resumeProfile: { photoDataUrl: '', address: '' } };
  assert.equal(formChanged(structuredClone(blank), blank), false);
  assert.equal(formChanged({ ...blank, resumeProfile: { photoDataUrl: 'data:image/png;base64,AA', address: '' } }, blank), false);
  assert.equal(formChanged({ ...blank, name: 'Ana' }, blank), true);
  assert.equal(formChanged({ password: 'x' }, { password: '' }), true);
});

test('建工作者：成員端與管理員版都有草稿還原／保存／送出清除／站內確認，國籍預設菲律賓', async () => {
  const portal = await read('../src/components/HrMemberPortal.jsx');
  assert.match(portal, /nationality: '菲律賓'/, '菲仲建工作者國籍預設菲律賓');
  assert.match(portal, /readFormDraft\(workerDraftKey\)/, '重開還原草稿');
  assert.match(portal, /writeFormDraft\(workerDraftKey, workerForm\)/, '輸入存草稿');
  assert.match(portal, /clearFormDraft\(workerDraftKey\); \/\/ 送出成功清除草稿/);
  assert.match(portal, /hrConfirm\(translateHrText\(message, lang\)/, '未儲存用站內確認框');
  assert.doesNotMatch(portal, /window\.confirm\(/);
  assert.match(portal, /onMouseDown=\{event=>\{if\(event\.target===event\.currentTarget\)void requestCloseWorkerEditor\(\)\}\}/, '點背景也要確認');
  const admin = await read('../src/components/HrAdminAgencyWorkspace.jsx');
  assert.match(admin, /readFormDraft\(workerDraftKey\)/);
  assert.match(admin, /password: ''/, '還原草稿時密碼留空重打');
  assert.match(admin, /clearFormDraft\(workerDraftKey\); \/\/ 送出成功清除草稿/);
  assert.match(admin, /requestCloseWorkerEditor/);
  assert.doesNotMatch(admin, /window\.confirm\(/);
});

// ---- 3. 同意書預填 ----

test('同意書：簽名姓名預填全名；護照只有履歷存完整號碼才帶，遮蔽號碼不帶', () => {
  const prefill = consentPrefill({ name: 'Santos / Maria / Cruz', resume_profile: {} });
  assert.equal(prefill.fullName, 'Maria Cruz Santos');
  assert.equal(prefill.signatureName, 'Maria Cruz Santos');
  assert.equal(prefill.passportNo, '', '系統只有 OCR 遮蔽號碼時留空');
  assert.equal(consentPrefill({ name: 'A B', resume_profile: { passportNo: 'p1234567a' } }).passportNo, 'P1234567A');
  assert.equal(consentPrefill({ name: 'A B', resume_profile: { passportNo: '***567' } }).passportNo, '', '遮蔽號碼格式不合，不預填');
});

test('同意書：已報名課程預勾（課程名對應類別，對不到歸其他）', () => {
  assert.deepEqual(consentCoursesForEnrollments(['Mandarin A1 Course (Kolecion)']), { courses: ['a1'], courseOther: '' });
  assert.deepEqual(consentCoursesForEnrollments(['中文A2', 'HSK 準備', 'Business Chinese']), { courses: ['a2', 'business', 'hsk'], courseOther: '' });
  assert.deepEqual(consentCoursesForEnrollments(['看護技能班']), { courses: ['other'], courseOther: '看護技能班' });
  assert.deepEqual(consentCoursesForEnrollments([]), { courses: [], courseOther: '' });
  const prefill = consentPrefill({ name: 'Maria Santos' }, { enrolledCourseNames: ['Mandarin A1 Course (Kolecion)'] });
  assert.deepEqual(prefill.courses, ['a1']);
});

test('同意書：伺服器只查工人自己的報名課程預勾，權限不放寬', async () => {
  const calls = [];
  const db = {
    async query(sql, params) {
      calls.push({ sql: sql.replace(/\s+/g, ' '), params });
      if (sql.includes('FROM hr_workers WHERE id=$1') && sql.includes('resume_profile')) return { rows: [{ id: 31, name: 'Maria Santos', phone: '', email: '', resume_profile: {} }] };
      if (sql.includes('hr_tc_enrollments')) return { rows: [{ course_name: 'Mandarin A1 Course (Kolecion)' }] };
      return { rows: [] };
    },
  };
  const result = await readConsent(db, { role: 'worker', worker_id: 31 }, '999');
  assert.deepEqual(result.body.prefill.courses, ['a1']);
  assert.equal(result.body.prefill.signatureName, 'Maria Santos');
  assert.ok(calls.every(call => !call.params || call.params[0] === 31), '查詢一律用 principal 的 worker_id');
  const consent = await read('../src/components/HrStudentConsent.jsx');
  assert.match(consent, /signatureName: prefill\?\.signatureName \|\| prefill\?\.fullName/, '前端簽名姓名預填');
});

// ---- 4. 開班預選／結訓日推算／辦理人數 ----

test('開班：課程只有一門預選；多門預選上一班課程與老師／容量／地點', () => {
  const courses = [{ id: 1, active: true }, { id: 2, active: false }];
  assert.equal(newClassPrefill({ courses, classes: [] }).courseId, 1);
  const classes = [
    { id: 10, course_id: 2, teacher_id: 5, capacity: 20, exam_location: 'Manila', training_start_date: '2026-11-01', training_end_date: '2026-12-15' },
    { id: 9, course_id: 1, teacher_id: 6, capacity: 15, exam_location: 'Quezon', training_start_date: '2026-09-01', training_end_date: '2026-10-01' },
  ];
  const prefill = newClassPrefill({ courses: [{ id: 1, active: true }, { id: 2, active: true }], classes, teacherIdsForCourse: () => [5] });
  assert.deepEqual(prefill, { courseId: 2, teacherId: 5, capacity: 20, examLocation: 'Manila', classDays: [] });
  // 老師已不持有該課程證照就不帶，避免送出被擋
  assert.equal(newClassPrefill({ courses: [{ id: 1, active: true }, { id: 2, active: true }], classes, teacherIdsForCourse: () => [] }).teacherId, '');
});

test('開班：結訓日依上一班天數推算，輸入不合法不亂填', () => {
  const classes = [{ id: 10, course_id: 2, training_start_date: '2026-11-01', training_end_date: '2026-12-15' }];
  assert.equal(previousClassDurationDays(classes, 2), 44);
  assert.equal(derivedTrainingEndDate('2027-01-10', 44), '2027-02-23');
  assert.equal(derivedTrainingEndDate('', 44), '');
  assert.equal(derivedTrainingEndDate('2027-01-10', null), '');
  assert.equal(previousClassDurationDays([], 2), null);
});

test('證照批次：辦理人數由名單衍生，不再手填預填', async () => {
  const workspace = await read('../src/components/HrTrainingCenterWorkspace.jsx');
  assert.doesNotMatch(workspace, /studentCount/);
  const route = await read('../src/app/api/hr/training-center/route.js');
  assert.match(route, /derived_student_count/);
});

// ---- 三語同步 ----

test('新文案三語齊全：英文對照與菲律賓語字典都有', async () => {
  const translations = await read('../src/lib/hr-translations.jsx');
  const tl = await read('../src/data/tl-dictionary.js');
  for (const zh of ['複製上一張需求單', '尚有未儲存內容，確定關閉？草稿會保留，下次開啟新增工作者時自動還原。', '關閉表單']) {
    assert.ok(translations.includes(`'${zh}'`), zh);
  }
  for (const en of ['Copy previous job order', 'Close form']) assert.ok(tl.includes(`"${en}"`), en);
});
