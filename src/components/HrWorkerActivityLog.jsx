"use client";

import { useLanguage } from '@/context/LanguageContext';
import { normalizeWorkerLogRow } from '@/lib/hr-activity-log-shared';
import { copyFor } from '@/lib/language';
import HrActivityLog from './HrActivityLog';

// 工作者會員的操作紀錄：本人（self）只看得到自己的；系統管理者可以選工作者，
// 給 workerId 時固定看那一位。誰能看由後端 /api/hr/worker-log 驗證，這裡只是決定畫面長相。
const COPY = {
  zh: {
    titleSelf: '我的操作紀錄', titleStaff: '工作者操作紀錄',
    leadSelf: '這裡記錄你在系統中做過的事，以及仲介、管理者對你的資料所做的處理，最新的在最上面。紀錄只有你自己與系統管理者看得到，無法修改或刪除。',
    leadStaff: '這裡記錄每一位工作者會員在系統中的操作（登入、上傳文件、學習、編輯資料），以及仲介、管理者、雇主對工作者所做的處理，最新的在最上面。紀錄無法修改或刪除。',
    worker: '工作者', allWorkers: '全部工作者', searchPlaceholder: '輸入工作者、操作人員或內容關鍵字', you: '你',
  },
  en: {
    titleSelf: 'My activity log', titleStaff: 'Worker activity log',
    leadSelf: 'This log lists what you did in the system and what your agency or administrators did with your information. The newest entries are first. Only you and system administrators can see it, and entries cannot be edited or deleted.',
    leadStaff: 'This log records what each worker member did in the system (sign-ins, document uploads, learning, profile edits) and what agencies, administrators and employers did for the worker. The newest entries are first. Entries cannot be edited or deleted.',
    worker: 'Worker', allWorkers: 'All workers', searchPlaceholder: 'Worker, person or keyword', you: 'You',
  },
};

export default function HrWorkerActivityLog({ self = false, workerId = null }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const fixedWorker = workerId ? String(workerId) : '';
  return <HrActivityLog
    id="worker-activity-log"
    title={self ? t.titleSelf : t.titleStaff}
    lead={self ? t.leadSelf : t.leadStaff}
    endpoint="/api/hr/worker-log"
    fixedParams={!self && fixedWorker ? { workerId: fixedWorker } : {}}
    filters={self ? [] : [
      ...(!fixedWorker ? [{ key: 'worker', param: 'workerId', label: t.worker, allLabel: t.allWorkers, optionsFrom: 'workers' }] : []),
      { key: 'q', param: 'q', type: 'search', placeholder: t.searchPlaceholder },
    ]}
    normalize={(row, language) => normalizeWorkerLogRow(row, language, t, { self })}
  />;
}
