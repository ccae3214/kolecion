"use client";

// 工作者首頁補齊（第四輪第 4、9、13 項）：下一步依實際卡點排序、面試常駐卡、
// 預計出發日、待辦內容、入境後在台期限。
// 文案三語自帶（zh/en/tl），不靠全站字典翻譯。
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { departureInfo, interviewCard, openCaseTasks, workerNextSteps, workerPostArrivalDeadlines } from '@/lib/hr-worker-home';
import { interviewTimeText } from '@/lib/hr-interview-time';

const COPY = {
  zh: {
    nextTitle: '下一步', nextEmpty: '目前沒有需要你處理的卡點。文件與來台程序有更新時，這裡會先顯示。',
    returned: n => `有 ${n} 份文件被退回，請修正後重新上傳`, interviewNext: '你有一場面試要參加',
    unpaid: n => `有 ${n} 筆學費尚未繳清`, consent: '學員同意書還沒簽署', lagging: '學習進度落後，已經一週沒有學習紀錄',
    missing: n => `還有 ${n} 份必要文件待補`, go: '前往處理', resume: '完善本人履歷', goDocs: '查看文件', goTraining: '前往訓練課程',
    interviewTitle: '面試', interviewUpcoming: '即將面試', interviewPast: '最近一場面試',
    interviewStatus: { scheduled: '已安排', passed: '已錄用', rejected: '未錄用', proposed: '待安排' },
    method: '方式', methodLine: 'LINE（管理者會透過 LINE 與你聯絡）', methodChat: 'Kolecion 聊天室',
    location: '地點／說明', note: '備註', taiwanTime: '台灣時間',
    departure: { ticket: '預計出發日（機票）', expected_entry: '預定入境日', case_expected_start: '預計開始日', actual_entry: '實際入境日' },
    departureNone: '預計出發日尚未排定，排定後會顯示在這裡。',
    tasksTitle: '待辦事項', tasksEmpty: '目前沒有未完成的待辦。', due: '期限',
    deadlinesTitle: '在台期限', overdue: d => `逾期 ${d} 天`, today: '今天到期', daysLeft: d => `剩 ${d} 天`,
    deadlineKinds: { entry_health: '入國健檢', arc_apply: '居留證申請', health_6: '6 個月定期健檢', health_18: '18 個月定期健檢', health_30: '30 個月定期健檢', arc_expiry: '居留證到期', passport_expiry: '護照到期' },
    deadlinesNote: '這些期限逾期可能受罰，請提前與仲介確認安排。',
  },
  en: {
    nextTitle: 'Next step', nextEmpty: 'Nothing is blocking you right now. Updates to your documents and application will show here first.',
    returned: n => `${n} document(s) were returned — please fix and re-upload`, interviewNext: 'You have an interview coming up',
    unpaid: n => `${n} fee(s) still unpaid`, consent: 'Student consent form not signed yet', lagging: 'Learning is behind — no study activity for a week',
    missing: n => `${n} required document(s) still missing`, go: 'Handle now', resume: 'Complete my resume', goDocs: 'View documents', goTraining: 'Go to training',
    interviewTitle: 'Interview', interviewUpcoming: 'Upcoming interview', interviewPast: 'Most recent interview',
    interviewStatus: { scheduled: 'Scheduled', passed: 'Hired', rejected: 'Not hired', proposed: 'To be scheduled' },
    method: 'Method', methodLine: 'LINE (the administrator will contact you on LINE)', methodChat: 'Kolecion chat room',
    location: 'Location / details', note: 'Note', taiwanTime: 'Taiwan time',
    departure: { ticket: 'Expected departure (flight)', expected_entry: 'Expected arrival', case_expected_start: 'Expected start', actual_entry: 'Actual arrival' },
    departureNone: 'No departure date scheduled yet. It will appear here once set.',
    tasksTitle: 'To-do items', tasksEmpty: 'No open to-do items.', due: 'Due',
    deadlinesTitle: 'Deadlines in Taiwan', overdue: d => `${d} day(s) overdue`, today: 'Due today', daysLeft: d => `${d} day(s) left`,
    deadlineKinds: { entry_health: 'Arrival medical exam', arc_apply: 'ARC application', health_6: '6-month medical exam', health_18: '18-month medical exam', health_30: '30-month medical exam', arc_expiry: 'ARC expiry', passport_expiry: 'Passport expiry' },
    deadlinesNote: 'Missing these deadlines can lead to penalties. Please confirm arrangements with your agency in advance.',
  },
  tl: {
    nextTitle: 'Susunod na hakbang', nextEmpty: 'Wala kang kailangang asikasuhin ngayon. Dito lalabas ang mga update sa iyong dokumento at aplikasyon.',
    returned: n => `${n} dokumento ang ibinalik — pakitama at i-upload muli`, interviewNext: 'May paparating kang interview',
    unpaid: n => `${n} bayarin ang hindi pa bayad`, consent: 'Hindi mo pa napipirmahan ang consent form', lagging: 'Isang linggo ka nang hindi nag-aaral — magpatuloy na sa iyong aralin',
    missing: n => `May ${n} dokumento ka pang kailangang ipasa`, go: 'Asikasuhin', resume: 'Kumpletuhin ang resume ko', goDocs: 'Tingnan ang dokumento', goTraining: 'Pumunta sa training',
    interviewTitle: 'Interview', interviewUpcoming: 'Paparating na interview', interviewPast: 'Pinakabagong interview',
    interviewStatus: { scheduled: 'Naka-iskedyul', passed: 'Natanggap', rejected: 'Hindi natanggap', proposed: 'Iskedyul pa lang' },
    method: 'Paraan', methodLine: 'LINE (makikipag-ugnayan sa iyo ang administrator sa LINE)', methodChat: 'Kolecion chat room',
    location: 'Lugar / detalye', note: 'Paalala', taiwanTime: 'oras sa Taiwan',
    departure: { ticket: 'Inaasahang pag-alis (flight)', expected_entry: 'Inaasahang pagdating', case_expected_start: 'Inaasahang simula', actual_entry: 'Aktuwal na pagdating' },
    departureNone: 'Wala pang nakatakdang petsa ng pag-alis. Lalabas ito rito kapag naitakda na.',
    tasksTitle: 'Mga dapat gawin', tasksEmpty: 'Walang bukas na dapat gawin.', due: 'Takdang petsa',
    deadlinesTitle: 'Mga deadline sa Taiwan', overdue: d => `${d} araw nang lampas`, today: 'Takdang petsa ngayon', daysLeft: d => `${d} araw na lang`,
    deadlineKinds: { entry_health: 'Medical exam pagdating', arc_apply: 'Aplikasyon ng ARC', health_6: 'Medical exam sa ika-6 na buwan', health_18: 'Medical exam sa ika-18 buwan', health_30: 'Medical exam sa ika-30 buwan', arc_expiry: 'Pag-expire ng ARC', passport_expiry: 'Pag-expire ng pasaporte' },
    deadlinesNote: 'Maaaring mapatawan ng multa kapag lumampas sa mga deadline na ito. Kumpirmahin nang maaga sa iyong ahensya.',
  },
};

const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
const scrollTo = id => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

export default function HrWorkerHomeCards({ data, cases = [], requirements = [], onNavigate }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const steps = data.applicationSteps || [];
  const trainingUnpaid = (data.trainingCourses || []).filter(course => course.payment_status !== 'paid').length;
  const nextSteps = workerNextSteps({
    requirements,
    interviews: data.workerInterviews || [],
    trainingUnpaidCount: trainingUnpaid,
    consentPending: Boolean(data.consentPending),
    lagging: Boolean(data.learningLagging),
  });
  const interview = interviewCard(data.workerInterviews || []);
  const deadlines = workerPostArrivalDeadlines(data.expiryReminders || []);
  const tasks = openCaseTasks(data.tasks || []);
  const nextText = step => ({
    returned: t.returned(step.count), interview: t.interviewNext, unpaid: t.unpaid(step.count),
    consent: t.consent, lagging: t.lagging, missing: t.missing(step.count),
  })[step.key];
  const nextAction = step => {
    if (step.key === 'returned' || step.key === 'missing') return { label: t.goDocs, run: () => scrollTo('worker-documents') };
    if (step.key === 'unpaid') return { label: t.goTraining, run: () => onNavigate?.('training') };
    if (step.key === 'consent' || step.key === 'lagging') return { label: t.goTraining, run: () => onNavigate?.('training') };
    return { label: t.go, run: () => scrollTo('worker-interview') };
  };
  return <>
    <section className="hr-member-card member-role-home" aria-label={t.nextTitle}>
      <div className="member-home-heading"><div><span className="orders-eyebrow">NEXT STEP</span><h2>{t.nextTitle}</h2>
        {!nextSteps.length && <p>{t.nextEmpty}</p>}</div></div>
      {nextSteps.length > 0 && <div className="member-home-case-list">{nextSteps.map(step => {
        const action = nextAction(step);
        return <article key={step.key}><div><strong>{nextText(step)}</strong>
          {step.names?.length > 0 && <p>{step.names.slice(0, 5).join('、')}</p>}</div>
          <button type="button" onClick={action.run}>{action.label}</button></article>;
      })}</div>}
      <div className="member-home-actions"><button type="button" onClick={() => onNavigate?.('basic')}>{t.resume}</button></div>
    </section>

    {interview && <section id="worker-interview" className="hr-member-card member-role-home">
      <div className="member-home-heading"><div><span className="orders-eyebrow">INTERVIEW</span>
        <h2>{interview.upcoming ? t.interviewUpcoming : t.interviewPast}</h2>
        <p>{interviewTimeText(interview.interview_at)}（{t.taiwanTime}）
          {interview.employer_name ? ` · ${interview.employer_name}` : ''}{interview.job_type ? ` · ${interview.job_type}` : ''}</p>
        <p>{t.interviewStatus[interview.status] || interview.status}
          {interview.method ? ` · ${t.method}：${interview.method === 'chat' ? t.methodChat : t.methodLine}` : ''}</p>
        {interview.location && <p>{t.location}：{interview.location}</p>}
        {interview.note && <p>{t.note}：{interview.note}</p>}
      </div></div>
    </section>}

    {cases.length > 0 && <section className="hr-member-card member-role-home">
      <div className="member-home-heading"><div><span className="orders-eyebrow">DEPARTURE</span>
        <h2>{t.departure.expected_entry}</h2></div></div>
      <div className="member-home-case-list">{cases.map(caseRow => {
        const info = departureInfo({ steps: steps.filter(step => Number(step.case_id) === Number(caseRow.id)), caseRow });
        return <article key={caseRow.id}><div>
          <strong>{caseRow.case_number} · {caseRow.employer_name}</strong>
          <p>{info.date ? `${t.departure[info.source]}：${info.date}${info.detail ? ` · ${info.detail}` : ''}` : t.departureNone}</p>
        </div></article>;
      })}</div>
      {tasks.length > 0 && <><h3>{t.tasksTitle}</h3><div className="member-home-case-list">{tasks.map(task =>
        <article key={task.id}><div><strong>{task.title}</strong>
          <p>{task.case_number || ''}{task.due_date ? ` · ${t.due} ${String(task.due_date).slice(0, 10)}` : ''}</p></div></article>)}
      </div></>}
    </section>}

    {deadlines.length > 0 && <section className="hr-member-card member-role-home">
      <div className="member-home-heading"><div><span className="orders-eyebrow">DEADLINES</span>
        <h2>{t.deadlinesTitle}</h2><p>{t.deadlinesNote}</p></div></div>
      <div className="member-home-case-list">{deadlines.map(item =>
        <article key={`${item.kind}-${item.dueOn}`}><div>
          <strong>{t.deadlineKinds[item.kind] || item.kind} · {item.dueOn}</strong>
          <p>{item.overdue ? t.overdue(Math.abs(item.daysLeft)) : item.daysLeft === 0 ? t.today : t.daysLeft(item.daysLeft)}</p>
        </div></article>)}
      </div>
    </section>}

  </>;
}
