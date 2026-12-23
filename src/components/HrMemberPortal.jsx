"use client";

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAutoRefresh } from '@/lib/use-auto-refresh';
import { signOut } from 'next-auth/react';
import { LayoutDashboard, UserRound, UsersRound, Building2, FileText, Route, MessagesSquare, GraduationCap, LogOut, ChevronDown, Check, History, ArrowLeft, Lightbulb, Plus, X, Ellipsis, ChevronRight } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { HrLanguageTools, translateHrText } from '@/lib/hr-translations';
import { workerJobTypeMatchesOrder } from '@/lib/hr-job-type-match';
import { sortByRecommendation } from '@/lib/hr-match-recommend';
import { photoFileError } from '@/lib/hr-photo-file';
import { HrWorkerEmployerRecords } from '@/components/HrMemberAgencyRecords';
import { HrEmployerCaseRecords, HrEmployerWorkerRecords } from '@/components/HrEmployerRecords';
// 訓練中心工作區（179KB）只有訓練中心角色看得到：dynamic import，
// 工作者／雇主／仲介手機不再下載它（第 14 項依角色 code splitting）。
import dynamic from 'next/dynamic';
const HrTrainingCenterWorkspace = dynamic(() => import('@/components/HrTrainingCenterWorkspace'), { loading: () => <p>載入中…</p> });
import HrFilePicker from '@/components/HrFilePicker';
import HrDocumentBatchUpload from '@/components/HrDocumentBatchUpload';
import HrDocumentBatchApprove from '@/components/HrDocumentBatchApprove';
import HrAccountBinding from '@/components/HrAccountBinding';
import HrStepDateFields from '@/components/HrStepDateFields';
import { batchApproveCandidates, canBatchApprove, canBatchReview } from '@/lib/hr-document-review-queue';
import { reviewBatchRequest } from '@/lib/hr-review-batch-client';
import HrPhotoCropper from '@/components/HrPhotoCropper';
import HrChat from '@/components/HrChat';
import HrOnboardingTour from '@/components/HrOnboardingTour';
import HrPushPrompt from '@/components/HrPushPrompt';
import HrReminders from '@/components/HrReminders';
import HrStartHelp from '@/components/HrStartHelp';
import { CareRecipientFields, CareRecipientSummary, EmployerProfileFields, EmployerProfileItems, OptionalFields, WorkPeriodFields } from '@/components/HrEmployerFields';
import { EMPTY_CARE_RECIPIENT, cleanEmployerProfile, employerRecordError, jobOrderExtrasError, needsCareRecipient, careRecipientMissing, careRecipientMissingMessage } from '@/lib/hr-employer-profile';
import HrWorkerTraining from '@/components/HrWorkerTraining';
import HrDegradedBanner from '@/components/HrDegradedBanner';
import HrDocumentReviewList from '@/components/HrDocumentReviewList';
import PersonNameFields from '@/components/PersonNameFields';
import HrNationalitySelect from '@/components/HrNationalitySelect';
import { OrderJourney, WorkspaceStart } from '@/components/HrJourney';
import HrNextSteps from '@/components/HrNextSteps';
import { MATCH_STEPS, orderJourney, orderTitle, workspaceTasks, orderAllowsPicking, ORDER_PICK_CLOSED_MESSAGE, ORDER_PROGRESS_FILTERS, orderProgressCounts, filterOrdersByProgress } from '@/lib/hr-workflow';
import HrEmployerOverview from '@/components/HrEmployerOverview';
import { isWithdrawnRecommendation, recommendationStatus } from '@/lib/hr-candidate-withdrawal';
import { interviewInputToIso, interviewIsoToInput, interviewTimeLabel } from '@/lib/hr-interview-time';
import { workspacePathForTab, workspaceTabFromPath, workspaceTabsFor, workspaceMoreTabsFor, workspaceContentTabsFor, resolveWorkspaceTab } from '@/lib/hr-workspace-routes';
import { caseStageLabel } from '@/lib/hr-case-stage-labels';
import HrRecommendationHistory from '@/components/HrRecommendationHistory';
import HrStudentConsent, { HrStudentConsentNotice } from '@/components/HrStudentConsent';
import HrWorkerDocumentsZipLink from '@/components/HrWorkerDocumentsZipLink';
import HrAgencyCertifications from '@/components/HrAgencyCertifications';
import HrCaseCertifications from '@/components/HrCaseCertifications';
import HrEmployerDocuments from '@/components/HrEmployerDocuments';
import HrEmployerShortlist from '@/components/HrEmployerShortlist';
import { canCancelOrder, canWithdrawCandidate, isEmployerWithdrawn } from '@/lib/hr-order-retract-shared';
import HrWorkerActivityLog from '@/components/HrWorkerActivityLog';
import HrEmployerActivityLog from '@/components/HrEmployerActivityLog';
import HrInstallApp from '@/components/HrInstallApp';
import { useHrDialog } from '@/lib/use-hr-dialog';
import { WORKER_STAGES, DOCUMENT_GUIDE, STAGE_NOTICE, STAGE_HELP, DOCUMENT_STATUS_FILTERS, workerDocumentGroup, workerNeedsUpload, stageOfRequirement, stageOfStep } from '@/lib/hr-worker-stages';
import { WORKER_RESUME_YES_NO, parseResumePdf, resumeImportDoneText, resumeImportErrorText } from '@/lib/hr-resume-import';
import { canManageStep } from '@/lib/hr-case-flow';
import { WORKER_RESUME_CHOICES, WORKER_RESUME_LANGUAGES, WORKER_RESUME_SELECTS, readLanguageLevels, resumeChoiceList } from '@/lib/hr-resume-fields';
import { pickLang } from '@/lib/language';
import { formatMoney } from '@/lib/hr-money';
import { isSupportedLanguage } from '@/lib/language';
import { hrConfirm } from '@/components/HrConfirmDialog';
import { WORKER_RESUME_GROUPS, downloadWorkerResumePdf, normalizeExperienceRows, resumeFieldText } from '@/lib/hr-resume-pdf-client';
import HrDocumentPrecheck from '@/components/HrDocumentPrecheck';
import HrChatUnreadBadge from '@/components/HrChatUnreadBadge';
import HrWorkerHomeCards, { HrMyFeesCard } from '@/components/HrWorkerHomeCards';
import HrAgencyWorkspaceTabs, { EmployerOrderForm, canEditEmployerOrder, focusOrderField } from '@/components/HrAgencyWorkspaceTabs';
import HrProcessRoutes from '@/components/HrProcessRoutes';
import HrSearchBar from '@/components/HrSearchBar';
import { PortalStyles } from '@/components/HrPortalStyles';
export { PortalStyles };
import { useListMemoryState } from '@/lib/hr-list-memory';
import { clearFormDraft, formChanged, readFormDraft, writeFormDraft } from '@/lib/hr-form-draft';
import { fetchHrJson } from '@/lib/hr-fetch';
import { useOlderSubmissions } from '@/lib/use-older-submissions';
// 需求單表單與判斷已搬到共用分頁元件，保留 re-export 供既有引用。
export { EmployerOrderForm, canEditEmployerOrder, focusOrderField };

// 審核時間說明（實際處理速度由管理團隊決定，要改承諾時間改這一行）。
const REVIEW_ETA_NOTE = '管理者通常會在 1–2 個工作天內完成審核（假日順延）。超過時間仍未收到通知，請聯絡官方 LINE@ 管理員。';
const labels = { worker: '工作者', employer: '雇主', agency: '仲介' };
const EMPTY_WORKER_RESUME = {
  photoDataUrl:'',referenceNo:'',birthDate:'',gender:'',birthplace:'',address:'',height:'',weight:'',skinComplexion:'',maritalStatus:'',religion:'',hobby:'',
  spouseName:'',spouseOccupation:'',spouseAge:'',numberOfChildren:'',childrenAges:'',fatherName:'',fatherOccupation:'',fatherBirthDate:'',motherName:'',motherOccupation:'',motherBirthDate:'',brotherCount:'',brotherAges:'',sisterCount:'',sisterAges:'',familyRank:'',caregiverDuringOverseas:'',
  educationLevels:'',education:'',coursesCompleted:'',languageOptions:'',languages:'',cookingSkills:'',applianceOptions:'',applianceSkills:'',childcareSkills:'',experienceNewborn:'',experienceChildren:'',experienceElderly:'',experienceDisabled:'',
  hasTattoo:'',smokes:'',drinksAlcohol:'',petExperience:'',willingToWorkWithPets:'',seriousIllness:'',operationLast12Months:'',allergies:'',dayOffChores:'',finishChoresBeforeOuting:'',returnBy8PM:'',makeupAtWork:'',workOnDaysOff:'',workedAbroad:'',overseasWorkDetails:'',employmentHistory:'',overseasExperiences:[],employmentExperiences:[],remarks:'',
};
// 新增工作者空白表單：菲律賓仲介建工作者，國籍預設菲律賓（比照管理員版），仍可改選。
const blankWorkerForm = () => ({ name: '', nationality: '菲律賓', phone: '', email: '', jobPreference: '', notes: '', resumeProfile: { ...EMPTY_WORKER_RESUME } });
const WORKER_RESUME_TEXTAREAS = new Set(['address','education','coursesCompleted','experienceNewborn','experienceChildren','experienceElderly','experienceDisabled','petExperience','overseasWorkDetails','employmentHistory','remarks']);
function formatLanguageLevels(languageOptions,value) {
  const selected=resumeChoiceList(languageOptions);if(!selected.length)return String(value||'');
  const levels=readLanguageLevels(value,selected),labels={basic:'基礎',medium:'中等',native:'本地'};
  return selected.map(language=>`${translateHrText(language,'en')} (${translateHrText(labels[levels[language]]||labels.basic,'en')})`).join('; ');
}
function LanguageSkillsEditor({label,workerForm,updateWorkerResume}) {
  const options=WORKER_RESUME_LANGUAGES,selected=resumeChoiceList(workerForm.resumeProfile.languageOptions),levels=readLanguageLevels(workerForm.resumeProfile.languages,selected);
  function updateSelected(next){const nextLevels=readLanguageLevels(workerForm.resumeProfile.languages,next);for(const language of next)if(!nextLevels[language])nextLevels[language]='basic';updateWorkerResume('languageOptions',next.join('、'));updateWorkerResume('languages',JSON.stringify(nextLevels));}
  function updateLevel(language,level){updateWorkerResume('languages',JSON.stringify({...levels,[language]:level}));}
  return <fieldset className="resume-choice-field resume-language-field"><legend>{label}</legend><div className="resume-choice-list">{options.map(language=><label className="resume-choice-item" key={language}><input type="checkbox" checked={selected.includes(language)} onChange={event=>updateSelected(event.target.checked?[...selected,language]:selected.filter(value=>value!==language))}/><span>{language}</span></label>)}</div>{selected.map(language=><label className="resume-language-level" key={language}><span>{language}</span><select value={levels[language]||'basic'} onChange={event=>updateLevel(language,event.target.value)}><option value="basic">基礎</option><option value="medium">中等</option><option value="native">本地</option></select></label>)}</fieldset>;
}
function ExperienceListEditor({field,label,workerForm,updateWorkerResume,overseas=false}) {
  const legacyField=overseas?'overseasWorkDetails':'employmentHistory';
  const rows=normalizeExperienceRows(workerForm.resumeProfile,field,legacyField);
  const change=(index,key,value)=>{const next=[...rows];next[index]={...next[index],[key]:value};updateWorkerResume(field,next);};
  return <section className="resume-experience-editor resume-field-wide"><h4>{label}</h4><p className="resume-experience-hint" role="note"><Lightbulb size={16} aria-hidden="true"/><span>請填寫完整的工作經歷，有助於雇主和仲介了解工作者的經驗與能力。</span></p>{rows.map((row,index)=><fieldset className="resume-experience-row" key={`${field}-${index}`}><legend>{overseas?`海外工作 ${index+1}`:`國內工作 ${index+1}`}</legend><label>{overseas?'工作地點／雇主':'工作／雇主'}<input value={row.workplace} onChange={event=>change(index,'workplace',event.target.value)}/></label><label>工作期間<input placeholder="例如：2020–2023" value={row.period} onChange={event=>change(index,'period',event.target.value)}/></label><label>職稱<input value={row.title} onChange={event=>change(index,'title',event.target.value)}/></label><label className="resume-field-wide">工作內容<textarea rows="3" value={row.content} onChange={event=>change(index,'content',event.target.value)}/></label><button type="button" className="resume-experience-remove" onClick={()=>updateWorkerResume(field,rows.filter((_,rowIndex)=>rowIndex!==index))}>刪除此經歷</button></fieldset>)}<button type="button" className="resume-experience-add" onClick={()=>updateWorkerResume(field,[...rows,{workplace:'',period:'',title:'',content:''}])}>＋新增工作經驗</button></section>;
}
function ResumeFieldEditor({ field,label,workerForm,updateWorkerResume }) {
  const { lang } = useLanguage();
  if(field==='overseasExperiences'||field==='employmentExperiences')return <ExperienceListEditor field={field} label={label} workerForm={workerForm} updateWorkerResume={updateWorkerResume} overseas={field==='overseasExperiences'}/>;
  if(field==='languages')return <LanguageSkillsEditor label={label} workerForm={workerForm} updateWorkerResume={updateWorkerResume}/>;
  if(['spouseName','fatherName','motherName'].includes(field))return <PersonNameFields name={field} label={label} value={workerForm.resumeProfile[field]||''} onChange={value=>updateWorkerResume(field,value)}/>;
  if(field==='religion'){
    const value=workerForm.resumeProfile.religion||'',known=value==='天主教'||/catholic/i.test(value)?'天主教':value==='基督教'||/christian/i.test(value)?'基督教':'',other=value.startsWith('其他：')?value.slice(3):value==='其他'?'':value,selected=known|| (value?'其他':'');
    return <div className="resume-religion-field"><label>{label}<select value={selected} onChange={event=>updateWorkerResume(field,event.target.value==='其他'?'其他':event.target.value)}><option value="">請選擇</option><option value="天主教">天主教</option><option value="基督教">基督教</option><option value="其他">其他</option></select></label>{selected==='其他'&&<label>請填寫其他宗教<input required value={other} onChange={event=>updateWorkerResume(field,`其他：${event.target.value}`)}/></label>}</div>;
  }
  const choices=WORKER_RESUME_CHOICES[field];
  if(choices){const selected=resumeChoiceList(workerForm.resumeProfile[field]);return <fieldset className="resume-choice-field"><legend>{label}</legend><div className="resume-choice-list">{choices.map(choice=><label className="resume-choice-item" key={choice}><input type="checkbox" checked={selected.includes(choice)} onChange={event=>updateWorkerResume(field,event.target.checked?[...selected,choice].join('、'):selected.filter(value=>value!==choice).join('、'))}/><span>{choice}</span></label>)}</div></fieldset>;}
  if(field==='gender')return <label>{label}<select required value={workerForm.resumeProfile.gender||''} onChange={event=>updateWorkerResume(field,event.target.value)}><option value="">請選擇</option><option value="male">Male</option><option value="female">Female</option></select></label>;
  if(field==='referenceNo')return <label>{label}<input value={workerForm.resumeProfile.referenceNo||''} maxLength={80} placeholder="依工作類型與性別自動編號" onChange={event=>updateWorkerResume(field,event.target.value)}/></label>;
  if(WORKER_RESUME_SELECTS[field]){const value=workerForm.resumeProfile[field]||'';return <label>{label}<select value={value} onChange={event=>updateWorkerResume(field,event.target.value)}><option value="">請選擇</option>{value&&!WORKER_RESUME_SELECTS[field].includes(value)&&<option value={value}>{value}</option>}{WORKER_RESUME_SELECTS[field].map(choice=><option key={choice} value={choice}>{choice}</option>)}</select></label>;}
  if(field==='skinComplexion')return <label>{label}<select value={workerForm.resumeProfile[field]||''} onChange={event=>updateWorkerResume(field,event.target.value)}><option value="">請選擇</option>{['白','棕','黑'].map(choice=><option key={choice} value={choice}>{choice}</option>)}</select></label>;
  if(WORKER_RESUME_YES_NO.has(field)){const value=workerForm.resumeProfile[field]||'';return <fieldset className="resume-radio-field"><legend>{label}</legend><div><label><input type="radio" name={`resume-${field}`} value="是" checked={value==='是'} onChange={event=>updateWorkerResume(field,event.target.value)}/><span>是</span></label><label><input type="radio" name={`resume-${field}`} value="否" checked={value==='否'} onChange={event=>updateWorkerResume(field,event.target.value)}/><span>否</span></label></div></fieldset>;}
  if(['childrenAges','brotherAges','sisterAges'].includes(field))return <label>{label}<input type="text" placeholder="18,5,2,1" value={workerForm.resumeProfile[field]||''} onChange={event=>updateWorkerResume(field,event.target.value)}/><small>請用逗號分隔，並由大到小排列。例如：18,5,2,1</small></label>;
  return <label className={WORKER_RESUME_TEXTAREAS.has(field)?'resume-field-wide':''}>{label}{WORKER_RESUME_TEXTAREAS.has(field)?<textarea placeholder={field==='employmentHistory'?'每段經歷請填：雇主｜職務｜地址／電話｜期間｜服務人數／年齡｜離職原因｜工作內容':''} rows={field==='employmentHistory'?6:3} value={workerForm.resumeProfile[field]||''} onChange={event=>updateWorkerResume(field,event.target.value)}/>:<input lang={['birthDate','fatherBirthDate','motherBirthDate'].includes(field)?lang:undefined} type={['birthDate','fatherBirthDate','motherBirthDate'].includes(field)?'date':'text'} value={workerForm.resumeProfile[field]||''} onChange={event=>updateWorkerResume(field,event.target.value)}/>}</label>;
}
function WorkerResumeSections({ profile }) {
  const resume = profile && typeof profile === 'object' ? profile : {};
  const groups = WORKER_RESUME_GROUPS.map(group=>({...group,fields:group.fields.filter(([field])=>resumeFieldText(resume,field))})).filter(group=>group.fields.length);
  if (!groups.length) return <p className="resume-empty">尚未填寫履歷資料。</p>;
  return <div className="worker-resume-sections">{groups.map(group=><section className="worker-resume-section" key={group.title}><h3>{group.title}</h3><dl className="resume-fields">{group.fields.map(([field,label])=><div className={['education','languages','hobby','address','cookingSkills','applianceOptions','childcareSkills','experienceNewborn','experienceChildren','experienceElderly','experienceDisabled','employmentExperiences','overseasExperiences'].includes(field)?'resume-value-wide':''} key={field}><dt>{label}</dt><dd>{field==='languages'?formatLanguageLevels(resume.languageOptions,resume.languages):field==='overseasExperiences'||field==='employmentExperiences'?normalizeExperienceRows(resume,field,field==='overseasExperiences'?'overseasWorkDetails':'employmentHistory').filter(row=>row.workplace||row.period||row.title||row.content).map((row,index)=><div className="resume-experience-view" key={`${field}-view-${index}`}><strong>{index+1}. {row.workplace}</strong>{row.period&&<span>{row.period}</span>}{row.title&&<span>{row.title}</span>}{row.content&&<p>{row.content}</p>}</div>):resume[field]}</dd></div>)}</dl></section>)}</div>;
}

// 首頁按鈕落點：目標區塊就在同一頁（工作者的文件／程序、雇主的需求清單）時捲過去，
// 不再跳回本頁分頁按了沒反應（死按鈕）。
function scrollToHomeSection(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function MemberRoleHome({data,cases,requirements}) {
  const openTasks=(data.tasks||[]).filter(task=>task.status!=='done');
  if(data.role==='worker'){
    // 待補文件數只留指標這一處（下一步卡不再重複數字、也不再加警示句重講一次）。
    const needsCorrection=requirements.filter(workerNeedsUpload);
    const pendingReview=requirements.filter(item=>item.status==='submitted');
    return <section className="hr-member-card member-role-home"><div className="member-home-heading"><div><span className="orders-eyebrow">MY WORKSPACE</span><h2>我的案件與待辦</h2><p>先查看案件進度，以及需要補交或等待審核的文件。</p></div></div><div className="member-home-metrics"><article><strong>{cases.length}</strong><span>申辦案件</span></article><article><strong>{needsCorrection.length}</strong><span>待補必要文件</span></article><article><strong>{pendingReview.length}</strong><span>審核中</span></article></div>{cases.length?<div className="member-home-case-list">{cases.map(item=><article key={item.id}><div><strong>{item.case_number} · {item.employer_name}</strong><p>目前階段：{caseStageLabel(item.stage)} · {openTasks.filter(task=>Number(task.case_id)===Number(item.id)).length} 項待辦</p></div><button type="button" onClick={()=>scrollToHomeSection('worker-documents')}>查看進度</button></article>)}</div>:<p>目前沒有連結的申辦案件；文件及來台程序會在正式建立案件後顯示。</p>}<div className="member-home-actions"><button type="button" onClick={()=>scrollToHomeSection('worker-documents')}>查看必要文件與來台程序</button></div></section>;
  }
  if(data.role==='employer'){
    // 三併一：需求媒合進度＋下一步提示只留這張摘要卡，同一批需求只在下方「我的需求」
    // 清單列一次（進度在列上、人選展開即見），不再於摘要卡重列需求。
    const orders=data.jobOrders||[];
    const candidates=data.orderCandidates||[];
    const nominated=candidates.filter(item=>item.status==='proposed').length;
    const interviews=candidates.filter(item=>item.status==='scheduled').length;
    const hired=candidates.filter(item=>item.status==='passed').length;
    const task=workspaceTasks(data);
    return <section className="hr-member-card member-role-home"><div className="member-home-heading"><div><span className="orders-eyebrow">EMPLOYER WORKSPACE</span><h2>需求媒合進度</h2><p>{task.hint}</p></div><button type="button" onClick={()=>scrollToHomeSection('employer-orders')}>查看我的需求</button></div><div className="member-home-metrics"><article><strong>{orderProgressCounts(orders,data.orderAgencies,data.orderRoutes,candidates).active}</strong><span>進行中需求單</span></article><article><strong>{nominated}</strong><span>待查看指定</span></article><article><strong>{interviews}</strong><span>面試安排中</span></article><article><strong>{hired}</strong><span>已錄用</span></article></div><HrStartHelp role={data.role} /></section>;
  }
  return null;
}

function DocumentGuideMeta({ guide }) {
  return <div className="document-meta">
    {guide.agency&&<span><em>辦理單位</em>{guide.agency}</span>}
    {guide.time&&<span><em>預估時間</em>{guide.time}</span>}
    {guide.cost&&<span><em>費用</em>{guide.cost}</span>}
    {guide.tag&&<span className={`guide-tag tag-${guide.tag}`}>{guide.tag==='estimate'?'估計值，以公告為準':'官方公告可查證'}</span>}
    {guide.note&&<p>{guide.note}</p>}
  </div>;
}

function GuideTag({ tag }) {
  return tag?<span className={`guide-tag tag-${tag}`}>{tag==='estimate'?'估計值，以公告為準':'官方公告可查證'}</span>:null;
}

function WorkerStageDocuments({ workerName, caseItem, requirements, steps, acknowledgments, renderDocumentItem, onAcknowledge, onUploadFile }) {
  // 一次只展開一個階段；使用者沒操作過時，預設展開「剛進入畫面時」的目前階段，之後不會因為資料更新自動換階段。
  const [openKey, setOpenKey] = useState(null);
  const [busyKey, setBusyKey] = useState('');
  // 狀態篩選（與雇主／仲介的文件審核清單相同）：篩選時只列出符合的文件，並展開有符合文件的階段。
  // 「待補」合併篩選（第三輪第 8 項）：退回＋缺件一起看；有待補時預設就看待補，
  // 不再預設「全部」只展開目前階段、退回文件藏在舊階段找不到。
  const [filter, setFilter] = useState(() => (requirements.some(workerNeedsUpload) ? 'needsUpload' : 'all'));
  const [closedInFilter, setClosedInFilter] = useState({});
  const confirmed = new Map(acknowledgments.map(item => [item.ack_key, item.confirmed_at]));
  const statusCounts = { submitted: 0, returned: 0, missing: 0, approved: 0, needsUpload: 0 };
  requirements.forEach(item => { const group = workerDocumentGroup(item); if (group in statusCounts) statusCounts[group] += 1; if (workerNeedsUpload(item)) statusCounts.needsUpload += 1; });
  const filtered = filter !== 'all';
  const matchesFilter = item => !filtered || (filter === 'needsUpload' ? workerNeedsUpload(item) : workerDocumentGroup(item) === filter);
  const rows = WORKER_STAGES.map(stage => {
    const documents = requirements.filter(item => stageOfRequirement(item.name) === stage.key);
    const known = stage.steps.map(key => steps.find(item => item.step_key === key)).filter(Boolean);
    const extra = stage.fallback ? steps.filter(item => stageOfStep(item.step_key) === stage.key && !stage.steps.includes(item.step_key)) : [];
    const stageSteps = [...known, ...extra];
    const acks = stage.acks || [];
    const total = documents.length + stageSteps.length + acks.length;
    const done = documents.filter(item => !item.applicable || item.status === 'approved').length
      + stageSteps.filter(item => item.completed_on).length + acks.filter(item => confirmed.has(item.key)).length;
    return { stage, documents, stageSteps, acks, total, done };
  });
  const totalAll = rows.reduce((sum, row) => sum + row.total, 0);
  const doneAll = rows.reduce((sum, row) => sum + row.done, 0);
  const currentKey = (rows.find(row => row.total > 0 && row.done < row.total) || {}).stage?.key || '';
  const [initialKey] = useState(currentKey);
  const activeKey = openKey === null ? initialKey : openKey;
  const visibleRows = filtered ? rows.filter(row => row.documents.some(matchesFilter)) : rows;
  function changeFilter(key) { setFilter(key); setClosedInFilter({}); }
  function toggleStage(key) {
    if (filtered) setClosedInFilter(current => ({ ...current, [key]: !current[key] }));
    else setOpenKey(activeKey === key ? '' : key);
  }
  async function act(key, value) {
    if (!caseItem) return;
    setBusyKey(key);
    try { await onAcknowledge(caseItem.id, key, value); } finally { setBusyKey(''); }
  }
  return <div className="worker-case">
    <h3>{caseItem ? `${caseItem.case_number} · ${caseItem.employer_name}` : workerName}</h3>
    <div className="stage-overall"><div><strong>整體進度</strong><span>{doneAll}/{totalAll}</span></div><progress value={doneAll} max={totalAll || 1} /></div>
    {requirements.length > 0&&<div className="doc-filter-bar" role="group" aria-label="文件狀態篩選">
      {[['needsUpload', '待補'], ...DOCUMENT_STATUS_FILTERS].map(([key, label]) => <button type="button" key={key}
        className={`doc-filter${filter === key ? ' is-active' : ''}`}
        aria-pressed={filter === key} onClick={() => changeFilter(key)}>
        <span>{label}</span>{key !== 'all'&&<b>{statusCounts[key]}</b>}
      </button>)}
    </div>}
    {onUploadFile&&<HrDocumentBatchUpload items={requirements.filter(workerNeedsUpload)} onUpload={onUploadFile} />}
    {filtered && visibleRows.length === 0&&<p className="doc-review-empty">目前沒有符合的文件。</p>}
    <div className="stage-list">
      {visibleRows.map(({ stage, documents: allDocuments, stageSteps, acks, total, done }) => {
        const documents = allDocuments.filter(matchesFilter);
        const isOpen = filtered ? !closedInFilter[stage.key] : stage.key === activeKey;
        const isCurrent = stage.key === currentKey;
        return <section key={stage.key} className={`stage-card${isCurrent ? ' stage-current' : ''}${total > 0 && done === total ? ' stage-done' : ''}`}>
          <button type="button" className="stage-toggle" aria-expanded={isOpen} onClick={() => toggleStage(stage.key)}>
            <span className="stage-badge">{stage.key}</span>
            <span className="stage-heading"><strong>{stage.title}</strong>{stage.duration&&<small>{stage.duration}</small>}</span>
            {isCurrent&&<span className="stage-current-tag">目前階段</span>}
            {total > 0&&<span className="stage-count">{done}/{total}</span>}
            <ChevronDown size={18} aria-hidden="true" className="stage-chevron" />
          </button>
          {isOpen&&<div className="stage-body">
            <p className="stage-summary">{stage.summary}</p>
            {documents.length > 0&&<div className="stage-section"><h4>文件</h4>{documents.map(item => renderDocumentItem(item, DOCUMENT_GUIDE[item.name]))}</div>}
            {!filtered && stageSteps.length > 0&&<div className="stage-section"><h4>辦理進度</h4>{stageSteps.map(step => <div className="stage-step" key={step.step_key}>
              <div><strong>{step.label}</strong>{step.note&&<small>{step.note}</small>}</div>
              {step.completed_on&&<time>{String(step.completed_on).slice(0, 10)}</time>}
              <span className={`doc-status ${step.completed_on ? 'doc-approved' : step.started_on ? 'doc-submitted' : 'doc-missing'}`}>{step.completed_on ? '已完成' : step.started_on ? '進行中' : '尚未開始'}</span>
            </div>)}</div>}
            {!filtered && acks.length > 0&&<div className="stage-section"><h4>請你確認</h4>{!caseItem&&<p className="stage-empty">建立案件後才能確認以下項目。</p>}{acks.map(ack => {
              const when = confirmed.get(ack.key);
              return <div key={ack.key} className={`stage-ack${when ? ' is-confirmed' : ''}`}>
                <p>{ack.text}</p>
                {when ? <div className="stage-ack-done"><span className="stage-ack-check"><Check size={14} aria-hidden="true" />已確認</span><time>{String(when).slice(0, 10)}</time><button type="button" className="table-action" disabled={!caseItem || busyKey === ack.key} onClick={() => act(ack.key, false)}>取消確認</button></div>
                  : <button type="button" disabled={!caseItem || busyKey === ack.key} onClick={() => act(ack.key, true)}>我已確認</button>}
              </div>;
            })}</div>}
            {!filtered && (stage.tips || []).length > 0&&<div className="stage-section"><h4>注意事項</h4><ul className="stage-tips">{stage.tips.map((tip, index) => <li key={index}><span>{tip.text}</span><GuideTag tag={tip.tag} /></li>)}</ul></div>}
            {!filtered && (stage.info || []).length > 0&&<div className="stage-section"><h4>須知</h4>{stage.info.map((info, index) => <div className="stage-info" key={index}>{info.title&&<strong>{info.title}</strong>}<p>{info.text}</p><GuideTag tag={info.tag} /></div>)}</div>}
            {!filtered && total === 0 && !(stage.info || []).length && !(stage.tips || []).length&&<p className="stage-empty">此階段沒有需要你處理的項目。</p>}
          </div>}
        </section>;
      })}
    </div>
  </div>;
}

const TRAINING_LABELS = { not_scheduled: '未安排', scheduled: '已安排', in_progress: '訓練中', completed: '結訓（未取證）', certified: '結訓已取證' };
// 下拉選單的選項；舊資料的「已安排」只在目前就是這個狀態時才會出現。訓練只能往前，已結訓不能退回。
const TRAINING_OPTIONS = ['not_scheduled', 'in_progress', 'completed', 'certified'];

// 訓練中心工作區：與報名名單同一套資格與中心範圍（第 13 項），可勾選批次報名、更新訓練狀態。
// 名單分類：舊資料的「已安排」歸在「未安排」一起顯示。
const trainingGroup = status => (status === 'scheduled' ? 'not_scheduled' : status);
function TrainingCenterRoster({ roster, refresh }) {
  const [group, setGroup] = useState('not_scheduled');
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // 第 13 項：名單上直接勾選、批次報名進班（與學員報名同一套資格與中心範圍）。
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState('');
  const [selected, setSelected] = useState([]);
  const [enrolling, setEnrolling] = useState(false);
  const loadClasses = async () => {
    try {
      const response = await fetch('/api/hr/training-center', { cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (response.ok) setClasses(body.classes || []);
    } catch { /* 班別讀不到時批次報名停用，不影響名單 */ }
  };
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 掛載時載入本中心班別供批次報名，需在 effect 內更新 state
  useEffect(() => { void loadClasses(); }, []);
  async function setStatus(worker, status) {
    setBusyId(worker.id); setError('');
    try {
      const response = await fetch(`/api/hr/agency-workers/${worker.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'status', workflowType: 'training', status }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '儲存失敗，請稍後再試。');
      await refresh();
    } catch (err) { setError(err.message); }
    finally { setBusyId(null); }
  }
  async function enrollSelected() {
    if (!classId || !selected.length) return;
    setEnrolling(true); setError(''); setNotice('');
    try {
      const response = await fetch('/api/hr/training-center', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resource: 'enrollment', classId, workerIds: selected }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '報名失敗，請稍後再試。');
      const missing = (body.missingByWorker || []).filter(item => item.missingDocuments.length);
      setNotice(missing.length
        ? `已報名 ${body.enrolled?.length || 0} 位工作者。其中 ${missing.length} 位尚缺必要文件，待補清單會持續顯示在名單上。`
        : `已報名 ${body.enrolled?.length || 0} 位工作者`);
      setSelected([]);
      await Promise.all([refresh(), loadClasses()]);
    } catch (err) { setError(err.message); }
    finally { setEnrolling(false); }
  }
  const toggleSelected = id => setSelected(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  const counts = Object.fromEntries(TRAINING_OPTIONS.map(value => [value, roster.filter(worker => trainingGroup(worker.training_status) === value).length]));
  const visible = roster.filter(worker => trainingGroup(worker.training_status) === group);
  return <section className="hr-member-card tc-roster-card">
    <h2>訓練安排</h2>
    <p>這份名單與學員報名使用同一套資格與中心範圍：所有工作者皆可報名，缺必要文件會持續顯示待補清單、不擋報名；正在其他訓練中心班別受訓者不會出現在這裡。勾選工作者後，選班別即可一次批次報名進班。</p>
    <p>尚未報名班別的工作者，請用下拉選單手動更新訓練狀態；報名班別後會自動判斷。</p>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div className="tc-roster-enroll">
      <label>報名到班別
        <select aria-label="報名到班別" value={classId} onChange={event => setClassId(event.target.value)}>
          <option value="">請選擇班別</option>
          {classes.map(cls => <option key={cls.id} value={cls.id}>{`${cls.name}（${String(cls.training_start_date).slice(0, 10)} 開課）`}</option>)}
        </select>
      </label>
      <button type="button" disabled={enrolling || !classId || !selected.length} onClick={() => void enrollSelected()}>{`批次報名（已選 ${selected.length} 位）`}</button>
      {!classes.length && <small>尚無班別，請先到「班別」建立班別。</small>}
    </div>
    <div role="group" aria-label="訓練狀態分類" className="doc-filter-bar order-filter-bar">
      {TRAINING_OPTIONS.map(value => <button key={value} type="button" aria-pressed={group === value} className={`doc-filter${group === value ? ' is-active' : ''}`} onClick={() => setGroup(value)}><span>{TRAINING_LABELS[value]}</span> <b>{counts[value]}</b></button>)}
    </div>
    {roster.length ? (visible.length ? <div className="tc-roster-wrap"><table className="tc-roster">
      <thead><tr><th align="left">勾選</th><th align="left">工作者</th><th align="left">職類</th><th align="left">菲律賓仲介</th><th align="left">必要文件</th><th align="left">訓練狀態</th><th align="left">更新狀態</th></tr></thead>
      <tbody>{visible.map(worker => <tr key={worker.id}>
        <td><span className="tc-label">勾選報名</span><input type="checkbox" aria-label={`勾選 ${worker.name} 報名`} checked={selected.includes(worker.id)} onChange={() => toggleSelected(worker.id)} /></td>
        <td className="tc-name">{worker.name}</td>
        <td><span className="tc-label">職類</span><span>{worker.job_preference || '—'}</span></td>
        <td><span className="tc-label">菲律賓仲介</span><span>{worker.agency_name || '—'}</span></td>
        <td><span className="tc-label">必要文件</span><span>{worker.documents_ready ? '初審已通過' : '初審未通過'}{worker.missing_documents?.length > 0 && <><br /><small>{`待補：${worker.missing_documents.join('、')}`}</small></>}</span></td>
        <td><span className="tc-label">訓練狀態</span><span>{TRAINING_LABELS[worker.training_status] || worker.training_status}</span></td>
        <td><span className="tc-label">更新狀態</span><select aria-label={`${worker.name} 訓練狀態`} value={worker.training_status} disabled={busyId === worker.id || !worker.documents_ready || worker.training_status_auto} title={worker.training_status_auto ? '已報名班別，訓練狀態依訓練結束日與取證情況自動判斷' : undefined}
          onChange={event => { if (event.target.value !== worker.training_status) void setStatus(worker, event.target.value); }}>
          {(TRAINING_OPTIONS.includes(worker.training_status) ? TRAINING_OPTIONS : [worker.training_status, ...TRAINING_OPTIONS]).map(value => <option key={value} value={value}>{TRAINING_LABELS[value] || value}</option>)}
        </select></td>
      </tr>)}</tbody>
    </table></div> : <p>這個分類目前沒有工作者。</p>) : <p>目前沒有可安排訓練的工作者。</p>}
  </section>;
}

// 分頁網址（/hr/documents、/hr/matching/new…）只在同一頁內更換網址列，不換頁。
// 換頁會載入另一個伺服器頁面，整個會員頁被重建，每次都會先出現「載入中」再重新抓資料。
function setWorkspaceUrl(path, { replace = false } = {}) {
  if (typeof window === 'undefined' || window.location.pathname === path) return;
  window.history[replace ? 'replaceState' : 'pushState'](null, '', path);
}

export default function HrMemberPortal({ actor }) {
  const { lang, setLang } = useLanguage();
  const pathname = usePathname();
  const isEmployerOrderCreatePage = pathname === '/hr/matching/new';
  // 挑選區子頁面：/hr/matching/pick/<需求單編號>。只在需求單的挑選階段，由需求單上的「挑選人選」按鈕進入。
  const employerPickOrderId = /^\/hr\/matching\/pick\/(\d+)\/?$/.exec(pathname || '')?.[1];
  const isEmployerOrderPickPage = employerPickOrderId !== undefined;
  const isEmployerSubPage = isEmployerOrderCreatePage || isEmployerOrderPickPage;
  // 每個分頁都有網址（/hr/process、/hr/chat…，對照表在 hr-workspace-routes.js）；認不得的網址當成今天要推。
  const pathTab = workspaceTabFromPath(pathname) || 'start';
  const [activeWorkspaceTab,setActiveWorkspaceTab]=useState(pathTab);
  // 網址變了（瀏覽器上一頁／下一頁、從子頁面返回）就讓分頁跟著網址走。在 render 時比對上一次的網址，不必等 effect。
  const [syncedPathTab,setSyncedPathTab]=useState(pathTab);
  if (syncedPathTab !== pathTab) { setSyncedPathTab(pathTab); setActiveWorkspaceTab(pathTab); }
  const [data, setData] = useState(null);
  // 分頁變了（點選單、首頁按鈕、提醒鈴鐺）就更新網址列：重新整理、分享連結、按上一頁都回到同一個分頁。
  useEffect(() => {
    if ((workspaceTabFromPath(window.location.pathname) || 'start') === activeWorkspaceTab) return;
    setWorkspaceUrl(workspacePathForTab(activeWorkspaceTab));
  }, [activeWorkspaceTab]);
  // 主導航 4–5 項（workspaceTabsFor），其餘既有分頁收進「更多」（workspaceMoreTabsFor）。
  const visibleWorkspaceTabs = data ? workspaceTabsFor({ role: data.role, agencyType: data.agencyType }) : null;
  const moreWorkspaceTabs = data ? workspaceMoreTabsFor({ role: data.role, isAgencyAdmin: data.isAgencyAdmin }) : [];
  const contentWorkspaceTabs = data ? workspaceContentTabsFor({ role: data.role, agencyType: data.agencyType, isAgencyAdmin: data.isAgencyAdmin }) : null;
  // 舊網址／舊分頁值先映射到現在承載該內容的分頁（resolveWorkspaceTab）；這個會員看不到的
  // 分頁（例如工作者打開 /hr/matching、非機構管理者打開 /hr/audit-log）改回主導航第一項。
  useEffect(() => {
    if (!data || !contentWorkspaceTabs?.length) return;
    const resolved = resolveWorkspaceTab(activeWorkspaceTab, { role: data.role });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 依角色把舊分頁值同步成現在的分頁，需在 effect 內更新 state
    if (resolved !== activeWorkspaceTab) setActiveWorkspaceTab(resolved);
    else if (!contentWorkspaceTabs.includes(activeWorkspaceTab)) setActiveWorkspaceTab(visibleWorkspaceTabs[0]);
    // contentWorkspaceTabs／visibleWorkspaceTabs 由 data 推導，data 變了就會重跑。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, activeWorkspaceTab]);
  const [error, setError] = useState('');
  const [withdrawing, setWithdrawing] = useState(null);
  const [interviewDraft, setInterviewDraft] = useState(null);
  const [interviewSaving, setInterviewSaving] = useState(false);
  // 批次排面試（第 15 項）：勾選多位人選＋同一時間，逐筆回報成功／撞期。
  const [batchInterviewIds, setBatchInterviewIds] = useState({});
  const [batchInterviewAt, setBatchInterviewAt] = useState('');
  const [batchInterviewSaving, setBatchInterviewSaving] = useState(false);
  const [batchInterviewResults, setBatchInterviewResults] = useState([]);
  const [operationMessage,setOperationMessage]=useState('');
  const [openProcessCases,setOpenProcessCases]=useState({});
  const [processCaseQuery,setProcessCaseQuery]=useListMemoryState('member-process-cases','');
  // 操作結果固定在畫面上方（hr-portal-toast）；成功訊息 6 秒後自動收起，錯誤訊息留到使用者關閉或下一次操作。
  useEffect(()=>{if(!operationMessage)return undefined;const timer=setTimeout(()=>setOperationMessage(''),6000);return()=>clearTimeout(timer);},[operationMessage]);
  const [returnDocument,setReturnDocument]=useState(null);
  const [returnReason,setReturnReason]=useState('');
  const [returnError,setReturnError]=useState('');
  const [reviewSaving,setReviewSaving]=useState(false);
  const [batchApproveIds,setBatchApproveIds]=useState({});
  const [requestedRole, setRequestedRole] = useState('worker');
  const [requestedAgencyId, setRequestedAgencyId] = useState('');
  const [requestedAgencyType, setRequestedAgencyType] = useState('taiwan');
  // 仲介申請附的資料：聯絡電話，以及「找不到我的公司」時要新增的仲介公司資料。
  const [applyPhone, setApplyPhone] = useState('');
  const [newAgencyMode, setNewAgencyMode] = useState(false);
  const [newAgencyName, setNewAgencyName] = useState('');
  const [newAgencyBizId, setNewAgencyBizId] = useState('');
  const [newAgencyLicense, setNewAgencyLicense] = useState('');
  const [supplementSaving, setSupplementSaving] = useState(false);
  const [supplementDone, setSupplementDone] = useState(false);
  useEffect(() => {
    const info = data?.requestedInfo;
    if (!info) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 與伺服器資料同步（等待審核頁載入已送出的申請資料），需在 effect 內更新 state
    setApplyPhone(info.phone || '');
    setNewAgencyName(info.newAgency?.name || '');
    setNewAgencyBizId(info.newAgency?.businessId || '');
    setNewAgencyLicense(info.newAgency?.licenseNo || '');
  }, [data?.requestedInfo]);
  const [requesting, setRequesting] = useState(false);
  const [requestSubmitted, setRequestSubmitted] = useState(false);
  const [agencyMissing, setAgencyMissing] = useState(false);
  const agencySelectRef = useRef(null);
  const [reviewCheck, setReviewCheck] = useState({ state: 'idle', at: '' });
  const [progressWorker, setProgressWorker] = useState(null);
  const [docFocus, setDocFocus] = useState(null); // 今天要推文件列的落點定位（工作者＋篩選）
  const [profileWorker, setProfileWorker] = useState(null);
  const [workerToDelete, setWorkerToDelete] = useState(null);
  const [deleteWorkerError, setDeleteWorkerError] = useState('');
  const [editingWorker, setEditingWorker] = useState(null);
  const [workerEditorOpen, setWorkerEditorOpen] = useState(false);
  const [photoCropFile, setPhotoCropFile] = useState(null);
  const [editingEmployer, setEditingEmployer] = useState(null);
  const [workerForm, setWorkerForm] = useState(blankWorkerForm);
  const [workerDraftRestored, setWorkerDraftRestored] = useState(false);
  const workerFormInitialRef = useRef(null); // 開啟當下的表單快照，未儲存提醒比對用
  const workerDraftKey = `member-worker-new-${data?.agencyId || data?.role || 'agency'}`;
  const [employerForm, setEmployerForm] = useState({ name: '', employerType: 'home_care', contactName: '', phone: '', email: '', address: '', notes: '', employerProfile: cleanEmployerProfile({}) });
  const [workerSaving, setWorkerSaving] = useState(false);
  const [resumePdfLoading, setResumePdfLoading] = useState(false);
  const [resumePhotoLoading, setResumePhotoLoading] = useState(false);
  const [resumeViewPhoto,setResumeViewPhoto]=useState('');
  const [resumeImporting, setResumeImporting] = useState(false);
  const [resumeImportMessage, setResumeImportMessage] = useState('');
  const [employerSaving, setEmployerSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [stepSaving, setStepSaving] = useState('');
  const [orderForm,setOrderForm]=useState({jobType:'家庭看護',headcount:1,description:'',expectedStartDate:'',brokerMemberId:'',monthlySalary:'',workMonths:'',workDays:'',issueDate:'',careRecipient:{...EMPTY_CARE_RECIPIENT}});
  const [orderEditForm,setOrderEditForm]=useState({jobType:'',headcount:1,description:'',expectedStartDate:'',brokerMemberId:'',monthlySalary:'',workMonths:'',workDays:'',issueDate:'',careRecipient:{...EMPTY_CARE_RECIPIENT}});
  const [orderSubmitting,setOrderSubmitting]=useState(false);
  const [orderFormError,setOrderFormError]=useState(null);
  const [editingOrderId,setEditingOrderId]=useState(null);
  // 預設「進行中」：已取消／已錄用額滿的需求單不出現在需求與配對，選篩選才查。
  // key 換版，避免舊記憶的「全部」讓預設失效。
  const [orderProgressFilter,setOrderProgressFilter]=useListMemoryState('member-employer-orders-progress-v2','active');
  const [employerOrderQuery,setEmployerOrderQuery]=useListMemoryState('member-employer-orders-search','');
  const [collapsedOrders,setCollapsedOrders]=useState({}); // 預設全部收合：只有明確設為 false 的才展開
  const [actEmployerId,setActEmployerId]=useState(''); // 台灣仲介代雇主操作：目前選定的所屬雇主
  const [actShowLog,setActShowLog]=useState(false);
  const workerEditorDialogRef=useRef(null);
  const deleteWorkerDialogRef=useRef(null);
  const profileDialogRef=useRef(null);
  const progressDialogRef=useRef(null);
  const reviewDialogRef=useRef(null);
  const handleWorkerEditorKeyDown=useHrDialog(workerEditorDialogRef,()=>{void requestCloseWorkerEditor()});
  const handleDeleteWorkerKeyDown=useHrDialog(deleteWorkerDialogRef,()=>{setWorkerToDelete(null);setDeleteWorkerError('')});
  const handleProfileKeyDown=useHrDialog(profileDialogRef,()=>setProfileWorker(null));
  const handleProgressKeyDown=useHrDialog(progressDialogRef,()=>setProgressWorker(null));
  // 錄用／未錄用改用站內確認框：window.confirm 在部分內嵌瀏覽器會直接當成取消，按了錄用沒有反應。
  const [decisionDraft,setDecisionDraft]=useState(null); // { candidate, status: 'passed' | 'rejected', order }
  const [decisionSaving,setDecisionSaving]=useState(false);
  const decisionDialogRef=useRef(null);
  const handleDecisionKeyDown=useHrDialog(decisionDialogRef,()=>{if(!decisionSaving)setDecisionDraft(null)});
  const handleReviewDialogKeyDown=useHrDialog(reviewDialogRef,()=>{setReturnDocument(null);setReturnError('')});
  const olderSubs = useOlderSubmissions();
  useEffect(() => {
    let active = true;
    fetchHrJson('/api/hr').then(({ notModified, body, response }) => {
      if (notModified) return;
      if (!response.ok) throw new Error(body.error || '無法讀取會員資料');
      if (active) setData(body);
    }).catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, []);

  // 頁面開著（或手機從背景切回來）時自動同步：管理員刪除需求單、仲介更新進度後，
  // 不必手動重新整理就會看到最新資料。只在資料真的有變才更新畫面。
  const portalRole = data?.role;
  useEffect(() => {
    if (!portalRole || portalRole === 'pending') return undefined;
    let alive = true;
    let busy = false;
    async function sync() {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        // ETag/304（第 14 項）：沒變回 304 空 body，不再下載整包再比對字串。
        const { notModified, body, response } = await fetchHrJson('/api/hr');
        if (!response.ok || notModified || !alive) return;
        setData(body);
        setProgressWorker(current => current ? (body.workers?.find(item => Number(item.id) === Number(current.id)) || null) : current);
      } catch { /* 背景同步失敗就等下一次，不打擾使用者 */ }
      finally { busy = false; }
    }
    void sync();
    const timer = setInterval(sync, 60000);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('focus', sync);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('focus', sync);
    };
  }, [portalRole]);

  // 聊天案件面板跳轉（第三輪第 14 項）：工作者進度／文件審核切到本來就看得到
  // 的分頁並定位（工作者的文件／程序併在下一步，由 resolveWorkspaceTab 映射）；
  // 案件抽屜是管理員專屬，成員端不處理。入口由聊天 API 依角色給。
  useEffect(() => {
    if (!portalRole) return undefined;
    const openCaseTarget = event => {
      const { action, caseId, workerId } = event.detail || {};
      if (action === 'documentReview') {
        if (workerId != null) setDocFocus({ workerId, docFilter: 'submitted', key: Date.now() });
        setActiveWorkspaceTab(resolveWorkspaceTab('documents', { role: portalRole }));
      } else if (action === 'workerProgress') {
        if (caseId != null) setOpenProcessCases(current => ({ ...current, [caseId]: true }));
        setActiveWorkspaceTab(resolveWorkspaceTab('process', { role: portalRole }));
      }
    };
    window.addEventListener('hr:open-case-target', openCaseTarget);
    return () => window.removeEventListener('hr:open-case-target', openCaseTarget);
  }, [portalRole]);

  useEffect(() => {
    if (data?.role !== 'pending' || !data.pendingApproval || !data.requestedRole) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
    setRequestedRole(data.requestedRole);
    setRequestedAgencyId(String(data.requestedAgencyId || ''));
    if (data.requestedAgencyType) setRequestedAgencyType(data.requestedAgencyType);
  }, [data?.role, data?.pendingApproval, data?.requestedRole, data?.requestedAgencyId, data?.requestedAgencyType]);

  const profileWorkerId=profileWorker?.id;
  const firstWorkerId=data?.role==='worker'?data.workers?.[0]?.id:null;
  useEffect(()=>{
    const workerId=profileWorkerId||firstWorkerId;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
    if(!workerId){setResumeViewPhoto('');return;}
    let active=true;fetch(`/api/hr/workers/${workerId}/resume-photo`,{cache:'no-store'}).then(async response=>response.ok?(await response.json()).photoDataUrl||'':'').then(photo=>{if(active)setResumeViewPhoto(photo);}).catch(()=>{if(active)setResumeViewPhoto('');});
    return()=>{active=false;};
  },[profileWorkerId,firstWorkerId]);

  useEffect(() => {
    if (data?.role !== 'agency' || data?.agencyType !== 'philippines') return;
    const savedPreference = localStorage.getItem('hr-language:philippines-agency');
    setLang(isSupportedLanguage(savedPreference) ? savedPreference : 'en', { persist: false });
  }, [data?.role, data?.agencyType, setLang]);

  // 語言偏好存 member 跨裝置（第 8 項）：伺服器有存過就以它為準（只套用、不回寫）。
  const preferredLanguage = data?.actor?.preferredLanguage;
  useEffect(() => {
    if (isSupportedLanguage(preferredLanguage)) setLang(preferredLanguage, { server: false });
  }, [preferredLanguage, setLang]);

  // 回到此分頁／視窗時自動更新資料；有彈窗、編輯中或儲存中時略過，避免覆蓋使用者正在處理的內容。
  useAutoRefresh(refresh, {
    shouldSkip: () => Boolean(withdrawing != null || editingEmployer || editingOrderId || uploading || stepSaving || workerSaving || employerSaving || orderSubmitting || reviewSaving || requesting || resumeImporting || resumePdfLoading || resumePhotoLoading),
  });

  async function refresh() {
    const { notModified, body, response } = await fetchHrJson('/api/hr');
    if (notModified) return data;
    if (!response.ok) throw new Error(body.error || '無法讀取會員資料');
    setData(body);
    if (progressWorker) setProgressWorker(body.workers.find(item => Number(item.id) === Number(progressWorker.id)) || null);
    return body;
  }
  // 草稿保存（第三輪第 15 項）：只存「新增工作者」，編輯既有工作者不存
  // （避免舊草稿蓋掉別人剛更新的資料）；照片不進草稿（sanitizeDraft 剔除）。
  useEffect(() => {
    if (!workerEditorOpen || editingWorker) return;
    if (formChanged(workerForm, blankWorkerForm())) writeFormDraft(workerDraftKey, workerForm);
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
  async function beginWorkerEdit(item = null) {
    setEditingWorker(item);
    setWorkerEditorOpen(true);
    // 新增：先還原未送出的草稿（沒有草稿就是空白表單，國籍預設菲律賓）。
    const draft = item ? null : readFormDraft(workerDraftKey);
    const initialForm = item ? { name:item.name||'', nationality:item.nationality||'', phone:item.phone||'', email:item.email||'', jobPreference:item.job_preference||'', notes:item.notes||'', resumeProfile:{...EMPTY_WORKER_RESUME,...(item.resume_profile||{})} } : draft ? { ...blankWorkerForm(), ...draft, resumeProfile:{...EMPTY_WORKER_RESUME,...(draft.resumeProfile||{}),photoDataUrl:''} } : blankWorkerForm();
    setWorkerDraftRestored(Boolean(draft));
    // 未儲存比對基準：編輯比對開啟當下資料；新增比對空白表單（還原的草稿也算未儲存）。
    workerFormInitialRef.current = item ? initialForm : blankWorkerForm();
    setWorkerForm(initialForm);
    if(item?.id){setResumePhotoLoading(true);try{const response=await fetch(`/api/hr/workers/${item.id}/resume-photo`,{cache:'no-store'});if(response.ok){const body=await response.json();setWorkerForm(current=>({...current,resumeProfile:{...current.resumeProfile,photoDataUrl:body.photoDataUrl||''}}));}}catch{}finally{setResumePhotoLoading(false);}}
  }
  function updateWorkerResume(field,value) { setWorkerForm(current=>({...current,resumeProfile:{...current.resumeProfile,[field]:value}})); }
  async function importWorkerResumePdf(event) {
    const input=event.currentTarget,file=input.files?.[0];if(!file)return;
    setResumeImportMessage('');
    setResumeImporting(true);
    try{
      const {topLevel,parsed,importedPhoto,textSource}=await parseResumePdf(file);
      setWorkerForm(current=>({...current,...topLevel,resumeProfile:{...current.resumeProfile,...parsed}}));
      if(importedPhoto)setPhotoCropFile(importedPhoto);
      setResumeImportMessage(resumeImportDoneText({importedPhoto,textSource},lang));
    }catch(error){setResumeImportMessage(resumeImportErrorText(error,lang));}
    finally{setResumeImporting(false);input.value='';}
  }
  function uploadWorkerPhoto(event) {
    const input=event.currentTarget,file=input.files?.[0];if(!file)return;
    const photoError=photoFileError(file);
    if(photoError){setError(photoError);input.value='';return;}
    setError('');
    setPhotoCropFile(file);
    input.value='';
  }
  async function downloadWorkerResume(worker) {
    setResumePdfLoading(true);
    try {await downloadWorkerResumePdf(worker,lang);}
    catch (err) { setError(err.message||'履歷 PDF 產生失敗。'); }
    finally { setResumePdfLoading(false); }
  }
  function beginEmployerEdit(item) {
    setEditingEmployer(item);
    setEmployerForm({ name:item.name||'', employerType:item.employer_type||'other', contactName:item.contact_name||'', phone:item.phone||'', email:item.email||'', address:item.address||'', notes:item.notes||'', employerProfile:cleanEmployerProfile(item.employer_profile) });
    window.setTimeout(()=>document.getElementById('employer-edit-form')?.scrollIntoView({behavior:'smooth',block:'start'}),50);
  }
  async function saveEmployer(event) {
    event.preventDefault(); setError('');
    const profileError=employerRecordError({employerType:employerForm.employerType,phone:employerForm.phone,address:employerForm.address,profile:employerForm.employerProfile});
    if(profileError){setError(profileError);return;}
    setEmployerSaving(true);
    try {
      const response=await fetch('/api/hr',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'employer',id:editingEmployer.id,...employerForm})});
      const body=await response.json(); if(!response.ok)throw new Error(body.error||'儲存雇主資料失敗');
      setEditingEmployer(null); setOperationMessage('雇主資料已更新。'); await refresh();
    } catch(err){setError(err.message);} finally{setEmployerSaving(false);}
  }
  async function saveWorker(event) {
    event.preventDefault(); setWorkerSaving(true); setError('');
    try {
      const response = await fetch('/api/hr', { method: editingWorker ? 'PATCH' : 'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ type:'worker', ...(editingWorker ? {id:editingWorker.id} : {}), ...workerForm }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error || '儲存工作者資料失敗');
      setResumeViewPhoto(workerForm.resumeProfile.photoDataUrl||'');
      setOperationMessage(editingWorker?'工作者資料已更新。':'已新增工作者。');
      if (!editingWorker) clearFormDraft(workerDraftKey); // 送出成功清除草稿
      setEditingWorker(null); setWorkerEditorOpen(false); setWorkerDraftRestored(false); await refresh();
    } catch (err) { setError(err.message); } finally { setWorkerSaving(false); }
  }
  async function toggleWorker(item) {
    const response = await fetch('/api/hr', { method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify({type:'worker',id:item.id,active:item.status!=='active'}) });
    const body = await response.json(); if (!response.ok) { setError(body.error || '更新工作者狀態失敗'); return; } setOperationMessage('工作者狀態已更新。'); await refresh();
  }
  async function deleteWorker(item) {
    setWorkerToDelete(item);
    setDeleteWorkerError('');
  }
  async function confirmDeleteWorker() {
    if (!workerToDelete) return;
    try {
      const response=await fetch(`/api/hr?id=${workerToDelete.id}`,{method:'DELETE'}); const body=await response.json();
      if (!response.ok) { setDeleteWorkerError(body.error || '移除工作者失敗'); return; }
      setWorkerToDelete(null); setDeleteWorkerError(''); setError(''); setOperationMessage('已從仲介移除工作者。'); await refresh();
    } catch { setDeleteWorkerError('移除失敗，請確認網路連線後再試。'); }
  }
  // 單檔上傳（多檔上傳逐檔也走這支，同一支 API、同一套權限）；回傳是否成功。
  async function uploadDocumentFile(file, requirement) {
    if (!file || file.size <= 0 || file.size > 10 * 1024 * 1024) { setError('文件大小需介於 1 byte 到 10 MB。'); return false; }
    const form = new FormData(); form.set('requirementId',String(requirement.id)); form.set('file',file);
    const response = await fetch('/api/hr/documents',{method:'POST',body:form}); const body=await response.json().catch(()=>({}));
    if (!response.ok) throw new Error(body.error || '文件上傳失敗');
    return true;
  }
  async function uploadDocument(event, requirement) {
    event.preventDefault(); const formElement=event.currentTarget; setUploading(true); setError('');
    try {
      const form = new FormData(formElement);
      // 選檔案與拍照上傳是兩個 file 欄位，取有選到檔案的那個。
      const picked = form.getAll('file').find(file => file && file.size > 0);
      if (!picked) { setError('請先選擇檔案或拍照上傳。'); return; }
      const note = String(form.get('note') || '');
      const uploadForm = new FormData(); uploadForm.set('requirementId',String(requirement.id)); uploadForm.set('file',picked); if (note) uploadForm.set('note',note);
      if (picked.size > 10 * 1024 * 1024) { setError('文件大小需介於 1 byte 到 10 MB。'); return; }
      const response = await fetch('/api/hr/documents',{method:'POST',body:uploadForm}); const body=await response.json();
      if (!response.ok) throw new Error(body.error || '文件上傳失敗');
      formElement.reset(); setOperationMessage(`「${requirement.name}」已上傳，已送交審核。`); await refresh();
    } catch(err) { setError(err.message); } finally { setUploading(false); }
  }
  // 多檔上傳逐檔呼叫；全部完成後由元件清掉成功列，這裡負責刷新與訊息。
  async function uploadDocumentBatch(file, requirement) {
    setError('');
    try {
      const ok = await uploadDocumentFile(file, requirement);
      if (ok) { setOperationMessage(`「${requirement.name}」已上傳，已送交審核。`); await refresh(); }
      return ok;
    } catch(err) { setError(err.message); return false; }
  }
  async function acknowledge(caseId, key, confirmed) {
    const response=await fetch('/api/hr',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'worker-acknowledge',caseId,key,confirmed})});
    const body=await response.json().catch(()=>({})); if(!response.ok){setError(body.error||'確認失敗');return;} await refresh();
  }
  async function setApplicability(requirement) {
    const response=await fetch('/api/hr',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'requirement-applicability',requirementId:requirement.id,applicable:!requirement.applicable})});
    const body=await response.json(); if(!response.ok){setError(body.error||'更新文件適用狀態失敗');return;} setOperationMessage('文件適用狀態已更新。'); await refresh();
  }
  async function reviewDocument(requirement, decision) {
    if(decision==='returned'){
      setReturnDocument(requirement);
      setReturnReason('');
      setReturnError('');
      return;
    }
    await submitDocumentReview(requirement,decision,'');
  }
  async function submitDocumentReview(requirement,decision,reason) {
    setReviewSaving(true);
    try {
      const response=await fetch('/api/hr',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'review',submissionId:requirement.latest_submission_id,decision,reason})});
      const body=await response.json();
      if(!response.ok)throw new Error(body.error||'文件審核失敗');
      setReturnDocument(null);setReturnReason('');setReturnError('');
      setOperationMessage(decision==='returned'?'已退回文件並通知工作者補件。':'文件已核准。');
      await refresh();
    } catch(err) {
      if(decision==='returned')setReturnError(err.message);
      else setError(err.message);
    } finally {setReviewSaving(false);}
  }
  // 批次審核（第 10 項）：一次打後端 review-batch；核准限預檢通過，退回不限。失敗的留在勾選清單。
  async function batchReviewDocuments(decision,reason='') {
    const selected=(data.requirements||[]).filter(item=>batchApproveIds[item.id]&&canBatchReview(item));
    const targets=decision==='approved'?selected.filter(canBatchApprove):selected;
    if(!targets.length||reviewSaving)return false;
    setReviewSaving(true); setError('');
    try{
      const {done,failedIds}=await reviewBatchRequest(targets,decision,reason);
      setBatchApproveIds(Object.fromEntries(selected.filter(item=>!targets.includes(item)||failedIds.includes(item.id)).map(item=>[item.id,true])));
      if(done)setOperationMessage(decision==='approved'?`已批次核准 ${done} 份文件。`:`已批次退回 ${done} 份文件。`);
      await refresh();
      return !failedIds.length;
    }catch(err){ setError(err.message); return false; }
    finally{ setReviewSaving(false); }
  }
  const batchApproveDocuments=()=>batchReviewDocuments('approved');
  const batchReturnDocuments=reason=>batchReviewDocuments('returned',reason);
  async function submitDocumentReturn(event) {
    event.preventDefault();
    const reason=returnReason.trim();
    if(!reason){setReturnError('請填寫補件原因。');return;}
    await submitDocumentReview(returnDocument,'returned',reason);
  }
  async function saveApplicationStep(event, step) {
    event.preventDefault(); const form=new FormData(event.currentTarget);setStepSaving(`${step.case_id}:${step.step_key}`);setError('');
    try {const response=await fetch('/api/hr',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'application-step',caseId:step.case_id,stepKey:step.step_key,startedOn:form.get('startedOn'),completedOn:form.get('completedOn'),note:form.get('note'),detail:form.get('detail')??undefined})});const body=await response.json();if(!response.ok)throw new Error(body.error||'儲存申請程序失敗');setOperationMessage('申請程序已儲存。');await refresh();}
    catch(err){setError(err.message);}finally{setStepSaving('');}
  }
  // 多步一次儲存（第三輪第 9 項）：同案件勾選多步套同一日期，application-steps API 整批驗證。
  async function saveApplicationSteps(entries) {
    if(!entries.length)return false;
    const caseId=entries[0].step.case_id;
    setStepSaving(`batch:${caseId}`);setError('');
    try {
      const response=await fetch('/api/hr',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'application-steps',caseId,steps:entries.map(entry=>({stepKey:entry.stepKey,startedOn:entry.startedOn,completedOn:entry.completedOn,note:entry.note,detail:entry.detail}))})});
      const body=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(body.error||'儲存申請程序失敗');
      setOperationMessage(`已一次儲存 ${body.updated||entries.length} 個步驟。`);await refresh();return true;
    } catch(err) { setError(err.message); return false; } finally { setStepSaving(''); }
  }
  async function updateCaseStatus(item,status) {
    const response=await fetch('/api/hr',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'case',id:item.id,status,expectedStartDate:item.expected_start_date?String(item.expected_start_date).slice(0,10):'',notes:item.notes||''})});
    const body=await response.json(); if(!response.ok){setError(body.error||'更新案件狀態失敗');return;} setOperationMessage('案件狀態已更新。'); await refresh();
  }
  async function submitWorkflow(payload, successMessage='', method='POST', options={}) {
    setError('');setOperationMessage('');try{const response=await fetch('/api/hr',{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const body=await response.json();if(!response.ok)throw new Error(body.error||'送出失敗');if(successMessage)setOperationMessage(successMessage);else if(payload.type==='job-order')setOperationMessage('需求單已建立並送交所屬仲介。');else if(payload.type==='job-order-update')setOperationMessage('需求單已更新。');else if(payload.type==='job-order-employer-candidate')setOperationMessage('已挑選人選，接著可安排面試。');else if(payload.type==='job-order-candidate')setOperationMessage('已送出指定人選。');
      else if(Array.isArray(body.results))setOperationMessage(`批次處理完成：成功 ${body.succeeded} 位${body.failed?`，失敗 ${body.failed} 位（原因見下方）`:''}。`);await refresh();return body;}catch(err){setError(err.message);options.onError?.(err.message);return null;}
  }
  function editOrder(order){const dispatch=data.orderAgencies.find(item=>Number(item.job_order_id)===Number(order.id));setOrderEditForm({jobType:order.job_type,headcount:order.headcount,monthlySalary:order.monthly_salary?String(order.monthly_salary):'',workMonths:order.work_months!=null?String(order.work_months):'',workDays:order.work_days!=null?String(order.work_days):'',issueDate:order.issue_date?String(order.issue_date).slice(0,10):'',careRecipient:{...EMPTY_CARE_RECIPIENT,...(order.care_recipient||{})},description:order.description||'',expectedStartDate:order.expected_start_date?String(order.expected_start_date).slice(0,10):'',brokerMemberId:dispatch?.broker_member_id?String(dispatch.broker_member_id):''});setEditingOrderId(Number(order.id));}
  function cancelOrderEdit(){setEditingOrderId(null);}
  async function submitOrder(event){event.preventDefault();const form=event.currentTarget;const agencyId=data.employers[0]?.agency_id;if(!agencyId)return;const careMissing=needsCareRecipient(orderForm.jobType)?careRecipientMissing(orderForm.careRecipient):[];if(careMissing.length){setOrderFormError({message:careRecipientMissingMessage(careMissing),fields:careMissing});focusOrderField(form,careMissing[0]);return;}const orderError=jobOrderExtrasError({jobType:orderForm.jobType,monthlySalary:orderForm.monthlySalary,workMonths:orderForm.workMonths,workDays:orderForm.workDays,issueDate:orderForm.issueDate,careRecipient:orderForm.careRecipient});if(orderError){setOrderFormError({message:orderError,fields:[]});return;}setOrderFormError(null);setOrderSubmitting(true);const result=await submitWorkflow({type:'job-order',jobType:orderForm.jobType,headcount:Number(orderForm.headcount),monthlySalary:orderForm.monthlySalary,workMonths:orderForm.workMonths,workDays:orderForm.workDays,issueDate:orderForm.issueDate,careRecipient:needsCareRecipient(orderForm.jobType)?orderForm.careRecipient:{},description:orderForm.description,expectedStartDate:orderForm.expectedStartDate,taiwanAgencyAssignments:[{agencyId,brokerMemberId:orderForm.brokerMemberId||null}]},'','POST',{onError:message=>setOrderFormError({message,fields:[]})});if(result){setOrderForm({jobType:'家庭看護',headcount:1,description:'',expectedStartDate:'',brokerMemberId:'',monthlySalary:'',workMonths:'',workDays:'',issueDate:'',careRecipient:{...EMPTY_CARE_RECIPIENT}});/* 建單成功直達該單挑選區（第三輪第 5 項）；拿不到編號才回需求列表。 */setWorkspaceUrl(result.id?`/hr/matching/pick/${Number(result.id)}`:'/hr/matching');}setOrderSubmitting(false);}
  async function submitOrderForEmployer(event,employer){event.preventDefault();const form=event.currentTarget;const agencyId=employer?.agency_id;if(!agencyId)return;const careMissing=needsCareRecipient(orderForm.jobType)?careRecipientMissing(orderForm.careRecipient):[];if(careMissing.length){setOrderFormError({message:careRecipientMissingMessage(careMissing),fields:careMissing});focusOrderField(form,careMissing[0]);return;}const orderError=jobOrderExtrasError({jobType:orderForm.jobType,monthlySalary:orderForm.monthlySalary,workMonths:orderForm.workMonths,workDays:orderForm.workDays,issueDate:orderForm.issueDate,careRecipient:orderForm.careRecipient});if(orderError){setOrderFormError({message:orderError,fields:[]});return;}setOrderFormError(null);setOrderSubmitting(true);const result=await submitWorkflow({type:'job-order',employerId:Number(employer.id),jobType:orderForm.jobType,headcount:Number(orderForm.headcount),monthlySalary:orderForm.monthlySalary,workMonths:orderForm.workMonths,workDays:orderForm.workDays,issueDate:orderForm.issueDate,careRecipient:needsCareRecipient(orderForm.jobType)?orderForm.careRecipient:{},description:orderForm.description,expectedStartDate:orderForm.expectedStartDate,taiwanAgencyAssignments:[{agencyId,brokerMemberId:orderForm.brokerMemberId||null}]},`已幫雇主「${employer.name}」建立需求單。`,'POST',{onError:message=>setOrderFormError({message,fields:[]})});if(result){setOrderForm({jobType:'家庭看護',headcount:1,description:'',expectedStartDate:'',brokerMemberId:'',monthlySalary:'',workMonths:'',workDays:'',issueDate:'',careRecipient:{...EMPTY_CARE_RECIPIENT}});/* 定位到該單選工區（第三輪第 5 項），不用捲過全部需求單找。 */if(result.id)window.dispatchEvent(new CustomEvent('hr:focus-matching-order',{detail:{orderId:Number(result.id)}}));}setOrderSubmitting(false);}
  async function submitOrderEdit(event,order){event.preventDefault();const orderError=jobOrderExtrasError({jobType:orderEditForm.jobType,monthlySalary:orderEditForm.monthlySalary,workMonths:orderEditForm.workMonths,workDays:orderEditForm.workDays,issueDate:orderEditForm.issueDate,careRecipient:orderEditForm.careRecipient});if(orderError){setError(orderError);return;}setOrderSubmitting(true);const result=await submitWorkflow({type:'job-order-update',id:order.id,...orderEditForm,careRecipient:needsCareRecipient(orderEditForm.jobType)?orderEditForm.careRecipient:{},headcount:Number(orderEditForm.headcount)},'', 'PATCH');if(result)cancelOrderEdit();setOrderSubmitting(false);}
  async function deleteOrder(order){if(!(await hrConfirm(translateHrText(`確定刪除需求單 #${order.id}？刪除後無法復原。`,lang),{lang,confirmLabel:translateHrText('刪除需求單',lang)})))return;setError('');try{const response=await fetch(`/api/hr?id=${order.id}&type=job-order`,{method:'DELETE'});const body=await response.json();if(!response.ok)throw new Error(body.error||'刪除需求單失敗');if(Number(editingOrderId)===Number(order.id))cancelOrderEdit();setOperationMessage('已刪除需求單。');await refresh();}catch(err){setError(err.message);}}
  // 取消進行中的需求單／撤回還沒錄用的人選：都用站內確認框，成功後重新整理。
  async function retractOrderStep(payload,question,confirmLabel,successMessage){if(!(await hrConfirm(translateHrText(question,lang),{lang,confirmLabel:translateHrText(confirmLabel,lang)})))return;setError('');setOperationMessage('');try{const response=await fetch('/api/hr',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const body=await response.json();if(!response.ok)throw new Error(translateHrText(body.error||'送出失敗',lang));setOperationMessage(translateHrText(successMessage,lang));await refresh();}catch(err){setError(err.message);}}
  const cancelEmployerOrder=order=>retractOrderStep({type:'job-order-employer-cancel',orderId:order.id},'確認取消需求單？取消後仲介不會再處理這張需求單，已建立的紀錄會保留。','確認取消','需求單已取消。');
  const withdrawPickedCandidate=candidate=>retractOrderStep({type:'job-order-employer-withdraw',candidateId:candidate.id},'確認撤回這位人選？撤回後不會再安排面試或錄用，工作者資料與紀錄都會保留。','確認撤回','已撤回人選。');
  async function selectOrderWorker(order,worker){return submitWorkflow({type:'job-order-employer-candidate',orderId:order.id,workerId:worker.id});}
  // 批次挑選（第 15 項）：逐筆回報，成功的移出待確認、失敗的留著看原因。
  async function selectOrderWorkersBatch(order,workers){return submitWorkflow({type:'job-order-employer-candidate-batch',orderId:order.id,workerIds:workers.map(worker=>worker.id)});}
  async function submitBatchInterview(candidates){
    const interviewAt=interviewInputToIso(batchInterviewAt);
    const chosen=candidates.filter(candidate=>batchInterviewIds[candidate.id]);
    if(!chosen.length){setError('請先勾選要批次安排面試的人選。');return;}
    if(!interviewAt){setError('請選擇正確的面試日期與時間。');return;}
    setBatchInterviewSaving(true);setError('');
    try{
      const response=await fetch('/api/hr',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'job-order-candidate-interview-batch',items:chosen.map(candidate=>({candidateId:candidate.id,interviewAt}))})});
      const body=await response.json();
      if(!response.ok||!Array.isArray(body.results)){setError(body.error||'批次安排面試失敗');return;}
      setBatchInterviewResults(body.results.map(row=>({...row,name:chosen.find(candidate=>Number(candidate.id)===Number(row.id))?.worker_name||`#${row.id}`})));
      setBatchInterviewIds(current=>Object.fromEntries(Object.entries(current).filter(([id])=>!body.results.some(row=>row.ok&&Number(row.id)===Number(id)))));
      setOperationMessage(`批次面試完成：成功 ${body.succeeded} 位${body.failed?`，失敗 ${body.failed} 位（原因見下方）`:''}。`);
      await refresh();
    }catch{setError('批次安排面試失敗，請稍後再試。');}
    finally{setBatchInterviewSaving(false);}
  }
  async function withdrawCandidate(candidate) {
    if (withdrawing != null || !(await hrConfirm(translateHrText(`撤回「${candidate.worker_name}」的指定？只會撤回尚未安排面試的指定，工作者資料與紀錄都會保留。`,lang),{lang,confirmLabel:translateHrText('撤回指定',lang)}))) return;
    setWithdrawing(candidate.id);
    try { await submitWorkflow({type:'job-order-candidate-withdraw',candidateId:candidate.id},'指定已撤回，工作者與歷史紀錄已保留。','PATCH'); }
    finally { setWithdrawing(null); }
  }
  async function submitInterview(candidate){const interviewAt=interviewInputToIso(interviewDraft?.value);if(!interviewAt){setError('請選擇正確的面試日期與時間。');return;}setInterviewSaving(true);try{const response=await fetch('/api/hr',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'job-order-candidate-interview',candidateId:candidate.id,status:'scheduled',interviewAt})});const body=await response.json();if(!response.ok){setError(body.error||'安排面試失敗');return;}setError('');setInterviewDraft(null);setOperationMessage('面試時間已安排。');await refresh();}finally{setInterviewSaving(false);}}
  function interviewDecision(candidate,status,order){setDecisionDraft({candidate,status,order});}
  async function confirmInterviewDecision(){
    const draft=decisionDraft;if(!draft||decisionSaving)return;
    const {candidate,status}=draft;setDecisionSaving(true);
    try{
      const response=await fetch('/api/hr',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'job-order-candidate-interview',candidateId:candidate.id,status})});
      const body=await response.json();
      if(!response.ok){setError(body.error||'更新面試結果失敗');return;}
      setError('');
      // 錄用是整個流程最重要的一步：直接告訴雇主已建立哪一件案件、下一步去哪裡。
      setOperationMessage(status==='passed'?(body.case_number?`已錄用 ${candidate.worker_name}，已建立案件 ${body.case_number}。可到「來台程序」追蹤辦件。`:`已錄用 ${candidate.worker_name}。`):`已將 ${candidate.worker_name} 標記為未錄用。`);
      const fresh=await refresh();
      // 錄用後直達來台程序並展開該案件（第三輪第 5 項）；未錄用留在原地。
      if(status==='passed'&&body.case_number){const created=(fresh?.cases||[]).find(item=>item.case_number===body.case_number);setProcessCaseQuery(body.case_number);if(created)setOpenProcessCases(current=>({...current,[created.id]:true}));setActiveWorkspaceTab('process');}
    }catch{setError('更新面試結果失敗，請稍後再試。');}
    finally{setDecisionSaving(false);setDecisionDraft(null);}
  }

  if (error && !data) return <main className="hr-member-shell" data-hr-translatable-root><HrLanguageTools /><PortalStyles /><section className="hr-member-card"><span>克雷迅人力管理</span><h1>無法載入會員資料</h1><p>{error}</p><button onClick={() => signOut({ callbackUrl: '/' })}>登出</button></section></main>;
  if (!data) return <main className="hr-member-shell" data-hr-translatable-root><HrLanguageTools /><PortalStyles /><section className="hr-member-card"><span>克雷迅人力管理</span><h1>載入中</h1><p>正在確認此帳號可存取的案件資料。</p></section></main>;

  if (data.role === 'pending') {
    const roles = { worker: '工作者', employer: '雇主', agency: '仲介', training_center: '訓練中心' };
    const agencyTypes = { taiwan: '台灣仲介', philippines: '菲律賓仲介' };
    const needsAgency = requestedRole !== 'training_center';
    const requestedAgencies = needsAgency ? data.agencies.filter(item => item.active && (
      requestedRole === 'worker' ? item.agency_type === 'philippines'
        : requestedRole === 'employer' ? item.agency_type === 'taiwan'
          : item.agency_type === requestedAgencyType
    )) : [];
    const agencyName = data.agencies.find(item => Number(item.id) === Number(data.requestedAgencyId))?.name || data.requestedAgencyName;
    const currentAgency = () => data.agencies.find(item => Number(item.id) === Number(requestedAgencyId));
    async function checkReviewStatus() {
      setReviewCheck({ state: 'checking', at: '' });
      try {
        await refresh();
        setReviewCheck({ state: 'still', at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });
      } catch { setReviewCheck({ state: 'failed', at: '' }); }
    }
    const newAgencyReq = data.requestedInfo?.newAgency || null;
    async function supplementInfo(event) {
      event.preventDefault();
      setSupplementSaving(true); setSupplementDone(false); setError('');
      try {
        const response = await fetch('/api/hr/member-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          requestedRole: data.requestedRole, requestedAgencyType: newAgencyReq ? newAgencyReq.agencyType : data.requestedAgencyType,
          requestedAgencyId: newAgencyReq ? null : data.requestedAgencyId,
          requestedInfo: { phone: applyPhone, newAgency: newAgencyReq ? { name: newAgencyName, businessId: newAgencyBizId, licenseNo: newAgencyLicense } : null },
        }) });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || '補充資料儲存失敗');
        setData(current => ({ ...current, requestedInfo: { phone: applyPhone.trim(), newAgency: newAgencyReq ? { ...newAgencyReq, name: newAgencyName.trim(), businessId: newAgencyBizId.trim(), licenseNo: newAgencyLicense.trim() } : null } }));
        setSupplementDone(true);
      } catch (err) { setError(err.message); }
      finally { setSupplementSaving(false); }
    }
    async function requestMembership(event) {
      event.preventDefault();
      const proposesNew = requestedRole === 'agency' && newAgencyMode;
      if (needsAgency && !proposesNew && !requestedAgencyId) { setAgencyMissing(true); agencySelectRef.current?.focus(); return; }
      setRequesting(true);
      setError('');
      try {
        const requestedInfo = requestedRole === 'agency' ? { phone: applyPhone, newAgency: proposesNew ? { name: newAgencyName, businessId: newAgencyBizId, licenseNo: newAgencyLicense } : null } : requestedRole === 'training_center' ? null : { phone: applyPhone, newAgency: null };
        const response = await fetch('/api/hr/member-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestedRole, requestedAgencyType, requestedAgencyId: needsAgency && !proposesNew ? requestedAgencyId : null, requestedInfo }) });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || '申請送出失敗');
        const selectedAgency=currentAgency();
        setData(current => ({ ...current, pendingApproval: true, requestedRole: body.requestedRole, requestedAgencyId: body.requestedAgencyId, requestedAgencyName: selectedAgency?.name || null, requestedAgencyType: selectedAgency?.agency_type || (proposesNew ? requestedAgencyType : null), requestedInfo: requestedInfo ? { phone: applyPhone.trim(), newAgency: proposesNew ? { name: newAgencyName.trim(), agencyType: requestedAgencyType, businessId: newAgencyBizId.trim(), licenseNo: newAgencyLicense.trim() } : null } : null }));
        // 送出成功的明確回饋：顯示提示條，並把畫面捲回最上面（手機上否則看不到畫面已經換成審核進度）。
        setRequestSubmitted(true);
        if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) { setError(err.message); }
      finally { setRequesting(false); }
    }
    return <main className="hr-member-shell hr-member-registration" data-hr-translatable-root><PortalStyles />{!data.requestedRole&&<HrOnboardingTour tourId="pending" />}<header className="hr-member-header application-header"><div><span>克雷迅人力管理</span><h1>會員類型審核</h1><p>{data.actor?.name || actor.name} · 尚未指派會員類型</p></div><div className="hr-member-header-actions">{/* 基本資料只留分頁一軌（工作者底部列「我的資料」、雇主／仲介在「更多」），右上圖示已刪 */}<HrInstallApp /><HrLanguageTools inline /><button onClick={() => signOut({ callbackUrl: '/' })}>登出</button></div></header><section className="hr-member-card hr-member-pending">
      {data.requestedRole ? <div className="application-review">
        {requestSubmitted&&<p role="status" aria-live="polite" className="hr-request-success application-submit-success"><span aria-hidden="true">✓ </span>{`送出成功！你的${roles[data.requestedRole]||''}會員申請已送交管理團隊，審核完成後會開通你的工作區。`}</p>}
        <div className="application-review-heading">
          <div className="application-review-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg></div>
          <div><span className="application-review-eyebrow">會員申請進度</span><span className="application-review-badge">審核中</span></div>
          <h2>申請已送出，等待管理者審核</h2>
          <p>申請資料已送交管理團隊，我們會在完成審核後更新你的會員權限。</p>
        </div>
        <ol className="application-review-steps" aria-label="會員申請審核進度">
          <li className="application-review-step-done"><span aria-hidden="true">✓</span><div><strong>申請已送出</strong><small>資料已成功提交</small></div></li>
          <li className="application-review-step-current" aria-current="step"><span aria-hidden="true">2</span><div><strong>管理者審核中</strong><small>確認會員類型及所屬仲介</small></div></li>
          <li><span aria-hidden="true">3</span><div><strong>開通會員工作區</strong><small>核准後即可使用對應功能</small></div></li>
        </ol>
        <div className="application-review-details">
          <div><span>申請類型</span><strong>{roles[data.requestedRole] || '尚未選擇'}</strong></div>
          {data.requestedRole !== 'training_center' && <div><span>所屬仲介</span><strong>{agencyTypes[newAgencyReq ? newAgencyReq.agencyType : data.requestedAgencyType] || ''}{newAgencyReq ? ` · ${newAgencyReq.name}` : (agencyName ? ` · ${agencyName}` : '尚未選擇')}{newAgencyReq && <small>（新增仲介公司申請）</small>}</strong></div>}
          {data.requestedInfo?.phone && <div><span>聯絡電話</span><strong>{data.requestedInfo.phone}</strong></div>}
        </div>
        <p className="application-review-note">管理者核准並指派所屬資料後，你就能使用對應的會員工作區。</p>
        <p className="application-review-note">審核需要一些時間，請耐心等候，不需要重複送出申請。</p>
        <p className="application-review-note">{REVIEW_ETA_NOTE}</p>
        {data.requestedRole !== 'training_center' && <details className="application-supplement">
          <summary>補充或修正聯絡資料</summary>
          <form className="application-form" onSubmit={supplementInfo}>
            <label>聯絡電話<input type="tel" inputMode="tel" required={data.requestedRole !== 'employer'} maxLength={40} autoComplete="tel" value={applyPhone} onChange={event => setApplyPhone(event.target.value)} /></label>
            {newAgencyReq && <>
              <label>仲介公司名稱<input required maxLength={160} value={newAgencyName} onChange={event => setNewAgencyName(event.target.value)} /></label>
              <label>{newAgencyReq.agencyType === 'philippines' ? '公司登記編號（選填）' : '統一編號（8 碼）'}<input inputMode={newAgencyReq.agencyType === 'philippines' ? 'text' : 'numeric'} required={newAgencyReq.agencyType !== 'philippines'} maxLength={40} value={newAgencyBizId} onChange={event => setNewAgencyBizId(event.target.value)} /></label>
              <label>仲介許可證字號<input required maxLength={80} value={newAgencyLicense} onChange={event => setNewAgencyLicense(event.target.value)} /></label>
            </>}
            <button type="submit" disabled={supplementSaving}>{supplementSaving ? '儲存中…' : '儲存補充資料'}</button>
            <p role="status" aria-live="polite">{supplementDone && '已儲存，管理者審核時會看到最新資料。'}</p>
          </form>
        </details>}
        {actor.hasLine
          ? <p className="application-review-note">核准後會透過 Kolecion APP 推播與站內通知提醒你，也可以隨時回到這個頁面查看審核進度。</p>
          : <p className="application-review-note">你是使用 Google 註冊，核准後不會收到 LINE 通知，請稍後回到這個頁面按「重新確認審核狀態」查看進度。</p>}
        <button type="button" disabled={requesting||reviewCheck.state==='checking'} onClick={() => void checkReviewStatus()}>{reviewCheck.state==='checking'?'確認中…':'重新確認審核狀態'}</button>
        <p role="status" aria-live="polite" className="application-review-check">{reviewCheck.state==='still'&&<>仍在審核中，剛剛已確認。 <span>{reviewCheck.at}</span></>}{reviewCheck.state==='failed'&&'無法確認審核狀態，請稍後再試。'}</p>
      </div> : <div className="application-form-card">
        <div className="application-form-hero">
          <span className="application-form-kicker">WELCOME TO KOLECION HR</span>
          <h2>開始設定你的會員帳號</h2>
          <p>選擇最符合你的會員類型與所屬仲介，送出後由管理者為你審核開通。</p>
          <ol className="application-form-steps">
            <li className="is-current"><span>1</span>填寫申請</li><li><span>2</span>管理者審核</li><li><span>3</span>開始使用</li>
          </ol>
        </div>
        <form className="application-form" onSubmit={requestMembership}>
          <div className="application-form-section-title"><span>01</span><div><h3>選擇會員類型</h3><p>請選擇你要申請的身分</p></div></div>
          <label data-tour="apply-role">申請類型
            <select value={requestedRole==='agency'?`agency-${requestedAgencyType}`:requestedRole} onChange={event => { const choice=event.target.value; setRequestedAgencyId(''); setAgencyMissing(false); setNewAgencyMode(false); if(choice.startsWith('agency-')){setRequestedRole('agency');setRequestedAgencyType(choice.slice(7));}else{setRequestedRole(choice);setRequestedAgencyType(choice==='worker'?'philippines':'taiwan');} }}>
              <option value="worker">工作者（來台工作的菲律賓移工）</option><option value="employer">雇主（台灣的家庭或公司）</option><option value="agency-taiwan">台灣仲介（台灣仲介公司員工）</option><option value="agency-philippines">菲律賓仲介（菲律賓仲介公司員工）</option><option value="training_center">訓練中心</option>
            </select>
          </label>
          {requestedRole==='agency'&&<p className="application-form-hint">{requestedAgencyType==='philippines'?'你在菲律賓的仲介公司工作，負責工作者的文件、訓練、OEC 與簽證。':'你在台灣的仲介公司工作，負責雇主、選工與來台後的文件。'}</p>}
          {needsAgency&&<div className="application-form-section-title application-form-agency-title"><span>02</span><div><h3>{newAgencyMode?'新增仲介公司':'選擇所屬仲介'}</h3><p>{newAgencyMode?'公司資料會交給管理者核對，核准後建立公司並綁定你的帳號':'管理者審核時會一併確認你的所屬仲介'}</p></div></div>}
          {needsAgency&&!newAgencyMode&&<label data-tour="apply-agency">{requestedRole==='worker'?'所屬菲律賓仲介':requestedRole==='employer'?'所屬台灣仲介':'所屬仲介'}
            <select ref={agencySelectRef} aria-invalid={agencyMissing||undefined} aria-describedby={agencyMissing?'agency-missing':undefined} value={requestedAgencyId} onChange={event=>{setRequestedAgencyId(event.target.value);setAgencyMissing(false);}}><option value="">請選擇仲介</option>{requestedAgencies.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select>
          </label>}
          {needsAgency&&agencyMissing&&<p id="agency-missing" role="alert" className="application-form-error">請選擇所屬仲介</p>}
          {requestedAgencies.length===0&&needsAgency&&!newAgencyMode&&<p role="status" className="application-form-empty">{requestedRole==='agency'?'目前沒有可選的啟用仲介。你的公司還沒加入的話，請按下方「找不到我的公司」申請新增。':'目前沒有可選的啟用仲介，請聯絡管理者。'}</p>}
          {requestedRole==='agency'&&!newAgencyMode&&<button type="button" className="application-form-link" onClick={() => { setNewAgencyMode(true); setRequestedAgencyId(''); setAgencyMissing(false); }}>找不到我的公司？申請新增仲介公司</button>}
          {requestedRole!=='training_center'&&<>
            <div className="application-form-section-title"><span>03</span><div><h3>{requestedRole==='agency'?'聯絡與公司資料':'聯絡資料'}</h3><p>{requestedRole==='worker'?'請填寫你的手機號碼，仲介已建檔時管理者會用電話比對、綁定既有資料，不會重複建檔':'管理者審核時會參考，請填寫能聯絡到你的電話'}</p></div></div>
            <label>{requestedRole==='employer'?'聯絡電話（選填）':'聯絡電話'}<input type="tel" inputMode="tel" required={requestedRole!=='employer'} maxLength={40} autoComplete="tel" value={applyPhone} onChange={event => setApplyPhone(event.target.value)} placeholder={requestedRole==='worker'?'09xx xxx xxxx':undefined} /></label>
            {newAgencyMode&&<>
              <label>仲介公司名稱<input required maxLength={160} value={newAgencyName} onChange={event => setNewAgencyName(event.target.value)} /></label>
              <label>{requestedAgencyType==='philippines'?'公司登記編號（選填）':'統一編號（8 碼）'}<input inputMode={requestedAgencyType==='philippines'?'text':'numeric'} required={requestedAgencyType!=='philippines'} maxLength={40} value={newAgencyBizId} onChange={event => setNewAgencyBizId(event.target.value)} /></label>
              <label>仲介許可證字號<input required maxLength={80} value={newAgencyLicense} onChange={event => setNewAgencyLicense(event.target.value)} /></label>
              <button type="button" className="application-form-link" onClick={() => setNewAgencyMode(false)}>改為選擇既有的仲介公司</button>
            </>}
          </>}
          <div className="application-form-notice"><span aria-hidden="true">i</span><p>送出申請後，管理者會審核你的身分。核准前不會開放案件或會員資料。</p></div>
          <button data-tour="apply-submit" className="application-form-submit" disabled={requesting}>{requesting ? '送出中…' : '送出審核申請'}<span aria-hidden="true">→</span></button>
        </form>
      </div>}
      {error && <p role="alert" className="hr-request-error">{error}</p>}
    </section></main>;
  }

  if (data.role === 'training_center') {
    return <main className="hr-member-shell" data-hr-translatable-root><PortalStyles /><HrOnboardingTour tourId="training_center" /><HrDegradedBanner degraded={data.degraded} /><header className="hr-member-header hr-member-header-with-reminders"><div><span>克雷迅人力管理</span><h1>訓練中心工作區</h1><p>{actor.name}</p></div><div className="hr-member-header-actions"><HrReminders data={data} variant="bell" onOpenTraining={()=>window.dispatchEvent(new CustomEvent('hr:open-training-center-tab',{detail:{tab:'arrangement'}}))} onOpenChat={roomId=>{window.dispatchEvent(new CustomEvent('hr:open-training-center-tab',{detail:{tab:'chat'}}));window.dispatchEvent(new CustomEvent('hr:open-chat-room',{detail:{roomId}}));}} /><HrInstallApp /><HrLanguageTools inline /><button onClick={() => signOut({ callbackUrl: '/' })}>登出</button></div></header><HrTrainingCenterWorkspace self extraTabs={[{ id: 'arrangement', label: '訓練安排', render: () => <TrainingCenterRoster roster={data.trainingRoster || []} refresh={refresh} /> }, { id: 'chat', label: '聊天', keepMounted: true, render: () => <section className="workspace-chat-page"><HrChat /></section> }]} /><section className="hr-member-card"><h2>訓練中心會員</h2><p>此角色只能查看本中心範圍內的工作者（正在其他中心受訓者不顯示），不會存取仲介、雇主或案件資料。訓練安排、學員進度與聊天都在上方分頁。</p></section></main>;
  }

  const viewedWorker = data.role === 'worker' ? data.workers[0] : null;
  const isPhilippinesOperator = data.role === 'agency' && data.agencyType === 'philippines';
  const canManageCaseProgress = data.role === 'agency';
  const workerCases = viewedWorker ? data.cases.filter(item => Number(item.worker_id) === Number(viewedWorker.id)) : ['agency','employer'].includes(data.role) ? data.cases : [];
  // 必要文件屬於工作者，不需要案件就會存在；案件只多出「必備證照」（例如看護案件的 Caregiving NC2）。
  const workerRequirements = viewedWorker ? data.requirements.filter(item => Number(item.worker_id) === Number(viewedWorker.id)) : data.requirements;
  const documentWorkers = data.workers.filter(person => data.requirements.some(item => Number(item.worker_id) === Number(person.id)));
  const renderDocumentItem = (item, guide, compact=false) => {const history=olderSubs.historyFor(item, data.submissions);const historyRow=sub=><div key={sub.id}><span>{`第${sub.version_number}版 · ${sub.original_filename}`}</span><span>{sub.decision==='approved'?'合格':sub.decision==='returned'?`退件：${sub.review_reason||''}`:'審核中'}</span><a href={`/api/hr/documents/${sub.id}?preview=1`} target="_blank" rel="noreferrer">檢視</a></div>;const shownHistory=compact?history.slice(0,1):history;const olderHistory=compact?history.slice(1):[];const uploadForm=item.applicable&&(data.role==='worker'||isPhilippinesOperator)&&<form className="upload-row" onSubmit={event=>uploadDocument(event,item)}><HrFilePicker name="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"/><HrFilePicker name="file" accept="image/jpeg,image/png" capture="environment"/><small className="upload-hint">PDF、JPG、PNG，每份 10 MB 以內；手機可直接拍照上傳</small><input name="note" placeholder="補件說明（選填）"/><button disabled={uploading}>{uploading?'上傳中…':item.status==='returned'?'重新上傳':'上傳文件'}</button></form>;return <div className="document-item" key={item.id}><div className="document-heading"><div><strong>{item.name}</strong>{item.entry_gate&&<small>初審文件：通過後才能安排訓練</small>}{item.applicability&&<small>{item.applicability}</small>}</div><span className={`doc-status doc-${item.applicable?item.status:'na'}`}>{!item.applicable?'不適用':({missing:'待收件',submitted:'待審核',approved:'已合格',returned:'退件待修正'}[item.status]||item.status)}</span></div>{guide&&<DocumentGuideMeta guide={guide} />}{item.review_reason&&item.applicable&&item.status==='returned'&&<p className="return-note">補件原因：{item.review_reason}</p>}{item.status==='submitted'&&history[0]?.precheck&&<HrDocumentPrecheck submissionId={history[0].id} check={history[0].precheck} audience={data.role==='worker'?'worker':'reviewer'}/>}{history.length>0&&<div className="document-history">{shownHistory.map(historyRow)}{olderHistory.length>0&&<details className="document-history-older"><summary>查看舊版本</summary>{olderHistory.map(historyRow)}</details>}{olderSubs.hasOlder(item,history.length)&&<button type="button" className="table-action" disabled={olderSubs.loadingRequirementId===item.id} onClick={()=>void olderSubs.loadOlder(item,history)}>{olderSubs.loadingRequirementId===item.id?'載入中…':`載入更舊版本（共 ${item.submission_count} 版）`}</button>}</div>}{compact&&uploadForm?<details className={`upload-toggle${item.status==='approved'||item.status==='submitted'?' upload-toggle-quiet':''}`}><summary>{item.status==='missing'?'上傳文件':'重新上傳'}</summary>{uploadForm}</details>:uploadForm}{isPhilippinesOperator&&canBatchReview(item)&&<label className="batch-approve-check"><input type="checkbox" checked={Boolean(batchApproveIds[item.id])} disabled={reviewSaving} onChange={event=>setBatchApproveIds(current=>({...current,[item.id]:event.target.checked}))}/> 加入批次審核{canBatchApprove(item)?'（預檢通過）':''}</label>}{isPhilippinesOperator&&<div className="document-actions">{item.applicability&&<button className="table-action" onClick={()=>setApplicability(item)}>{item.applicable?'標示不適用':'確認適用'}</button>}{item.status==='submitted'&&<><button className="table-action" disabled={reviewSaving} onClick={()=>reviewDocument(item,'approved')}>{reviewSaving?'儲存中…':'核准文件'}</button><button className="table-action" disabled={reviewSaving} onClick={()=>reviewDocument(item,'returned')}>退回補件</button></>}</div>}</div>};
  const renderCompactDocument = item => renderDocumentItem(item, undefined, true);
  const canUpdateCertification = data.role === 'agency' || data.role === 'admin';
  const activeTaiwanAgencies=data.agencies.filter(item=>item.active&&item.agency_type==='taiwan');
  // 網址由上面的 effect 跟著分頁更新。舊分頁值（例如工作者的 documents、雇主的 start）
  // 在這裡映射到現在承載該內容的分頁，其他元件傳舊 tab 進來也落在對的頁。
  function navigateWorkspaceTab(tab, target) {
    if (target?.workerId != null || target?.docFilter) setDocFocus({ workerId: target.workerId ?? null, docFilter: target.docFilter ?? null, key: Date.now() });
    setActiveWorkspaceTab(resolveWorkspaceTab(tab, { role: data.role }));
    // 今天要推的聊天未讀列：切到聊天並打開該房（第三輪第 4 項）。
    if (tab === 'chat' && target?.roomId != null) window.dispatchEvent(new CustomEvent('hr:open-chat-room', { detail: { roomId: target.roomId } }));
  }
  // 仲介分頁與管理員代入版共用 HrAgencyWorkspaceTabs；成員端專屬區塊以 slots 傳入，
  // 操作實作（handlers／act）留在本檔，因為兩邊 API 不同（見共用元件檔頭）。
  const basicHeader = data.role!=='worker' ? <section className="hr-member-card"><h2>基本資料</h2><dl className="workspace-basic-fields"><div><dt>姓名</dt><dd>{data.actor?.name||actor.name||'—'}</dd></div><div><dt>Email</dt><dd>{data.actor?.email||actor.email||'—'}</dd></div><div><dt>會員類型</dt><dd>{data.role==='agency'?(data.agencyType==='taiwan'?'台灣仲介':'菲律賓仲介'):data.roleName||'會員'}</dd></div>{data.role==='employer'&&data.employers[0]&&<div><dt>雇主</dt><dd>{data.employers[0].name}</dd></div>}{data.role==='employer'&&data.employers[0]&&<EmployerProfileItems employer={data.employers[0]}/>}{data.role==='agency'&&<><div><dt>所屬仲介</dt><dd>{data.agencies.find(item=>Number(item.id)===Number(data.agencyId))?.name||'—'}</dd></div><div><dt>國家／地區</dt><dd>{data.agencies.find(item=>Number(item.id)===Number(data.agencyId))?.country||'尚未填寫，請由仲介管理者在下方「仲介機構資料」補上'}</dd></div></>}</dl>{data.role==='employer'&&data.employers[0]&&<div className="candidate-actions" style={{marginTop:12}}><button type="button" onClick={()=>beginEmployerEdit(data.employers[0])}>編輯雇主資料</button></div>}</section> : null;
  const documentsExtra = <section id="worker-documents" className="hr-member-card"><h2>必要文件與審核</h2>{data.role==='worker'&&viewedWorker&&<p style={{margin:'0 0 12px'}}><HrWorkerDocumentsZipLink workerId={viewedWorker.id} /></p>}{data.role==='worker'?(documentWorkers.length?documentWorkers.map(person=>{const personCases=workerCases.filter(item=>Number(item.worker_id)===Number(person.id));const stageCase=personCases.find(item=>item.status!=='closed')||personCases[0]||null;return <WorkerStageDocuments key={person.id} workerName={person.name} caseItem={stageCase} requirements={data.requirements.filter(item=>Number(item.worker_id)===Number(person.id))} steps={stageCase?(data.applicationSteps||[]).filter(item=>Number(item.case_id)===Number(stageCase.id)):[]} acknowledgments={stageCase?(data.acknowledgments||[]).filter(item=>Number(item.case_id)===Number(stageCase.id)):[]} renderDocumentItem={renderDocumentItem} onAcknowledge={acknowledge} onUploadFile={uploadDocumentBatch} />;}):<p>目前沒有必要文件項目。</p>):(documentWorkers.length?<>{isPhilippinesOperator&&<HrDocumentBatchApprove candidateCount={batchApproveCandidates(data.requirements).length} selectedCount={(data.requirements||[]).filter(item=>batchApproveIds[item.id]&&canBatchReview(item)).length} approveCount={(data.requirements||[]).filter(item=>batchApproveIds[item.id]&&canBatchApprove(item)).length} busy={reviewSaving} onSelectAll={()=>setBatchApproveIds(Object.fromEntries(batchApproveCandidates(data.requirements).map(item=>[item.id,true])))} onClear={()=>setBatchApproveIds({})} onApprove={batchApproveDocuments} onReturn={batchReturnDocuments}/>}<HrDocumentReviewList workers={documentWorkers} requirements={data.requirements} renderItem={renderCompactDocument} focusWorkerId={docFocus?.workerId ?? null} focusFilter={docFocus?.docFilter ?? null} focusKey={docFocus?.key || 0} /></>:<p>目前沒有必要文件項目。</p>)}<HrCaseCertifications cases={workerCases} certifications={data.certifications||[]} canUpdate={canUpdateCertification} onChanged={refresh} onError={setError} onMessage={setOperationMessage}/>{data.role==='worker'&&<div className="stage-footnotes"><p className="stage-notice">{STAGE_NOTICE}</p><h3>遇到問題怎麼辦</h3><p className="stage-notice">{STAGE_HELP}</p></div>}</section>;
  const employerEditForm = editingEmployer ? <section id="employer-edit-form" className="hr-member-card"><div className="card-title"><h2>編輯雇主</h2><button className="light-action" onClick={()=>setEditingEmployer(null)}>取消</button></div><form className="worker-form" onSubmit={saveEmployer}><label>雇主名稱<input required value={employerForm.name} onChange={event=>setEmployerForm(current=>({...current,name:event.target.value}))}/></label><label>雇主類型<select value={employerForm.employerType} onChange={event=>setEmployerForm(current=>({...current,employerType:event.target.value}))}><option value="home_care">家庭看護</option><option value="factory">工廠</option><option value="domestic_helper">家庭幫傭</option><option value="nursing_home">安養機構</option><option value="other">其他</option></select></label>{[['contactName','聯絡人'],['phone','電話'],['email','Email'],['address','地址']].map(([field,label])=><label key={field}>{label}<input type={field==='email'?'email':'text'} required={field==='phone'||field==='address'} value={employerForm[field]} onChange={event=>setEmployerForm(current=>({...current,[field]:event.target.value}))}/></label>)}<EmployerProfileFields employerType={employerForm.employerType} value={employerForm.employerProfile} onChange={employerProfile=>setEmployerForm(current=>({...current,employerProfile}))}/><label className="form-wide">備註<textarea rows="3" value={employerForm.notes} onChange={event=>setEmployerForm(current=>({...current,notes:event.target.value}))}/></label><button disabled={employerSaving}>{employerSaving?'儲存中…':'儲存修改'}</button></form></section> : null;
  const agencySlots = data.role==='agency' ? {
    basicHeader,
    basicExtra: <><HrAccountBinding actor={data.actor||{}} onChanged={refresh}/><HrAgencyCertifications role={data.role} onChanged={refresh}/></>,
    documentsExtra,
    matchingHistory: <section className="hr-member-card"><h2>需求追蹤與歷史</h2><p>進行中需求依目前分工處理；已額滿或取消只保留紀錄。</p>{data.jobOrders.filter(order=>!orderJourney(order,data.orderAgencies,data.orderRoutes,data.orderCandidates).actionable).map(order=><article className="worker-case" key={order.id}><h3>需求 #{order.id} · {order.job_type} · {order.status==='cancelled'?'已取消':'已額滿'}</h3><OrderJourney order={order} data={data}/><HrNextSteps kind="order" order={order} data={data} agencyType={data.role==='agency'?data.agencyType:null}/><HrRecommendationHistory candidates={orderJourney(order,data.orderAgencies,data.orderRoutes,data.orderCandidates).candidates} readOnly/></article>)}</section>,
    recordsHeader: <HrEmployerOverview data={data} onOpenTab={navigateWorkspaceTab}/>,
    employerEditForm,
  } : {};
  // 主導航與「更多」共用的標籤／圖示；順序由 workspaceTabsFor／workspaceMoreTabsFor 決定。
  const workspaceTabMeta = {
    start: [data.role === 'agency' ? '今天要推' : '下一步', LayoutDashboard],
    matching: [data.role === 'employer' ? '我的需求' : '需求與配對', Building2],
    agencyEmployer: [isPhilippinesOperator ? '工作者' : data.role === 'agency' ? '雇主' : '仲介／雇主資料', isPhilippinesOperator ? UsersRound : Building2],
    documents: ['文件', FileText],
    process: ['來台程序', Route],
    training: ['訓練課程', GraduationCap],
    chat: ['聊天', MessagesSquare],
    auditLog: ['操作紀錄', History],
    activityLog: ['操作紀錄', History],
    basic: [data.role === 'worker' ? '我的資料' : data.role === 'agency' ? '機構資料' : '基本資料', UserRound],
    more: ['更多', Ellipsis],
  };
  return <main className={`hr-member-shell${isEmployerSubPage?' hr-order-create-route':''}`} data-hr-translatable-root data-hr-language-profile={isPhilippinesOperator ? 'philippines-agency' : undefined}><PortalStyles /><HrDegradedBanner degraded={data.degraded} />{['worker','employer','agency'].includes(data.role)&&<HrOnboardingTour key={isPhilippinesOperator?'agency_philippines':data.role} tourId={isPhilippinesOperator?'agency_philippines':data.role} />}
    <header className={`hr-member-header${['worker','employer','agency'].includes(data.role)?' hr-member-header-with-reminders':''}`}><div className="hr-member-header-main"><span className="hr-member-avatar" aria-hidden="true">{String(actor.name||'?').trim().charAt(0)||'?'}</span><div><span>克雷迅人力管理</span><h1>{`${data.role==='agency'?(data.agencyType==='taiwan'?'台灣仲介':'菲律賓仲介'):(labels[data.role] || data.roleName)}工作區`}</h1><p>{actor.name}</p></div></div><div className="hr-member-header-actions">{['worker','employer','agency'].includes(data.role)&&<HrReminders data={data} variant="bell" onOpenTraining={()=>setActiveWorkspaceTab('training')} onOpenChat={roomId=>{setActiveWorkspaceTab('chat');window.dispatchEvent(new CustomEvent('hr:open-chat-room',{detail:{roomId}}));}} onOpenProgress={workerId=>{const worker=data.workers.find(item=>Number(item.id)===Number(workerId));if(worker)setProgressWorker(worker);}} onOpenProfile={item=>{if(item.type==='worker'){const worker=data.workers.find(row=>Number(row.id)===item.entityId);if(worker&&(data.role==='worker'||Number(worker.agency_id)===Number(data.agencyId)))void beginWorkerEdit(worker);}else if(item.type==='employer'){const employer=data.employers.find(row=>Number(row.id)===item.entityId);if(employer&&(data.role==='employer'||Number(employer.agency_id)===Number(data.agencyId)))beginEmployerEdit(employer);}else if(item.type==='agency'){setActiveWorkspaceTab('basic');}}} />}<HrInstallApp /><HrLanguageTools inline /><button onClick={() => signOut({ callbackUrl: '/' })}><LogOut size={16} aria-hidden="true" />登出</button></div></header>{['worker','employer','agency'].includes(data.role)&&<HrPushPrompt />}
    {!isEmployerSubPage&&<nav className="workspace-tabs" aria-label="工作區分頁">{visibleWorkspaceTabs.map(tab=>{const [label,Icon]=workspaceTabMeta[tab];const active=activeWorkspaceTab===tab||(tab==='more'&&moreWorkspaceTabs.includes(activeWorkspaceTab));return <button key={tab} type="button" data-tour={`tab-${tab}`} className={active?'active':''} aria-current={active?'page':undefined} onClick={()=>navigateWorkspaceTab(tab)}><Icon size={17} aria-hidden="true" />{label}{tab==='chat'&&<HrChatUnreadBadge/>}</button>;})}</nav>}
    {activeWorkspaceTab==='more'&&<section className="hr-member-card"><h2>更多</h2><div className="workspace-more-list">{moreWorkspaceTabs.map(tab=>{const [label,Icon]=workspaceTabMeta[tab];return <button key={tab} type="button" data-tour={`tab-${tab}`} onClick={()=>navigateWorkspaceTab(tab)}><Icon size={18} aria-hidden="true"/><span>{label}</span><ChevronRight size={18} aria-hidden="true"/></button>;})}</div></section>}
    {activeWorkspaceTab==='start'&&data.role==='worker'&&<><HrStudentConsentNotice onOpen={()=>navigateWorkspaceTab('training')}/><MemberRoleHome data={data} cases={workerCases} requirements={workerRequirements}/><WorkspaceStart data={data} onNavigate={navigateWorkspaceTab}/><HrWorkerHomeCards data={data} cases={workerCases} requirements={workerRequirements} onNavigate={navigateWorkspaceTab}/><section className="hr-member-card member-role-home"><div className="member-home-heading"><div><span className="orders-eyebrow">TRAINING</span><h2>訓練課程</h2><p>課程進度會自動保存，隨時回來繼續學。</p></div><button type="button" onClick={()=>navigateWorkspaceTab('training')}>繼續學習</button></div></section></>}
    {activeWorkspaceTab==='matching'&&data.role==='employer'&&!isEmployerSubPage&&<><MemberRoleHome data={data} cases={workerCases} requirements={workerRequirements}/><HrMyFeesCard fees={data.myFees||[]} payments={data.myPayments||[]}/></> }
    {activeWorkspaceTab==='basic'&&data.role==='employer'&&<>{basicHeader}<HrAccountBinding actor={data.actor||{}} onChanged={refresh}/></>}
    {activeWorkspaceTab==='basic'&&data.role==='worker'&&<HrAccountBinding actor={data.actor||{}} onChanged={refresh}/>}{activeWorkspaceTab==='basic'&&data.role==='worker'&&<HrWorkerActivityLog self/>}{activeWorkspaceTab==='activityLog'&&data.role==='employer'&&<HrEmployerActivityLog self/>}
    {/* 操作多半在頁面下方按，訊息放在頁首會被捲出畫面；改成黏在頁首下方的提示列。 */}
    {error&&<p className="hr-request-error hr-portal-toast" role="alert"><span>{error}</span><button type="button" className="hr-portal-toast-close" aria-label="關閉訊息" onClick={()=>setError('')}><X size={16} aria-hidden="true"/></button></p>}
    {operationMessage&&<p className="hr-request-success hr-portal-toast" role="status"><span>{operationMessage}</span><button type="button" className="hr-portal-toast-close" aria-label="關閉訊息" onClick={()=>setOperationMessage('')}><X size={16} aria-hidden="true"/></button></p>}
    {data.role==='agency'&&<HrAgencyWorkspaceTabs mode="member" agencyType={data.agencyType} agencyId={data.agencyId} data={data} activeTab={activeWorkspaceTab} onNavigate={navigateWorkspaceTab} isAgencyAdmin={data.isAgencyAdmin} editingEmployer={!!editingEmployer} handlers={{ refresh, editEmployer: beginEmployerEdit, caseStatus: updateCaseStatus, openWorkerProfile: setProfileWorker, openWorkerProgress: setProgressWorker, downloadResume: downloadWorkerResume, resumeLoading: resumePdfLoading, addWorker: beginWorkerEdit, editWorker: beginWorkerEdit, toggleWorker, deleteWorker, submitCandidate: (route, workerId, notes) => submitWorkflow({type:'job-order-candidate',routeId:route.id,workerId,notes}), submitCandidatesBatch: (route, workerIds, notes) => submitWorkflow({type:'job-order-candidate-batch',routeId:route.id,workerIds,notes}), withdrawCandidate, withdrawing, saveApplicationStep, saveApplicationSteps, stepSaving }} act={{ employerId: actEmployerId, onEmployerChange: value => { setActEmployerId(value); setActShowLog(false); }, showLog: actShowLog, onToggleLog: () => setActShowLog(current => !current), orderForm, setOrderForm, orderEditForm, setOrderEditForm, orderSubmitting, orderFormError, clearOrderFormError: () => setOrderFormError(null), submitOrderForEmployer, editOrder, editingOrderId, cancelOrderEdit, submitOrderEdit, deleteOrder, formAgencies: activeTaiwanAgencies }} slots={agencySlots} />}
    {activeWorkspaceTab==='matching'&&data.role==='employer'&&(isEmployerOrderCreatePage?<section className="hr-member-card employer-orders employer-order-create-page">
      <div className="order-create-heading"><button type="button" className="order-create-back" onClick={()=>setWorkspaceUrl('/hr/matching')}><ArrowLeft size={18} aria-hidden="true"/>返回我的需求</button><span className="orders-eyebrow">EMPLOYER PORTAL</span><h2>建立需求單</h2><p>填寫需求內容，送出後即可開始媒合並追蹤指定人選。</p></div>
      <EmployerOrderForm data={data} activeTaiwanAgencies={activeTaiwanAgencies} orderForm={orderForm} setOrderForm={setOrderForm} submitOrder={submitOrder} orderSubmitting={orderSubmitting} orderFormError={orderFormError} clearOrderFormError={()=>setOrderFormError(null)}/>
    </section>:isEmployerOrderPickPage?(()=>{
      const order=data.jobOrders.find(row=>Number(row.id)===Number(employerPickOrderId));
      const pickOpen=order?orderAllowsPicking(order,data.orderAgencies,data.orderRoutes,data.orderCandidates):false;
      const selectedWorkerIds=new Set(order?data.orderCandidates.filter(candidate=>Number(candidate.job_order_id)===Number(order.id)&&!isEmployerWithdrawn(candidate)&&!isWithdrawnRecommendation(candidate)).map(candidate=>Number(candidate.worker_id)):[]);
      const pickWorkers=pickOpen?sortByRecommendation((data.availableWorkers||[]).filter(worker=>workerJobTypeMatchesOrder(worker.job_preference,order.job_type)&&!selectedWorkerIds.has(Number(worker.id)))):[];
      return <section className="hr-member-card employer-orders employer-order-create-page employer-order-pick-page">
        <div className="order-create-heading"><button type="button" className="order-create-back" onClick={()=>setWorkspaceUrl('/hr/matching')}><ArrowLeft size={18} aria-hidden="true"/>返回我的需求</button><span className="orders-eyebrow">EMPLOYER PORTAL</span><h2>挑選區</h2><p>從下方人選中挑選合適的工作者，確認後可回到我的需求查看指定人選進度。</p></div>
        {pickOpen?<HrEmployerShortlist key={`${order.id}:${order.job_type}`} order={order} workers={pickWorkers} onProfile={setProfileWorker} onDownload={worker=>void downloadWorkerResume(worker)} downloading={resumePdfLoading} onConfirm={worker=>selectOrderWorker(order,worker)} onConfirmBatch={workers=>selectOrderWorkersBatch(order,workers)}/>:<div className="orders-empty"><strong>{order?ORDER_PICK_CLOSED_MESSAGE:'找不到這張需求單。'}</strong><button type="button" onClick={()=>setWorkspaceUrl('/hr/matching')}>返回我的需求</button></div>}
      </section>;
    })():<section id="employer-orders" className="hr-member-card employer-orders">
      <div className="orders-heading"><div><span className="orders-eyebrow">EMPLOYER PORTAL</span><h2>我的需求</h2><p>查看需求單、指定人選與面試進度。</p></div><div className="orders-header-actions"><span className="orders-count">{orderProgressCounts(data.jobOrders,data.orderAgencies,data.orderRoutes,data.orderCandidates).active} 張進行中需求單</span><button type="button" className="new-order-button" onClick={()=>setWorkspaceUrl('/hr/matching/new')}><Plus size={17} aria-hidden="true"/>新增需求單</button></div></div>
      <div className="orders-section"><div className="orders-section-heading"><h3>我的需求與指定人選</h3><div className="orders-heading-side"><span>{orderProgressCounts(data.jobOrders,data.orderAgencies,data.orderRoutes,data.orderCandidates).active} 張進行中需求單</span>{data.jobOrders.length>1&&<div className="orders-fold-actions"><button type="button" onClick={()=>setCollapsedOrders(Object.fromEntries(data.jobOrders.map(row=>[row.id,true])))}>全部收合</button><button type="button" onClick={()=>setCollapsedOrders(Object.fromEntries(data.jobOrders.map(row=>[row.id,false])))}>全部展開</button></div>}</div></div><HrSearchBar value={employerOrderQuery} onChange={setEmployerOrderQuery} placeholder="搜尋需求單編號、工作類型或人選姓名…" ariaLabel="搜尋需求單" style={{marginBottom:12}}/>{data.jobOrders.length>0&&(()=>{const progressCounts=orderProgressCounts(data.jobOrders,data.orderAgencies,data.orderRoutes,data.orderCandidates);return <div className="doc-filter-bar order-filter-bar" role="group" aria-label="需求單進度篩選">{ORDER_PROGRESS_FILTERS.map(([key,label])=><button type="button" key={key} className={`doc-filter${orderProgressFilter===key?' is-active':''}`} aria-pressed={orderProgressFilter===key} onClick={()=>setOrderProgressFilter(key)}><span>{label}</span>{key!=='all'&&<b>{progressCounts[key]}</b>}</button>)}</div>})()}{data.jobOrders.length>0&&filterOrdersByProgress(data.jobOrders,orderProgressFilter,data.orderAgencies,data.orderRoutes,data.orderCandidates).filter(order=>{const q=employerOrderQuery.trim().toLowerCase();return !q||[order.id,`#${order.id}`,order.job_type,order.description,...data.orderCandidates.filter(candidate=>Number(candidate.job_order_id)===Number(order.id)).map(candidate=>candidate.worker_name)].some(value=>String(value||'').toLowerCase().includes(q));}).length===0&&<div className="orders-empty"><strong>目前沒有符合的需求單。</strong><button type="button" onClick={()=>{setOrderProgressFilter('all');setEmployerOrderQuery('');}}>顯示全部需求單</button></div>}{data.jobOrders.length?filterOrdersByProgress(data.jobOrders,orderProgressFilter,data.orderAgencies,data.orderRoutes,data.orderCandidates).filter(order=>{const q=employerOrderQuery.trim().toLowerCase();return !q||[order.id,`#${order.id}`,order.job_type,order.description,...data.orderCandidates.filter(candidate=>Number(candidate.job_order_id)===Number(order.id)).map(candidate=>candidate.worker_name)].some(value=>String(value||'').toLowerCase().includes(q));}).map(order=>{const dispatches=data.orderAgencies.filter(row=>Number(row.job_order_id)===Number(order.id));const pickAllowed=orderAllowsPicking(order,data.orderAgencies,data.orderRoutes,data.orderCandidates);const statusLabel=({open:'媒合中',sent:'已送出',filled:'已額滿',cancelled:'已取消'})[order.status]||order.status;const orderCollapsed=collapsedOrders[order.id]!==false&&editingOrderId!==Number(order.id);return <article className={`job-order-card${orderCollapsed?' is-collapsed':''}`} key={order.id}><header className="job-order-header"><button type="button" className="job-order-toggle" aria-expanded={!orderCollapsed} onClick={()=>setCollapsedOrders(current=>({...current,[order.id]:current[order.id]===false}))}><div><span className="job-order-number">需求單 #{order.id} · {order.job_type}</span><h4>{orderTitle(order,data.orderCandidates)}</h4><small className="job-order-next">{orderJourney(order,data.orderAgencies,data.orderRoutes,data.orderCandidates).next}</small></div><span className={`order-status status-${order.status}`}>{statusLabel}</span><ChevronDown className="job-order-chevron" size={18} aria-hidden="true"/></button></header>{!orderCollapsed&&<div className="job-order-body"><OrderJourney order={order} data={data}/>{canEditEmployerOrder(order,data.orderRoutes,data.orderCandidates)&&editingOrderId!==Number(order.id)&&<div className="candidate-actions" style={{padding:'10px 16px 0'}}><button type="button" onClick={()=>editOrder(order)}>編輯需求</button><button type="button" className="candidate-reject" onClick={()=>void deleteOrder(order)}>刪除需求</button></div>}{!canEditEmployerOrder(order,data.orderRoutes,data.orderCandidates)&&canCancelOrder(order,data.orderCandidates)&&<div className="candidate-actions" style={{padding:'10px 16px 0'}}><button type="button" className="candidate-reject" onClick={()=>void cancelEmployerOrder(order)}>取消需求</button></div>}{editingOrderId===Number(order.id)&&<form className="worker-form order-form" onSubmit={event=>submitOrderEdit(event,order)}><label>工作類型<select value={orderEditForm.jobType} onChange={event=>setOrderEditForm(current=>({...current,jobType:event.target.value}))}><option value="家庭看護">家庭看護</option><option value="家庭幫傭">家庭幫傭</option><option value="機構看護工">機構看護工</option><option value="工廠技術工">工廠技術工</option><option value="農工">農工</option></select></label><label>需求人數<input type="number" min="1" max="100" required value={orderEditForm.headcount} onChange={event=>setOrderEditForm(current=>({...current,headcount:event.target.value}))}/></label><label>預計到職日期<input type="date" value={orderEditForm.expectedStartDate} onChange={event=>setOrderEditForm(current=>({...current,expectedStartDate:event.target.value}))}/></label><label className="form-wide">工作內容／條件<textarea rows="3" value={orderEditForm.description} onChange={event=>setOrderEditForm(current=>({...current,description:event.target.value}))}/></label><OptionalFields title="預計月薪、工作天數、發文日（選填）" hasValue={Boolean(orderEditForm.monthlySalary||orderEditForm.workMonths||orderEditForm.workDays||orderEditForm.issueDate)}><label>預計月薪（新臺幣，選填）<input type="number" min="1" max="1000000" inputMode="numeric" value={orderEditForm.monthlySalary} onChange={event=>setOrderEditForm(current=>({...current,monthlySalary:event.target.value}))}/></label><WorkPeriodFields months={orderEditForm.workMonths} days={orderEditForm.workDays} onChange={patch=>setOrderEditForm(current=>({...current,...patch}))}/><label>發文日（選填）<input type="date" value={orderEditForm.issueDate} onChange={event=>setOrderEditForm(current=>({...current,issueDate:event.target.value}))}/><small>備註：自發文日起 6+3 個月有效期限。還沒拿到核准函可先留空，拿到後請立刻補上。</small></label></OptionalFields>{needsCareRecipient(orderEditForm.jobType)&&<CareRecipientFields value={orderEditForm.careRecipient} onChange={careRecipient=>setOrderEditForm(current=>({...current,careRecipient}))}/>}{(()=>{const agencyId=Number(data.employers[0]?.agency_id||0);return <><label>指定業務（選填）<select value={orderEditForm.brokerMemberId} onChange={event=>setOrderEditForm(current=>({...current,brokerMemberId:event.target.value}))}><option value="">不指定業務</option>{data.agencyContacts.filter(member=>Number(member.agency_id)===agencyId).map(member=><option key={member.id} value={member.id}>{member.display_name}</option>)}</select></label><div className="candidate-actions"><button type="submit" disabled={orderSubmitting}>儲存修改</button><button type="button" onClick={cancelOrderEdit}>取消</button></div></>})()}</form>}<details className="order-fold" open><summary>需求內容</summary><div className="job-order-facts"><div><small>需求人數</small><strong>{order.headcount} 人</strong></div><div><small>預計到職</small><strong>{order.expected_start_date?String(order.expected_start_date).slice(0,10):'未指定'}</strong></div><div><small>所屬仲介</small><strong>{dispatches[0]?.taiwan_agency_name||'等待指派'}</strong></div>{order.monthly_salary&&<div><small>預計月薪</small><strong>{formatMoney(order.monthly_salary, 'TWD')}</strong></div>}{(order.work_months!=null||order.work_days!=null)?<div><small>工作天數</small><strong>{order.work_months||0} 個月 {order.work_days||0} 日</strong></div>:null}{order.issue_date?<div><small>發文日</small><strong>{String(order.issue_date).slice(0,10)}</strong><small>自發文日起 6+3 個月有效期限</small></div>:null}</div>{order.description&&<p className="job-order-description">{order.description}</p>}<CareRecipientSummary value={order.care_recipient}/></details>{pickAllowed?<div className="candidate-actions order-pick-entry" style={{padding:'10px 16px'}}><button type="button" className="order-pick-button" onClick={()=>setWorkspaceUrl(`/hr/matching/pick/${Number(order.id)}`)}>挑選人選</button></div>:order.status==='open'?<p className="job-order-description">{ORDER_PICK_CLOSED_MESSAGE}</p>:null}<details className="order-fold" open><summary>仲介與指定人選</summary><div className="order-agency-list">{dispatches.length?dispatches.map(dispatch=>{const candidates=data.orderCandidates.filter(candidate=>Number(candidate.job_order_id)===Number(order.id)&&Number(candidate.taiwan_agency_id)===Number(dispatch.taiwan_agency_id));return <section className="order-agency-card" key={dispatch.id}><div className="order-agency-heading"><div><small>台灣仲介機構</small><strong>{dispatch.taiwan_agency_name}</strong></div><span>{dispatch.broker_name?`業務：${dispatch.broker_name}`:'尚未指定業務'}</span></div>{candidates.length>0&&<div className="candidate-list"><h5>指定人選與面試</h5>{orderJourney(order,data.orderAgencies,data.orderRoutes,data.orderCandidates).actionable&&candidates.some(candidate=>candidate.status!=='passed'&&candidate.status!=='rejected')&&<div className="candidate-interview-form" style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'end',marginBottom:10}}><label>批次面試時間（台灣時間）<input type="datetime-local" value={batchInterviewAt} onChange={event=>setBatchInterviewAt(event.target.value)}/></label><button type="button" disabled={batchInterviewSaving||!candidates.some(candidate=>batchInterviewIds[candidate.id])} onClick={()=>void submitBatchInterview(candidates)}>{batchInterviewSaving?'安排中…':`批次安排面試（${candidates.filter(candidate=>batchInterviewIds[candidate.id]).length} 位）`}</button><small>勾選下方人選後一次安排；撞期的人選會逐位回報，不影響其他人。</small>{batchInterviewResults.filter(row=>candidates.some(candidate=>Number(candidate.id)===Number(row.id))).map(row=><p key={row.id} role="status" style={{flexBasis:'100%',margin:0,color:row.ok?'#176b54':'#c0392b'}}>{row.name}：{row.ok?'面試已安排':row.error}</p>)}</div>}{candidates.map(candidate=><div className="candidate-card" key={candidate.id}><div>{orderJourney(order,data.orderAgencies,data.orderRoutes,data.orderCandidates).actionable&&candidate.status!=='passed'&&candidate.status!=='rejected'&&<label style={{display:'inline-flex',gap:6,alignItems:'center',marginRight:8}}><input type="checkbox" aria-label={`批次面試勾選 ${candidate.worker_name}`} checked={!!batchInterviewIds[candidate.id]} onChange={event=>setBatchInterviewIds(current=>({...current,[candidate.id]:event.target.checked}))}/>批次</label>}<strong>{candidate.worker_name}</strong><small>{recommendationStatus(candidate)}</small>{interviewTimeLabel(candidate)&&<small>{interviewTimeLabel(candidate)}</small>}</div>{orderJourney(order,data.orderAgencies,data.orderRoutes,data.orderCandidates).actionable&&candidate.status!=='passed'&&candidate.status!=='rejected'&&(interviewDraft?.id===candidate.id?<form className="candidate-interview-form" onSubmit={event=>{event.preventDefault();void submitInterview(candidate);}}><label>面試時間（台灣時間）<input type="datetime-local" required value={interviewDraft.value} min={interviewDraft.min} onChange={event=>setInterviewDraft(current=>({...current,value:event.target.value}))}/></label><div className="candidate-actions"><button type="submit" disabled={interviewSaving}>{interviewSaving?'儲存中…':'確認安排'}</button><button type="button" disabled={interviewSaving} onClick={()=>setInterviewDraft(null)}>取消</button></div></form>:<div className="candidate-actions"><button type="button" onClick={()=>setInterviewDraft({id:candidate.id,value:interviewIsoToInput(candidate.interview_at),min:interviewIsoToInput(new Date().toISOString())})}>{candidate.status==='scheduled'?'更改面試時間':'安排面試'}</button><button type="button" onClick={()=>interviewDecision(candidate,'passed',order)}>錄用</button><button type="button" className="candidate-reject" onClick={()=>interviewDecision(candidate,'rejected',order)}>未錄用</button>{canWithdrawCandidate(candidate)&&<button type="button" className="candidate-reject" onClick={()=>void withdrawPickedCandidate(candidate)}>撤回人選</button>}</div>)}</div>)}</div>}</section>}) : pickAllowed?<div className="order-awaiting"><span>1</span><div><strong>請挑選工作者</strong><small>需求已建立，請按「挑選人選」進入挑選區，從所屬仲介已認證的菲律賓仲介工作者中挑選。</small></div></div>:null}</div></details></div>}</article>}):<div className="orders-empty"><span>＋</span><strong>目前沒有需求單。</strong><p>使用上方「新增需求單」按鈕建立第一筆需求，並開始追蹤媒合進度。</p></div>}</div></section>)}
    {data.role!=='agency'&&employerEditForm}
    {workerEditorOpen&&<div className="progress-modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)void requestCloseWorkerEditor()}}><section ref={workerEditorDialogRef} tabIndex={-1} onKeyDown={handleWorkerEditorKeyDown} className="progress-modal worker-edit-modal" role="dialog" aria-modal="true" aria-labelledby="worker-edit-title"><header className="progress-modal-header"><div><span>工作者資料</span><h2 id="worker-edit-title">{editingWorker?.id?'編輯工作者':'新增工作者'}</h2></div><button type="button" className="progress-modal-close" aria-label="關閉工作者表單" onClick={()=>void requestCloseWorkerEditor()}>×</button></header><form className="worker-form worker-edit-form" onSubmit={saveWorker}>{workerDraftRestored&&<p className="form-wide" role="status">已還原未送出的草稿，送出成功後會清除；照片不會保存。</p>}<div className="resume-form-section form-wide"><h3>基本聯絡資料</h3>{(data.role==='worker'||isPhilippinesOperator)&&<div className="resume-import-box"><div className="resume-file-field"><span>上傳 PDF 履歷更新資料</span><HrFilePicker accept="application/pdf,.pdf" onChange={importWorkerResumePdf} disabled={resumeImporting||resumePhotoLoading}/></div><small>讀取到的欄位會先填入表單；確認內容後按「儲存工作者」才會更新。支援一般 PDF 與掃描檔 PDF（掃描檔以文字辨識讀取，請仔細核對），檔案上限 15 MB。</small>{resumeImporting&&<p role="status">正在讀取履歷 PDF…</p>}{resumeImportMessage&&<p role="status">{resumeImportMessage}</p>}</div>}<div className="resume-form-grid"><PersonNameFields name="name" label="姓名" value={workerForm.name} required onChange={name=>setWorkerForm(current=>({...current,name}))}/><HrNationalitySelect value={workerForm.nationality} onChange={nationality=>setWorkerForm(current=>({...current,nationality}))}/><label>聯絡電話<input value={workerForm.phone} onChange={event=>setWorkerForm(current=>({...current,phone:event.target.value}))}/></label><label>Email<input type="email" value={workerForm.email} onChange={event=>setWorkerForm(current=>({...current,email:event.target.value}))}/></label><label>工作意向<select required value={workerForm.jobPreference} onChange={event=>setWorkerForm(current=>({...current,jobPreference:event.target.value}))}><option value="">請選擇</option><option value="家庭幫傭">家庭幫傭</option><option value="家庭看護">家庭看護</option><option value="工廠技術工">工廠技術工</option><option value="農工">農工</option><option value="機構看護工">機構看護工</option></select></label><div className="resume-photo-field"><span>履歷照片</span><HrFilePicker accept="image/jpeg,image/png" onChange={uploadWorkerPhoto} hasValue={Boolean(workerForm.resumeProfile.photoDataUrl)}/>{error&&<small role="alert" style={{color:'#b91c1c',display:'block',marginTop:6}}>{error}</small>}{workerForm.resumeProfile.photoDataUrl&&<><img src={workerForm.resumeProfile.photoDataUrl} alt="履歷照片預覽"/><button type="button" className="table-action" onClick={()=>setPhotoCropFile(workerForm.resumeProfile.photoDataUrl)}>重新裁切照片</button></>}</div></div></div>{(()=>{const groups=WORKER_RESUME_GROUPS.length;const started=WORKER_RESUME_GROUPS.filter(group=>group.fields.some(([field])=>{const value=workerForm.resumeProfile[field];return Array.isArray(value)?value.length>0:String(value||'').trim()!=='';})).length;return <div className="resume-completion form-wide"><div><strong>履歷填寫進度</strong><span>已填寫 {started} / {groups} 個章節</span></div><progress value={started} max={groups} aria-label="履歷章節填寫進度"/></div>})()}{WORKER_RESUME_GROUPS.map(group=><fieldset className="resume-form-section form-wide" key={group.title}><legend>{group.title}</legend>{group.title==='技能與照護經驗'&&<p className="resume-experience-hint" role="note"><Lightbulb size={16} aria-hidden="true"/><span>請填寫完整的照護經驗，有助於雇主和仲介了解工作者的經驗與能力。</span></p>}<div className="resume-form-grid">{group.fields.map(([field,label])=><ResumeFieldEditor key={field} field={field} label={label} workerForm={workerForm} updateWorkerResume={updateWorkerResume}/>) }</div></fieldset>)}<label className="form-wide">備註<textarea rows="3" value={workerForm.notes} onChange={event=>setWorkerForm(current=>({...current,notes:event.target.value}))}/></label><div className="worker-edit-actions"><button type="button" className="worker-edit-cancel" onClick={()=>void requestCloseWorkerEditor()}>取消</button><button disabled={workerSaving||resumePhotoLoading||resumeImporting}>{resumePhotoLoading?'讀取照片中…':resumeImporting?'讀取履歷中…':workerSaving?'儲存中…':'儲存工作者'}</button></div></form></section></div>}
    {photoCropFile&&<HrPhotoCropper file={photoCropFile} onCancel={()=>setPhotoCropFile(null)} onConfirm={photoDataUrl=>{updateWorkerResume('photoDataUrl',photoDataUrl);setPhotoCropFile(null);}}/>}
    {decisionDraft&&<div className="progress-modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget&&!decisionSaving)setDecisionDraft(null)}}><section ref={decisionDialogRef} tabIndex={-1} onKeyDown={handleDecisionKeyDown} className="progress-modal delete-worker-modal" role="dialog" aria-modal="true" aria-labelledby="decision-title" aria-describedby="decision-note"><header className="progress-modal-header"><div><span>{decisionDraft.status==='passed'?'錄用人選':'未錄用'}</span><h2 id="decision-title">{decisionDraft.status==='passed'?`確認錄用 ${decisionDraft.candidate.worker_name}？`:`確認未錄用 ${decisionDraft.candidate.worker_name}？`}</h2></div><button type="button" className="progress-modal-close" aria-label="關閉確認" disabled={decisionSaving} onClick={()=>setDecisionDraft(null)}>×</button></header><div className="progress-modal-body"><dl className="decision-facts"><dt>需求單</dt><dd>{decisionDraft.order?`#${decisionDraft.order.id} · ${decisionDraft.order.job_type}`:'—'}</dd><dt>工作者</dt><dd>{decisionDraft.candidate.worker_name}</dd>{interviewTimeLabel(decisionDraft.candidate)&&<><dt>面試</dt><dd>{interviewTimeLabel(decisionDraft.candidate).replace(/^面試時間：/,'')}</dd></>}</dl><p className="decision-note" id="decision-note">{decisionDraft.status==='passed'?'錄用後會建立正式申辦案件，台灣仲介與菲律賓仲介會在「來台程序」看到這件案件並開始辦件。':'這位人選會標記為未錄用，不會建立案件；需求單仍可繼續挑選其他人選。'}</p><div className="worker-edit-actions"><button type="button" className="worker-edit-cancel" disabled={decisionSaving} onClick={()=>setDecisionDraft(null)}>取消</button><button type="button" className={decisionDraft.status==='passed'?'decision-confirm':'worker-delete-confirm'} autoFocus disabled={decisionSaving} onClick={()=>void confirmInterviewDecision()}>{decisionSaving?'處理中…':decisionDraft.status==='passed'?'確認錄用':'確認未錄用'}</button></div></div></section></div>}
    {workerToDelete&&<div className="progress-modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget){setWorkerToDelete(null);setDeleteWorkerError('')}}}><section ref={deleteWorkerDialogRef} tabIndex={-1} onKeyDown={handleDeleteWorkerKeyDown} className="progress-modal delete-worker-modal" role="dialog" aria-modal="true" aria-labelledby="delete-worker-title"><header className="progress-modal-header"><div><span>移除工作者</span><h2 id="delete-worker-title">{`確定將工作者「${workerToDelete.name}」從此仲介移除？`}</h2></div><button type="button" className="progress-modal-close" aria-label="關閉移除確認" onClick={()=>{setWorkerToDelete(null);setDeleteWorkerError('')}}>×</button></header><div className="progress-modal-body"><p className="delete-worker-error">只會清除該工作者的所屬仲介，不會刪除工作者資料或申辦紀錄。</p>{deleteWorkerError&&<p className="delete-worker-error" role="alert">{deleteWorkerError}</p>}<div className="worker-edit-actions"><button type="button" className="worker-edit-cancel" onClick={()=>{setWorkerToDelete(null);setDeleteWorkerError('')}}>取消</button><button type="button" className="worker-delete-confirm" onClick={confirmDeleteWorker}>移除工作者</button></div></div></section></div>}
    {activeWorkspaceTab==='basic'&&data.role === 'worker' && viewedWorker && <section className="hr-member-card resume-profile-card"><header className="resume-profile-header"><div><span className="orders-eyebrow">WORKER PROFILE</span><h2>我的資料</h2><p>完善履歷資料，讓合作仲介與雇主了解你的技能和工作經驗。</p></div><div><button type="button" disabled={resumePdfLoading} onClick={()=>void downloadWorkerResume(viewedWorker)}>{resumePdfLoading?'產生中…':'下載履歷 PDF'}</button><button type="button" onClick={()=>beginWorkerEdit(viewedWorker)}>編輯履歷</button></div></header><div className="worker-detail resume-contact"><p>姓名：{viewedWorker.name}</p><p>國籍：{viewedWorker.nationality||'—'}</p><p>電話：{viewedWorker.phone||'—'}</p><p>Email：{viewedWorker.email||'—'}</p><p>工作意向：{viewedWorker.job_preference||'—'}</p></div>{resumeViewPhoto&&<img className="resume-profile-photo" src={resumeViewPhoto} alt="履歷照片"/>}<WorkerResumeSections profile={viewedWorker.resume_profile}/></section>}
    {activeWorkspaceTab==='basic'&&data.role==='worker'&&workerCases.length>0&&<section className="hr-member-card"><h2>台灣仲介業務</h2>{workerCases.map(item=><p key={item.id}>{item.case_number} · {item.broker_name||'尚未指定'}</p>)}</section>}
    {activeWorkspaceTab==='agencyEmployer'&&data.role === 'employer' && !!data.cases.length && <HrEmployerCaseRecords data={data} onProgress={setProgressWorker} />}
    {activeWorkspaceTab==='agencyEmployer'&&data.role === 'employer' && !progressWorker && data.workers.some(item=>!item.sharedAgencyCaseOnly) && <HrEmployerWorkerRecords data={data} onProgress={setProgressWorker} onProfile={setProfileWorker} onResume={downloadWorkerResume} resumeLoading={resumePdfLoading} />}
    {activeWorkspaceTab==='documents'&&data.role==='employer'&&<HrEmployerDocuments employers={data.employers}/>}
    {((activeWorkspaceTab==='documents'&&data.role!=='agency')||(activeWorkspaceTab==='start'&&data.role==='worker'))&&documentsExtra}
    {activeWorkspaceTab==='training'&&data.role==='worker'&&<HrWorkerTraining courses={data.trainingCourses||[]} loadError={data.trainingCoursesError||null} consent={<HrStudentConsent/>}/>}
    {activeWorkspaceTab==='process'&&data.role!=='agency'&&<section className="hr-member-card"><h2>來台程序</h2><HrSearchBar value={processCaseQuery} onChange={setProcessCaseQuery} placeholder="搜尋案件編號、工作者或雇主" ariaLabel="搜尋案件" style={{marginBottom:12}}/>{workerCases.length?(()=>{const query=processCaseQuery.trim().toLowerCase();const shown=query?workerCases.filter(caseItem=>[caseItem.case_number,caseItem.worker_name,caseItem.employer_name].some(value=>String(value||'').toLowerCase().includes(query))):workerCases;if(!shown.length)return <p className="process-case-empty">找不到符合的案件。</p>;return shown.map(caseItem=>{const caseSteps=data.applicationSteps.filter(step=>Number(step.case_id)===Number(caseItem.id));const doneCount=caseSteps.filter(step=>step.completed_on).length;const nextStep=caseSteps.find(step=>!step.completed_on);/* 案件多時先列清單，點開才顯示 26 個步驟；只有一件時直接展開。 */const open=openProcessCases[caseItem.id]??workerCases.length===1;return <div className={`worker-case process-case${open?'':' is-collapsed'}`} key={caseItem.id}><h3><button type="button" className="process-case-toggle" aria-expanded={open} onClick={()=>setOpenProcessCases(current=>({...current,[caseItem.id]:!open}))}><span className="process-case-title"><span>{[caseItem.case_number,data.role!=='worker'&&caseItem.worker_name,caseItem.employer_name].filter(Boolean).join(' · ')}</span><small>{nextStep?<><span>下一步：</span><span>{nextStep.label}</span></>:'所有步驟已完成'}</small></span><b className="process-case-count" title="已完成">{doneCount}/{caseSteps.length}</b><ChevronDown className="process-case-chevron" size={18} aria-hidden="true"/></button></h3>{open&&<>{data.role==='agency'&&<HrNextSteps kind="case" steps={caseSteps} agencyType={data.agencyType}/>}<HrProcessRoutes steps={caseSteps} canEditStep={step=>canManageCaseProgress&&canManageStep('agency',data.agencyType,step.step_key)} stepSaving={stepSaving} onSave={saveApplicationStep} onSaveBatch={saveApplicationSteps}/></>}</div>})})():<p>目前沒有來台申請程序。</p>}</section>}
    {activeWorkspaceTab==='basic'&&data.role==='worker'&&!!data.employers.length && <HrWorkerEmployerRecords data={data} />}
    {activeWorkspaceTab==='basic'&&!!data.agencies.length && data.role === 'worker' && <section className="hr-member-card"><h2>所屬仲介</h2><ul>{data.agencies.map(item => <li key={item.id}>{item.name}（{item.country || (item.agency_type === 'taiwan' ? '台灣' : '菲律賓')}）</li>)}</ul></section>}
    {profileWorker && <div className="progress-modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setProfileWorker(null)}}><section ref={profileDialogRef} tabIndex={-1} onKeyDown={handleProfileKeyDown} className="progress-modal profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-modal-title"><header className="progress-modal-header"><div><span>工作者資料</span><h2 id="profile-modal-title">{profileWorker.name}</h2></div><div className="profile-modal-actions"><button type="button" className="profile-edit-action" disabled={resumePdfLoading} onClick={()=>void downloadWorkerResume(profileWorker)}>{resumePdfLoading?'產生中…':'下載履歷 PDF'}</button>{isPhilippinesOperator&&Number(profileWorker.agency_id)===Number(data.agencyId)&&<button type="button" className="profile-edit-action" onClick={()=>{setProfileWorker(null);beginWorkerEdit(profileWorker)}}>編輯資料</button>}<button type="button" className="progress-modal-close" aria-label="關閉工作者資料" onClick={()=>setProfileWorker(null)}>×</button></div></header><div className="progress-modal-body"><div className="worker-detail"><p>姓名：{profileWorker.name}</p><p>國籍：{profileWorker.nationality||'—'}</p><p>電話：{profileWorker.phone||'—'}</p><p>Email：{profileWorker.email||'—'}</p><p>工作意向：{profileWorker.job_preference||'—'}</p><p>狀態：{profileWorker.status==='active'?'啟用':'停用'}</p></div>{resumeViewPhoto&&<img className="resume-profile-photo" src={resumeViewPhoto} alt="履歷照片"/>}<WorkerResumeSections profile={profileWorker.resume_profile}/>{profileWorker.notes&&<div className="profile-notes"><strong>備註</strong><p>{profileWorker.notes}</p></div>}</div></section></div>}
    {progressWorker && <div className="progress-modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setProgressWorker(null)}}><section ref={progressDialogRef} tabIndex={-1} onKeyDown={handleProgressKeyDown} className="progress-modal" role="dialog" aria-modal="true" aria-labelledby="progress-modal-title"><header className="progress-modal-header"><div><span>案件進度</span><h2 id="progress-modal-title">{progressWorker.name}</h2></div><button type="button" className="progress-modal-close" aria-label="關閉進度視窗" onClick={()=>setProgressWorker(null)}>×</button></header><div className="progress-modal-body"><div className="worker-detail"><p>國籍：{progressWorker.nationality||'—'}</p><p>工作意向：{progressWorker.job_preference||'—'}</p><p>所屬仲介：{data.agencies.find(row=>Number(row.id)===Number(progressWorker.agency_id))?.name||'—'}</p></div>{data.cases.filter(item=>Number(item.worker_id)===Number(progressWorker.id)).map(caseItem=>{const steps=data.applicationSteps.filter(step=>Number(step.case_id)===Number(caseItem.id));const requirements=data.requirements.filter(item=>Number(item.case_id)===Number(caseItem.id));return <article className="progress-modal-case" key={caseItem.id}><h3>{caseItem.case_number} · {caseItem.employer_name||'雇主未指定'}</h3><h4>必要文件</h4>{requirements.length?<ul className="progress-document-list">{requirements.map(item=><li key={item.id}><span>{item.name}</span><strong className={`doc-status doc-${item.applicable?item.status:'na'}`}>{!item.applicable?'不適用':({missing:'待收件',submitted:'待審核',approved:'已合格',returned:'退件待修正'}[item.status]||item.status)}</strong></li>)}</ul>:<p>此案件尚無必要文件資料。</p>}<h4>來台程序</h4>{steps.map(step=>{const canEdit=data.role==='agency';return <form className="progress-step" key={step.id} onSubmit={event=>saveApplicationStep(event,step)}><strong>{step.label}</strong><HrStepDateFields key={`${step.step_key}-${step.updated_at||''}`} step={step} disabled={!canEdit}/>{canEdit&&<button disabled={stepSaving===`${step.case_id}:${step.step_key}`}>{stepSaving===`${step.case_id}:${step.step_key}`?'儲存中…':'儲存'}</button>}</form>})}</article>})}{data.cases.every(item=>Number(item.worker_id)!==Number(progressWorker.id))&&<p>此工作者目前沒有申辦案件。</p>}</div></section></div>}
    {returnDocument&&<div className="progress-modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget){setReturnDocument(null);setReturnError('')}}}><section ref={reviewDialogRef} tabIndex={-1} onKeyDown={handleReviewDialogKeyDown} className="progress-modal review-document-modal" role="dialog" aria-modal="true" aria-labelledby="return-document-title"><header className="progress-modal-header"><div><span>文件審核</span><h2 id="return-document-title">退回「{returnDocument.name}」</h2></div><button type="button" className="progress-modal-close" aria-label="關閉補件原因視窗" onClick={()=>{setReturnDocument(null);setReturnError('')}}>×</button></header><form className="progress-modal-body return-document-form" onSubmit={submitDocumentReturn}><p>工作者會看到這段說明，請具體指出需要修正或補交的內容。</p><label htmlFor="document-return-reason">補件原因（必填）</label><textarea id="document-return-reason" autoFocus required rows={5} value={returnReason} onChange={event=>setReturnReason(event.target.value)} aria-describedby={returnError?'document-return-error':undefined}/>{returnError&&<p id="document-return-error" className="delete-worker-error" role="alert">{returnError}</p>}<div className="worker-edit-actions"><button type="button" className="worker-edit-cancel" disabled={reviewSaving} onClick={()=>{setReturnDocument(null);setReturnError('')}}>取消</button><button type="submit" disabled={reviewSaving}>{reviewSaving?'送出中…':'退回並通知工作者'}</button></div></form></section></div>}
    <section className="workspace-chat-page" hidden={activeWorkspaceTab!=='chat'}><HrChat /></section>
    <footer className="hr-member-footer"><span translate="no">{pickLang(lang,'資料僅供授權帳號查閱。','Data is available to authorized accounts only.','Available lamang ang data sa mga awtorisadong account.')}</span> · <a href="/privacy" translate="no">{pickLang(lang,'隱私權政策','Privacy Policy','Patakaran sa Privacy')}</a></footer>

  </main>;
}
