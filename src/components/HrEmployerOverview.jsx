"use client";

import { useLanguage } from '@/context/LanguageContext';
import { overviewList } from '@/lib/hr-employer-overview';
import { NEXT_STEPS_COPY } from '@/components/HrNextSteps';
import { copyFor } from '@/lib/language';
import { formatMoney } from '@/lib/hr-money';

// 雇主案件總覽：同一個雇主的需求單、來台案件、訂金放在同一處，不用在分頁間來回切。只是整理已載入的資料，不改動任何資料。
const COPY = {
  zh: { title: '雇主案件總覽', lead: '點開雇主，一次看到他的需求單、來台案件與訂金。卡關最久的雇主排在最前面。', empty: '還沒有雇主。',
    open: (orders, cases) => `${orders} 張進行中需求｜${cases} 個進行中案件`, stalled: n => `${n} 件卡關`,
    orders: '需求單', cases: '來台案件', deposits: '訂金', noOrders: '沒有需求單。', noCases: '沒有來台案件。', noDeposits: '沒有已錄用的人選。',
    steps: ['需求建立', '挑選／指定人選', '面試確認', '錄用辦件'], filled: '已額滿', cancelled: '已取消', hired: (a, b) => `已錄用 ${a}/${b} 人`,
    idle: n => `${n} 天沒進度`, state: '下一步狀態：', progress: (a, b) => `程序 ${a}/${b}`, onHold: '暫停中', closed: '已結案',
    paid: amount => `已登記 ${amount}`, unpaid: '尚未登記訂金', goOrders: '前往需求與配對', goProcess: '前往赴台申請程序', request: '需求', caseLabel: '案件' },
  en: { title: 'Employer case overview', lead: 'Open an employer to see their requests, in-Taiwan cases and deposits in one place. Employers with the longest-stuck cases come first.', empty: 'No employers yet.',
    open: (orders, cases) => `${orders} open requests | ${cases} open cases`, stalled: n => `${n} stuck`,
    orders: 'Requests', cases: 'In-Taiwan cases', deposits: 'Deposits', noOrders: 'No requests.', noCases: 'No cases.', noDeposits: 'No hired candidates yet.',
    steps: ['Request created', 'Choosing / proposing candidates', 'Interview confirmed', 'Hired, processing'], filled: 'Filled', cancelled: 'Cancelled', hired: (a, b) => `Hired ${a}/${b}`,
    idle: n => `${n} days idle`, state: 'Next-step status: ', progress: (a, b) => `Steps ${a}/${b}`, onHold: 'On hold', closed: 'Closed',
    paid: amount => `Recorded ${amount}`, unpaid: 'Deposit not recorded yet', goOrders: 'Go to Requests & matching', goProcess: 'Go to the Taiwan application process', request: 'Request', caseLabel: 'Case' },
};

export default function HrEmployerOverview({ data, onOpenTab }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const guide = copyFor(NEXT_STEPS_COPY, lang);
  const rows = overviewList(data.employers || [], { orders: data.jobOrders || [], assignments: data.orderAgencies || [], routes: data.orderRoutes || [], candidates: data.orderCandidates || [], cases: data.cases || [], steps: data.applicationSteps || [], agencyType: data.agencyType });
  const withWork = rows.filter(({ overview }) => overview.orders.length || overview.cases.length);
  return <section className="hr-member-card employer-overview">
    <div className="card-title"><h2>{t.title}</h2></div>
    <p>{t.lead}</p>
    {withWork.length === 0 ? <p>{t.empty}</p> : withWork.map(({ employer, overview }) => <details className="worker-case" key={employer.id}>
      <summary><strong>{employer.name}</strong>{' '}<small>{t.open(overview.openOrders, overview.openCases)}</small>{overview.stalledCount > 0 && <b className="process-case-count">{t.stalled(overview.stalledCount)}</b>}</summary>
      <h4>{t.orders}</h4>
      {overview.orders.length ? <ul>{overview.orders.map(row => <li key={row.id}>{t.request} #{row.id} · {row.jobType} · {row.status === 'cancelled' ? t.cancelled : row.status === 'filled' ? t.filled : t.steps[row.step ?? 0]} · {t.hired(row.hired, row.headcount)}
        {row.stateId && <> · {t.state}{guide.states[row.stateId]}</>}{row.days !== null && row.stalled && <b> · {t.idle(row.days)}</b>}</li>)}</ul> : <p>{t.noOrders}</p>}
      <h4>{t.cases}</h4>
      {overview.cases.length ? <ul>{overview.cases.map(row => <li key={row.id}>{t.caseLabel} {row.caseNumber}{row.workerName ? ` · ${row.workerName}` : ''} · {t.progress(row.done, row.total)}
        {row.status === 'on_hold' ? ` · ${t.onHold}` : row.status === 'closed' ? ` · ${t.closed}` : ''}{row.stateId && <> · {t.state}{guide.states[row.stateId]}</>}{row.days !== null && row.stalled && <b> · {t.idle(row.days)}</b>}</li>)}</ul> : <p>{t.noCases}</p>}
      {overview.deposits.length > 0 || overview.orders.some(row => row.hired > 0) ? <><h4>{t.deposits}</h4>
        {overview.deposits.length ? <ul>{overview.deposits.map((row, index) => <li key={`${row.orderId}-${index}`}>{t.request} #{row.orderId}{row.workerName ? ` · ${row.workerName}` : ''} · {row.amount === null ? t.unpaid : t.paid(formatMoney(row.amount, 'TWD'))}</li>)}</ul> : <p>{t.noDeposits}</p>}</> : null}
      <div className="card-actions"><button type="button" className="table-action" onClick={() => onOpenTab('matching')}>{t.goOrders}</button><button type="button" className="table-action" onClick={() => onOpenTab('process')}>{t.goProcess}</button></div>
    </details>)}
  </section>;
}
