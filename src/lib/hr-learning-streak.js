// 連續學習天數與徽章：學習活動（單元完成、測驗、字卡複習）任一發生算一天，以台北日期計算。
export const taipeiDate = (value = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));

export function learningStreak(dates = [], today = taipeiDate()) {
  const days = new Set(dates.filter(Boolean).map(d => String(d).slice(0, 10)));
  const cursor = new Date(`${today}T00:00:00Z`);
  if (!days.has(today)) cursor.setUTCDate(cursor.getUTCDate() - 1);
  let streak = 0;
  while (days.has(cursor.toISOString().slice(0, 10))) { streak++; cursor.setUTCDate(cursor.getUTCDate() - 1); }
  return streak;
}

export const BADGES = [
  { id: 'first-unit', zh: '完成第一個單元', en: 'First unit done', tl: 'Unang yunit tapos', test: s => s.completedUnits >= 1 },
  { id: 'streak-3', zh: '連續學習 3 天', en: '3-day streak', tl: '3 araw na sunod-sunod', test: s => s.streak >= 3 },
  { id: 'streak-7', zh: '連續學習 7 天', en: '7-day streak', tl: '7 araw na sunod-sunod', test: s => s.streak >= 7 },
  { id: 'streak-14', zh: '連續學習 14 天', en: '14-day streak', tl: '14 araw na sunod-sunod', test: s => s.streak >= 14 },
  { id: 'known-100', zh: '字卡已會 100 張', en: '100 words known', tl: '100 salitang alam na', test: s => s.knownCards >= 100 },
  { id: 'known-300', zh: '字卡已會 300 張', en: '300 words known', tl: '300 salitang alam na', test: s => s.knownCards >= 300 },
  { id: 'all-units', zh: '全部單元完成', en: 'All units done', tl: 'Lahat ng yunit tapos', test: s => s.totalUnits > 0 && s.completedUnits >= s.totalUnits },
];
export const earnedBadges = stats => BADGES.filter(b => b.test(stats)).map(({ id, zh, en, tl }) => ({ id, zh, en, tl }));

export function isLagging({ total, done, lastActivity }, now = new Date()) {
  if (!total || done >= total) return false;
  if (!lastActivity) return true;
  return now - new Date(lastActivity) >= 7 * 86400000;
}
