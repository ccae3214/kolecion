import test from 'node:test';
import assert from 'node:assert/strict';
import { parseResumePdf } from '../src/lib/hr-resume-import.js';

// 履歷欄位辨識的回歸測試；文字都是虛構的，版面仿照雙語（英文＋繁中）履歷與其 OCR 結果。
process.env.TZ = 'Asia/Taipei';

async function importText(text, textSource) {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true, pages: 3, text, textSource, photoDataUrl: '' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  try { return await parseResumePdf(new File([new Uint8Array(100)], 'resume.pdf', { type: 'application/pdf' })); }
  finally { globalThis.fetch = original; }
}

const TEXT_LAYER = [
  'Name 姓名 : Maria Santos',
  'Nationality 國籍 : FILIPINO',
  'CONTACT NO. 联系电话 : 0917 123 4567',
  'Address 住址 : Block 1 Lot 2, Cavite',
  'Date of Birth 出生日期 : April 1, 1987',
  'Place of Birth 出生地點 : Cebu',
  'Skin Complexion 膚色 : Light Brown',
  'Hobby 嗜好 : Gardening',
  'LANGUAGE 語言 (State if Good, Fair, or Poor)',
  'English 英語 Tagalog 菲語 Cantonese 廣東話 Mandarin 國語 Others 其他',
  'SPEAKING 講 FAIR GOOD POOR POOR',
  'WRITING 寫 FAIR GOOD POOR POOR',
  'COOKING SKILLS 烹飪 : □ Chinese Food 中菜 □ English Food 西菜 ✓ Filipino Food 菲菜',
  'PERSONAL EXPERIENCE 個人經驗',
  'What experience do you have I taking care of newborn baby? (Give details) 照顧嬰兒經驗',
  'Age 年齡 : Newborn to 12 months: feeding, bathing',
  'What experience do you have in taking care of children? (Give details) 照顧兒童經驗',
  'Age 年齡 : 1 to 12 yr old: cook their food',
  'What experience do you have in taking care of aged person? (Give details)',
  'Age 年齡 : 70: Assisting them',
  'What experience do you have in taking care of disabled person? (Give details) 照顧傷殘人仕經驗',
  'Age 年齡 na',
  'PERSONAL INFORMATION 個人資料',
  'Do you suffer from serious illness before? 你以往曾否患有嚴重疾病',
].join('\n');

test('文字層：出生日期不因台灣時區少一天，膚色 Light Brown 判為棕', async () => {
  const { parsed } = await importText(TEXT_LAYER, 'text-layer');
  assert.equal(parsed.birthDate, '1987-04-01');
  assert.equal(parsed.skinComplexion, '棕');
});
test('文字層：值開頭的中文標籤被拿掉，電話只留號碼', async () => {
  const { topLevel, parsed } = await importText(TEXT_LAYER, 'text-layer');
  assert.equal(parsed.address, 'Block 1 Lot 2, Cavite');
  assert.equal(parsed.birthplace, 'Cebu');
  assert.equal(parsed.hobby, 'Gardening');
  assert.equal(topLevel.phone, '0917 123 4567');
  assert.equal(topLevel.name, 'Maria Santos');
});
test('文字層：題目文字不會被當成是非題答案', async () => {
  const { parsed } = await importText(TEXT_LAYER, 'text-layer');
  assert.equal(parsed.seriousIllness, undefined);
});
test('文字層：語言程度讀 SPEAKING 那一列', async () => {
  const { parsed } = await importText(TEXT_LAYER, 'text-layer');
  assert.deepEqual(JSON.parse(parsed.languages), { English: 'basic', Tagalog: 'medium', Cantonese: 'basic', Mandarin: 'basic' });
});
test('文字層：烹飪與四項照顧經驗；「na」視為沒有', async () => {
  const { parsed } = await importText(TEXT_LAYER, 'text-layer');
  assert.equal(parsed.cookingSkills, '菲律賓');
  assert.equal(parsed.experienceNewborn, 'Newborn to 12 months: feeding, bathing');
  assert.equal(parsed.experienceChildren, '1 to 12 yr old: cook their food');
  assert.equal(parsed.experienceElderly, '70: Assisting them');
  assert.equal(parsed.experienceDisabled, undefined);
});

const OCR_TEXT = [
  'Name 姓名 : Maria Santos',
  'Nationality |i\\/jj: FILIPINO',
  'CONTACT NO. HA HHi8: 0995 726 1636',
  'Date of Birth 出生日期',
  'COOKING SKILLS 烹飪 : Chinese Food 中 菜 English Food 西 菜 VY Filipino Food 菲 菜',
  'HOME ELECTRICAL APPLIANCE OPERATION 家 電 操 作',
  '¥ Washing Machine 洗衣 機 Y Oven SS 2 ¥ Vacuum Cleaner 吸塵 器',
  '¥ Microwave Oven fii Y Dish Washer 洗 碗 機 Others 其 他',
  'BABY SITTING AND CHILDREN CARE 嬰兒 及 兒童 護理',
  'Y Bathing 洗澡 / Changing Diapers 更 換 尿 布 Y Sterilize Utensils 消毒',
  '/ Feeding && ¥Y Taking Temperature 量度 體溫 Others 其 他',
  'PERSONAL EXPERIENCE 個 人 經 驗',
].join('\n');

test('OCR：標籤亂碼不會留在國籍與電話，無法辨識的出生日期不填', async () => {
  const { topLevel, parsed } = await importText(OCR_TEXT, 'ocr');
  assert.equal(topLevel.nationality, 'FILIPINO');
  assert.equal(topLevel.phone, '0995 726 1636');
  assert.equal(parsed.birthDate, undefined);
});
test('OCR：打勾被讀成 Y、V、¥、/ 時仍能辨識烹飪、家電與育兒技能', async () => {
  const { parsed } = await importText(OCR_TEXT, 'ocr');
  assert.equal(parsed.cookingSkills, '菲律賓');
  assert.deepEqual(parsed.applianceOptions, ['Washing Machine', 'Oven', 'Vacuum Cleaner', 'Microwave Oven', 'Dish Washer']);
  assert.equal(parsed.childcareSkills, 'Bathing、Changing diapers、Sterilizing utensils、Feeding、Taking temperature');
});
test('文字層：放寬的 OCR 打勾規則不套用，未打勾的項目不會被選到', async () => {
  const text = ['COOKING SKILLS 烹飪 :', 'Y Chinese Food 中菜 / English Food 西菜 ✓ Filipino Food 菲菜', 'HOME ELECTRICAL APPLIANCE OPERATION 家電操作'].join('\n');
  const { parsed } = await importText(text, 'text-layer');
  assert.equal(parsed.cookingSkills, '菲律賓');
});

test('OCR：中文標籤字間有空格時仍能辨識（兄弟姊妹人數、子女年齡），Skin Complex 也認得', async () => {
  const text = [
    'Skin Complex =: Light Brown Hobby 嗜好 : Gardening',
    'No. of Children 子女 人 數 : 6',
    'Age of Children 子女 年 齡 : 21, 18, 17, 14, 13, 5',
    'No. of Brother 兄弟 人 數 : 2',
    'No. of Sisters 姊妹 人 數 : 1',
  ].join('\n');
  const { parsed } = await importText(text, 'ocr');
  assert.equal(parsed.skinComplexion, '棕');
  assert.equal(parsed.hobby, 'Gardening');
  assert.equal(parsed.numberOfChildren, '6');
  assert.equal(parsed.childrenAges, '21, 18, 17, 14, 13, 5');
  assert.equal(parsed.brotherCount, '2');
  assert.equal(parsed.sisterCount, '1');
});
