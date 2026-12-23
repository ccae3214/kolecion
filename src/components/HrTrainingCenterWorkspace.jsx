"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import styles from './HrManagement.module.css';
import tc from './HrTrainingCenterWorkspace.module.css';
import { useHrDialog } from '@/lib/use-hr-dialog';
import { useLanguage } from '@/context/LanguageContext';
import { translateHrText } from '@/lib/hr-translations';
import HrRecordTable from '@/components/HrRecordTable';
import HrWorkerLearning from '@/components/HrWorkerLearning';
import { parseVocabularyEntries } from '@/lib/hr-vocabulary';
import HrTrainingCenterAuditLog from '@/components/HrTrainingCenterAuditLog';
import { CalendarDays, ChevronRight, CircleHelp, ClipboardCheck, Ellipsis, GraduationCap, MessagesSquare, ScrollText, Search, UserRound, Wallet, X } from 'lucide-react';
import { HR_TOUR_START_EVENT } from '@/lib/hr-help-events';
import { buildStudentProgress, completionExceptions, strugglingStudents } from '@/lib/hr-tc-student-progress';
import { buildTodayTodos, nudgeEffect, classCertifiedProgress } from '@/lib/hr-tc-followup';
import { QUIZ_PASS_PERCENT } from '@/lib/hr-learning';
import { pickLang } from '@/lib/language';
import { formatMoney } from '@/lib/hr-money';
import { tlText } from '@/lib/language';
import { hrConfirm } from '@/components/HrConfirmDialog';
import HrMobileNavMore from '@/components/HrMobileNavMore';
import HrChatUnreadBadge from '@/components/HrChatUnreadBadge';
import { isPaid, isPartiallyPaid } from '@/lib/hr-tc-payment';
import { teacherAssignmentCheck } from '@/lib/hr-tc-teacher-cert';
import { resolveTcTab, tcGroupForTab, tcNavGroups } from '@/lib/hr-training-center-nav';
import { derivedTrainingEndDate, newClassPrefill, previousClassDurationDays } from '@/lib/hr-form-prefill';
import { attendanceSummary, ATTENDANCE_STATUSES, certificateEligibility, parseClassDays } from '@/lib/hr-tc-attendance';
import { downloadCompletionCertificatePdf } from '@/lib/hr-tc-certificate-pdf-client';
import { certificationRecordsWithoutBatchEntry, obtainedSupporters } from '@/lib/hr-certification-record';
import { deadlineChainSummary, deadlineChainTrail } from '@/lib/hr-tc-deadline-chain';

// 訓練中心工作區（訓練中心會員頁與系統管理者代入共用）：導航重排成 5 組＋更多，
// 今天／學員（學員報名＋訓練安排）／聊天／班別（開班與日期＋證照批次＋課程）／老師／更多（操作紀錄），
// 順序按使用頻率，手機底部列就是這個順序（6 項平分，不再有高頻項被擠進更多）。
// 分組與舊分頁值映射在 hr-training-center-nav；tab state 存的是內容分頁（次層）id，舊 id 全部保留。
const GROUP_ICONS = { today: ClipboardCheck, learners: GraduationCap, chat: MessagesSquare, classGroups: CalendarDays, teachers: UserRound, more: Ellipsis };
const BATCH_STATUSES = [['preparing', '準備中'], ['submitted', '已送件'], ['issued', '已發證']];
const CURRENCY_OPTIONS = [['PHP', '菲律賓披索 (PHP)'], ['TWD', '新台幣 (TWD)'], ['USD', '美元 (USD)']];
// 課程費用顯示：全站統一金額格式（₱35,000／NT$35,000）；沒填費用顯示「—」。
const PAYMENT_METHOD_OPTIONS = [['cash', '現金'], ['bank_transfer', '銀行轉帳'], ['gcash', 'GCash'], ['other', '其他']];
const moneyText = (amount, currency) => formatMoney(amount, currency || 'PHP');
const feeText = row => row.fee == null ? '—' : formatMoney(row.fee, row.currency || 'PHP');
// 例句每行一句：「中文 | 拼音 | 英文」。拼音與英文可省略。
const exampleLines = text => String(text || '').split('\n').map(line => line.trim()).filter(Boolean).map(line => line.split(/\s*[|｜]\s*/));
const dateText = value => value ? String(value).slice(0, 10) : '—';
// 時間戳記（學習、測驗時間）依瀏覽器所在時區顯示成 YYYY-MM-DD。
const dayText = value => { const d = value ? new Date(value) : null; return d && !Number.isNaN(d.getTime()) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '—'; };
const PROGRESS_STATUS = { not_started: ['尚未開始', 'warn'], learning: ['學習中', 'neutral'], done: ['已完成', 'open'], no_units: ['課程尚無單元', 'neutral'] };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// 班別進度由日期推算，不另外存狀態，避免和日期不一致。
function classPhase(item) {
  const now = today();
  const start = dateText(item.training_start_date), end = dateText(item.training_end_date);
  const exam = item.exam_date ? dateText(item.exam_date) : '', issue = item.derived_certificate_issue_date || (item.certificate_issue_date ? dateText(item.certificate_issue_date) : '');
  if (issue && now >= issue) return ['已取證', 'open'];
  if (exam && now >= exam) return ['待取證', 'warn'];
  if (now > end) return ['待考證', 'warn'];
  if (now >= start) return ['訓練中', 'neutral'];
  return ['未開班', 'neutral'];
}

const daysFromToday = value => Math.round((new Date(`${dateText(value)}T00:00:00`) - new Date(`${today()}T00:00:00`)) / 86400000);
const whenText = days => days === 0 ? '今天' : days > 0 ? `${days} 天後` : `已過 ${-days} 天`;

// 在管理者頁面外（訓練中心會員頁）使用時需要自帶這些顏色變數。
const THEME = { '--ink': '#14231d', '--muted': '#6b7c73', '--line': '#e1e9e4', '--green': '#176b54', '--soft': '#f2f9f5' };

function Pill({ tone = 'neutral', children }) {
  const toneClass = tone === 'open' ? styles.statusOpen : tone === 'warn' ? styles.statusWarn : styles.statusNeutral;
  return <span className={`${styles.status} ${toneClass}`}>{children}</span>;
}

function Empty({ title, text }) {
  return <div className={styles.empty}><strong>{title}</strong><p>{text}</p></div>;
}

// 報名視窗的工作者選擇：搜尋框（姓名或 #編號）＋固定高度可捲動清單，人數再多也能很快找到。
// 第 4 項批次報名：checkbox 多選一次送出；缺必要文件的工作者列上持續顯示待補清單（不擋報名）。
// options: [[id, name, missingDocuments], ...]；value 是已選 id 陣列。
function WorkerPicker({ field, options, value, onChange }) {
  const [query, setQuery] = useState('');
  const selected = new Set((Array.isArray(value) ? value : []).map(String));
  const q = query.trim().toLowerCase().replace(/^#/, '');
  const shown = q ? options.filter(([id, name]) => String(name).toLowerCase().includes(q) || String(id) === q) : options;
  const toggle = id => {
    const next = new Set(selected);
    if (next.has(String(id))) next.delete(String(id)); else next.add(String(id));
    onChange([...next]);
  };
  return <div className={tc.picker} role="group" aria-label={field.label}>
    <span className={tc.pickerLabel}>{field.label}</span>
    <input className={tc.searchInput} type="search" autoComplete="off" placeholder="搜尋工作者姓名或編號" aria-label="搜尋工作者" value={query}
      onChange={event => setQuery(event.target.value)} />
    <div className={tc.pickerMeta}><span>{`${shown.length} / ${options.length}`}</span><span>{`已選 ${selected.size} 位`}</span></div>
    <div className={tc.pickerList}>
      {shown.length ? shown.map(([id, name, missing]) => {
        const on = selected.has(String(id));
        return <label key={id} className={`${tc.option} ${on ? tc.optionOn : ''}`}>
          <input type="checkbox" name={field.name} value={id} checked={on} onChange={() => toggle(id)} />
          <span className={tc.dot} aria-hidden="true" />
          <span className={tc.optionBody}><span translate="no">{name}</span>
            {missing?.length > 0 && <small className={tc.missingDocs}>{`待補文件：${missing.join('、')}`}</small>}</span>
          <small>{`#${id}`}</small>
        </label>;
      }) : <p className={tc.pickerEmpty}>沒有符合的工作者</p>}
    </div>
  </div>;
}

function FormModal({ title, hint, fields, initial, submitLabel = '儲存', onSubmit, close, saving }) {
  const dialogRef = useRef(null);
  const handleKeyDown = useHrDialog(dialogRef, close);
  const [values, setValues] = useState(initial);
  const setValue = (name, value) => setValues(current => { const next = { ...current, [name]: value }; const field = fields.find(item => item.name === name); const patch = field?.onChange?.(next); return patch ? { ...next, ...patch } : next; });
  return <div className={styles.modalBackdrop} onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <section ref={dialogRef} tabIndex={-1} onKeyDown={handleKeyDown} className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="tc-modal-title">
      <header className={styles.modalHeader}><div><span className={styles.kicker}>訓練中心</span><h2 id="tc-modal-title">{title}</h2>{hint && <p className={styles.formHint}>{hint}</p>}</div><button type="button" className={styles.iconButton} onClick={close} aria-label="關閉">×</button></header>
      <form onSubmit={event => { event.preventDefault(); void onSubmit(values); }}>
        <div className={styles.formGrid}>
          {fields.map(field => {
            const options = typeof field.options === 'function' ? field.options(values) : field.options;
            if (field.type === 'workerPicker') return <WorkerPicker key={field.name} field={field} options={options} value={values[field.name] ?? ''} onChange={value => setValue(field.name, value)} />;
            // 批次學員名單勾選（第 8 項）：預設全班勾選，取消勾選的人不會被 issued 推進取證。
            if (field.type === 'studentChecklist' || field.type === 'weekdayChecklist') {
              const checked = new Set((values[field.name] || []).map(Number));
              const toggleStudent = id => setValue(field.name, checked.has(Number(id)) ? [...checked].filter(item => item !== Number(id)) : [...checked, Number(id)]);
              return <div className={tc.picker} key={field.name} role="group" aria-label={field.label}>
                <span className={tc.pickerLabel}>{field.label}</span>
                <div className={tc.pickerMeta}><span>{`${checked.size} / ${(options || []).length}`}</span>{field.hint && <span>{field.hint}</span>}</div>
                <div className={tc.pickerList}>
                  {(options || []).length ? options.map(([id, name]) => {
                    const on = checked.has(Number(id));
                    return <label key={id} className={`${tc.option} ${on ? tc.optionOn : ''}`}>
                      <input type="checkbox" checked={on} onChange={() => toggleStudent(id)} />
                      <span className={tc.dot} aria-hidden="true" /><span translate="no">{name}</span>{field.type === 'studentChecklist' && <small>{`#${id}`}</small>}
                    </label>;
                  }) : <p className={tc.pickerEmpty}>這個班別還沒有學員報名</p>}
                </div>
              </div>;
            }
            if (field.type === 'checkbox') return <label className={styles.field} key={field.name}>
              <span style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <input type="checkbox" name={field.name} checked={Boolean(values[field.name])} disabled={field.disabled}
                  onChange={event => setValue(field.name, event.target.checked)} />
                <span>{field.label}</span>
              </span>
              {field.hint && <small>{field.hint}</small>}
            </label>;
            return <label className={styles.field} key={field.name}>{field.label}
              {field.type === 'select'
                ? <select name={field.name} required={field.required} disabled={field.disabled} value={values[field.name] ?? ''} onChange={event => setValue(field.name, event.target.value)}>{!field.noEmpty && <option value="">{field.emptyLabel || '請選擇'}</option>}{options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
                : field.type === 'textarea'
                  ? <textarea name={field.name} rows={field.rows || 3} maxLength={field.maxLength || 500} disabled={field.disabled} value={values[field.name] ?? ''} onChange={event => setValue(field.name, event.target.value)} />
                  : <input name={field.name} type={field.type || 'text'} required={field.required} disabled={field.disabled} min={field.type === 'number' ? 0 : undefined} step={field.step} maxLength={field.type === 'number' || field.type === 'date' ? undefined : 200} value={values[field.name] ?? ''} onChange={event => setValue(field.name, event.target.value)} />}
              {field.hint && <small>{field.hint}</small>}
            </label>;
          })}
        </div>
        <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={close}>取消</button><button className={styles.primaryButton} disabled={saving}>{saving ? '儲存中…' : submitLabel}</button></div>
      </form>
    </section>
  </div>;
}

// extraTabs：[{ id, label, render, keepMounted }]，由外層加入的獨立內容（訓練安排、聊天）。
// 導航位置由 hr-training-center-nav 的分組決定（訓練安排併入「學員」次層、聊天是主導航一組），
// 外層不再指定位置；keepMounted: true 切到別的分頁時不卸載（聊天要保留已載入的對話與選取的聊天室）。
// 管理員代入時不傳 extraTabs，導航自動少聊天組、學員組只剩學員報名。
export default function HrTrainingCenterWorkspace({ self = false, extraTabs = [] }) {
  const extraTabIds = extraTabs.map(item => item.id);
  const extraTabIdsKey = extraTabIds.join(',');
  const navGroups = tcNavGroups(extraTabIds);
  const { lang } = useLanguage();
  const [data, setData] = useState(null);
  const [centerId, setCenterId] = useState('');
  const [tab, setTabState] = useState('today');
  // 每組上次停留的次層：從「班別」切走再回來，回到剛才的證照批次／課程，不每次跳回預設。
  const [lastSubByGroup, setLastSubByGroup] = useState({});
  // 所有切換分頁的呼叫都經過這裡：舊分頁值（overview／progress 與各舊 id）與新分組 id
  // 都由 resolveTcTab 對應到內容分頁；看不到或認不得的值維持現況不跳。
  const setTab = id => {
    const resolved = resolveTcTab(id, extraTabIds);
    if (!resolved) return;
    const groupId = tcGroupForTab(resolved, extraTabIds);
    // 「更多」不記次層：點更多永遠先看到清單頁，不直接跳進操作紀錄。
    if (groupId && groupId !== 'more') setLastSubByGroup(current => ({ ...current, [groupId]: resolved }));
    setTabState(resolved);
  };
  // 點主導航分組：回到該組上次的次層，沒去過就落預設次層（「更多」落更多清單頁）。
  const openGroup = group => setTab(lastSubByGroup[group.id] || group.id);
  const activeGroupId = tcGroupForTab(tab, extraTabIds);
  const activeGroup = navGroups.find(group => group.id === activeGroupId) || null;
  const [modal, setModal] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [unitCourseId, setUnitCourseId] = useState(null);
  // 「今天」的學習與成績明細：目前篩選的班別（空字串＝全部）與展開明細的學員。
  const [progressClassId, setProgressClassId] = useState('');
  // 學員報名分頁的未繳費篩選；催促送出中的報名（enrollmentId:kind 或 'bulk-tuition'）。
  const [onlyUnpaid, setOnlyUnpaid] = useState(false);
  const [nudging, setNudging] = useState('');
  const [openStudent, setOpenStudent] = useState('');
  // 證照批次展開的學員名單與個人結果編輯中狀態（第 8 項）。
  const [openBatch, setOpenBatch] = useState('');
  const [batchEdits, setBatchEdits] = useState({});
  // 非批次來源取證紀錄的搜尋字（學員或證照名稱）。
  const [certRecordQuery, setCertRecordQuery] = useState('');
  // 學員報名分頁的搜尋字（班別、證照、課程或學員姓名）。
  const [studentQuery, setStudentQuery] = useState('');
  // 學習預覽：用工作者看到的學習頁預覽課程內容（管理者與訓練中心為唯讀）。
  const [learningCourseId, setLearningCourseId] = useState(null);
  // 逐日點名（第 16 項）：開啟的班別、點名日期、編輯中狀態（workerId → status，預設全到）。
  const [attendanceClassId, setAttendanceClassId] = useState('');
  const [attendanceDate, setAttendanceDate] = useState(today());
  const [attendanceEdits, setAttendanceEdits] = useState({});
  // 單日紀錄的來源／確認狀態（第二輪第 15 項）：workerId → { source, confirm_status }，
  // 點名面板標示自簽待確認並給確認／駁回入口。
  const [attendanceMeta, setAttendanceMeta] = useState({});
  const [attendanceReload, setAttendanceReload] = useState(0);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const learningRef = useRef(null);

  const load = useCallback(async id => {
    try {
      const response = await fetch(`/api/hr/training-center${id && !self ? `?centerId=${encodeURIComponent(id)}` : ''}`, { cache: 'no-store' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || '讀取訓練中心資料失敗。');
      setData(json);
      setCenterId(json.center ? String(json.center.id) : '');
    } catch (error) { setMessage({ type: 'error', text: error.message }); setData(current => current || { centers: [], center: null }); }
  }, [self]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
  useEffect(() => { void load(''); }, [load]);
  useEffect(() => {
    const openReminderTarget = event => {
      // 外部跳轉（提醒鈴等）：舊分頁值與新分組 id 都接受，對應到新分組的次層（同 setTab 的映射）。
      const ids = extraTabIdsKey ? extraTabIdsKey.split(',') : [];
      const resolved = event.detail?.tab ? resolveTcTab(event.detail.tab, ids) : null;
      if (!resolved) return;
      const groupId = tcGroupForTab(resolved, ids);
      if (groupId && groupId !== 'more') setLastSubByGroup(current => ({ ...current, [groupId]: resolved }));
      setTabState(resolved);
    };
    window.addEventListener('hr:open-training-center-tab', openReminderTarget);
    return () => window.removeEventListener('hr:open-training-center-tab', openReminderTarget);
  }, [extraTabIdsKey]);
  useEffect(() => { if (learningCourseId) learningRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); }, [learningCourseId]);
  // 點名面板開啟或換日期：讀該日既有紀錄；沒有紀錄的學員預設出席（全到），老師只改缺席／遲到／請假者。
  useEffect(() => {
    if (!attendanceClassId || !attendanceDate) return undefined;
    let cancelled = false;
    setAttendanceLoading(true);
    fetch(`/api/hr/training-center?attendanceClassId=${encodeURIComponent(attendanceClassId)}&attendanceDate=${encodeURIComponent(attendanceDate)}`, { cache: 'no-store' })
      .then(async response => ({ ok: response.ok, body: await response.json().catch(() => ({})) }))
      .then(({ ok, body }) => {
        if (cancelled) return;
        if (!ok) { setMessage({ type: 'error', text: body.error || '讀取出席紀錄失敗。' }); setAttendanceEdits({}); setAttendanceMeta({}); return; }
        setAttendanceEdits(Object.fromEntries((body.records || []).map(row => [Number(row.worker_id), row.status])));
        setAttendanceMeta(Object.fromEntries((body.records || []).map(row => [Number(row.worker_id), row])));
      })
      .catch(() => { if (!cancelled) setAttendanceEdits({}); })
      .finally(() => { if (!cancelled) setAttendanceLoading(false); });
    return () => { cancelled = true; };
  }, [attendanceClassId, attendanceDate, attendanceReload]);

  async function request(method, body, query = '') {
    const response = await fetch(`/api/hr/training-center${query}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) { const error = new Error(json.error || '操作失敗'); error.code = json.code; error.payload = json; throw error; }
    return json;
  }
  async function save(method, body, successText) {
    setSaving(true);
    try { await request(method, body); setModal(null); await load(centerId); setMessage({ type: 'success', text: successText }); }
    catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  }
  async function remove(resource, id, label) {
    if (!(await hrConfirm(translateHrText(`確定刪除「${label}」？此操作無法復原。`, lang), { lang, confirmLabel: pickLang(lang, '刪除', 'Delete', 'Tanggalin') }))) return;
    setSaving(true);
    try { await request('DELETE', null, `?resource=${resource}&id=${encodeURIComponent(id)}`); await load(centerId); setMessage({ type: 'success', text: `已刪除「${label}」` }); }
    catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  }
  // 把預設課程（中文 A1）放到這個訓練中心底下：已存在的不會被覆蓋，只補缺的單元。
  async function importDefaultCourse(courseKey) {
    const ask = pickLang(lang, '把「中文 A1」課程（23 個單元、252 小時，含詞彙、例句與對話）匯入這個訓練中心？已經有的課程與單元不會被覆蓋，只會補上缺少的單元。', 'Import the “Mandarin A1” course (23 units, 252 hours, with vocabulary, examples and dialogues) into this training center? Existing courses and units are not overwritten; only missing units are added.', 'I-import ang kursong “Mandarin A1” (23 yunit, 252 oras, may mga salita, halimbawa at usapan) sa training center na ito? Hindi papalitan ang mga kasalukuyang kurso at yunit; idaragdag lang ang mga kulang na yunit.');
    if (!(await hrConfirm(ask, { lang, confirmLabel: pickLang(lang, '匯入', 'Import', 'I-import'), danger: false }))) return;
    setSaving(true);
    try {
      const result = await request('POST', { resource: 'import-course', centerId, courseKey });
      await load(centerId);
      setMessage({ type: 'success', text: result.added
        ? pickLang(lang, `已匯入「中文 A1」課程：新增 ${result.added} 個單元（共 ${result.total} 個）。`, `Imported the “Mandarin A1” course: ${result.added} units added (${result.total} in total).`, `Na-import ang kursong “Mandarin A1”: ${result.added} yunit ang naidagdag (${result.total} lahat).`)
        : pickLang(lang, '「中文 A1」課程已經完整匯入過，沒有新增單元。', 'The “Mandarin A1” course is already fully imported. No units were added.', 'Kumpleto nang na-import ang kursong “Mandarin A1”. Walang idinagdag na yunit.') });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  }
  const toggle = (resource, row) => save('PATCH', { resource, id: row.id, toggleActive: true }, `已${row.active ? '停用' : '啟用'}「${row.name}」`);
  // 一鍵催促：落後提醒或學費催繳，後端推播（收件匣＋網頁推播）並記錄次數；回傳 { sent, nudgeCount, lastNudgedAt }。
  const sendNudge = (enrollmentId, kind) => request('POST', { resource: 'nudge', enrollmentId, kind });
  async function nudgeOne(enrollmentId, kind, name) {
    setNudging(`${enrollmentId}:${kind}`);
    try {
      const result = await sendNudge(enrollmentId, kind);
      await load(centerId);
      setMessage({ type: result.sent ? 'success' : 'error', text: result.sent
        ? pickLang(lang, `已推播提醒 ${name}（第 ${result.nudgeCount} 次催促）。`, `Reminder sent to ${name} (nudge #${result.nudgeCount}).`, `Naipadala ang paalala kay ${name} (ika-${result.nudgeCount} paalala).`)
        : pickLang(lang, `${name} 還沒有可通知的帳號，推播沒有送達（已記錄第 ${result.nudgeCount} 次催促）。`, `${name} has no notifiable account yet, so nothing was delivered (nudge #${result.nudgeCount} recorded).`, `Wala pang account na maaaring abisuhan si ${name}, kaya walang naipadala (naitala ang ika-${result.nudgeCount} paalala).`) });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setNudging(''); }
  }

  if (!data) return <section className={styles.panel}><Empty title="讀取中" text="正在載入訓練中心資料。" /></section>;
  if (!data.center) return <section className={styles.panel} style={THEME}><div className={styles.panelHeader}><div><h2>訓練中心工作區</h2></div></div>{message && <p className={`${styles.message} ${styles.messageError}`}>{message.text}</p>}<Empty title="尚無訓練中心" text="請先到「會員帳號」把會員類型設為訓練中心，再回來管理老師、課程與班別。" /></section>;

  const { center, certifications, teachers, holdings, courses, units = [], classes, batches, enrollments = [], students = [], batchStudents = [], completionOverrides = [], certificationRecords = [], attendance = [], completionCertificates = [], enrollmentRequests = [], attendanceToday = [], attendancePending = [], deadlineChains = [] } = data;
  const unitCourse = courses.find(item => Number(item.id) === Number(unitCourseId)) || null;
  const unitsOf = courseId => units.filter(item => Number(item.course_id) === Number(courseId));
  // 英文介面優先顯示英文欄位，沒填英文就顯示中文。
  const pick = (zh, en) => lang !== 'zh' && en ? (lang === 'tl' ? tlText(en) : en) : zh;
  const activeCerts = certifications.filter(item => item.active);
  const certOptions = activeCerts.map(item => [item.id, item.name]);
  const holdingsOf = teacherId => holdings.filter(item => Number(item.teacher_id) === Number(teacherId));
  // 第 5 項排課資格（與後端同一套 teacherAssignmentCheck）：老師／證照停用、
  // 未持有或開課日前已過期者不可指定授課。
  const teacherCheckFor = (teacher, course, classStart) => {
    const certification = certifications.find(item => Number(item.id) === Number(course?.certification_id));
    const holding = holdingsOf(teacher.id).find(h => Number(h.certification_id) === Number(course?.certification_id)) || null;
    return teacherAssignmentCheck({ teacher, certification, holding, classStart, today: today() });
  };

  const enrollModal = cls => {
    const enrolled = new Set(enrollments.filter(row => Number(row.class_id) === Number(cls.id)).map(row => Number(row.worker_id)));
    const available = students.filter(item => !enrolled.has(Number(item.id)));
    if (!available.length) { setMessage({ type: 'error', text: '所有工作者都已報名這個班別，沒有可再報名的工作者。' }); return; }
    const seats = cls.capacity ? Math.max(cls.capacity - enrolled.size, 0) : null;
    setModal({
      title: `報名到「${cls.name}」${cls.course_name ? `（${cls.certification_name} · ${cls.course_name}）` : ''}`,
      hint: `可勾選多位工作者一次報名${seats === null ? '' : `（剩 ${seats} 個名額，名額不足整批不會報名）`}。所有已建立的工作者皆可直接報名；缺必要文件者列上會持續顯示待補清單，不擋報名。`,
      fields: [{ name: 'workerIds', label: '工作者（可多選）', type: 'workerPicker', required: true, options: available.map(item => [item.id, item.name, item.missing_documents || []]) }],
      initial: { workerIds: [] },
      submit: async values => {
        if (!values.workerIds?.length) { setMessage({ type: 'error', text: '請選擇工作者。' }); return; }
        setSaving(true);
        try {
          const json = await request('POST', { resource: 'enrollment', classId: cls.id, workerIds: values.workerIds });
          setModal(null);
          await load(centerId);
          const missing = (json.missingByWorker || []).filter(item => item.missingDocuments.length);
          setMessage({ type: 'success', text: missing.length
            ? `已報名 ${json.enrolled?.length || 0} 位工作者。其中 ${missing.length} 位尚缺必要文件，已列在下方待補清單。`
            : `已報名 ${json.enrolled?.length || 0} 位工作者` });
        } catch (error) { setMessage({ type: 'error', text: error.message }); }
        finally { setSaving(false); }
      },
    });
  };
  // 學費收費紀錄：系統管理者與訓練中心（自己班級）都可記錄；選「未收費」會撤銷已收費並重新擋住學習頁。
  const paymentModal = item => {
    const cls = classes.find(row => Number(row.id) === Number(item.class_id));
    const course = courses.find(row => Number(row.id) === Number(cls?.course_id));
    setModal({
      title: pickLang(lang, `${item.worker_name} 的學費收費`, `Tuition payment: ${item.worker_name}`, `Bayad sa matrikula: ${item.worker_name}`),
      hint: course?.fee == null ? '這門課程還沒設定費用，請填寫實際收到的金額。收到學費後，工作者才能進入學習頁上課。' : pickLang(lang, `課程費用：${feeText(course)}。金額未滿課程費用會記為部分收費，學員只能預覽單元標題，補齊後才開通學習。`, `Course fee: ${feeText(course)}. An amount below the fee is a partial payment — the student can only preview unit titles until paid in full.`, `Bayad sa kurso: ${feeText(course)}. Ang halagang mas mababa sa bayad ay bahagyang bayad — preview lang ng mga pamagat ng yunit hanggang mabayaran nang buo.`) + ' ' + pickLang(lang, `課程費用：${feeText(course)}。收到學費後，工作者才能進入學習頁上課。`, `Course fee: ${feeText(course)}. The worker can only start studying after the tuition is received.`, `Bayad sa kurso: ${feeText(course)}. Makakapag-aral lamang ang manggagawa kapag natanggap na ang bayad.`),
      fields: [
        { name: 'paid', label: '收費狀態', type: 'select', noEmpty: true, options: [['yes', '已收費（可上課）'], ['no', '未收費（不能上課）']] },
        { name: 'amountPaid', label: '收到的金額', type: 'number', step: '0.01' },
        { name: 'currency', label: '幣別', type: 'select', noEmpty: true, options: CURRENCY_OPTIONS },
        { name: 'paidDate', label: '收費日期', type: 'date' },
        { name: 'method', label: '收費方式', type: 'select', noEmpty: true, options: PAYMENT_METHOD_OPTIONS },
        { name: 'note', label: '備註', type: 'textarea', maxLength: 300 },
      ],
      initial: {
        paid: 'yes',
        amountPaid: item.amount_paid != null ? Number(item.amount_paid) : (course?.fee == null ? '' : Number(course.fee)),
        currency: item.payment_currency || course?.currency || 'PHP', paidDate: item.paid_date || today(), method: item.payment_method || 'cash', note: item.payment_note || '',
      },
      submit: values => save('PATCH', { resource: 'enrollment-payment', id: item.id, paid: values.paid === 'yes', amountPaid: values.amountPaid, currency: values.currency, paidDate: values.paidDate, method: values.method, note: values.note }, values.paid === 'yes' ? '已記錄收費' : '已改為未收費'),
    });
  };
  // 中心繳費方式設定：學員收到催繳通知（推播／收件匣）與學員端未繳提示時會看到這裡填的內容；
  // 未填時通知只會請學員聯絡中心。自由文字，填學員照著就能繳費的資訊即可。
  const paymentInstructionsModal = () => setModal({
    title: pickLang(lang, '繳費方式設定', 'Tuition payment instructions', 'Setting ng paraan ng pagbabayad'),
    hint: pickLang(lang,
      '學員收到學費催繳通知時會一併看到這裡填的繳費方式，未填時通知只會請學員聯絡中心。請填學員照著就能繳費的資訊，例如 GCash 號碼與戶名、銀行帳號與戶名、現金繳交地點與時間。',
      'Students see these instructions in the tuition reminder. If left blank, the reminder only asks them to contact the center. Write what a student needs to pay, e.g. GCash number and account name, bank account, or where and when to pay cash.',
      'Makikita ng estudyante ang mga tagubiling ito sa paalala sa bayad. Kung walang laman, sasabihin lang ng paalala na makipag-ugnayan sa sentro. Isulat ang kailangan para makabayad, hal. GCash number at pangalan ng account, bank account, o saan at kailan magbabayad ng cash.'),
    fields: [{ name: 'paymentInstructions', label: pickLang(lang, '繳費方式', 'How to pay', 'Paano magbayad'), type: 'textarea', rows: 6, maxLength: 1000 }],
    initial: { paymentInstructions: center.payment_instructions || '' },
    submit: values => save('PATCH', { resource: 'center-payment-instructions', centerId, paymentInstructions: values.paymentInstructions },
      pickLang(lang, '已儲存繳費方式', 'Payment instructions saved', 'Na-save ang paraan ng pagbabayad')),
  });
  const enrolledIn = row => enrollments.filter(item => Number(item.class_id) === Number(row.id));
  const isFull = row => Boolean(row.capacity) && enrolledIn(row).length >= row.capacity;
  const enrollButton = row => <button type="button" className={styles.primaryButton} style={{ marginTop: 6 }} disabled={saving || !students.length || isFull(row)} onClick={() => enrollModal(row)}>報名工作者</button>;
  // 催促紀錄顯示：已催次數與上次催促日期（沒催過顯示「尚未催促」）。
  const nudgeMeta = (item, kind) => {
    const count = kind === 'tuition' ? item?.tuition_nudge_count : kind === 'consent' ? item?.consent_nudge_count : item?.lagging_nudge_count;
    const last = kind === 'tuition' ? item?.tuition_last_at : kind === 'consent' ? item?.consent_last_at : item?.lagging_last_at;
    if (!count) return pickLang(lang, '尚未催促', 'Not nudged yet', 'Hindi pa napapaalalahanan');
    return pickLang(lang, `已催 ${count} 次 · 上次 ${dayText(last)}`, `Nudged ${count} time(s) · last ${dayText(last)}`, `Napapaalalahanan nang ${count} beses · huli ${dayText(last)}`);
  };
  // 跳到與這位學員的私訊聊天室：從訓練中心群組房建立私訊（後端驗證學員在這個中心報名）。
  // 訓練中心會員切到自己的聊天分頁；管理員代入沒有聊天分頁，通知外層切到聊天頁。
  async function openStudentChat(item) {
    const name = item.worker_name || item.name || '';
    if (!item.worker_member_id) {
      setMessage({ type: 'error', text: pickLang(lang, `${name} 還沒有會員帳號，無法開啟聊天室。`, `${name} has no member account yet, so chat cannot be opened.`, `Wala pang member account si ${name}, kaya hindi mabuksan ang chat.`) });
      return;
    }
    try {
      const roomsResponse = await fetch('/api/hr/chat', { cache: 'no-store' });
      const roomsBody = roomsResponse.ok ? await roomsResponse.json() : {};
      const group = (roomsBody.rooms || []).find(room => room.roomType === 'training_center' && room.centerName === center.display_name)
        || (self ? (roomsBody.rooms || []).find(room => room.roomType === 'training_center') : null);
      if (!group) throw new Error(pickLang(lang, '找不到訓練中心聊天室。', 'Training center chat room not found.', 'Hindi mahanap ang chat room ng training center.'));
      const response = await fetch('/api/hr/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'direct', roomId: group.id, targetMemberId: item.worker_member_id }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.roomId) throw new Error(body.error || pickLang(lang, '無法開啟聊天室。', 'Unable to open chat.', 'Hindi mabuksan ang chat.'));
      if (extraTabIds.includes('chat')) {
        setTab('chat');
        window.setTimeout(() => window.dispatchEvent(new CustomEvent('hr:open-chat-room', { detail: { roomId: body.roomId } })), 50);
      } else {
        window.dispatchEvent(new CustomEvent('hr:admin-open-chat-room', { detail: { roomId: body.roomId } }));
      }
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
  }
  const chatButton = item => <button type="button" className={styles.smallButton} onClick={() => void openStudentChat(item)}>{pickLang(lang, '聊天', 'Chat', 'Chat')}</button>;
  // 學員報名分頁的搜尋：班別／證照／課程名稱符合就顯示整班；否則只留有符合學員的班別，並只列出符合的學員。
  const sq = studentQuery.trim().toLowerCase();
  const textHit = (...parts) => parts.some(part => String(part || '').toLowerCase().includes(sq));
  const classHit = row => textHit(row.name, row.certification_name, row.course_name);
  const classStudents = row => { const list = enrolledIn(row); return !sq || classHit(row) ? list : list.filter(item => textHit(item.worker_name)); };
  const studentClasses = sq ? classes.filter(row => classHit(row) || enrolledIn(row).some(item => textHit(item.worker_name))) : classes;
  // 未繳費清單彙總：人數與應收總額（依課程費用與幣別分開加總；課程沒設定費用的人不計入總額、另外註明）。
  const feeOfEnrollment = item => {
    const cls = classes.find(row => Number(row.id) === Number(item.class_id));
    const course = courses.find(row => Number(row.id) === Number(cls?.course_id));
    return course?.fee == null ? null : { fee: Number(course.fee), currency: course.currency || 'PHP' };
  };
  const unpaidEnrollments = enrollments.filter(item => !isPaid(item));
  const unpaidTotals = new Map();
  let unpaidNoFee = 0;
  for (const item of unpaidEnrollments) {
    const due = feeOfEnrollment(item);
    if (!due) unpaidNoFee += 1;
    else unpaidTotals.set(due.currency, (unpaidTotals.get(due.currency) || 0) + due.fee);
  }
  const unpaidTotalText = [...unpaidTotals.entries()].map(([currency, amount]) => moneyText(amount, currency)).join(' · ');
  const visibleClassStudents = row => { const list = classStudents(row); return onlyUnpaid ? list.filter(item => !isPaid(item)) : list; };
  const shownStudentClasses = onlyUnpaid ? studentClasses.filter(row => visibleClassStudents(row).length) : studentClasses;
  // 一鍵催繳全部未繳學員：逐一推播（金額文案由後端依課程費用組），完成後彙報送達人數。
  async function nudgeAllUnpaid() {
    const ask = pickLang(lang, `向全部 ${unpaidEnrollments.length} 位未繳費學員推播催繳提醒？`, `Send a tuition reminder to all ${unpaidEnrollments.length} unpaid student(s)?`, `Magpadala ng paalala sa bayad sa lahat ng ${unpaidEnrollments.length} estudyanteng hindi pa bayad?`);
    if (!(await hrConfirm(ask, { lang, confirmLabel: pickLang(lang, '催繳', 'Send reminders', 'Magpadala'), danger: false }))) return;
    setNudging('bulk-tuition');
    let sent = 0, failed = 0, cooled = 0;
    for (const item of unpaidEnrollments) {
      try { const result = await sendNudge(item.id, 'tuition'); if (result.sent) sent += 1; else failed += 1; }
      catch (error) { if (/24 小時/.test(error.message || '')) cooled += 1; else failed += 1; }
    }
    await load(centerId);
    setNudging('');
    setMessage({ type: failed ? 'error' : 'success', text: pickLang(lang,
      `催繳推播完成：送達 ${sent} 人${cooled ? `，${cooled} 人 24 小時內已催過（冷卻跳過）` : ''}${failed ? `，${failed} 人沒有可通知的帳號或送出失敗` : ''}。`,
      `Tuition reminders done: delivered to ${sent} student(s)${cooled ? `, ${cooled} skipped (already reminded within 24 hours)` : ''}${failed ? `, ${failed} had no notifiable account or failed` : ''}.`,
      `Tapos na ang mga paalala sa bayad: naipadala sa ${sent} estudyante${cooled ? `, ${cooled} nilaktawan (napaalalahanan na sa loob ng 24 oras)` : ''}${failed ? `, ${failed} ang walang account na maaaring abisuhan o nabigo` : ''}.`) });
  }
  // 同意書未簽名單（第二輪第 4 項）：中心看得到誰還沒簽，可逐人或一鍵催簽。
  const unsignedEnrollments = enrollments.filter(item => !item.consent_signed_at);
  async function nudgeAllUnsigned() {
    const ask = pickLang(lang, `向全部 ${unsignedEnrollments.length} 位未簽同意書學員推播催簽提醒？`, `Send a consent-form reminder to all ${unsignedEnrollments.length} unsigned student(s)?`, `Magpadala ng paalala sa consent form sa lahat ng ${unsignedEnrollments.length} estudyanteng hindi pa pumipirma?`);
    if (!(await hrConfirm(ask, { lang, confirmLabel: pickLang(lang, '催簽', 'Send reminders', 'Magpadala'), danger: false }))) return;
    setNudging('bulk-consent');
    let sent = 0, failed = 0;
    for (const item of unsignedEnrollments) {
      try { const result = await sendNudge(item.id, 'consent'); if (result.sent) sent += 1; else failed += 1; }
      catch { failed += 1; }
    }
    await load(centerId);
    setNudging('');
    setMessage({ type: failed ? 'error' : 'success', text: pickLang(lang,
      `催簽推播完成：送達 ${sent} 人${failed ? `，${failed} 人沒有可通知的帳號或送出失敗` : ''}。`,
      `Consent reminders done: delivered to ${sent} student(s)${failed ? `, ${failed} had no notifiable account or failed` : ''}.`,
      `Tapos na ang mga paalala sa consent form: naipadala sa ${sent} estudyante${failed ? `, ${failed} ang walang account na maaaring abisuhan o nabigo` : ''}.`) });
  }
  const certModal = record => setModal({
    title: record ? '編輯證照' : '新增證照', fields: [{ name: 'name', label: '證照名稱', required: true }, { name: 'description', label: '說明', type: 'textarea' }],
    initial: { name: record?.name || '', description: record?.description || '' },
    submit: values => record ? save('PATCH', { resource: 'certification', id: record.id, ...values, active: record.active }, '已更新證照') : save('POST', { resource: 'certification', centerId, ...values }, '已新增證照'),
  });
  const teacherModal = record => setModal({
    title: record ? '編輯老師' : '新增老師', fields: [{ name: 'name', label: '老師姓名', required: true }, { name: 'phone', label: '電話' }, { name: 'email', label: 'Email', type: 'email' }],
    initial: { name: record?.name || '', phone: record?.phone || '', email: record?.email || '' },
    submit: values => record ? save('PATCH', { resource: 'teacher', id: record.id, ...values, active: record.active }, '已更新老師') : save('POST', { resource: 'teacher', centerId, ...values }, '已新增老師'),
  });
  const holdingModal = (teacher, record) => setModal({
    title: `${teacher.name}老師持有的證照`, hint: pickLang(lang, '已登記過的證照再次送出會更新證號與日期。有效期限必填；證照若無期限，請勾選「無期限」，不要留空。', 'Submitting an already-registered certification updates its number and dates. Expiry date is required; if the certification never expires, tick "No expiry" instead of leaving it blank.', 'Ang muling pagsumite ng nakarehistrong sertipikasyon ay mag-a-update ng numero at petsa. Kinakailangan ang expiry date; kung walang expiry, lagyan ng tsek ang "Walang expiry" sa halip na iwanang blangko.'),
    fields: [{ name: 'certificationId', label: '證照', type: 'select', required: true, options: certOptions }, { name: 'certificateNo', label: '證號' }, { name: 'issuedDate', label: '發證日期', type: 'date' },
      { name: 'expiresDate', label: pickLang(lang, '有效期限（必填，或勾選無期限）', 'Expiry date (required, or tick No expiry)', 'Expiry date (kinakailangan, o lagyan ng tsek ang Walang expiry)'), type: 'date' },
      { name: 'noExpiry', label: pickLang(lang, '無期限', 'No expiry', 'Walang expiry'), type: 'checkbox' }],
    initial: { certificationId: record?.certification_id || '', certificateNo: record?.certificate_no || '', issuedDate: dateText(record?.issued_date) === '—' ? '' : dateText(record?.issued_date), expiresDate: dateText(record?.expires_date) === '—' ? '' : dateText(record?.expires_date), noExpiry: Boolean(record && !record.expires_date) },
    submit: values => save('POST', { resource: 'teacher-certification', centerId, teacherId: teacher.id, ...values, expiresDate: values.noExpiry ? '' : values.expiresDate }, '已登記老師證照'),
  });
  const courseModal = record => setModal({
    title: record ? '編輯課程' : '新增課程', hint: pickLang(lang, '課程隸屬於一張證照，開班時會依課程帶入證照。課程時數由單元時數合計自動計算，不必手填。', 'A course belongs to one certification; classes inherit it. Course hours are the sum of unit hours — no manual entry needed.', 'Ang kurso ay kabilang sa isang sertipikasyon; minamana ito ng mga klase. Ang oras ng kurso ay kabuuan ng oras ng mga yunit — hindi kailangang i-type.'),
    fields: [{ name: 'certificationId', label: '對應證照', type: 'select', required: true, options: certOptions }, { name: 'name', label: '課程名稱', required: true }, { name: 'fee', label: '課程費用', type: 'number', step: '0.01' }, { name: 'currency', label: '幣別', type: 'select', noEmpty: true, options: CURRENCY_OPTIONS }, { name: 'description', label: '說明', type: 'textarea' }],
    initial: { certificationId: record?.certification_id || '', name: record?.name || '', fee: record?.fee == null ? '' : Number(record.fee), currency: record?.currency || 'PHP', description: record?.description || '' },
    submit: values => record ? save('PATCH', { resource: 'course', id: record.id, ...values, active: record.active }, '已更新課程') : save('POST', { resource: 'course', centerId, ...values }, '已新增課程'),
  });
  const unitModal = record => setModal({
    title: record ? '編輯單元' : '新增單元', hint: '詞彙、例句每行一筆，格式：中文 | 拼音 | 英文；對話每行開頭加 A： 或 B：（多義字用「；」分隔多個英文意思，後面可接造句：[意思編號] 中文 ＝ 拼音 ＝ 英文，例如：是 | shì | am / is / are；to be；yes, true | [1] 我是男生。＝ Wǒ shì nánshēng. ＝ I am a boy.）',
    fields: [
      { name: 'name', label: '單元名稱', required: true }, { name: 'nameEn', label: '英文單元名稱' },
      { name: 'category', label: '場合分類', maxLength: 60 }, { name: 'categoryEn', label: '場合分類（英文）', maxLength: 120 },
      { name: 'position', label: '順序', type: 'number' }, { name: 'hours', label: '單元時數', type: 'number' },
      { name: 'topics', label: '學習重點', type: 'textarea', maxLength: 1000 }, { name: 'topicsEn', label: '學習重點（英文）', type: 'textarea', maxLength: 1000 },
      { name: 'vocabulary', label: '詞彙', type: 'textarea', rows: 8, maxLength: 4000 },
      { name: 'examples', label: '例句', type: 'textarea', rows: 6, maxLength: 2000 },
      { name: 'dialogue', label: '對話', type: 'textarea', rows: 8, maxLength: 4000 },
    ],
    initial: { name: record?.name || '', nameEn: record?.name_en || '', category: record?.category || '', categoryEn: record?.category_en || '', position: record?.position ?? '', hours: record?.hours ?? '', topics: record?.topics || '', topicsEn: record?.topics_en || '', examples: record?.examples || '', vocabulary: record?.vocabulary || '', dialogue: record?.dialogue || '' },
    submit: values => record
      ? save('PATCH', { resource: 'unit', id: record.id, courseId: unitCourse.id, ...values }, '已更新課程單元')
      : save('POST', { resource: 'unit', centerId, courseId: unitCourse.id, ...values }, '已新增課程單元'),
  });
  const classModal = record => {
    const activeCourses = courses.filter(item => item.active || Number(item.id) === Number(record?.course_id));
    // 新增班別預填（第三輪第 15 項）：課程只有一門就預選、多門預選上一班課程，
    // 老師／招生人數／考證地點沿用上一班；結訓日選了開始日後依上一班天數推算，都可改。
    const prefill = record ? null : newClassPrefill({ courses, classes, teacherIdsForCourse: courseId => {
      const course = courses.find(item => String(item.id) === String(courseId));
      return course ? teachers.filter(teacher => teacherCheckFor(teacher, course, '').ok).map(teacher => teacher.id) : [];
    } });
    setModal({
      title: record ? '編輯班別' : '新增班別', hint: record ? '授課老師必須持有該課程對應的證照；證照過期或停用的老師不可指定授課。' : '授課老師必須持有該課程對應的證照；證照過期或停用的老師不可指定授課。課程、老師與招生人數已依上一班預填，結訓日會依上一班天數推算，都可修改。',
      fields: [
        { name: 'name', label: '班別名稱', required: true },
        { name: 'courseId', label: '課程（依證照）', type: 'select', required: true, options: activeCourses.map(item => [item.id, `${item.certification_name}｜${item.name}`]) },
        { name: 'teacherId', label: '授課老師', type: 'select', emptyLabel: '尚未指定', options: values => {
          const course = courses.find(item => String(item.id) === String(values.courseId));
          if (!course) return [];
          // 只列可指定授課的老師；編輯時目前的老師若已不符合資格仍保留並標明原因，避免被默默換掉。
          return teachers.flatMap(teacher => {
            const check = teacherCheckFor(teacher, course, values.trainingStartDate);
            if (check.ok) return [[teacher.id, teacher.name]];
            if (record && Number(record.teacher_id) === Number(teacher.id)) return [[teacher.id, `${teacher.name}（${check.reason}）`]];
            return [];
          });
        } },
        { name: 'trainingStartDate', label: '訓練開始日期', type: 'date', required: true, onChange: record ? undefined : values => { const end = derivedTrainingEndDate(values.trainingStartDate, previousClassDurationDays(classes, values.courseId)); return end ? { trainingEndDate: end } : null; } },
        { name: 'trainingEndDate', label: '訓練結束日期', type: 'date', required: true },
        { name: 'examDate', label: '考證日期', type: 'date' },
        { name: 'examLocation', label: '考證地點' },
        { name: 'certificateIssueDate', label: '取證日期', type: 'date' },
        { name: 'capacity', label: '招生人數', type: 'number' },
        // 上課日（第二輪第 15 項）：學員只能在上課日自簽；不勾＝未設定，期間內任一天可自簽。
        { name: 'classDays', label: pickLang(lang, '上課日（學員自簽）', 'Class days (student check-in)', 'Mga araw ng klase (check-in ng estudyante)'), type: 'weekdayChecklist',
          hint: pickLang(lang, '不勾＝任一天可自簽', 'None ticked = any day', 'Walang tsek = kahit anong araw'),
          options: [[1, pickLang(lang, '週一', 'Monday', 'Lunes')], [2, pickLang(lang, '週二', 'Tuesday', 'Martes')], [3, pickLang(lang, '週三', 'Wednesday', 'Miyerkules')], [4, pickLang(lang, '週四', 'Thursday', 'Huwebes')], [5, pickLang(lang, '週五', 'Friday', 'Biyernes')], [6, pickLang(lang, '週六', 'Saturday', 'Sabado')], [0, pickLang(lang, '週日', 'Sunday', 'Linggo')]] },
        { name: 'note', label: '備註', type: 'textarea' },
      ],
      initial: {
        name: record?.name || '', courseId: record?.course_id || prefill?.courseId || '', teacherId: record?.teacher_id || prefill?.teacherId || '',
        trainingStartDate: dateText(record?.training_start_date) === '—' ? '' : dateText(record?.training_start_date),
        trainingEndDate: dateText(record?.training_end_date) === '—' ? '' : dateText(record?.training_end_date),
        examDate: dateText(record?.exam_date) === '—' ? '' : dateText(record?.exam_date), examLocation: record?.exam_location || prefill?.examLocation || '',
        certificateIssueDate: dateText(record?.certificate_issue_date) === '—' ? '' : dateText(record?.certificate_issue_date),
        capacity: record?.capacity ?? prefill?.capacity ?? '', classDays: record ? parseClassDays(record.class_days) : (prefill?.classDays || []), note: record?.note || '',
      },
      submit: values => record ? save('PATCH', { resource: 'class', id: record.id, ...values }, '已更新班別') : save('POST', { resource: 'class', centerId, ...values }, '已新增班別'),
    });
  };
  // 批次名單（第 8 項）：勾選這個批次的學員，預設全班；已發證只推進名單內未標「未過」的人。
  const rosterOf = batch => batchStudents.filter(row => Number(row.batch_id) === Number(batch.id));
  const batchModal = record => {
    const defaultClassId = record?.class_id || (classes.length === 1 ? classes[0].id : '');
    const initialStudentIds = record?.has_roster
      ? rosterOf(record).map(row => Number(row.worker_id))
      : enrollments.filter(row => Number(row.class_id) === Number(defaultClassId)).map(row => Number(row.worker_id));
    setModal({
      title: record ? '編輯證照批次' : '新增證照批次',
      hint: pickLang(lang, '一個班別可以分多個批次辦理證照。勾選這個批次的學員（預設全班）：已發證只推進名單內、且未標記「未過」的學員取證，並通知他們。個人考證結果與證書編號在批次列表展開「學員結果」記錄，狀態一律讀個人取證紀錄。已發證請填實際發證日期，未填自動填今天。',
        'A class can have several certification batches. Tick the students in this batch (whole class by default): issuing only certifies ticked students who are not marked "failed", and notifies them. Record individual results and certificate numbers under "Student results" in the batch list; status always comes from the personal record. When issued, enter the actual issue date (blank defaults to today).',
        'Maaaring magkaroon ng ilang certification batch ang isang klase. Lagyan ng tsek ang mga estudyante sa batch na ito (buong klase bilang default): ang pag-issue ay magse-certify lamang sa mga naka-tsek na hindi minarkahang "failed", at aabisuhan sila. Itala ang indibidwal na resulta at numero ng sertipiko sa "Resulta ng estudyante" sa listahan ng batch; ang status ay laging mula sa personal na rekord. Kapag na-issue na, ilagay ang aktwal na petsa ng paglabas (kung walang laman, ngayon ang gagamitin).'),
      fields: [
        // 班別建立後鎖唯讀（後端也拒絕改班別）；辦理人數由名單衍生，不手填。
        { name: 'classId', label: '班別', type: 'select', required: true, disabled: Boolean(record),
          hint: record ? pickLang(lang, '班別建立後不可更改；要辦其他班別請新增批次。', 'The class cannot be changed after creation; create a new batch for another class.', 'Hindi na maaaring baguhin ang klase pagkatapos likhain; gumawa ng bagong batch para sa ibang klase.') : undefined,
          options: classes.map(item => [item.id, `${item.name}（${item.certification_name}）`]),
          onChange: record ? undefined : values => ({ studentIds: enrollments.filter(row => Number(row.class_id) === Number(values.classId)).map(row => Number(row.worker_id)) }) },
        { name: 'batchNo', label: '批次編號或名稱', required: true },
        { name: 'appliedDate', label: '辦理日期', type: 'date' },
        { name: 'status', label: '辦理狀態', type: 'select', noEmpty: true, options: BATCH_STATUSES },
        { name: 'issuedDate', label: pickLang(lang, '實際發證日期（已發證時填，未填自動填今天）', 'Actual issue date (when issued; blank defaults to today)', 'Aktwal na petsa ng paglabas (kapag na-issue; kung walang laman, ngayon)'), type: 'date' },
        { name: 'studentIds', label: '批次學員名單', type: 'studentChecklist', options: values => enrollments.filter(row => Number(row.class_id) === Number(values.classId)).map(row => [row.worker_id, row.worker_name]) },
        { name: 'note', label: '備註', type: 'textarea' },
      ],
      initial: { classId: defaultClassId, batchNo: record?.batch_no || '', appliedDate: dateText(record?.applied_date) === '—' ? '' : dateText(record?.applied_date), status: record?.status || 'preparing', issuedDate: dateText(record?.issued_date) === '—' ? '' : dateText(record?.issued_date), studentIds: initialStudentIds, note: record?.note || '' },
      submit: values => record ? save('PATCH', { resource: 'batch', id: record.id, ...values }, '已更新證照批次') : save('POST', { resource: 'batch', ...values }, '已新增證照批次'),
    });
  };
  // 個人考證結果儲存（第 14 項）：名單只留結果／證號輸入，證號直接寫個人紀錄，
  // 狀態一律讀個人紀錄（唯讀顯示），不再寫批次列證號。
  const saveBatchStudent = async (batch, row) => {
    const edit = batchEdits[`${batch.id}:${row.worker_id}`] || {};
    await save('PATCH', {
      resource: 'batch-student', batchId: batch.id, workerId: row.worker_id,
      result: edit.result ?? row.result ?? 'pending', note: row.note || '',
      ...(edit.certificateNo !== undefined ? { certificateNo: edit.certificateNo } : {}),
    }, '已記錄考證結果');
  };
  // 個人取證紀錄（第 14 項單一事實來源）：批次學員列顯示紀錄狀態與來源，可更正／退回；
  // 非批次來源（CAV／手動／案件證照）與不在批次名單內的紀錄在下方「其他來源取證紀錄」列出，
  // 沿用同一個 correctionModal 與更正 API，權限由後端驗（中心只操作自己學員、管理員可操作）。
  const certRecordOf = (batch, workerId) => certificationRecords.find(row =>
    Number(row.batch_id) === Number(batch.id) && Number(row.worker_id) === Number(workerId));
  const certStatusText = status => ({
    pending: pickLang(lang, '待確認', 'Pending', 'Nakabinbin'),
    assessment: pickLang(lang, '考照中', 'In assessment', 'Sumasailalim sa pagsusulit'),
    obtained: pickLang(lang, '已取得', 'Obtained', 'Nakuha na'),
    failed: pickLang(lang, '未過', 'Failed', 'Bumagsak'),
    revoked: pickLang(lang, '已撤銷', 'Revoked', 'Binawi'),
  }[status] || status || '—');
  const certSourceText = source => ({
    batch: pickLang(lang, '批次', 'Batch', 'Batch'),
    backfill_batch: pickLang(lang, '批次（舊資料）', 'Batch (legacy)', 'Batch (luma)'),
    cav_document: pickLang(lang, 'CAV 文件', 'CAV document', 'Dokumento ng CAV'),
    backfill_cav: pickLang(lang, 'CAV 文件（舊資料）', 'CAV document (legacy)', 'Dokumento ng CAV (luma)'),
    manual: pickLang(lang, '手動標記', 'Manual', 'Manwal'),
    backfill_manual: pickLang(lang, '手動標記（舊資料）', 'Manual (legacy)', 'Manwal (luma)'),
    case_certification: pickLang(lang, '案件必備證照', 'Case requirement', 'Kinakailangan ng kaso'),
    backfill_case: pickLang(lang, '案件必備證照（舊資料）', 'Case requirement (legacy)', 'Kinakailangan ng kaso (luma)'),
  }[source] || source || '');
  const correctionModal = record => {
    // 撤銷單一操作（第二輪第 13 項）：同證照還有其他來源撐著 obtained 時講清楚，
    // 並提供「全部一起退」勾選，避免以為退了實際沒退。
    const supporters = record.status === 'obtained' ? obtainedSupporters(certificationRecords, record) : [];
    const supporterText = supporters.length
      ? pickLang(lang,
        `注意：這張證照還有 ${supporters.length} 筆來源撐著「已取得」（${supporters.map(row => certSourceText(row.source)).join('、')}）。只退這一筆，狀態仍會顯示已取得；要真正撤銷請勾選「同證照全部一起退」。`,
        `Note: ${supporters.length} other source(s) still support "obtained" for this certification (${supporters.map(row => certSourceText(row.source)).join(', ')}). Retreating only this record will still show as obtained; tick "retreat all sources of this certification" to truly revoke.`,
        `Paalala: may ${supporters.length} pang pinagmulan na sumusuporta sa "nakuha na" para sa sertipikasyong ito (${supporters.map(row => certSourceText(row.source)).join(', ')}). Kung ito lang ang babawiin, mananatiling nakuha na ang status; lagyan ng tsek ang "bawiin lahat ng pinagmulan" para tunay na mabawi.`)
      : '';
    return setModal({
    title: pickLang(lang, `更正取證紀錄：${record.worker_name}`, `Correct certification record: ${record.worker_name}`, `Iwasto ang rekord ng sertipikasyon: ${record.worker_name}`),
    hint: [pickLang(lang,
      '個人取證紀錄是取證的單一事實來源；更正後訓練狀態與案件必備證照會跟著推導（可退回）。退回或撤銷必須填原因，更正會留下操作紀錄，且不再被批次／CAV 同步覆寫。證書編號以個人紀錄為準，在這裡修改。',
      'The personal certification record is the single source of truth; training status and case requirements follow it (including retreating). Retreating or revoking requires a reason, is audit-logged, and will not be overwritten by batch/CAV sync. The certificate number is authoritative here.',
      'Ang personal na rekord ng sertipikasyon ang iisang pinagmumulan ng katotohanan; sumusunod dito ang status ng pagsasanay at mga kinakailangan ng kaso (kasama ang pagbawi). Ang pagbawi ay nangangailangan ng dahilan, naka-log, at hindi na mapapatungan ng batch/CAV sync. Dito ang authoritative na numero ng sertipiko.'),
      supporterText].filter(Boolean).join(' '),
    fields: [
      { name: 'status', label: pickLang(lang, '取證狀態', 'Certification status', 'Status ng sertipikasyon'), type: 'select', noEmpty: true,
        options: ['pending', 'assessment', 'obtained', 'failed', 'revoked'].map(value => [value, certStatusText(value)]) },
      { name: 'certificateNo', label: pickLang(lang, '證書編號', 'Certificate no.', 'Numero ng sertipiko') },
      { name: 'issuedDate', label: pickLang(lang, '發證日期', 'Issue date', 'Petsa ng paglabas'), type: 'date' },
      ...(supporters.length ? [{ name: 'revokeAll', type: 'checkbox',
        label: pickLang(lang, `同證照全部一起退（另 ${supporters.length} 筆來源）`, `Retreat all sources of this certification (${supporters.length} more)`, `Bawiin lahat ng pinagmulan ng sertipikasyong ito (${supporters.length} pa)`) }] : []),
      { name: 'note', label: pickLang(lang, '更正原因（退回／撤銷必填）', 'Correction reason (required to retreat/revoke)', 'Dahilan ng pagwawasto (kinakailangan sa pagbawi)'), type: 'textarea', maxLength: 300 },
    ],
    initial: { status: record.status, certificateNo: record.certificate_no || '', issuedDate: record.issued_date || '', note: '', revokeAll: false },
    submit: values => save('PATCH', { resource: 'certification-record', recordId: record.id, ...values },
      pickLang(lang, '已更正取證紀錄', 'Certification record corrected', 'Naiwasto ang rekord ng sertipikasyon')),
    });
  };
  // 結訓證據未達標確認放行（第 7 項）：留紀錄、不擋結訓；可取消。
  const overrideModal = student => setModal({
    title: pickLang(lang, `確認放行：${student.name}`, `Confirm release: ${student.name}`, `Kumpirmahin ang pag-release: ${student.name}`),
    hint: pickLang(lang, '學習證據未達標只警告、不擋結訓。確認放行後會留下紀錄（誰、何時、備註）與放行當下的證據快照（單元／測驗／出席率與未達標原因），例外清單仍會標示已放行；發結業證書時有放行紀錄就不必再確認警告。',
      'Unmet learning evidence only warns; it does not block completion. Confirming release leaves a record (who, when, note) plus a snapshot of the evidence at release time (unit/quiz/attendance rates and unmet reasons), and the exception list still shows it as released. With a release record, issuing the completion certificate needs no extra warning confirmation.',
      'Babala lamang ang hindi natugunang ebidensya ng pag-aaral; hindi nito hinaharangan ang pagtatapos. Ang pagkumpirma ay mag-iiwan ng rekord (sino, kailan, tala) at snapshot ng ebidensya sa oras ng release (unit/quiz/attendance rates at mga dahilan), at ipapakita pa rin ito bilang na-release. Kung may release record, hindi na kailangan ng karagdagang kumpirmasyon sa pag-isyu ng sertipiko ng pagtatapos.'),
    fields: [{ name: 'note', label: '放行備註', type: 'textarea', maxLength: 300 }],
    initial: { note: '' },
    submit: values => save('POST', { resource: 'completion-override', enrollmentId: student.enrollmentId, note: values.note }, '已確認放行'),
  });
  const cancelOverride = async student => {
    setSaving(true);
    try {
      await request('DELETE', null, `?resource=completion-override&id=${encodeURIComponent(student.enrollmentId)}`);
      await load(centerId);
      setMessage({ type: 'success', text: '已取消確認放行' });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  };
  // 出席率顯示（第 16 項）：尚無紀錄顯示「尚無紀錄」，不誤報 0%。
  const attendanceText = stat => stat?.percent === null || stat?.percent === undefined
    ? pickLang(lang, '尚無紀錄', 'No records', 'Wala pang rekord')
    : `${stat.percent}%（${stat.attended}/${stat.sessions}${stat.days ? pickLang(lang, ` · 點名 ${stat.days} 天`, ` · ${stat.days} day(s) recorded`, ` · ${stat.days} araw na naitala`) : ''}）`;
  const attendanceStatOf = (classId, workerId) => attendanceSummary(
    attendance.find(row => Number(row.class_id) === Number(classId) && Number(row.worker_id) === Number(workerId)) || {});
  const ATTENDANCE_LABELS = {
    present: pickLang(lang, '出席', 'Present', 'Present'),
    absent: pickLang(lang, '缺席', 'Absent', 'Absent'),
    late: pickLang(lang, '遲到', 'Late', 'Late'),
    leave: pickLang(lang, '請假', 'On leave', 'Naka-leave'),
  };
  // 儲存整班點名：未改動的學員以預設「出席」送出（全到只按儲存即可）。
  const saveAttendance = async cls => {
    const roster = enrolledIn(cls);
    if (!roster.length) { setMessage({ type: 'error', text: pickLang(lang, '這個班別還沒有學員報名。', 'No students are enrolled in this class yet.', 'Wala pang estudyanteng naka-enroll sa klaseng ito.') }); return; }
    setSaving(true);
    try {
      const result = await request('POST', {
        resource: 'attendance', classId: cls.id, date: attendanceDate,
        records: roster.map(item => ({ workerId: item.worker_id, status: attendanceEdits[Number(item.worker_id)] || 'present' })),
      });
      await load(centerId);
      setMessage({ type: 'success', text: pickLang(lang, `已記錄 ${cls.name} ${result.date} 出席（${result.saved} 位）。`, `Attendance saved for ${cls.name} on ${result.date} (${result.saved} students).`, `Na-save ang attendance ng ${cls.name} noong ${result.date} (${result.saved} estudyante).`) });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  };
  const clearAttendanceDay = async cls => {
    const ask = pickLang(lang, `清除 ${cls.name} ${attendanceDate} 的整日出席紀錄？`, `Clear all attendance records for ${cls.name} on ${attendanceDate}?`, `Burahin ang lahat ng attendance record ng ${cls.name} noong ${attendanceDate}?`);
    if (!(await hrConfirm(ask, { lang, confirmLabel: pickLang(lang, '清除', 'Clear', 'Burahin') }))) return;
    setSaving(true);
    try {
      await request('DELETE', null, `?resource=attendance&id=${encodeURIComponent(cls.id)}&date=${encodeURIComponent(attendanceDate)}`);
      setAttendanceEdits({});
      await load(centerId);
      setMessage({ type: 'success', text: pickLang(lang, '已清除該日出席紀錄。', 'Attendance records for that day cleared.', 'Nabura na ang attendance record sa araw na iyon.') });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  };
  // 確認／駁回學員自簽（第二輪第 15 項）：確認時帶面板目前選的狀態（可更正遲到／請假）；
  // 確認後才計入出席率。處理完重讀中心資料與單日面板。
  const decideSelfCheckins = async (cls, decisions) => {
    if (!decisions.length) return;
    setSaving(true);
    try {
      const result = await request('POST', { resource: 'attendance-confirm', classId: cls.id, date: attendanceDate, decisions });
      await load(centerId);
      setAttendanceReload(current => current + 1);
      setMessage({ type: 'success', text: pickLang(lang,
        `${cls.name} ${result.date} 自簽處理完成：確認 ${result.confirmed} 位、駁回 ${result.rejected} 位。`,
        `${cls.name} ${result.date} check-ins processed: ${result.confirmed} confirmed, ${result.rejected} rejected.`,
        `Natapos ang check-in ng ${cls.name} noong ${result.date}: ${result.confirmed} nakumpirma, ${result.rejected} tinanggihan.`) });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  };
  // 結業證書（第 16 項）：已發證直接下載 PDF；未發證且班別已結訓才顯示發證按鈕（後端再驗資格）。
  const certificateOf = enrollmentId => completionCertificates.find(row => Number(row.enrollment_id) === Number(enrollmentId)) || null;
  const certificatePdfData = cert => ({
    studentName: cert.student_name, courseName: cert.course_name, certificationName: cert.certification_name,
    className: cert.class_name, centerName: cert.center_name,
    trainingStartDate: dateText(cert.training_start_date) === '—' ? '' : dateText(cert.training_start_date),
    trainingEndDate: dateText(cert.training_end_date) === '—' ? '' : dateText(cert.training_end_date),
    certificateNo: cert.certificate_no, batchCertificateNo: cert.batch_certificate_no || '', issuedAt: cert.issued_at,
  });
  const issueCertificate = async (item, confirmEvidenceWarning = false) => {
    setSaving(true);
    try {
      const result = await request('POST', { resource: 'completion-certificate', enrollmentId: item.id, confirmEvidenceWarning });
      await load(centerId);
      setMessage({ type: 'success', text: result.alreadyIssued
        ? pickLang(lang, `${item.worker_name} 的結業證書已發過（編號 ${result.certificate.certificate_no}）。`, `${item.worker_name}'s completion certificate was already issued (No. ${result.certificate.certificate_no}).`, `Na-isyu na ang sertipiko ni ${item.worker_name} (No. ${result.certificate.certificate_no}).`)
        : pickLang(lang, `已發給 ${item.worker_name} 結業證書（編號 ${result.certificate.certificate_no}），可下載 PDF。`, `Completion certificate issued to ${item.worker_name} (No. ${result.certificate.certificate_no}). You can download the PDF now.`, `Na-isyu na ang sertipiko kay ${item.worker_name} (No. ${result.certificate.certificate_no}). Maaari nang i-download ang PDF.`) });
    } catch (error) {
      // 證據未達標且無放行紀錄：發證前警告確認（不硬擋），確認後帶旗標重送。
      if (error.code === 'evidence_warning' && !confirmEvidenceWarning) {
        setSaving(false);
        const reasons = (error.payload?.evidence?.reasons || []).join(', ');
        const ask = pickLang(lang,
          `${item.worker_name} 的學習證據未達標（${reasons}）且沒有確認放行紀錄。仍要發結業證書嗎？`,
          `${item.worker_name}'s learning evidence is below the bar (${reasons}) with no release record. Issue the completion certificate anyway?`,
          `Mababa sa pamantayan ang ebidensya ng pag-aaral ni ${item.worker_name} (${reasons}) at walang release record. I-isyu pa rin ang sertipiko ng pagtatapos?`);
        if (await hrConfirm(ask, { lang, confirmLabel: pickLang(lang, '仍要發證', 'Issue anyway', 'I-isyu pa rin'), danger: false })) {
          await issueCertificate(item, true);
        }
        return;
      }
      setMessage({ type: 'error', text: error.message });
    }
    finally { setSaving(false); }
  };

  // 發證資格與 API 同一套（certificateEligibility，第二輪第 11、13 項）：班別已結訓，
  // 或個人取證紀錄已取得（同班別或同證照名稱，與 API 口徑一致；不再讀批次舊證據）。
  const recordObtainedFor = (cls, workerId) => certificationRecords.some(record =>
    Number(record.worker_id) === Number(workerId) && record.status === 'obtained'
    && (Number(record.class_id) === Number(cls.id) || record.certification_name === cls.certification_name));
  const certificateEligible = (cls, item) => certificateEligibility({
    endDate: dateText(cls.training_end_date), today: today(), recordObtained: recordObtainedFor(cls, item.worker_id),
  }).ok;
  const pendingCertificatesOf = cls => enrolledIn(cls)
    .filter(item => !certificateOf(item.id) && certificateEligible(cls, item));
  const issueCertificatesForClass = async cls => {
    const pending = pendingCertificatesOf(cls);
    if (!pending.length) return;
    const ask = pickLang(lang, `一次發給 ${cls.name} 班 ${pending.length} 位已符合資格學員結業證書？發證後會推播通知學員。`,
      `Issue completion certificates to all ${pending.length} eligible student(s) in ${cls.name}? Students will be notified.`,
      `I-isyu ang sertipiko ng pagtatapos sa lahat ng ${pending.length} karapat-dapat na estudyante sa ${cls.name}? Aabisuhan ang mga estudyante.`);
    if (!(await hrConfirm(ask, { lang, confirmLabel: pickLang(lang, '一鍵發全部', 'Issue all', 'I-isyu lahat'), danger: false }))) return;
    setSaving(true);
    try {
      let result = await request('POST', { resource: 'completion-certificates-batch', classId: cls.id });
      // 證據未達標且無放行紀錄者批次先跳過（不靜默繞過警告）：列名確認後帶旗標重送。
      if (result.warningSkipped) {
        const names = (result.warningStudents || []).map(item => item.workerName).join('、');
        const warnAsk = pickLang(lang,
          `${result.warningSkipped} 位學員（${names}）學習證據未達標且沒有確認放行紀錄，尚未發證。仍要發給他們結業證書嗎？`,
          `${result.warningSkipped} student(s) (${names}) are below the learning-evidence bar with no release record and were not issued yet. Issue their certificates anyway?`,
          `${result.warningSkipped} estudyante (${names}) ang mababa sa pamantayan ng ebidensya at walang release record, hindi pa na-isyuhan. I-isyu pa rin ang kanilang sertipiko?`);
        if (await hrConfirm(warnAsk, { lang, confirmLabel: pickLang(lang, '仍要發證', 'Issue anyway', 'I-isyu pa rin'), danger: false })) {
          const retry = await request('POST', { resource: 'completion-certificates-batch', classId: cls.id, confirmEvidenceWarning: true });
          result = { ...retry, issued: result.issued + retry.issued, alreadyIssued: result.alreadyIssued + retry.alreadyIssued,
            skipped: retry.skipped, warningSkipped: retry.warningSkipped };
        }
      }
      await load(centerId);
      setMessage({ type: 'success', text: pickLang(lang,
        `已發 ${result.issued} 張結業證書${result.alreadyIssued ? `（${result.alreadyIssued} 位已發過）` : ''}${result.skipped ? `，${result.skipped} 位尚未符合資格` : ''}${result.warningSkipped ? `，${result.warningSkipped} 位證據未達標待確認未發` : ''}。`,
        `Issued ${result.issued} completion certificate(s)${result.alreadyIssued ? ` (${result.alreadyIssued} already issued)` : ''}${result.skipped ? `, ${result.skipped} not eligible yet` : ''}${result.warningSkipped ? `, ${result.warningSkipped} below evidence bar, not issued pending confirmation` : ''}.`,
        `Na-isyu ang ${result.issued} sertipiko ng pagtatapos${result.alreadyIssued ? ` (${result.alreadyIssued} na-isyu na)` : ''}${result.skipped ? `, ${result.skipped} hindi pa karapat-dapat` : ''}${result.warningSkipped ? `, ${result.warningSkipped} mababa sa ebidensya, hindi pa na-isyu` : ''}.`) });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  };
  // 第二輪第 7–10 項共用動作：繳費回報核准／退回、意願核准／婉拒、批次記收費、
  // 批次結果整表儲存、結訓批次發證書。全部走後端驗權限與範圍，成功後重載。
  const decidePaymentReport = async (item, decision) => {
    setSaving(true);
    try {
      const result = await request('POST', { resource: 'payment-report-decision', enrollmentId: item.id, decision });
      await load(centerId);
      setMessage({ type: 'success', text: decision === 'reject'
        ? pickLang(lang, `已退回 ${item.worker_name} 的繳費回報。`, `Payment report from ${item.worker_name} rejected.`, `Tinanggihan ang ulat ng bayad ni ${item.worker_name}.`)
        : result.partial
          ? pickLang(lang, `已核准 ${item.worker_name} 的繳費回報（部分繳費，僅開預覽，補齊後開通）。`, `Approved ${item.worker_name}'s payment report (partial payment — preview only until paid in full).`, `Inaprubahan ang ulat ng bayad ni ${item.worker_name} (bahagyang bayad — preview lang hanggang mabayaran nang buo).`)
          : pickLang(lang, `已核准 ${item.worker_name} 的繳費回報，課程已開通。`, `Approved ${item.worker_name}'s payment report — course is open.`, `Inaprubahan ang ulat ng bayad ni ${item.worker_name} — bukas na ang kurso.`) });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  };
  const decideEnrollmentRequest = async (req, decision) => {
    setSaving(true);
    try {
      await request('POST', { resource: 'enrollment-request-decision', requestId: req.id, decision });
      await load(centerId);
      setMessage({ type: 'success', text: decision === 'approve'
        ? pickLang(lang, `已核准 ${req.worker_name} 加入「${req.class_name}」班。`, `Approved ${req.worker_name} for the "${req.class_name}" class.`, `Inaprubahan si ${req.worker_name} para sa klaseng "${req.class_name}".`)
        : pickLang(lang, `已婉拒 ${req.worker_name} 的報名意願。`, `Declined ${req.worker_name}'s enrollment interest.`, `Tinanggihan ang interes ni ${req.worker_name} na mag-enroll.`) });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  };
  // 批次記收費：勾選該班未繳／部分繳費學員，金額空白＝各課程費用，一次送出整批儲存。
  const bulkPaymentModal = cls => {
    const targets = enrolledIn(cls).filter(item => !isPaid(item));
    if (!targets.length) { setMessage({ type: 'error', text: pickLang(lang, '這個班別沒有未繳費學員。', 'No unpaid students in this class.', 'Walang estudyanteng hindi pa bayad sa klaseng ito.') }); return; }
    const course = courses.find(row => Number(row.id) === Number(cls.course_id));
    setModal({
      title: pickLang(lang, `批次記收費：${cls.name}`, `Record payments in bulk: ${cls.name}`, `I-record ang mga bayad nang maramihan: ${cls.name}`),
      hint: pickLang(lang,
        `勾選已收到學費的學員一次記收費。金額空白＝課程費用${course?.fee != null ? `（${feeText(course)}）` : ''}；填了小於課程費用的金額會記為部分繳費（僅開預覽）。任一筆有誤整批不儲存。`,
        `Tick the students whose tuition you have received and record them all at once. Blank amount = course fee${course?.fee != null ? ` (${feeText(course)})` : ''}; an amount below the fee is recorded as a partial payment (preview only). If any entry is invalid, nothing is saved.`,
        `Lagyan ng tsek ang mga estudyanteng natanggap na ang bayad at i-record lahat nang sabay. Walang laman na halaga = bayad sa kurso${course?.fee != null ? ` (${feeText(course)})` : ''}; ang halagang mas mababa sa bayad ay bahagyang bayad (preview lang). Kung may mali, walang mase-save.`),
      fields: [
        { name: 'enrollmentIds', label: pickLang(lang, '學員（可多選）', 'Students (multiple)', 'Mga estudyante (maramihan)'), type: 'studentChecklist', options: targets.map(item => [item.id, item.worker_name]) },
        { name: 'amountPaid', label: pickLang(lang, '每人收到的金額（空白＝課程費用）', 'Amount received per student (blank = course fee)', 'Halagang natanggap bawat estudyante (walang laman = bayad sa kurso)'), type: 'number', step: '0.01' },
        { name: 'method', label: '收費方式', type: 'select', noEmpty: true, options: PAYMENT_METHOD_OPTIONS },
        { name: 'paidDate', label: '收費日期', type: 'date' },
      ],
      initial: { enrollmentIds: targets.map(item => Number(item.id)), amountPaid: '', method: 'cash', paidDate: today() },
      submit: async values => {
        if (!values.enrollmentIds?.length) { setMessage({ type: 'error', text: pickLang(lang, '請勾選學員。', 'Please tick at least one student.', 'Mag-tsek ng kahit isang estudyante.') }); return; }
        setSaving(true);
        try {
          const result = await request('POST', { resource: 'enrollment-payment-bulk',
            items: values.enrollmentIds.map(enrollmentId => ({ enrollmentId, amountPaid: values.amountPaid === '' ? undefined : values.amountPaid, method: values.method, paidDate: values.paidDate })) });
          setModal(null);
          await load(centerId);
          const partialCount = (result.results || []).filter(item => item.partial).length;
          setMessage({ type: 'success', text: pickLang(lang,
            `已批次記收費 ${result.results.length} 人${partialCount ? `（其中 ${partialCount} 人部分繳費，僅開預覽）` : ''}。`,
            `Recorded payments for ${result.results.length} student(s)${partialCount ? ` (${partialCount} partial — preview only)` : ''}.`,
            `Na-record ang bayad ng ${result.results.length} estudyante${partialCount ? ` (${partialCount} bahagya — preview lang)` : ''}.`) });
        } catch (error) { setMessage({ type: 'error', text: error.message }); }
        finally { setSaving(false); }
      },
    });
  };
  // 批次結果整表儲存：全部通過＋改例外（先在列上改未過者，再按全部通過儲存），或整表照目前編輯儲存。
  const saveBatchResultsBulk = async (batch, roster, allPassed) => {
    const results = roster.map(item => {
      const edit = batchEdits[`${batch.id}:${item.worker_id}`] || {};
      const entry = { workerId: item.worker_id };
      if (edit.result !== undefined) entry.result = edit.result;
      else if (!allPassed) entry.result = item.result || 'pending';
      if (edit.certificateNo !== undefined) entry.certificateNo = edit.certificateNo;
      return entry;
    }).filter(entry => entry.result !== undefined || entry.certificateNo !== undefined);
    setSaving(true);
    try {
      const result = await request('POST', { resource: 'batch-results', batchId: batch.id, allPassed: Boolean(allPassed), results });
      await load(centerId);
      setMessage({ type: 'success', text: pickLang(lang,
        `已整表儲存 ${result.saved} 人考證結果（通過 ${result.counts.passed || 0}、未過 ${result.counts.failed || 0}、待確認 ${result.counts.pending || 0}）。`,
        `Saved results for ${result.saved} student(s) (${result.counts.passed || 0} passed, ${result.counts.failed || 0} failed, ${result.counts.pending || 0} pending).`,
        `Na-save ang resulta ng ${result.saved} estudyante (${result.counts.passed || 0} pumasa, ${result.counts.failed || 0} bumagsak, ${result.counts.pending || 0} nakabinbin).`) });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  };
  // 催促效果標記（第 7 項）：催後已學習／仍無活動／需真人（送達催促 ≥2 次仍無活動）。
  const effectTag = (item, student) => {
    const effect = nudgeEffect({
      deliveredCount: (item?.lagging_delivered_count || 0) + (item?.tuition_delivered_count || 0),
      lastDeliveredAt: [item?.lagging_last_delivered_at, item?.tuition_last_delivered_at].filter(Boolean).sort().pop() || null,
      lastActivityAt: student?.lastActivity || null,
    });
    if (effect.needsHuman) return { kind: 'needs-human', label: pickLang(lang, '需真人介入', 'Needs personal follow-up', 'Kailangan ng personal na follow-up') };
    if (effect.state === 'studied-after') return { kind: 'studied-after', label: pickLang(lang, '催後已學習', 'Studied after reminder', 'Nag-aral pagkatapos ng paalala') };
    if (effect.state === 'no-activity') return { kind: 'no-activity', label: pickLang(lang, '催後仍無活動', 'Still no activity after reminder', 'Wala pa ring aktibidad pagkatapos ng paalala') };
    return null;
  };

  // minmax(0, 1fr)：單欄 grid 預設會被最寬的內容（表格）撐開，手機上整頁就會超出螢幕。
    return <div className={styles.tcWorkspace} style={{ ...THEME, display: 'grid', gap: 16, gridTemplateColumns: 'minmax(0, 1fr)' }}>
    {self && <nav className={`workspace-tabs${navGroups.length <= 6 ? ' nav-show-all' : ''}`} aria-label={pickLang(lang, '工作區分頁', 'Workspace tabs')}>
      {navGroups.map(group => { const Icon = GROUP_ICONS[group.id]; const active = activeGroupId === group.id; return <button key={group.id} type="button" data-tour={`tc-tab-${group.id}`} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined} onClick={() => openGroup(group)}><Icon size={17} aria-hidden="true" />{pickLang(lang, group.label, group.labelEn, group.labelTl)}{group.id === 'chat' && <HrChatUnreadBadge />}</button>; })}<HrMobileNavMore total={navGroups.length} activeIndex={navGroups.findIndex(group => group.id === activeGroupId)} />
    </nav>}
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div><h2>{self ? center.display_name : '訓練中心工作區'}</h2><p>管理訓練中心老師持有的證照、證照課程、依證照開班的訓練／考證／取證日期，以及班別的證照批次。</p></div>
        {!self && <label className={styles.filterField}>訓練中心<select className={styles.inlineSelect} value={centerId} onChange={event => { setData(null); setLearningCourseId(null); void load(event.target.value); }}>{data.centers.map(item => <option key={item.id} value={item.id}>{item.display_name}{item.active ? '' : '（停用）'}</option>)}</select></label>}
      </div>
      {message && <p className={`${styles.message} ${message.type === 'error' ? styles.messageError : styles.messageSuccess}`} role="status">{message.text}</p>}
      {!self && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '0 4px 4px' }}>
        {navGroups.map(group => <button key={group.id} data-tour={`tc-tab-${group.id}`} className={activeGroupId === group.id ? styles.primaryButton : styles.secondaryButton} onClick={() => openGroup(group)}>{pickLang(lang, group.label, group.labelEn, group.labelTl)}</button>)}
      </div>}
    </section>

    {/* 次層切換：學員（學員報名／訓練安排）、班別（開班與日期／證照批次／課程）才有，沿用管理頁 viewTabs 樣式。 */}
    {activeGroup && activeGroup.subs.length > 1 && <div className={styles.viewTabs} role="tablist" aria-label={pickLang(lang, `${activeGroup.label}子分頁`, `${activeGroup.labelEn} sub-tabs`)} style={{ margin: 0, justifySelf: 'start' }}>
      {activeGroup.subs.map(sub => <button key={sub.id} type="button" role="tab" data-tour={`tc-sub-${sub.id}`} aria-selected={tab === sub.id} className={tab === sub.id ? styles.viewTabActive : styles.viewTab} onClick={() => setTab(sub.id)}><span>{sub.label}</span></button>)}
    </div>}

    {/* 「更多」清單頁：操作紀錄收在這裡（比照其他角色的更多頁），點進去才是紀錄內容。 */}
    {tab === 'more' && <section className={styles.panel}>
      <div className={styles.panelHeader}><div><h2>更多</h2></div></div>
      <div style={{ display: 'grid', gap: 8, padding: '0 20px 20px' }}>
        <button type="button" className={styles.secondaryButton} style={{ justifyContent: 'flex-start', height: 'auto', minHeight: 52, padding: '12px 16px' }} onClick={() => setTab('audit')}><ScrollText size={18} aria-hidden="true" /><span style={{ flex: 1, textAlign: 'left' }}>操作紀錄</span><ChevronRight size={18} aria-hidden="true" /></button>
        <button type="button" className={styles.secondaryButton} style={{ justifyContent: 'flex-start', height: 'auto', minHeight: 52, padding: '12px 16px' }} onClick={paymentInstructionsModal}><Wallet size={18} aria-hidden="true" /><span style={{ flex: 1, textAlign: 'left' }}>{pickLang(lang, '繳費方式設定', 'Tuition payment instructions', 'Setting ng paraan ng pagbabayad')}{center.payment_instructions ? '' : pickLang(lang, '（尚未設定，催繳通知只會請學員聯絡中心）', ' (not set yet — reminders only ask students to contact the center)', ' (hindi pa naka-set — sasabihin lang ng paalala na makipag-ugnayan sa sentro)')}</span><ChevronRight size={18} aria-hidden="true" /></button>
      </div>
    </section>}

    {/* 「今天」上半部：落後學員、快到期的班與老師證照到期；學習與成績明細在下方同分頁的第二段。 */}
    {tab === 'today' && (() => {
      const phases = classes.map(item => classPhase(item)[0]);
      const upcoming = classes.flatMap(item => [['開訓', item.training_start_date], ['考證', item.exam_date], ['取證', item.certificate_issue_date]]
        .filter(([, date]) => date).map(([kind, date]) => ({ key: `${item.id}-${kind}`, kind, date: dateText(date), days: daysFromToday(date), item })))
        .filter(event => event.days >= 0 && event.days <= 60).sort((a, b) => a.days - b.days);
      const expiring = holdings.filter(item => item.expires_date && daysFromToday(item.expires_date) <= 60)
        .map(item => ({ ...item, days: daysFromToday(item.expires_date), teacher: teachers.find(t => Number(t.id) === Number(item.teacher_id)) }))
        .sort((a, b) => a.days - b.days);
      // 久沒學習的學員（全部班別，不受下方明細的班別篩選影響）分三區，不催錯對象：
      // 落後（已繳費且已開班）／未繳費（還進不了學習頁，要催繳）／未開班（還沒開始，不催）。
      // 最久沒學習的排最前面，從未學習的在最前。
      const progressGroups = buildStudentProgress({ classes, enrollments, units, progress: data.progress || [], quizzes: data.quizzes || [], flashcards: data.flashcards || [], activity: data.activity || [], attendance });
      const enrollmentOf = student => enrollments.find(item => Number(item.id) === Number(student.enrollmentId)) || {};
      // 結訓例外（第 7 項）：證據未達標且 30 天內結訓（或已過結訓日），依剩餘完成率÷剩餘天數排序，最來不及在前。
      const exceptions = completionExceptions(progressGroups, { overrides: completionOverrides.map(row => row.enrollment_id) });
      // 一直考不過（第 11 項）：同單元作答多次仍未通過。
      const struggling = strugglingStudents(progressGroups);
      // 今天頁去重待辦（第二輪第 8 項）：每人一列多標籤一鍵動作，逾期置頂；
      // 未繳口徑與學員頁一致（全部未繳／部分繳費），人數去重、標籤數分開標明。
      const studentOf = new Map(progressGroups.flatMap(group => group.students.map(student => [Number(student.enrollmentId), { ...student, cls: group.cls }])));
      const exceptionIds = new Set(exceptions.map(student => Number(student.enrollmentId)));
      // 期限全鏈風險（第二輪第 16 項）：後端逐筆推算，來不及／緊繃進今日待辦標籤，
      // 無法判定（缺關鍵日期）在下方全鏈面板明說，不假裝安全；只示警不擋流程。
      const chainOf = new Map(deadlineChains.map(row => [Number(row.enrollment_id), row]));
      const chainAlerts = deadlineChains.filter(row => ['late', 'tight'].includes(row.chain?.status))
        .sort((a, b) => (a.chain.minBufferDays ?? 0) - (b.chain.minBufferDays ?? 0));
      const chainUnknown = deadlineChains.filter(row => row.chain?.status === 'unknown');
      const strugglingIds = new Set(struggling.map(student => Number(student.enrollmentId)));
      const todayText = today();
      const todoRows = enrollments.map(item => {
        const cls = classes.find(row => Number(row.id) === Number(item.class_id)) || {};
        const student = studentOf.get(Number(item.id));
        const tags = [];
        const classStarted = dateText(cls.training_start_date) <= todayText;
        const classEnded = dateText(cls.training_end_date) < todayText;
        if (item.payment_reported_at) tags.push({ kind: 'payment-reported', overdue: true });
        const effect = effectTag(item, student);
        if (effect?.kind === 'needs-human') tags.push({ kind: 'needs-human', overdue: true });
        if (student?.laggingBucket === 'lagging') tags.push({ kind: 'lagging', overdue: Boolean(student.risk?.daysLeft !== null && student.risk?.daysLeft < 0) });
        if (!isPaid(item)) tags.push({ kind: 'unpaid', overdue: classStarted });
        if (!item.consent_signed) tags.push({ kind: 'consent', overdue: classStarted });
        if (item.missing_documents?.length) tags.push({ kind: 'documents', overdue: classEnded, detail: item.missing_documents.join('、') });
        if (exceptionIds.has(Number(item.id))) tags.push({ kind: 'exception', overdue: Boolean(student?.risk?.daysLeft !== null && student?.risk?.daysLeft < 0) });
        const chainRow = chainOf.get(Number(item.id));
        if (chainRow && ['late', 'tight'].includes(chainRow.chain?.status)) {
          tags.push({ kind: 'deadline-chain', overdue: chainRow.chain.status === 'late', detail: deadlineChainSummary(lang, chainRow.chain) });
        }
        if (strugglingIds.has(Number(item.id))) tags.push({ kind: 'struggling' });
        if (classEnded && !certificateOf(item.id)) tags.push({ kind: 'certificate', overdue: true });
        return { workerId: item.worker_id, name: item.worker_name, enrollmentId: item.id, classId: item.class_id, className: cls.name || '', tags };
      });
      for (const req of enrollmentRequests) {
        todoRows.push({ workerId: req.worker_id, name: req.worker_name, enrollmentId: null, classId: req.class_id, className: req.class_name,
          tags: [{ kind: 'enrollment-request', overdue: true, requestId: req.id, requestKind: req.kind }] });
      }
      const todos = buildTodayTodos(todoRows);
      const TODO_LABELS = {
        'payment-reported': pickLang(lang, '繳費回報待確認', 'Payment report to confirm', 'Ulat ng bayad na kukumpirmahin'),
        'enrollment-request': pickLang(lang, '報名意願待核准', 'Enrollment interest to approve', 'Interes na mag-enroll na aaprubahan'),
        'needs-human': pickLang(lang, '需真人介入', 'Needs personal follow-up', 'Kailangan ng personal na follow-up'),
        lagging: pickLang(lang, '落後', 'Behind schedule', 'Nahuhuli'),
        unpaid: pickLang(lang, '未繳費', 'Unpaid', 'Hindi pa bayad'),
        consent: pickLang(lang, '未簽同意書', 'Consent not signed', 'Hindi pa napirmahan ang consent'),
        documents: pickLang(lang, '缺文件', 'Missing documents', 'Kulang na dokumento'),
        exception: pickLang(lang, '結訓證據未達標', 'Completion evidence below bar', 'Mababa ang ebidensya ng pagtatapos'),
        struggling: pickLang(lang, '一直考不過', 'Repeatedly failing quizzes', 'Paulit-ulit na bumabagsak sa quiz'),
        certificate: pickLang(lang, '結業證書待發', 'Completion certificate to issue', 'Sertipiko ng pagtatapos na i-issue'),
        'deadline-chain': pickLang(lang, '期限全鏈風險', 'Deadline-chain risk', 'Panganib sa deadline chain'),
      };
      const todoAction = (person, tag) => {
        const item = enrollments.find(row => Number(row.id) === Number(tag.enrollmentId)) || {};
        const student = studentOf.get(Number(tag.enrollmentId));
        const btn = (label, onClick, disabled = false) => <button type="button" className={styles.smallButton} disabled={disabled || saving} onClick={onClick}>{label}</button>;
        switch (tag.kind) {
          case 'payment-reported': return <>{btn(pickLang(lang, '核准繳費', 'Approve payment', 'Aprubahan ang bayad'), () => void decidePaymentReport(item, 'approve'))}{btn(pickLang(lang, '退回', 'Reject', 'Tanggihan'), () => void decidePaymentReport(item, 'reject'))}</>;
          case 'enrollment-request': {
            const req = enrollmentRequests.find(row => Number(row.id) === Number(tag.requestId)) || {};
            return <>{btn(pickLang(lang, '核准入班', 'Approve enrollment', 'Aprubahan ang enrollment'), () => void decideEnrollmentRequest(req, 'approve'))}{btn(pickLang(lang, '婉拒', 'Decline', 'Tanggihan'), () => void decideEnrollmentRequest(req, 'reject'))}</>;
          }
          case 'lagging': return btn(pickLang(lang, '推播提醒', 'Send reminder', 'Magpadala ng paalala'), () => void nudgeOne(tag.enrollmentId, 'lagging', person.name), nudging === `${tag.enrollmentId}:lagging`);
          case 'unpaid': return <>{btn(pickLang(lang, '催繳', 'Remind to pay', 'Paalala sa bayad'), () => void nudgeOne(tag.enrollmentId, 'tuition', person.name), nudging === `${tag.enrollmentId}:tuition`)}{btn(pickLang(lang, '記收費', 'Record payment', 'I-record ang bayad'), () => paymentModal(item))}</>;
          case 'consent': return btn(pickLang(lang, '催簽', 'Remind to sign', 'Paalala na pumirma'), () => void nudgeOne(tag.enrollmentId, 'consent', person.name), nudging === `${tag.enrollmentId}:consent`);
          case 'documents': return btn(pickLang(lang, '催補文件', 'Remind about documents', 'Paalala sa dokumento'), () => void nudgeOne(tag.enrollmentId, 'documents', person.name), nudging === `${tag.enrollmentId}:documents`);
          case 'certificate': return btn(pickLang(lang, '發結業證書', 'Issue certificate', 'Mag-isyu ng sertipiko'), () => void issueCertificate(item));
          case 'exception': return student && completionOverrides.some(row => Number(row.enrollment_id) === Number(tag.enrollmentId))
            ? btn(pickLang(lang, '取消放行', 'Cancel release', 'Kanselahin ang release'), () => void cancelOverride(student))
            : btn(pickLang(lang, '確認放行', 'Confirm release', 'Kumpirmahin ang release'), () => student && overrideModal(student));
          default: return null;
        }
      };
      // 班級層待辦：今日未點名、批次待發證、證書待發（一鍵批次發）。
      const attendanceTodayOf = new Map(attendanceToday.map(row => [Number(row.class_id), row.records]));
      // 待確認自簽（第二輪第 15 項）依班別＋日期分組進班級待辦；今天已有自簽待確認時
      // 不再重複列「今日未點名」（確認自簽就是要做的事）。
      const pendingByClassDate = new Map();
      for (const row of attendancePending) {
        const key = `${row.class_id}:${dateText(row.session_date)}`;
        pendingByClassDate.set(key, [...(pendingByClassDate.get(key) || []), row]);
      }
      const classTasks = classes.flatMap(cls => {
        const tasks = [];
        const inSession = dateText(cls.training_start_date) <= todayText && todayText <= dateText(cls.training_end_date);
        const roster = enrolledIn(cls);
        for (const [key, rows] of pendingByClassDate) {
          if (Number(rows[0].class_id) !== Number(cls.id)) continue;
          const date = key.split(':')[1];
          tasks.push({ key: `att-confirm-${key}`, cls, kind: 'attendance-confirm', date,
            label: pickLang(lang, `${date} 學員自簽待確認（${rows.length} 人）`, `Student check-ins to confirm on ${date} (${rows.length})`, `Check-in ng estudyante na kukumpirmahin noong ${date} (${rows.length})`) });
        }
        if (inSession && roster.length && !attendanceTodayOf.get(Number(cls.id)) && !pendingByClassDate.has(`${cls.id}:${todayText}`)) {
          tasks.push({ key: `att-${cls.id}`, cls, kind: 'attendance',
            label: pickLang(lang, `今日未點名（${roster.length} 人）`, `Attendance not taken today (${roster.length} students)`, `Hindi pa na-attendance ngayon (${roster.length} estudyante)`) });
        }
        for (const batch of batches.filter(row => Number(row.class_id) === Number(cls.id) && row.status === 'submitted')) {
          tasks.push({ key: `batch-${batch.id}`, cls, kind: 'batch', batch,
            label: pickLang(lang, `證照批次「${batch.batch_no}」待發證`, `Certificate batch "${batch.batch_no}" awaiting issue`, `Certificate batch na "${batch.batch_no}" na naghihintay ng issue`) });
        }
        const certPending = pendingCertificatesOf(cls).length;
        if (certPending) {
          tasks.push({ key: `cert-${cls.id}`, cls, kind: 'certificate', count: certPending,
            label: pickLang(lang, `結業證書待發 ${certPending} 張`, `${certPending} completion certificate(s) to issue`, `${certPending} sertipiko ng pagtatapos na i-issue`) });
        }
        return tasks;
      });
      // 舊總覽統計卡降級為標題旁小字：這些計數在各自的分頁都看得到，不再用大卡重複。
      const summary = pickLang(lang,
        `老師 ${teachers.filter(item => item.active).length} · 證照／課程 ${activeCerts.length} / ${courses.filter(item => item.active).length} · 訓練中班別 ${phases.filter(item => item === '訓練中').length} · 待考證 ${phases.filter(item => item === '待考證').length} · 待取證 ${phases.filter(item => item === '待取證').length}`,
        `Teachers ${teachers.filter(item => item.active).length} · Certifications / courses ${activeCerts.length} / ${courses.filter(item => item.active).length} · Classes in training ${phases.filter(item => item === '訓練中').length} · Awaiting exam ${phases.filter(item => item === '待考證').length} · Awaiting certificate ${phases.filter(item => item === '待取證').length}`,
        `Mga guro ${teachers.filter(item => item.active).length} · Sertipikasyon / kurso ${activeCerts.length} / ${courses.filter(item => item.active).length} · Klaseng nagsasanay ${phases.filter(item => item === '訓練中').length} · Naghihintay ng exam ${phases.filter(item => item === '待考證').length} · Naghihintay ng sertipiko ${phases.filter(item => item === '待取證').length}`);
      return <>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <small style={{ color: 'var(--muted)' }}>{summary}</small>
          <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {self && <button type="button" className={styles.secondaryButton} onClick={() => window.dispatchEvent(new CustomEvent(HR_TOUR_START_EVENT))}><CircleHelp size={16} aria-hidden="true" style={{ verticalAlign: '-3px', marginRight: 6 }} />{pickLang(lang, '使用導覽', 'Quick tour')}</button>}
          </span>
        </div>
        <section className={styles.panel}>
          <div className={styles.panelHeader}><div><h2>{pickLang(lang, '今日待辦', "Today's to-dos", 'Mga gawain ngayon')}</h2><p>{pickLang(lang,
            '每位學員一列、多個標籤，逾期置頂；落後／未繳費／未簽同意書／缺文件／繳費回報／報名意願／證書待發都在這裡一鍵處理。自動催排程會在落後 7／14／21 天與開課前後自動提醒，手動催同人同類型 24 小時內只送一次。',
            'One row per student with multiple tags, overdue first: behind schedule, unpaid, unsigned consent, missing documents, payment reports, enrollment interest and certificates to issue — all actionable here. Automatic reminders run at 7/14/21 days behind and around the class start; manual reminders to the same person for the same reason are limited to once per 24 hours.',
            'Isang row bawat estudyante na may maraming tag, overdue muna: nahuhuli, hindi pa bayad, hindi pa napirmahan ang consent, kulang na dokumento, ulat ng bayad, interes na mag-enroll at mga sertipikong i-issue — lahat maaaring aksyunan dito. Awtomatikong paalala sa 7/14/21 araw na pagkahuli at sa paligid ng simula ng klase; ang manwal na paalala sa parehong tao at dahilan ay isang beses lang bawat 24 oras.')}</p></div>
            <span className={styles.rowCount}>{pickLang(lang, `${todos.peopleCount} 位學員`, `${todos.peopleCount} student(s)`, `${todos.peopleCount} estudyante`)}</span></div>
          {todos.people.length ? <HrRecordTable rows={todos.people} rowKey={person => person.workerId} columns={[
            { label: '學員', as: 'title', cell: person => <><strong translate="no">{person.name}</strong>{person.overdue && <> <Pill tone="warn">{pickLang(lang, '逾期', 'Overdue', 'Overdue')}</Pill></>}</> },
            { label: '班別', cell: person => [...new Set(person.tags.map(tag => tag.className).filter(Boolean))].join('、') || '—' },
            { label: pickLang(lang, '待辦標籤', 'Tags', 'Mga tag'), as: 'body', cell: person => person.tags.map(tag => <div key={`${tag.kind}:${tag.enrollmentId || tag.requestId || tag.classId}`} style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
              <Pill tone={tag.overdue ? 'warn' : 'neutral'}>{TODO_LABELS[tag.kind] || tag.kind}{tag.kind === 'enrollment-request' && tag.requestKind === 'waitlist' ? pickLang(lang, '（候補）', ' (waitlist)', ' (waitlist)') : ''}</Pill>
              {tag.detail && <small>{tag.detail}</small>}
              {todoAction(person, tag)}
            </div>) },
            { label: pickLang(lang, '催促效果', 'Reminder effect', 'Epekto ng paalala'), cell: person => {
              const labels = person.enrollments.map(enrollment => {
                const item = enrollments.find(row => Number(row.id) === Number(enrollment.enrollmentId));
                return effectTag(item, studentOf.get(Number(enrollment.enrollmentId)))?.label;
              }).filter(Boolean);
              return labels.length ? [...new Set(labels)].join('、') : '—';
            } },
          ]} actions={person => {
            const first = person.enrollments[0];
            const item = first ? enrollments.find(row => Number(row.id) === Number(first.enrollmentId)) : null;
            return item ? chatButton({ ...item, worker_name: person.name }) : null;
          }} /> : <Empty title={pickLang(lang, '今天沒有待辦', 'Nothing to do today', 'Walang gawain ngayon')} text={pickLang(lang, '沒有落後、未繳費、未簽同意書、缺文件或待確認事項。', 'No one is behind, unpaid, unsigned, missing documents, or waiting for confirmation.', 'Walang nahuhuli, hindi pa bayad, hindi pa pumipirma, kulang ang dokumento, o naghihintay ng kumpirmasyon.')} />}
        </section>
        {classTasks.length > 0 && <section className={styles.panel}>
          <div className={styles.panelHeader}><div><h2>{pickLang(lang, '班級待辦', 'Class to-dos', 'Mga gawain ng klase')}</h2><p>{pickLang(lang, '今日未點名、學員自簽待確認、證照批次待發證、結業證書待發。', 'Attendance not taken today, student check-ins to confirm, certificate batches awaiting issue, and completion certificates to issue.', 'Hindi pa na-attendance ngayon, check-in ng estudyante na kukumpirmahin, mga certificate batch na naghihintay ng issue, at mga sertipiko ng pagtatapos na i-issue.')}</p></div><span className={styles.rowCount}>{pickLang(lang, `${classTasks.length} 項`, `${classTasks.length} item(s)`, `${classTasks.length} item`)}</span></div>
          <HrRecordTable rows={classTasks} rowKey={task => task.key} columns={[
            { label: '班別', as: 'title', cell: task => <strong>{task.cls.name}</strong> },
            { label: pickLang(lang, '待辦', 'To-do', 'Gawain'), cell: task => task.label },
            { label: pickLang(lang, '取證進度', 'Certification progress', 'Progreso ng sertipikasyon'), cell: task => {
              const progress = classCertifiedProgress({
                enrolledWorkerIds: enrolledIn(task.cls).map(item => item.worker_id),
                obtainedWorkerIds: certificationRecords.filter(row => Number(row.class_id) === Number(task.cls.id) && row.status === 'obtained').map(row => row.worker_id),
              });
              return pickLang(lang, `已取證 ${progress.obtained} / ${progress.total}`, `Certified ${progress.obtained} / ${progress.total}`, `Na-certify ${progress.obtained} / ${progress.total}`);
            } },
          ]} actions={task => task.kind === 'attendance'
            ? <button type="button" className={styles.smallButton} onClick={() => { setTab('classes'); setAttendanceClassId(String(task.cls.id)); setAttendanceDate(todayText); }}>{pickLang(lang, '去點名', 'Take attendance', 'Mag-attendance')}</button>
            : task.kind === 'attendance-confirm'
              ? <button type="button" className={styles.smallButton} onClick={() => { setTab('classes'); setAttendanceClassId(String(task.cls.id)); setAttendanceDate(task.date); }}>{pickLang(lang, '去確認自簽', 'Confirm check-ins', 'Kumpirmahin ang check-in')}</button>
            : task.kind === 'certificate'
              ? <button type="button" className={styles.smallButton} disabled={saving} onClick={() => void issueCertificatesForClass(task.cls)}>{pickLang(lang, '一鍵批次發證書', 'Issue all certificates', 'I-issue lahat ng sertipiko')}</button>
              : <button type="button" className={styles.smallButton} onClick={() => setTab('batches')}>{pickLang(lang, '去批次頁', 'Open batches', 'Buksan ang batches')}</button>} />
        </section>}
        <section className={styles.panel}>
          <div className={styles.panelHeader}><div><h2>{pickLang(lang, '結訓風險與例外', 'Completion risk & exceptions', 'Panganib at eksepsyon sa pagtatapos')}</h2><p>{pickLang(lang, '學習證據未達標（單元完成率未滿 80%、測驗通過單元占全部單元未滿 60%、出席率未滿 80%，或進行中的班完全沒點名）、且 30 天內到期限（有考證日以考證日為準）的學員，依「剩餘完成率 ÷ 剩餘天數」排序，最來不及的在最前面。結訓日已過自動移出清單。證據只警告、不擋結訓；中心可確認放行並留證據快照。', 'Students whose learning evidence is below the bar (unit completion under 80%, quiz-passed units under 60% of all units, attendance under 80%, or no attendance recorded at all in a running class) and whose deadline (exam date when set) is within 30 days, sorted by remaining completion ÷ days left — most at risk first. Students past their class end date leave the list automatically. Evidence only warns and never blocks completion; the center can confirm release with an evidence snapshot.', 'Mga estudyanteng mababa sa pamantayan ang ebidensya ng pag-aaral (wala pang 80% ang natapos na yunit, wala pang 60% ng lahat ng yunit ang pumasa sa quiz, wala pang 80% ang attendance, o walang attendance record sa tumatakbong klase) at ang deadline (petsa ng exam kung mayroon) ay sa loob ng 30 araw, nakaayos ayon sa natitirang porsyento ÷ natitirang araw — pinakananganganib muna. Awtomatikong umaalis sa listahan ang lumampas na sa petsa ng pagtatapos. Babala lamang ang ebidensya; maaaring kumpirmahin ng sentro ang pag-release nang may snapshot ng ebidensya.')}</p></div><span className={styles.rowCount}>{`${exceptions.length} 位學員`}</span></div>
          {exceptions.length ? <HrRecordTable rows={exceptions} rowKey={student => `ex:${student.cls.id}:${student.workerId}`} columns={[
            { label: '學員', as: 'title', cell: student => <strong>{student.name}</strong> },
            { label: '班別', cell: student => student.cls.name },
            { label: '學習進度', cell: student => <>{`${student.percent}%`}<br /><small>{`${student.done} / ${student.total} 個單元`}</small></> },
            { label: '測驗通過', cell: student => student.evidence.quizPassPercent === null ? pickLang(lang, '尚無測驗', 'No quiz yet', 'Wala pang quiz') : `${student.quiz.passed} / ${student.total}（${student.evidence.quizPassPercent}%）` },
            { label: '出席率', cell: student => attendanceText(student.attendance) },
            { label: '期限倒數', cell: student => <>{whenText(student.risk.daysLeft)}<br /><small>{student.risk.basis === 'exam' ? pickLang(lang, `考證日 ${student.risk.deadline}`, `Exam ${student.risk.deadline}`, `Exam ${student.risk.deadline}`) : pickLang(lang, `結訓日 ${student.risk.deadline}`, `Ends ${student.risk.deadline}`, `Tatapos ${student.risk.deadline}`)}{student.risk.requiredPerDay !== Infinity && pickLang(lang, ` · 每天至少推進 ${student.risk.requiredPerDay}%`, ` · needs ${student.risk.requiredPerDay}%/day`, ` · kailangan ng ${student.risk.requiredPerDay}%/araw`)}</small></> },
            { label: '證據狀態', as: 'badge', cell: student => { const snap = completionOverrides.find(row => Number(row.enrollment_id) === Number(student.enrollmentId))?.evidence_snapshot; return student.overridden ? <><Pill tone="open">{pickLang(lang, '已確認放行', 'Release confirmed', 'Na-confirm ang release')}</Pill>{snap && <><br /><small>{pickLang(lang, `放行快照：單元 ${snap.unitPercent ?? '—'}% · 測驗 ${snap.quizPassPercent ?? '—'}% · 出席 ${snap.attendancePercent ?? '—'}%`, `Snapshot: units ${snap.unitPercent ?? '—'}% · quiz ${snap.quizPassPercent ?? '—'}% · attendance ${snap.attendancePercent ?? '—'}%`, `Snapshot: yunit ${snap.unitPercent ?? '—'}% · quiz ${snap.quizPassPercent ?? '—'}% · attendance ${snap.attendancePercent ?? '—'}%`)}</small></>}</> : <Pill tone="warn">{pickLang(lang, '證據未達標', 'Evidence below bar', 'Mababa ang ebidensya')}</Pill>; } },
          ]} actions={student => student.overridden
            ? <button type="button" className={styles.smallButton} disabled={saving} onClick={() => void cancelOverride(student)}>{pickLang(lang, '取消放行', 'Cancel release', 'Kanselahin ang release')}</button>
            : <button type="button" className={styles.smallButton} disabled={saving} onClick={() => overrideModal(student)}>{pickLang(lang, '確認放行', 'Confirm release', 'Kumpirmahin ang release')}</button>} />
            : <Empty title={pickLang(lang, '沒有結訓例外', 'No completion exceptions', 'Walang eksepsyon sa pagtatapos')} text={pickLang(lang, '30 天內到期限的學員學習證據都達標。', 'Every student with a deadline within 30 days meets the learning-evidence bar.', 'Natutugunan ng lahat ng estudyanteng may deadline sa loob ng 30 araw ang pamantayan ng ebidensya.')} />}
        </section>
        <section className={styles.panel}>
          <div className={styles.panelHeader}><div><h2>{pickLang(lang, '期限全鏈風險', 'Deadline-chain risk', 'Panganib sa deadline chain')}</h2><p>{pickLang(lang,
            '結訓 → 考證 → 取證 → PDOS → OEC → 出發／入境全鏈推算：每環預計完成日對下一環期限算緩衝天數，緩衝為負＝來不及、0–3 天＝緊繃。缺考證／取證日期用最短前置天數推估（標「推估」）；缺入境期限（預定入境／案件或需求單預計開始）明說無法判定，不假裝安全。只示警、不擋流程；來不及或緊繃且接近期限時，系統會自動通知中心與菲律賓仲介（7 天冷卻）。',
            'Full-chain projection: training end → exam → certification → PDOS → OEC → departure/arrival. Each link is checked against the next deadline; negative buffer means too late, 0–3 days means tight. Missing exam/certification dates are estimated from minimum lead days (marked est.); a missing arrival deadline (expected entry / case or request expected start) is shown as cannot-be-judged, never as safe. Warning only — nothing is blocked. When a chain is late or tight near its deadline, the center and the Philippines agency are notified automatically (7-day cooldown).',
            'Buong chain na tantya: pagtatapos ng training → exam → sertipikasyon → PDOS → OEC → pag-alis/pagdating. Bawat link ay sinusuri laban sa susunod na deadline; negatibong buffer ay hindi aabot, 0–3 araw ay masikip. Ang kulang na petsa ng exam/sertipikasyon ay tinatantya mula sa minimum lead days (may markang tantya); ang kulang na deadline ng pagdating ay ipinapakitang hindi mahusgahan, hindi ligtas. Babala lamang — walang hinaharang. Kapag hindi aabot o masikip malapit sa deadline, awtomatikong inaabisuhan ang sentro at ahensya sa Pilipinas (7 araw na cooldown).')}</p></div>
            <span className={styles.rowCount}>{pickLang(lang, `${chainAlerts.length} 位需注意 · ${chainUnknown.length} 位無法判定`, `${chainAlerts.length} to watch · ${chainUnknown.length} cannot be judged`, `${chainAlerts.length} babantayan · ${chainUnknown.length} hindi mahusgahan`)}</span></div>
          {chainAlerts.length ? <HrRecordTable rows={chainAlerts} rowKey={row => `dc:${row.enrollment_id}`} columns={[
            { label: '學員', as: 'title', cell: row => <strong>{row.worker_name}</strong> },
            { label: '班別', cell: row => row.class_name },
            { label: pickLang(lang, '全鏈狀態', 'Chain status', 'Status ng chain'), as: 'badge', cell: row => <Pill tone="warn">{row.chain.status === 'late' ? pickLang(lang, '來不及', 'Too late', 'Hindi aabot') : pickLang(lang, '緊繃', 'Tight', 'Masikip')}</Pill> },
            { label: pickLang(lang, '瓶頸與緩衝', 'Bottleneck & buffer', 'Bottleneck at buffer'), as: 'body', cell: row => <>{deadlineChainSummary(lang, row.chain)}<br /><small>{deadlineChainTrail(lang, row.chain)}</small></> },
          ]} /> : <Empty title={pickLang(lang, '沒有全鏈來不及或緊繃的學員', 'No late or tight deadline chains', 'Walang hindi aabot o masikip na deadline chain')} text={pickLang(lang, '已排定日期的學員全鏈緩衝都大於 3 天；無法判定者見下方。', 'Every student with scheduled dates has more than 3 days of buffer; cannot-be-judged cases are below.', 'Lahat ng estudyanteng may naka-iskedyul na petsa ay may higit sa 3 araw na buffer; ang hindi mahusgahan ay nasa ibaba.')} />}
          {chainUnknown.length > 0 && <p className={styles.formHint} style={{ padding: '0 20px 16px' }}>{pickLang(lang,
            `無法判定 ${chainUnknown.length} 位（缺關鍵日期，請補齊後再看）：`,
            `Cannot be judged for ${chainUnknown.length} student(s) (missing key dates — add them and recheck): `,
            `Hindi mahusgahan ang ${chainUnknown.length} estudyante (kulang ang mahahalagang petsa — idagdag at tingnan muli): `)}
            {chainUnknown.map(row => `${row.worker_name}（${deadlineChainSummary(lang, row.chain)}）`).join('、')}</p>}
        </section>
        <section className={styles.panel}>
          <div className={styles.panelHeader}><div><h2>{pickLang(lang, '一直考不過', 'Repeatedly failing quizzes', 'Paulit-ulit na bumabagsak sa quiz')}</h2><p>{pickLang(lang, '同一個單元測驗作答 2 次以上仍未通過的學員。不及格時系統已自動把該單元詞彙字卡派回複習，並通知中心；請老師留意是否需要輔導。', 'Students who have attempted the same unit quiz at least twice without passing. On each fail the system assigns that unit\'s vocabulary flashcards for review and notifies the center; please check whether tutoring is needed.', 'Mga estudyanteng dalawa o higit pang beses nang sumubok sa parehong unit quiz nang hindi pumapasa. Sa bawat pagbagsak, awtomatikong itinalaga ng system ang vocabulary flashcards ng yunit para i-review at inaabisuhan ang sentro; pakitingnan kung kailangan ng tutoring.')}</p></div><span className={styles.rowCount}>{`${struggling.length} 位學員`}</span></div>
          {struggling.length ? <HrRecordTable rows={struggling} rowKey={student => `st:${student.cls.id}:${student.workerId}`} columns={[
            { label: '學員', as: 'title', cell: student => <strong>{student.name}</strong> },
            { label: '班別', cell: student => student.cls.name },
            { label: '考不過的單元', as: 'body', cell: student => student.strugglingUnits.map(unit => <div key={unit.unitId}>{pick(unit.unitName, unit.unitNameEn)}<small>{pickLang(lang, ` · 作答 ${unit.attempts} 次 · 最佳 ${unit.bestPercent ?? '—'}% · 最近一次 ${unit.lastPercent ?? '—'}%`, ` · ${unit.attempts} attempts · best ${unit.bestPercent ?? '—'}% · last ${unit.lastPercent ?? '—'}%`, ` · ${unit.attempts} pagsubok · pinakamahusay ${unit.bestPercent ?? '—'}% · huli ${unit.lastPercent ?? '—'}%`)}</small></div>) },
            { label: '最近一次測驗', cell: student => student.quizLast ? <>{`${student.quizLast.percent}%`}<br /><small>{dayText(student.quizLast.at)}</small></> : '—' },
          ]} /> : <Empty title={pickLang(lang, '沒有一直考不過的學員', 'No students repeatedly failing', 'Walang estudyanteng paulit-ulit na bumabagsak')} text={pickLang(lang, '目前沒有學員在同一個單元測驗多次未通過。', 'No student has repeatedly failed the same unit quiz.', 'Walang estudyanteng paulit-ulit na bumagsak sa parehong unit quiz.')} />}
        </section>
        <section className={styles.panel}>
          <div className={styles.panelHeader}><div><h2>近 60 天日程</h2><p>即將開訓、考證與取證的班別。</p></div><span className={styles.rowCount}>{upcoming.length} 項</span></div>
          {upcoming.length ? <HrRecordTable rows={upcoming} rowKey={event => event.key} columns={[
            { label: '日期', cell: event => event.date },
            { label: '倒數', cell: event => whenText(event.days) },
            { label: '事項', as: 'badge', cell: event => <Pill tone={event.kind === '取證' ? 'open' : event.kind === '考證' ? 'warn' : 'neutral'}>{event.kind}</Pill> },
            { label: '班別', as: 'title', cell: event => <strong>{event.item.name}</strong> },
            { label: '證照／課程', cell: event => <>{event.item.certification_name}<br /><small>{event.item.course_name}</small></> },
            { label: '授課老師', cell: event => event.item.teacher_name || '尚未指定' },
          ]} /> : <Empty title="近 60 天沒有日程" text="到「開班與日期」排定班別的訓練、考證與取證日期後，會顯示在這裡。" />}
        </section>
        <section className={styles.panel}>
          <div className={styles.panelHeader}><div><h2>老師證照到期提醒</h2><p>已到期或 60 天內到期的老師證照，請提早換證。</p></div><span className={styles.rowCount}>{expiring.length} 項</span></div>
          {expiring.length ? <HrRecordTable rows={expiring} columns={[
            { label: '老師', as: 'title', cell: item => <strong>{item.teacher?.name || '—'}</strong> },
            { label: '證照', cell: item => item.certification_name },
            { label: '證號', cell: item => item.certificate_no || '—' },
            { label: '有效期限', cell: item => dateText(item.expires_date) },
            { label: '狀態', as: 'badge', cell: item => <Pill tone={item.days < 0 ? 'warn' : 'neutral'}>{item.days < 0 ? `已過期（${whenText(item.days)}）` : whenText(item.days)}</Pill> },
          ]} /> : <Empty title="沒有即將到期的證照" text="老師證照有效期限在 60 天內時會提醒你。" />}
        </section>
      </>;
    })()}

    {tab === 'teachers' && <>
      <section className={styles.panel}>
        <div className={styles.panelHeader}><div><h2>證照</h2><p>{pickLang(lang, `${center.display_name}可開課的證照種類。停用＝不能用於新的課程、班別與老師證照登記，既有課程與班別不受影響。`, `Certifications ${center.display_name} can offer. Deactivated = cannot be used for new courses, classes or teacher registrations; existing courses and classes are unaffected.`, `Mga sertipikasyong maaaring ialok ng ${center.display_name}. Naka-deactivate = hindi magagamit sa bagong kurso, klase o rehistro ng guro; hindi apektado ang mga kasalukuyang kurso at klase.`)}</p></div><button className={styles.primaryButton} onClick={() => certModal(null)}>新增證照</button></div>
        {certifications.length ? <HrRecordTable rows={certifications} columns={[
          { label: '證照', as: 'title', cell: row => <strong>{row.name}</strong> },
          { label: '說明', wide: true, cell: row => row.description || '—' },
          { label: '狀態', as: 'badge', cell: row => <Pill tone={row.active ? 'open' : 'neutral'}>{row.active ? '啟用' : '停用'}</Pill> },
        ]} actions={row => <><button className={styles.smallButton} onClick={() => certModal(row)}>編輯</button><button className={styles.smallButton} disabled={saving} onClick={() => toggle('certification', row)}>{row.active ? '停用' : '啟用'}</button><button className={styles.smallButton} disabled={saving} onClick={() => remove('certification', row.id, row.name)}>刪除</button></>} /> : <Empty title="尚無證照" text="先新增這個訓練中心可開課的證照。" />}
      </section>
      <section className={styles.panel}>
        <div className={styles.panelHeader}><div><h2>老師持有的證照</h2><p>{pickLang(lang, '登記每位老師持有哪些證照，開班時只能指定持有該證照的老師。老師停用＝不能指定授課、不能登記新證照，既有班別不受影響。', 'Register which certifications each teacher holds; only holders can be assigned to a class. Deactivated teacher = cannot be assigned to teach or register new certifications; existing classes are unaffected.', 'Irehistro kung anong sertipikasyon ang hawak ng bawat guro; ang may hawak lang ang maaaring italaga sa klase. Naka-deactivate na guro = hindi maaaring italaga o magrehistro ng bagong sertipikasyon; hindi apektado ang mga kasalukuyang klase.')}</p></div><button className={styles.primaryButton} onClick={() => teacherModal(null)}>新增老師</button></div>
        {teachers.length ? <HrRecordTable rows={teachers} columns={[
          { label: '老師', as: 'title', cell: row => <strong>{row.name}</strong> },
          { label: '聯絡方式', wide: true, cell: row => [row.phone, row.email].filter(Boolean).join(' · ') || '—' },
          { label: '持有證照', as: 'body', cell: row => holdingsOf(row.id).length ? holdingsOf(row.id).map(h => <div key={h.id}>{h.certification_name}{h.certificate_no ? `（${h.certificate_no}）` : ''}{h.expires_date ? ` · 有效至 ${dateText(h.expires_date)}` : ` · ${pickLang(lang, '無期限', 'No expiry', 'Walang expiry')}`} <button className={styles.smallButton} onClick={() => holdingModal(row, h)}>編輯</button> <button className={styles.smallButton} disabled={saving} onClick={() => remove('teacher-certification', h.id, `${row.name}的${h.certification_name}證照`)}>移除</button></div>) : '尚未登記' },
          { label: '狀態', as: 'badge', cell: row => <Pill tone={row.active ? 'open' : 'neutral'}>{row.active ? '啟用' : '停用'}</Pill> },
        ]} actions={row => <><button className={styles.smallButton} disabled={!activeCerts.length} onClick={() => holdingModal(row, null)}>登記證照</button><button className={styles.smallButton} onClick={() => teacherModal(row)}>編輯</button><button className={styles.smallButton} disabled={saving} onClick={() => toggle('teacher', row)}>{row.active ? '停用' : '啟用'}</button><button className={styles.smallButton} disabled={saving} onClick={() => remove('teacher', row.id, row.name)}>刪除</button></>} /> : <Empty title="尚無老師" text="新增老師後，再登記他持有的證照。" />}
      </section>
    </>}

    {tab === 'courses' && <section className={styles.panel}>
      <div className={styles.panelHeader}><div><h2>證照課程</h2><p>{pickLang(lang, '每門課程對應一張證照，開班時依課程帶入證照；時數由單元合計。課程停用＝不能用來開新班，既有班別與學員學習不受影響。', 'Each course maps to one certification, inherited by its classes; hours are the sum of unit hours. Deactivated course = cannot open new classes; existing classes and student learning are unaffected.', 'Bawat kurso ay may isang sertipikasyon na minamana ng mga klase; ang oras ay kabuuan ng oras ng yunit. Naka-deactivate na kurso = hindi makakapagbukas ng bagong klase; hindi apektado ang kasalukuyang klase at pag-aaral.')}</p></div><div className={styles.rowActions}><button className={styles.secondaryButton} disabled={saving} onClick={() => void importDefaultCourse('mandarin-a1')}>{pickLang(lang, '匯入中文 A1 課程', 'Import Mandarin A1 course', 'I-import ang kursong Mandarin A1')}</button><button className={styles.primaryButton} disabled={!activeCerts.length} onClick={() => courseModal(null)}>新增課程</button></div></div>
      {courses.length ? <HrRecordTable rows={courses} columns={[
        { label: '證照', cell: row => row.certification_name },
        { label: '課程', as: 'title', cell: row => <strong>{row.name}</strong> },
        { label: '時數', cell: row => row.hours ?? '—' },
        { label: '課程費用', cell: row => feeText(row) },
        { label: '說明', wide: true, cell: row => row.description || '—' },
        { label: '狀態', as: 'badge', cell: row => <Pill tone={row.active ? 'open' : 'neutral'}>{row.active ? '啟用' : '停用'}</Pill> },
      ]} actions={row => <><button className={styles.smallButton} disabled={!unitsOf(row.id).length} title={unitsOf(row.id).length ? undefined : (pickLang(lang, '請先新增課程單元', 'Add course units first'))} onClick={() => setLearningCourseId(Number(learningCourseId) === Number(row.id) ? null : row.id)}>{pickLang(lang, '學習預覽', 'Preview learning')}</button><button className={styles.smallButton} onClick={() => setUnitCourseId(Number(unitCourseId) === Number(row.id) ? null : row.id)}>{`課程單元（${unitsOf(row.id).length}）`}</button><button className={styles.smallButton} onClick={() => courseModal(row)}>編輯</button><button className={styles.smallButton} disabled={saving} onClick={() => toggle('course', row)}>{row.active ? '停用' : '啟用'}</button><button className={styles.smallButton} disabled={saving} onClick={() => remove('course', row.id, row.name)}>刪除</button></>} /> : <Empty title="尚無課程" text={activeCerts.length ? '新增證照對應的課程。' : '請先到「老師」新增證照。'} />}
    </section>}

    {tab === 'courses' && learningCourseId && courses.some(item => Number(item.id) === Number(learningCourseId)) && <div ref={learningRef}><HrWorkerLearning key={learningCourseId} courseId={learningCourseId} onClose={() => setLearningCourseId(null)} /></div>}

    {tab === 'courses' && unitCourse && <section className={styles.panel}>
      <div className={styles.panelHeader}><div><h2>{`課程單元：${unitCourse.name}`}</h2><p>{unitsOf(unitCourse.id).length ? `單元時數合計：${unitsOf(unitCourse.id).reduce((sum, item) => sum + (item.hours || 0), 0)} 小時` : '把課程內容拆成單元，每個單元可寫學習重點與例句。'}</p></div><div className={styles.rowActions}><button className={styles.primaryButton} onClick={() => unitModal(null)}>新增單元</button><button className={styles.smallButton} onClick={() => setUnitCourseId(null)}>關閉</button></div></div>
      {unitsOf(unitCourse.id).length ? <HrRecordTable rows={unitsOf(unitCourse.id)} columns={[
        { label: '順序', cell: row => row.position },
        { label: '單元名稱', as: 'title', cell: row => <><strong>{pick(row.name, row.name_en)}</strong>{lang !== 'zh' ? null : row.name_en ? <><br /><small>{row.name_en}</small></> : null}</> },
        { label: '場合分類', cell: row => pick(row.category, row.category_en) || '—' },
        { label: '課程時數', cell: row => row.hours ?? '—' },
        { label: '詞彙量', cell: row => parseVocabularyEntries(row.vocabulary).length },
        { label: '學習重點', wide: true, cell: row => pick(row.topics, row.topics_en) || '—' },
        { label: '例句', as: 'body', cell: row => exampleLines(row.examples).length ? exampleLines(row.examples).map((parts, index) => <div key={index}><strong>{parts[0]}</strong>{parts[1] ? ` ${parts[1]}` : ''}{parts[2] ? <><br /><small>{parts[2]}</small></> : null}</div>) : '—' },
      ]} actions={row => <><button className={styles.smallButton} onClick={() => unitModal(row)}>編輯</button><button className={styles.smallButton} disabled={saving} onClick={() => remove('unit', row.id, row.name)}>刪除</button></>} /> : <Empty title="尚無單元" text="新增課程的第一個單元。" />}
    </section>}

    {tab === 'classes' && <section className={styles.panel}>
      <div className={styles.panelHeader}><div><h2>開班與日期</h2><p>依證照排定班別的訓練日期、考證日期與取證日期；進度依日期自動判斷。</p></div><button className={styles.primaryButton} disabled={!courses.some(item => item.active)} onClick={() => classModal(null)}>新增班別</button></div>
      {classes.length ? <HrRecordTable rows={classes} columns={[
        { label: '班別', as: 'title', cell: row => <strong>{row.name}</strong> },
        { label: '證照／課程', wide: true, cell: row => <>{row.certification_name}<br /><small>{row.course_name}</small></> },
        { label: '授課老師', cell: row => row.teacher_name || '尚未指定' },
        { label: '訓練日期', wide: true, cell: row => <>{dateText(row.training_start_date)} ～ {dateText(row.training_end_date)}</> },
        { label: '考證日期', cell: row => <>{dateText(row.exam_date)}{row.exam_location ? <><br /><small>{row.exam_location}</small></> : null}</> },
        { label: '取證日期', cell: row => row.derived_certificate_issue_date
          ? <>{dateText(row.derived_certificate_issue_date)}<br /><small>{pickLang(lang, '個人紀錄實際發證', 'Actual issue (personal records)', 'Aktwal na paglabas (personal na rekord)')}</small></>
          : <>{dateText(row.certificate_issue_date)}{row.certificate_issue_date ? <><br /><small>{pickLang(lang, '預計', 'Planned', 'Plano')}</small></> : null}</> },
        { label: '招生', cell: row => row.capacity ?? '—' },
        { label: '備註', wide: true, cell: row => row.note || '—' },
        { label: '進度', as: 'badge', cell: row => { const [phase, tone] = classPhase(row);
          const progress = classCertifiedProgress({
            enrolledWorkerIds: enrolledIn(row).map(item => item.worker_id),
            obtainedWorkerIds: certificationRecords.filter(record => Number(record.class_id) === Number(row.id) && record.status === 'obtained').map(record => record.worker_id),
          });
          return <><Pill tone={tone}>{phase}</Pill>{progress.total > 0 && <><br /><small>{pickLang(lang, `已取證 ${progress.obtained} / ${progress.total}`, `Certified ${progress.obtained} / ${progress.total}`, `Na-certify ${progress.obtained} / ${progress.total}`)}</small></>}</>; } },
      ]} actions={row => <><button type="button" className={styles.smallButton} onClick={() => { setAttendanceClassId(attendanceClassId === String(row.id) ? '' : String(row.id)); setAttendanceDate(today() < dateText(row.training_start_date) ? dateText(row.training_start_date) : today() > dateText(row.training_end_date) ? dateText(row.training_end_date) : today()); }}>{pickLang(lang, '點名', 'Attendance', 'Attendance')}</button><button className={styles.smallButton} onClick={() => classModal(row)}>編輯</button><button className={styles.smallButton} disabled={saving} onClick={() => remove('class', row.id, row.name)}>刪除</button></>} /> : <Empty title="尚無班別" text={courses.some(item => item.active) ? '新增班別並排定訓練、考證與取證日期。' : '請先新增課程，才能開班。'} />}
    </section>}

    {/* 逐日點名（第 16 項）：選日期、預設全到、只改缺席／遲到／請假者，一次儲存整班。 */}
    {tab === 'classes' && attendanceClassId && (() => {
      const cls = classes.find(row => String(row.id) === String(attendanceClassId));
      if (!cls) return null;
      const roster = enrolledIn(cls);
      return <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div><h2>{pickLang(lang, `點名：${cls.name}`, `Attendance: ${cls.name}`, `Attendance: ${cls.name}`)}</h2>
            <p>{pickLang(lang, '預設全員出席，只改缺席、遲到或請假的學員，再按儲存。學員可在上課日自簽，自簽待確認不計入出席率，中心確認（或儲存點名）後才計入。出席率＝（出席＋遲到）÷（出席＋缺席＋遲到），請假不計入；出席率未滿 80% 會在結訓證據警告（只警告、不擋結訓）。',
              'Everyone defaults to present — only change absent, late or on-leave students, then save. Students can check themselves in on class days; unconfirmed check-ins do not count toward the attendance rate until the center confirms them (or saves roll call). Attendance rate = (present + late) ÷ (present + absent + late); leave is excluded. Below 80% triggers a completion-evidence warning (warning only, never blocks completion).',
              'Present ang default ng lahat — baguhin lang ang absent, late o naka-leave, saka i-save. Maaaring mag-check-in ang mga estudyante sa araw ng klase; hindi binibilang sa attendance rate ang hindi pa nakumpirmang check-in hangga\'t hindi kinukumpirma ng sentro (o sine-save ang attendance). Attendance rate = (present + late) ÷ (present + absent + late); hindi kasama ang leave. Ang mas mababa sa 80% ay magbibigay ng babala sa ebidensya ng pagtatapos (babala lamang, hindi hinaharangan ang pagtatapos).')}</p></div>
          <label className={styles.filterField}>{pickLang(lang, '點名日期', 'Date', 'Petsa')}
            <input type="date" className={styles.inlineSelect} value={attendanceDate}
              min={dateText(cls.training_start_date)} max={cls.exam_date && dateText(cls.exam_date) > dateText(cls.training_end_date) ? dateText(cls.exam_date) : dateText(cls.training_end_date)}
              onChange={event => setAttendanceDate(event.target.value)} /></label>
        </div>
        {attendanceLoading ? <p className={styles.formHint} style={{ padding: '0 20px' }}>{pickLang(lang, '讀取中…', 'Loading…', 'Nilo-load…')}</p>
          : roster.length ? <>
            {(() => { const pendingRows = roster.filter(item => attendanceMeta[Number(item.worker_id)]?.confirm_status === 'pending');
              return pendingRows.length ? <p className={styles.formHint} style={{ padding: '0 20px 8px' }}>
                <Pill tone="warn">{pickLang(lang, `學員自簽待確認 ${pendingRows.length} 位`, `${pendingRows.length} student check-in(s) to confirm`, `${pendingRows.length} check-in ng estudyante na kukumpirmahin`)}</Pill>{' '}
                {pickLang(lang, '確認前不計入出席率；狀態選錯可在下方改成遲到／請假再確認，或逐人駁回。', 'They do not count toward the attendance rate until confirmed; fix the status below (late/leave) before confirming, or reject individually.', 'Hindi binibilang sa attendance rate hangga\'t hindi nakumpirma; ayusin ang status sa ibaba (late/leave) bago kumpirmahin, o tanggihan isa-isa.')}
                {' '}<button type="button" className={styles.smallButton} disabled={saving}
                  onClick={() => void decideSelfCheckins(cls, pendingRows.map(item => ({ workerId: item.worker_id, decision: 'confirm', status: attendanceEdits[Number(item.worker_id)] || 'present' })))}>
                  {pickLang(lang, '全部確認自簽', 'Confirm all check-ins', 'Kumpirmahin lahat ng check-in')}</button>
              </p> : null; })()}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '0 20px 8px' }}>
              <button type="button" className={styles.secondaryButton} disabled={saving} onClick={() => setAttendanceEdits({})}>{pickLang(lang, '全部出席', 'Mark all present', 'Markahang present lahat')}</button>
              <button type="button" className={styles.primaryButton} disabled={saving || !attendanceDate} onClick={() => void saveAttendance(cls)}>{saving ? pickLang(lang, '儲存中…', 'Saving…', 'Sine-save…') : pickLang(lang, '儲存點名', 'Save attendance', 'I-save ang attendance')}</button>
              <button type="button" className={styles.smallButton} disabled={saving || !attendanceDate} onClick={() => void clearAttendanceDay(cls)}>{pickLang(lang, '清除該日紀錄', 'Clear this day', 'Burahin ang araw na ito')}</button>
              <button type="button" className={styles.smallButton} onClick={() => setAttendanceClassId('')}>{pickLang(lang, '關閉', 'Close', 'Isara')}</button>
            </div>
            <HrRecordTable rows={roster} rowKey={item => item.id} columns={[
              { label: '學員', as: 'title', cell: item => <strong translate="no">{item.worker_name}</strong> },
              { label: '出席狀態', cell: item => <select aria-label={`${item.worker_name} 出席狀態`} value={attendanceEdits[Number(item.worker_id)] || 'present'}
                  onChange={event => setAttendanceEdits(current => ({ ...current, [Number(item.worker_id)]: event.target.value }))}>
                  {ATTENDANCE_STATUSES.map(status => <option key={status} value={status}>{ATTENDANCE_LABELS[status]}</option>)}
                </select> },
              { label: pickLang(lang, '來源', 'Source', 'Pinagmulan'), cell: item => {
                const meta = attendanceMeta[Number(item.worker_id)];
                if (!meta) return '—';
                if (meta.confirm_status === 'pending') return <><Pill tone="warn">{pickLang(lang, '自簽待確認', 'Check-in pending', 'Nakabinbing check-in')}</Pill>{' '}
                  <button type="button" className={styles.smallButton} disabled={saving}
                    onClick={() => void decideSelfCheckins(cls, [{ workerId: item.worker_id, decision: 'confirm', status: attendanceEdits[Number(item.worker_id)] || 'present' }])}>
                    {pickLang(lang, '確認', 'Confirm', 'Kumpirmahin')}</button>{' '}
                  <button type="button" className={styles.smallButton} disabled={saving}
                    onClick={() => void decideSelfCheckins(cls, [{ workerId: item.worker_id, decision: 'reject' }])}>
                    {pickLang(lang, '駁回', 'Reject', 'Tanggihan')}</button></>;
                if (meta.confirm_status === 'rejected') return <Pill tone="neutral">{pickLang(lang, '自簽已駁回', 'Check-in rejected', 'Tinanggihang check-in')}</Pill>;
                return meta.source === 'self'
                  ? <Pill tone="open">{pickLang(lang, '自簽已確認', 'Check-in confirmed', 'Nakumpirmang check-in')}</Pill>
                  : pickLang(lang, '中心點名', 'Center roll call', 'Attendance ng sentro');
              } },
              { label: '出席率', cell: item => attendanceText(attendanceStatOf(cls.id, item.worker_id)) },
            ]} />
          </> : <Empty title={pickLang(lang, '尚無學員', 'No students yet', 'Wala pang estudyante')} text={pickLang(lang, '這個班別還沒有學員報名，先到「學員」頁報名後再點名。', 'No students are enrolled in this class yet. Enroll students on the Students page first.', 'Wala pang estudyanteng naka-enroll sa klaseng ito. Mag-enroll muna sa Students page.')} />}
      </section>;
    })()}

    {tab === 'batches' && <section className={styles.panel}>
      <div className={styles.panelHeader}><div><h2>證照批次</h2><p>{pickLang(lang, '班別辦理證照的批次、學員名單與辦理狀態；已發證只推進名單內未標「未過」的學員並通知取證。批次名單只輸入考證結果與證書編號（證號直接寫個人取證紀錄），取證狀態一律讀個人紀錄。舊批次沒有名單時視為全班。刪除班別時，該班別的批次會一併刪除。', 'Certification batches, their student rosters and processing status. Issuing only certifies roster students not marked "failed" and notifies them. The roster only takes exam results and certificate numbers (numbers write straight to the personal record); certification status always comes from the personal record. Legacy batches without a roster count as the whole class. Deleting a class also deletes its batches.', 'Mga certification batch, roster ng estudyante at status ng pagproseso. Ang pag-issue ay magse-certify lamang sa mga nasa roster na hindi minarkahang "failed" at aabisuhan sila. Resulta ng pagsusulit at numero ng sertipiko lang ang inilalagay sa roster (diretso sa personal na rekord ang numero); ang status ng sertipikasyon ay laging mula sa personal na rekord. Ang lumang batch na walang roster ay buong klase. Ang pagtanggal ng klase ay magtatanggal din ng mga batch nito.')}</p></div><button className={styles.primaryButton} disabled={!classes.length} onClick={() => batchModal(null)}>新增批次</button></div>
      {batches.length ? <HrRecordTable rows={batches} columns={[
        { label: '班別', cell: row => row.class_name },
        { label: '批次', as: 'title', cell: row => <strong>{row.batch_no}</strong> },
        { label: '辦理日期', cell: row => dateText(row.applied_date) },
        { label: '批次名單', cell: row => row.has_roster ? pickLang(lang, `${rosterOf(row).length} 人`, `${rosterOf(row).length} students`, `${rosterOf(row).length} estudyante`) : pickLang(lang, '全班（舊批次）', 'Whole class (legacy)', 'Buong klase (luma)') },
        { label: '考證結果', cell: row => { const roster = rosterOf(row); const passed = roster.filter(item => item.result === 'passed').length; const failed = roster.filter(item => item.result === 'failed').length; return pickLang(lang, `通過 ${passed} · 未過 ${failed}`, `${passed} passed · ${failed} failed`, `${passed} pumasa · ${failed} bumagsak`); } },
        { label: pickLang(lang, '批次狀態', 'Batch status', 'Status ng batch'), as: 'badge', cell: row => <Pill tone={row.status === 'issued' ? 'open' : row.status === 'submitted' ? 'warn' : 'neutral'}>{(BATCH_STATUSES.find(([value]) => value === row.status) || [])[1] || row.status}</Pill> },
        { label: '備註', wide: true, cell: row => row.note || '—' },
      ]} actions={row => <><button type="button" className={styles.smallButton} onClick={() => setOpenBatch(openBatch === String(row.id) ? '' : String(row.id))}>{openBatch === String(row.id) ? '收合明細' : '學員結果'}</button><button className={styles.smallButton} onClick={() => batchModal(row)}>編輯</button><button className={styles.smallButton} disabled={saving} onClick={() => remove('batch', row.id, `${row.class_name} ${row.batch_no}`)}>刪除</button></>}
        expanded={row => {
          if (openBatch !== String(row.id)) return null;
          const roster = row.has_roster ? rosterOf(row) : enrollments.filter(item => Number(item.class_id) === Number(row.class_id))
            .map(item => ({ worker_id: item.worker_id, worker_name: item.worker_name, result: 'pending', certificate_no: '' }));
          if (!roster.length) return <p className={styles.formHint}>{pickLang(lang, '這個批次名單目前沒有學員；編輯批次可重新勾選。', 'This batch roster is empty; edit the batch to tick students again.', 'Walang estudyante sa roster ng batch na ito; i-edit ang batch para muling mag-tsek.')}</p>;
          return <><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <button type="button" className={styles.primaryButton} disabled={saving} onClick={() => void saveBatchResultsBulk(row, roster, true)}>{pickLang(lang, '全部通過儲存（先改未過例外）', 'Save all as passed (edit exceptions first)', 'I-save lahat bilang pumasa (i-edit muna ang mga eksepsyon)')}</button>
            <button type="button" className={styles.secondaryButton} disabled={saving} onClick={() => void saveBatchResultsBulk(row, roster, false)}>{pickLang(lang, '整表儲存結果', 'Save whole table', 'I-save ang buong table')}</button>
          </div><HrRecordTable rows={roster} rowKey={item => item.worker_id} columns={[
            { label: '學員', as: 'title', cell: item => <strong translate="no">{item.worker_name}</strong> },
            { label: '考證結果', cell: item => {
              const editKey = `${row.id}:${item.worker_id}`;
              const value = batchEdits[editKey]?.result ?? item.result ?? 'pending';
              return <select aria-label={`${item.worker_name} 考證結果`} value={value} onChange={event => setBatchEdits(current => ({ ...current, [editKey]: { ...current[editKey], result: event.target.value } }))}>
                <option value="pending">{pickLang(lang, '待確認', 'Pending', 'Nakabinbin')}</option>
                <option value="passed">{pickLang(lang, '通過', 'Passed', 'Pumasa')}</option>
                <option value="failed">{pickLang(lang, '未過', 'Failed', 'Bumagsak')}</option>
              </select>;
            } },
            { label: pickLang(lang, '證書編號（個人紀錄）', 'Certificate no. (personal record)', 'Numero ng sertipiko (personal na rekord)'), cell: item => {
              // 證號輸入直接寫個人紀錄（第二輪第 14 項）：名單只留結果／證號輸入，
              // 狀態唯讀讀個人紀錄；儲存結果或整表儲存時一併送出。
              const record = certRecordOf(row, item.worker_id);
              const editKey = `${row.id}:${item.worker_id}`;
              const value = batchEdits[editKey]?.certificateNo ?? record?.certificate_no ?? item.certificate_no ?? '';
              return <input aria-label={`${item.worker_name} ${pickLang(lang, '證書編號', 'Certificate no.', 'Numero ng sertipiko')}`}
                value={value} maxLength={80} placeholder={pickLang(lang, '尚未填寫', 'Not filled yet', 'Hindi pa napunan')}
                onChange={event => setBatchEdits(current => ({ ...current, [editKey]: { ...current[editKey], certificateNo: event.target.value } }))} />;
            } },
            { label: pickLang(lang, '個人取證紀錄', 'Personal record', 'Personal na rekord'), cell: item => {
              const record = certRecordOf(row, item.worker_id);
              if (!record) return pickLang(lang, '尚未同步', 'Not synced yet', 'Hindi pa naka-sync');
              return <>{certStatusText(record.status)}<br /><small>{certSourceText(record.source)}{record.corrected_at ? pickLang(lang, ' · 已更正', ' · corrected', ' · naiwasto') : ''}{record.issued_date ? ` · ${record.issued_date}` : ''}</small></>;
            } },
          ]} actions={item => {
            const record = certRecordOf(row, item.worker_id);
            return <><button type="button" className={styles.smallButton} disabled={saving} onClick={() => void saveBatchStudent(row, item)}>{pickLang(lang, '儲存結果', 'Save result', 'I-save ang resulta')}</button>
              {record && <button type="button" className={styles.smallButton} disabled={saving} onClick={() => correctionModal(record)}>{pickLang(lang, '更正／退回', 'Correct / retreat', 'Iwasto / bawiin')}</button>}</>;
          }} /></>;
        }} /> : <Empty title="尚無證照批次" text={classes.length ? '為班別新增辦理證照的批次。' : '請先到「開班與日期」建立班別。'} />}
    </section>}

    {/* 非批次來源取證紀錄：CAV 文件、手動標記、案件必備證照（與舊資料 backfill）沒有批次列，
        以及已不在批次名單內的紀錄，統一在這裡顯示並給更正／退回入口（同一個 modal／API）。
        後端權限：中心只能更正自己中心或在本中心就讀學員的紀錄；管理員可更正全部，
        且管理員另外看得到未歸屬任何中心、也沒報名班別的紀錄（標「未歸屬中心」）。 */}
    {tab === 'batches' && (() => {
      const otherRecords = certificationRecordsWithoutBatchEntry(certificationRecords, batches, batchStudents, enrollments);
      const cq = certRecordQuery.trim().toLowerCase();
      const shownRecords = cq ? otherRecords.filter(record => [record.worker_name, record.certification_name, record.case_certification_name, record.certificate_no]
        .some(part => String(part || '').toLowerCase().includes(cq))) : otherRecords;
      return <section className={styles.panel}>
        <div className={styles.panelHeader}><div>
          <h2>{pickLang(lang, '其他來源取證紀錄', 'Certification records from other sources', 'Mga rekord ng sertipikasyon mula sa ibang pinagmulan')}</h2>
          <p>{pickLang(lang,
            '不在證照批次名單內的個人取證紀錄：CAV 文件核准、手動標記取證、案件必備證照，以及已移出批次名單的紀錄。狀態可退：按「更正／退回」改狀態（退回／撤銷必填原因），更正後不再被批次／CAV 同步覆寫，訓練狀態與案件必備證照會跟著推導。',
            'Personal certification records that are not on a batch roster: approved CAV documents, manual certification marks, case requirements, and records removed from a batch roster. Status can retreat: use "Correct / retreat" to change it (a reason is required to retreat/revoke); corrected records are no longer overwritten by batch/CAV sync, and training status and case requirements follow.',
            'Mga personal na rekord ng sertipikasyon na wala sa roster ng batch: aprubadong dokumento ng CAV, manwal na marka, kinakailangan ng kaso, at mga rekord na tinanggal sa roster ng batch. Maaaring bawiin ang status: gamitin ang "Iwasto / bawiin" (kinakailangan ang dahilan sa pagbawi); ang naiwastong rekord ay hindi na mapapatungan ng batch/CAV sync, at sumusunod ang status ng pagsasanay at mga kinakailangan ng kaso.')}</p>
        </div><span className={styles.rowCount}>{pickLang(lang, `${shownRecords.length} 筆紀錄`, `${shownRecords.length} record(s)`, `${shownRecords.length} rekord`)}</span></div>
        {otherRecords.length > 0 && <div className={styles.listToolbar}>
          <label className={styles.searchBox}><Search size={15} aria-hidden="true" /><input type="search" value={certRecordQuery} onChange={event => setCertRecordQuery(event.target.value)} placeholder={pickLang(lang, '搜尋學員或證照名稱', 'Search student or certification', 'Maghanap ng estudyante o sertipikasyon')} aria-label={pickLang(lang, '搜尋學員或證照名稱', 'Search student or certification', 'Maghanap ng estudyante o sertipikasyon')} />{certRecordQuery && <button type="button" onClick={() => setCertRecordQuery('')} aria-label={pickLang(lang, '清除搜尋', 'Clear search', 'Burahin ang paghahanap')}><X size={14} /></button>}</label>
        </div>}
        {shownRecords.length ? <HrRecordTable rows={shownRecords} rowKey={record => record.id} columns={[
          { label: pickLang(lang, '學員', 'Student', 'Estudyante'), as: 'title', cell: record => <strong translate="no">{record.worker_name}</strong> },
          { label: pickLang(lang, '證照', 'Certification', 'Sertipikasyon'), wide: true, cell: record => <>{record.certification_name || record.case_certification_name || '—'}{record.unassigned ? <><br /><small>{pickLang(lang, '未歸屬中心', 'Not assigned to a center', 'Hindi nakatalaga sa sentro')}</small></> : null}</> },
          { label: pickLang(lang, '個人取證紀錄', 'Personal record', 'Personal na rekord'), cell: record => <>{certStatusText(record.status)}<br /><small>{certSourceText(record.source)}{record.corrected_at ? pickLang(lang, ' · 已更正', ' · corrected', ' · naiwasto') : ''}{record.issued_date ? ` · ${record.issued_date}` : ''}</small>{record.correction_note ? <><br /><small>{record.correction_note}</small></> : null}</> },
          { label: pickLang(lang, '證書編號', 'Certificate no.', 'Numero ng sertipiko'), cell: record => record.certificate_no || '—' },
        ]} actions={record => <button type="button" className={styles.smallButton} disabled={saving} onClick={() => correctionModal(record)}>{pickLang(lang, '更正／退回', 'Correct / retreat', 'Iwasto / bawiin')}</button>} />
          : <Empty title={pickLang(lang, '沒有其他來源取證紀錄', 'No certification records from other sources', 'Walang rekord ng sertipikasyon mula sa ibang pinagmulan')} text={cq
            ? pickLang(lang, '找不到符合搜尋的紀錄，換個關鍵字試試，或清除搜尋。', 'No records match the search. Try another keyword or clear the search.', 'Walang rekord na tugma sa paghahanap. Subukan ang ibang keyword o burahin ang paghahanap.')
            : pickLang(lang, 'CAV 文件核准、手動標記取證或案件必備證照產生的個人取證紀錄會顯示在這裡，可在此更正／退回。', 'Personal certification records from approved CAV documents, manual marks or case requirements will appear here and can be corrected or retreated here.', 'Ang mga personal na rekord mula sa aprubadong dokumento ng CAV, manwal na marka o kinakailangan ng kaso ay lalabas dito at maaaring iwasto o bawiin dito.')} />}
      </section>;
    })()}

    {tab === 'students' && <section className={styles.panel}>
      <div className={styles.panelHeader}><div><h2>學員報名</h2><p>把工作者排進班別，可勾選多位一次報名；工作者頁面會顯示該班的訓練、考證、取證與證照辦件日期，並在日期接近時提醒。學費收到後（訓練中心可記錄自己班級的收費），工作者才能進入學習頁上課。</p></div></div>
      {!students.length && <p className={styles.formHint}>目前沒有可報名的工作者。</p>}
      {classes.length > 0 && <div className={styles.listToolbar}>
        <label className={styles.searchBox}><Search size={15} aria-hidden="true" /><input type="search" value={studentQuery} onChange={event => setStudentQuery(event.target.value)} placeholder="搜尋班別或學員姓名" aria-label="搜尋班別或學員姓名" />{studentQuery && <button type="button" onClick={() => setStudentQuery('')} aria-label="清除搜尋"><X size={14} /></button>}</label>
        <label className={styles.filterField}><input type="checkbox" checked={onlyUnpaid} onChange={event => setOnlyUnpaid(event.target.checked)} /> {pickLang(lang, '只看未繳費', 'Unpaid only', 'Hindi pa bayad lang')}</label>
        <span className={styles.rowCount}>{pickLang(lang, `${shownStudentClasses.length} 個班別`, `${shownStudentClasses.length} classes`, `${shownStudentClasses.length} klase`)}</span>
      </div>}
      {classes.length > 0 && <p className={styles.formHint} style={{ padding: '0 20px' }}>
        {pickLang(lang,
          `未繳費 ${unpaidEnrollments.length} 人 · 應收總額 ${unpaidTotalText || '—'}${unpaidNoFee ? `（${unpaidNoFee} 人課程未設定費用，未計入）` : ''}`,
          `Unpaid: ${unpaidEnrollments.length} student(s) · total due ${unpaidTotalText || '—'}${unpaidNoFee ? ` (${unpaidNoFee} student(s) in courses with no fee set, not included)` : ''}`,
          `Hindi pa bayad: ${unpaidEnrollments.length} estudyante · kabuuang babayaran ${unpaidTotalText || '—'}${unpaidNoFee ? ` (${unpaidNoFee} estudyante sa kursong walang nakatakdang bayad, hindi kasama)` : ''}`)}
        {pickLang(lang, ` · 同意書未簽 ${unsignedEnrollments.length} 人`, ` · Consent unsigned: ${unsignedEnrollments.length}`, ` · Hindi pa pumipirma ng consent: ${unsignedEnrollments.length}`)}
        {unsignedEnrollments.length > 0 && <> <button type="button" className={styles.smallButton} disabled={nudging === 'bulk-consent'} onClick={() => void nudgeAllUnsigned()}>{pickLang(lang, `一鍵催簽全部未簽（${unsignedEnrollments.length} 人）`, `Remind all unsigned (${unsignedEnrollments.length})`, `Paalalahanan lahat ng hindi pa pumipirma (${unsignedEnrollments.length})`)}</button></>}
        {unpaidEnrollments.length > 0 && <> <button type="button" className={styles.smallButton} disabled={nudging === 'bulk-tuition'} onClick={() => void nudgeAllUnpaid()}>{pickLang(lang, `一鍵催繳全部未繳（${unpaidEnrollments.length} 人）`, `Remind all unpaid (${unpaidEnrollments.length})`, `Paalalahanan lahat ng hindi pa bayad (${unpaidEnrollments.length})`)}</button> <button type="button" className={styles.smallButton} disabled={saving} onClick={paymentInstructionsModal}>{center.payment_instructions
          ? pickLang(lang, '繳費方式設定', 'Payment instructions', 'Paraan ng pagbabayad')
          : pickLang(lang, '尚未設定繳費方式，催繳通知只會請學員聯絡中心 — 現在設定', 'No payment instructions set — reminders only ask students to contact the center. Set them now', 'Walang naka-set na paraan ng pagbabayad — sasabihin lang ng paalala na makipag-ugnayan sa sentro. I-set ngayon')}</button></>}
      </p>}
      {classes.length && !shownStudentClasses.length ? <Empty title={onlyUnpaid ? pickLang(lang, '沒有未繳費學員', 'No unpaid students', 'Walang estudyanteng hindi pa bayad') : '找不到符合的班別或學員'} text={onlyUnpaid ? pickLang(lang, '所有報名學員都已繳費。', 'Every enrolled student has paid.', 'Nakabayad na ang lahat ng naka-enroll na estudyante.') : '換個關鍵字試試，或清除搜尋。'} /> : classes.length ? <HrRecordTable rows={shownStudentClasses} columns={[
        { label: '班別', as: 'title', cell: row => <><strong>{row.name}</strong><br />{row.certification_name}{row.course_name && <><br /><small>{row.course_name}</small></>}<br />{enrollButton(row)}{pendingCertificatesOf(row).length > 0 && <><br /><button type="button" className={styles.smallButton} style={{ marginTop: 6 }} disabled={saving} onClick={() => void issueCertificatesForClass(row)}>{pickLang(lang, `一鍵發全部結業證書（${pendingCertificatesOf(row).length} 位）`, `Issue all certificates (${pendingCertificatesOf(row).length})`, `I-isyu lahat ng sertipiko (${pendingCertificatesOf(row).length})`)}</button></>}{enrolledIn(row).some(item => !isPaid(item)) && <><br /><button type="button" className={styles.secondaryButton} style={{ marginTop: 6 }} disabled={saving} onClick={() => bulkPaymentModal(row)}>{pickLang(lang, '批次記收費', 'Record payments in bulk', 'I-record ang mga bayad nang maramihan')}</button></>}{isFull(row) && <><br /><small>已額滿</small></>}</>, cardCell: row => row.name },
        { label: '證照／課程', cardOnly: true, wide: true, cell: row => <>{row.certification_name}{row.course_name && <><br /><small>{row.course_name}</small></>}</> },
        { label: '訓練日期', wide: true, cell: row => <>{dateText(row.training_start_date)} ~ {dateText(row.training_end_date)}</> },
        { label: '報名人數', cell: row => <>{enrolledIn(row).length}{row.capacity ? ` / ${row.capacity}` : ''}</> },
        { label: '學員', as: 'body', cell: row => { const list = visibleClassStudents(row); const total = enrolledIn(row).length; return list.length ? <>
          {sq && list.length < total && <small className={tc.matchNote}>{pickLang(lang, `符合 ${list.length} / ${total} 位`, `${list.length} of ${total} match`, `${list.length} sa ${total} ang tugma`)}</small>}
          <div className={tc.students}>{list.map(item => <div className={tc.student} key={item.id}>
            <strong translate="no">{item.worker_name}</strong><Pill tone={isPaid(item) ? 'open' : 'warn'}>{isPaid(item) ? '已收費' : isPartiallyPaid(item) ? pickLang(lang, '部分收費（預覽）', 'Partially paid (preview)', 'Bahagyang bayad (preview)') : '未收費'}</Pill>
            {item.payment_reported_at && <Pill tone="warn">{pickLang(lang, `回報已繳 ${moneyText(item.payment_reported_amount, item.payment_currency)} 待確認`, `Reported paid ${moneyText(item.payment_reported_amount, item.payment_currency)} — to confirm`, `Iniulat na bayad ${moneyText(item.payment_reported_amount, item.payment_currency)} — kukumpirmahin`)}</Pill>}
            <Pill tone={item.consent_signed_at ? 'open' : 'warn'}>{item.consent_signed_at ? pickLang(lang, '同意書已簽', 'Consent signed', 'Napirmahan ang consent') : pickLang(lang, '同意書未簽', 'Consent unsigned', 'Hindi pa napipirmahan ang consent')}</Pill>
            {(isPaid(item) || isPartiallyPaid(item)) && item.amount_paid != null && <small className={tc.studentMeta}>{`${moneyText(item.amount_paid, item.payment_currency)} · ${dateText(item.paid_date)}`}</small>}
            {!isPaid(item) && <small className={tc.studentMeta}>{nudgeMeta(item, 'tuition')}</small>}
            {!item.consent_signed_at && <small className={tc.studentMeta}>{pickLang(lang, '催簽紀錄：', 'Consent reminders: ', 'Paalala sa consent: ')}{nudgeMeta(item, 'consent')}</small>}
            {item.consent_signed_at && <small className={tc.studentMeta}>{pickLang(lang, `同意書簽署於 ${dayText(item.consent_signed_at)}`, `Consent signed ${dayText(item.consent_signed_at)}`, `Napirmahan ang consent noong ${dayText(item.consent_signed_at)}`)}</small>}
            {(() => { const effect = effectTag(item, null); return effect ? <small className={tc.studentMeta}>{effect.label}</small> : null; })()}
            {item.missing_documents?.length > 0 && <small className={tc.studentMeta}>{`待補文件：${item.missing_documents.join('、')}`}</small>}
            {attendanceStatOf(row.id, item.worker_id).sessions > 0 && <small className={tc.studentMeta}>{pickLang(lang, `出席率 ${attendanceText(attendanceStatOf(row.id, item.worker_id))}`, `Attendance ${attendanceText(attendanceStatOf(row.id, item.worker_id))}`, `Attendance ${attendanceText(attendanceStatOf(row.id, item.worker_id))}`)}</small>}
            <span className={tc.studentActions}>{item.payment_reported_at && <><button type="button" className={styles.smallButton} disabled={saving} onClick={() => void decidePaymentReport(item, 'approve')}>{pickLang(lang, '核准繳費', 'Approve payment', 'Aprubahan ang bayad')}</button><button type="button" className={styles.smallButton} disabled={saving} onClick={() => void decidePaymentReport(item, 'reject')}>{pickLang(lang, '退回回報', 'Reject report', 'Tanggihan ang ulat')}</button></>}{!isPaid(item) && <button type="button" className={styles.smallButton} disabled={nudging === `${item.id}:tuition`} onClick={() => void nudgeOne(item.id, 'tuition', item.worker_name)}>{pickLang(lang, '催繳', 'Remind to pay', 'Paalala sa bayad')}</button>}{!item.consent_signed && <button type="button" className={styles.smallButton} disabled={nudging === `${item.id}:consent`} onClick={() => void nudgeOne(item.id, 'consent', item.worker_name)}>{pickLang(lang, '催簽', 'Remind to sign', 'Paalala na pumirma')}</button>}<button type="button" className={styles.smallButton} disabled={saving} onClick={() => paymentModal(item)}>收費紀錄</button>{(() => {
              // 結業證書（第 16 項）：已發證顯示編號＋下載；班別已結訓未發證顯示發證按鈕。
              const cert = certificateOf(item.id);
              if (cert) return <><small className={tc.studentMeta}>{pickLang(lang, `結業證書 ${cert.certificate_no}`, `Certificate ${cert.certificate_no}`, `Sertipiko ${cert.certificate_no}`)}</small><button type="button" className={styles.smallButton} onClick={() => void downloadCompletionCertificatePdf(certificatePdfData(cert), lang)}>{pickLang(lang, '下載證書', 'Download certificate', 'I-download ang sertipiko')}</button></>;
              if (certificateEligible(row, item)) return <button type="button" className={styles.smallButton} disabled={saving} onClick={() => void issueCertificate(item)}>{pickLang(lang, '發結業證書', 'Issue certificate', 'Mag-isyu ng sertipiko')}</button>;
              return null;
            })()}<button type="button" className={styles.smallButton} disabled={saving} onClick={() => remove('enrollment', item.id, `${item.worker_name}的報名`)}>取消</button></span>
          </div>)}</div></> : '—'; } },
      ]} cardActions={row => <>{enrollButton(row)}{isFull(row) && <small>已額滿</small>}</>} />
        : <Empty title="還沒有班別" text="請先到「開班與日期」建立班別，再報名工作者。" />}
    </section>}

    {/* 第 13 項：缺文件持續顯示待補清單（已報名學員），不是一次性提示。 */}
    {tab === 'students' && (() => {
      const missing = enrollments.filter(item => item.missing_documents?.length > 0);
      if (!missing.length) return null;
      const classNameOf = item => classes.find(row => Number(row.id) === Number(item.class_id))?.name || '';
      return <section className={styles.panel}>
        <div className={styles.panelHeader}><div><h2>待補文件清單</h2><p>已報名學員尚缺的必要文件；文件核准後會自動從清單消失。缺文件不影響報名與上課，但請持續追蹤補齊。</p></div><span className={styles.rowCount}>{`${missing.length} 位學員`}</span></div>
        <ul className={tc.missingList}>{missing.map(item => <li key={item.id}><strong translate="no">{item.worker_name}</strong><span>{classNameOf(item)}</span><span>{`待補：${item.missing_documents.join('、')}`}</span></li>)}</ul>
      </section>;
    })()}

    {/* 「今天」下半部：舊「學習與成績」的完整明細（篩選、進度條、字卡、連續天數、單元明細）。 */}
    {tab === 'today' && (() => {
      const shown = classes.filter(item => !progressClassId || String(item.id) === String(progressClassId));
      const groups = buildStudentProgress({ classes: shown, enrollments, units, progress: data.progress || [], quizzes: data.quizzes || [], flashcards: data.flashcards || [], activity: data.activity || [], attendance })
        .map(group => ({ ...group, students: [...group.students].sort((a, b) => String(a.lastActivity || '').localeCompare(String(b.lastActivity || ''))) }));
      const all = groups.flatMap(group => group.students);
      const averages = all.map(item => item.quiz.average).filter(value => value !== null);
      // 統計降級為標題下小字，不再用大卡佔版面；落後／未繳費／未開班只在「今天」上方專區列一次，
      // 明細區不再重複「只看落後」篩選與落後計數（同一份計算不要出現兩次）。
      const averageText = averages.length ? `${Math.round(averages.reduce((a, b) => a + b, 0) / averages.length)}%` : '—';
      const summary = pickLang(lang,
        `學員人數 ${all.length} · 學習中 ${all.filter(item => item.status === 'learning').length} · 已完成 ${all.filter(item => item.status === 'done').length} · 全體測驗平均 ${averageText}`,
        `Students ${all.length} · Learning ${all.filter(item => item.status === 'learning').length} · Finished ${all.filter(item => item.status === 'done').length} · Overall quiz average ${averageText}`,
        `Mga estudyante ${all.length} · Nag-aaral ${all.filter(item => item.status === 'learning').length} · Tapos na ${all.filter(item => item.status === 'done').length} · Average ng quiz ${averageText}`);
      return <>
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div><h2>學員學習狀況與測驗成績</h2><p>查看已報名學員的單元學習進度與小測驗成績；測驗成績取每個單元最佳的一次，並顯示作答次數。</p></div>
            <label className={styles.filterField}>班別<select className={styles.inlineSelect} value={progressClassId} onChange={event => { setProgressClassId(event.target.value); setOpenStudent(''); }}><option value="">全部班別</option>{classes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          </div>
          <p className={styles.formHint} style={{ padding: '0 20px' }}>{summary}</p>
          <p className={styles.formHint} style={{ padding: '0 20px' }}>{`及格標準為答對 ${QUIZ_PASS_PERCENT}% 以上。`}</p>
        </section>
        {classes.length ? groups.map(({ cls, totalUnits, students: list }) => <section className={styles.panel} key={cls.id}>
          <div className={styles.panelHeader}><div><h2>{cls.name}</h2><p>{`${cls.certification_name} · ${cls.course_name}`}</p></div><span className={styles.rowCount}>{`${list.length} 位學員`}</span></div>
          {!totalUnits && <p className={styles.formHint} style={{ padding: '0 20px' }}>這個班別的課程還沒有單元內容，學員暫時無法學習。</p>}
          {list.length ? <HrRecordTable rows={list} rowKey={student => `${cls.id}:${student.workerId}`} columns={[
            { label: '學員', as: 'title', cell: student => <strong>{student.name}</strong> },
            { label: '學習進度', wide: true, cell: student => <><div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 150 }}>
                  <div role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={student.percent} style={{ flex: 1, height: 8, borderRadius: 4, background: 'var(--line)', overflow: 'hidden' }}><div style={{ width: `${student.percent}%`, height: '100%', background: 'var(--green)' }} /></div>
                  <small>{`${student.percent}%`}</small>
                </div><small>{`${student.done} / ${student.total} 個單元`}</small></> },
            { label: '學習時數', cell: student => `${student.hoursDone} / ${student.hoursTotal} 小時` },
            { label: '通過測驗', cell: student => `${student.quiz.passed} / ${student.total} 個單元` },
            { label: '測驗平均', cell: student => student.quiz.average === null ? '—' : `${student.quiz.average}%` },
            { label: '最近一次測驗', cell: student => student.quizLast ? <>{`${student.quizLast.percent}%`}{student.strugglingUnits.length ? <> <Pill tone="warn">一直考不過</Pill></> : null}<br /><small>{dayText(student.quizLast.at)}</small></> : '—' },
            { label: '出席率', cell: student => attendanceText(student.attendance) },
            { label: '結訓證據', as: 'badge', cell: student => student.evidence.met ? <Pill tone="open">證據達標</Pill> : <Pill tone="warn">證據未達標</Pill> },
            { label: pickLang(lang, '期限全鏈', 'Deadline chain', 'Deadline chain'), as: 'badge', cell: student => {
              const row = deadlineChains.find(item => Number(item.enrollment_id) === Number(student.enrollmentId));
              if (!row?.chain) return '—';
              const tone = ['late', 'tight'].includes(row.chain.status) ? 'warn' : row.chain.status === 'unknown' ? 'neutral' : 'open';
              return <><Pill tone={tone}>{pickLang(lang,
                { late: '來不及', tight: '緊繃', unknown: '無法判定', ok: '正常', done: '已入境' }[row.chain.status] || row.chain.status,
                { late: 'Too late', tight: 'Tight', unknown: 'Cannot judge', ok: 'On track', done: 'Arrived' }[row.chain.status] || row.chain.status,
                { late: 'Hindi aabot', tight: 'Masikip', unknown: 'Hindi mahusgahan', ok: 'Maayos', done: 'Dumating na' }[row.chain.status] || row.chain.status)}</Pill>
                {row.chain.minBufferDays !== null && <><br /><small>{pickLang(lang, `緩衝 ${row.chain.minBufferDays} 天`, `Buffer ${row.chain.minBufferDays}d`, `Buffer ${row.chain.minBufferDays} araw`)}</small></>}</>;
            } },
            { label: '字卡', cell: student => `已會 ${student.flashcards.known} · 到期 ${student.flashcards.due}` },
            { label: '連續天數', cell: student => student.streak ? `${student.streak} 天` : '—' },
            { label: '最近學習', cell: student => <>{dayText(student.lastActivity)}{student.laggingBucket === 'lagging' && <> <Pill tone="warn">落後</Pill></>}{student.laggingBucket === 'unpaid' && <> <Pill tone="warn">未收費</Pill></>}{student.laggingBucket === 'class_not_started' && <> <Pill>未開班</Pill></>}{student.lastUnitName && <small>{` · ${pick(student.lastUnitName, student.lastUnitNameEn)}`}</small>}</> },
            { label: '狀態', as: 'badge', cell: student => { const [statusLabel, statusTone] = PROGRESS_STATUS[student.status]; return <Pill tone={statusTone}>{statusLabel}</Pill>; } },
          ]} actions={student => { const key = `${cls.id}:${student.workerId}`; return <button type="button" className={styles.smallButton} disabled={!student.total} onClick={() => setOpenStudent(openStudent === key ? '' : key)}>{openStudent === key ? '收合明細' : '查看明細'}</button>; }}
          expanded={student => openStudent === `${cls.id}:${student.workerId}` && <HrRecordTable rows={student.units} rowKey={row => row.unit.id} columns={[
            { label: '單元', as: 'title', cell: row => <strong>{pick(row.unit.name, row.unit.name_en)}</strong> },
            { label: '學習狀態', cell: row => row.completed ? <>{'已讀完'} <small>{dayText(row.completedAt)}</small></> : '未讀' },
            { label: '最佳成績', cell: row => row.quiz ? `${row.quiz.best_percent}%` : '—' },
            { label: '作答次數', cell: row => row.quiz ? row.quiz.attempts : '—' },
            { label: '最近一次', cell: row => row.quiz ? <>{`${row.quiz.last_correct} / ${row.quiz.last_total}`} <small>{dayText(row.quiz.last_at)}</small></> : '—' },
            { label: '測驗結果', as: 'badge', cell: row => row.quiz ? <Pill tone={row.quiz.passed ? 'open' : 'warn'}>{row.quiz.passed ? '達標' : '未達標'}</Pill> : '尚未測驗' },
          ]} />} /> : <Empty title="尚無學員" text="這個班別還沒有學員報名。" />}
        </section>) : <section className={styles.panel}><Empty title="尚無班別" text="請先到「開班與日期」建立班別。" /></section>}
      </>;
    })()}

    {extraTabs.map(item => item.keepMounted ? <div key={item.id} hidden={tab !== item.id}>{item.render()}</div> : tab === item.id ? <div key={item.id}>{item.render()}</div> : null)}

    {tab === 'audit' && <HrTrainingCenterAuditLog key={center.id} centerId={center.id} centerName={center.display_name} />}

    {modal && <FormModal key={modal.title} title={modal.title} hint={modal.hint} fields={modal.fields} initial={modal.initial} onSubmit={modal.submit} close={() => setModal(null)} saving={saving} />}
  </div>;
}
