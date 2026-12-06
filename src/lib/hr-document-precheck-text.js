// OCR 預檢提示的顯示文字（中文／英文／菲律賓語）。純函式，前後端都可用。
import { pickLang } from './language.js';
import { WORKER_DOCUMENT_KEYS } from './hr-requirements.js';

// 文件代碼 → 顯示名稱（沿用文件清單的名稱；名稱本身多半已含英文）
const TYPE_NAMES = Object.fromEntries(Object.entries(WORKER_DOCUMENT_KEYS).map(([name, key]) => [key, name]));
const typeName = key => TYPE_NAMES[key] || key || '';

// audience：'reviewer'｜'worker'（同一個代碼對工人用「請重拍」的說法）
export function precheckFindingText(finding, lang, audience = 'reviewer') {
  const d = finding?.data || {};
  const worker = audience === 'worker';
  switch (finding?.code) {
    case 'type_match': return pickLang(lang, '文件種類相符', 'Document type looks right', 'Mukhang tama ang uri ng dokumento');
    case 'type_mismatch': return worker
      ? pickLang(lang, `這份看起來像「${typeName(d.detected)}」，請確認是否上傳到正確的項目`, `This looks like "${typeName(d.detected)}" — please check you uploaded it to the right item`, `Mukhang "${typeName(d.detected)}" ito — pakitingnan kung tama ang pinag-uploadan`)
      : pickLang(lang, `看起來像「${typeName(d.detected)}」，可能放錯項目`, `Looks like "${typeName(d.detected)}" — may be in the wrong item`, `Mukhang "${typeName(d.detected)}" — baka mali ang item`);
    case 'type_unconfirmed': return pickLang(lang, '讀不到這類文件的表頭，請人工確認種類', "Couldn't find this document's usual heading — check the type manually", 'Hindi makita ang karaniwang heading — pakisuri ang uri');
    case 'unreadable': return worker
      ? pickLang(lang, '系統讀不出文件上的字。若照片模糊、反光或太小，建議重新拍攝後上傳', "The system couldn't read the text. If the photo is blurry, has glare or is too small, please retake and upload again", 'Hindi mabasa ng system ang teksto. Kung malabo, may silaw o maliit ang litrato, kumuha ulit at i-upload')
      : pickLang(lang, '系統讀不出文字（可能模糊、反光或太小），請人工確認', "The system couldn't read the text (blurry, glare or too small) — check manually", 'Hindi mabasa ang teksto (malabo, may silaw o maliit) — pakisuri');
    case 'ocr_failed': return pickLang(lang, '預檢暫時無法執行，請人工審核', 'Pre-check could not run — review manually', 'Hindi natuloy ang pre-check — manual na suriin');
    case 'mrz_not_found': return pickLang(lang, '讀不到護照底部的機器可讀碼（MRZ），到期日請人工確認', "Couldn't read the passport's machine-readable lines (MRZ) — check the expiry manually", 'Hindi mabasa ang MRZ ng pasaporte — manual na tingnan ang expiry');
    case 'mrz_unverified': return pickLang(lang, 'MRZ 檢查碼對不上，讀出的日期不可靠，請人工確認', "The MRZ check digits don't match, so the dates can't be trusted — check manually", 'Hindi tugma ang check digit ng MRZ — manual na suriin ang petsa');
    case 'passport_valid': return pickLang(lang, `護照效期至 ${d.expiryDate}`, `Passport valid until ${d.expiryDate}`, `May bisa ang pasaporte hanggang ${d.expiryDate}`);
    case 'passport_expiring': return worker
      ? pickLang(lang, `護照 ${d.expiryDate} 到期（不滿 ${d.months} 個月），可能需要先換發`, `Your passport expires ${d.expiryDate} (less than ${d.months} months) — you may need to renew it first`, `Mag-e-expire ang pasaporte sa ${d.expiryDate} (kulang sa ${d.months} buwan) — baka kailangang i-renew muna`)
      : pickLang(lang, `護照 ${d.expiryDate} 到期，剩不到 ${d.months} 個月`, `Passport expires ${d.expiryDate} — less than ${d.months} months left`, `Mag-e-expire ang pasaporte sa ${d.expiryDate} — kulang sa ${d.months} buwan`);
    case 'passport_expired': return pickLang(lang, `護照已於 ${d.expiryDate} 過期`, `Passport expired on ${d.expiryDate}`, `Expired na ang pasaporte noong ${d.expiryDate}`);
    case 'birth_date_match': return pickLang(lang, '護照生日與履歷相符', 'Date of birth matches the profile', 'Tugma ang petsa ng kapanganakan sa profile');
    case 'birth_date_mismatch': return pickLang(lang, `護照生日 ${d.documentDate} 與履歷的 ${d.profileDate} 不符`, `Passport date of birth ${d.documentDate} differs from the profile (${d.profileDate})`, `Iba ang petsa ng kapanganakan sa pasaporte (${d.documentDate}) at sa profile (${d.profileDate})`);
    case 'nbi_valid': return pickLang(lang, `NBI 有效至 ${d.validUntil}`, `NBI valid until ${d.validUntil}`, `May bisa ang NBI hanggang ${d.validUntil}`);
    case 'nbi_expiring': return worker
      ? pickLang(lang, `NBI ${d.validUntil} 到期（剩 ${d.days} 天），可能需要重新申請`, `Your NBI expires ${d.validUntil} (${d.days} days left) — you may need a new one`, `Mag-e-expire ang NBI sa ${d.validUntil} (${d.days} araw na lang) — baka kailangan ng bago`)
      : pickLang(lang, `NBI ${d.validUntil} 到期，只剩 ${d.days} 天`, `NBI expires ${d.validUntil} — only ${d.days} days left`, `Mag-e-expire ang NBI sa ${d.validUntil} — ${d.days} araw na lang`);
    case 'nbi_expired': return pickLang(lang, `NBI 已於 ${d.validUntil} 過期`, `NBI expired on ${d.validUntil}`, `Expired na ang NBI noong ${d.validUntil}`);
    case 'nbi_date_not_found': return pickLang(lang, '讀不到 NBI 的「VALID UNTIL」日期，請人工確認效期', 'Couldn\'t read the NBI "VALID UNTIL" date — check validity manually', 'Hindi mabasa ang "VALID UNTIL" ng NBI — manual na tingnan');
    case 'id_front': return pickLang(lang, '國民身分證正面（有照片與姓名）', 'National ID front side (photo and name)', 'Harap ng National ID (may litrato at pangalan)');
    case 'id_back_only': return worker
      ? pickLang(lang, '這張看起來是背面，請上傳有照片與姓名的正面（biometrics side）', 'This looks like the back. Please upload the front side with your photo and name (biometrics side)', 'Mukhang likod ito. Paki-upload ang harap na may litrato at pangalan (biometrics side)')
      : pickLang(lang, '看起來只有背面，缺少有照片與姓名的正面（biometrics side）', 'Looks like the back only — the front with photo and name (biometrics side) is missing', 'Mukhang likod lang — wala ang harap na may litrato at pangalan');
    case 'name_match': return pickLang(lang, '文件上找到工作者姓名', "Worker's name found on the document", 'Nakita ang pangalan ng worker sa dokumento');
    case 'name_partial': return pickLang(lang, '只找到部分姓名，請確認是本人的文件', "Only part of the name was found — confirm it's the worker's own document", 'Bahagi lang ng pangalan ang nakita — tiyaking sa worker ito');
    case 'name_not_found': return pickLang(lang, '文件上讀不到工作者姓名，請確認是本人的文件', "Couldn't find the worker's name — confirm it's the worker's own document", 'Hindi makita ang pangalan ng worker — tiyaking sa worker ito');
    case 'duplicate_file':
      if (d.sameRequirement) return pickLang(lang, '和先前被退回的版本是同一個檔案', 'Same file as a version that was returned before', 'Parehong file sa bersyong ibinalik dati');
      if (!d.sameWorker) return pickLang(lang, `和另一位工作者上傳的檔案完全相同（${typeName(d.typeKey)}）`, `Identical to a file another worker uploaded (${typeName(d.typeKey)})`, `Kapareho ng file na in-upload ng ibang worker (${typeName(d.typeKey)})`);
      return pickLang(lang, `和這位工作者的「${typeName(d.typeKey)}」是同一個檔案`, `Same file as this worker's "${typeName(d.typeKey)}"`, `Parehong file sa "${typeName(d.typeKey)}" ng worker na ito`);
    case 'passport_expiry_filled': return pickLang(lang, `已自動填入「護照到期日」${d.date}`, `Passport expiry ${d.date} was filled in automatically`, `Awtomatikong nailagay ang passport expiry: ${d.date}`);
    case 'passport_expiry_mismatch': return pickLang(lang, `護照 MRZ 到期日 ${d.documentDate} 與進度上的 ${d.recordedDate} 不同，請確認（未覆蓋）`, `MRZ expiry ${d.documentDate} differs from the recorded ${d.recordedDate} — please check (not overwritten)`, `Iba ang expiry sa MRZ (${d.documentDate}) at sa record (${d.recordedDate}) — pakisuri`);
    default: return finding?.code || '';
  }
}

export function precheckTitle(check, lang, audience = 'reviewer') {
  if (!check) return '';
  if (check.status === 'pending' || check.status === 'running') return pickLang(lang, 'OCR 預檢中…', 'OCR pre-check running…', 'Tumatakbo ang OCR pre-check…');
  if (audience === 'worker') return pickLang(lang, '系統初步檢查', 'Automatic check', 'Awtomatikong pagsusuri');
  if (check.level === 'warn') return pickLang(lang, 'OCR 預檢：有需要注意的地方', 'OCR pre-check: needs attention', 'OCR pre-check: may dapat tingnan');
  if (check.level === 'pass') return pickLang(lang, 'OCR 預檢：沒發現問題', 'OCR pre-check: no issues found', 'OCR pre-check: walang nakitang problema');
  return pickLang(lang, 'OCR 預檢：部分項目需人工確認', 'OCR pre-check: some items need a manual check', 'OCR pre-check: may kailangang manual na suriin');
}

export const precheckDisclaimer = lang => pickLang(lang, '僅供參考，請以人工審核為準', 'For reference only — the reviewer decides', 'Gabay lamang — ang reviewer ang magpapasya');
