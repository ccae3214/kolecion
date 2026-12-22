"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { signOut } from 'next-auth/react';
import { BriefcaseBusiness, Building2, Check, ChevronRight, CircleAlert, ClipboardList, History, Lightbulb, LogOut, Menu, MessageCircle, Plus, Search, UsersRound, X } from 'lucide-react';
import styles from './HrManagement.module.css';
import { useLanguage } from '@/context/LanguageContext';
import { HrLanguageTools, translateHrText } from '@/lib/hr-translations';
import { memberTrashText } from '@/lib/hr-member-trash-text';
import { photoFileError } from '@/lib/hr-photo-file';
import HrFilePicker from '@/components/HrFilePicker';
import HrPhotoCropper from '@/components/HrPhotoCropper';
import PersonNameFields from '@/components/PersonNameFields';
import HrChat from '@/components/HrChat';
import HrEmployerDocuments from '@/components/HrEmployerDocuments';
// 重元件依角色／分頁 code splitting（第 14 項）：訓練中心工作區、代入工作區、
// 在台管理、案件費用只有進到該分頁才下載，不進管理員首屏 bundle。
import dynamic from 'next/dynamic';
const HrTrainingCenterWorkspace = dynamic(() => import('@/components/HrTrainingCenterWorkspace'), { loading: () => <p>載入中…</p> });
import HrReminders from '@/components/HrReminders';
import HrMobileNavMore from '@/components/HrMobileNavMore';
import HrChatUnreadBadge from '@/components/HrChatUnreadBadge';
import HrDocumentPrecheck from '@/components/HrDocumentPrecheck';
import HrDocumentBatchApprove from '@/components/HrDocumentBatchApprove';
import { batchApproveCandidates, canBatchApprove, canBatchReview, nextPendingIndex } from '@/lib/hr-document-review-queue';
import { reviewBatchRequest } from '@/lib/hr-review-batch-client';
import { bindingCandidates } from '@/lib/hr-account-binding';
import HrAdminCalendar from '@/components/HrAdminCalendar';
import HrAgencyDirectory from '@/components/HrAgencyDirectory';
const HrAdminAgencyWorkspace = dynamic(() => import('@/components/HrAdminAgencyWorkspace'), { loading: () => <p>載入中…</p> });
import HrEmployerRequestReview from '@/components/HrEmployerRequestReview';
import HrOrderAssist from '@/components/HrOrderAssist';
import HrAdminJobOrderModal from '@/components/HrAdminJobOrderModal';
import { OrderJourney } from '@/components/HrJourney';
import { orderJourney, orderTitle, isActiveMatchingOrder } from '@/lib/hr-workflow';
import { recommendationStatus } from '@/lib/hr-candidate-withdrawal';
import HrCandidateDeposit from '@/components/HrCandidateDeposit';
const HrCaseFeesAdmin = dynamic(() => import('@/components/HrCaseFeesAdmin'), { loading: () => <p>載入中…</p> });
import { workerMissingFields } from '@/lib/hr-resume-completeness';
import { HrStudentConsentViewer } from '@/components/HrStudentConsent';
import { HIRE_REVERT_TEXT } from '@/lib/hr-hire-revert-text';
import { copyFor } from '@/lib/language';
const HrPostArrival = dynamic(() => import('@/components/HrPostArrival'), { loading: () => <p>載入中…</p> });
import { useHrDialog } from '@/lib/use-hr-dialog';
import { interviewInputToIso } from '@/lib/hr-interview-time';
import { canManageStep, nextActionForStage, visibleSteps } from '@/lib/hr-case-flow';
import { useAutoRefresh } from '@/lib/use-auto-refresh';
import { parseResumePdf, resumeImportDoneText, resumeImportErrorText } from '@/lib/hr-resume-import';
import { downloadWorkerResumePdf } from '@/lib/hr-resume-pdf-client';
import HrWorkerActivityLog from '@/components/HrWorkerActivityLog';
import HrWorkerDocumentsZipLink from '@/components/HrWorkerDocumentsZipLink';
import HrResumeFieldControl from '@/components/HrResumeFieldControl';
import HrDocumentReviewList from '@/components/HrDocumentReviewList';
import HrWorkflowProgress from '@/components/HrWorkflowProgress';
import HrProcessRoutes from '@/components/HrProcessRoutes';
import HrAdminActivityLog from '@/components/HrAdminActivityLog';
import { PortalStyles } from '@/components/HrPortalStyles';
import { pickLang, localeFor } from '@/lib/language';
import { readRequestInfo } from '@/lib/hr-member-request-info';
import { CASE_STAGES, caseStageLabel } from '@/lib/hr-case-stage-labels';
import { hrConfirm } from '@/components/HrConfirmDialog';
import { collectAdminQueueRows, resolveAdminNav } from '@/lib/hr-admin-pending';
import { useListMemoryState } from '@/lib/hr-list-memory';
import { fetchHrJson } from '@/lib/hr-fetch';
import { activityPageUrl, mergeActivity } from '@/lib/hr-payload-split';
import { useOlderSubmissions } from '@/lib/use-older-submissions';

// 導航 9→6（UI 改版第 9 項）：待處理（例外佇列首頁，文件審核併入頁內切換；
// 舊總覽已退役，行事曆／最近更新併入佇列頁尾）／案件／聊天／名冊／
// 工作區（台／菲仲介、訓練中心進去才選）／操作紀錄。
const NAV = [
  { id: 'pending', label: '待處理', icon: ClipboardList },
  { id: 'cases', label: '案件', icon: BriefcaseBusiness },
  { id: 'chat', label: '聊天', icon: MessageCircle },
  { id: 'roster', label: '名冊', icon: UsersRound },
  { id: 'workspaces', label: '工作區', icon: Building2, adminOnly: true },
  { id: 'activity', label: '操作紀錄', icon: History },
];
// 待處理頁內的檢視：例外佇列是首頁，文件審核為切換檢視（舊總覽已退役，
// 舊分頁記憶 overview 由 resolveAdminNav 映射回佇列）。
const PENDING_VIEW_TABS = [
  { id: 'queue', label: '例外佇列' },
  { id: 'documents', label: '文件審核' },
];
// 工作區頁內的子分頁，沿用原 NAV 的舊 id，sessionStorage 舊值直接對應。
const WORKSPACE_VIEW_TABS = [
  { id: 'taiwanAgencyWorkspace', label: '台灣仲介工作區' },
  { id: 'philippinesAgencyWorkspace', label: '菲律賓仲介工作區' },
  { id: 'training', label: '訓練中心工作區' },
];
// 名冊頁內的子分頁（原 NAV 的雇主／工作者／仲介機構／會員帳號合併成一個入口）。
const ROSTER_TABS = [
  { id: 'employers', label: '雇主' },
  { id: 'workers', label: '工作者' },
  { id: 'agencies', label: '仲介機構' },
  { id: 'members', label: '會員帳號' },
];
// 案件管理頁內的檢視（workflow／tasks 原為獨立 NAV 項，現併入案件管理）。
const CASE_VIEW_TABS = [
  { id: 'cases', label: '案件清單' },
  { id: 'workflow', label: '案件進度' },
  { id: 'tasks', label: '工作待辦' },
  { id: 'orders', label: '媒合需求單' },
  { id: 'caseFees', label: '案件費用' },
  { id: 'postArrival', label: '在台工作者管理' },
];
const STAGES = CASE_STAGES;
const CASE_STATUSES = [['open','進行中'],['on_hold','暫停'],['closed','結案']];
const CASE_JOB_TYPES = [['家庭幫傭','家庭幫傭'],['家庭看護','家庭看護'],['機構看護工','機構看護工'],['工廠技術工','工廠技術工'],['農工','農工']];
const TASK_CATEGORIES = [['document','文件'],['medical','體檢'],['training','訓練'],['other','其他']];
const TASK_STATUSES = [['todo','待處理'],['in_progress','處理中'],['blocked','受阻'],['done','完成']];
const RECORD_STATUSES = [['active','啟用'],['inactive','停用']];
const MEDICAL_STATUSES = [['not_scheduled','未安排'],['scheduled','已安排'],['in_progress','進行中'],['passed','合格'],['retest','複檢'],['failed','未通過']];
const TRAINING_STATUSES = [['not_scheduled','未安排'],['scheduled','已安排'],['in_progress','訓練中'],['completed','結訓（未取證）'],['certified','結訓已取證']];
const RESUME_GROUPS = [
  { title:'基本資料', fields:[['referenceNo','履歷編號'],['birthDate','出生日期'],['gender','性別'],['birthplace','出生地'],['address','地址'],['height','身高（cm）'],['weight','體重（kg）'],['skinComplexion','膚色'],['maritalStatus','婚姻狀況'],['religion','宗教'],['hobby','興趣']] },
  { title:'家庭資料', fields:[['spouseName','配偶姓名'],['spouseOccupation','配偶職業'],['spouseAge','配偶年齡'],['numberOfChildren','子女人數'],['childrenAges','子女年齡'],['fatherName','父親姓名'],['fatherOccupation','父親職業'],['fatherBirthDate','父親出生日期'],['motherName','母親姓名'],['motherOccupation','母親職業'],['motherBirthDate','母親出生日期'],['brotherCount','兄弟人數'],['brotherAges','兄弟年齡'],['sisterCount','姊妹人數'],['sisterAges','姊妹年齡'],['familyRank','家中排行'],['caregiverDuringOverseas','出國工作期間子女照顧者']] },
  { title:'教育與語言', fields:[['educationLevels','教育程度'],['coursesCompleted','完成課程'],['languageOptions','語言'],['languages','語言能力']] },
  { title:'技能與照護經驗', fields:[['cookingSkills','烹飪技能'],['applianceOptions','家電操作'],['applianceSkills','家電操作補充'],['childcareSkills','嬰幼兒照護技能'],['experienceNewborn','新生兒照護經驗'],['experienceChildren','兒童照護經驗'],['experienceElderly','長者照護經驗'],['experienceDisabled','身心障礙者照護經驗']] },
  { title:'個人資料問答', fields:[['hasTattoo','是否有刺青'],['smokes','是否吸菸'],['drinksAlcohol','是否飲酒'],['petExperience','寵物照護經驗與種類'],['willingToWorkWithPets','是否願意在有寵物的家庭工作'],['seriousIllness','是否曾有重大疾病'],['operationLast12Months','過去 12 個月是否接受手術'],['allergies','是否有過敏'],['dayOffChores','休假日是否願意完成家務'],['finishChoresBeforeOuting','外出前是否完成家務'],['returnBy8PM','休假日是否可於晚上 8 點前返家'],['makeupAtWork','工作時是否化妝'],['workOnDaysOff','是否願意於休假日加班'],['workedAbroad','是否曾在海外工作']] },
];
const RESUME_EXPERIENCE_FIELDS = [['overseasExperiences','海外工作經歷'],['employmentExperiences','國內工作經歷']];
const EMPTY_RESUME = Object.fromEntries([...RESUME_GROUPS.flatMap(group=>group.fields.map(([field])=>[field,''])),...RESUME_EXPERIENCE_FIELDS.map(([field])=>[field,[]]),['overseasWorkDetails',''],['employmentHistory',''],['remarks',''],['photoDataUrl','']]);
const stageLabel = caseStageLabel;
const statusLabel = (value, options) => options.find(([key]) => key === value)?.[1] || value || '—';
const dateLabel = value => value ? new Date(value).toLocaleDateString('zh-TW') : '未設定';
const matchesSearch = (values, term) => { const query = String(term || '').trim().toLowerCase(); return !query || values.some(value => String(value ?? '').toLowerCase().includes(query)); };
const MEMBER_ROLE_NAMES = { worker: '工作者', employer: '雇主', agency: '仲介機構員工', training_center: '訓練中心', system_admin: '系統管理者' };
const memberTypeLabel = row => row.admin_scope === 'system' || row.role === 'system_admin' ? '系統管理者' : row.admin_scope === 'agency' ? '仲介管理者' : row.role === 'agency' ? (row.agency_type === 'taiwan' ? '台灣仲介' : row.agency_type === 'philippines' ? '菲律賓仲介' : '仲介機構員工') : MEMBER_ROLE_NAMES[row.role] || '待管理者指派';
const MEMBER_ROLE_SEARCH_ALIASES = { worker: 'worker 工人 工作者 移工', employer: 'employer 雇主 客戶', agency: 'agency staff 仲介 業務', training_center: 'training center 訓練中心', system_admin: 'system admin 系統管理者' };
// 會員搜尋用的字串：包含中文標籤、英文別名與原始角色代碼，讓 worker／employer 等英文關鍵字也找得到（含待審核、角色已指派但申請類型不同的會員）。
const memberSearchValues = row => [row.role, row.requested_role, row.admin_scope, MEMBER_ROLE_SEARCH_ALIASES[row.role], MEMBER_ROLE_SEARCH_ALIASES[row.requested_role], row.admin_scope === 'agency' ? 'agency admin' : '', row.admin_scope === 'system' ? 'system admin' : ''];
const memberStatusLabel = row => !row.role ? '待審核' : row.active ? '啟用' : '停用';
// 會員清單的「會員類型」快速篩選：按鈕在搜尋欄旁，可和搜尋關鍵字一起使用。待審核會員依其申請類型歸入對應類型。
const MEMBER_TYPE_FILTERS = [
  { key: 'all', zh: '全部', en: 'All', match: () => true },
  { key: 'worker', zh: '工作者', en: 'Workers', match: row => (row.role || row.requested_role) === 'worker' },
  { key: 'employer', zh: '雇主', en: 'Employers', match: row => (row.role || row.requested_role) === 'employer' },
  { key: 'agency', zh: '仲介', en: 'Agency', match: row => (row.role || row.requested_role) === 'agency' || row.admin_scope === 'agency' },
  { key: 'training_center', zh: '訓練中心', en: 'Training centers', match: row => (row.role || row.requested_role) === 'training_center' },
  { key: 'system_admin', zh: '系統管理者', en: 'System admins', match: row => row.role === 'system_admin' || row.admin_scope === 'system' },
  { key: 'pending', zh: '待審核', en: 'Pending review', match: row => !row.role },
];
const memberUnitLabel = row => {
  if (row.role === 'system_admin' || row.admin_scope === 'system') return '不需所屬仲介 · 全站最高權限';
  if (!row.role && row.requested_agency_name) return `申請所屬仲介：${row.requested_agency_type === 'taiwan' ? '台灣' : '菲律賓'} · ${row.requested_agency_name}`;
  if (!row.role && row.requested_role === 'training_center') return '不需所屬仲介';
  if (!row.role && row.requested_role) return '尚未選擇所屬仲介';
  if (row.role === 'worker') return row.worker_agency_name ? `菲律賓仲介：${row.worker_agency_name}` : '尚未指派菲律賓仲介';
  if (row.role === 'employer') return row.employer_agency_name ? `台灣仲介：${row.employer_agency_name}` : '尚未指派台灣仲介';
  if (row.role === 'agency' && row.agency_type === 'taiwan') return `台灣仲介機構：${row.agency_name}`;
  if (row.role === 'agency') return `菲律賓仲介機構：${row.agency_name}`;
  if (row.role === 'training_center') return row.training_center_id ? `訓練中心成員 · 所屬：${row.training_center_name || `#${row.training_center_id}`}` : '訓練中心';
  return '—';
};

export default function HrManagement({ actor }) {
  const { lang } = useLanguage();
  const [data, setData] = useState(null);
  const [active, setActiveState] = useState('pending');
  // 各頁子檢視；舊分頁值（employers／workers／agencies／members／workflow／tasks／
  // overview／documents／taiwanAgencyWorkspace／philippinesAgencyWorkspace／training）
  // 仍可傳入 setActive（總覽卡片、提醒、會員申請、仲介目錄等跳轉與 sessionStorage 舊值），
  // 由 resolveAdminNav 集中映射到新導航＋對應子檢視，呼叫端不需逐一改。
  const [rosterView, setRosterView] = useState('employers');
  const [caseView, setCaseView] = useState('cases');
  const [pendingView, setPendingView] = useState('queue');
  const [workspaceView, setWorkspaceView] = useState('taiwanAgencyWorkspace');
  // 記住目前分頁：去工作者進度頁再返回時，回到剛剛的工作區（例如菲律賓仲介工作區），不要跳回待處理。
  // 儲存的是傳入的原始值，舊值存回舊值，重新整理時再映射回子檢視。
  const setActive = value => {
    const resolved = resolveAdminNav(value);
    if (resolved) {
      if (resolved.rosterView) setRosterView(resolved.rosterView);
      if (resolved.caseView) setCaseView(resolved.caseView);
      if (resolved.pendingView) setPendingView(resolved.pendingView);
      if (resolved.workspaceView) setWorkspaceView(resolved.workspaceView);
      setActiveState(resolved.active);
    } else setActiveState(value);
    try { sessionStorage.setItem('hr-admin-active', value); } catch {}
  };
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
  useEffect(() => { try { const saved = sessionStorage.getItem('hr-admin-active'); if (saved && resolveAdminNav(saved)) setActive(saved); } catch {} }, []);
  // 搜尋記憶（第三輪第 12 項）：每個清單一份、存 sessionStorage，重新整理保留；
  // 名冊雇主／工作者／會員子分頁各自獨立，切分頁不互相套用、也不再被導航清掉。
  const [searchByList, setSearchByList] = useListMemoryState('admin-search', {});
  const searchListKey = active === 'pending' ? (pendingView === 'documents' ? 'pending-documents' : 'pending-queue')
    : active === 'cases' ? `cases-${caseView}`
    : active === 'roster' ? `roster-${rosterView}` : active;
  const search = searchByList[searchListKey] || '';
  const setSearchFor = (key, value) => setSearchByList(current => ({ ...current, [key]: typeof value === 'function' ? value(current[key] || '') : value }));
  const setSearch = value => setSearchFor(searchListKey, value);
  const [quickFilter, setQuickFilter] = useState('');
  const [modal, setModal] = useState('');
  const [editingRecord, setEditingRecord] = useState(null);
  const [resumeWorker, setResumeWorker] = useState(null);
  const [resumeDownloadingId, setResumeDownloadingId] = useState(null);
  const [logWorker, setLogWorker] = useState(null);
  const [consentWorker, setConsentWorker] = useState(null);
  const [interviewWorker, setInterviewWorker] = useState(null);
  const [selectedCase, setSelectedCase] = useState(null);
  const [docFocus, setDocFocus] = useState(null); // 佇列待審文件列定位到該工作者
  const [docsEmployer, setDocsEmployer] = useState(null);
  const [message, setMessage] = useState(null);
  // 訊息橫幅是 sticky toast（見 module CSS）：成功 6 秒自動收起，錯誤留到關閉或下一次操作，比照會員端。
  useEffect(() => { if (message?.type !== 'success') return undefined; const timer = setTimeout(() => setMessage(null), 6000); return () => clearTimeout(timer); }, [message]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  // 聊天未讀房間：待處理導航徽章與例外佇列共用同一份（與聊天徽章同一支 API），
  // 徽章總數才會等於佇列實際列數。
  const [chatRooms, setChatRooms] = useState([]);
  useEffect(() => {
    let alive = true;
    async function refresh() {
      if (document.visibilityState !== 'visible') return;
      try {
        const response = await fetch('/api/hr/chat', { cache: 'no-store' });
        if (!response.ok) return;
        const chat = await response.json();
        if (alive) setChatRooms(chat.rooms || []);
      } catch { /* 下次重新整理時會再同步 */ }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  // activity 分頁狀態（第 14 項）：主 payload 只帶最新 50 筆，
  // 操作紀錄頁／案件抽屜按需用 view=activity 往前抓，併回 data.activity。
  const [activityPage, setActivityPage] = useState({ hasMore: true, nextBefore: null, loading: false });
  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      // ETag/304：資料沒變伺服器回 304，保留現有 data 不重渲染（第 14 項）。
      const { notModified, body, response } = await fetchHrJson('/api/hr');
      if (notModified) return;
      if (!response.ok) throw new Error(body.error || '無法讀取資料');
      setActivityPage({ hasMore: true, nextBefore: null, loading: false });
      setData(body);
      setSelectedCase(current => current ? body.cases.find(item => item.id === current.id) || null : null);
      if (!silent) setMessage(null);
    } catch (error) { if (!silent) setMessage({ type: 'error', text: error.message }); }
    finally { if (!silent) setLoading(false); }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
  useEffect(() => { void load(); }, [load]);

  // 回到此分頁／視窗時自動更新資料；有彈窗、案件抽屜、編輯中或儲存中時略過，避免覆蓋使用者正在處理的內容。
  useAutoRefresh(() => load({ silent: true }), {
    shouldSkip: () => saving || Boolean(modal) || Boolean(selectedCase) || Boolean(resumeWorker) || Boolean(consentWorker),
  });

  function openModal(type, record = null) { setEditingRecord(record); setModal(type); }
  function goOrders() { setActive('cases'); setCaseView('orders'); setQuickFilter(''); }
  // 頁內子分頁切換：清快速篩選（搜尋各清單記憶保留），並把子檢視存回 hr-admin-active（舊值格式），重新整理回到同一子檢視。
  function switchRosterView(view) { setRosterView(view); setQuickFilter(''); try { sessionStorage.setItem('hr-admin-active', view); } catch {} }
  function switchCaseView(view) { setCaseView(view); setQuickFilter(''); try { sessionStorage.setItem('hr-admin-active', view === 'workflow' || view === 'tasks' ? view : 'cases'); } catch {} }
  // 待處理子檢視存回舊值格式（queue→pending、documents 沿用舊 id），重新整理回到同一檢視；舊 overview 記憶讀回時映射到佇列。
  function switchPendingView(view) { setPendingView(view); setQuickFilter(''); try { sessionStorage.setItem('hr-admin-active', view === 'queue' ? 'pending' : view); } catch {} }
  function switchWorkspaceView(view) { setWorkspaceView(view); setQuickFilter(''); try { sessionStorage.setItem('hr-admin-active', view); } catch {} }
  // 例外佇列的待審文件列：直接跳到文件審核檢視，只看待審、並以工作者名篩選。
  function openPendingDocuments(workerName = '', workerId = null) { setActiveState('pending'); setPendingView('documents'); setQuickFilter('pendingDocuments'); setSearchFor('pending-documents', workerName); setDocFocus({ workerId, key: Date.now() }); try { sessionStorage.setItem('hr-admin-active', 'documents'); } catch {} }
  // 佇列「查看全部」定位：只清目標清單的搜尋（免得舊關鍵字把目標藏起來），其他清單記憶保留。
  const QUEUE_SEARCH_KEYS = { members: 'roster-members', documents: 'pending-documents', tasks: 'cases-tasks', cases: 'cases-cases', chat: 'chat' };
  const openQueueSection = (section, filter = '') => { setActive(section); setQuickFilter(filter); setSearchFor(QUEUE_SEARCH_KEYS[section] || section, ''); };
  // 管理者的需求單新增／編輯：orderModal 為 null（關閉）或 { record }（record 為 null 代表新增）。
  const [orderModal, setOrderModal] = useState(null);
  async function saveOrder(payload) {
    try {
      const response = await fetch('/api/hr', { method: payload.id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) return body.error || '儲存失敗';
      setOrderModal(null);
      await load();
      setMessage({ type: 'success', text: payload.id ? '需求單已更新' : '需求單已建立' });
      return '';
    } catch { return '儲存失敗'; }
  }
  async function deleteOrder(order) {
    if (!(await hrConfirm(translateHrText(`確定刪除需求單 #${order.id}（${orderTitle(order, [])}）？仲介指派與指定人選紀錄會一併刪除，此操作無法復原。`, lang), { lang, confirmLabel: translateHrText('刪除需求單', lang) }))) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/hr?type=job-order&id=${encodeURIComponent(order.id)}`, { method: 'DELETE' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '刪除失敗');
      await load();
      setMessage({ type: 'success', text: `已刪除需求單 #${order.id}` });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  }

  const loadMoreActivity = useCallback(async (caseId = null) => {
    setActivityPage(current => ({ ...current, loading: true }));
    try {
      const before = caseId ? null : activityPage.nextBefore;
      const { body, response } = await fetchHrJson(activityPageUrl(before, caseId));
      if (!response.ok) return;
      setData(current => (current ? { ...current, activity: mergeActivity(current.activity || [], body.activity || []) } : current));
      if (!caseId) {
        setActivityPage({ hasMore: Boolean(body.activityMeta?.hasMore), nextBefore: body.activityMeta?.nextBefore ?? null, loading: false });
      } else {
        setActivityPage(current => ({ ...current, loading: false }));
      }
    } catch { setActivityPage(current => ({ ...current, loading: false })); }
  }, [activityPage.nextBefore]);
  // 進操作紀錄頁先補一頁（主 payload 的 50 筆之外），案件抽屜補該案件的活動。
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps -- 進頁按需載入歷史分頁
  useEffect(() => { if (active === 'activity' && data) void loadMoreActivity(); }, [active]);
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps -- 開抽屜按需載入該案件活動
  useEffect(() => { if (selectedCase?.id) void loadMoreActivity(selectedCase.id); }, [selectedCase?.id]);

  const memberNavigationBlocked = useRef(false);
  useEffect(() => { memberNavigationBlocked.current = saving || Boolean(modal) || Boolean(selectedCase) || Boolean(resumeWorker) || Boolean(consentWorker); });
  async function openMemberRequest(id) {
    if (memberNavigationBlocked.current) return;
    try {
      const { notModified, body: freshBody, response } = await fetchHrJson('/api/hr');
      const fresh = notModified ? data : freshBody;
      if (!notModified && (!response.ok || fresh.role !== 'admin')) throw new Error(fresh.error || '目前無法讀取會員申請。');
      if (!fresh || fresh.role !== 'admin') throw new Error('目前無法讀取會員申請。');
      if (memberNavigationBlocked.current) return;
      setData(fresh);
      // 審核留在佇列（第三輪第 5 項）：modal 直接開在佇列上，儲存後審下一位不用點回來，
      // 不再跳到未篩選的名冊。
      setActive('pending');
      const member = id == null ? null : fresh.members.find(row => Number(row.id) === Number(id));
      if (member?.active && !member.role && member.requested_role) openModal('member-role', member);
      else if (id != null) setMessage({ type: 'success', text: '此申請已處理或狀態已變更，請查看最新會員資料。' });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
  }

  const handledMemberLink = useRef(false);
  useEffect(() => {
    if (handledMemberLink.current || data?.role !== 'admin' || loading) return;
    const id = new URL(window.location.href).searchParams.get('memberRequest');
    if (!id || !/^[1-9]\d*$/.test(id)) return;
    handledMemberLink.current = true;
    // The freshly loaded, authorized dataset is authoritative; URL IDs never grant access.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
    setActive('pending');
    const member = data.members.find(row => String(row.id) === id);
    if (member?.active && !member.role && member.requested_role) openModal('member-role', member);
    else setMessage({ type: 'success', text: '此申請已處理或狀態已變更，請查看最新會員資料。' });
  }, [data, loading]);

  async function submit(payload) {
    setSaving(true);
    try {
      const method = editingRecord && modal !== 'submission' ? 'PATCH' : 'POST';
      const bodyPayload = method === 'PATCH' ? { ...payload, id: editingRecord.id } : payload;
      const isFormData = bodyPayload instanceof FormData;
      const response = await fetch(isFormData ? '/api/hr/documents' : '/api/hr', { method, headers: isFormData ? undefined : { 'Content-Type': 'application/json' }, body: isFormData ? bodyPayload : JSON.stringify(bodyPayload) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '儲存失敗');
      setModal('');
      setEditingRecord(null);
      await load();
      setMessage({ type: 'success', text: '資料已儲存' });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  }

  async function update(payload) {
    setSaving(true);
    try {
      const response = await fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '更新失敗');
      await load();
      setMessage({ type: 'success', text: '變更已儲存' });
      return true;
    } catch (error) { setMessage({ type: 'error', text: error.message }); return false; }
    finally { setSaving(false); }
  }

  // 系統管理員下載工作者履歷 PDF（照片與權限由 /api/hr/workers/[id]/resume-photo 檢查）。
  async function downloadResume(worker) {
    setResumeDownloadingId(worker.id);
    try { await downloadWorkerResumePdf(worker, lang); }
    catch (error) { setMessage({ type: 'error', text: error.message || '履歷 PDF 產生失敗。' }); }
    finally { setResumeDownloadingId(null); }
  }
  async function deleteRecord(type, record) {
    const labels = { employer: '雇主', worker: '工作者', case: '案件', agency: '仲介機構' };
    const name = type === 'case' ? record.case_number : record.name;
    const warning = type === 'agency' ? '機構資料、認證紀錄與機構聊天室會一併刪除（仍有成員、工作者、雇主或需求單的機構無法刪除）。' : type === 'case' ? '案件的待辦、體檢訓練與申請程序紀錄會一併刪除（工作者的文件與雇主資料會保留）。' : type === 'worker' ? '工作者的文件、履歷資料與綁定的會員帳號會一併刪除。' : '雇主資料與綁定的會員帳號會一併刪除。';
    if (!(await hrConfirm(translateHrText(`確定刪除${labels[type]}「${name}」？${warning}此操作無法復原。`, lang), { lang, confirmLabel: translateHrText(`刪除${labels[type]}`, lang) }))) return false;
    setSaving(true);
    try {
      const response = await fetch(`/api/hr?type=${type}&id=${encodeURIComponent(record.id)}`, { method: 'DELETE' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '刪除失敗');
      await load();
      setMessage({ type: 'success', text: `已刪除${labels[type]}「${name}」` });
      return true;
    } catch (error) { setMessage({ type: 'error', text: error.message }); return false; }
    finally { setSaving(false); }
  }

  // 撤銷錄用：把由需求單面試錄用建立的案件退回媒合階段（人選回到「指定中」、需求單重新開放）。僅系統管理者。
  async function revertHire(record) {
    const t = copyFor(HIRE_REVERT_TEXT, lang);
    const worker = record.worker_name || '';
    if (!(await hrConfirm(t.confirm(record.case_number, worker), { lang, confirmLabel: t.confirmLabel }))) return false;
    setSaving(true);
    try {
      const response = await fetch('/api/hr/hire-revert', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caseId: record.id }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(t.errors[body.code] || body.error || t.failed);
      await load();
      setMessage({ type: 'success', text: t.success(body.caseNumber || record.case_number, body.workerName || worker, body.orderId) });
      return true;
    } catch (error) { setMessage({ type: 'error', text: error.message }); return false; }
    finally { setSaving(false); }
  }

  // 已核准的會員先移到「已刪除帳號」（可還原）；尚未審核通過的申請人沒有資料可保留，直接刪除。
  async function deleteMember(member) {
    const pending = !member.role;
    const name = member.display_name;
    if (!(await hrConfirm(memberTrashText(pending ? 'confirmDeletePending' : 'confirmTrash', lang, { name }), { lang, confirmLabel: translateHrText(pending ? '刪除申請' : '刪除帳號', lang) }))) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/hr?type=member&id=${encodeURIComponent(member.id)}`, { method: 'DELETE' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || memberTrashText('failDelete', lang));
      await load();
      setMessage({ type: 'success', text: memberTrashText(pending ? 'deletedPending' : 'trashed', lang) });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  }

  async function restoreMember(member) {
    setSaving(true);
    try {
      const response = await fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'member-restore', id: member.id }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || memberTrashText('failRestore', lang));
      await load();
      setMessage({ type: 'success', text: memberTrashText('restored', lang) });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  }

  // 永久刪除：只能從「已刪除帳號」進行，並且要輸入會員名稱確認後才會執行。
  async function purgeMember(member) {
    const name = member.display_name;
    const warning = member.role === 'worker' ? memberTrashText('purgeWarnWorker', lang) : member.role === 'employer' ? memberTrashText('purgeWarnEmployer', lang) : '';
    const typed = window.prompt(memberTrashText('purgePrompt', lang, { name, warning }));
    if (typed === null) return;
    if (typed.trim() !== String(name).trim()) { setMessage({ type: 'error', text: memberTrashText('purgeMismatch', lang) }); return; }
    setSaving(true);
    try {
      const response = await fetch(`/api/hr?type=member&id=${encodeURIComponent(member.id)}&purge=1`, { method: 'DELETE' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || memberTrashText('failDelete', lang));
      await load();
      setMessage({ type: 'success', text: memberTrashText('purged', lang) });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  }

  const filteredCases = useMemo(() => (data?.cases || []).filter(item => [item.case_number,item.worker_name,item.employer_name,item.assigned_member_name,item.job_type].some(value => String(value || '').toLowerCase().includes(search.toLowerCase()))), [data,search]);
  const filteredEmployers = useMemo(() => (data?.employers || []).filter(item => [item.name,item.contact_name,item.phone,item.email].some(value => String(value || '').toLowerCase().includes(search.toLowerCase()))), [data,search]);
  const filteredWorkers = useMemo(() => (data?.workers || []).filter(item => [item.name,item.nationality,item.phone,item.email,item.job_preference].some(value => String(value || '').toLowerCase().includes(search.toLowerCase()))), [data,search]);
  const filteredTasks = useMemo(() => (data?.tasks || []).filter(item => [item.title,item.case_number,item.worker_name,item.notes].some(value => String(value || '').toLowerCase().includes(search.toLowerCase()))), [data,search]);
  const filteredMembers = useMemo(() => !(active === 'roster' && rosterView === 'members') ? [] : (data?.members || []).filter(item => matchesSearch([item.display_name, item.email || 'LINE 登入', MEMBER_ROLE_NAMES[item.requested_role], memberTypeLabel(item), memberUnitLabel(item), memberStatusLabel(item), ...memberSearchValues(item)], search)), [data,search,active,rosterView]);
  const filteredWorkflow = useMemo(() => !(active === 'cases' && caseView === 'workflow') ? [] : (data?.cases || []).filter(item => matchesSearch([item.case_number, item.worker_name, item.employer_name, stageLabel(item.stage), statusLabel(item.medical_status || 'not_scheduled', MEDICAL_STATUSES), statusLabel(item.training_status || 'not_scheduled', TRAINING_STATUSES)], search)), [data,search,active,caseView]);
  const activeLabel = NAV.find(item => item.id === active)?.label || '待處理';
  // 頁首右側的主要按鈕；案件管理只有「案件清單」檢視顯示（媒合需求單在清單工具列自己有新增按鈕，
  // 案件進度／工作待辦沿用原獨立分頁時無頁首按鈕），名冊依目前子分頁顯示對應新增按鈕。
  const headingKey = active === 'cases' && caseView === 'cases' ? 'cases' : active === 'roster' ? rosterView : null;
  const headingAction = headingKey && !(headingKey === 'members' && data?.role === 'agency' && data?.isAgencyAdmin)
    ? { label: ({cases:'新增案件',employers:'新增雇主',workers:'新增工作者',agencies:'新增仲介',members:'新增會員帳號'})[headingKey], run: () => openModal(({cases:'case',employers:'employer',workers:'worker',agencies:'agency',members:'member'})[headingKey]) }
    : null;
  // 目前角色可見的 NAV（手機底部列前 5 項＋更多與桌機側欄共用同一份，前 5 項即新導航順序）。
  // 仲介管理者原本看不到三個工作區與「操作紀錄」：工作區入口同樣隱藏（adminOnly），
  // 名冊內的仲介機構子分頁也隱藏（見 RosterViewTabs）。
  // 待處理總數徽章＝佇列去重後的列數（與佇列小字、標籤篩選計數同一單位）。
  const pendingTotal = data ? collectAdminQueueRows(data, { chatRooms, includeMemberRequests: data.role === 'admin' }).length : 0;
  const visibleNav = NAV.filter(item => !(data?.role === 'agency' && data.isAgencyAdmin && item.id === 'activity') && !(item.adminOnly && data?.role !== 'admin'));
  // 頁首鈴鐺裡的提醒點選後要前往的頁面。
  const reminderProps = {
    onOpenChat: roomId => { setActive('chat'); window.setTimeout(() => window.dispatchEvent(new CustomEvent('hr:open-chat-room', { detail: { roomId } })), 250); },
    onOpenProgress: workerId => { const item = data.cases.find(row => Number(row.worker_id) === Number(workerId)); if (item) { setActive('cases'); setSelectedCase(item); } },
    onOpenProfile: item => {
      if (item.type === 'worker') { const worker = data.workers.find(row => Number(row.id) === item.entityId); if (worker) { setActive('workers'); setResumeWorker(worker); } }
      else if (item.type === 'employer') { const employer = data.employers.find(row => Number(row.id) === item.entityId); if (employer) { setActive('employers'); openModal('employer', employer); } }
      else if (item.type === 'agency') { const agency = data.agencies.find(row => Number(row.id) === item.entityId); if (agency) { setActive('agencies'); openModal('agency', agency); } }
    },
  };

  // 聊天案件面板跳轉（第三輪第 14 項）：管理員開案件抽屜（進度捲到申請程序區）
  // 或文件審核（定位該工作者待審）。入口由聊天 API 依角色給，案件不在已載入
  // 資料裡就不動作，不另外放寬權限。
  useEffect(() => {
    const openCaseTarget = event => {
      const { action, caseId, workerId, workerName } = event.detail || {};
      if (action === 'documentReview') { openPendingDocuments(workerName || '', workerId ?? null); return; }
      if (action !== 'caseDrawer' && action !== 'workerProgress') return;
      const item = (data?.cases || []).find(row => Number(row.id) === Number(caseId))
        || (data?.cases || []).find(row => workerId != null && Number(row.worker_id) === Number(workerId));
      if (!item) return;
      setActive('cases'); setCaseView('cases'); setSelectedCase(item);
      if (action === 'workerProgress') window.setTimeout(() => document.getElementById('drawer-process')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
    };
    window.addEventListener('hr:open-case-target', openCaseTarget);
    // 訓練中心工作區（管理員代入）點學員「聊天」：工作區本身沒有聊天分頁，通知這裡切到聊天頁再開房。
    const openAdminChatRoom = event => {
      const roomId = Number(event.detail?.roomId);
      if (!Number.isSafeInteger(roomId) || roomId < 1) return;
      setActive('chat');
      window.setTimeout(() => window.dispatchEvent(new CustomEvent('hr:open-chat-room', { detail: { roomId } })), 250);
    };
    window.addEventListener('hr:admin-open-chat-room', openAdminChatRoom);
    return () => { window.removeEventListener('hr:open-case-target', openCaseTarget); window.removeEventListener('hr:admin-open-chat-room', openAdminChatRoom); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- openPendingDocuments 只用 setState，依 data 重註冊即可
  }, [data]);

  return <div className={styles.app} data-hr-translatable-root>
    <aside className={`${styles.sidebar} ${mobileNav ? styles.sidebarOpen : ''}`}>
      <div className={styles.brand}><span className={styles.brandMark}>K</span><span>克雷迅<strong>人力管理</strong></span><HrLanguageTools inline /></div>
      <div className={styles.workspaceLabel}>工作區</div>
      <nav className={`${styles.nav}${visibleNav.length <= 6 ? ' nav-show-all' : ''}`}>{visibleNav.map(({id,label,icon:Icon}) => <button key={id} data-tour={`nav-${id}`} className={active===id?styles.navActive:''} onClick={()=>{setActive(id==='workspaces'?workspaceView:id);if(id==='cases')setCaseView('cases');setQuickFilter('');setMobileNav(false);}}><Icon size={18}/><span>{label}</span>{id==='pending'&&pendingTotal>0&&<b className={styles.navBadge} aria-label={`待處理 ${pendingTotal} 列`}>{pendingTotal>99?'99+':pendingTotal}</b>}{id==='chat'&&<HrChatUnreadBadge/>}{active===id&&<ChevronRight size={15} className={styles.navArrow}/>}</button>)}<HrMobileNavMore total={visibleNav.length} activeIndex={visibleNav.findIndex(item=>item.id===active)}/></nav>
      <div className={styles.sidebarBottom}><div className={styles.signedIn}><span className={styles.avatar}>{(actor.name||'管').slice(0,1)}</span><span><strong>{actor.name}</strong><small>{actor.email}</small></span></div><button className={styles.signout} onClick={()=>signOut({callbackUrl:'/'})}><LogOut size={17}/>登出</button></div>
    </aside>
    {mobileNav&&<button aria-label="關閉導覽" className={styles.scrim} onClick={()=>setMobileNav(false)}/>}
    <main className={styles.main}>
      <header className={styles.topbar}><button className={styles.menuButton} aria-label="開啟導覽" onClick={()=>setMobileNav(true)}><Menu size={20}/></button><div><span className={styles.breadcrumb}>克雷迅人力管理</span><span className={styles.breadcrumbSlash}>/</span><strong key={active}>{activeLabel}</strong></div><div className={styles.topActions}>{data&&<HrReminders data={data} variant="bell" {...reminderProps}/>}<button className={styles.topAvatar} title={actor.email}>{(actor.name||'管').slice(0,1)}</button></div></header>
      <div className={styles.content}>
        {message&&<div className={`${styles.message} ${message.type==='error'?styles.messageError:styles.messageSuccess}`} role={message.type==='error'?'alert':'status'}><span>{message.type==='error'?<CircleAlert size={17}/>:<Check size={17}/>}</span>{message.text}<button aria-label="關閉訊息" onClick={()=>setMessage(null)}><X size={16}/></button></div>}
        <div className={`${styles.pageHeading}${active==='workspaces'?' '+styles.pageHeadingCompact:''}`} key={active}><div><p className={styles.kicker}>克雷迅人力仲介管理系統</p><h1>{activeLabel}</h1><p className={styles.subtitle}>{active==='pending'?'只看需要人處理的例外，一列一個對象、點了直接處理；文件審核在上方切換。':active==='cases'?'管理案件、案件進度、工作待辦與媒合需求單。':active==='roster'?'管理雇主、工作者、仲介機構與會員帳號。':active==='workspaces'?'台灣仲介、菲律賓仲介與訓練中心工作區，進來再選。':`管理${activeLabel}。`}</p></div>{headingAction&&<button className={styles.primaryButton} onClick={headingAction.run}><Plus size={17}/>{headingAction.label}</button>}</div>
        {loading&&!data?<div className={styles.loading}>正在讀取管理資料…</div>:!data?<div className={styles.errorState}><h2>目前無法連接資料庫</h2><p>{message?.text||'請確認 Docker PostgreSQL 與網站服務正在執行。'}</p><button className={styles.primaryButton} onClick={()=>void load()}>重新連線</button></div>:<>
          <div className={styles.workspaceCanvas}>
          {active==='pending'&&<>
            <SubViewTabs tabs={PENDING_VIEW_TABS} view={pendingView} setView={switchPendingView} label="待處理檢視" counts={{documents:data.requirements.filter(row=>row.status==='submitted').length}}/>
            {pendingView==='queue'?<><PendingQueue data={data} chatRooms={chatRooms} lang={lang} openMember={openMemberRequest} openDocuments={openPendingDocuments} selectCase={setSelectedCase} open={openQueueSection} openChat={reminderProps.onOpenChat}/><QueueFooter data={data} open={openQueueSection} openOrders={goOrders} selectCase={setSelectedCase} addCase={()=>openModal('case')}/></>:<DocumentList rows={quickFilter==='pendingDocuments'?data.requirements.filter(row=>row.status==='submitted'):data.requirements} submissions={data.submissions} cases={data.cases} review={update} refresh={load} addSubmission={row=>openModal('submission',row)} addRequirement={()=>openModal('requirement')} search={search} setSearch={setSearch} focusWorkerId={docFocus?.workerId ?? null} focusKey={docFocus?.key || 0}/>}
          </>}
          {active==='cases'&&<>
            <CaseViewTabs view={caseView} setView={switchCaseView} counts={{cases:(data.cases||[]).length,tasks:(data.tasks||[]).filter(row=>row.status!=='done').length,orders:(data.jobOrders||[]).filter(order=>isActiveMatchingOrder(order,data.orderAgencies,data.orderRoutes,data.orderCandidates)).length}}/>
            {caseView==='workflow'?<WorkflowList rows={filteredWorkflow} requirements={data.requirements} steps={data.applicationSteps||[]} enrollments={data.trainingEnrollments||[]} certifications={data.certifications||[]} update={update} saving={saving} search={search} setSearch={setSearch}/>:caseView==='tasks'?<TaskList rows={quickFilter==='pendingTasks'?filteredTasks.filter(row=>row.status!=='done'):quickFilter==='overdueTasks'?filteredTasks.filter(row=>row.status!=='done'&&(row.status==='blocked'||(row.due_date&&String(row.due_date).slice(0,10)<=new Date().toLocaleDateString('en-CA')))):filteredTasks} cases={data.cases} search={search} setSearch={setSearch} update={update} saving={saving} add={()=>openModal('task')}/>:caseView==='caseFees'?<HrCaseFeesAdmin admin={data.role==='admin'}/>:caseView==='postArrival'?<HrPostArrival/>:caseView==='orders'?<JobOrderList onChanged={load} orders={data.jobOrders||[]} assignments={data.orderAgencies||[]} routes={data.orderRoutes||[]} candidates={data.orderCandidates||[]} admin={data.role==='admin'} agencies={data.agencies||[]} agencyContacts={data.agencyContacts||[]} submit={submit} update={update} onCreate={()=>setOrderModal({record:null})} onEdit={order=>{const dispatch=(data.orderAgencies||[]).find(row=>Number(row.job_order_id)===Number(order.id)&&Number(row.taiwan_agency_id)===Number(order.employer_agency_id))||(data.orderAgencies||[]).find(row=>Number(row.job_order_id)===Number(order.id));setOrderModal({record:{...order,broker_member_id:dispatch?.broker_member_id||''}})}} onDelete={deleteOrder}/>:<CaseList rows={filteredCases} requirements={data.requirements} initialStatus={['openCases','unassignedCases','missingCases'].includes(quickFilter)?'open':'all'} initialAssignee={quickFilter==='unassignedCases'?'':null} initialMissingOnly={quickFilter==='missingCases'} search={search} setSearch={setSearch} selectCase={setSelectedCase} add={()=>openModal('case')} clearQuickFilter={()=>setQuickFilter('')} tasks={data.tasks} agencies={data.agencies}/>}
          </>}
          {active==='chat'&&<HrChat/>}
          {active==='roster'&&<RosterViewTabs view={rosterView} setView={switchRosterView} hideAgencies={data.role==='agency'&&data.isAgencyAdmin} counts={{employers:(data.employers||[]).length,workers:(data.workers||[]).length,agencies:(data.agencies||[]).length,members:(data.members||[]).length}}/>}
          {active==='roster'&&rosterView==='employers'&&<ContactList kind="雇主" rows={filteredEmployers} search={search} setSearch={setSearch} update={update} add={()=>openModal('employer')} edit={record=>openModal('employer',record)} remove={data.role==='admin'?record=>deleteRecord('employer',record):undefined} documents={data.role==='admin'?record=>setDocsEmployer(record):undefined}/>}
          {active==='roster'&&rosterView==='workers'&&<WorkerList rows={filteredWorkers} search={search} setSearch={setSearch} update={update} add={()=>openModal('worker')} edit={record=>openModal('worker',record)} resume={setResumeWorker} download={data.role==='admin'?downloadResume:undefined} downloadingId={resumeDownloadingId} showLog={data.role==='admin'?setLogWorker:undefined} consent={data.role==='admin'?setConsentWorker:undefined} interview={data.role==='admin'?setInterviewWorker:undefined} remove={data.role==='admin'?record=>deleteRecord('worker',record):undefined}/>}
          {active==='roster'&&rosterView==='agencies'&&<HrAgencyDirectory data={data} update={update} edit={record=>openModal('agency',record)} remove={data.role==='admin'?record=>deleteRecord('agency',record):undefined} navigate={id=>id==='job-orders'?goOrders():setActive(id)}/>}
          {active==='workspaces'&&data.role==='admin'&&<>
            <SubViewTabs tabs={WORKSPACE_VIEW_TABS} view={workspaceView} setView={switchWorkspaceView} label="工作區檢視"/>
            {workspaceView==='taiwanAgencyWorkspace'?<HrAdminAgencyWorkspace data={data} type="taiwan"/>:workspaceView==='philippinesAgencyWorkspace'?<HrAdminAgencyWorkspace data={data} type="philippines"/>:<HrTrainingCenterWorkspace/>}
          </>}
          {active==='roster'&&rosterView==='members'&&data.role==='agency'&&data.agencyType==='taiwan'&&<HrEmployerRequestReview requests={data.employerRequests||[]} update={update} saving={saving}/>}
          {active==='roster'&&rosterView==='members'&&<MemberList rows={filteredMembers} initialTypeFilter={quickFilter==='pendingMembers'?'pending':null} search={search} setSearch={setSearch} update={update} review={record=>openModal('member-role',record)} edit={record=>openModal(record.modalType||'member-profile',record)} manageAdmin={data.role==='admin'} isRootAdmin={data.isRootAdmin} deleteMember={deleteMember} trashed={data.trashedMembers||[]} restoreMember={restoreMember} purgeMember={purgeMember} saving={saving}/>}
          {active==='activity'&&<><HrAdminActivityLog isAdmin={data.role==='admin'} caseRows={data.activity}/>{activityPage.hasMore&&<button type="button" className={styles.smallButton} disabled={activityPage.loading} onClick={() => void loadMoreActivity()}>{activityPage.loading ? '載入中…' : '載入更舊的案件活動'}</button>}</>}
          </div>
          <footer className={styles.footer}>克雷迅人力管理 · <a href="/privacy" translate="no">{pickLang(lang,'隱私權政策','Privacy Policy','Patakaran sa Privacy')}</a></footer>
        </>}
      </div>
    </main>
    {modal&&data&&<EntryModal type={modal} data={data} record={editingRecord} defaultCaseId={selectedCase?.id} isRootAdmin={data.isRootAdmin} close={()=>{setModal('');setEditingRecord(null)}} submit={submit} saving={saving}/>}
    {orderModal&&data&&<HrAdminJobOrderModal record={orderModal.record} employers={(data.employers||[]).filter(item=>item.status==='active'&&item.agency_id)} agencyContacts={data.agencyContacts||[]} close={()=>setOrderModal(null)} onSubmit={saveOrder}/>}
    {resumeWorker&&<WorkerResumeModal worker={resumeWorker} update={update} close={()=>setResumeWorker(null)}/>}
      {logWorker&&<WorkerLogModal worker={logWorker} close={()=>setLogWorker(null)}/>}
    {consentWorker&&<HrStudentConsentViewer workerId={consentWorker.id} workerName={consentWorker.name} onClose={()=>setConsentWorker(null)}/>}
    {interviewWorker&&data?.role==='admin'&&<WorkerInterviewModal worker={interviewWorker} close={()=>setInterviewWorker(null)} onSent={text=>setMessage({type:'success',text})}/>}
    {docsEmployer&&data&&<div className={styles.modalBackdrop} onMouseDown={event=>{if(event.target===event.currentTarget)setDocsEmployer(null)}}><section className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="employer-docs-title"><header className={styles.modalHeader}><div><span className={styles.kicker}>雇主文件</span><h2 id="employer-docs-title">{docsEmployer.name}</h2></div><button type="button" className={styles.iconButton} onClick={()=>setDocsEmployer(null)} aria-label="關閉">×</button></header><HrEmployerDocuments employers={[docsEmployer]} embedded/></section></div>}
    {selectedCase&&data&&<CaseDrawer item={selectedCase} data={data} close={()=>setSelectedCase(null)} update={update} addTask={()=>setModal('task')} addSubmission={row=>openModal('submission',row)} openChat={roomId=>{setSelectedCase(null);reminderProps.onOpenChat(roomId);}} saving={saving} remove={data.role==='admin'?async record=>{if(await deleteRecord('case',record))setSelectedCase(null);}:undefined} revertHire={data.role==='admin'?async record=>{if(await revertHire(record))setSelectedCase(null);}:undefined}/>}
  </div>;
}

// 佇列頁尾（第二輪第 8 項，舊總覽退役）：總覽的統計卡與鏡像佇列刪除，
// 只留行事曆與最近更新案件，併在例外佇列下方。
function QueueFooter({data,open,openOrders,selectCase,addCase}) {
  const recent=(data.cases||[]).slice(0,7);
  return <div className={styles.pendingQueue}>
    <HrAdminCalendar data={data} onOpenCase={selectCase} onOpenOrders={openOrders}/>
    <section className={styles.panel}><div className={styles.panelHeader}><div><h2>最近更新案件</h2><p>依最後更新時間排序</p></div><button className={styles.linkButton} onClick={()=>open('cases')}>查看全部 <ChevronRight size={15}/></button></div>{recent.length?<div className={styles.tableWrap}><table><thead><tr><th>案件編號</th><th>工作者</th><th>雇主</th><th>案件階段</th><th>狀態</th><th>操作</th></tr></thead><tbody>{recent.map(row=><tr key={row.id}><td className={styles.caseNumber}>{row.case_number}</td><td>{row.worker_name}</td><td>{row.employer_name}</td><td>{stageLabel(row.stage)}</td><td><Status value={row.status} options={CASE_STATUSES}/></td><td><button type="button" className={styles.smallButton} onClick={()=>selectCase(row)}>查看案件</button></td></tr>)}</tbody></table></div>:<Empty title="尚未建立案件" text="新增第一筆案件後，案件進度會顯示在這裡。" action="新增案件" onClick={addCase}/>}</section>
  </div>;
}

function SearchBar({value,onChange,placeholder}) {return <label className={styles.searchBox}><Search size={17}/><input value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder}/>{value&&<button type="button" onClick={()=>onChange('')} aria-label="清除搜尋"><X size={15}/></button>}</label>}
function CaseViewTabs({view,setView,counts}) {
  return <div className={styles.viewTabs} role="tablist" aria-label="案件管理檢視">
    {CASE_VIEW_TABS.map(({id,label})=><button key={id} type="button" role="tab" aria-selected={view===id} className={view===id?styles.viewTabActive:styles.viewTab} onClick={()=>setView(id)}><span>{label}</span>{counts[id]!==undefined&&<b>{counts[id]}</b>}</button>)}
  </div>;
}
function RosterViewTabs({view,setView,counts,hideAgencies}) {
  return <div className={styles.viewTabs} role="tablist" aria-label="名冊檢視">
    {ROSTER_TABS.filter(tab=>!(hideAgencies&&tab.id==='agencies')).map(({id,label})=><button key={id} type="button" role="tab" aria-selected={view===id} className={view===id?styles.viewTabActive:styles.viewTab} onClick={()=>setView(id)}><span>{label}</span>{counts[id]!==undefined&&<b>{counts[id]}</b>}</button>)}
  </div>;
}
function SubViewTabs({tabs,view,setView,counts={},label}) {
  return <div className={styles.viewTabs} role="tablist" aria-label={label}>
    {tabs.map(({id,label:tabLabel})=><button key={id} type="button" role="tab" aria-selected={view===id} className={view===id?styles.viewTabActive:styles.viewTab} onClick={()=>setView(id)}><span>{tabLabel}</span>{counts[id]!==undefined&&<b>{counts[id]}</b>}</button>)}
  </div>;
}
// 待處理例外佇列（第二輪第 3／7 項）：一列一個對象，同一案件的多個問題併列
// 標籤、組別改標籤篩選；每列保留直接處理的動作（審核申請／審核文件／處理案件／
// 開啟聊天，同列同落點只留一顆）。統計小字每個數字都標單位：佇列算「列」
// （與導航徽章、標籤計數一致），文件算「份」、待辦與案件算「件」。
// 聊天未讀由上層共用同一份 chatRooms（與聊天徽章同一支 API）。
const QUEUE_FILTERS = [['memberRequests','待審核會員申請'],['pendingDocuments','待審文件'],['overdue','逾期與受阻'],['unassigned','未指派案件'],['missing','缺件待補'],['chat','聊天未讀']];
const QUEUE_VIEW_ALL={memberRequests:{target:'members',filter:'pendingMembers'},pendingDocuments:{target:'documents',filter:'submitted'},overdue:{target:'tasks',filter:'overdueTasks'},unassigned:{target:'cases',filter:'unassignedCases'},missing:{target:'cases',filter:'missingCases'},chat:{target:'chat',filter:''}};
function PendingQueue({data,chatRooms,lang,openMember,openDocuments,selectCase,open,openChat}) {
  const [filter,setFilter]=useState('all');
  const [expanded,setExpanded]=useState(false);
  // 會員申請審核只有系統管理者能處理（openMemberRequest 會擋），仲介管理者不列。
  const rows=collectAdminQueueRows(data,{chatRooms,includeMemberRequests:data.role==='admin'});
  const issueTotal=rows.reduce((sum,row)=>sum+row.issues.length,0);
  const counts=data.counts||{};
  const filters=QUEUE_FILTERS.map(([key,label])=>({key,label,count:rows.filter(row=>row.groups.includes(key)).length})).filter(item=>item.count>0);
  const visible=filter==='all'?rows:rows.filter(row=>row.groups.includes(filter));
  const shown=expanded?visible:visible.slice(0,20);
  const openCaseById=caseId=>{const item=(data.cases||[]).find(row=>Number(row.id)===Number(caseId));if(item)selectCase(item);else open('cases');};
  const openCaseByWorker=workerId=>{const item=(data.cases||[]).find(row=>Number(row.worker_id)===Number(workerId));if(item)selectCase(item);else open('cases');};
  const issueView=issue=>{
    if(issue.kind==='member')return{tag:'待審核',detail:`申請${MEMBER_ROLE_NAMES[issue.requestedRole]||'會員'}${issue.agencyName?` · ${issue.agencyName}`:''}`,actionKey:'member',action:'審核申請',run:()=>openMember(issue.memberId)};
    if(issue.kind==='documents')return{tag:`待審文件 ${issue.count} 份`,detail:issue.docNames.join('、'),actionKey:'documents',action:'審核文件',run:()=>openDocuments(issue.workerName,issue.workerId)};
    if(issue.kind==='task')return{tag:issue.blocked?(issue.daysLate?`受阻 · 逾期 ${issue.daysLate} 天`:'受阻'):issue.daysLate?`逾期 ${issue.daysLate} 天`:'今天到期',detail:issue.title,actionKey:'case',action:'處理案件',run:()=>openCaseById(issue.caseId)};
    if(issue.kind==='expiry')return{tag:`到期逾期 ${issue.daysLate} 天`,detail:issue.dueOn,actionKey:'case',action:'處理案件',run:()=>openCaseByWorker(issue.workerId)};
    if(issue.kind==='chat')return{tag:`聊天未讀 ${issue.unreadCount} 則`,detail:issue.lastMessage||'有新訊息',actionKey:'chat',action:'開啟聊天',run:()=>openChat(issue.roomId)};
    if(issue.group==='missing')return{tag:`缺件待補 ${issue.count} 份`,detail:issue.docNames.join('、'),actionKey:'case',action:'處理案件',run:()=>openCaseById(issue.caseId)};
    return{tag:'尚未指派',detail:issue.employerName,actionKey:'case',action:'處理案件',run:()=>openCaseById(issue.caseId)};
  };
  const stats=pickLang(lang,
    `${rows.length?`共 ${rows.length} 列需要處理（${issueTotal} 個問題）`:'目前沒有需要處理的例外'} · 進行中案件 ${counts.open_cases??0} 件 · 待審文件 ${counts.pending_documents??0} 份 · 未完成待辦 ${counts.pending_tasks??0} 件 · 雇主 ${counts.employers??0} 家 · 工作者 ${counts.workers??0} 人`,
    `${rows.length?`${rows.length} rows to handle (${issueTotal} issues)`:'No exceptions need handling right now'} · ${counts.open_cases??0} open cases · ${counts.pending_documents??0} documents awaiting review · ${counts.pending_tasks??0} open tasks · ${counts.employers??0} employers · ${counts.workers??0} workers`,
    `${rows.length?`${rows.length} hanay na aasikasuhin (${issueTotal} isyu)`:'Walang kailangang asikasuhin ngayon'} · ${counts.open_cases??0} bukas na kaso · ${counts.pending_documents??0} dokumentong naghihintay ng review · ${counts.pending_tasks??0} bukas na gawain · ${counts.employers??0} employer · ${counts.workers??0} manggagawa`);
  return <div className={styles.pendingQueue}>
    <p className={styles.queueStats}>{stats}</p>
    {rows.length===0?<section className={styles.panel}><div className={styles.queueEmptyPanel}>
      <strong>{pickLang(lang,'目前沒有需要處理的例外','No exceptions need handling right now','Walang kailangang asikasuhin ngayon')}</strong>
      <p>{pickLang(lang,'新的會員申請、待審文件、逾期或聊天未讀會出現在這裡。先看進行中的案件，或往下看行事曆與最近更新。','New membership applications, documents to review, overdue items and unread chats will appear here. Check open cases, or scroll down for the calendar and recent updates.','Dito lalabas ang bagong aplikasyon, dokumentong ire-review, overdue at hindi pa nababasang chat. Tingnan ang bukas na kaso, o mag-scroll para sa kalendaryo at kamakailang update.')}</p>
      <div className={styles.queueEmptyActions}>
        <button type="button" className={styles.smallButton} onClick={()=>open('cases')}>{pickLang(lang,'查看進行中案件','View open cases','Tingnan ang bukas na kaso')}</button>
        <button type="button" className={styles.smallButton} onClick={()=>openDocuments('')}>{pickLang(lang,'文件審核','Document review','Review ng dokumento')}</button>
        <button type="button" className={styles.smallButton} onClick={()=>open('members')}>{pickLang(lang,'會員帳號','Member accounts','Mga account ng miyembro')}</button>
      </div>
    </div></section>:<section className={styles.panel}>
      <div className={styles.queueFilterRow} role="group" aria-label={pickLang(lang,'依問題類型篩選','Filter by issue type','I-filter ayon sa uri ng isyu')}>
        <button type="button" aria-pressed={filter==='all'} className={filter==='all'?styles.filterChipActive:styles.filterChip} onClick={()=>{setFilter('all');setExpanded(false);}}>{pickLang(lang,'全部','All','Lahat')}（{rows.length}）</button>
        {filters.map(item=><button key={item.key} type="button" aria-pressed={filter===item.key} className={filter===item.key?styles.filterChipActive:styles.filterChip} onClick={()=>{setFilter(item.key);setExpanded(false);}}>{item.label}（{item.key==='chat'?`${item.count} 間`:item.count}）</button>)}{filter!=='all'&&QUEUE_VIEW_ALL[filter]&&<button type="button" className={styles.linkButton} onClick={()=>{const view=QUEUE_VIEW_ALL[filter];if(view.target==='documents')openDocuments('');else open(view.target,view.filter);}}>{pickLang(lang,'查看全部（帶篩選）','View all (filtered)','Tingnan lahat (naka-filter)')}<ChevronRight size={15}/></button>}
      </div>
      <div className={styles.attentionList}>{shown.map(row=>{
        const views=row.issues.map(issueView);
        const actions=[...new Map(views.map(view=>[view.actionKey,view])).values()];
        const title=row.entity==='member'?row.name:row.entity==='chat'?row.title:row.entity==='worker'?row.workerName:`${row.caseNumber} · ${row.workerName}`;
        const detail=[...new Set(views.map(view=>view.detail).filter(Boolean))].join(' · ');
        return <article className={styles.queueItem} key={row.key}><span className={row.groups.some(group=>group==='unassigned'||group==='missing')&&!row.groups.includes('overdue')?styles.warnDot:styles.alertDot}/><div><strong>{title}</strong>{detail&&<small>{detail}</small>}<span className={styles.queueTags}>{views.map((view,index)=><span key={index} className={styles.queueTag}>{view.tag}</span>)}</span></div><span className={styles.queueActions}>{actions.map(view=><button key={view.actionKey} type="button" className={styles.smallButton} onClick={view.run}>{view.action}</button>)}</span></article>;
      })}</div>
      {visible.length>20&&<p className={styles.queueMore}>{expanded?pickLang(lang,`共 ${visible.length} 列。`,`${visible.length} rows in total.`,`${visible.length} hanay lahat.`):pickLang(lang,`還有 ${visible.length-20} 列。`,`${visible.length-20} more rows.`,`May ${visible.length-20} pang hanay.`)}<button type="button" className={styles.linkButton} aria-expanded={expanded} onClick={()=>setExpanded(current=>!current)}>{expanded?pickLang(lang,'收合','Show fewer','I-collapse'):pickLang(lang,'查看全部','View all','Tingnan lahat')}</button></p>}
    </section>}
  </div>;
}
function CaseList({rows,requirements=[],initialStatus,initialAssignee=null,initialMissingOnly=false,search,setSearch,selectCase,add,clearQuickFilter,tasks,agencies}) {
  const [stageFilter,setStageFilter]=useListMemoryState('admin-cases-stage','all');
  const [statusFilter,setStatusFilter]=useListMemoryState('admin-cases-status',initialStatus);
  const [assigneeFilter,setAssigneeFilter]=useListMemoryState('admin-cases-assignee','all');
  const [agencyFilter,setAgencyFilter]=useListMemoryState('admin-cases-agency','all');
  const [overdueOnly,setOverdueOnly]=useListMemoryState('admin-cases-overdue',false);
  const [missingOnly,setMissingOnly]=useListMemoryState('admin-cases-missing',initialMissingOnly);
  useEffect(()=>{if(initialStatus&&initialStatus!=='all')setStatusFilter(initialStatus);},[initialStatus,setStatusFilter]); // 只套佇列帶入的篩選，不蓋掉記憶
  // 佇列「查看全部」帶入的篩選（未指派／缺件）：initial 值變化時同步，之後使用者可自行改。
  useEffect(()=>{if(initialAssignee!==null)setAssigneeFilter(initialAssignee);},[initialAssignee,setAssigneeFilter]);
  useEffect(()=>{if(initialMissingOnly)setMissingOnly(true);},[initialMissingOnly,setMissingOnly]); // 同上
  const today=new Date().toLocaleDateString('en-CA');
  const overdueCaseIds=new Set(tasks.filter(task=>task.status!=='done'&&task.due_date&&String(task.due_date).slice(0,10)<today).map(task=>Number(task.case_id)));
  const assignees=[...new Map(rows.filter(row=>row.assigned_member_id).map(row=>[String(row.assigned_member_id),row.assigned_member_name])).entries()];
  const agenciesInCases=[...new Set(rows.flatMap(row=>[row.employer_agency_id,row.worker_agency_id]).filter(Boolean).map(Number))].map(id=>[id,agencies.find(agency=>Number(agency.id)===id)?.name||`仲介 #${id}`]);
  const missingCaseIds=new Set(rows.filter(row=>requirements.some(doc=>doc.required&&doc.applicable&&['missing','returned'].includes(doc.status)&&(Number(doc.case_id)===Number(row.id)||(doc.case_id==null&&Number(doc.worker_id)===Number(row.worker_id))))).map(row=>Number(row.id)));
  const visible=rows.filter(row=>(!missingOnly||missingCaseIds.has(Number(row.id)))&&(stageFilter==='all'||row.stage===stageFilter)&&(statusFilter==='all'||row.status===statusFilter)
    &&(assigneeFilter==='all'||String(row.assigned_member_id||'')===assigneeFilter)
    &&(agencyFilter==='all'||[row.employer_agency_id,row.worker_agency_id].some(id=>Number(id)===Number(agencyFilter)))
    &&(!overdueOnly||overdueCaseIds.has(Number(row.id))));
  const filtersActive=stageFilter!=='all'||statusFilter!=='all'||assigneeFilter!=='all'||agencyFilter!=='all'||overdueOnly||missingOnly||Boolean(search);
  function clearFilters(){setSearch('');setStageFilter('all');setStatusFilter('all');setAssigneeFilter('all');setAgencyFilter('all');setOverdueOnly(false);setMissingOnly(false);clearQuickFilter();}
  return <section className={styles.panel}><div className={`${styles.listToolbar} ${styles.filterToolbar}`}><SearchBar value={search} onChange={setSearch} placeholder="搜尋案件編號、人員或職類"/><label className={styles.filterField}>案件階段<select className={styles.inlineSelect} value={stageFilter} onChange={event=>setStageFilter(event.target.value)}><option value="all">全部階段</option>{STAGES.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label className={styles.filterField}>案件狀態<select className={styles.inlineSelect} value={statusFilter} onChange={event=>setStatusFilter(event.target.value)}><option value="all">全部狀態</option>{CASE_STATUSES.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label className={styles.filterField}>負責業務<select className={styles.inlineSelect} value={assigneeFilter} onChange={event=>setAssigneeFilter(event.target.value)}><option value="all">全部負責人</option><option value="">未指派</option>{assignees.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label><label className={styles.filterField}>仲介<select className={styles.inlineSelect} value={agencyFilter} onChange={event=>setAgencyFilter(event.target.value)}><option value="all">全部仲介</option>{agenciesInCases.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label><label className={styles.filterField}><input type="checkbox" checked={overdueOnly} onChange={event=>setOverdueOnly(event.target.checked)}/>有逾期待辦</label><label className={styles.filterField}><input type="checkbox" checked={missingOnly} onChange={event=>setMissingOnly(event.target.checked)}/>有缺件待補</label>{filtersActive&&<button type="button" className={styles.smallButton} onClick={clearFilters}>清除全部篩選</button>}<span className={styles.rowCount}>{visible.length} 筆案件</span></div>{visible.length?<><div className={`${styles.tableWrap} ${styles.caseTable}`}><table><thead><tr><th>案件編號</th><th>工作者</th><th>雇主</th><th>負責業務</th><th>階段</th><th>狀態</th><th>待辦</th><th>操作</th></tr></thead><tbody>{visible.map(row=><tr key={row.id}><td className={styles.caseNumber}>{row.case_number}</td><td>{row.worker_name}</td><td>{row.employer_name}</td><td>{row.assigned_member_name||'未指派'}</td><td>{stageLabel(row.stage)}</td><td><Status value={row.status} options={CASE_STATUSES}/></td><td>{row.open_task_count}/{row.task_count}</td><td><button type="button" className={styles.smallButton} onClick={()=>selectCase(row)}>查看案件</button></td></tr>)}</tbody></table></div><div className={styles.caseMobileList}>{visible.map(row=><article className={styles.caseMobileCard} key={`mobile-${row.id}`}><header><strong>{row.case_number}</strong><Status value={row.status} options={CASE_STATUSES}/></header><dl><div><dt>工作者</dt><dd>{row.worker_name}</dd></div><div><dt>雇主</dt><dd>{row.employer_name}</dd></div><div><dt>階段</dt><dd>{stageLabel(row.stage)}</dd></div><div><dt>負責業務</dt><dd>{row.assigned_member_name||'未指派'}</dd></div><div><dt>未完成待辦</dt><dd>{row.open_task_count}/{row.task_count}</dd></div></dl><button type="button" className={styles.smallButton} onClick={()=>selectCase(row)}>查看案件</button></article>)}</div></>:<Empty title={filtersActive?'找不到符合的案件':'尚無案件資料'} text={filtersActive?'請調整搜尋條件或清除篩選。':'建立雇主與工作者資料後，即可新增案件。'} action={filtersActive?'清除全部篩選':'新增案件'} onClick={filtersActive?clearFilters:add}/>}</section>
}
function JobOrderList({orders,assignments,routes,candidates,admin,agencies,agencyContacts,submit,update,onCreate,onEdit,onDelete,onChanged}) {
  const [search,setSearch]=useListMemoryState('admin-orders-search','');
  // 預設只列進行中（還在配對中）：已取消／已錄用額滿的需求單不出現，
  // 選「已錄用／已取消／全部」仍可查（管理者改狀態、刪除都在這裡）。
  const [statusFilter,setStatusFilter]=useListMemoryState('admin-orders-status','active');
  const orderStatusNames={open:['媒合中','open matching'],filled:['已額滿','filled'],cancelled:['已取消','cancelled']};
  const statusCounts={active:0,hired:0,cancelled:0,all:orders.length};
  for(const order of orders){if(isActiveMatchingOrder(order,assignments,routes,candidates))statusCounts.active+=1;else if(order.status==='cancelled')statusCounts.cancelled+=1;else statusCounts.hired+=1;}
  const inStatus=order=>statusFilter==='all'||(statusFilter==='active'?isActiveMatchingOrder(order,assignments,routes,candidates):statusFilter==='cancelled'?order.status==='cancelled':!isActiveMatchingOrder(order,assignments,routes,candidates)&&order.status!=='cancelled');
  const visibleOrders=orders.filter(inStatus).filter(order=>{const oa=assignments.filter(row=>Number(row.job_order_id)===Number(order.id));const routeRows=routes.filter(row=>oa.some(dispatch=>Number(dispatch.id)===Number(row.order_agency_id)));const people=candidates.filter(row=>Number(row.job_order_id)===Number(order.id));return matchesSearch([order.id,`#${order.id}`,order.employer_name,order.job_type,order.description,order.status,...(orderStatusNames[order.status]||[]),orderTitle(order,people),...oa.flatMap(row=>[row.taiwan_agency_name,row.broker_name]),...routeRows.map(row=>row.philippines_agency_name),...people.map(person=>person.worker_name)],search)});
  return <section className={styles.panel}><div className={styles.listToolbar}><SearchBar value={search} onChange={setSearch} placeholder="搜尋需求單編號、雇主、工作類型、仲介或人選"/><label className={styles.filterField}>需求狀態<select className={styles.inlineSelect} value={statusFilter} onChange={event=>setStatusFilter(event.target.value)}><option value="active">進行中（{statusCounts.active}）</option><option value="hired">已錄用（{statusCounts.hired}）</option><option value="cancelled">已取消（{statusCounts.cancelled}）</option><option value="all">全部（{statusCounts.all}）</option></select></label><span className={styles.rowCount}>{visibleOrders.length} 張需求單</span>{admin&&<span className={styles.cellNote}>管理者可直接指派台灣仲介與菲律賓仲介，並指定台灣業務</span>}{admin&&<button type="button" className={styles.primaryButton} onClick={onCreate}><Plus size={16}/>新增需求單</button>}</div>{orders.length&&!visibleOrders.length?<Empty title="找不到符合的需求單" text="已取消與已錄用的需求單預設不列；請調整關鍵字、清除搜尋，或切換需求狀態。" action="清除搜尋" onClick={()=>{setSearch('');setStatusFilter('all');}}/>:orders.length?<><div className={`${styles.tableWrap} ${styles.jobOrderWrap}`}><table className={styles.jobOrderTable}><thead><tr><th>需求單</th><th>雇主／工作類型</th><th>人數</th><th>台灣仲介機構／業務</th><th>菲律賓仲介</th><th>指定人選與面試</th><th>狀態</th>{admin&&<th>操作</th>}</tr></thead><tbody>{visibleOrders.map(order=>{const oa=assignments.filter(row=>Number(row.job_order_id)===Number(order.id));const routeRows=routes.filter(row=>oa.some(dispatch=>Number(dispatch.id)===Number(row.order_agency_id)));const people=candidates.filter(row=>Number(row.job_order_id)===Number(order.id));const manage=admin&&orderJourney(order,oa,routeRows,people).actionable;return <Fragment key={order.id}><tr className={manage?styles.jobOrderHasManage:undefined}><td>#{order.id}<small className={styles.cellNote}>{dateLabel(order.created_at)}</small></td><td><strong>{orderTitle(order,people)}</strong><small className={styles.cellNote}>{order.job_type}</small><small className={styles.cellNote}>{order.description||'未填工作條件'}</small></td><td>{order.headcount}</td><td>{oa.length?oa.map(row=><div key={row.id}>{row.taiwan_agency_name}<small className={styles.cellNote}>{row.broker_name?`業務：${row.broker_name}`:'未指定業務'}</small></div>):'尚未指派台灣仲介'}</td><td>{routeRows.length?routeRows.map(row=><div key={row.id}>{row.philippines_agency_name}</div>):'尚未指派菲律賓仲介'}</td><td>{people.length?people.map(person=><div key={person.id}>{person.worker_name} · {recommendationStatus(person)}{person.case_id?` · 案件 #${person.case_id}`:''}<HrCandidateDeposit candidate={person}/></div>):'尚無指定'}</td><td>{admin?<select className={styles.inlineSelect} value={order.status} onChange={event=>update({type:'job-order-admin-status',id:order.id,status:event.target.value})}><option value="open">媒合中</option><option value="filled">已額滿</option><option value="cancelled">已取消</option></select>:({open:'媒合中',filled:'已額滿',cancelled:'已取消'})[order.status]||order.status}</td>{admin&&<td><div className={styles.rowActions}><button type="button" className={styles.smallButton} onClick={()=>onEdit(order)}>編輯</button><button type="button" className={styles.smallButton} onClick={()=>onDelete(order)}>刪除</button></div></td>}</tr>{manage&&<tr className={styles.jobOrderManageRow}><td colSpan={8}><div className={styles.jobOrderManage}><OrderMatchingControls key={`${order.id}:${order.employer_agency_id||''}`} order={order} assignments={oa} routes={routeRows} agencies={agencies} agencyContacts={agencyContacts} submit={submit}/><HrOrderAssist order={order} assignments={oa} routes={routeRows} candidates={people} onChanged={onChanged}/></div></td></tr>}</Fragment>})}</tbody></table></div><div className={styles.jobOrderMobileList}>{visibleOrders.map(order=><JobOrderMobileCard key={order.id} order={order} assignments={assignments.filter(row=>Number(row.job_order_id)===Number(order.id))} routes={routes.filter(row=>Number(row.job_order_id)===Number(order.id))} candidates={candidates.filter(row=>Number(row.job_order_id)===Number(order.id))} admin={admin} agencies={agencies} agencyContacts={agencyContacts} submit={submit} update={update} onEdit={onEdit} onDelete={onDelete} onChanged={onChanged}/>)}</div></>:<Empty title="尚無媒合需求單" text="雇主建立需求並分派仲介後，需求單會顯示在這裡。" action={admin?'新增需求單':undefined} onClick={onCreate}/>}</section>}
function JobOrderMobileCard({order,assignments,routes,candidates,admin,agencies,agencyContacts,submit,update,onEdit,onDelete,onChanged}) {
  return <article className={styles.jobOrderCard}>
    <header className={styles.jobOrderCardHeader}><div><span>需求單 #{order.id} · {dateLabel(order.created_at)}</span><h3>{orderTitle(order,candidates)}</h3></div>{admin?<select className={styles.inlineSelect} aria-label="需求狀態" value={order.status} onChange={event=>update({type:'job-order-admin-status',id:order.id,status:event.target.value})}><option value="open">媒合中</option><option value="filled">已額滿</option><option value="cancelled">已取消</option></select>:<strong>{({open:'媒合中',filled:'已額滿',cancelled:'已取消'})[order.status]||order.status}</strong>}</header>
    <div className={styles.jobOrderFacts}><span><small>工作類型</small><b>{order.job_type}</b></span><span><small>需求人數</small><b>{order.headcount} 人</b></span>{order.expected_start_date&&<span><small>預計開始</small><b>{dateLabel(order.expected_start_date)}</b></span>}{(order.work_months!=null||order.work_days!=null)?<span><small>工作天數</small><b>{order.work_months||0} 個月 {order.work_days||0} 日</b></span>:null}{order.issue_date?<span><small>發文日</small><b>{dateLabel(order.issue_date)}</b></span>:null}</div>
    {order.description&&<p className={styles.jobOrderDescription}>{order.description}</p>}
    <OrderJourney order={order} data={{orderAgencies:assignments,orderRoutes:routes,orderCandidates:candidates}}/>
    <section className={styles.jobOrderCardSection}><h4>台灣仲介機構／業務</h4>{assignments.length?assignments.map(row=><p key={row.id}>{row.taiwan_agency_name} · {row.broker_name?`業務：${row.broker_name}`:'未指定業務'}</p>):<p>尚未指派台灣仲介</p>}</section>
    <section className={styles.jobOrderCardSection}><h4>菲律賓仲介</h4>{routes.length?routes.map(row=><p key={row.id}>{row.philippines_agency_name}</p>):<p>尚未指派</p>}</section>
    <section className={styles.jobOrderCardSection}><h4>指定人選與面試</h4>{candidates.length?candidates.map(person=><div key={person.id}><p>{person.worker_name} · {recommendationStatus(person)}{person.case_id?` · 案件 #${person.case_id}`:''}</p><HrCandidateDeposit candidate={person}/></div>):<p>尚無指定</p>}</section>
    {admin&&orderJourney(order,assignments,routes,candidates).actionable&&<section className={`${styles.jobOrderCardSection} ${styles.jobOrderAdmin}`}><h4>媒合管理</h4><OrderMatchingControls key={`${order.id}:${order.employer_agency_id||''}`} order={order} assignments={assignments} routes={routes} agencies={agencies} agencyContacts={agencyContacts} submit={submit}/><HrOrderAssist order={order} assignments={assignments} routes={routes} candidates={candidates} onChanged={onChanged} asAdmin/></section>}
    {admin&&<div className={styles.rowActions}><button type="button" className={styles.smallButton} onClick={()=>onEdit(order)}>編輯</button><button type="button" className={styles.smallButton} onClick={()=>onDelete(order)}>刪除</button></div>}
  </article>;
}
function OrderMatchingControls({order,assignments,routes,agencies,agencyContacts,submit}) {
  const taiwanAgencyId=String(order.employer_agency_id||'');
  const [brokerId,setBrokerId]=useState(String(assignments.find(item=>Number(item.taiwan_agency_id)===Number(order.employer_agency_id))?.broker_id||''));
  const [saving,setSaving]=useState(false);
  const activeTaiwan=agencies.filter(item=>item.active&&item.agency_type==='taiwan'&&Number(item.id)===Number(order.employer_agency_id));
  const brokers=agencyContacts.filter(item=>Number(item.agency_id)===Number(taiwanAgencyId));
  async function addAgency(event){event.preventDefault();if(!taiwanAgencyId)return;setSaving(true);try{await submit({type:'job-order-admin-assignment',jobOrderId:order.id,taiwanAgencyId,brokerMemberId:brokerId||null});}finally{setSaving(false);}}
  return <div className={styles.matchingControls}>
    <form className={styles.matchingForm} onSubmit={addAgency}><strong>指派雇主所屬仲介／業務</strong><select required value={taiwanAgencyId} disabled><option value="">雇主尚未指派台灣仲介</option>{activeTaiwan.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select><select value={brokerId} onChange={event=>setBrokerId(event.target.value)} disabled={!taiwanAgencyId}><option value="">不指定業務</option>{brokers.map(item=><option key={item.id} value={item.id}>{item.display_name}</option>)}</select><button className={styles.smallButton} disabled={saving||!taiwanAgencyId}>儲存指派</button><small className={styles.cellNote}>業務僅能選擇雇主所屬仲介的有效會員。</small></form>
  </div>;
}
function ContactList({kind,rows,search,setSearch,update,add,edit,remove,documents}) {
  const employerTypes={home_care:'家庭看護',factory:'工廠',domestic_helper:'家庭幫傭',nursing_home:'安養機構',other:'其他'};
  return <section className={styles.panel}>
    <div className={styles.listToolbar}><SearchBar value={search} onChange={setSearch} placeholder="搜尋名稱、聯絡人或電話"/><span className={styles.rowCount}>{rows.length} 筆資料</span></div>
    {rows.length ? <>
      <div className={`${styles.tableWrap} ${styles.desktopRecordTable}`}><table><thead><tr><th>名稱</th><th>雇主類型</th><th>聯絡人</th><th>電話</th><th>Email</th><th>狀態</th><th>建立時間</th><th>操作</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td><strong>{row.name}</strong></td><td>{employerTypes[row.employer_type]||'其他'}</td><td>{row.contact_name||'—'}</td><td>{row.phone||'—'}</td><td>{row.email||'—'}</td><td><Status value={row.status} options={RECORD_STATUSES}/></td><td>{dateLabel(row.created_at)}</td><td><div className={styles.rowActions}><button className={styles.smallButton} onClick={()=>edit(row)}>編輯</button><button className={styles.smallButton} onClick={()=>update({type:'employer',id:row.id,status:row.status==='active'?'inactive':'active'})}>{row.status==='active'?'停用':'啟用'}</button>{documents&&<button className={styles.smallButton} onClick={()=>documents(row)}>核准函</button>}{remove&&<button className={styles.smallButton} onClick={()=>remove(row)}>刪除</button>}</div></td></tr>)}</tbody></table></div>
      <ul className={styles.mobileRecords}>{rows.map(row=><li className={styles.mobileRecordItem} key={`mobile-${row.id}`}><details className={styles.mobileRecordCard}>
        <summary className={styles.mobileRecordSummary}><span className={styles.mobileRecordHeader}><span className={styles.mobileRecordName}>{row.name}</span><Status value={row.status} options={RECORD_STATUSES}/><span aria-hidden="true" className={styles.mobileDisclosureIcon}>⌄</span></span>
          <span className={styles.mobileRecordDetails}><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>雇主類型</span><span className={styles.mobileRecordValue}>{employerTypes[row.employer_type]||'其他'}</span></span><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>聯絡人</span><span className={styles.mobileRecordValue}>{row.contact_name||'—'}</span></span><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>電話</span><span className={styles.mobileRecordValue}>{row.phone||'—'}</span></span><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>Email</span><span className={styles.mobileRecordValue}>{row.email||'—'}</span></span><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>建立時間</span><span className={styles.mobileRecordValue}>{dateLabel(row.created_at)}</span></span></span>
        </summary>
        <div className={styles.mobileRecordActions}><button className={styles.smallButton} onClick={()=>edit(row)}>編輯</button><button className={styles.smallButton} onClick={()=>update({type:'employer',id:row.id,status:row.status==='active'?'inactive':'active'})}>{row.status==='active'?'停用':'啟用'}</button>{documents&&<button className={styles.smallButton} onClick={()=>documents(row)}>核准函</button>}{remove&&<button className={styles.smallButton} onClick={()=>remove(row)}>刪除</button>}</div>
      </details></li>)}</ul>
    </> : search.trim() ? <Empty title={`找不到符合的${kind}`} text="請調整關鍵字或清除搜尋。" action="清除搜尋" onClick={()=>setSearch('')}/> : <Empty title={`尚無${kind}資料`} text="建立資料後可在新增案件時選用。" action={`新增${kind}`} onClick={add}/>}
  </section>;
}
function WorkerLogModal({worker,close}) {
  const dialogRef=useRef(null);
  useEffect(()=>{dialogRef.current?.focus();},[]);
  return <div className={styles.modalBackdrop} onMouseDown={event=>{if(event.target===event.currentTarget)close()}}><section ref={dialogRef} tabIndex={-1} onKeyDown={event=>{if(event.key==='Escape')close()}} className={`${styles.modal} ${styles.resumeModal}`} role="dialog" aria-modal="true" aria-labelledby="worker-log-title"><header className={styles.modalHeader}><div><span className={styles.kicker}>操作紀錄</span><h2 id="worker-log-title">{worker.name}</h2></div><button type="button" className={styles.iconButton} onClick={close} aria-label="關閉">×</button></header><HrWorkerActivityLog workerId={worker.id}/></section></div>;
}

function WorkerList({rows:allRows,search,setSearch,update,add,edit,resume,download,downloadingId,showLog,interview,consent,remove}) {
  const { lang } = useLanguage();
  const [incompleteOnly,setIncompleteOnly]=useListMemoryState('admin-workers-incomplete',false);
  // 履歷未完整：只看啟用中的工作者（停用的不用催）。待補欄位與右上角鈴鐺提醒用同一份規則。
  const missingOf=row=>row.status==='active'?workerMissingFields(row):[];
  const incompleteCount=allRows.filter(row=>missingOf(row).length).length;
  const rows=incompleteOnly?allRows.filter(row=>missingOf(row).length):allRows;
  const missingNote=row=>{const missing=missingOf(row);return missing.length?<small className={styles.missingNote}>{pickLang(lang,`待補：${missing.join('、')}`,`Missing: ${missing.join(', ')}`,`Kulang: ${missing.join(', ')}`)}</small>:null};
  const downloadButton=row=>download&&<button className={styles.smallButton} disabled={downloadingId!=null} onClick={()=>void download(row)}>{downloadingId===row.id?pickLang(lang,'產生中…','Generating…','Ginagawa…'):'下載履歷 PDF'}</button>;
  // 系統管理者的工作者工具：操作紀錄、打包下載已核准文件（權限仍由 API 驗證）。
  const toolButtons=row=>showLog&&<><button className={styles.smallButton} onClick={()=>showLog(row)}>操作紀錄</button><HrWorkerDocumentsZipLink workerId={row.id} className={styles.smallButton}/></>;
  return <section className={styles.panel}>
    <div className={styles.listToolbar}><SearchBar value={search} onChange={setSearch} placeholder="搜尋姓名、國籍、聯絡方式"/><button type="button" className={incompleteOnly?styles.filterChipActive:styles.filterChip} aria-pressed={incompleteOnly} onClick={()=>setIncompleteOnly(value=>!value)}>{pickLang(lang,`履歷未完整（${incompleteCount}）`,`Incomplete resume (${incompleteCount})`,`Kulang ang resume (${incompleteCount})`)}</button><span className={styles.rowCount}>{pickLang(lang,`${rows.length} 位工作者`,`${rows.length} workers`,`${rows.length} manggagawa`)}</span></div>
    {rows.length ? <>
      <div className={`${styles.tableWrap} ${styles.desktopRecordTable}`}><table><thead><tr><th>姓名</th><th>國籍</th><th>聯絡電話</th><th>Email</th><th>工作意向</th><th>狀態</th><th>操作</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td><strong>{row.name}</strong>{missingNote(row)}</td><td>{row.nationality||'—'}</td><td>{row.phone||'—'}</td><td>{row.email||'—'}</td><td>{row.job_preference||'—'}</td><td><Status value={row.status} options={RECORD_STATUSES}/></td><td><div className={styles.rowActions}><button className={styles.smallButton} onClick={()=>resume(row)}>履歷</button>{downloadButton(row)}{toolButtons(row)}{consent&&<button className={styles.smallButton} onClick={()=>consent(row)}>同意書</button>}{interview&&<button className={styles.smallButton} onClick={()=>interview(row)}>面試通知</button>}<button className={styles.smallButton} onClick={()=>edit(row)}>編輯</button><button className={styles.smallButton} onClick={()=>update({type:'worker',id:row.id,status:row.status==='active'?'inactive':'active'})}>{row.status==='active'?'停用':'啟用'}</button>{remove&&<button className={styles.smallButton} onClick={()=>remove(row)}>刪除</button>}</div></td></tr>)}</tbody></table></div>
      <ul className={styles.mobileRecords}>{rows.map(row=><li className={styles.mobileRecordItem} key={`mobile-${row.id}`}><details className={styles.mobileRecordCard}>
        <summary className={styles.mobileRecordSummary}><span className={styles.mobileRecordHeader}><span className={styles.mobileRecordName}>{row.name}</span><Status value={row.status} options={RECORD_STATUSES}/><span aria-hidden="true" className={styles.mobileDisclosureIcon}>⌄</span></span>
          {missingNote(row)}<span className={styles.mobileRecordDetails}><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>國籍</span><span className={styles.mobileRecordValue}>{row.nationality||'—'}</span></span><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>聯絡電話</span><span className={styles.mobileRecordValue}>{row.phone||'—'}</span></span><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>Email</span><span className={styles.mobileRecordValue}>{row.email||'—'}</span></span><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>工作意向</span><span className={styles.mobileRecordValue}>{row.job_preference||'—'}</span></span></span>
        </summary>
        <div className={styles.mobileRecordActions}><button className={styles.smallButton} onClick={()=>resume(row)}>履歷</button>{downloadButton(row)}{toolButtons(row)}{consent&&<button className={styles.smallButton} onClick={()=>consent(row)}>同意書</button>}{interview&&<button className={styles.smallButton} onClick={()=>interview(row)}>面試通知</button>}<button className={styles.smallButton} onClick={()=>edit(row)}>編輯</button><button className={styles.smallButton} onClick={()=>update({type:'worker',id:row.id,status:row.status==='active'?'inactive':'active'})}>{row.status==='active'?'停用':'啟用'}</button>{remove&&<button className={styles.smallButton} onClick={()=>remove(row)}>刪除</button>}</div>
      </details></li>)}</ul>
    </> : (search.trim()||incompleteOnly) ? <Empty title="找不到符合的工作者" text="請調整關鍵字或清除篩選。" action="清除全部篩選" onClick={()=>{setSearch('');setIncompleteOnly(false);}}/> : <Empty title="尚無工作者資料" text="新增工作者後可建立案件並追蹤進度。" action="新增工作者" onClick={add}/>}
  </section>;
}
// 系統管理者直接發送面試通知給工作者（LINE／Email，語言依工作者設定）。時間一律以台灣時間輸入。
function WorkerInterviewModal({worker,close,onSent}) {
  const dialogRef=useRef(null);
  const handleDialogKeyDown=useHrDialog(dialogRef,close);
  const [sending,setSending]=useState(false);
  const [error,setError]=useState('');
  const [method,setMethod]=useState('line');
  async function send(event) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const interviewAt=interviewInputToIso(String(form.get('interviewAt')||''));
    if(!interviewAt){setError('面試時間格式不正確。');return;}
    setSending(true);setError('');
    try {
      const response=await fetch('/api/hr',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'worker-interview-notice',id:worker.id,interviewAt,method,location:String(form.get('location')||''),note:String(form.get('note')||'')})});
      const body=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(body.error||'面試通知發送失敗，請稍後再試。');
      onSent(`已發送面試通知給「${worker.name}」`);
      close();
    } catch(err) {setError(err.message||'面試通知發送失敗，請稍後再試。');setSending(false);}
  }
  return <div className={styles.modalBackdrop} onMouseDown={event=>{if(event.target===event.currentTarget)close()}}><form ref={dialogRef} tabIndex={-1} onKeyDown={handleDialogKeyDown} className={styles.modal} onSubmit={send} autoComplete="off" role="dialog" aria-modal="true" aria-labelledby="worker-interview-title">
    <div className={styles.modalHeader}><div><span className={styles.kicker}>系統管理者</span><h2 id="worker-interview-title">發送面試通知：{worker.name}</h2><p className={styles.formHint}>通知會出現在這位工作者的 App 內通知（鈴鐺），有開啟推播的裝置也會跳出通知；沒有任何裝置收到推播時才補發 LINE／Email。時間以台灣時間為準。</p></div><button type="button" className={styles.iconButton} onClick={close} aria-label="關閉"><X size={18}/></button></div>
    <div className={styles.formGrid}>
      <Field name="interviewAt" type="datetime-local" label="面試時間（台灣時間）" required/>
      <label className={styles.field}>面試方式<select name="method" value={method} onChange={event=>setMethod(event.target.value)}><option value="line">LINE</option><option value="chat">Kolecion 聊天室</option></select></label>
      {method==='line'&&<label className={styles.field}>工作者電話號碼<input readOnly value={String(worker.phone||'').trim()||'尚未填寫電話號碼'} onFocus={event=>event.target.select()}/></label>}
      <Field name="location" label="補充說明（連結、地點等，選填）"/>
      <Field name="note" label="備註（選填）" multiline/>
    </div>
    {error&&<p className={styles.formError} role="alert">{error}</p>}
    <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={close}>取消</button><button className={styles.primaryButton} disabled={sending}>{sending?'發送中':'發送面試通知'}</button></div>
  </form></div>;
}
function normalizeResumeExperiences(profile,field) {
  if(Array.isArray(profile?.[field])&&profile[field].length)return profile[field];
  const legacy=String(profile?.[field==='overseasExperiences'?'overseasWorkDetails':'employmentHistory']||'').trim();
  return legacy?legacy.split(/\r?\n/).filter(Boolean).map(content=>({workplace:'',period:'',title:'',content})): [];
}
function WorkerResumeModal({worker,update,close}) {
  const {lang}=useLanguage();
  const dialogRef=useRef(null);
  const handleDialogKeyDown=useHrDialog(dialogRef,close);
  const [profile,setProfile]=useState(()=>({...EMPTY_RESUME,...(worker.resume_profile||{})}));
  const [editing,setEditing]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [photoCropFile,setPhotoCropFile]=useState(null);
  const [importing,setImporting]=useState(false);
  const [importMessage,setImportMessage]=useState('');
  const [downloading,setDownloading]=useState(false);
  async function downloadPdf(){setDownloading(true);setError('');try{await downloadWorkerResumePdf(worker,lang);}catch(err){setError(err.message||'履歷 PDF 產生失敗。');}finally{setDownloading(false);}}
  useEffect(()=>{
    let active=true;
    fetch(`/api/hr/workers/${worker.id}/resume-photo`,{cache:'no-store'}).then(async response=>{
      const body=await response.json();
      if(!response.ok)throw new Error(body.error||'無法讀取履歷照片。');
      if(active&&body.photoDataUrl)setProfile(current=>({...current,photoDataUrl:body.photoDataUrl}));
    }).catch(err=>{if(active)setError(err.message);});
    return()=>{active=false;};
  },[worker.id]);
  function setField(field,value){setProfile(current=>({...current,[field]:value}));}
  function setExperiences(field,rows){const legacyField=field==='overseasExperiences'?'overseasWorkDetails':'employmentHistory';setProfile(current=>({...current,[field]:rows,[legacyField]:''}));}
  async function importPdf(event) {
    const input=event.currentTarget,file=input.files?.[0];
    if(!file)return;
    setImportMessage('');setError('');setImporting(true);
    try{
      const {parsed,importedPhoto,textSource}=await parseResumePdf(file);
      setProfile(current=>({...current,...parsed}));
      if(importedPhoto)setPhotoCropFile(importedPhoto);
      setImportMessage(resumeImportDoneText({importedPhoto,textSource},lang));
    }catch(err){setImportMessage(resumeImportErrorText(err,lang));}
    finally{setImporting(false);input.value='';}
  }
  async function choosePhoto(event) {
    const input=event.currentTarget,file=input.files?.[0];
    if(!file)return;
    const photoError=photoFileError(file);
    if(photoError){setError(photoError);input.value='';return;}
    setError('');
    setPhotoCropFile(file);
    input.value='';
  }
  async function save(event) {
    event.preventDefault();setSaving(true);setError('');
    const succeeded=await update({type:'worker-resume',id:worker.id,resumeProfile:profile});
    setSaving(false);
    if(succeeded)close();
  }
  async function clearResume() {
    if(!(await hrConfirm(translateHrText(`確定清除「${worker.name}」的整份履歷？工作者資料與案件紀錄不會刪除。`,lang),{lang,confirmLabel:translateHrText('清除履歷',lang)})))return;
    setSaving(true);setError('');
    const succeeded=await update({type:'worker-resume',id:worker.id,clear:true});
    setSaving(false);
    if(succeeded)close();
  }
  const hasResume=Object.entries(profile).some(([field,value])=>field==='photoDataUrl'?Boolean(value):Array.isArray(value)?value.length>0:Boolean(String(value||'').trim()));
  return <div className={styles.modalBackdrop} onMouseDown={event=>{if(event.target===event.currentTarget)close()}}><section ref={dialogRef} tabIndex={-1} onKeyDown={handleDialogKeyDown} className={`${styles.modal} ${styles.resumeModal}`} role="dialog" aria-modal="true" aria-labelledby="worker-resume-title"><header className={styles.modalHeader}><div><span className={styles.kicker}>工作者履歷</span><h2 id="worker-resume-title">{worker.name}</h2><p className={styles.formHint}>{worker.job_preference||'尚未設定工作意向'} · {hasResume?'已有履歷資料':'尚未建立履歷'}</p></div><button type="button" className={styles.iconButton} onClick={close} aria-label="關閉履歷">×</button></header>{photoCropFile&&<HrPhotoCropper file={photoCropFile} onCancel={()=>setPhotoCropFile(null)} onConfirm={photoDataUrl=>{setField('photoDataUrl',photoDataUrl);setPhotoCropFile(null);}}/>}
    {editing?<form onSubmit={save}><div className={styles.resumeImportBox}><div className={styles.field}><span>上傳 PDF 履歷並填入欄位</span><HrFilePicker accept="application/pdf,.pdf" onChange={importPdf} disabled={importing||saving} buttonClassName={styles.smallButton}/></div><p className={styles.formHint}>讀取到的欄位會先填入下方表單；確認內容後按「儲存履歷」才會更新。支援一般 PDF 與掃描檔 PDF（掃描檔以文字辨識讀取，請仔細核對），檔案上限 15 MB。</p>{importing&&<p className={styles.formHint} role="status">正在讀取履歷 PDF…</p>}{importMessage&&<p className={styles.formHint} role="status">{importMessage}</p>}</div><div className={styles.resumePhotoEditor}>{profile.photoDataUrl?<img src={profile.photoDataUrl} alt={`${worker.name}履歷照片`}/>:<span>尚未上傳照片</span>}<div><div className={styles.field}><span>履歷照片</span><HrFilePicker accept="image/jpeg,image/png" onChange={choosePhoto} buttonClassName={styles.smallButton} hasValue={Boolean(profile.photoDataUrl)}/>{error&&<small className={styles.formError} role="alert">{error}</small>}</div>{profile.photoDataUrl&&<><button type="button" className={styles.smallButton} onClick={()=>setPhotoCropFile(profile.photoDataUrl)}>重新裁切照片</button><button type="button" className={styles.smallButton} onClick={()=>setField('photoDataUrl','')}>移除照片</button></>}</div></div>
      {RESUME_GROUPS.map(group=><section className={styles.resumeEditGroup} key={group.title}><h3>{group.title}</h3>{group.title==='技能與照護經驗'&&<p className={styles.resumeExperienceHint} role="note"><Lightbulb size={16} aria-hidden="true"/><span>請填寫完整的照護經驗，有助於雇主和仲介了解工作者的經驗與能力。</span></p>}<div className={styles.formGrid}>{group.fields.map(([field,label])=><HrResumeFieldControl key={field} field={field} label={label} profile={profile} setField={setField}/>)}</div></section>)}
      {RESUME_EXPERIENCE_FIELDS.map(([field,label])=><section className={styles.resumeEditGroup} key={field}><div className={styles.resumeGroupHeading}><h3>{label}</h3><button type="button" className={styles.smallButton} onClick={()=>setExperiences(field,[...normalizeResumeExperiences(profile,field),{workplace:'',period:'',title:'',content:''}])}>新增經歷</button></div><p className={styles.resumeExperienceHint} role="note"><Lightbulb size={16} aria-hidden="true"/><span>請填寫完整的工作經歷，有助於雇主和仲介了解工作者的經驗與能力。</span></p>{normalizeResumeExperiences(profile,field).map((row,index)=><fieldset className={styles.resumeExperience} key={`${field}-${index}`}><legend>{label} {index+1}</legend><div className={styles.formGrid}><Field name={`${field}-${index}-workplace`} label="工作地點／雇主" value={row.workplace||''} onChange={event=>setExperiences(field,normalizeResumeExperiences(profile,field).map((item,i)=>i===index?{...item,workplace:event.target.value}:item))}/><Field name={`${field}-${index}-period`} label="工作期間" value={row.period||''} onChange={event=>setExperiences(field,normalizeResumeExperiences(profile,field).map((item,i)=>i===index?{...item,period:event.target.value}:item))}/><Field name={`${field}-${index}-title`} label="職稱" value={row.title||''} onChange={event=>setExperiences(field,normalizeResumeExperiences(profile,field).map((item,i)=>i===index?{...item,title:event.target.value}:item))}/><Field name={`${field}-${index}-content`} label="工作內容" multiline value={row.content||''} onChange={event=>setExperiences(field,normalizeResumeExperiences(profile,field).map((item,i)=>i===index?{...item,content:event.target.value}:item))}/></div><button type="button" className={styles.smallButton} onClick={()=>setExperiences(field,normalizeResumeExperiences(profile,field).filter((_,i)=>i!==index))}>刪除此經歷</button></fieldset>)}</section>)}
      <section className={styles.resumeEditGroup}><h3>備註</h3><Field name="remarks" label="其他說明" multiline value={profile.remarks||''} onChange={event=>setField('remarks',event.target.value)}/></section>
      {error&&<p className={styles.formError} role="alert">{error}</p>}<div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={()=>setEditing(false)}>取消編輯</button><button className={styles.primaryButton} disabled={saving}>{saving?'儲存中':'儲存履歷'}</button></div>
    </form>:<><div className={styles.resumeViewTop}>{profile.photoDataUrl&&<img src={profile.photoDataUrl} alt={`${worker.name}履歷照片`}/>}<span>{profile.photoDataUrl?'履歷照片':'可新增履歷內容與照片'}</span></div>
      {RESUME_GROUPS.map(group=>{const values=group.fields.filter(([field])=>String(profile[field]||'').trim());return values.length?<section className={styles.resumeViewGroup} key={group.title}><h3>{group.title}</h3><dl className={styles.resumeViewGrid}>{values.map(([field,label])=><div key={field}><dt>{label}</dt><dd>{profile[field]}</dd></div>)}</dl></section>:null})}
      {RESUME_EXPERIENCE_FIELDS.map(([field,label])=>{const rows=normalizeResumeExperiences(profile,field).filter(row=>row.workplace||row.period||row.title||row.content);return rows.length?<section className={styles.resumeViewGroup} key={field}><h3>{label}</h3>{rows.map((row,index)=><article className={styles.resumeViewExperience} key={`${field}-${index}`}><strong>{row.workplace||`${label} ${index+1}`}</strong>{row.period&&<span>{row.period}</span>}{row.title&&<span>{row.title}</span>}{row.content&&<p>{row.content}</p>}</article>)}</section>:null})}
      {profile.remarks&&<section className={styles.resumeViewGroup}><h3>備註</h3><p>{profile.remarks}</p></section>}
      {!hasResume&&<Empty title="尚未建立履歷" text="可由管理者建立並維護這位工作者的完整履歷。"/>}
      {error&&<p className={styles.formError} role="alert">{error}</p>}<div className={styles.modalActions}>{hasResume&&<button type="button" className={styles.secondaryButton} disabled={downloading} onClick={()=>void downloadPdf()}>{downloading?pickLang(lang,'產生中…','Generating…','Ginagawa…'):'下載履歷 PDF'}</button>}{hasResume&&<button type="button" className={styles.secondaryButton} disabled={saving} onClick={()=>void clearResume()}>清除整份履歷</button>}<button type="button" className={styles.primaryButton} onClick={()=>setEditing(true)}>編輯履歷</button></div>
    </>}
  </section></div>;
}
function TaskList({rows,cases,search,setSearch,update,saving,add}) {
  const [statusFilter,setStatusFilter]=useListMemoryState('admin-tasks-status','open');
  const [categoryFilter,setCategoryFilter]=useListMemoryState('admin-tasks-category','all');
  const [dueFilter,setDueFilter]=useListMemoryState('admin-tasks-due','all');
  const today=new Date().toLocaleDateString('en-CA');
  const visible=rows.filter(row=>{
    const due=row.due_date?String(row.due_date).slice(0,10):'';
    const matchesDue=dueFilter==='all'||(dueFilter==='overdue'&&due&&due<today&&row.status!=='done')||(dueFilter==='today'&&due===today)||(dueFilter==='upcoming'&&due>today)||(dueFilter==='unscheduled'&&!due);
    return (statusFilter==='all'||(statusFilter==='open'?row.status!=='done':row.status===statusFilter))
      &&(categoryFilter==='all'||row.category===categoryFilter)&&matchesDue;
  });
  const filtersActive=Boolean(search)||statusFilter!=='open'||categoryFilter!=='all'||dueFilter!=='all';
  return <section className={styles.panel}><div className={styles.listToolbar}><SearchBar value={search} onChange={setSearch} placeholder="搜尋待辦、案件編號或工作者"/><label className={styles.filterField}>狀態<select className={styles.inlineSelect} value={statusFilter} onChange={event=>setStatusFilter(event.target.value)}><option value="open">未完成</option>{TASK_STATUSES.map(([value,label])=><option value={value} key={value}>{label}</option>)}<option value="all">全部狀態</option></select></label><label className={styles.filterField}>分類<select className={styles.inlineSelect} value={categoryFilter} onChange={event=>setCategoryFilter(event.target.value)}><option value="all">全部分類</option>{TASK_CATEGORIES.map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label><label className={styles.filterField}>期限<select className={styles.inlineSelect} value={dueFilter} onChange={event=>setDueFilter(event.target.value)}><option value="all">所有期限</option><option value="overdue">已逾期</option><option value="today">今天到期</option><option value="upcoming">未來到期</option><option value="unscheduled">未設定期限</option></select></label>{filtersActive&&<button type="button" className={styles.smallButton} onClick={()=>{setSearch('');setStatusFilter('open');setCategoryFilter('all');setDueFilter('all')}}>清除全部篩選</button>}<span className={styles.rowCount}>{visible.length} 筆待辦</span><button className={styles.primaryButton} disabled={!cases.length} onClick={add}><Plus size={16}/>新增待辦</button></div>{visible.length?<div className={styles.tableWrap}><table><thead><tr><th>待辦事項</th><th>案件</th><th>工作者</th><th>分類</th><th>期限</th><th>狀態</th></tr></thead><tbody>{visible.map(row=><tr key={row.id}><td><strong>{row.title}</strong>{row.notes&&<small className={styles.cellNote}>{row.notes}</small>}</td><td className={styles.caseNumber}>{row.case_number}</td><td>{row.worker_name}</td><td>{statusLabel(row.category,TASK_CATEGORIES)}</td><td>{dateLabel(row.due_date)}</td><td><select className={styles.inlineSelect} value={row.status} disabled={saving} onChange={event=>update({type:'task',id:row.id,status:event.target.value})}>{TASK_STATUSES.map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></td></tr>)}</tbody></table></div>:<Empty title={filtersActive?'找不到符合的待辦':'尚無工作待辦'} text={filtersActive?'請調整搜尋條件或清除篩選。':'在案件中新增文件、體檢、訓練或其他待辦。'} action={filtersActive?'清除全部篩選':cases.length?'新增待辦':null} onClick={filtersActive?()=>{setSearch('');setStatusFilter('open');setCategoryFilter('all');setDueFilter('all');}:add}/>}</section>
}
function DocumentList({rows,submissions,cases,review,refresh,addSubmission,addRequirement,search,setSearch,focusWorkerId=null,focusKey=0}) {
  // 連續審核工作台（第三輪第 8 項）：預覽開啟時記下待審佇列（id 順序快照），
  // 在 modal 內核准／退回後直接跳下一份，不用關掉再開下一份。
  const [previewQueue,setPreviewQueue]=useState(null); // { ids, index }
  const [previewIndex,setPreviewIndex]=useState(0);
  const [reviewingId,setReviewingId]=useState(null);
  const [batchApproveIds,setBatchApproveIds]=useState({});
  const [rejectRow,setRejectRow]=useState(null);
  const [rejectReason,setRejectReason]=useState('');
  const [rejectError,setRejectError]=useState('');
  const reasonInput=useRef(null);
  const rejectTrigger=useRef(null);
  const rejectDialogRef=useRef(null);
  const previewDialogRef=useRef(null);
  const handleRejectKeyDown=useHrDialog(rejectDialogRef,()=>{setRejectRow(null);setRejectError('')});
  const handlePreviewKeyDown=useHrDialog(previewDialogRef,()=>setPreviewQueue(null));
  useEffect(()=>{
    if(rejectRow)reasonInput.current?.focus();
    else if(rejectTrigger.current){rejectTrigger.current.focus();rejectTrigger.current=null;}
  },[rejectRow]);
  const olderSubs=useOlderSubmissions();
  const visible=rows.filter(row=>!search||[row.name,row.worker_name,row.review_reason].some(value=>String(value||'').toLowerCase().includes(search.toLowerCase())));
  // 和仲介的「必要文件與審核」一樣：依工作者分小元件，點選才展開該工作者的文件。
  const reviewWorkers=[...new Map(visible.map(row=>[Number(row.worker_id),{id:row.worker_id,name:row.worker_name}])).values()];
  const renderItem=row=>{
    const history=olderSubs.historyFor(row, submissions);
    const historyRow=sub=><div key={sub.id}><span>{`第${sub.version_number}版 · ${sub.original_filename}`}</span><span>{sub.decision==='approved'?'合格':sub.decision==='returned'?`退件：${sub.review_reason||''}`:'審核中'}</span><a href={`/api/hr/documents/${sub.id}?preview=1`} target="_blank" rel="noreferrer">檢視</a></div>;
    return <div className="document-item" key={row.id}>
      <div className="document-heading"><div><strong>{row.name}</strong>{row.entry_gate&&<small>初審文件</small>}{row.applicability&&<small>{row.applicability}</small>}</div><span className={`doc-status doc-${row.applicable?row.status:'na'}`}>{!row.applicable?'不適用':({missing:'待收件',submitted:'待審核',approved:'已合格',returned:'退件待修正'}[row.status]||row.status)}</span></div>
      {row.review_reason&&row.applicable&&row.status==='returned'&&<p className="return-note">補件原因：{row.review_reason}</p>}
      {row.status==='submitted'&&history[0]?.precheck&&<HrDocumentPrecheck submissionId={history[0].id} check={history[0].precheck}/>}
      {history.length>0&&<div className="document-history">{history.slice(0,1).map(historyRow)}{history.length>1&&<details className="document-history-older"><summary>查看舊版本</summary>{history.slice(1).map(historyRow)}</details>}{olderSubs.hasOlder(row,history.length)&&<button type="button" className="table-action" disabled={olderSubs.loadingRequirementId===row.id} onClick={()=>void olderSubs.loadOlder(row,history)}>{olderSubs.loadingRequirementId===row.id?'載入中…':`載入更舊版本（共 ${row.submission_count} 版）`}</button>}</div>}
      {canBatchReview(row)&&<label className="batch-approve-check"><input type="checkbox" checked={Boolean(batchApproveIds[row.id])} disabled={reviewingId!=null} onChange={event=>setBatchApproveIds(current=>({...current,[row.id]:event.target.checked}))}/> 加入批次審核{canBatchApprove(row)?'（預檢通過）':''}</label>}
      <div className="document-actions">
        {history[0]?.original_filename&&<><button type="button" className="table-action" onClick={()=>openPreview(row)}>預覽 ({row.submission_count ?? history.length})</button><button type="button" className="table-action" onClick={()=>{window.location.assign(`/api/hr/documents/${history[0].id}`)}}>下載</button></>}
        {row.status!=='approved'&&row.applicable&&<button type="button" className="table-action" onClick={()=>addSubmission(row)}>{row.status==='submitted'?'新增版本':'上傳文件'}</button>}
        {row.status==='submitted'&&<><button type="button" className="table-action" disabled={reviewingId!=null} onClick={()=>decide(row,'approved')}>{reviewingId===row.id?'儲存中…':'核准文件'}</button><button type="button" className="table-action" disabled={reviewingId!=null} onClick={event=>decide(row,'returned',event.currentTarget)}>退回補件</button></>}
      </div>
    </div>;
  };
  const filtersActive=Boolean(search);
  const openPreview=row=>{
    const ids=row.status==='submitted'?visible.filter(item=>item.status==='submitted').map(item=>item.id):[row.id];
    setPreviewQueue({ids,index:Math.max(0,ids.indexOf(row.id))});
    setPreviewIndex(0);
  };
  const previewRow=previewQueue?rows.find(row=>Number(row.id)===Number(previewQueue.ids[previewQueue.index])):null;
  const previewItems=previewRow?olderSubs.historyFor(previewRow, submissions):null;
  const rowsById=new Map(rows.map(row=>[Number(row.id),row]));
  // 審完一份往下一份待審走；沒有下一份就關閉預覽。回傳是否還有下一份。
  const advancePreview=()=>{
    if(!previewQueue)return false;
    const next=nextPendingIndex(previewQueue.ids,previewQueue.index,rowsById);
    if(next<0){setPreviewQueue(null);return false;}
    setPreviewQueue({...previewQueue,index:next});
    setPreviewIndex(0);
    return true;
  };
  const approveRow=async row=>{
    if(reviewingId!=null)return false;
    setReviewingId(row.id);
    try{return Boolean(await review({type:'review',submissionId:row.latest_submission_id,decision:'approved',reason:''}));}
    finally{setReviewingId(null);}
  };
  const decide=(row,decision,trigger)=>{
    if(decision==='returned'){
      rejectTrigger.current=trigger;
      setRejectRow(row);
      setRejectReason('');
      setRejectError('');
      return;
    }
    void approveRow(row);
  };
  async function returnForCorrection(event) {
    event.preventDefault();
    const reason=rejectReason.trim();
    if(!reason){setRejectError('請填寫補件原因。');return;}
    if(reviewingId!=null)return;
    setReviewingId(rejectRow.id);
    let saved=false;
    try{saved=Boolean(await review({type:'review',submissionId:rejectRow.latest_submission_id,decision:'returned',reason}));}
    finally{setReviewingId(null);}
    if(saved){
      const fromPreview=previewRow&&Number(previewRow.id)===Number(rejectRow.id);
      setRejectRow(null);setRejectReason('');setRejectError('');
      if(fromPreview)advancePreview();
    }
  }
  const batchCandidates=batchApproveCandidates(visible);
  const batchSelected=visible.filter(row=>batchApproveIds[row.id]&&canBatchReview(row));
  const batchApproveSelected=batchSelected.filter(canBatchApprove);
  async function batchReview(decision,reason=''){
    const targets=decision==='approved'?batchApproveSelected:batchSelected;
    if(!targets.length||reviewingId!=null)return false;
    setReviewingId('batch');
    try{
      const {failedIds}=await reviewBatchRequest(targets,decision,reason);
      setBatchApproveIds(Object.fromEntries(batchSelected.filter(row=>!targets.includes(row)||failedIds.includes(row.id)).map(row=>[row.id,true])));
      if(refresh)await refresh();
      return !failedIds.length;
    }catch(err){setRejectError(err.message);return false;}finally{setReviewingId(null);}
  }
  const batchApprove=()=>batchReview('approved');
  const batchReturn=reason=>batchReview('returned',reason);
  const commonReasons=['檔案模糊，請重新上傳清晰版本','資料不完整，請補齊缺漏內容','檔案格式錯誤，請重新上傳 PDF、JPG 或 PNG','文件已過期，請提供有效文件'];
  return <><section className={styles.panel}><div className={styles.listToolbar}><SearchBar value={search} onChange={setSearch} placeholder="搜尋文件、案件、人員或退回原因"/>{filtersActive&&<button type="button" className={styles.smallButton} onClick={()=>setSearch('')}>清除全部篩選</button>}<span className={styles.rowCount}>{visible.length} 項文件要求</span><button className={styles.primaryButton} disabled={!cases.length} onClick={addRequirement}><Plus size={16}/>新增文件要求</button></div>{visible.length?<><PortalStyles/><div className="hr-member-shell hr-embedded"><div className="hr-member-card"><HrDocumentBatchApprove candidateCount={batchCandidates.length} selectedCount={batchSelected.length} approveCount={batchApproveSelected.length} busy={reviewingId!=null} onSelectAll={()=>setBatchApproveIds(Object.fromEntries(batchCandidates.map(row=>[row.id,true])))} onClear={()=>setBatchApproveIds({})} onApprove={batchApprove} onReturn={batchReturn}/><HrDocumentReviewList workers={reviewWorkers} requirements={visible} renderItem={renderItem} focusWorkerId={focusWorkerId} focusFilter={focusWorkerId!=null?'submitted':null} focusKey={focusKey}/></div></div></>:<Empty title={filtersActive?'找不到符合條件的文件':'目前沒有文件項目'} text={filtersActive?'請調整篩選條件或清除全部篩選。':'案件建立時會新增完整收件清單；其他文件可在這裡新增。'} action={filtersActive?'清除全部篩選':cases.length?'新增文件要求':null} onClick={filtersActive?()=>setSearch(''):addRequirement}/>}</section>{rejectRow&&<div className={styles.modalBackdrop} onMouseDown={event=>{if(event.target===event.currentTarget){setRejectRow(null);setRejectError('');}}}><section ref={rejectDialogRef} tabIndex={-1} className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="return-document-title" onKeyDown={handleRejectKeyDown}><header className={styles.modalHeader}><div><span className={styles.kicker}>文件審核</span><h2 id="return-document-title">退回文件並要求補件</h2><p className={styles.formHint}>{rejectRow.case_number} · {rejectRow.worker_name} · {rejectRow.name}</p></div><button type="button" className={styles.iconButton} onClick={()=>{setRejectRow(null);setRejectError('');}} aria-label="關閉">×</button></header><form onSubmit={returnForCorrection}><p className={styles.formHint}>工作者會看到這段說明，請具體指出需要修正或補交的內容。</p><div className={styles.reasonChoices} aria-label="常用補件原因">{commonReasons.map(reason=><button type="button" key={reason} className={styles.smallButton} onClick={()=>{setRejectReason(reason);setRejectError('');}}>{reason}</button>)}</div><label className={styles.field} htmlFor="document-return-reason">補件原因（必填）<textarea ref={reasonInput} id="document-return-reason" rows="4" maxLength={1000} required value={rejectReason} onChange={event=>{setRejectReason(event.target.value);setRejectError('');}}/></label>{rejectError&&<p className={styles.formError} role="alert">{rejectError}</p>}<div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={()=>{setRejectRow(null);setRejectError('');}}>取消</button><button type="submit" className={styles.primaryButton} disabled={reviewingId!=null}>{reviewingId!=null?'儲存中…':'退回並通知'}</button></div></form></section></div>}{previewItems&&previewRow&&<div className={styles.modalBackdrop} onMouseDown={event=>{if(event.target===event.currentTarget)setPreviewQueue(null)}}><section ref={previewDialogRef} tabIndex={-1} className={`${styles.modal} ${styles.documentPreview}`} role="dialog" aria-modal="true" aria-label="文件預覽" onKeyDown={handlePreviewKeyDown}><header className={styles.modalHeader}><div><h2>文件預覽</h2><p className={styles.previewFilename}>{previewRow.worker_name} · {previewRow.name} · {previewItems[previewIndex]?.original_filename} · 第 {previewItems[previewIndex]?.version_number} 版{previewQueue.ids.length>1?` · 待審第 ${previewQueue.index+1} / ${previewQueue.ids.length} 份`:''}</p></div><button className={styles.iconButton} onClick={()=>setPreviewQueue(null)} aria-label="關閉"><X size={18}/></button></header><nav className={styles.previewVersions} aria-label="文件版本">{previewItems.map((item,index)=><button key={item.id} className={index===previewIndex?styles.previewVersionActive:''} onClick={()=>setPreviewIndex(index)}>第 {item.version_number} 版{item.original_filename&&<small>{item.original_filename}</small>}</button>)}</nav>{/^(application\/pdf|image\/)/i.test(previewItems[previewIndex]?.content_type||'')?<iframe className={styles.documentFrame} title={`預覽 ${previewItems[previewIndex]?.original_filename}`} src={`/api/hr/documents/${previewItems[previewIndex].id}?preview=1`}/>:<div className={styles.previewUnsupported}>此檔案格式無法直接預覽。<a className={styles.smallButton} href={`/api/hr/documents/${previewItems[previewIndex].id}`}>下載文件</a></div>}{previewRow.status==='submitted'&&previewItems[0]?.precheck&&<HrDocumentPrecheck submissionId={previewItems[0].id} check={previewItems[0].precheck}/>}<div className={styles.modalActions}>{previewRow.status==='submitted'?<><button type="button" className={styles.secondaryButton} disabled={reviewingId!=null} onClick={event=>decide(previewRow,'returned',event.currentTarget)}>退回補件</button><button type="button" className={styles.primaryButton} disabled={reviewingId!=null} onClick={async()=>{if(await approveRow(previewRow))advancePreview();}}>{reviewingId!=null?'儲存中…':'核准並看下一份'}</button></>:<span className={styles.formHint}>這份文件目前不是待審核狀態。</span>}<button type="button" className={styles.secondaryButton} disabled={reviewingId!=null||nextPendingIndex(previewQueue.ids,previewQueue.index,rowsById)<0} onClick={advancePreview}>下一份</button><button type="button" className={styles.secondaryButton} onClick={()=>setPreviewQueue(null)}>關閉</button></div></section></div>}</>;
}
// 案件進度：必要文件備齊 → 訓練中心排訓練 → 菲律賓仲介辦 OEC 與簽證 → 抵台後台灣仲介排體檢並辦在台文件。
function WorkflowList({rows,requirements,steps,enrollments,certifications,update,saving,search,setSearch}) {
  return <section className={styles.panel}><div className={styles.panelHeader}><div><h2>案件進度</h2><p>每位工作者一個小元件，點開同時查看訓練中心的訓練與仲介的進度。初步文件審核通過後由訓練中心安排訓練；訓練完成後由菲律賓仲介辦理 OEC 與簽證；抵台後由台灣仲介安排體檢並辦理在台文件。</p></div><span className={styles.rowCount}>{rows.length} 件案件</span></div><PortalStyles/><div className="hr-member-shell hr-embedded"><div className="hr-member-card"><HrWorkflowProgress rows={rows} requirements={requirements} steps={steps} enrollments={enrollments} certifications={certifications} update={update} saving={saving} search={search} setSearch={setSearch} stageLabel={stageLabel} nextActionForStage={nextActionForStage} trainingStatuses={TRAINING_STATUSES} medicalStatuses={MEDICAL_STATUSES}/></div></div></section>;
}
function MemberList({rows,trashed=[],update,review,edit,manageAdmin,isRootAdmin,deleteMember,restoreMember,purgeMember,saving,search,setSearch,initialTypeFilter=null}) {
  const {lang}=useLanguage();
  const roleNames=MEMBER_ROLE_NAMES;
  const [typeFilter,setTypeFilter]=useListMemoryState('admin-members-type','all');
  // 佇列「待審核會員申請」查看全部帶入待審篩選。
  useEffect(()=>{if(initialTypeFilter)setTypeFilter(initialTypeFilter);},[initialTypeFilter,setTypeFilter]);
  const activeFilter=MEMBER_TYPE_FILTERS.find(item=>item.key===typeFilter)||MEMBER_TYPE_FILTERS[0];
  const visibleRows=rows.filter(activeFilter.match);
  const pending=visibleRows.filter(row=>!row.role).length;
  const keyword=(search||'').trim().toLowerCase();
  const trashedRows=manageAdmin?trashed.filter(row=>!keyword||[row.display_name,row.email].some(value=>String(value||'').toLowerCase().includes(keyword))):[];
  return <><section className={styles.panel}>
    <div className={`${styles.listToolbar} ${styles.filterToolbar}`}><SearchBar value={search} onChange={setSearch} placeholder="搜尋會員、Email、會員類型或所屬仲介"/><div className={styles.quickFilters} role="group" aria-label={pickLang(lang, '會員類型快速篩選', 'Quick filter by member type')}>{MEMBER_TYPE_FILTERS.map(item=>{const count=rows.filter(item.match).length;return <button type="button" key={item.key} className={`${styles.quickChip} ${typeFilter===item.key?styles.quickChipActive:''}`} aria-pressed={typeFilter===item.key} onClick={()=>setTypeFilter(item.key)}>{lang==='en'?item.en:item.zh}<small>{count}</small></button>;})}</div><p className={styles.panelDescription}>仲介類型會員是仲介機構員工：台灣機構員工稱為「業務」，菲律賓機構員工稱為「Staff」。管理者將會員綁定所屬機構後，該機構可有多位員工帳號。</p><span className={styles.rowCount}>{pending?`${pending} 筆待審 · `:''}{visibleRows.length} 個會員帳號</span></div>
    {visibleRows.length?<><div className={`${styles.tableWrap} ${styles.desktopRecordTable}`}><table><thead><tr><th>會員</th><th>登入 Email</th><th>申請類型</th><th>會員類型</th><th>所屬仲介</th><th>狀態</th><th>最後登入</th><th>操作</th></tr></thead><tbody>{visibleRows.map(row=><tr key={row.id}>
      <td><strong>{row.display_name}</strong></td><td>{row.email||'LINE 登入'}</td><td>{roleNames[row.requested_role]||'—'}</td><td>{memberTypeLabel(row)}</td>
      <td>{memberUnitLabel(row)}</td><td><MemberStatus row={row}/></td><td>{row.last_login_at?new Date(row.last_login_at).toLocaleString(localeFor(lang)):'—'}</td>
      <td><div className={styles.rowActions}>{(isRootAdmin||!(row.role==='system_admin'||row.admin_scope==='system'))&&<button className={styles.smallButton} onClick={()=>edit(row)}>編輯資料</button>}{manageAdmin&&(isRootAdmin||!(row.role==='system_admin'||row.admin_scope==='system'))&&<button className={styles.smallButton} onClick={()=>edit({...row,modalType:'member-admin-scope'})}>管理權限</button>}{manageAdmin&&(isRootAdmin||!(row.role==='system_admin'||row.admin_scope==='system'))&&<button className={styles.smallButton} onClick={()=>review(row)}>{row.role?'變更類型':'審核／指派'}</button>}{(isRootAdmin||!(row.role==='system_admin'||row.admin_scope==='system'))&&<button className={styles.smallButton} onClick={()=>update({type:'member',id:row.id,active:!row.active})}>{lang==='en'?(row.active?'Deactivate account':'Activate account'):(row.active?'停用帳號':'啟用帳號')}</button>}{manageAdmin&&!row.protected_admin&&<button className={styles.smallButton} disabled={saving} onClick={()=>deleteMember(row)}>刪除帳號</button>}</div></td>
    </tr>)}</tbody></table></div><ul className={styles.mobileRecords}>{visibleRows.map(row=><li className={styles.mobileRecordItem} key={`mobile-${row.id}`}><details className={styles.mobileRecordCard}>
      <summary className={styles.mobileRecordSummary}><span className={styles.mobileRecordHeader}><span className={styles.mobileRecordName}>{row.display_name}</span><MemberStatus row={row}/><span aria-hidden="true" className={styles.mobileDisclosureIcon}>⌄</span></span>
        <span className={styles.mobileRecordDetails}><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>登入 Email</span><span className={styles.mobileRecordValue}>{row.email||'LINE 登入'}</span></span><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>申請類型</span><span className={styles.mobileRecordValue}>{roleNames[row.requested_role]||'—'}</span></span><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>最後登入</span><span className={styles.mobileRecordValue}>{row.last_login_at?new Date(row.last_login_at).toLocaleString(localeFor(lang)):'—'}</span></span><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>會員類型</span><span className={styles.mobileRecordValue}>{memberTypeLabel(row)}</span></span><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>所屬仲介</span><span className={styles.mobileRecordValue}>{memberUnitLabel(row)}</span></span></span>
      </summary>
      <div className={styles.mobileRecordActions}>{(isRootAdmin||!(row.role==='system_admin'||row.admin_scope==='system'))&&<button className={styles.smallButton} onClick={()=>edit(row)}>編輯資料</button>}{manageAdmin&&(isRootAdmin||!(row.role==='system_admin'||row.admin_scope==='system'))&&<button className={styles.smallButton} onClick={()=>edit({...row,modalType:'member-admin-scope'})}>管理權限</button>}{manageAdmin&&(isRootAdmin||!(row.role==='system_admin'||row.admin_scope==='system'))&&<button className={styles.smallButton} onClick={()=>review(row)}>{row.role?'變更類型':'審核／指派'}</button>}{(isRootAdmin||!(row.role==='system_admin'||row.admin_scope==='system'))&&<button className={styles.smallButton} onClick={()=>update({type:'member',id:row.id,active:!row.active})}>{lang==='en'?(row.active?'Deactivate account':'Activate account'):(row.active?'停用帳號':'啟用帳號')}</button>}{manageAdmin&&!row.protected_admin&&<button className={styles.smallButton} disabled={saving} onClick={()=>deleteMember(row)}>刪除帳號</button>}</div>
    </details></li>)}</ul></>:(search.trim()||typeFilter!=='all')?<Empty title="找不到符合的會員帳號" text="請調整關鍵字或清除篩選。" action="清除全部篩選" onClick={()=>{setSearch('');setTypeFilter('all');}}/>:<Empty title="尚無一般會員帳號" text="會員登入並申請類型後會列於此，管理者可審核並指派所屬仲介。"/>}
  </section>
  {trashedRows.length>0&&<section className={styles.panel}><div className={styles.panelHeader}><div><h2>已刪除帳號</h2><p>這些帳號已停止登入，資料（履歷、文件、進度）都還保留。可以還原，或永久刪除；永久刪除後無法復原。</p></div><span className={styles.rowCount}>{trashedRows.length}</span></div><div className={`${styles.tableWrap} ${styles.desktopRecordTable}`}><table><thead><tr><th>會員</th><th>登入 Email</th><th>會員類型</th><th>刪除時間</th><th>操作</th></tr></thead><tbody>{trashedRows.map(row=><tr key={row.id}><td><strong>{row.display_name}</strong></td><td>{row.email||'LINE 登入'}</td><td>{memberTypeLabel(row)}</td><td>{new Date(row.deleted_at).toLocaleString(localeFor(lang))}</td><td><div className={styles.rowActions}><button className={styles.smallButton} disabled={saving} onClick={()=>restoreMember(row)}>還原</button>{!row.protected_admin&&<button className={styles.smallButton} style={{color:'#b42318',borderColor:'#f1c0bb'}} disabled={saving} onClick={()=>purgeMember(row)}>永久刪除</button>}</div></td></tr>)}</tbody></table></div><ul className={styles.mobileRecords}>{trashedRows.map(row=><li className={styles.mobileRecordItem} key={`deleted-mobile-${row.id}`}><details className={styles.mobileRecordCard}>
    <summary className={styles.mobileRecordSummary}><span className={styles.mobileRecordHeader}><span className={styles.mobileRecordName}>{row.display_name}</span><span className={styles.deletedTag}>已刪除</span><span aria-hidden="true" className={styles.mobileDisclosureIcon}>⌄</span></span>
      <span className={styles.mobileRecordDetails}><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>登入 Email</span><span className={styles.mobileRecordValue}>{row.email||'LINE 登入'}</span></span><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>會員類型</span><span className={styles.mobileRecordValue}>{memberTypeLabel(row)}</span></span><span className={styles.mobileRecordField}><span className={styles.mobileRecordLabel}>刪除時間</span><span className={styles.mobileRecordValue}>{new Date(row.deleted_at).toLocaleString(localeFor(lang))}</span></span></span>
    </summary>
    <div className={styles.mobileRecordActions}><button className={styles.smallButton} disabled={saving} onClick={()=>restoreMember(row)}>還原</button>{!row.protected_admin&&<button className={styles.smallButton} style={{color:'#b42318',borderColor:'#f1c0bb'}} disabled={saving} onClick={()=>purgeMember(row)}>永久刪除</button>}</div>
  </details></li>)}</ul></section>}</>;
}
function MemberStatus({row}) {return <span className={`${styles.status} ${!row.role?styles.statusWarn:row.active?styles.statusOpen:styles.statusNeutral}`}>{memberStatusLabel(row)}</span>}
function Status({value,options}) {return <span className={`${styles.status} ${value==='closed'||value==='done'||value==='active'||value==='approved'?styles.statusOpen:value==='returned'?styles.statusDanger:value==='blocked'||value==='on_hold'?styles.statusWarn:styles.statusNeutral}`}>{statusLabel(value,options)}</span>}
function Empty({title,text,action,onClick}) {return <div className={styles.empty}><span><ClipboardList size={21}/></span><strong>{title}</strong><p>{text}</p>{action&&<button type="button" className={styles.primaryButton} onClick={onClick}>{!action.startsWith('清除')&&<Plus size={16}/>}{action}</button>}</div>}

function EntryModal({type,data,record,defaultCaseId,isRootAdmin,close,submit,saving}) {
  const dialogRef=useRef(null);
  const handleDialogKeyDown=useHrDialog(dialogRef,close);
  const [memberRole,setMemberRole]=useState(record?.role||record?.requested_role||'worker');
  const [memberTarget,setMemberTarget]=useState(record?.worker_id||record?.employer_id||record?.agency_id||(record?.requested_role==='agency'?record?.requested_agency_id:'')||'');
  const [memberAgencyId,setMemberAgencyId]=useState(record?.worker_agency_id||record?.employer_agency_id||record?.requested_agency_id||record?.agency_id||'');
  const requestInfo=readRequestInfo(record?.requested_info);
  const requestedNewAgency=type==='member-role'&&!record?.role&&!record?.requested_agency_id&&record?.requested_role==='agency'?requestInfo?.newAgency:null;
  const [createFromRequest,setCreateFromRequest]=useState(!!requestedNewAgency);
  const [memberEmployerType,setMemberEmployerType]=useState('home_care');
  const [memberTrainingCenterId,setMemberTrainingCenterId]=useState(String(record?.training_center_id||'self'));
  const trainingCenterOptions=(data.members||[]).filter(x=>x.role==='training_center'&&!x.training_center_id&&x.active&&Number(x.id)!==Number(record?.id)).map(x=>[x.id,x.display_name||`訓練中心 #${x.id}`]);
  const [caseEmployerId,setCaseEmployerId]=useState('');
  const assignedWorkerIds=new Set((data.members||[]).filter(x=>x.role==='worker'&&Number(x.id)!==Number(record?.id)).map(x=>Number(x.worker_id)));
  const assignedEmployerIds=new Set((data.members||[]).filter(x=>x.role==='employer'&&Number(x.id)!==Number(record?.id)).map(x=>Number(x.employer_id)));
  const memberAgencies=(data.agencies||[]).filter(x=>x.active&&x.agency_type===(memberRole==='worker'?'philippines':'taiwan'));
  const reviewAgencies=(data.agencies||[]).filter(x=>x.active&&(!['worker','employer'].includes(memberRole)||x.agency_type===(memberRole==='worker'?'philippines':'taiwan')));
  const memberTargets=memberRole==='worker'?(data.workers||[]).filter(x=>x.status==='active'&&(!assignedWorkerIds.has(Number(x.id))||Number(x.id)===Number(record?.worker_id))&&memberAgencyId&&(!x.agency_id||Number(x.agency_id)===Number(memberAgencyId))).map(x=>[x.id,x.name]):memberRole==='employer'?(data.employers||[]).filter(x=>x.status==='active'&&(!assignedEmployerIds.has(Number(x.id))||Number(x.id)===Number(record?.employer_id))&&memberAgencyId&&(!x.agency_id||Number(x.agency_id)===Number(memberAgencyId))).map(x=>[x.id,x.name]):(data.agencies||[]).filter(x=>x.active).map(x=>[x.id,x.name]);
  const caseWorkerIds=new Set((data.members||[]).filter(member=>member.role==='worker'&&member.active&&member.worker_id).map(member=>Number(member.worker_id)));
  const caseWorkers=(data.workers||[]).filter(worker=>worker.status==='active'&&(data.role!=='admin'||caseWorkerIds.has(Number(worker.id)))).map(worker=>[worker.id,worker.name]);
  // 帳號綁定防分裂（第 8 項）：審核工作者時列同仲介未綁定既有 worker，電話相同只提示、不自動選。
  const bindCandidates=memberRole==='worker'&&memberAgencyId?bindingCandidates((data.workers||[]).filter(x=>Number(x.agency_id)===Number(memberAgencyId)).map(x=>({...x,bound_member_id:assignedWorkerIds.has(Number(x.id))?1:null})),{phone:requestInfo?.phone||'',name:record?.display_name||''}):[];
  const labels={employer:'雇主',worker:'工作者',agency:'仲介機構',member:'會員帳號','member-role':'會員類型','member-profile':'會員資料','member-admin-scope':'管理者權限',case:'案件',task:'工作待辦',requirement:'文件要求',submission:'文件收件'};
  const title=type==='submission'?'上傳文件':`${record?'編輯':'新增'}${labels[type]}`;
  async function handle(event) {event.preventDefault();const form=new FormData(event.currentTarget);const value=Object.fromEntries(form.entries());if(type==='submission'){const upload=new FormData();upload.set('requirementId',String(record.id));upload.set('file',form.get('file'));upload.set('note',value.note||'');await submit(upload);return}const payload={type,...value};if(type==='worker')payload.resumeProfile={...(record?.resume_profile||{}),gender:value.gender};if(type==='member-role'){payload.type='member';payload.agencyId=Number(value.agencyId);payload.createAgencyFromRequest=requestedNewAgency&&createFromRequest&&value.role==='agency';payload.trainingCenterId=value.role==='training_center'&&value.trainingCenterId&&value.trainingCenterId!=='self'?Number(value.trainingCenterId):null;payload.bindWorkerId=value.role==='worker'&&value.bindWorkerId?Number(value.bindWorkerId):null}if(type==='case'){payload.employerId=value.employerId;payload.workerId=value.workerId;payload.assignedMemberId=value.assignedMemberId||null;payload.expectedStartDate=value.expectedStartDate||''}if(type==='task'){payload.caseId=value.caseId;payload.dueDate=value.dueDate||''}if(type==='requirement'){payload.caseId=value.caseId;payload.required=form.has('required');payload.entryGate=form.has('entryGate')}await submit(payload)}
  return <div className={styles.modalBackdrop} onMouseDown={event=>{if(event.target===event.currentTarget)close()}}><form ref={dialogRef} tabIndex={-1} onKeyDown={handleDialogKeyDown} className={styles.modal} onSubmit={handle} autoComplete="off" role="dialog" aria-modal="true" aria-labelledby="entry-modal-title"><div className={styles.modalHeader}><div><span className={styles.kicker}>人力仲介資料</span><h2 id="entry-modal-title">{title}</h2>{(type==='member'||type==='member-role')&&memberRole==='agency'&&<p className={styles.formHint}>此會員是所屬仲介機構的員工，可有多個員工帳號；台灣仲介公司員工為「台灣仲介」、菲律賓仲介公司員工為「菲律賓仲介」。</p>}</div><button type="button" className={styles.iconButton} onClick={close} aria-label="關閉"><X size={18}/></button></div>
    {type==='employer'&&<><Field name="name" label="雇主名稱" required defaultValue={record?.name}/><div className={styles.formGrid}><SelectField name="employerType" label="雇主類型" defaultValue={record?.employer_type||'other'} options={[[ 'domestic_helper','家庭幫傭'],['home_care','家庭看護'],['nursing_home','安養機構'],['factory','工廠'],['other','其他']]}/><SelectField name="agencyId" label="所屬台灣仲介" defaultValue={record?.agency_id||''} options={[[ '', '未指定'],...(data.agencies||[]).filter(x=>x.agency_type==='taiwan'&&x.active).map(x=>[x.id,x.name])]}/><PersonNameFields name="contactName" label="聯絡人" value={record?.contact_name||''} className={styles.field} key={`contact-${record?.id||'new'}`}/><Field name="phone" label="聯絡電話" defaultValue={record?.phone}/><Field name="email" label={record?'登入 Email（同步會員帳號）':'登入 Email（必填，同步建立會員帳號）'} type="email" required defaultValue={record?.email}/>{!record&&<Field name="password" label="初始密碼（至少 10 字元）" type="password" required autoComplete="new-password"/>}<Field name="address" label="地址" defaultValue={record?.address}/></div><Field name="notes" label="備註" multiline defaultValue={record?.notes}/></>}
    {type==='worker'&&<><div className={styles.formGrid}><PersonNameFields name="name" label="姓名" required value={record?.name||''} className={styles.field} key={`worker-${record?.id||'new'}`}/><Field name="nationality" label="國籍" defaultValue={record?.nationality}/><SelectField name="agencyId" label="所屬菲律賓仲介" defaultValue={record?.agency_id||''} options={[[ '', '未指定'],...(data.agencies||[]).filter(x=>x.agency_type==='philippines'&&x.active).map(x=>[x.id,x.name])]}/><Field name="phone" label="聯絡電話" defaultValue={record?.phone}/><Field name="email" label={record?'登入 Email（同步會員帳號）':'登入 Email（必填，同步建立會員帳號）'} type="email" required defaultValue={record?.email}/>{!record&&<Field name="password" label="初始密碼（至少 10 字元）" type="password" required autoComplete="new-password"/>}<SelectField name="jobPreference" label="工作意向" required defaultValue={record?.job_preference||''} options={[[ '家庭幫傭','家庭幫傭'],['家庭看護','家庭看護'],['工廠技術工','工廠技術工'],['農工','農工'],['機構看護工','機構看護工']]}/><SelectField name="gender" label="性別" required defaultValue={record?.resume_profile?.gender||''} options={[[ 'male','Male'],['female','Female']]}/></div><Field name="notes" label="備註" multiline defaultValue={record?.notes}/><p className={styles.formHint}>請只填寫辦件必要資料，不要在備註放入護照號碼、銀行或醫療等敏感資訊。</p></>}
    {type==='agency'&&<><Field name="name" label="仲介名稱" required defaultValue={record?.name}/><SelectField name="agencyType" label="仲介類型" defaultValue={record?.agency_type||'taiwan'} options={[[ 'taiwan','台灣仲介'],['philippines','菲律賓仲介']]}/><Field name="country" label="國家／地區" defaultValue={record?.country||''}/></>}
    {type==='member'&&<><div className={styles.formGrid}><PersonNameFields name="name" label="會員名稱" required className={styles.field} key="member-new"/><Field name="email" label="登入 Email" type="email" required/><Field name="password" label="初始密碼（至少 10 字元）" type="password" required/><Field name="lineUserId" label="LINE User ID（選填）" autoComplete="new-password"/></div><SelectField name="role" label="會員類型" value={memberRole} onChange={event=>{setMemberRole(event.target.value);setMemberAgencyId('');setMemberTarget('')}} options={[[ 'worker','工作者'],['employer','雇主'],['agency','仲介'],['training_center','訓練中心'],...(isRootAdmin?[['system_admin','系統管理者']]:[])]}/>{memberRole==='worker'||memberRole==='employer'?<><SelectField name="agencyId" label={memberRole==='worker'?'所屬菲律賓仲介':'所屬台灣仲介'} required value={memberAgencyId} onChange={event=>setMemberAgencyId(event.target.value)} options={memberAgencies.map(x=>[x.id,x.name])}/>{memberRole==='worker'?<div className={styles.formGrid}><Field name="nationality" label="國籍" defaultValue="菲律賓"/><SelectField name="jobPreference" label="工作意向" required options={[[ '家庭幫傭','家庭幫傭'],['家庭看護','家庭看護'],['機構看護工','機構看護工'],['工廠技術工','工廠技術工'],['農工','農工']]}/><SelectField name="gender" label="性別" required options={[[ 'male','Male'],['female','Female']]}/></div>:<SelectField name="employerType" label="雇主類型" value={memberEmployerType} onChange={event=>setMemberEmployerType(event.target.value)} options={[[ 'home_care','家庭看護'],['factory','工廠'],['domestic_helper','家庭幫傭'],['nursing_home','安養機構'],['other','其他']]}/>}</>:memberRole==='agency'?<SelectField name="targetId" label="所屬仲介" required value={memberTarget} onChange={event=>setMemberTarget(event.target.value)} options={memberTargets}/>:null}{memberRole==='system_admin'?<p className={styles.formHint}>系統管理者擁有全站最高權限，不需綁定仲介；僅 ENV 綁定的 LINE 最高管理者可新增或管理系統管理者。</p>:memberRole==='training_center'?<p className={styles.formHint}>訓練中心會員不需指派所屬仲介。</p>:<p className={styles.formHint}>建立會員時會同步建立對應的{memberRole==='worker'?'工作者':'雇主'}資料並綁定所屬仲介。</p>}</>}
    {type==='member-role'&&<><p className={styles.formHint}>正在審核：{record?.display_name || `會員 #${record?.id}`}</p><p className={styles.formHint}>{record?.requested_role?`會員申請類型：${({worker:'工作者',employer:'雇主',agency:'仲介',training_center:'訓練中心'})[record.requested_role]}。`:'管理者可變更會員類型。'}系統管理者擁有全站最高權限且不需綁定仲介；只有 ENV 綁定的 LINE 最高管理者可指派此身分。{record?.requested_agency_name?` 會員申請的所屬仲介：${record.requested_agency_name}。`:''}</p><SelectField name="role" label="會員類型" required value={memberRole} onChange={event=>{setMemberRole(event.target.value);setMemberAgencyId('')}} options={[[ 'worker','工作者'],['employer','雇主'],['agency','仲介'],['training_center','訓練中心'],...(isRootAdmin?[['system_admin','系統管理者']]:[])]}/>{memberRole==='system_admin'?<p className={styles.formHint}>系統管理者不需所屬仲介，並擁有全站最高權限。</p>:memberRole==='training_center'?<><SelectField name="trainingCenterId" label="所屬訓練中心" value={memberTrainingCenterId} onChange={event=>setMemberTrainingCenterId(event.target.value)} options={[[ 'self', '新的訓練中心（本人自成一個中心）'],...trainingCenterOptions]}/><p className={styles.formHint}>選擇既有訓練中心後，這位會員會成為該中心的成員，與中心共用證照、老師、課程、班別與學員資料；不需所屬仲介。</p></>:<>{requestInfo?.phone&&memberRole!=='agency'&&<p className={styles.formHint}>申請人填寫的聯絡電話：{requestInfo.phone}</p>}{requestInfo&&memberRole==='agency'&&<div className={styles.formHint}><p><strong>申請人填寫的資料</strong></p><p>聯絡電話：{requestInfo.phone||'—'}</p>{requestInfo.newAgency&&<><p>申請新增仲介公司：{requestInfo.newAgency.name}</p><p>仲介類型：{requestInfo.newAgency.agencyType==='philippines'?'菲律賓仲介':'台灣仲介'}</p><p>統一編號／公司登記編號：{requestInfo.newAgency.businessId||'—'}</p><p>仲介許可證字號：{requestInfo.newAgency.licenseNo||'—'}</p></>}</div>}{requestedNewAgency&&memberRole==='agency'&&<label className={styles.checkField}><input type="checkbox" checked={createFromRequest} onChange={event=>setCreateFromRequest(event.target.checked)}/>依申請資料建立此仲介公司並綁定（申請人成為該公司的仲介管理者）</label>}{!(requestedNewAgency&&createFromRequest&&memberRole==='agency')&&<SelectField name="agencyId" label={memberRole==='worker'?'所屬菲律賓仲介':memberRole==='employer'?'所屬台灣仲介':'所屬仲介'} required value={memberAgencyId} onChange={event=>setMemberAgencyId(event.target.value)} options={reviewAgencies.map(x=>[x.id,x.name])}/>}{memberRole==='worker'&&memberAgencyId&&<><label className={styles.field}>綁定既有工作者資料（避免重複建檔）<select name="bindWorkerId" defaultValue=""><option value="">建立新工作者資料</option>{bindCandidates.map(x=><option key={x.id} value={x.id}>{x.name}{x.phone?` · ${x.phone}`:''}{x.phoneMatch?'（電話相同，請確認是否同一人）':x.nameMatch?'（姓名相同）':''}</option>)}</select></label><p className={styles.formHint}>{bindCandidates.length?'上方是同仲介、尚未綁定帳號的工作者；電話相同只是提示，請確認是同一人再選，選錯會把帳號綁到別人的資料。':'此仲介目前沒有未綁定的工作者資料，核准後會建立新資料。'}</p></>}<p className={styles.formHint}>核准後會員會直接綁定此仲介；工作者與雇主對應資料由系統建立，日後可在工作者／雇主頁面編輯。</p></>}</>}
    {type==='member-profile'&&<><div className={styles.formGrid}><PersonNameFields name="displayName" label="會員名稱" required value={record?.display_name||''} className={styles.field} key={`member-profile-${record?.id||'new'}`}/><Field name="email" label="登入 Email" type="email" defaultValue={record?.email||''}/><Field name="lineUserId" label="LINE User ID" autoComplete="new-password" defaultValue={record?.line_user_id||''}/><Field name="password" label="重設密碼（選填，至少 10 字元）" type="password" autoComplete="new-password"/></div><p className={styles.formHint}>LINE User ID 只填 LINE 提供的使用者 ID，請勿填登入 Email；Email 或 LINE User ID 至少要保留一項，密碼留空時會維持原設定。</p></>}
    {type==='member-admin-scope'&&<><SelectField name="adminScope" label="管理者權限" defaultValue={record?.admin_scope||'none'} options={[[ 'none','一般會員'],...(record?.role==='agency'?[['agency','仲介管理者']]:[]),...(isRootAdmin&&!['worker','employer'].includes(record?.role)?[['system','系統管理者']]:[])]}/>{['worker','employer','agency'].includes(record?.role)&&<SelectField name="agencyId" label={record.role==='worker'?'所屬菲律賓仲介':record.role==='employer'?'所屬台灣仲介':'所屬仲介機構（仲介管理者必填）'} required={record.role!=='agency'} value={memberAgencyId} onChange={event=>setMemberAgencyId(event.target.value)} options={[[ '', '請選擇仲介機構'],...(record.role==='worker'||record.role==='employer'?memberAgencies:(data.agencies||[]).filter(item=>item.active)).map(item=>[item.id,item.name])]}/>}<p className={styles.formHint}>變更工作者或雇主會員的仲介會同步更新其工作者／雇主資料；仲介管理者僅適用仲介會員。系統管理者權限只能由 ENV 綁定的 LINE 最高管理者設定。</p></>}
    {type==='case'&&<><div className={styles.formGrid}><SelectField name="employerId" label="雇主" required value={caseEmployerId} onChange={event=>setCaseEmployerId(event.target.value)} options={data.employers.filter(x=>x.status==='active').map(x=>[x.id,x.name])}/><SelectField name="workerId" label="工作者" required options={caseWorkers}/><SelectField name="assignedMemberId" label="所屬台灣仲介業務" options={[[ '', '不指定業務'],...(data.agencyContacts||[]).filter(member=>Number(member.agency_id)===Number(data.employers.find(x=>Number(x.id)===Number(caseEmployerId))?.agency_id)).map(member=>[member.id,`${member.agency_name} · ${member.display_name}`])]}/><SelectField name="jobType" label="職類" defaultValue={record?.job_type||''} options={CASE_JOB_TYPES}/><Field name="expectedStartDate" label="預計日期" type="date"/></div><Field name="notes" label="案件備註" multiline/><p className={styles.formHint}>工作者僅顯示已啟用的工作者會員；業務由雇主所屬台灣仲介會員擔任，未指定時案件仍歸屬仲介機構。</p></>}
    {type==='task'&&<><SelectField name="caseId" label="所屬案件" required defaultValue={defaultCaseId||''} options={data.cases.filter(x=>x.status!=='closed').map(x=>[x.id,`${x.case_number} · ${x.worker_name}`])}/><Field name="title" label="待辦事項" required/><div className={styles.formGrid}><SelectField name="category" label="分類" options={TASK_CATEGORIES}/><Field name="dueDate" label="期限" type="date"/></div><Field name="notes" label="說明" multiline/></>}
    {type==='requirement'&&<><SelectField name="workerId" label="所屬工作者" required options={data.workers.filter(x=>x.status!=='inactive').map(x=>[x.id,x.name])}/><Field name="name" label="文件名稱" required/><label className={styles.checkField}><input type="checkbox" name="required" defaultChecked/>必要文件</label><label className={styles.checkField}><input type="checkbox" name="entryGate"/>啟動體檢／訓練前必須核准</label><p className={styles.formHint}>護照資料頁與 PSA 出生證明是預設前置文件。這裡新增的文件可與體檢、訓練同步辦理。</p></>}
    {type==='submission'&&<><p className={styles.formHint}>案件：{record.case_number} · {record.worker_name}</p><p className={styles.formHint}>文件項目：{record.name}</p><div className={styles.field}><span>上傳文件</span><HrFilePicker name="file" required accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"/></div><Field name="note" label="收件備註" multiline/><p className={styles.formHint}>只接受 PDF、JPG、PNG，單檔上限 10 MB。審核與下載均會留下案件操作紀錄。</p></>}
    <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={close}>取消</button><button className={styles.primaryButton} disabled={saving}>{saving?'儲存中':'儲存'}</button></div>
  </form></div>;
}
function Field({name,label,type='text',required=false,multiline=false,value,onChange,defaultValue,autoComplete}) {const props=value!==undefined?{value,onChange}:{defaultValue};return <label className={styles.field}>{label}{multiline?<textarea name={name} rows="3" autoComplete={autoComplete} {...props}/>:<input name={name} type={type} required={required} maxLength={type==='email'?254:500} autoComplete={autoComplete} {...props}/>}</label>}
function SelectField({name,label,options,required=false,value,onChange,defaultValue}) {return <label className={styles.field}>{label}<select name={name} required={required} {...(value!==undefined?{value,onChange}:{defaultValue})}><option value="">請選擇</option>{options.map(([value,text])=><option key={value||'none'} value={value}>{text}</option>)}</select></label>}

function CaseDrawer({item,data,close,update,addTask,addSubmission,openChat,saving,remove,revertHire}) {
  const {lang}=useLanguage();
  const canRevertHire=!!revertHire&&(data.orderCandidates||[]).some(candidate=>Number(candidate.case_id)===Number(item.id)&&candidate.status==='passed');
  const dialogRef=useRef(null);
  const handleDialogKeyDown=useHrDialog(dialogRef,close);
  const [status,setStatus]=useState(item.status),[assignedMember,setAssignedMember]=useState(item.assigned_member_id||''),[date,setDate]=useState(item.expected_start_date?.slice(0,10)||''),[notes,setNotes]=useState(item.notes||'');
  const tasks=data.tasks.filter(task=>Number(task.case_id)===Number(item.id));
  const requirements=(data.requirements||[]).filter(requirement=>Number(requirement.worker_id)===Number(item.worker_id));
  const applicationSteps=visibleSteps((data.applicationSteps||[]).filter(step=>Number(step.case_id)===Number(item.id)));
  const activities=data.activity.filter(event=>Number(event.case_id)===Number(item.id)).slice(0,12);
  const pendingDocuments=requirements.filter(requirement=>requirement.status==='submitted').length;
  const missingDocuments=requirements.filter(requirement=>requirement.required&&requirement.applicable&&requirement.status==='missing').length;
  const incompleteStep=applicationSteps.find(step=>!step.completed_on);
  const nextStep=item.status!=='open'?'先確認案件狀態並恢復處理':pendingDocuments?`審核 ${pendingDocuments} 份待審文件`:missingDocuments?`收取 ${missingDocuments} 份必要文件`:incompleteStep?`完成申請程序：${incompleteStep.label}`:nextActionForStage(item.stage)||'查看案件待辦並更新進度';
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
  useEffect(()=>{setStatus(item.status);setAssignedMember(item.assigned_member_id||'');setDate(item.expected_start_date?.slice(0,10)||'');setNotes(item.notes||'')},[item]);
  const memberOptions=(data.agencyContacts||[]).filter(member=>Number(member.agency_id)===Number(item.employer_agency_id));
  // 抽屜動作化（第二輪第 11 項）：文件就地審核／上傳（沿用文件審核頁同一支 review API
  // 與上傳 modal）、聊天與入境文件入口、區塊錨點；危險動作移到最底部。
  const [returningId,setReturningId]=useState(null);
  const [returnReason,setReturnReason]=useState('');
  const jumpTo=id=>document.getElementById(id)?.scrollIntoView({behavior:'smooth',block:'start'});
  const openCaseChat=async()=>{
    try{
      const response=await fetch('/api/hr/chat',{cache:'no-store'});
      const body=response.ok?await response.json():{};
      const room=(body.rooms||[]).find(row=>row.roomType==='case'&&row.caseNumber===item.case_number);
      openChat(room?.id??null);
    }catch{openChat(null);}
  };
  // 申請程序可編（第三輪第 14 項）：沿用既有 application-step(s) API 與負責方權限
  // （canManageStep：管理員全部可編、其他角色依 STEP_OWNERS，後端同一套把關不放寬）；
  // 台灣事項隱藏規則不變（visibleSteps，actual_entry 無負責方、照常可登錄）。
  // update() 儲存後 load() 刷新，抽屜步驟／下一步即時更新，不必換頁。
  const [stepSaving,setStepSaving]=useState('');
  const saveApplicationStep=async(event,step)=>{
    event.preventDefault();const form=new FormData(event.currentTarget);
    setStepSaving(`${step.case_id}:${step.step_key}`);
    try{await update({type:'application-step',caseId:step.case_id,stepKey:step.step_key,startedOn:form.get('startedOn'),completedOn:form.get('completedOn'),note:form.get('note'),detail:form.get('detail')??undefined});}
    finally{setStepSaving('');}
  };
  const saveApplicationSteps=async entries=>{
    if(!entries.length)return false;
    setStepSaving(`batch:${item.id}`);
    try{return await update({type:'application-steps',caseId:item.id,steps:entries.map(entry=>({stepKey:entry.stepKey,startedOn:entry.startedOn,completedOn:entry.completedOn,note:entry.note,detail:entry.detail}))});}
    finally{setStepSaving('');}
  };
  return <div className={styles.drawerBackdrop} onMouseDown={event=>{if(event.target===event.currentTarget)close()}}><aside ref={dialogRef} tabIndex={-1} onKeyDown={handleDialogKeyDown} className={styles.drawer} role="dialog" aria-modal="true" aria-labelledby="case-drawer-title"><div className={styles.drawerHeader}><div><span className={styles.kicker}>案件工作區</span><h2 id="case-drawer-title">{item.case_number}</h2></div><div className={styles.rowActions}><button className={styles.iconButton} onClick={close} aria-label="關閉"><X size={18}/></button></div></div><div className={styles.drawerScroll}><div className={styles.casePeople}><div><small>工作者</small><strong>{item.worker_name}</strong></div><div><small>雇主</small><strong>{item.employer_name}</strong></div><div><small>案件類型</small><strong>{item.job_type || '—'}</strong></div></div><section className={styles.caseNextStep} aria-label="案件目前狀態與下一步"><strong>目前階段：{stageLabel(item.stage)}｜整體狀態：{statusLabel(item.status,CASE_STATUSES)}</strong><span>下一步：{nextStep}</span></section><nav className={styles.drawerAnchors} aria-label="案件區塊">{[['drawer-basic','案件資料'],['drawer-documents','文件進度'],['drawer-process','申請程序'],['drawer-tasks','工作待辦'],['drawer-activity','案件活動']].map(([id,label])=><button key={id} type="button" onClick={()=>jumpTo(id)}>{label}</button>)}</nav><div className={styles.drawerEntryActions}><button type="button" className={styles.smallButton} onClick={openCaseChat}>開啟案件聊天</button><HrWorkerDocumentsZipLink workerId={item.worker_id} variant="entry" className={styles.smallButton}/></div><div className={styles.caseTimeline} aria-label="案件進度時間軸"><h3>案件進度</h3><ol>{STAGES.map(([key,label])=>{const currentIndex=STAGES.findIndex(([stage])=>stage===item.stage);const index=STAGES.findIndex(([stage])=>stage===key);return <li key={key} className={index<currentIndex?styles.timelineDone:index===currentIndex?styles.timelineCurrent:''}><span>{index<currentIndex?'✓':index+1}</span>{label}</li>})}</ol></div><div id="drawer-basic" className={styles.formGrid}><div className={styles.stageReadOnly}><small>目前階段（依文件、訓練、OEC／簽證與抵台進度）</small><strong>{stageLabel(item.stage)}</strong></div><SelectField name="status" label="案件狀態" options={CASE_STATUSES} value={status} onChange={event=>setStatus(event.target.value)}/><SelectField name="assignedMemberId" label="負責業務" options={[[ '', '不指定業務'],...memberOptions.map(x=>[x.id,x.display_name])]} value={assignedMember} onChange={event=>setAssignedMember(event.target.value)}/><Field name="expected" label="預計日期" type="date" value={date} onChange={event=>setDate(event.target.value)}/></div><label className={styles.field}>案件備註<textarea rows="4" value={notes} onChange={event=>setNotes(event.target.value)}/></label><div className={styles.drawerSaveBar}><button className={styles.primaryButton} disabled={saving} onClick={()=>update({type:'case',id:item.id,status,assignedMemberId:assignedMember,expectedStartDate:date,notes})}>儲存案件變更</button></div><div id="drawer-documents" className={styles.drawerSection}><div className={styles.drawerSectionHeader}><div><h3>文件進度</h3><p>{pendingDocuments} 份待審 · {missingDocuments} 份必要文件待收</p></div></div>{requirements.length?requirements.map(requirement=><Fragment key={requirement.id}><div className={`${styles.drawerTask} ${requirement.status==='approved'?styles.drawerTaskApproved:requirement.status==='returned'?styles.drawerTaskReturned:''}`} key={requirement.id}><div><strong>{requirement.name}</strong><small>{requirement.latest_filename||'尚未收件'}{requirement.review_reason?` · ${requirement.review_reason}`:''}</small></div><Status value={requirement.status} options={[['missing','未收件'],['submitted','待審'],['approved','已核准'],['returned','退回補件']]}/></div>{returningId===requirement.id?<form className={styles.drawerReturnForm} onSubmit={async event=>{event.preventDefault();if(!returnReason.trim())return;const saved=await update({type:'review',submissionId:requirement.latest_submission_id,decision:'returned',reason:returnReason.trim()});if(saved){setReturningId(null);setReturnReason('');}}}><label>退回原因（工作者會看到）<textarea rows="2" maxLength={1000} required autoFocus value={returnReason} onChange={event=>setReturnReason(event.target.value)}/></label><div className={styles.rowActions}><button type="submit" className={styles.smallButton} disabled={saving}>確認退回</button><button type="button" className={styles.smallButton} onClick={()=>setReturningId(null)}>取消</button></div></form>:<div className={styles.drawerDocActions}>{requirement.latest_submission_id&&<a className={styles.smallButton} href={`/api/hr/documents/${requirement.latest_submission_id}?preview=1`} target="_blank" rel="noreferrer">檢視</a>}{requirement.status==='submitted'&&<><button type="button" className={styles.smallButton} disabled={saving} onClick={()=>update({type:'review',submissionId:requirement.latest_submission_id,decision:'approved',reason:''})}>核准文件</button><button type="button" className={styles.smallButton} disabled={saving} onClick={()=>{setReturningId(requirement.id);setReturnReason('');}}>退回補件</button></>}{requirement.status!=='approved'&&requirement.applicable&&addSubmission&&<button type="button" className={styles.smallButton} disabled={saving} onClick={()=>addSubmission(requirement)}>{requirement.status==='submitted'?'新增版本':'上傳文件'}</button>}</div>}</Fragment>):<p className={styles.muted}>此案件尚無文件要求。</p>}</div><div id="drawer-process" className={styles.drawerSection}><h3>申請程序</h3>{applicationSteps.length?<><PortalStyles/><div className="hr-member-shell hr-embedded"><HrProcessRoutes steps={applicationSteps} canEditStep={step=>canManageStep(data.role,data.agencyType,step.step_key)} stepSaving={stepSaving} onSave={saveApplicationStep} onSaveBatch={saveApplicationSteps}/></div></>:<p className={styles.muted}>此案件尚無申請程序。</p>}</div><div id="drawer-tasks" className={styles.drawerSection}><div className={styles.drawerSectionHeader}><div><h3>工作待辦</h3><p>{tasks.filter(task=>task.status!=='done').length} 項未完成</p></div><button className={styles.smallPrimary} onClick={addTask}><Plus size={15}/>新增</button></div>{tasks.length?tasks.map(task=><div className={styles.drawerTask} key={task.id}><div><strong>{task.title}</strong><small>{statusLabel(task.category,TASK_CATEGORIES)} · 期限 {dateLabel(task.due_date)}</small></div><select className={styles.inlineSelect} value={task.status} disabled={saving} onChange={event=>update({type:'task',id:task.id,status:event.target.value})}>{TASK_STATUSES.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></div>):<p className={styles.muted}>此案件尚無待辦事項。</p>}</div><div id="drawer-activity" className={styles.drawerSection}><h3>案件活動</h3>{activities.length?activities.map(event=><div className={styles.activityRow} key={event.id}><span className={styles.activityDot}/><div><strong>{event.action}</strong><small>{event.detail} · {event.actor_email}</small><time>{new Date(event.created_at).toLocaleString('zh-TW')}</time></div></div>):<p className={styles.muted}>尚無操作紀錄。</p>}</div>{(canRevertHire||remove)&&<div className={`${styles.drawerSection} ${styles.drawerDanger}`}><h3>危險動作</h3><div className={styles.rowActions}>{canRevertHire&&<button className={styles.smallButton} disabled={saving} onClick={()=>revertHire(item)}>{copyFor(HIRE_REVERT_TEXT,lang).button}</button>}{remove&&<button className={styles.smallButton} disabled={saving} onClick={()=>remove(item)}>刪除案件</button>}</div></div>}</div></aside></div>;
}
