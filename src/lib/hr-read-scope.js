// GET /api/hr 以前每次都把全部工作者、案件、文件、需求單整張表讀進記憶體，再用 JS 依身分過濾。
// 這裡改成依身分在 SQL 先縮小範圍；route.js 後面的 JS 過濾仍保留，當作權限的最後把關。
// 所以這裡的條件只能比 JS 過濾「寬或相等」，不能更窄；用不到的表則整個跳過。
import { caseTaiwanAgencySql } from './hr-case-agency.js';

// 編號一律轉成安全的正整數再放進 SQL；不合法的編號用 0，不會對到任何資料（與原本 JS 比對的結果一樣）。
const id = value => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

const NONE = Object.freeze({
  employers: '', workers: '', cases: '', tasks: '', requirements: '', submissions: '', activity: '', steps: '',
  certifications: '', jobOrders: '', orderAgencies: '', orderRoutes: '', orderCandidates: '',
});

export function hrReadScope(principal, { needsMembers = true } = {}) {
  const role = principal?.role;
  const base = { where: NONE, skip: {}, needsWorkersWithCases: false };

  if (role === 'training_center') {
    // 訓練中心只讀自己的名冊，route.js 會把下面這些全部清空，所以不必讀。
    const skip = Object.fromEntries(['employers', 'workers', 'cases', 'tasks', 'requirements', 'submissions', 'activity', 'agencies', 'members',
      'steps', 'jobOrders', 'orderAgencies', 'orderRoutes', 'orderCandidates', 'agencyContacts', 'certifications'].map(key => [key, true]));
    return { ...base, skip };
  }

  if (role === 'worker') {
    const W = id(principal.worker_id);
    const cases = `SELECT sc.id FROM hr_cases sc WHERE sc.worker_id=${W}`;
    return {
      ...base,
      skip: { members: true, agencyContacts: true, jobOrders: true, orderAgencies: true, orderRoutes: true, orderCandidates: true },
      where: {
        ...NONE,
        employers: ` AND e.id IN (SELECT employer_id FROM hr_cases WHERE worker_id=${W})`,
        workers: ` AND w.id=${W}`,
        cases: ` AND c.id IN (${cases})`,
        tasks: ` AND t.case_id IN (${cases})`,
        requirements: ` AND r.worker_id=${W}`,
        submissions: ` AND r.worker_id=${W}`,
        activity: ` AND a.case_id IN (${cases})`,
        steps: ` WHERE case_id IN (${cases})`,
        certifications: ` AND k.case_id IN (${cases})`,
      },
    };
  }

  if (role === 'employer') {
    const E = id(principal.employer_id);
    const cases = `SELECT sc.id FROM hr_cases sc WHERE sc.employer_id=${E}`;
    const workersOfCases = `SELECT sc.worker_id FROM hr_cases sc WHERE sc.employer_id=${E}`;
    const orders = `SELECT id FROM hr_job_orders WHERE employer_id=${E}`;
    return {
      ...base,
      // 可接案的工作者要排除「已經有任何案件」的人，所以另外只讀有案件的工作者編號，不讀全部案件。
      needsWorkersWithCases: true,
      skip: { members: !needsMembers },
      where: {
        ...NONE,
        employers: ` AND e.id=${E}`,
        cases: ` AND c.id IN (${cases})`,
        tasks: ` AND t.case_id IN (${cases})`,
        requirements: ` AND r.worker_id IN (${workersOfCases})`,
        submissions: ` AND r.worker_id IN (${workersOfCases})`,
        activity: ` AND a.case_id IN (${cases})`,
        steps: ` WHERE case_id IN (${cases})`,
        certifications: ` AND k.case_id IN (${cases})`,
        jobOrders: ` AND o.employer_id=${E}`,
        orderAgencies: ` WHERE oa.job_order_id IN (${orders})`,
        orderRoutes: ` WHERE oa.job_order_id IN (${orders})`,
        orderCandidates: ` WHERE oa.job_order_id IN (${orders})`,
      },
    };
  }

  if (role === 'agency') {
    const A = id(principal.agency_id);
    const taiwan = principal.agency_type === 'taiwan';
    // 案件依負責台灣仲介判斷（台灣仲介），或依工作者所屬仲介判斷（菲律賓仲介）；規則與 route.js 的 JS 過濾相同。
    const cases = taiwan
      ? `SELECT sc.id FROM hr_cases sc JOIN hr_workers sw ON sw.id=sc.worker_id JOIN hr_employers se ON se.id=sc.employer_id
          WHERE sw.agency_id=${A} OR ${caseTaiwanAgencySql('sc', 'se')}=${A}`
      : `SELECT sc.id FROM hr_cases sc JOIN hr_workers sw ON sw.id=sc.worker_id WHERE sw.agency_id=${A}`;
    const workers = `SELECT id FROM hr_workers WHERE agency_id=${A} UNION SELECT cw.worker_id FROM hr_cases cw WHERE cw.id IN (${cases})`;
    const employers = `SELECT id FROM hr_employers WHERE agency_id=${A} UNION SELECT ce.employer_id FROM hr_cases ce WHERE ce.id IN (${cases})`;
    const orderWhere = taiwan
      ? {
        jobOrders: ` AND o.id IN (SELECT job_order_id FROM hr_job_order_agencies WHERE taiwan_agency_id=${A})`,
        orderAgencies: ` WHERE oa.taiwan_agency_id=${A}`,
        orderRoutes: ` WHERE oa.taiwan_agency_id=${A}`,
        orderCandidates: ` WHERE oa.taiwan_agency_id=${A}`,
      }
      : {
        jobOrders: ` AND o.id IN (SELECT oa2.job_order_id FROM hr_job_order_agencies oa2 JOIN hr_job_order_routes r2 ON r2.order_agency_id=oa2.id WHERE r2.philippines_agency_id=${A})`,
        orderAgencies: ` WHERE oa.id IN (SELECT order_agency_id FROM hr_job_order_routes WHERE philippines_agency_id=${A})`,
        orderRoutes: ` WHERE r.philippines_agency_id=${A}`,
        orderCandidates: ` WHERE r.philippines_agency_id=${A}`,
      };
    return {
      ...base,
      // 聯絡人只有台灣仲介會用到；會員清單只有仲介管理者、或可審核雇主申請的台灣仲介會用到。
      skip: { members: !needsMembers, agencyContacts: !taiwan },
      where: {
        ...NONE,
        employers: ` AND e.id IN (${employers})`,
        workers: ` AND w.id IN (${workers})`,
        cases: ` AND c.id IN (${cases})`,
        tasks: ` AND t.case_id IN (${cases})`,
        requirements: ` AND r.worker_id IN (${workers})`,
        submissions: ` AND r.worker_id IN (${workers})`,
        activity: ` AND a.case_id IN (${cases})`,
        steps: ` WHERE case_id IN (${cases})`,
        certifications: ` AND k.case_id IN (${cases})`,
        ...orderWhere,
      },
    };
  }

  // 管理者（以及任何沒列到的身分）：維持原本讀全部，不縮小範圍。
  return base;
}
