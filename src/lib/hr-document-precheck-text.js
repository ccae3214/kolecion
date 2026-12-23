// OCR 預檢提示的顯示文字（中文／英文／菲律賓語）。純函式，前後端都可用。
import { pickLang } from './language.js';
import { WORKER_DOCUMENT_KEYS } from './hr-requirements.js';

// 文件代碼 → 顯示名稱（沿用文件清單的名稱；名稱本身多半已含英文）
const TYPE_NAMES = Object.fromEntries(Object.entries(WORKER_DOCUMENT_KEYS).map(([name, key]) => [key, name]));
const typeName = key => TYPE_NAMES[key] || key || '';

// 生日比對的文件來源（舊資料沒有 source，一律是護照）
const SOURCE_NAMES = {
  passport: { zh: '護照', en: 'Passport', fil: 'pasaporte' },
  visa: { zh: '簽證', en: 'Visa', fil: 'visa' },
  sheet: { zh: '資料表上的', en: 'Sheet', fil: 'sheet' },
};
const sourceName = (source, lang) => (SOURCE_NAMES[source] || SOURCE_NAMES.passport)[lang];
const sheetPassport = d => [d.sheetNumber, d.sheetDate].filter(Boolean).join(' · ') || '—';
const recordedPassport = d => [d.passportNumber, d.recordedDate].filter(Boolean).join(' · ') || '—';
const estimatedNote = (d, lang) => (d.estimated ? { zh: `（依簽發日 ${d.issuedOn || ''} 推估 60 天）`, en: ` (estimated: 60 days from issue ${d.issuedOn || ''})`, fil: ` (tantiya: 60 araw mula ${d.issuedOn || ''})` }[lang] : '');

// audience：'reviewer'｜'worker'（同一個代碼對工作者用「請重拍」的說法）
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
    case 'birth_date_match': return pickLang(lang, `${sourceName(d.source, 'zh')}生日與履歷相符`, 'Date of birth matches the profile', 'Tugma ang petsa ng kapanganakan sa profile');
    case 'birth_date_mismatch': return pickLang(lang, `${sourceName(d.source, 'zh')}生日 ${d.documentDate} 與履歷的 ${d.profileDate} 不符`, `${sourceName(d.source, 'en')} date of birth ${d.documentDate} differs from the profile (${d.profileDate})`, `Iba ang petsa ng kapanganakan sa ${sourceName(d.source, 'fil')} (${d.documentDate}) at sa profile (${d.profileDate})`);
    case 'peos_completed': return pickLang(lang, `PEOS 完成日 ${d.date}`, `PEOS completed on ${d.date}`, `Natapos ang PEOS noong ${d.date}`);
    case 'peos_date_not_found': return pickLang(lang, '讀不到 PEOS 的「COMPLETION DATE」，請人工確認是完成證書', 'Couldn\'t read the PEOS "COMPLETION DATE" — check it is the completion certificate', 'Hindi mabasa ang "COMPLETION DATE" ng PEOS — tiyaking certificate ito');
    case 'sheet_passport_expired': return worker
      ? pickLang(lang, `資料表上登記的護照已於 ${d.expiryDate} 過期，請到 DMW 線上服務更新成新護照後重新列印上傳`, `The passport on this sheet expired on ${d.expiryDate}. Please update your DMW online profile with your new passport, then print and upload again`, `Expired na noong ${d.expiryDate} ang pasaporte sa sheet. I-update ang DMW online profile gamit ang bagong pasaporte, saka i-print at i-upload ulit`)
      : pickLang(lang, `資料表上登記的護照已於 ${d.expiryDate} 過期，DMW 線上資料可能還沒更新`, `The passport on this sheet expired on ${d.expiryDate} — the DMW online profile may not be updated`, `Expired na noong ${d.expiryDate} ang pasaporte sa sheet — baka hindi pa updated ang DMW profile`);
    case 'sheet_passport_mismatch': return worker
      ? pickLang(lang, '資料表上的護照資料和你的新護照不同，請到 DMW 線上服務更新後重新列印上傳', 'The passport details on this sheet differ from your new passport. Please update your DMW online profile, then print and upload again', 'Iba ang detalye ng pasaporte sa sheet kumpara sa bagong pasaporte. I-update ang DMW online profile, saka i-print at i-upload ulit')
      : pickLang(lang, `資料表上的護照（${sheetPassport(d)}）與新護照（${recordedPassport(d)}）不同，DMW 線上資料可能還是舊護照`, `Passport on the sheet (${sheetPassport(d)}) differs from the new passport (${recordedPassport(d)}) — the DMW profile may still show the old one`, `Iba ang pasaporte sa sheet (${sheetPassport(d)}) at ang bagong pasaporte (${recordedPassport(d)}) — baka luma pa ang nasa DMW profile`);
    case 'visa_valid': return pickLang(lang, `簽證入境期限 ${d.validUntil}`, `Visa valid for entry until ${d.validUntil}`, `May bisa ang visa hanggang ${d.validUntil}`);
    case 'visa_expiring': return pickLang(lang, `簽證入境期限 ${d.validUntil}，只剩 ${d.days} 天，請確認機票日期`, `Visa entry deadline ${d.validUntil} — only ${d.days} days left; check the flight date`, `Hanggang ${d.validUntil} lang ang visa — ${d.days} araw na lang; tingnan ang petsa ng flight`);
    case 'visa_expired': return pickLang(lang, `簽證入境期限已於 ${d.validUntil} 過期`, `Visa entry deadline passed on ${d.validUntil}`, `Lumipas na ang bisa ng visa noong ${d.validUntil}`);
    case 'visa_date_not_found': return pickLang(lang, '讀不到簽證的入境期限（ENTRY BEFORE／MRZ），請人工確認', 'Couldn\'t read the visa\'s entry deadline (ENTRY BEFORE / MRZ) — check manually', 'Hindi mabasa ang ENTRY BEFORE / MRZ ng visa — manual na suriin');
    case 'visa_passport_match': return pickLang(lang, '簽證上的護照號碼與新護照相符', 'Passport number on the visa matches the new passport', 'Tugma ang passport number sa visa at sa bagong pasaporte');
    case 'visa_passport_mismatch': return pickLang(lang, `簽證上的護照號碼（${d.visaNumber}）與新護照（${d.passportNumber}）不同，可能是用舊護照申請`, `Passport number on the visa (${d.visaNumber}) differs from the new passport (${d.passportNumber}) — it may have been issued on the old passport`, `Iba ang passport number sa visa (${d.visaNumber}) at sa bagong pasaporte (${d.passportNumber}) — baka sa lumang pasaporte ito`);
    case 'oec_valid': return pickLang(lang, `OEC 有效至 ${d.validUntil}${estimatedNote(d, 'zh')}`, `OEC valid until ${d.validUntil}${estimatedNote(d, 'en')}`, `May bisa ang OEC hanggang ${d.validUntil}${estimatedNote(d, 'fil')}`);
    case 'oec_expiring': return pickLang(lang, `OEC ${d.validUntil} 到期，只剩 ${d.days} 天${estimatedNote(d, 'zh')}，請確認出境日期`, `OEC expires ${d.validUntil} — only ${d.days} days left${estimatedNote(d, 'en')}; check the departure date`, `Mag-e-expire ang OEC sa ${d.validUntil} — ${d.days} araw na lang${estimatedNote(d, 'fil')}`);
    case 'oec_expired': return pickLang(lang, `OEC 已於 ${d.validUntil} 過期${estimatedNote(d, 'zh')}`, `OEC expired on ${d.validUntil}${estimatedNote(d, 'en')}`, `Expired na ang OEC noong ${d.validUntil}${estimatedNote(d, 'fil')}`);
    case 'oec_date_not_found': return pickLang(lang, '讀不到 OEC 的效期或簽發日，請人工確認', 'Couldn\'t read the OEC validity or issue date — check manually', 'Hindi mabasa ang validity o petsa ng OEC — manual na suriin');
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
