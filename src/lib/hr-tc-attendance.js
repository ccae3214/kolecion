// 出席記錄與結業證書（第 16 項）的純函式：不碰資料庫，後端、畫面與測試共用。
//
// 出席狀態：present 出席／absent 缺席／late 遲到／leave 請假。
// 出席率 =（出席＋遲到）÷（出席＋缺席＋遲到）；請假是核准缺席，不計入分母，
// 避免請假學員被出席率警告誤傷。完全沒有可計紀錄（舊班別未點名）出席率為 null，
// 結訓證據不因此警告（舊資料相容、不擋結訓）。

export const ATTENDANCE_STATUSES = ['present', 'absent', 'late', 'leave'];
export const ATTENDANCE_STATUS_ZH = { present: '出席', absent: '缺席', late: '遲到', leave: '請假' };

// counts：{ present, absent, late, leave, days }（或 SQL 聚合的同名欄位；days＝點名覆蓋天數，
// 第二輪第 11 項顯示用，沒給時以 sessions 代替下限 0——舊呼叫端不帶 days 不會誤報）。
// 回傳 { present, absent, late, leave, sessions, attended, days, percent }；
// sessions 是計入分母的堂數（不含請假），percent 無紀錄時為 null。
export function attendanceSummary(counts = {}) {
  const n = key => Math.max(0, Number(counts?.[key]) || 0);
  const present = n('present'), absent = n('absent'), late = n('late'), leave = n('leave');
  const sessions = present + absent + late;
  const attended = present + late;
  return {
    present, absent, late, leave, sessions, attended, days: n('days'),
    percent: sessions ? Math.round((attended / sessions) * 100) : null,
  };
}

// 由出席紀錄列（{ status }）彙總，與 attendanceSummary 同形狀。
export function attendanceSummaryOfRows(rows = []) {
  const counts = { present: 0, absent: 0, late: 0, leave: 0 };
  for (const row of rows || []) if (Object.hasOwn(counts, row?.status)) counts[row.status] += 1;
  return attendanceSummary(counts);
}

// 點名送出驗證：records 必須是非空陣列、每筆 workerId 為正整數、status 合法、
// 同一學員不可重複；是否為該班已報名學員由後端查資料庫確認。
// 回傳 { records: [{ workerId, status }] } 或 { error }。
export function validateAttendanceRecords(body) {
  const list = body?.records;
  if (!Array.isArray(list) || !list.length) return { error: '請至少勾選一位學員的出席狀態。' };
  if (list.length > 500) return { error: '一次點名的人數過多，請分批送出。' };
  const seen = new Set();
  const records = [];
  for (const item of list) {
    const workerId = Number(item?.workerId);
    if (!Number.isInteger(workerId) || workerId <= 0) return { error: '出席名單格式不正確。' };
    if (!ATTENDANCE_STATUSES.includes(item?.status)) return { error: '出席狀態不正確（出席／缺席／遲到／請假）。' };
    if (seen.has(workerId)) return { error: '出席名單有重複的學員。' };
    seen.add(workerId);
    records.push({ workerId, status: item.status });
  }
  return { records };
}

// 點名日期必須落在班別期間內：訓練開始日～訓練結束日（有考證日則延到考證日，
// 考證當天也要能點名）。日期皆為 YYYY-MM-DD 字串。
export function attendanceDateInRange({ date, startDate, endDate, examDate } = {}) {
  const d = String(date || '').slice(0, 10);
  const start = String(startDate || '').slice(0, 10);
  const end = [String(endDate || '').slice(0, 10), String(examDate || '').slice(0, 10)].filter(Boolean).sort().at(-1) || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !start || !end) return false;
  return d >= start && d <= end;
}

// 結業證書發證資格：班別訓練結束日已過（結訓），或個人取證紀錄已取得
// （第二輪第 13 項：改讀個人紀錄單一事實來源，不再讀批次舊證據；
// 提早取證者也可領結業證書，已更正撤銷者不會再因批次 issued 被放行）。
// batchIssued 為舊參數名相容別名。學習證據／出席率未達標只警告確認、不硬擋發證。
export function certificateEligibility({ endDate, today, recordObtained = false, batchIssued = false } = {}) {
  const end = String(endDate || '').slice(0, 10);
  const now = String(today || '').slice(0, 10);
  if (recordObtained || batchIssued) return { ok: true, reason: 'record_obtained' };
  if (end && now && end < now) return { ok: true, reason: 'class_finished' };
  return { ok: false, reason: 'class_not_finished' };
}

// 結業證書編號：TC-{中心id}-{西元年}-{流水號4碼}，例如 TC-12-2026-0007。
// 流水號由後端在交易內以 advisory lock 依中心＋年份遞增，資料庫另有
// UNIQUE(center_id, certificate_no) 防重複；同一報名只發一張（UNIQUE enrollment_id），
// 重複按發證回傳既有證書、不換號。
export function completionCertificateNo({ centerId, year, serial }) {
  const y = Number(year);
  const s = Number(serial);
  if (!Number.isInteger(Number(centerId)) || Number(centerId) <= 0) return '';
  if (!Number.isInteger(y) || y < 2000 || y > 9999) return '';
  if (!Number.isInteger(s) || s <= 0) return '';
  return `TC-${Number(centerId)}-${y}-${String(s).padStart(4, '0')}`;
}
