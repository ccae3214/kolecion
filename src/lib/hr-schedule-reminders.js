// 行程提醒（純函式，不碰資料庫）：當天早上提醒工作者「今天要去體檢」「今天要上課／考試」。
// 資料來源（store 讀出後交給這裡）：
//   體檢 MED、PDOS 講習 → 進度項目的日期（completed_on，單一日期項目）
//   OWWA 課程           → 進度項目的開課日期（started_on）
//   訓練班              → 報名班級的開課日（training_start_date）與考試日（exam_date、exam_location）
// 訓練班上課 60 天，不會每天提醒，只提醒開課日與考試日。

export const SCHEDULE_KINDS = ['medical', 'pdos', 'owwa', 'training_start', 'training_exam'];
export const REMINDER_START_HOUR = 7; // 台北時間早上 7 點以後才寄
export const REMINDER_END_HOUR = 20; // 晚上 8 點以後就不補寄（當天的行程多半已經結束）

export function taipeiHour(now = new Date()) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei', hour: '2-digit', hourCycle: 'h23' }).format(now));
}

export const inReminderWindow = (now = new Date()) => {
  const hour = taipeiHour(now);
  return hour >= REMINDER_START_HOUR && hour < REMINDER_END_HOUR;
};

// HR_SCHEDULE_REMINDERS：email（預設，只寄給沒綁 LINE、有 email 的會員）／all（有綁 LINE 的也用 LINE 提醒）／off
export function scheduleModeFrom(env = {}) {
  const value = String(env.HR_SCHEDULE_REMINDERS || 'email').trim().toLowerCase();
  return ['all', 'off'].includes(value) ? value : 'email';
}

const clean = (value, max) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * 今天的行程清單。steps：[{ worker_id, step_key }]（已篩選成今天的）；classes：[{ worker_id, class_id, class_name, exam_location, start_on, exam_on }]。
 * 回傳 [{ workerId, kind, ref, date, className, location }]；ref 用來區分同一天的不同班級（防重複寄送）。
 */
export function buildScheduleItems({ steps = [], classes = [] } = {}, today) {
  const items = [];
  const seen = new Set();
  const add = item => {
    const key = `${item.workerId}|${item.kind}|${item.ref}`;
    if (!item.workerId || seen.has(key)) return;
    seen.add(key);
    items.push(item);
  };
  for (const step of steps) {
    if (['medical', 'pdos', 'owwa'].includes(step.step_key)) add({ workerId: Number(step.worker_id), kind: step.step_key, ref: '', date: today, className: '', location: '' });
  }
  for (const row of classes) {
    const base = { workerId: Number(row.worker_id), ref: `class:${Number(row.class_id) || 0}`, date: today, className: clean(row.class_name, 80), location: clean(row.exam_location, 120) };
    if (row.start_on === today) add({ ...base, kind: 'training_start' });
    if (row.exam_on === today) add({ ...base, kind: 'training_exam' });
  }
  return items;
}

const COPY = {
  zh: {
    medical: ({ date }) => `🩺 今天要去體檢\n今天（${date}）是你的體檢日，請記得準時前往，並帶好需要的證件。`,
    pdos: ({ date }) => `📘 今天要上 PDOS 講習\n今天（${date}）是你的 PDOS 台灣文化講習日，請準時出席。`,
    owwa: ({ date }) => `📘 今天開始上 OWWA 課程\n今天（${date}）是你的 OWWA 課程開課日，請準時出席。`,
    training_start: ({ date, className }) => `🎓 今天開始上課\n你的訓練班${className ? `「${className}」` : ''}今天（${date}）開課，請準時出席。`,
    training_exam: ({ date, className, location }) => `📝 今天要考試\n你的訓練班${className ? `「${className}」` : ''}今天（${date}）考試${location ? `，地點：${location}` : ''}。請準時到場，並帶好身分證件。`,
  },
  en: {
    medical: ({ date }) => `🩺 Medical exam today\nToday (${date}) is your medical exam day. Please be on time and bring the required documents.`,
    pdos: ({ date }) => `📘 PDOS seminar today\nToday (${date}) is your PDOS (Taiwan culture) seminar. Please attend on time.`,
    owwa: ({ date }) => `📘 OWWA course starts today\nYour OWWA course starts today (${date}). Please attend on time.`,
    training_start: ({ date, className }) => `🎓 Your class starts today\nYour training class${className ? ` "${className}"` : ''} starts today (${date}). Please attend on time.`,
    training_exam: ({ date, className, location }) => `📝 Exam today\nYour training class${className ? ` "${className}"` : ''} has its exam today (${date})${location ? ` at ${location}` : ''}. Please arrive on time and bring your ID.`,
  },
  tl: {
    medical: ({ date }) => `🩺 Medical exam ngayong araw\nNgayong araw (${date}) ang iyong medical exam. Pumunta sa tamang oras at dalhin ang mga kinakailangang dokumento.`,
    pdos: ({ date }) => `📘 PDOS seminar ngayong araw\nNgayong araw (${date}) ang iyong PDOS (kultura ng Taiwan) seminar. Dumalo sa tamang oras.`,
    owwa: ({ date }) => `📘 Magsisimula ngayong araw ang OWWA course\nMagsisimula ngayong araw (${date}) ang iyong OWWA course. Dumalo sa tamang oras.`,
    training_start: ({ date, className }) => `🎓 Magsisimula ngayong araw ang iyong klase\nMagsisimula ngayong araw (${date}) ang iyong training class${className ? ` na "${className}"` : ''}. Dumalo sa tamang oras.`,
    training_exam: ({ date, className, location }) => `📝 May exam ngayong araw\nMay exam ngayong araw (${date}) ang iyong training class${className ? ` na "${className}"` : ''}${location ? ` sa ${location}` : ''}. Dumating sa tamang oras at dalhin ang iyong ID.`,
  },
};

export function scheduleMessage(language, item) {
  const copy = COPY[language] || COPY.zh;
  const build = copy[item?.kind];
  return build ? build(item) : '';
}
