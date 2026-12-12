"use client";

import { useState } from 'react';
import { trainingEvents, daysUntil, whenLabel, TRAINING_REMINDER_DAYS } from '@/lib/hr-worker-training';
import HrWorkerLearning from '@/components/HrWorkerLearning';
import HrMandarinTutor from '@/components/HrMandarinTutor';
import { useLanguage } from '@/context/LanguageContext';
import { pickLang } from '@/lib/language';

// 工人訓練頁：華語家教（N1/N2/A1/A2）+ 已報名課程/學習。
export default function HrWorkerTraining({ courses = [] }) {
  const { lang } = useLanguage();
  const [learningCourseId, setLearningCourseId] = useState(null);
  const intro = pickLang(
    lang,
    `顯示你報名的證照課程、課程日期與證照辦件日期。${TRAINING_REMINDER_DAYS} 天內的日期會出現在上方提醒。`,
    `Shows the certification course dates and certification application dates you are enrolled in. Dates within ${TRAINING_REMINDER_DAYS} days appear in the reminders above.`,
    `Ipinapakita ang mga petsa ng kursong pang-sertipikasyon at ng aplikasyon para sa sertipiko na naka-enroll ka. Lalabas sa mga paalala sa itaas ang mga petsang nasa loob ng ${TRAINING_REMINDER_DAYS} araw.`
  );
  if (learningCourseId) return <section className="hr-member-card"><HrWorkerLearning courseId={learningCourseId} onClose={() => setLearningCourseId(null)} /></section>;
  return <>
    <section className="hr-member-card">
      <HrMandarinTutor />
    </section>

    <section className="hr-member-card">
      <h2>{pickLang(lang, '訓練課程', 'Training Courses', 'Mga Kurso sa Pagsasanay')}</h2>
      <p>{intro}</p>
      {courses.length === 0 && <p>{pickLang(lang, '你目前尚未報名訓練課程。文件核准後，訓練中心或仲介會為你安排。', 'You are not enrolled in any training course yet. After document approval, the training center or agency will arrange it for you.', 'Wala ka pang naka-enroll na training course. Pagkatapos ma-approve ang mga dokumento, iaayos ito ng training center o agency para sa iyo.')}</p>}
      {courses.map(course => {
        const events = trainingEvents(course);
        return <div className="worker-case" key={course.id}>
          <h3>{course.certification_name} · {course.class_name}</h3>
          <p>{course.center_name}{course.course_name ? ` · ${course.course_name}` : ''}{course.hours ? ` · ${course.hours} ${pickLang(lang, '小時', 'hours', 'oras')}` : ''}</p>
          {course.course_id && course.payment_status === 'paid' && <p><button type="button" className="table-action" onClick={() => setLearningCourseId(course.course_id)}>{pickLang(lang, '進入學習', 'Start learning', 'Simulan ang pag-aaral')}</button></p>}
          {course.course_id && course.payment_status !== 'paid' && <p><strong>{pickLang(lang, '尚未收到學費', 'Tuition not received yet', 'Hindi pa natatanggap ang bayad')}</strong>{' · '}{pickLang(lang, '收到學費後才能開始上課。請聯絡訓練中心或 Kolecion。', 'You can start studying once the tuition is received. Please contact the training center or Kolecion.', 'Makakapagsimulang mag-aral kapag natanggap na ang bayad. Makipag-ugnayan sa training center o sa Kolecion.')}</p>}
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
  </>;
}
