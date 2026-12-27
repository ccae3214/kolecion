"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { PortalStyles } from '@/components/HrPortalStyles';
import HrAgencyWorkspaceTabs, { agencyWorkspaceTabs, agencyWorkspaceMoreTabs, focusOrderField } from '@/components/HrAgencyWorkspaceTabs';
import { resolveAdminAgencyTab } from '@/lib/hr-workspace-routes';
import { hrConfirm } from '@/components/HrConfirmDialog';
import { translateHrText } from '@/lib/hr-translations';
import { EMPTY_CARE_RECIPIENT, needsCareRecipient, careRecipientMissing, careRecipientMissingMessage, jobOrderExtrasError } from '@/lib/hr-employer-profile';
import { downloadWorkerResumePdf } from '@/lib/hr-resume-pdf-client';
import { clearFormDraft, formChanged, readFormDraft, writeFormDraft } from '@/lib/hr-form-draft';
import { adminAgencyCases } from '@/lib/hr-admin-agency-scope';
import styles from './HrAdminAgencyWorkspace.module.css';
import { postJsonIdempotent } from '@/lib/hr-idempotency-client';

const COPY = {
  zh: {
    taiwan: '台灣仲介工作區', philippines: '菲律賓仲介工作區',
    pick: '選擇仲介機構', pickHint: '所有操作都會以系統管理員身分記錄，並註明是代這間機構處理。',
    none: '目前沒有啟用中的這類仲介機構，請先到「仲介機構」新增或啟用。',
    banner: name => `系統管理員代辦中：${name}。以下操作都會同時寫入系統管理員操作紀錄與該機構的操作紀錄。`,
    overview: name => `${name}的所屬資料`,
    employers: n => `${n} 位雇主`, workers: n => `${n} 位工作者`, cases: n => `${n} 件案件`, members: n => `${n} 位機構成員`,
  },
  en: {
    taiwan: 'Taiwan agency workspace', philippines: 'Philippines agency workspace',
    pick: 'Select agency', pickHint: 'Every action is recorded under your system administrator account and marked as performed on behalf of this agency.',
    none: 'There is no active agency of this type yet. Add or enable one under “Agencies” first.',
    banner: name => `System administrator acting on behalf of ${name}. These actions are written to both the administrator audit log and this agency’s activity log.`,
    overview: name => `${name} overview`,
    employers: n => `${n} employers`, workers: n => `${n} workers`, cases: n => `${n} cases`, members: n => `${n} agency members`,
  },
};

// 新增工作者空白表單（國籍預設菲律賓）。
const blankAdminWorkerForm = () => ({ name: '', nationality: '菲律賓', phone: '', email: '', password: '', gender: 'female', jobPreference: '家庭看護', notes: '', resumeProfile: {} });

// 系統管理者專用：台灣／菲律賓各一個獨立工作區。仲介會員看不到這個入口，也不能用 agencyId 切換機構。
export default function HrAdminAgencyWorkspace({ data, type = 'taiwan' }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [agencyId, setAgencyId] = useState('');
  const [activeTab, setActiveTabState] = useState('start');
  // 代雇主操作（台灣工作區）：選定的雇主、需求單表單與編輯狀態，比照仲介成員端 HrMemberPortal。
  const [actEmployerId, setActEmployerIdState] = useState('');
  const [actShowLog, setActShowLog] = useState(false);
  const [orderForm, setOrderForm] = useState({ jobType: '家庭看護', headcount: 1, description: '', expectedStartDate: '', brokerMemberId: '', monthlySalary: '', workMonths: '', workDays: '', issueDate: '', careRecipient: { ...EMPTY_CARE_RECIPIENT } });
  const [orderEditForm, setOrderEditForm] = useState({ jobType: '', headcount: 1, description: '', expectedStartDate: '', brokerMemberId: '', monthlySalary: '', workMonths: '', workDays: '', issueDate: '', careRecipient: { ...EMPTY_CARE_RECIPIENT } });
  const [orderFormError, setOrderFormError] = useState(null);
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState(null);
  // 代操作雇主也記在 sessionStorage：建立／編輯／刪除後整頁重新整理，回到面板時還選著同一位雇主。
  const actEmployerStorageKey = `hr-agency-workspace-act-employer-${type}`;
  const setActEmployerId = value => { setActEmployerIdState(value); setActShowLog(false); try { sessionStorage.setItem(actEmployerStorageKey, value); } catch {} };
  // 記住工作區分頁與選的仲介：去工作者進度頁再返回時回到剛剛的分頁，不要跳回今天要推。
  // 舊版全攤分頁的記憶（documents／process／auditLog／basic／progressManage）現在收在「更多」裡，
  // resolveAdminAgencyTab 保留這些 id 照樣落在對應內容，認不得的才回今天要推。
  const tabStorageKey = `hr-agency-workspace-tab-${type}`;
  const setActiveTab = value => { setActiveTabState(value); try { sessionStorage.setItem(tabStorageKey, value); } catch {} };
  useEffect(() => { try { const saved = sessionStorage.getItem(tabStorageKey); if (saved) setActiveTabState(resolveAdminAgencyTab(saved, type)); const savedAgency = sessionStorage.getItem(`hr-agency-workspace-agency-${type}`); if (savedAgency) setAgencyId(savedAgency); const savedActEmployer = sessionStorage.getItem(`hr-agency-workspace-act-employer-${type}`); if (savedActEmployer) setActEmployerIdState(savedActEmployer); } catch {} }, [tabStorageKey, type]);
  const [editingEmployer, setEditingEmployer] = useState(null);
  const [employerForm, setEmployerForm] = useState({ name: '', employerType: 'home_care', contactName: '', phone: '', email: '', address: '', notes: '', employerProfile: {} });
  const [workerEditorOpen, setWorkerEditorOpen] = useState(false);
  const [editingWorker, setEditingWorker] = useState(null);
  const [workerForm, setWorkerForm] = useState(blankAdminWorkerForm);
  const [workerDraftRestored, setWorkerDraftRestored] = useState(false);
  const workerFormInitialRef = useRef(null);
  const [resumeLoading, setResumeLoading] = useState(false);
  const [workerSaving, setWorkerSaving] = useState(false);
  const [employerSaving, setEmployerSaving] = useState(false);
  const [stepSaving, setStepSaving] = useState('');
  const [operationMessage, setOperationMessage] = useState('');
  const [error, setError] = useState('');

  const isTaiwan = type === 'taiwan';
  const agencies = useMemo(() => (data?.agencies || []).filter(item => item.agency_type === type), [data?.agencies, type]);
  const agency = agencies.find(item => String(item.id) === String(agencyId));

  const own = useMemo(() => {
    if (!agencyId) return { employers: [], jobOrders: [], cases: [], workers: [], requirements: [], submissions: [], applicationSteps: [], certifications: [], members: [] };
    const employers = (data?.employers || []).filter(item => Number(item.agency_id) === Number(agencyId));
    const ids = new Set(employers.map(item => Number(item.id)));
    const workers = (data?.workers || []).filter(item => Number(item.agency_id) === Number(agencyId));
    const workerIds = new Set(workers.map(item => Number(item.id)));
    // 案件集合與仲介本人同一口徑（台灣仲介依案件負責仲介，不依雇主目前所屬仲介）。
    const cases = adminAgencyCases(data?.cases, { agencyId, agencyType: type, workerIds });
    const caseIds = new Set(cases.map(item => Number(item.id)));
    return {
      employers,
      jobOrders: (data?.jobOrders || []).filter(item => ids.has(Number(item.employer_id))),
      cases,
      workers,
      requirements: (data?.requirements || []).filter(item => workerIds.has(Number(item.worker_id)) || caseIds.has(Number(item.case_id))),
      submissions: (data?.submissions || []),
      applicationSteps: (data?.applicationSteps || []).filter(item => caseIds.has(Number(item.case_id))),
      certifications: (data?.certifications || []).filter(item => caseIds.has(Number(item.case_id))),
      members: (data?.members || []).filter(item => Number(item.agency_id) === Number(agencyId)),
      orderAgencies: data?.orderAgencies || [],
      orderRoutes: data?.orderRoutes || [],
      orderCandidates: data?.orderCandidates || [],
      // 「今天要處理」清單用的到期事項與待辦，依這間機構的工作者／案件過濾（與成員端同一份清單）。
      expiryReminders: (data?.expiryReminders || []).filter(item => workerIds.has(Number(item.workerId))),
      tasks: (data?.tasks || []).filter(item => caseIds.has(Number(item.case_id))),
    };
  }, [data, agencyId, type]);

  // 主導航比照成員端收斂（今天要推／需求與配對／雇主或工作者／更多）；
  // 文件／來台程序／進度管理（菲）／操作紀錄／機構資料收在「更多」頁。
  const tabs = agencyWorkspaceTabs({ agencyType: type, mode: 'admin' });
  const moreTabs = agencyWorkspaceMoreTabs({ agencyType: type, mode: 'admin' });

  async function refresh() {
    window.location.reload();
  }

  // 來台程序步驟編輯（第二輪第 16 項）：與成員端同一支 application-step API，
  // 管理員可編全部步驟（API canManageStep 對 admin 全開），不再唯讀、不用鑽工作者頁。
  async function saveApplicationStep(event, step) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setStepSaving(`${step.case_id}:${step.step_key}`); setError('');
    try {
      const response = await fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'application-step', caseId: step.case_id, stepKey: step.step_key, startedOn: form.get('startedOn'), completedOn: form.get('completedOn'), note: form.get('note'), detail: form.get('detail') ?? undefined }) });
      const resBody = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(resBody.error || '儲存申請程序失敗');
      setOperationMessage('申請程序已儲存。');
      await refresh();
    } catch (err) { setError(err.message); }
    finally { setStepSaving(''); }
  }

  // 多步一次儲存（第三輪第 9 項）：同案件勾選多步套同一日期。
  async function saveApplicationSteps(entries) {
    if (!entries.length) return false;
    const caseId = entries[0].step.case_id;
    setStepSaving(`batch:${caseId}`); setError('');
    try {
      const response = await fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'application-steps', caseId, steps: entries.map(entry => ({ stepKey: entry.stepKey, startedOn: entry.startedOn, completedOn: entry.completedOn, note: entry.note, detail: entry.detail })) }) });
      const resBody = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(resBody.error || '儲存申請程序失敗');
      setOperationMessage(`已一次儲存 ${resBody.updated || entries.length} 個步驟。`);
      await refresh();
      return true;
    } catch (err) { setError(err.message); return false; }
    finally { setStepSaving(''); }
  }

  async function updateCaseStatus(caseItem, status) {
    const response = await fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'case-status', id: caseItem.id, status, agencyId: agency.id }) });
    const resBody = await response.json();
    if (!response.ok) { setError(resBody.error || '更新案件狀態失敗'); return; }
    setOperationMessage('案件狀態已更新。');
    await refresh();
  }

  // hr-member-shell／header／card／workspace-tabs 等樣式定義在 PortalStyles，管理頁不會自動載入，必須自己掛上，否則整個工作區沒有 UI。
  const openWorker = worker => { window.location.href = `/hr/workers/${worker.id}`; };
  async function downloadResume(worker) {
    setResumeLoading(true); setError('');
    try { await downloadWorkerResumePdf(worker, lang); }
    catch (err) { setError(err.message || '履歷 PDF 產生失敗。'); }
    finally { setResumeLoading(false); }
  }
  // 草稿保存（第三輪第 15 項）：只存「新增工作者」、依機構分開；密碼不進草稿
  // （sanitizeDraft 剔除），重開還原時密碼要重打。編輯既有工作者不存草稿。
  const workerDraftKey = `admin-worker-new-${agencyId || 'none'}`;
  useEffect(() => {
    if (!workerEditorOpen || editingWorker) return;
    if (formChanged(workerForm, blankAdminWorkerForm())) writeFormDraft(workerDraftKey, workerForm);
    else clearFormDraft(workerDraftKey);
  }, [workerEditorOpen, editingWorker, workerForm, workerDraftKey]);
  // 關閉／點背景／取消：有未儲存內容先用站內確認框問（不用原生確認框）。
  async function requestCloseWorkerEditor() {
    if (workerSaving) return;
    const dirty = workerFormInitialRef.current && formChanged(workerForm, workerFormInitialRef.current);
    if (dirty) {
      const message = editingWorker ? '尚有未儲存內容，確定關閉？未儲存的修改將遺失。' : '尚有未儲存內容，確定關閉？草稿會保留，下次開啟新增工作者時自動還原。';
      if (!(await hrConfirm(translateHrText(message, lang), { lang, confirmLabel: translateHrText('關閉表單', lang) }))) return;
    }
    setWorkerEditorOpen(false); setEditingWorker(null); setWorkerDraftRestored(false);
  }
  function beginAddWorker() {
    const draft = readFormDraft(workerDraftKey);
    setEditingWorker(null);
    setWorkerDraftRestored(Boolean(draft));
    workerFormInitialRef.current = blankAdminWorkerForm();
    setWorkerForm(draft ? { ...blankAdminWorkerForm(), ...draft, password: '' } : blankAdminWorkerForm());
    setWorkerEditorOpen(true);
  }
  function beginEditWorker(worker) {
    const initialForm = { name: worker.name, nationality: worker.nationality || '菲律賓', phone: worker.phone || '', email: worker.email || '', password: '', gender: worker.resume_profile?.gender || 'female', jobPreference: worker.job_preference || '家庭看護', notes: worker.notes || '', resumeProfile: worker.resume_profile || {} };
    setEditingWorker(worker);
    setWorkerDraftRestored(false);
    workerFormInitialRef.current = initialForm;
    setWorkerForm(initialForm);
    setWorkerEditorOpen(true);
  }
  async function saveWorker(event) {
    event.preventDefault(); setWorkerSaving(true); setError('');
    try {
      const body = editingWorker
        ? { type: 'worker', id: editingWorker.id, agencyId: agency.id, name: workerForm.name, nationality: workerForm.nationality, phone: workerForm.phone, email: workerForm.email, jobPreference: workerForm.jobPreference, notes: workerForm.notes, resumeProfile: workerForm.resumeProfile }
        : { type: 'worker', agencyId: agency.id, name: workerForm.name, nationality: workerForm.nationality, phone: workerForm.phone, email: workerForm.email, password: workerForm.password, jobPreference: workerForm.jobPreference, notes: workerForm.notes, resumeProfile: { gender: workerForm.gender } };
      const response = editingWorker ? await fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) : await postJsonIdempotent('/api/hr', body);
      const resBody = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(resBody.error || '儲存工作者資料失敗');
      if (!editingWorker) clearFormDraft(workerDraftKey); // 送出成功清除草稿
      setWorkerEditorOpen(false); setEditingWorker(null); setWorkerDraftRestored(false); await refresh();
    } catch (err) { setError(err.message); } finally { setWorkerSaving(false); }
  }
  async function saveEmployer(event) {
    event.preventDefault(); if (!editingEmployer) return; setEmployerSaving(true); setError('');
    try {
      const response = await fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'employer', id: editingEmployer.id, agencyId: agency.id, ...employerForm }) });
      const resBody = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(resBody.error || '儲存雇主資料失敗');
      setEditingEmployer(null); await refresh();
    } catch (err) { setError(err.message); } finally { setEmployerSaving(false); }
  }
  // 開雇主編輯 modal（雇主資料列表與代雇主面板共用）。
  function beginEmployerEdit(record) {
    setEditingEmployer(record);
    setEmployerForm({ name: record.name, employerType: record.employer_type || 'home_care', contactName: record.contact_name || '', phone: record.phone || '', email: record.email || '', address: record.address || '', notes: record.notes || '', employerProfile: record.employer_profile || {} });
  }
  // 代雇主建立需求單：管理員不能走雇主／台灣仲介的 job-order（allow 不含 admin），走管理員既有的 job-order-admin-create。
  async function submitOrderForEmployer(event, employer) {
    event.preventDefault();
    const form = event.currentTarget;
    const careMissing = needsCareRecipient(orderForm.jobType) ? careRecipientMissing(orderForm.careRecipient) : [];
    if (careMissing.length) { setOrderFormError({ message: careRecipientMissingMessage(careMissing), fields: careMissing }); focusOrderField(form, careMissing[0]); return; }
    const orderError = jobOrderExtrasError({ jobType: orderForm.jobType, monthlySalary: orderForm.monthlySalary, workMonths: orderForm.workMonths, workDays: orderForm.workDays, issueDate: orderForm.issueDate, careRecipient: orderForm.careRecipient });
    if (orderError) { setOrderFormError({ message: orderError, fields: [] }); return; }
    setOrderFormError(null); setOrderSubmitting(true); setError('');
    try {
      const response = await postJsonIdempotent('/api/hr', { type: 'job-order-admin-create', employerId: Number(employer.id), jobType: orderForm.jobType, headcount: Number(orderForm.headcount), monthlySalary: orderForm.monthlySalary, workMonths: orderForm.workMonths, workDays: orderForm.workDays, issueDate: orderForm.issueDate, careRecipient: needsCareRecipient(orderForm.jobType) ? orderForm.careRecipient : {}, description: orderForm.description, expectedStartDate: orderForm.expectedStartDate, brokerMemberId: orderForm.brokerMemberId || null });
      const resBody = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(resBody.error || '建立需求單失敗');
      setOperationMessage(`已幫雇主「${employer.name}」建立需求單。`);
      await refresh();
      // 定位到該單選工區（第三輪第 5 項）：展開並捲到該需求單。
      if (resBody.id) window.dispatchEvent(new CustomEvent('hr:focus-matching-order', { detail: { orderId: Number(resBody.id) } }));
    } catch (err) { setOrderFormError({ message: err.message, fields: [] }); }
    finally { setOrderSubmitting(false); }
  }
  function editOrder(order) {
    const dispatch = (data.orderAgencies || []).find(item => Number(item.job_order_id) === Number(order.id));
    setOrderEditForm({ jobType: order.job_type, headcount: order.headcount, monthlySalary: order.monthly_salary ? String(order.monthly_salary) : '', workMonths: order.work_months != null ? String(order.work_months) : '', workDays: order.work_days != null ? String(order.work_days) : '', issueDate: order.issue_date ? String(order.issue_date).slice(0, 10) : '', careRecipient: { ...EMPTY_CARE_RECIPIENT, ...(order.care_recipient || {}) }, description: order.description || '', expectedStartDate: order.expected_start_date ? String(order.expected_start_date).slice(0, 10) : '', brokerMemberId: dispatch?.broker_member_id ? String(dispatch.broker_member_id) : '' });
    setEditingOrderId(Number(order.id));
  }
  // 代雇主編輯需求單：job-order-update 只開放雇主與台灣仲介，管理員走既有的 job-order-admin-update（不帶 status，狀態不變）。
  async function submitOrderEdit(event, order) {
    event.preventDefault();
    const orderError = jobOrderExtrasError({ jobType: orderEditForm.jobType, monthlySalary: orderEditForm.monthlySalary, workMonths: orderEditForm.workMonths, workDays: orderEditForm.workDays, issueDate: orderEditForm.issueDate, careRecipient: orderEditForm.careRecipient });
    if (orderError) { setError(orderError); return; }
    setOrderSubmitting(true); setError('');
    try {
      const response = await fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'job-order-admin-update', id: order.id, ...orderEditForm, careRecipient: needsCareRecipient(orderEditForm.jobType) ? orderEditForm.careRecipient : {}, headcount: Number(orderEditForm.headcount), brokerMemberId: orderEditForm.brokerMemberId || null }) });
      const resBody = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(resBody.error || '修改需求單失敗');
      setEditingOrderId(null);
      setOperationMessage('需求單已修改。');
      await refresh();
    } catch (err) { setError(err.message); }
    finally { setOrderSubmitting(false); }
  }
  // 刪除需求單：DELETE ?type=job-order 本來就開放系統管理員（orderAdmin）。
  async function deleteOrder(order) {
    if (!(await hrConfirm(translateHrText(`確定刪除需求單 #${order.id}？刪除後無法復原。`, lang), { lang, confirmLabel: translateHrText('刪除需求單', lang) }))) return;
    setError('');
    try {
      const response = await fetch(`/api/hr?id=${order.id}&type=job-order`, { method: 'DELETE' });
      const resBody = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(resBody.error || '刪除需求單失敗');
      if (Number(editingOrderId) === Number(order.id)) setEditingOrderId(null);
      setOperationMessage('已刪除需求單。');
      await refresh();
    } catch (err) { setError(err.message); }
  }
  async function toggleWorker(worker) {
    const response = await fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'worker', id: worker.id, status: worker.status === 'active' ? 'inactive' : 'active' }) });
    const resBody = await response.json().catch(() => ({}));
    if (!response.ok) { setError(resBody.error || '更新工作者狀態失敗'); return; }
    await refresh();
  }
  async function deleteWorker(worker) {
    if (!(await hrConfirm(translateHrText(`確定要移除工作者「${worker.name}」嗎？`, lang), { lang, confirmLabel: translateHrText('移除工作者', lang) }))) return;
    const response = await fetch(`/api/hr?id=${worker.id}`, { method: 'DELETE' });
    const resBody = await response.json().catch(() => ({}));
    if (!response.ok) { setError(resBody.error || '移除工作者失敗'); return; }
    await refresh();
  }
  const field = (label, key, form, setForm, props = {}) => (
    <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 700, color: '#425449' }}>{label}
      <input value={form[key] || ''} onChange={event => setForm(current => ({ ...current, [key]: event.target.value }))} style={{ minHeight: 40, padding: '8px 12px', borderRadius: 10, border: '1px solid #d3dfd8', font: 'inherit', fontWeight: 500 }} {...props} />
    </label>
  );

  return <><PortalStyles/><div className={`hr-member-shell ${styles.adminAgencyWorkspace}`}>
    <div className={`hr-member-header ${styles.agencyHeader}`}>
      <div className="hr-member-header-main">
        <div className="hr-member-avatar">{(agency?.name || (isTaiwan ? t.taiwan : t.philippines)).slice(0, 2)}</div>
        <div>
          <span>{isTaiwan ? 'TAIWAN AGENCY WORKSPACE' : 'PHILIPPINES AGENCY WORKSPACE'}</span>
          <h1>{agency?.name || (isTaiwan ? t.taiwan : t.philippines)}</h1>
          <p>{t.pickHint}</p>
        </div>
      </div>
      <div className="hr-member-header-actions">
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#fff', fontSize: 13, fontWeight: 700 }}>
          {t.pick}
          <select value={agencyId} onChange={event => { setAgencyId(event.target.value); try { sessionStorage.setItem(`hr-agency-workspace-agency-${type}`, event.target.value); } catch {} setActEmployerId(''); setEditingOrderId(null); setActiveTab('start'); }} style={{ minWidth: 0, minHeight: 38, padding: '6px 12px', borderRadius: 10, border: '1px solid #dce6df', background: '#fff', color: '#14231d', fontWeight: 600 }}>
            <option value="">{isTaiwan ? t.taiwan : t.philippines}</option>
            {agencies.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      </div>
    </div>

    <section className="hr-member-card" aria-label={isTaiwan ? t.taiwan : t.philippines}>
      {!agencies.length && <p className={styles.empty}>{t.none}</p>}
      {agency && <div className={styles.content}>
        {/* 分頁內容與仲介成員端共用 HrAgencyWorkspaceTabs；管理員差異（選機構、
            代操作 API、指定機構查詢）以 props 傳入，見該元件檔頭說明。 */}
        <HrAgencyWorkspaceTabs
          mode="admin"
          agencyType={type}
          agencyId={agency.id}
          data={{ role: 'agency', agencyType: type, agencyId: agency.id, ...own }}
          matchingData={data}
          activeTab={activeTab}
          onNavigate={setActiveTab}
          handlers={{
            refresh,
            editEmployer: beginEmployerEdit,
            caseStatus: updateCaseStatus,
            saveApplicationStep,
            saveApplicationSteps,
            stepSaving,
            openWorkerProfile: openWorker,
            openWorkerProgress: openWorker,
            downloadResume,
            resumeLoading,
            addWorker: beginAddWorker,
            editWorker: beginEditWorker,
            toggleWorker,
            deleteWorker,
            // 指定工作者：管理員直接送 job-order-candidate（成員端走 submitWorkflow 顯示訊息）。
            submitCandidate: async (route, workerId, notes) => {
              const response = await fetch('/api/hr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'job-order-candidate', routeId: route.id, workerId, notes, agencyId: agency.id }) });
              if (response.ok) { setError(''); setOperationMessage('已代菲律賓仲介指定工作者。'); await refresh(); }
              else { const resBody = await response.json().catch(() => ({})); setError(resBody.error || '指定工作者失敗'); }
              return response.ok;
            },
            submitCandidatesBatch: async (route, workerIds, notes) => {
              const response = await fetch('/api/hr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'job-order-candidate-batch', routeId: route.id, workerIds, notes, agencyId: agency.id }) });
              const resBody = await response.json().catch(() => ({}));
              if (response.ok && Array.isArray(resBody.results)) {
                const failed = resBody.results.filter(row => !row.ok);
                setOperationMessage(`批次指定完成：成功 ${resBody.succeeded} 位${failed.length ? `，失敗 ${failed.length} 位（${failed.map(row => row.error).join('；')}）` : ''}。`);
                setError(''); await refresh(); return failed.length === 0;
              }
              setError(resBody.error || '批次指定工作者失敗'); return false;
            },
          }}
          act={{
            employerId: actEmployerId,
            onEmployerChange: setActEmployerId,
            showLog: actShowLog,
            onToggleLog: () => setActShowLog(current => !current),
            orderForm, setOrderForm, orderEditForm, setOrderEditForm,
            orderSubmitting, orderFormError, clearOrderFormError: () => setOrderFormError(null),
            submitOrderForEmployer, editOrder, editingOrderId,
            cancelOrderEdit: () => setEditingOrderId(null),
            submitOrderEdit, deleteOrder,
            // 表單要認得雇主所屬仲介；目前選的機構就算停用也算數（管理員建立需求單的 API 不擋停用機構）。
            formAgencies: (data.agencies || []).filter(item => item.agency_type === 'taiwan' && (item.active || Number(item.id) === Number(agency.id))),
          }}
        />
      </div>}
    </section>

    {/* 台灣／菲律賓仲介工作區的工作菜單：放在工作區內容最底下，手機版會顯示在系統管理員底部選單上方。 */}
    {operationMessage && <p role="status" style={{ margin: '12px 0', padding: '12px 16px', borderRadius: 12, background: '#e8f3ed', color: '#176b54', fontWeight: 700 }}>{operationMessage}</p>}
    {error && <p role="alert" style={{ margin: '12px 0', padding: '12px 16px', borderRadius: 12, background: '#fdf1f0', color: '#c0392b', fontWeight: 700 }}>{error}</p>}
    {workerEditorOpen && <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(20,41,50,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onMouseDown={event => { if (event.target === event.currentTarget) void requestCloseWorkerEditor(); }}>
      <form onSubmit={saveWorker} style={{ width: 'min(560px,100%)', maxHeight: '92vh', overflow: 'auto', background: '#fff', borderRadius: 16, padding: 22, display: 'grid', gap: 14 }}>
        <h2 style={{ margin: 0 }}>{editingWorker ? '編輯工作者' : '新增工作者'}</h2>
        {workerDraftRestored && <p role="status" style={{ margin: 0, fontSize: 13, color: '#425449' }}>已還原未送出的草稿，送出成功後會清除；密碼不會保存。</p>}
        {field('姓名（姓氏 / 名字 / 中間名）', 'name', workerForm, setWorkerForm, { required: true })}
        {field('國籍', 'nationality', workerForm, setWorkerForm)}
        {field('電話', 'phone', workerForm, setWorkerForm)}
        {field(editingWorker ? 'Email' : '登入 Email（同時建立會員帳號）', 'email', workerForm, setWorkerForm, { type: 'email', required: !editingWorker })}
        {!editingWorker && field('初始密碼（至少 10 個字元）', 'password', workerForm, setWorkerForm, { type: 'password', required: true, minLength: 10 })}
        {!editingWorker && <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 700, color: '#425449' }}>性別
          <select value={workerForm.gender} onChange={event => setWorkerForm(current => ({ ...current, gender: event.target.value }))} style={{ minHeight: 40, padding: '8px 12px', borderRadius: 10, border: '1px solid #d3dfd8', font: 'inherit' }}>
            <option value="female">女</option><option value="male">男</option>
          </select></label>}
        <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 700, color: '#425449' }}>工作意向
          <select value={workerForm.jobPreference} onChange={event => setWorkerForm(current => ({ ...current, jobPreference: event.target.value }))} style={{ minHeight: 40, padding: '8px 12px', borderRadius: 10, border: '1px solid #d3dfd8', font: 'inherit' }}>
            {['家庭看護', '家庭幫傭', '工廠技術工', '農工', '機構看護工'].map(value => <option key={value} value={value}>{value}</option>)}
          </select></label>
        {field('備註', 'notes', workerForm, setWorkerForm)}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => void requestCloseWorkerEditor()} style={{ minHeight: 40, padding: '0 16px', borderRadius: 10, border: '1px solid #d3dfd8', background: '#fff', fontWeight: 700, cursor: 'pointer' }}>取消</button>
          <button disabled={workerSaving} style={{ minHeight: 40, padding: '0 18px', borderRadius: 10, border: 0, background: '#176b54', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>{workerSaving ? '儲存中…' : '儲存'}</button>
        </div>
      </form>
    </div>}
    {editingEmployer && <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(20,41,50,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onMouseDown={event => { if (event.target === event.currentTarget) setEditingEmployer(null); }}>
      <form onSubmit={saveEmployer} style={{ width: 'min(560px,100%)', maxHeight: '92vh', overflow: 'auto', background: '#fff', borderRadius: 16, padding: 22, display: 'grid', gap: 14 }}>
        <h2 style={{ margin: 0 }}>編輯雇主</h2>
        {field('雇主名稱', 'name', employerForm, setEmployerForm, { required: true })}
        {field('聯絡人', 'contactName', employerForm, setEmployerForm)}
        {field('電話', 'phone', employerForm, setEmployerForm)}
        {field('Email', 'email', employerForm, setEmployerForm, { type: 'email' })}
        {field('地址', 'address', employerForm, setEmployerForm)}
        {field('備註', 'notes', employerForm, setEmployerForm)}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => setEditingEmployer(null)} style={{ minHeight: 40, padding: '0 16px', borderRadius: 10, border: '1px solid #d3dfd8', background: '#fff', fontWeight: 700, cursor: 'pointer' }}>取消</button>
          <button disabled={employerSaving} style={{ minHeight: 40, padding: '0 18px', borderRadius: 10, border: 0, background: '#176b54', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>{employerSaving ? '儲存中…' : '儲存'}</button>
        </div>
      </form>
    </div>}
    <nav className={`workspace-tabs hr-admin-agency-tabs ${styles.adminAgencyTabs}`} aria-label="仲介工作區分頁">
      {tabs.map(([tab, label, Icon]) => {
        const active = activeTab === tab || (tab === 'more' && moreTabs.some(([moreTab]) => moreTab === activeTab));
        return <button key={tab} type="button" className={active ? 'active' : ''} aria-current={active ? 'page' : undefined} onClick={() => setActiveTab(tab)}><Icon size={17} aria-hidden="true" />{label}</button>;
      })}
    </nav>
  </div></>;
}
