import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('學習與成績獨立分頁：「今天」之後、「學員」之前，不再埋在今天下半部', () => {
  const source = read('src/components/HrTrainingCenterWorkspace.jsx');
  // 導航定義在 hr-training-center-nav：「今天」第一組、「學習與成績」第二組獨立分頁，總覽不再是分頁。
  const nav = read('src/lib/hr-training-center-nav.js');
  const groups = [...nav.matchAll(/^  \{ id: '([a-zA-Z]+)', label: '([^']+)', labelEn:/gm)].map(match => [match[1], match[2]]);
  assert.equal(groups[0][0], 'today');
  assert.equal(groups[0][1], '今天');
  assert.deepEqual(groups.slice(0, 3), [['today', '今天'], ['progress', '學習與成績'], ['learners', '學員']], '學習與成績獨立分頁在今天之後、學員之前');
  assert.ok(!groups.some(([, label]) => label === '總覽'), '導航不再有總覽');
  assert.ok(source.includes("useState('today')"), '預設落在「今天」');
  // 三語：今天 → Today（主翻譯表）→ Ngayon（菲律賓語字典）
  assert.ok(read('src/lib/hr-translations.jsx').includes("'今天': 'Today'"));
  assert.ok(read('src/data/tl-dictionary.js').includes('"Today": "Ngayon"'));
  // 導覽 tour 指向新分頁
  const onboarding = read('src/lib/hr-onboarding.js');
  assert.ok(onboarding.includes('tc-tab-today'));
  assert.ok(!onboarding.includes('tc-tab-overview'));
});

test('舊分頁值相容：overview 對應到「今天」、progress 直達學習與成績獨立分頁', () => {
  const source = read('src/components/HrTrainingCenterWorkspace.jsx');
  const nav = read('src/lib/hr-training-center-nav.js');
  assert.ok(nav.includes("const LEGACY_TAB_ALIASES = Object.freeze({ overview: 'today', more: 'audit' });"));
  assert.ok(nav.includes("{ id: 'progress', label: '學習與成績', labelEn: 'Learning & Scores', labelTl: 'Pag-aaral at Marka'"), '三語標籤齊全');
  assert.ok(source.includes('const resolved = resolveTcTab(id, extraTabIds);'), '程式內所有 setTab 跳轉都經過映射');
  assert.ok(source.includes('resolveTcTab(event.detail.tab, ids)'),
    '外部事件跳轉到舊總覽／學習與成績也接受並對應到正確分頁');
  assert.ok(!source.includes("tab === 'overview'"), '沒有殘留舊總覽渲染分支');
  assert.ok(source.includes("{tab === 'progress'"), '學習與成績有自己的渲染分支');
});

test('「今天」以落後學員與快到期的班為主；學習明細搬到獨立分頁、不重複', () => {
  const source = read('src/components/HrTrainingCenterWorkspace.jsx');
  const todayBlock = source.slice(source.indexOf("{tab === 'today'"), source.indexOf("{tab === 'teachers'"));
  assert.ok(!todayBlock.includes('學員學習狀況與測驗成績'), '今天分頁不再含學習明細');
  // 第二輪第 8 項：今天頁改去重待辦（每人一列多標籤），落後是其中一個標籤。
  assert.ok(todayBlock.includes('今日待辦'), '去重待辦專區存在');
  assert.ok(todayBlock.includes('buildTodayTodos'), '待辦去重計算');
  assert.ok(todayBlock.includes("student?.laggingBucket === 'lagging'"), '落後標籤來自既有 lagging 判定');
  assert.ok(todayBlock.indexOf('今日待辦') < todayBlock.indexOf('<h2>近 60 天日程</h2>'), '待辦排在日程前面');
  // 快到期的班：開訓／考證／取證日期（班別欄位）＋老師證照有效期限
  for (const field of ['training_start_date', 'exam_date', 'certificate_issue_date', 'expires_date']) {
    assert.ok(todayBlock.includes(field), `快到期資料來源含 ${field}`);
  }
  assert.ok(todayBlock.includes('<h2>老師證照到期提醒</h2>'));
  // 統計卡全撤，改小字摘要（上半部與學習明細各一行）
  assert.ok(!source.includes('statGrid') && !source.includes('statCard'), '不再有統計大卡');
  assert.equal((source.match(/const summary = pickLang\(lang,/g) || []).length, 2, '兩處統計都降為小字摘要');
  // 學習與成績明細在獨立分頁：班別篩選、字卡、連續天數都保留。
  // 「只看落後」已收斂掉：落後／未繳費／未開班只在上方專區列一次，明細不再重複同一份計算。
  const detailBlock = source.slice(source.lastIndexOf("{tab === 'progress'"));
  for (const text of ['學員學習狀況與測驗成績', '全部班別', '字卡', '連續天數', '查看明細']) {
    assert.ok(detailBlock.includes(text), `學習明細保留：${text}`);
  }
  assert.ok(!source.includes('onlyLagging') && !detailBlock.includes('只看落後（7 天沒學習）'), '重複的只看落後篩選已刪');
});

// CI trigger: verify checks run against main base.
// 學習與成績獨立分頁後，明細只在 progress 分頁渲染。
