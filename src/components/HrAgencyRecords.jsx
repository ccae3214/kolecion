"use client";

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import HrFilePicker from '@/components/HrFilePicker';
import { hrConfirm } from '@/components/HrConfirmDialog';
import { copyFor } from '@/lib/language';
import { formatMoney } from '@/lib/hr-money';
import {
  ABSENCE_KINDS, EMPLOYER_CONTRACT_CLAUSES, RECEIPT_ITEMS, RECORD_KINDS, RECRUITMENT_ITEMS, WORKER_CONTRACT_ITEMS, absenceSummary, canDeleteRecord, recordWarnings, selfCheck,
} from '@/lib/hr-agency-records';
import styles from './HrAgencyProfile.module.css';

// 台灣仲介的法定留存紀錄：契約（第 20、21 條）、收據存根（第 4 條）、曠職／行蹤不明通報、招募許可文件。
// 依第 8 條要保存 5 年：只能「作廢」，保存期限屆滿後才能刪除。版面沿用機構資料頁的樣式。
const COPY = {
  zh: {
    entryDate: '本次入國日', serviceFrom: '收費起始日', months: '收費月數（1 到 12）', returningSameEmployer: '曾工作 2 年以上、出國後再入國受聘於同一雇主',
    checkTitle: '評鑑自評清單', checkLead: '依目前的案件與紀錄列出缺漏。「沒有收據」代表系統查無紀錄，若未收費請忽略。結果僅供自我檢查，不是官方評鑑分數。', checkOk: '沒有缺漏',
    checkGroups: { employersWithoutContract: '雇主缺服務契約', workersWithoutContract: '外國人缺服務契約', workersWithoutReceipt: '外國人沒有收據紀錄', incompleteRecords: '紀錄內容不完整' },
    title: '法定留存紀錄', lead: '依《私立就業服務機構許可及管理辦法》留存契約、收據、通報與招募許可文件。紀錄依第 8 條保存 5 年，期間內不能刪除，填錯請使用「作廢」。附件加密保存，只有貴機構成員與系統管理者看得到。',
    kinds: { employer_contract: '雇主服務契約', worker_contract: '外國人服務契約', receipt: '收費收據', absence_report: '曠職／行蹤不明', recruitment_pack: '招募許可文件' },
    kindFull: { employer_contract: '雇主服務契約（第 20 條）', worker_contract: '外國人服務契約（第 21 條）', receipt: '收費收據存根（第 4 條）', absence_report: '曠職／行蹤不明通報', recruitment_pack: '招募許可文件' },
    add: '新增紀錄', close: '收合', save: '儲存紀錄', saving: '儲存中…', saved: '紀錄已儲存。', loading: '讀取中…', none: '這個類型還沒有紀錄。', failRead: '無法讀取紀錄。', failSave: '儲存失敗',
    recordDate: { employer_contract: '簽約日', worker_contract: '簽約日', receipt: '收款日', absence_report: '事發日（曠職起日或失聯日）', recruitment_pack: '求才登記日' },
    employer: '雇主', worker: '外國人／工作者', jobOrder: '需求單', choose: '請選擇', note: '備註（選填）', file: '附件（選填，PDF／JPG／PNG，10 MB 內）',
    clausesTitle: '契約已載明（第 20 條必載事項）', itemsTitle: '契約已載明（第 21 條）',
    clauses: { fees: '費用項目及金額', payment_refund: '收費及退費方式', no_show_damages: '未能向雇主報到的損害賠償', arrival_handover_health: '入國後交接、健康檢查與函報', repatriation_extension_management: '遣返、遞補、展延及管理', breach_damages: '違約損害賠償' },
    workerItems: { services: '服務項目', fees: '費用項目及金額', payment_refund: '收費及退費方式' },
    feeSummary: '費用摘要（選填）', homeCare: '家庭幫傭或看護', personallySigned: '已由本人親自簽名', translationProvided: '已提供外國人看得懂的譯本', translationLanguage: '譯本語言',
    payer: '付款人', payerEmployer: '雇主', payerWorker: '外國人', amount: '金額（新臺幣）', receiptNo: '收據編號', item: '收費項目', items: { service_fee: '服務費', intro_fee: '介紹費', registration_fee: '登記費', other: '其他' },
    contractEffectiveOn: '聘僱契約生效日', introHint: '介紹費必須在聘僱契約生效後才能收取，所以收介紹費時要填生效日。',
    reportKind: '通報類型', absenceKinds: { absent_3_days: '連續曠職 3 日失去聯繫', whereabouts_unknown: '行蹤不明' }, entryOn: '入國日（選填）', lastContactOn: '最後聯絡日（選填）', reportedOn: '通報日', reportNo: '通報文號／回執編號（選填）',
    adStartOn: '求才廣告刊登起日', adEndOn: '求才廣告刊登迄日', certificateIssuedOn: '求才證明書開立日', professionalName: '簽名的就業服務專業人員', recruitmentItems: '應備文件已備齊',
    recruitment: { application: '申請書（專業人員簽名）', company_docs: '身分證或公司、營業、工廠登記與特許證明', job_certificate: '求才證明書', domestic_roster: '國內招募勞工名冊', notice_proof: '通知及公告證明', life_management_plan: '外國人生活管理計畫書' },
    recruitmentNote: '招募期間為刊登期滿之日起滿 14 日（依外國人聘僱許可及管理辦法，系統為估算，請以官方規定為準）。',
    retainUntil: '保存至', voided: '已作廢', voidedBy: '作廢者', reason: '原因', uploadedBy: '建檔者', preview: '預覽', download: '下載', void: '作廢', del: '刪除', delTitle: '保存期限已屆滿，可以刪除。',
    voidPrompt: '請輸入作廢原因（紀錄仍會依規定保存）：', confirmDelete: name => `確定刪除「${name}」？此操作無法復原。`, confirmDeleteLabel: '刪除紀錄', deleted: '紀錄已刪除。', voidedDone: '紀錄已作廢。', failAction: '操作失敗',
    refundWindow: '40 日內退費／重介期限', recruitmentEnds: '招募期間約至', day: '入國第', dayUnit: '日', windows: { within_30: '入國 30 日內', day_31_90: '入國第 31 到 90 日', after_90: '入國 90 日後' },
    summary: (s) => `近 24 個月行蹤不明 ${s.total} 件：入國 30 日內 ${s.within_30}、第 31 到 90 日 ${s.day_31_90}、90 日後 ${s.after_90}、未填入國日 ${s.unknown}。第 15 條會依入國後 31 到 90 日內的件數與比率查核（附表一的門檻系統未內建，請自行對照）。`,
    warn: { clauses_missing: n => `還有 ${n} 項第 20 條必載事項沒有勾選。`, items_missing: n => `還有 ${n} 項應載明或應備事項沒有勾選。`, not_personally_signed: '家庭幫傭或看護的契約要由本人親自簽名。', no_translation: '契約應作成外國人看得懂的譯本（第 21 條）。', absence_unreported: '已超過 3 日還沒登錄通報日。', no_professional: '還沒填寫簽名的就業服務專業人員。' },
    errors: {
      kind_invalid: '不支援的紀錄類型。', bad_date: '日期格式不正確或先後順序不對。', date_required: '請填寫日期。', subject_required: '請選擇對應的雇主、工作者或需求單。', amount_invalid: '金額必須是 1 以上的整數。', receipt_no_required: '請填寫收據編號。',
      payer_invalid: '請選擇付款人。', item_invalid: '收費項目不正確。', intro_fee_before_contract: '介紹費必須在聘僱契約生效後才能收取：請填寫聘僱契約生效日，且收款日不得早於該日（第 4 條）。', absence_kind_invalid: '請選擇通報類型。',
      forbidden: '只有台灣仲介成員與系統管理者可以管理這些紀錄。',
      fee_period_required: '向移工收服務費時，請填寫本次入國日、收費起始日與收費月數（1 到 12）。', fee_before_entry: '收費起始日不能早於本次入國日。', fee_prepaid: '服務費不得預先收取：收費期間的最後一個月必須已經開始（以收款日判斷）。', fee_over_cap: '超過服務費上限：第 1 年每月 1,800 元、第 2 年 1,700 元、第 3 年起 1,500 元。', not_found: '找不到這筆紀錄。', retention: '依第 8 條，文件資料要保存 5 年，保存期限內不能刪除；如填錯請使用「作廢」。', already_voided: '這筆紀錄已經作廢。', reason_required: '請填寫作廢原因。',
      bad_format: '目前只接受 PDF、JPG 與 PNG 文件。', bad_size: '文件大小需介於 1 byte 到 10 MB。', limit: '紀錄數量已達上限。', no_key: '文件加密尚未設定，請聯絡系統管理者。', bad_body: '表單資料格式不正確。', ref_not_allowed: '選擇的雇主、工作者或需求單不屬於貴機構。',
    },
  },
  en: {
    entryDate: 'Arrival date (this entry)', serviceFrom: 'Fee period start', months: 'Months covered (1 to 12)', returningSameEmployer: 'Worked 2+ years before and re-entered to the same employer',
    checkTitle: 'Evaluation self-check', checkLead: 'Gaps found from current cases and records. “No receipt” means none is on file; ignore it if no fee was collected. This is a self-check, not an official evaluation score.', checkOk: 'No gaps',
    checkGroups: { employersWithoutContract: 'Employers without a service contract', workersWithoutContract: 'Workers without a service contract', workersWithoutReceipt: 'Workers with no receipt on file', incompleteRecords: 'Incomplete records' },
    title: 'Legal records', lead: 'Keep contracts, receipts, reports and recruitment permit documents required by the Regulations on Permission and Administration of Private Employment Service Institutions. Records are kept for 5 years under Article 8 and cannot be deleted during that time; use “Void” for mistakes. Attachments are stored encrypted and are visible only to your agency’s members and system administrators.',
    kinds: { employer_contract: 'Employer contract', worker_contract: 'Worker contract', receipt: 'Fee receipt', absence_report: 'Absence / missing', recruitment_pack: 'Recruitment permit' },
    kindFull: { employer_contract: 'Employer service contract (Art. 20)', worker_contract: 'Worker service contract (Art. 21)', receipt: 'Fee receipt stub (Art. 4)', absence_report: 'Absence / missing-worker report', recruitment_pack: 'Recruitment permit documents' },
    add: 'Add record', close: 'Close', save: 'Save record', saving: 'Saving…', saved: 'Record saved.', loading: 'Loading…', none: 'No records of this type yet.', failRead: 'Unable to load records.', failSave: 'Save failed',
    recordDate: { employer_contract: 'Signing date', worker_contract: 'Signing date', receipt: 'Payment date', absence_report: 'Event date (first absence or last contact)', recruitment_pack: 'Job registration date' },
    employer: 'Employer', worker: 'Foreign worker', jobOrder: 'Job order', choose: 'Please choose', note: 'Note (optional)', file: 'Attachment (optional, PDF/JPG/PNG, up to 10 MB)',
    clausesTitle: 'Stated in the contract (Article 20 required items)', itemsTitle: 'Stated in the contract (Article 21)',
    clauses: { fees: 'Fee items and amounts', payment_refund: 'Payment and refund method', no_show_damages: 'Damages if the worker does not report to the employer', arrival_handover_health: 'Handover after arrival, health check and reporting', repatriation_extension_management: 'Repatriation, replacement, extension and management', breach_damages: 'Damages for breach' },
    workerItems: { services: 'Services', fees: 'Fee items and amounts', payment_refund: 'Payment and refund method' },
    feeSummary: 'Fee summary (optional)', homeCare: 'Domestic helper or caregiver', personallySigned: 'Signed in person by the party', translationProvided: 'A translation the worker understands was provided', translationLanguage: 'Translation language',
    payer: 'Payer', payerEmployer: 'Employer', payerWorker: 'Foreign worker', amount: 'Amount (NT$)', receiptNo: 'Receipt number', item: 'Fee item', items: { service_fee: 'Service fee', intro_fee: 'Introduction fee', registration_fee: 'Registration fee', other: 'Other' },
    contractEffectiveOn: 'Employment contract effective date', introHint: 'An introduction fee may only be collected after the employment contract takes effect, so enter the effective date for that fee.',
    reportKind: 'Report type', absenceKinds: { absent_3_days: 'Absent 3 consecutive days and out of contact', whereabouts_unknown: 'Whereabouts unknown' }, entryOn: 'Arrival date (optional)', lastContactOn: 'Last contact date (optional)', reportedOn: 'Report date', reportNo: 'Report or receipt number (optional)',
    adStartOn: 'Job advertisement start date', adEndOn: 'Job advertisement end date', certificateIssuedOn: 'Job certificate issue date', professionalName: 'Employment service professional who signed', recruitmentItems: 'Required documents ready',
    recruitment: { application: 'Application form (signed by the professional)', company_docs: 'ID or company, business, factory registration and special permits', job_certificate: 'Job certificate', domestic_roster: 'Roster of domestic workers recruited', notice_proof: 'Proof of notice and announcement', life_management_plan: 'Foreign worker life management plan' },
    recruitmentNote: 'The recruitment period runs for 14 days after the advertisement period ends (per the Regulations on the Permission and Administration of the Employment of Foreign Workers; the system estimates it, so check the official rules).',
    retainUntil: 'Keep until', voided: 'Voided', voidedBy: 'Voided by', reason: 'Reason', uploadedBy: 'Created by', preview: 'Preview', download: 'Download', void: 'Void', del: 'Delete', delTitle: 'The retention period has ended, so this can be deleted.',
    voidPrompt: 'Enter the reason for voiding (the record is still kept as required):', confirmDelete: name => `Delete “${name}”? This cannot be undone.`, confirmDeleteLabel: 'Delete record', deleted: 'Record deleted.', voidedDone: 'Record voided.', failAction: 'Action failed',
    refundWindow: 'Refund / re-referral window ends', recruitmentEnds: 'Recruitment period ends around', day: 'Day ', dayUnit: ' after arrival', windows: { within_30: 'Within 30 days of arrival', day_31_90: 'Day 31 to 90 after arrival', after_90: 'More than 90 days after arrival' },
    summary: (s) => `Whereabouts-unknown cases in the past 24 months: ${s.total} (within 30 days of arrival ${s.within_30}, day 31 to 90 ${s.day_31_90}, after day 90 ${s.after_90}, arrival date missing ${s.unknown}). Article 15 checks the number and ratio of cases between day 31 and 90 after arrival; the thresholds in Appendix 1 are not built in, so compare them yourself.`,
    warn: { clauses_missing: n => `${n} Article 20 required item(s) are not ticked.`, items_missing: n => `${n} required item(s) are not ticked.`, not_personally_signed: 'Contracts for domestic helpers or caregivers must be signed in person.', no_translation: 'The contract must have a translation the worker understands (Article 21).', absence_unreported: 'More than 3 days have passed and no report date is recorded.', no_professional: 'The employment service professional who signed is not recorded.' },
    errors: {
      kind_invalid: 'This record type is not supported.', bad_date: 'A date is not valid or the order of dates is wrong.', date_required: 'Please enter the date.', subject_required: 'Please choose the employer, worker or job order.', amount_invalid: 'The amount must be a whole number of 1 or more.', receipt_no_required: 'Please enter the receipt number.',
      payer_invalid: 'Please choose the payer.', item_invalid: 'The fee item is not valid.', intro_fee_before_contract: 'An introduction fee may only be collected after the employment contract takes effect: enter the effective date, and the payment date cannot be earlier (Article 4).', absence_kind_invalid: 'Please choose the report type.',
      forbidden: 'Only Taiwan agency members and system administrators can manage these records.',
      fee_period_required: 'For a service fee paid by a worker, enter the arrival date, the fee period start and the number of months (1 to 12).', fee_before_entry: 'The fee period cannot start before the arrival date.', fee_prepaid: 'Service fees cannot be collected in advance: the last month covered must have started by the payment date.', fee_over_cap: 'Above the service fee cap: NT$1,800 per month in year 1, NT$1,700 in year 2, NT$1,500 from year 3.', not_found: 'Record not found.', retention: 'Under Article 8 records must be kept for 5 years and cannot be deleted during that time; use “Void” for mistakes.', already_voided: 'This record is already voided.', reason_required: 'Please enter the reason for voiding.',
      bad_format: 'Only PDF, JPG and PNG files are accepted.', bad_size: 'The file must be between 1 byte and 10 MB.', limit: 'The record limit has been reached.', no_key: 'File encryption is not set up yet. Please contact a system administrator.', bad_body: 'The form data is not valid.', ref_not_allowed: 'The selected employer, worker or job order does not belong to your agency.',
    },
  },
};

const todayText = () => new Date().toISOString().slice(0, 10);
const blank = kind => ({ kind, recordDate: todayText(), employerId: '', workerId: '', jobOrderId: '', note: '', file: null, pickerKey: 0, data: kind === 'receipt' ? { payer: 'employer', item: 'service_fee' } : kind === 'absence_report' ? { reportKind: 'absent_3_days' } : {} });
const sizeText = bytes => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round((bytes || 0) / 1024))} KB`;

// agencyId：系統管理者指定要看／管理哪一間台灣仲介的紀錄；仲介管理者自己用時不用給。
export default function HrAgencyRecords({ employers = [], jobOrders = [], cases = [], agencyId = null }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [kind, setKind] = useState('employer_contract');
  const [rows, setRows] = useState(null);
  const [canManage, setCanManage] = useState(false);
  const [message, setMessage] = useState(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(() => blank('employer_contract'));
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const errorOf = json => t.errors[json?.code] || json?.error;

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/hr/agency-records${agencyId ? `?agencyId=${encodeURIComponent(agencyId)}` : ''}`, { cache: 'no-store' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorOf(json) || t.failRead);
      setRows(json.rows || []); setCanManage(!!json.canManage);
    } catch (error) { setMessage({ type: 'error', text: error.message }); setRows([]); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, agencyId]);
  useEffect(() => { void load(); }, [load]);

  const workers = useMemo(() => {
    const seen = new Map();
    for (const item of cases) if (item.worker_id && !seen.has(Number(item.worker_id))) seen.set(Number(item.worker_id), item.worker_name || `#${item.worker_id}`);
    return [...seen.entries()].map(([id, name]) => ({ id, name }));
  }, [cases]);

  const visible = (rows || []).filter(row => row.kind === kind);
  const check = rows === null ? null : selfCheck({ employers, cases, records: rows });
  const summary = kind === 'absence_report' ? absenceSummary(rows) : null;
  const setData = patch => setForm(current => ({ ...current, data: { ...current.data, ...patch } }));
  const setFlag = (group, key, value) => setForm(current => ({ ...current, data: { ...current.data, [group]: { ...(current.data[group] || {}), [key]: value } } }));
  const pickKind = next => { setKind(next); setForm(blank(next)); setMessage(null); };
  const payerIsEmployer = form.kind !== 'receipt' || form.data.payer === 'employer';

  async function submit(event) {
    event.preventDefault();
    setSaving(true); setMessage(null);
    try {
      const body = new FormData();
      body.set('payload', JSON.stringify({ ...(agencyId ? { agencyId } : {}), kind: form.kind, recordDate: form.recordDate, employerId: form.employerId, workerId: form.workerId, jobOrderId: form.jobOrderId, note: form.note, data: form.data }));
      if (form.file) body.set('file', form.file);
      const response = await fetch('/api/hr/agency-records', { method: 'POST', body });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorOf(json) || t.failSave);
      setForm(blank(form.kind)); setOpen(false);
      await load();
      setMessage({ type: 'success', text: t.saved });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  }

  async function act(row, method) {
    setMessage(null);
    let url = '/api/hr/agency-records'; let init = { method };
    if (method === 'PATCH') {
      const reason = window.prompt(t.voidPrompt, '');
      if (!reason || !reason.trim()) return;
      init = { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: row.id, reason }) };
    } else {
      if (!(await hrConfirm(t.confirmDelete(row.subject_label || t.kinds[row.kind]), { lang, confirmLabel: t.confirmDeleteLabel }))) return;
      url = `${url}?id=${encodeURIComponent(row.id)}`;
    }
    setBusyId(row.id);
    try {
      const response = await fetch(url, init);
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorOf(json) || t.failAction);
      await load();
      setMessage({ type: 'success', text: method === 'PATCH' ? t.voidedDone : t.deleted });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setBusyId(null); }
  }

  const select = (label, value, onChange, options) => <label className={styles.field}><span>{label}</span>
    <select value={value} disabled={saving} onChange={event => onChange(event.target.value)}><option value="">{t.choose}</option>{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>;
  const input = (label, value, onChange, extra = {}) => <label className={`${styles.field}${extra.wide ? ` ${styles.wide}` : ''}`}><span>{label}</span>
    <input type={extra.type || 'text'} inputMode={extra.type === 'number' ? 'numeric' : undefined} min={extra.type === 'number' ? 1 : undefined} maxLength={extra.max} value={value ?? ''} disabled={saving} onChange={event => onChange(event.target.value)} />{extra.hint && <small className={styles.hintText}>{extra.hint}</small>}</label>;
  const checks = (title, group, keys, labels) => <fieldset className={`${styles.checkGroup} ${styles.wide}`}><legend>{title}</legend>
    {keys.map(key => <label key={key} className={styles.checkRow}><input type="checkbox" checked={!!form.data[group]?.[key]} disabled={saving} onChange={event => setFlag(group, key, event.target.checked)} /><span>{labels[key]}</span></label>)}</fieldset>;
  const toggle = (label, key) => <label className={`${styles.checkRow} ${styles.wide}`}><input type="checkbox" checked={!!form.data[key]} disabled={saving} onChange={event => setData({ [key]: event.target.checked })} /><span>{label}</span></label>;

  const employerOptions = employers.map(item => [item.id, item.name]);
  const workerOptions = workers.map(item => [item.id, item.name]);
  const orderOptions = jobOrders.map(item => [item.id, `#${item.id} · ${item.employer_name || ''} · ${item.job_type || ''}`]);

  const detail = row => {
    const d = row.data || {};
    if (row.kind === 'receipt') return [formatMoney(d.amount, 'TWD'), `${t.items[d.item] || d.item}`, d.receiptNo, d.refundWindowEndsOn ? `${t.refundWindow}：${d.refundWindowEndsOn}` : ''];
    if (row.kind === 'absence_report') return [t.absenceKinds[d.reportKind] || d.reportKind, d.entryWindow ? `${t.windows[d.entryWindow.window]}（${t.day}${d.entryWindow.day}${t.dayUnit}）` : '', d.reportedOn ? `${t.reportedOn}：${d.reportedOn}` : '', d.reportNo];
    if (row.kind === 'recruitment_pack') return [d.recruitmentEndsOn ? `${t.recruitmentEnds} ${d.recruitmentEndsOn}` : '', d.professionalName ? `${t.professionalName}：${d.professionalName}` : ''];
    if (row.kind === 'worker_contract') return [d.translationProvided ? `${t.translationProvided}${d.translationLanguage ? `（${d.translationLanguage}）` : ''}` : ''];
    return [];
  };
  const warningText = warning => { const message = t.warn[warning.code]; return typeof message === 'function' ? message(warning.n) : message; };

  return <section className="hr-member-card">
    <h2>{t.title}</h2>
    <p>{t.lead}</p>
    {check && <details style={{ margin: '0 0 16px' }}><summary>{t.checkTitle}（{Object.values(check).reduce((sum, list) => sum + list.length, 0)}）</summary>
      <p className={styles.subLead}>{t.checkLead}</p>
      {Object.entries(check).map(([key, list]) => <p key={key}><strong>{t.checkGroups[key]}：</strong><span translate="no">{list.length ? list.join('、') : t.checkOk}</span></p>)}
    </details>}
    <div className={styles.kindTabs} role="tablist">{Object.keys(RECORD_KINDS).map(key => <button key={key} type="button" role="tab" aria-selected={kind === key} className={kind === key ? styles.kindActive : ''} onClick={() => pickKind(key)}>{t.kinds[key]}</button>)}</div>
    {message && <p className={message.type === 'error' ? 'hr-request-error' : 'hr-request-success'} style={{ maxWidth: 'none', margin: '0 0 16px' }} role={message.type === 'error' ? 'alert' : 'status'}>{message.text}</p>}
    {summary && <p className={styles.notice}>{t.summary(summary)}</p>}
    {kind === 'recruitment_pack' && <p className={styles.subLead}>{t.recruitmentNote}</p>}

    {rows === null ? <p>{t.loading}</p> : visible.length ? <ul className={styles.list}>{visible.map(row => {
      const warnings = recordWarnings(row);
      return <li className={styles.item} key={row.id} style={row.voided_at ? { opacity: .65 } : undefined}>
        <span className={styles.itemMain}>
          <strong><span className={styles.badge}>{t.kinds[row.kind]}</span>{row.subject_label || '—'}{row.voided_at && <span className={`${styles.badge} ${styles.badgeWarn}`}>{t.voided}</span>}</strong>
          <small>{row.record_date} · {t.retainUntil}：{row.retain_until}{row.created_by ? ` · ${t.uploadedBy}：${row.created_by}` : ''}</small>
          {detail(row).filter(Boolean).length > 0 && <small>{detail(row).filter(Boolean).join(' · ')}</small>}
          {row.note && <small>{row.note}</small>}
          {row.voided_at && <small>{t.voidedBy}：{row.voided_by} · {t.reason}：{row.void_reason}</small>}
          {warnings.map(warning => <small key={warning.code} className={styles.warnText}>{warningText(warning)}</small>)}
          {row.has_file && <small>{row.original_filename} · {sizeText(row.size_bytes)}</small>}
        </span>
        <span className={styles.actions}>
          {row.has_file && /^(application\/pdf|image\/(png|jpeg))$/i.test(row.content_type || '') && <a href={`/api/hr/agency-records/${row.id}?preview=1`} target="_blank" rel="noreferrer">{t.preview}</a>}
          {row.has_file && <a href={`/api/hr/agency-records/${row.id}`}>{t.download}</a>}
          {canManage && !row.voided_at && <button type="button" className={styles.danger} disabled={busyId === row.id} onClick={() => void act(row, 'PATCH')}>{t.void}</button>}
          {canManage && canDeleteRecord(row) && <button type="button" className={styles.danger} title={t.delTitle} disabled={busyId === row.id} onClick={() => void act(row, 'DELETE')}>{t.del}</button>}
        </span>
      </li>;
    })}</ul> : <p>{t.none}</p>}

    <div className={styles.formActions} style={{ justifyContent: 'flex-start', marginTop: 8 }}><button type="button" onClick={() => setOpen(current => !current)}>{open ? t.close : `${t.add}：${t.kinds[kind]}`}</button></div>
    {open && <form onSubmit={submit} className={styles.upload} style={{ marginTop: 14 }}>
      <h3 className={`${styles.subTitle} ${styles.wide}`} style={{ margin: 0 }}>{t.kindFull[form.kind]}</h3>
      {input(t.recordDate[form.kind], form.recordDate, value => setForm(current => ({ ...current, recordDate: value })), { type: 'date' })}
      {form.kind === 'employer_contract' && select(t.employer, form.employerId, value => setForm(current => ({ ...current, employerId: value })), employerOptions)}
      {(form.kind === 'worker_contract' || form.kind === 'absence_report') && select(t.worker, form.workerId, value => setForm(current => ({ ...current, workerId: value })), workerOptions)}
      {form.kind === 'recruitment_pack' && select(t.jobOrder, form.jobOrderId, value => setForm(current => ({ ...current, jobOrderId: value })), orderOptions)}

      {form.kind === 'employer_contract' && <>{checks(t.clausesTitle, 'clauses', EMPLOYER_CONTRACT_CLAUSES, t.clauses)}{input(t.feeSummary, form.data.feeSummary, value => setData({ feeSummary: value }), { max: 1000, wide: true })}{toggle(t.homeCare, 'homeCare')}{toggle(t.personallySigned, 'personallySigned')}</>}
      {form.kind === 'worker_contract' && <>{checks(t.itemsTitle, 'items', WORKER_CONTRACT_ITEMS, t.workerItems)}{input(t.feeSummary, form.data.feeSummary, value => setData({ feeSummary: value }), { max: 1000, wide: true })}{toggle(t.homeCare, 'homeCare')}{toggle(t.personallySigned, 'personallySigned')}{toggle(t.translationProvided, 'translationProvided')}{input(t.translationLanguage, form.data.translationLanguage, value => setData({ translationLanguage: value }), { max: 40 })}</>}
      {form.kind === 'receipt' && <>
        <label className={styles.field}><span>{t.payer}</span><select value={form.data.payer} disabled={saving} onChange={event => setData({ payer: event.target.value })}><option value="employer">{t.payerEmployer}</option><option value="worker">{t.payerWorker}</option></select></label>
        {payerIsEmployer ? select(t.employer, form.employerId, value => setForm(current => ({ ...current, employerId: value })), employerOptions) : select(t.worker, form.workerId, value => setForm(current => ({ ...current, workerId: value })), workerOptions)}
        {input(t.amount, form.data.amount, value => setData({ amount: value }), { type: 'number' })}
        {input(t.receiptNo, form.data.receiptNo, value => setData({ receiptNo: value }), { max: 60 })}
        <label className={styles.field}><span>{t.item}</span><select value={form.data.item} disabled={saving} onChange={event => setData({ item: event.target.value })}>{RECEIPT_ITEMS.map(key => <option key={key} value={key}>{t.items[key]}</option>)}</select></label>
        {!payerIsEmployer && form.data.item === 'service_fee' && <>
          {input(t.entryDate, form.data.entryOn, value => setData({ entryOn: value }), { type: 'date' })}
          {input(t.serviceFrom, form.data.serviceFrom, value => setData({ serviceFrom: value }), { type: 'date' })}
          {input(t.months, form.data.months, value => setData({ months: value }), { type: 'number' })}
          {toggle(t.returningSameEmployer, 'returningSameEmployer')}
        </>}
        {input(t.contractEffectiveOn, form.data.contractEffectiveOn, value => setData({ contractEffectiveOn: value }), { type: 'date', hint: form.data.item === 'intro_fee' ? t.introHint : undefined })}
      </>}
      {form.kind === 'absence_report' && <>
        <label className={styles.field}><span>{t.reportKind}</span><select value={form.data.reportKind} disabled={saving} onChange={event => setData({ reportKind: event.target.value })}>{ABSENCE_KINDS.map(key => <option key={key} value={key}>{t.absenceKinds[key]}</option>)}</select></label>
        {input(t.entryOn, form.data.entryOn, value => setData({ entryOn: value }), { type: 'date' })}
        {input(t.lastContactOn, form.data.lastContactOn, value => setData({ lastContactOn: value }), { type: 'date' })}
        {input(t.reportedOn, form.data.reportedOn, value => setData({ reportedOn: value }), { type: 'date' })}
        {input(t.reportNo, form.data.reportNo, value => setData({ reportNo: value }), { max: 60 })}
      </>}
      {form.kind === 'recruitment_pack' && <>
        {input(t.adStartOn, form.data.adStartOn, value => setData({ adStartOn: value }), { type: 'date' })}
        {input(t.adEndOn, form.data.adEndOn, value => setData({ adEndOn: value }), { type: 'date' })}
        {input(t.certificateIssuedOn, form.data.certificateIssuedOn, value => setData({ certificateIssuedOn: value }), { type: 'date' })}
        {input(t.professionalName, form.data.professionalName, value => setData({ professionalName: value }), { max: 80 })}
        {checks(t.recruitmentItems, 'items', RECRUITMENT_ITEMS, t.recruitment)}
      </>}

      {input(t.note, form.note, value => setForm(current => ({ ...current, note: value })), { max: 500, wide: true })}
      <div className={`${styles.field} ${styles.wide}`}><span>{t.file}</span>
        <HrFilePicker key={form.pickerKey} accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg" disabled={saving} onChange={event => { const file = event.currentTarget.files?.[0] || null; setForm(current => ({ ...current, file })); }} /></div>
      <div className={`${styles.uploadRow} ${styles.wide}`}><span /><button type="submit" disabled={saving}>{saving ? t.saving : t.save}</button></div>
    </form>}
  </section>;
}
