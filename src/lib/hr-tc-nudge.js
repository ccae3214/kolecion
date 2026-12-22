// 訓練中心催促學員：落後提醒（kind='lagging'）、學費催繳（kind='tuition'）與催簽同意書（kind='consent'）。
// 推播走既有站內收件匣＋網頁推播（hr-web-notify，沒收到推播時 email 備援），文案三語。
// 催促紀錄存在 hr_tc_nudges（見 hr-training-center schema），畫面顯示已催次數與上次催促時間。
import { query } from '@/lib/db';
import { notifyMembersWeb } from '@/lib/hr-web-notify';
import { tuitionDueText, paymentInstructionsText } from '@/lib/hr-tc-payment';

export const NUDGE_KINDS = ['lagging', 'tuition', 'consent', 'documents'];
// 催促深連結：直接落到學員訓練頁（今日任務＋繼續學習），不再只到 /hr 首頁。
export const NUDGE_URL = '/hr/training';

// 一則催促通知的三語文字（第一行是標題，收件匣與推播共用）。
// row: { class_name, course_name, center_name, fee, currency, training_start_date, payment_instructions }
// 催繳文案帶入中心填的繳費方式（payment_instructions）；中心沒填就維持「請聯絡訓練中心」，不編造帳號。
export function nudgeNoticeText(kind, row, language, today) {
  const cls = row?.class_name || '';
  const course = row?.course_name || '';
  const center = row?.center_name || '';
  const where = [center, cls, course].filter(Boolean).join(' · ');
  if (kind === 'tuition') {
    const { amountText, deadlineText } = tuitionDueText(
      { fee: row?.fee, currency: row?.currency, startDate: row?.training_start_date, today }, language);
    const howToPay = paymentInstructionsText(row?.payment_instructions, language);
    const lines = {
      zh: ['💰 學費繳費提醒', `你報名的訓練課程尚未收到學費${where ? `（${where}）` : ''}。`,
        amountText ? `應繳金額：${amountText}。` : '', deadlineText, howToPay,
        howToPay
          ? '繳費後請到訓練課程頁按「我已繳費」回報，訓練中心確認後才能開始上課。如有疑問，請聯絡訓練中心或 Kolecion。'
          : '繳費後請到訓練課程頁按「我已繳費」回報，訓練中心確認後才能開始上課。如有疑問，請聯絡訓練中心或 Kolecion。'],
      en: ['💰 Tuition payment reminder', `We have not received the tuition for your training course${where ? ` (${where})` : ''} yet.`,
        amountText ? `Amount due: ${amountText}.` : '', deadlineText, howToPay,
        howToPay
          ? 'After paying, tap "I have paid" on your training page to report it; you can start studying once the training center confirms. If you have questions, please contact the training center or Kolecion.'
          : 'After paying, tap "I have paid" on your training page to report it; you can start studying once the training center confirms. If you have questions, please contact the training center or Kolecion.'],
      tl: ['💰 Paalala sa bayad sa matrikula', `Hindi pa namin natatanggap ang bayad para sa iyong training course${where ? ` (${where})` : ''}.`,
        amountText ? `Halagang babayaran: ${amountText}.` : '', deadlineText, howToPay,
        howToPay
          ? 'Pagkatapos magbayad, pindutin ang "Nakabayad na ako" sa training page para i-report ito; makakapagsimulang mag-aral kapag nakumpirma na ng training center. Kung may tanong, makipag-ugnayan sa training center o sa Kolecion.'
          : 'Pagkatapos magbayad, pindutin ang "Nakabayad na ako" sa training page para i-report ito; makakapagsimulang mag-aral kapag nakumpirma na ng training center. Kung may tanong, makipag-ugnayan sa training center o sa Kolecion.'],
    }[language] || [];
    return lines.filter(Boolean).join('\n');
  }
  if (kind === 'consent' || kind === 'documents') {
    const missing = Array.isArray(row?.missing_documents) ? row.missing_documents.filter(Boolean) : [];
    const lines = {
      consent: {
        zh: ['✍️ 同意書簽署提醒', `你還沒有簽署學員報名及同意書${where ? `（${where}）` : ''}。`,
          '請到訓練課程頁完成簽署。提醒你：簽署同意書不等於已報名，報名仍由訓練中心確認安排。',
          '如有困難，請聯絡訓練中心或 Kolecion。'],
        en: ['✍️ Consent form reminder', `You have not signed the Student Registration and Consent Form yet${where ? ` (${where})` : ''}.`,
          'Please sign it on your training page. Note: signing the consent form does not mean you are enrolled — enrollment is confirmed and arranged by the training center.',
          'If you have difficulty, please contact the training center or Kolecion.'],
        tl: ['✍️ Paalala sa consent form', `Hindi mo pa napipirmahan ang Student Registration and Consent Form${where ? ` (${where})` : ''}.`,
          'Pakipirmahan ito sa iyong training page. Paalala: ang pagpirma sa consent form ay hindi nangangahulugang naka-enroll ka na — ang enrollment ay kinukumpirma at inaayos ng training center.',
          'Kung may kahirapan, makipag-ugnayan sa training center o sa Kolecion.'],
      },
      documents: {
        zh: ['📄 文件補齊提醒', `你的必要文件還沒有補齊${where ? `（${where}）` : ''}。`,
          missing.length ? `尚缺：${missing.join('、')}。` : '',
          '請儘快上傳補齊，以免影響後續安排。如有困難，請聯絡訓練中心或 Kolecion。'],
        en: ['📄 Missing documents reminder', `Some of your required documents are still missing${where ? ` (${where})` : ''}.`,
          missing.length ? `Still missing: ${missing.join(', ')}.` : '',
          'Please upload them soon so your next steps are not delayed. If you have difficulty, please contact the training center or Kolecion.'],
        tl: ['📄 Paalala sa kulang na dokumento', `May kulang pa sa iyong mga kinakailangang dokumento${where ? ` (${where})` : ''}.`,
          missing.length ? `Kulang pa: ${missing.join(', ')}.` : '',
          'Paki-upload ang mga ito sa lalong madaling panahon para hindi maantala ang susunod na hakbang. Kung may kahirapan, makipag-ugnayan sa training center o sa Kolecion.'],
      },
    }[kind][language] || [];
    return lines.filter(Boolean).join('\n');
  }
  // 落後文案帶個人進度（第 7 項）：已完成 x/y 單元、距結訓天數（有資料才顯示，不編造）。
  const done = Number(row?.units_done), total = Number(row?.units_total);
  const progressLine = Number.isFinite(done) && Number.isFinite(total) && total > 0 ? {
    zh: `你目前已完成 ${done} / ${total} 個單元${row?.days_to_end != null && Number(row.days_to_end) >= 0 ? `，距結訓還有 ${Number(row.days_to_end)} 天` : ''}。`,
    en: `You have completed ${done} of ${total} units so far${row?.days_to_end != null && Number(row.days_to_end) >= 0 ? `, with ${Number(row.days_to_end)} day(s) left until the class ends` : ''}.`,
    tl: `Natapos mo na ang ${done} sa ${total} yunit${row?.days_to_end != null && Number(row.days_to_end) >= 0 ? `, at may ${Number(row.days_to_end)} araw pa bago matapos ang klase` : ''}.`,
  }[language] || '' : '';
  const lines = {
    zh: ['📚 學習提醒', `訓練中心提醒你回來上課${where ? `（${where}）` : ''}。`, progressLine,
      '你已經有一段時間沒有學習了，點開通知到訓練頁「繼續學習」，今天先完成一個單元或複習字卡，進度就會繼續往前。',
      '如有困難，請聯絡訓練中心或 Kolecion。'],
    en: ['📚 Study reminder', `The training center is reminding you to come back and study${where ? ` (${where})` : ''}.`, progressLine,
      'You have not studied for a while. Open this notice to go to your training page and tap "Continue learning" — finish one unit or review your flashcards today to keep your progress moving.',
      'If you are having difficulty, please contact the training center or Kolecion.'],
    tl: ['📚 Paalala sa pag-aaral', `Pinaaalalahanan ka ng training center na bumalik at mag-aral${where ? ` (${where})` : ''}.`, progressLine,
      'Matagal ka nang hindi nag-aaral. Buksan ang abisong ito para pumunta sa training page at pindutin ang "Magpatuloy sa pag-aaral" — tapusin ang isang yunit o i-review ang flashcards ngayon para umusad ang progreso mo.',
      'Kung may kahirapan, makipag-ugnayan sa training center o sa Kolecion.'],
  }[language] || [];
  return lines.filter(Boolean).join('\n');
}

/**
 * 推播催促給學員本人（啟用中的工作者會員帳號）。盡力而為：沒有帳號回傳 0，不丟錯誤。
 * @returns {Promise<number>} 實際送達（寫入收件匣或寄出 email）的人數
 */
export async function notifyTcNudge({ kind, workerId, row, today }, deps = {}) {
  const run = deps.run || query;
  const notify = deps.notify || ((recipients, build, options) => notifyMembersWeb(recipients, build, { ...options, deps }));
  const recipients = await run('SELECT id, line_user_id, role, email FROM hr_members WHERE worker_id=$1 AND active=TRUE', [workerId]);
  if (!recipients?.length) return 0;
  return notify(recipients.map(m => ({ ...m, role: 'worker' })),
    language => nudgeNoticeText(kind, row, language, today),
    { tag: `hr-tc-${kind}-nudge`, url: NUDGE_URL });
}
