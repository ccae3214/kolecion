// 配對媒合理由代碼 → 三語文字（第四輪第 15 項）。分數只是排序參考，文案不承諾錄用或辦件速度。
const TEXT = {
  zh: {
    score: n => `媒合分數 ${n}`,
    docs_complete: r => `文件齊全（${r.approved}/${r.total} 已核准）`,
    docs_partial: r => `文件 ${r.approved}/${r.total} 已核准`,
    docs_none: r => `文件尚未核准（0/${r.total}）`,
    docs_returned: r => `${r.count} 份文件被退回待補`,
    docs_unknown: () => '文件清單尚未建立',
    training_certified: () => '已取證',
    training_completed: () => '已結訓',
    training_in_progress: () => '訓練中',
    training_scheduled: () => '已排訓練',
    training_unknown: () => '訓練狀態未填',
    courses_completed: () => '有修習課程紀錄',
    language_chinese: () => '會中文',
    language_english: () => '會英文',
    language_other: () => '有語言能力紀錄',
    language_unknown: () => '語言能力未填',
  },
  en: {
    score: n => `Match score ${n}`,
    docs_complete: r => `Documents complete (${r.approved}/${r.total} approved)`,
    docs_partial: r => `Documents ${r.approved}/${r.total} approved`,
    docs_none: r => `No documents approved yet (0/${r.total})`,
    docs_returned: r => `${r.count} document(s) returned for correction`,
    docs_unknown: () => 'Document list not created yet',
    training_certified: () => 'Certified',
    training_completed: () => 'Training completed',
    training_in_progress: () => 'In training',
    training_scheduled: () => 'Training scheduled',
    training_unknown: () => 'Training status not provided',
    courses_completed: () => 'Courses completed on record',
    language_chinese: () => 'Speaks Chinese',
    language_english: () => 'Speaks English',
    language_other: () => 'Language skills on record',
    language_unknown: () => 'Language skills not provided',
  },
  tl: {
    score: n => `Marka ng rekomendasyon ${n}`,
    docs_complete: r => `Kumpleto ang mga dokumento (${r.approved}/${r.total} aprubado)`,
    docs_partial: r => `Mga dokumento ${r.approved}/${r.total} aprubado`,
    docs_none: r => `Wala pang aprubadong dokumento (0/${r.total})`,
    docs_returned: r => `${r.count} dokumentong ibinalik para itama`,
    docs_unknown: () => 'Hindi pa nagagawa ang listahan ng dokumento',
    training_certified: () => 'May sertipiko na',
    training_completed: () => 'Tapos na ang pagsasanay',
    training_in_progress: () => 'Kasalukuyang nagsasanay',
    training_scheduled: () => 'Naka-iskedyul ang pagsasanay',
    training_unknown: () => 'Hindi nakalagay ang katayuan ng pagsasanay',
    courses_completed: () => 'May natapos na kurso sa rekord',
    language_chinese: () => 'Marunong mag-Chinese',
    language_english: () => 'Marunong mag-Ingles',
    language_other: () => 'May rekord ng kasanayan sa wika',
    language_unknown: () => 'Hindi nakalagay ang kasanayan sa wika',
  },
};

export function matchScoreText(worker, lang = 'zh') {
  const score = Number(worker?.match_score);
  if (!Number.isFinite(score)) return '';
  return (TEXT[lang] || TEXT.zh).score(score);
}

export function matchReasonTexts(worker, lang = 'zh') {
  const table = TEXT[lang] || TEXT.zh;
  return (Array.isArray(worker?.match_reasons) ? worker.match_reasons : [])
    .map(reason => table[reason?.code]?.(reason))
    .filter(Boolean);
}
