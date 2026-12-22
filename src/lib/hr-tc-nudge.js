// 訓練中心催促學員：落後提醒（kind='lagging'）、學費催繳（kind='tuition'）與催簽同意書（kind='consent'）。
// 推播走既有站內收件匣＋網頁推播（hr-web-notify，沒收到推播時 email 備援），文案三語。
// 催促紀錄存在 hr_tc_nudges（見 hr-training-center schema），畫面顯示已催次數與上次催促時間。
import { query } from '@/lib/db';
import { notifyMembersWeb } from '@/lib/hr-web-notify';
import { tuitionDueText, paymentInstructionsText } from '@/lib/hr-tc-payment';

export const NUDGE_KINDS = ['lagging', 'tuition', 'consent'];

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
          ? '繳費後請通知訓練中心確認，收到學費後才能開始上課。如已繳費或有疑問，請聯絡訓練中心或 Kolecion。'
          : '收到學費後才能開始上課。如已繳費或有疑問，請聯絡訓練中心或 Kolecion。'],
      en: ['💰 Tuition payment reminder', `We have not received the tuition for your training course${where ? ` (${where})` : ''} yet.`,
        amountText ? `Amount due: ${amountText}.` : '', deadlineText, howToPay,
        howToPay
          ? 'After paying, please let the training center know so they can confirm. You can start studying once the tuition is received. If you have already paid or have questions, please contact the training center or Kolecion.'
          : 'You can start studying once the tuition is received. If you have already paid or have questions, please contact the training center or Kolecion.'],
      tl: ['💰 Paalala sa bayad sa matrikula', `Hindi pa namin natatanggap ang bayad para sa iyong training course${where ? ` (${where})` : ''}.`,
        amountText ? `Halagang babayaran: ${amountText}.` : '', deadlineText, howToPay,
        howToPay
          ? 'Pagkatapos magbayad, ipagbigay-alam sa training center para makumpirma nila. Makakapagsimulang mag-aral kapag natanggap na ang bayad. Kung nakabayad ka na o may tanong, makipag-ugnayan sa training center o sa Kolecion.'
          : 'Makakapagsimulang mag-aral kapag natanggap na ang bayad. Kung nakabayad ka na o may tanong, makipag-ugnayan sa training center o sa Kolecion.'],
    }[language] || [];
    return lines.filter(Boolean).join('\n');
  }
  if (kind === 'consent') {
    const lines = {
      zh: ['✍️ 同意書簽署提醒', `你報名的訓練課程還沒簽署「學員報名及同意書」${where ? `（${where}）` : ''}。`,
        '請到 Kolecion 學員頁的訓練分頁簽署，簽署後訓練中心就看得到，不用再另外繳交紙本。',
        '如有困難，請聯絡訓練中心或 Kolecion。'],
      en: ['✍️ Consent form reminder', `You have not signed the Student Registration and Consent Form for your training course yet${where ? ` (${where})` : ''}.`,
        'Please sign it on the Training tab of your Kolecion student page. Once signed, the training center can see it — no paper copy needed.',
        'If you are having difficulty, please contact the training center or Kolecion.'],
      tl: ['✍️ Paalala sa consent form', `Hindi mo pa napipirmahan ang Student Registration and Consent Form para sa iyong training course${where ? ` (${where})` : ''}.`,
        'Pirmahan ito sa Training tab ng iyong Kolecion student page. Kapag napirmahan na, makikita ito ng training center — hindi na kailangan ng papel na kopya.',
        'Kung may kahirapan, makipag-ugnayan sa training center o sa Kolecion.'],
    }[language] || [];
    return lines.filter(Boolean).join('\n');
  }
  const lines = {
    zh: ['📚 學習提醒', `訓練中心提醒你回來上課${where ? `（${where}）` : ''}。`,
      '你已經有一段時間沒有學習了，今天先完成一個單元或複習字卡，進度就會繼續往前。',
      '如有困難，請聯絡訓練中心或 Kolecion。'],
    en: ['📚 Study reminder', `The training center is reminding you to come back and study${where ? ` (${where})` : ''}.`,
      'You have not studied for a while. Finish one unit or review your flashcards today to keep your progress moving.',
      'If you are having difficulty, please contact the training center or Kolecion.'],
    tl: ['📚 Paalala sa pag-aaral', `Pinaaalalahanan ka ng training center na bumalik at mag-aral${where ? ` (${where})` : ''}.`,
      'Matagal ka nang hindi nag-aaral. Tapusin ang isang yunit o i-review ang flashcards ngayon para umusad ang progreso mo.',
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
    { tag: `hr-tc-${kind}-nudge`, url: '/hr' });
}
