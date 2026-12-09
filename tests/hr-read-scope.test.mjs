import test from 'node:test';
import assert from 'node:assert/strict';
import { hrReadScope } from '../src/lib/hr-read-scope.js';

const allEmpty = where => Object.values(where).every(value => value === '');

test('管理者不縮小範圍、不跳過任何表', () => {
  const scope = hrReadScope({ role: 'admin' });
  assert.ok(allEmpty(scope.where));
  assert.deepEqual(scope.skip, {});
  assert.equal(scope.needsWorkersWithCases, false);
});

test('沒列到的身分也維持讀全部（不會因為少讀而漏資料）', () => {
  for (const role of [undefined, 'system_admin', 'something_else']) {
    const scope = hrReadScope({ role });
    assert.ok(allEmpty(scope.where), String(role));
    assert.deepEqual(scope.skip, {});
  }
});

test('訓練中心：案件、文件、需求單全部跳過', () => {
  const { skip, where } = hrReadScope({ role: 'training_center' });
  for (const key of ['employers', 'workers', 'cases', 'tasks', 'requirements', 'submissions', 'activity', 'steps', 'certifications', 'jobOrders', 'orderAgencies', 'orderRoutes', 'orderCandidates', 'members', 'agencies', 'agencyContacts']) {
    assert.equal(skip[key], true, key);
  }
  assert.ok(allEmpty(where));
});

test('工作者：只讀自己的資料，不讀會員、需求單、仲介聯絡人', () => {
  const { skip, where } = hrReadScope({ role: 'worker', worker_id: 42 });
  for (const key of ['members', 'agencyContacts', 'jobOrders', 'orderAgencies', 'orderRoutes', 'orderCandidates']) assert.equal(skip[key], true, key);
  assert.match(where.workers, /w\.id=42/);
  assert.match(where.requirements, /r\.worker_id=42/);
  assert.match(where.cases, /sc\.worker_id=42/);
  assert.equal(skip.cases, undefined);
});

test('雇主：案件與需求單限本人；另外只讀「有案件的工作者編號」', () => {
  const scope = hrReadScope({ role: 'employer', employer_id: 7 }, { needsMembers: false });
  assert.equal(scope.needsWorkersWithCases, true);
  assert.equal(scope.skip.members, true);
  assert.match(scope.where.employers, /e\.id=7/);
  assert.match(scope.where.jobOrders, /o\.employer_id=7/);
  assert.match(scope.where.cases, /sc\.employer_id=7/);
});

test('台灣仲介：案件含「負責台灣仲介」，需求單依派送的台灣仲介；保留仲介聯絡人', () => {
  const scope = hrReadScope({ role: 'agency', agency_type: 'taiwan', agency_id: 5 }, { needsMembers: true });
  assert.match(scope.where.cases, /sw\.agency_id=5 OR COALESCE/);
  assert.match(scope.where.orderAgencies, /oa\.taiwan_agency_id=5/);
  assert.equal(scope.skip.agencyContacts, false);
  assert.equal(scope.skip.members, false);
});

test('菲律賓仲介：案件只看自己的工作者，需求單依自己的路線；不讀仲介聯絡人', () => {
  const scope = hrReadScope({ role: 'agency', agency_type: 'philippines', agency_id: 9 }, { needsMembers: false });
  assert.doesNotMatch(scope.where.cases, /COALESCE/);
  assert.match(scope.where.orderRoutes, /r\.philippines_agency_id=9/);
  assert.match(scope.where.orderCandidates, /r\.philippines_agency_id=9/);
  assert.equal(scope.skip.agencyContacts, true);
  assert.equal(scope.skip.members, true);
});

test('壞編號（空值、負數、小數、文字、SQL 字串）一律變成 0，不會對到任何資料也不會進到 SQL', () => {
  for (const bad of [null, undefined, '', -3, 0, 1.5, NaN, 'abc', '1; DROP TABLE hr_cases', '9007199254740993', {}, []]) {
    for (const principal of [{ role: 'worker', worker_id: bad }, { role: 'employer', employer_id: bad }, { role: 'agency', agency_type: 'taiwan', agency_id: bad }]) {
      const { where } = hrReadScope(principal);
      const sql = Object.values(where).join(' ');
      assert.doesNotMatch(sql, /DROP|abc|;|-3|1\.5|NaN|undefined|null/i, JSON.stringify(bad));
      assert.match(sql, /=0\b/, JSON.stringify(bad));
    }
  }
});

test('編號是字串數字時照常使用', () => {
  assert.match(hrReadScope({ role: 'worker', worker_id: '15' }).where.workers, /w\.id=15/);
});
