"use client";

import { useEffect, useState } from 'react';
import { trainingEvents, daysUntil, whenLabel, TRAINING_REMINDER_DAYS, nextUpcomingTrainingEvent, reviewCardCount } from '@/lib/hr-worker-training';
import { learningEvidence, studentPace, COMPLETION_EVIDENCE_THRESHOLDS } from '@/lib/hr-training-auto-status';
import HrWorkerLearning from '@/components/HrWorkerLearning';
import HrMandarinTutor from '@/components/HrMandarinTutor';
import { useLanguage } from '@/context/LanguageContext';
import { pickLang } from '@/lib/language';
import { tuitionDueText, paymentInstructionsText } from '@/lib/hr-tc-payment';
import { taipeiDate } from '@/lib/hr-learning-streak';
import { attendanceSummary } from '@/lib/hr-tc-attendance';
import { downloadCompletionCertificatePdf } from '@/lib/hr-tc-certificate-pdf-client';
import { formatMoney } from '@/lib/hr-money';

// 工作者訓練頁：華語家教（N1/N2/A1/A2）+ 已報名課程/學習。
// consent：學員報名及同意書（由 HrMemberPortal 傳入）；今日任務置頂，同意書是其下的提醒卡，不擋任何流程。
export default function HrWorkerTraining({ courses = [], consent = null }) {
  const { lang } = useLanguage();
  const [learningCourseId, setLearningCourseId] = useState(null);
  const [initialUnitId, setInitialUnitId] = useState(null);
  const [paceByEnrollment, setPaceByEnrollment] = useState(null);
  const [reviewCount, setReviewCount] = useState(0);
  const [streakInfo, setStreakInfo] = useState(null);
  // 自己的出席率與結業證書（第 16 項）：以 enrollmentId 對應課程列。
  const [attendanceByEnrollment, setAttendanceByEnrollment] = useState({});
  // 繳費回報（第二輪第 9 項）：每門未繳課程的回報表單與已送出狀態。
  const [reportForms, setReportForms] = useState({});
  const [reportedIds, setReportedIds] = useState({});
  const [reportMessage, setReportMessage] = useState('');
  // 報名／候補意願：可表達意願的班別與自己送出的意願。
  // 學員自簽（第二輪第 15 項）：送出中與結果訊息；狀態由 learning?attendance 的 checkin 欄位給。
  const [checkingIn, setCheckingIn] = useState('');
  const [checkinMessage, setCheckinMessage] = useState('');
  const loadAttendance = () => fetch('/api/hr/learning?attendance=1', { cache: 'no-store' })
    .then(async response => (response.ok ? response.json() : null))
    .then(body => { if (body?.enrollments) setAttendanceByEnrollment(Object.fromEntries(body.enrollments.map(row => [Number(row.enrollmentId), row]))); })
    .catch(() => {});
  async function submitCheckin(course) {
    setCheckinMessage('');
    setCheckingIn(String(course.id));
    try {
      const mine = attendanceByEnrollment[Number(course.id)];
      const response = await fetch('/api/hr/learning', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'self-checkin', classId: mine?.classId }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || pickLang(lang, '簽到失敗，請稍後再試。', 'Check-in failed. Please try again later.', 'Nabigo ang check-in. Subukan muli mamaya.'));
      setCheckinMessage(pickLang(lang, '已簽到，等待訓練中心確認；確認後計入出席率。', 'Checked in — waiting for the training center to confirm. It counts toward your attendance rate once confirmed.', 'Naka-check-in na — naghihintay ng kumpirmasyon ng training center. Bibilangin sa attendance rate kapag nakumpirma.'));
      await loadAttendance();
    } catch (error) { setCheckinMessage(error.message); await loadAttendance(); }
    finally { setCheckingIn(''); }
  }
  const [interest, setInterest] = useState(null);
  const [interestMessage, setInterestMessage] = useState('');
  const loadInterest = () => fetch('/api/hr/training-requests', { cache: 'no-store' })
    .then(async response => (response.ok ? response.json() : null))
    .then(body => { if (body) setInterest(body); })
    .catch(() => {});
  useEffect(() => { void loadInterest(); }, []);
  async function submitPaymentReport(course) {
    const form = reportForms[course.id] || {};
    setReportMessage('');
    try {
      const response = await fetch('/api/hr/training-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'payment-report', enrollmentId: course.id, amountPaid: form.amount, method: form.method || 'cash', note: form.note || '' }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || pickLang(lang, '送出失敗，請稍後再試。', 'Failed to send. Please try again later.', 'Nabigong ipadala. Subukan muli mamaya.'));
      setReportedIds(current => ({ ...current, [course.id]: true }));
      setReportMessage(pickLang(lang, '已回報繳費，等待訓練中心確認；確認後課程會開通。', 'Payment reported. Please wait for the training center to confirm; your course will open once confirmed.', 'Na-report na ang bayad. Hintayin ang kumpirmasyon ng training center; bubukas ang kurso kapag nakumpirma.'));
    } catch (error) { setReportMessage(error.message); }
  }
  async function submitInterest(cls) {
    setInterestMessage('');
    try {
      const response = await fetch('/api/hr/training-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'enrollment-request', classId: cls.id, kind: cls.full ? 'waitlist' : 'enroll' }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || pickLang(lang, '送出失敗，請稍後再試。', 'Failed to send. Please try again later.', 'Nabigong ipadala. Subukan muli mamaya.'));
      setInterestMessage(body.kind === 'waitlist'
        ? pickLang(lang, '已送出候補意願，等待訓練中心確認；候補不等於已報名。', 'Waitlist interest sent. Please wait for the training center to confirm; being on the waitlist does not mean you are enrolled.', 'Naipadala na ang interes sa waitlist. Hintayin ang kumpirmasyon ng training center; ang nasa waitlist ay hindi nangangahulugang naka-enroll na.')
        : pickLang(lang, '已送出報名意願，等待訓練中心核准；意願送出不等於已報名，核准後才算報名成功。', 'Enrollment interest sent. Please wait for the training center to approve; sending interest does not mean you are enrolled yet.', 'Naipadala na ang interes na mag-enroll. Hintayin ang pag-apruba ng training center; ang pagpapadala ng interes ay hindi pa nangangahulugang naka-enroll ka.'));
      await loadInterest();
    } catch (error) { setInterestMessage(error.message); }
  }
  async function cancelInterest(req) {
    try {
      const response = await fetch('/api/hr/training-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel-enrollment-request', requestId: req.id }) });
      if (response.ok) await loadInterest();
    } catch { /* 取消失敗維持原狀 */ }
  }
  const paidCourse = courses.find(course => course.course_id && course.payment_status === 'paid') || null;
  const nextEvent = nextUpcomingTrainingEvent(courses);

  // 今日任務：讀華語家教字卡的待複習數（資料庫到期數，fallback 本機標記）。
  useEffect(() => {
    try { setReviewCount(reviewCardCount(JSON.parse(localStorage.getItem('hr-mandarin-tutor-v1') || '{}'))); } catch { setReviewCount(0); }
    // 以資料庫的到期複習數為準（間隔複習），讀不到就用本機標記數。
    fetch('/api/hr/learning?flashcards=1', { cache: 'no-store' })
      .then(async response => (response.ok ? response.json() : null))
      .then(body => { if (body && typeof body.dueCount === 'number') setReviewCount(body.dueCount); })
      .catch(() => {});
    void loadAttendance();
    fetch('/api/hr/learning?pace=1', { cache: 'no-store' })
      .then(async response => (response.ok ? response.json() : null))
      .then(body => { if (body?.enrollments) setPaceByEnrollment(Object.fromEntries(body.enrollments.map(row => [Number(row.enrollmentId), row]))); })
      .catch(() => {});
    fetch('/api/hr/learning?streak=1', { cache: 'no-store' })
      .then(async response => (response.ok ? response.json() : null))
      .then(body => { if (body) setStreakInfo(body); })
      .catch(() => {});
  }, []);

  const intro = pickLang(
    lang,
    `顯示你報名的證照課程、課程日期與證照辦件日期。${TRAINING_REMINDER_DAYS} 天內的日期會出現在上方提醒。`,
    `Shows the certification course dates and certification application dates you are enrolled in. Dates within ${TRAINING_REMINDER_DAYS} days appear in the reminders above.`,
    `Ipinapakita ang mga petsa ng kursong pang-sertipikasyon at ng aplikasyon para sa sertipiko na naka-enroll ka. Lalabas sa mga paalala sa itaas ang mga petsang nasa loob ng ${TRAINING_REMINDER_DAYS} araw.`
  );
  if (learningCourseId) return <section className="hr-member-card"><HrWorkerLearning courseId={learningCourseId} initialUnitId={initialUnitId} onClose={() => { setLearningCourseId(null); setInitialUnitId(null); }} /></section>;
  return <>
    <section className="hr-member-card" aria-label={pickLang(lang, '今日任務', "Today's tasks", 'Mga gawain ngayon')}>
      <h2>{pickLang(lang, '今日任務', "Today's tasks", 'Mga gawain ngayon')}</h2>
      {streakInfo && streakInfo.streak > 0 && <p>{pickLang(lang, `🔥 連續學習 ${streakInfo.streak} 天`, `🔥 ${streakInfo.streak}-day learning streak`, `🔥 ${streakInfo.streak} araw na sunod-sunod na pag-aaral`)}</p>}
      {streakInfo?.badges?.length > 0 && <p>{streakInfo.badges.map(badge => <span key={badge.id} style={{ display: 'inline-block', padding: '2px 10px', margin: '0 6px 6px 0', borderRadius: 999, background: '#fff4d6', border: '1px solid #e8c96a', fontSize: '.85rem', fontWeight: 600 }}>🏅 {pickLang(lang, badge.zh, badge.en, badge.tl)}</span>)}</p>}
      {courses.length > 0 && !paceByEnrollment && <p>{pickLang(lang, '正在讀取學習進度…', 'Loading your learning progress…', 'Nilo-load ang progreso ng pag-aaral…')}</p>}
      {courses.length === 0 && <p>{pickLang(lang, '先從下面的華語家教字卡開始練習，課程安排好後這裡會出現繼續學習的按鈕。', 'Start with the Mandarin tutor flashcards below. Once your course is ready, a continue-learning button will appear here.', 'Magsimula sa flashcards ng Mandarin tutor sa ibaba. Kapag handa na ang kurso mo, lalabas dito ang button para magpatuloy.')}</p>}
      {paceByEnrollment && courses.map(course => {
        const paceRow = paceByEnrollment[Number(course.id)];
        if (!paceRow) return null;
        const paid = course.payment_status === 'paid';
        const pace = studentPace({ totalUnits: paceRow.totalUnits, doneUnits: paceRow.doneUnits,
          endDate: paceRow.trainingEndDate || course.training_end_date, today: taipeiDate() });
        const attendance = attendanceSummary(paceRow.attendance || {});
        const evidence = learningEvidence({ totalUnits: paceRow.totalUnits, doneUnits: paceRow.doneUnits,
          quizTakenUnits: paceRow.quizTakenUnits, quizPassedUnits: paceRow.quizPassedUnits,
          attendanceSessions: attendance.sessions, attendanceAttended: attendance.attended });
        const percent = pace.totalUnits ? Math.round((pace.doneUnits / pace.totalUnits) * 100) : 0;
        const light = (value, target) => value === null
          ? <span style={{ color: '#9aa5a0' }}>●</span>
          : <span style={{ color: value >= target ? '#1f7a4d' : '#d97706' }}>●</span>;
        const paceText = !paid
          ? pickLang(lang, '尚未收到學費，繳費後才能開始上課。', 'Tuition not received yet — you can start once it is paid.', 'Hindi pa natatanggap ang bayad — makakapagsimula kapag bayad na.')
          : pace.done
            ? pickLang(lang, '全部單元都完成了！', 'All units completed!', 'Natapos mo na ang lahat ng yunit!')
            : pace.overdue
              ? pickLang(lang, `已過結訓日 ${-pace.daysLeft} 天 · 還差 ${pace.remainingUnits} 個單元，請盡快補完。`,
                  `${-pace.daysLeft} day(s) past the training end date · ${pace.remainingUnits} unit(s) left — please finish them as soon as you can.`,
                  `${-pace.daysLeft} araw nang lumipas ang pagtatapos · ${pace.remainingUnits} yunit pa ang kulang — tapusin agad.`)
              : pickLang(lang, `距結訓 ${pace.daysLeft} 天 · 還差 ${pace.remainingUnits} 個單元 · 每天至少完成 ${pace.unitsPerDay} 個`,
                  `${pace.daysLeft} day(s) to the training end · ${pace.remainingUnits} unit(s) left · finish at least ${pace.unitsPerDay} per day`,
                  `${pace.daysLeft} araw bago matapos ang training · ${pace.remainingUnits} yunit pa · tapusin ang hindi bababa sa ${pace.unitsPerDay} bawat araw`);
        return <div key={course.id} style={{ borderTop: '1px solid #e5ebe7', paddingTop: 10, marginTop: 10 }}>
          <p><strong>{course.course_name || course.certification_name}</strong>{course.class_name ? ` · ${course.class_name}` : ''}</p>
          {paid && pace.totalUnits > 0 && <>
            <p>{pickLang(lang, `已完成 ${pace.doneUnits} / ${pace.totalUnits} 個單元`, `${pace.doneUnits} of ${pace.totalUnits} units completed`, `${pace.doneUnits} sa ${pace.totalUnits} yunit ang natapos`)}{paceRow.nextUnit ? pickLang(lang, `，下一個：${paceRow.nextUnit.name || ''}`, ` · Next: ${paceRow.nextUnit.nameEn || paceRow.nextUnit.name || ''}`, ` · Susunod: ${paceRow.nextUnit.nameEn || paceRow.nextUnit.name || ''}`) : ''}</p>
            <div style={{ height: 10, borderRadius: 999, background: '#edf2ee', overflow: 'hidden', margin: '8px 0 12px' }} role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent}><div style={{ width: `${percent}%`, height: '100%', background: '#1f7a4d' }} /></div>
          </>}
          <p>{paceText}</p>
          {paid && pace.totalUnits > 0 && <p>
            {light(evidence.unitPercent, COMPLETION_EVIDENCE_THRESHOLDS.minUnitPercent)}{' '}
            {pickLang(lang, `單元完成 ${evidence.unitPercent}%（目標 ${COMPLETION_EVIDENCE_THRESHOLDS.minUnitPercent}%）`,
              `Units ${evidence.unitPercent}% (goal ${COMPLETION_EVIDENCE_THRESHOLDS.minUnitPercent}%)`,
              `Yunit ${evidence.unitPercent}% (target ${COMPLETION_EVIDENCE_THRESHOLDS.minUnitPercent}%)`)}
            {' · '}{light(evidence.quizPassPercent, COMPLETION_EVIDENCE_THRESHOLDS.minQuizPassPercent)}{' '}
            {evidence.quizPassPercent === null
              ? pickLang(lang, `測驗通過率尚無紀錄（目標 ${COMPLETION_EVIDENCE_THRESHOLDS.minQuizPassPercent}%）`,
                  `Quiz pass rate: no records yet (goal ${COMPLETION_EVIDENCE_THRESHOLDS.minQuizPassPercent}%)`,
                  `Quiz pass rate: wala pang rekord (target ${COMPLETION_EVIDENCE_THRESHOLDS.minQuizPassPercent}%)`)
              : pickLang(lang, `測驗通過率 ${evidence.quizPassPercent}%（目標 ${COMPLETION_EVIDENCE_THRESHOLDS.minQuizPassPercent}%）`,
                  `Quiz pass rate ${evidence.quizPassPercent}% (goal ${COMPLETION_EVIDENCE_THRESHOLDS.minQuizPassPercent}%)`,
                  `Quiz pass rate ${evidence.quizPassPercent}% (target ${COMPLETION_EVIDENCE_THRESHOLDS.minQuizPassPercent}%)`)}
            {' · '}{light(evidence.attendancePercent, COMPLETION_EVIDENCE_THRESHOLDS.minAttendancePercent)}{' '}
            {evidence.attendancePercent === null
              ? pickLang(lang, `出席率尚無紀錄（目標 ${COMPLETION_EVIDENCE_THRESHOLDS.minAttendancePercent}%）`,
                  `Attendance: no records yet (goal ${COMPLETION_EVIDENCE_THRESHOLDS.minAttendancePercent}%)`,
                  `Attendance: wala pang rekord (target ${COMPLETION_EVIDENCE_THRESHOLDS.minAttendancePercent}%)`)
              : pickLang(lang, `出席率 ${evidence.attendancePercent}%（目標 ${COMPLETION_EVIDENCE_THRESHOLDS.minAttendancePercent}%）`,
                  `Attendance ${evidence.attendancePercent}% (goal ${COMPLETION_EVIDENCE_THRESHOLDS.minAttendancePercent}%)`,
                  `Attendance ${evidence.attendancePercent}% (target ${COMPLETION_EVIDENCE_THRESHOLDS.minAttendancePercent}%)`)}
          </p>}
          {paid && course.course_id && <p><button type="button" className="table-action" style={{ fontSize: '1.05rem', padding: '12px 22px', fontWeight: 700 }} onClick={() => { setInitialUnitId(paceRow.nextUnit?.id ?? null); setLearningCourseId(course.course_id); }}>{pace.doneUnits > 0 ? pickLang(lang, '繼續學習', 'Continue learning', 'Magpatuloy sa pag-aaral') : pickLang(lang, '開始學習', 'Start learning', 'Simulan ang pag-aaral')}</button></p>}
        </div>;
      })}
      <p>{reviewCount > 0
        ? pickLang(lang, `有 ${reviewCount} 張字卡要複習，在下面華語家教的「複習」裡練習。`, `${reviewCount} flashcard(s) to review — practice them in the tutor's Review tab below.`, `May ${reviewCount} flashcard na kailangang i-review — mag-practice sa Review tab ng tutor sa ibaba.`)
        : pickLang(lang, '目前沒有要複習的字卡。', 'No flashcards to review right now.', 'Walang flashcard na kailangang i-review ngayon.')}</p>
      {nextEvent && <p>{pickLang(lang, `最近的重要日期：${nextEvent.label} ${nextEvent.date}（${whenLabel(nextEvent.days)}）`, `Next important date: ${nextEvent.date} (${nextEvent.days === 0 ? 'today' : `in ${nextEvent.days} day(s)`})`, `Susunod na mahalagang petsa: ${nextEvent.date} (${nextEvent.days === 0 ? 'ngayon' : `sa loob ng ${nextEvent.days} araw`})`)}</p>}
    </section>

    {consent}

    <section className="hr-member-card">
      <HrMandarinTutor />
    </section>

    <section className="hr-member-card">
      <h2>{pickLang(lang, '訓練課程', 'Training Courses', 'Mga Kurso sa Pagsasanay')}</h2>
      <p>{intro}</p>
      {reportMessage && <p role="status">{reportMessage}</p>}
      {checkinMessage && <p role="status">{checkinMessage}</p>}
      {courses.length === 0 && <p>{pickLang(lang, '你目前尚未報名訓練課程。文件核准後，訓練中心或仲介會為你安排。你也可以在下方表達報名意願，由訓練中心核准入班。', 'You are not enrolled in any training course yet. After document approval, the training center or agency will arrange it for you. You can also express enrollment interest below for the training center to approve.', 'Wala ka pang naka-enroll na training course. Pagkatapos ma-approve ang mga dokumento, iaayos ito ng training center o agency para sa iyo. Maaari ka ring magpahayag ng interes na mag-enroll sa ibaba para aprubahan ng training center.')}</p>}
      {courses.map(course => {
        const events = trainingEvents(course);
        return <div className="worker-case" key={course.id}>
          <h3>{course.certification_name} · {course.class_name}</h3>
          <p>{course.center_name}{course.course_name ? ` · ${course.course_name}` : ''}{course.hours ? ` · ${course.hours} ${pickLang(lang, '小時', 'hours', 'oras')}` : ''}</p>
          {(() => {
            const mine = attendanceByEnrollment[Number(course.id)];
            if (!mine) return null;
            const stat = attendanceSummary(mine.attendance || {});
            return <>
              {stat.percent !== null && <p>{pickLang(lang,
                `出席率 ${stat.percent}%（出席 ${stat.present} · 遲到 ${stat.late} · 缺席 ${stat.absent} · 請假 ${stat.leave}）`,
                `Attendance ${stat.percent}% (present ${stat.present} · late ${stat.late} · absent ${stat.absent} · leave ${stat.leave})`,
                `Attendance ${stat.percent}% (present ${stat.present} · late ${stat.late} · absent ${stat.absent} · leave ${stat.leave})`)}</p>}
              {mine.checkin && (mine.checkin.canCheckIn || mine.checkin.confirmStatus) && <p>
                {mine.checkin.canCheckIn
                  ? <><button type="button" className="table-action" style={{ fontSize: '1.05rem', padding: '10px 20px', fontWeight: 700 }}
                      disabled={checkingIn === String(course.id)} onClick={() => void submitCheckin(course)}>
                      {checkingIn === String(course.id)
                        ? pickLang(lang, '簽到中…', 'Checking in…', 'Nagche-check-in…')
                        : pickLang(lang, '今日簽到', 'Check in for today', 'Mag-check-in ngayon')}</button>{' '}
                    <small>{pickLang(lang, '到教室後按簽到，訓練中心確認後計入出席率。', 'Tap after you arrive in class; it counts once the training center confirms.', 'Pindutin pagdating sa klase; bibilangin kapag nakumpirma ng training center.')}</small></>
                  : mine.checkin.confirmStatus === 'pending'
                    ? <strong>{pickLang(lang, '今日已簽到，等待訓練中心確認。', 'Checked in today — waiting for the training center to confirm.', 'Naka-check-in na ngayon — naghihintay ng kumpirmasyon ng training center.')}</strong>
                    : mine.checkin.confirmStatus === 'rejected'
                      ? <strong>{pickLang(lang, '今日簽到已被訓練中心駁回，如有疑問請聯絡訓練中心。', 'Today\'s check-in was rejected by the training center. Please contact them if you have questions.', 'Tinanggihan ng training center ang check-in ngayon. Makipag-ugnayan sa kanila kung may tanong.')}</strong>
                      : <strong>{pickLang(lang, '今日出席已記錄。', 'Today\'s attendance is recorded.', 'Naitala na ang attendance ngayon.')}</strong>}
              </p>}
              {mine.certificate && <p>{pickLang(lang,
                `結業證書已發證（編號 ${mine.certificate.certificateNo}）`,
                `Your completion certificate has been issued (No. ${mine.certificate.certificateNo})`,
                `Na-isyu na ang iyong sertipiko ng pagtatapos (No. ${mine.certificate.certificateNo})`)}
                {' '}<button type="button" className="table-action" onClick={() => void downloadCompletionCertificatePdf(mine.certificate, lang)}>{pickLang(lang, '下載結業證書', 'Download certificate', 'I-download ang sertipiko')}</button></p>}
            </>;
          })()}
          {course.course_id && course.payment_status === 'paid' && <p><button type="button" className="table-action" onClick={() => setLearningCourseId(course.course_id)}>{pickLang(lang, '進入學習', 'Start learning', 'Simulan ang pag-aaral')}</button></p>}
          {course.course_id && course.payment_status !== 'paid' && (() => {
            // 未繳費提示顯示應繳金額與繳費期限（開課日）；課程沒設定費用就只顯示期限，不編造金額。
            const { amountText, deadlineText } = tuitionDueText(
              { fee: course.course_fee, currency: course.course_currency, startDate: course.training_start_date, today: taipeiDate() }, lang);
            // 中心有填繳費方式就直接顯示（照著繳）；沒填維持請聯絡中心，不編造帳號。
            const howToPay = paymentInstructionsText(course.payment_instructions, lang);
            return <><p><strong>{pickLang(lang, '尚未收到學費', 'Tuition not received yet', 'Hindi pa natatanggap ang bayad')}</strong>
              {amountText && <>{' · '}{pickLang(lang, `應繳金額：${amountText}`, `Amount due: ${amountText}`, `Halagang babayaran: ${amountText}`)}</>}
              {deadlineText && <>{' · '}{deadlineText}</>}
              {' · '}{howToPay
                ? pickLang(lang, '繳費後請通知訓練中心確認，收到學費後才能開始上課。', 'After paying, please let the training center know so they can confirm. You can start studying once the tuition is received.', 'Pagkatapos magbayad, ipagbigay-alam sa training center para makumpirma nila. Makakapagsimulang mag-aral kapag natanggap na ang bayad.')
                : pickLang(lang, '收到學費後才能開始上課。請聯絡訓練中心或 Kolecion。', 'You can start studying once the tuition is received. Please contact the training center or Kolecion.', 'Makakapagsimulang mag-aral kapag natanggap na ang bayad. Makipag-ugnayan sa training center o sa Kolecion.')}</p>
              {howToPay && <p style={{ whiteSpace: 'pre-wrap' }}>{howToPay}</p>}
              {course.payment_status === 'partial' && <p>{pickLang(lang,
                `你已部分繳費${course.amount_paid != null ? `（已收 ${formatMoney(course.amount_paid, course.course_currency || 'PHP')}）` : ''}，目前可先預覽單元標題；補齊學費並經訓練中心確認後即可開始上課。`,
                `You have partially paid${course.amount_paid != null ? ` (${formatMoney(course.amount_paid, course.course_currency || 'PHP')} received)` : ''}. You can preview the unit titles for now; pay the rest and, once the training center confirms, you can start studying.`,
                `Bahagyang nakabayad ka na${course.amount_paid != null ? ` (${formatMoney(course.amount_paid, course.course_currency || 'PHP')} ang natanggap)` : ''}. Maaari mo munang i-preview ang mga pamagat ng yunit; bayaran ang kulang at, kapag nakumpirma ng training center, makakapagsimula ka nang mag-aral.`)}
                {' '}<button type="button" className="table-action" onClick={() => setLearningCourseId(course.course_id)}>{pickLang(lang, '預覽單元', 'Preview units', 'I-preview ang mga yunit')}</button></p>}
              {(course.payment_reported_at || reportedIds[course.id])
                ? <p><strong>{pickLang(lang, '已回報繳費，等待訓練中心確認中。', 'Payment reported — waiting for the training center to confirm.', 'Na-report na ang bayad — naghihintay ng kumpirmasyon ng training center.')}</strong></p>
                : <div>
                    <p>{pickLang(lang, '已經繳費了嗎？填寫金額後按「我已繳費」，訓練中心確認後課程會開通。', 'Already paid? Enter the amount and tap "I have paid" — your course opens once the training center confirms.', 'Nakabayad ka na ba? Ilagay ang halaga at pindutin ang "Nakabayad na ako" — bubukas ang kurso kapag nakumpirma ng training center.')}</p>
                    <label>{pickLang(lang, '已繳金額', 'Amount paid', 'Halagang binayaran')}{' '}
                      <input type="number" min="0" step="0.01" value={reportForms[course.id]?.amount ?? ''}
                        onChange={event => setReportForms(current => ({ ...current, [course.id]: { ...current[course.id], amount: event.target.value } }))} /></label>{' '}
                    <label>{pickLang(lang, '繳費方式', 'Payment method', 'Paraan ng pagbabayad')}{' '}
                      <select value={reportForms[course.id]?.method || 'cash'}
                        onChange={event => setReportForms(current => ({ ...current, [course.id]: { ...current[course.id], method: event.target.value } }))}>
                        <option value="cash">{pickLang(lang, '現金', 'Cash', 'Cash')}</option>
                        <option value="gcash">GCash</option>
                        <option value="bank_transfer">{pickLang(lang, '銀行轉帳', 'Bank transfer', 'Bank transfer')}</option>
                        <option value="other">{pickLang(lang, '其他', 'Other', 'Iba pa')}</option>
                      </select></label>{' '}
                    <button type="button" className="table-action" onClick={() => void submitPaymentReport(course)}>{pickLang(lang, '我已繳費', 'I have paid', 'Nakabayad na ako')}</button>
                  </div>}
            </>;
          })()}
          <div className="hr-member-table-wrap"><table><thead><tr><th>{pickLang(lang,'項目','Item','Item')}</th><th>{pickLang(lang,'日期','Date','Petsa')}</th><th>{pickLang(lang,'提醒','Reminder','Paalala')}</th></tr></thead><tbody>
            {events.map(event => {
              const days = daysUntil(event.date);
              const soon = days !== null && days >= 0 && days <= TRAINING_REMINDER_DAYS;
              return <tr key={event.key}><td>{event.label}</td><td>{String(event.date).slice(0, 10)}</td><td>{soon ? <strong>{whenLabel(days)}</strong> : days !== null && days < 0 ? pickLang(lang,'已過','Passed','Lumipas na') : whenLabel(days)}</td></tr>;
            })}
            {!course.batch_applied_date && <tr><td>{pickLang(lang,'證照辦件日期','Certification application date','Petsa ng aplikasyon ng sertipiko')}</td><td>—</td><td>{pickLang(lang,'尚未安排','Not scheduled yet','Hindi pa naka-iskedyul')}</td></tr>}
          </tbody></table></div>
        </div>;
      })}
    </section>

    <section className="hr-member-card">
      <h2>{pickLang(lang, '我想報名／候補', 'I want to enroll / join the waitlist', 'Gusto kong mag-enroll / sumali sa waitlist')}</h2>
      <p>{pickLang(lang,
        '對下面的班別表達意願後，訓練中心會核准入班或婉拒。提醒你：簽署同意書不等於已報名，送出意願也不等於已報名——核准後才算報名成功。',
        'Express interest in a class below and the training center will approve or decline. Note: signing the consent form does not mean you are enrolled, and sending interest does not either — you are enrolled only after approval.',
        'Magpahayag ng interes sa klase sa ibaba at aaprubahan o tatanggihan ito ng training center. Paalala: ang pagpirma sa consent form ay hindi nangangahulugang naka-enroll ka, at ganoon din ang pagpapadala ng interes — naka-enroll ka lang pagkatapos ng pag-apruba.')}</p>
      {interestMessage && <p role="status">{interestMessage}</p>}
      {interest?.requests?.filter(req => req.status === 'pending').map(req => <p key={req.id}>
        {pickLang(lang, `「${req.class_name}」${req.kind === 'waitlist' ? '候補' : '報名'}意願等待訓練中心確認中。`,
          `Your ${req.kind === 'waitlist' ? 'waitlist' : 'enrollment'} interest for "${req.class_name}" is waiting for the training center to confirm.`,
          `Ang iyong interes na ${req.kind === 'waitlist' ? 'sumali sa waitlist' : 'mag-enroll'} sa "${req.class_name}" ay naghihintay ng kumpirmasyon ng training center.`)}
        {' '}<button type="button" className="table-action" onClick={() => void cancelInterest(req)}>{pickLang(lang, '取消意願', 'Cancel interest', 'Kanselahin ang interes')}</button>
      </p>)}
      {interest?.classes?.length ? interest.classes.map(cls => {
        const pending = interest.requests?.some(req => req.status === 'pending' && Number(req.class_id) === Number(cls.id));
        return <div className="worker-case" key={cls.id}>
          <h3>{cls.certification_name} · {cls.class_name}</h3>
          <p>{cls.center_name}{cls.course_name ? ` · ${cls.course_name}` : ''} · {cls.training_start_date} ~ {cls.training_end_date}
            {cls.fee != null && <> · {formatMoney(cls.fee, cls.currency || 'PHP')}</>}
            {cls.full && <> · <strong>{pickLang(lang, '已額滿（可候補）', 'Full (waitlist available)', 'Puno na (may waitlist)')}</strong></>}</p>
          <p><button type="button" className="table-action" disabled={pending} onClick={() => void submitInterest(cls)}>
            {pending ? pickLang(lang, '已送出意願', 'Interest sent', 'Naipadala na ang interes')
              : cls.full ? pickLang(lang, '我想候補', 'Join the waitlist', 'Sumali sa waitlist')
              : pickLang(lang, '我想報名', 'I want to enroll', 'Gusto kong mag-enroll')}</button></p>
        </div>;
      }) : <p>{pickLang(lang, '目前沒有可表達意願的班別。', 'No classes are open for enrollment interest right now.', 'Walang klaseng bukas para sa interes na mag-enroll sa ngayon.')}</p>}
    </section>
  </>;
}
