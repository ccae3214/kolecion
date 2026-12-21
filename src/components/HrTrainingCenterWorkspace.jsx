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
import { CalendarDays, ChevronRight, CircleHelp, ClipboardCheck, Ellipsis, GraduationCap, MessagesSquare, ScrollText, Search, UserRound, X } from 'lucide-react';
import { HR_TOUR_START_EVENT } from '@/lib/hr-help-events';
import { buildStudentProgress } from '@/lib/hr-tc-student-progress';
import { QUIZ_PASS_PERCENT } from '@/lib/hr-learning';
import { pickLang } from '@/lib/language';
import { formatMoney } from '@/lib/hr-money';
import { tlText } from '@/lib/language';
import { hrConfirm } from '@/components/HrConfirmDialog';
import HrMobileNavMore from '@/components/HrMobileNavMore';
import HrChatUnreadBadge from '@/components/HrChatUnreadBadge';
import { isPaid } from '@/lib/hr-tc-payment';
import { resolveTcTab, tcGroupForTab, tcNavGroups } from '@/lib/hr-training-center-nav';
import { batchStudentCount, derivedTrainingEndDate, newClassPrefill, previousClassDurationDays } from '@/lib/hr-form-prefill';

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
  const exam = item.exam_date ? dateText(item.exam_date) : '', issue = item.certificate_issue_date ? dateText(item.certificate_issue_date) : '';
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

// 訓練中心介紹影片：影片內已有中英文字幕，不分語言共用同一支。
const TRAINING_INTRO_VIDEO = '/videos/training-center-intro.mp4';
function TrainingIntroVideoModal({ close }) {
  const dialogRef = useRef(null);
  const handleKeyDown = useHrDialog(dialogRef, close);
  return <div className={styles.modalBackdrop} onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <section ref={dialogRef} tabIndex={-1} onKeyDown={handleKeyDown} className={styles.modal} style={{ width: 'min(860px, 100%)' }} role="dialog" aria-modal="true" aria-labelledby="tc-intro-title">
      <header className={styles.modalHeader}><div><span className={styles.kicker}>訓練中心</span><h2 id="tc-intro-title">訓練中心介紹影片</h2></div><button type="button" className={styles.iconButton} onClick={close} aria-label="關閉">×</button></header>
      <video src={TRAINING_INTRO_VIDEO} controls autoPlay playsInline style={{ width: '100%', borderRadius: 12, background: '#102a54', aspectRatio: '16 / 9' }} />
    </section>
  </div>;
}

// 報名視窗的工作者選擇：搜尋框（姓名或 #編號）＋固定高度可捲動清單，人數再多也能很快找到。
// 只剩一位符合時按 Enter 直接選取；單選用 radio，鍵盤與螢幕報讀器都能操作。
function WorkerPicker({ field, options, value, onChange }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase().replace(/^#/, '');
  const shown = q ? options.filter(([id, name]) => String(name).toLowerCase().includes(q) || String(id) === q) : options;
  return <div className={tc.picker} role="group" aria-label={field.label}>
    <span className={tc.pickerLabel}>{field.label}</span>
    <input className={tc.searchInput} type="search" autoComplete="off" placeholder="搜尋工作者姓名或編號" aria-label="搜尋工作者" value={query}
      onChange={event => setQuery(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (shown.length === 1) onChange(String(shown[0][0])); } }} />
    <div className={tc.pickerMeta}><span>{`${shown.length} / ${options.length}`}</span></div>
    <div className={tc.pickerList}>
      {shown.length ? shown.map(([id, name]) => {
        const on = String(value) === String(id);
        return <label key={id} className={`${tc.option} ${on ? tc.optionOn : ''}`}>
          <input type="radio" name={field.name} value={id} checked={on} required={field.required} onChange={() => onChange(String(id))} />
          <span className={tc.dot} aria-hidden="true" /><span translate="no">{name}</span><small>{`#${id}`}</small>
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
            return <label className={styles.field} key={field.name}>{field.label}
              {field.type === 'select'
                ? <select name={field.name} required={field.required} value={values[field.name] ?? ''} onChange={event => setValue(field.name, event.target.value)}>{!field.noEmpty && <option value="">{field.emptyLabel || '請選擇'}</option>}{options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
                : field.type === 'textarea'
                  ? <textarea name={field.name} rows={field.rows || 3} maxLength={field.maxLength || 500} value={values[field.name] ?? ''} onChange={event => setValue(field.name, event.target.value)} />
                  : <input name={field.name} type={field.type || 'text'} required={field.required} min={field.type === 'number' ? 0 : undefined} step={field.step} maxLength={field.type === 'number' || field.type === 'date' ? undefined : 200} value={values[field.name] ?? ''} onChange={event => setValue(field.name, event.target.value)} />}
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
  const [introOpen, setIntroOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [unitCourseId, setUnitCourseId] = useState(null);
  // 「今天」的學習與成績明細：目前篩選的班別（空字串＝全部）與展開明細的學員。
  const [progressClassId, setProgressClassId] = useState('');
  const [onlyLagging, setOnlyLagging] = useState(false);
  const [openStudent, setOpenStudent] = useState('');
  // 學員報名分頁的搜尋字（班別、證照、課程或學員姓名）。
  const [studentQuery, setStudentQuery] = useState('');
  // 學習預覽：用工人看到的學習頁預覽課程內容（管理者與訓練中心為唯讀）。
  const [learningCourseId, setLearningCourseId] = useState(null);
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

  async function request(method, body, query = '') {
    const response = await fetch(`/api/hr/training-center${query}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(json.error || '操作失敗');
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

  if (!data) return <section className={styles.panel}><Empty title="讀取中" text="正在載入訓練中心資料。" /></section>;
  if (!data.center) return <section className={styles.panel} style={THEME}><div className={styles.panelHeader}><div><h2>訓練中心工作區</h2></div></div>{message && <p className={`${styles.message} ${styles.messageError}`}>{message.text}</p>}<Empty title="尚無訓練中心" text="請先到「會員帳號」把會員類型設為訓練中心，再回來管理老師、課程與班別。" /></section>;

  const { center, certifications, teachers, holdings, courses, units = [], classes, batches, enrollments = [], students = [] } = data;
  const unitCourse = courses.find(item => Number(item.id) === Number(unitCourseId)) || null;
  const unitsOf = courseId => units.filter(item => Number(item.course_id) === Number(courseId));
  // 英文介面優先顯示英文欄位，沒填英文就顯示中文。
  const pick = (zh, en) => lang !== 'zh' && en ? (lang === 'tl' ? tlText(en) : en) : zh;
  const activeCerts = certifications.filter(item => item.active);
  const certOptions = activeCerts.map(item => [item.id, item.name]);
  const holdingsOf = teacherId => holdings.filter(item => Number(item.teacher_id) === Number(teacherId));

  const enrollModal = cls => {
    const enrolled = new Set(enrollments.filter(row => Number(row.class_id) === Number(cls.id)).map(row => Number(row.worker_id)));
    const available = students.filter(item => !enrolled.has(Number(item.id)));
    if (!available.length) { setMessage({ type: 'error', text: '所有工作者都已報名這個班別，沒有可再報名的工作者。' }); return; }
    setModal({
      title: `報名到「${cls.name}」${cls.course_name ? `（${cls.certification_name} · ${cls.course_name}）` : ''}`, hint: '所有已建立的工作者皆可直接報名（若尚有未核准的必要文件，系統會自動在報名成功時給予提示）。',
      fields: [{ name: 'workerId', label: '工作者', type: 'workerPicker', required: true, options: available.map(item => [item.id, item.name]) }],
      initial: { workerId: '' },
      submit: async values => {
        setSaving(true);
        try {
          const json = await request('POST', { resource: 'enrollment', classId: cls.id, workerId: values.workerId });
          setModal(null);
          await load(centerId);
          if (json.missingDocuments && json.missingDocuments.length > 0) {
            setMessage({ type: 'success', text: `已成功報名工作者！注意：該學員目前尚缺以下必要文件：${json.missingDocuments.join('、')}。` });
          } else {
            setMessage({ type: 'success', text: '已報名工作者' });
          }
        } catch (error) { setMessage({ type: 'error', text: error.message }); }
        finally { setSaving(false); }
      },
    });
  };
  // 學費收費紀錄：只有系統管理者可以記錄；選「未收費」會撤銷已收費並重新擋住學習頁。
  const paymentModal = item => {
    const cls = classes.find(row => Number(row.id) === Number(item.class_id));
    const course = courses.find(row => Number(row.id) === Number(cls?.course_id));
    setModal({
      title: pickLang(lang, `${item.worker_name} 的學費收費`, `Tuition payment: ${item.worker_name}`, `Bayad sa matrikula: ${item.worker_name}`),
      hint: course?.fee == null ? '這門課程還沒設定費用，請填寫實際收到的金額。收到學費後，工作者才能進入學習頁上課。' : pickLang(lang, `課程費用：${feeText(course)}。收到學費後，工作者才能進入學習頁上課。`, `Course fee: ${feeText(course)}. The worker can only start studying after the tuition is received.`, `Bayad sa kurso: ${feeText(course)}. Makakapag-aral lamang ang manggagawa kapag natanggap na ang bayad.`),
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
  const enrolledIn = row => enrollments.filter(item => Number(item.class_id) === Number(row.id));
  const isFull = row => Boolean(row.capacity) && enrolledIn(row).length >= row.capacity;
  const enrollButton = row => <button type="button" className={styles.primaryButton} style={{ marginTop: 6 }} disabled={saving || !students.length || isFull(row)} onClick={() => enrollModal(row)}>報名工作者</button>;
  // 學員報名分頁的搜尋：班別／證照／課程名稱符合就顯示整班；否則只留有符合學員的班別，並只列出符合的學員。
  const sq = studentQuery.trim().toLowerCase();
  const textHit = (...parts) => parts.some(part => String(part || '').toLowerCase().includes(sq));
  const classHit = row => textHit(row.name, row.certification_name, row.course_name);
  const classStudents = row => { const list = enrolledIn(row); return !sq || classHit(row) ? list : list.filter(item => textHit(item.worker_name)); };
  const studentClasses = sq ? classes.filter(row => classHit(row) || enrolledIn(row).some(item => textHit(item.worker_name))) : classes;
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
    title: `${teacher.name}老師持有的證照`, hint: '已登記過的證照再次送出會更新證號與日期。',
    fields: [{ name: 'certificationId', label: '證照', type: 'select', required: true, options: certOptions }, { name: 'certificateNo', label: '證號' }, { name: 'issuedDate', label: '發證日期', type: 'date' }, { name: 'expiresDate', label: '有效期限', type: 'date' }],
    initial: { certificationId: record?.certification_id || '', certificateNo: record?.certificate_no || '', issuedDate: dateText(record?.issued_date) === '—' ? '' : dateText(record?.issued_date), expiresDate: dateText(record?.expires_date) === '—' ? '' : dateText(record?.expires_date) },
    submit: values => save('POST', { resource: 'teacher-certification', centerId, teacherId: teacher.id, ...values }, '已登記老師證照'),
  });
  const courseModal = record => setModal({
    title: record ? '編輯課程' : '新增課程', hint: '課程隸屬於一張證照，開班時會依課程帶入證照。',
    fields: [{ name: 'certificationId', label: '對應證照', type: 'select', required: true, options: certOptions }, { name: 'name', label: '課程名稱', required: true }, { name: 'hours', label: '課程時數', type: 'number' }, { name: 'fee', label: '課程費用', type: 'number', step: '0.01' }, { name: 'currency', label: '幣別', type: 'select', noEmpty: true, options: CURRENCY_OPTIONS }, { name: 'description', label: '說明', type: 'textarea' }],
    initial: { certificationId: record?.certification_id || '', name: record?.name || '', hours: record?.hours ?? '', fee: record?.fee == null ? '' : Number(record.fee), currency: record?.currency || 'PHP', description: record?.description || '' },
    submit: values => record ? save('PATCH', { resource: 'course', id: record.id, ...values, active: record.active }, '已更新課程') : save('POST', { resource: 'course', centerId, ...values }, '已新增課程'),
  });
  const unitModal = record => setModal({
    title: record ? '編輯單元' : '新增單元', hint: '詞彙、例句每行一筆，格式：中文 | 拼音 | 英文；對話每行開頭加 A： 或 B：（多義字用「；」分隔多個英文意思，後面可接造句：[意思編號] 中文 ＝ 拼音 ＝ 英文，例如：是 | shì | am / is / are；to be；yes, true | [1] 我是男生。＝ Wǒ shì nánshēng. ＝ I am a boy.）',
    fields: [
      { name: 'name', label: '單元名稱', required: true }, { name: 'nameEn', label: '英文單元名稱' },
      { name: 'category', label: '場合分類', maxLength: 60 }, { name: 'categoryEn', label: '場合分類（英文）', maxLength: 120 },
      { name: 'position', label: '順序', type: 'number' }, { name: 'hours', label: '課程時數', type: 'number' },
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
      return course ? teachers.filter(teacher => holdingsOf(teacher.id).some(h => Number(h.certification_id) === Number(course.certification_id))).map(teacher => teacher.id) : [];
    } });
    setModal({
      title: record ? '編輯班別' : '新增班別', hint: record ? '授課老師必須持有該課程對應的證照。' : '授課老師必須持有該課程對應的證照。課程、老師與招生人數已依上一班預填，結訓日會依上一班天數推算，都可修改。',
      fields: [
        { name: 'name', label: '班別名稱', required: true },
        { name: 'courseId', label: '課程（依證照）', type: 'select', required: true, options: activeCourses.map(item => [item.id, `${item.certification_name}｜${item.name}`]) },
        { name: 'teacherId', label: '授課老師', type: 'select', emptyLabel: '尚未指定', options: values => {
          const course = courses.find(item => String(item.id) === String(values.courseId));
          return teachers.filter(teacher => course && holdingsOf(teacher.id).some(h => Number(h.certification_id) === Number(course.certification_id))).map(teacher => [teacher.id, teacher.name]);
        } },
        { name: 'trainingStartDate', label: '訓練開始日期', type: 'date', required: true, onChange: record ? undefined : values => { const end = derivedTrainingEndDate(values.trainingStartDate, previousClassDurationDays(classes, values.courseId)); return end ? { trainingEndDate: end } : null; } },
        { name: 'trainingEndDate', label: '訓練結束日期', type: 'date', required: true },
        { name: 'examDate', label: '考證日期', type: 'date' },
        { name: 'examLocation', label: '考證地點' },
        { name: 'certificateIssueDate', label: '取證日期', type: 'date' },
        { name: 'capacity', label: '招生人數', type: 'number' },
        { name: 'note', label: '備註', type: 'textarea' },
      ],
      initial: {
        name: record?.name || '', courseId: record?.course_id || prefill?.courseId || '', teacherId: record?.teacher_id || prefill?.teacherId || '',
        trainingStartDate: dateText(record?.training_start_date) === '—' ? '' : dateText(record?.training_start_date),
        trainingEndDate: dateText(record?.training_end_date) === '—' ? '' : dateText(record?.training_end_date),
        examDate: dateText(record?.exam_date) === '—' ? '' : dateText(record?.exam_date), examLocation: record?.exam_location || prefill?.examLocation || '',
        certificateIssueDate: dateText(record?.certificate_issue_date) === '—' ? '' : dateText(record?.certificate_issue_date),
        capacity: record?.capacity ?? prefill?.capacity ?? '', note: record?.note || '',
      },
      submit: values => record ? save('PATCH', { resource: 'class', id: record.id, ...values }, '已更新班別') : save('POST', { resource: 'class', centerId, ...values }, '已新增班別'),
    });
  };
  const batchModal = record => setModal({
    title: record ? '編輯證照批次' : '新增證照批次', hint: '一個班別可以分多個批次辦理證照。',
    fields: [
      // 辦理人數預填該班報名人數（系統知道，不必手填），換班別時跟著更新，仍可改。
      { name: 'classId', label: '班別', type: 'select', required: true, options: classes.map(item => [item.id, `${item.name}（${item.certification_name}）`]), onChange: record ? undefined : values => ({ studentCount: batchStudentCount(enrollments, values.classId) }) },
      { name: 'batchNo', label: '批次編號或名稱', required: true },
      { name: 'appliedDate', label: '辦理日期', type: 'date' },
      { name: 'studentCount', label: '辦理人數', type: 'number' },
      { name: 'status', label: '辦理狀態', type: 'select', noEmpty: true, options: BATCH_STATUSES },
      { name: 'note', label: '備註', type: 'textarea' },
    ],
    initial: { classId: record?.class_id || (classes.length === 1 ? classes[0].id : ''), batchNo: record?.batch_no || '', appliedDate: dateText(record?.applied_date) === '—' ? '' : dateText(record?.applied_date), studentCount: record?.student_count ?? (classes.length === 1 ? batchStudentCount(enrollments, classes[0].id) : ''), status: record?.status || 'preparing', note: record?.note || '' },
    submit: values => record ? save('PATCH', { resource: 'batch', id: record.id, ...values }, '已更新證照批次') : save('POST', { resource: 'batch', ...values }, '已新增證照批次'),
  });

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
      // 落後學員（全部班別，不受下方明細的班別篩選影響）：最久沒學習的排最前面，從未學習的在最前。
      const lagging = buildStudentProgress({ classes, enrollments, units, progress: data.progress || [], quizzes: data.quizzes || [], flashcards: data.flashcards || [], activity: data.activity || [] })
        .flatMap(group => group.students.filter(student => student.lagging).map(student => ({ ...student, cls: group.cls })))
        .sort((a, b) => String(a.lastActivity || '').localeCompare(String(b.lastActivity || '')));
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
            <button type="button" className={styles.secondaryButton} onClick={() => setIntroOpen(true)}>▶ 介紹影片</button>
          </span>
        </div>
        <section className={styles.panel}>
          <div className={styles.panelHeader}><div><h2>落後學員</h2><p>{pickLang(lang, '尚未完成課程、且 7 天沒學習（或從未開始）的學員，先聯絡他們回來上課。', 'Students who have not finished the course and have not studied for 7 days (or never started). Contact them first.', 'Mga estudyanteng hindi pa tapos sa kurso at 7 araw nang hindi nag-aaral (o hindi pa nagsisimula). Sila muna ang kontakin.')}</p></div><span className={styles.rowCount}>{`${lagging.length} 位學員`}</span></div>
          {lagging.length ? <HrRecordTable rows={lagging} rowKey={student => `${student.cls.id}:${student.workerId}`} columns={[
            { label: '學員', as: 'title', cell: student => <strong>{student.name}</strong> },
            { label: '班別', cell: student => student.cls.name },
            { label: '學習進度', cell: student => <>{`${student.percent}%`}<br /><small>{`${student.done} / ${student.total} 個單元`}</small></> },
            { label: '測驗平均', cell: student => student.quiz.average === null ? '—' : `${student.quiz.average}%` },
            { label: '最近學習', cell: student => <>{dayText(student.lastActivity)} <Pill tone="warn">落後</Pill></> },
          ]} /> : <Empty title={pickLang(lang, '沒有落後學員', 'No students behind schedule', 'Walang estudyanteng nahuhuli')} text={pickLang(lang, '所有學員最近都有學習，或已完成課程。', 'Every student has studied recently or has finished the course.', 'Lahat ng estudyante ay kamakailan lang nag-aral o tapos na sa kurso.')} />}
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
        <div className={styles.panelHeader}><div><h2>證照</h2><p>{center.display_name}可開課的證照種類。</p></div><button className={styles.primaryButton} onClick={() => certModal(null)}>新增證照</button></div>
        {certifications.length ? <HrRecordTable rows={certifications} columns={[
          { label: '證照', as: 'title', cell: row => <strong>{row.name}</strong> },
          { label: '說明', wide: true, cell: row => row.description || '—' },
          { label: '狀態', as: 'badge', cell: row => <Pill tone={row.active ? 'open' : 'neutral'}>{row.active ? '啟用' : '停用'}</Pill> },
        ]} actions={row => <><button className={styles.smallButton} onClick={() => certModal(row)}>編輯</button><button className={styles.smallButton} disabled={saving} onClick={() => toggle('certification', row)}>{row.active ? '停用' : '啟用'}</button><button className={styles.smallButton} disabled={saving} onClick={() => remove('certification', row.id, row.name)}>刪除</button></>} /> : <Empty title="尚無證照" text="先新增這個訓練中心可開課的證照。" />}
      </section>
      <section className={styles.panel}>
        <div className={styles.panelHeader}><div><h2>老師持有的證照</h2><p>登記每位老師持有哪些證照，開班時只能指定持有該證照的老師。</p></div><button className={styles.primaryButton} onClick={() => teacherModal(null)}>新增老師</button></div>
        {teachers.length ? <HrRecordTable rows={teachers} columns={[
          { label: '老師', as: 'title', cell: row => <strong>{row.name}</strong> },
          { label: '聯絡方式', wide: true, cell: row => [row.phone, row.email].filter(Boolean).join(' · ') || '—' },
          { label: '持有證照', as: 'body', cell: row => holdingsOf(row.id).length ? holdingsOf(row.id).map(h => <div key={h.id}>{h.certification_name}{h.certificate_no ? `（${h.certificate_no}）` : ''}{h.expires_date ? ` · 有效至 ${dateText(h.expires_date)}` : ''} <button className={styles.smallButton} onClick={() => holdingModal(row, h)}>編輯</button> <button className={styles.smallButton} disabled={saving} onClick={() => remove('teacher-certification', h.id, `${row.name}的${h.certification_name}證照`)}>移除</button></div>) : '尚未登記' },
          { label: '狀態', as: 'badge', cell: row => <Pill tone={row.active ? 'open' : 'neutral'}>{row.active ? '啟用' : '停用'}</Pill> },
        ]} actions={row => <><button className={styles.smallButton} disabled={!activeCerts.length} onClick={() => holdingModal(row, null)}>登記證照</button><button className={styles.smallButton} onClick={() => teacherModal(row)}>編輯</button><button className={styles.smallButton} disabled={saving} onClick={() => toggle('teacher', row)}>{row.active ? '停用' : '啟用'}</button><button className={styles.smallButton} disabled={saving} onClick={() => remove('teacher', row.id, row.name)}>刪除</button></>} /> : <Empty title="尚無老師" text="新增老師後，再登記他持有的證照。" />}
      </section>
    </>}

    {tab === 'courses' && <section className={styles.panel}>
      <div className={styles.panelHeader}><div><h2>證照課程</h2><p>每門課程對應一張證照，開班時依課程帶入證照。</p></div><div className={styles.rowActions}><button className={styles.secondaryButton} disabled={saving} onClick={() => void importDefaultCourse('mandarin-a1')}>{pickLang(lang, '匯入中文 A1 課程', 'Import Mandarin A1 course', 'I-import ang kursong Mandarin A1')}</button><button className={styles.primaryButton} disabled={!activeCerts.length} onClick={() => courseModal(null)}>新增課程</button></div></div>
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
        { label: '取證日期', cell: row => dateText(row.certificate_issue_date) },
        { label: '招生', cell: row => row.capacity ?? '—' },
        { label: '進度', as: 'badge', cell: row => { const [phase, tone] = classPhase(row); return <Pill tone={tone}>{phase}</Pill>; } },
      ]} actions={row => <><button className={styles.smallButton} onClick={() => classModal(row)}>編輯</button><button className={styles.smallButton} disabled={saving} onClick={() => remove('class', row.id, row.name)}>刪除</button></>} /> : <Empty title="尚無班別" text={courses.some(item => item.active) ? '新增班別並排定訓練、考證與取證日期。' : '請先新增課程，才能開班。'} />}
    </section>}

    {tab === 'batches' && <section className={styles.panel}>
      <div className={styles.panelHeader}><div><h2>證照批次</h2><p>班別辦理證照的批次與辦理狀態；刪除班別時，該班別的批次會一併刪除。</p></div><button className={styles.primaryButton} disabled={!classes.length} onClick={() => batchModal(null)}>新增批次</button></div>
      {batches.length ? <HrRecordTable rows={batches} columns={[
        { label: '班別', cell: row => row.class_name },
        { label: '批次', as: 'title', cell: row => <strong>{row.batch_no}</strong> },
        { label: '辦理日期', cell: row => dateText(row.applied_date) },
        { label: '人數', cell: row => row.student_count ?? '—' },
        { label: '狀態', as: 'badge', cell: row => <Pill tone={row.status === 'issued' ? 'open' : row.status === 'submitted' ? 'warn' : 'neutral'}>{(BATCH_STATUSES.find(([value]) => value === row.status) || [])[1] || row.status}</Pill> },
        { label: '備註', wide: true, cell: row => row.note || '—' },
      ]} actions={row => <><button className={styles.smallButton} onClick={() => batchModal(row)}>編輯</button><button className={styles.smallButton} disabled={saving} onClick={() => remove('batch', row.id, `${row.class_name} ${row.batch_no}`)}>刪除</button></>} /> : <Empty title="尚無證照批次" text={classes.length ? '為班別新增辦理證照的批次。' : '請先到「開班與日期」建立班別。'} />}
    </section>}

    {tab === 'students' && <section className={styles.panel}>
      <div className={styles.panelHeader}><div><h2>學員報名</h2><p>把工作者排進班別；工作者頁面會顯示該班的訓練、考證、取證與證照辦件日期，並在日期接近時提醒。學費收到後（由系統管理者記錄），工作者才能進入學習頁上課。</p></div></div>
      {!students.length && <p className={styles.formHint}>目前沒有可報名的工作者：工作者需先通過初步文件審核（LCR Form 1-A、PSA 出生證明、護照三項中有兩項核准），才能報名班別。</p>}
      {classes.length > 0 && <div className={styles.listToolbar}>
        <label className={styles.searchBox}><Search size={15} aria-hidden="true" /><input type="search" value={studentQuery} onChange={event => setStudentQuery(event.target.value)} placeholder="搜尋班別或學員姓名" aria-label="搜尋班別或學員姓名" />{studentQuery && <button type="button" onClick={() => setStudentQuery('')} aria-label="清除搜尋"><X size={14} /></button>}</label>
        <span className={styles.rowCount}>{pickLang(lang, `${studentClasses.length} 個班別`, `${studentClasses.length} classes`, `${studentClasses.length} klase`)}</span>
      </div>}
      {classes.length && !studentClasses.length ? <Empty title="找不到符合的班別或學員" text="換個關鍵字試試，或清除搜尋。" /> : classes.length ? <HrRecordTable rows={studentClasses} columns={[
        { label: '班別', as: 'title', cell: row => <><strong>{row.name}</strong><br />{row.certification_name}{row.course_name && <><br /><small>{row.course_name}</small></>}<br />{enrollButton(row)}{isFull(row) && <><br /><small>已額滿</small></>}</>, cardCell: row => row.name },
        { label: '證照／課程', cardOnly: true, wide: true, cell: row => <>{row.certification_name}{row.course_name && <><br /><small>{row.course_name}</small></>}</> },
        { label: '訓練日期', wide: true, cell: row => <>{dateText(row.training_start_date)} ~ {dateText(row.training_end_date)}</> },
        { label: '報名人數', cell: row => <>{enrolledIn(row).length}{row.capacity ? ` / ${row.capacity}` : ''}</> },
        { label: '學員', as: 'body', cell: row => { const list = classStudents(row); const total = enrolledIn(row).length; return list.length ? <>
          {sq && list.length < total && <small className={tc.matchNote}>{pickLang(lang, `符合 ${list.length} / ${total} 位`, `${list.length} of ${total} match`, `${list.length} sa ${total} ang tugma`)}</small>}
          <div className={tc.students}>{list.map(item => <div className={tc.student} key={item.id}>
            <strong translate="no">{item.worker_name}</strong><Pill tone={isPaid(item) ? 'open' : 'warn'}>{isPaid(item) ? '已收費' : '未收費'}</Pill>
            {isPaid(item) && item.amount_paid != null && <small className={tc.studentMeta}>{`${moneyText(item.amount_paid, item.payment_currency)} · ${dateText(item.paid_date)}`}</small>}
            <span className={tc.studentActions}>{!self && <button type="button" className={styles.smallButton} disabled={saving} onClick={() => paymentModal(item)}>收費紀錄</button>}<button type="button" className={styles.smallButton} disabled={saving} onClick={() => remove('enrollment', item.id, `${item.worker_name}的報名`)}>取消</button></span>
          </div>)}</div></> : '—'; } },
      ]} cardActions={row => <>{enrollButton(row)}{isFull(row) && <small>已額滿</small>}</>} />
        : <Empty title="還沒有班別" text="請先到「開班與日期」建立班別，再報名工作者。" />}
    </section>}

    {/* 「今天」下半部：舊「學習與成績」的完整明細（篩選、進度條、字卡、連續天數、單元明細）。 */}
    {tab === 'today' && (() => {
      const shown = classes.filter(item => !progressClassId || String(item.id) === String(progressClassId));
      const groups = buildStudentProgress({ classes: shown, enrollments, units, progress: data.progress || [], quizzes: data.quizzes || [], flashcards: data.flashcards || [], activity: data.activity || [] })
        .map(group => ({ ...group, students: group.students.filter(st => !onlyLagging || st.lagging).sort((a, b) => String(a.lastActivity || '').localeCompare(String(b.lastActivity || ''))) }));
      const all = groups.flatMap(group => group.students);
      const averages = all.map(item => item.quiz.average).filter(value => value !== null);
      // 統計降級為標題下小字，不再用大卡佔版面（落後學員已在「今天」最上方專區列出）。
      const averageText = averages.length ? `${Math.round(averages.reduce((a, b) => a + b, 0) / averages.length)}%` : '—';
      const summary = pickLang(lang,
        `學員人數 ${all.length} · 學習中 ${all.filter(item => item.status === 'learning').length} · 已完成 ${all.filter(item => item.status === 'done').length} · 全體測驗平均 ${averageText} · 落後學員 ${all.filter(item => item.lagging).length}`,
        `Students ${all.length} · Learning ${all.filter(item => item.status === 'learning').length} · Finished ${all.filter(item => item.status === 'done').length} · Overall quiz average ${averageText} · Behind schedule ${all.filter(item => item.lagging).length}`,
        `Mga estudyante ${all.length} · Nag-aaral ${all.filter(item => item.status === 'learning').length} · Tapos na ${all.filter(item => item.status === 'done').length} · Average ng quiz ${averageText} · Nahuhuli ${all.filter(item => item.lagging).length}`);
      return <>
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div><h2>學員學習狀況與測驗成績</h2><p>查看已報名學員的單元學習進度與小測驗成績；測驗成績取每個單元最佳的一次，並顯示作答次數。</p></div>
            <label className={styles.filterField}><input type="checkbox" checked={onlyLagging} onChange={event => setOnlyLagging(event.target.checked)} /> 只看落後（7 天沒學習）</label>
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
            { label: '通過測驗', cell: student => `${student.quiz.passed} / ${student.quiz.taken} 個單元` },
            { label: '測驗平均', cell: student => student.quiz.average === null ? '—' : `${student.quiz.average}%` },
            { label: '字卡', cell: student => `已會 ${student.flashcards.known} · 到期 ${student.flashcards.due}` },
            { label: '連續天數', cell: student => student.streak ? `${student.streak} 天` : '—' },
            { label: '最近學習', cell: student => <>{dayText(student.lastActivity)}{student.lagging && <> <Pill tone="warn">落後</Pill></>}</> },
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

    {introOpen && <TrainingIntroVideoModal close={() => setIntroOpen(false)} />}
    {modal && <FormModal key={modal.title} title={modal.title} hint={modal.hint} fields={modal.fields} initial={modal.initial} onSubmit={modal.submit} close={() => setModal(null)} saving={saving} />}
  </div>;
}
