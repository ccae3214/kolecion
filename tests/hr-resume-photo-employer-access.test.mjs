import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const photoRoute = readFileSync(new URL('../src/app/api/hr/workers/[id]/resume-photo/route.js', import.meta.url), 'utf8');
const hrRoute = readFileSync(new URL('../src/app/api/hr/route.js', import.meta.url), 'utf8');

test('雇主挑工人清單與相片權限用同一套「互相認證」條件', () => {
  // 清單：依已認證的菲律賓仲介、active 工人、尚未有案件列出。
  assert.match(hrRoute, /certifiedPhilippinesAgencyIds\(pool, employerAgencyId\)/);
  assert.match(hrRoute, /item\.status==='active'&&activePhilippinesAgencyIds\.has/);
  // 相片：同樣用認證名單，不再只靠需求單路線，否則挑得到卻看不到相片。
  assert.match(photoRoute, /certifiedPhilippinesAgencyIds\(pool,/);
  assert.match(photoRoute, /w\.agency_id=ANY\(\$6::bigint\[\]\)/);
  assert.match(photoRoute, /w\.status='active'/);
  assert.match(photoRoute, /NOT EXISTS\(SELECT 1 FROM hr_cases open_case/);
});

test('相片權限仍只開給雇主已認證仲介底下、尚無案件的 active 工人', () => {
  assert.match(photoRoute, /\$2::text='employer'/);
  assert.match(photoRoute, /certifiedAgencyIds = \[\]/);
  assert.match(photoRoute, /pa\.active AND pa\.agency_type='philippines'/);
});
