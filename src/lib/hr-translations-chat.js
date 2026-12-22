import { tlText } from './language.js';
// 聊天室「系統訊息」的英文對照。
// 這些訊息由伺服器用中文寫進 hr_chat_messages（見 src/app/api/hr/_post/job-orders.js 的
// assignPhilippinesAgencies 與 employerPickCandidate），內容含雇主、工作者與仲介名稱，
// 沒辦法用完整字串比對，所以用句型翻譯。已經存在資料庫裡的舊訊息也會在顯示時翻譯。
// 只比對這兩種固定句型；使用者自己輸入的聊天內容不會被改動。
// 這個檔案不引用 '@/…'，方便 node --test 直接載入測試。

const ASSIGNED = /^管理者已將媒合需求單 #(\d+)（(.+)）直接指派給台灣仲介 (.+?) 與菲律賓仲介 (.+)，請雙方直接聯繫媒合。$/;
const PICKED = /^(系統管理者代|台灣仲介代)?雇主 (.+) 已從需求單 #(\d+) 挑選工作者 (.+)（([^（）]+)）。請台灣仲介與菲律賓仲介聯繫安排後續面試。$/;

// 系統管理者用自己的名義指定／撤回人選（不是「代雇主」）。
const ADMIN_DESIGNATED = /^系統管理者已將工作者 (.+) 指定到需求單 #(\d+)（雇主 (.+)，([^（）]+)）。請台灣仲介與菲律賓仲介聯繫安排後續面試。$/;
const ADMIN_WITHDREW = /^系統管理者已撤回需求單 #(\d+) 的人選 (.+)（雇主 (.+)）。$/;
const CANCELLED = /^(系統管理者代|台灣仲介代)?雇主 (.+) 已取消需求單 #(\d+)（([^（）]+)）。$/;
const MISSED_CALL = /^📞 未接來電：(.+) 撥打了(視訊|語音)通話，(無人接聽|對方已拒接)。$/;
const WITHDREW = /^(系統管理者代|台灣仲介代)?雇主 (.+) 已撤回需求單 #(\d+) 的人選 (.+)。$/;
const actorOf = (behalf, employer) => (!behalf ? `Employer ${employer}` : `${behalf === '系統管理者代' ? 'A system administrator' : 'The Taiwan agency'}, on behalf of employer ${employer},`);

// translate：把工作類型之類的固定詞再翻成英文（例如「家庭幫傭」→ Domestic helper），可省略。
export function translateChatSystemPattern(text, translate = value => value) {
  if (typeof text !== 'string') return '';
  const trimmed = text.trim();
  const assigned = trimmed.match(ASSIGNED);
  if (assigned) {
    return `An administrator assigned job order #${assigned[1]} (${assigned[2]}) directly to Taiwan agency ${assigned[3]} and Philippines agency ${assigned[4]}. Please contact each other to arrange the match.`;
  }
  const picked = trimmed.match(PICKED);
  if (picked) {
    const [, behalf, employer, orderId, worker, jobType] = picked;
    const actor = !behalf ? `Employer ${employer}` : `${behalf === '系統管理者代' ? 'A system administrator' : 'The Taiwan agency'}, on behalf of employer ${employer},`;
    return `${actor} selected worker ${worker} (${translate(jobType)}) from job order #${orderId}. The Taiwan and Philippines agencies should get in touch to arrange the next interview.`;
  }
  const adminDesignated = trimmed.match(ADMIN_DESIGNATED);
  if (adminDesignated) {
    const [, worker, orderId, employer, jobType] = adminDesignated;
    return `A system administrator designated worker ${worker} (${translate(jobType)}) for job order #${orderId} (employer ${employer}). The Taiwan and Philippines agencies should get in touch to arrange the next interview.`;
  }
  const adminWithdrew = trimmed.match(ADMIN_WITHDREW);
  if (adminWithdrew) return `A system administrator withdrew candidate ${adminWithdrew[2]} from job order #${adminWithdrew[1]} (employer ${adminWithdrew[3]}).`;
  const cancelled = trimmed.match(CANCELLED);
  if (cancelled) return `${actorOf(cancelled[1], cancelled[2])} cancelled job order #${cancelled[3]} (${translate(cancelled[4])}).`;
  const missed = trimmed.match(MISSED_CALL);
  if (missed) return `📞 Missed call: ${missed[1]} started a ${missed[2] === '視訊' ? 'video' : 'voice'} call; ${missed[3] === '對方已拒接' ? 'it was declined' : 'no one answered'}.`;
  const withdrew = trimmed.match(WITHDREW);
  if (withdrew) return `${actorOf(withdrew[1], withdrew[2])} withdrew candidate ${withdrew[4]} from job order #${withdrew[3]}.`;
  return '';
}

// 畫面用：英文介面時，系統訊息換成英文；其他文字（包含使用者輸入）原樣回傳。
export function translateChatSystemMessage(body, lang, translate) {
  if (lang === 'tl') return typeof body === 'string' ? tlText(translateChatSystemMessage(body, 'en', translate)) : body;
  if (lang !== 'en' || typeof body !== 'string') return body;
  return translateChatSystemPattern(body, translate) || body;
}
