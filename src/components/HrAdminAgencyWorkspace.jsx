"use client";

import { useMemo, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import HrAgencyProfile from '@/components/HrAgencyProfile';
import HrAgencyRecords from '@/components/HrAgencyRecords';
import HrAgencyWorkerRequests from '@/components/HrAgencyWorkerRequests';
import HrEmployerDocuments from '@/components/HrEmployerDocuments';
import HrPostArrival from '@/components/HrPostArrival';
import HrWelfareFollowups from '@/components/HrWelfareFollowups';
import HrAgencyAuditLog from '@/components/HrAgencyAuditLog';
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
  const isTaiwan = type === 'taiwan';
  const agencies = useMemo(() => (data?.agencies || []).filter(item => item.agency_type === type), [data?.agencies, type]);
  const agency = agencies.find(item => String(item.id) === String(agencyId));

  const own = useMemo(() => {
    const employers = (data?.employers || []).filter(item => Number(item.agency_id) === Number(agencyId));
    const ids = new Set(employers.map(item => Number(item.id)));
    return {
      employers,
      jobOrders: (data?.jobOrders || []).filter(item => ids.has(Number(item.employer_id))),
      cases: (data?.cases || []).filter(item => ids.has(Number(item.employer_id))),
      workers: (data?.workers || []).filter(item => Number(item.agency_id) === Number(agencyId)),
    };
  }, [data?.employers, data?.jobOrders, data?.cases, data?.workers, agencyId]);
  const members = useMemo(() => (data?.members || []).filter(item => Number(item.agency_id) === Number(agencyId)), [data?.members, agencyId]);

  return <div className="hr-member-shell hr-embedded">
    <section className="hr-member-card" aria-label={isTaiwan ? t.taiwan : t.philippines}>
      <div className={styles.picker}>
        <label>{t.pick}
          <select value={agencyId} onChange={event => setAgencyId(event.target.value)}>
            <option value="">{isTaiwan ? t.taiwan : t.philippines}</option>
            {agencies.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <p>{t.pickHint}</p>
      </div>
      {!agencies.length && <p className={styles.empty}>{t.none}</p>}
      {agency && <div className={styles.content}>
        <p className={styles.banner} role="status">{t.banner(agency.name)}</p>
        <div className={styles.overview}>
          <h2>{t.overview(agency.name)}</h2>
          <div className={styles.stats}>
            <span>{t.employers(own.employers.length)}</span>
            <span>{t.workers(own.workers.length)}</span>
            <span>{t.cases(own.cases.length)}</span>
            <span>{t.members(members.length)}</span>
          </div>
        </div>
        <HrAgencyProfile key={`profile-${agency.id}`} agencyId={agency.id} />
        {isTaiwan ? <>
          <HrAgencyRecords key={`records-${agency.id}`} agencyId={agency.id} employers={own.employers} jobOrders={own.jobOrders} cases={own.cases} />
          <HrEmployerDocuments key={`employer-docs-${agency.id}`} agencyId={agency.id} employers={own.employers} />
          <HrPostArrival key={`post-arrival-${agency.id}`} agencyId={agency.id} />
        </> : <>
          <HrAgencyWorkerRequests key={`worker-requests-${agency.id}`} agencyId={agency.id} />
          <HrWelfareFollowups key={`followups-${agency.id}`} agencyId={agency.id} />
        </>}
        <HrAgencyAuditLog key={`audit-${agency.id}`} agencyId={agency.id} />
      </div>}
    </section>
  </div>;
}
