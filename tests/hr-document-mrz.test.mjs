import test from 'node:test';
import assert from 'node:assert/strict';
import { findMrz, mrzCheckDigit, normalizeMrzLine } from '../src/lib/hr-document-mrz.js';

// ICAO 9303 第 4 部分的標準範例護照
const SPEC_LINE1 = 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<';
const SPEC_LINE2 = 'L898902C36UTO7408122F1204159ZE184226B<<<<<10';

test('檢查碼：ICAO 範例的號碼、生日、到期日都對得上', () => {
  assert.equal(mrzCheckDigit('L898902C3'), 6);
  assert.equal(mrzCheckDigit('740812'), 2);
  assert.equal(mrzCheckDigit('120415'), 9);
  assert.equal(mrzCheckDigit('AB?'), -1);
});

test('標準 MRZ：讀出姓名、號碼、國籍、生日、性別、到期日，三個檢查碼都通過', () => {
  const mrz = findMrz(`REPUBLIC OF UTOPIA\nPASSPORT\n${SPEC_LINE1}\n${SPEC_LINE2}\n`);
  assert.equal(mrz.valid, true);
  assert.equal(mrz.documentNumber, 'L898902C3');
  assert.equal(mrz.nationality, 'UTO');
  assert.equal(mrz.issuingState, 'UTO');
  assert.equal(mrz.surname, 'ERIKSSON');
  assert.equal(mrz.givenNames, 'ANNA MARIA');
  assert.equal(mrz.birthDate, '1974-08-12');
  assert.equal(mrz.sex, 'F');
  assert.equal(mrz.expiryDate, '2012-04-15');
});

test('OCR 誤讀：< 讀成 K 或 «、0 讀成 O、中間有空白，仍能修正並通過檢查碼', () => {
  const line1 = 'P<UTOERIKSSON««ANNA<MARIAKKKKKKKKKKKKKKKKKKK';
  const line2 = 'L898902C3 6UTO74O8122F12O4159ZE184226BKKKKK1O';
  const mrz = findMrz(`${line1}\n${line2}`);
  assert.equal(mrz.valid, true);
  assert.equal(mrz.birthDate, '1974-08-12');
  assert.equal(mrz.expiryDate, '2012-04-15');
  assert.equal(mrz.surname, 'ERIKSSON');
  assert.equal(mrz.givenNames, 'ANNA MARIA');
});

test('檢查碼對不上的欄位不會亂猜：生日被讀錯就回傳 null，整體 valid=false', () => {
  const broken = SPEC_LINE2.replace('740812', '740813');
  const mrz = findMrz(`${SPEC_LINE1}\n${broken}`);
  assert.equal(mrz.valid, false);
  assert.equal(mrz.birthDate, null);
  assert.equal(mrz.birthDateValid, false);
  assert.equal(mrz.expiryDate, '2012-04-15');
  assert.equal(mrz.documentNumber, 'L898902C3');
});

test('菲律賓護照號碼（字母+7 位數+字母）與尾端被截掉的填充字元', () => {
  // 號碼 P1234567A 的檢查碼
  const doc = 'P1234567A';
  const check = mrzCheckDigit(doc);
  const birth = '900305'; const expiry = '310304';
  const line2 = `${doc}${check}PHL${birth}${mrzCheckDigit(birth)}F${expiry}${mrzCheckDigit(expiry)}`; // 後面整段沒讀到
  const mrz = findMrz(`P<PHLDELA<CRUZ<<MARIA<CLARA<<<<<<<<<<<<<<<\n${line2}`);
  assert.equal(mrz.valid, true);
  assert.equal(mrz.documentNumber, 'P1234567A');
  assert.equal(mrz.nationality, 'PHL');
  assert.equal(mrz.surname, 'DELA CRUZ');
  assert.equal(mrz.givenNames, 'MARIA CLARA');
  assert.equal(mrz.birthDate, '1990-03-05');
  assert.equal(mrz.expiryDate, '2031-03-04');
});

test('沒有 MRZ 的文字回傳 null', () => {
  assert.equal(findMrz('NBI CLEARANCE\nNATIONAL BUREAU OF INVESTIGATION\nVALID UNTIL 2027'), null);
  assert.equal(findMrz(''), null);
});

test('normalizeMrzLine：大寫、去空白、角括號統一', () => {
  assert.equal(normalizeMrzLine(' p<utoeriksson « anna '), 'P<UTOERIKSSON<ANNA');
});

test('簽證 MRZ：kind V 只認 V 開頭的第 1 行，掃描裡同時有護照 MRZ 時不會讀成護照的', () => {
  const expiry = '270305';
  const visaLine2 = `P1234567A${mrzCheckDigit('P1234567A')}PHL900305${mrzCheckDigit('900305')}F${expiry}${mrzCheckDigit(expiry)}`.padEnd(44, '<');
  const passportLine2 = `P1234567A${mrzCheckDigit('P1234567A')}PHL900305${mrzCheckDigit('900305')}F310304${mrzCheckDigit('310304')}`.padEnd(44, '<');
  const text = `${'P<PHLDELA<CRUZ<<MARIA'.padEnd(44, '<')}\n${passportLine2}\nVISA\n${'V<TWNDELA<CRUZ<<MARIA'.padEnd(44, '<')}\n${visaLine2}`;
  const visa = findMrz(text, { kind: 'V' });
  assert.equal(visa.valid, true);
  assert.equal(visa.expiryDate, '2027-03-05');
  assert.equal(visa.surname, 'DELA CRUZ');
  assert.equal(findMrz(`${'P<PHLDELA<CRUZ<<MARIA'.padEnd(44, '<')}\n${passportLine2}`, { kind: 'V' }), null, '只有護照 MRZ 時，簽證找不到');
});
