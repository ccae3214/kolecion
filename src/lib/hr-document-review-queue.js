// 文件連續審核工作台（第三輪第 8 項）的純函式：
// 預檢通過判斷、批次核准資格、預覽佇列的下一份定位、多檔上傳的檔名對應。
// 只做判斷，不碰權限：核准仍走既有 review API，由伺服器決定能不能審。

// OCR 預檢「通過」：跑完了（done）且等級 pass（沒發現問題）。
// warn／info／還在跑／失敗都不算通過，不能批次核准，要逐份看。
export function isPrecheckPassed(row) {
  if (!row) return false;
  const status = row.precheck_status ?? row.precheck?.status;
  const level = row.precheck_level ?? row.precheck?.level;
  return status === 'done' && level === 'pass';
}

// 可以勾選批次核准的文件：待審核、有最新一版、預檢通過。
export const canBatchApprove = row => Boolean(row)
  && row.applicable !== false
  && row.status === 'submitted'
  && Boolean(row.latest_submission_id)
  && isPrecheckPassed(row);

export const batchApproveCandidates = rows => (rows || []).filter(canBatchApprove);

// 可以勾選批次退回的文件：待審核、有最新一版（不要求預檢通過；核准仍限預檢通過）。
export const canBatchReview = row => Boolean(row)
  && row.applicable !== false
  && row.status === 'submitted'
  && Boolean(row.latest_submission_id);

// 預覽連續審核：queue 是開啟預覽時待審文件的 id 順序（快照），
// 審完一份後往後找下一份「還在待審」的；沒有就回傳 -1（關閉預覽）。
// rowsById：目前最新的文件列（Map 或一般物件），用來判斷誰已經審過了。
export function nextPendingIndex(queue, fromIndex, rowsById) {
  const get = id => (rowsById instanceof Map ? rowsById.get(Number(id)) : rowsById?.[id]);
  for (let index = fromIndex + 1; index < (queue || []).length; index += 1) {
    const row = get(queue[index]);
    if (row && row.status === 'submitted') return index;
  }
  return -1;
}

// 多檔上傳：依檔名猜對應的文件項目（猜不到回傳 null，由使用者在下拉選單指定）。
// 關鍵字對應 type_key；items 可帶 type_key 或只有 name（用名稱關鍵字比對）。
const FILENAME_HINTS = [
  ['passport_new', /passport|pasaporte|護照/i],
  ['arc', /(?<![A-Za-z])arc(?![A-Za-z])|居留證/i],
  ['national_id', /national[\s_-]?id|philsys|egov|身分證/i],
  ['psa_cenomar', /cenomar/i],
  ['psa_marriage', /marriage|結婚/i],
  ['psa_child_birth', /child.*birth|子女.*出生/i],
  ['psa_birth', /psa.*birth|birth.*certificate|出生證明/i],
  ['lcr_form_1a', /lcr|form[\s_-]?1[\s_-]?a/i],
  ['tesda_nc2', /tesda|nc[\s_-]?2|cav/i],
  ['nbi_clearance', /(?<![A-Za-z])nbi(?![A-Za-z])/i],
  ['e_registration', /e[\s_-]?registration|ereg/i],
  ['peos', /peos/i],
  ['photos', /photo|2x2|照片|大頭/i],
  ['voter_id', /voter/i],
  ['sss_contribution', /(?<![A-Za-z])sss(?![A-Za-z])/i],
  ['medical', /medical|體檢|健檢/i],
  ['dmw_info_sheet', /dmw|info[\s_-]?sheet/i],
  ['health_card', /health[\s_-]?card/i],
  ['boi_travel_record', /(?<![A-Za-z])boi(?![A-Za-z])|travel[\s_-]?record/i],
  ['tin_id', /(?<![A-Za-z])tin(?![A-Za-z])/i],
  ['wage_affidavit', /affidavit|切結/i],
  ['contract', /contract|合約|契約/i],
  ['visa', /visa|簽證/i],
  ['oec', /(?<![A-Za-z])oec(?![A-Za-z])/i],
];
const NAME_HINTS = {
  passport_new: '護照', arc: 'ARC', national_id: '國民身分證', psa_birth: 'PSA出生', psa_marriage: '結婚',
  psa_child_birth: '子女', psa_cenomar: 'CENOMAR', tesda_nc2: 'TESDA', nbi_clearance: 'NBI',
  e_registration: 'E-registration', peos: 'PEOS', photos: '照片', voter_id: 'Voter', sss_contribution: 'SSS',
  medical: '體檢', lcr_form_1a: 'LCR', dmw_info_sheet: 'DMW', health_card: 'Health Card',
  boi_travel_record: 'BOI', tin_id: 'TIN', wage_affidavit: '切結書', contract: '合約', visa: '簽證', oec: 'OEC',
};

export function matchFileToRequirement(fileName, items = []) {
  const name = String(fileName || '');
  if (!name || !items.length) return null;
  for (const [typeKey, pattern] of FILENAME_HINTS) {
    if (!pattern.test(name)) continue;
    const hit = items.find(item => item.type_key === typeKey)
      || items.find(item => String(item.name || '').includes(NAME_HINTS[typeKey]));
    if (hit) return hit;
  }
  return null;
}
