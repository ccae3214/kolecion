"use client";

import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { localeFor, copyFor } from '@/lib/language';
import styles from './HrSystemStatus.module.css';

// 系統狀態頁（第四輪第 12 項）：背景工作有沒有在跑、通知寄送佇列、遷移、
// 備份、OCR 佇列與一致性漂移，管理員一頁看。資料來自 /api/hr/system-status
//（後端只給系統管理者）。
const COPY = {
  zh: {
    title: '系統狀態',
    lead: '背景工作、通知佇列、遷移、備份、資料庫容量與資料一致性。失敗或數字異常時先看這裡。',
    refresh: '重新整理', loading: '讀取中…', fail: '無法讀取系統狀態，請稍後再試。',
    jobs: '背景工作', job: '工作', status: '最近狀態', lastRun: '最近執行', sent: '寄送／處理數',
    lastSuccess: '最近成功', lastFailure: '最近失敗', day: '24 小時（次／失敗／寄送）', never: '尚未執行',
    statusNames: { success: '成功', failed: '失敗', running: '執行中', skipped: '略過' },
    jobNames: {
      'startup-migrations': '啟動遷移', 'notification-outbox': '通知寄送重試', 'expiry-reminders': '到期提醒',
      'schedule-reminders': '行程提醒', 'tc-reminders': '訓練中心提醒', 'training-status': '訓練狀態同步',
      'document-checks': '文件 OCR 預檢', 'data-retention': '資料保留清理', 'drift-check': '一致性漂移每日檢查', 'backup-heartbeat': '備份心跳告警',
    },
    outbox: '通知寄送佇列（outbox）', pending: '待寄', retry: '待重試', processing: '寄送中',
    failed: '失敗（已放棄）', sent24h: '24 小時已寄', oldestWaiting: '最舊待寄',
    migrations: '遷移', lastMigration: '最近啟動遷移', watermarks: '一次性資料修正水位',
    watermarkKey: '項目', version: '版本', appliedAt: '套用時間', noWatermarks: '尚無水位紀錄。',
    backup: '備份', lastBackup: '最後備份時間', backupUnset: '未設定（系統沒有備份紀錄，請確認備份排程）',
    backupNoFile: '已設定備份位置，但找不到備份檔', backupSource: '來源',
    backupSources: { record: '備份腳本紀錄', env: '環境變數', directory: '備份資料夾' },
    backupSize: '備份大小', backupDuration: '備份耗時',
    database: '資料庫容量', databaseLead: '表大小含索引與 TOAST（pg_total_relation_size），加密檔案表合計不是純檔案內容大小。',
    dbTotal: '資料庫總大小', byteaTotal: '加密檔案表（BYTEA）合計', byteaShare: 'BYTEA 佔資料庫',
    largestTables: '最大資料表（Top 10）', byteaTables: '加密檔案表明細',
    tableName: '資料表', tableSize: '大小', share: '佔比',
    byteaIncomplete: '部分加密檔案表尚未建立，合計不完整。', tableMissing: '尚未建立', noTables: '尚無資料表。',
    byteaTableNames: {
      hr_document_files: '工作者文件', hr_chat_attachments: '聊天附件', hr_worker_photos: '履歷照片',
      hr_employer_documents: '雇主文件', hr_agency_records: '機構紀錄', hr_agency_certificates: '機構證照',
    },
    ocr: '文件 OCR 佇列', ocrPending: '待處理', ocrRunning: '處理中', ocrFailed: '失敗',
    ocrDone24h: '24 小時完成', oldestPending: '最舊待處理',
    drift: '一致性漂移（應為 0）', driftLead: '依業務規則不該存在的資料組合；大於 0 時需要人工確認，不會自動修改。',
    driftNames: {
      closed_not_arrived: '已結案但工作者未入境', completed_stage_not_arrived: '階段已完成但未入境且未結案',
      passed_without_case: '已錄用但沒有案件', order_filled_below_headcount: '需求單已額滿但錄用人數不足',
      order_open_at_headcount: '需求單媒合中但錄用人數已滿', certified_without_record: '訓練狀態已取證但無取證紀錄',
      member_worker_active_mismatch: '會員與工作者啟用狀態不一致',
      step_projection_drift: '進行中案件步驟投影與工作者層不一致', step_projection_missing: '工作者層有步驟但案件投影缺列',
      health_projection_drift: '進行中案件體檢／訓練狀態與工作者層不一致',
    },
    registry: '版本化遷移註冊表', expectedVersion: '預期版本', registryState: '狀態',
    registryStates: { applied: '已套用', outdated: '版本落後', pending: '待套用' },
    history: '遷移套用歷史（最近 50 筆）', noHistory: '尚無遷移歷史。', detail: '明細', duration: '耗時（毫秒）',
    retention: '資料保留政策', retentionLead: '收件匣／操作紀錄／聊天／log 的保留期，每月清理一次；第一次只計數，30 天後才刪除。進行中案件相關資料永遠不刪。',
    retentionTable: '資料表', retentionDays: '保留天數', firstScan: '首次掃描（只計數）', lastRetention: '上次清理完成',
    retentionMode: '目前模式', retentionModes: { count: '只計數（尚未刪除）', delete: '刪除已過期' },
    retentionNever: '尚未執行', daysUnit: '天',
    driftLastCheck: '最近每日檢查', driftNever: '每日檢查尚未執行', driftTotal: '總漂移',
    auditFailures: '操作紀錄寫入失敗（累計，應為 0）',
    auditLead: '五套操作紀錄寫入失敗的累計次數；大於 0 代表紀錄有缺段，需要查 log。',
    auditNames: { admin: '系統管理員操作紀錄', agency: '仲介機構操作紀錄', training_center: '訓練中心操作紀錄', worker: '工作者操作紀錄', employer: '雇主操作紀錄' },
    auditLast: '最後失敗',
    docVersions: '文件舊版本盤點（dry-run，只盤點不刪除）',
    docVersionsLead: '被取代舊版＝同一文件要求下非最新版、且未核准（已退回或未審核就被新版取代）的版本。已核准舊版與最新版不列入。這裡只統計筆數與大小，不會刪除任何檔案；要不要清理、保留多久，之後再訂政策。',
    docSupersededCount: '被取代舊版筆數', docSupersededBytes: '被取代舊版大小',
    docSupersededShare: '佔文件總大小比例', docTotal: '文件總量（所有版本）',
    docReturned: '已退回', docUnreviewed: '未審核', docMissingFile: '其中無檔案列',
    docByYear: '依上傳年份分布（被取代舊版）', docYear: '年份', docCount: '筆數', docBytes: '大小',
    docNoSuperseded: '目前沒有被取代的舊版本。', versionsUnit: '版',
    unknown: '無法檢查', none: '—',
    sectionErrors: '以下區塊查詢失敗（不是無資料，請查 log）：',
  },
  en: {
    title: 'System status',
    lead: 'Background jobs, notification queue, migrations, backup, database capacity and data consistency. Check here first when something fails.',
    refresh: 'Refresh', loading: 'Loading…', fail: 'Unable to load system status. Please try again later.',
    jobs: 'Background jobs', job: 'Job', status: 'Latest status', lastRun: 'Last run', sent: 'Sent / processed',
    lastSuccess: 'Last success', lastFailure: 'Last failure', day: '24h (runs / failures / sent)', never: 'Never run',
    statusNames: { success: 'Success', failed: 'Failed', running: 'Running', skipped: 'Skipped' },
    jobNames: {
      'startup-migrations': 'Startup migrations', 'notification-outbox': 'Notification retry', 'expiry-reminders': 'Expiry reminders',
      'schedule-reminders': 'Schedule reminders', 'tc-reminders': 'Training center reminders', 'training-status': 'Training status sync',
      'document-checks': 'Document OCR checks', 'data-retention': 'Data retention cleanup', 'drift-check': 'Daily consistency drift check', 'backup-heartbeat': 'Backup heartbeat alert',
    },
    outbox: 'Notification queue (outbox)', pending: 'Pending', retry: 'Waiting to retry', processing: 'Sending',
    failed: 'Failed (given up)', sent24h: 'Sent in 24h', oldestWaiting: 'Oldest waiting',
    migrations: 'Migrations', lastMigration: 'Latest startup migration', watermarks: 'One-time data-fix watermarks',
    watermarkKey: 'Item', version: 'Version', appliedAt: 'Applied at', noWatermarks: 'No watermark records yet.',
    backup: 'Backup', lastBackup: 'Last backup time', backupUnset: 'Not set up (no backup record; check the backup schedule)',
    backupNoFile: 'Backup location is set but no backup file was found', backupSource: 'Source',
    backupSources: { record: 'Backup script record', env: 'Environment variable', directory: 'Backup folder' },
    backupSize: 'Backup size', backupDuration: 'Backup duration',
    database: 'Database capacity', databaseLead: 'Table sizes include indexes and TOAST (pg_total_relation_size); the encrypted-file table total is not pure file content size.',
    dbTotal: 'Total database size', byteaTotal: 'Encrypted-file tables (BYTEA) total', byteaShare: 'BYTEA share of database',
    largestTables: 'Largest tables (Top 10)', byteaTables: 'Encrypted-file tables',
    tableName: 'Table', tableSize: 'Size', share: 'Share',
    byteaIncomplete: 'Some encrypted-file tables are not created yet, so the total is incomplete.', tableMissing: 'Not created yet', noTables: 'No tables yet.',
    byteaTableNames: {
      hr_document_files: 'Worker documents', hr_chat_attachments: 'Chat attachments', hr_worker_photos: 'Resume photos',
      hr_employer_documents: 'Employer documents', hr_agency_records: 'Agency records', hr_agency_certificates: 'Agency certificates',
    },
    ocr: 'Document OCR queue', ocrPending: 'Pending', ocrRunning: 'Running', ocrFailed: 'Failed',
    ocrDone24h: 'Done in 24h', oldestPending: 'Oldest pending',
    drift: 'Consistency drift (should be 0)', driftLead: 'Data combinations that should not exist under the business rules. Anything above 0 needs a human check; nothing is auto-fixed.',
    driftNames: {
      closed_not_arrived: 'Closed cases where the worker has not arrived', completed_stage_not_arrived: 'Completed stage, not arrived, not closed',
      passed_without_case: 'Hired candidates without a case', order_filled_below_headcount: 'Filled orders below headcount',
      order_open_at_headcount: 'Open orders already at headcount', certified_without_record: 'Certified status without a certification record',
      member_worker_active_mismatch: 'Member and worker active states differ',
      step_projection_drift: 'Open-case step projection differs from worker record', step_projection_missing: 'Worker step without case projection row',
      health_projection_drift: 'Open-case medical/training status differs from worker record',
    },
    registry: 'Versioned migration registry', expectedVersion: 'Expected version', registryState: 'State',
    registryStates: { applied: 'Applied', outdated: 'Outdated', pending: 'Pending' },
    history: 'Migration history (latest 50)', noHistory: 'No migration history yet.', detail: 'Detail', duration: 'Duration (ms)',
    retention: 'Data retention policy', retentionLead: 'Retention for inbox, audit logs, chat and system logs, cleaned monthly. The first run only counts; deletion starts 30 days later. Data tied to open cases is never deleted.',
    retentionTable: 'Table', retentionDays: 'Retention days', firstScan: 'First scan (count only)', lastRetention: 'Last cleanup finished',
    retentionMode: 'Current mode', retentionModes: { count: 'Count only (nothing deleted yet)', delete: 'Deleting expired data' },
    retentionNever: 'Not run yet', daysUnit: 'days',
    driftLastCheck: 'Latest daily check', driftNever: 'Daily check has not run yet', driftTotal: 'total drift',
    auditFailures: 'Audit log write failures (cumulative, should be 0)',
    auditLead: 'Cumulative write failures across the five audit logs. Above 0 means records are missing; check the logs.',
    auditNames: { admin: 'System admin audit log', agency: 'Agency audit log', training_center: 'Training center audit log', worker: 'Worker activity log', employer: 'Employer activity log' },
    auditLast: 'last failure',
    docVersions: 'Superseded document versions (dry-run, inventory only — nothing is deleted)',
    docVersionsLead: 'A superseded version is not the latest version of its document requirement and was never approved (returned, or replaced before review). Approved older versions and the latest version are excluded. This only counts versions and bytes; no file is deleted. Whether to clean up, and how long to keep versions, is a policy decision for later.',
    docSupersededCount: 'Superseded versions', docSupersededBytes: 'Superseded size',
    docSupersededShare: 'Share of total document size', docTotal: 'All document versions',
    docReturned: 'returned', docUnreviewed: 'never reviewed', docMissingFile: 'without a file row',
    docByYear: 'Superseded versions by upload year', docYear: 'Year', docCount: 'Versions', docBytes: 'Size',
    docNoSuperseded: 'No superseded versions right now.', versionsUnit: 'versions',
    unknown: 'Could not check', none: '—',
    sectionErrors: 'These sections failed to load (not empty data; check the logs):',
  },
  tl: {
    title: 'Status ng system',
    lead: 'Background jobs, pila ng notification, migrations, backup, kapasidad ng database at consistency ng data. Dito muna tingnan kapag may pumalya.',
    refresh: 'I-refresh', loading: 'Naglo-load…', fail: 'Hindi ma-load ang status ng system. Subukan ulit mamaya.',
    jobs: 'Background jobs', job: 'Job', status: 'Pinakabagong status', lastRun: 'Huling takbo', sent: 'Naipadala / naproseso',
    lastSuccess: 'Huling tagumpay', lastFailure: 'Huling pagkabigo', day: '24 oras (takbo / bigo / padala)', never: 'Hindi pa tumatakbo',
    statusNames: { success: 'Tagumpay', failed: 'Bigo', running: 'Tumatakbo', skipped: 'Nilaktawan' },
    jobNames: {
      'startup-migrations': 'Startup migrations', 'notification-outbox': 'Notification retry', 'expiry-reminders': 'Expiry reminders',
      'schedule-reminders': 'Schedule reminders', 'tc-reminders': 'Training center reminders', 'training-status': 'Training status sync',
      'document-checks': 'Document OCR checks', 'data-retention': 'Data retention cleanup', 'drift-check': 'Araw-araw na drift check', 'backup-heartbeat': 'Backup heartbeat alert',
    },
    outbox: 'Pila ng notification (outbox)', pending: 'Naghihintay', retry: 'Magre-retry', processing: 'Ipinapadala',
    failed: 'Bigo (sinukuan na)', sent24h: 'Naipadala sa 24 oras', oldestWaiting: 'Pinakalumang naghihintay',
    migrations: 'Migrations', lastMigration: 'Pinakabagong startup migration', watermarks: 'Watermarks ng one-time data fix',
    watermarkKey: 'Item', version: 'Bersyon', appliedAt: 'Inilapat noong', noWatermarks: 'Wala pang watermark record.',
    backup: 'Backup', lastBackup: 'Oras ng huling backup', backupUnset: 'Hindi naka-set up (walang backup record; tingnan ang backup schedule)',
    backupNoFile: 'Naka-set ang backup location pero walang nakitang backup file', backupSource: 'Pinagmulan',
    backupSources: { record: 'Record ng backup script', env: 'Environment variable', directory: 'Backup folder' },
    backupSize: 'Laki ng backup', backupDuration: 'Tagal ng backup',
    database: 'Kapasidad ng database', databaseLead: 'Kasama sa laki ng table ang indexes at TOAST (pg_total_relation_size); ang kabuuan ng encrypted-file tables ay hindi purong laki ng file content.',
    dbTotal: 'Kabuuang laki ng database', byteaTotal: 'Kabuuan ng encrypted-file tables (BYTEA)', byteaShare: 'Bahagi ng BYTEA sa database',
    largestTables: 'Pinakamalalaking table (Top 10)', byteaTables: 'Encrypted-file tables',
    tableName: 'Table', tableSize: 'Laki', share: 'Bahagi',
    byteaIncomplete: 'May encrypted-file tables na hindi pa nagagawa, kaya hindi kumpleto ang kabuuan.', tableMissing: 'Hindi pa nagagawa', noTables: 'Wala pang table.',
    byteaTableNames: {
      hr_document_files: 'Dokumento ng worker', hr_chat_attachments: 'Chat attachments', hr_worker_photos: 'Larawan sa resume',
      hr_employer_documents: 'Dokumento ng employer', hr_agency_records: 'Record ng agency', hr_agency_certificates: 'Sertipiko ng agency',
    },
    ocr: 'Pila ng document OCR', ocrPending: 'Naghihintay', ocrRunning: 'Pinoproseso', ocrFailed: 'Bigo',
    ocrDone24h: 'Natapos sa 24 oras', oldestPending: 'Pinakalumang naghihintay',
    drift: 'Consistency drift (dapat 0)', driftLead: 'Mga kombinasyon ng data na hindi dapat umiral ayon sa business rules. Kapag higit sa 0, kailangang suriin ng tao; walang awtomatikong inaayos.',
    driftNames: {
      closed_not_arrived: 'Saradong kaso pero hindi pa dumating ang worker', completed_stage_not_arrived: 'Completed stage, hindi pa dumating, hindi sarado',
      passed_without_case: 'Natanggap na kandidato na walang kaso', order_filled_below_headcount: 'Filled na order pero kulang ang natanggap',
      order_open_at_headcount: 'Open na order pero puno na ang natanggap', certified_without_record: 'Certified status na walang certification record',
      member_worker_active_mismatch: 'Hindi tugma ang active state ng member at worker',
      step_projection_drift: 'Hindi tugma ang step projection ng open case sa worker record', step_projection_missing: 'May worker step pero walang case projection row',
      health_projection_drift: 'Hindi tugma ang medical/training status ng open case sa worker record',
    },
    registry: 'Registry ng versioned migrations', expectedVersion: 'Inaasahang bersyon', registryState: 'Status',
    registryStates: { applied: 'Na-apply na', outdated: 'Luma ang bersyon', pending: 'Naghihintay' },
    history: 'Kasaysayan ng migrations (pinakabagong 50)', noHistory: 'Wala pang migration history.', detail: 'Detalye', duration: 'Tagal (ms)',
    retention: 'Patakaran sa data retention', retentionLead: 'Retention ng inbox, audit logs, chat at system logs; nililinis buwan-buwan. Sa unang takbo, bibilangin lang; magsisimula ang pag-delete pagkalipas ng 30 araw. Hindi kailanman binubura ang data ng open cases.',
    retentionTable: 'Table', retentionDays: 'Araw ng retention', firstScan: 'Unang scan (bilang lang)', lastRetention: 'Huling natapos na paglilinis',
    retentionMode: 'Kasalukuyang mode', retentionModes: { count: 'Bilang lang (wala pang binubura)', delete: 'Nagbubura ng expired na data' },
    retentionNever: 'Hindi pa tumatakbo', daysUnit: 'araw',
    driftLastCheck: 'Pinakabagong araw-araw na check', driftNever: 'Hindi pa tumatakbo ang araw-araw na check', driftTotal: 'kabuuang drift',
    auditFailures: 'Bigo sa pagsulat ng audit log (kabuuan, dapat 0)',
    auditLead: 'Kabuuang bigo sa pagsulat sa limang audit log. Kapag higit sa 0, may nawawalang record; tingnan ang logs.',
    auditNames: { admin: 'Audit log ng system admin', agency: 'Audit log ng agency', training_center: 'Audit log ng training center', worker: 'Activity log ng worker', employer: 'Activity log ng employer' },
    auditLast: 'huling bigo',
    docVersions: 'Imbentaryo ng lumang bersyon ng dokumento (dry-run, bilang lang — walang binubura)',
    docVersionsLead: 'Ang superseded na bersyon ay hindi pinakabago sa requirement nito at hindi naaprubahan (ibinalik, o napalitan bago ma-review). Hindi kasama ang naaprubahang lumang bersyon at ang pinakabago. Binibilang lang dito ang bersyon at laki; walang file na binubura. Ang desisyon kung lilinisin at gaano katagal itatago ay gagawin pa lang.',
    docSupersededCount: 'Superseded na bersyon', docSupersededBytes: 'Laki ng superseded',
    docSupersededShare: 'Bahagi ng kabuuang laki ng dokumento', docTotal: 'Lahat ng bersyon ng dokumento',
    docReturned: 'ibinalik', docUnreviewed: 'hindi na-review', docMissingFile: 'walang file row',
    docByYear: 'Superseded na bersyon ayon sa taon ng upload', docYear: 'Taon', docCount: 'Bersyon', docBytes: 'Laki',
    docNoSuperseded: 'Walang superseded na bersyon ngayon.', versionsUnit: 'bersyon',
    unknown: 'Hindi masuri', none: '—',
    sectionErrors: 'Nabigo ang mga seksyong ito (hindi walang data; tingnan ang logs):',
  },
};

const timeText = (value, lang) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(localeFor(lang), { hour12: false, timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
};

const badgeClass = status => (status === 'success' ? styles.ok : status === 'failed' ? styles.bad : status === 'running' ? styles.warn : '');

// 容量顯示：null（無來源／表未建）一律回 null，呼叫端顯示「—」，不顯示 0 冒充。
const formatBytes = value => {
  if (value == null || !Number.isFinite(Number(value))) return null;
  const bytes = Number(value);
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
  const text = unit === 0 ? String(Math.round(size)) : size.toFixed(size >= 100 ? 0 : size >= 10 ? 1 : 2);
  return `${text} ${units[unit]}`;
};
const formatPercent = value => {
  if (value == null || !Number.isFinite(Number(value))) return null;
  const percent = Number(value);
  return `${percent < 1 ? percent.toFixed(2) : percent.toFixed(1)}%`;
};
const formatDuration = value => {
  if (value == null || !Number.isFinite(Number(value))) return null;
  const ms = Number(value);
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}min`;
};

// 文件大小顯示（盤點 dry-run）：bytes 換算 KB／MB／GB，取一位小數。
const formatBytes = value => {
  if (value == null) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = Number(value);
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
  return `${unit === 0 ? size : size.toFixed(1)} ${units[unit]}`;
};

function StatCard({ value, label, sub, alert = false }) {
  return <div className={styles.card}>
    <strong className={alert && value > 0 ? styles.alert : undefined}>{value ?? '—'}</strong>
    <span>{label}</span>
    {sub && <small>{sub}</small>}
  </div>;
}

export default function HrSystemStatus() {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [data, setData] = useState(null);
  const [state, setState] = useState('loading');

  const load = useCallback(async () => {
    setState(prev => (prev === 'ready' ? 'refreshing' : 'loading'));
    try {
      const response = await fetch('/api/hr/system-status', { cache: 'no-store' });
      if (!response.ok) throw new Error('load_failed');
      setData(await response.json());
      setState('ready');
    } catch {
      setState('error');
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- 掛載時向伺服器載入系統狀態，需在 effect 內更新 state
  useEffect(() => { load(); }, [load]);

  const time = value => timeText(value, lang) || t.none;

  return <section className={styles.panel}>
    <div className={styles.header}>
      <div><h2>{t.title}</h2><p className={styles.lead}>{t.lead}</p></div>
      <button type="button" className={styles.refresh} onClick={load} disabled={state === 'loading' || state === 'refreshing'}>{t.refresh}</button>
    </div>
    <div className={styles.body}>
      {state === 'loading' && <p className={styles.empty}>{t.loading}</p>}
      {state === 'error' && <p className={styles.empty}>{t.fail}</p>}
      {data && <>
        {data.errors?.length > 0 && <p className={styles.empty}>{t.sectionErrors}{data.errors.join(', ')}</p>}
        <div className={styles.section}>
          <h3>{t.jobs}</h3>
          <div className={styles.tableWrap}><table className={styles.table}>
            <thead><tr><th>{t.job}</th><th>{t.status}</th><th>{t.lastRun}</th><th>{t.sent}</th><th>{t.lastSuccess}</th><th>{t.lastFailure}</th><th>{t.day}</th></tr></thead>
            <tbody>{(data.jobs || []).map(job => <tr key={job.name}>
              <td>{t.jobNames[job.name] || job.name}</td>
              <td>{job.status
                ? <span className={`${styles.badge} ${badgeClass(job.status)}`}>{t.statusNames[job.status] || job.status}</span>
                : <span className={styles.muted}>{t.never}</span>}
                {job.errorCode && <div className={styles.muted}>{job.errorCode}</div>}</td>
              <td>{time(job.lastRunAt)}</td>
              <td>{job.sentCount ?? t.none}</td>
              <td>{time(job.lastSuccessAt)}</td>
              <td>{time(job.lastFailureAt)}</td>
              <td>{job.runs24h} / {job.failures24h} / {job.sent24h}</td>
            </tr>)}</tbody>
          </table></div>
        </div>

        <div className={styles.section}>
          <h3>{t.outbox}</h3>
          {data.outbox ? <div className={styles.cards}>
            <StatCard value={data.outbox.pending} label={t.pending} sub={data.outbox.oldestWaitingAt ? `${t.oldestWaiting}: ${time(data.outbox.oldestWaitingAt)}` : null} />
            <StatCard value={data.outbox.retry} label={t.retry} />
            <StatCard value={data.outbox.processing} label={t.processing} />
            <StatCard value={data.outbox.failed} label={t.failed} alert />
            <StatCard value={data.outbox.sent24h} label={t.sent24h} />
          </div> : <p className={styles.empty}>{t.unknown}</p>}
        </div>

        <div className={styles.section}>
          <h3>{t.ocr}</h3>
          {data.ocr ? <div className={styles.cards}>
            <StatCard value={data.ocr.pending} label={t.ocrPending} sub={data.ocr.oldestPendingAt ? `${t.oldestPending}: ${time(data.ocr.oldestPendingAt)}` : null} />
            <StatCard value={data.ocr.running} label={t.ocrRunning} />
            <StatCard value={data.ocr.failed} label={t.ocrFailed} alert />
            <StatCard value={data.ocr.done24h} label={t.ocrDone24h} />
          </div> : <p className={styles.empty}>{t.unknown}</p>}
        </div>

        <div className={styles.section}>
          <h3>{t.backup}</h3>
          {data.backup?.lastBackupAt
            ? <p className={styles.empty}>{t.lastBackup}: <strong>{time(data.backup.lastBackupAt)}</strong>
              {data.backup.source && <> · {t.backupSource}: {t.backupSources[data.backup.source] || data.backup.source}</>}
              {data.backup.detail && <> · {data.backup.detail}</>}
              {' · '}{t.backupSize}: {formatBytes(data.backup.sizeBytes) || t.none}
              {' · '}{t.backupDuration}: {formatDuration(data.backup.durationMs) || t.none}</p>
            : <p className={`${styles.empty} ${styles.alert}`}>{data.backup?.configured ? t.backupNoFile : t.backupUnset}</p>}
        </div>

        <div className={styles.section}>
          <h3>{t.database}</h3>
          <p className={styles.lead} style={{ marginBottom: 8 }}>{t.databaseLead}</p>
          {data.database ? <>
            <div className={styles.cards}>
              <StatCard value={formatBytes(data.database.totalBytes)} label={t.dbTotal} />
              <StatCard value={formatBytes(data.database.bytea?.totalBytes)} label={t.byteaTotal}
                sub={data.database.bytea && !data.database.bytea.complete ? t.byteaIncomplete : null} />
              <StatCard value={formatPercent(data.database.bytea?.sharePercent)} label={t.byteaShare} />
            </div>
            <h3 style={{ marginTop: 14 }}>{t.largestTables}</h3>
            {data.database.largestTables?.length
              ? <div className={styles.tableWrap}><table className={styles.table}>
                <thead><tr><th>{t.tableName}</th><th>{t.tableSize}</th><th>{t.share}</th></tr></thead>
                <tbody>{data.database.largestTables.map(row => <tr key={row.table}>
                  <td className={styles.wrap}>{row.table}</td>
                  <td>{formatBytes(row.totalBytes) || t.none}</td>
                  <td>{formatPercent(row.sharePercent) || t.none}</td>
                </tr>)}</tbody>
              </table></div>
              : <p className={styles.empty}>{t.noTables}</p>}
            <h3 style={{ marginTop: 14 }}>{t.byteaTables}</h3>
            <div className={styles.tableWrap}><table className={styles.table}>
              <thead><tr><th>{t.tableName}</th><th>{t.tableSize}</th><th>{t.share}</th></tr></thead>
              <tbody>{(data.database.bytea?.tables || []).map(row => <tr key={row.table}>
                <td className={styles.wrap}>{t.byteaTableNames[row.table] || row.table}
                  <div className={styles.muted}>{row.table}</div></td>
                <td>{row.totalBytes == null
                  ? <span className={styles.muted}>{t.tableMissing}</span>
                  : formatBytes(row.totalBytes)}</td>
                <td>{formatPercent(row.sharePercent) || t.none}</td>
              </tr>)}</tbody>
            </table></div>
          </> : <p className={styles.empty}>{t.unknown}</p>}
        </div>

        <div className={styles.section}>
          <h3>{t.migrations}</h3>
          <p className={styles.empty}>{t.lastMigration}: {data.migrations?.lastRun
            ? <><span className={`${styles.badge} ${badgeClass(data.migrations.lastRun.status)}`}>{t.statusNames[data.migrations.lastRun.status] || data.migrations.lastRun.status}</span> {time(data.migrations.lastRun.startedAt)}{data.migrations.lastRun.errorCode && <> · {data.migrations.lastRun.errorCode}</>}</>
            : t.never}</p>
          <h3 style={{ marginTop: 14 }}>{t.watermarks}</h3>
          {data.migrations?.watermarks?.length
            ? <div className={styles.tableWrap}><table className={styles.table}>
              <thead><tr><th>{t.watermarkKey}</th><th>{t.version}</th><th>{t.appliedAt}</th></tr></thead>
              <tbody>{data.migrations.watermarks.map(row => <tr key={row.key}>
                <td className={styles.wrap}>{row.key}</td><td>{row.version}</td><td>{time(row.appliedAt)}</td>
              </tr>)}</tbody>
            </table></div>
            : <p className={styles.empty}>{t.noWatermarks}</p>}
          <h3 style={{ marginTop: 14 }}>{t.registry}</h3>
          <div className={styles.tableWrap}><table className={styles.table}>
            <thead><tr><th>{t.watermarkKey}</th><th>{t.expectedVersion}</th><th>{t.version}</th><th>{t.registryState}</th><th>{t.appliedAt}</th></tr></thead>
            <tbody>{(data.migrations?.registry || []).map(row => <tr key={row.key}>
              <td className={styles.wrap}>{row.key}</td><td>{row.expectedVersion}</td><td>{row.appliedVersion || t.none}</td>
              <td><span className={`${styles.badge} ${row.state === 'applied' ? styles.ok : styles.warn}`}>{t.registryStates[row.state] || row.state}</span></td>
              <td>{time(row.appliedAt)}</td>
            </tr>)}</tbody>
          </table></div>
          <h3 style={{ marginTop: 14 }}>{t.history}</h3>
          {data.migrations?.history?.length
            ? <div className={styles.tableWrap}><table className={styles.table}>
              <thead><tr><th>{t.watermarkKey}</th><th>{t.version}</th><th>{t.status}</th><th>{t.detail}</th><th>{t.duration}</th><th>{t.appliedAt}</th></tr></thead>
              <tbody>{data.migrations.history.map((row, index) => <tr key={`${row.key}-${index}`}>
                <td className={styles.wrap}>{row.key}</td><td>{row.version}</td>
                <td>{row.status === 'applied' ? t.registryStates.applied : t.statusNames.failed}</td>
                <td className={styles.wrap}>{row.detail || t.none}</td><td>{row.durationMs ?? t.none}</td><td>{time(row.appliedAt)}</td>
              </tr>)}</tbody>
            </table></div>
            : <p className={styles.empty}>{t.noHistory}</p>}
        </div>

        <div className={styles.section}>
          <h3>{t.retention}</h3>
          <p className={styles.lead} style={{ marginBottom: 8 }}>{t.retentionLead}</p>
          {data.retention ? <>
            <p className={styles.empty}>{t.firstScan}: {data.retention.firstScanAt ? time(data.retention.firstScanAt) : t.retentionNever}
              {' · '}{t.lastRetention}: {data.retention.lastCompletedAt ? time(data.retention.lastCompletedAt) : t.retentionNever}
              {' · '}{t.retentionMode}: {t.retentionModes[data.retention.mode] || data.retention.mode}</p>
            <div className={styles.tableWrap}><table className={styles.table}>
              <thead><tr><th>{t.retentionTable}</th><th>{t.retentionDays}</th></tr></thead>
              <tbody>{data.retention.policies.map(policy => <tr key={policy.key}>
                <td className={styles.wrap}>{policy.table} ({policy.key})</td>
                <td>{policy.days} {t.daysUnit}</td>
              </tr>)}</tbody>
            </table></div>
          </> : <p className={styles.empty}>{t.unknown}</p>}
        </div>

        <div className={styles.section}>
          <h3>{t.docVersions}</h3>
          <p className={styles.lead} style={{ marginBottom: 8 }}>{t.docVersionsLead}</p>
          {data.documentVersions ? <>
            <div className={styles.cards}>
              <StatCard value={data.documentVersions.supersededCount} label={t.docSupersededCount}
                sub={`${t.docReturned} ${data.documentVersions.supersededReturned} · ${t.docUnreviewed} ${data.documentVersions.supersededUnreviewed}${data.documentVersions.supersededMissingFile > 0 ? ` · ${t.docMissingFile} ${data.documentVersions.supersededMissingFile}` : ''}`} />
              <StatCard value={formatBytes(data.documentVersions.supersededBytes)} label={t.docSupersededBytes} />
              <StatCard value={data.documentVersions.supersededSharePercent == null ? t.none : `${data.documentVersions.supersededSharePercent}%`} label={t.docSupersededShare} />
              <StatCard value={formatBytes(data.documentVersions.totalBytes)} label={t.docTotal}
                sub={`${data.documentVersions.totalCount} ${t.versionsUnit}`} />
            </div>
            <h3 style={{ marginTop: 14 }}>{t.docByYear}</h3>
            {data.documentVersions.byYear?.length
              ? <div className={styles.tableWrap}><table className={styles.table}>
                <thead><tr><th>{t.docYear}</th><th>{t.docCount}</th><th>{t.docBytes}</th></tr></thead>
                <tbody>{data.documentVersions.byYear.map(row => <tr key={row.year}>
                  <td>{row.year}</td><td>{row.count}</td><td>{formatBytes(row.bytes)}</td>
                </tr>)}</tbody>
              </table></div>
              : <p className={styles.empty}>{t.docNoSuperseded}</p>}
          </> : <p className={styles.empty}>{t.unknown}</p>}
        </div>

        <div className={styles.section}>
          <h3>{t.drift}</h3>
          <p className={styles.lead} style={{ marginBottom: 8 }}>{t.driftLead}</p>
          <p className={styles.empty} style={{ marginBottom: 8 }}>{t.driftLastCheck}: {data.driftLastCheck
            ? <>{time(data.driftLastCheck.finishedAt || data.driftLastCheck.startedAt)}
              {' · '}<span className={data.driftLastCheck.totalDrift > 0 ? styles.alert : undefined}>
                {t.driftTotal} {data.driftLastCheck.totalDrift ?? t.none}</span>
              {data.driftLastCheck.errorCode && <> · {data.driftLastCheck.errorCode}</>}</>
            : t.driftNever}</p>
          <div className={styles.tableWrap}><table className={styles.table}>
            <tbody>{(data.drift || []).map(row => <tr key={row.key}>
              <td className={styles.wrap}>{t.driftNames[row.key] || row.key}</td>
              <td>{row.count == null ? <span className={styles.muted}>{t.unknown}</span>
                : <span className={row.count > 0 ? styles.alert : undefined}>{row.count}</span>}</td>
            </tr>)}</tbody>
          </table></div>
        </div>

        <div className={styles.section}>
          <h3>{t.auditFailures}</h3>
          <p className={styles.lead} style={{ marginBottom: 8 }}>{t.auditLead}</p>
          {data.auditFailures ? <div className={styles.tableWrap}><table className={styles.table}>
            <tbody>{data.auditFailures.map(row => <tr key={row.kind}>
              <td className={styles.wrap}>{t.auditNames[row.kind] || row.kind}</td>
              <td><span className={row.count > 0 ? styles.alert : undefined}>{row.count}</span>
                {row.lastAt && <div className={styles.muted}>{t.auditLast}: {time(row.lastAt)}{row.lastErrorCode && <> · {row.lastErrorCode}</>}</div>}</td>
            </tr>)}</tbody>
          </table></div> : <p className={styles.empty}>{t.unknown}</p>}
        </div>
      </>}
    </div>
  </section>;
}
