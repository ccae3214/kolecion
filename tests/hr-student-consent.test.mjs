import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  CONSENT_ERRORS, CONSENT_SECTIONS, CONSENT_TEXT, COURSE_LABELS, COURSE_OPTIONS, FORM_CODE, FORM_VERSION, MAX_SIGNATURE_LENGTH,
  consentPrefill, consentViewer, isIsoDate, isSignatureImage, normalizeConsentInput, normalizeSignatureImage, sameName,
} from '../src/lib/hr-student-consent.js';
import { ensureStudentConsentSchema, readConsent, signConsent } from '../src/lib/hr-student-consent-store.js';
import { resetMigrationJobs } from '../src/lib/migrate-once.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const IMAGE = `data:image/png;base64,${'A'.repeat(300)}`;
const TODAY = '2026-12-07';
const valid = (extra = {}) => ({
  fullName: 'Maria  Santos', passportNo: 'p1234567', gender: 'female', birthDate: '1995-03-02', mobile: '+63 912 345 6789', email: 'maria@example.com', address: 'Quezon City, Metro Manila',
  emergencyName: 'Ana Santos', emergencyPhone: '+63 917 000 1111', courses: ['a1', 'other'], courseOther: 'Conversation', accepted: { declaration: true, consent: true, privacy: true, additional: true },
  signatureName: 'maria santos', signatureImage: IMAGE, lang: 'en', ...extra,
});

test('表單內容：第 2 到 5 區都有中英文，同意事項 8 條、其他聲明第 9 與 10 條', () => {
  for (const id of CONSENT_SECTIONS) {
    const section = CONSENT_TEXT[id];
    assert.ok(section.title.en && section.title.zh, id);
    for (const entry of [...(section.paragraphs || []), ...(section.items || []), ...(section.numbered || []), ...(section.lead ? [section.lead] : [])]) assert.ok(entry.en.length > 10 && entry.zh.length > 5, `${id} 缺中文或英文`);
  }
  assert.equal(CONSENT_TEXT.consent.items.length, 8);
  assert.deepEqual(CONSENT_TEXT.additional.numbered.map(item => item.number), [9, 10]);
  assert.ok(CONSENT_TEXT.signature.en && CONSENT_TEXT.signature.zh);
  for (const key of COURSE_OPTIONS) assert.ok(COURSE_LABELS[key].en && COURSE_LABELS[key].zh, key);
  assert.equal(FORM_CODE, 'KLC-CLT-001');
  assert.equal(FORM_VERSION, '1.0');
});

test('日期、簽名比對、簽名圖的基本檢查', () => {
  assert.equal(isIsoDate('1995-03-02'), true);
  for (const bad of ['1995-02-30', '95-01-01', '', null]) assert.equal(isIsoDate(bad), false, String(bad));
  assert.equal(sameName(' Maria   Santos ', 'maria santos'), true);
  assert.equal(sameName('Maria', 'Maria Santos'), false);
  // 系統姓名格式「姓氏 / 名字 / 中間名」與工人自然打法、護照格式都算同一人
  assert.equal(sameName('Maria Cruz Santos', 'Santos / Maria / Cruz'), true);
  assert.equal(sameName('Santos, Maria Cruz', 'Santos / Maria / Cruz'), true);
  assert.equal(sameName('Ma. Clara Santos', 'Santos / Ma Clara'), true);
  assert.equal(sameName('Maria Reyes Santos', 'Santos / Maria / Cruz'), false, '中間名不同仍擋下');
  assert.equal(sameName('', ''), false);
  assert.equal(isSignatureImage(IMAGE), true);
  for (const bad of ['', null, 'data:image/jpeg;base64,AAAA', 'data:image/png;base64,short', `data:image/png;base64,${'A'.repeat(MAX_SIGNATURE_LENGTH)}`, `data:image/png;base64,${'<'.repeat(200)}`, 'https://x/y.png']) assert.equal(isSignatureImage(bad), false, String(bad).slice(0, 40));
});

test('簽署：正常資料會整理好（空白合併、護照轉大寫、只留有效課程）', () => {
  const result = normalizeConsentInput(valid({ courses: ['other', 'a1', 'zzz'] }), TODAY);
  assert.equal(result.error, undefined);
  const { data, signatureName, lang } = result.value;
  assert.equal(data.fullName, 'Maria Santos');
  assert.equal(data.passportNo, 'P1234567');
  assert.deepEqual(data.courses, ['a1', 'other']);
  assert.equal(data.courseOther, 'Conversation');
  assert.deepEqual(data.accepted, { declaration: true, consent: true, privacy: true, additional: true });
  assert.equal(signatureName, 'maria santos');
  assert.equal(lang, 'en');
  assert.equal(normalizeConsentInput(valid({ courses: ['a2'], courseOther: 'ignored', email: '' }), TODAY).value.data.courseOther, '');
  assert.equal(normalizeConsentInput(valid({ lang: 'xx' }), TODAY).value.lang, 'en');
});

test('簽署：每個欄位都有對應的錯誤代碼', () => {
  const code = extra => normalizeConsentInput(valid(extra), TODAY).error;
  assert.equal(normalizeConsentInput(null, TODAY).error, 'bad_body');
  assert.equal(code({ fullName: '  ' }), 'bad_name');
  assert.equal(code({ passportNo: '!!' }), 'bad_passport');
  assert.equal(code({ gender: 'x' }), 'bad_gender');
  assert.equal(code({ birthDate: '2026-12-08' }), 'bad_birth_date', '不能晚於今天');
  assert.equal(code({ birthDate: '1995-02-30' }), 'bad_birth_date');
  assert.equal(code({ mobile: 'abc' }), 'bad_mobile');
  assert.equal(code({ email: 'nope' }), 'bad_email');
  assert.equal(code({ address: '' }), 'bad_address');
  assert.equal(code({ emergencyName: '' }), 'bad_emergency_name');
  assert.equal(code({ emergencyPhone: '1' }), 'bad_emergency_phone');
  assert.equal(code({ courses: [] }), 'bad_course');
  assert.equal(code({ courses: ['other'], courseOther: '' }), 'bad_course_other');
  for (const section of CONSENT_SECTIONS) assert.equal(code({ accepted: { declaration: true, consent: true, privacy: true, additional: true, [section]: false } }), 'not_accepted', section);
  assert.equal(code({ accepted: {} }), 'not_accepted');
  assert.equal(code({ signatureName: 'Someone Else' }), 'bad_signature_name');
  assert.equal(code({ signatureImage: '' }), 'bad_signature');
});

test('預填：帶入姓名、電話、Email、性別、生日、地址、簽名姓名；護照與緊急聯絡人留空', () => {
  const prefill = consentPrefill({ name: 'Maria Santos', phone: '0912', email: 'm@x.com', resume_profile: { gender: '女', birthDate: '1995-03-02', address: 'Manila' } });
  assert.deepEqual(prefill, { fullName: 'Maria Santos', passportNo: '', gender: 'female', birthDate: '1995-03-02', mobile: '0912', email: 'm@x.com', address: 'Manila', emergencyName: '', emergencyPhone: '', courses: [], courseOther: '', signatureName: 'Maria Santos' });
  assert.equal(consentPrefill({ name: 'A', resume_profile: { gender: 'Male', birthDate: 'bad' } }).gender, 'male');
  assert.equal(consentPrefill({ name: 'A', resume_profile: { birthDate: 'bad' } }).birthDate, '');
  assert.equal(consentPrefill(null).fullName, '');
  // 系統裡的工人姓名是「姓氏 / 名字 / 中間名」，預填要轉成護照上的自然順序
  assert.equal(consentPrefill({ name: 'Santos / Maria / Cruz' }).fullName, 'Maria Cruz Santos');
  assert.equal(consentPrefill({ name: 'Santos / Maria' }).fullName, 'Maria Santos');
});

test('權限：工人本人簽署；管理者與訓練中心只能查看；其他角色不行', () => {
  assert.deepEqual(consentViewer({ role: 'worker', worker_id: 31 }), { kind: 'worker', workerId: 31 });
  assert.deepEqual(consentViewer({ role: 'admin' }), { kind: 'staff', centerId: null });
  assert.deepEqual(consentViewer({ role: 'training_center', id: 7 }), { kind: 'staff', centerId: 7 });
  // 子帳號：中心是 training_center_id，不是自己的 id。
  assert.deepEqual(consentViewer({ role: 'training_center', id: 99, training_center_id: 7 }), { kind: 'staff', centerId: 7 });
  assert.equal(consentViewer({ role: 'training_center' }), null);
  for (const principal of [{ role: 'worker' }, { role: 'employer', employer_id: 1 }, { role: 'agency', agency_id: 2 }, null, undefined]) assert.equal(consentViewer(principal), null, JSON.stringify(principal));
});

// ---- 資料庫（假的連線）----
function fakeDb({ enrolledCenters = [7], worker = { id: 31, name: 'Maria Santos', phone: '0912', email: 'm@x.com', resume_profile: { gender: 'female', address: 'Manila' } }, record = null, insertRows = [{ id: 5, signed_at: '2026-12-07T01:00:00Z' }], listRows = [] } = {}) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      const text = sql.replace(/\s+/g, ' ').trim();
      calls.push({ sql: text, params });
      if (text.startsWith('SELECT id,name,phone,email,resume_profile FROM hr_workers')) return { rows: worker ? [worker] : [] };
      if (text.startsWith('SELECT id FROM hr_workers')) return { rows: worker ? [{ id: worker.id }] : [] };
      if (text.startsWith('SELECT name FROM hr_workers')) return { rows: worker ? [{ name: worker.name }] : [] };
      if (text.includes('FROM hr_worker_consents c WHERE c.worker_id')) return { rows: record ? [record] : [] };
      if (text.includes('JOIN hr_workers w ON w.id=c.worker_id')) return { rows: listRows };
      if (text.startsWith('SELECT 1 FROM hr_tc_enrollments')) return { rows: enrolledCenters.includes(params[1]) ? [{ '?column?': 1 }] : [] };
      if (text.startsWith('INSERT INTO hr_worker_consents')) return { rows: insertRows };
      return { rows: [] };
    },
  };
}
const workerPrincipal = { role: 'worker', worker_id: 31 };
const savedRecord = { id: 5, worker_id: 31, form_code: FORM_CODE, form_version: FORM_VERSION, data: { fullName: 'Maria Santos' }, signature_name: 'maria santos', signature_image: IMAGE, lang: 'en', signed_at: '2026-12-07T01:00:00Z' };

test('工人讀取：尚未簽署時回傳預填資料與 canSign；已簽署時回傳內容、不再預填', async () => {
  const fresh = await readConsent(fakeDb(), workerPrincipal);
  assert.equal(fresh.status, 200);
  assert.equal(fresh.body.canSign, true);
  assert.equal(fresh.body.record, null);
  assert.equal(fresh.body.prefill.fullName, 'Maria Santos');
  const signed = await readConsent(fakeDb({ record: savedRecord }), workerPrincipal);
  assert.equal(signed.body.canSign, false);
  assert.equal(signed.body.record.id, 5);
  assert.equal(signed.body.prefill, null);
  assert.equal((await readConsent(fakeDb({ worker: null }), workerPrincipal)).status, 404);
});

test('工人只讀得到自己的：查詢一律用 principal 的 worker_id，不看請求參數', async () => {
  const db = fakeDb();
  await readConsent(db, workerPrincipal, '999');
  const queries = db.calls.filter(call => call.params);
  assert.ok(queries.every(call => call.params[0] === 31), JSON.stringify(queries.map(call => call.params)));
});

test('管理者／訓練中心：清單與單一工人；沒有紀錄 404；不合法的編號 400；其他角色 403 且不碰資料庫', async () => {
  const list = await readConsent(fakeDb({ listRows: [{ id: 5, worker_id: 31, worker_name: 'Maria Santos' }] }), { role: 'admin' });
  assert.equal(list.body.signed.length, 1);
  const one = await readConsent(fakeDb({ record: savedRecord }), { role: 'training_center', id: 99, training_center_id: 7 }, '31');
  assert.equal(one.body.record.signature_name, 'maria santos');
  assert.equal(one.body.workerName, 'Maria Santos');
  assert.equal((await readConsent(fakeDb(), { role: 'admin' }, '31')).status, 404);
  assert.equal((await readConsent(fakeDb(), { role: 'admin' }, 'x')).status, 400);
  for (const principal of [{ role: 'employer', employer_id: 1 }, { role: 'agency', agency_id: 2 }, null]) {
    const db = fakeDb();
    assert.equal((await readConsent(db, principal, '31')).status, 403);
    assert.equal(db.calls.length, 0);
  }
});

test('權限回歸：訓練中心只能讀本中心報名學員的同意書，跨中心清單限定範圍、單筆 403 且不回簽名圖', async () => {
  const sub = { role: 'training_center', id: 99, training_center_id: 7 };
  // 清單：查詢帶中心範圍（EXISTS 報名關係＋centerId 參數），不列全站。
  const listDb = fakeDb({ listRows: [{ id: 5, worker_id: 31, worker_name: 'Maria Santos' }] });
  const list = await readConsent(listDb, sub);
  assert.equal(list.status, 200);
  const listQuery = listDb.calls.find(call => call.sql.includes('JOIN hr_workers w ON w.id=c.worker_id'));
  assert.match(listQuery.sql, /EXISTS\(SELECT 1 FROM hr_tc_enrollments/);
  assert.deepEqual(listQuery.params, [FORM_CODE, 7]);
  // 管理者清單不帶中心範圍。
  const adminDb = fakeDb({ listRows: [] });
  await readConsent(adminDb, { role: 'admin' });
  const adminQuery = adminDb.calls.find(call => call.sql.includes('JOIN hr_workers w ON w.id=c.worker_id'));
  assert.doesNotMatch(adminQuery.sql, /hr_tc_enrollments/);
  assert.deepEqual(adminQuery.params, [FORM_CODE]);
  // 單筆：學員不在本中心報名 → 403，且不查同意書內容（含簽名圖）。
  const crossDb = fakeDb({ record: savedRecord, enrolledCenters: [8] });
  const cross = await readConsent(crossDb, sub, '31');
  assert.equal(cross.status, 403);
  assert.equal(cross.body.record, undefined);
  assert.ok(!crossDb.calls.some(call => call.sql.includes('FROM hr_worker_consents c WHERE c.worker_id')));
  // 中心本人（id＝中心）讀本中心學員照常。
  const own = await readConsent(fakeDb({ record: savedRecord }), { role: 'training_center', id: 7 }, '31');
  assert.equal(own.status, 200);
});

test('簽署：寫入的是工人自己的編號與整理後的內容；回傳 201', async () => {
  const db = fakeDb();
  const result = await signConsent(db, workerPrincipal, valid({ lang: 'zh' }));
  assert.equal(result.status, 201);
  assert.equal(result.body.id, 5);
  const insert = db.calls.find(call => call.sql.startsWith('INSERT INTO hr_worker_consents'));
  assert.equal(insert.params[0], 31);
  assert.deepEqual(insert.params.slice(1, 3), [FORM_CODE, FORM_VERSION]);
  assert.equal(JSON.parse(insert.params[3]).fullName, 'Maria Santos');
  assert.equal(insert.params[4], 'maria santos');
  assert.equal(insert.params[5], IMAGE);
  assert.equal(insert.params[6], 'zh');
  assert.match(insert.sql, /ON CONFLICT\(worker_id,form_code,form_version\) DO NOTHING RETURNING/);
});

test('簽署：不能替別人簽，也不能簽第二次（簽署後不能改）', async () => {
  for (const principal of [{ role: 'admin' }, { role: 'training_center' }, { role: 'agency', agency_id: 2 }, { role: 'employer', employer_id: 1 }, null]) {
    const db = fakeDb();
    assert.equal((await signConsent(db, principal, valid())).status, 403);
    assert.equal(db.calls.length, 0);
  }
  const again = await signConsent(fakeDb({ insertRows: [] }), workerPrincipal, valid());
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'already_signed');
  const bad = fakeDb();
  const rejected = await signConsent(bad, workerPrincipal, valid({ accepted: {} }));
  assert.equal(rejected.status, 400);
  assert.equal(bad.calls.length, 0, '資料不合法時不碰資料庫');
  assert.equal((await signConsent(fakeDb({ worker: null }), workerPrincipal, valid())).status, 404);
});

test('資料表：一位工人同一版一筆；程式裡沒有任何修改或刪除同意書的 SQL；已登記到啟動遷移', async () => {
  resetMigrationJobs();
  const statements = [];
  await ensureStudentConsentSchema({ query: async sql => { statements.push(sql.replace(/\s+/g, ' ')); return { rows: [] }; } });
  assert.match(statements.join('\n'), /CREATE TABLE IF NOT EXISTS hr_worker_consents/);
  assert.match(statements.join('\n'), /UNIQUE\(worker_id, form_code, form_version\)/);
  const store = await read('../src/lib/hr-student-consent-store.js');
  assert.ok(!/UPDATE hr_worker_consents|DELETE FROM hr_worker_consents/i.test(store));
  assert.ok((await read('../src/lib/hr-migrations.js')).includes("['student-consent', () => ensureStudentConsentSchema(pool)]"));
  resetMigrationJobs();
});

test('路由與頁面接線：同源檢查、不提供修改／刪除、工人訓練分頁與首頁提醒、管理者工作者清單的按鈕', async () => {
  const route = await read('../src/app/api/hr/student-consent/route.js');
  assert.ok(route.includes('requestIsSameOrigin(request)'));
  assert.ok(!/export async function (PATCH|PUT|DELETE)/.test(route));
  const portal = await read('../src/components/HrMemberPortal.jsx');
  assert.ok(portal.includes("<HrWorkerTraining courses={data.trainingCourses||[]} loadError={data.trainingCoursesError||null} consent={<HrStudentConsent/>}/>"));
  assert.ok(portal.includes("activeWorkspaceTab==='start'&&data.role==='worker'&&<HrWorkerHomeCards")); // 首頁只留下一步，同意書待簽在下一步卡提示
  const management = await read('../src/components/HrManagement.jsx');
  assert.equal((management.match(/consent&&<button className=\{styles\.smallButton\} onClick=\{\(\)=>consent\(row\)\}>同意書<\/button>/g) || []).length, 2, '桌面與手機版都有按鈕');
  assert.ok(management.includes("consent={data.role==='admin'?setConsentWorker:undefined}"));
  assert.ok(management.includes('<HrStudentConsentViewer workerId={consentWorker.id}'));
  assert.ok((await read('../src/lib/hr-translations.jsx')).includes('STUDENT_CONSENT_EN[trimmed]'));
  assert.ok((await read('../src/lib/hr-translations-student-consent.js')).includes("'同意書': 'Consent form'"));
});

test('英文：畫面文字與每個錯誤代碼都有中英文，欄位一一對應', async () => {
  const source = await read('../src/components/HrStudentConsent.jsx');
  const zh = source.slice(source.indexOf('  zh: {'), source.indexOf('  en: {'));
  const en = source.slice(source.indexOf('  en: {'), source.indexOf('const bi ='));
  assert.ok(zh.length > 500 && en.length > 500);
  for (const code of [...Object.keys(CONSENT_ERRORS), 'origin']) {
    assert.ok(new RegExp(`\\b${code}:`).test(zh), `zh 缺少 ${code}`);
    assert.ok(new RegExp(`\\b${code}:`).test(en), `en 缺少 ${code}`);
  }
  const keysOf = block => [...block.matchAll(/^\s{4}([a-zA-Z]+):/gm)].map(match => match[1]).sort();
  assert.deepEqual(keysOf(en), keysOf(zh), '中英文文案欄位不一致');
  assert.ok(!/[\u4e00-\u9fff]/.test(en.replace(/\/\/.*$/gm, '')), '英文文案不能夾中文');
});

test('簽署：姓名用系統格式或自然順序都可以，存進同意書的是自然順序', () => {
  const slash = normalizeConsentInput(valid({ fullName: 'Santos / Maria / Cruz', signatureName: 'Maria Cruz Santos' }), TODAY);
  assert.equal(slash.error, undefined, '預填是系統格式、簽名打自然順序不能被擋');
  assert.equal(slash.value.data.fullName, 'Maria Cruz Santos');
  assert.equal(slash.value.signatureName, 'Maria Cruz Santos');
  const passport = normalizeConsentInput(valid({ fullName: 'Maria Cruz Santos', signatureName: 'Santos, Maria Cruz' }), TODAY);
  assert.equal(passport.error, undefined, '護照的「姓氏, 名字 中間名」格式也可以');
});

test('回歸：訓練頁真的渲染 consent（今日任務置頂、未簽收合提醒卡、已簽一行、首頁提醒簽完消失）', async () => {
  const training = await read('../src/components/HrWorkerTraining.jsx');
  assert.match(training, /HrWorkerTraining\(\{ courses = \[\], consent = null, loadError = null \}\)/, '要解構 consent prop');
  const todayAt = training.indexOf("Today's tasks");
  const consentAt = training.indexOf('{consent}');
  const tutorAt = training.indexOf('<HrMandarinTutor />');
  assert.ok(todayAt >= 0 && consentAt > todayAt, '同意書在今日任務之後渲染，不能只傳 prop 不渲染');
  assert.ok(tutorAt > consentAt, '同意書提醒卡在華語家教之前');
  const consent = await read('../src/components/HrStudentConsent.jsx');
  assert.match(consent, /const \[openForm, setOpenForm\] = useState\(false\)/, '未簽先收合');
  assert.match(consent, /if \(!openForm\) \{[\s\S]*?setOpenForm\(true\)[\s\S]*?t\.noticeAction/, '點提醒卡才展開表單');
  assert.match(consent, /signedBanner[\s\S]*?t\.signedTitle[\s\S]*?t\.viewDocument/, '已簽只剩一行加查看按鈕');
  // 首頁提醒每次掛載都重查 canSign，簽完回首頁就消失；同意書不 gate 任何流程（訓練頁照常渲染課程）。
  assert.match(consent, /HrStudentConsentNotice[\s\S]*?fetch\('\/api\/hr\/student-consent'[\s\S]*?json\?\.canSign/);
  assert.ok(!training.includes('consent &&'), '同意書不能變成擋課程的 gate');
});

test('簽名圖正規化：空白/缺前綴可修復，壞圖回 null 不破圖', () => {
  const png = 'iVBORw0KGgo' + 'A'.repeat(200);
  assert.equal(normalizeSignatureImage(`data:image/png;base64, ${png.slice(0, 50)}\n${png.slice(50)}`), `data:image/png;base64,${png}`);
  assert.equal(normalizeSignatureImage(png), `data:image/png;base64,${png}`);
  assert.equal(normalizeSignatureImage('data:image/png;base64,not-a-png' + 'A'.repeat(200)), null);
  assert.equal(normalizeSignatureImage(''), null);
  assert.equal(normalizeSignatureImage(null), null);
});

test('同意書表格爆版迴歸：infoTable 以三重 class 覆寫通用 nowrap，並保留 fixed 欄寬與長字串換行', async () => {
  const css = await read('../src/components/HrStudentConsent.module.css');
  const portal = await read('../src/components/HrPortalStyles.jsx');
  // 通用規則仍在（其他資料表靠 nowrap＋捲動容器），所以覆寫權重必須高於它的 0,2,1。
  assert.match(portal, /\.hr-member-shell \.hr-member-card th\{[^}]*white-space:nowrap/);
  assert.match(portal, /\.hr-member-shell \.hr-member-card td\{[^}]*white-space:nowrap/);
  // 三重 class = 0,3,1 > 0,2,1；只寫 .infoTable th（0,1,1）蓋不過，手機仍爆版。
  assert.match(css, /\.infoTable\.infoTable\.infoTable th,\.infoTable\.infoTable\.infoTable td\{white-space:normal\}/);
  assert.match(css, /\.infoTable\{[^}]*table-layout:fixed/);
  assert.match(css, /\.infoTable th,\.infoTable td\{[^}]*overflow-wrap:anywhere/);
});
