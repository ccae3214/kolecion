"use client";

import { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { LayoutDashboard, Building2, UsersRound, FileText, Route, MessagesSquare, History, UserRound, ChevronDown, Check, X, GraduationCap } from 'lucide-react';
import HrAgencyProfile from '@/components/HrAgencyProfile';
import HrAgencyRecords from '@/components/HrAgencyRecords';
import HrAgencyWorkerRequests from '@/components/HrAgencyWorkerRequests';
import HrEmployerDocuments from '@/components/HrEmployerDocuments';
import HrPostArrival from '@/components/HrPostArrival';
import HrWelfareFollowups from '@/components/HrWelfareFollowups';
import HrAgencyAuditLog from '@/components/HrAgencyAuditLog';
import HrChat from '@/components/HrChat';
import { HrAgencyCaseRecords, HrAgencyEmployerRecords, HrAgencyWorkerRecords } from '@/components/HrMemberAgencyRecords';
import HrDocumentReviewList from '@/components/HrDocumentReviewList';
import { PortalStyles, EmployerOrderForm, canEditEmployerOrder, focusOrderField } from '@/components/HrMemberPortal';
import HrEmployerActivityLog from '@/components/HrEmployerActivityLog';
import { hrConfirm } from '@/components/HrConfirmDialog';
import { EMPTY_CARE_RECIPIENT, needsCareRecipient, careRecipientMissing, careRecipientMissingMessage, jobOrderExtrasError } from '@/lib/hr-employer-profile';
import { downloadWorkerResumePdf } from '@/lib/hr-resume-pdf-client';
import { OrderJourney } from '@/components/HrJourney';
import HrAgencyToday from '@/components/HrAgencyToday';
import HrNextSteps from '@/components/HrNextSteps';
import { orderJourney, orderTitle } from '@/lib/hr-workflow';
import HrOrderAssist from '@/components/HrOrderAssist';
import HrCandidateDeposit from '@/components/HrCandidateDeposit';
import HrMobileNavMore from '@/components/HrMobileNavMore';
import { recommendationStatus } from '@/lib/hr-candidate-withdrawal';
import { interviewTimeLabel } from '@/lib/hr-interview-time';
import styles from './HrAdminAgencyWorkspace.module.css';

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
  // 記住工作區分頁與選的仲介：去工作者進度頁再返回時回到剛剛的工作者資料，不要跳回工作起點。
  const tabStorageKey = `hr-agency-workspace-tab-${type}`;
  const setActiveTab = value => { setActiveTabState(value); try { sessionStorage.setItem(tabStorageKey, value); } catch {} };
  useEffect(() => { try { const saved = sessionStorage.getItem(tabStorageKey); if (saved) setActiveTabState(saved); const savedAgency = sessionStorage.getItem(`hr-agency-workspace-agency-${type}`); if (savedAgency) setAgencyId(savedAgency); const savedActEmployer = sessionStorage.getItem(`hr-agency-workspace-act-employer-${type}`); if (savedActEmployer) setActEmployerIdState(savedActEmployer); } catch {} }, [tabStorageKey, type]);
  const [editingEmployer, setEditingEmployer] = useState(null);
  const [employerForm, setEmployerForm] = useState({ name: '', employerType: 'home_care', contactName: '', phone: '', email: '', address: '', notes: '', employerProfile: {} });
  const [workerEditorOpen, setWorkerEditorOpen] = useState(false);
  const [editingWorker, setEditingWorker] = useState(null);
  const [workerForm, setWorkerForm] = useState({ name: '', nationality: '菲律賓', phone: '', email: '', password: '', gender: 'female', jobPreference: '家庭看護', notes: '', resumeProfile: {} });
  const [resumeLoading, setResumeLoading] = useState(false);
  const [workerSaving, setWorkerSaving] = useState(false);
  const [employerSaving, setEmployerSaving] = useState(false);
  const [operationMessage, setOperationMessage] = useState('');
  const [error, setError] = useState('');
  const [openProcessCases, setOpenProcessCases] = useState({});
  const [matchingQuery, setMatchingQuery] = useState('');
  const [progressQuery, setProgressQuery] = useState('');
  const [collapsedOrders, setCollapsedOrders] = useState({});

  const isTaiwan = type === 'taiwan';
  const agencies = useMemo(() => (data?.agencies || []).filter(item => item.agency_type === type), [data?.agencies, type]);
  const agency = agencies.find(item => String(item.id) === String(agencyId));

  const own = useMemo(() => {
    if (!agencyId) return { employers: [], jobOrders: [], cases: [], workers: [], requirements: [], submissions: [], applicationSteps: [], certifications: [], members: [] };
    const employers = (data?.employers || []).filter(item => Number(item.agency_id) === Number(agencyId));
    const ids = new Set(employers.map(item => Number(item.id)));
    const workers = (data?.workers || []).filter(item => Number(item.agency_id) === Number(agencyId));
    const workerIds = new Set(workers.map(item => Number(item.id)));
    const cases = (data?.cases || []).filter(item => ids.has(Number(item.employer_id)) || workerIds.has(Number(item.worker_id)));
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
  }, [data, agencyId]);

  // 需求單狀態：只要有已錄用的人選就顯示「已錄用」，避免只看到英文 status 或「媒合中」。
  const matchingOrderStatus = order => {
    if (order.status === 'cancelled') return '已取消';
    const candidates = (data?.orderCandidates || []).filter(candidate => Number(candidate.job_order_id) === Number(order.id));
    if (candidates.some(candidate => candidate.status === 'passed')) return '已錄用';
    return ({ open: '媒合中', sent: '已送出', filled: '已額滿' })[order.status] || order.status;
  };

  const tabs = useMemo(() => {
    if (isTaiwan) {
      return [
        ['start', '工作起點', LayoutDashboard],
        ['matching', '需求與配對', Building2],
        ['agencyEmployer', '雇主資料', Building2],
        ['documents', '必要文件', FileText],
        ['process', '來台程序', Route],
        ['auditLog', '操作紀錄', History],
        ['basic', '仲介機構資料', Building2],
      ];
    } else {
      return [
        ['start', '工作起點', LayoutDashboard],
        ['matching', '需求與配對', Building2],
        ['agencyEmployer', '工作者資料', UsersRound],
        ['progressManage', '進度管理', Route],
        ['documents', '必要文件', FileText],
        ['process', '來台程序', Route],
        ['auditLog', '操作紀錄', History],
        ['basic', '仲介機構資料', Building2],
      ];
    }
  }, [isTaiwan]);

  async function refresh() {
    window.location.reload();
  }

  async function updateCaseStatus(caseItem, status) {
    const response = await fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'case-status', id: caseItem.id, status }) });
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
  async function saveWorker(event) {
    event.preventDefault(); setWorkerSaving(true); setError('');
    try {
      const body = editingWorker
        ? { type: 'worker', id: editingWorker.id, agencyId: agency.id, name: workerForm.name, nationality: workerForm.nationality, phone: workerForm.phone, email: workerForm.email, jobPreference: workerForm.jobPreference, notes: workerForm.notes, resumeProfile: workerForm.resumeProfile }
        : { type: 'worker', agencyId: agency.id, name: workerForm.name, nationality: workerForm.nationality, phone: workerForm.phone, email: workerForm.email, password: workerForm.password, jobPreference: workerForm.jobPreference, notes: workerForm.notes, resumeProfile: { gender: workerForm.gender } };
      const response = await fetch('/api/hr', { method: editingWorker ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const resBody = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(resBody.error || '儲存工作者資料失敗');
      setWorkerEditorOpen(false); setEditingWorker(null); await refresh();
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
      const response = await fetch('/api/hr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'job-order-admin-create', employerId: Number(employer.id), jobType: orderForm.jobType, headcount: Number(orderForm.headcount), monthlySalary: orderForm.monthlySalary, workMonths: orderForm.workMonths, workDays: orderForm.workDays, issueDate: orderForm.issueDate, careRecipient: needsCareRecipient(orderForm.jobType) ? orderForm.careRecipient : {}, description: orderForm.description, expectedStartDate: orderForm.expectedStartDate, brokerMemberId: orderForm.brokerMemberId || null }) });
      const resBody = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(resBody.error || '建立需求單失敗');
      setOperationMessage(`已幫雇主「${employer.name}」建立需求單。`);
      await refresh();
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
    if (!(await hrConfirm(`確定刪除需求單 #${order.id}？刪除後無法復原。`, { lang }))) return;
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
    if (!window.confirm(`確定要移除工作者「${worker.name}」嗎？`)) return;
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
    <div className="hr-member-header">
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
          <select value={agencyId} onChange={event => { setAgencyId(event.target.value); try { sessionStorage.setItem(`hr-agency-workspace-agency-${type}`, event.target.value); } catch {} setActEmployerId(''); setEditingOrderId(null); setActiveTab('start'); }} style={{ minWidth: 200, minHeight: 38, padding: '6px 12px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.4)', background: 'rgba(255,255,255,0.9)', color: '#14231d', fontWeight: 600 }}>
            <option value="">{isTaiwan ? t.taiwan : t.philippines}</option>
            {agencies.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      </div>
    </div>

    <section className="hr-member-card" aria-label={isTaiwan ? t.taiwan : t.philippines}>
      {!agencies.length && <p className={styles.empty}>{t.none}</p>}
      {agency && <div className={styles.content}>

        {activeTab === 'start' && <div style={{ marginTop: 20 }}>
          <HrAgencyToday data={{ role: 'agency', agencyType: type, agencyId: agency.id, ...own }} onNavigate={setActiveTab}/>
        </div>}

        {activeTab === 'matching' && isTaiwan && (() => {
          const actEmployer = own.employers.find(item => Number(item.id) === Number(actEmployerId)) || null;
          const actOrders = actEmployer ? own.jobOrders.filter(order => Number(order.employer_id) === Number(actEmployer.id)) : [];
          // 表單要認得雇主所屬仲介；目前選的機構就算停用也算數（管理員建立需求單的 API 不擋停用機構）。
          const formAgencies = (data.agencies || []).filter(item => item.agency_type === 'taiwan' && (item.active || Number(item.id) === Number(agency.id)));
          return <section className="hr-member-card" style={{ marginTop: 20 }}>
            <h2>代雇主操作</h2>
            <p>選一位這間機構所屬的雇主，以系統管理員身分幫他建立／編輯／刪除需求單；雇主文件在「必要文件」分頁上傳。所有代操作都會留下操作紀錄。</p>
            <label className={styles.actEmployerSelect}>選擇雇主
              <select value={actEmployerId} onChange={event => setActEmployerId(event.target.value)}>
                <option value="">請選擇所屬雇主</option>
                {own.employers.map(item => <option key={item.id} value={item.id}>{item.name}{item.status !== 'active' ? '（已停用）' : ''}</option>)}
              </select>
            </label>
            {!own.employers.length && <p>目前尚無所屬雇主。</p>}
            {actEmployer && <>
              <p role="status" className={styles.actEmployerBanner}>正在幫雇主「{actEmployer.name}」操作，請確認雇主已同意。</p>
              <div className="candidate-actions">
                <button type="button" onClick={() => beginEmployerEdit(actEmployer)}>編輯雇主資料</button>
                <button type="button" onClick={() => setActiveTab('documents')}>上傳雇主文件</button>
                <button type="button" onClick={() => setActShowLog(current => !current)}>{actShowLog ? '收起操作紀錄' : '查看雇主操作紀錄'}</button>
              </div>
              {actShowLog && <HrEmployerActivityLog key={actEmployer.id} employerId={actEmployer.id} />}
              <h3>幫「{actEmployer.name}」建立需求單</h3>
              <EmployerOrderForm data={{ ...data, employers: [actEmployer], agencyContacts: data.agencyContacts || [] }} activeTaiwanAgencies={formAgencies} orderForm={orderForm} setOrderForm={setOrderForm} submitOrder={event => submitOrderForEmployer(event, actEmployer)} orderSubmitting={orderSubmitting} orderFormError={orderFormError} clearOrderFormError={() => setOrderFormError(null)} />
              <h3>「{actEmployer.name}」的需求單（{actOrders.length} 張）</h3>
              {actOrders.length ? actOrders.map(order => <article className="worker-case" key={order.id}>
                <strong>{`需求 #${order.id} · ${order.job_type} · ${order.headcount} 人 · ${matchingOrderStatus(order)}`}</strong>
                {canEditEmployerOrder(order, data.orderRoutes || [], data.orderCandidates || []) && editingOrderId !== Number(order.id) && <div className="candidate-actions">
                  <button type="button" onClick={() => editOrder(order)}>代雇主編輯需求</button>
                  <button type="button" className="candidate-reject" onClick={() => void deleteOrder(order)}>代雇主刪除需求</button>
                </div>}
                {editingOrderId === Number(order.id) && <form className="worker-form order-form" onSubmit={event => submitOrderEdit(event, order)}>
                  <label>工作類型<select value={orderEditForm.jobType} onChange={event => setOrderEditForm(current => ({ ...current, jobType: event.target.value }))}><option value="家庭看護">家庭看護</option><option value="家庭幫傭">家庭幫傭</option><option value="機構看護工">機構看護工</option><option value="工廠技術工">工廠技術工</option><option value="農工">農工</option></select></label>
                  <label>需求人數<input type="number" min="1" max="100" required value={orderEditForm.headcount} onChange={event => setOrderEditForm(current => ({ ...current, headcount: event.target.value }))} /></label>
                  <label>預計到職日期<input type="date" value={orderEditForm.expectedStartDate} onChange={event => setOrderEditForm(current => ({ ...current, expectedStartDate: event.target.value }))} /></label>
                  <label className="form-wide">工作內容／條件<textarea rows="3" value={orderEditForm.description} onChange={event => setOrderEditForm(current => ({ ...current, description: event.target.value }))} /></label>
                  <div className="candidate-actions"><button type="submit" disabled={orderSubmitting}>儲存修改</button><button type="button" onClick={() => setEditingOrderId(null)}>取消</button></div>
                </form>}
              </article>) : <p>這位雇主目前還沒有需求單。</p>}
            </>}
          </section>;
        })()}

        {activeTab === 'matching' && <div style={{ marginTop: 20 }} className="hr-member-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
            <h2 style={{ margin: 0 }}>需求與配對</h2>
            <input type="search" placeholder="搜尋需求單編號、雇主或職類…" value={matchingQuery} onChange={event => setMatchingQuery(event.target.value)} style={{ minWidth: 260, minHeight: 38, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--line)', background: '#fff', fontSize: '13px' }}/>
          </div>
          {isTaiwan ? (
            own.orderAgencies.filter(dispatch => {
              const order = (data.jobOrders || []).find(row => Number(row.id) === Number(dispatch.job_order_id));
              if (!order || Number(dispatch.taiwan_agency_id) !== Number(agency.id)) return false;
              if (!matchingQuery.trim()) return true;
              const q = matchingQuery.trim().toLowerCase();
              return String(order.id).includes(q) || String(order.employer_name || '').toLowerCase().includes(q) || String(order.job_type || '').toLowerCase().includes(q) || String(order.description || '').toLowerCase().includes(q);
            }).length ? (
              own.orderAgencies.filter(dispatch => {
                const order = (data.jobOrders || []).find(row => Number(row.id) === Number(dispatch.job_order_id));
                if (!order || Number(dispatch.taiwan_agency_id) !== Number(agency.id)) return false;
                if (!matchingQuery.trim()) return true;
                const q = matchingQuery.trim().toLowerCase();
                return String(order.id).includes(q) || String(order.employer_name || '').toLowerCase().includes(q) || String(order.job_type || '').toLowerCase().includes(q) || String(order.description || '').toLowerCase().includes(q);
              }).map(dispatch => {
                const order = (data.jobOrders || []).find(row => Number(row.id) === Number(dispatch.job_order_id));
                if (!order) return null;
                const candidates = (data.orderCandidates || []).filter(candidate => Number(candidate.job_order_id) === Number(order.id));
                const collapsed = collapsedOrders[order.id] ?? true;
                return <article className="worker-case" key={dispatch.id} style={{ display: 'grid', gap: '10px', padding: '16px', margin: '12px 0', border: '1px solid var(--line-soft)', borderRadius: '14px', background: '#fafcfb' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <button type="button" onClick={() => setCollapsedOrders(c => ({ ...c, [order.id]: !collapsed }))} style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 0, padding: 0, font: 'inherit', fontWeight: 700, cursor: 'pointer', color: 'var(--ink)' }}>
                      <ChevronDown size={18} style={{ transform: collapsed ? 'rotate(-90deg)' : 'none', transition: 'transform 0.15s' }}/>
                      <span>{`需求 #${order.id} · ${order.employer_name} · ${order.job_type} · ${order.headcount} 人`}</span>
                    </button>
                    <span style={{ fontSize: '12px', padding: '3px 8px', borderRadius: '6px', background: '#e8f3ed', color: '#176b54', fontWeight: 700 }}>{matchingOrderStatus(order)}</span>
                  </div>
                  {!collapsed && <>
                    <p style={{ margin: 0, color: 'var(--ink-3)', fontSize: '13px' }}>{order.description || '未填工作說明'}</p>
                    <OrderJourney order={order} data={data}/>
                    {candidates.length ? candidates.map(candidate => <div key={candidate.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '8px 12px', background: '#fff', borderRadius: '10px', border: '1px solid var(--line)' }}><p style={{ margin: 0 }}>{candidate.worker_name} · {recommendationStatus(candidate)}</p>{interviewTimeLabel(candidate) && <small>{interviewTimeLabel(candidate)}</small>}<HrCandidateDeposit candidate={candidate} canEdit onChanged={refresh}/></div>) : <p style={{ margin: 0, fontSize: '13px', color: 'var(--ink-3)' }}>尚無指定人選</p>}
                    <HrOrderAssist order={order} assignments={data.orderAgencies} routes={data.orderRoutes} candidates={data.orderCandidates} onChanged={refresh}/>
                  </>}
                </article>;
              })
            ) : <p>目前沒有符合條件的需求。</p>
          ) : (
            own.orderRoutes.filter(route => {
              const order = (data.jobOrders || []).find(row => Number(row.id) === Number(route.job_order_id));
              if (!order || Number(route.philippines_agency_id) !== Number(agency.id)) return false;
              if (!matchingQuery.trim()) return true;
              const q = matchingQuery.trim().toLowerCase();
              return String(order.id).includes(q) || String(order.employer_name || '').toLowerCase().includes(q) || String(order.job_type || '').toLowerCase().includes(q) || String(order.description || '').toLowerCase().includes(q);
            }).length ? (
              own.orderRoutes.filter(route => {
                const order = (data.jobOrders || []).find(row => Number(row.id) === Number(route.job_order_id));
                if (!order || Number(route.philippines_agency_id) !== Number(agency.id)) return false;
                if (!matchingQuery.trim()) return true;
                const q = matchingQuery.trim().toLowerCase();
                return String(order.id).includes(q) || String(order.employer_name || '').toLowerCase().includes(q) || String(order.job_type || '').toLowerCase().includes(q) || String(order.description || '').toLowerCase().includes(q);
              }).map(route => {
                const order = (data.jobOrders || []).find(row => Number(row.id) === Number(route.job_order_id));
                const dispatch = (data.orderAgencies || []).find(row => Number(row.id) === Number(route.order_agency_id));
                if (!order) return null;
                const eligibleWorkers = own.workers.filter(w => w.status === 'active');
                const collapsed = collapsedOrders[order.id] ?? true;
                return <article className="worker-case" key={route.id} style={{ display: 'grid', gap: '10px', padding: '16px', margin: '12px 0', border: '1px solid var(--line-soft)', borderRadius: '14px', background: '#fafcfb' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <button type="button" onClick={() => setCollapsedOrders(c => ({ ...c, [order.id]: !collapsed }))} style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 0, padding: 0, font: 'inherit', fontWeight: 700, cursor: 'pointer', color: 'var(--ink)' }}>
                      <ChevronDown size={18} style={{ transform: collapsed ? 'rotate(-90deg)' : 'none', transition: 'transform 0.15s' }}/>
                      <span>{`需求 #${order.id} · ${order.employer_name} · ${order.job_type} · ${order.headcount} 人`}</span>
                    </button>
                    <span style={{ fontSize: '12px', padding: '3px 8px', borderRadius: '6px', background: '#e8f3ed', color: '#176b54', fontWeight: 700 }}>{matchingOrderStatus(order)}</span>
                  </div>
                  {!collapsed && <>
                    <p style={{ margin: 0, color: 'var(--ink-3)', fontSize: '13px' }}>{order.description || '未填工作說明'}</p>
                    <OrderJourney order={order} data={data}/>
                    <form className="agency-choice" style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginTop: '6px' }} onSubmit={async e => {
                      e.preventDefault();
                      const form = e.currentTarget;
                      const f = new FormData(form);
                      const response = await fetch('/api/hr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'job-order-candidate', routeId: route.id, workerId: f.get('workerId'), notes: f.get('notes') }) });
                      if (response.ok) { form.reset(); await refresh(); }
                    }}>
                      <select name="workerId" required style={{ flex: '1 1 200px', minHeight: '38px', padding: '6px 12px', borderRadius: '8px', border: '1px solid var(--line)', background: '#fff' }}><option value="">選擇工作者</option>{eligibleWorkers.map(w => <option key={w.id} value={w.id}>{w.name} · {w.job_preference || '未填意向'}</option>)}</select>
                      <input name="notes" placeholder="指定說明（選填）" style={{ flex: '1 1 180px', minHeight: '38px', padding: '6px 12px', borderRadius: '8px', border: '1px solid var(--line)', background: '#fff' }}/>
                      <button style={{ minHeight: '38px', padding: '0 16px', borderRadius: '8px', background: '#176b54', color: '#fff', border: 0, fontWeight: 700, cursor: 'pointer' }} disabled={!eligibleWorkers.length}>指定給雇主面試</button>
                    </form>
                  </>}
                </article>;
              })
            ) : <p>目前沒有符合條件的工作需求。</p>
          )}
        </div>}

        {activeTab === 'agencyEmployer' && <div style={{ marginTop: 20 }}>
          {isTaiwan ? <>
            <HrAgencyEmployerRecords data={{ ...own, agencyId: agency.id }} onEdit={beginEmployerEdit} onAct={item => { setActEmployerId(String(item.id)); setActiveTab('matching'); }} />
            <HrAgencyCaseRecords data={{ ...own, workers: own.workers }} onStatus={updateCaseStatus} onProgress={openWorker} />
            <HrPostArrival key={`post-arrival-${agency.id}`} agencyId={agency.id} />
          </> : <>
            <HrAgencyWorkerRequests key={`worker-requests-${agency.id}`} agencyId={agency.id} onChanged={refresh} />
            <HrAgencyWorkerRecords data={{ ...own, agencyId: agency.id }} philippines={true} onAdd={() => { setEditingWorker(null); setWorkerForm({ name: '', nationality: '菲律賓', phone: '', email: '', jobPreference: '家庭看護', notes: '', resumeProfile: {} }); setWorkerEditorOpen(true); }} onProfile={openWorker} onProgress={openWorker} onResume={downloadResume} resumeLoading={resumeLoading} onEdit={worker => { setEditingWorker(worker); setWorkerForm({ name: worker.name, nationality: worker.nationality || '菲律賓', phone: worker.phone || '', email: worker.email || '', jobPreference: worker.job_preference || '家庭看護', notes: worker.notes || '', resumeProfile: worker.resume_profile || {} }); setWorkerEditorOpen(true); }} onToggle={toggleWorker} onDelete={deleteWorker} />
          </>}
        </div>}

        {activeTab === 'progressManage' && !isTaiwan && <div style={{ marginTop: 20 }} className="hr-member-card">
          <h2>進度管理</h2>
          <p style={{ color: '#5b6b62' }}>每位工作者的文件進度與案件階段一覽，點「進度安排」進去填護照、TDOS、簽證等日期。</p>
          <input value={progressQuery} onChange={event => setProgressQuery(event.target.value)} placeholder="搜尋工作者姓名" style={{ width: '100%', minHeight: 44, padding: '8px 14px', borderRadius: 12, border: '1px solid #d3dfd8', marginBottom: 14, boxSizing: 'border-box' }} />
          {own.workers.filter(worker => !progressQuery.trim() || String(worker.name || '').toLowerCase().includes(progressQuery.trim().toLowerCase())).map(worker => {
            const docs = own.requirements.filter(item => Number(item.worker_id) === Number(worker.id) && item.required && item.applicable);
            const approved = docs.filter(item => item.status === 'approved').length;
            const returned = docs.filter(item => item.status === 'returned').length;
            const missing = docs.filter(item => item.status === 'missing').length;
            const workerCase = own.cases.find(item => Number(item.worker_id) === Number(worker.id));
            const pct = docs.length ? Math.round(approved / docs.length * 100) : 0;
            return <div key={worker.id} style={{ padding: '14px 16px', marginBottom: 10, border: '1px solid #e3ebe6', borderLeft: `4px solid ${returned ? '#dc2626' : pct === 100 ? '#2f9d7c' : '#d9a441'}`, borderRadius: 14, background: '#fff' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <strong>{worker.name}</strong>
                <span style={{ color: '#5b6b62', fontSize: '.9rem' }}>{workerCase ? `${workerCase.case_number || ''} · 階段 ${workerCase.stage || '-'}` : '尚未有案件'}</span>
              </div>
              <div style={{ height: 8, borderRadius: 999, background: '#e8efea', margin: '10px 0 6px' }}><div style={{ width: `${pct}%`, height: '100%', borderRadius: 999, background: '#2f9d7c' }} /></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ color: '#5b6b62', fontSize: '.9rem' }}>必要文件 {approved}/{docs.length} 已合格{missing ? ` · 待收件 ${missing}` : ''}{returned ? ` · 退件 ${returned}` : ''}</span>
                <button type="button" onClick={() => openWorker(worker)} style={{ padding: '8px 18px', border: 0, borderRadius: 11, background: 'linear-gradient(135deg,#176b54,#2f9d7c)', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>進度安排</button>
              </div>
            </div>;
          })}
          {!own.workers.length && <p>這家仲介目前沒有工作者。</p>}
        </div>}

        {activeTab === 'documents' && <div style={{ marginTop: 20 }}>
          {isTaiwan ? <>
            <HrEmployerDocuments key={`employer-docs-${agency.id}`} agencyId={agency.id} employers={own.employers} />
            <HrAgencyRecords key={`records-${agency.id}`} agencyId={agency.id} employers={own.employers} jobOrders={own.jobOrders} cases={own.cases} />
          </> : <div className="hr-member-card">
            <h2>必要文件與審核</h2>
            <HrDocumentReviewList workers={own.workers.filter(person => own.requirements.some(item => Number(item.worker_id) === Number(person.id)))} requirements={own.requirements} renderItem={item => <div className="document-item" key={item.id}><div className="document-heading"><div><strong>{item.name}</strong></div><span className={`doc-status doc-${item.applicable ? item.status : 'na'}`}>{!item.applicable ? '不適用' : ({ missing: '待收件', submitted: '待審核', approved: '已合格', returned: '退件待修正' }[item.status] || item.status)}</span></div></div>} />
          </div>}
        </div>}

        {activeTab === 'process' && <div style={{ marginTop: 20 }} className="hr-member-card">
          <h2>來台程序</h2>
          {!isTaiwan && <HrWelfareFollowups key={`followups-${agency.id}`} agencyId={agency.id} />}
          {own.cases.length ? own.cases.map(caseItem => {
            const caseSteps = own.applicationSteps.filter(step => Number(step.case_id) === Number(caseItem.id));
            const doneCount = caseSteps.filter(step => step.completed_on).length;
            const open = openProcessCases[caseItem.id] ?? own.cases.length === 1;
            return <div className={`worker-case process-case${open ? '' : ' is-collapsed'}`} key={caseItem.id}>
              <h3>
                <button type="button" className="process-case-toggle" aria-expanded={open} onClick={() => setOpenProcessCases(current => ({ ...current, [caseItem.id]: !open }))}>
                  <span className="process-case-title"><span>{[caseItem.case_number, caseItem.worker_name, caseItem.employer_name].filter(Boolean).join(' · ')}</span></span>
                  <b className="process-case-count" title="已完成">{doneCount}/{caseSteps.length}</b>
                  <ChevronDown className="process-case-chevron" size={18} aria-hidden="true"/>
                </button>
              </h3>
              {open && <>
                <HrNextSteps kind="case" steps={caseSteps} agencyType={type}/>
              </>}
            </div>;
          }) : <p>目前沒有來台申請程序。</p>}
        </div>}



        {activeTab === 'auditLog' && <div style={{ marginTop: 20 }}>
          <HrAgencyAuditLog key={`audit-${agency.id}`} agencyId={agency.id} />
        </div>}

        {activeTab === 'basic' && <div style={{ marginTop: 20 }}>
          <HrAgencyProfile key={`profile-${agency.id}`} agencyId={agency.id} onSaved={refresh} />
        </div>}

      </div>}
    </section>

    {/* 台灣／菲律賓仲介工作區的工作菜單：放在工作區內容最底下，手機版會顯示在系統管理員底部選單上方。 */}
    {operationMessage && <p role="status" style={{ margin: '12px 0', padding: '12px 16px', borderRadius: 12, background: '#e8f3ed', color: '#176b54', fontWeight: 700 }}>{operationMessage}</p>}
    {error && <p role="alert" style={{ margin: '12px 0', padding: '12px 16px', borderRadius: 12, background: '#fdf1f0', color: '#c0392b', fontWeight: 700 }}>{error}</p>}
    {workerEditorOpen && <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(20,41,50,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onMouseDown={event => { if (event.target === event.currentTarget) setWorkerEditorOpen(false); }}>
      <form onSubmit={saveWorker} style={{ width: 'min(560px,100%)', maxHeight: '92vh', overflow: 'auto', background: '#fff', borderRadius: 16, padding: 22, display: 'grid', gap: 14 }}>
        <h2 style={{ margin: 0 }}>{editingWorker ? '編輯工作者' : '新增工作者'}</h2>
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
          <button type="button" onClick={() => setWorkerEditorOpen(false)} style={{ minHeight: 40, padding: '0 16px', borderRadius: 10, border: '1px solid #d3dfd8', background: '#fff', fontWeight: 700, cursor: 'pointer' }}>取消</button>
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
      {tabs.map(([tab, label, Icon]) => <button key={tab} type="button" className={activeTab === tab ? 'active' : ''} onClick={() => setActiveTab(tab)}><Icon size={17} aria-hidden="true" />{label}</button>)}<HrMobileNavMore activeIndex={tabs.findIndex(([tab]) => tab === activeTab)} />
    </nav>
  </div></>;
}
