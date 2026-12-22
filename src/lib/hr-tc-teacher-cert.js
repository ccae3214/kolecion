// 老師證照效期（第 5 項）：到期提醒階段、排課資格判斷與三語提醒文字（純函式）。
// 排課規則：老師停用、證照停用、未持有該證照，或持證在開課日前已過期，
// 都不可指定授課。證照在訓練期間中到期不擋排課（可換證），但到期前會推播提醒中心。

export const TEACHER_CERT_REMINDER_DAYS = [60, 30, 7];

const dayMs = 86400000;
export const dateOnly = value => {
  if (!value) return '';
  if (value instanceof Date) return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  return String(value).slice(0, 10);
};
export function daysBetween(from, to) {
  const a = Date.parse(`${dateOnly(from)}T00:00:00Z`), b = Date.parse(`${dateOnly(to)}T00:00:00Z`);
  return Number.isNaN(a) || Number.isNaN(b) ? null : Math.round((b - a) / dayMs);
}

// 目前該發的提醒階段：'60'／'30'／'7'（到期前）或 'overdue'（已過期）；
// 還早或沒有有效期限回傳 null。同一階段只發一次由提醒紀錄表保證。
export function teacherCertReminderPhase(expiresDate, today) {
  const days = daysBetween(today, expiresDate);
  if (days === null) return null;
  if (days < 0) return 'overdue';
  const phase = TEACHER_CERT_REMINDER_DAYS.filter(limit => days <= limit).sort((a, b) => a - b)[0];
  return phase === undefined ? null : String(phase);
}

// 是否可指定授課。holding 為該老師持有課程證照的紀錄（或 null）；
// classStart 為班別開課日（YYYY-MM-DD），證照在開課日前過期視同過期。
// 回傳 { ok } 或 { ok:false, reason }，reason 是給畫面／API 的中文訊息。
export function teacherAssignmentCheck({ teacher, certification, holding, classStart, today }) {
  const name = teacher?.name || '老師';
  if (!teacher) return { ok: false, reason: '請選擇這個訓練中心的老師。' };
  if (teacher.active === false) return { ok: false, reason: `${name}老師已停用，不可指定授課。` };
  if (certification && certification.active === false) return { ok: false, reason: `「${certification.name}」證照已停用，不可指定授課。` };
  if (!holding) return { ok: false, reason: `${name}老師尚未持有這門課程的證照，請先到「老師」登記。` };
  const expires = dateOnly(holding.expires_date ?? holding.expiresDate);
  const reference = [dateOnly(today), dateOnly(classStart)].filter(Boolean).sort().pop() || '';
  if (expires && reference && expires < reference) {
    return { ok: false, reason: `${name}老師的${certification?.name || ''}證照已於 ${expires} 過期，不可指定授課，請先換證。` };
  }
  return { ok: true };
}

export function teacherCertExpiryMessage(language, { teacherName, certificationName, expiresDate, daysLeft }) {
  const overdue = daysLeft < 0;
  const copy = {
    zh: overdue
      ? `⚠️ 老師證照已過期\n${teacherName}老師的「${certificationName}」證照已於 ${expiresDate} 過期，過期證照不可指定授課，請盡快換證並更新登記。`
      : `⏰ 老師證照即將到期\n${teacherName}老師的「${certificationName}」證照將於 ${expiresDate} 到期（剩 ${daysLeft} 天），請提早換證，避免影響排課。`,
    en: overdue
      ? `⚠️ Teacher certification expired\n${teacherName}'s "${certificationName}" certification expired on ${expiresDate}. An expired certification cannot be assigned to teach. Please renew it and update the record.`
      : `⏰ Teacher certification expiring soon\n${teacherName}'s "${certificationName}" certification expires on ${expiresDate} (${daysLeft} days left). Please renew early so class scheduling is not affected.`,
    tl: overdue
      ? `⚠️ Nag-expire na ang sertipikasyon ng guro\nNag-expire noong ${expiresDate} ang "${certificationName}" na sertipikasyon ni ${teacherName}. Hindi maaaring italaga sa pagtuturo ang nag-expire na sertipikasyon. Pakirenew at i-update ang record.`
      : `⏰ Malapit nang mag-expire ang sertipikasyon ng guro\nMag-e-expire sa ${expiresDate} ang "${certificationName}" na sertipikasyon ni ${teacherName} (${daysLeft} araw na lang). Pakirenew nang maaga para hindi maapektuhan ang pag-schedule ng klase.`,
  };
  return copy[language] || copy.zh;
}
