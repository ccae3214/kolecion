// 資料保留政策（第四輪第 16 項）：收件匣／操作紀錄／聊天／log 訂保留期，
// 每月清理一次。以前這些表只增不減（job 紀錄另有一支寫死的 90 天刪除）。
//
// 原則（保守）：
//   - 保留期常數集中在 RETENTION_POLICY，一處可調；天數是決策點，
//     調整前先確認法遵與查核需求（仲介文件資料依法保存 5 年，
//     操作紀錄比照 5 年；聊天是爭議證據，留 3 年）。
//   - 絕不刪進行中案件相關資料：案件活動、案件聊天室、工作者／雇主紀錄、
//     案件費用提醒都加「無進行中案件」守衛。
//   - 只清明確過期且無關聯者：待寄通知、處理中 webhook、未讀收件匣
//     （較長保留期）都不在短保留期內被清。
//   - 第一次執行只標記／計數（dry-run），30 天後的下一次月度執行才真的刪，
//     讓管理員有一個月在系統狀態頁看到將清多少；HR_RETENTION_DRY_RUN=1
//     可隨時強制只計數，HR_DATA_RETENTION=off 停用整個 job。
//   - 每表每輪刪除有上限，避免一次大刪鎖表；執行結果記 hr_job_runs。
// 本檔只放政策與純函式／SQL 組裝，不 import pool。

export const RETENTION_INTERVAL_DAYS = 30;
export const RETENTION_BATCH_LIMIT = 5000; // 每表每輪上限
export const RETENTION_TOTAL_LIMIT = 50000; // 每輪總上限

// key 同時是系統狀態頁的顯示鍵；days 是保留天數（超過才可清）。
// where 是額外守衛（引用表別名 t），timeColumn 是判斷過期的時間欄。
export const RETENTION_POLICY = [
  // 收件匣：已讀 180 天；未讀留 365 天（沒看過的通知不急著刪）。
  { key: 'inbox_read', table: 'hr_inbox_notifications', days: 180, timeColumn: 'created_at', where: 't.read_at IS NOT NULL' },
  { key: 'inbox_unread', table: 'hr_inbox_notifications', days: 365, timeColumn: 'created_at', where: 't.read_at IS NULL' },
  // 操作紀錄五套＋案件活動：比照文件資料保存 5 年。
  { key: 'admin_audit', table: 'hr_admin_audit_log', days: 1825, timeColumn: 'created_at' },
  { key: 'agency_audit', table: 'hr_agency_audit_log', days: 1825, timeColumn: 'created_at' },
  { key: 'tc_audit', table: 'hr_tc_audit_log', days: 1825, timeColumn: 'created_at' },
  { key: 'worker_log', table: 'hr_worker_activity_log', days: 1825, timeColumn: 'created_at',
    where: "NOT EXISTS (SELECT 1 FROM hr_cases c WHERE c.worker_id=t.worker_id AND c.status<>'closed')" },
  { key: 'employer_log', table: 'hr_employer_activity_log', days: 1825, timeColumn: 'created_at',
    where: "NOT EXISTS (SELECT 1 FROM hr_cases c WHERE c.employer_id=t.employer_id AND c.status<>'closed')" },
  { key: 'case_activity', table: 'hr_case_activity', days: 1825, timeColumn: 'created_at',
    where: "EXISTS (SELECT 1 FROM hr_cases c WHERE c.id=t.case_id AND c.status='closed')" },
  // 聊天：3 年；案件房只清已結案案件；每房保留最新一則（房間不變空殼）。
  { key: 'chat_messages', table: 'hr_chat_messages', days: 1095, timeColumn: 'created_at',
    where: `EXISTS (SELECT 1 FROM hr_chat_rooms r LEFT JOIN hr_cases c ON c.id=r.case_id
        WHERE r.id=t.room_id AND (r.room_type<>'case' OR c.status='closed'))
      AND t.id < (SELECT MAX(m2.id) FROM hr_chat_messages m2 WHERE m2.room_id=t.room_id)` },
  // 系統 log：job 執行紀錄 180 天（不刪執行中）；通知 outbox 已寄／取消 180 天、
  // 失敗 365 天（待寄／重試／寄送中永遠不刪）。
  { key: 'job_runs', table: 'hr_job_runs', days: 180, timeColumn: 'started_at', where: "t.status<>'running'" },
  { key: 'outbox_sent', table: 'hr_notification_outbox', days: 180, timeColumn: 'updated_at', where: "t.status IN ('sent','cancelled')" },
  { key: 'outbox_failed', table: 'hr_notification_outbox', days: 365, timeColumn: 'updated_at', where: "t.status='failed'" },
  // 提醒防重複 log：過期提醒不會因刪 log 而重寄（提醒窗口早已過），留 1 年；
  // 事件／警示冷卻 log 留 2 年，避免同事件被重新觸發時重複通知。
  { key: 'expiry_reminder_log', table: 'hr_expiry_reminder_log', days: 365, timeColumn: 'sent_at' },
  { key: 'schedule_reminder_log', table: 'hr_schedule_reminder_log', days: 365, timeColumn: 'sent_at' },
  { key: 'tc_reminder_log', table: 'hr_tc_reminder_log', days: 365, timeColumn: 'sent_at' },
  { key: 'case_fee_reminder_log', table: 'hr_case_fee_reminder_log', days: 730, timeColumn: 'sent_at',
    where: `NOT EXISTS (SELECT 1 FROM hr_case_fees f JOIN hr_cases c ON c.id=f.case_id
        WHERE f.id=t.fee_id AND c.status<>'closed')` },
  { key: 'event_notice_log', table: 'hr_event_notice_log', days: 730, timeColumn: 'last_sent_at' },
  { key: 'tc_agency_alert_log', table: 'hr_tc_agency_alert_log', days: 730, timeColumn: 'last_sent_at' },
  // LINE webhook 事件（除錯用）90 天，處理中的不刪；
  // 文件 OCR 檢查結果含護照擷取資料，完成／失敗留 365 天。
  { key: 'line_webhook_events', table: 'hr_line_webhook_events', days: 90, timeColumn: 'received_at', where: "t.status<>'processing'" },
  { key: 'document_checks', table: 'hr_document_checks', days: 365, timeColumn: 'updated_at', where: "t.status IN ('done','failed')" },
];

// 明確不清理（決策點，寫下來避免日後誤加）：
// 案件／工作者／雇主／文件／費用／取證／同意書等業務事實、階段里程碑防重複
// （hr_stage_notices，刪了會重發里程碑）、遷移水位與歷史、系統 meta。
export const RETENTION_EXCLUDED = [
  'hr_cases', 'hr_workers', 'hr_employers', 'hr_worker_documents',
  'hr_document_submissions', 'hr_case_fees', 'hr_tc_certification_records',
  'hr_worker_consents', 'hr_stage_notices', 'hr_migration_watermarks',
  'hr_migration_history', 'hr_system_meta', 'hr_agency_records',
];

const DAY_MS = 24 * 60 * 60 * 1000;

// 月度閘門：上次完成（計數或刪除）未滿 30 天就略過。
export function retentionDue(lastCompletedAt, now = new Date(), intervalDays = RETENTION_INTERVAL_DAYS) {
  if (!lastCompletedAt) return true;
  const last = new Date(lastCompletedAt).getTime();
  if (Number.isNaN(last)) return true;
  return now.getTime() - last >= intervalDays * DAY_MS;
}

// 刪除模式：第一次掃描只計數（標記），滿 30 天後才刪；
// env 強制 dry-run 時永遠只計數。回 'count' 或 'delete'。
export function retentionMode({ firstScanAt = null, now = new Date(), forceDryRun = false } = {}) {
  if (forceDryRun) return 'count';
  if (!firstScanAt) return 'count';
  const first = new Date(firstScanAt).getTime();
  if (Number.isNaN(first)) return 'count';
  return now.getTime() - first >= RETENTION_INTERVAL_DAYS * DAY_MS ? 'delete' : 'count';
}

const eligibleWhere = policy =>
  `t.${policy.timeColumn} < NOW() - ($1::int * INTERVAL '1 day')${policy.where ? ` AND (${policy.where})` : ''}`;

export function retentionCountSql(policy) {
  return `SELECT count(*)::int AS n FROM ${policy.table} t WHERE ${eligibleWhere(policy)}`;
}

// 有上限的刪除：ctid 子查詢限筆數（無主鍵的 log 表也適用）。
export function retentionDeleteSql(policy) {
  return `DELETE FROM ${policy.table} WHERE ctid IN (
    SELECT t.ctid FROM ${policy.table} t WHERE ${eligibleWhere(policy)}
    ORDER BY t.${policy.timeColumn} LIMIT $2)`;
}
