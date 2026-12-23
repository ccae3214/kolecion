// 到期提醒的規則與訊息（純函式，不碰資料庫，方便單獨測試）。
//
//   體檢：過期日（手填優先，沒填用體檢日 + 3 個月推算）前 10 天開始提醒工作者與仲介。
//   體檢結果滿 3 個月：入境後仍要提醒安排複檢（複檢費 PHP 2,000）。
//   合約（雇主的核准函）：記錄「發函日」，有效期 9 個月，到期前 20 天開始提醒。
//   工作者實際入境後，原本的體檢／合約不再提醒，但複檢提醒改為台灣仲介與工作者。

export const MEDICAL_REMINDER_DAYS = 10;
export const MEDICAL_VALIDITY_MONTHS = 3;
export const CONTRACT_REMINDER_DAYS = 20;
export const CONTRACT_VALID_MONTHS = 9;

export const REMINDER_KINDS = ['medical', 'medical_recheck', 'contract'];
export const REMINDER_LABELS = {
  medical: { upcoming: '體檢即將過期', overdue: '體檢已過期' },
  medical_recheck: { upcoming: '體檢結果滿三個月，需安排複檢', overdue: '體檢結果已過期，需安排複檢' },
  contract: { upcoming: '核准函（合約）即將到期', overdue: '核准函（合約）已到期' },
};

// 體檢有效期 3 個月：有填過期日就用過期日，沒有就用體檢日加 3 個月。
export function medicalRecheckDueOn({ medicalExpiryOn, medicalOn }, todayIso) {
  return medicalExpiryOn || addMonthsIso(medicalOn, MEDICAL_VALIDITY_MONTHS);
}

const pad = value => String(value).padStart(2, '0');

// 'YYYY-MM-DD' → { year, month, day }；格式或日期不正確回傳 null。
export function parseIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''));
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day ? { year, month, day } : null;
}

// 加月份；日期超過當月天數時取當月最後一天（例如 5/31 加 9 個月 → 2/28 或 2/29）。
export function addMonthsIso(value, months) {
  const parsed = parseIsoDate(value);
  if (!parsed) return null;
  const total = parsed.month - 1 + months;
  const year = parsed.year + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const day = Math.min(parsed.day, new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

// 從 todayIso 到 targetIso 還有幾天（過了就是負數）。
export function daysUntil(todayIso, targetIso) {
  const from = parseIsoDate(todayIso), to = parseIsoDate(targetIso);
  if (!from || !to) return null;
  return Math.round((Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / 86400000);
}

// 入境後：體檢結果滿三個月（或已過期）且尚未在複檢流程時，需排複檢。
export function medicalRecheckNeeded({ medicalExpiryOn, medicalOn, medicalStatus, arrived }, todayIso) {
  if (!arrived || ['retest', 'failed'].includes(medicalStatus)) return false;
  const dueOn = medicalRecheckDueOn({ medicalExpiryOn, medicalOn }, todayIso);
  if (!dueOn) return false;
  const left = daysUntil(todayIso, dueOn);
  return left !== null && left <= 0;
}

// 台灣日期（伺服器可能是 UTC，提醒以台灣的日期計算）。
export function taipeiToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// 一位工作者目前該提醒的項目。input: { medicalOn, medicalExpiryOn, contractIssuedOn, arrived, medicalStatus }，日期為 'YYYY-MM-DD'。
export function buildExpiryReminders({ medicalOn, medicalExpiryOn, contractIssuedOn, arrived, medicalStatus }, todayIso) {
  const reminders = [];
  if (arrived) {
    if (medicalRecheckNeeded({ medicalExpiryOn, medicalOn, medicalStatus, arrived }, todayIso)) {
      const dueOn = medicalRecheckDueOn({ medicalExpiryOn, medicalOn }, todayIso);
      reminders.push({ kind: 'medical_recheck', dueOn, daysLeft: daysUntil(todayIso, dueOn), overdue: true });
    }
    return reminders;
  }
  // 入境前提醒與入境後複檢提醒用同一個到期日：有手填過期日用手填的，
  // 沒填就用體檢日 + 3 個月推算（以前入境前只認手填值，漏填就完全沒提醒）。
  const medicalDueOn = medicalRecheckDueOn({ medicalExpiryOn, medicalOn }, todayIso);
  const medicalLeft = daysUntil(todayIso, medicalDueOn);
  if (medicalLeft !== null && medicalLeft <= MEDICAL_REMINDER_DAYS) {
    reminders.push({ kind: 'medical', dueOn: medicalDueOn, daysLeft: medicalLeft, overdue: medicalLeft < 0 });
  }
  const contractDue = addMonthsIso(contractIssuedOn, CONTRACT_VALID_MONTHS);
  const contractLeft = contractDue ? daysUntil(todayIso, contractDue) : null;
  if (contractLeft !== null && contractLeft <= CONTRACT_REMINDER_DAYS) {
    reminders.push({ kind: 'contract', dueOn: contractDue, daysLeft: contractLeft, overdue: contractLeft < 0 });
  }
  return reminders;
}

// LINE 推播訊息（繁體中文、英文、Filipino）。
export function expiryMessage(language, { workerName, kind, dueOn, daysLeft, overdue }) {
  const days = Math.abs(daysLeft);
  const copy = {
    zh: {
      medical: overdue ? `⏰ 體檢已過期\n${workerName} 的體檢已於 ${dueOn} 過期（逾期 ${days} 天）。請盡快安排重新體檢。`
        : `⏰ 體檢即將過期\n${workerName} 的體檢將於 ${dueOn} 過期（${daysLeft === 0 ? '今天' : `剩 ${daysLeft} 天`}）。請提早安排重新體檢。`,
      medical_recheck: `⏰ 需安排體檢複檢\n${workerName} 的體檢結果已滿三個月（${dueOn}），請安排複檢；複檢費為 ₱2,000。`,
      contract: overdue ? `⏰ 核准函（合約）已到期\n${workerName} 的核准函（合約）已於 ${dueOn} 到期（逾期 ${days} 天）。請盡快處理。`
        : `⏰ 核准函（合約）即將到期\n${workerName} 的核准函（合約）將於 ${dueOn} 到期（${daysLeft === 0 ? '今天' : `剩 ${daysLeft} 天`}）。請盡快處理。`,
    },
    en: {
      medical: overdue ? `⏰ Medical exam expired\n${workerName}'s medical exam expired on ${dueOn} (${days} day${days === 1 ? '' : 's'} ago). Please arrange a new exam as soon as possible.`
        : `⏰ Medical exam expiring soon\n${workerName}'s medical exam expires on ${dueOn} (${daysLeft === 0 ? 'today' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}). Please arrange a new exam in time.`,
      medical_recheck: `⏰ Medical recheck needed\n${workerName}'s medical result is older than three months (${dueOn}). Please schedule a recheck; the fee is ₱2,000.`,
      contract: overdue ? `⏰ Approval letter (contract) expired\n${workerName}'s approval letter (contract) expired on ${dueOn} (${days} day${days === 1 ? '' : 's'} ago). Please follow up right away.`
        : `⏰ Approval letter (contract) expiring soon\n${workerName}'s approval letter (contract) expires on ${dueOn} (${daysLeft === 0 ? 'today' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}). Please follow up right away.`,
    },
    tl: {
      medical: overdue ? `⏰ Nag-expire na ang medical exam\nNag-expire noong ${dueOn} ang medical exam ni ${workerName} (${days} araw na ang nakalipas). Mag-ayos agad ng bagong exam.`
        : `⏰ Malapit nang mag-expire ang medical exam\nMag-e-expire sa ${dueOn} ang medical exam ni ${workerName} (${daysLeft === 0 ? 'ngayong araw' : `${daysLeft} araw na lang`}). Mag-ayos ng bagong exam nang maaga.`,
      medical_recheck: `⏰ Kailangan ng medical recheck\nAng medical result ni ${workerName} ay lampas na ng tatlong buwan (${dueOn}). Mag-iskedyul ng recheck; ang bayad ay ₱2,000.`,
      contract: overdue ? `⏰ Nag-expire na ang approval letter (kontrata)\nNag-expire noong ${dueOn} ang approval letter (kontrata) ni ${workerName} (${days} araw na ang nakalipas). Asikasuhin agad.`
        : `⏰ Malapit nang mag-expire ang approval letter (kontrata)\nMag-e-expire sa ${dueOn} ang approval letter (kontrata) ni ${workerName} (${daysLeft === 0 ? 'ngayong araw' : `${daysLeft} araw na lang`}). Asikasuhin agad.`,
    },
  };
  return (copy[language] || copy.zh)[kind];
}
