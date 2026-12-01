// 正式申辦案件編號：HR-YYYYMMDD-XXXXXX，日期採台灣日期（UTC+8），不是 UTC。
import { randomUUID } from 'node:crypto';

export function taipeiDateCompact(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).replaceAll('-', '');
}

export function newCaseNumber(now = new Date(), uuid = randomUUID) {
  return `HR-${taipeiDateCompact(now)}-${uuid().slice(0, 6).toUpperCase()}`;
}
