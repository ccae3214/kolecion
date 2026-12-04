import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { canReviewEmployerRequests, pendingEmployerRequests, reviewEmployerRequest } from '../src/lib/hr-employer-request-review.js';
import { EMPLOYER_REVIEW_EN } from '../src/lib/hr-translations-employer-review.js';

const CJK = /[㐀-鿿＀-￯]/;
const taiwan = { role: 'agency', agency_type: 'taiwan', agency_id: 5 };

function fakePool(handlers) {
  const calls = [];
  const client = {
    calls,
    async query(sql, args = []) {
      const text = sql.replace(/\s+/g, ' ').trim();
      calls.push({ sql: text, args });
      for (const [pattern, result] of handlers) if (pattern.test(text)) return typeof result === 'function' ? result(args) : result;
      return { rows: [], rowCount: 0 };
    },
    release() { calls.push({ sql: 'RELEASE' }); },
  };
  return { connect: async () => client, client };
}

test('only Taiwan agency members can review employer requests', () => {
  assert.equal(canReviewEmployerRequests(taiwan), true);
  assert.equal(canReviewEmployerRequests({ ...taiwan, agency_type: 'philippines' }), false);
  assert.equal(canReviewEmployerRequests({ role: 'employer', agency_id: 5 }), false);
  assert.equal(canReviewEmployerRequests({ ...taiwan, agency_id: null }), false);
  assert.equal(canReviewEmployerRequests(null), false);
});

test('pendingEmployerRequests lists only own, unreviewed employer requests without private fields', () => {
  const rows = pendingEmployerRequests([
    { id: 1, role: null, requested_role: 'employer', requested_agency_id: 5, display_name: 'A', email: 'a@x.com', line_user_id: 'U1', active: true },
    { id: 2, role: null, requested_role: 'employer', requested_agency_id: 6, display_name: 'Other agency' },
    { id: 3, role: 'employer', requested_role: null, requested_agency_id: 5 },
    { id: 4, role: null, requested_role: 'worker', requested_agency_id: 5 },
    { id: 5, role: null, requested_role: 'employer', requested_agency_id: 5, deleted_at: '2026-01-01' },
  ], 5);
  assert.deepEqual(rows.map(r => r.id), [1]);
  assert.equal('line_user_id' in rows[0], false);
});

test('approve creates the employer under the agency and links the member', async () => {
  const pool = fakePool([
    [/FOR UPDATE$/, { rows: [{ id: 9, email: 'e@x.com', line_user_id: null, display_name: 'Boss', last_employer_id: null }], rowCount: 1 }],
    [/FROM hr_agencies/, { rows: [{ id: 5, name: 'TW', agency_type: 'taiwan' }], rowCount: 1 }],
    [/INSERT INTO hr_employers/, { rows: [{ id: 77 }], rowCount: 1 }],
    [/UPDATE hr_members SET role='employer'/, { rows: [{ id: 9, role: 'employer', employer_id: 77 }], rowCount: 1 }],
  ]);
  const result = await reviewEmployerRequest(pool, { memberId: 9, agencyId: 5, decision: 'approve' });
  assert.equal(result.status, 200);
  assert.equal(result.body.employer_id, 77);
  const sql = pool.client.calls.map(c => c.sql);
  assert.equal(sql[0], 'BEGIN');
  assert.ok(sql.includes('COMMIT'));
  const lookup = pool.client.calls[1];
  assert.match(lookup.sql, /requested_role='employer' AND requested_agency_id=\$2/);
  assert.deepEqual(lookup.args, [9, 5]);
  assert.equal(sql.at(-1), 'RELEASE');
});

test('reject removes the pending member and returns it for the notice', async () => {
  const pool = fakePool([[/FOR UPDATE$/, { rows: [{ id: 9, email: 'e@x.com', line_user_id: 'U9' }], rowCount: 1 }]]);
  const result = await reviewEmployerRequest(pool, { memberId: 9, agencyId: 5, decision: 'reject' });
  assert.equal(result.status, 200);
  assert.equal(result.rejected.line_user_id, 'U9');
  assert.ok(pool.client.calls.some(c => /^DELETE FROM hr_members WHERE id=\$1$/.test(c.sql)));
});

test('a request for another agency or already handled is not found and rolls back', async () => {
  const pool = fakePool([]);
  const result = await reviewEmployerRequest(pool, { memberId: 9, agencyId: 5, decision: 'approve' });
  assert.equal(result.status, 404);
  assert.ok(pool.client.calls.some(c => c.sql === 'ROLLBACK'));
  assert.equal(pool.client.calls.some(c => /INSERT INTO hr_employers/.test(c.sql)), false);
});

test('invalid id or decision is rejected before touching the database', async () => {
  const pool = fakePool([]);
  assert.equal((await reviewEmployerRequest(pool, { memberId: 0, agencyId: 5, decision: 'approve' })).status, 400);
  assert.equal((await reviewEmployerRequest(pool, { memberId: 3, agencyId: 5, decision: 'maybe' })).status, 400);
  assert.equal(pool.client.calls.length, 0);
});

test('every Chinese string in the review UI and API has an English translation', async () => {
  const sources = [
    await readFile(new URL('../src/components/HrEmployerRequestReview.jsx', import.meta.url), 'utf8'),
    await readFile(new URL('../src/lib/hr-employer-request-review.js', import.meta.url), 'utf8'),
  ].join('\n');
  const strings = new Set();
  for (const m of sources.matchAll(/>([^<>{}]*[㐀-鿿][^<>{}]*)</g)) strings.add(m[1].trim());
  for (const m of sources.matchAll(/'([^'\n]*[㐀-鿿][^'\n]*)'/g)) strings.add(m[1]);
  for (const text of strings) {
    if (text.startsWith('//')) continue;
    if (['登入 Email', '雇主', '操作', 'LINE 登入'].includes(text)) continue; // 既有翻譯
    assert.ok(EMPLOYER_REVIEW_EN[text], `missing English for: ${text}`);
  }
  for (const [zh, en] of Object.entries(EMPLOYER_REVIEW_EN)) { assert.match(zh, CJK); assert.doesNotMatch(en, CJK); }
});

test('route wires the review type and exposes employerRequests only for Taiwan agencies', async () => {
  const route = await readFile(new URL('../src/app/api/hr/route.js', import.meta.url), 'utf8');
  assert.match(route, /body\.type === 'employer-request-review'/);
  assert.match(route, /canReviewEmployerRequests\(principal\) \? pendingEmployerRequests\(members, principal\.agency_id\) : \[\]/);
  const ui = await readFile(new URL('../src/components/HrManagement.jsx', import.meta.url), 'utf8');
  assert.match(ui, /data\.agencyType==='taiwan'&&<HrEmployerRequestReview/);
});
