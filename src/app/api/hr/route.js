import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import pool, { query } from '@/lib/db';
import { attachDocumentChecks } from '@/lib/hr-document-precheck-store';
import { auth } from '@/auth';
import { getAdminEmails, getAdminLineUserIds, getHrPrincipal, isHrRootAdminSession, HR_MEMBER_ROLES } from '@/lib/hr-access';
import { hashPassword } from '@/lib/passwords';
import { WORKER_DOCUMENT_NAMES, ENTRY_GATE_DOCUMENTS, CERTIFICATION_STATUSES, entryGateClosedSql, insertWorkerDocuments, insertCaseCertifications, syncWorkerDocuments, visaStepBlockedByTdos } from '@/lib/hr-requirements';
import { inheritTrainingOnCaseCreate } from '@/lib/hr-case-inherit-training';
import { ACK_KEYS, ACK_TEXT } from '@/lib/hr-worker-stages';
import { notifyAfterDocumentReview, notifyAccountStatusChange, notifyApplicationRejected, notifyMemberApproved, notifyWorkerInterview, diagnoseWorkerNoticeFailure, queueEventNotice } from '@/lib/hr-member-notices';
import { withAdminAudit } from '@/lib/hr-audit';
import { trashMember, restoreTrashedMember, loadTrainingCenterDeleteBlockers } from '@/lib/hr-member-trash';
import { canManageStep, canUpdateWorkflow, canTransition, workflowBlockReason, STEP_OWNERS, OWNER_LABELS, WORKFLOW_DENIED_MESSAGES, visibleSteps } from '@/lib/hr-case-flow';
import { refreshCaseStage as refreshStage } from '@/lib/hr-case-stage';
import { isWithdrawnRecommendation, CASE_DELETED_MARKER } from '@/lib/hr-candidate-withdrawal';
import { autoMatchNote } from '@/lib/hr-hire-revert';
import { withdrawRecommendation } from '@/lib/hr-candidate-withdrawal-store';
import { recordCandidateDeposit } from '@/lib/hr-candidate-deposit-store';
import { isRouteCertified, certifiedPhilippinesAgencyIds } from '@/lib/hr-agency-certification-store';
import { ensureTrainingCenterSchema } from '@/lib/hr-training-center';
import { loadWorkerTrainingCourses } from '@/lib/hr-worker-training-courses';
import { deriveTrainingStatus, taipeiToday } from '@/lib/hr-training-auto-status';
import { TRAINING_EVIDENCE_SQL } from '@/lib/hr-training-evidence';
import { syncCavCertificationRecord, syncManualCertificationRecord, projectCertificationRecordsToCases, recordStatusFromCaseStatus, deriveCaseCertification } from '@/lib/hr-certification-record';
import { centerScopeSql, missingDocumentsSql } from '@/lib/hr-tc-eligibility';
import { trainingCenterIdOf } from '@/lib/hr-training-center-scope';
import { cleanStepDetail } from '@/lib/hr-worker-progress';
import { caseStepsProjectionSql, caseArrivedSql } from '@/lib/hr-step-source';
import { writeCaseStep, writeWorkerStep } from '@/lib/hr-step-source-store';
import { collectExpiryReminders, reminderKindsForRole } from '@/lib/hr-expiry-reminders-store';
import { LinkedRecordError, updateLinkedRecord, updateLinkedMemberProfile } from '@/lib/hr-linked-record-store';
import { normalizePersonName } from '@/lib/person-name';
import { parseOrderFields } from './_order-fields';
import { canActOnOrder, isOrderActor, ORDER_ASSIST_FORBIDDEN } from '@/lib/hr-order-assist';
import { cancelOrder, closeCasesForCancelledOrder, isEmployerWithdrawn, withdrawCandidate } from '@/lib/hr-order-retract';
import { cleanCareRecipient, jobOrderExtrasError, needsCareRecipient, parseIssueDate, parseMonthlySalary, parseWorkPeriod } from '@/lib/hr-employer-profile';
import { requestIsSameOrigin } from '@/lib/request-origin';
import { newCaseNumber } from '@/lib/hr-case-number';
import { caseTaiwanAgencySql } from '@/lib/hr-case-agency';
import { hrReadScope } from '@/lib/hr-read-scope';
import { ensureCaseFeeSchema, ensureDefaultCaseFeesForCase, listMyCaseFees } from '@/lib/hr-case-fees-store';
import { parseInterviewAt } from '@/lib/hr-interview-time';
import { syncApprovalDateFromOrder, syncApprovalDateFromWorker } from '@/lib/hr-approval-date-sync';
import { applyAutoToCaseSteps } from '@/lib/hr-worker-progress-auto';
import { FORM_CODE as CONSENT_FORM_CODE, FORM_VERSION as CONSENT_FORM_VERSION } from '@/lib/hr-student-consent';
import { logError, errorEnvelope, createDegradedTracker } from '@/lib/hr-error';

// 面試通知沒送出的原因（管理者畫面直接顯示）。
const INTERVIEW_NOTICE_FAIL = {
  no_account: '此工作者還沒有登入帳號，系統無法通知，請改用電話或 LINE 直接聯絡。',
  inactive: '此工作者的帳號已停用，未發送面試通知。',
  send_failed: '面試通知寫入失敗，請稍後再試。',
};
import { readRequestInfo } from '@/lib/hr-member-request-info';
import { ensureAgencyProfileSchema, saveAgencyProfile, readAgencyProfile, agencyProfileMissing } from '@/lib/hr-agency-profile';
import { ensureSchema, ensureChatSchema } from '@/lib/hr-schema';
import { getReaderKey } from '@/lib/hr-chat-room-access';
import { buildInterviewPayload } from '@/lib/hr-inbox';
import { postInterviewChatNotices } from '@/lib/hr-chat-notice';
import { canReviewWorkerRequests } from '@/lib/hr-agency-worker-requests';
import { countPendingWorkerRequests } from '@/lib/hr-agency-worker-requests-store';
import { canReviewEmployerRequests, pendingEmployerRequests, reviewEmployerRequest } from '@/lib/hr-employer-request-review';
import { dispatchPost } from './_post';
import { updateCaseStatus } from '@/lib/hr-case-status-store';
import { picklistWorker, workerViewEmployer, workerViewCase } from '@/lib/hr-payload-whitelist';
import { parseHrView, pageMeta, etagMatches, SUBMISSIONS_PER_REQUIREMENT, ACTIVITY_CORE_LIMIT, DONE_TASKS_PER_CASE } from '@/lib/hr-payload-split';
import { withMatchRecommendation } from '@/lib/hr-match-recommend';
import { validateOrderEdit, ORDER_CAPACITY_ERRORS } from '@/lib/hr-order-capacity';
import { validateSelfBind, isMemberLanguage } from '@/lib/hr-account-binding';
import { interviewConflict } from '@/lib/hr-batch-ops';
import { validateBatchInterviews, summarizeBatchResults, batchResultRow } from '@/lib/hr-batch-match';
import { reviewBatch } from '@/lib/hr-review-batch';
import { applyBatchSteps, ensurePostArrivalTasks } from '@/lib/hr-batch-steps-store';
import { interviewTimeText } from '@/lib/hr-interview-time';
import { consumeHandoff } from '@/lib/hr-line-handoff-store';
import { EMPLOYER_TYPES, APPLICATION_STEPS, clean, cleanWorkerResumeProfile, persistWorkerPhoto, workerProfileWithReference, validId, employerProfileFromBody, validDate, recordActivity, recordWorkerActivity, refreshCaseStage, refreshWorkerCases } from './_shared';
import { withTransaction } from '@/lib/hr-transaction';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CASE_STATUSES = new Set(['open', 'on_hold', 'closed']);
const TASK_STATUSES = new Set(['todo', 'in_progress', 'done', 'blocked']);
const MEDICAL_STATUSES = new Set(['not_scheduled', 'scheduled', 'in_progress', 'passed', 'retest', 'failed']);
const TRAINING_STATUSES = new Set(['not_scheduled', 'scheduled', 'in_progress', 'completed', 'certified']);

// 履歷變更後，重新套用「自動判斷」的文件適用性（仲介手動調整過的不會被覆寫）。
async function resyncRequirements(workerId) {
  if (await syncWorkerDocuments(pool, workerId)) await refreshWorkerCases(workerId);
}

// ETag / 304（第四輪第 14 項）：輪詢時資料沒變回 304 空 body，
// 省整包 JSON 傳輸。Cache-Control private,no-cache 表示每次都要回來驗證，
// 不會拿到過期資料；ETag 是 body 雜湊，內容一變就失效。
function jsonWithEtag(request, body) {
  const text = JSON.stringify(body);
  const etag = `"${createHash('sha256').update(text).digest('hex')}"`;
  const headers = { ETag: etag, 'Cache-Control': 'private, no-cache' };
  if (etagMatches(request?.headers?.get?.('if-none-match'), etag)) {
    return new NextResponse(null, { status: 304, headers });
  }
  return new NextResponse(text, { headers: { ...headers, 'Content-Type': 'application/json' } });
}

// per-view 查詢共用的 submissions 欄位白名單（主 payload 與舊版本分頁同一份，
// 不下 submitted_by 等畫面用不到的欄位）。
const SUBMISSION_COLUMNS = `s.id,s.requirement_id,s.version_number,s.filename,s.created_at,
  r.worker_id, w.agency_id AS worker_agency_id,
  v.decision, v.reason AS review_reason, v.created_at AS reviewed_at,
  f.original_filename,f.content_type`;
const SUBMISSION_JOINS = `FROM hr_document_submissions s JOIN hr_worker_documents r ON r.id=s.requirement_id
  JOIN hr_workers w ON w.id=r.worker_id
  LEFT JOIN hr_document_reviews v ON v.submission_id=s.id LEFT JOIN hr_document_files f ON f.submission_id=s.id`;

export async function GET(request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  // 降級標記（盲點 7）：區塊查詢失敗回空時記在這裡，payload 帶 degraded 給前端橫幅。
  const degraded = createDegradedTracker();
  try {
    await ensureSchema();
    const principal = await getHrPrincipal(session);
    if (!principal) {
      const agencies=await query('SELECT id,name,agency_type,country,active FROM hr_agencies WHERE active=TRUE ORDER BY agency_type,name');
      return jsonWithEtag(request, { role: 'pending', pendingApproval: false, requestedRole: null, requestedAgencyId: null, agencies, actor: { name: session.user.name || session.user.email || 'LINE 會員', email: session.user.email || '' } });
    }
    if (!principal.role) {
      const agencies=await query('SELECT id,name,agency_type,country,active FROM hr_agencies WHERE active=TRUE ORDER BY agency_type,name');
      return jsonWithEtag(request, { role: 'pending', pendingApproval: !!principal.requested_role, requestedRole: principal.requested_role || null, requestedAgencyId: principal.requested_agency_id || null, requestedAgencyName: principal.requested_agency_name || null, requestedAgencyType: principal.requested_agency_type || null, requestedInfo: principal.requested_info || null, agencies, actor: { name: principal.name || session.user.name || '會員', email: principal.email || '' } });
    }
    const isRootAdmin = isHrRootAdminSession(session);
    // 依身分只讀會用到的資料列：條件寬於或等於下方 JS 過濾（見 hr-read-scope.js），JS 過濾仍保留當最後把關。
    const scope = hrReadScope(principal, { needsMembers: principal.role === 'admin' || !!principal.is_agency_admin || canReviewEmployerRequests(principal) });
    // per-view 按需載入（第四輪第 14 項）：歷史分頁只跑一條查詢，不再為了
    // 看舊版本／舊活動重跑全量 17 條。權限沿用 hr-read-scope 的 SQL 範圍，
    // 與主 payload 的 JS 過濾同口徑（看不到的資料這裡也查不到）。
    const hrView = parseHrView(new URL(request.url).searchParams);
    if (hrView.view === 'activity') {
      if (scope.skip.activity) return jsonWithEtag(request, { activity: [], activityMeta: pageMeta([], hrView.limit) });
      const rows = await query(`SELECT a.id,a.case_id,a.actor_email,a.action,a.detail,a.created_at,c.case_number
        FROM hr_case_activity a JOIN hr_cases c ON c.id=a.case_id
        WHERE TRUE${scope.where.activity}${hrView.caseId ? ` AND a.case_id = ${hrView.caseId}` : ''}${hrView.before ? ` AND a.id < ${hrView.before}` : ''}
        ORDER BY a.created_at DESC, a.id DESC LIMIT ${hrView.limit}`);
      const activity = principal.role === 'admin' ? rows : rows.map(({ actor_email, ...item }) => item);
      return jsonWithEtag(request, { activity, activityMeta: pageMeta(rows, hrView.limit) });
    }
    if (hrView.view === 'submissions') {
      if (scope.skip.submissions || !hrView.requirementId) {
        return jsonWithEtag(request, { submissions: [], submissionsMeta: pageMeta([], hrView.limit) });
      }
      const rows = await query(`SELECT ${SUBMISSION_COLUMNS}
        ${SUBMISSION_JOINS}
        WHERE r.id = ${hrView.requirementId}${scope.where.submissions}${hrView.before ? ` AND s.id < ${hrView.before}` : ''}
        ORDER BY s.version_number DESC, s.id DESC LIMIT ${hrView.limit}`);
      return jsonWithEtag(request, { submissions: rows, submissionsMeta: pageMeta(rows, hrView.limit) });
    }
    const load = (key, sql) => (scope.skip[key] ? Promise.resolve([]) : query(sql));
    const [allEmployers, allWorkers, allCases, allTasks, allRequirements, allSubmissions, allActivity, agencies, members, allApplicationSteps, allJobOrders, allOrderAgencies, allRoutes, allCandidates, allAgencyContacts, allCertifications, workerIdsWithCases] = await Promise.all([
      load('employers', `SELECT e.* FROM hr_employers e WHERE NOT EXISTS (SELECT 1 FROM hr_members m WHERE m.last_employer_id=e.id AND m.employer_id IS NULL)${scope.where.employers} ORDER BY e.status, e.name, e.id`),
      load('workers', `SELECT w.*,(EXISTS(SELECT 1 FROM hr_worker_photos wp WHERE wp.worker_id=w.id) OR COALESCE(w.resume_profile->>'photoDataUrl','')<>'') AS has_photo FROM hr_workers w WHERE NOT EXISTS (SELECT 1 FROM hr_members m WHERE m.last_worker_id=w.id AND m.worker_id IS NULL)${scope.where.workers} ORDER BY w.status, w.name, w.id`),
      load('cases', `SELECT c.*, e.name AS employer_name, e.agency_id AS employer_agency_id, ${caseTaiwanAgencySql()} AS case_taiwan_agency_id, e.employer_type,
        (SELECT m.display_name FROM hr_job_order_candidates jc JOIN hr_job_order_routes jr ON jr.id=jc.route_id JOIN hr_job_order_agencies ja ON ja.id=jr.order_agency_id JOIN hr_members m ON m.id=ja.broker_member_id WHERE jc.case_id=c.id ORDER BY jc.id LIMIT 1) AS broker_name,
        w.name AS worker_name, w.agency_id AS worker_agency_id, assigned_member.display_name AS assigned_member_name,
        COUNT(t.id)::int AS task_count, COUNT(t.id) FILTER (WHERE t.status <> 'done')::int AS open_task_count
        FROM hr_cases c JOIN hr_employers e ON e.id=c.employer_id JOIN hr_workers w ON w.id=c.worker_id
        LEFT JOIN hr_members assigned_member ON assigned_member.id=c.assigned_member_id LEFT JOIN hr_case_tasks t ON t.case_id=c.id
        WHERE TRUE${scope.where.cases}
        GROUP BY c.id,e.name,e.agency_id,e.employer_type,w.name,w.agency_id,assigned_member.display_name ORDER BY c.updated_at DESC, c.id DESC`),
      // 待辦歷史窗（第 14 項）：未完成全帶（pending 計數口徑不變），
      // 已完成每案件只帶最新 DONE_TASKS_PER_CASE 筆，舊的完成紀錄不再無限累積進 payload。
      load('tasks', `SELECT * FROM (
          SELECT t.*, c.case_number, w.name AS worker_name,
            ROW_NUMBER() OVER (PARTITION BY t.case_id, (t.status='done') ORDER BY t.updated_at DESC, t.id DESC) AS done_rank
          FROM hr_case_tasks t
          JOIN hr_cases c ON c.id=t.case_id JOIN hr_workers w ON w.id=c.worker_id
          WHERE TRUE${scope.where.tasks}
        ) ranked WHERE status <> 'done' OR done_rank <= ${DONE_TASKS_PER_CASE}
        ORDER BY CASE WHEN status='done' THEN 1 ELSE 0 END, due_date NULLS LAST, updated_at DESC, id`),
      load('requirements', `SELECT r.*, w.name AS worker_name, w.agency_id AS worker_agency_id,
        (SELECT s.id FROM hr_document_submissions s WHERE s.requirement_id=r.id ORDER BY s.version_number DESC LIMIT 1) AS latest_submission_id,
        (SELECT s.filename FROM hr_document_submissions s WHERE s.requirement_id=r.id ORDER BY s.version_number DESC LIMIT 1) AS latest_filename,
        (SELECT s.created_at FROM hr_document_submissions s WHERE s.requirement_id=r.id ORDER BY s.version_number DESC LIMIT 1) AS latest_submission_at,
        (SELECT COUNT(*)::int FROM hr_document_submissions s WHERE s.requirement_id=r.id) AS submission_count,
        (SELECT MAX(v.created_at) FROM hr_document_reviews v JOIN hr_document_submissions s2 ON s2.id=v.submission_id WHERE s2.requirement_id=r.id AND v.decision='approved') AS latest_approved_at
        FROM hr_worker_documents r JOIN hr_workers w ON w.id=r.worker_id
        WHERE TRUE${scope.where.requirements}
        ORDER BY CASE r.status WHEN 'submitted' THEN 0 WHEN 'returned' THEN 1 WHEN 'missing' THEN 2 ELSE 3 END, r.updated_at DESC, r.id`),
      // submissions 修靜默截斷（第 14 項）：以前全域 LIMIT 200 在身分過濾之前，
      // 版本數與畫面對不起來、舊版本無聲消失。改每份文件要求最新
      // SUBMISSIONS_PER_REQUIREMENT 版（分組取窗），總數看 requirements.submission_count，
      // 更舊版本走 view=submissions 分頁。欄位白名單見 SUBMISSION_COLUMNS。
      load('submissions', `SELECT * FROM (
          SELECT ${SUBMISSION_COLUMNS},
            ROW_NUMBER() OVER (PARTITION BY s.requirement_id ORDER BY s.version_number DESC, s.id DESC) AS version_rank
          ${SUBMISSION_JOINS}
          WHERE TRUE${scope.where.submissions}
        ) ranked WHERE version_rank <= ${SUBMISSIONS_PER_REQUIREMENT}
        ORDER BY created_at DESC, id DESC`),
      // activity 只有管理員畫面消費（操作紀錄／案件抽屜）：非管理員主 payload 不下、
      // 不跑這條查詢；管理員只帶最新 ACTIVITY_CORE_LIMIT 筆，更舊走 view=activity 分頁。
      principal.role === 'admin'
        ? load('activity', `SELECT a.id,a.case_id,a.actor_email,a.action,a.detail,a.created_at,c.case_number FROM hr_case_activity a JOIN hr_cases c ON c.id=a.case_id WHERE TRUE${scope.where.activity} ORDER BY a.created_at DESC, a.id DESC LIMIT ${ACTIVITY_CORE_LIMIT}`)
        : Promise.resolve([]),
      load('agencies', 'SELECT * FROM hr_agencies ORDER BY agency_type,name'),
      load('members', `SELECT m.id,m.email,m.line_user_id,m.display_name,m.role,m.requested_role,m.requested_agency_id,m.requested_info,requested_agency.name AS requested_agency_name,requested_agency.agency_type AS requested_agency_type,m.admin_scope,m.worker_id,m.employer_id,m.agency_id,m.training_center_id,(SELECT tc.display_name FROM hr_members tc WHERE tc.id=m.training_center_id) AS training_center_name,m.active,m.deleted_at,m.created_at,m.last_login_at,
        a.name AS agency_name,a.agency_type,w.name AS worker_name,w.agency_id AS worker_agency_id,worker_agency.name AS worker_agency_name,
        e.name AS employer_name,e.agency_id AS employer_agency_id,employer_agency.name AS employer_agency_name
        FROM hr_members m LEFT JOIN hr_agencies a ON a.id=m.agency_id
        LEFT JOIN hr_agencies requested_agency ON requested_agency.id=m.requested_agency_id
        LEFT JOIN hr_workers w ON w.id=m.worker_id LEFT JOIN hr_agencies worker_agency ON worker_agency.id=w.agency_id
        LEFT JOIN hr_employers e ON e.id=m.employer_id LEFT JOIN hr_agencies employer_agency ON employer_agency.id=e.agency_id
        ORDER BY m.role NULLS FIRST,m.created_at DESC,m.display_name`),
      load('steps', caseStepsProjectionSql(scope.where.steps)),
      load('jobOrders', `SELECT o.*,e.name employer_name,e.employer_type,e.agency_id employer_agency_id,ea.name employer_agency_name
        FROM hr_job_orders o JOIN hr_employers e ON e.id=o.employer_id LEFT JOIN hr_agencies ea ON ea.id=e.agency_id WHERE TRUE${scope.where.jobOrders} ORDER BY o.created_at DESC, o.id DESC`),
      load('orderAgencies', `SELECT oa.*,a.name taiwan_agency_name,m.id broker_id,m.display_name broker_name FROM hr_job_order_agencies oa JOIN hr_agencies a ON a.id=oa.taiwan_agency_id LEFT JOIN hr_members m ON m.id=oa.broker_member_id AND m.role='agency' AND m.agency_id=oa.taiwan_agency_id AND m.active=TRUE${scope.where.orderAgencies} ORDER BY oa.id`),
      load('orderRoutes', `SELECT r.*,a.name philippines_agency_name,oa.job_order_id,oa.taiwan_agency_id FROM hr_job_order_routes r JOIN hr_agencies a ON a.id=r.philippines_agency_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id${scope.where.orderRoutes} ORDER BY r.id`),
      load('orderCandidates', `SELECT c.*,(c.proposed_by IS NULL OR EXISTS(SELECT 1 FROM hr_members proposer WHERE proposer.id=c.proposed_by AND proposer.role='agency' AND proposer.agency_id=r.philippines_agency_id)) AS agency_recommendation,w.name worker_name,w.nationality,w.job_preference,w.agency_id worker_agency_id,r.philippines_agency_id,oa.job_order_id,oa.taiwan_agency_id,ca.name philippines_agency_name FROM hr_job_order_candidates c JOIN hr_workers w ON w.id=c.worker_id JOIN hr_job_order_routes r ON r.id=c.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id JOIN hr_agencies ca ON ca.id=r.philippines_agency_id${scope.where.orderCandidates} ORDER BY c.id`),
      load('agencyContacts', `SELECT m.id,m.display_name,m.agency_id,a.name AS agency_name FROM hr_members m JOIN hr_agencies a ON a.id=m.agency_id WHERE m.role='agency' AND m.active=TRUE AND a.active=TRUE AND a.agency_type='taiwan' ORDER BY a.name,m.display_name`),
      load('certifications', `SELECT k.*,c.case_number,c.worker_id,c.job_type,w.name AS worker_name FROM hr_case_certifications k
        JOIN hr_cases c ON c.id=k.case_id JOIN hr_workers w ON w.id=c.worker_id
        WHERE TRUE${scope.where.certifications}
        ORDER BY (k.status='obtained'),k.updated_at DESC, k.id`),
      scope.needsWorkersWithCases ? query("SELECT DISTINCT worker_id FROM hr_cases WHERE status<>'closed'") : Promise.resolve([]),
    ]);
    let employers = allEmployers;
    let workers = allWorkers;
    let cases = allCases;
    let visibleAgencies = agencies;
    let visibleMembers = members;
    let jobOrders = allJobOrders;
    let orderAgencies = allOrderAgencies;
    let orderRoutes = allRoutes;
    let orderCandidates = allCandidates;
    let agencyContacts = principal.role === 'admin' || principal.role === 'employer' ? allAgencyContacts : principal.role === 'agency' && principal.agency_type === 'taiwan' ? allAgencyContacts.filter(item=>Number(item.agency_id)===Number(principal.agency_id)) : [];
    let employerPrivateCaseIds = null;
    let employerAvailableWorkers = [];
    let trainingRoster = [];
    let trainingCourses = [];
    let trainingCoursesError = null;
    if (principal.role === 'worker') {
      // 工作者 payload 白名單（第 11 項）：案件內部備註、雇主電話地址不下工作者端。
      cases = allCases.filter(item => Number(item.worker_id) === Number(principal.worker_id)).map(workerViewCase);
      const employerIds = new Set(cases.map(item => Number(item.employer_id)));
      workers = allWorkers.filter(item => Number(item.id) === Number(principal.worker_id));
      employers = allEmployers.filter(item => employerIds.has(Number(item.id))).map(workerViewEmployer);
      // 工作者報名的訓練班別：訓練／考證／取證日期，以及該班別最新證照批次的辦件日期與狀態。
      // 分層降級（hr-worker-training-courses）：任一新欄位／新表缺失只降級附屬資訊，
      // 課程本體不整段消失；三層全失敗才回空並帶 trainingCoursesError，畫面顯示讀取失敗。
      {
        const loaded = await loadWorkerTrainingCourses(query, principal.worker_id, { ensureSchema: ensureTrainingCenterSchema });
        trainingCourses = loaded.courses;
        trainingCoursesError = loaded.errorCode;
        if (trainingCoursesError) degraded.mark('trainingCourses', { code: trainingCoursesError });
      }
      visibleAgencies = agencies.filter(item => Number(item.id) === Number(workers[0]?.agency_id));
      visibleMembers = [];
      jobOrders = [];
      orderAgencies = [];
      orderRoutes = [];
      orderCandidates = [];
    } else if (principal.role === 'employer') {
      const ownCases = allCases.filter(item => Number(item.employer_id) === Number(principal.employer_id));
      const ownWorkerIds = new Set(ownCases.map(item => Number(item.worker_id)));
      const employerAgencyId = Number(allEmployers.find(item => Number(item.id) === Number(principal.employer_id))?.agency_id || 0);
      employerPrivateCaseIds = new Set(ownCases.map(item => Number(item.id)));
      cases = ownCases;
      const employerOrderIds = new Set(allJobOrders.filter(row => Number(row.employer_id)===Number(principal.employer_id)).map(row=>Number(row.id)));
      const employerCandidateWorkerIds = new Set(allCandidates.filter(row=>employerOrderIds.has(Number(row.job_order_id))).map(row=>Number(row.worker_id)));
      const certifiedPhilippinesAgencyIdSet = await certifiedPhilippinesAgencyIds(pool, employerAgencyId);
      const activePhilippinesAgencyIds = new Set(agencies.filter(item=>item.active&&item.agency_type==='philippines'&&certifiedPhilippinesAgencyIdSet.has(Number(item.id))).map(item=>Number(item.id)));
      const workersWithCases = new Set(workerIdsWithCases.map(item=>Number(item.worker_id)));
      employerAvailableWorkers = employerAgencyId ? allWorkers.filter(item=>item.status==='active'&&activePhilippinesAgencyIds.has(Number(item.agency_id))&&!workersWithCases.has(Number(item.id))) : [];
      // 挑選清單白名單（第 11 項）：未錄用的人選只給媒合欄位，錄用建案後才給完整履歷。
      workers = allWorkers.filter(item => ownWorkerIds.has(Number(item.id)) || employerCandidateWorkerIds.has(Number(item.id)))
        .map(item => ownWorkerIds.has(Number(item.id)) ? item : picklistWorker(item));
      employers = allEmployers.filter(item => Number(item.id) === Number(principal.employer_id));
      const relatedAgencyIds = new Set(workers.map(item => Number(item.agency_id)).filter(Boolean));
      employerAvailableWorkers.forEach(item=>{if(item.agency_id)relatedAgencyIds.add(Number(item.agency_id));});
      if (employers[0]?.agency_id) relatedAgencyIds.add(Number(employers[0].agency_id));
      visibleAgencies = agencies.filter(item => (item.active && item.agency_type === 'taiwan') || relatedAgencyIds.has(Number(item.id)));
      visibleMembers = [];
      const orderIds = employerOrderIds;
      jobOrders = allJobOrders.filter(row => orderIds.has(Number(row.id)));
      orderAgencies = allOrderAgencies.filter(row => orderIds.has(Number(row.job_order_id)));
      const orderAgencyIds = new Set(orderAgencies.map(row => Number(row.id)));
      orderRoutes = allRoutes.filter(row => orderAgencyIds.has(Number(row.order_agency_id)));
      const routeIds = new Set(orderRoutes.map(row => Number(row.id)));
      orderCandidates = allCandidates.filter(row => routeIds.has(Number(row.route_id)));
    } else if (principal.role === 'agency') {
      const assignedWorkers = allWorkers.filter(item => Number(item.agency_id) === Number(principal.agency_id));
      const assignedWorkerIds = new Set(assignedWorkers.map(item => Number(item.id)));
      const assignedEmployerIds = new Set(allEmployers.filter(item => Number(item.agency_id) === Number(principal.agency_id)).map(item => Number(item.id)));
      // 案件依「負責台灣仲介」判斷（需求單派送的仲介，沒有需求單才看雇主目前所屬仲介），
      // 雇主換仲介後，新仲介不會看到前仲介辦理的案件；菲律賓仲介仍依工作者所屬判斷。
      cases = allCases.filter(item => assignedWorkerIds.has(Number(item.worker_id)) || (principal.agency_type === 'taiwan' && Number(item.case_taiwan_agency_id) === Number(principal.agency_id)));
      const relatedWorkerIds = new Set([...assignedWorkerIds, ...cases.map(item => Number(item.worker_id)).filter(Boolean)]);
      const relatedEmployerIds = new Set([...assignedEmployerIds, ...cases.map(item => Number(item.employer_id)).filter(Boolean)]);
      workers = allWorkers.filter(item => relatedWorkerIds.has(Number(item.id)));
      employers = allEmployers.filter(item => relatedEmployerIds.has(Number(item.id)));
      const relatedAgencyIds = new Set([Number(principal.agency_id), ...cases.flatMap(item => [Number(item.case_taiwan_agency_id), Number(item.worker_agency_id)]).filter(Boolean)]);
      visibleAgencies = agencies.filter(item => relatedAgencyIds.has(Number(item.id)));
      visibleMembers = principal.is_agency_admin ? members.filter(item => Number(item.agency_id||item.worker_agency_id||item.employer_agency_id) === Number(principal.agency_id)) : [];
      if (principal.agency_type === 'taiwan') {
        const orderAgencyRows = allOrderAgencies.filter(row => Number(row.taiwan_agency_id) === Number(principal.agency_id));
        const dispatchIds = new Set(orderAgencyRows.map(row => Number(row.id)));
        const orderIds = new Set(orderAgencyRows.map(row => Number(row.job_order_id)));
        jobOrders = allJobOrders.filter(row => orderIds.has(Number(row.id)));
        orderAgencies = orderAgencyRows;
        orderRoutes = allRoutes.filter(row => dispatchIds.has(Number(row.order_agency_id)));
        const routeIds = new Set(orderRoutes.map(row => Number(row.id)));
        orderCandidates = allCandidates.filter(row => routeIds.has(Number(row.route_id)));
      } else {
        const routeIds = new Set(allRoutes.filter(row => Number(row.philippines_agency_id) === Number(principal.agency_id)).map(row => Number(row.id)));
        orderRoutes = allRoutes.filter(row => routeIds.has(Number(row.id)));
        const dispatchIds = new Set(orderRoutes.map(row => Number(row.order_agency_id)));
        orderAgencies = allOrderAgencies.filter(row => dispatchIds.has(Number(row.id)));
        const orderIds = new Set(orderAgencies.map(row => Number(row.job_order_id)));
        jobOrders = allJobOrders.filter(row => orderIds.has(Number(row.id)));
        orderCandidates = allCandidates.filter(row => routeIds.has(Number(row.route_id)));
      }
    } else if (principal.role === 'training_center') {
      // 第 13 項報名資格單一化：訓練安排名單與報名名單同一套資格（全體工作者，
      // 缺文件只顯示待補清單、不擋報名）與同一套中心範圍（正在其他中心班別
      // 受訓者不可見；未報名、已在本中心報名、其他中心已結訓者可見）。
      await ensureTrainingCenterSchema();
      const rosterCenterId = trainingCenterIdOf(principal);
      trainingRoster = await query(`SELECT w.id,w.name,w.nationality,w.job_preference,a.name AS agency_name,
          COALESCE(h.training_status,'not_scheduled') AS training_status,
          NOT ${entryGateClosedSql('w.id')} AS documents_ready,
          ${missingDocumentsSql('w.id')} AS missing_documents,
          ${TRAINING_EVIDENCE_SQL}
        FROM hr_workers w LEFT JOIN hr_agencies a ON a.id=w.agency_id LEFT JOIN hr_worker_health_training h ON h.worker_id=w.id
        WHERE ${centerScopeSql('$1', 'w.id')}
        ORDER BY (COALESCE(h.training_status,'not_scheduled') IN ('completed','certified')),w.name`, [rosterCenterId]);
      // 訓練狀態依「是否報名班別、訓練結束日、是否取得證照」自動判斷；沒有報名資料時才沿用手動更新的狀態。
      {
        const today = taipeiToday();
        trainingRoster = trainingRoster.map(({ enrolled_classes: classes, certificate_approved: certificateApproved, learning_evidence: _learningEvidence, certification_records: certificationRecords, certification_source: certificationSource, ...row }) => {
          const { status, auto } = deriveTrainingStatus({
            manualStatus: row.training_status, classes, certificateApproved, today,
          });
          // 取證來源標記（第 14 項）：certified 由哪份個人紀錄推導，畫面可標示。
          return { ...row, training_status: status, training_status_auto: auto,
            training_certification_source: status === 'certified' ? (certificationSource || '') : '',
            training_certification_records: certificationRecords || [] };
        });
      }
      employers = [];
      workers = [];
      cases = [];
      visibleAgencies = [];
      visibleMembers = [];
      jobOrders = [];
      orderAgencies = [];
      orderRoutes = [];
      orderCandidates = [];
      agencyContacts = [];
    }
    // 雇主年齡、性別與家庭成員只提供雇主本人、台灣仲介與管理者；工作者與菲律賓仲介看不到。
    if (principal.role === 'worker' || (principal.role === 'agency' && principal.agency_type !== 'taiwan')) {
      employers = employers.map(item => ({ ...item, employer_profile: {} }));
      // 訂金金額只給雇主、台灣仲介與管理者；工作者與菲律賓仲介只看得到「已結單」。
      orderCandidates = orderCandidates.map(({ deposit_amount, deposit_recorded_by, ...item }) => item);
    }
    const caseIds = new Set(cases.map(item => Number(item.id)));
    const privateCaseIds = employerPrivateCaseIds || caseIds;
    const tasks = allTasks.filter(item => privateCaseIds.has(Number(item.case_id))).map(({ done_rank, ...item }) => item);
    // 文件屬於工作者：看得到哪些工作者，就看得到哪些工作者的文件（雇主只看得到已建立案件的工作者）。
    const documentWorkerIds = principal.role === 'employer' ? new Set(cases.map(item => Number(item.worker_id))) : new Set(workers.map(item => Number(item.id)));
    const visibleRequirements = allRequirements.filter(item => documentWorkerIds.has(Number(item.worker_id)));
    // 管理者與仲介在「案件進度」要同時看到訓練中心的訓練：依可見工作者讀取各自報名的班別與證照批次進度。
    let trainingEnrollments = [];
    if ((principal.role === 'admin' || principal.role === 'agency') && documentWorkerIds.size) {
      try {
        await ensureTrainingCenterSchema();
        trainingEnrollments = await query(`SELECT e.id, e.worker_id, cl.name AS class_name, c.name AS certification_name, co.name AS course_name, NULLIF((SELECT COALESCE(SUM(u.hours),0) FROM hr_tc_course_units u WHERE u.course_id=co.id),0)::int AS hours, COALESCE(ctr.display_name,'') AS center_name,
            to_char(cl.training_start_date,'YYYY-MM-DD') AS training_start_date, to_char(cl.training_end_date,'YYYY-MM-DD') AS training_end_date,
            to_char(cl.exam_date,'YYYY-MM-DD') AS exam_date, cl.exam_location, COALESCE(to_char(rec.issued_date,'YYYY-MM-DD'), to_char(cl.certificate_issue_date,'YYYY-MM-DD')) AS certificate_issue_date, CASE WHEN rec.issued_date IS NOT NULL THEN 'personal_records' WHEN cl.certificate_issue_date IS NOT NULL THEN 'planned' ELSE '' END AS certificate_issue_source, rec.status AS certification_record_status, rec.source AS certification_record_source, rec.certificate_no AS certification_certificate_no,
            to_char(b.applied_date,'YYYY-MM-DD') AS batch_applied_date, CASE rec.status WHEN 'obtained' THEN 'issued' WHEN 'assessment' THEN 'submitted' WHEN 'pending' THEN 'preparing' WHEN 'failed' THEN NULL WHEN 'revoked' THEN NULL ELSE b.status END AS batch_status
          FROM hr_tc_enrollments e JOIN hr_tc_classes cl ON cl.id=e.class_id JOIN hr_tc_certifications c ON c.id=cl.certification_id
          JOIN hr_tc_courses co ON co.id=cl.course_id LEFT JOIN hr_members ctr ON ctr.id=cl.center_id
          LEFT JOIN LATERAL (SELECT applied_date,
            CASE WHEN has_roster AND NOT EXISTS(SELECT 1 FROM hr_tc_batch_students bs WHERE bs.batch_id=hr_tc_batches.id AND bs.worker_id=e.worker_id AND bs.result<>'failed')
              THEN NULL ELSE status END AS status
            FROM hr_tc_batches WHERE class_id=cl.id ORDER BY applied_date DESC NULLS LAST, id DESC LIMIT 1) b ON TRUE
          LEFT JOIN LATERAL (SELECT status, source, certificate_no, issued_date FROM hr_tc_certification_records
            WHERE worker_id=e.worker_id AND class_id=cl.id
            ORDER BY (status='obtained') DESC, updated_at DESC LIMIT 1) rec ON TRUE
          WHERE e.worker_id = ANY($1::bigint[]) ORDER BY e.worker_id, cl.training_start_date, e.id`, [[...documentWorkerIds]]);
      } catch (error) { logError('hr_training_enrollments_read_failed', error); degraded.mark('trainingEnrollments', error); trainingEnrollments = []; }
    }
    // OCR 預檢提示：管理者與工作者所屬的菲律賓仲介看完整提示，工作者本人只看自己能處理的（見 hr-document-precheck-store.js）
    const { submissions, requirements } = await attachDocumentChecks(pool, { principal,
      submissions: allSubmissions.filter(item => documentWorkerIds.has(Number(item.worker_id))), requirements: visibleRequirements });
    // 案件必備證照唯讀投影（第二輪第 14 項）：有個人取證紀錄時狀態一律讀個人紀錄，
    // 案件列 status 只是物化投影；完全沒有個人紀錄的舊案件才用案件列舊值 fallback。
    let certifications = allCertifications.filter(item => privateCaseIds.has(Number(item.case_id)));
    if (certifications.length) {
      try {
        await ensureTrainingCenterSchema();
        const certWorkerIds = [...new Set(certifications.map(item => Number(item.worker_id)))];
        const certRecords = await query(`SELECT worker_id, status, source, case_certification_name,
            certificate_no, to_char(issued_date,'YYYY-MM-DD') AS issued_date
          FROM hr_tc_certification_records
          WHERE worker_id = ANY($1::bigint[]) AND case_certification_name <> ''`, [certWorkerIds]);
        const recordsByWorker = new Map();
        for (const record of certRecords) {
          const key = Number(record.worker_id);
          if (!recordsByWorker.has(key)) recordsByWorker.set(key, []);
          recordsByWorker.get(key).push(record);
        }
        certifications = certifications.map(item => {
          const projected = deriveCaseCertification(recordsByWorker.get(Number(item.worker_id)) || [],
            { caseCertificationName: item.name, legacyStatus: item.status });
          return { ...item, status: projected.status, legacy_status: item.status,
            has_personal_record: projected.hasPersonalRecord,
            certification_record_status: projected.recordStatus,
            certification_record_source: projected.source,
            certification_certificate_no: projected.certificateNo,
            certification_issued_date: projected.issuedDate,
            status_source: projected.hasPersonalRecord ? 'personal_records' : 'legacy_case' };
        });
      } catch (error) { logError('hr_case_cert_projection_read_failed', error); degraded.mark('certifications', error); }
    }
    // 自動帶入與工作者進度頁一致（配工日、護照核准、文件全核准、體檢過期推算、核准函發文日）：
    // 以前只在進度頁生效，來台程序同一步顯示「尚未開始」，兩邊狀態對不起來。
    // 案件層 training 步驟自動帶班別日期（第 9 項）：班別日期來自上方 trainingEnrollments。
    const approvedAtByRequirement = new Map();
    // 核准日以 requirements.latest_approved_at 為準（全版本計數，不受
    // submissions 每份只帶最新幾版的窗影響）；舊資料沒有該欄位才退回掃 submissions。
    for (const item of requirements) {
      if (item.latest_approved_at) approvedAtByRequirement.set(Number(item.id), item.latest_approved_at);
    }
    for (const item of submissions) {
      if (item.decision !== 'approved' || !item.reviewed_at) continue;
      const key = Number(item.requirement_id);
      if (!approvedAtByRequirement.has(key) || new Date(item.reviewed_at) > new Date(approvedAtByRequirement.get(key))) {
        approvedAtByRequirement.set(key, item.reviewed_at);
      }
    }
    // 工作者端 jobOrders/orderCandidates 已清空（不下到工作者頁面），但核准函日期
    // 自動帶入要用它們推導：改用未過濾的 all* 只取自己案件的發文日（第四輪第 4 項，
    // 以前工作者端核准函步驟永遠「尚未開始」、與仲介看到不一致）。
    const orderIssueById = new Map(allJobOrders.map(order => [Number(order.id), order.issue_date]));
    const approvalDateByCase = new Map();
    for (const candidate of allCandidates) {
      if (!candidate.case_id || !caseIds.has(Number(candidate.case_id))) continue;
      const issue = orderIssueById.get(Number(candidate.job_order_id));
      if (issue) approvalDateByCase.set(Number(candidate.case_id), issue);
    }
    const classesByWorker = new Map();
    for (const item of trainingEnrollments) {
      const key = Number(item.worker_id);
      if (!classesByWorker.has(key)) classesByWorker.set(key, []);
      classesByWorker.get(key).push({ start: item.training_start_date, end: item.training_end_date });
    }
    // 工作者自己的班別在 trainingCourses（trainingEnrollments 只給管理員／仲介）：
    // 不補這段，工作者端訓練步驟自動帶入是壞的（同上）。
    if (principal.role === 'worker' && principal.worker_id) {
      const key = Number(principal.worker_id);
      if (!classesByWorker.has(key)) {
        classesByWorker.set(key, trainingCourses.map(item => ({ start: item.training_start_date, end: item.training_end_date })));
      }
    }
    const applicationSteps = applyAutoToCaseSteps({
      steps: visibleSteps(allApplicationSteps.filter(item => caseIds.has(Number(item.case_id)))),
      cases, requirements, approvedAtByRequirement, approvalDateByCase, classesByWorker,
    });
    const acknowledgments = principal.role === 'worker' && caseIds.size ? await query('SELECT case_id,ack_key,confirmed_at FROM hr_case_acknowledgments WHERE case_id = ANY($1::bigint[])', [[...caseIds]]) : [];
    const relatedActivity = allActivity.filter(item => privateCaseIds.has(Number(item.case_id)));
    const activity = principal.role === 'admin' ? relatedActivity : relatedActivity.map(({ actor_email, ...item }) => item);
    const counts = {
      open_cases: cases.filter(item => item.status === 'open').length,
      on_hold_cases: cases.filter(item => item.status === 'on_hold').length,
      closed_cases: cases.filter(item => item.status === 'closed').length,
      employers: employers.length, workers: workers.length,
      pending_tasks: tasks.filter(item => item.status !== 'done').length,
      pending_documents: requirements.filter(item => item.status === 'submitted').length,
    };
    workers = workers.map(item=>({...item,resume_profile:Object.fromEntries(Object.entries(item.resume_profile||{}).filter(([key])=>key!=='photoDataUrl'))}));
    // 配對媒合（第 15 項）：挑選／指定清單依文件齊全度、訓練狀態、語言排序並顯示理由。
    // 只算雇主可挑名單與仲介／管理員看得到的工作者；查詢失敗就退回無分數（不擋挑選）。
    if (['employer','agency','admin'].includes(principal.role)) {
      try {
        const ids=[...new Set([...workers,...employerAvailableWorkers].map(item=>Number(item.id)).filter(id=>Number.isSafeInteger(id)&&id>0))];
        if (ids.length) {
          const stats=await query(`SELECT w.id,
              (SELECT count(*)::int FROM hr_worker_documents d WHERE d.worker_id=w.id AND d.required=TRUE AND d.applicable=TRUE) AS doc_total,
              (SELECT count(*)::int FROM hr_worker_documents d WHERE d.worker_id=w.id AND d.required=TRUE AND d.applicable=TRUE AND d.status='approved') AS doc_approved,
              (SELECT count(*)::int FROM hr_worker_documents d WHERE d.worker_id=w.id AND d.required=TRUE AND d.applicable=TRUE AND d.status='returned') AS doc_returned,
              h.training_status
            FROM hr_workers w LEFT JOIN hr_worker_health_training h ON h.worker_id=w.id
            WHERE w.id=ANY($1::bigint[])`,[ids]);
          const byId=new Map(stats.map(row=>[Number(row.id),row]));
          const enrich=item=>withMatchRecommendation({...item,...(byId.get(Number(item.id))||{})});
          workers=workers.map(enrich);
          employerAvailableWorkers=employerAvailableWorkers.map(enrich);
        }
      } catch(error) { logError('hr_match_recommend_failed', error); degraded.mark('matchRecommendations', error); }
    }
    employerAvailableWorkers = employerAvailableWorkers.map(item=>picklistWorker(item));
    visibleMembers=visibleMembers.filter(member=>{
      const isSystemAdmin = member.admin_scope === 'system' || member.role === 'system_admin';
      if (!isSystemAdmin || isRootAdmin) return true;
      return (principal.id && Number(member.id) === Number(principal.id))
        || (!!session.user.email && String(member.email||'').trim().toLowerCase() === session.user.email.trim().toLowerCase())
        || (!!session.user.lineUserId && member.line_user_id === session.user.lineUserId);
    });
    const protectedMembers=visibleMembers.map(member=>({...member,protected_admin:
      (['system','agency'].includes(member.admin_scope) || member.role === 'system_admin') && !isRootAdmin
      ||getAdminEmails().includes(String(member.email||'').trim().toLowerCase())
      ||getAdminLineUserIds().includes(member.line_user_id)}));
    let expiryReminders = [];
    const reminderKinds = reminderKindsForRole(principal.role);
    if (reminderKinds) {
      try { expiryReminders = await collectExpiryReminders(query, { workerIds: workers.map(item => Number(item.id)), kinds: reminderKinds }); } catch (error) { logError('hr_expiry_reminders_load_failed', error); degraded.mark('expiryReminders', error); }
    }
    // 仲介的工作起點：新機構還沒補齊聯絡人、電話或證書時，先帶他去補機構資料。
    let agencyProfileGaps = null;
    if (principal.role === 'agency' && principal.agency_id) {
      try { await ensureAgencyProfileSchema(pool); agencyProfileGaps = agencyProfileMissing(await readAgencyProfile(pool, principal.agency_id)); }
      catch (error) { logError('hr_agency_profile_gaps_failed', error); degraded.mark('agencyProfileGaps', error); }
    }
    // 菲律賓仲介：註冊時選了自己機構、等待審核的新進工作者人數（工作起點與工作者資料頁用）。
    let pendingWorkerRequests = 0;
    if (canReviewWorkerRequests(principal)) {
      try { pendingWorkerRequests = await countPendingWorkerRequests(pool, Number(principal.agency_id)); }
      catch (error) { logError('hr_worker_request_count_failed', error); degraded.mark('pendingWorkerRequests', error); }
    }
    // 工作者首頁補齊（第四輪第 4、9、13 項）：面試常駐卡、自己應付費用與付過清單、
    // 同意書待簽、學習落後。雇主同樣拿自己應付費用＋付過清單（含訂金）。
    // 每一塊獨立 try：單一資料表未建不擋整個首頁。
    let workerInterviews = [];
    let myFees = [];
    let myPayments = [];
    let consentPending = false;
    let learningLagging = false;
    if (principal.role === 'worker' && principal.worker_id) {
      try {
        workerInterviews = await query(`SELECT cand.id,cand.status,cand.interview_at,o.job_type,e.name AS employer_name
          FROM hr_job_order_candidates cand
          JOIN hr_job_order_routes r ON r.id=cand.route_id
          JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
          JOIN hr_job_orders o ON o.id=oa.job_order_id
          JOIN hr_employers e ON e.id=o.employer_id
          WHERE cand.worker_id=$1 AND (cand.status='scheduled' OR cand.interview_at IS NOT NULL)
          ORDER BY cand.interview_at DESC NULLS LAST, cand.id DESC LIMIT 5`, [principal.worker_id]);
        // 管理員手動面試通知的的方式／地點／備註存在收件匣 payload，併進常駐卡。
        const notice = await query(`SELECT payload FROM hr_inbox_notifications
          WHERE member_id=$1 AND kind='interview' ORDER BY id DESC LIMIT 1`, [principal.id]).catch(error => { logError('hr_worker_interview_notice_load_failed', error); degraded.mark('workerInterviewNotice', error); return []; });
        const payload = notice?.[0]?.payload;
        if (payload?.interviewAt && !workerInterviews.some(row => row.interview_at && new Date(row.interview_at).getTime() === new Date(payload.interviewAt).getTime())) {
          workerInterviews = [{ id: 'notice', status: 'scheduled', interview_at: payload.interviewAt, job_type: '', employer_name: '',
            method: payload.method || '', location: payload.location || '', note: payload.note || '' }, ...workerInterviews];
        } else if (payload && workerInterviews.length) {
          workerInterviews = workerInterviews.map((row, index) => index === 0
            ? { ...row, method: payload.method || '', location: payload.location || '', note: payload.note || '' } : row);
        }
      } catch (error) { logError('hr_worker_interviews_load_failed', error); degraded.mark('workerInterviews', error); }
      if (trainingCourses.length) {
        try {
          const signed = await query(`SELECT 1 FROM hr_worker_consents WHERE worker_id=$1 AND form_code=$2 AND form_version=$3 LIMIT 1`,
            [principal.worker_id, CONSENT_FORM_CODE, CONSENT_FORM_VERSION]);
          consentPending = !signed.length;
        } catch (error) { logError('hr_consent_pending_load_failed', error); degraded.mark('consentPending', error); consentPending = false; }
        // 落後：已繳費、已開班未結訓、最近學習活動 ≥7 天前（或從未學習且開班 ≥7 天）。
        const today = taipeiToday();
        const activePaid = trainingCourses.some(course => course.payment_status === 'paid'
          && course.training_start_date && course.training_start_date <= today
          && (!course.training_end_date || course.training_end_date >= today));
        if (activePaid) {
          try {
            const activityRows = await query(`SELECT MAX(at) AS last_at FROM (
                SELECT MAX(updated_at) AS at FROM hr_tc_unit_progress WHERE worker_id=$1
                UNION ALL SELECT MAX(created_at) FROM hr_tc_quiz_results WHERE worker_id=$1
                UNION ALL SELECT MAX(updated_at) FROM hr_flashcard_progress WHERE worker_id=$1
              ) x`, [principal.worker_id]);
            const lastAt = activityRows?.[0]?.last_at;
            const startedDaysAgo = Math.max(...trainingCourses
              .filter(course => course.training_start_date && course.training_start_date <= today)
              .map(course => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${course.training_start_date}T00:00:00Z`)) / 86400000)), 0);
            learningLagging = lastAt
              ? Date.now() - new Date(lastAt).getTime() >= 7 * 86400000
              : startedDaysAgo >= 7;
          } catch (error) { logError('hr_learning_lagging_load_failed', error); degraded.mark('learningLagging', error); learningLagging = false; }
        }
      }
    }
    if (principal.role === 'worker' || principal.role === 'employer') {
      try {
        await ensureCaseFeeSchema(pool);
        const mine = await listMyCaseFees(pool, principal);
        if (mine.status === 200) { myFees = mine.body.fees; myPayments = mine.body.payments; }
      } catch (error) { logError('hr_my_fees_load_failed', error); degraded.mark('myFees', error); }
    }
    return jsonWithEtag(request, { degraded: degraded.list(), payloadMeta: { submissionsPerRequirement: SUBMISSIONS_PER_REQUIREMENT, activityCoreLimit: ACTIVITY_CORE_LIMIT, doneTasksPerCase: DONE_TASKS_PER_CASE }, agencyProfileGaps, pendingWorkerRequests, workerInterviews, myFees, myPayments, consentPending, learningLagging, employerRequests: canReviewEmployerRequests(principal) ? pendingEmployerRequests(members, principal.agency_id) : [], role: principal.role, isRootAdmin, adminScope: principal.admin_scope || (principal.is_agency_admin ? 'agency' : null), isAgencyAdmin: !!principal.is_agency_admin, agencyType: principal.agency_type || null, agencyId: principal.agency_id || null, roleName: principal.role === 'admin' ? '系統管理者' : principal.is_agency_admin ? '仲介管理者' : ({ worker:'工作者', employer:'雇主', agency:'仲介', training_center:'訓練中心', system_admin:'系統管理者' })[principal.role], employers, workers, availableWorkers: employerAvailableWorkers, trainingRoster, expiryReminders, trainingCourses, trainingCoursesError, trainingEnrollments, agencies: visibleAgencies, members: protectedMembers.filter(item => !item.deleted_at), trashedMembers: principal.role === 'admin' ? protectedMembers.filter(item => item.deleted_at) : [], agencyContacts, cases, tasks, requirements, submissions: submissions.map(({ version_rank, ...item }) => item), applicationSteps, certifications, acknowledgments, jobOrders, orderAgencies, orderRoutes, orderCandidates, activity, counts, actor: { name: principal.name || session.user.name || session.user.email || 'LINE 帳號', email: principal.email || session.user.email || '', preferredLanguage: principal.preferred_language || null, hasEmail: !!principal.email, hasLine: !!principal.line_user_id } });
  } catch (error) {
    // 依 error code 分類訊息（盲點 7）：不再任何失敗都猜「PostgreSQL 未啟動」。
    logError('hr_management_read_failed', error);
    const { status, ...body } = errorEnvelope(error, { fallbackMessage: '無法讀取人力仲介資料，請稍後再試；若持續發生，請通知管理員查看伺服器紀錄。' });
    return NextResponse.json(body, { status });
  }
}

// All record/member updates below share one client and transaction.
const editLinkedRecord = (kind, id, fields, update, agencyId) => updateLinkedRecord(pool, {
  kind, id, fields, update, agencyId, reservedEmails: getAdminEmails(),
});

async function handlePost(request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。' }, { status: 403 });
  try {
    await ensureSchema();
    const principal = await getHrPrincipal(session);
    if (!principal || !['admin','agency','employer'].includes(principal.role)) return NextResponse.json({ error: 'HR membership required' }, { status: 403 });
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: '表單資料格式不正確。' }, { status: 400 });
    const actor = clean(session.user?.email || session.user?.lineUserId || 'LINE 登入', 254);
    return await dispatchPost({ principal, session, body, actor }); // 必須 await，handler 丟出的資料庫錯誤才會被下面的 catch 轉成對應回應
  } catch (error) {
    if (error instanceof LinkedRecordError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof SyntaxError) return NextResponse.json({ error: '表單資料格式不正確。' }, { status: 400 });
    if (error?.code === '22P02' || error?.code === '22003') return NextResponse.json({ error: '資料格式不正確。' }, { status: 400 });
    if (error?.code === '23505') return NextResponse.json({ error: '資料已存在，請檢查 Email。' }, { status: 409 });
    if (error?.code === '23503') return NextResponse.json({ error: '關聯資料不存在，請重新整理後再選擇。' }, { status: 400 });
    logError('hr_management_create_failed', error);
    return NextResponse.json({ error: '新增失敗，請稍後再試。' }, { status: 500 });
  }
}

// 需求單已錄用人數（名額驗證用，第 11 項）。
async function orderHiredCount(run, orderId) {
  const rows = await run(`SELECT count(*)::int AS n FROM hr_job_order_candidates c
    JOIN hr_job_order_routes r ON r.id=c.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
    WHERE oa.job_order_id=$1 AND c.status='passed'`, [orderId]);
  return Number(rows?.[0]?.n || 0);
}

// 面試安排／錄用／未錄用（單筆）：批次排面試逐筆呼叫同一支，撞期檢查（第 10 項）口徑一致。
async function updateCandidateInterview({ principal, body, actor }) {
      if(!isOrderActor(principal))return NextResponse.json({error:ORDER_ASSIST_FORBIDDEN},{status:403});
      const candidateId=Number(body.candidateId),status=clean(body.status,20);
      if(!validId(candidateId)||!['scheduled','passed','rejected'].includes(status))return NextResponse.json({error:'面試結果不正確。'},{status:400});
      const interviewAt=parseInterviewAt(status==='scheduled'?body.interviewAt:undefined);
      if(!interviewAt.ok)return NextResponse.json({error:'面試時間格式不正確。'},{status:400});
      const client=await pool.connect();
      try { await client.query('BEGIN');
        const candidate=await client.query(`SELECT c.*,r.id route_id,r.philippines_agency_id,oa.job_order_id,oa.taiwan_agency_id,o.employer_id,o.job_type,o.expected_start_date,o.headcount,o.status AS order_status,e.agency_id AS employer_agency_id,e.name AS employer_name,w.name AS worker_name FROM hr_job_order_candidates c JOIN hr_job_order_routes r ON r.id=c.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id JOIN hr_job_orders o ON o.id=oa.job_order_id JOIN hr_employers e ON e.id=o.employer_id JOIN hr_workers w ON w.id=c.worker_id WHERE c.id=$1 FOR UPDATE OF c,o`,[candidateId]);
        if(!candidate.rowCount||!canActOnOrder(principal,{employerId:candidate.rows[0].employer_id,employerAgencyId:candidate.rows[0].employer_agency_id,taiwanAgencyId:candidate.rows[0].taiwan_agency_id})){await client.query('ROLLBACK');return NextResponse.json({error:'找不到此工作需求的人選。'},{status:404});}
        const item=candidate.rows[0];let caseId=item.case_id;let createdCaseNumber=null;
        if(item.order_status!=='open'){await client.query('ROLLBACK');return NextResponse.json({error:'此需求單已額滿或取消，無法更新面試或錄用。'},{status:409});}
        if(['scheduled','passed'].includes(status)&&!(await isRouteCertified(client,item.route_id))){await client.query('ROLLBACK');return NextResponse.json({error:'台灣仲介與此人選的菲律賓仲介目前沒有有效的相互認證，無法安排面試或錄用。'},{status:409});}
        if(isEmployerWithdrawn(item)){
          await client.query('ROLLBACK');
          return NextResponse.json({error:'此人選已被撤回，無法安排面試或錄用。'},{status:409});
        }
        if(isWithdrawnRecommendation(item)){
          await client.query('ROLLBACK');
          return NextResponse.json({error:'此指定已撤回，無法安排面試或錄用。'},{status:409});
        }
        // 面試撞期檢查（第 10 項）：同一位工作者 1 小時內已有另一場面試就擋下。
        if(status==='scheduled'&&interviewAt.value){
          const others=await client.query(`SELECT c.id,c.worker_id,c.interview_at FROM hr_job_order_candidates c
            WHERE c.worker_id=$1 AND c.id<>$2 AND c.status='scheduled' AND c.interview_at IS NOT NULL`,[item.worker_id,candidateId]);
          if(interviewConflict(others.rows,{candidateId,workerId:item.worker_id,interviewAt:interviewAt.value})){
            await client.query('ROLLBACK');
            return NextResponse.json({error:'這位工作者在此時間附近已有另一場面試，請改其他時間。'},{status:409});
          }
        }
        if(status==='passed'&&!caseId){
          const count=await client.query("SELECT count(*)::int n FROM hr_job_order_candidates WHERE status='passed' AND route_id IN (SELECT r.id FROM hr_job_order_routes r JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id WHERE oa.job_order_id=$1)",[item.job_order_id]);
          await client.query('SELECT id FROM hr_workers WHERE id=$1 FOR UPDATE',[item.worker_id]);
          const existing=await client.query("SELECT id FROM hr_cases WHERE worker_id=$1 AND status<>'closed' LIMIT 1",[item.worker_id]);
          if(existing.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'此工作者已有進行中的正式申辦案件，不能重複錄用。'},{status:409});}
          if(Number(count.rows[0].n)>=Number(item.headcount)&&!existing.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'此需求單的錄用人數已達需求人數。'},{status:409});}
          {
            const caseNumber=newCaseNumber();createdCaseNumber=caseNumber;
            const assignment=await client.query(`SELECT broker_member_id FROM hr_job_order_agencies WHERE job_order_id=$1 AND taiwan_agency_id=$2`,[item.job_order_id,item.taiwan_agency_id]);
            const created=await client.query(`INSERT INTO hr_cases(case_number,employer_id,worker_id,assigned_member_id,job_type,expected_start_date,notes) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,[caseNumber,item.employer_id,item.worker_id,assignment.rows[0]?.broker_member_id||null,item.job_type,item.expected_start_date,`由需求單 #${item.job_order_id} 面試錄用`]);caseId=created.rows[0].id;
            const hiredWorker=await client.query('SELECT resume_profile FROM hr_workers WHERE id=$1',[item.worker_id]);
            await insertWorkerDocuments(client,item.worker_id,hiredWorker.rows[0]?.resume_profile);
            await insertCaseCertifications(client,caseId,item.job_type);
            await client.query(`INSERT INTO hr_application_steps(case_id,step_key,label) VALUES ${APPLICATION_STEPS.map((_,index)=>`($1,$${index*2+2},$${index*2+3})`).join(',')} ON CONFLICT(case_id,step_key) DO NOTHING`,[caseId,...APPLICATION_STEPS.flat()]);
            await ensureDefaultCaseFeesForCase(client, caseId, actor);
            await client.query('INSERT INTO hr_case_activity(case_id,actor_email,action,detail) VALUES($1,$2,$3,$4)',[caseId,actor,'面試錄用並建立正式申辦案件',caseNumber]);
            // 「配工／雇主面試日期」自動帶入：有面試時間用面試當天（台灣日期），沒有就用錄用當天。
            // 寫在工作者層級，由 hr_worker_steps_sync_cases trigger 同步到這位工作者尚未結案的案件（含剛建立的這件）。
            const matchDate=(await client.query("SELECT COALESCE(($1::timestamptz AT TIME ZONE 'Asia/Taipei')::date,(NOW() AT TIME ZONE 'Asia/Taipei')::date)::text AS d",[item.interview_at||null])).rows[0].d;
            await writeWorkerStep(client,{workerId:item.worker_id,stepKey:'match_date',completedOn:matchDate,note:autoMatchNote(item.job_order_id),actor,source:'hire'});
            // 建案繼承（第 9 項）：先結訓／取證後錄用建案，複製 training_status、worker 層步驟與班別日期，不卡訓練階段。
            await inheritTrainingOnCaseCreate(client,{caseId,workerId:item.worker_id});
            await refreshStage(async(sql,params)=>(await client.query(sql,params)).rows,caseId);
          }
        }
        const updated=await client.query('UPDATE hr_job_order_candidates SET status=$2,case_id=$3,interview_at=CASE WHEN $2=\'scheduled\' THEN COALESCE($4::timestamptz,interview_at) ELSE interview_at END,updated_at=NOW() WHERE id=$1 RETURNING *',[candidateId,status,caseId||null,interviewAt.value]);
        if(status==='passed') await client.query("UPDATE hr_job_orders SET status=CASE WHEN (SELECT count(*) FROM hr_job_order_candidates c JOIN hr_job_order_routes r ON r.id=c.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id WHERE oa.job_order_id=$1 AND c.status='passed') >= headcount THEN 'filled' ELSE status END,updated_at=NOW() WHERE id=$1",[item.job_order_id]);
        await client.query('COMMIT');
        // 面試／錄用通知（第 7 項）：安排、改期、未錄用通知工作者＋菲仲；錄用通知四方。
        {
          const when=interviewTimeText(updated.rows[0].interview_at||interviewAt.value);
          const base={workerId:item.worker_id,employerId:item.employer_id,twAgencyId:item.taiwan_agency_id,phAgencyId:item.philippines_agency_id,excludeMemberId:principal.id||null};
          if(status==='scheduled')queueEventNotice(item.interview_at?'interview_rescheduled':'interview_scheduled',{...base,ref:`candidate:${candidateId}:interview:${updated.rows[0].interview_at||interviewAt.value}`,detail:{who:item.worker_name,when}});
          else if(status==='rejected')queueEventNotice('interview_rejected',{...base,ref:`candidate:${candidateId}:rejected:${item.updated_at||''}`,detail:{who:item.worker_name,employer:item.employer_name}});
          else if(status==='passed')queueEventNotice('hired',{...base,ref:`candidate:${candidateId}:hired`,detail:{who:item.worker_name,employer:item.employer_name,caseNumber:createdCaseNumber||''}});
        }
        // 錄用時回傳新建立的案件編號，前端用來顯示「已建立案件 HR-…」。
        return NextResponse.json(createdCaseNumber?{...updated.rows[0],case_number:createdCaseNumber}:updated.rows[0]);
      } catch(error){await client.query('ROLLBACK');throw error;} finally{client.release();}
}

async function handlePatch(request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。' }, { status: 403 });
  try {
    await ensureSchema();
    const principal = await getHrPrincipal(session);
    if (!principal || !['admin','agency','employer','worker'].includes(principal.role)) return NextResponse.json({ error: 'HR membership required' }, { status: 403 });
    const isRootAdmin = isHrRootAdminSession(session);
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: '表單資料格式不正確。' }, { status: 400 });
    const id = Number(body.id), actor = clean(session.user?.email || session.user?.lineUserId || 'LINE 登入',254);
    if (body.type === 'employer-request-review') {
      if (!canReviewEmployerRequests(principal)) return NextResponse.json({ error: '只有台灣仲介可以審核所屬的新雇主。' }, { status: 403 });
      const result = await reviewEmployerRequest(pool, { memberId: Number(body.id), agencyId: Number(principal.agency_id), decision: clean(body.decision, 10) });
      if (result.approved) {
        const { approved, agency } = result;
        notifyMemberApproved({ memberId: approved.id, lineUserId: approved.line_user_id, email: approved.email, role: 'employer', agencyType: 'taiwan', agencyName: agency?.name || '' }).catch(error => console.error('hr_member_approved_notice_failed', String(error?.message || error).slice(0, 120)));
      }
      if (result.rejected) {
        notifyApplicationRejected({ lineUserId: result.rejected.line_user_id, email: result.rejected.email, requestedRole: 'employer' }).catch(error => console.error('hr_application_rejected_notice_failed', String(error?.message || error).slice(0, 120)));
      }
      return NextResponse.json(result.body, { status: result.status });
    }
    // 批次文件審核（第 10 項）：後端單交易＋批次退回，前端 4 處共用。
    if (body.type === 'review-batch') {
      const result = await reviewBatch(pool, principal, body, actor, {
        ensureTrainingCenterSchema, notifyAfterDocumentReview, refreshWorkerCases,
      });
      return NextResponse.json(result.body, { status: result.status });
    }
    // 跨案件批次步驟（第 10 項）：整班 OEC／整批入境登錄。
    if (body.type === 'application-steps-batch') {
      const result = await applyBatchSteps(pool, principal, body, actor, {
        refreshWorkerCases,
        notifyEntry: notice => queueEventNotice(notice.stepKey === 'actual_entry' ? 'actual_entry' : 'expected_entry', {
          workerId: notice.workerId, employerId: notice.employerId, twAgencyId: notice.twAgencyId, phAgencyId: notice.phAgencyId,
          excludeMemberId: principal.id || null, ref: `case:${notice.caseId}:${notice.stepKey}:${notice.when}`,
          detail: { who: notice.who, employer: notice.employer, when: notice.when },
        }),
      });
      return NextResponse.json(result.body, { status: result.status });
    }
    // 自助綁定第二種登入方式（第 8 項）：我的資料補 email＋密碼；LINE 綁定走交接流程。
    if (body.type === 'member-self-bind') {
      if (!principal.id) return NextResponse.json({ error: '此帳號無法自助綁定，請聯絡管理員。' }, { status: 400 });
      const current = (await query('SELECT email,line_user_id,password_hash FROM hr_members WHERE id=$1', [principal.id]))[0];
      if (!current) return NextResponse.json({ error: '找不到會員帳號。' }, { status: 404 });
      const checked = validateSelfBind(
        { email: current.email, lineUserId: current.line_user_id, hasPassword: !!current.password_hash }, body);
      if (checked.error) return NextResponse.json({ error: checked.error }, { status: 400 });
      if (checked.email && (await query('SELECT id FROM hr_members WHERE lower(email)=lower($1) AND id<>$2 LIMIT 1', [checked.email, principal.id])).length) {
        return NextResponse.json({ error: '這個 Email 已屬於另一個會員，請改用不同的 Email 或聯絡管理員。' }, { status: 409 });
      }
      const passwordHash = checked.password ? await hashPassword(checked.password) : null;
      const saved = await query(`UPDATE hr_members SET email=COALESCE($2,email),
        password_hash=COALESCE($3,password_hash),updated_at=NOW() WHERE id=$1
        RETURNING id,email,line_user_id`, [principal.id, checked.email || null, passwordHash]);
      return NextResponse.json({ ok: true, email: saved[0].email, hasLine: !!saved[0].line_user_id, hasPassword: !!passwordHash || !!current.password_hash });
    }
    // 自助綁定 LINE（第 8 項）：已登入會員用 LINE 交接確認碼證明 LINE 身分後綁定，
    // 不接受直接填 LINE User ID（避免冒綁他人帳號）。
    if (body.type === 'member-self-bind-line') {
      if (!principal.id) return NextResponse.json({ error: '此帳號無法自助綁定，請聯絡管理員。' }, { status: 400 });
      const current = (await query('SELECT line_user_id FROM hr_members WHERE id=$1', [principal.id]))[0];
      if (!current) return NextResponse.json({ error: '找不到會員帳號。' }, { status: 404 });
      if (current.line_user_id) return NextResponse.json({ error: '此帳號已綁定 LINE，如需更換請聯絡管理員。' }, { status: 409 });
      const identity = await consumeHandoff({ state: String(body.state || ''), secret: String(body.secret || ''), code: String(body.code || '').replace(/\s+/g, '') });
      if (!identity?.lineUserId) return NextResponse.json({ error: 'LINE 驗證失敗或確認碼不正確，請重新開始綁定。' }, { status: 400 });
      if ((await query('SELECT id FROM hr_members WHERE line_user_id=$1 AND id<>$2 LIMIT 1', [identity.lineUserId, principal.id])).length) {
        return NextResponse.json({ error: '這個 LINE 帳號已綁定其他會員，請聯絡管理員協助合併。' }, { status: 409 });
      }
      await query('UPDATE hr_members SET line_user_id=$2,updated_at=NOW() WHERE id=$1 AND line_user_id IS NULL', [principal.id, identity.lineUserId]);
      return NextResponse.json({ ok: true, hasLine: true });
    }
    // 語言偏好存 member（第 8 項）：跨裝置一致。
    if (body.type === 'member-language') {
      if (!principal.id) return NextResponse.json({ error: '此帳號無法儲存語言偏好。' }, { status: 400 });
      if (!isMemberLanguage(body.language)) return NextResponse.json({ error: '語言設定不正確。' }, { status: 400 });
      await query('UPDATE hr_members SET preferred_language=$2,updated_at=NOW() WHERE id=$1', [principal.id, body.language]);
      return NextResponse.json({ ok: true, language: body.language });
    }
    if(body.type==='job-order-admin-status'&&principal.role==='admin'){
      if(!validId(id)||!['open','filled','cancelled'].includes(body.status))return NextResponse.json({error:'媒合需求狀態不正確。'},{status:400});
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const before=await client.query(`SELECT o.status,o.headcount,o.employer_id,e.name AS employer_name,e.agency_id AS tw_agency_id
          FROM hr_job_orders o JOIN hr_employers e ON e.id=o.employer_id WHERE o.id=$1 FOR UPDATE OF o`,[id]);
        if(!before.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'找不到媒合需求單。'},{status:404});}
        // 名額與狀態驗證（第 11 項）：已額滿不可改回 open 繼續挑人（先調高名額才可重開）。
        const capacityError=validateOrderEdit({currentStatus:before.rows[0].status,nextStatus:body.status,headcount:before.rows[0].headcount,hiredCount:await orderHiredCount(async(sql,params)=>(await client.query(sql,params)).rows,id)});
        if(capacityError){await client.query('ROLLBACK');return NextResponse.json({error:capacityError},{status:409});}
        const changed=await client.query('UPDATE hr_job_orders SET status=$2,updated_at=NOW() WHERE id=$1 RETURNING *',[id,body.status]);
        // 管理者取消需求單：連動結案這張單錄用建立的案件，避免雇主案件還掛著進行中。
        let closedCaseIds=[];
        if(body.status==='cancelled')closedCaseIds=await closeCasesForCancelledOrder(client,id);
        await client.query('COMMIT');
        if(body.status==='cancelled'&&before.rows[0].status!=='cancelled')queueEventNotice('order_cancelled',{
          employerId:before.rows[0].employer_id,twAgencyId:before.rows[0].tw_agency_id,excludeMemberId:principal.id||null,
          ref:`order:${id}:cancelled`,detail:{orderId:id,employer:before.rows[0].employer_name,caseClosed:closedCaseIds.length>0}});
        return NextResponse.json(changed.rows[0]);
      }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    }
    if(body.type==='job-order-admin-update'&&principal.role==='admin'){
      const brokerMemberId=body.brokerMemberId?Number(body.brokerMemberId):null;
      if(!validId(id)||(brokerMemberId!==null&&!validId(brokerMemberId))||(body.status!==undefined&&!['open','filled','cancelled'].includes(body.status)))return NextResponse.json({error:'需求單資料不正確。'},{status:400});
      const parsed=parseOrderFields(body);
      if(parsed.error)return NextResponse.json({error:parsed.error},{status:400});
      const v=parsed.values;
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const order=await client.query('SELECT o.id,o.status,e.name AS employer_name,e.agency_id FROM hr_job_orders o JOIN hr_employers e ON e.id=o.employer_id WHERE o.id=$1 FOR UPDATE OF o',[id]);
        if(!order.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'找不到此需求單。'},{status:404});}
        if(brokerMemberId){
          const broker=await client.query("SELECT id FROM hr_members WHERE id=$1 AND role='agency' AND agency_id=$2 AND active=TRUE",[brokerMemberId,order.rows[0].agency_id]);
          if(!broker.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'指定業務必須是雇主所屬仲介的有效會員。'},{status:400});}
        }
        // 名額與狀態驗證（第 11 項）：headcount 不得小於已錄用、已額滿不可改回 open。
        const capacityError=validateOrderEdit({currentStatus:order.rows[0].status,nextStatus:body.status??order.rows[0].status,headcount:v.headcount,hiredCount:await orderHiredCount(async(sql,params)=>(await client.query(sql,params)).rows,id)});
        if(capacityError){await client.query('ROLLBACK');return NextResponse.json({error:capacityError},{status:409});}
        const updated=await client.query('UPDATE hr_job_orders SET job_type=$2,headcount=$3,description=$4,expected_start_date=$5,monthly_salary=$6,care_recipient=$7::jsonb,work_months=$8,work_days=$9,issue_date=$10,status=COALESCE($11,status),updated_at=NOW() WHERE id=$1 RETURNING *',[id,v.jobType,v.headcount,v.description,v.expectedStartDate,v.salary,JSON.stringify(v.care),v.work.months,v.work.days,v.issue,body.status??null]);
        if(body.brokerMemberId!==undefined)await client.query('UPDATE hr_job_order_agencies SET broker_member_id=$3 WHERE job_order_id=$1 AND taiwan_agency_id=$2',[id,order.rows[0].agency_id,brokerMemberId]);
        // 核准函日期單一來源：需求單發文日同步到進度步驟與雇主文件。
        await syncApprovalDateFromOrder(async(sql,params)=>(await client.query(sql,params)).rows,{orderId:id,date:v.issue,actor});
        let closedCaseIds=[];
        if(body.status==='cancelled')closedCaseIds=await closeCasesForCancelledOrder(client,id);
        await client.query('COMMIT');
        if(body.status==='cancelled'&&order.rows[0].status!=='cancelled')queueEventNotice('order_cancelled',{
          employerId:updated.rows[0].employer_id,twAgencyId:order.rows[0].agency_id,excludeMemberId:principal.id||null,
          ref:`order:${id}:cancelled`,detail:{orderId:id,employer:order.rows[0].employer_name,caseClosed:closedCaseIds.length>0}});
        return NextResponse.json(updated.rows[0]);
      }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    }
    if(body.type==='job-order-update'&&(principal.role==='employer'||(principal.role==='agency'&&principal.agency_type==='taiwan'))){
      const orderId=Number(body.id),jobType=clean(body.jobType,120),headcount=Number(body.headcount),brokerMemberId=body.brokerMemberId?Number(body.brokerMemberId):null;
      if(!validId(orderId)||!jobType||!Number.isInteger(headcount)||headcount<1||headcount>100||!validDate(body.expectedStartDate)||(brokerMemberId!==null&&!validId(brokerMemberId)))return NextResponse.json({error:'工作類型、需求人數或日期格式不正確。'},{status:400});
      const orderSalary=parseMonthlySalary(body.monthlySalary);
      const orderWorkPeriod=parseWorkPeriod(body.workMonths,body.workDays),orderIssueDate=parseIssueDate(body.issueDate);
      const orderCare=needsCareRecipient(jobType)?cleanCareRecipient(body.careRecipient):{};
      const orderExtrasError=jobOrderExtrasError({jobType,monthlySalary:body.monthlySalary,workMonths:body.workMonths,workDays:body.workDays,issueDate:body.issueDate,careRecipient:orderCare});
      if(orderExtrasError)return NextResponse.json({error:orderExtrasError},{status:400});
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const order=await client.query(`SELECT o.id,o.status,o.employer_id,e.agency_id FROM hr_job_orders o JOIN hr_employers e ON e.id=o.employer_id WHERE o.id=$1 FOR UPDATE OF o`,[orderId]);
        if(!order.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'找不到此需求單。'},{status:404});}
        if(!canActOnOrder(principal,{employerId:order.rows[0].employer_id,employerAgencyId:order.rows[0].agency_id})){await client.query('ROLLBACK');return NextResponse.json({error:ORDER_ASSIST_FORBIDDEN},{status:403});}
        if(order.rows[0].status!=='open'){await client.query('ROLLBACK');return NextResponse.json({error:'此需求單已確認或結束，無法修改。'},{status:409});}
        if(headcount<await orderHiredCount(async(sql,params)=>(await client.query(sql,params)).rows,orderId)){await client.query('ROLLBACK');return NextResponse.json({error:ORDER_CAPACITY_ERRORS.headcountBelowHired},{status:409});}
        const activity=await client.query(`SELECT
          EXISTS(SELECT 1 FROM hr_job_order_routes r JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id WHERE oa.job_order_id=$1) AS has_routes,
          EXISTS(SELECT 1 FROM hr_job_order_candidates c JOIN hr_job_order_routes r ON r.id=c.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id WHERE oa.job_order_id=$1) AS has_candidates`,[orderId]);
        if(activity.rows[0].has_routes||activity.rows[0].has_candidates){await client.query('ROLLBACK');return NextResponse.json({error:'仲介已開始處理此需求單，無法再修改。'},{status:409});}
        if(brokerMemberId){
          const broker=await client.query("SELECT id FROM hr_members WHERE id=$1 AND role='agency' AND agency_id=$2 AND active=TRUE",[brokerMemberId,order.rows[0].agency_id]);
          if(!broker.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'指定業務必須是所屬仲介的有效會員。'},{status:400});}
        }
        const updated=await client.query(`UPDATE hr_job_orders SET job_type=$2,headcount=$3,description=$4,expected_start_date=$5,monthly_salary=$6,care_recipient=$7::jsonb,work_months=$8,work_days=$9,issue_date=$10,updated_at=NOW() WHERE id=$1 RETURNING *`,[orderId,jobType,headcount,clean(body.description,3000),body.expectedStartDate||null,orderSalary.value,JSON.stringify(orderCare),orderWorkPeriod.months,orderWorkPeriod.days,orderIssueDate.value]);
        const assignment=await client.query('UPDATE hr_job_order_agencies SET broker_member_id=$3 WHERE job_order_id=$1 AND taiwan_agency_id=$2 RETURNING id',[orderId,order.rows[0].agency_id,brokerMemberId]);
        // 核准函日期單一來源：需求單發文日同步到進度步驟與雇主文件。
        await syncApprovalDateFromOrder(async(sql,params)=>(await client.query(sql,params)).rows,{orderId,date:orderIssueDate.value,actor});
        if(!assignment.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'需求單的仲介資料已變更，請重新整理後再試。'},{status:409});}
        await client.query('COMMIT');
        return NextResponse.json(updated.rows[0]);
      }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    }
    if (body.type === 'job-order-candidate-deposit') {
      const result = await recordCandidateDeposit(pool, principal, body, actor);
      if (result.status === 200 && result.body.closed) {
        const info = (await query(`SELECT o.employer_id,w.name AS worker_name FROM hr_job_order_candidates c
          JOIN hr_job_order_routes r ON r.id=c.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id
          JOIN hr_job_orders o ON o.id=oa.job_order_id JOIN hr_workers w ON w.id=c.worker_id WHERE c.id=$1`, [Number(body.candidateId)]))[0];
        if (info) queueEventNotice('deposit_recorded', { employerId: info.employer_id, excludeMemberId: principal.id || null,
          ref: `candidate:${body.candidateId}:deposit`, detail: { who: info.worker_name, amount: result.body.deposit_amount ? `NT$${Number(result.body.deposit_amount).toLocaleString('en-US')}` : '' } });
      }
      return NextResponse.json(result.body, { status: result.status });
    }
    if (body.type === 'job-order-employer-cancel' || body.type === 'job-order-employer-withdraw') {
      if (!isOrderActor(principal)) return NextResponse.json({ error: ORDER_ASSIST_FORBIDDEN }, { status: 403 });
      const actorPrincipal = { ...principal, name: principal.name || session.user.name || '' };
      const result = body.type === 'job-order-employer-cancel' ? await cancelOrder(pool, actorPrincipal, body) : await withdrawCandidate(pool, actorPrincipal, body);
      if (result.status === 200 && body.type === 'job-order-employer-cancel') {
        const info = (await query(`SELECT o.employer_id,e.name AS employer_name,e.agency_id AS tw_agency_id FROM hr_job_orders o
          JOIN hr_employers e ON e.id=o.employer_id WHERE o.id=$1`, [Number(body.orderId)]))[0];
        if (info) queueEventNotice('order_cancelled', { employerId: info.employer_id, twAgencyId: info.tw_agency_id,
          excludeMemberId: principal.id || null, ref: `order:${body.orderId}:cancelled`,
          detail: { orderId: body.orderId, employer: info.employer_name } });
      }
      if (result.status === 200 && body.type === 'job-order-employer-withdraw') {
        const info = (await query(`SELECT c.worker_id,oa.job_order_id,oa.taiwan_agency_id,o.employer_id,w.name AS worker_name,w.agency_id AS ph_agency_id
          FROM hr_job_order_candidates c JOIN hr_job_order_routes r ON r.id=c.route_id
          JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id JOIN hr_job_orders o ON o.id=oa.job_order_id
          JOIN hr_workers w ON w.id=c.worker_id WHERE c.id=$1`, [Number(body.candidateId)]))[0];
        if (info) queueEventNotice('candidate_withdrawn', { workerId: info.worker_id, employerId: info.employer_id,
          twAgencyId: info.taiwan_agency_id, phAgencyId: info.ph_agency_id, excludeMemberId: principal.id || null,
          ref: `candidate:${body.candidateId}:withdrawn`, detail: { orderId: info.job_order_id, who: info.worker_name } });
      }
      return NextResponse.json(result.body, { status: result.status });
    }
    if (body.type === 'job-order-candidate-withdraw') {
      const result = await withdrawRecommendation(pool, principal, body.candidateId);
      if (result.status === 200) {
        const info = (await query(`SELECT c.worker_id,oa.job_order_id,oa.taiwan_agency_id,o.employer_id,w.name AS worker_name,w.agency_id AS ph_agency_id
          FROM hr_job_order_candidates c JOIN hr_job_order_routes r ON r.id=c.route_id
          JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id JOIN hr_job_orders o ON o.id=oa.job_order_id
          JOIN hr_workers w ON w.id=c.worker_id WHERE c.id=$1`, [Number(body.candidateId)]))[0];
        if (info) queueEventNotice('candidate_withdrawn', { workerId: info.worker_id, employerId: info.employer_id,
          twAgencyId: info.taiwan_agency_id, phAgencyId: info.ph_agency_id, excludeMemberId: principal.id || null,
          ref: `candidate:${body.candidateId}:withdrawn`, detail: { orderId: info.job_order_id, who: info.worker_name } });
      }
      return NextResponse.json(result.body, { status: result.status });
    }
    if (body.type === 'worker-interview-notice') {
      if (principal.role !== 'admin') return NextResponse.json({ error: '只有系統管理者可以發送面試通知。' }, { status: 403 });
      if (!validId(id)) return NextResponse.json({ error: '請選擇工作者。' }, { status: 400 });
      const interviewAt = parseInterviewAt(body.interviewAt);
      if (!interviewAt.ok || !interviewAt.value) return NextResponse.json({ error: '面試時間格式不正確。' }, { status: 400 });
      if (new Date(interviewAt.value).getTime() < Date.now() - 60 * 1000) return NextResponse.json({ error: '面試時間不能早於現在。' }, { status: 400 });
      const method = clean(body.method, 10);
      if (!['line', 'chat'].includes(method)) return NextResponse.json({ error: '請選擇面試方式。' }, { status: 400 });
      const worker = (await query('SELECT id,name FROM hr_workers WHERE id=$1', [id]))[0];
      if (!worker) return NextResponse.json({ error: '找不到此工作者。' }, { status: 404 });
      // 同一份通知也以管理者的私訊出現在工作者的聊天室（失敗不影響面試通知）。
      const notice = { interviewAt: interviewAt.value, method, location: clean(body.location, 200), note: clean(body.note, 500) };
      let chatRooms = new Map();
      try {
        await ensureChatSchema();
        const workerMembers = await query('SELECT id, line_user_id, role FROM hr_members WHERE worker_id=$1 AND active=TRUE', [id]);
        chatRooms = await postInterviewChatNotices(query, {
          sender: { key: getReaderKey(principal, session), memberId: principal.id || null, name: principal.name || session.user?.name || '管理者', role: principal.role },
          members: workerMembers, payload: buildInterviewPayload(notice),
        });
      } catch (error) { console.error('hr_interview_chat_failed', error?.code || error?.name || 'Error'); }
      const sent = await notifyWorkerInterview({ workerId: id, ...notice, chatRooms });
      if (!sent) {
        const reason = await diagnoseWorkerNoticeFailure(id).catch(() => 'send_failed');
        return NextResponse.json({ error: INTERVIEW_NOTICE_FAIL[reason] || INTERVIEW_NOTICE_FAIL.send_failed, code: reason }, { status: 409 });
      }
      return NextResponse.json({ workerId: id, sent });
    }
    if (body.type === 'job-order-candidate-interview') {
      return updateCandidateInterview({ principal, body, actor });
    }
    // 批次排面試（第四輪第 15 項）：逐筆走單筆路徑（含撞期 409），逐筆回報成功／撞期／失敗。
    if (body.type === 'job-order-candidate-interview-batch') {
      if(!isOrderActor(principal))return NextResponse.json({error:ORDER_ASSIST_FORBIDDEN},{status:403});
      const checked=validateBatchInterviews(body.items);
      if(checked.error)return NextResponse.json({error:checked.error},{status:400});
      const results=[];
      for(const item of checked.items){
        try{
          const response=await updateCandidateInterview({principal,actor,body:{candidateId:item.candidateId,status:'scheduled',interviewAt:item.interviewAt}});
          results.push(await batchResultRow(item.candidateId,response));
        }catch(error){
          console.error('hr_batch_interview_item_failed',item.candidateId,error?.code||error?.name||'Error');
          results.push({id:item.candidateId,ok:false,status:500,error:'處理失敗，請稍後再試。'});
        }
      }
      return NextResponse.json(summarizeBatchResults(results));
    }
    if (principal.role === 'worker' && body.type === 'worker-acknowledge') {
      const caseId = Number(body.caseId), ackKey = String(body.key || '');
      if (!validId(caseId) || !validId(principal.worker_id) || !ACK_KEYS.has(ackKey)) return NextResponse.json({ error: '確認項目不正確。' }, { status: 400 });
      const ownCase = await query('SELECT id FROM hr_cases WHERE id=$1 AND worker_id=$2', [caseId, principal.worker_id]);
      if (!ownCase.length) return NextResponse.json({ error: '找不到你的案件。' }, { status: 404 });
      const confirmed = body.confirmed !== false;
      // 確認寫入＋activity 同一交易（盲點 15）：中途失敗不留半套、重試不重複記。
      await withTransaction(pool, async client => {
        if (confirmed) await client.query(`INSERT INTO hr_case_acknowledgments(case_id,ack_key,confirmed_by) VALUES($1,$2,$3)
          ON CONFLICT(case_id,ack_key) DO UPDATE SET confirmed_by=EXCLUDED.confirmed_by,confirmed_at=NOW()`, [caseId, ackKey, actor]);
        else await client.query('DELETE FROM hr_case_acknowledgments WHERE case_id=$1 AND ack_key=$2', [caseId, ackKey]);
        await recordActivity(caseId, actor, confirmed ? '工作者確認事項' : '工作者取消確認', ACK_TEXT.get(ackKey) || ackKey, client);
      });
      return NextResponse.json({ caseId, key: ackKey, confirmed });
    }
    if (principal.role === 'worker' && body.type === 'worker') {
      if (!validId(principal.worker_id) || id !== Number(principal.worker_id)) return NextResponse.json({ error: '只能編輯自己的工作者資料。' }, { status: 403 });
      const name = normalizePersonName(clean(body.name,160));
      if (!name) return NextResponse.json({ error: '請填寫工作者姓名。' }, { status: 400 });
      const resumeProfile=workerProfileWithReference(body.resumeProfile,clean(body.jobPreference,120),principal.worker_id);
      const edited = await editLinkedRecord('worker', id, { name, email: clean(body.email,254) }, async (client, fields) => {
        const row = (await client.query(`UPDATE hr_workers SET name=$2,nationality=$3,phone=$4,email=$5,job_preference=$6,resume_profile=resume_profile || $7::jsonb,updated_at=NOW()
          WHERE id=$1 RETURNING *`, [id,name,clean(body.nationality,80),clean(body.phone,50),fields.email,clean(body.jobPreference,120),JSON.stringify(resumeProfile)])).rows[0];
        if (row) await persistWorkerPhoto(client, id, resumeProfile);
        return row;
      });
      await resyncRequirements(id);
      return NextResponse.json(edited);
    }
    if (body.type === 'employer' && principal.role === 'employer') {
      if (!validId(id) || id !== Number(principal.employer_id)) return NextResponse.json({ error: '只能編輯自己的雇主資料。' }, { status: 403 });
      const name = clean(body.name,160);
      if (!name || !EMPLOYER_TYPES.has(body.employerType)) return NextResponse.json({ error: '請填寫雇主名稱並選擇有效類型。' }, { status: 400 });
      const employerExtra = employerProfileFromBody(body);
      if (employerExtra.error) return NextResponse.json({ error: employerExtra.error }, { status: 400 });
      const edited = await editLinkedRecord('employer', id, { name, email: clean(body.email,254) }, async (client, fields) =>
        (await client.query(`UPDATE hr_employers SET name=$2,contact_name=$3,phone=$4,email=$5,address=$6,notes=$7,employer_type=$8,employer_profile=COALESCE($9::jsonb,employer_profile),updated_at=NOW()
          WHERE id=$1 RETURNING *`,[id,name,clean(body.contactName,120),clean(body.phone,50),fields.email,clean(body.address,300),clean(body.notes,2000),body.employerType,employerExtra.profile])).rows[0]);
      return NextResponse.json(edited);
    }
    if (principal.role === 'employer') return NextResponse.json({ error: '雇主帳號無權執行此項更新。' }, { status: 403 });
    if (body.type === 'worker' && principal.role === 'agency' && principal.agency_type === 'philippines') {
      if (!validId(id)) return NextResponse.json({ error: '工作者編號不正確。' }, { status: 400 });
      if (body.active === undefined && !clean(body.name,160)) return NextResponse.json({ error: '請填寫工作者姓名。' }, { status: 400 });
      const fields = body.active !== undefined ? { active: Boolean(body.active) } : { name: normalizePersonName(clean(body.name,160)), email: clean(body.email,254) };
      const agencyProfile = body.resumeProfile===undefined ? null : workerProfileWithReference(body.resumeProfile,clean(body.jobPreference,120),id);
      const edited = await editLinkedRecord('worker', id, fields, async (client, normalized) => {
        const saved = body.active !== undefined
          ? await client.query("UPDATE hr_workers SET status=$3,updated_at=NOW() WHERE id=$1 AND agency_id=$2 RETURNING *", [id,principal.agency_id,body.active ? 'active' : 'inactive'])
          : await client.query(`UPDATE hr_workers SET name=$3,nationality=$4,phone=$5,email=$6,job_preference=$7,notes=$8,resume_profile=resume_profile || COALESCE($9::jsonb,'{}'::jsonb),updated_at=NOW()
              WHERE id=$1 AND agency_id=$2 RETURNING *`, [id,principal.agency_id,normalized.name,clean(body.nationality,80),clean(body.phone,50),normalized.email,clean(body.jobPreference,120),clean(body.notes,2000),agencyProfile===null?null:JSON.stringify(agencyProfile)]);
        if (saved.rows[0] && body.active === undefined && agencyProfile) await persistWorkerPhoto(client, id, agencyProfile);
        return saved.rows[0];
      }, principal.agency_id);
      await resyncRequirements(id);
      return NextResponse.json(edited);
    }
    if (body.type === 'worker-resume' && principal.role === 'agency' && principal.agency_type === 'philippines') {
      if (!validId(id)) return NextResponse.json({ error: '工作者編號不正確。' }, { status: 400 });
      if (body.resumeProfile !== undefined && (!body.resumeProfile || typeof body.resumeProfile !== 'object' || Array.isArray(body.resumeProfile))) {
        return NextResponse.json({ error: '履歷資料格式不正確。' }, { status: 400 });
      }
      const resumeProfile = cleanWorkerResumeProfile(body.clear === true ? {} : body.resumeProfile);
      const result = await query('UPDATE hr_workers SET resume_profile=$3::jsonb,updated_at=NOW() WHERE id=$1 AND agency_id=$2 RETURNING id', [id,principal.agency_id,JSON.stringify(resumeProfile)]);
      if (!result.length) return NextResponse.json({ error: '找不到所屬仲介的工作者資料。' }, { status: 404 });
      await persistWorkerPhoto(pool, id, resumeProfile, { replace: true });
      await resyncRequirements(id);
      return NextResponse.json({ ok: true });
    }
    if (body.type === 'employer' && principal.role === 'agency' && principal.agency_type === 'taiwan') {
      if (!validId(id)) return NextResponse.json({ error: '雇主編號不正確。' }, { status: 400 });
      if (body.name === undefined || body.active !== undefined) return NextResponse.json({ error: '仲介只能編輯所屬雇主資料，無權新增或變更雇主啟用狀態。' }, { status: 403 });
      if (!clean(body.name,160) || !EMPLOYER_TYPES.has(body.employerType)) return NextResponse.json({ error: '請填寫名稱並選擇有效的雇主類型。' }, { status: 400 });
      const employerExtra = employerProfileFromBody(body);
      if (employerExtra.error) return NextResponse.json({ error: employerExtra.error }, { status: 400 });
      const edited = await editLinkedRecord('employer', id, { name: clean(body.name,160), email: clean(body.email,254) }, async (client, fields) =>
        (await client.query(`UPDATE hr_employers SET name=$3,contact_name=$4,phone=$5,email=$6,address=$7,notes=$8,employer_type=$9,employer_profile=COALESCE($10::jsonb,employer_profile),updated_at=NOW()
          WHERE id=$1 AND agency_id=$2 RETURNING *`, [id,principal.agency_id,fields.name,clean(body.contactName,120),clean(body.phone,50),fields.email,clean(body.address,300),clean(body.notes,2000),body.employerType,employerExtra.profile])).rows[0], principal.agency_id);
      return NextResponse.json(edited);
    }
    if (body.type === 'member-admin-scope') {
      if (principal.role !== 'admin') return NextResponse.json({ error: '只有系統管理者可以調整管理者權限。' }, { status: 403 });
      const memberId = Number(body.id);
      const scope = clean(body.adminScope,20);
      const agencyId = Number(body.agencyId);
      if (!validId(memberId) || !['none','agency','system'].includes(scope)) return NextResponse.json({ error: '管理者權限設定不正確。' }, { status: 400 });
      if (scope === 'system' && !isRootAdmin) return NextResponse.json({ error: '只有 ENV 綁定的 LINE 最高管理者可以指派系統管理者身分。' }, { status: 403 });
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const target = await client.query('SELECT id,role,worker_id,employer_id,agency_id,admin_scope FROM hr_members WHERE id=$1 FOR UPDATE',[memberId]);
        if (!target.rowCount) {
          await client.query('ROLLBACK');
          return NextResponse.json({ error: '找不到會員帳號。' }, { status: 404 });
        }
        const member = target.rows[0];
        const isSystemTarget = member.admin_scope === 'system' || member.role === 'system_admin';
        if (isSystemTarget && !isRootAdmin) {
          await client.query('ROLLBACK');
          return NextResponse.json({ error: '只有 ENV 綁定的 LINE 最高管理者可以管理其他系統管理者。' }, { status: 403 });
        }
        if (['worker','employer'].includes(member.role) && scope !== 'none') {
          await client.query('ROLLBACK');
          return NextResponse.json({ error: '工作者與雇主會員只能使用一般會員權限。' }, { status: 400 });
        }
        if (scope === 'agency' && member.role !== 'agency') {
          await client.query('ROLLBACK');
          return NextResponse.json({ error: '仲介管理者權限只適用於仲介會員。' }, { status: 400 });
        }
        if (scope === 'system' && ['worker','employer'].includes(member.role)) {
          await client.query('ROLLBACK');
          return NextResponse.json({ error: '請透過變更會員類型將工作者或雇主轉為系統管理者。' }, { status: 400 });
        }
        let agency = null;
        if (['worker','employer','agency'].includes(member.role)) {
          if (!validId(agencyId)) {
            await client.query('ROLLBACK');
            return NextResponse.json({ error: '請選擇所屬仲介。' }, { status: 400 });
          }
          const expectedType = member.role === 'worker' ? 'philippines' : member.role === 'employer' ? 'taiwan' : null;
          const agencyResult = await client.query(
            `SELECT id,agency_type FROM hr_agencies WHERE id=$1 AND active=TRUE${expectedType ? ' AND agency_type=$2' : ''}`,
            expectedType ? [agencyId,expectedType] : [agencyId],
          );
          if (!agencyResult.rowCount) {
            await client.query('ROLLBACK');
            return NextResponse.json({ error: expectedType === 'philippines' ? '請選擇啟用中的菲律賓仲介。' : expectedType === 'taiwan' ? '請選擇啟用中的台灣仲介。' : '請選擇啟用中的仲介機構。' }, { status: 400 });
          }
          agency = agencyResult.rows[0];
        }
        if (member.role === 'worker') {
          const changed = await client.query('UPDATE hr_workers SET agency_id=$2,updated_at=NOW() WHERE id=$1 RETURNING id',[member.worker_id,agency.id]);
          if (!changed.rowCount) {
            await client.query('ROLLBACK');
            return NextResponse.json({ error: '找不到會員綁定的工作者資料。' }, { status: 409 });
          }
        } else if (member.role === 'employer') {
          const changed = await client.query('UPDATE hr_employers SET agency_id=$2,updated_at=NOW() WHERE id=$1 RETURNING id',[member.employer_id,agency.id]);
          if (!changed.rowCount) {
            await client.query('ROLLBACK');
            return NextResponse.json({ error: '找不到會員綁定的雇主資料。' }, { status: 409 });
          }
        }
        const saved = await client.query(`UPDATE hr_members SET admin_scope=$2,
          role=CASE WHEN $2='system' THEN 'system_admin' WHEN $2='none' AND role='system_admin' THEN NULL ELSE role END,
          agency_id=CASE WHEN $2='system' THEN NULL WHEN role='agency' THEN $3 ELSE agency_id END,
          requested_role=CASE WHEN $2='system' THEN NULL ELSE requested_role END,
          requested_agency_id=CASE WHEN $2='system' THEN NULL ELSE requested_agency_id END,
          updated_at=NOW() WHERE id=$1
          RETURNING id,email,display_name,role,admin_scope,agency_id,active`,[memberId,scope,agency?.id||null]);
        await client.query('COMMIT');
        return NextResponse.json(saved.rows[0]);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
    if (body.type === 'member-profile' && principal.is_agency_admin) {
      const memberId=Number(body.id);
      if (!validId(memberId)) return NextResponse.json({ error: '會員編號不正確。' }, { status: 400 });
      const inAgency=await query(`SELECT m.id FROM hr_members m LEFT JOIN hr_workers w ON w.id=m.worker_id LEFT JOIN hr_employers e ON e.id=m.employer_id
        WHERE m.id=$1 AND (m.agency_id=$2 OR w.agency_id=$2 OR e.agency_id=$2)`,[memberId,principal.agency_id]);
      if (!inAgency.length) return NextResponse.json({error:'仲介管理者只能編輯所屬機構的會員。'},{status:403});
    }
    if (body.type === 'member' && principal.is_agency_admin) {
      const memberId=Number(body.id);
      if (!validId(memberId)) return NextResponse.json({ error: '會員編號不正確。' }, { status: 400 });
      const inAgency=await query(`SELECT m.id FROM hr_members m LEFT JOIN hr_workers w ON w.id=m.worker_id LEFT JOIN hr_employers e ON e.id=m.employer_id
        WHERE m.id=$1 AND (m.agency_id=$2 OR w.agency_id=$2 OR e.agency_id=$2)`,[memberId,principal.agency_id]);
      if (!inAgency.length || body.role !== undefined) return NextResponse.json({error:'仲介管理者只能管理所屬機構會員的啟用狀態。'},{status:403});
      const beforeMember=(await query('SELECT role,active,line_user_id,email,requested_role FROM hr_members WHERE id=$1',[memberId]))[0];
      const result=await query(`UPDATE hr_members m SET active=$3,deleted_at=CASE WHEN $3 THEN NULL ELSE m.deleted_at END,updated_at=NOW()
        WHERE m.id=$1 AND (m.agency_id=$2 OR EXISTS(SELECT 1 FROM hr_workers w WHERE w.id=m.worker_id AND w.agency_id=$2)
          OR EXISTS(SELECT 1 FROM hr_employers e WHERE e.id=m.employer_id AND e.agency_id=$2))
        RETURNING m.id,m.email,m.display_name,m.role,m.active`,[memberId,principal.agency_id,body.active!==false]);
      if (result[0] && beforeMember) notifyAccountStatusChange({ lineUserId: beforeMember.line_user_id, email: beforeMember.email, role: beforeMember.role, requestedRole: beforeMember.requested_role, wasActive: beforeMember.active, nowActive: result[0].active })
        .catch(error => console.error('hr_member_status_notice_failed', String(error?.message || error).slice(0, 120)));
      return NextResponse.json(result[0]);
    }
    if (principal.role !== 'admin' && !principal.is_agency_admin && !['requirement-applicability','application-step','application-steps','review','workflow','case','certification'].includes(body.type)) return NextResponse.json({ error: 'HR admin access required' }, { status: 403 });
    if (principal.is_agency_admin && !['member-profile','member','requirement-applicability','application-step','application-steps','review','workflow','case','certification'].includes(body.type)) return NextResponse.json({ error: '仲介管理者無權執行此操作。' }, { status: 403 });
    if (body.type === 'requirement-applicability') {
      if (principal.role === 'agency' && principal.agency_type !== 'philippines') return NextResponse.json({error:'此申請流程僅開放菲律賓仲介會員。'},{status:403});
      const requirementId=Number(body.requirementId);
      if (!validId(requirementId)) return NextResponse.json({error:'文件項目編號不正確。'},{status:400});
      // 文件適用性＋activity＋階段重算同一交易（盲點 15）。
      const changed=await withTransaction(pool, async client => {
        const rows=(await client.query(`UPDATE hr_worker_documents r SET applicable=$3,applicability_source='manual',
            entry_gate=CASE WHEN r.name=ANY($6::text[]) THEN (r.required AND $3 AND r.name=ANY($5::text[])) ELSE r.entry_gate END,updated_at=NOW()
          FROM hr_workers w
          WHERE r.id=$1 AND w.id=r.worker_id AND r.status<>'submitted' AND (r.applicability<>'' OR $2::text='admin') AND ($2::text='admin' OR w.agency_id=$4)
          RETURNING r.id,r.worker_id,r.required,r.entry_gate,r.applicable`,[requirementId,principal.role,body.applicable===true,principal.agency_id||null,ENTRY_GATE_DOCUMENTS,WORKER_DOCUMENT_NAMES])).rows;
        if (!rows.length) return rows;
        await recordWorkerActivity(client,rows[0].worker_id,actor,body.applicable?'確認文件適用':'標示文件不適用',String(requirementId));
        await refreshWorkerCases(rows[0].worker_id, client);
        return rows;
      });
      if (!changed.length) return NextResponse.json({error:'找不到可管理的文件項目。'},{status:404});
      return NextResponse.json(changed[0]);
    }
    if (body.type === 'certification') {
      // 案件必備證照（例如看護案件的 Caregiving NC2）唯讀投影（第二輪第 14 項）：
      // 案件頁不再直接寫案件列 status；這裡是「寫個人取證紀錄」的入口——先寫
      // hr_tc_certification_records，再投影回未結案案件列，消除雙寫。權限與舊下拉
      // 完全相同（管理員，或菲律賓仲介看自己工作者、台灣仲介看自己負責案件），不放寬。
      // target_date／note 是案件層規劃欄位，不是取證狀態，仍寫案件列。
      const certificationId=Number(body.id), status=clean(body.status,30);
      if (!validId(certificationId)||!CERTIFICATION_STATUSES.includes(status)||!validDate(body.targetDate)||!validDate(body.issuedDate)) return NextResponse.json({error:'取證進度或日期不正確。'},{status:400});
      if (status==='obtained'&&body.issuedDate&&String(body.issuedDate).slice(0,10)>taipeiToday()) return NextResponse.json({error:'實際發證日期不可是未來日期。'},{status:400});
      const owner=await query(`SELECT k.id,k.case_id,k.name,k.status,k.target_date,k.note,c.worker_id
        FROM hr_case_certifications k
        JOIN hr_cases c ON c.id=k.case_id JOIN hr_workers w ON w.id=c.worker_id JOIN hr_employers e ON e.id=c.employer_id
        WHERE k.id=$1 AND ($2::text='admin' OR ($2::text='agency' AND (($4::text='philippines' AND w.agency_id=$3) OR ($4::text='taiwan' AND ${caseTaiwanAgencySql()}=$3))))`,
        [certificationId,principal.role,principal.agency_id||null,principal.agency_type||null]);
      if (!owner.length) return NextResponse.json({error:'找不到可管理的證照項目。'},{status:404});
      await ensureTrainingCenterSchema();
      // 個人紀錄寫入＋投影＋案件規劃欄位＋activity＋階段重算同一交易（盲點 15）：
      // 中途失敗整批 rollback，不留「紀錄改了但投影沒跟上」的半套狀態。
      // 已取得未帶實際發證日：填今天（syncManual 內 actualIssuedDateFor），
      // 已有實際日期且未帶新日期時保留原日期，不被今天覆寫。
      const { record, saved }=await withTransaction(pool, async client => {
        const record=await syncManualCertificationRecord(client, owner[0].worker_id, {
          certificationName: owner[0].name, status: recordStatusFromCaseStatus(status), source: 'case_certification',
          certificateNo: body.certificateNo === undefined ? undefined : clean(body.certificateNo,80),
          issuedDate: status==='obtained' ? (body.issuedDate||null) : null });
        await projectCertificationRecordsToCases(client, owner[0].worker_id);
        const saved=(await client.query(`UPDATE hr_case_certifications SET target_date=$2,note=$3,updated_by=$4,updated_at=NOW()
          WHERE id=$1 RETURNING *`,
          [certificationId,body.targetDate===undefined?(owner[0].target_date||null):(body.targetDate||null),
            body.note===undefined?(owner[0].note||''):clean(body.note,1000),actor])).rows;
        await recordActivity(owner[0].case_id,actor,'更新取證進度',`${owner[0].name}：${status}`,client);
        await refreshWorkerCases(owner[0].worker_id, client);
        return { record, saved };
      });
      return NextResponse.json({ ...saved[0], status_source:'personal_records', has_personal_record:true,
        certification_record_status:record?.status||'', certification_record_source:record?.source||'case_certification',
        certification_certificate_no:record?.certificate_no||'',
        certification_issued_date:record?.issued_date?String(record.issued_date).slice(0,10):'' });
    }
    if (body.type === 'application-step' || body.type === 'application-steps') {
      // 單步與多步一次儲存（第三輪第 9 項）共用同一套驗證與權限：
      // application-steps 帶 steps 陣列（同案件多步套同一日期），逐項檢查
      // canManageStep／TDOS 擋簽證，全部通過才逐項儲存，任一項不合格整批不存。
      const caseId=Number(body.caseId);
      const entries=body.type==='application-steps'
        ? (Array.isArray(body.steps)?body.steps:[])
        : [{stepKey:body.stepKey,startedOn:body.startedOn,completedOn:body.completedOn,note:body.note,detail:body.detail}];
      if (!validId(caseId)||!entries.length||entries.length>40) return NextResponse.json({error:'申請程序日期或項目不正確。'},{status:400});
      const prepared=[];
      const seenKeys=new Set();
      for (const entry of entries) {
        const stepKey=clean(entry?.stepKey,60), step=APPLICATION_STEPS.find(([key])=>key===stepKey);
        if (!step||seenKeys.has(stepKey)||!validDate(entry.startedOn)||!validDate(entry.completedOn)) return NextResponse.json({error:'申請程序日期或項目不正確。'},{status:400});
        seenKeys.add(stepKey);
        // OEC、簽證由菲律賓仲介辦理；實際入境、入國通報、加保、居留證由台灣仲介辦理。
        if (!canManageStep(principal.role, principal.agency_type, stepKey)) return NextResponse.json({error:`「${step[1]}」由${OWNER_LABELS[STEP_OWNERS[stepKey]]||'指定單位'}辦理。`},{status:403});
        // 辦簽證之前要先有 TDOS 文件（核准後才能填簽證日期）。
        const visaWorker=stepKey==='visa'?(await query('SELECT worker_id FROM hr_cases WHERE id=$1',[caseId]))[0]?.worker_id:null;
        const tdosMessage=visaWorker?await visaStepBlockedByTdos(pool,visaWorker,stepKey,entry.startedOn,entry.completedOn):null;
        if (tdosMessage) return NextResponse.json({error:tdosMessage,code:'tdos_required'},{status:409});
        // detail（簽證類型、OWWA 雇主、機票資訊）沒傳就保留原值；有傳才依該項目的規則檢查後儲存。
        const hasDetail=entry.detail!==undefined, detail=cleanStepDetail(stepKey,entry.detail);
        if (hasDetail&&!detail.ok) return NextResponse.json({error:'欄位內容不正確。'},{status:400});
        prepared.push({stepKey,step,startedOn:entry.startedOn||null,completedOn:entry.completedOn||null,note:clean(entry.note,1000),detail,hasDetail});
      }
      // 權限與案件存在檢查（口徑與舊雙寫相同）：管理員或所屬仲介（菲律賓看工作者所屬、台灣看案件所屬）。
      const caseRow=(await query(`SELECT c.id,c.worker_id,c.status FROM hr_cases c
        JOIN hr_workers w ON w.id=c.worker_id JOIN hr_employers e ON e.id=c.employer_id
        WHERE c.id=$1 AND ($2::text='admin' OR ($2::text='agency' AND (($4::text='philippines' AND w.agency_id=$3) OR ($4::text='taiwan' AND ${caseTaiwanAgencySql()}=$3))))`,
        [caseId,principal.role,principal.agency_id||null,principal.agency_type||null]))[0];
      if (!caseRow) return NextResponse.json({error:'找不到可管理的所屬工作者案件。'},{status:404});
      // 入境登錄通知（第 7 項）與在台待辦（第 10 項）：先記舊值，日期有變才通知。
      // 舊值讀單一事實來源：進行中案件看工作者層（沒列才看案件舊值），已結案看歷史列。
      const entryBefore={};
      for (const key of ['expected_entry','actual_entry']) {
        entryBefore[key]=(await query(`SELECT CASE WHEN c.status<>'closed' AND w.worker_id IS NOT NULL THEN w.completed_on ELSE s.completed_on END AS completed_on
          FROM hr_cases c LEFT JOIN hr_application_steps s ON s.case_id=c.id AND s.step_key=$2
          LEFT JOIN hr_worker_progress_steps w ON w.worker_id=c.worker_id AND w.step_key=$2
          WHERE c.id=$1`,[caseId,key]))[0]?.completed_on||null;
      }
      // 全部步驟＋逐筆 activity＋核准函日期同步＋階段重算同一交易（盲點 15）：
      // 任一步失敗整批 rollback，不留半套步驟、重試不重複寫 activity。
      // 到台待辦與通知是 commit 後的副作用，留在交易外（下方）。
      let savedRows;
      try {
        savedRows=await withTransaction(pool, async (client, run) => {
          const rows=[];
          for (const item of prepared) {
            // 單一事實來源（第 16 項）：進行中案件寫工作者層、trigger 投影回案件層；
            // 已結案案件只更正歷史列，不回寫工作者層。detail 沒傳就保留原值。
            const saved=await writeCaseStep(run,caseRow,{
              stepKey:item.stepKey,startedOn:item.startedOn,completedOn:item.completedOn,
              note:item.note,detail:item.detail.value,detailMode:item.hasDetail?'set':'preserve',
              actor,source:'manual'});
            if (!saved) throw Object.assign(new Error('case_not_found'), { code: 'case_not_found' });
            await recordActivity(caseId,actor,'更新申請程序',`${item.step[1]} · ${item.completedOn||item.startedOn||'更新備註'}`,client);
            rows.push(saved);
          }
          // 核准函日期單一來源：步驟發函日同步回需求單發文日與雇主文件核准日期。
          const contractIssue=prepared.find(item=>item.stepKey==='contract_issue'&&item.completedOn);
          if(contractIssue&&caseRow.worker_id){
            await syncApprovalDateFromWorker(run,{workerId:caseRow.worker_id,date:contractIssue.completedOn,actor});
          }
          if (caseRow.worker_id) await refreshWorkerCases(caseRow.worker_id, client);
          else await refreshCaseStage(caseId, client);
          return rows;
        });
      } catch (error) {
        if (error?.code === 'case_not_found') return NextResponse.json({error:'找不到可管理的所屬工作者案件。'},{status:404});
        throw error;
      }
      for (const item of prepared) {
        if (!['expected_entry','actual_entry'].includes(item.stepKey) || !item.completedOn) continue;
        const beforeDate=entryBefore[item.stepKey]?String(entryBefore[item.stepKey]).slice(0,10):null;
        if (item.stepKey==='actual_entry') await ensurePostArrivalTasks(pool,caseId,item.completedOn).catch(error=>console.error('hr_post_arrival_tasks_failed',error?.code||'Error'));
        if (beforeDate===item.completedOn) continue;
        const info=(await query(`SELECT c.worker_id,c.employer_id,w.name AS worker_name,w.agency_id AS ph_agency_id,e.name AS employer_name,${caseTaiwanAgencySql()} AS tw_agency_id
          FROM hr_cases c JOIN hr_workers w ON w.id=c.worker_id JOIN hr_employers e ON e.id=c.employer_id WHERE c.id=$1`,[caseId]))[0];
        if (info) queueEventNotice(item.stepKey,{workerId:info.worker_id,employerId:info.employer_id,twAgencyId:info.tw_agency_id,phAgencyId:info.ph_agency_id,
          excludeMemberId:principal.id||null,ref:`case:${caseId}:${item.stepKey}:${item.completedOn}`,
          detail:{who:info.worker_name,employer:info.employer_name,when:item.completedOn}});
      }
      return NextResponse.json(body.type==='application-steps'?{ok:true,updated:savedRows.length,steps:savedRows}:savedRows[0]);
    }
    if (body.type === 'agency') {
      if (!validId(body.id)) return NextResponse.json({ error: '資料編號不正確。' }, { status: 400 });
      if (body.name !== undefined) {
        const name = clean(body.name,160), agencyType = clean(body.agencyType,30);
        if (!name || !['taiwan','philippines'].includes(agencyType)) return NextResponse.json({ error: '請填寫仲介名稱並選擇有效類型。' }, { status: 400 });
        const country = clean(body.country,80) || (agencyType === 'taiwan' ? '台灣' : '菲律賓');
        const edited = await query('UPDATE hr_agencies SET name=$2,agency_type=$3,country=$4,updated_at=NOW() WHERE id=$1 RETURNING *', [id,name,agencyType,country]);
        if (!edited.length) return NextResponse.json({ error: '找不到仲介資料。' }, { status: 404 });
        return NextResponse.json(edited[0]);
      }
      const result = await query('UPDATE hr_agencies SET active=$2,updated_at=NOW() WHERE id=$1 RETURNING *', [id,body.active !== false]);
      if (!result.length) return NextResponse.json({ error: '找不到仲介資料。' }, { status: 404 });
      return NextResponse.json(result[0]);
    }
    if (body.type === 'member-profile') {
      if (!validId(body.id)) return NextResponse.json({ error: '會員編號不正確。' }, { status: 400 });
      const currentMember = await query('SELECT role,admin_scope FROM hr_members WHERE id=$1',[id]);
      if (!currentMember.length) return NextResponse.json({ error: '找不到會員帳號。' }, { status: 404 });
      if ((currentMember[0].role === 'system_admin' || currentMember[0].admin_scope === 'system') && !isRootAdmin) {
        return NextResponse.json({ error: '只有 ENV 綁定的 LINE 最高管理者可以編輯其他系統管理者帳號。' }, { status: 403 });
      }
      const displayName = clean(body.displayName,160);
      const email = clean(body.email,254).toLowerCase() || null;
      const lineUserId = clean(body.lineUserId,100) || null;
      const password = typeof body.password === 'string' ? body.password : '';
      if (!displayName || (email && !/^\S+@\S+\.\S+$/.test(email))) return NextResponse.json({ error: '請填寫會員名稱與有效 Email。' }, { status: 400 });
      if (lineUserId && lineUserId.includes('@')) return NextResponse.json({ error: 'LINE User ID 不能填寫 Email；如未使用 LINE 登入，請清除此欄位。' }, { status: 400 });
      if (!email && !lineUserId) return NextResponse.json({ error: 'Email 或 LINE User ID 至少要保留一項。' }, { status: 400 });
      if (password && password.length < 10) return NextResponse.json({ error: '新密碼至少需要 10 個字元。' }, { status: 400 });
      if (email && (await query('SELECT id FROM hr_members WHERE lower(email)=lower($1) AND id<>$2 LIMIT 1', [email,id])).length) {
        return NextResponse.json({ error: '這個 Email 已屬於另一個會員，請改用不同的 Email。' }, { status: 409 });
      }
      if (lineUserId && (await query('SELECT id FROM hr_members WHERE line_user_id=$1 AND id<>$2 LIMIT 1', [lineUserId,id])).length) {
        return NextResponse.json({ error: '這個 LINE User ID 已屬於另一個會員，請確認是否為重複帳號。' }, { status: 409 });
      }
      const passwordHash = password ? await hashPassword(password) : null;
      const edited = await updateLinkedMemberProfile(pool, {
        id, fields: { displayName, email, lineUserId }, reservedEmails: getAdminEmails(),
        authorize(member) {
          if ((member.role === 'system_admin' || member.admin_scope === 'system') && !isRootAdmin) {
            throw new LinkedRecordError('只有 ENV 綁定的 LINE 最高管理者可以編輯其他系統管理者帳號。', 403);
          }
        },
        update: async (client, fields) => (await client.query(`UPDATE hr_members SET display_name=$2,email=$3,line_user_id=$4,
          password_hash=COALESCE($5,password_hash),updated_at=NOW() WHERE id=$1
          RETURNING id,email,line_user_id,display_name,role,requested_role,worker_id,employer_id,agency_id,active`,
          [id,fields.displayName,fields.email || null,lineUserId,passwordHash])).rows[0],
      });
      return NextResponse.json(edited);
    }
    if (body.type === 'member-restore') {
      if (principal.role !== 'admin') return NextResponse.json({ error: '只有系統管理者可以還原已刪除的會員帳號。' }, { status: 403 });
      if (!validId(body.id)) return NextResponse.json({ error: '會員編號不正確。' }, { status: 400 });
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const found = await client.query('SELECT id,role,admin_scope FROM hr_members WHERE id=$1 FOR UPDATE', [id]);
        if (!found.rowCount) {
          await client.query('ROLLBACK');
          return NextResponse.json({ error: '找不到會員帳號。' }, { status: 404 });
        }
        if ((found.rows[0].admin_scope === 'system' || found.rows[0].role === 'system_admin') && !isRootAdmin) {
          await client.query('ROLLBACK');
          return NextResponse.json({ error: '只有 ENV 綁定的 LINE 最高管理者可以還原系統管理者帳號。' }, { status: 403 });
        }
        const restored = await restoreTrashedMember(client, id);
        if (!restored) {
          await client.query('ROLLBACK');
          return NextResponse.json({ error: '此會員帳號不在「已刪除帳號」。' }, { status: 409 });
        }
        await client.query('COMMIT');
        return NextResponse.json(restored);
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { client.release(); }
    }
    if (body.type === 'member') {
      if (!validId(body.id)) return NextResponse.json({ error: '會員編號不正確。' }, { status: 400 });
      if (body.role !== undefined) {
        const role = clean(body.role,20);
        let agencyId = Number(body.agencyId);
        const requiresAgency = !['training_center','system_admin'].includes(role);
        // 仲介申請「找不到我的公司」：核准時依申請資料建立仲介公司並綁定（不需要先到仲介頁面手動新增）。
        const createAgencyFromRequest = role === 'agency' && body.createAgencyFromRequest === true;
        // 變更為訓練中心時可選「加入既有訓練中心」；留空代表這位會員自己就是一個新的訓練中心。
        const hasCenterChoice = role === 'training_center' && body.trainingCenterId !== undefined && body.trainingCenterId !== null && body.trainingCenterId !== '';
        if (hasCenterChoice && !validId(Number(body.trainingCenterId))) return NextResponse.json({ error: '請選擇有效的所屬訓練中心。' }, { status: 400 });
        const trainingCenterId = hasCenterChoice ? Number(body.trainingCenterId) : null;
        if (trainingCenterId !== null) await ensureTrainingCenterSchema();
        if (!HR_MEMBER_ROLES.has(role) || (requiresAgency && !createAgencyFromRequest && !validId(agencyId))) return NextResponse.json({ error: '請指定有效的會員類型與所屬仲介。' }, { status: 400 });
        if (role === 'system_admin' && !isRootAdmin) return NextResponse.json({ error: '只有 ENV 綁定的 LINE 最高管理者可以指派系統管理者身分。' }, { status: 403 });
        const client = await pool.connect();
        try {
           await client.query('BEGIN');
          let approvedAgency = null, requestInfoBeforeApproval = null;
          if (createAgencyFromRequest) {
            const request = (await client.query('SELECT requested_info FROM hr_members WHERE id=$1 AND role IS NULL FOR UPDATE', [id])).rows[0];
            requestInfoBeforeApproval = request?.requested_info;
            const wanted = readRequestInfo(request?.requested_info)?.newAgency;
            if (!wanted?.name) {
              await client.query('ROLLBACK');
              return NextResponse.json({ error: '這位會員的申請沒有附新增仲介公司的資料。' }, { status: 400 });
            }
            const type = wanted.agencyType === 'philippines' ? 'philippines' : 'taiwan';
            const duplicate = await client.query('SELECT id FROM hr_agencies WHERE agency_type=$1 AND lower(name)=lower($2) LIMIT 1', [type, wanted.name]);
            if (duplicate.rowCount) {
              await client.query('ROLLBACK');
              return NextResponse.json({ error: '已經有同類型、同名稱的仲介機構，請改選該機構核准，或先修改名稱。' }, { status: 409 });
            }
            const createdAgency = await client.query('INSERT INTO hr_agencies(name,agency_type,country) VALUES($1,$2,$3) RETURNING id', [wanted.name, type, type === 'philippines' ? '菲律賓' : '台灣']);
            agencyId = createdAgency.rows[0].id;
          }
          if (requiresAgency) {
            const agency = await client.query('SELECT id,name,agency_type FROM hr_agencies WHERE id=$1 AND active=TRUE FOR SHARE', [agencyId]);
            if (!agency.rowCount) {
              await client.query('ROLLBACK');
              return NextResponse.json({ error: '找不到啟用中的所屬仲介。' }, { status: 400 });
            }
            approvedAgency = agency.rows[0];
            const expectedAgencyType = role === 'worker' ? 'philippines' : role === 'employer' ? 'taiwan' : null;
            if (expectedAgencyType && approvedAgency.agency_type !== expectedAgencyType) {
              await client.query('ROLLBACK');
              return NextResponse.json({ error: role === 'worker' ? '工作者必須指派給菲律賓仲介。' : '雇主必須指派給台灣仲介。' }, { status: 400 });
            }
          }
          const member = await client.query('SELECT id,role,worker_id,employer_id,last_worker_id,last_employer_id,agency_id,training_center_id,admin_scope,display_name,line_user_id,email,requested_info FROM hr_members WHERE id=$1 FOR UPDATE', [id]);
          if (!member.rowCount) {
            await client.query('ROLLBACK');
            return NextResponse.json({ error: '找不到會員帳號。' }, { status: 404 });
          }
          const current = member.rows[0];
          if ((current.admin_scope === 'system' || current.role === 'system_admin') && !isRootAdmin) {
            await client.query('ROLLBACK');
            return NextResponse.json({ error: '只有 ENV 綁定的 LINE 最高管理者可以變更其他系統管理者身分。' }, { status: 403 });
          }
          if (trainingCenterId !== null) {
            const center = await client.query("SELECT id FROM hr_members WHERE id=$1 AND id<>$2 AND role='training_center' AND training_center_id IS NULL AND active=TRUE FOR SHARE", [trainingCenterId, id]);
            if (!center.rowCount) {
              await client.query('ROLLBACK');
              return NextResponse.json({ error: '找不到啟用中的所屬訓練中心。' }, { status: 400 });
            }
          }
          // 這位會員本身是訓練中心：還有成員時不能離開或改加入其他中心；已有中心資料時也不能改成其他中心的成員（資料會變成沒有人管理）。
          if (current.role === 'training_center' && !current.training_center_id && (role !== 'training_center' || trainingCenterId !== null)) {
            const staff = await client.query('SELECT 1 FROM hr_members WHERE training_center_id=$1 LIMIT 1', [id]);
            if (staff.rowCount) {
              await client.query('ROLLBACK');
              return NextResponse.json({ error: '這個訓練中心還有其他成員，請先調整他們的所屬訓練中心後再變更會員類型。' }, { status: 409 });
            }
            if (trainingCenterId !== null) {
              const hasData = await client.query(`SELECT 1 FROM hr_tc_certifications WHERE center_id=$1 UNION ALL SELECT 1 FROM hr_tc_teachers WHERE center_id=$1
                UNION ALL SELECT 1 FROM hr_tc_courses WHERE center_id=$1 UNION ALL SELECT 1 FROM hr_tc_classes WHERE center_id=$1 LIMIT 1`, [id]);
              if (hasData.rowCount) {
                await client.query('ROLLBACK');
                return NextResponse.json({ error: '這個訓練中心已建立證照、老師、課程或班別，無法改為加入其他訓練中心。' }, { status: 409 });
              }
            }
          }
          if (current.role === 'worker' && current.worker_id && role !== 'worker') {
            const openCase = await client.query("SELECT 1 FROM hr_cases WHERE worker_id=$1 AND status<>'closed' LIMIT 1", [current.worker_id]);
            if (openCase.rowCount) {
              await client.query('ROLLBACK');
              return NextResponse.json({ error: '這位工作者還有進行中的案件，請先結案或改派後再變更會員類型。' }, { status: 409 });
            }
          }
          if (current.role === 'employer' && current.employer_id && role !== 'employer') {
            const openWork = await client.query(`SELECT 1 FROM hr_cases WHERE employer_id=$1 AND status<>'closed'
              UNION ALL SELECT 1 FROM hr_job_orders WHERE employer_id=$1 AND status='open' LIMIT 1`, [current.employer_id]);
            if (openWork.rowCount) {
              await client.query('ROLLBACK');
              return NextResponse.json({ error: '這位雇主還有進行中的案件或需求單，請先結案或取消後再變更會員類型。' }, { status: 409 });
            }
          }
          let workerId = null, employerId = null, memberAgencyId = null;
          // 審核綁定既有 worker（第 8 項）：管理員選同仲介未綁定候選，避免帳號與資料列分裂。
          const bindWorkerId = role === 'worker' && body.bindWorkerId ? Number(body.bindWorkerId) : null;
          if (bindWorkerId !== null && !validId(bindWorkerId)) {
            await client.query('ROLLBACK');
            return NextResponse.json({ error: '綁定工作者資料不正確。' }, { status: 400 });
          }
          // 工作者／雇主資料是「會員的身分」，不是每次變更類型就新增一筆：
          // 優先重用目前綁定的資料，其次是會員先前離開此類型時記住的資料，都沒有才新建。
          // 離開類型時資料列不刪除（保留文件與案件），但會停用，避免出現在可媒合的名單中。
          if (role === 'worker') {
            if (bindWorkerId) {
              const bound = await client.query(`UPDATE hr_workers SET agency_id=$2,status='active',updated_at=NOW()
                WHERE id=$1 AND agency_id=$2 AND NOT EXISTS(SELECT 1 FROM hr_members o WHERE o.worker_id=hr_workers.id AND o.id<>$3)
                RETURNING id`, [bindWorkerId, agencyId, id]);
              if (!bound.rowCount) {
                await client.query('ROLLBACK');
                return NextResponse.json({ error: '所選工作者不在此仲介或已被其他帳號綁定，請重新整理後再選。' }, { status: 409 });
              }
              workerId = bound.rows[0].id;
              // 申請表電話與既有資料比對只供提示；綁定後把申請電話補進空白的 worker 電話。
              const requestPhone = readRequestInfo(current.requested_info)?.phone || '';
              if (requestPhone) await client.query("UPDATE hr_workers SET phone=$2,updated_at=NOW() WHERE id=$1 AND COALESCE(phone,'')=''", [workerId, requestPhone]);
            }
            const reusableWorkerId = workerId ? null : (current.worker_id || current.last_worker_id || null);
            if (reusableWorkerId) {
              const updated = await client.query("UPDATE hr_workers SET agency_id=$2,status='active',updated_at=NOW() WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM hr_members o WHERE o.worker_id=hr_workers.id AND o.id<>$3) RETURNING id", [reusableWorkerId,agencyId,id]);
              workerId = updated.rows[0]?.id || null;
            }
            if (!workerId) {
              const created = await client.query('INSERT INTO hr_workers(name,nationality,agency_id) VALUES($1,$2,$3) RETURNING id', [normalizePersonName(clean(current.display_name,160))||'會員工作者','菲律賓',agencyId]);
              workerId = created.rows[0].id;
            }
            await insertWorkerDocuments(client, workerId, {});
          } else if (role === 'employer') {
            const reusableEmployerId = current.employer_id || current.last_employer_id || null;
            if (reusableEmployerId) {
              const updated = await client.query("UPDATE hr_employers SET agency_id=$2,status='active',updated_at=NOW() WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM hr_members o WHERE o.employer_id=hr_employers.id AND o.id<>$3) RETURNING id", [reusableEmployerId,agencyId,id]);
              employerId = updated.rows[0]?.id || null;
            }
            if (!employerId) {
              const created = await client.query('INSERT INTO hr_employers(name,contact_name,agency_id) VALUES($1,$1,$2) RETURNING id', [clean(current.display_name,160)||'會員雇主',agencyId]);
              employerId = created.rows[0].id;
            }
          } else if (role === 'agency') {
            memberAgencyId = agencyId;
          }
          if (current.agency_id && (role !== 'agency' || Number(current.agency_id)!==agencyId)) {
            await client.query('UPDATE hr_job_order_agencies SET broker_member_id=NULL WHERE broker_member_id=$1',[id]);
          }
          // 離開工作者／雇主類型：記住原本的資料列並停用，而不是留下一筆仍啟用、沒有會員的孤兒資料。
          const leavingWorkerId = current.worker_id && Number(current.worker_id) !== Number(workerId) ? current.worker_id : null;
          const leavingEmployerId = current.employer_id && Number(current.employer_id) !== Number(employerId) ? current.employer_id : null;
          if (leavingWorkerId) await client.query("UPDATE hr_workers SET status='inactive',updated_at=NOW() WHERE id=$1", [leavingWorkerId]);
          if (leavingEmployerId) await client.query("UPDATE hr_employers SET status='inactive',updated_at=NOW() WHERE id=$1", [leavingEmployerId]);
          const assigned = await client.query(`UPDATE hr_members SET role=$2,admin_scope=CASE WHEN $2='system_admin' THEN 'system' ELSE 'none' END,
            requested_role=NULL,requested_agency_id=NULL,worker_id=$3,employer_id=$4,agency_id=$5,
            last_worker_id=COALESCE($6::bigint,CASE WHEN $3::bigint IS NULL THEN last_worker_id END),
            last_employer_id=COALESCE($7::bigint,CASE WHEN $4::bigint IS NULL THEN last_employer_id END),
            training_center_id=CASE WHEN $2='training_center' THEN $8::bigint ELSE NULL END,
            active=TRUE,updated_at=NOW()
            WHERE id=$1 RETURNING id,email,display_name,role,admin_scope,worker_id,employer_id,agency_id,training_center_id,requested_role,active`, [id,role,workerId,employerId,memberAgencyId,leavingWorkerId,leavingEmployerId,trainingCenterId]);
          // 新建的仲介公司：第一位申請人是它的仲介管理者（才能自己補機構資料與證書）。
          if (createAgencyFromRequest) await client.query("UPDATE hr_members SET admin_scope='agency' WHERE id=$1", [id]);
          await client.query('COMMIT');
          if (createAgencyFromRequest) {
            // 申請時填的電話與許可證字號寫進機構資料（失敗不影響核准，管理者之後可在仲介機構資料補）。
            try {
              const wanted = readRequestInfo(requestInfoBeforeApproval);
              await ensureAgencyProfileSchema(pool);
              await saveAgencyProfile(pool, agencyId, { name: approvedAgency.name, country: wanted?.newAgency?.agencyType === 'philippines' ? '菲律賓' : '台灣', contact_person: clean(current.display_name,80), phone: wanted?.phone || '', email: '', address: '', license_number: wanted?.newAgency?.licenseNo || '', business_id: wanted?.newAgency?.businessId || '' }, 'approval');
            } catch (error) { console.error('hr_new_agency_profile_failed', String(error?.message || error).slice(0, 120)); }
          }
          if (!current.role) {
            notifyMemberApproved({
              memberId: current.id, lineUserId: current.line_user_id, email: current.email, role,
              agencyType: approvedAgency?.agency_type || null, agencyName: approvedAgency?.name || '',
            }).catch(error => console.error('hr_member_approved_notice_failed', String(error?.message || error).slice(0, 120)));
          }
          return NextResponse.json(assigned.rows[0]);
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally { client.release(); }
      }
      const target = await query('SELECT role,admin_scope FROM hr_members WHERE id=$1',[id]);
      if (!target.length) return NextResponse.json({ error: '找不到會員帳號。' }, { status: 404 });
      if ((target[0].role === 'system_admin' || target[0].admin_scope === 'system') && !isRootAdmin) {
        return NextResponse.json({ error: '只有 ENV 綁定的 LINE 最高管理者可以變更其他系統管理者帳號狀態。' }, { status: 403 });
      }
      const beforeMember = (await query('SELECT active,line_user_id,email,requested_role FROM hr_members WHERE id=$1',[id]))[0];
      // 停用時解除業務指派＋會員啟停同一交易（盲點 15）：不留「人停用了但還掛在需求單上」的半套狀態。
      const result = await withTransaction(pool, async (client, run) => {
        if (body.active === false) await client.query('UPDATE hr_job_order_agencies SET broker_member_id=NULL WHERE broker_member_id=$1',[id]);
        return run('UPDATE hr_members SET active=$2,deleted_at=CASE WHEN $2 THEN NULL ELSE deleted_at END,updated_at=NOW() WHERE id=$1 RETURNING id,email,display_name,role,active', [id,body.active !== false]);
      });
      if (!result.length) return NextResponse.json({ error: '找不到會員帳號。' }, { status: 404 });
      // 停用／重新啟用時通知會員；待審核的申請人被停用視同申請未通過。狀態沒有改變時不會發送。
      if (beforeMember) notifyAccountStatusChange({ lineUserId: beforeMember.line_user_id, email: beforeMember.email, role: target[0].role, requestedRole: beforeMember.requested_role, wasActive: beforeMember.active, nowActive: result[0].active })
        .catch(error => console.error('hr_member_status_notice_failed', String(error?.message || error).slice(0, 120)));
      return NextResponse.json(result[0]);
    }
    if (body.type === 'review') {
      if (principal.role === 'agency' && principal.agency_type !== 'philippines') return NextResponse.json({error:'此文件審核流程僅開放菲律賓仲介會員。'},{status:403});
      const submissionId = Number(body.submissionId);
      const decision = clean(body.decision, 20);
      const reason = clean(body.reason, 1000);
      if (!validId(submissionId) || !['approved','returned'].includes(decision) || (decision === 'returned' && !reason)) {
        return NextResponse.json({ error: '請選擇核准或退回，退回時需填寫原因。' }, { status: 400 });
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const target = await client.query(`SELECT s.id,s.requirement_id,r.worker_id,r.name AS document_name,s.version_number,w.agency_id,
          (SELECT MAX(latest.version_number) FROM hr_document_submissions latest WHERE latest.requirement_id=r.id) AS latest_version
          FROM hr_document_submissions s JOIN hr_worker_documents r ON r.id=s.requirement_id
          JOIN hr_workers w ON w.id=r.worker_id
          WHERE s.id=$1 AND r.status='submitted' FOR UPDATE OF r`, [submissionId]);
        if (principal.role === 'agency' && target.rowCount && Number(target.rows[0].agency_id)!==Number(principal.agency_id)) {
          await client.query('ROLLBACK');
          return NextResponse.json({error:'無權審核其他仲介的文件。'},{status:403});
        }
        if (!target.rowCount || Number(target.rows[0].version_number) !== Number(target.rows[0].latest_version)) {
          await client.query('ROLLBACK');
          return NextResponse.json({ error: '此文件已更新或不在待審狀態，請重新整理。' }, { status: 409 });
        }
        const item = target.rows[0];
        // 「初步審核（三取二）通過」與「所有必要文件完成」是否因這次核准而達成：比較審核前後。
        const gateSql = `SELECT NOT ${entryGateClosedSql('w.id')} AS ready FROM hr_workers w WHERE w.id=$1`;
        const docsOpenSql = "SELECT EXISTS(SELECT 1 FROM hr_worker_documents d WHERE d.worker_id=$1 AND d.required AND d.applicable AND d.status<>'approved') AS open";
        const gateBefore = decision === 'approved' ? (await client.query(gateSql, [item.worker_id])).rows[0]?.ready : null;
        const docsOpenBefore = decision === 'approved' ? (await client.query(docsOpenSql, [item.worker_id])).rows[0]?.open : null;
        await client.query('INSERT INTO hr_document_reviews(submission_id,decision,reason,reviewer) VALUES($1,$2,$3,$4)', [submissionId,decision,decision==='returned'?reason:'',actor]);
        await client.query('UPDATE hr_worker_documents SET status=$2,review_reason=$3,updated_at=NOW() WHERE id=$1', [item.requirement_id,decision,decision==='returned'?reason:'']);
        // CAV 是證據來源（第 14 項）：核准／退回同步進個人取證紀錄，案件必備證照
        // 只由紀錄投影（唯一路徑，可退回）；階段在交易後 refreshWorkerCases 重算。
        if (item.document_name === 'CAV／NC2 TESDA') {
          await ensureTrainingCenterSchema();
          await syncCavCertificationRecord(client, item.worker_id, decision === 'approved');
          await projectCertificationRecordsToCases(client, item.worker_id);
        }
        const gateOpened = decision === 'approved' && gateBefore === false && (await client.query(gateSql, [item.worker_id])).rows[0]?.ready === true;
        const docsComplete = decision === 'approved' && docsOpenBefore === true && (await client.query(docsOpenSql, [item.worker_id])).rows[0]?.open === false;
        await recordWorkerActivity(client,item.worker_id,actor,decision==='approved'?'核准文件':'退回文件',decision==='returned'?reason:`文件版本 ${item.version_number}`);
        await client.query('COMMIT');
        // 不通知單份文件；這一輪文件審完（沒有待審文件）才發一則結果摘要，初審通過／全部文件完成則是里程碑通知。
        notifyAfterDocumentReview({ workerId: item.worker_id, submissionId, actor, gateOpened, docsComplete })
          .catch(error => console.error('hr_document_review_notice_failed', String(error?.message || error).slice(0, 120)));
        await refreshWorkerCases(item.worker_id);
        return NextResponse.json({ ok: true });
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
    }
    if (body.type === 'workflow') {
      const caseId = Number(body.caseId);
      const workflowType = clean(body.workflowType, 20);
      const status = clean(body.status, 30);
      // 訓練由訓練中心（與管理者）安排；抵台體檢由台灣仲介（與管理者）安排。
      if (!canUpdateWorkflow(principal.role, principal.agency_type, workflowType)) return NextResponse.json({ error: WORKFLOW_DENIED_MESSAGES[workflowType] || '訓練或抵台體檢項目不正確。' }, { status: workflowType === 'training' || workflowType === 'medical' ? 403 : 400 });
      const statuses = workflowType === 'medical' ? MEDICAL_STATUSES : TRAINING_STATUSES;
      if (!validId(caseId) || !statuses.has(status)) return NextResponse.json({ error: '訓練或抵台體檢狀態不正確。' }, { status: 400 });
      const column = workflowType === 'medical' ? 'medical_status' : 'training_status';
      const client = await pool.connect();
      const runInTransaction = async (sql, params) => (await client.query(sql, params)).rows;
      try {
        await client.query('BEGIN');
        // Serialize both case and worker entry points on the same worker row.
        await client.query('SELECT w.id FROM hr_workers w JOIN hr_cases c ON c.worker_id=w.id WHERE c.id=$1 FOR UPDATE OF w', [caseId]);
        const result = await (async () => {
          const previous = await runInTransaction(`SELECT c.${column} AS current_status,c.status AS case_status,c.worker_id,e.agency_id AS employer_agency_id,
            (${caseTaiwanAgencySql()}=$2) AS agency_can_manage,
            EXISTS(SELECT 1 FROM hr_worker_documents r WHERE r.worker_id=c.worker_id AND r.entry_gate AND r.applicable AND r.status<>'approved') AS gate_closed,
            EXISTS(SELECT 1 FROM hr_worker_documents r WHERE r.worker_id=c.worker_id AND r.required AND r.applicable AND r.status<>'approved') AS documents_open,
            ${caseArrivedSql('c')} AS arrived
            FROM hr_cases c JOIN hr_employers e ON e.id=c.employer_id WHERE c.id=$1`, [caseId,principal.agency_id||null]);
          if (!previous.length) return NextResponse.json({ error: '找不到案件。' }, { status: 404 });
          if (principal.role === 'agency' && !previous[0].agency_can_manage) return NextResponse.json({ error: '無權管理其他台灣仲介的案件。' }, { status: 403 });
          const blocked = workflowBlockReason(workflowType, { gateClosed: previous[0].gate_closed, documentsOpen: previous[0].documents_open, arrived: previous[0].arrived });
          if (blocked && status !== 'not_scheduled') return NextResponse.json({ error: blocked }, { status: 409 });
          if (!canTransition(workflowType, previous[0].current_status, status)) {
            return NextResponse.json({ error: '此狀態不能直接跳轉，請依流程逐步更新。' }, { status: 409 });
          }
          // 案件層唯讀投影（盲點 15）：只寫工作者層，進行中案件由 trigger
          // （hr_sync_worker_health_to_cases）投影，不再手寫雙寫造成漂移。
          // 已結案案件是歷史凍結、trigger 不碰；從已結案案件頁更正時才直寫該列，
          // 維持既有行為（與申請程序的 case_history_correction 同原則）。
          await runInTransaction(`INSERT INTO hr_worker_health_training(worker_id,${column},updated_by) VALUES($1,$2,$3)
            ON CONFLICT(worker_id) DO UPDATE SET ${column}=EXCLUDED.${column},updated_by=EXCLUDED.updated_by,updated_at=NOW()`, [previous[0].worker_id,status,actor]);
          if (previous[0].case_status === 'closed') {
            await runInTransaction(`UPDATE hr_cases SET ${column}=$2,updated_at=NOW() WHERE id=$1`, [caseId,status]);
          }
          // 手動標記訓練取證／退回同步進個人紀錄（名稱留空，不假設證照種類、不投影案件證照）。
          if (workflowType === 'training' && (status === 'certified' || previous[0].current_status === 'certified')) {
            await ensureTrainingCenterSchema();
            if (status === 'certified') {
              await syncManualCertificationRecord(runInTransaction, previous[0].worker_id,
                { certificationName: '', status: 'obtained', source: 'manual' });
            } else if (previous[0].current_status === 'certified') {
              await syncManualCertificationRecord(runInTransaction, previous[0].worker_id,
                { certificationName: '', status: 'revoked', source: 'manual' });
            }
          }
          await runInTransaction('INSERT INTO hr_case_activity(case_id,actor_email,action,detail) VALUES($1,$2,$3,$4)', [caseId,actor,workflowType==='medical'?'更新抵台體檢進度':'更新訓練進度',status]);
          await refreshStage(runInTransaction, caseId);
          return NextResponse.json({ ok: true });
        })();
        await client.query(result.status >= 400 ? 'ROLLBACK' : 'COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
    }
    if (body.type === 'case-status') {
      // 案件狀態下拉（代入工作區與成員端共用）：只改狀態，管理員代入以 agencyId 標明代辦機構。
      // 狀態更新＋activity＋階段重算同一交易（盲點 15），與下方 type:'case' 入口一致。
      const result = await withTransaction(pool, async (client, run) => {
        const updated = await updateCaseStatus(run, principal, body);
        if (updated.status >= 400) return updated;
        await recordActivity(updated.body.id, actor, '更新案件', `狀態：${updated.body.caseStatus}`, client);
        await refreshCaseStage(updated.body.id, client);
        return updated;
      });
      return NextResponse.json(result.body, { status: result.status });
    }
    if (!validId(body.id)) return NextResponse.json({ error: '資料編號不正確。' }, { status: 400 });
    if (body.type === 'case') {
      if (principal.role !== 'admin' && (principal.role !== 'agency' || principal.agency_type !== 'taiwan')) return NextResponse.json({ error: '案件狀態由台灣仲介或管理者管理。' }, { status: 403 });
      const status = clean(body.status,40);
      if (!CASE_STATUSES.has(status)) return NextResponse.json({ error: '案件狀態不正確。' }, { status: 400 });
      // 結案只能在確定工作者已到台灣（實際入境已登錄）之後；未入境的已錄用案件不能結案。
      if (status === 'closed') {
        const arrivedRows = await query(`SELECT 1 FROM hr_cases c WHERE c.id=$1 AND ${caseArrivedSql('c')}`, [id]);
        if (!arrivedRows.length) return NextResponse.json({ error: '工作者尚未入境台灣，不能結案；已錄用案件請先登錄實際入境日期。' }, { status: 409 });
      }
      const assignedMemberProvided = Object.prototype.hasOwnProperty.call(body,'assignedMemberId');
      const assignedMemberId = body.assignedMemberId ? Number(body.assignedMemberId) : null;
      if (body.assignedMemberId && !validId(body.assignedMemberId)) return NextResponse.json({ error: '所屬業務格式不正確。' }, { status: 400 });
      if (!validDate(body.expectedStartDate)) return NextResponse.json({ error: '預計日期格式不正確。' }, { status: 400 });
      if(assignedMemberId){
        const validAssignee=await query(`SELECT m.id FROM hr_members m JOIN hr_cases c ON c.id=$2 JOIN hr_employers e ON e.id=c.employer_id AND e.agency_id=m.agency_id
          WHERE m.id=$1 AND m.role='agency' AND m.active=TRUE AND ($3::text='admin' OR m.agency_id=$4)`,[assignedMemberId,id,principal.role,principal.agency_id||null]);
        if(!validAssignee.length)return NextResponse.json({error:'請選擇該雇主所屬台灣仲介的有效會員。'},{status:400});
      }
      const beforeCase=(await query(`SELECT c.status,c.worker_id,c.employer_id,w.name AS worker_name,w.agency_id AS ph_agency_id,e.name AS employer_name,${caseTaiwanAgencySql()} AS tw_agency_id
        FROM hr_cases c JOIN hr_workers w ON w.id=c.worker_id JOIN hr_employers e ON e.id=c.employer_id WHERE c.id=$1`,[id]))[0];
      // 案件更新＋activity＋階段重算同一交易（盲點 15）；通知在 commit 後才發。
      const result = await withTransaction(pool, async (client, run) => {
        const rows = principal.role === 'admin'
          ? await run(`UPDATE hr_cases SET status=$2,closed_at=CASE WHEN $2='closed' THEN COALESCE(closed_at,NOW()) ELSE NULL END,assigned_member_id=CASE WHEN $3 THEN $4 ELSE assigned_member_id END,expected_start_date=$5,notes=$6,updated_at=NOW() WHERE id=$1 RETURNING id`, [id,status,assignedMemberProvided,assignedMemberId,body.expectedStartDate || null,clean(body.notes,4000)])
          : await run(`UPDATE hr_cases c SET status=$2,closed_at=CASE WHEN $2='closed' THEN COALESCE(c.closed_at,NOW()) ELSE NULL END,assigned_member_id=CASE WHEN $3 THEN $4 ELSE c.assigned_member_id END,expected_start_date=$5,notes=$6,updated_at=NOW()
              FROM hr_employers e WHERE c.id=$1 AND e.id=c.employer_id AND ${caseTaiwanAgencySql()}=$7 RETURNING c.id`, [id,status,assignedMemberProvided,assignedMemberId,body.expectedStartDate || null,clean(body.notes,4000),principal.agency_id]);
        if (!rows.length) return rows;
        await recordActivity(id, actor, '更新案件', `狀態：${status}`, client);
        await refreshCaseStage(id, client);
        return rows;
      });
      if (!result.length) return NextResponse.json({ error: '找不到案件。' }, { status: 404 });
      // 案件暫停／結案通知（第 7 項）：狀態真的改變才發。
      if (beforeCase && beforeCase.status!==status && ['on_hold','closed'].includes(status)) {
        queueEventNotice(status==='closed'?'case_closed':'case_on_hold',{
          workerId:beforeCase.worker_id,employerId:beforeCase.employer_id,twAgencyId:beforeCase.tw_agency_id,phAgencyId:beforeCase.ph_agency_id,
          excludeMemberId:principal.id||null,ref:`case:${id}:${status}`,
          detail:{who:beforeCase.worker_name,employer:beforeCase.employer_name}});
      }
      return NextResponse.json((await query('SELECT * FROM hr_cases WHERE id=$1',[id]))[0]);
    }
    if (body.type === 'task') {
      const status = clean(body.status,30);
      if (!TASK_STATUSES.has(status)) return NextResponse.json({ error: '待辦狀態不正確。' }, { status: 400 });
      const result = await withTransaction(pool, async (client, run) => {
        const rows = await run('UPDATE hr_case_tasks SET status=$2,updated_at=NOW() WHERE id=$1 RETURNING *', [id,status]);
        if (rows.length) await recordActivity(rows[0].case_id, actor, '更新待辦', `${rows[0].title}：${status}`, client);
        return rows;
      });
      if (!result.length) return NextResponse.json({ error: '找不到待辦。' }, { status: 404 });
      return NextResponse.json(result[0]);
    }
    if (body.type === 'worker-resume') {
      if (principal.role !== 'admin') return NextResponse.json({ error: '只有系統管理者可以管理工作者履歷。' }, { status: 403 });
      if (!validId(id)) return NextResponse.json({ error: '工作者編號不正確。' }, { status: 400 });
      if (body.resumeProfile !== undefined && (!body.resumeProfile || typeof body.resumeProfile !== 'object' || Array.isArray(body.resumeProfile))) {
        return NextResponse.json({ error: '履歷資料格式不正確。' }, { status: 400 });
      }
      const resumeProfile = cleanWorkerResumeProfile(body.clear === true ? {} : body.resumeProfile);
      const result = await query('UPDATE hr_workers SET resume_profile=$2::jsonb,updated_at=NOW() WHERE id=$1 RETURNING id', [id,JSON.stringify(resumeProfile)]);
      if (!result.length) return NextResponse.json({ error: '找不到工作者資料。' }, { status: 404 });
      await persistWorkerPhoto(pool, id, resumeProfile, { replace: true });
      await resyncRequirements(id);
      return NextResponse.json({ ok: true });
    }
    if (body.type === 'employer' || body.type === 'worker') {
      const table = body.type === 'employer' ? 'hr_employers' : 'hr_workers';
      if (!validId(id)) return NextResponse.json({ error: '資料編號不正確。' }, { status: 400 });
      if (body.name !== undefined && !clean(body.name,160)) return NextResponse.json({ error: '名稱不能空白。' }, { status: 400 });
      if (body.name !== undefined && body.type === 'employer' && !EMPLOYER_TYPES.has(body.employerType)) return NextResponse.json({ error: '請選擇有效的雇主類型。' }, { status: 400 });
      const employerExtra = body.type === 'employer' && body.name !== undefined ? employerProfileFromBody(body) : { profile: null };
      if (employerExtra.error) return NextResponse.json({ error: employerExtra.error }, { status: 400 });
      const recordName = body.name === undefined ? '' : body.type === 'worker' ? normalizePersonName(clean(body.name,160)) : clean(body.name,160);
      const fields = body.name !== undefined ? { name: recordName, email: clean(body.email,254) } : { active: body.status !== 'inactive' };
      const adminWorkerProfile = body.type === 'worker' && body.name !== undefined && body.resumeProfile !== undefined
        ? workerProfileWithReference(body.resumeProfile,clean(body.jobPreference,120),id) : null;
      const saved = await editLinkedRecord(body.type, id, fields, async (client, normalized) => {
        let result;
        if (body.name !== undefined) {
          result = body.type === 'employer'
            ? await client.query('UPDATE hr_employers SET name=$2,contact_name=$3,phone=$4,email=$5,address=$6,notes=$7,employer_type=$8,agency_id=$9,employer_profile=COALESCE($10::jsonb,employer_profile),updated_at=NOW() WHERE id=$1 RETURNING *', [id,clean(body.name,160),clean(body.contactName,120),clean(body.phone,50),normalized.email,clean(body.address,300),clean(body.notes,2000),body.employerType,body.agencyId&&validId(body.agencyId)?Number(body.agencyId):null,employerExtra.profile])
            : await client.query('UPDATE hr_workers SET name=$2,nationality=$3,phone=$4,email=$5,job_preference=$6,notes=$7,resume_profile=resume_profile || COALESCE($8::jsonb,\'{}\'::jsonb),agency_id=$9,updated_at=NOW() WHERE id=$1 RETURNING *', [id,recordName,clean(body.nationality,80),clean(body.phone,50),normalized.email,clean(body.jobPreference,120),clean(body.notes,2000),adminWorkerProfile===null?null:JSON.stringify(adminWorkerProfile),body.agencyId&&validId(body.agencyId)?Number(body.agencyId):null]);
          if (body.type === 'worker' && result.rows[0] && adminWorkerProfile) await persistWorkerPhoto(client, id, adminWorkerProfile);
        } else {
          const status = body.status === 'inactive' ? 'inactive' : 'active';
          result = await client.query(`UPDATE ${table} SET status=$2,updated_at=NOW() WHERE id=$1 RETURNING *`, [id,status]);
        }
        return result.rows[0];
      });
      if (body.type === 'worker') await resyncRequirements(id);
      return NextResponse.json(saved);
    }
    return NextResponse.json({ error: '更新項目不正確。' }, { status: 400 });
  } catch (error) {
    if (error instanceof LinkedRecordError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error?.code === '23505') return NextResponse.json({ error: 'Email、LINE User ID 或所屬資料已由其他會員使用，請確認後再試。' }, { status: 409 });
    if (error instanceof SyntaxError) return NextResponse.json({ error: '表單資料格式不正確。' }, { status: 400 });
    if (error?.code === '22P02' || error?.code === '22003') return NextResponse.json({ error: '資料格式不正確。' }, { status: 400 });
    if (error?.code === '23503') return NextResponse.json({ error: '關聯資料不存在，請重新整理後再選擇。' }, { status: 400 });
    logError('hr_management_update_failed', error);
    return NextResponse.json({ error: '更新失敗，請稍後再試。' }, { status: 500 });
  }
}

async function handleDelete(request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  if (!requestIsSameOrigin(request)) return NextResponse.json({ error: '請從本站提交資料。' }, { status: 403 });
  const deleteType=new URL(request.url).searchParams.get('type');
  try {
    await ensureSchema();
    const principal = await getHrPrincipal(session);
    if (!principal) return NextResponse.json({ error: 'HR membership required' }, { status: 403 });
    const isRootAdmin = isHrRootAdminSession(session);
    const url=new URL(request.url),id=Number(url.searchParams.get('id'));
    if(deleteType==='member'){
      if(principal.role!=='admin')return NextResponse.json({error:'僅系統管理者可刪除會員帳號。'},{status:403});
      if(!validId(id))return NextResponse.json({error:'會員編號不正確。'},{status:400});
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const member=await client.query('SELECT id,email,line_user_id,role,admin_scope,worker_id,employer_id,training_center_id,deleted_at FROM hr_members WHERE id=$1 FOR UPDATE',[id]);
        if(!member.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'找不到會員帳號。'},{status:404});}
        const target=member.rows[0];
        const isSystemTarget = target.admin_scope==='system' || target.role==='system_admin';
        if((isSystemTarget&&!isRootAdmin)||target.admin_scope==='agency'||getAdminEmails().includes(String(target.email||'').trim().toLowerCase())||getAdminLineUserIds().includes(target.line_user_id)){
          await client.query('ROLLBACK');return NextResponse.json({error:'管理者帳號受保護，不能從會員管理刪除。'},{status:403});
        }
        const sameEmail=target.email&&session.user.email&&target.email.toLowerCase()===session.user.email.trim().toLowerCase();
        const sameLineUser=target.line_user_id&&session.user.lineUserId&&target.line_user_id===session.user.lineUserId;
        if(sameEmail||sameLineUser){await client.query('ROLLBACK');return NextResponse.json({error:'無法刪除目前登入中的管理者帳號。'},{status:400});}
        // 已核准（有會員類型）的會員先移到「已刪除帳號」，隨時可還原；只有在「已刪除帳號」按「永久刪除」，
        // 或是尚未審核通過、沒有資料可保留的申請人，才會真的刪除。
        const permanent=url.searchParams.get('purge')==='1'||!target.role;
        if(!permanent){
          if(target.deleted_at){await client.query('ROLLBACK');return NextResponse.json({error:'此會員帳號已在「已刪除帳號」。'},{status:409});}
          await trashMember(client,id);
          await client.query('COMMIT');
          return NextResponse.json({ok:true,trashed:true});
        }
        if(target.role&&!target.deleted_at){await client.query('ROLLBACK');return NextResponse.json({error:'請先將會員帳號移到「已刪除帳號」，再從那裡永久刪除。'},{status:409});}
        // 訓練中心主帳號：還有課程／班別／聊天室等中心資料就不能永久刪除（會連帶刪掉整個中心，比照刪仲介機構）。
        if(target.role==='training_center'&&!target.training_center_id){
          const blockers=await loadTrainingCenterDeleteBlockers(client,id);
          if(blockers.length){await client.query('ROLLBACK');return NextResponse.json({error:`此訓練中心還有${blockers.join('、')}，請先移轉或刪除後再永久刪除帳號；若只是暫停使用，請改用「停用」或留在「已刪除帳號」。`},{status:409});}
        }
        // 工作者／雇主會員與其資料是一組：沒有案件或需求單牽連時，一併刪除對應的工作者／雇主資料。
        if(target.worker_id){
          const used=(await client.query(`SELECT EXISTS(SELECT 1 FROM hr_cases WHERE worker_id=$1) AS has_cases,
            EXISTS(SELECT 1 FROM hr_job_order_candidates WHERE worker_id=$1) AS has_candidates`,[target.worker_id])).rows[0];
          if(used.has_cases){await client.query('ROLLBACK');return NextResponse.json({error:'此會員對應的工作者還有案件，請先刪除相關案件後再刪除會員帳號。'},{status:409});}
          if(used.has_candidates){await client.query('ROLLBACK');return NextResponse.json({error:'此會員對應的工作者已被指定到媒合需求單，請先處理指定紀錄後再刪除會員帳號。'},{status:409});}
        }
        if(target.employer_id){
          const used=(await client.query(`SELECT EXISTS(SELECT 1 FROM hr_cases WHERE employer_id=$1) AS has_cases,
            EXISTS(SELECT 1 FROM hr_job_orders WHERE employer_id=$1) AS has_orders`,[target.employer_id])).rows[0];
          if(used.has_cases){await client.query('ROLLBACK');return NextResponse.json({error:'此會員對應的雇主還有案件，請先刪除相關案件後再刪除會員帳號。'},{status:409});}
          if(used.has_orders){await client.query('ROLLBACK');return NextResponse.json({error:'此會員對應的雇主還有媒合需求單，請先處理需求單後再刪除會員帳號。'},{status:409});}
        }
        await client.query('UPDATE hr_job_order_candidates SET proposed_by=NULL WHERE proposed_by=$1',[id]);
        const requestedRole = (await client.query('SELECT requested_role FROM hr_members WHERE id=$1',[id])).rows[0]?.requested_role;
        await client.query('DELETE FROM hr_members WHERE id=$1',[id]);
        if(target.worker_id)await client.query('DELETE FROM hr_workers WHERE id=$1',[target.worker_id]);
        if(target.employer_id)await client.query('DELETE FROM hr_employers WHERE id=$1',[target.employer_id]);
        await client.query('COMMIT');
        // 還在待審核、且送出過申請的會員被刪除：通知申請人未通過。
        if(!target.role) notifyApplicationRejected({ lineUserId: target.line_user_id, email: target.email, requestedRole })
          .catch(error => console.error('hr_application_rejected_notice_failed', String(error?.message || error).slice(0, 120)));
        return NextResponse.json({ok:true});
      }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    }
    if(['employer','worker','case','agency'].includes(deleteType)){
      if(principal.role!=='admin')return NextResponse.json({error:'僅系統管理者可刪除雇主、工作者、案件與仲介機構。'},{status:403});
      if(!validId(id))return NextResponse.json({error:'資料編號不正確。'},{status:400});
      const client=await pool.connect();
      const refuse=async(message,status=409)=>{await client.query('ROLLBACK');return NextResponse.json({error:message},{status});};
      try{
        await client.query('BEGIN');
        if(deleteType==='case'){
          const found=await client.query('SELECT id FROM hr_cases WHERE id=$1 FOR UPDATE',[id]);
          if(!found.rowCount)return await refuse('找不到案件。',404);
          // 待辦、操作紀錄、證照與申請程序會隨案件刪除；媒合需求單上的指定人選保留為歷史，
          // 但「已錄用」改為「錄用已取消」（rejected + 標記），不然需求單仍顯示已額滿、工作者卻又能被挑選，兩邊對不起來。
          const cancelled=await client.query(`UPDATE hr_job_order_candidates SET case_id=NULL,
              status=CASE WHEN status='passed' THEN 'rejected' ELSE status END,
              notes=CASE WHEN status='passed' THEN COALESCE(notes,'')||$2 ELSE notes END,updated_at=NOW()
            WHERE case_id=$1 RETURNING route_id`,[id,`${CASE_DELETED_MARKER}管理者刪除案件，錄用取消`]);
          await client.query('DELETE FROM hr_cases WHERE id=$1',[id]);
          // 錄用人數因此低於需求人數的已額滿需求單，重新開放媒合。
          const routeIds=cancelled.rows.map(row=>Number(row.route_id));
          if(routeIds.length)await client.query(`UPDATE hr_job_orders o SET status='open',updated_at=NOW()
            WHERE o.status='filled' AND o.id IN (SELECT oa.job_order_id FROM hr_job_order_routes r JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id WHERE r.id=ANY($1::bigint[]))
              AND (SELECT count(*) FROM hr_job_order_candidates c JOIN hr_job_order_routes r2 ON r2.id=c.route_id JOIN hr_job_order_agencies oa2 ON oa2.id=r2.order_agency_id
                WHERE oa2.job_order_id=o.id AND c.status='passed')<o.headcount`,[routeIds]);
        }else if(deleteType==='agency'){
          const found=await client.query('SELECT id FROM hr_agencies WHERE id=$1 FOR UPDATE',[id]);
          if(!found.rowCount)return await refuse('找不到仲介機構。',404);
          // 還有關聯資料的機構不能刪：成員帳號會被連帶刪除、工作者／雇主／需求單會失去所屬仲介，請先處理。
          const used=(await client.query(`SELECT
            EXISTS(SELECT 1 FROM hr_members WHERE agency_id=$1) AS has_members,
            EXISTS(SELECT 1 FROM hr_members WHERE requested_agency_id=$1) AS has_requests,
            EXISTS(SELECT 1 FROM hr_workers WHERE agency_id=$1) AS has_workers,
            EXISTS(SELECT 1 FROM hr_employers WHERE agency_id=$1) AS has_employers,
            EXISTS(SELECT 1 FROM hr_job_order_agencies WHERE taiwan_agency_id=$1) AS has_orders,
            EXISTS(SELECT 1 FROM hr_job_order_routes WHERE philippines_agency_id=$1) AS has_routes`,[id])).rows[0];
          const blockers=[used.has_members&&'成員帳號',used.has_requests&&'待審申請',used.has_workers&&'工作者',used.has_employers&&'雇主',(used.has_orders||used.has_routes)&&'需求單'].filter(Boolean);
          if(blockers.length)return await refuse(`此仲介機構還有${blockers.join('、')}，請先移轉或刪除後再刪除機構；若只是暫停使用，請改用「停用」。`);
          // 機構資料、認證與機構聊天室會隨機構刪除。
          await client.query('DELETE FROM hr_agencies WHERE id=$1',[id]);
        }else if(deleteType==='employer'){
          const found=await client.query('SELECT id FROM hr_employers WHERE id=$1 FOR UPDATE',[id]);
          if(!found.rowCount)return await refuse('找不到雇主資料。',404);
          const used=(await client.query(`SELECT EXISTS(SELECT 1 FROM hr_cases WHERE employer_id=$1) AS has_cases,
            EXISTS(SELECT 1 FROM hr_job_orders WHERE employer_id=$1) AS has_orders`,[id])).rows[0];
          if(used.has_cases)return await refuse('此雇主還有案件，請先刪除相關案件後再刪除雇主。');
          if(used.has_orders)return await refuse('此雇主還有媒合需求單，請先處理需求單後再刪除雇主。');
          // 同步刪除綁定的會員帳號。
          await client.query('UPDATE hr_job_order_candidates SET proposed_by=NULL WHERE proposed_by IN (SELECT id FROM hr_members WHERE employer_id=$1)',[id]);
          await client.query('DELETE FROM hr_members WHERE employer_id=$1',[id]);
          await client.query('DELETE FROM hr_employers WHERE id=$1',[id]);
        }else{
          const found=await client.query('SELECT id FROM hr_workers WHERE id=$1 FOR UPDATE',[id]);
          if(!found.rowCount)return await refuse('找不到工作者資料。',404);
          const used=(await client.query(`SELECT EXISTS(SELECT 1 FROM hr_cases WHERE worker_id=$1) AS has_cases,
            EXISTS(SELECT 1 FROM hr_job_order_candidates WHERE worker_id=$1) AS has_candidates`,[id])).rows[0];
          if(used.has_cases)return await refuse('此工作者還有案件，請先刪除相關案件後再刪除工作者。');
          if(used.has_candidates)return await refuse('此工作者已被指定到媒合需求單，請先處理指定紀錄後再刪除。');
          // 工作者的文件與履歷資料會一併刪除。
          // 同步刪除綁定的會員帳號。
          await client.query('UPDATE hr_job_order_candidates SET proposed_by=NULL WHERE proposed_by IN (SELECT id FROM hr_members WHERE worker_id=$1)',[id]);
          await client.query('DELETE FROM hr_members WHERE worker_id=$1',[id]);
          await client.query('DELETE FROM hr_workers WHERE id=$1',[id]);
        }
        await client.query('COMMIT');
        return NextResponse.json({ok:true});
      }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    }
    if(url.searchParams.get('type')==='job-order'){
      const orderAdmin=principal.role==='admin';
      const orderAgency=principal.role==='agency'&&principal.agency_type==='taiwan';
      if(!orderAdmin&&principal.role!=='employer'&&!orderAgency)return NextResponse.json({error:'僅雇主本人或雇主所屬台灣仲介可刪除需求單。'},{status:403});
      if(!validId(id))return NextResponse.json({error:'需求單編號不正確。'},{status:400});
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const order=await client.query('SELECT o.id,o.status,o.employer_id,e.agency_id FROM hr_job_orders o JOIN hr_employers e ON e.id=o.employer_id WHERE o.id=$1 FOR UPDATE OF o',[id]);
        if(!order.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'找不到此需求單。'},{status:404});}
        if(!orderAdmin&&!canActOnOrder(principal,{employerId:order.rows[0].employer_id,employerAgencyId:order.rows[0].agency_id})){await client.query('ROLLBACK');return NextResponse.json({error:ORDER_ASSIST_FORBIDDEN},{status:403});}
        if(orderAdmin){
          const linked=await client.query('SELECT 1 FROM hr_job_order_candidates c JOIN hr_job_order_routes r ON r.id=c.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id WHERE oa.job_order_id=$1 AND c.case_id IS NOT NULL LIMIT 1',[id]);
          if(linked.rowCount){await client.query('ROLLBACK');return NextResponse.json({error:'此需求單已有錄用工作者建立案件，無法刪除；請改將狀態設為「已取消」。'},{status:409});}
        }
        if(!orderAdmin&&order.rows[0].status!=='open'){await client.query('ROLLBACK');return NextResponse.json({error:'此需求單已確認或結束，無法刪除。'},{status:409});}
        const activity=await client.query(`SELECT
          EXISTS(SELECT 1 FROM hr_job_order_routes r JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id WHERE oa.job_order_id=$1) AS has_routes,
          EXISTS(SELECT 1 FROM hr_job_order_candidates c JOIN hr_job_order_routes r ON r.id=c.route_id JOIN hr_job_order_agencies oa ON oa.id=r.order_agency_id WHERE oa.job_order_id=$1) AS has_candidates`,[id]);
        if(!orderAdmin&&(activity.rows[0].has_routes||activity.rows[0].has_candidates)){await client.query('ROLLBACK');return NextResponse.json({error:'仲介已開始處理此需求單，無法再刪除。'},{status:409});}
        await client.query('DELETE FROM hr_job_orders WHERE id=$1',[id]);
        await client.query('COMMIT');
        return NextResponse.json({ok:true});
      }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    }
    if (principal.role !== 'agency' || principal.agency_type !== 'philippines') return NextResponse.json({ error: '僅菲律賓仲介可管理工作者資料。' }, { status: 403 });
    if (!validId(id)) return NextResponse.json({ error: '工作者編號不正確。' }, { status: 400 });
    const removed = await query('UPDATE hr_workers SET agency_id=NULL,updated_at=NOW() WHERE id=$1 AND agency_id=$2 RETURNING id', [id,principal.agency_id]);
    if (removed.length) return NextResponse.json({ ok: true });
    return NextResponse.json({ error: '找不到所屬仲介的工作者資料。' }, { status: 404 });
  } catch (error) {
    const recordDelete=['employer','worker','case','agency'].includes(deleteType);
    logError(deleteType==='member'?'hr_member_delete_failed':recordDelete?'hr_record_delete_failed':'hr_agency_worker_unlink_failed', error);
    return NextResponse.json({ error: deleteType==='member'?'刪除會員帳號失敗，請稍後再試。':recordDelete?'刪除失敗，請稍後再試。':'移除工作者所屬仲介失敗。' }, { status: 500 });
  }
}

// 系統管理員的新增／修改／刪除操作會寫入操作紀錄（hr_admin_audit_log）。
export const POST = withAdminAudit('POST', handlePost);
export const PATCH = withAdminAudit('PATCH', handlePatch);
export const DELETE = withAdminAudit('DELETE', handleDelete);
