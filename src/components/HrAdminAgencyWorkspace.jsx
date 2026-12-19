"use client";

import { useMemo, useState } from 'react';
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
import { PortalStyles } from '@/components/HrMemberPortal';
import { WorkspaceStart, OrderJourney } from '@/components/HrJourney';
import HrNextSteps from '@/components/HrNextSteps';
import { orderJourney, orderTitle } from '@/lib/hr-workflow';
import HrOrderAssist from '@/components/HrOrderAssist';
import HrCandidateDeposit from '@/components/HrCandidateDeposit';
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
  const [activeTab, setActiveTab] = useState('start');
  const [editingEmployer, setEditingEmployer] = useState(null);
  const [employerForm, setEmployerForm] = useState({ name: '', employerType: 'home_care', contactName: '', phone: '', email: '', address: '', notes: '', employerProfile: {} });
  const [workerEditorOpen, setWorkerEditorOpen] = useState(false);
  const [editingWorker, setEditingWorker] = useState(null);
  const [workerForm, setWorkerForm] = useState({ name: '', nationality: '菲律賓', phone: '', email: '', jobPreference: '家庭看護', notes: '', resumeProfile: {} });
  const [workerSaving, setWorkerSaving] = useState(false);
  const [employerSaving, setEmployerSaving] = useState(false);
  const [operationMessage, setOperationMessage] = useState('');
  const [error, setError] = useState('');
  const [openProcessCases, setOpenProcessCases] = useState({});
  const [matchingQuery, setMatchingQuery] = useState('');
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
          <select value={agencyId} onChange={event => { setAgencyId(event.target.value); setActiveTab('start'); }} style={{ minWidth: 200, minHeight: 38, padding: '6px 12px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.4)', background: 'rgba(255,255,255,0.9)', color: '#14231d', fontWeight: 600 }}>
            <option value="">{isTaiwan ? t.taiwan : t.philippines}</option>
            {agencies.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      </div>
    </div>

    <section className="hr-member-card" aria-label={isTaiwan ? t.taiwan : t.philippines}>
      {!agencies.length && <p className={styles.empty}>{t.none}</p>}
      {agency && <div className={styles.content}>
        <div className={styles.overview}>
          <h2>{t.overview(agency.name)}</h2>
          <div className={styles.stats}>
            <span>{t.employers(own.employers.length)}</span>
            <span>{t.workers(own.workers.length)}</span>
            <span>{t.cases(own.cases.length)}</span>
            <span>{t.members(own.members.length)}</span>
          </div>
        </div>

        {activeTab === 'start' && <div style={{ marginTop: 20 }}>
          <WorkspaceStart data={{ role: 'agency', agencyType: type, agencyId: agency.id, ...own }} onNavigate={setActiveTab}/>
        </div>}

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
            <HrAgencyEmployerRecords data={{ ...own, agencyId: agency.id }} onEdit={record => { setEditingEmployer(record); setEmployerForm({ name: record.name, employerType: record.employer_type || 'home_care', contactName: record.contact_name || '', phone: record.phone || '', email: record.email || '', address: record.address || '', notes: record.notes || '', employerProfile: record.employer_profile || {} }); }} />
            <HrAgencyCaseRecords data={{ ...own, workers: own.workers }} onStatus={updateCaseStatus} onProgress={() => {}} />
            <HrPostArrival key={`post-arrival-${agency.id}`} agencyId={agency.id} />
          </> : <>
            <HrAgencyWorkerRequests key={`worker-requests-${agency.id}`} agencyId={agency.id} onChanged={refresh} />
            <HrAgencyWorkerRecords data={{ ...own, agencyId: agency.id }} philippines={true} onAdd={() => { setEditingWorker(null); setWorkerForm({ name: '', nationality: '菲律賓', phone: '', email: '', jobPreference: '家庭看護', notes: '', resumeProfile: {} }); setWorkerEditorOpen(true); }} onProfile={() => {}} onProgress={() => {}} onResume={() => {}} resumeLoading={false} onEdit={worker => { setEditingWorker(worker); setWorkerForm({ name: worker.name, nationality: worker.nationality || '菲律賓', phone: worker.phone || '', email: worker.email || '', jobPreference: worker.job_preference || '家庭看護', notes: worker.notes || '', resumeProfile: worker.resume_profile || {} }); setWorkerEditorOpen(true); }} onToggle={async worker => {
              await fetch('/api/hr', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'agency-worker-active', id: worker.id, active: !worker.active }) });
              await refresh();
            }} onDelete={async worker => {
              await fetch(`/api/hr?type=agency-worker&id=${worker.id}`, { method: 'DELETE' });
              await refresh();
            }} />
          </>}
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
    <nav className={`workspace-tabs hr-admin-agency-tabs ${styles.adminAgencyTabs}`} aria-label="仲介工作區分頁">
      {tabs.map(([tab, label, Icon]) => <button key={tab} type="button" className={activeTab === tab ? 'active' : ''} onClick={() => setActiveTab(tab)}><Icon size={17} aria-hidden="true" />{label}</button>)}
    </nav>
  </div></>;
}
