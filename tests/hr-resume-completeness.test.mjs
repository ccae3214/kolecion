import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { workerMissingFields } from '../src/lib/hr-resume-completeness.js';

const complete = {
  nationality: 'Philippines', phone: '0915', job_preference: '家庭看護',
  resume_profile: { birthDate: '1990-01-01', gender: 'F', birthplace: 'Manila', address: 'QC', height: '160', weight: '50', maritalStatus: 'single', educationLevels: ['college'], languageOptions: ['en'], workedAbroad: 'no' },
};

test('履歷完整的工作者沒有待補欄位', () => {
  assert.deepEqual(workerMissingFields(complete), []);
});

test('缺哪些欄位就列出哪些（含舊格式的學歷與語言）', () => {
  assert.deepEqual(workerMissingFields({}).slice(0, 3), ['國籍', '聯絡電話', '工作意向']);
  assert.equal(workerMissingFields({}).length, 13);
  const partial = { ...complete, phone: ' ', resume_profile: { ...complete.resume_profile, height: '', weight: null } };
  assert.deepEqual(workerMissingFields(partial), ['聯絡電話', '身高', '體重']);
  const legacy = { ...complete, resume_profile: { ...complete.resume_profile, educationLevels: undefined, education: 'college', languageOptions: undefined, languages: '{"en":"good"}' } };
  assert.deepEqual(workerMissingFields(legacy), []);
  assert.ok(workerMissingFields({ ...complete, resume_profile: { ...complete.resume_profile, languageOptions: undefined, languages: '{}' } }).includes('語言能力'));
});

test('管理者工作者清單有「履歷未完整」篩選，且與鈴鐺共用同一份規則', () => {
  const management = readFileSync(new URL('../src/components/HrManagement.jsx', import.meta.url), 'utf8');
  assert.match(management, /workerMissingFields/);
  assert.match(management, /Incomplete resume/);
  const reminders = readFileSync(new URL('../src/components/HrReminders.jsx', import.meta.url), 'utf8');
  assert.match(reminders, /workerMissingFields/);
  assert.ok(!/const WORKER_RESUME_FIELDS/.test(reminders));
});
