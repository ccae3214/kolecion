import { query } from '@/lib/db';
import { documentDisplayName } from '@/lib/hr-line-document-names';
import { defaultLanguageForRole, emailChannelFor, mailConfigured, sendTextMail } from '@/lib/hr-mail';
import { interviewTimeText } from '@/lib/hr-interview-time';
import { buildInterviewPayload, interviewPushNotice } from '@/lib/hr-inbox';

// 會員相關的 LINE 通知（沒綁 LINE、有 email 的會員改寄 email，例如 Google 登入的會員）。原則：不通知「單一動作」（單份文件、來台程序的單一步驟），
// 只在「一個完整進度完成」時通知：
//   ・一輪文件審核完成（沒有待審文件了）→ 一則結果摘要，退件原因一次列出
//   ・初步文件審核通過、所有必要文件完成
//   ・案件進入下一個階段：訓練完成、OEC 與簽證完成（來台前程序）、全部申辦完成
// 另外：帳號停用／啟用、申請未通過。
// 所有函式都是「盡力而為」：呼叫端用 .catch 記錄錯誤即可，推播失敗不得影響原本的操作。
// 語言依收件人在 LINE bot 的語言設定（zh / en / tl）；沒設定時工作者用英文、其他用中文。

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

async function languageOf(run, lineUserId, role) {
  try {
    const rows = await run('SELECT preferred_language FROM hr_line_member_settings WHERE line_user_id=$1', [lineUserId]);
    if (rows?.[0]?.preferred_language && LANGS.includes(rows[0].preferred_language)) return rows[0].preferred_language;
  } catch { /* 還沒有語言設定表就用預設語言 */ }
  return role === 'worker' ? 'en' : 'zh';
}

async function pushDefault(to, messages) {
  const { pushLineMessage } = await import('@/lib/hr-line-bot');
  return pushLineMessage(to, messages);
}

async function mailDefault(to, text, language) {
  return sendTextMail(to, text, { lang: language });
}

// 聊天室通道：把同一則通知寫進會員的「系統通知」聊天室（見 hr-chat-notices.js）。
// 測試傳入 deps.run 但沒傳 deps.chat 時不寫聊天室（避免測試的假資料庫被聊天室 SQL 干擾）；
// deps.chat = null 可明確關閉。
async function chatDefault(memberId, text) {
  const { postNotice } = await import('@/lib/hr-chat-notices-db');
  return postNotice(memberId, text);
}
const chatChannel = deps => (deps.chat !== undefined ? deps.chat : (deps.run ? null : chatDefault));

// 找出收件人的會員編號（收件人資料沒帶 id 時，用 LINE 帳號或 email 查）。
async function memberIdOf(run, r) {
  if (Number.isInteger(Number(r?.id)) && Number(r.id) > 0) return Number(r.id);
  const line = lineIdOk(r?.line_user_id) ? r.line_user_id : '';
  const mail = String(r?.email || '').trim().toLowerCase();
  if (!line && !mail) return null;
  const rows = await run(`SELECT id FROM hr_members WHERE active=TRUE AND (($1<>'' AND line_user_id=$1) OR ($2<>'' AND lower(email)=$2)) ORDER BY id LIMIT 1`, [line, mail]);
  return rows?.[0]?.id ? Number(rows[0].id) : null;
}

// 對每位收件人（依各自語言）發送一則文字訊息；單一收件人失敗不影響其他人，也不丟出錯誤。
// 有綁 LINE → LINE；沒綁 LINE、有 email → email（寄信服務沒設定時略過）；另外一律寫進他的系統通知聊天室。
// seen 讓同一次通知裡，同一個 LINE 帳號／信箱／聊天室最多只收到一則（先送出的優先）。
async function sendEach(recipients, build, deps, seen = new Set()) {
  const run = deps.run || query;
  const push = deps.push || pushDefault;
  const mail = deps.mail || (mailConfigured() ? mailDefault : null);
  const chat = chatChannel(deps);
  let sent = 0;
  for (const r of recipients) {
    const lineId = lineIdOk(r?.line_user_id) ? r.line_user_id : null;
    const email = lineId ? null : emailChannelFor(r);
    const target = lineId || (email && mail ? `email:${email}` : null);
    const external = !!target && !seen.has(target);
    if (external) seen.add(target);
    let chatMemberId = null;
    if (chat) {
      try { chatMemberId = await memberIdOf(run, r); } catch (error) { console.error('hr_member_notice_chat_failed', error?.message || 'Error'); }
      if (chatMemberId && seen.has(`chat:${chatMemberId}`)) chatMemberId = null;
      if (chatMemberId) seen.add(`chat:${chatMemberId}`);
    }
    if (!external && !chatMemberId) continue;
    try {
      const language = lineId ? await languageOf(run, lineId, r.role) : defaultLanguageForRole(r.role);
      const text = build(language, r);
      if (!text) continue;
      if (chatMemberId) {
        try { await chat(chatMemberId, String(text).slice(0, 2900)); } catch (error) { console.error('hr_member_notice_chat_failed', error?.message || 'Error'); }
      }
      if (external) {
        if (lineId) await push(lineId, [{ type: 'text', text: String(text).slice(0, 4900) }]);
        else await mail(email, String(text).slice(0, 4900), language);
        sent += 1;
      }
    } catch (error) {
      console.error(lineId ? 'hr_member_notice_push_failed' : 'hr_member_notice_email_failed', error?.message || 'Error');
    }
  }
  return sent;
}

const isSameActor = (actor, member) => !!actor && !!member &&
  (String(member.email || '').trim().toLowerCase() === String(actor).trim().toLowerCase() || member.line_user_id === actor);
// 收得到通知的會員：有綁 LINE，或有 email（沒綁 LINE 的會員改寄 email）。
const NOTIFIABLE_MEMBER = `active=TRUE AND (COALESCE(line_user_id,'')<>'' OR COALESCE(email,'')<>'')`;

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
  const workerMembers = await run(`SELECT line_user_id, role, email FROM hr_members WHERE worker_id=$1 AND ${NOTIFIABLE_MEMBER}`, [workerId]);
  const submittedBy = submissionId ? (await run('SELECT submitted_by FROM hr_document_submissions WHERE id=$1', [submissionId]))?.[0]?.submitted_by : null;
  const submitters = submittedBy ? await run(`SELECT line_user_id, role, email FROM hr_members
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
    ? await run(`SELECT line_user_id, role, email FROM hr_members WHERE role='agency' AND agency_id=$1 AND ${NOTIFIABLE_MEMBER}`, [worker.agency_id]) : [];
  const centers = gateOpened ? await run(`SELECT line_user_id, role, email FROM hr_members WHERE role='training_center' AND ${NOTIFIABLE_MEMBER}`) : [];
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
  const sentFirst = await sendEach(firstParty, reviewSummary(worker, round, flags), deps, seen);
  const staff = await reviewStaff(run, worker, flags, actor);
  return sentFirst + await sendEach(staff, staffMilestone(worker, flags), deps, seen);
}

/**
 * 系統管理者直接對工作者發送面試通知。
 *   1. 站內通知（收件匣）：一定寫入，不依賴 LINE，LINE 額度用完也看得到。
 *   2. 網頁推播：這位工作者有開啟推播的裝置會跳出通知（語言依該裝置登記的語言）。
 *   3. LINE／Email：只有「沒有任何裝置收到網頁推播」時才當備援，節省 LINE 每月額度；失敗只記 log。
 * 工作者的會員帳號停用或沒有帳號時不通知。
 * @returns {Promise<number>} 已寫入站內通知的帳號數（0 代表這位工作者沒有可通知的帳號）
 */
export async function notifyWorkerInterview({ workerId, interviewAt, method = 'line', location = '', note = '' }, deps = {}) {
  const run = deps.run || query;
  const when = interviewTimeText(interviewAt);
  if (!when) return 0;
  const payload = buildInterviewPayload({ interviewAt, method, location, note });
  const members = (await run('SELECT id, line_user_id, role, email FROM hr_members WHERE worker_id=$1 AND active=TRUE', [workerId])) || [];
  const store = deps.inbox || (await defaultInbox());
  const web = deps.webPush || (await defaultWebPush());
  const chat = chatChannel(deps);
  const build = language => {
    const lines = [COPY.interviewHeader[language], COPY.interviewIntro[language], `${COPY.interviewTime[language]}：${when}（${COPY.interviewTz[language]}）`];
    lines.push(`${COPY.interviewMethod[language]}：${(method === 'chat' ? COPY.interviewMethodChat : COPY.interviewMethodLine)[language]}`);
    if (String(location || '').trim()) lines.push(`${COPY.interviewPlace[language]}：${short(location, 200)}`);
    if (String(note || '').trim()) lines.push(`${COPY.interviewNote[language]}：${short(note, 500)}`);
    lines.push('', COPY.interviewFooter[language]);
    return lines.join('\n');
  };
  let stored = 0;
  const fallback = [];
  for (const member of members) {
    try { await store.create(member.id, 'interview', payload); stored += 1; } catch (error) { console.error('hr_inbox_write_failed', error?.message || 'Error'); continue; }
    if (chat) {
      try {
        const language = lineIdOk(member.line_user_id) ? await languageOf(run, member.line_user_id, 'worker') : defaultLanguageForRole('worker');
        await chat(member.id, build(language));
      } catch (error) { console.error('hr_member_notice_chat_failed', error?.message || 'Error'); }
    }
    let delivered = 0;
    try {
      const subs = (await web.subscriptionsFor([`member:${member.id}`])).get(`member:${member.id}`) || [];
      for (const sub of subs) {
        const notice = interviewPushNotice(payload, sub.lang || 'zh');
        if (!notice) continue;
        try { await web.sendPush(sub, JSON.stringify(notice), { TTL: 86400 }); delivered += 1; } catch (error) {
          if (error?.statusCode === 404 || error?.statusCode === 410) await web.removeSubscription(sub.endpoint).catch(() => {});
          else console.error('hr_member_notice_webpush_failed', error?.statusCode || error?.message || 'Error');
        }
      }
    } catch (error) { console.error('hr_member_notice_webpush_failed', error?.message || 'Error'); }
    if (!delivered) fallback.push({ ...member, role: 'worker' });
  }
  // 聊天室已在上面逐位寫入，補寄 LINE／email 時不要再寫一次
  if (fallback.length) await sendEach(fallback.filter(m => lineIdOk(m.line_user_id) || emailChannelFor(m)), build, { ...deps, chat: null });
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
 * 訓練中心把工作者報名到班別後，通知工作者本人（LINE，沒綁 LINE 的改寄 email；語言依收件人設定）。盡力而為：查不到班別或工作者沒有可接收通知的帳號時回傳 0。
 * @returns {Promise<number>} 實際發出的通知數
 */
export async function notifyWorkerEnrolled({ classId, workerId }, deps = {}) {
  const run = deps.run || query;
  const cls = (await run(`SELECT c.name, c.exam_location, cert.name AS certification_name, m.display_name AS center_name,
      to_char(c.training_start_date,'YYYY/MM/DD') AS start_on, to_char(c.training_end_date,'YYYY/MM/DD') AS end_on, to_char(c.exam_date,'YYYY/MM/DD') AS exam_on
    FROM hr_tc_classes c LEFT JOIN hr_tc_certifications cert ON cert.id=c.certification_id LEFT JOIN hr_members m ON m.id=c.center_id WHERE c.id=$1`, [classId]))?.[0];
  if (!cls) return 0;
  const recipients = await run(`SELECT line_user_id, role, email FROM hr_members WHERE worker_id=$1 AND ${NOTIFIABLE_MEMBER}`, [workerId]);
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
  return sendEach((recipients || []).map(m => ({ ...m, role: 'worker' })), build, deps);
}

// ---------------------------------------------------------------------------
// 案件進入下一個「完整進度」：訓練完成 → OEC 與簽證 → 抵台 → 全部完成。
// 階段由 hr-case-stage.js 的 refreshCaseStage 計算；這裡只在「往前進到里程碑」時通知，每個案件每個里程碑只通知一次。
const STAGE_ORDER = ['intake', 'documents', 'medical_training', 'application', 'arrangement', 'completed'];
const MILESTONES = new Set(['application', 'arrangement', 'completed']);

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
  const worker = tag(await run(`SELECT line_user_id, role, email FROM hr_members WHERE worker_id=$1 AND ${NOTIFIABLE_MEMBER}`, [c.worker_id]), 'worker');
  const ph = c.worker_agency_id ? tag(await run(`SELECT line_user_id, role, email FROM hr_members WHERE role='agency' AND agency_id=$1 AND ${NOTIFIABLE_MEMBER}`, [c.worker_agency_id]), 'ph') : [];
  const employer = tag(await run(`SELECT line_user_id, role, email FROM hr_members WHERE employer_id=$1 AND ${NOTIFIABLE_MEMBER}`, [c.employer_id]), 'info');
  let tw = [];
  if (c.assigned_member_id) tw = tag(await run(`SELECT line_user_id, role, email FROM hr_members WHERE id=$1 AND role='agency' AND ${NOTIFIABLE_MEMBER}`, [c.assigned_member_id]), 'tw');
  if (!tw.length && c.employer_agency_id) tw = tag(await run(`SELECT line_user_id, role, email FROM hr_members WHERE role='agency' AND agency_id=$1 AND ${NOTIFIABLE_MEMBER}`, [c.employer_agency_id]), 'tw');

  const copy = COPY.stage[toStage];
  return sendEach([...worker, ...ph, ...tw, ...employer], (language, r) => {
    const template = copy[r.audience] || copy.info; // 該階段沒有專屬文案的對象，用一般資訊版
    return template[language]({ who: c.worker_name, employer: c.employer_name });
  }, deps);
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
  if (recentQueued.length >= FLOOD_LIMIT) { console.error('hr_stage_notice_flood_guard_skipped', caseId, toStage); return false; }
  recentQueued.push(now);
  const delays = opts.delays || [3000, 12000];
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
/** 會員帳號被停用／重新啟用。待審核會員（還沒有會員類型）被停用，視同申請未通過。狀態沒有改變時不發。 */
export async function notifyAccountStatusChange({ lineUserId, email = null, role = null, requestedRole = null, wasActive, nowActive }, deps = {}) {
  if ((!lineIdOk(lineUserId) && !emailChannelFor({ email })) || wasActive === nowActive) return 0;
  let key = null;
  if (nowActive === false) key = role ? 'accountDisabled' : (requestedRole ? 'applicationRejected' : null);
  else if (nowActive === true && role) key = 'accountEnabled';
  if (!key) return 0;
  return sendEach([{ line_user_id: lineUserId, email, role }], language => COPY[key][language], deps);
}

/** 待審核的申請被管理員刪除：通知申請人「未通過」。 */
export async function notifyApplicationRejected({ lineUserId, email = null, requestedRole = null }, deps = {}) {
  if ((!lineIdOk(lineUserId) && !emailChannelFor({ email })) || !requestedRole) return 0;
  return sendEach([{ line_user_id: lineUserId, email, role: null }], language => COPY.applicationRejected[language], deps);
}

// ---------------------------------------------------------------------------
// 會員申請核准：有綁 LINE 的會員由 hr-line-bot 的 notifyMemberApproved 發 LINE；
// 沒綁 LINE、有 email 的會員（例如 Google 登入）用這裡寄 email。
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
    zh: `🎉 恭喜你，會員申請已核准！\n申請類型：${type}${agency ? `｜所屬仲介：${agency}` : ''}\n現在可以登入 Kolecion 開始使用你的工作區。之後與你有關的重要通知，會寄到這個信箱。`,
    en: `🎉 Congratulations! Your membership application has been approved.\nType: ${type}${agency ? ` | agency: ${agency}` : ''}\nYou can now sign in to Kolecion and start using your workspace. Important notifications about your account will be sent to this email address.`,
    tl: `🎉 Binabati kita! Naaprubahan na ang iyong aplikasyon sa membership.\nUri: ${type}${agency ? ` | ahensya: ${agency}` : ''}\nMaaari ka nang mag-sign in sa Kolecion at simulang gamitin ang iyong workspace. Ipapadala sa email na ito ang mahahalagang abiso tungkol sa iyong account.`,
  }[lang];
}

export async function notifyMemberApprovedByEmail({ email, role, agencyType = null, agencyName = '' }, deps = {}) {
  if (!emailChannelFor({ email }) || !role) return 0;
  return sendEach([{ line_user_id: null, email, role }], language => memberApprovedEmailText(language, { role, agencyType, agencyName }), deps);
}
