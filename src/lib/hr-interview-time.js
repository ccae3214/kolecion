// 雇主面試時間：一律以台灣時間（UTC+8，無日光節約）輸入與顯示，避免瀏覽器時區不同造成時間偏移。

const TAIPEI_OFFSET = '+08:00';
const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

// datetime-local 的值（YYYY-MM-DDTHH:mm，視為台灣時間）→ ISO 字串；格式不對回傳 null。
export function interviewInputToIso(value) {
  const text = String(value || '').trim();
  const match = text.match(LOCAL_INPUT);
  if (!match) return null;
  const date = new Date(`${text}:00${TAIPEI_OFFSET}`);
  if (Number.isNaN(date.getTime())) return null;
  // 擋掉 2027-02-31 這類會被 Date 自動進位的日期。
  const back = taipeiParts(date);
  if (`${back.year}-${back.month}-${back.day}T${back.hour}:${back.minute}` !== text) return null;
  return date.toISOString();
}

// 伺服器端檢查：沒給是允許的（相容舊流程），有給就必須是可解析、且年份合理的時間。
export function parseInterviewAt(value) {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return { ok: false, value: null };
  const year = date.getUTCFullYear();
  if (year < 2000 || year > 2100) return { ok: false, value: null };
  return { ok: true, value: date.toISOString() };
}

function taipeiParts(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(part => [part.type, part.value]));
  return parts;
}

// ISO → datetime-local 的值（台灣時間），給「更改面試時間」預填。
export function interviewIsoToInput(value) {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return '';
  const p = taipeiParts(date);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// 通知用：ISO → 「2027/01/05 14:00」（台灣時間）；無法解析回傳空字串。
export function interviewTimeText(value) {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return '';
  const p = taipeiParts(date);
  return `${p.year}/${p.month}/${p.day} ${p.hour}:${p.minute}`;
}

// 顯示用：已安排或已錄用且有面試時間時，回傳「面試時間：2027/01/05 14:00（台灣時間）」。
export function interviewTimeLabel(candidate) {
  if (!candidate?.interview_at || !['scheduled', 'passed'].includes(candidate.status)) return '';
  const date = new Date(candidate.interview_at);
  if (Number.isNaN(date.getTime())) return '';
  const p = taipeiParts(date);
  return `面試時間：${p.year}/${p.month}/${p.day} ${p.hour}:${p.minute}（台灣時間）`;
}
