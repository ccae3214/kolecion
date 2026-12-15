import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { workerResumeFileName } from '../src/lib/hr-resume-filename.js';

const worker = (name, referenceNo, id = 7) => ({ id, name, resume_profile: referenceNo === undefined ? {} : { referenceNo } });

test('檔名＝履歷編號 + 兩個連字號 + 姓-名-中間名', () => {
  assert.equal(workerResumeFileName(worker('Surname / Firstname / Midname', 'CTF-26001')), 'CTF-26001--Surname-Firstname-Midname.pdf');
});

test('沒有中間名、或舊格式「名 姓」的姓名也能組出檔名', () => {
  assert.equal(workerResumeFileName(worker('Santos / Maria', 'CTF-26002')), 'CTF-26002--Santos-Maria.pdf');
  assert.equal(workerResumeFileName(worker('Maria Santos', 'CTF-26002')), 'CTF-26002--Santos-Maria.pdf');
  assert.equal(workerResumeFileName(worker('Maria Luz Santos', 'CTF-26003')), 'CTF-26003--Santos-Maria-Luz.pdf');
});

test('中文姓名保留、不合法字元會被拿掉', () => {
  assert.equal(workerResumeFileName(worker('王小明', 'CTF-26004')), 'CTF-26004--王小明.pdf');
  assert.equal(workerResumeFileName(worker("De la Cruz / Ma. Luz / O'Neil", 'CTM-26005')), 'CTM-26005--De-la-Cruz-Ma.-Luz-ONeil.pdf');
  assert.equal(workerResumeFileName(worker('A/B / C#D', 'X:1')), 'X1--A-B-CD.pdf');
});

test('缺編號或缺姓名時退而求其次，兩者都沒有就用原本的檔名', () => {
  assert.equal(workerResumeFileName(worker('Santos / Maria')), 'Santos-Maria.pdf');
  assert.equal(workerResumeFileName(worker('', 'CTF-26001')), 'CTF-26001.pdf');
  assert.equal(workerResumeFileName(worker('', undefined, 9), 'worker-resume'), 'worker-resume-9.pdf');
  assert.equal(workerResumeFileName({}, 'worker-resume'), 'worker-resume-profile.pdf');
});

test('履歷 PDF 下載用這個檔名', () => {
  const client = readFileSync(new URL('../src/lib/hr-resume-pdf-client.js', import.meta.url), 'utf8');
  assert.match(client, /link\.download=workerResumeFileName\(worker,/);
});
