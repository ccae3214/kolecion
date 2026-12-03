import assert from 'node:assert/strict';
import test from 'node:test';
import * as m from '../src/lib/hr-agency-profile.js';

const manager = { role: 'agency', agency_id: 7, is_agency_admin: true };
const staff = { role: 'agency', agency_id: 7, is_agency_admin: false };
const admin = { role: 'admin' };

test('normalize: name is required and fields are trimmed and capped', () => {
  assert.equal(m.normalizeAgencyProfileInput({ name: '   ' }).error, 'name_required');
  const { value } = m.normalizeAgencyProfileInput({ name: '  甲仲介 ', country: '', contactPerson: ' 王小明 ', phone: '02-2345-6789 #12', email: 'a@b.co', address: 'x'.repeat(500), licenseNumber: ' L-1 ', businessId: ' 12345678 ' }, 'taiwan');
  assert.equal(value.name, '甲仲介');
  assert.equal(value.country, '台灣');
  assert.equal(value.contact_person, '王小明');
  assert.equal(value.address.length, 300);
  assert.equal(value.license_number, 'L-1');
  assert.equal(value.business_id, '12345678');
});

test('normalize: 統編可留空；台灣要 8 碼數字，菲律賓只擋怪符號', () => {
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A' }, 'taiwan').value.business_id, '');
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', businessId: '1234' }, 'taiwan').error, 'business_id_invalid');
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', businessId: '1234abcd' }, 'taiwan').error, 'business_id_invalid');
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', businessId: 'SEC-2024-001' }, 'philippines').value.business_id, 'SEC-2024-001');
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', businessId: 'a;b' }, 'philippines').error, 'business_id_invalid');
});

test('normalize: default country follows agency type and can be overridden', () => {
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A' }, 'philippines').value.country, '菲律賓');
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', country: 'Philippines' }, 'philippines').value.country, 'Philippines');
});

test('normalize: rejects bad phone and email, accepts blanks', () => {
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', phone: 'abc' }).error, 'phone_invalid');
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', email: 'not-an-email' }).error, 'email_invalid');
  assert.ok(m.normalizeAgencyProfileInput({ name: 'A', phone: '', email: '' }).value);
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', phone: '+63 (2) 8123-4567' }).error, undefined);
});

test('normalize: non-string values do not throw', () => {
  const { value } = m.normalizeAgencyProfileInput({ name: 'A', phone: 123, email: null, address: {} });
  assert.equal(value.phone, ''); assert.equal(value.email, ''); assert.equal(value.address, '');
});

test('expiry: blank means none, invalid dates are rejected', () => {
  assert.equal(m.normalizeExpiry(''), null);
  assert.equal(m.normalizeExpiry(null), null);
  assert.equal(m.normalizeExpiry('2027-02-28'), '2027-02-28');
  assert.equal(m.normalizeExpiry('2027-02-30'), undefined);
  assert.equal(m.normalizeExpiry('27/02/28'), undefined);
});

test('expiry: past dates are expired, today and blank are not', () => {
  const today = new Date('2026-11-14T08:00:00Z');
  assert.equal(m.isCertificateExpired('2026-11-13', today), true);
  assert.equal(m.isCertificateExpired('2026-11-14', today), false);
  assert.equal(m.isCertificateExpired(null, today), false);
});

test('permissions: manager edits own agency only, staff view only, admin everything', () => {
  assert.equal(m.canManageAgencyProfile(manager, 7), true);
  assert.equal(m.canManageAgencyProfile(manager, '7'), true);
  assert.equal(m.canManageAgencyProfile(manager, 8), false);
  assert.equal(m.canViewAgencyProfile(manager, 8), false);
  assert.equal(m.canManageAgencyProfile(staff, 7), false);
  assert.equal(m.canViewAgencyProfile(staff, 7), true);
  assert.equal(m.canManageAgencyProfile(admin, 99), true);
  for (const other of [{ role: 'employer', employer_id: 1 }, { role: 'worker' }, null, undefined]) {
    assert.equal(m.canViewAgencyProfile(other, 7), false);
    assert.equal(m.canManageAgencyProfile(other, 7), false);
  }
});

test('resolveAgencyId: agencies are pinned to their own agency, admins choose', () => {
  assert.equal(m.resolveAgencyId(manager, 8), 7);
  assert.equal(m.resolveAgencyId(manager, undefined), 7);
  assert.equal(m.resolveAgencyId(admin, '12'), 12);
  assert.equal(m.resolveAgencyId(admin, 'x'), null);
  assert.equal(m.resolveAgencyId({ role: 'agency' }, 3), null);
});

function fakePool({ updateRows = [{ id: 7 }], failOn = null } = {}) {
  const log = [];
  const client = {
    async query(sql, params) {
      const head = sql.trim().split(/\s+/)[0];
      log.push([head, params]);
      if (failOn && sql.includes(failOn.sql)) throw Object.assign(new Error('x'), { code: failOn.code });
      if (sql.startsWith('UPDATE hr_agencies')) return { rows: updateRows };
      return { rows: [] };
    },
    release() { log.push(['RELEASE']); },
  };
  return { log, async connect() { return client; } };
}
const value = { name: '甲', country: '台灣', contact_person: '', phone: '', email: '', address: '', license_number: '' };

test('save: updates agency and upserts profile inside one committed transaction', async () => {
  const pool = fakePool();
  assert.deepEqual(await m.saveAgencyProfile(pool, 7, value, 'me'), { ok: true });
  assert.deepEqual(pool.log.map(entry => entry[0]), ['BEGIN', 'UPDATE', 'INSERT', 'COMMIT', 'RELEASE']);
});

test('save: unknown agency rolls back', async () => {
  const pool = fakePool({ updateRows: [] });
  assert.deepEqual(await m.saveAgencyProfile(pool, 99, value), { error: 'not_found' });
  assert.deepEqual(pool.log.map(entry => entry[0]), ['BEGIN', 'UPDATE', 'ROLLBACK', 'RELEASE']);
});

test('save: duplicate agency name becomes name_taken and rolls back', async () => {
  const pool = fakePool({ failOn: { sql: 'UPDATE hr_agencies', code: '23505' } });
  assert.deepEqual(await m.saveAgencyProfile(pool, 7, value), { error: 'name_taken' });
  assert.ok(pool.log.some(entry => entry[0] === 'ROLLBACK'));
  assert.equal(pool.log.at(-1)[0], 'RELEASE');
});

test('save: unexpected database errors are rethrown after rollback and release', async () => {
  const pool = fakePool({ failOn: { sql: 'INSERT INTO hr_agency_profiles', code: '08006' } });
  await assert.rejects(() => m.saveAgencyProfile(pool, 7, value));
  assert.ok(pool.log.some(entry => entry[0] === 'ROLLBACK'));
  assert.equal(pool.log.at(-1)[0], 'RELEASE');
});

test('readAgencyProfile：找不到機構回傳 null；沒有聯絡資料時給空白預設值', async () => {
  const fakeDb = rowsBySql => ({ query: async sql => ({ rows: rowsBySql.find(([pattern]) => pattern.test(sql))?.[1] ?? [] }) });
  assert.equal(await m.readAgencyProfile(fakeDb([]), 1), null);
  const agency = { id: 1, name: 'A', agency_type: 'taiwan', country: 'TW' };
  const empty = await m.readAgencyProfile(fakeDb([[/FROM hr_agencies /, [agency]]]), 1);
  assert.deepEqual(empty.agency, agency);
  assert.equal(empty.profile.contact_person, '');
  assert.equal(empty.profile.updated_at, null);
  assert.deepEqual(empty.certificates, []);
  const profile = { contact_person: 'Lee', phone: '1', email: '', address: '', license_number: '', updated_by: '', updated_at: null };
  const full = await m.readAgencyProfile(fakeDb([[/FROM hr_agencies /, [agency]], [/FROM hr_agency_profiles/, [profile]], [/FROM hr_agency_certificates/, [{ id: 9 }]]]), 1);
  assert.deepEqual(full, { agency, profile, certificates: [{ id: 9 }] });
});

test('normalize: 法定資格欄位（日期、金額、評鑑、專業人員）', () => {
  const ok = m.normalizeAgencyProfileInput({
    name: 'A', licenseIssuedOn: '2026-01-05', licenseExpiresOn: '2028-01-04', paidInCapital: '5,000,000', guaranteeAmount: 3000000, staffCount: ' 8 ',
    evaluationGrade: 'a', responsiblePerson: ' 王大明 ', managerName: '李經理', branches: '高雄分公司', recognitionNumber: ' R-9 ', notarizedOn: '2026-11-01',
    professionals: [{ name: ' 陳小華 ', certificateNo: ' P-001 ' }, { name: '', certificateNo: '' }],
  }, 'taiwan').value;
  assert.equal(ok.license_expires_on, '2028-01-04');
  assert.equal(ok.paid_in_capital, 5000000);
  assert.equal(ok.guarantee_amount, 3000000);
  assert.equal(ok.staff_count, 8);
  assert.equal(ok.evaluation_grade, 'A');
  assert.equal(ok.responsible_person, '王大明');
  assert.equal(ok.recognition_number, 'R-9');
  assert.deepEqual(ok.professionals, [{ name: '陳小華', certificateNo: 'P-001' }]);
  const blank = m.normalizeAgencyProfileInput({ name: 'A' }).value;
  assert.equal(blank.license_expires_on, null);
  assert.equal(blank.paid_in_capital, null);
  assert.equal(blank.evaluation_grade, '');
  assert.deepEqual(blank.professionals, []);
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', licenseExpiresOn: '2026-02-30' }).error, 'bad_date');
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', paidInCapital: '-5' }).error, 'amount_invalid');
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', staffCount: '1.5' }).error, 'amount_invalid');
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', evaluationGrade: 'D' }).error, 'grade_invalid');
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', professionals: [{ name: '', certificateNo: 'P-1' }] }).error, 'professionals_invalid');
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', professionals: 'x' }).error, 'professionals_invalid');
  assert.equal(m.normalizeAgencyProfileInput({ name: 'A', professionals: Array.from({ length: 31 }, () => ({ name: 'x' })) }).error, 'professionals_invalid');
});

test('第 6 條專業人員最低人數與第 25 條許可證效期提醒', () => {
  assert.deepEqual([0, 5, 6, 10, 11, 40].map(m.minProfessionalsRequired), [1, 1, 2, 2, 3, 3]);
  assert.equal(m.minProfessionalsRequired(''), null);
  assert.equal(m.minProfessionalsRequired(-1), null);
  const today = new Date('2026-12-03T10:00:00Z');
  assert.equal(m.legalExpiryState('2026-12-02', today), 'expired');
  assert.equal(m.legalExpiryState('2026-12-03', today), 'soon');
  assert.equal(m.legalExpiryState('2027-01-02', today), 'soon');
  assert.equal(m.legalExpiryState('2027-01-03', today), null);
  assert.equal(m.legalExpiryState('', today), null);
  assert.equal(m.legalExpiryState(null, today), null);
});

test('save: 法定資格欄位一併寫入，沒帶的欄位用空白預設值', async () => {
  const pool = fakePool();
  const full = { ...value, license_expires_on: '2028-01-04', paid_in_capital: 5000000, professionals: [{ name: '陳', certificateNo: 'P' }], evaluation_grade: 'A' };
  assert.deepEqual(await m.saveAgencyProfile(pool, 7, full, 'me'), { ok: true });
  const insert = pool.log.find(entry => entry[0] === 'INSERT');
  assert.ok(insert[1].includes('2028-01-04') && insert[1].includes(5000000) && insert[1].includes('A'));
  assert.ok(insert[1].includes(JSON.stringify([{ name: '陳', certificateNo: 'P' }])));
  const bare = fakePool();
  await m.saveAgencyProfile(bare, 7, value, 'me');
  const params = bare.log.find(entry => entry[0] === 'INSERT')[1];
  assert.equal(params.length, 8 + 13);
  assert.ok(params.includes('[]'));
});
