import { query } from '@/lib/db';
import { documentDisplayName } from '@/lib/hr-line-document-names';
import { defaultLanguageForRole, emailChannelFor, mailConfigured, sendTextMail } from '@/lib/hr-mail';
import { interviewTimeText } from '@/lib/hr-interview-time';
import { buildInterviewPayload, interviewPushNotice } from '@/lib/hr-inbox';
import { findMemberRecipients, notifyMembersWeb } from '@/lib/hr-web-notify';
import { FORM_CODE as CONSENT_FORM_CODE, FORM_VERSION as CONSENT_FORM_VERSION } from '@/lib/hr-student-consent';

// 會員相關的系統通知：站內收件匣＋網頁推播，沒收到推播時 email 備援（不再透過 LINE Bot）。原則：不通知「單一動作」（單份文件、來台程序的單一步驟），
// 只在「一個完整進度完成」時通知：
//   ・一輪文件審核完成（沒有待審文件了）→ 一則結果摘要，退件原因一次列出
//   ・初步文件審核通過、所有必要文件完成
//   ・案件進入下一個階段：訓練完成、OEC 與簽證完成（來台前程序）、全部申辦完成
// 另外：帳號停用／啟用、申請未通過。
// 所有函式都是「盡力而為」：呼叫端用 .catch 記錄錯誤即可，推播失敗不得影響原本的操作。
// 收件匣存三語文字、推播依裝置登記語言、email 依角色預設（工作者英文、其他中文）。

const LANGS = ['zh', 'en', 'tl'];
const COPY = {
  // ---- 文件審核 ----
  docHeader: {
    zh: ({ ok, total, who }) => `📄 文件審核結果${total ? `：已通過 ${ok}/${total} 份` : ''}${who ? `（工作者：${who}）` : ''}`,
    en: ({ ok, total, who }) => `📄 Document review result${total ? `: ${ok}/${total} approved` : ''}${who ? ` (worker: ${who})` : ''}`,
    tl: ({ ok, total, who }) => `📄 Resulta ng pagsusuri ng dokumento${total ? `: ${ok}/${total} ang naaprubahan` : ''}${who ? ` (manggagawa: ${who})` : ''}`,
  },
  docReturnedTitle: {
    zh: n => `需要修正（${n} 份）：`, en: n => `Needs correction (${n}):`, tl: n => `Kailangang itama (${n}):`,
  },
  docReturnedFooter: {
    zh: '請修正後重新上傳。', en: 'Please correct them and upload again.', tl: 'Pakitama at i-upload muli.',
  },
  docsComplete: {
    zh: '✅ 所有必要文件都已通過審核。', en: '✅ All required documents have been approved.', tl: '✅ Naaprubahan na ang lahat ng kinakailangang dokumento.',
  },
  docsCompleteStaff: {
    zh: ({ who }) => `✅ 工作者「${who}」的所有必要文件都已通過審核。`,
    en: ({ who }) => `✅ All required documents for worker "${who}" have been approved.`,
    tl: ({ who }) => `✅ Naaprubahan na ang lahat ng kinakailangang dokumento ng manggagawang "${who}".`,
  },
  preliminaryWorker: {
    zh: '🎉 初步文件審核已通過！訓練中心現在可以為你安排訓練。',
    en: '🎉 Your preliminary document review has passed! The training center can now schedule your training.',
    tl: '🎉 Pumasa na ang iyong paunang pagsusuri ng dokumento! Maaari ka nang i-schedule ng training center para sa training.',
  },
  preliminaryStaff: {
    zh: ({ who }) => `✅ 工作者「${who}」初步文件審核已通過，可以安排訓練。`,
    en: ({ who }) => `✅ Worker "${who}" has passed the preliminary document review and can now be scheduled for training.`,
    tl: ({ who }) => `✅ Pumasa sa paunang pagsusuri ng dokumento ang manggagawang "${who}" at maaari nang i-schedule para sa training.`,
  },
  // ---- 案件階段（完整進度完成）----
  stage: {
    application: { // 訓練（與必備證照）完成 → 進入 OEC 與簽證
      worker: { zh: () => '🎓 你已完成訓練！接下來由菲律賓仲介為你辦理 OEC 與簽證。', en: () => '🎓 You have completed your training! Your Philippine agency will now process your OEC and visa.', tl: () => '🎓 Natapos mo na ang iyong training! Aasikasuhin na ngayon ng iyong ahensya sa Pilipinas ang iyong OEC at visa.' },
      ph: { zh: ({ who }) => `🎓 工作者「${who}」已完成訓練，請開始辦理 OEC 與簽證。`, en: ({ who }) => `🎓 Worker "${who}" has completed training. Please start processing the OEC and visa.`, tl: ({ who }) => `🎓 Natapos na ang training ng manggagawang "${who}". Simulan na ang pag-aasikaso ng OEC at visa.` },
      info: { zh: ({ who, employer }) => `🎓 工作者「${who}」（雇主：${employer}）已完成訓練，目前進入 OEC 與簽證辦理。`, en: ({ who, employer }) => `🎓 Worker "${who}" (employer: ${employer}) has completed training and is now in the OEC and visa stage.`, tl: ({ who, employer }) => `🎓 Natapos na ang training ng manggagawang "${who}" (employer: ${employer}) at nasa yugto na ng OEC at visa.` },
    },
    hired: { // OEC 與簽證完成、已錄用等待入境（第四輪第 7 項：里程碑含 hired）
      worker: { zh: () => '✈️ 你已錄用，OEC 與簽證都完成了！請等候入境台灣的安排通知。', en: () => '✈️ You are hired and your OEC and visa are complete! Please wait for your arrival arrangements.', tl: () => '✈️ Na-hire ka na at tapos na ang iyong OEC at visa! Abangan ang abiso tungkol sa iyong pagdating sa Taiwan.' },
      ph: { zh: ({ who }) => `✈️ 工作者「${who}」已錄用，OEC 與簽證完成，等待入境安排。`, en: ({ who }) => `✈️ Worker "${who}" is hired; OEC and visa are complete and arrival is being arranged.`, tl: ({ who }) => `✈️ Na-hire na ang manggagawang "${who}"; tapos na ang OEC at visa at inaayos na ang pagdating.` },
      info: { zh: ({ who, employer }) => `✈️ 工作者「${who}」（雇主：${employer}）已錄用，OEC 與簽證已完成，接下來安排入境台灣。`, en: ({ who, employer }) => `✈️ Worker "${who}" (employer: ${employer}) is hired; OEC and visa are complete and arrival in Taiwan will be arranged next.`, tl: ({ who, employer }) => `✈️ Na-hire na ang manggagawang "${who}" (employer: ${employer}); tapos na ang OEC at visa at susunod na aayusin ang pagdating sa Taiwan.` },
    },
    arrangement: { // OEC 與簽證完成（來台前程序完成）→ 安排入境、抵台體檢與在台文件
      worker: { zh: () => '✈️ 你的 OEC 與簽證都已完成！接下來會安排你入境台灣。', en: () => '✈️ Your OEC and visa are complete! Your arrival in Taiwan will be arranged next.', tl: () => '✈️ Tapos na ang iyong OEC at visa! Susunod na aayusin ang iyong pagdating sa Taiwan.' },
      ph: { zh: ({ who }) => `✈️ 工作者「${who}」的 OEC 與簽證已完成。`, en: ({ who }) => `✈️ OEC and visa for worker "${who}" are complete.`, tl: ({ who }) => `✈️ Tapos na ang OEC at visa ng manggagawang "${who}".` },
      info: { zh: ({ who, employer }) => `✈️ 工作者「${who}」（雇主：${employer}）的 OEC 與簽證已完成，接下來安排入境。`, en: ({ who, employer }) => `✈️ OEC and visa for worker "${who}" (employer: ${employer}) are complete. Arrival will be arranged next.`, tl: ({ who, employer }) => `✈️ Tapos na ang OEC at visa ng manggagawang "${who}" (employer: ${employer}). Susunod na aayusin ang pagdating.` },
      tw: { zh: ({ who, employer }) => `✈️ 工作者「${who}」（雇主：${employer}）的 OEC 與簽證已完成。入境後請安排抵台體檢，並辦理入國通報、勞健保加保與居留證。`, en: ({ who, employer }) => `✈️ OEC and visa for worker "${who}" (employer: ${employer}) are complete. After arrival, please arrange the medical check and handle entry notification, insurance enrollment, and the ARC.`, tl: ({ who, employer }) => `✈️ Tapos na ang OEC at visa ng manggagawang "${who}" (employer: ${employer}). Pagdating, mangyaring ayusin ang medical check at asikasuhin ang entry notification, insurance, at ARC.` },
    },
    completed: { // 全部申辦完成
      worker: { zh: () => '🎉 你的來台申辦程序已全部完成，祝你工作順利！', en: () => '🎉 All your application steps for working in Taiwan are complete. We wish you all the best!', tl: () => '🎉 Tapos na ang lahat ng hakbang sa iyong aplikasyon para magtrabaho sa Taiwan. Nais namin ang lahat ng magandang bagay para sa iyo!' },
      info: { zh: ({ who, employer }) => `🎉 工作者「${who}」（雇主：${employer}）的申辦程序已全部完成。`, en: ({ who, employer }) => `🎉 All application steps for worker "${who}" (employer: ${employer}) are complete.`, tl: ({ who, employer }) => `🎉 Tapos na ang lahat ng hakbang sa aplikasyon ng manggagawang "${who}" (employer: ${employer}).` },
    },
  },
  // ---- 系統管理者發送的面試通知 ----
  interviewHeader: { zh: '📅 面試通知', en: '📅 Interview notice', tl: '📅 Abiso sa interview' },
  interviewIntro: {
    zh: '系統管理者為你安排了一場面試：', en: 'The system administrator has scheduled an interview for you:',
    tl: 'Nag-schedule ang system administrator ng interview para sa iyo:',
  },
  interviewTime: { zh: '時間', en: 'Time', tl: 'Oras' },
  interviewTz: { zh: '台灣時間', en: 'Taiwan time', tl: 'oras sa Taiwan' },
  interviewMethod: { zh: '面試方式', en: 'Interview method', tl: 'Paraan ng interview' },
  interviewMethodLine: { zh: 'LINE（管理者會透過 LINE 與你聯絡）', en: 'LINE (the administrator will contact you on LINE)', tl: 'LINE (makikipag-ugnayan sa iyo ang administrator sa LINE)' },
  interviewMethodChat: { zh: 'Kolecion 聊天室（請在時間到時開啟 Kolecion 聊天室）', en: 'Kolecion chat room (please open the Kolecion chat room at the scheduled time)', tl: 'Kolecion chat room (buksan ang Kolecion chat room sa takdang oras)' },
  interviewPlace: { zh: '補充說明', en: 'Details', tl: 'Mga detalye' },
  interviewNote: { zh: '備註', en: 'Note', tl: 'Paalala' },
  interviewFooter: {
    zh: '請準時出席，並準備好履歷與證件。如有問題請聯絡你的仲介或管理員。',
    en: 'Please be on time and have your resume and IDs ready. If you have questions, contact your agency or the administrator.',
    tl: 'Pakidating nang maaga at ihanda ang iyong resume at ID. Kung may tanong, makipag-ugnayan sa iyong ahensya o sa administrator.',
  },
  // ---- 訓練中心報名班別 ----
  enrollHeader: { zh: '🎓 報名班別通知', en: '🎓 Class enrollment notice', tl: '🎓 Abiso sa pagpapa-enroll sa klase' },
  enrollIntro: {
    zh: name => `你已被報名到訓練班「${name}」：`, en: name => `You have been enrolled in the training class "${name}":`,
    tl: name => `Na-enroll ka sa training class na "${name}":`,
  },
  enrollCenter: { zh: '訓練中心', en: 'Training center', tl: 'Training center' },
  enrollCourse: { zh: '證照', en: 'Certification', tl: 'Sertipikasyon' },
  enrollStart: { zh: '開課日', en: 'Training starts', tl: 'Simula ng training' },
  enrollEnd: { zh: '結訓日', en: 'Training ends', tl: 'Katapusan ng training' },
  enrollExam: { zh: '考試日', en: 'Exam date', tl: 'Petsa ng exam' },
  enrollExamPlace: { zh: '考試地點', en: 'Exam location', tl: 'Lugar ng exam' },
  enrollFooter: {
    zh: '開課與考試當天早上會再提醒你。你也可以在 Kolecion 的工作者頁面查看訓練日期。如有問題請聯絡你的仲介或訓練中心。',
    en: 'We will remind you again on the morning of the training start and exam days. You can also see the dates on your Kolecion worker page. If you have questions, contact your agency or the training center.',
    tl: 'Ipapaalala ulit namin sa umaga ng simula ng training at araw ng exam. Makikita mo rin ang mga petsa sa iyong Kolecion worker page. Kung may tanong, makipag-ugnayan sa iyong ahensya o sa training center.',
  },
  // ---- 訓練中心事件（第 12 項）：繳費開通／改班別日期／取消報名／批次發證／結訓／開課前提醒 ----
  // worker 版給學員本人，center 版給訓練中心成員（收件人以 audience 區分）。
  tcPaid: {
    worker: {
      zh: ({ className, amount }) => `✅ 學費已收到，課程已開通\n你「${className}」班的學費${amount ? `（${amount}）` : ''}已記錄收到，現在可以進入學習頁開始上課。`,
      en: ({ className, amount }) => `✅ Tuition received — your course is open\nYour tuition for the "${className}" class${amount ? ` (${amount})` : ''} has been recorded as received. You can now open the learning page and start studying.`,
      tl: ({ className, amount }) => `✅ Natanggap na ang bayad — bukas na ang iyong kurso\nNaitala nang natanggap ang bayad mo para sa klaseng "${className}"${amount ? ` (${amount})` : ''}. Maaari mo nang buksan ang learning page at magsimulang mag-aral.`,
    },
    center: {
      zh: ({ who, className, amount }) => `✅ 已記錄學費收費\n工作者「${who}」在「${className}」班的學費${amount ? `（${amount}）` : ''}已記錄收到，學習頁已開通。`,
      en: ({ who, className, amount }) => `✅ Tuition payment recorded\nTuition for worker "${who}" in the "${className}" class${amount ? ` (${amount})` : ''} has been recorded as received, and the learning page is now open.`,
      tl: ({ who, className, amount }) => `✅ Naitala ang bayad sa matrikula\nNaitala nang natanggap ang bayad ng manggagawang "${who}" para sa klaseng "${className}"${amount ? ` (${amount})` : ''}, at bukas na ang learning page.`,
    },
  },
  tcClassDates: {
    worker: {
      zh: ({ className, lines }) => `📅 班別日期已變更\n你的訓練班「${className}」日期有更新：\n${lines}\n請依新日期安排時間。`,
      en: ({ className, lines }) => `📅 Class dates changed\nThe dates of your training class "${className}" have been updated:\n${lines}\nPlease plan around the new dates.`,
      tl: ({ className, lines }) => `📅 Nagbago ang mga petsa ng klase\nNa-update ang mga petsa ng iyong training class na "${className}":\n${lines}\nMangyaring ayusin ang iyong iskedyul ayon sa mga bagong petsa.`,
    },
    center: {
      zh: ({ className, lines }) => `📅 班別日期已變更\n「${className}」班的日期有更新：\n${lines}\n已通知該班學員。`,
      en: ({ className, lines }) => `📅 Class dates changed\nThe dates of the "${className}" class have been updated:\n${lines}\nThe students in this class have been notified.`,
      tl: ({ className, lines }) => `📅 Nagbago ang mga petsa ng klase\nNa-update ang mga petsa ng klaseng "${className}":\n${lines}\nNaabisuhan na ang mga estudyante sa klaseng ito.`,
    },
  },
  tcDateLabels: {
    training_start_date: { zh: '開課日', en: 'Training starts', tl: 'Simula ng training' },
    training_end_date: { zh: '結訓日', en: 'Training ends', tl: 'Katapusan ng training' },
    exam_date: { zh: '考試日', en: 'Exam date', tl: 'Petsa ng exam' },
    certificate_issue_date: { zh: '取證日', en: 'Certificate issue date', tl: 'Petsa ng paglabas ng sertipiko' },
  },
  tcUnenrolled: {
    worker: {
      zh: ({ className }) => `ℹ️ 報名已取消\n你「${className}」班的報名已取消。如有問題請聯絡你的仲介或訓練中心。`,
      en: ({ className }) => `ℹ️ Enrollment cancelled\nYour enrollment in the "${className}" class has been cancelled. If you have questions, contact your agency or the training center.`,
      tl: ({ className }) => `ℹ️ Nakansela ang enrollment\nNakansela ang iyong enrollment sa klaseng "${className}". Kung may tanong, makipag-ugnayan sa iyong ahensya o sa training center.`,
    },
    center: {
      zh: ({ who, className }) => `ℹ️ 報名已取消\n工作者「${who}」在「${className}」班的報名已取消。`,
      en: ({ who, className }) => `ℹ️ Enrollment cancelled\nWorker "${who}"'s enrollment in the "${className}" class has been cancelled.`,
      tl: ({ who, className }) => `ℹ️ Nakansela ang enrollment\nNakansela ang enrollment ng manggagawang "${who}" sa klaseng "${className}".`,
    },
  },
  tcBatchIssued: {
    worker: {
      zh: ({ className, batchNo }) => `🎉 證照已發證\n你的訓練班「${className}」證照批次「${batchNo}」已發證。請留意訓練中心或仲介的後續通知。`,
      en: ({ className, batchNo }) => `🎉 Certificate issued\nThe certificate batch "${batchNo}" for your training class "${className}" has been issued. Please watch for follow-up notices from the training center or your agency.`,
      tl: ({ className, batchNo }) => `🎉 Na-issue na ang sertipiko\nNa-issue na ang certificate batch na "${batchNo}" para sa iyong training class na "${className}". Abangan ang susunod na abiso mula sa training center o sa iyong ahensya.`,
    },
    center: {
      zh: ({ className, batchNo, count }) => `🎉 證照批次已發證\n「${className}」班的證照批次「${batchNo}」已標記發證，已通知該班 ${count} 位學員。`,
      en: ({ className, batchNo, count }) => `🎉 Certificate batch issued\nThe certificate batch "${batchNo}" for the "${className}" class has been marked as issued, and ${count} student(s) in the class have been notified.`,
      tl: ({ className, batchNo, count }) => `🎉 Na-issue na ang certificate batch\nMinarkahan nang na-issue ang certificate batch na "${batchNo}" para sa klaseng "${className}", at naabisuhan ang ${count} estudyante sa klase.`,
    },
  },
  tcCompleted: {
    worker: {
      zh: ({ className }) => `🎓 恭喜結訓\n你已完成訓練班「${className}」的訓練。接下來請留意考證／取證與仲介的後續通知。`,
      en: ({ className }) => `🎓 Congratulations on completing your training\nYou have completed the training class "${className}". Please watch for notices about the exam, certificate, and next steps from your agency.`,
      tl: ({ className }) => `🎓 Binabati kita sa pagtatapos ng training\nNatapos mo na ang training class na "${className}". Abangan ang mga abiso tungkol sa exam, sertipiko, at susunod na hakbang mula sa iyong ahensya.`,
    },
    center: {
      zh: ({ who, className }) => `🎓 學員已結訓\n工作者「${who}」已完成「${className}」班的訓練。`,
      en: ({ who, className }) => `🎓 Student completed training\nWorker "${who}" has completed the "${className}" class.`,
      tl: ({ who, className }) => `🎓 Natapos na ng estudyante ang training\nNatapos na ng manggagawang "${who}" ang klaseng "${className}".`,
    },
  },
  tcCompletionCertificate: {
    worker: {
      zh: ({ className, certificateNo, centerName }) => `🎓 結業證書已發證\n你的訓練班「${className}」結業證書已由${centerName || '訓練中心'}發證（編號 ${certificateNo}）。請到 Kolecion 學員頁訓練分頁下載結業證書 PDF。`,
      en: ({ className, certificateNo, centerName }) => `🎓 Your completion certificate has been issued\n${centerName || 'The training center'} has issued your completion certificate for the "${className}" class (No. ${certificateNo}). Download the certificate PDF from the Training tab of your Kolecion student page.`,
      tl: ({ className, certificateNo, centerName }) => `🎓 Na-isyu na ang iyong sertipiko ng pagtatapos\nInisyu ng ${centerName || 'training center'} ang sertipiko mo para sa klaseng "${className}" (No. ${certificateNo}). I-download ang PDF ng sertipiko sa Training tab ng iyong Kolecion student page.`,
    },
  },
  tcClassSoon: {
    worker: {
      zh: ({ className, startOn, days }) => `⏰ 訓練班即將開課\n你的訓練班「${className}」將於 ${startOn} 開課（${days} 天後），請準時出席。`,
      en: ({ className, startOn, days }) => `⏰ Your class starts soon\nYour training class "${className}" starts on ${startOn} (in ${days} day(s)). Please attend on time.`,
      tl: ({ className, startOn, days }) => `⏰ Magsisimula na ang iyong klase\nMagsisimula sa ${startOn} ang iyong training class na "${className}" (sa loob ng ${days} araw). Dumalo sa tamang oras.`,
    },
    center: {
      zh: ({ className, startOn, days, count }) => `⏰ 班別即將開課\n「${className}」班將於 ${startOn} 開課（${days} 天後），目前報名 ${count} 位學員。請確認老師、教材與未繳費學員。`,
      en: ({ className, startOn, days, count }) => `⏰ Class starting soon\nThe "${className}" class starts on ${startOn} (in ${days} day(s)) with ${count} student(s) enrolled. Please confirm the teacher, materials, and any unpaid students.`,
      tl: ({ className, startOn, days, count }) => `⏰ Magsisimula na ang klase\nMagsisimula sa ${startOn} ang klaseng "${className}" (sa loob ng ${days} araw) na may ${count} estudyanteng naka-enroll. Pakikumpirma ang guro, mga materyales, at mga hindi pa bayad na estudyante.`,
    },
  },
  // ---- 延誤／撤銷通知菲律賓仲介（第二輪第 12 項）：ph 版給菲律賓仲介（完整），
  // employer 版給雇主（摘要，不含內部細節）。detail 是已組好的補充行（日期／原因等）。
  tcAgency: {
    class_delayed: {
      ph: {
        zh: ({ who, className, detail }) => `⚠️ 結訓日延後\n工作者「${who}」的訓練班「${className}」結訓日已延後。${detail ? `\n${detail}` : ''}\n請留意後續考證與來台程序時程，必要時與訓練中心確認。`,
        en: ({ who, className, detail }) => `⚠️ Training end date postponed\nThe training end date of worker "${who}"'s class "${className}" has been postponed.${detail ? `\n${detail}` : ''}\nPlease watch the exam and arrival schedule, and confirm with the training center if needed.`,
        tl: ({ who, className, detail }) => `⚠️ Naantala ang petsa ng pagtatapos ng training\nNaantala ang petsa ng pagtatapos ng klase na "${className}" ng manggagawang "${who}".${detail ? `\n${detail}` : ''}\nAbangan ang iskedyul ng exam at pagdating, at kumpirmahin sa training center kung kailangan.`,
      },
      employer: {
        zh: ({ who, detail }) => `ℹ️ 訓練時程更新\n工作者「${who}」的訓練結訓日已延後。${detail ? `\n${detail}` : ''}\n仲介會再通知後續時程。`,
        en: ({ who, detail }) => `ℹ️ Training schedule update\nWorker "${who}"'s training end date has been postponed.${detail ? `\n${detail}` : ''}\nYour agency will update you on the revised schedule.`,
        tl: ({ who, detail }) => `ℹ️ Update sa iskedyul ng training\nNaantala ang petsa ng pagtatapos ng training ng manggagawang "${who}".${detail ? `\n${detail}` : ''}\nIa-update ka ng iyong ahensya sa bagong iskedyul.`,
      },
    },
    high_risk: {
      ph: {
        zh: ({ who, className, detail }) => `⚠️ 結訓高風險\n工作者「${who}」在「${className}」班的學習證據未達標且接近期限，可能來不及結訓／考證。${detail ? `\n${detail}` : ''}\n請協助督促學員，並與訓練中心確認是否需要輔導。`,
        en: ({ who, className, detail }) => `⚠️ High completion risk\nWorker "${who}" in the "${className}" class is below the learning-evidence bar and close to the deadline, and may not finish or sit the exam in time.${detail ? `\n${detail}` : ''}\nPlease help follow up with the student and confirm with the training center whether tutoring is needed.`,
        tl: ({ who, className, detail }) => `⚠️ Mataas na panganib sa pagtatapos\nAng manggagawang "${who}" sa klaseng "${className}" ay mababa sa pamantayan ng ebidensya ng pag-aaral at malapit na sa deadline, at maaaring hindi matapos o makapag-exam sa oras.${detail ? `\n${detail}` : ''}\nTulungan sanang i-follow up ang estudyante at kumpirmahin sa training center kung kailangan ng tutoring.`,
      },
      employer: {
        zh: ({ who }) => `ℹ️ 訓練進度提醒\n工作者「${who}」的訓練進度有延誤風險，仲介與訓練中心已在跟進。`,
        en: ({ who }) => `ℹ️ Training progress notice\nWorker "${who}"'s training progress is at risk of delay; the agency and training center are following up.`,
        tl: ({ who }) => `ℹ️ Abiso sa progreso ng training\nMay panganib ng pagkaantala ang progreso ng training ng manggagawang "${who}"; fina-follow up na ito ng ahensya at training center.`,
      },
    },
    cert_revoked: {
      ph: {
        zh: ({ who, className, detail }) => `⚠️ 取證已撤銷／退回\n工作者「${who}」的取證紀錄已更正退回${className ? `（${className}）` : ''}，目前不算已取得證照。${detail ? `\n${detail}` : ''}\n請暫停依「已取證」推進後續程序，並與訓練中心確認。`,
        en: ({ who, className, detail }) => `⚠️ Certification revoked / retreated\nWorker "${who}"'s certification record has been corrected and retreated${className ? ` (${className})` : ''}; they are no longer counted as certified.${detail ? `\n${detail}` : ''}\nPlease pause steps that assume certification and confirm with the training center.`,
        tl: ({ who, className, detail }) => `⚠️ Binawi / ibinalik ang sertipikasyon\nNaiwasto at ibinalik ang rekord ng sertipikasyon ng manggagawang "${who}"${className ? ` (${className})` : ''}; hindi na siya binibilang na certified.${detail ? `\n${detail}` : ''}\nI-pause muna ang mga hakbang na umaasa sa sertipikasyon at kumpirmahin sa training center.`,
      },
      employer: {
        zh: ({ who }) => `ℹ️ 取證狀態更新\n工作者「${who}」的取證狀態已更正，目前不算已取得證照。仲介會再通知後續安排。`,
        en: ({ who }) => `ℹ️ Certification status update\nWorker "${who}"'s certification status has been corrected and they are not currently counted as certified. Your agency will update you on next steps.`,
        tl: ({ who }) => `ℹ️ Update sa status ng sertipikasyon\nNaiwasto ang status ng sertipikasyon ng manggagawang "${who}" at hindi siya binibilang na certified sa ngayon. Ia-update ka ng iyong ahensya sa susunod na hakbang.`,
      },
    },
    stage_retreat: {
      ph: {
        zh: ({ who, detail }) => `⚠️ 案件階段退回\n工作者「${who}」的案件階段已退回。${detail ? `\n${detail}` : ''}\n請確認退回原因並重新推進缺少的步驟。`,
        en: ({ who, detail }) => `⚠️ Case stage retreated\nWorker "${who}"'s case stage has moved back.${detail ? `\n${detail}` : ''}\nPlease confirm the reason and redo the missing steps.`,
        tl: ({ who, detail }) => `⚠️ Bumalik ang yugto ng kaso\nBumalik ang yugto ng kaso ng manggagawang "${who}".${detail ? `\n${detail}` : ''}\nPakikumpirma ang dahilan at ulitin ang mga kulang na hakbang.`,
      },
      employer: {
        zh: ({ who }) => `ℹ️ 案件進度更新\n工作者「${who}」的申辦進度已退回前一階段，仲介會再通知後續時程。`,
        en: ({ who }) => `ℹ️ Case progress update\nWorker "${who}"'s application progress has moved back a stage. Your agency will update you on the revised schedule.`,
        tl: ({ who }) => `ℹ️ Update sa progreso ng kaso\nBumalik ng isang yugto ang progreso ng aplikasyon ng manggagawang "${who}". Ia-update ka ng iyong ahensya sa bagong iskedyul.`,
      },
    },
    // 期限全鏈風險（第二輪第 16 項）：結訓→考證→取證→PDOS→OEC→出發/入境
    // 任一環來不及或緩衝緊繃 → 中心＋菲律賓仲介收完整版、雇主收摘要。
    // detail 是已組好的全鏈摘要（瓶頸環、緩衝天數、錨點日期）。
    deadline_chain: {
      ph: {
        zh: ({ who, className, detail }) => `⚠️ 期限全鏈風險\n工作者「${who}」${className ? `（${className}班）` : ''}的結訓→考證→取證→PDOS→OEC→出發全鏈推算有來不及或緩衝緊繃的環節。${detail ? `\n${detail}` : ''}\n請與訓練中心確認各環日期，必要時調整出發安排。`,
        en: ({ who, className, detail }) => `⚠️ Deadline-chain risk\nWorker "${who}"${className ? ` (${className} class)` : ''} has a link in the training-end → exam → certification → PDOS → OEC → departure chain that is too late or very tight.${detail ? `\n${detail}` : ''}\nPlease confirm each date with the training center and adjust the departure plan if needed.`,
        tl: ({ who, className, detail }) => `⚠️ Panganib sa deadline chain\nMay link sa chain na pagtatapos ng training → exam → sertipikasyon → PDOS → OEC → pag-alis ng manggagawang "${who}"${className ? ` (klaseng ${className})` : ''} na hindi aabot o napakasikip.${detail ? `\n${detail}` : ''}\nPakikumpirma ang bawat petsa sa training center at ayusin ang plano ng pag-alis kung kailangan.`,
      },
      center: {
        zh: ({ who, className, detail }) => `⚠️ 期限全鏈風險\n學員「${who}」${className ? `（${className}班）` : ''}的結訓→考證→取證→PDOS→OEC→出發全鏈推算有來不及或緩衝緊繃的環節。${detail ? `\n${detail}` : ''}\n請確認考證／取證日期，並與仲介確認 PDOS／OEC 與出發安排。`,
        en: ({ who, className, detail }) => `⚠️ Deadline-chain risk\nStudent "${who}"${className ? ` (${className} class)` : ''} has a link in the training-end → exam → certification → PDOS → OEC → departure chain that is too late or very tight.${detail ? `\n${detail}` : ''}\nPlease confirm the exam/certification dates and check PDOS/OEC and departure plans with the agency.`,
        tl: ({ who, className, detail }) => `⚠️ Panganib sa deadline chain\nMay link sa chain na pagtatapos ng training → exam → sertipikasyon → PDOS → OEC → pag-alis ng estudyanteng "${who}"${className ? ` (klaseng ${className})` : ''} na hindi aabot o napakasikip.${detail ? `\n${detail}` : ''}\nPakikumpirma ang petsa ng exam/sertipikasyon at tingnan ang PDOS/OEC at plano ng pag-alis kasama ang ahensya.`,
      },
      employer: {
        zh: ({ who }) => `ℹ️ 來台時程提醒\n工作者「${who}」的結訓、考證與出發時程有延誤風險，仲介與訓練中心已在跟進。`,
        en: ({ who }) => `ℹ️ Arrival schedule notice\nWorker "${who}"'s training, exam and departure schedule is at risk of delay; the agency and training center are following up.`,
        tl: ({ who }) => `ℹ️ Abiso sa iskedyul ng pagdating\nMay panganib ng pagkaantala ang iskedyul ng training, exam at pag-alis ng manggagawang "${who}"; fina-follow up na ito ng ahensya at training center.`,
      },
      // 工作者本人（第四輪第 4 項）：自己的出發時程有延誤風險要本人知道，
      // 摘要版不帶全鏈技術細節，講清楚誰在跟進、自己要做什麼。
      worker: {
        zh: ({ detail }) => `ℹ️ 來台時程提醒\n你的結訓、考證與出發時程有延誤風險，仲介與訓練中心已在跟進調整。${detail ? `\n${detail}` : ''}\n請留意仲介的後續通知；如果考試或文件日期有變動，請主動告訴仲介。`,
        en: ({ detail }) => `ℹ️ Arrival schedule notice\nYour training, exam and departure schedule is at risk of delay; your agency and the training center are following up.${detail ? `\n${detail}` : ''}\nPlease watch for updates from your agency, and tell them if your exam or document dates change.`,
        tl: ({ detail }) => `ℹ️ Abiso sa iskedyul ng pagdating\nMay panganib ng pagkaantala ang iskedyul ng iyong training, exam at pag-alis; fina-follow up na ito ng iyong ahensya at ng training center.${detail ? `\n${detail}` : ''}\nAbangan ang update ng iyong ahensya, at sabihin sa kanila kung magbago ang petsa ng exam o dokumento mo.`,
      },
    },
  },
  // ---- 帳號 ----
  accountDisabled: {
    zh: '⚠️ 你的帳號已被管理員停用，暫時無法使用系統。如有疑問，請聯絡你的仲介或管理員。',
    en: '⚠️ Your account has been disabled by an administrator and cannot be used for now. If you have questions, please contact your agency or the administrator.',
    tl: '⚠️ Pansamantalang pinagana ng administrator ang iyong account kaya hindi mo ito magagamit sa ngayon. Makipag-ugnayan sa iyong ahensya o sa administrator kung may tanong.',
  },
  accountEnabled: {
    zh: '✅ 你的帳號已重新啟用，現在可以正常登入與使用系統。',
    en: '✅ Your account has been re-enabled. You can now sign in and use the system again.',
    tl: '✅ Muling pinagana ang iyong account. Maaari ka nang mag-sign in at gamitin ang system.',
  },
  applicationRejected: {
    zh: '你的會員申請目前未通過審核。如有疑問，請聯絡管理員或所屬仲介。',
    en: 'Your membership application was not approved at this time. If you have questions, please contact the administrator or your agency.',
    tl: 'Hindi naaprubahan ang iyong aplikasyon sa membership sa ngayon. Makipag-ugnayan sa administrator o sa iyong ahensya kung may tanong.',
  },
};

const lineIdOk = value => typeof value === 'string' && value.trim() !== '';
const short = (text, max) => { const t = String(text || '').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };

// 對每位收件人發送：收件匣＋網頁推播，沒收到推播時 email 備援（見 hr-web-notify）。
// seen 讓同一次通知裡，同一個會員最多只收到一則（先送出的優先）。
async function sendEach(recipients, build, deps, seen = new Set(), options = {}) {
  return notifyMembersWeb(recipients, build, { seen, deps, ...options });
}

const isSameActor = (actor, member) => !!actor && !!member &&
  (String(member.email || '').trim().toLowerCase() === String(actor).trim().toLowerCase() || member.line_user_id === actor);
// 收得到通知的會員：啟用中即可（收件匣不需要 LINE 或 email）。
const NOTIFIABLE_MEMBER = `active=TRUE`;

/**
 * 一次文件審核之後呼叫（資料庫交易完成後）。不會因為「單份文件」通知：
 *  ・還有待審文件 → 不發結果摘要（等這一輪全部審完）
 *  ・這一輪審完 → 對工作者（與上傳者）發一則摘要：通過幾份、需要修正的文件與原因
 *  ・初步審核通過／所有必要文件完成 → 里程碑，會合併進摘要；沒有摘要時單獨發送
 * HR_NOTIFY_DOCUMENT_ROUND=0 可關閉「結果摘要」（里程碑通知不受影響）。
 */
// 這一輪審核的狀態：是否審完（沒有待審文件）、退件清單、必要文件通過數。
function reviewRound(docs) {
  const required = docs.filter(d => d.required);
  return {
    roundDone: !docs.some(d => d.status === 'submitted') && process.env.HR_NOTIFY_DOCUMENT_ROUND !== '0',
    returned: docs.filter(d => d.status === 'returned'),
    ok: required.filter(d => d.status === 'approved').length,
    total: required.length,
  };
}

// 第一方收件人：工作者本人的會員帳號，加上這份文件的上傳者（排除操作者本人）。
async function reviewFirstParty(run, workerId, submissionId, actor) {
  const workerMembers = await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE worker_id=$1 AND ${NOTIFIABLE_MEMBER}`, [workerId]);
  const submittedBy = submissionId ? (await run('SELECT submitted_by FROM hr_document_submissions WHERE id=$1', [submissionId]))?.[0]?.submitted_by : null;
  const submitters = submittedBy ? await run(`SELECT id, line_user_id, role, email FROM hr_members
    WHERE ${NOTIFIABLE_MEMBER} AND (lower(email)=lower($1) OR line_user_id=$1)`, [submittedBy]) : [];
  return [...workerMembers.map(m => ({ ...m, isWorker: true })), ...submitters].filter(m => !isSameActor(actor, m));
}

function reviewMilestones(language, isWorker, workerName, { gateOpened, docsComplete }) {
  const milestones = [];
  if (docsComplete) milestones.push(COPY.docsComplete[language]);
  if (gateOpened) milestones.push(isWorker ? COPY.preliminaryWorker[language] : COPY.preliminaryStaff[language]({ who: workerName }));
  return milestones;
}

function returnedLines(returned, language) {
  if (!returned.length) return [];
  const lines = [COPY.docReturnedTitle[language](returned.length)];
  for (const d of returned.slice(0, 15)) lines.push(`・${short(documentDisplayName(d.name, language), 60)}：${short(d.review_reason, 120) || '-'}`);
  if (returned.length > 15) lines.push('…');
  return lines;
}

// 給工作者／上傳者的訊息：這一輪審完就是結果摘要（含里程碑）；還沒審完只送里程碑。
function reviewSummary(worker, round, flags) {
  return (language, r) => {
    const isWorker = r.isWorker || r.role === 'worker';
    const milestones = reviewMilestones(language, isWorker, worker.name, flags);
    if (!round.roundDone) return milestones.join('\n');
    return [
      COPY.docHeader[language]({ ok: round.ok, total: round.total, who: isWorker ? '' : worker.name }),
      ...returnedLines(round.returned, language),
      ...milestones,
      ...(round.returned.length ? [COPY.docReturnedFooter[language]] : []),
    ].join('\n');
  };
}

// 工作人員：初步審核通過 → 所屬仲介會員與所有訓練中心；所有必要文件完成 → 所屬仲介會員。
async function reviewStaff(run, worker, { gateOpened, docsComplete }, actor) {
  const agency = worker.agency_id && (gateOpened || docsComplete)
    ? await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE role='agency' AND agency_id=$1 AND ${NOTIFIABLE_MEMBER}`, [worker.agency_id]) : [];
  const centers = gateOpened ? await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE role='training_center' AND ${NOTIFIABLE_MEMBER}`) : [];
  return [...agency, ...centers].filter(m => !isSameActor(actor, m));
}

const staffMilestone = (worker, { gateOpened, docsComplete }) => (language, r) => [
  ...(gateOpened ? [COPY.preliminaryStaff[language]({ who: worker.name })] : []),
  ...(docsComplete && r.role === 'agency' ? [COPY.docsCompleteStaff[language]({ who: worker.name })] : []),
].join('\n');

/**
 * 一次文件審核之後呼叫（資料庫交易完成後）。不會因為「單份文件」通知：
 *  ・還有待審文件 → 不發結果摘要（等這一輪全部審完）
 *  ・這一輪審完 → 對工作者（與上傳者）發一則摘要：通過幾份、需要修正的文件與原因
 *  ・初步審核通過／所有必要文件完成 → 里程碑，會合併進摘要；沒有摘要時單獨發送
 * HR_NOTIFY_DOCUMENT_ROUND=0 可關閉「結果摘要」（里程碑通知不受影響）。
 */
export async function notifyAfterDocumentReview({ workerId, submissionId = null, actor = '', gateOpened = false, docsComplete = false }, deps = {}) {
  const run = deps.run || query;
  const worker = (await run('SELECT id, name, agency_id FROM hr_workers WHERE id=$1', [workerId]))?.[0];
  if (!worker) return 0;
  const round = reviewRound(await run('SELECT name, status, review_reason, required FROM hr_worker_documents WHERE worker_id=$1 AND applicable=TRUE ORDER BY id', [workerId]));
  const flags = { gateOpened, docsComplete };
  if (!round.roundDone && !gateOpened && !docsComplete) return 0;

  const seen = new Set();
  const firstParty = await reviewFirstParty(run, workerId, submissionId, actor);
  // 通知深連結（第四輪第 4 項）：點通知直接落到要處理的那一頁，不只開首頁。
  const sentFirst = await sendEach(firstParty, reviewSummary(worker, round, flags), deps, seen, { tag: 'hr-doc-review', url: '/hr/documents' });
  const staff = await reviewStaff(run, worker, flags, actor);
  return sentFirst + await sendEach(staff, staffMilestone(worker, flags), deps, seen, { tag: 'hr-doc-review', url: '/hr/documents' });
}

/**
 * 系統管理者直接對工作者發送面試通知。
 *   1. 站內通知（收件匣）：一定寫入，不依賴 LINE，LINE 額度用完也看得到。
 *   2. 網頁推播：這位工作者有開啟推播的裝置會跳出通知（語言依該裝置登記的語言）。
 *   3. Email：只有「沒有任何裝置收到網頁推播」時才當備援；失敗只記 log。
 * 工作者的會員帳號停用或沒有帳號時不通知。
 * @returns {Promise<number>} 已寫入站內通知的帳號數（0 代表這位工作者沒有可通知的帳號）
 */
export async function notifyWorkerInterview({ workerId, interviewAt, method = 'line', location = '', note = '', chatRooms = null }, deps = {}) {
  const run = deps.run || query;
  const when = interviewTimeText(interviewAt);
  if (!when) return 0;
  const payload = buildInterviewPayload({ interviewAt, method, location, note });
  const members = (await run('SELECT id, line_user_id, role, email FROM hr_members WHERE worker_id=$1 AND active=TRUE', [workerId])) || [];
  const store = deps.inbox || (await defaultInbox());
  const web = deps.webPush || (await defaultWebPush());
  let stored = 0;
  const fallback = [];
  for (const member of members) {
    try { await store.create(member.id, 'interview', payload); stored += 1; } catch (error) { console.error('hr_inbox_write_failed', error?.message || 'Error'); continue; }
    let delivered = 0;
    try {
      const subs = (await web.subscriptionsFor([`member:${member.id}`])).get(`member:${member.id}`) || [];
      for (const sub of subs) {
        const notice = interviewPushNotice(payload, sub.lang || 'zh', chatRooms?.get(Number(member.id)) || 0);
        if (!notice) continue;
        try { await web.sendPush(sub, JSON.stringify(notice), { TTL: 86400 }); delivered += 1; } catch (error) {
          if (error?.statusCode === 404 || error?.statusCode === 410) await web.removeSubscription(sub.endpoint).catch(() => {});
          else console.error('hr_member_notice_webpush_failed', error?.statusCode || error?.message || 'Error');
        }
      }
    } catch (error) { console.error('hr_member_notice_webpush_failed', error?.message || 'Error'); }
    if (!delivered) fallback.push({ ...member, role: 'worker' });
  }
  const build = language => {
    const lines = [COPY.interviewHeader[language], COPY.interviewIntro[language], `${COPY.interviewTime[language]}：${when}（${COPY.interviewTz[language]}）`];
    lines.push(`${COPY.interviewMethod[language]}：${(method === 'chat' ? COPY.interviewMethodChat : COPY.interviewMethodLine)[language]}`);
    if (String(location || '').trim()) lines.push(`${COPY.interviewPlace[language]}：${short(location, 200)}`);
    if (String(note || '').trim()) lines.push(`${COPY.interviewNote[language]}：${short(note, 500)}`);
    lines.push('', COPY.interviewFooter[language]);
    return lines.join('\n');
  };
  if (fallback.length) await sendEach(fallback.filter(m => emailChannelFor(m)), build, deps, undefined, { inboxWrite: false, push: false }); // 面試已寫收件匣，備援只寄 email
  return stored;
}

async function defaultInbox() {
  const [{ default: pool }, store] = await Promise.all([import('@/lib/db'), import('@/lib/hr-inbox-store')]);
  return { create: (memberId, kind, payload) => store.createInboxNotice(pool, memberId, kind, payload) };
}

async function defaultWebPush() {
  const push = await import('@/lib/hr-call-notify-store');
  if (!push.pushConfigured()) return { subscriptionsFor: async () => new Map(), sendPush: async () => {}, removeSubscription: async () => {} };
  return { subscriptionsFor: push.subscriptionsFor, sendPush: push.sendWebPush, removeSubscription: push.removeSubscription };
}

/**
 * 面試通知沒有寫入任何站內通知時，找出原因（給管理者看，不用翻伺服器 log）。
 * @returns {Promise<'no_account'|'inactive'|'send_failed'>}
 */
export async function diagnoseWorkerNoticeFailure(workerId, deps = {}) {
  const run = deps.run || query;
  const members = (await run('SELECT active FROM hr_members WHERE worker_id=$1', [workerId])) || [];
  if (!members.length) return 'no_account';
  if (!members.some(m => m.active)) return 'inactive';
  return 'send_failed';
}

/**
 * 訓練中心把工作者報名到班別後，通知工作者本人（收件匣＋網頁推播，沒收到推播時 email 備援）。盡力而為：查不到班別或工作者沒有可接收通知的帳號時回傳 0。
 * @returns {Promise<number>} 實際發出的通知數
 */
export async function notifyWorkerEnrolled({ classId, workerId }, deps = {}) {
  const run = deps.run || query;
  const cls = (await run(`SELECT c.name, c.exam_location, cert.name AS certification_name, m.display_name AS center_name,
      to_char(c.training_start_date,'YYYY/MM/DD') AS start_on, to_char(c.training_end_date,'YYYY/MM/DD') AS end_on, to_char(c.exam_date,'YYYY/MM/DD') AS exam_on
    FROM hr_tc_classes c LEFT JOIN hr_tc_certifications cert ON cert.id=c.certification_id LEFT JOIN hr_members m ON m.id=c.center_id WHERE c.id=$1`, [classId]))?.[0];
  if (!cls) return 0;
  const recipients = await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE worker_id=$1 AND ${NOTIFIABLE_MEMBER}`, [workerId]);
  const build = language => {
    const lines = [COPY.enrollHeader[language], COPY.enrollIntro[language](short(cls.name, 80))];
    if (cls.center_name) lines.push(`${COPY.enrollCenter[language]}：${short(cls.center_name, 80)}`);
    if (cls.certification_name) lines.push(`${COPY.enrollCourse[language]}：${short(cls.certification_name, 80)}`);
    if (cls.start_on) lines.push(`${COPY.enrollStart[language]}：${cls.start_on}`);
    if (cls.end_on) lines.push(`${COPY.enrollEnd[language]}：${cls.end_on}`);
    if (cls.exam_on) lines.push(`${COPY.enrollExam[language]}：${cls.exam_on}`);
    if (String(cls.exam_location || '').trim()) lines.push(`${COPY.enrollExamPlace[language]}：${short(cls.exam_location, 120)}`);
    lines.push('', COPY.enrollFooter[language]);
    return lines.join('\n');
  };
  return sendEach((recipients || []).map(m => ({ ...m, role: 'worker' })), build, deps, new Set(), { tag: 'hr-tc-enrolled', url: '/hr/training' });
}

// ---------------------------------------------------------------------------
// 訓練中心事件通知（第 12 項）。呼叫端只在「狀態真的改變」時呼叫
// （未收費→已收費、日期真的改了、批次轉為已發證…），避免重複發送；
// 定時類（開課前、結訓、老師證照到期）由 hr-tc-reminders-store 的紀錄表防重複。
const workerMembersOf = async (run, workerIds) => {
  const ids = [...new Set((workerIds || []).map(Number).filter(Boolean))];
  if (!ids.length) return [];
  const rows = await run(`SELECT id, line_user_id, role, email, worker_id FROM hr_members WHERE worker_id = ANY($1::bigint[]) AND ${NOTIFIABLE_MEMBER}`, [ids]);
  return (rows || []).map(m => ({ ...m, role: 'worker', audience: 'worker' }));
};
const centerMembersOf = async (run, centerIds) => {
  const ids = [...new Set((centerIds || []).map(Number).filter(Boolean))];
  if (!ids.length) return [];
  const rows = await run(`SELECT id, line_user_id, role, email FROM hr_members
    WHERE role='training_center' AND ${NOTIFIABLE_MEMBER} AND (id = ANY($1::bigint[]) OR training_center_id = ANY($1::bigint[]))`, [ids]);
  return (rows || []).map(m => ({ ...m, audience: 'center' }));
};
const tcSend = (recipients, copy, vars, deps, tag) =>
  sendEach(recipients, (language, r) => (copy[r.audience] || copy.worker)[language](vars), deps, new Set(), { tag, url: '/hr/training' });

/** 繳費開通：學員本人＋所屬訓練中心。只在未收費→已收費時由呼叫端觸發。 */
export async function notifyTuitionPaid({ workerId, workerName = '', centerId, className, amount = '' }, deps = {}) {
  const run = deps.run || query;
  const recipients = [...await workerMembersOf(run, [workerId]), ...await centerMembersOf(run, [centerId])];
  return tcSend(recipients, COPY.tcPaid, { who: short(workerName, 80), className: short(className, 80), amount: short(amount, 40) }, deps, 'hr-tc-paid');
}

/** 改班別日期：該班學員＋訓練中心。changes: [{ field, from, to }]，日期為 YYYY-MM-DD 或空字串。 */
export async function notifyClassDatesChanged({ classId, changes }, deps = {}) {
  const run = deps.run || query;
  if (!changes?.length) return 0;
  const cls = (await run('SELECT id, center_id, name FROM hr_tc_classes WHERE id=$1', [classId]))?.[0];
  if (!cls) return 0;
  const enrolled = await run('SELECT worker_id FROM hr_tc_enrollments WHERE class_id=$1', [classId]);
  const recipients = [...await workerMembersOf(run, (enrolled || []).map(row => row.worker_id)), ...await centerMembersOf(run, [cls.center_id])];
  const build = (language, r) => {
    const lines = changes.map(change => {
      const label = COPY.tcDateLabels[change.field]?.[language] || change.field;
      return `・${label}：${change.from || '—'} → ${change.to || '—'}`;
    }).join('\n');
    return (COPY.tcClassDates[r.audience] || COPY.tcClassDates.worker)[language]({ className: short(cls.name, 80), lines });
  };
  return sendEach(recipients, build, deps, new Set(), { tag: 'hr-tc-class-dates', url: '/hr/training' });
}

/** 取消報名：學員本人＋訓練中心（報名已刪除，資料由呼叫端在刪除前取得）。 */
export async function notifyEnrollmentCancelled({ workerId, workerName = '', centerId, className }, deps = {}) {
  const run = deps.run || query;
  const recipients = [...await workerMembersOf(run, [workerId]), ...await centerMembersOf(run, [centerId])];
  return tcSend(recipients, COPY.tcUnenrolled, { who: short(workerName, 80), className: short(className, 80) }, deps, 'hr-tc-unenrolled');
}

/** 批次發證：該班學員＋訓練中心。只在批次轉為 issued 時由呼叫端觸發。 */
export async function notifyBatchIssued({ batchId }, deps = {}) {
  const run = deps.run || query;
  const batch = (await run(`SELECT b.batch_no, b.has_roster, cl.id AS class_id, cl.center_id, cl.name AS class_name
    FROM hr_tc_batches b JOIN hr_tc_classes cl ON cl.id=b.class_id WHERE b.id=$1`, [batchId]))?.[0];
  if (!batch) return 0;
  // 學員由名單感知版 notifyTcBatchIssuedToStudents 通知（含證書編號、未過者不通知）；
  // 這裡只通知中心彙總，避免學員收到兩則。人數依名單（舊批次無名單＝全班）。
  const audience = batch.has_roster
    ? await run("SELECT worker_id FROM hr_tc_batch_students WHERE batch_id=$1 AND result<>'failed'", [batchId])
    : await run('SELECT worker_id FROM hr_tc_enrollments WHERE class_id=$1', [batch.class_id]);
  const workerIds = (audience || []).map(row => row.worker_id);
  const recipients = await centerMembersOf(run, [batch.center_id]);
  return tcSend(recipients, COPY.tcBatchIssued,
    { className: short(batch.class_name, 80), batchNo: short(batch.batch_no, 60), count: workerIds.length }, deps, 'hr-tc-batch-issued');
}

/** 結訓：學員本人＋其班別所屬訓練中心。由定時提醒依現有狀態推導觸發（防重複在提醒紀錄表）。 */
export async function notifyTrainingCompleted({ workerId, workerName = '', centerIds = [], className }, deps = {}) {
  const run = deps.run || query;
  const recipients = [...await workerMembersOf(run, [workerId]), ...await centerMembersOf(run, centerIds)];
  return tcSend(recipients, COPY.tcCompleted, { who: short(workerName, 80), className: short(className, 80) }, deps, 'hr-tc-completed');
}

// 開課提醒的個人 CTA（第二輪第 4 項）：依學員自己的繳費／同意書狀態給下一步，
// 不再只寫「先完成繳費（若尚未繳費）」讓已繳費的人也困惑。consentSigned=null
// 表示查不到同意書狀態（表未建），不提同意書、不誤催。
export function classSoonCtaText({ paid, consentSigned }, language) {
  const lines = {
    zh: [], en: [], tl: [],
  };
  if (!paid) {
    lines.zh.push('👉 你還沒完成繳費：請依訓練中心的繳費方式繳費，收到學費後才能開始上課。');
    lines.en.push('👉 Your tuition is not paid yet: please pay using the training center\'s payment instructions — you can start studying once it is received.');
    lines.tl.push('👉 Hindi pa bayad ang matrikula mo: magbayad ayon sa payment instructions ng training center — makakapagsimula kapag natanggap na.');
  }
  if (consentSigned === false) {
    lines.zh.push('👉 你還沒簽署「學員報名及同意書」：請到學員頁訓練分頁簽署。');
    lines.en.push('👉 You have not signed the Student Registration and Consent Form yet: please sign it on the Training tab of your student page.');
    lines.tl.push('👉 Hindi mo pa napipirmahan ang Student Registration and Consent Form: pirmahan ito sa Training tab ng iyong student page.');
  }
  if (!lines.zh.length) {
    lines.zh.push('👉 你已完成繳費與同意書簽署，開課當天請準時出席，也可以先進學習頁預習。');
    lines.en.push('👉 Your tuition and consent form are done. Please attend on time on the first day — you can also preview lessons on the learning page.');
    lines.tl.push('👉 Tapos na ang bayad at consent form mo. Dumalo sa tamang oras sa unang araw — maaari mo ring i-preview ang mga aralin sa learning page.');
  }
  return (lines[language] || lines.zh).join('\n');
}

/** 開課前 N 天：該班學員＋訓練中心。由定時提醒觸發（防重複在提醒紀錄表）。
 *  學員版依個人繳費／同意書狀態帶 CTA；中心版維持彙總。 */
export async function notifyClassStartingSoon({ classId, days }, deps = {}) {
  const run = deps.run || query;
  const cls = (await run(`SELECT id, center_id, name, to_char(training_start_date,'YYYY/MM/DD') AS start_on
    FROM hr_tc_classes WHERE id=$1`, [classId]))?.[0];
  if (!cls) return 0;
  let enrolled;
  try {
    enrolled = await run(`SELECT e.worker_id, e.payment_status,
        EXISTS(SELECT 1 FROM hr_worker_consents c WHERE c.worker_id=e.worker_id
          AND c.form_code='${CONSENT_FORM_CODE}' AND c.form_version='${CONSENT_FORM_VERSION}') AS consent_signed
      FROM hr_tc_enrollments e WHERE e.class_id=$1`, [classId]);
  } catch {
    // 同意書表還沒建（全新資料庫）：退回只查報名，CTA 不提同意書。
    enrolled = (await run('SELECT worker_id, payment_status FROM hr_tc_enrollments WHERE class_id=$1', [classId]))
      .map(row => ({ ...row, consent_signed: null }));
  }
  const workerIds = (enrolled || []).map(row => row.worker_id);
  const byWorker = new Map((enrolled || []).map(row => [Number(row.worker_id), row]));
  const recipients = [...await workerMembersOf(run, workerIds), ...await centerMembersOf(run, [cls.center_id])];
  const vars = { className: short(cls.name, 80), startOn: cls.start_on || '', days, count: workerIds.length };
  return sendEach(recipients, (language, r) => {
    const base = (COPY.tcClassSoon[r.audience] || COPY.tcClassSoon.worker)[language](vars);
    if (r.audience !== 'worker') return base;
    const mine = byWorker.get(Number(r.worker_id));
    if (!mine) return base;
    return `${base}\n${classSoonCtaText({ paid: mine.payment_status === 'paid', consentSigned: mine.consent_signed }, language)}`;
  }, deps, new Set(), { tag: 'hr-tc-class-soon', url: '/hr/training' });
}

/** 結業證書發證（第二輪第 5 項）：只通知學員本人，附編號與下載位置。
 *  只在新發證時由呼叫端觸發（重複發證回傳既有證書時不重發）。 */
export async function notifyCompletionCertificateIssued({ workerId, className, certificateNo, centerName = '' }, deps = {}) {
  const run = deps.run || query;
  const recipients = await workerMembersOf(run, [workerId]);
  return tcSend(recipients, COPY.tcCompletionCertificate,
    { className: short(className, 80), certificateNo: short(certificateNo, 40), centerName: short(centerName, 80) },
    deps, 'hr-tc-completion-certificate');
}

/** 老師證照到期：只通知所屬訓練中心成員。文字在 hr-tc-teacher-cert.js。 */
export async function notifyTeacherCertExpiry({ centerId, buildText }, deps = {}) {
  const run = deps.run || query;
  const recipients = await centerMembersOf(run, [centerId]);
  return sendEach(recipients, buildText, deps, new Set(), { tag: 'hr-tc-teacher-cert-expiry' });
}

// ---------------------------------------------------------------------------
// 案件進入下一個「完整進度」：訓練完成 → OEC 與簽證 → 抵台 → 全部完成。
// 階段由 hr-case-stage.js 的 refreshCaseStage 計算；這裡只在「往前進到里程碑」時通知，每個案件每個里程碑只通知一次。
const STAGE_ORDER = ['intake', 'documents', 'medical_training', 'application', 'hired', 'arrangement', 'completed'];
const MILESTONES = new Set(['application', 'hired', 'arrangement', 'completed']);

let stageTableReady = null;
function ensureStageTable(run) {
  stageTableReady ??= run(`CREATE TABLE IF NOT EXISTS hr_stage_notices (
    case_id BIGINT NOT NULL REFERENCES hr_cases(id) ON DELETE CASCADE, stage TEXT NOT NULL,
    notified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (case_id, stage))`)
    .catch(error => { stageTableReady = null; throw error; });
  return stageTableReady;
}

/** @returns {Promise<number|null>} 發送數；null 代表資料庫裡的階段還不是 toStage（交易尚未完成），稍後再試。 */
export async function notifyStageMilestone({ caseId, toStage }, deps = {}) {
  const run = deps.run || query;
  if (!MILESTONES.has(toStage)) return 0;
  await ensureStageTable(run);
  const c = (await run(`SELECT c.stage, c.assigned_member_id, w.id AS worker_id, w.name AS worker_name, w.agency_id AS worker_agency_id,
      e.id AS employer_id, e.name AS employer_name, e.agency_id AS employer_agency_id
    FROM hr_cases c JOIN hr_workers w ON w.id=c.worker_id JOIN hr_employers e ON e.id=c.employer_id WHERE c.id=$1`, [caseId]))?.[0];
  if (!c) return 0;
  if (c.stage !== toStage) return null;
  const claimed = await run('INSERT INTO hr_stage_notices(case_id, stage) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING case_id', [caseId, toStage]);
  if (!claimed?.length) return 0; // 這個里程碑已經通知過

  const tag = (rows, audience) => (rows || []).map(m => ({ ...m, audience }));
  const worker = tag(await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE worker_id=$1 AND ${NOTIFIABLE_MEMBER}`, [c.worker_id]), 'worker');
  const ph = c.worker_agency_id ? tag(await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE role='agency' AND agency_id=$1 AND ${NOTIFIABLE_MEMBER}`, [c.worker_agency_id]), 'ph') : [];
  const employer = tag(await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE employer_id=$1 AND ${NOTIFIABLE_MEMBER}`, [c.employer_id]), 'info');
  let tw = [];
  if (c.assigned_member_id) tw = tag(await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE id=$1 AND role='agency' AND ${NOTIFIABLE_MEMBER}`, [c.assigned_member_id]), 'tw');
  if (!tw.length && c.employer_agency_id) tw = tag(await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE role='agency' AND agency_id=$1 AND ${NOTIFIABLE_MEMBER}`, [c.employer_agency_id]), 'tw');

  const copy = COPY.stage[toStage];
  return sendEach([...worker, ...ph, ...tw, ...employer], (language, r) => {
    const template = copy[r.audience] || copy.info; // 該階段沒有專屬文案的對象，用一般資訊版
    return template[language]({ who: c.worker_name, employer: c.employer_name });
  }, deps, new Set(), { tag: 'hr-stage-milestone', url: '/hr/process' });
}

// 洪水保護：短時間內排入太多里程碑通知（例如系統啟動時批次重算所有案件階段）就略過，避免一次大量推播。
const recentQueued = [];
const FLOOD_LIMIT = 20;
const FLOOD_WINDOW_MS = 60_000;

/** 由 refreshCaseStage 呼叫（不 await）。只處理「往前進到里程碑」；延後執行並確認資料庫階段已更新（避免交易還沒完成）。 */
export function queueStageMilestoneNotice({ caseId, fromStage, toStage }, opts = {}) {
  if (process.env.NODE_ENV === 'test' && !opts.force) return false;
  if (!MILESTONES.has(toStage)) return false;
  const from = STAGE_ORDER.indexOf(fromStage), to = STAGE_ORDER.indexOf(toStage);
  if (from < 0 || to <= from) return false;
  const now = Date.now();
  while (recentQueued.length && now - recentQueued[0] > FLOOD_WINDOW_MS) recentQueued.shift();
  // 洪水保護（第四輪第 7 項）：超過上限不靜默丟棄，延後到下一個窗口再送。
  const deferred = recentQueued.length >= FLOOD_LIMIT;
  const deferMs = deferred ? Math.max(1000, FLOOD_WINDOW_MS - (now - recentQueued[0]) + 1000) : 0;
  if (deferred) console.error('hr_stage_notice_flood_guard_deferred', caseId, toStage);
  recentQueued.push(now + deferMs);
  const delays = (opts.delays || [3000, 12000]).map(delay => delay + deferMs);
  const attempt = (index) => {
    const timer = setTimeout(async () => {
      try {
        const result = await notifyStageMilestone({ caseId, toStage }, opts.deps || {});
        if (result === null && index + 1 < delays.length) attempt(index + 1);
      } catch (error) {
        console.error('hr_stage_notice_failed', String(error?.message || error).slice(0, 120));
      }
    }, delays[index]);
    timer.unref?.();
  };
  attempt(0);
  return true;
}


// ---------------------------------------------------------------------------
// 延誤／撤銷通知菲律賓仲介（第二輪第 12 項）：結訓日延後、例外高風險、取證撤銷、
// 階段退回 → 菲律賓仲介收完整版、雇主收摘要版。防重複節流：hr_tc_agency_alert_log
// 以 (kind, ref) 記錄上次送出；同一事件 ref 只送一次，高風險類 ref 固定（enrollment）
// 以 cooldownDays 冷卻。送達 0 人不寫紀錄，下次還能再試（與提醒機制一致）。
export const TC_AGENCY_ALERT_KINDS = ['class_delayed', 'high_risk', 'cert_revoked', 'stage_retreat', 'deadline_chain'];
export function agencyAlertShouldSend(lastSentAt, now = new Date(), cooldownDays = 7) {
  if (!lastSentAt) return true;
  const last = Date.parse(lastSentAt);
  if (Number.isNaN(last)) return true;
  return now.getTime() - last >= cooldownDays * 86400000;
}
let agencyAlertTableReady = null;
function ensureAgencyAlertTable(run) {
  agencyAlertTableReady ??= run(`CREATE TABLE IF NOT EXISTS hr_tc_agency_alert_log (
    kind TEXT NOT NULL, ref TEXT NOT NULL,
    last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(kind, ref))`)
    .catch(error => { agencyAlertTableReady = null; throw error; });
  return agencyAlertTableReady;
}
const copyHasCenter = kind => Boolean(COPY.tcAgency[kind]?.center);
// workerIds 可多位（結訓日延後是整班）：逐位查所屬菲律賓仲介與案件雇主，
// 同一位仲介／雇主會員在同一次呼叫只收一則（sendEach seen 去重，先到先得）。
export async function notifyTcAgencyAlert({ kind, ref, workerIds = [], workerId = null, className = '', detail = '', cooldownDays = 7, centerId = null }, deps = {}) {
  if (!TC_AGENCY_ALERT_KINDS.includes(kind) || !ref) return 0;
  const run = deps.run || query;
  const ids = [...new Set([...(workerIds || []), workerId].map(Number).filter(Boolean))];
  if (!ids.length) return 0;
  await ensureAgencyAlertTable(run);
  const logged = (await run('SELECT last_sent_at FROM hr_tc_agency_alert_log WHERE kind=$1 AND ref=$2', [kind, String(ref)]))?.[0];
  if (!agencyAlertShouldSend(logged?.last_sent_at, deps.now || new Date(), cooldownDays)) return 0;
  const workers = await run(`SELECT w.id, w.name, w.agency_id,
      (SELECT c.employer_id FROM hr_cases c WHERE c.worker_id=w.id AND c.status<>'closed' ORDER BY c.id DESC LIMIT 1) AS employer_id,
      (SELECT e.name FROM hr_cases c JOIN hr_employers e ON e.id=c.employer_id
        WHERE c.worker_id=w.id AND c.status<>'closed' ORDER BY c.id DESC LIMIT 1) AS employer_name
    FROM hr_workers w WHERE w.id = ANY($1::bigint[])`, [ids]);
  const seen = new Set();
  let sent = 0;
  for (const worker of workers || []) {
    const ph = worker.agency_id
      ? (await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE role='agency' AND agency_id=$1 AND ${NOTIFIABLE_MEMBER}`, [worker.agency_id]) || [])
        .map(m => ({ ...m, audience: 'ph' })) : [];
    const employer = worker.employer_id
      ? (await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE employer_id=$1 AND ${NOTIFIABLE_MEMBER}`, [worker.employer_id]) || [])
        .map(m => ({ ...m, audience: 'employer' })) : [];
    // 期限全鏈（第 16 項）同時示警訓練中心本人＋子帳號；其他 kind 不帶 centerId 不受影響。
    const center = centerId && copyHasCenter(kind)
      ? (await run(`SELECT id, line_user_id, role, email FROM hr_members
          WHERE role='training_center' AND (id=$1 OR training_center_id=$1) AND ${NOTIFIABLE_MEMBER}`, [centerId]) || [])
        .map(m => ({ ...m, audience: 'center' })) : [];
    // 期限全鏈延誤同時通知工作者本人（第四輪第 4 項）：以前只有中心／菲仲／雇主知道，
    // 工作者是最後知道自己出發時程延誤的人。其他 kind 維持原收件人。
    const workerSelf = kind === 'deadline_chain'
      ? (await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE worker_id=$1 AND ${NOTIFIABLE_MEMBER}`, [worker.id]) || [])
        .map(m => ({ ...m, audience: 'worker' })) : [];
    const copy = COPY.tcAgency[kind];
    sent += await sendEach([...workerSelf, ...ph, ...employer, ...center],
      (language, r) => (copy[r.audience] || copy.ph)[language]({
        who: short(worker.name, 80), className: short(className, 80), detail: short(typeof detail === 'function' ? detail(language) : detail, 300),
      }), deps, seen, { tag: `hr-tc-agency-${kind}`, url: kind === 'deadline_chain' ? '/hr' : '/hr/training' });
  }
  if (sent > 0) {
    await run(`INSERT INTO hr_tc_agency_alert_log(kind, ref, last_sent_at) VALUES($1,$2,NOW())
      ON CONFLICT(kind, ref) DO UPDATE SET last_sent_at=NOW()`, [kind, String(ref)]);
  }
  return sent;
}

/** 階段退回：確認資料庫階段已是 toStage（交易完成）才通知仲介＋雇主摘要。 */
export async function notifyStageRetreat({ caseId, fromStage, toStage }, deps = {}) {
  const run = deps.run || query;
  const c = (await run(`SELECT c.stage, c.worker_id, w.name AS worker_name
    FROM hr_cases c JOIN hr_workers w ON w.id=c.worker_id WHERE c.id=$1`, [caseId]))?.[0];
  if (!c) return 0;
  if (c.stage !== toStage) return null; // 交易尚未完成，稍後再試
  // 里程碑可重發（第四輪第 7 項）：退回時清掉高於目前階段的里程碑紀錄，
  // 之後再前進到同一里程碑會重新通知，而不是被「已通知過」擋下。
  await ensureStageTable(run).catch(() => {});
  const higher = STAGE_ORDER.slice(STAGE_ORDER.indexOf(toStage) + 1).filter(stage => MILESTONES.has(stage));
  if (higher.length) await run('DELETE FROM hr_stage_notices WHERE case_id=$1 AND stage = ANY($2::text[])', [caseId, higher]).catch(() => {});
  return notifyTcAgencyAlert({
    kind: 'stage_retreat', ref: `case:${caseId}:${fromStage}>${toStage}`,
    workerId: c.worker_id, cooldownDays: 7,
  }, deps);
}

export function queueStageRetreatNotice({ caseId, fromStage, toStage }, opts = {}) {
  if (process.env.NODE_ENV === 'test' && !opts.force) return false;
  const from = STAGE_ORDER.indexOf(fromStage), to = STAGE_ORDER.indexOf(toStage);
  if (from < 0 || to < 0 || to >= from) return false;
  const delays = opts.delays || [3000, 12000];
  const attempt = (index) => {
    const timer = setTimeout(async () => {
      try {
        const result = await notifyStageRetreat({ caseId, fromStage, toStage }, opts.deps || {});
        if (result === null && index + 1 < delays.length) attempt(index + 1);
      } catch (error) {
        console.error('hr_stage_retreat_notice_failed', String(error?.message || error).slice(0, 120));
      }
    }, delays[index]);
    timer.unref?.();
  };
  attempt(0);
  return true;
}

// ---------------------------------------------------------------------------
/** 會員帳號被停用／重新啟用。待審核會員（還沒有會員類型）被停用，視同申請未通過。狀態沒有改變時不發。 */
export async function notifyAccountStatusChange({ memberId = null, lineUserId = null, email = null, role = null, requestedRole = null, wasActive, nowActive }, deps = {}) {
  if ((!memberId && !lineIdOk(lineUserId) && !emailChannelFor({ email })) || wasActive === nowActive) return 0;
  let key = null;
  if (nowActive === false) key = role ? 'accountDisabled' : (requestedRole ? 'applicationRejected' : null);
  else if (nowActive === true && role) key = 'accountEnabled';
  if (!key) return 0;
  const recipients = memberId ? [{ id: memberId, line_user_id: lineUserId, email, role }]
    : await findMemberRecipients({ lineUserId, email }, deps.run || query).catch(() => []);
  return sendEach(recipients.length ? recipients.map(r => ({ ...r, role: r.role || role })) : [{ line_user_id: lineUserId, email, role }], language => COPY[key][language], deps);
}

/** 待審核的申請被管理員刪除：通知申請人「未通過」。 */
export async function notifyApplicationRejected({ memberId = null, lineUserId = null, email = null, requestedRole = null }, deps = {}) {
  if ((!memberId && !lineIdOk(lineUserId) && !emailChannelFor({ email })) || !requestedRole) return 0;
  const recipients = memberId ? [{ id: memberId, line_user_id: lineUserId, email, role: null }]
    : await findMemberRecipients({ lineUserId, email }, deps.run || query).catch(() => []);
  return sendEach(recipients.length ? recipients : [{ line_user_id: lineUserId, email, role: null }], language => COPY.applicationRejected[language], deps);
}

// ---------------------------------------------------------------------------
// 會員申請核准：收件匣＋網頁推播，沒收到推播時 email 備援（notifyMemberApproved）。
const MEMBER_TYPE_NAMES = {
  zh: { system_admin: '管理者', worker: '工作者', employer: '雇主', training_center: '訓練中心', philippines: '菲律賓仲介', taiwan: '台灣仲介' },
  en: { system_admin: 'Administrator', worker: 'Worker', employer: 'Employer', training_center: 'Training center', philippines: 'Philippines agency', taiwan: 'Taiwan agency' },
  tl: { system_admin: 'Administrator', worker: 'Manggagawa', employer: 'Employer', training_center: 'Sentro ng pagsasanay', philippines: 'Ahensya sa Pilipinas', taiwan: 'Ahensya sa Taiwan' },
};

export function memberApprovedEmailText(language, { role, agencyType = null, agencyName = '' }) {
  const lang = MEMBER_TYPE_NAMES[language] ? language : 'zh';
  const names = MEMBER_TYPE_NAMES[lang];
  const type = role === 'agency' ? names[agencyType === 'philippines' ? 'philippines' : 'taiwan'] : (names[role] || role);
  const agency = short(agencyName, 80);
  return {
    zh: `🎉 恭喜你，會員申請已核准！\n申請類型：${type}${agency ? `｜所屬仲介：${agency}` : ''}\n現在可以登入 Kolecion 開始使用你的工作區。之後與你有關的重要通知，會透過 Kolecion APP 推播與站內通知提醒你。`,
    en: `🎉 Congratulations! Your membership application has been approved.\nType: ${type}${agency ? ` | agency: ${agency}` : ''}\nYou can now sign in to Kolecion and start using your workspace. Important notifications about your account will be sent through the Kolecion app and its in-app inbox.`,
    tl: `🎉 Binabati kita! Naaprubahan na ang iyong aplikasyon sa membership.\nUri: ${type}${agency ? ` | ahensya: ${agency}` : ''}\nMaaari ka nang mag-sign in sa Kolecion at simulang gamitin ang iyong workspace. Ipapadala sa Kolecion app at sa inbox nito ang mahahalagang abiso tungkol sa iyong account.`,
  }[lang];
}

export async function notifyMemberApprovedByEmail({ email, role, agencyType = null, agencyName = '' }, deps = {}) {
  if (!emailChannelFor({ email }) || !role) return 0;
  return sendEach([{ line_user_id: null, email, role }], language => memberApprovedEmailText(language, { role, agencyType, agencyName }), deps);
}

/** 會員申請核准通知（取代原本 hr-line-bot 的 LINE 推播）。 */
export async function notifyMemberApproved({ memberId = null, lineUserId = null, email = null, role, agencyType = null, agencyName = '' }, deps = {}) {
  if (!role) return 0;
  const recipients = memberId ? [{ id: memberId, line_user_id: lineUserId, email, role }]
    : await findMemberRecipients({ lineUserId, email }, deps.run || query).catch(() => []);
  return sendEach(recipients.length ? recipients.map(r => ({ ...r, role })) : [{ line_user_id: lineUserId, email, role }],
    language => memberApprovedEmailText(language, { role, agencyType, agencyName }), deps);
}

// ---------------------------------------------------------------------------
// 訓練中心批次取證／測驗閉環通知（第 8、11 項）。函式命名加 Tc 前綴，
// 與第 12 項「通知補齊」可能新增的同類函式區隔，避免合併時撞名。
const TC_NOTICE_COPY = {
  batchIssued: {
    zh: ({ cert, className, certNo }) => `🎓 恭喜你，你的${cert ? `「${cert}」` : ''}證照已發證${className ? `（班別：${className}）` : ''}！${certNo ? `\n證書編號：${certNo}` : ''}\n請聯絡訓練中心或你的仲介確認領證方式。`,
    en: ({ cert, className, certNo }) => `🎓 Congratulations! Your ${cert ? `"${cert}" ` : ''}certificate has been issued${className ? ` (class: ${className})` : ''}.${certNo ? `\nCertificate no.: ${certNo}` : ''}\nPlease contact the training center or your agency to confirm how to receive it.`,
    tl: ({ cert, className, certNo }) => `🎓 Binabati kita! Na-issue na ang iyong sertipiko${cert ? ` na "${cert}"` : ''}${className ? ` (klase: ${className})` : ''}.${certNo ? `\nNumero ng sertipiko: ${certNo}` : ''}\nMakipag-ugnayan sa training center o sa iyong ahensya para kumpirmahin kung paano ito kukunin.`,
  },
  quizFailed: {
    zh: ({ who, unit, percent, attempts, reviewCount }) => `📝 學員「${who}」的單元測驗未通過${unit ? `（${unit}）` : ''}：本次 ${percent}%（第 ${attempts} 次作答）。${reviewCount ? `系統已把該單元 ${reviewCount} 張詞彙字卡派回複習。` : ''}請老師／中心留意是否需要輔導。`,
    en: ({ who, unit, percent, attempts, reviewCount }) => `📝 Student "${who}" did not pass a unit quiz${unit ? ` (${unit})` : ''}: ${percent}% this time (attempt ${attempts}).${reviewCount ? ` The system has assigned ${reviewCount} vocabulary flashcards from this unit for review.` : ''} Please check whether tutoring is needed.`,
    tl: ({ who, unit, percent, attempts, reviewCount }) => `📝 Hindi pumasa ang estudyanteng "${who}" sa unit quiz${unit ? ` (${unit})` : ''}: ${percent}% ngayon (pagsubok ${attempts}).${reviewCount ? ` Nagtalaga ang system ng ${reviewCount} vocabulary flashcards mula sa yunit na ito para i-review.` : ''} Pakitingnan kung kailangan ng tutoring.`,
  },
};

/**
 * 證照批次已發證（或個人結果標記通過）時，通知名單內學員本人取證（收件匣＋推播，email 備援）。
 * workerIds 由呼叫端依批次名單決定（舊批次無名單＝全班，標「未過」者不通知）。
 * certificateNos：可選的 Map／物件 workerId → 證書編號。
 */
export async function notifyTcBatchIssuedToStudents({ workerIds = [], certificationName = '', className = '', certificateNos = null }, deps = {}) {
  const run = deps.run || query;
  const ids = [...new Set((workerIds || []).map(Number).filter(id => id > 0))];
  if (!ids.length) return 0;
  const recipients = await run(`SELECT id, line_user_id, role, email, worker_id FROM hr_members
    WHERE worker_id = ANY($1::bigint[]) AND ${NOTIFIABLE_MEMBER}`, [ids]);
  const certNoOf = workerId => (certificateNos instanceof Map ? certificateNos.get(Number(workerId)) : certificateNos?.[workerId]) || '';
  return sendEach((recipients || []).map(m => ({ ...m, role: 'worker' })), (language, r) => TC_NOTICE_COPY.batchIssued[language]({
    cert: short(certificationName, 80), className: short(className, 80), certNo: short(certNoOf(r.worker_id), 80),
  }), deps);
}

/**
 * 單元測驗不及格時通知訓練中心（中心帳號＋所屬成員；老師沒有會員帳號，由中心轉達）。
 * 呼叫端負責節流（同一學員同一單元 24 小時內只通知一次），避免連續重考洗版。
 */
export async function notifyTcQuizFailedToCenter({ centerId, workerName = '', unitName = '', percent = 0, attempts = 1, reviewCount = 0 }, deps = {}) {
  const run = deps.run || query;
  if (!centerId) return 0;
  const recipients = await run(`SELECT id, line_user_id, role, email FROM hr_members
    WHERE role='training_center' AND (id=$1 OR training_center_id=$1) AND ${NOTIFIABLE_MEMBER}`, [centerId]);
  return sendEach(recipients || [], language => TC_NOTICE_COPY.quizFailed[language]({
    who: short(workerName, 80), unit: short(unitName, 80), percent, attempts, reviewCount,
  }), deps);
}

// ---------------------------------------------------------------------------
// 第二輪第 7、9、10 項通知：落後升級（中心／仲介）、學員繳費回報（中心）、
// 報名意願（中心）與核准結果（學員）、結業證書發證（學員）。
const TC_FOLLOWUP_COPY = {
  laggingCenter: {
    zh: ({ who, className, days }) => `📚 學員落後提醒\n工作者「${who}」在「${className}」班已 ${days} 天沒有學習，系統已自動催促學員。請中心留意，必要時真人聯繫。`,
    en: ({ who, className, days }) => `📚 Student behind schedule\nWorker "${who}" in the "${className}" class has not studied for ${days} day(s). The system has automatically reminded the student. Please keep an eye on this and contact them personally if needed.`,
    tl: ({ who, className, days }) => `📚 Nahuhuling estudyante\nAng manggagawang "${who}" sa klaseng "${className}" ay ${days} araw nang hindi nag-aaral. Awtomatikong pinaalalahanan na ng system ang estudyante. Pakibantayan at makipag-ugnayan nang personal kung kailangan.`,
  },
  laggingAgency: {
    zh: ({ who, className, days }) => `⚠️ 學員長期未學習（升級通知）\n工作者「${who}」在訓練班「${className}」已 ${days} 天沒有學習，自動催促未見效果。請仲介協助聯繫學員，了解困難並協助回到課程。`,
    en: ({ who, className, days }) => `⚠️ Student inactive for a long time (escalation)\nWorker "${who}" in the training class "${className}" has not studied for ${days} day(s), and automatic reminders have not worked. Please help contact the student, understand the difficulty, and help them return to the course.`,
    tl: ({ who, className, days }) => `⚠️ Matagal nang hindi nag-aaral ang estudyante (escalation)\nAng manggagawang "${who}" sa training class na "${className}" ay ${days} araw nang hindi nag-aaral, at hindi gumana ang mga awtomatikong paalala. Pakitulungan kaming makipag-ugnayan sa estudyante, alamin ang kahirapan, at tulungan siyang bumalik sa kurso.`,
  },
  paymentReported: {
    zh: ({ who, className, amount }) => `💰 學員回報已繳費\n工作者「${who}」回報已繳「${className}」班學費${amount ? `（${amount}）` : ''}，等待中心確認。請到訓練中心「今天」頁一鍵核准或退回。`,
    en: ({ who, className, amount }) => `💰 Student reported a tuition payment\nWorker "${who}" reports having paid the tuition for the "${className}" class${amount ? ` (${amount})` : ''} and is waiting for the center to confirm. Please approve or reject it on the training center "Today" page.`,
    tl: ({ who, className, amount }) => `💰 Iniulat ng estudyante na nakabayad na\nIniulat ng manggagawang "${who}" na nakabayad na siya ng matrikula para sa klaseng "${className}"${amount ? ` (${amount})` : ''} at naghihintay ng kumpirmasyon ng sentro. Pakiaaprubahan o tanggihan ito sa "Today" page ng training center.`,
  },
  enrollmentRequest: {
    zh: ({ who, className, waitlist }) => `🙋 學員報名意願\n工作者「${who}」表示${waitlist ? '想候補' : '想報名'}「${className}」班。請到訓練中心「今天」頁核准入班或婉拒。`,
    en: ({ who, className, waitlist }) => `🙋 Student enrollment interest\nWorker "${who}" would like to ${waitlist ? 'join the waitlist for' : 'enroll in'} the "${className}" class. Please approve or decline on the training center "Today" page.`,
    tl: ({ who, className, waitlist }) => `🙋 Interes ng estudyante na mag-enroll\nGusto ng manggagawang "${who}" na ${waitlist ? 'sumali sa waitlist ng' : 'mag-enroll sa'} klaseng "${className}". Pakiaaprubahan o tanggihan sa "Today" page ng training center.`,
  },
  requestApproved: {
    zh: ({ className }) => `🎓 報名已確認\n訓練中心已核准你加入「${className}」班。請留意繳費與開課通知，繳費確認後即可開始上課。`,
    en: ({ className }) => `🎓 Enrollment confirmed\nThe training center has approved you for the "${className}" class. Please watch for tuition and class-start notices; you can start studying once your payment is confirmed.`,
    tl: ({ className }) => `🎓 Nakumpirma ang enrollment\nInaprubahan ka ng training center para sa klaseng "${className}". Abangan ang mga abiso tungkol sa bayad at simula ng klase; makakapagsimulang mag-aral kapag nakumpirma ang bayad.`,
  },
  requestRejected: {
    zh: ({ className }) => `ℹ️ 報名意願結果\n很抱歉，「${className}」班目前無法安排你加入。如有問題請聯絡訓練中心或你的仲介。`,
    en: ({ className }) => `ℹ️ Enrollment interest result\nSorry, the "${className}" class cannot take you at this time. If you have questions, please contact the training center or your agency.`,
    tl: ({ className }) => `ℹ️ Resulta ng interes na mag-enroll\nPaumanhin, hindi ka muna matatanggap ng klaseng "${className}" sa ngayon. Kung may tanong, makipag-ugnayan sa training center o sa iyong ahensya.`,
  },
};

/** 落後升級：14 天通知中心；21 天通知中心＋學員所屬仲介（菲律賓仲介 agency_id）。 */
export async function notifyTcLaggingEscalation({ centerId, agencyId = null, workerName = '', className = '', days = 0, escalateAgency = false }, deps = {}) {
  const run = deps.run || query;
  const center = centerId ? await centerMembersOf(run, [centerId]) : [];
  let sent = await sendEach(center, language => TC_FOLLOWUP_COPY.laggingCenter[language]({
    who: short(workerName, 80), className: short(className, 80), days,
  }), deps, new Set(), { tag: 'hr-tc-lagging-center' });
  if (escalateAgency && agencyId) {
    const agency = await run(`SELECT id, line_user_id, role, email FROM hr_members
      WHERE role='agency' AND agency_id=$1 AND ${NOTIFIABLE_MEMBER}`, [agencyId]);
    sent += await sendEach(agency || [], language => TC_FOLLOWUP_COPY.laggingAgency[language]({
      who: short(workerName, 80), className: short(className, 80), days,
    }), deps, new Set(), { tag: 'hr-tc-lagging-agency' });
  }
  return sent;
}

/** 學員「我已繳費」回報：通知所屬訓練中心待確認。 */
export async function notifyTcPaymentReported({ centerId, workerName = '', className = '', amount = '' }, deps = {}) {
  const run = deps.run || query;
  if (!centerId) return 0;
  const recipients = await centerMembersOf(run, [centerId]);
  return sendEach(recipients, language => TC_FOLLOWUP_COPY.paymentReported[language]({
    who: short(workerName, 80), className: short(className, 80), amount: short(amount, 40),
  }), deps, new Set(), { tag: 'hr-tc-payment-reported' });
}

/** 學員報名／候補意願：通知所屬訓練中心核准。 */
export async function notifyTcEnrollmentRequest({ centerId, workerName = '', className = '', waitlist = false }, deps = {}) {
  const run = deps.run || query;
  if (!centerId) return 0;
  const recipients = await centerMembersOf(run, [centerId]);
  return sendEach(recipients, language => TC_FOLLOWUP_COPY.enrollmentRequest[language]({
    who: short(workerName, 80), className: short(className, 80), waitlist,
  }), deps, new Set(), { tag: 'hr-tc-enrollment-request' });
}

/** 意願核准／婉拒結果：通知學員本人。 */
export async function notifyTcEnrollmentRequestDecided({ workerId, className = '', approved = false }, deps = {}) {
  const run = deps.run || query;
  const recipients = await workerMembersOf(run, [workerId]);
  const copy = approved ? TC_FOLLOWUP_COPY.requestApproved : TC_FOLLOWUP_COPY.requestRejected;
  return sendEach(recipients, language => copy[language]({ className: short(className, 80) }),
    deps, new Set(), { tag: 'hr-tc-enrollment-request-decided', url: '/hr/training' });
}


// ---------------------------------------------------------------------------
// 狀態變化 → 收件人對照表（第四輪第 7 項）：全鏈事件集中在這裡宣告誰該知道，
// 各 handler 只呼叫 notifyEvent(event, ctx)，不再各自漏通知。
// audience：worker（工作者本人）／employer（雇主）／tw（台灣仲介）／ph（菲律賓仲介）／admin（系統管理者）。
// 節流：hr_event_notice_log 以 (member,event,ref) 記上次送出，冷卻期內同 ref 不重送；
// ref 由呼叫端給「同一件事」的識別（candidateId／orderId／workerId…），不同事件互不影響。
export const EVENT_RECIPIENTS = {
  interview_scheduled: ['worker', 'ph'],
  interview_rescheduled: ['worker', 'ph'],
  interview_rejected: ['worker', 'ph'],
  hired: ['worker', 'ph', 'employer', 'tw'],
  case_created: ['worker', 'ph', 'employer', 'tw'],
  order_created: ['tw'],
  agency_assigned: ['tw', 'ph'],
  candidate_designated: ['employer', 'tw'],
  candidate_picked: ['worker', 'ph', 'tw'],
  candidate_withdrawn: ['employer', 'tw', 'ph', 'worker'],
  document_uploaded: ['ph', 'admin'],
  deposit_recorded: ['employer'],
  hire_reverted: ['worker', 'ph', 'employer', 'tw'],
  order_cancelled: ['employer', 'tw', 'ph'],
  case_on_hold: ['worker', 'employer', 'tw', 'ph'],
  case_closed: ['worker', 'employer', 'tw', 'ph'],
  requirement_added: ['worker', 'ph'],
  expected_entry: ['worker', 'employer', 'tw', 'ph'],
  actual_entry: ['worker', 'employer', 'tw', 'ph'],
  stalled: ['tw', 'ph'],
};
// 冷卻分鐘數：高頻事件（上傳、停滯）拉長，其餘以 ref 區分、短冷卻防連點重送。
export const EVENT_COOLDOWN_MINUTES = {
  document_uploaded: 360, stalled: 7 * 24 * 60, candidate_designated: 60,
};
const DEFAULT_COOLDOWN_MINUTES = 5;

const EVENT_COPY = {
  interview_scheduled: {
    zh: d => `📅 面試已安排\n${d.who ? `工作者「${d.who}」` : '你'}的面試時間：${d.when || '待確認'}（台灣時間）。請準時出席並準備履歷與證件。`,
    en: d => `📅 Interview scheduled\n${d.who ? `Worker "${d.who}"` : 'Your'} interview is at ${d.when || 'to be confirmed'} (Taiwan time). Please be on time with your resume and IDs.`,
    tl: d => `📅 Naka-schedule na ang interview\nAng interview ${d.who ? `ng manggagawang "${d.who}"` : 'mo'} ay sa ${d.when || 'kukumpirmahin pa'} (oras sa Taiwan). Dumalo sa tamang oras at ihanda ang resume at ID.`,
  },
  interview_rescheduled: {
    zh: d => `📅 面試時間已變更\n${d.who ? `工作者「${d.who}」` : '你'}的面試改到：${d.when || '待確認'}（台灣時間）。`,
    en: d => `📅 Interview rescheduled\n${d.who ? `Worker "${d.who}"` : 'Your'} interview moved to ${d.when || 'to be confirmed'} (Taiwan time).`,
    tl: d => `📅 Inilipat ang interview\nInilipat sa ${d.when || 'kukumpirmahin pa'} (oras sa Taiwan) ang interview ${d.who ? `ng manggagawang "${d.who}"` : 'mo'}.`,
  },
  interview_rejected: {
    zh: d => `ℹ️ 面試結果\n${d.who ? `工作者「${d.who}」` : '你'}這次面試未錄用${d.employer ? `（雇主：${d.employer}）` : ''}。仲介會再協助媒合其他機會。`,
    en: d => `ℹ️ Interview result\n${d.who ? `Worker "${d.who}" was` : 'You were'} not selected this time${d.employer ? ` (employer: ${d.employer})` : ''}. Your agency will help match other opportunities.`,
    tl: d => `ℹ️ Resulta ng interview\nHindi ${d.who ? `napili ang manggagawang "${d.who}"` : 'ka napili'} sa pagkakataong ito${d.employer ? ` (employer: ${d.employer})` : ''}. Tutulong ang ahensya na humanap ng ibang oportunidad.`,
  },
  hired: {
    zh: d => `🎉 已錄用\n工作者「${d.who || ''}」已被雇主「${d.employer || ''}」錄用${d.caseNumber ? `，案件 ${d.caseNumber}` : ''}。接下來辦理文件、訓練與來台程序。`,
    en: d => `🎉 Hired\nWorker "${d.who || ''}" has been hired by employer "${d.employer || ''}"${d.caseNumber ? ` (case ${d.caseNumber})` : ''}. Documents, training and arrival steps come next.`,
    tl: d => `🎉 Na-hire na\nNa-hire na ng employer na "${d.employer || ''}" ang manggagawang "${d.who || ''}"${d.caseNumber ? ` (kaso ${d.caseNumber})` : ''}. Susunod ang mga dokumento, training at proseso ng pagdating.`,
  },
  case_created: {
    zh: d => `🗂️ 案件已建立\n工作者「${d.who || ''}」與雇主「${d.employer || ''}」的案件${d.caseNumber ? ` ${d.caseNumber}` : ''}已建立，請依進度辦理後續程序。`,
    en: d => `🗂️ Case created\nA case${d.caseNumber ? ` (${d.caseNumber})` : ''} for worker "${d.who || ''}" and employer "${d.employer || ''}" has been created.`,
    tl: d => `🗂️ Nagawa na ang kaso\nNagawa na ang kaso${d.caseNumber ? ` (${d.caseNumber})` : ''} para sa manggagawang "${d.who || ''}" at employer na "${d.employer || ''}".`,
  },
  order_created: {
    zh: d => `🆕 新工作需求單\n雇主「${d.employer || ''}」建立了需求單 #${d.orderId || ''}（${d.jobType || ''}，${d.headcount || ''} 人），請開始媒合。`,
    en: d => `🆕 New job order\nEmployer "${d.employer || ''}" created job order #${d.orderId || ''} (${d.jobType || ''}, ${d.headcount || ''} worker(s)). Please start matching.`,
    tl: d => `🆕 Bagong job order\nGumawa ang employer na "${d.employer || ''}" ng job order #${d.orderId || ''} (${d.jobType || ''}, ${d.headcount || ''} manggagawa). Simulan na ang pag-match.`,
  },
  agency_assigned: {
    zh: d => `📌 需求單已指派\n需求單 #${d.orderId || ''}（雇主：${d.employer || ''}）已指派給${d.agencyName || '貴機構'}，請開始媒合。`,
    en: d => `📌 Job order assigned\nJob order #${d.orderId || ''} (employer: ${d.employer || ''}) has been assigned to ${d.agencyName || 'your agency'}. Please start matching.`,
    tl: d => `📌 Na-assign na ang job order\nNa-assign na sa ${d.agencyName || 'inyong ahensya'} ang job order #${d.orderId || ''} (employer: ${d.employer || ''}). Simulan na ang pag-match.`,
  },
  candidate_designated: {
    zh: d => `👤 已指定人選\n菲律賓仲介為需求單 #${d.orderId || ''} 指定了工作者「${d.who || ''}」，請查看並安排面試。`,
    en: d => `👤 Candidate designated\nThe Philippines agency designated worker "${d.who || ''}" for job order #${d.orderId || ''}. Please review and schedule an interview.`,
    tl: d => `👤 May itinalagang kandidato\nItinalaga ng ahensya sa Pilipinas ang manggagawang "${d.who || ''}" para sa job order #${d.orderId || ''}. Pakisuri at mag-schedule ng interview.`,
  },
  candidate_picked: {
    zh: d => `👤 已被挑選\n雇主「${d.employer || ''}」從需求單 #${d.orderId || ''} 挑選了工作者「${d.who || ''}」，請聯繫安排面試。`,
    en: d => `👤 Candidate picked\nEmployer "${d.employer || ''}" picked worker "${d.who || ''}" from job order #${d.orderId || ''}. Please arrange an interview.`,
    tl: d => `👤 Napili ang kandidato\nPinili ng employer na "${d.employer || ''}" ang manggagawang "${d.who || ''}" mula sa job order #${d.orderId || ''}. Ayusin ang interview.`,
  },
  candidate_withdrawn: {
    zh: d => `ℹ️ 人選已撤回\n需求單 #${d.orderId || ''} 的工作者「${d.who || ''}」已撤回，不再進行面試。`,
    en: d => `ℹ️ Candidate withdrawn\nWorker "${d.who || ''}" for job order #${d.orderId || ''} has been withdrawn.`,
    tl: d => `ℹ️ Binawi ang kandidato\nBinawi na ang manggagawang "${d.who || ''}" para sa job order #${d.orderId || ''}.`,
  },
  document_uploaded: {
    zh: d => `📄 有新文件待審核\n工作者「${d.who || ''}」上傳了文件${d.documentName ? `「${d.documentName}」` : ''}，請審核。`,
    en: d => `📄 New document to review\nWorker "${d.who || ''}" uploaded a document${d.documentName ? ` ("${d.documentName}")` : ''}. Please review it.`,
    tl: d => `📄 May bagong dokumentong susuriin\nNag-upload ang manggagawang "${d.who || ''}" ng dokumento${d.documentName ? ` ("${d.documentName}")` : ''}. Pakisuri ito.`,
  },
  deposit_recorded: {
    zh: d => `💰 訂金已登記\n工作者「${d.who || ''}」的雇主訂金${d.amount ? `（${d.amount}）` : ''}已登記收到。`,
    en: d => `💰 Deposit recorded\nThe employer deposit for worker "${d.who || ''}"${d.amount ? ` (${d.amount})` : ''} has been recorded as received.`,
    tl: d => `💰 Naitala na ang deposito\nNaitala nang natanggap ang deposito ng employer para sa manggagawang "${d.who || ''}"${d.amount ? ` (${d.amount})` : ''}.`,
  },
  hire_reverted: {
    zh: d => `↩️ 錄用已撤銷\n工作者「${d.who || ''}」與雇主「${d.employer || ''}」的錄用已撤銷，回到媒合階段。`,
    en: d => `↩️ Hire reverted\nThe hire of worker "${d.who || ''}" by employer "${d.employer || ''}" has been reverted to matching.`,
    tl: d => `↩️ Binawi ang pag-hire\nBinawi na ang pag-hire ng employer na "${d.employer || ''}" sa manggagawang "${d.who || ''}" at bumalik ito sa matching.`,
  },
  order_cancelled: {
    zh: d => `🚫 需求單已取消\n需求單 #${d.orderId || ''}（雇主：${d.employer || ''}）已取消${d.caseClosed ? '，相關案件已連動結案' : ''}。`,
    en: d => `🚫 Job order cancelled\nJob order #${d.orderId || ''} (employer: ${d.employer || ''}) has been cancelled${d.caseClosed ? ' and linked cases were closed' : ''}.`,
    tl: d => `🚫 Nakansela ang job order\nNakansela na ang job order #${d.orderId || ''} (employer: ${d.employer || ''})${d.caseClosed ? ' at isinara ang mga kaugnay na kaso' : ''}.`,
  },
  case_on_hold: {
    zh: d => `⏸️ 案件已暫停\n工作者「${d.who || ''}」（雇主：${d.employer || ''}）的案件已暫停，恢復時會再通知。`,
    en: d => `⏸️ Case on hold\nThe case for worker "${d.who || ''}" (employer: ${d.employer || ''}) is on hold. You will be notified when it resumes.`,
    tl: d => `⏸️ Naka-hold ang kaso\nNaka-hold ang kaso ng manggagawang "${d.who || ''}" (employer: ${d.employer || ''}). Aabisuhan ka kapag nagpatuloy ito.`,
  },
  case_closed: {
    zh: d => `✅ 案件已結案\n工作者「${d.who || ''}」（雇主：${d.employer || ''}）的案件已結案。`,
    en: d => `✅ Case closed\nThe case for worker "${d.who || ''}" (employer: ${d.employer || ''}) has been closed.`,
    tl: d => `✅ Isinara na ang kaso\nIsinara na ang kaso ng manggagawang "${d.who || ''}" (employer: ${d.employer || ''}).`,
  },
  requirement_added: {
    zh: d => `📄 新增文件要求\n${d.who ? `工作者「${d.who}」` : '你'}需要補交文件${d.documentName ? `「${d.documentName}」` : ''}，請上傳。`,
    en: d => `📄 New document required\n${d.who ? `Worker "${d.who}" needs` : 'You need'} to submit ${d.documentName ? `"${d.documentName}"` : 'an additional document'}. Please upload it.`,
    tl: d => `📄 May bagong dokumentong kailangan\nKailangang magsumite ${d.who ? `ang manggagawang "${d.who}"` : 'ka'} ng ${d.documentName ? `"${d.documentName}"` : 'karagdagang dokumento'}. Paki-upload ito.`,
  },
  expected_entry: {
    zh: d => `🛬 預計入境已登錄\n工作者「${d.who || ''}」預計 ${d.when || ''} 入境台灣，請提前安排接機與入境後事項。`,
    en: d => `🛬 Expected arrival recorded\nWorker "${d.who || ''}" is expected to arrive in Taiwan on ${d.when || ''}. Please arrange pickup and post-arrival steps.`,
    tl: d => `🛬 Naitala ang inaasahang pagdating\nInaasahang darating sa Taiwan ang manggagawang "${d.who || ''}" sa ${d.when || ''}. Ayusin na ang pagsundo at mga hakbang pagdating.`,
  },
  actual_entry: {
    zh: d => `🎉 工作者已入境\n工作者「${d.who || ''}」已於 ${d.when || ''} 入境台灣。請辦理入國通報、健檢、聘僱許可與居留證。`,
    en: d => `🎉 Worker has arrived\nWorker "${d.who || ''}" arrived in Taiwan on ${d.when || ''}. Please handle entry notification, medical exam, work permit and ARC.`,
    tl: d => `🎉 Dumating na ang manggagawa\nDumating sa Taiwan ang manggagawang "${d.who || ''}" noong ${d.when || ''}. Asikasuhin ang entry notification, medical exam, work permit at ARC.`,
  },
  stalled: {
    zh: d => `⏰ 進度停滯提醒\n${d.title || '案件'}已 ${d.days || ''} 天沒有進度，請跟進下一步。`,
    en: d => `⏰ Progress stalled\n${d.title || 'A case'} has had no progress for ${d.days || ''} day(s). Please follow up.`,
    tl: d => `⏰ Naantala ang progreso\n${d.days || ''} araw nang walang progreso ang ${d.title || 'isang kaso'}. Paki-follow up ito.`,
  },
};

export function eventNoticeText(event, language, detail = {}) {
  const copy = EVENT_COPY[event];
  if (!copy) return '';
  const lang = LANGS.includes(language) ? language : 'zh';
  const clean = Object.fromEntries(Object.entries(detail || {}).map(([key, value]) => [
    key, typeof value === 'string' ? short(value, 120) : value,
  ]));
  return copy[lang](clean);
}

let eventLogReady = null;
function ensureEventLog(run) {
  eventLogReady ??= run(`CREATE TABLE IF NOT EXISTS hr_event_notice_log (
    member_id BIGINT NOT NULL, event TEXT NOT NULL, ref TEXT NOT NULL,
    last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (member_id, event, ref))`)
    .catch(error => { eventLogReady = null; throw error; });
  return eventLogReady;
}

async function eventRecipients(run, audiences, ctx) {
  const out = [];
  const add = (rows, audience) => { for (const row of rows || []) out.push({ ...row, audience }); };
  for (const audience of audiences) {
    if (audience === 'worker' && ctx.workerId) {
      add(await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE worker_id=$1 AND ${NOTIFIABLE_MEMBER}`, [ctx.workerId]), audience);
    } else if (audience === 'employer' && ctx.employerId) {
      add(await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE employer_id=$1 AND ${NOTIFIABLE_MEMBER}`, [ctx.employerId]), audience);
    } else if (audience === 'tw' && (ctx.twAgencyId || ctx.brokerMemberId)) {
      // 有指定業務時只通知該業務（建單／指派），避免整間仲介都被推播；沒有才通知全機構。
      if (ctx.brokerMemberId && ctx.brokerOnly) {
        add(await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE id=$1 AND role='agency' AND ${NOTIFIABLE_MEMBER}`, [ctx.brokerMemberId]), audience);
      } else if (ctx.twAgencyId) {
        add(await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE role='agency' AND agency_id=$1 AND ${NOTIFIABLE_MEMBER}`, [ctx.twAgencyId]), audience);
      }
    } else if (audience === 'ph' && ctx.phAgencyId) {
      add(await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE role='agency' AND agency_id=$1 AND ${NOTIFIABLE_MEMBER}`, [ctx.phAgencyId]), audience);
    } else if (audience === 'admin') {
      add(await run(`SELECT id, line_user_id, role, email FROM hr_members WHERE (role='system_admin' OR admin_scope='system') AND ${NOTIFIABLE_MEMBER}`), audience);
    }
  }
  return out.filter(row => !ctx.excludeMemberId || Number(row.id) !== Number(ctx.excludeMemberId));
}

/**
 * 發一則全鏈事件通知（收件匣＋推播＋email 備援）。盡力而為，失敗不丟出。
 * ctx：{ workerId, employerId, twAgencyId, phAgencyId, brokerMemberId, brokerOnly,
 *        excludeMemberId, ref, detail, url }
 * @returns {Promise<number>} 實際送達人數（冷卻期內被節流的不算）
 */
export async function notifyEvent(event, ctx = {}, deps = {}) {
  const audiences = EVENT_RECIPIENTS[event];
  if (!audiences) return 0;
  const run = deps.run || query;
  try {
    const recipients = await eventRecipients(run, audiences, ctx);
    if (!recipients.length) return 0;
    const ref = String(ctx.ref || event).slice(0, 160);
    const cooldownMs = (EVENT_COOLDOWN_MINUTES[event] ?? DEFAULT_COOLDOWN_MINUTES) * 60 * 1000;
    const now = deps.now ? new Date(deps.now).getTime() : Date.now();
    await ensureEventLog(run);
    const ids = [...new Set(recipients.map(row => Number(row.id)).filter(Boolean))];
    const logged = ids.length
      ? await run('SELECT member_id, last_sent_at FROM hr_event_notice_log WHERE event=$1 AND ref=$2 AND member_id = ANY($3::bigint[])', [event, ref, ids])
      : [];
    const cooled = new Set((logged || [])
      .filter(row => now - Date.parse(row.last_sent_at) < cooldownMs)
      .map(row => Number(row.member_id)));
    const targets = recipients.filter(row => !cooled.has(Number(row.id)));
    if (!targets.length) return 0;
    const sent = await sendEach(targets,
      language => eventNoticeText(event, language, ctx.detail || {}),
      deps, new Set(), { tag: `hr-event-${event}`, url: ctx.url || '/hr' });
    if (sent > 0) {
      for (const id of [...new Set(targets.map(row => Number(row.id)).filter(Boolean))]) {
        await run(`INSERT INTO hr_event_notice_log(member_id, event, ref, last_sent_at) VALUES($1,$2,$3,NOW())
          ON CONFLICT(member_id, event, ref) DO UPDATE SET last_sent_at=NOW()`, [id, event, ref]).catch(() => {});
      }
    }
    return sent;
  } catch (error) {
    console.error('hr_event_notice_failed', event, String(error?.message || error).slice(0, 120));
    return 0;
  }
}

// 呼叫端不 await 時用：背景發送、錯誤只記 log，不影響原本操作。
export function queueEventNotice(event, ctx = {}) {
  notifyEvent(event, ctx).catch(error => console.error('hr_event_notice_failed', event, String(error?.message || error).slice(0, 120)));
}
