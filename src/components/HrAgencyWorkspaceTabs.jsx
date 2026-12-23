"use client";

// 仲介工作區分頁的共用實作（UI 改版第 11 項）：仲介成員端（HrMemberPortal）與
// 系統管理員代入版（HrAdminAgencyWorkspace）共用同一套分頁元件，不再各寫一份。
//
// 兩邊的差異只用 props 表達，權限行為維持原樣：
// - mode: 'member'（仲介成員）| 'admin'（系統管理員代入指定機構）
// - agencyType: 'taiwan' | 'philippines'
// - agencyId: 成員端是自己機構、管理員版是選定的機構。成員端傳給子元件的
//   agencyId 一律是 null（伺服器依登入身分推導自己機構），只有管理員版才把
//   指定機構的 agencyId 帶進查詢；共用元件不會放寬成員端的資料範圍。
// - data: 已依機構範圍過濾的資料（成員端是伺服器回傳的自己機構資料；
//   管理員版是 HrAdminAgencyWorkspace 依選定機構過濾出的 own）。
// - matchingData: 需求與配對查需求單／派工／路線／人選用的資料
//   （成員端同 data；管理員版是全量資料，因為派工的需求單雇主不一定屬於該機構）。
// - activeTab / onNavigate: 分頁狀態由父層持有（成員端同步網址、管理員版記 sessionStorage）。
// - isAgencyAdmin: 成員端操作紀錄分頁只給機構管理者；管理員版恆可看。
// - editingEmployer: 成員端編輯雇主時隱藏雇主資料列表（管理員版用 modal，不隱藏）。
// - handlers: 各操作的實作留在父層，因為兩邊 API 不同（例如建立需求單成員端走
//   job-order、管理員走 job-order-admin-create；工作者狀態 payload 也不同）。
// - act: 台灣仲介「代雇主操作」面板的表單狀態與送出函式（父層持有，API 差異同上）。
// - slots: 成員端專屬區塊（基本資料卡、證照、通用文件審核、需求歷史、雇主總覽、
//   雇主編輯表單），管理員版不傳。
// 第二輪第 16 項對齊：兩邊分頁名與主導航／「更多」結構一致（見下方分頁定義），
// 來台程序步驟編輯與文件審核／上傳兩邊都能直接做，不再有管理員唯讀分頁。
// 聊天分頁只有成員端有（管理員聊天在管理頁「聊天」，不分機構），不進共用元件；
// 管理員版「更多」頁會明示這個去向。

import { useEffect, useState } from 'react';
import { LayoutDashboard, Building2, UsersRound, FileText, Route, MessagesSquare, History, ChevronDown, ChevronRight, Ellipsis, UserRound } from 'lucide-react';
import HrAgencyToday from '@/components/HrAgencyToday';
import HrAgencyProfile from '@/components/HrAgencyProfile';
import HrAgencyRecords from '@/components/HrAgencyRecords';
import HrAgencyWorkerRequests from '@/components/HrAgencyWorkerRequests';
import HrEmployerDocuments from '@/components/HrEmployerDocuments';
import dynamic from 'next/dynamic';
const HrPostArrival = dynamic(() => import('@/components/HrPostArrival'), { loading: () => <p>載入中…</p> });
import HrWelfareFollowups from '@/components/HrWelfareFollowups';
import HrAgencyAuditLog from '@/components/HrAgencyAuditLog';
import { HrAgencyCaseRecords, HrAgencyEmployerRecords, HrAgencyWorkerRecords } from '@/components/HrMemberAgencyRecords';
import HrDocumentReviewList from '@/components/HrDocumentReviewList';
import HrCaseCertifications from '@/components/HrCaseCertifications';
import HrProcessRoutes from '@/components/HrProcessRoutes';
import HrFilePicker from '@/components/HrFilePicker';
import HrDocumentPrecheck from '@/components/HrDocumentPrecheck';
import HrDocumentBatchUpload from '@/components/HrDocumentBatchUpload';
import HrDocumentBatchApprove from '@/components/HrDocumentBatchApprove';
import HrBatchStepsPanel from '@/components/HrBatchStepsPanel';
import { batchApproveCandidates, canBatchApprove, canBatchReview } from '@/lib/hr-document-review-queue';
import { DOCUMENT_STATUS_LABELS } from '@/lib/hr-statuses';
import { useOlderSubmissions } from '@/lib/use-older-submissions';
import { reviewBatchRequest } from '@/lib/hr-review-batch-client';
import { workerNeedsUpload } from '@/lib/hr-worker-stages';
import { canManageStep } from '@/lib/hr-case-flow';
import { workspaceTabsFor, workspaceMoreTabsFor, adminAgencyPrimaryTabsFor, adminAgencyMoreTabsFor } from '@/lib/hr-workspace-routes';
import HrEmployerActivityLog from '@/components/HrEmployerActivityLog';
import { CareRecipientFields, CareRecipientSummary, OptionalFields, OrderExtraSummary, WorkPeriodFields } from '@/components/HrEmployerFields';
import { needsCareRecipient } from '@/lib/hr-employer-profile';
import { latestEmployerOrder, orderFormCopyPatch } from '@/lib/hr-form-prefill';
import { OrderJourney } from '@/components/HrJourney';
import HrNextSteps from '@/components/HrNextSteps';
import { isActiveMatchingOrder } from '@/lib/hr-workflow';
import HrOrderAssist from '@/components/HrOrderAssist';
import HrSearchBar from '@/components/HrSearchBar';
import { useListMemoryState } from '@/lib/hr-list-memory';
import HrCandidateDeposit from '@/components/HrCandidateDeposit';
import HrRecommendationHistory from '@/components/HrRecommendationHistory';
import { recommendationStatus } from '@/lib/hr-candidate-withdrawal';
import { interviewTimeLabel } from '@/lib/hr-interview-time';
import { workerJobTypeMatchesOrder } from '@/lib/hr-job-type-match';
import { sortByRecommendation } from '@/lib/hr-match-recommend';
import { matchReasonTexts, matchScoreText } from '@/lib/hr-match-reason-text';
import styles from './HrAdminAgencyWorkspace.module.css';

// 分頁定義（第二輪第 16 項：管理員代入版與成員端對齊）。
// 順序與收納直接由成員端 workspaceTabsFor／workspaceMoreTabsFor 推導
// （管理員版走 adminAgencyPrimaryTabsFor／adminAgencyMoreTabsFor，差異只有
// 拿掉聊天、菲版更多多進度管理，見 hr-workspace-routes.js）；這裡只負責
// 名稱與圖示，名稱與成員端 workspaceTabMeta（HrMemberPortal）逐字一致：
// 今天要推／需求與配對／雇主（台）或工作者（菲）／聊天／文件／來台程序／
// 操作紀錄／機構資料／更多。分頁 id 全部不變，舊分頁記憶照樣落在對應內容。
function agencyTabMeta(agencyType) {
  const isTaiwan = agencyType === 'taiwan';
  return {
    start: ['今天要推', LayoutDashboard],
    matching: ['需求與配對', Building2],
    agencyEmployer: isTaiwan ? ['雇主', Building2] : ['工作者', UsersRound],
    chat: ['聊天', MessagesSquare],
    documents: ['文件', FileText],
    process: ['來台程序', Route],
    progressManage: ['進度管理', Route],
    auditLog: ['操作紀錄', History],
    basic: ['機構資料', UserRound],
    more: ['更多', Ellipsis],
  };
}

const withMeta = (ids, agencyType) => {
  const meta = agencyTabMeta(agencyType);
  return ids.map(tab => [tab, ...meta[tab]]);
};

export function agencyWorkspacePrimaryTabs({ agencyType, mode }) {
  const ids = mode === 'admin'
    ? adminAgencyPrimaryTabsFor(agencyType)
    : workspaceTabsFor({ role: 'agency', agencyType });
  return withMeta(ids, agencyType);
}

export function agencyWorkspaceMoreTabs({ agencyType, mode }) {
  const ids = mode === 'admin'
    ? adminAgencyMoreTabsFor(agencyType)
    : workspaceMoreTabsFor({ role: 'agency', isAgencyAdmin: true });
  return withMeta(ids, agencyType);
}

// 主導航定義（管理員版 nav 用這個）；成員端顯示仍由 workspaceTabsFor 決定，
// 這裡的成員端集合只是同一份名稱／順序對照，避免兩邊各寫一份又漂移。
export function agencyWorkspaceTabs(options) {
  return agencyWorkspacePrimaryTabs(options);
}

// 需求單還能不能編輯／刪除（open 且仲介尚未開始處理）；管理員台灣仲介工作區的代雇主面板共用同一判斷。
export function canEditEmployerOrder(order, routes, candidates) {
  return order.status === 'open'
    && !routes.some(route => Number(route.job_order_id) === Number(order.id))
    && !candidates.some(candidate => Number(candidate.job_order_id) === Number(order.id));
}

// 建立需求單表單：雇主本人、台灣仲介代雇主、系統管理員代雇主三處共用同一份，不要複製表單邏輯。
export function EmployerOrderForm({ data, activeTaiwanAgencies, orderForm, setOrderForm, submitOrder, orderSubmitting, orderFormError, clearOrderFormError }) {
  const employer = data.employers[0];
  const agencyId = Number(employer?.agency_id || 0);
  const employerAgency = activeTaiwanAgencies.find(item => Number(item.id) === agencyId);
  const employerActive = employer?.status === 'active';
  const update = patch => { setOrderForm(current => ({ ...current, ...patch })); if (orderFormError) clearOrderFormError(); };
  // 複製上一張（第三輪第 15 項）：只從畫面已依權限過濾的 jobOrders 裡挑這位雇主
  // 最近一張，帶被照顧人與條件；人選／狀態／訂金／日期不帶，送出前可改。
  const previousOrder = latestEmployerOrder(data.jobOrders, employer?.id);
  const [copiedOrderId, setCopiedOrderId] = useState(null);
  const copyPrevious = () => { update(orderFormCopyPatch(previousOrder)); setCopiedOrderId(previousOrder.id); };

  return <form className="worker-form order-form order-create-form" onSubmit={submitOrder}>
    {previousOrder && <div className="form-wide candidate-actions" style={{ justifyContent: 'flex-start', alignItems: 'center' }}>
      <button type="button" onClick={copyPrevious}>複製上一張需求單<span>{`（#${previousOrder.id} · ${previousOrder.job_type}）`}</span></button>
      {copiedOrderId === previousOrder.id && <p role="status">已帶入上一張需求單的被照顧人與條件，送出前可修改；預計到職日期與發文日未複製。</p>}
    </div>}
    <div className="order-create-section-heading form-wide"><span>01</span><div><h3>需求內容</h3><p>填寫工作類型與預計到職資訊。</p></div></div>
    <label>工作類型<select value={orderForm.jobType} onChange={event => update({ jobType: event.target.value })}><option value="家庭看護">家庭看護</option><option value="家庭幫傭">家庭幫傭</option><option value="機構看護工">機構看護工</option><option value="工廠技術工">工廠技術工</option><option value="農工">農工</option></select></label>
    <label>需求人數<input type="number" min="1" max="100" required value={orderForm.headcount} onChange={event => update({ headcount: event.target.value })}/></label>
    <label>預計到職日期<input type="date" value={orderForm.expectedStartDate} onChange={event => update({ expectedStartDate: event.target.value })}/></label>
    <label className="form-wide">工作內容／條件<textarea rows="3" value={orderForm.description} onChange={event => update({ description: event.target.value })}/></label>
    <div className="order-create-section-heading form-wide"><span>02</span><div><h3>薪資與工作期間</h3><p>選填項目可於後續與仲介確認。</p></div></div>
    <OptionalFields title="預計月薪、工作天數、發文日（選填）" hasValue={Boolean(orderForm.monthlySalary||orderForm.workMonths||orderForm.workDays||orderForm.issueDate)}>
      <label>預計月薪（新臺幣，選填）<input type="number" min="1" max="1000000" inputMode="numeric" value={orderForm.monthlySalary} onChange={event => update({ monthlySalary: event.target.value })}/></label>
      <WorkPeriodFields months={orderForm.workMonths} days={orderForm.workDays} onChange={update}/>
      <label>發文日（選填）<input type="date" value={orderForm.issueDate} onChange={event => update({ issueDate: event.target.value })}/><small>自發文日起 6+3 個月有效期限。還沒拿到核准函可先留空，拿到後請立刻補上。</small></label>
    </OptionalFields>
    {needsCareRecipient(orderForm.jobType)&&<CareRecipientFields value={orderForm.careRecipient} invalid={orderFormError?.fields||[]} onChange={careRecipient => update({ careRecipient })}/>}
    <div className="order-create-section-heading form-wide"><span>03</span><div><h3>所屬仲介</h3><p>需求將送交下列仲介機構處理。</p></div></div>
    <label className="form-wide">所屬台灣仲介<input value={employerAgency?.name || '尚未指派台灣仲介，請聯絡管理者協助設定'} readOnly/></label>
    {employerAgency&&<label>指定業務（選填）<select value={orderForm.brokerMemberId} onChange={event => update({ brokerMemberId: event.target.value })}><option value="">不指定業務</option>{data.agencyContacts.filter(member => Number(member.agency_id) === agencyId).map(member => <option key={member.id} value={member.id}>{member.display_name}</option>)}</select></label>}
    {!employerActive&&<p className="hr-request-error form-wide" role="status">雇主資料目前已停用；雖已指派台灣仲介，仍需聯絡管理者啟用雇主資料後才能建立需求單。</p>}
    <div className="order-create-actions form-wide">{orderFormError?<p className="hr-request-error order-create-error" role="alert" id="order-create-error">{orderFormError.message}</p>:<p>送出後即可在「需求與配對」追蹤指定人選與面試進度。</p>}<button type="submit" aria-describedby={orderFormError?'order-create-error':undefined} disabled={orderSubmitting||!employerAgency||!employerActive}>{orderSubmitting?'送出中…':!employerActive?'雇主資料已停用，請聯絡管理者':employerAgency?'建立需求單':'請聯絡管理者設定所屬仲介'}</button></div>
  </form>;
}

// 需求單驗證失敗時，捲動並聚焦到第一個有問題的被照顧人欄位（錯誤訊息另外顯示在送出按鈕旁）。
export function focusOrderField(form, field) {
  const target = form?.querySelector(`[data-care-field="${field}"]`);
  if (!target) return;
  target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const control = target.matches('input,select,textarea') ? target : target.querySelector('input,select,textarea');
  control?.focus({ preventScroll: true });
}

// 需求單狀態標籤（管理員版）：只要有已錄用的人選就顯示「已錄用」，
// 避免只看到英文 status 或「媒合中」。成員端面板維持顯示原始 status。
function matchingOrderStatus(order, candidates) {
  if (order.status === 'cancelled') return '已取消';
  if ((candidates || []).some(candidate => Number(candidate.job_order_id) === Number(order.id) && candidate.status === 'passed')) return '已錄用';
  return ({ open: '媒合中', sent: '已送出', filled: '已額滿' })[order.status] || order.status;
}

const matchingQueryHit = (order, query) => {
  if (!query.trim()) return true;
  const q = query.trim().toLowerCase();
  return String(order.id).includes(q) || String(order.employer_name || '').toLowerCase().includes(q) || String(order.job_type || '').toLowerCase().includes(q) || String(order.description || '').toLowerCase().includes(q);
};

// 台灣仲介「代雇主操作」面板：成員端與管理員版共用。
// 只選得到該機構所屬雇主（employers 已由父層依機構過濾）；建立／編輯／刪除
// 需求單的 API 差異留在父層的 act.submit* 函式。
function ActForEmployerPanel({ mode, employers, jobOrders, matchingData, act, onNavigate, onEditEmployer }) {
  const isAdmin = mode === 'admin';
  const actEmployer = employers.find(item => Number(item.id) === Number(act.employerId)) || null;
  // 已取消／已錄用額滿的需求單配對已完成，不出現在需求與配對（含代雇主操作列表）。
  const actOrders = actEmployer ? jobOrders.filter(order => Number(order.employer_id) === Number(actEmployer.id) && isActiveMatchingOrder(order, matchingData.orderAgencies, matchingData.orderRoutes, matchingData.orderCandidates)) : [];
  return <section className="hr-member-card" style={isAdmin ? { marginTop: 20 } : undefined}>
    <h2>代雇主操作</h2>
    <p>{isAdmin
      ? '選一位這間機構所屬的雇主，以系統管理員身分幫他建立／編輯／刪除需求單；雇主文件在「必要文件」分頁上傳。所有代操作都會留下操作紀錄。'
      : '選一位自己機構所屬的雇主，幫他建立／編輯／刪除需求單；選工、面試、錄用在下方需求單的「代雇主處理進度」操作，雇主文件在「必要文件」分頁上傳。所有代操作都會留下操作紀錄。'}</p>
    <label className={isAdmin ? styles.actEmployerSelect : undefined}>選擇雇主
      <select value={act.employerId} onChange={event => act.onEmployerChange(event.target.value)}>
        <option value="">請選擇所屬雇主</option>
        {employers.map(item => <option key={item.id} value={item.id}>{item.name}{item.status !== 'active' ? '（已停用）' : ''}</option>)}
      </select>
    </label>
    {!employers.length && <p>目前尚無所屬雇主。</p>}
    {actEmployer && <>
      <p role="status" className={isAdmin ? styles.actEmployerBanner : undefined} style={isAdmin ? undefined : { background: '#fff7e6', border: '1px solid #e8c87a', borderRadius: 10, padding: '10px 14px', fontWeight: 700 }}>正在幫雇主「{actEmployer.name}」操作，請確認雇主已同意。</p>
      <div className="candidate-actions">
        <button type="button" onClick={() => onEditEmployer(actEmployer)}>編輯雇主資料</button>
        <button type="button" onClick={() => onNavigate('documents')}>上傳雇主文件</button>
        <button type="button" onClick={() => act.onToggleLog()}>{act.showLog ? '收起操作紀錄' : '查看雇主操作紀錄'}</button>
      </div>
      {act.showLog && <HrEmployerActivityLog key={actEmployer.id} employerId={actEmployer.id} />}
      <h3>幫「{actEmployer.name}」建立需求單</h3>
      <EmployerOrderForm data={{ ...matchingData, employers: [actEmployer], agencyContacts: matchingData.agencyContacts || [] }} activeTaiwanAgencies={act.formAgencies} orderForm={act.orderForm} setOrderForm={act.setOrderForm} submitOrder={event => act.submitOrderForEmployer(event, actEmployer)} orderSubmitting={act.orderSubmitting} orderFormError={act.orderFormError} clearOrderFormError={act.clearOrderFormError} />
      <h3>「{actEmployer.name}」的需求單（{actOrders.length} 張）</h3>
      {actOrders.length ? actOrders.map(order => <article className="worker-case" key={order.id}>
        <strong>{`需求 #${order.id} · ${order.job_type} · ${order.headcount} 人 · ${isAdmin ? matchingOrderStatus(order, matchingData.orderCandidates) : order.status}`}</strong>
        {canEditEmployerOrder(order, matchingData.orderRoutes || [], matchingData.orderCandidates || []) && act.editingOrderId !== Number(order.id) && <div className="candidate-actions">
          <button type="button" onClick={() => act.editOrder(order)}>代雇主編輯需求</button>
          <button type="button" className="candidate-reject" onClick={() => void act.deleteOrder(order)}>代雇主刪除需求</button>
        </div>}
        {act.editingOrderId === Number(order.id) && <form className="worker-form order-form" onSubmit={event => act.submitOrderEdit(event, order)}>
          <label>工作類型<select value={act.orderEditForm.jobType} onChange={event => act.setOrderEditForm(current => ({ ...current, jobType: event.target.value }))}><option value="家庭看護">家庭看護</option><option value="家庭幫傭">家庭幫傭</option><option value="機構看護工">機構看護工</option><option value="工廠技術工">工廠技術工</option><option value="農工">農工</option></select></label>
          <label>需求人數<input type="number" min="1" max="100" required value={act.orderEditForm.headcount} onChange={event => act.setOrderEditForm(current => ({ ...current, headcount: event.target.value }))} /></label>
          <label>預計到職日期<input type="date" value={act.orderEditForm.expectedStartDate} onChange={event => act.setOrderEditForm(current => ({ ...current, expectedStartDate: event.target.value }))} /></label>
          <label className="form-wide">工作內容／條件<textarea rows="3" value={act.orderEditForm.description} onChange={event => act.setOrderEditForm(current => ({ ...current, description: event.target.value }))} /></label>
          <div className="candidate-actions"><button type="submit" disabled={act.orderSubmitting}>儲存修改</button><button type="button" onClick={() => act.cancelOrderEdit()}>取消</button></div>
        </form>}
      </article>) : <p>這位雇主目前沒有進行中的需求單。</p>}
    </>}
  </section>;
}

// 需求與配對列表：台灣仲介看派工（orderAgencies）、菲律賓仲介看路線（orderRoutes）。
// 管理員版有搜尋與收合、列出該機構全部派工／路線；成員端顯示負責業務、
// 被照顧人與下一步，菲律賓成員端只列進行中需求且指定工作者的資格較嚴
// （職類相符、未建案件、未重複指定），並可撤回指定。差異以 mode 區分，行為不變。
function MatchingOrders({ mode, agencyType, agencyId, data, matchingData, handlers, focusOrderId = null, focusKey = 0, onHired }) {
  const isAdmin = mode === 'admin';
  const isTaiwan = agencyType === 'taiwan';
  // 搜尋記憶（第三輪第 12 項）：成員端與管理員版、台／菲各一份，重新整理保留。
  const [matchingQuery, setMatchingQuery] = useListMemoryState(`matching-${mode}-${agencyType}`, '');
  const [collapsedOrders, setCollapsedOrders] = useState({});
  // 今天要推的停滯需求列定位：搜尋只留該需求單並展開（管理員版預設收合）。
  useEffect(() => {
    if (!focusKey || focusOrderId == null) return;
    // 管理員版用搜尋只留該單；成員端清搜尋確保該單可見，再捲到該單（不藏其他需求單）。
    setMatchingQuery(isAdmin ? String(focusOrderId) : '');
    setCollapsedOrders(current => ({ ...current, [focusOrderId]: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在新的定位請求時套用
  }, [focusKey]);
  const orderOf = row => (matchingData.jobOrders || []).find(item => Number(item.id) === Number(row.job_order_id));

  const header = isAdmin
    ? <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>需求與配對</h2>
        <input type="search" placeholder="搜尋需求單編號、雇主或職類…" value={matchingQuery} onChange={event => setMatchingQuery(event.target.value)} style={{ minWidth: 260, minHeight: 38, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--line)', background: '#fff', fontSize: '13px' }} />
      </div>
    : <><h2>{isTaiwan ? '雇主需求與媒合進度' : '收到的工作需求與指定工作者'}</h2>
        <HrSearchBar value={matchingQuery} onChange={setMatchingQuery} placeholder="搜尋需求單編號、雇主或職類…" style={{ marginBottom: 12 }} /></>;

  const articleShell = (key, order, body) => {
    if (!isAdmin) return <article className="worker-case" key={key} id={`matching-order-${order.id}`}><strong>{`需求 #${order.id} · ${order.employer_name} · ${order.job_type} · ${order.headcount} 人`}</strong>{body}</article>;
    const collapsed = collapsedOrders[order.id] ?? true;
    return <article className="worker-case" key={key} id={`matching-order-${order.id}`} style={{ display: 'grid', gap: '10px', padding: '16px', margin: '12px 0', border: '1px solid var(--line-soft)', borderRadius: '14px', background: '#fafcfb' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <button type="button" onClick={() => setCollapsedOrders(current => ({ ...current, [order.id]: !collapsed }))} style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 0, padding: 0, font: 'inherit', fontWeight: 700, cursor: 'pointer', color: 'var(--ink)' }}>
          <ChevronDown size={18} style={{ transform: collapsed ? 'rotate(-90deg)' : 'none', transition: 'transform 0.15s' }} />
          <span>{`需求 #${order.id} · ${order.employer_name} · ${order.job_type} · ${order.headcount} 人`}</span>
        </button>
        <span style={{ fontSize: '12px', padding: '3px 8px', borderRadius: '6px', background: '#e8f3ed', color: '#176b54', fontWeight: 700 }}>{matchingOrderStatus(order, matchingData.orderCandidates)}</span>
      </div>
      {!collapsed && body}
    </article>;
  };

  const orderIntro = (order, extraLine) => <>
    <p style={isAdmin ? { margin: 0, color: 'var(--ink-3)', fontSize: '13px' } : undefined}>{order.description || '未填工作說明'}</p>
    {!isAdmin && <><CareRecipientSummary value={order.care_recipient} /><OrderExtraSummary order={order} /><p>{extraLine}</p></>}
    <OrderJourney order={order} data={matchingData} />
    {!isAdmin && <HrNextSteps kind="order" order={order} data={matchingData} agencyType={agencyType} />}
  </>;

  if (isTaiwan) {
    const dispatches = matchingData.orderAgencies || [];
    // 成員端資料已由伺服器限縮為自己機構；管理員版要再依選定機構與搜尋字過濾。
    // 已取消／已錄用額滿的需求單不出現在需求與配對（成員端與管理員代入版相同）。
    const shown = isAdmin
      ? dispatches.filter(dispatch => { const order = orderOf(dispatch); return order && Number(dispatch.taiwan_agency_id) === Number(agencyId) && isActiveMatchingOrder(order, matchingData.orderAgencies, matchingData.orderRoutes, matchingData.orderCandidates) && matchingQueryHit(order, matchingQuery); })
      : dispatches.filter(dispatch => { const order = orderOf(dispatch); return order && isActiveMatchingOrder(order, matchingData.orderAgencies, matchingData.orderRoutes, matchingData.orderCandidates) && matchingQueryHit(order, matchingQuery); });
    if (!isAdmin && !dispatches.length) return null;
    return <section className="hr-member-card" style={isAdmin ? { marginTop: 20 } : undefined}>
      {header}
      {shown.length ? shown.map(dispatch => {
        const order = orderOf(dispatch);
        if (!order) return null;
        const candidates = (matchingData.orderCandidates || []).filter(candidate => Number(candidate.job_order_id) === Number(order.id));
        return articleShell(dispatch.id, order, <>
          {orderIntro(order, `負責業務：${dispatch.broker_name || '未指定，由機構分派'}`)}
          {candidates.length ? candidates.map(candidate => isAdmin
            ? <div key={candidate.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '8px 12px', background: '#fff', borderRadius: '10px', border: '1px solid var(--line)' }}><p style={{ margin: 0 }}>{candidate.worker_name} · {recommendationStatus(candidate)}</p>{interviewTimeLabel(candidate) && <small>{interviewTimeLabel(candidate)}</small>}<HrCandidateDeposit candidate={candidate} canEdit onChanged={handlers.refresh} /></div>
            : <div key={candidate.id}><p>{candidate.worker_name} · {recommendationStatus(candidate)}</p>{interviewTimeLabel(candidate) && <small>{interviewTimeLabel(candidate)}</small>}<HrCandidateDeposit candidate={candidate} canEdit onChanged={handlers.refresh} /></div>)
            : <p style={isAdmin ? { margin: 0, fontSize: '13px', color: 'var(--ink-3)' } : undefined}>{isAdmin ? '尚無指定人選' : '雇主挑選工作者後，系統會直接通知台灣與菲律賓仲介。'}</p>}
          <HrOrderAssist order={order} assignments={matchingData.orderAgencies} routes={matchingData.orderRoutes} candidates={matchingData.orderCandidates} onChanged={handlers.refresh} onHired={onHired} />
        </>);
      }) : <p>目前沒有符合條件的需求。</p>}
    </section>;
  }

  const routes = matchingData.orderRoutes || [];
  const shown = isAdmin
    ? routes.filter(route => { const order = orderOf(route); return order && Number(route.philippines_agency_id) === Number(agencyId) && isActiveMatchingOrder(order, matchingData.orderAgencies, matchingData.orderRoutes, matchingData.orderCandidates) && matchingQueryHit(order, matchingQuery); })
    : routes.filter(route => { const order = orderOf(route); return order && isActiveMatchingOrder(order, matchingData.orderAgencies, matchingData.orderRoutes, matchingData.orderCandidates) && matchingQueryHit(order, matchingQuery); });
  if (!isAdmin && !routes.length) return null;
  return <section className="hr-member-card" style={isAdmin ? { marginTop: 20 } : undefined}>
    {header}
    {shown.length ? shown.map(route => {
      const order = orderOf(route);
      const dispatch = (matchingData.orderAgencies || []).find(row => Number(row.id) === Number(route.order_agency_id));
      if (!order) return null;
      // 代入與成員端同一篩選：本機構、啟用中、職類相符、沒有進行中案件（只有已結案案件的回鍋工作者可再指定）。
      const eligibleWorkers = sortByRecommendation((data.workers || []).filter(worker => Number(worker.agency_id) === Number(agencyId) && worker.status === 'active' && workerJobTypeMatchesOrder(worker.job_preference, order.job_type) && !(data.cases || []).some(item => Number(item.worker_id) === Number(worker.id) && item.status !== 'closed') && !(matchingData.orderCandidates || []).some(candidate => Number(candidate.route_id) === Number(route.id) && Number(candidate.worker_id) === Number(worker.id) && candidate.status !== 'proposed')));
      const submitCandidate = async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        // 批次指定（第 15 項）：可多選工作者一次指定，逐筆結果由父層訊息回報；只選一位走原單筆路徑。
        const workerIds = fields.getAll('workerId').filter(Boolean);
        const ok = workerIds.length > 1 && handlers.submitCandidatesBatch
          ? await handlers.submitCandidatesBatch(route, workerIds, fields.get('notes'))
          : await handlers.submitCandidate(route, workerIds[0], fields.get('notes'));
        if (ok) form.reset();
      };
      const workerOption = worker => <option key={worker.id} value={worker.id}>{worker.name} · {worker.job_preference || '未填意向'}{matchScoreText(worker) ? ` · ${matchScoreText(worker)}` : ''}{matchReasonTexts(worker).length ? `（${matchReasonTexts(worker).slice(0, 2).join('、')}）` : ''}</option>;
      return articleShell(route.id, order, <>
        {orderIntro(order, `承接機構：${route.philippines_agency_name}（菲律賓仲介作業） · 台灣業務：${dispatch?.broker_name || '未指定'}`)}
        {isAdmin
          ? <form className="agency-choice" style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginTop: '6px' }} onSubmit={submitCandidate}>
              <select name="workerId" required multiple size={Math.min(6, Math.max(2, eligibleWorkers.length))} aria-label="選擇工作者（可多選批次指定，依媒合分數排序）" style={{ flex: '1 1 200px', minHeight: '38px', padding: '6px 12px', borderRadius: '8px', border: '1px solid var(--line)', background: '#fff' }}>{eligibleWorkers.map(workerOption)}</select>
              <input name="notes" placeholder="指定說明（選填）" style={{ flex: '1 1 180px', minHeight: '38px', padding: '6px 12px', borderRadius: '8px', border: '1px solid var(--line)', background: '#fff' }} />
              <button style={{ minHeight: '38px', padding: '0 16px', borderRadius: '8px', background: '#176b54', color: '#fff', border: 0, fontWeight: 700, cursor: 'pointer' }} disabled={!eligibleWorkers.length}>指定給雇主面試</button>
            </form>
          : <>
              <form className="agency-choice" onSubmit={submitCandidate}>
                <label>指定所屬工作者（可多選批次指定，依文件／訓練／語言媒合排序）<select name="workerId" required multiple size={Math.min(6, Math.max(2, eligibleWorkers.length))}>{eligibleWorkers.map(workerOption)}</select></label>
                {eligibleWorkers.length === 0 && <small>目前沒有與此需求單職類相符、沒有進行中案件的可用工作者。</small>}
                <label>指定說明<input name="notes" /></label>
                <button disabled={!eligibleWorkers.length}>指定給雇主面試</button>
              </form>
              <HrRecommendationHistory candidates={(matchingData.orderCandidates || []).filter(candidate => Number(candidate.route_id) === Number(route.id))} onWithdraw={handlers.withdrawCandidate} busy={handlers.withdrawing} />
            </>}
      </>);
    }) : <p>目前沒有符合條件的工作需求。</p>}
  </section>;
}

// 管理員代入版「文件」的工作者必要文件（第二輪第 16 項）：以前只有名稱＋狀態的
// 唯讀清單，審核／上傳要鑽進工作者頁；現在比照菲律賓成員端文件卡，同一頁就能
// 檢視、核准、退回補件（必填原因）、上傳／重新上傳、標示適用與否。
// API 全部沿用既有的（review／requirement-applicability／POST /api/hr/documents），
// 三者本來就開放系統管理員，不放寬任何權限；成員端不走這個元件（用 slots）。
// 工作者名單從 matchingData（全量）依這間機構的 requirements 反推：台灣版
// data.workers 是該台灣機構所屬工作者（通常沒有），案件工作者不在裡面。
function AdminWorkerDocuments({ data, matchingData, focus, onChanged }) {
  const [busy, setBusy] = useState('');
  const [returningId, setReturningId] = useState(null);
  const [returnReason, setReturnReason] = useState('');
  const [error, setError] = useState('');
  const requirements = data.requirements || [];
  const pool = matchingData?.workers || data.workers || [];
  const workers = pool.filter(person => requirements.some(item => Number(item.worker_id) === Number(person.id)));
  const olderSubs = useOlderSubmissions();
  const [batchApproveIds, setBatchApproveIds] = useState({});
  const [batchWorkerId, setBatchWorkerId] = useState('');
  const batchCandidates = batchApproveCandidates(requirements);
  const batchSelected = requirements.filter(item => batchApproveIds[item.id] && canBatchReview(item));
  const batchApproveSelected = batchSelected.filter(canBatchApprove);
  async function batchReview(decision, reason = '') {
    const targets = decision === 'approved' ? batchApproveSelected : batchSelected;
    if (!targets.length || busy) return false;
    setBusy('review-batch'); setError('');
    try {
      const { failedIds } = await reviewBatchRequest(targets, decision, reason);
      const keep = Object.fromEntries(batchSelected.filter(item => !targets.includes(item) || failedIds.includes(item.id)).map(item => [item.id, true]));
      setBatchApproveIds(keep);
      await onChanged();
      return !failedIds.length;
    } catch (err) { setError(err.message); return false; } finally { setBusy(''); }
  }
  const batchApprove = () => batchReview('approved');
  const batchReturn = reason => batchReview('returned', reason);
  const uploadFile = (file, item) => {
    if (!file || file.size <= 0 || file.size > 10 * 1024 * 1024) { setError('文件大小需介於 1 byte 到 10 MB。'); return Promise.resolve(false); }
    const form = new FormData();
    form.set('requirementId', String(item.id));
    form.set('file', file);
    return act(`upload-${item.id}`, () => fetch('/api/hr/documents', { method: 'POST', body: form }));
  };
  const batchWorker = workers.find(person => String(person.id) === String(batchWorkerId))
    || workers.find(person => requirements.some(item => Number(item.worker_id) === Number(person.id) && workerNeedsUpload(item)));

  async function act(key, run) {
    setBusy(key); setError('');
    try {
      const response = await run();
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '操作失敗，請稍後再試。');
      await onChanged();
      return true;
    } catch (err) { setError(err.message); return false; }
    finally { setBusy(''); }
  }
  const patch = payload => fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const review = (item, decision, reason = '') => act(`review-${item.id}`, () => patch({ type: 'review', submissionId: item.latest_submission_id, decision, reason }));
  const setApplicability = item => act(`applicability-${item.id}`, () => patch({ type: 'requirement-applicability', requirementId: item.id, applicable: !item.applicable }));
  const upload = (event, item) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    // 選檔案與拍照上傳是兩個 file 欄位，取有選到檔案的那個。
    const picked = form.getAll('file').find(file => file && file.size > 0);
    if (!picked) { setError('請先選擇檔案或拍照上傳。'); return; }
    if (picked.size > 10 * 1024 * 1024) { setError('文件大小需介於 1 byte 到 10 MB。'); return; }
    const uploadForm = new FormData();
    uploadForm.set('requirementId', String(item.id));
    uploadForm.set('file', picked);
    const note = String(form.get('note') || '');
    if (note) uploadForm.set('note', note);
    void act(`upload-${item.id}`, () => fetch('/api/hr/documents', { method: 'POST', body: uploadForm }));
  };

  const renderItem = item => {
    const history = olderSubs.historyFor(item, data.submissions || []);
    const latest = history[0];
    return <div className="document-item" key={item.id}>
      <div className="document-heading">
        <div><strong>{item.name}</strong>{item.entry_gate&&<small>初審文件：通過後才能安排訓練</small>}{item.applicability&&<small>{item.applicability}</small>}</div>
        <span className={`doc-status doc-${item.applicable ? item.status : 'na'}`}>{!item.applicable ? '不適用' : (DOCUMENT_STATUS_LABELS[item.status] || item.status)}</span>
      </div>
      {item.review_reason&&item.applicable&&item.status==='returned'&&<p className="return-note">補件原因：{item.review_reason}</p>}
      {item.status==='submitted'&&latest?.precheck&&<HrDocumentPrecheck submissionId={latest.id} check={latest.precheck} audience="reviewer"/>}
      {history.length>0&&<div className="document-history">{history.slice(0, 1).map(sub=><div key={sub.id}><span>{`第${sub.version_number}版 · ${sub.original_filename}`}</span><span>{sub.decision==='approved'?'合格':sub.decision==='returned'?`退件：${sub.review_reason||''}`:'審核中'}</span><a href={`/api/hr/documents/${sub.id}?preview=1`} target="_blank" rel="noreferrer">檢視</a></div>)}{history.length>1&&<details className="document-history-older"><summary>查看舊版本</summary>{history.slice(1).map(sub=><div key={sub.id}><span>{`第${sub.version_number}版 · ${sub.original_filename}`}</span><span>{sub.decision==='approved'?'合格':sub.decision==='returned'?`退件：${sub.review_reason||''}`:'審核中'}</span><a href={`/api/hr/documents/${sub.id}?preview=1`} target="_blank" rel="noreferrer">檢視</a></div>)}</details>}{olderSubs.hasOlder(item,history.length)&&<button type="button" className="table-action" disabled={olderSubs.loadingRequirementId===item.id} onClick={()=>void olderSubs.loadOlder(item,history)}>{olderSubs.loadingRequirementId===item.id?'載入中…':`載入更舊版本（共 ${item.submission_count} 版）`}</button>}</div>}
      {item.applicable&&<details className={`upload-toggle${item.status==='approved'||item.status==='submitted'?' upload-toggle-quiet':''}`}>
        <summary>{item.status==='missing'?'上傳文件':'重新上傳'}</summary>
        <form className="upload-row" onSubmit={event=>upload(event,item)}><HrFilePicker name="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"/><HrFilePicker name="file" accept="image/jpeg,image/png" capture="environment"/><small className="upload-hint">PDF、JPG、PNG，每份 10 MB 以內；手機可直接拍照上傳</small><input name="note" placeholder="補件說明（選填）"/><button disabled={busy===`upload-${item.id}`}>{busy===`upload-${item.id}`?'上傳中…':item.status==='returned'?'重新上傳':'上傳文件'}</button></form>
      </details>}
      {canBatchReview(item)&&<label className="batch-approve-check"><input type="checkbox" checked={Boolean(batchApproveIds[item.id])} disabled={Boolean(busy)} onChange={event=>setBatchApproveIds(current=>({...current,[item.id]:event.target.checked}))}/> 加入批次審核{canBatchApprove(item)?'（預檢通過）':''}</label>}
      <div className="document-actions">
        {item.applicability&&item.status!=='submitted'&&<button type="button" className="table-action" disabled={busy===`applicability-${item.id}`} onClick={()=>void setApplicability(item)}>{item.applicable?'標示不適用':'確認適用'}</button>}
        {item.status==='submitted'&&item.latest_submission_id&&<>
          <button type="button" className="table-action" disabled={busy===`review-${item.id}`} onClick={()=>void review(item,'approved')}>{busy===`review-${item.id}`?'儲存中…':'核准文件'}</button>
          <button type="button" className="table-action" disabled={busy===`review-${item.id}`} onClick={()=>{setReturningId(item.id);setReturnReason('');setError('');}}>退回補件</button>
        </>}
      </div>
      {returningId===item.id&&<form className="return-document-form" onSubmit={event=>{event.preventDefault();if(!returnReason.trim()){setError('請填寫補件原因。');return;}void review(item,'returned',returnReason.trim());}}>
        <label htmlFor={`admin-return-reason-${item.id}`}>補件原因（必填）</label>
        <textarea id={`admin-return-reason-${item.id}`} required rows={3} value={returnReason} onChange={event=>setReturnReason(event.target.value)}/>
        <div className="document-actions"><button type="submit" className="table-action" disabled={busy===`review-${item.id}`}>{busy===`review-${item.id}`?'送出中…':'退回並通知工作者'}</button><button type="button" className="table-action" onClick={()=>setReturningId(null)}>取消</button></div>
      </form>}
    </div>;
  };

  return <section className="hr-member-card">
    <h2>必要文件與審核</h2>
    {error&&<p className="hr-request-error" role="alert">{error}</p>}
    <HrDocumentBatchApprove candidateCount={batchCandidates.length} selectedCount={batchSelected.length} approveCount={batchApproveSelected.length} busy={Boolean(busy)}
      onSelectAll={() => setBatchApproveIds(Object.fromEntries(batchCandidates.map(item => [item.id, true])))}
      onClear={() => setBatchApproveIds({})} onApprove={batchApprove} onReturn={batchReturn} />
    {batchWorker&&<div>
      <label>多檔上傳的工作者
        <select value={String(batchWorker.id)} onChange={event => setBatchWorkerId(event.target.value)}>
          {workers.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
      </label>
      <HrDocumentBatchUpload key={batchWorker.id}
        items={requirements.filter(item => Number(item.worker_id) === Number(batchWorker.id) && workerNeedsUpload(item))}
        onUpload={uploadFile} disabled={Boolean(busy)} />
    </div>}
    {workers.length
      ? <HrDocumentReviewList focusWorkerId={focus?.workerId ?? null} focusFilter={focus?.docFilter ?? null} focusKey={focus?.key || 0} workers={workers} requirements={requirements} renderItem={renderItem} />
      : <p>目前沒有必要文件項目。</p>}
    {/* 案件必備證照唯讀投影＋寫個人紀錄入口（第二輪第 14 項）：管理員代入版與
        仲介成員端共用同一元件，後端以管理員身分驗權限，不放寬。 */}
    <HrCaseCertifications cases={data.cases || []} certifications={data.certifications || []}
      canUpdate onChanged={onChanged} onError={setError} />
  </section>;
}

// 菲律賓仲介「進度管理」（管理員版專屬分頁；成員端沒有這個分頁，
// 工作者進度在來台程序與工作者資料處理）。
function ProgressManage({ data, onOpenWorker }) {
  const [progressQuery, setProgressQuery] = useListMemoryState('admin-progress-manage', '');
  const workers = data.workers || [];
  return <div style={{ marginTop: 20 }} className="hr-member-card">
    <h2>進度管理</h2>
    <p style={{ color: '#5b6b62' }}>每位工作者的文件進度與案件階段一覽，點「進度安排」進去填護照、TDOS、簽證等日期。</p>
    <HrSearchBar value={progressQuery} onChange={setProgressQuery} placeholder="搜尋工作者姓名" style={{ marginBottom: 14 }} />
    {workers.filter(worker => !progressQuery.trim() || String(worker.name || '').toLowerCase().includes(progressQuery.trim().toLowerCase())).map(worker => {
      const docs = (data.requirements || []).filter(item => Number(item.worker_id) === Number(worker.id) && item.required && item.applicable);
      const approved = docs.filter(item => item.status === 'approved').length;
      const returned = docs.filter(item => item.status === 'returned').length;
      const missing = docs.filter(item => item.status === 'missing').length;
      const workerCase = (data.cases || []).find(item => Number(item.worker_id) === Number(worker.id));
      const pct = docs.length ? Math.round(approved / docs.length * 100) : 0;
      return <div key={worker.id} style={{ padding: '14px 16px', marginBottom: 10, border: '1px solid #e3ebe6', borderLeft: `4px solid ${returned ? '#dc2626' : pct === 100 ? '#2f9d7c' : '#d9a441'}`, borderRadius: 14, background: '#fff' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <strong>{worker.name}</strong>
          <span style={{ color: '#5b6b62', fontSize: '.9rem' }}>{workerCase ? `${workerCase.case_number || ''} · 階段 ${workerCase.stage || '-'}` : '尚未有案件'}</span>
        </div>
        <div style={{ height: 8, borderRadius: 999, background: '#e8efea', margin: '10px 0 6px' }}><div style={{ width: `${pct}%`, height: '100%', borderRadius: 999, background: '#2f9d7c' }} /></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ color: '#5b6b62', fontSize: '.9rem' }}>必要文件 {approved}/{docs.length} 已合格{missing ? ` · 待收件 ${missing}` : ''}{returned ? ` · 退件 ${returned}` : ''}</span>
          <button type="button" onClick={() => onOpenWorker(worker)} style={{ padding: '8px 18px', border: 0, borderRadius: 11, background: 'linear-gradient(135deg,#176b54,#2f9d7c)', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>進度安排</button>
        </div>
      </div>;
    })}
    {!workers.length && <p>這家仲介目前沒有工作者。</p>}
  </div>;
}

export default function HrAgencyWorkspaceTabs({
  mode, agencyType, agencyId, data, matchingData = data, activeTab, onNavigate,
  isAgencyAdmin = false, editingEmployer = false, handlers, act, slots = {},
}) {
  const isAdmin = mode === 'admin';
  const isTaiwan = agencyType === 'taiwan';
  // 權限紅線：成員端不帶 agencyId（伺服器依登入身分限縮自己機構），
  // 只有管理員代入版才把選定機構帶進子元件查詢。
  const scopedAgencyId = isAdmin ? agencyId : null;
  const scopedKey = name => (isAdmin ? `${name}-${agencyId}` : undefined);
  const tabStyle = isAdmin ? { marginTop: 20 } : undefined;
  const [openProcessCases, setOpenProcessCases] = useState({});
  const [processCaseQuery, setProcessCaseQuery] = useListMemoryState(`process-cases-${mode}-${agencyType}`, '');
  // 今天要推列的落點定位（第二輪第 6 項）：target 帶工作者／案件／需求單／文件篩選，
  // key 每次點擊遞增，子清單只在 key 變化時套用，使用者之後手動操作不被拉回。
  const [focus, setFocus] = useState(null);
  const navigateWithTarget = (tab, target) => {
    if (target) {
      setFocus({ ...target, key: Date.now() });
      if (target.caseNumber) setProcessCaseQuery(target.caseNumber);
      if (target.caseId != null) {
        setOpenProcessCases(current => ({ ...current, [target.caseId]: true }));
        const caseItem = (data.cases || []).find(row => Number(row.id) === Number(target.caseId));
        if (caseItem) setProcessCaseQuery(caseItem.case_number || '');
      }
    }
    onNavigate(tab, target);
  };
  // 來台程序定位：切到分頁後捲到該案件（已在 navigateWithTarget 展開並以案件編號篩選）。
  useEffect(() => {
    if (activeTab !== 'process' || focus?.caseId == null) return;
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => {
      document.getElementById(`process-case-${focus.caseId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
    return () => cancelAnimationFrame(frame);
  }, [activeTab, focus]);

  // 代雇主建單成功後定位到該單的選工區（第三輪第 5 項）：父層送出成功後發事件，
  // 這裡展開該單並捲過去，不用捲過全部需求單找。管理員版另以搜尋只留該單（見 MatchingOrders）。
  useEffect(() => {
    const focusOrder = event => {
      const orderId = Number(event.detail?.orderId);
      if (Number.isSafeInteger(orderId) && orderId > 0) setFocus({ orderId, key: Date.now() });
    };
    window.addEventListener('hr:focus-matching-order', focusOrder);
    return () => window.removeEventListener('hr:focus-matching-order', focusOrder);
  }, []);
  // 聊天案件面板跳轉（第三輪第 14 項）：仲介版用既有 navigateWithTarget 定位
  // （展開該案件／文件定位工作者），與今天要推列同一套落點。管理員代入版
  // 聊天在管理頁、此元件未掛載時不觸發。
  useEffect(() => {
    const openCaseTarget = event => {
      const { action, caseId, workerId } = event.detail || {};
      if (action === 'workerProgress') navigateWithTarget('process', { caseId: caseId ?? null, workerId: workerId ?? null });
      else if (action === 'documentReview') navigateWithTarget('documents', { caseId: caseId ?? null, workerId: workerId ?? null, docFilter: 'submitted' });
    };
    window.addEventListener('hr:open-case-target', openCaseTarget);
    return () => window.removeEventListener('hr:open-case-target', openCaseTarget);
  });
  useEffect(() => {
    if (activeTab !== 'matching' || focus?.orderId == null) return undefined;
    const scroll = () => document.getElementById(`matching-order-${focus.orderId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const frame = requestAnimationFrame(() => requestAnimationFrame(scroll));
    const timer = window.setTimeout(scroll, 350);
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [activeTab, focus]);

  // 台灣管理員版「雇主」分頁的工作者列表比照成員端「案件相關工作者」：
  // data.workers 是該台灣機構所屬工作者（通常沒有），改從全量 matchingData
  // 依這間機構案件的 worker_id 反推；菲版與成員端維持 data.workers。
  const recordsWorkers = isAdmin && isTaiwan
    ? (matchingData?.workers || []).filter(person => (data.cases || []).some(item => Number(item.worker_id) === Number(person.id)))
    : data.workers;
  const ownEmployers = (data.employers || []).filter(item => Number(item.agency_id) === Number(agencyId));
  const ownEmployerIds = new Set(ownEmployers.map(item => Number(item.id)));

  return <>
    {activeTab === 'start' && (isAdmin
      ? <div style={tabStyle}><HrAgencyToday data={data} onNavigate={navigateWithTarget} /></div>
      : <HrAgencyToday data={data} onNavigate={navigateWithTarget} chatUnread />)}

    {/* 管理員版「更多」：比照成員端更多頁的清單樣式；成員端更多頁由 HrMemberPortal 自己渲染。 */}
    {activeTab === 'more' && isAdmin && <section className="hr-member-card" style={tabStyle}><h2>更多</h2><div className="workspace-more-list">{agencyWorkspaceMoreTabs({ agencyType, mode }).map(([tab, label, Icon]) => <button key={tab} type="button" onClick={() => onNavigate(tab)}><Icon size={18} aria-hidden="true"/><span>{label}</span><ChevronRight size={18} aria-hidden="true"/></button>)}</div><p>聊天在管理頁「聊天」處理（不分機構）；仲介相互認證在管理頁「名冊」的「仲介機構」處理。</p></section>}

    {activeTab === 'basic' && <>
      {slots.basicHeader}
      <div style={tabStyle}><HrAgencyProfile key={scopedKey('profile')} agencyId={scopedAgencyId} onSaved={handlers.refresh} /></div>
      {slots.basicExtra}
    </>}

    {activeTab === 'auditLog' && (isAdmin || isAgencyAdmin) && <div style={tabStyle}>
      <HrAgencyAuditLog key={scopedKey('audit')} agencyId={scopedAgencyId} />
    </div>}

    {activeTab === 'matching' && <>
      {isTaiwan && <ActForEmployerPanel mode={mode} employers={ownEmployers} jobOrders={data.jobOrders || []} matchingData={matchingData} act={act} onNavigate={onNavigate} onEditEmployer={handlers.editEmployer} />}
      <MatchingOrders mode={mode} agencyType={agencyType} agencyId={agencyId} data={data} matchingData={matchingData} handlers={handlers} focusOrderId={focus?.orderId ?? null} focusKey={focus?.key || 0} onHired={body => navigateWithTarget('process', { caseNumber: body?.case_number || '' })} />
      {slots.matchingHistory}
    </>}

    {activeTab === 'agencyEmployer' && <div style={tabStyle}>
      {isTaiwan ? <>
        {!editingEmployer && slots.recordsHeader}
        {!editingEmployer && <HrAgencyEmployerRecords data={{ ...data, agencyId }} onEdit={handlers.editEmployer} onAct={item => { act.onEmployerChange(String(item.id)); onNavigate('matching'); }} />}
        {slots.employerEditForm}
        {(isAdmin || (data.cases || []).length > 0) && <HrAgencyCaseRecords data={data} onStatus={handlers.caseStatus} onProgress={handlers.openWorkerProgress} />}
        {!editingEmployer && <HrPostArrival key={scopedKey('post-arrival')} agencyId={scopedAgencyId} />}
      </> : <>
        {!editingEmployer && <HrAgencyWorkerRequests key={scopedKey('worker-requests')} agencyId={scopedAgencyId} onChanged={handlers.refresh} />}
        {slots.employerEditForm}
      </>}
      {/* 工作者列表：菲版是所屬工作者、台版是案件相關工作者，兩邊都有。 */}
      {!editingEmployer && <HrAgencyWorkerRecords data={{ ...data, agencyId, workers: recordsWorkers }} philippines={!isTaiwan} onAdd={handlers.addWorker} onProfile={handlers.openWorkerProfile} onProgress={handlers.openWorkerProgress} onResume={handlers.downloadResume} resumeLoading={handlers.resumeLoading} onEdit={handlers.editWorker} onToggle={handlers.toggleWorker} onDelete={handlers.deleteWorker} />}
    </div>}
    {/* 成員端在其他分頁按「編輯雇主資料」時，表單也要出現（管理員版用 modal，不傳 slot）。 */}
    {activeTab !== 'agencyEmployer' && slots.employerEditForm}

    {activeTab === 'progressManage' && isAdmin && !isTaiwan && <ProgressManage data={data} onOpenWorker={handlers.openWorkerProgress} />}

    {activeTab === 'documents' && <div style={tabStyle}>
      {isTaiwan ? <>
        <HrEmployerDocuments key={scopedKey('employer-docs')} agencyId={scopedAgencyId} employers={ownEmployers} />
        <HrAgencyRecords key={scopedKey('records')} agencyId={scopedAgencyId} employers={ownEmployers} jobOrders={(data.jobOrders || []).filter(item => ownEmployerIds.has(Number(item.employer_id)))} cases={isAdmin ? (data.cases || []) : (data.cases || []).filter(item => ownEmployerIds.has(Number(item.employer_id)))} />
        {/* 工作者必要文件：成員端走 slot（台版唯讀檢視）；管理員版同一頁可審核／上傳。 */}
        {isAdmin ? <AdminWorkerDocuments key={scopedKey('worker-docs')} data={data} matchingData={matchingData} focus={focus} onChanged={handlers.refresh} /> : slots.documentsExtra}
      </> : isAdmin
        ? <AdminWorkerDocuments key={scopedKey('worker-docs')} data={data} matchingData={matchingData} focus={focus} onChanged={handlers.refresh} />
        : slots.documentsExtra}
    </div>}

    {activeTab === 'process' && <>
      {!isTaiwan && !isAdmin && <HrWelfareFollowups />}
      <section className="hr-member-card" style={tabStyle}>
        <h2>來台程序</h2>
        <HrBatchStepsPanel cases={data.cases || []} onChanged={handlers.refresh} />
        {!isTaiwan && isAdmin && <HrWelfareFollowups key={scopedKey('followups')} agencyId={scopedAgencyId} />}
        <HrSearchBar value={processCaseQuery} onChange={setProcessCaseQuery} placeholder="搜尋案件編號、工作者或雇主" ariaLabel="搜尋案件" style={{ marginBottom: 12 }} />
        {(data.cases || []).length ? (() => {
          const query = processCaseQuery.trim().toLowerCase();
          const shown = query ? data.cases.filter(caseItem => [caseItem.case_number, caseItem.worker_name, caseItem.employer_name].some(value => String(value || '').toLowerCase().includes(query))) : data.cases;
          if (!shown.length) return <p className="process-case-empty">找不到符合的案件。</p>;
          return shown.map(caseItem => {
            const caseSteps = (data.applicationSteps || []).filter(step => Number(step.case_id) === Number(caseItem.id));
            const doneCount = caseSteps.filter(step => step.completed_on).length;
            const nextStep = caseSteps.find(step => !step.completed_on);
            const open = openProcessCases[caseItem.id] ?? (focus?.caseNumber === caseItem.case_number || data.cases.length === 1);
            return <div className={`worker-case process-case${open ? '' : ' is-collapsed'}`} key={caseItem.id} id={`process-case-${caseItem.id}`}>
              <h3>
                <button type="button" className="process-case-toggle" aria-expanded={open} onClick={() => setOpenProcessCases(current => ({ ...current, [caseItem.id]: !open }))}>
                  <span className="process-case-title"><span>{[caseItem.case_number, caseItem.worker_name, caseItem.employer_name].filter(Boolean).join(' · ')}</span><small>{nextStep ? <><span>下一步：</span><span>{nextStep.label}</span></> : '所有步驟已完成'}</small></span>
                  <b className="process-case-count" title="已完成">{doneCount}/{caseSteps.length}</b>
                  <ChevronDown className="process-case-chevron" size={18} aria-hidden="true" />
                </button>
              </h3>
              {open && <>
                <HrNextSteps kind="case" steps={caseSteps} agencyType={agencyType} />
                {/* 步驟編輯兩邊同一套：成員端依 STEP_OWNERS 分工、管理員代入版全部可編
                    （API canManageStep 對 admin 本來就全開），儲存走父層 application-step。 */}
                <HrProcessRoutes steps={caseSteps} canEditStep={step => isAdmin || canManageStep('agency', agencyType, step.step_key)} stepSaving={handlers.stepSaving} onSave={handlers.saveApplicationStep} onSaveBatch={handlers.saveApplicationSteps} />
              </>}
            </div>;
          });
        })() : <p>目前沒有來台申請程序。</p>}
      </section>
    </>}
  </>;
}
