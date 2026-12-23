// 學員報名及同意書（KLC-CLT-001）：工作者在自己的頁面線上填寫並簽署。純函式與表單文字，不碰資料庫；資料庫在 hr-student-consent-store.js。
//
// 規則：
// - 一位工作者對同一版表單只能簽署一次；簽署後內容不能修改或刪除（同意書是證明文件）。表單改版時調高 FORM_VERSION，工作者再簽新版。
// - 簽署要有：完整資料、四個區塊的同意勾選、簽名圖（手寫）與打字姓名（必須和「姓名」一致）。
// - 表單文字固定中英對照（和紙本表單一致）；畫面按鈕與提示才依語言切換。
// - 公司代表欄位與見證人欄位是公司端／現場簽署用，線上版不含。

import { displayPersonName } from './person-name.js';
import { trainingCenterIdOf } from './hr-training-center-scope.js';

export const FORM_CODE = 'KLC-CLT-001';
export const FORM_VERSION = '1.0';
export const FORM_EFFECTIVE_DATE = '2026/09/06';

export const COURSE_OPTIONS = ['a1', 'a2', 'business', 'hsk', 'other'];
export const CONSENT_SECTIONS = ['declaration', 'consent', 'privacy', 'additional'];
export const GENDERS = ['male', 'female'];

export const MAX_SIGNATURE_LENGTH = 300000;
const SIGNATURE_PREFIX = 'data:image/png;base64,';

export const COURSE_LABELS = {
  a1: { en: 'Chinese Beginner A1', zh: '中文初級A1' },
  a2: { en: 'Chinese A2', zh: '中文A2' },
  business: { en: 'Business Chinese', zh: '商務中文' },
  hsk: { en: 'HSK Preparation', zh: 'HSK準備課程' },
  other: { en: 'Other', zh: '其他' },
};

// 表單內文（中英對照）。逐條對應紙本表單的第 2 到 6 區。
export const CONSENT_TEXT = {
  declaration: {
    title: { en: 'Student Declaration', zh: '學員聲明' },
    paragraphs: [{
      en: 'I voluntarily enroll in the Chinese Language Training Program offered by KOLECION CO., LTD. I declare that all information provided in this form is true and accurate. I agree to comply with all regulations, policies, and instructions issued by the Company during the training period. I certify that I am physically and mentally fit to participate in the training program.',
      zh: '我自願參加克雷迅有限公司（KOLECION CO., LTD.）所提供的中文語言訓練課程。我聲明本表所填寫的所有資料皆真實且正確。我同意在訓練期間遵守公司所制定的各項規定、政策及指示。本人確認身心狀況適合參與本課程。',
    }],
  },
  consent: {
    title: { en: 'Consent', zh: '同意事項' },
    lead: { en: 'By signing this form, I understand and agree that:', zh: '簽署本同意書即表示我已了解並同意以下事項：' },
    items: [
      { en: 'I will attend classes regularly and arrive on time.', zh: '我將按時出席課程並準時到達。' },
      { en: 'I will respect instructors, staff, and fellow students.', zh: '我將尊重講師、工作人員及其他學員。' },
      { en: 'I will follow all classroom rules and safety requirements.', zh: '我將遵守所有課堂規則及安全要求。' },
      { en: 'I understand that the training materials are the intellectual property of KOLECION CO., LTD. and may not be copied, reproduced, or distributed without written permission.', zh: '我了解本課程教材為 KOLECION CO., LTD. 之智慧財產，未經書面許可不得複製、重製或散佈。' },
      { en: 'I authorize KOLECION CO., LTD. to collect, use, and retain my personal information solely for course registration, training administration, attendance records, certification, and related communications, in accordance with applicable data protection laws.', zh: '我同意 KOLECION CO., LTD. 蒐集、處理及保存我的個人資料，僅用於課程報名、訓練管理、出席記錄、證書核發及相關聯繫，並遵守相關個資保護法規。' },
      { en: 'I agree that photographs or video recordings taken during training may be used for educational, promotional, or documentation purposes unless I notify the Company in writing before the course begins.', zh: '我同意訓練期間所拍攝的照片或影片，可用於教育、宣傳或記錄用途，除非我在課程開始前以書面形式提出反對。' },
      { en: 'I understand that a Certificate of Completion will be issued only after fulfilling the attendance and assessment requirements established by KOLECION CO., LTD.', zh: '我了解只有在符合出席及評估要求後，方能頒發結業證書。' },
      { en: "I understand and accept the Company's refund and cancellation policy.", zh: '我了解並接受公司的退費及取消政策。' },
    ],
  },
  privacy: {
    title: { en: 'Personal Data Privacy Consent', zh: '個人資料保護同意書' },
    paragraphs: [
      {
        en: 'I hereby give my consent to KOLECION CO., LTD. to collect, process, store, and use my personal information for purposes directly related to the administration of the Chinese Language Training Program. My personal information will be handled confidentially and protected in accordance with the Philippine Data Privacy Act of 2012 (Republic Act No. 10173) and other applicable laws.',
        zh: '我同意 KOLECION CO., LTD. 蒐集、處理、儲存及使用我的個人資料，以用於中文語言訓練課程之行政管理相關目的。我的個人資料將依據菲律賓個人資料隱私法（2012 年資料隱私法，Republic Act No. 10173）及其他相關法律，妥善保密並受到保障。',
      },
      {
        en: 'I understand that I may request access, correction, or deletion of my personal information in accordance with applicable law.',
        zh: '我了解本人可依相關法律規定，申請查閱、更正或刪除個人資料。',
      },
    ],
  },
  additional: {
    title: { en: 'Additional Declarations', zh: '其他聲明' },
    numbered: [
      {
        number: 9,
        title: { en: 'Voluntary Participation', zh: '自願參與聲明' },
        en: 'I hereby confirm that my enrollment in the Chinese Language Training Program is entirely voluntary and made of my own free will. I declare that I have not been subjected to any force, coercion, intimidation, fraud, undue influence, or pressure from any individual, organization, employer, agency, or any third party to participate in this program.',
        zh: '本人確認參加本中文語言訓練課程完全出於本人自由意願，係基於自主決定而報名參與，未受到任何個人、機構、雇主、仲介公司或其他第三方之強迫、脅迫、詐欺、不當影響或任何形式之外力干擾。',
      },
      {
        number: 10,
        title: { en: 'Confirmation of Free Will', zh: '自由意志確認' },
        en: 'I acknowledge that I have carefully read and fully understood all terms and conditions contained in this Student Registration and Consent Form. I have been given sufficient opportunity to ask questions before signing this document. I voluntarily accept all provisions contained herein and understand that this signed document may serve as evidence of my voluntary participation.',
        zh: '本人確認已詳閱並充分理解本學員報名及同意書之全部內容，且於簽署前已有充分機會提出問題並獲得說明。本人基於自由意志，自願接受本同意書所載之各項條款，並同意本簽署文件得作為本人自願參與本課程之證明。',
      },
    ],
  },
  signature: {
    en: 'By signing below, I certify that I am signing this document voluntarily and without any force, coercion, intimidation, or undue influence from any person or organization.',
    zh: '本人於下方簽署，即表示本人係在完全自願且未受任何個人或機構之強迫、脅迫、威脅或任何不當影響下簽署本文件。',
  },
};

// 伺服器錯誤：code 給畫面依語言顯示，中文訊息給沒有對照時使用。
export const CONSENT_ERRORS = {
  forbidden: '只有工作者本人可以簽署同意書。',
  bad_body: '請求內容不正確。',
  bad_name: '請填寫姓名（與護照相同）。',
  bad_passport: '請填寫護照號碼或居留證號碼（只能有英文字母、數字、空格與連字號）。',
  bad_gender: '請選擇性別。',
  bad_birth_date: '出生日期不正確，請使用 YYYY-MM-DD，且不能晚於今天。',
  bad_mobile: '請填寫手機號碼。',
  bad_email: '電子郵件格式不正確。',
  bad_address: '請填寫地址。',
  bad_emergency_name: '請填寫緊急聯絡人。',
  bad_emergency_phone: '請填寫緊急聯絡電話。',
  bad_course: '請至少選擇一個課程類別。',
  bad_course_other: '選擇「其他」時，請寫下課程類別。',
  not_accepted: '請勾選所有同意事項。',
  bad_signature_name: '簽名姓名要和上方姓名一致。',
  bad_signature: '請在簽名欄手寫簽名。',
  already_signed: '您已經簽署過這一版同意書，內容不能再修改。',
  worker_not_found: '找不到工作者資料。',
  not_found: '找不到這份同意書。',
  server: '操作失敗，請稍後再試。',
};

const text = value => String(value ?? '').trim();
const collapse = value => text(value).replace(/\s+/g, ' ');
const validId = value => /^\d+$/.test(String(value ?? '')) && Number(value) > 0 && Number(value) <= Number.MAX_SAFE_INTEGER;

export function isIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(value));
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function taipeiToday(now = new Date()) {
  return now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
}

// 簽名要一致：忽略大小寫、多餘空白與姓名格式差異。系統裡的工作者姓名是「姓氏 / 名字 / 中間名」格式，
// 工作者自然會打「名字 中間名 姓氏」（或護照的「姓氏, 名字 中間名」），這些都算同一個姓名，不能擋下簽署。
const nameTokens = value => collapse(value).toLocaleLowerCase('en-US').replace(/[/,.]/g, ' ').split(/\s+/).filter(Boolean).sort();
export const sameName = (a, b) => {
  const left = nameTokens(a); const right = nameTokens(b);
  return left.length > 0 && left.length === right.length && left.every((token, index) => token === right[index]);
};

export function isSignatureImage(value) {
  const data = String(value || '');
  return data.startsWith(SIGNATURE_PREFIX) && data.length > SIGNATURE_PREFIX.length + 100 && data.length <= MAX_SIGNATURE_LENGTH && /^[A-Za-z0-9+/=]+$/.test(data.slice(SIGNATURE_PREFIX.length));
}

// 讀取已簽署同意書時正規化簽名圖：舊資料可能帶空白/換行、缺 data: 前綴或
// 非 PNG 格式，直接塞進 <img src> 會破圖。正規化失敗回 null，畫面不渲染破圖。
export function normalizeSignatureImage(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.length > MAX_SIGNATURE_LENGTH + 1000) return null;
  const match = raw.match(/^data:image\/(png|jpe?g|webp);base64,([\s\S]+)$/i);
  const mime = match ? match[1].toLowerCase().replace('jpg', 'jpeg') : 'png';
  const base64 = (match ? match[2] : raw).replace(/\s+/g, '');
  if (base64.length <= 100 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  if (mime === 'png' && !base64.startsWith('iVBORw0KGgo')) return null;
  if (mime === 'jpeg' && !base64.startsWith('/9j/')) return null;
  if (mime === 'webp' && !base64.startsWith('UklGR')) return null;
  return `data:image/${mime};base64,${base64}`;
}

// 簽署：回傳 { error: code } 或 { value }。value 的 data 是存進資料庫的內容（不含簽名圖與簽名姓名）。
export function normalizeConsentInput(body, today = taipeiToday()) {
  if (!body || typeof body !== 'object') return { error: 'bad_body' };
  const fullName = displayPersonName(collapse(body.fullName)); // 存自然順序，不要把系統的「姓氏 / 名字」格式寫進同意書
  if (!fullName || fullName.length > 100) return { error: 'bad_name' };
  const passportNo = collapse(body.passportNo).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9 -]{2,39}$/.test(passportNo)) return { error: 'bad_passport' };
  if (!GENDERS.includes(body.gender)) return { error: 'bad_gender' };
  const birthDate = text(body.birthDate);
  if (!isIsoDate(birthDate) || birthDate > today) return { error: 'bad_birth_date' };
  const mobile = collapse(body.mobile);
  if (!/^[0-9+()\- ]{6,30}$/.test(mobile)) return { error: 'bad_mobile' };
  const email = text(body.email);
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return { error: 'bad_email' };
  const address = collapse(body.address);
  if (!address || address.length > 300) return { error: 'bad_address' };
  const emergencyName = collapse(body.emergencyName);
  if (!emergencyName || emergencyName.length > 100) return { error: 'bad_emergency_name' };
  const emergencyPhone = collapse(body.emergencyPhone);
  if (!/^[0-9+()\- ]{6,30}$/.test(emergencyPhone)) return { error: 'bad_emergency_phone' };
  const courses = Array.isArray(body.courses) ? COURSE_OPTIONS.filter(key => body.courses.includes(key)) : [];
  if (!courses.length) return { error: 'bad_course' };
  const courseOther = courses.includes('other') ? collapse(body.courseOther) : '';
  if (courses.includes('other') && (!courseOther || courseOther.length > 60)) return { error: 'bad_course_other' };
  const accepted = body.accepted && typeof body.accepted === 'object' ? body.accepted : {};
  if (!CONSENT_SECTIONS.every(key => accepted[key] === true)) return { error: 'not_accepted' };
  const signatureName = displayPersonName(collapse(body.signatureName));
  if (!sameName(signatureName, fullName)) return { error: 'bad_signature_name' };
  if (!isSignatureImage(body.signatureImage)) return { error: 'bad_signature' };
  const lang = ['zh', 'en', 'tl'].includes(body.lang) ? body.lang : 'en';
  return {
    value: {
      data: { fullName, passportNo, gender: body.gender, birthDate, mobile, email, address, emergencyName, emergencyPhone, courses, courseOther, accepted: Object.fromEntries(CONSENT_SECTIONS.map(key => [key, true])) },
      signatureName, signatureImage: body.signatureImage, lang,
    },
  };
}

// 已報名課程名稱 → 同意書課程類別。訓練中心課程是自由命名（例如
// 「Mandarin A1 Course (Kolecion)」、「中文A1」），用名稱關鍵字對應；
// 對不到的歸「其他」並把原課程名帶進 courseOther，工作者送出前可改勾選。
export function consentCoursesForEnrollments(courseNames) {
  const courses = [];
  let courseOther = '';
  for (const raw of Array.isArray(courseNames) ? courseNames : []) {
    const name = collapse(raw);
    if (!name) continue;
    const key = /\bhsk\b/i.test(name) ? 'hsk'
      : /business|商務/i.test(name) ? 'business'
      : /a\s*2\b/i.test(name) ? 'a2'
      : /a\s*1\b|beginner|初級/i.test(name) ? 'a1'
      : 'other';
    if (!courses.includes(key)) courses.push(key);
    if (key === 'other' && !courseOther) courseOther = name.slice(0, 60);
  }
  return { courses: COURSE_OPTIONS.filter(key => courses.includes(key)), courseOther: courses.includes('other') ? courseOther : '' };
}

// 預填：從工作者資料帶入姓名、電話、Email、性別、生日、地址、簽名姓名；
// 護照號碼只有履歷裡存有完整號碼時才帶——文件 OCR 依設計只存遮蔽號碼
// （後 3 碼，見 hr-document-precheck-store），不能拿來預填，寧可留空讓工作者填。
// 已報名課程由呼叫端查 hr_tc_enrollments 後傳入名稱清單預勾。
// 緊急聯絡人沒有現成資料，由工作者自己填。
export function consentPrefill(worker, { enrolledCourseNames = [] } = {}) {
  const profile = worker?.resume_profile && typeof worker.resume_profile === 'object' ? worker.resume_profile : {};
  const gender = String(profile.gender || '').trim().toLowerCase();
  const fullName = displayPersonName(text(worker?.name)); // 系統格式「姓氏 / 名字 / 中間名」轉成護照上的自然順序再預填
  const passportCandidate = collapse(profile.passportNo || profile.passportNumber || profile.passport_no).toUpperCase();
  const { courses, courseOther } = consentCoursesForEnrollments(enrolledCourseNames);
  return {
    fullName,
    passportNo: /^[A-Z0-9][A-Z0-9 -]{2,39}$/.test(passportCandidate) ? passportCandidate : '',
    gender: ['male', 'm', '男', '男性'].includes(gender) ? 'male' : ['female', 'f', '女', '女性'].includes(gender) ? 'female' : '',
    birthDate: isIsoDate(profile.birthDate) ? text(profile.birthDate) : '',
    mobile: text(worker?.phone),
    email: text(worker?.email),
    address: text(profile.address),
    emergencyName: '',
    emergencyPhone: '',
    courses,
    courseOther,
    signatureName: fullName, // 簽名姓名預填全名，仍可改；送出時 sameName 驗證不變
  };
}

// 工作者本人才能簽；管理者可查看全部，訓練中心（含子帳號）只能查看
// 在本中心班別報名的學員（centerId 為所屬中心，讀取時以報名關係限定範圍）。
export function consentViewer(principal) {
  if (principal?.role === 'worker' && validId(principal.worker_id)) return { kind: 'worker', workerId: Number(principal.worker_id) };
  if (principal?.role === 'admin') return { kind: 'staff', centerId: null };
  if (principal?.role === 'training_center') {
    const centerId = Number(trainingCenterIdOf(principal));
    return centerId > 0 ? { kind: 'staff', centerId } : null;
  }
  return null;
}
