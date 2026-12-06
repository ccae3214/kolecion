// 在台工作者管理的真實 PostgreSQL 驗證：跑完整啟動遷移，建立虛構資料，實際執行名單查詢與四個寫入操作（含並發）。
// 只肯連「資料庫名稱以 _test 結尾」的庫，並且只動自己建立的虛構資料，跑完會清掉。
// 執行：DATABASE_URL=postgres://user:pw@127.0.0.1:5432/kolecion_test node --import ./tests/support/register-alias.mjs scripts/test-placement-store.mjs
import assert from 'node:assert/strict';

const url = process.env.DATABASE_URL || '';
if (!/\/[^/?]*_test(\?|$)/.test(url)) throw new Error('DATABASE_URL 的資料庫名稱必須以 _test 結尾（這支腳本會寫入資料）');

const { default: pool } = await import('@/lib/db');
const { runStartupMigrations } = await import('@/lib/hr-migrations');
const { endPlacement, listPlacements, recordNotice, reopenPlacement, savePermit } = await import('@/lib/hr-placement-store');

await runStartupMigrations();
const tag = `PT${Date.now()}`;
const ids = { agencies: [], employers: [], workers: [], cases: [] };
const one = async (sql, params) => (await pool.query(sql, params)).rows[0];
const newId = async (sql, params) => Number((await one(sql, params)).id); // bigint 從 pg 回來是字串
let passed = 0;
const ok = name => { passed += 1; console.log(`PASS ${name}`); };

try {
  const agencyA = await newId("INSERT INTO hr_agencies(name,agency_type) VALUES($1,'taiwan') RETURNING id", [`${tag}-A`]);
  const agencyB = await newId("INSERT INTO hr_agencies(name,agency_type) VALUES($1,'taiwan') RETURNING id", [`${tag}-B`]);
  ids.agencies.push(agencyA, agencyB);
  const employer = async (name, agencyId) => { const id = await newId('INSERT INTO hr_employers(name,agency_id) VALUES($1,$2) RETURNING id', [`${tag}-${name}`, agencyId]); ids.employers.push(id); return id; };
  const worker = async name => { const id = await newId('INSERT INTO hr_workers(name) VALUES($1) RETURNING id', [`${tag}-${name}`]); ids.workers.push(id); return id; };
  const kase = async (n, employerId, workerId, status = 'open') => { const id = await newId('INSERT INTO hr_cases(case_number,employer_id,worker_id,status) VALUES($1,$2,$3,$4) RETURNING id', [`${tag}-C${n}`, employerId, workerId, status]); ids.cases.push(id); return id; };
  const e1 = await employer('E1', agencyA), e2 = await employer('E2', agencyB);
  const [w1, w2, w3, w4] = [await worker('W1'), await worker('W2'), await worker('W3'), await worker('W4')];
  const cOldClosed = await kase(0, e1, w1, 'closed'); // w1 以前的舊案件（已結案，比較早建立）
  const c1 = await kase(1, e1, w1), c2 = await kase(2, e1, w2), c3 = await kase(3, e1, w3), c4 = await kase(4, e2, w4);
  for (const worker_id of [w1, w2, w4]) await pool.query("INSERT INTO hr_worker_progress_steps(worker_id,step_key,completed_on) VALUES($1,'actual_entry','2026-01-01')", [worker_id]);
  await pool.query("INSERT INTO hr_worker_progress_steps(worker_id,step_key,completed_on) VALUES($1,'work_start','2026-01-10')", [w1]);

  const A = { role: 'agency', agency_type: 'taiwan', agency_id: agencyA, id: 1 };
  const B = { role: 'agency', agency_type: 'taiwan', agency_id: agencyB, id: 2 };
  const admin = { role: 'admin' };
  const today = '2026-12-06';
  const mine = async (principal, who = tag) => (await listPlacements(pool, principal, today)).body.placements.filter(item => item.workerName.startsWith(who));
  const caseIds = rows => rows.map(item => item.caseId).sort((a, b) => a - b);

  // 1. 名單：只列自己機構、已入境的案件；沒入境的、別機構的、舊的已結案案件都不會出現
  const first = await listPlacements(pool, A, today);
  assert.equal(first.status, 200);
  assert.deepEqual(caseIds(await mine(A)), [c1, c2].sort((a, b) => a - b));
  assert.deepEqual(caseIds(await mine(B)), [c4]);
  assert.deepEqual(caseIds(await mine(admin)), [c1, c2, c4].sort((a, b) => a - b), '管理者看全部');
  const row1 = (await mine(A)).find(item => item.caseId === c1);
  assert.equal(row1.entryOn, '2026-01-01');
  assert.equal(row1.workStartOn, '2026-01-10');
  assert.equal(row1.status, 'active');
  assert.equal(row1.renewal.phase, 'no_permit');
  ok('名單：機構隔離、入境判斷、舊的已結案案件不重複、進度日期（jsonb）正確');

  // 2. 設定許可
  assert.equal((await savePermit(pool, A, { caseId: c1, permitEndOn: '2027-09-30', renewalStatus: 'pending' }, 'a@example.com')).status, 200);
  const afterPermit = (await mine(A)).find(item => item.caseId === c1);
  assert.equal(afterPermit.permitEndOn, '2027-09-30');
  assert.equal(afterPermit.updatedBy, 'a@example.com');
  assert.equal((await savePermit(pool, A, { caseId: c3, permitEndOn: '2027-09-30' })).body.code, 'not_arrived');
  assert.equal((await savePermit(pool, A, { caseId: c4, permitEndOn: '2027-09-30' })).status, 404, '別機構的案件');
  assert.equal((await savePermit(pool, admin, { caseId: c4, permitEndOn: '2027-09-30' })).status, 200, '管理者不限機構');
  assert.equal((await savePermit(pool, A, { caseId: c1, permitEndOn: '' })).status, 200);
  assert.equal((await mine(A)).find(item => item.caseId === c1).permitEndOn, null, '留空＝清除');
  ok('設定許可：寫入、清除、未入境 409、別機構 404、管理者不限');

  // 3. 登記結束 → 通報 → 改回在職
  const ended = await endPlacement(pool, A, { caseId: c2, status: 'absconded', endedOn: '2026-12-05', note: '主管回報' }, 'a@example.com');
  assert.equal(ended.status, 201);
  assert.equal((await endPlacement(pool, A, { caseId: c2, status: 'terminated', endedOn: '2026-12-05' })).body.code, 'already_ended');
  assert.equal((await savePermit(pool, A, { caseId: c2, permitEndOn: '2027-09-30' })).body.code, 'ended');
  const row2 = (await mine(A)).find(item => item.caseId === c2);
  assert.equal(row2.status, 'absconded');
  assert.equal(row2.endedOn, '2026-12-05');
  assert.deepEqual(row2.notice, { state: 'pending', dueOn: '2026-12-08', sentOn: null, daysLeft: 2 });
  assert.equal((await recordNotice(pool, A, { caseId: c2, noticeSentOn: '2026-12-04' })).body.code, 'notice_before_end');
  assert.equal((await recordNotice(pool, A, { caseId: c2, noticeSentOn: '2026-12-06' }, 'a@example.com')).status, 200);
  assert.equal((await mine(A)).find(item => item.caseId === c2).notice.state, 'sent');
  assert.equal((await recordNotice(pool, B, { caseId: c2 })).status, 404, '別機構不能登記通報');
  assert.equal((await reopenPlacement(pool, A, { caseId: c2, reason: '工人住院，並未失聯' }, 'a@example.com')).body.previous_status, 'absconded');
  const reopened = (await mine(A)).find(item => item.caseId === c2);
  assert.equal(reopened.status, 'active');
  assert.equal(reopened.endedOn, null);
  assert.equal(reopened.noticeSentOn, null);
  assert.equal((await reopenPlacement(pool, A, { caseId: c2, reason: 'x' })).body.code, 'not_ended');
  const completed = await endPlacement(pool, A, { caseId: c2, status: 'completed', endedOn: '2026-12-05' });
  assert.equal(completed.body.notice_required, false);
  assert.equal((await recordNotice(pool, A, { caseId: c2 })).body.code, 'notice_not_required');
  ok('結束→通報→改回在職→期滿返國：狀態、日期、機構權限都正確');

  // 4. 並發：兩個人同時登記同一個案件結束，只有一個成功
  const [r1, r2] = await Promise.all([
    endPlacement(pool, A, { caseId: c1, status: 'terminated', endedOn: '2026-12-05' }, 'first'),
    endPlacement(pool, A, { caseId: c1, status: 'transferred', endedOn: '2026-12-04' }, 'second'),
  ]);
  assert.deepEqual([r1.status, r2.status].sort(), [201, 409]);
  assert.equal([r1, r2].find(result => result.status === 409).body.code, 'already_ended');
  assert.equal((await one('SELECT count(*)::int AS n FROM hr_placements WHERE case_id=$1', [c1])).n, 1);
  ok('並發：同一案件同時登記結束，只有一筆成功、另一筆 409');

  // 5. 資料庫約束與連動
  const violates = error => error.code === '23514';
  await assert.rejects(() => pool.query("UPDATE hr_placements SET ended_on=NULL WHERE case_id=$1", [c1]), violates, '已結束一定要有結束日');
  await assert.rejects(() => pool.query("UPDATE hr_placements SET notice_sent_on='2026-12-05' WHERE case_id=$1", [c4]), violates, '在職不能有通報日');
  await assert.rejects(() => pool.query("INSERT INTO hr_placements(case_id,status,ended_on) VALUES($1,'bogus','2026-12-01')", [c3]), violates, '不存在的狀態');
  ok('約束：結束狀態一定要有結束日、不接受不存在的狀態');

  // 6. 案件結案後（它是工作者最新一筆案件）仍會列出；案件刪除時在台紀錄一併刪除
  await pool.query("UPDATE hr_cases SET status='closed' WHERE id=$1", [c1]);
  await pool.query('DELETE FROM hr_placements WHERE case_id=$1', [c1]);
  assert.ok((await mine(A)).some(item => item.caseId === c1), '結案但仍是最新案件：不會消失');
  await pool.query('DELETE FROM hr_cases WHERE id=$1', [c2]);
  assert.equal((await one('SELECT count(*)::int AS n FROM hr_placements WHERE case_id=$1', [c2])).n, 0);
  ok('結案後仍列出最新案件；刪除案件會連帶刪除在台紀錄');

  console.log(`${passed} groups passed, 0 failed; real PostgreSQL ${(await one('SHOW server_version')).server_version}`);
} finally {
  // 清掉自己建立的虛構資料。
  await pool.query('DELETE FROM hr_placements WHERE case_id=ANY($1::bigint[])', [ids.cases]).catch(() => {});
  await pool.query('DELETE FROM hr_cases WHERE id=ANY($1::bigint[])', [ids.cases]).catch(() => {});
  await pool.query('DELETE FROM hr_worker_progress_steps WHERE worker_id=ANY($1::bigint[])', [ids.workers]).catch(() => {});
  await pool.query('DELETE FROM hr_workers WHERE id=ANY($1::bigint[])', [ids.workers]).catch(() => {});
  await pool.query('DELETE FROM hr_employers WHERE id=ANY($1::bigint[])', [ids.employers]).catch(() => {});
  await pool.query('DELETE FROM hr_agencies WHERE id=ANY($1::bigint[])', [ids.agencies]).catch(() => {});
  await pool.end();
}
