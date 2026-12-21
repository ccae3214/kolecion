"use client";

import { useLanguage } from '@/context/LanguageContext';
import { normalizeTrainingCenterAuditRow } from '@/lib/hr-activity-log-shared';
import { copyFor } from '@/lib/language';
import HrActivityLog from './HrActivityLog';

// 訓練中心的操作紀錄（系統管理者與該訓練中心自己看得到）：列出這個訓練中心的新增、編輯、
// 停用、刪除與報名等操作。清單本體是共用的 HrActivityLog，這裡只給來源設定。
const COPY = {
  zh: {
    title: '操作紀錄',
    desc: '這個訓練中心的新增、編輯、停用、刪除與報名操作，包含系統管理者與訓練中心自己的操作。只有系統管理者與該訓練中心自己看得到，紀錄無法修改或刪除。',
    forbidden: '僅系統管理者或該訓練中心自己可查看操作紀錄。',
  },
  en: {
    title: 'Activity log',
    desc: 'Additions, edits, deactivations, deletions and enrollments for this training center, by system administrators and by the training center itself. Visible only to system administrators and this training center; entries cannot be edited or deleted.',
    forbidden: 'Only system administrators and this training center can view the activity log.',
  },
};

export default function HrTrainingCenterAuditLog({ centerId, centerName }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  return <HrActivityLog
    variant="panel"
    title={t.title}
    lead={`${centerName ? `${centerName}｜` : ''}${t.desc}`}
    endpoint="/api/hr/training-center/audit"
    fixedParams={{ centerId: String(centerId) }}
    forbiddenText={t.forbidden}
    showCount refreshable
    normalize={normalizeTrainingCenterAuditRow}
  />;
}
