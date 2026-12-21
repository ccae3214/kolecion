"use client";

import { useLanguage } from '@/context/LanguageContext';
import { normalizeEmployerLogRow } from '@/lib/hr-activity-log-shared';
import { copyFor } from '@/lib/language';
import HrActivityLog from './HrActivityLog';

// 雇主會員的操作紀錄（唯一實作）：雇主本人（self）、台灣仲介代查所屬雇主（employerId）、
// 系統管理員在操作紀錄頁看全部（variant="panel"）都打同一支 /api/hr/employer-log，
// 誰能看、看得到誰由後端驗證，這裡只是決定畫面長相。
const COPY = {
  zh: {
    titleSelf: '我的操作紀錄', titleStaff: '雇主操作紀錄',
    leadSelf: '這裡記錄你在系統中做過的事（登入、建立需求單、挑選與錄用、上傳文件），以及仲介、管理者對你的資料所做的處理（包含代你挑選、安排面試），最新的在最上面。紀錄只有你自己與系統管理者看得到，無法修改或刪除。',
    leadStaff: '這裡記錄每一位雇主會員在系統中的操作，以及管理者、仲介對雇主資料所做的處理（包含代雇主挑選、安排面試、錄用），最新的在最上面。紀錄無法修改或刪除。',
    employer: '雇主', allEmployers: '全部雇主', searchPlaceholder: '輸入雇主、操作人員或內容關鍵字', you: '你',
  },
  en: {
    titleSelf: 'My activity log', titleStaff: 'Employer activity log',
    leadSelf: 'This log lists what you did in the system (sign-ins, job orders, picking and hiring, document uploads) and what your agency or administrators did with your information, including picking workers or scheduling interviews for you. The newest entries are first. Only you and system administrators can see it, and entries cannot be edited or deleted.',
    leadStaff: 'This log records what each employer member did in the system and what administrators and agencies did for the employer, including picking workers, scheduling interviews and hiring on the employer’s behalf. The newest entries are first. Entries cannot be edited or deleted.',
    employer: 'Employer', allEmployers: 'All employers', searchPlaceholder: 'Employer, person or keyword', you: 'You',
  },
};

export default function HrEmployerActivityLog({ self = false, employerId = null, variant = 'card' }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const fixedEmployer = employerId ? String(employerId) : '';
  return <HrActivityLog
    variant={variant} id="employer-activity-log"
    title={self ? t.titleSelf : t.titleStaff}
    lead={self ? t.leadSelf : t.leadStaff}
    endpoint="/api/hr/employer-log"
    fixedParams={!self && fixedEmployer ? { employerId: fixedEmployer } : {}}
    filters={self ? [] : [
      ...(!fixedEmployer ? [{ key: 'employer', param: 'employerId', label: t.employer, allLabel: t.allEmployers, optionsFrom: 'employers' }] : []),
      { key: 'q', param: 'q', type: 'search', placeholder: t.searchPlaceholder },
    ]}
    normalize={(row, language) => normalizeEmployerLogRow(row, language, t, { self })}
  />;
}
