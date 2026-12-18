// 執行：node --test scripts/test-hr-requirements.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveApplicability, buildRequirementRows, ENTRY_GATE_DOCUMENTS, WORKER_DOCUMENTS, certificationNamesForJobType, CERTIFICATION_STATUSES, WORKER_DOCUMENT_NAMES, LATE_BIRTH_NAME, markLateBirthRegistration } from '../src/lib/hr-requirements.js';

const rowsByName = profile => Object.fromEntries(buildRequirementRows(profile).map(row => [row.name, row]));

test('前置文件只有新護照與 PSA 出生證明，體檢文件不是前置', () => {
  const rows = rowsByName({});
  const gates = Object.values(rows).filter(row => row.entryGate).map(row => row.name).sort();
  assert.deepEqual(gates, [...ENTRY_GATE_DOCUMENTS].sort());
  assert.equal(rows['體檢 Medical'].entryGate, false);
  assert.equal(rows['體檢 Medical'].applicable, true);
});

test('空履歷：條件式文件維持不適用（CAV 在工作意向未填時例外），其餘必要文件適用', () => {
  const rows = buildRequirementRows({});
  assert.equal(rows.length, WORKER_DOCUMENTS.length);
  // CAV／NC2 TESDA：工作意向未填時維持適用，避免漏收文件。
  assert.deepEqual(rows.filter(row => row.applicability && row.applicable).map(row => row.name), ['CAV／NC2 TESDA']);
  assert.equal(rows.filter(row => row.required && !row.applicability && row.applicable).length, 14);
  // 合約掃描檔、簽證、OEC 是選填：可上傳存檔，但不列入必要文件進度。
  const optional = rows.filter(row => !row.required);
  assert.equal(optional.length, 3);
  assert.ok(optional.every(row => row.applicable && !row.entryGate));
});

test('CAV／NC2 TESDA 只有看護相關職業適用，工作意向未填時維持適用', () => {
  const applies = job => buildRequirementRows({}, job).find(row => row.name === 'CAV／NC2 TESDA').applicable;
  for (const job of ['家庭看護', '機構看護工', '家庭幫傭']) assert.equal(applies(job), true, job);
  for (const job of ['工廠技術工', '農工']) assert.equal(applies(job), false, job);
  assert.equal(applies(''), true);
});

test('已婚 + 有子女 → 結婚證明與子女出生證明', () => {
  const rows = rowsByName({ maritalStatus: '已結婚', numberOfChildren: '2' });
  assert.equal(rows['PSA結婚證明（附收據）'].applicable, true);
  assert.equal(rows['子女PSA出生證明（附收據）'].applicable, true);
  assert.equal(rows['PSA CENOMAR'].applicable, false);
});

test('單身無子女 → CENOMAR；子女人數 0 不適用', () => {
  const rows = rowsByName({ maritalStatus: '單身', numberOfChildren: '0', childrenAges: '' });
  assert.equal(rows['PSA CENOMAR'].applicable, true);
  assert.equal(rows['PSA結婚證明（附收據）'].applicable, false);
  assert.equal(rows['子女PSA出生證明（附收據）'].applicable, false);
});

test('「有伴侶」或欄位空白不猜測，交給仲介', () => {
  const rows = rowsByName({ maritalStatus: '有伴侶' });
  assert.equal(rows['PSA CENOMAR'].applicable, false);
  assert.equal(rows['PSA結婚證明（附收據）'].applicable, false);
});

test('子女人數未填但有子女年齡 → 視為有子女', () => {
  assert.equal(deriveApplicability({ childrenAges: '5,2' })['子女PSA出生證明（附收據）'], true);
});

test('曾在台灣工作 → ARC、Health Card 與 DMW', () => {
  const rows = rowsByName({ workedAbroad: '是', overseasExperiences: [{ workplace: 'Taichung, Taiwan', period: '2019-2022', title: 'caregiver', content: '' }] });
  assert.equal(rows['ARC'].applicable, true);
  assert.equal(rows['Health Card'].applicable, true);
  assert.equal(rows['DMW Info Sheet'].applicable, true);
});

test('曾在其他國家工作 → 只有 DMW', () => {
  const rows = rowsByName({ workedAbroad: '是', overseasExperiences: [{ workplace: 'Hong Kong', period: '2018', title: '', content: '' }] });
  assert.equal(rows['DMW Info Sheet'].applicable, true);
  assert.equal(rows['ARC'].applicable, false);
  assert.equal(rows['Health Card'].applicable, false);
});

test('舊版 overseasWorkDetails 文字也能判斷；workedAbroad 為否則不適用', () => {
  assert.equal(deriveApplicability({ overseasWorkDetails: '2020 台灣 家庭看護' })['ARC'], true);
  assert.equal(deriveApplicability({ workedAbroad: '否' })['DMW Info Sheet'], false);
});

test('出生逾10年補登證明無法推導，永遠不自動適用', () => {
  const rows = rowsByName({ maritalStatus: '已結婚', numberOfChildren: '3', workedAbroad: '是' });
  assert.equal(rows['出生逾10年補登證明（洗禮證明；未受洗提供學校紀錄）'].applicable, false);
});

test('壞資料不會丟例外', () => {
  for (const bad of [null, undefined, 'x', 5, [], { overseasExperiences: 'oops' }]) assert.doesNotThrow(() => buildRequirementRows(bad));
});

test('案件專屬證照：看護類職類需要 Caregiving NC2，其他職類沒有', () => {
  assert.deepEqual(certificationNamesForJobType('家庭看護'), ['Caregiving NC2']);
  assert.deepEqual(certificationNamesForJobType('機構看護工'), ['Caregiving NC2']);
  assert.deepEqual(certificationNamesForJobType('工廠技術工'), []);
  assert.deepEqual(certificationNamesForJobType(''), []);
  assert.deepEqual(certificationNamesForJobType(undefined), []);
  assert.deepEqual(CERTIFICATION_STATUSES, ['not_started', 'training', 'assessment', 'obtained']);
});
test('syncWorkerDocuments：找不到工作者回傳 false；只更新自動判斷、尚未收件的文件，有變動才回傳 true', async () => {
  const { syncWorkerDocuments } = await import('../src/lib/hr-requirements.js');
  const runner = (workerRows, updatedNames = []) => {
    const calls = [];
    return { calls, query: async (sql, params) => {
      calls.push({ sql, params });
      if (/FROM hr_workers/.test(sql)) return { rows: workerRows };
      return { rows: updatedNames.includes(params[1]) ? [{ id: 1 }] : [] };
    } };
  };
  assert.equal(await syncWorkerDocuments(runner([]), 5), false);
  const conditional = WORKER_DOCUMENTS.filter(([, applicability]) => applicability);
  const unchanged = runner([{ resume_profile: {}, job_preference: '' }]);
  assert.equal(await syncWorkerDocuments(unchanged, 5), false);
  const updates = unchanged.calls.filter(call => /UPDATE hr_worker_documents/.test(call.sql));
  assert.equal(updates.length, conditional.length - 1, '補登證明由 PSA 預檢決定，不跟履歷同步');
  for (const call of updates) {
    assert.match(call.sql, /\(applicability_source='auto' OR \$4::boolean\) AND status='missing'/);
    assert.equal(call.params[3], false);
    assert.notEqual(call.params[1], LATE_BIRTH_NAME);
    assert.equal(call.params[0], 5);
    assert.equal(typeof call.params[2], 'boolean');
  }
  assert.equal(await syncWorkerDocuments(runner([{ resume_profile: {}, job_preference: '' }], [conditional[0][0]]), 5), true);
});

test('舊護照不再是必要文件；ARC／DMW／結婚／子女／補登證明各有各的適用條件', () => {
  assert.ok(!WORKER_DOCUMENT_NAMES.includes('舊護照'));
  assert.ok(!buildRequirementRows({}).some(row => row.name === '舊護照'));
  const applicable = (profile, name, job = '') => buildRequirementRows(profile, job).find(row => row.name === name).applicable;
  // ARC：只有在台灣工作過
  assert.equal(applicable({}, 'ARC'), false);
  assert.equal(applicable({ workedAbroad: '是' }, 'ARC'), false);
  assert.equal(applicable({ overseasExperiences: [{ workplace: 'Dubai', period: '2019-2021' }] }, 'ARC'), false);
  assert.equal(applicable({ overseasExperiences: [{ workplace: 'Taichung, Taiwan', period: '2019-2021' }] }, 'ARC'), true);
  // DMW Info Sheet：有出國工作過（含台灣）
  assert.equal(applicable({}, 'DMW Info Sheet'), false);
  assert.equal(applicable({ workedAbroad: '是' }, 'DMW Info Sheet'), true);
  assert.equal(applicable({ overseasExperiences: [{ workplace: 'Dubai' }] }, 'DMW Info Sheet'), true);
  assert.equal(applicable({ overseasExperiences: [{ workplace: 'Taipei' }] }, 'DMW Info Sheet'), true);
  // 結婚 PSA：已結婚；單身、有伴侶都不需要
  assert.equal(applicable({ maritalStatus: '已結婚' }, 'PSA結婚證明（附收據）'), true);
  assert.equal(applicable({ maritalStatus: '單身' }, 'PSA結婚證明（附收據）'), false);
  assert.equal(applicable({ maritalStatus: '有伴侶' }, 'PSA結婚證明（附收據）'), false);
  assert.equal(applicable({}, 'PSA結婚證明（附收據）'), false);
  // 子女 PSA：有子女
  assert.equal(applicable({ numberOfChildren: '2' }, '子女PSA出生證明（附收據）'), true);
  assert.equal(applicable({ numberOfChildren: '0' }, '子女PSA出生證明（附收據）'), false);
  assert.equal(applicable({}, '子女PSA出生證明（附收據）'), false);
  // 補登證明：履歷看不出來，預設不適用，等 PSA 預檢讀到 Late Registration
  assert.equal(applicable({}, LATE_BIRTH_NAME), false);
  assert.equal(applicable({ maritalStatus: '已結婚', numberOfChildren: '3', workedAbroad: '是' }, LATE_BIRTH_NAME), false);
});

test('markLateBirthRegistration：只把自動判斷、尚未收件、目前不適用的補登證明改為適用', async () => {
  const calls = [];
  const runner = rows => ({ query: async (sql, params) => { calls.push({ sql, params }); return { rows }; } });
  assert.equal(await markLateBirthRegistration(runner([{ id: 9 }]), 7), true);
  assert.equal(await markLateBirthRegistration(runner([]), 7), false);
  assert.match(calls[0].sql, /applicability_source='auto' AND status='missing' AND applicable=FALSE/);
  assert.deepEqual(calls[0].params, [7, LATE_BIRTH_NAME]);
});

test('TDOS：必要文件、辦簽證之前要核准；只改備註或日期沒變不擋；管理者標示不適用放行', async () => {
  const { TDOS_NAME, TDOS_REQUIRED_MESSAGE, visaStepBlockedByTdos } = await import('../src/lib/hr-requirements.js');
  const tdos = buildRequirementRows({}).find(row => row.name === TDOS_NAME);
  assert.ok(tdos && tdos.required && tdos.applicable && !tdos.entryGate && !tdos.applicability, 'TDOS 一律必要');
  // runner：current = 目前簽證步驟的日期；open = 有未核准且適用的 TDOS
  const runner = ({ current = null, open = true } = {}) => ({ query: async sql => (/FROM hr_worker_progress_steps/.test(sql) ? { rows: current ? [current] : [] } : { rows: open ? [{ '?column?': 1 }] : [] }) });
  assert.equal(await visaStepBlockedByTdos(runner(), 1, 'visa', '2026-12-20', ''), TDOS_REQUIRED_MESSAGE);
  assert.equal(await visaStepBlockedByTdos(runner(), 1, 'visa', '', '2026-12-25'), TDOS_REQUIRED_MESSAGE);
  assert.equal(await visaStepBlockedByTdos(runner(), 1, 'oec', '2026-12-20', ''), null, '只擋簽證');
  assert.equal(await visaStepBlockedByTdos(runner(), 1, 'visa', '', ''), null, '只改備註不擋');
  assert.equal(await visaStepBlockedByTdos(runner({ current: { started_on: '2026-12-01', completed_on: null } }), 1, 'visa', '2026-12-01', ''), null, '日期沒變（舊資料）不擋');
  assert.equal(await visaStepBlockedByTdos(runner({ current: { started_on: '2026-12-01', completed_on: null } }), 1, 'visa', '2026-12-01', '2026-12-09'), TDOS_REQUIRED_MESSAGE, '新增完成日要擋');
  assert.equal(await visaStepBlockedByTdos(runner({ open: false }), 1, 'visa', '2026-12-20', ''), null, 'TDOS 已核准或標示不適用');
});
