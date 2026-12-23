// 站內通知（收件匣）：存「事件種類＋資料」，顯示時才依看的人的語言組成文字，所以換語言就換語言。
// kind = 'interview'（面試，存事件資料）與 'notice'（一般系統通知，存三語文字）。純函式，不碰資料庫。
import { interviewTimeText } from './hr-interview-time.js';
import { chatRoomPath } from './hr-chat-link.js';

export const INBOX_KINDS = ['interview', 'notice'];
export const INBOX_LIST_LIMIT = 30;

const clean = (value, max) => String(value ?? '').trim().slice(0, max);

export function buildInterviewPayload({ interviewAt, method = 'line', location = '', note = '' }) {
  // url：鈴鐺列點下去回工作者首頁，面試常駐卡在那裡（第四輪第 4 項）。
  return { interviewAt: String(interviewAt || ''), method: method === 'chat' ? 'chat' : 'line', location: clean(location, 200), note: clean(note, 500), url: '/hr' };
}

const TEXT = {
  zh: {
    title: '📅 面試通知', body: time => `系統管理者為你安排了一場面試：${time}（台灣時間）`, method: '面試方式',
    methods: { line: 'LINE（管理者會透過 LINE 與你聯絡）', chat: 'Kolecion 聊天室（請在時間到時開啟 Kolecion 聊天室）' },
    details: '補充說明', note: '備註', footer: '請準時出席，並準備好履歷與證件。',
  },
  en: {
    title: '📅 Interview notice', body: time => `The system administrator has scheduled an interview for you: ${time} (Taiwan time)`, method: 'Interview method',
    methods: { line: 'LINE (the administrator will contact you on LINE)', chat: 'Kolecion chat room (please open the Kolecion chat room at the scheduled time)' },
    details: 'Details', note: 'Note', footer: 'Please be on time and have your resume and IDs ready.',
  },
  tl: {
    title: '📅 Abiso sa interview', body: time => `Nag-schedule ang system administrator ng interview para sa iyo: ${time} (oras sa Taiwan)`, method: 'Paraan ng interview',
    methods: { line: 'LINE (makikipag-ugnayan sa iyo ang administrator sa LINE)', chat: 'Kolecion chat room (buksan ang Kolecion chat room sa takdang oras)' },
    details: 'Mga detalye', note: 'Paalala', footer: 'Pakidating nang maaga at ihanda ang iyong resume at ID.',
  },
};

// 一則通知的標題與內文。未知種類回傳 null（畫面略過）。
export function inboxText(kind, payload, lang = 'zh') {
  if (kind === 'notice') {
    const texts = payload?.texts || {};
    const text = texts[lang] || texts.zh || texts.en || texts.tl || '';
    if (!String(text).trim()) return null;
    const { title, body } = splitNoticeText(text);
    return title ? { title, body } : null;
  }
  if (kind !== 'interview') return null;
  const t = TEXT[lang] || TEXT.zh;
  const time = interviewTimeText(payload?.interviewAt);
  if (!time) return null;
  const lines = [t.body(time), `${t.method}：${t.methods[payload?.method === 'chat' ? 'chat' : 'line']}`];
  if (clean(payload?.location, 200)) lines.push(`${t.details}：${clean(payload.location, 200)}`);
  if (clean(payload?.note, 500)) lines.push(`${t.note}：${clean(payload.note, 500)}`);
  lines.push(t.footer);
  return { title: t.title, body: lines.join('\n') };
}

// 網頁推播（鎖屏通知）用的簡短文字。roomId 是這則面試通知出現的聊天室，有的話點通知會直接開到那個聊天室。
export function interviewPushNotice(payload, lang = 'zh', roomId = 0) {
  const text = inboxText('interview', payload, lang);
  if (!text) return null;
  const t = TEXT[lang] || TEXT.zh;
  const time = interviewTimeText(payload.interviewAt);
  return { kind: 'notice', title: text.title, body: t.body(time), tag: 'hr-interview', url: chatRoomPath(roomId), roomId: Number(roomId) || 0, callId: '', ts: Date.now() };
}

// 一般系統通知：payload 存三語完整文字（第一行是標題），顯示時依看的人的語言挑一版。
export function buildNoticePayload(texts, { url = '/hr', tag = 'hr-notice' } = {}) {
  const picked = {};
  for (const lang of ['zh', 'en', 'tl']) {
    const text = String(texts?.[lang] || '').trim().slice(0, 4900);
    if (text) picked[lang] = text;
  }
  return { texts: picked, url: String(url || '/hr').slice(0, 300), tag: String(tag || 'hr-notice').slice(0, 80) };
}

export function splitNoticeText(text) {
  const lines = String(text || '').trim().split('\n');
  const title = (lines.shift() || '').trim().slice(0, 120);
  return { title, body: lines.join('\n').trim().slice(0, 1000) };
}

// 鈴鐺收件匣列點下去要去的地方（第二輪第 5 項）：payload.url 是站內路徑才跳，
// 外部網址或缺 url（例如面試通知）回 null，畫面只標已讀不跳轉。
export function inboxTargetUrl(item) {
  const url = String(item?.payload?.url || '').trim();
  return url.startsWith('/') && !url.startsWith('//') ? url : null;
}

// 到期事件在鈴鐺裡只留一列（第二輪第 5 項）：即時到期列（expiryReminders，
// 點了開工作者進度）與收件匣列（排程推播時寫入，tag=hr-expiry-<kind>）是同一件事。
// 即時列還在時，收件匣列視為重複、畫面不列（也不計未讀徽章）；到期解除後
// 即時列消失，收件匣列回到清單當歷史紀錄。payload 沒存 workerId，用三語文字
// 都含的工作者名＋到期日對照同一 kind 的即時列，避免誤刪別人的到期通知。
export function isLiveExpiryInboxDuplicate(item, expiryReminders = []) {
  const tag = String(item?.payload?.tag || '');
  if (!tag.startsWith('hr-expiry-')) return false;
  const kind = tag.slice('hr-expiry-'.length);
  const texts = Object.values(item?.payload?.texts || {}).join('\n');
  if (!texts) return false;
  return (expiryReminders || []).some(reminder => reminder.kind === kind
    && reminder.workerName && reminder.dueOn
    && texts.includes(reminder.workerName) && texts.includes(reminder.dueOn));
}
