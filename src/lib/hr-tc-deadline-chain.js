// 期限全鏈風險（第二輪第 16 項）：結訓 → 考證 → 取證 → PDOS → OEC → 出發／入境
// 全鏈推算與預警，任一環來不及就示警（只示警、不擋流程）。純函式，前後端共用。
//
// 現況期限資料來源盤點（2026-12-22，main 4e642cd）：
//   結訓日 hr_tc_classes.training_end_date（NOT NULL，有）
//   考證日 hr_tc_classes.exam_date（可空，常缺）
//   取證   hr_tc_classes.certificate_issue_date（預計日，可空）＋
//          hr_tc_certification_records.issued_date／status='obtained'（實際，有才有）
//   PDOS／OEC／機票出境／預定入境／實際入境
//          hr_worker_progress_steps 與 hr_application_steps 的 completed_on
//          （同一步兩邊都有時取最近更新者，見 pickLatestStep；
//            日期多半是「已完成日」，未來日期視為已排定，缺＝尚未排定）
//   案件期限 hr_cases.expected_start_date（可空）
//   需求單期限 hr_job_orders.expected_start_date（可空）；
//          issue_date 發文日起 6+3 個月有效（schema 註解），只作最後備援錨點
// 缺考證／取證預計日時用最短前置天數推估並標 estimated；缺入境錨點
// （預定入境／案件預計開始／需求單預計開始／需求單到期全缺）時明說
// unknown（無法判定），不假裝安全。
import { pickLang } from './language.js';

// 每環最短前置天數（可調常數）：前一環完成後，至少隔幾天這一環才可能完成。
// 考證可在結訓當日；取證（TESDA 發證）估 7 天；PDOS 1 日課程、OEC 當日可領、
// 出發至少在 OEC 次日，各估 1 天。OWWA／VISA 不在這條鏈上（平行路線）。
export const DEADLINE_CHAIN_LEAD_DAYS = { exam: 0, certification: 7, pdos: 1, oec: 1, departure: 1 };
// 緩衝天數門檻（可調）：緩衝 < 0 ＝來不及（late）；0..3 ＝緊繃（tight）。
export const DEADLINE_CHAIN_TIGHT_BUFFER_DAYS = 3;
// 預警通知的發送窗（可調）：瓶頸日／錨點在未來 45 天內、或逾期 30 天內才通知，
// 避免半年後的緊繃每週重複提醒、也避免上線時通知歷史逾期者。
export const DEADLINE_CHAIN_ALERT_WINDOW = { aheadDays: 45, overdueDays: 30 };
// 需求單有效期限：發文日起 6+3 個月（只作備援錨點，basis 標明）。
export const JOB_ORDER_VALID_MONTHS = 9;

export const DEADLINE_CHAIN_LINKS = ['training_end', 'exam', 'certification', 'pdos', 'oec', 'departure'];

const DAY_MS = 86400000;
export const chainDate = value => {
  if (!value) return '';
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return '';
  const parsed = new Date(`${text}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text ? text : '';
};
export const addChainDays = (dateText, days) => {
  const d = new Date(`${dateText}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
export const chainDayDiff = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
// 加月（月底夾住：1/31 + 1 月 = 2/28，不溢到 3 月）。
export function addChainMonths(dateText, months) {
  const [y, m, d] = dateText.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

// 入境錨點：預定入境 > 案件預計開始 > 需求單預計開始 > 需求單發文+9 個月到期。
export function deadlineChainAnchor(input = {}) {
  const expectedEntry = chainDate(input.expectedEntryDate);
  if (expectedEntry) return { date: expectedEntry, basis: 'expected_entry' };
  const caseStart = chainDate(input.caseExpectedStartDate);
  if (caseStart) return { date: caseStart, basis: 'case_expected_start' };
  const orderStart = chainDate(input.orderExpectedStartDate);
  if (orderStart) return { date: orderStart, basis: 'order_expected_start' };
  const issue = chainDate(input.orderIssueDate);
  if (issue) return { date: addChainMonths(issue, JOB_ORDER_VALID_MONTHS), basis: 'order_expiry' };
  return { date: '', basis: '' };
}

/**
 * 全鏈推算。input 日期皆 YYYY-MM-DD（可空）：
 * { trainingEndDate, examDate, certPlannedDate, certIssuedDate, certified,
 *   pdosDate, oecDate, ticketDate, expectedEntryDate, actualEntryDate,
 *   caseExpectedStartDate, orderExpectedStartDate, orderIssueDate, today }
 * 回傳 { status: 'done'|'late'|'tight'|'unknown'|'ok', links, minBufferDays,
 *        bottleneckKey, missing, anchor, projectedDeparture }
 * links 每環 { key, date, projected, done, scheduled, estimated, missing, bufferDays }
 * bufferDays＝這一環日期 −（上一環預計完成＋最短前置）；缺日期用推估值，
 * 推估環的 bufferDays 為 null（不拿推估值假裝有緩衝），只有錨點緩衝必算。
 */
export function deadlineChain(input = {}) {
  const today = chainDate(input.today) || chainDate(new Date());
  const anchor = deadlineChainAnchor(input);
  const certified = Boolean(input.certified) || Boolean(chainDate(input.certIssuedDate));
  const actualEntry = chainDate(input.actualEntryDate);
  const step = value => {
    const date = chainDate(value);
    return { date, done: Boolean(date) && date <= today, scheduled: Boolean(date) && date > today };
  };
  const pdos = step(input.pdosDate);
  const oec = step(input.oecDate);
  const ticket = step(input.ticketDate);
  const raw = {
    training_end: { date: chainDate(input.trainingEndDate), done: false },
    exam: { date: chainDate(input.examDate), done: certified },
    certification: {
      date: chainDate(input.certIssuedDate) || chainDate(input.certPlannedDate),
      done: certified,
    },
    pdos, oec,
    departure: { date: ticket.date, done: Boolean(actualEntry) || ticket.done, scheduled: ticket.scheduled },
  };
  raw.training_end.done = Boolean(raw.training_end.date) && raw.training_end.date < today || certified;

  const missing = [];
  if (!raw.training_end.date) missing.push('training_end');
  if (!certified && !raw.exam.date && !raw.certification.date) missing.push('exam');
  if (!anchor.date && !actualEntry) missing.push('arrival_anchor');

  const links = [];
  let prevProjected = '';
  for (const key of DEADLINE_CHAIN_LINKS) {
    const item = raw[key];
    const lead = DEADLINE_CHAIN_LEAD_DAYS[key] || 0;
    const earliest = prevProjected ? addChainDays(prevProjected, lead) : '';
    let projected = '';
    let estimated = false;
    let bufferDays = null;
    if (item.done && item.date) {
      projected = item.date;
    } else if (item.date) {
      // 已排定／預計日：緩衝＝日期 − 最早可能完成日；日期已過但未完成，
      // 預計完成改用今天（還沒做完，最快今天），緩衝照原日期算（會是負的）。
      if (earliest) bufferDays = chainDayDiff(earliest, item.date);
      projected = item.date < today ? today : (earliest && earliest > item.date ? earliest : item.date);
    } else if (earliest) {
      projected = earliest < today && key !== 'training_end' ? today : earliest;
      estimated = true;
    }
    links.push({
      key, date: item.date || '', projected,
      done: Boolean(item.done), scheduled: Boolean(item.scheduled),
      estimated, missing: !item.date && !item.done, bufferDays,
    });
    if (projected) prevProjected = projected;
  }

  // 錨點緩衝：預計出發日 vs 入境錨點（出發日當天入境視為緩衝 0）。
  const departure = links[links.length - 1];
  let anchorBuffer = null;
  if (anchor.date && departure.projected && !actualEntry) {
    anchorBuffer = chainDayDiff(departure.projected, anchor.date);
    departure.bufferDays = departure.bufferDays === null ? anchorBuffer
      : Math.min(departure.bufferDays, anchorBuffer);
  }

  const buffers = links.filter(link => link.bufferDays !== null)
    .map(link => ({ key: link.key, bufferDays: link.bufferDays }));
  const worst = buffers.length ? buffers.reduce((a, b) => (b.bufferDays < a.bufferDays ? b : a)) : null;
  // 已排定／預計日已過但未完成（考證日過了還沒取證、預計取證日過了還沒拿到）。
  const overdueLink = links.find(link => !link.done && link.date && link.date < today
    && ['exam', 'certification'].includes(link.key));

  let status;
  if (actualEntry) status = 'done';
  else if ((worst && worst.bufferDays < 0) || overdueLink) status = 'late';
  else if (worst && worst.bufferDays <= DEADLINE_CHAIN_TIGHT_BUFFER_DAYS) status = 'tight';
  else if (missing.length) status = 'unknown';
  else status = 'ok';

  return {
    status, links, anchor,
    minBufferDays: worst ? worst.bufferDays : null,
    bottleneckKey: overdueLink && (!worst || worst.bufferDays >= 0) ? overdueLink.key : (worst?.key || ''),
    missing,
    projectedDeparture: departure.projected || '',
  };
}

// 是否該發預警通知：late／tight 且瓶頸日或錨點落在發送窗內（見常數註解）。
export function deadlineChainShouldAlert(chain, today) {
  if (!chain || !['late', 'tight'].includes(chain.status)) return false;
  const day = chainDate(today) || chainDate(new Date());
  const bottleneck = chain.links?.find(link => link.key === chain.bottleneckKey);
  const focus = bottleneck?.date || bottleneck?.projected || chain.anchor?.date || '';
  if (!focus) return false;
  const diff = chainDayDiff(day, focus);
  return diff <= DEADLINE_CHAIN_ALERT_WINDOW.aheadDays && diff >= -DEADLINE_CHAIN_ALERT_WINDOW.overdueDays;
}

export const DEADLINE_CHAIN_LINK_LABELS = {
  training_end: ['結訓', 'Training end', 'Pagtatapos ng training'],
  exam: ['考證', 'Exam', 'Exam'],
  certification: ['取證', 'Certification', 'Sertipikasyon'],
  pdos: ['PDOS', 'PDOS', 'PDOS'],
  oec: ['OEC', 'OEC', 'OEC'],
  departure: ['出發', 'Departure', 'Pag-alis'],
  arrival_anchor: ['入境期限', 'Arrival deadline', 'Deadline ng pagdating'],
};
export const deadlineChainLinkLabel = (lang, key) => {
  const labels = DEADLINE_CHAIN_LINK_LABELS[key] || [key, key, key];
  return pickLang(lang, labels[0], labels[1], labels[2]);
};
export const deadlineChainAnchorLabel = (lang, basis) => pickLang(lang,
  { expected_entry: '預定入境', case_expected_start: '案件預計開始', order_expected_start: '需求單預計開始', order_expiry: '需求單到期（發文+9個月）' }[basis] || '入境期限',
  { expected_entry: 'Expected entry', case_expected_start: 'Case expected start', order_expected_start: 'Request expected start', order_expiry: 'Request expiry (issue + 9 months)' }[basis] || 'Arrival deadline',
  { expected_entry: 'Inaasahang pagdating', case_expected_start: 'Inaasahang simula ng kaso', order_expected_start: 'Inaasahang simula ng request', order_expiry: 'Pag-expire ng request (issue + 9 buwan)' }[basis] || 'Deadline ng pagdating');

// 一行摘要（中心今天頁／學員列／仲介今天／通知 detail 共用，三語同步）。
export function deadlineChainSummary(lang, chain) {
  if (!chain) return '';
  const link = chain.links?.find(item => item.key === chain.bottleneckKey);
  const linkLabel = link ? deadlineChainLinkLabel(lang, link.key) : '';
  const linkDate = link?.date || link?.projected || '';
  if (chain.status === 'done') return pickLang(lang, '已入境，全鏈完成', 'Arrived — chain complete', 'Dumating na — kumpleto ang chain');
  if (chain.status === 'late') {
    return pickLang(lang,
      `期限全鏈來不及：${linkLabel}${linkDate ? ` ${linkDate}` : ''}，緩衝 ${chain.minBufferDays} 天${chain.anchor?.date ? `（${deadlineChainAnchorLabel(lang, chain.anchor.basis)} ${chain.anchor.date}）` : ''}`,
      `Deadline chain too late: ${linkLabel}${linkDate ? ` ${linkDate}` : ''}, buffer ${chain.minBufferDays} day(s)${chain.anchor?.date ? ` (${deadlineChainAnchorLabel(lang, chain.anchor.basis)} ${chain.anchor.date})` : ''}`,
      `Hindi aabot ang deadline chain: ${linkLabel}${linkDate ? ` ${linkDate}` : ''}, buffer ${chain.minBufferDays} araw${chain.anchor?.date ? ` (${deadlineChainAnchorLabel(lang, chain.anchor.basis)} ${chain.anchor.date})` : ''}`);
  }
  if (chain.status === 'tight') {
    return pickLang(lang,
      `期限全鏈緊繃：${linkLabel}${linkDate ? ` ${linkDate}` : ''}，只剩 ${chain.minBufferDays} 天緩衝${chain.anchor?.date ? `（${deadlineChainAnchorLabel(lang, chain.anchor.basis)} ${chain.anchor.date}）` : ''}`,
      `Deadline chain tight: ${linkLabel}${linkDate ? ` ${linkDate}` : ''}, only ${chain.minBufferDays} day(s) of buffer${chain.anchor?.date ? ` (${deadlineChainAnchorLabel(lang, chain.anchor.basis)} ${chain.anchor.date})` : ''}`,
      `Masikip ang deadline chain: ${linkLabel}${linkDate ? ` ${linkDate}` : ''}, ${chain.minBufferDays} araw na lang ang buffer${chain.anchor?.date ? ` (${deadlineChainAnchorLabel(lang, chain.anchor.basis)} ${chain.anchor.date})` : ''}`);
  }
  if (chain.status === 'unknown') {
    const missingText = (chain.missing || []).map(key => deadlineChainLinkLabel(lang, key)).join('、');
    return pickLang(lang,
      `期限全鏈無法判定：缺${missingText}，請補日期`,
      `Deadline chain cannot be judged: missing ${missingText} — please add the date(s)`,
      `Hindi mahusgahan ang deadline chain: kulang ang ${missingText} — pakidagdag ang petsa`);
  }
  return pickLang(lang,
    `期限全鏈正常：緩衝 ${chain.minBufferDays} 天${chain.anchor?.date ? `（${deadlineChainAnchorLabel(lang, chain.anchor.basis)} ${chain.anchor.date}）` : ''}`,
    `Deadline chain on track: ${chain.minBufferDays} day(s) of buffer${chain.anchor?.date ? ` (${deadlineChainAnchorLabel(lang, chain.anchor.basis)} ${chain.anchor.date})` : ''}`,
    `Maayos ang deadline chain: ${chain.minBufferDays} araw ang buffer${chain.anchor?.date ? ` (${deadlineChainAnchorLabel(lang, chain.anchor.basis)} ${chain.anchor.date})` : ''}`);
}

// 全鏈逐環文字（結訓 2026-01-01 → 考證 …），推估環標「推估」、缺日期標「未排定」。
export function deadlineChainTrail(lang, chain) {
  if (!chain?.links) return '';
  return chain.links.map(link => {
    const label = deadlineChainLinkLabel(lang, link.key);
    if (link.done) return `${label} ${link.date || link.projected || ''} ✓`.trim();
    if (link.date) return `${label} ${link.date}`;
    if (link.projected) return pickLang(lang, `${label} 推估 ${link.projected}`, `${label} est. ${link.projected}`, `${label} tantya ${link.projected}`);
    return pickLang(lang, `${label} 未排定`, `${label} not scheduled`, `${label} hindi pa naka-iskedyul`);
  }).join(' → ');
}
