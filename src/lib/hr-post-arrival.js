// 入境後的法定期限與效期提醒（純函式，不碰資料庫）。不 import '@/…'，node:test 可直接測試。
// 期限：入國通報 3 日、入國健檢 3 個工作日、聘僱許可申請 15 日、居留證 30 日（移民署）。
// 定期健檢：自聘僱許可生效日（工作起始日）滿 6／18／30 個月之日前後 30 日。
// 只扣週末、不扣國定假日，所以算出的期限只會比實際早，不會晚。
import { addMonthsIso, daysUntil, parseIsoDate } from './hr-expiry-reminders.js';

export const STALE_DAYS = 60; // 一次性事項逾期超過這麼久就不再提醒（避免舊資料洗版）
export const ARC_EXPIRY_DAYS = 90;
export const PASSPORT_EXPIRY_DAYS = 180;
export const HEALTH_MONTHS = [6, 18, 30];

export const POST_ARRIVAL_STEP_KEYS = ['actual_entry', 'entry_notification', 'permit_apply', 'work_start', 'arc', 'arc_expiry', 'passport_expiry', 'health_6', 'health_18', 'health_30'];

export const POST_ARRIVAL_LABELS = {
  entry_notification: { upcoming: '入國通報期限將到', overdue: '入國通報已逾期' },
  entry_health: { upcoming: '入國健檢期限將到', overdue: '入國健檢已逾期' },
  permit_apply: { upcoming: '聘僱許可申請期限將到', overdue: '聘僱許可申請已逾期' },
  arc_apply: { upcoming: '居留證申請期限將到', overdue: '居留證申請已逾期' },
  health_6: { upcoming: '6 個月定期健檢', overdue: '6 個月定期健檢已逾期' },
  health_18: { upcoming: '18 個月定期健檢', overdue: '18 個月定期健檢已逾期' },
  health_30: { upcoming: '30 個月定期健檢', overdue: '30 個月定期健檢已逾期' },
  arc_expiry: { upcoming: '居留證即將到期', overdue: '居留證已到期' },
  passport_expiry: { upcoming: '護照即將到期', overdue: '護照已到期' },
};
export const POST_ARRIVAL_KINDS = Object.keys(POST_ARRIVAL_LABELS);

export function addDaysIso(value, days) {
  const p = parseIsoDate(value);
  return p ? new Date(Date.UTC(p.year, p.month - 1, p.day + days)).toISOString().slice(0, 10) : null;
}
export function addWorkingDaysIso(value, days) {
  let current = parseIsoDate(value) ? value : null;
  for (let left = days; current && left > 0;) {
    current = addDaysIso(current, 1);
    const weekday = new Date(`${current}T00:00:00Z`).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return current;
}

// input: { steps: { step_key: 'YYYY-MM-DD' }, medicalStatus }
export function buildPostArrivalReminders({ steps = {}, medicalStatus = 'not_scheduled' } = {}, today) {
  const out = [];
  const push = (kind, dueOn, { within, stale = false }) => {
    const left = daysUntil(today, dueOn);
    if (left === null || left > within || (stale && left < -STALE_DAYS)) return;
    out.push({ kind, dueOn, daysLeft: left, overdue: left < 0 });
  };
  const entry = steps.actual_entry;
  if (entry) {
    const once = { within: 30, stale: true };
    if (!steps.entry_notification) push('entry_notification', addDaysIso(entry, 3), once);
    if (!['in_progress', 'passed', 'retest', 'failed'].includes(medicalStatus)) push('entry_health', addWorkingDaysIso(entry, 3), once);
    if (!steps.permit_apply) push('permit_apply', addDaysIso(entry, 15), once);
    if (!steps.arc && !steps.arc_expiry) push('arc_apply', addDaysIso(entry, 30), once);
  }
  if (steps.work_start) {
    for (const months of HEALTH_MONTHS) {
      if (steps[`health_${months}`]) continue;
      const target = addMonthsIso(steps.work_start, months);
      // dueOn 是可健檢區間的最後一天；區間開始（目標日前 30 天）起提醒。
      push(`health_${months}`, addDaysIso(target, 30), { within: 60, stale: true });
    }
  }
  if (steps.arc_expiry) push('arc_expiry', steps.arc_expiry, { within: ARC_EXPIRY_DAYS });
  if (steps.passport_expiry) push('passport_expiry', steps.passport_expiry, { within: PASSPORT_EXPIRY_DAYS });
  return out;
}

const NAMES = {
  en: { entry_notification: 'Entry notification', entry_health: 'Arrival medical exam', permit_apply: 'Employment permit application', arc_apply: 'ARC application', health_6: '6-month medical exam', health_18: '18-month medical exam', health_30: '30-month medical exam', arc_expiry: 'ARC validity', passport_expiry: 'Passport validity' },
  tl: { entry_notification: 'Abiso ng pagdating', entry_health: 'Medical exam pagdating', permit_apply: 'Aplikasyon ng employment permit', arc_apply: 'Aplikasyon ng ARC', health_6: 'Medical exam sa ika-6 na buwan', health_18: 'Medical exam sa ika-18 buwan', health_30: 'Medical exam sa ika-30 buwan', arc_expiry: 'Bisa ng ARC', passport_expiry: 'Bisa ng pasaporte' },
};
export function postArrivalMessage(language, { workerName, kind, dueOn, daysLeft, overdue }) {
  const days = Math.abs(daysLeft);
  if (language === 'en') return `⏰ ${NAMES.en[kind]}\n${workerName}: due ${dueOn} (${overdue ? `${days} day(s) overdue` : `${days} day(s) left`}).`;
  if (language === 'tl') return `⏰ ${NAMES.tl[kind]}\n${workerName}: takdang petsa ${dueOn} (${overdue ? `${days} araw nang lampas` : `${days} araw na lang`}).`;
  return `⏰ ${POST_ARRIVAL_LABELS[kind][overdue ? 'overdue' : 'upcoming']}\n${workerName}：期限 ${dueOn}（${overdue ? `逾期 ${days} 天` : `剩 ${days} 天`}）。`;
}

export const POST_ARRIVAL_EN = {
  '入國通報期限將到': 'Entry notification due soon', '入國通報已逾期': 'Entry notification overdue',
  '入國健檢期限將到': 'Arrival medical exam due soon', '入國健檢已逾期': 'Arrival medical exam overdue',
  '聘僱許可申請期限將到': 'Employment permit application due soon', '聘僱許可申請已逾期': 'Employment permit application overdue',
  '居留證申請期限將到': 'ARC application due soon', '居留證申請已逾期': 'ARC application overdue',
  '6 個月定期健檢': '6-month medical exam', '6 個月定期健檢已逾期': '6-month medical exam overdue',
  '18 個月定期健檢': '18-month medical exam', '18 個月定期健檢已逾期': '18-month medical exam overdue',
  '30 個月定期健檢': '30-month medical exam', '30 個月定期健檢已逾期': '30-month medical exam overdue',
  '居留證即將到期': 'ARC expiring soon', '居留證已到期': 'ARC expired',
  '護照即將到期': 'Passport expiring soon', '護照已到期': 'Passport expired',
  '在台工作者管理': 'Workers in Taiwan',
  '聘僱許可申請': 'Employment permit application', '聘僱許可工作起始日': 'Employment permit work start date',
  '居留證到期日': 'ARC expiry date', '護照到期日': 'Passport expiry date',
  '聘僱許可申請日期': 'Employment permit application date', '工作起始日期': 'Work start date',
  '健檢日期': 'Medical exam date', '到期日期': 'Expiry date',
  '自聘僱許可生效日（工作起始日）起滿 6、18、30 個月之日前後 30 日內完成。': 'Complete within 30 days before or after months 6, 18 and 30, counted from the employment permit start date (work start date).',
};
