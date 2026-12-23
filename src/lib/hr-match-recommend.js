// 配對媒合（第四輪第 15 項）：依文件齊全度、訓練狀態、語言能力給挑選清單排序與理由。
// 純函式、不碰資料庫；分數只是排序參考，不擋手動挑選、不改變任何資格判定。
// 理由回傳代碼（+參數），畫面依語言翻譯；舊資料缺欄位時給中性分，不把人排到最後懲罰。

export const MATCH_SCORE_WEIGHTS = { documents: 40, training: 35, language: 25 };

const TRAINING_POINTS = { certified: 35, completed: 28, in_progress: 18, scheduled: 10, not_scheduled: 0 };

// 語言：中文（國語／華語／台語）最加分，英文次之；履歷欄位是自由文字，用關鍵字比對。
const CHINESE_RE = /中文|國語|華語|台語|臺語|閩南|mandarin|chinese|taiwanese|hokkien/i;
const ENGLISH_RE = /英文|英語|english/i;

function languageText(worker = {}) {
  const profile = worker.resume_profile || {};
  return [profile.languageOptions, profile.languages, worker.languageOptions, worker.languages]
    .filter(value => typeof value === 'string').join(' ');
}

// worker 需含（有就用、沒有當未知）：
//   doc_approved/doc_total/doc_submitted/doc_returned（必要文件統計，只算 applicable 且 required）
//   training_status（hr_worker_health_training）、resume_profile.languageOptions/languages、resume_profile.coursesCompleted
export function matchRecommendation(worker = {}) {
  const reasons = [];
  let score = 0;

  const docTotal = Number(worker.doc_total);
  const docApproved = Number(worker.doc_approved) || 0;
  if (Number.isFinite(docTotal) && docTotal > 0) {
    score += Math.round((Math.min(docApproved, docTotal) / docTotal) * MATCH_SCORE_WEIGHTS.documents);
    if (docApproved >= docTotal) reasons.push({ code: 'docs_complete', approved: docApproved, total: docTotal });
    else if (docApproved > 0) reasons.push({ code: 'docs_partial', approved: docApproved, total: docTotal });
    else reasons.push({ code: 'docs_none', approved: 0, total: docTotal });
    if (Number(worker.doc_returned) > 0) reasons.push({ code: 'docs_returned', count: Number(worker.doc_returned) });
  } else {
    // 還沒建立文件清單（舊資料／新工作者）：中性分，不因資料缺漏被排到最後。
    score += Math.round(MATCH_SCORE_WEIGHTS.documents / 2);
    reasons.push({ code: 'docs_unknown' });
  }

  const training = typeof worker.training_status === 'string' ? worker.training_status : '';
  if (training in TRAINING_POINTS) {
    score += TRAINING_POINTS[training];
    if (training === 'certified') reasons.push({ code: 'training_certified' });
    else if (training === 'completed') reasons.push({ code: 'training_completed' });
    else if (training === 'in_progress') reasons.push({ code: 'training_in_progress' });
    else if (training === 'scheduled') reasons.push({ code: 'training_scheduled' });
  } else {
    score += 8; // 未知訓練狀態：中性偏低，不懲罰舊資料
    reasons.push({ code: 'training_unknown' });
  }
  const courses = String(worker.resume_profile?.coursesCompleted || '').trim();
  if (courses && training !== 'certified' && training !== 'completed') reasons.push({ code: 'courses_completed' });

  const lang = languageText(worker);
  if (CHINESE_RE.test(lang)) { score += MATCH_SCORE_WEIGHTS.language; reasons.push({ code: 'language_chinese' }); }
  else if (ENGLISH_RE.test(lang)) { score += 15; reasons.push({ code: 'language_english' }); }
  else if (lang.trim()) { score += 6; reasons.push({ code: 'language_other' }); }
  else reasons.push({ code: 'language_unknown' });

  return { score: Math.max(0, Math.min(100, score)), reasons };
}

// 把分數與理由掛回工作者列（新物件，不改原列）；已有 match_score 的列不重算（伺服器算過就沿用）。
export function withMatchRecommendation(worker) {
  if (!worker || typeof worker !== 'object') return worker;
  if (Number.isFinite(Number(worker.match_score)) && Array.isArray(worker.match_reasons)) return worker;
  const { score, reasons } = matchRecommendation(worker);
  return { ...worker, match_score: score, match_reasons: reasons };
}

// 媒合排序：分數高在前；同分文件齊全度高在前，再依姓名穩定排序。手動挑選不受影響（只是預設順序）。
export function sortByRecommendation(workers = []) {
  return [...workers].map(withMatchRecommendation).sort((a, b) =>
    (b.match_score - a.match_score)
    || ((Number(b.doc_approved) || 0) - (Number(a.doc_approved) || 0))
    || String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hant')
    || (Number(a.id) || 0) - (Number(b.id) || 0));
}
