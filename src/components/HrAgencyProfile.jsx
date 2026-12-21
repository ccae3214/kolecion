"use client";

import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import HrFilePicker from '@/components/HrFilePicker';
import { AGENCY_CERTIFICATE_TYPES, AGENCY_CERTIFICATE_TYPES_BY_AGENCY, AGENCY_EVALUATION_GRADES, AGENCY_PROFESSIONAL_LIMIT, isCertificateExpired, legalExpiryState, minProfessionalsRequired } from '@/lib/hr-agency-profile';
import styles from './HrAgencyProfile.module.css';
import { localeFor, copyFor } from '@/lib/language';
import { hrConfirm } from '@/components/HrConfirmDialog';

// 仲介機構自己的基本資料與仲介證書。仲介管理者可以編輯與上傳；一般仲介成員只能查看。
// 版面沿用會員頁的卡片（hr-member-card），按鈕與輸入框樣式由 .hr-member-shell 提供。
const COPY = {
  zh: {
    profileTitle: '仲介機構資料', profileLead: '這些資料屬於整個仲介機構。名稱與國家／地區會顯示給合作的雇主與仲介；聯絡人、電話、Email、地址、許可字號與統一編號只有貴機構成員與系統管理者看得到。',
    name: '機構名稱', country: '國家／地區', contactPerson: '聯絡人', phone: '電話', email: 'Email', address: '地址', licenseNumber: '許可字號', businessId: '統一編號',
    type: '機構類型', typeTaiwan: '台灣仲介', typePhilippines: '菲律賓仲介', save: '儲存機構資料', saving: '儲存中…', saved: '機構資料已儲存。',
    viewOnly: '只有仲介管理者可以編輯機構資料與證書；您可以在這裡查看。需要修改請聯絡貴機構的仲介管理者。', loading: '讀取中…',
    certTitle: '仲介證書', certLead: '上傳仲介許可證、公司／營業登記證等文件（PDF、JPG 或 PNG，單檔 10 MB 以內）。檔案加密保存，只有貴機構成員與系統管理者可以查看與下載。',
    certNone: '尚未上傳任何證書。', certType: '證書類型', expiresOn: '到期日（選填）', note: '備註（選填）', notePlaceholder: '例如：許可字號、核發日期',
    upload: '上傳證書', uploading: '上傳中…', uploaded: '證書已上傳。', deleted: '證書已刪除。', preview: '預覽', download: '下載', remove: '刪除',
    confirm: name => `確定刪除「${name}」？此操作無法復原。`, confirmLabel: '刪除證書', expires: '到期日', expired: '已過期', by: '上傳者', pickFirst: '請先選擇要上傳的檔案。',
    types: { license: '仲介許可證', registration: '公司／營業登記證', guarantee: '銀行保證金保證書', professional: '就業服務專業人員證書', recognition: '外國人力仲介公司認可證明', clearance: '無違反當地勞工法令證明（含中譯本）', other: '其他證書' },
    legalTitleTw: '法定資格資料（台灣仲介）', legalLeadTw: '依《私立就業服務機構許可及管理辦法》整理，全部選填。只有貴機構成員與系統管理者看得到。',
    legalTitlePh: '外國人力仲介公司認可資料（菲律賓仲介）', legalLeadPh: '依《私立就業服務機構許可及管理辦法》第 16 條整理，全部選填。只有貴機構成員與系統管理者看得到。',
    licenseIssuedOn: '許可證核發日', licenseExpiresOn: '許可證有效期限', responsiblePerson: '負責人', managerName: '經理人',
    paidInCapital: '實收資本額（新臺幣）', guaranteeAmount: '銀行保證金金額（新臺幣）', evaluationGrade: '評鑑等級', gradeNone: '尚未評鑑／未填',
    staffCount: '從業人員人數', branches: '分支機構（名稱與許可證字號）', recognitionNumber: '認可字號', recognitionExpiresOn: '認可有效期限（2 年）',
    notarizedOn: '當地公證／使館驗證日期', notarizedHint: '申請認可的文件須在申請日前 3 個月內完成當地公證與駐外使館驗證。',
    professionalsTitle: '就業服務專業人員', professionalName: '姓名', professionalCertNo: '證書字號', addProfessional: '新增專業人員', removeProfessional: '移除',
    warnExpired: '已過期，請儘速辦理。', warnLicenseSoon: '30 日內到期。許可證須在屆滿前 30 日內申請換證（第 25 條）。', warnRecognitionSoon: '30 日內到期。須在屆滿前 30 日內申請續予認可（第 16 條）。',
    warnProfessionals: (need, have) => `依第 6 條，目前從業人員人數至少要有 ${need} 位就業服務專業人員，您只填了 ${have} 位。`,
    legalNoticeTitle: '法規依據與聲明',
    legalNoticeItems: [
      '機構資格：許可證有效期 2 年，屆滿前 30 日內須申請換證（第 25 條）。營利仲介外國人的實收資本額至少新臺幣 500 萬元，每增設一家分公司再加 200 萬元（第 11 條）。須繳交新臺幣 300 萬元銀行保證金保證書，符合條件者換證時可遞減，最低 100 萬元（第 14 條）。',
      '人員：就業服務專業人員，從業人員 5 人以下至少 1 位、6 到 10 人至少 2 位、逾 10 人至少 3 位，之後依規定增置（第 6 條）。人員異動須在 30 日內向許可機關報備（第 23 條）。',
      '登記事項：機構名稱、地址、資本額、負責人、經理人、董事等變更前，要先申請變更許可（第 18 條）。分支機構須經許可（第 10、12 條）。評鑑分為 A、B、C 三級（第 13-1 條）。',
      '外國人力仲介公司：須經中央主管機關認可，有效期 2 年。申請時要附當地國許可證及中譯本、最近 2 年無違反當地勞工法令證明，並在申請日前 3 個月內完成當地公證與駐外使館驗證。續予認可須在屆滿前 30 日內申請（第 16 條）。',
      '辦理業務時（台灣仲介請在「必要文件」分頁的「法定留存紀錄」登錄）：要與雇主、外國人簽訂書面契約（第 20、21 條）；收費要掣給收據並保存存根（第 4 條）；契約、收據、切結書等文件資料要保存 5 年（第 8 條）；外國人連續曠職 3 日失去聯繫或行蹤不明，屬受委任辦理事項並有申報表（第 3、33 條）。入國第 31 到 90 日內的行蹤不明件數與比率會列入查核（第 15 條）。招募許可文件依外國人聘僱許可及管理辦法準備。',
    ],
    legalNoticeDisclaimer: '資料來源：全國法規資料庫《私立就業服務機構許可及管理辦法》（整編至民國 115 年 11 月 27 日，查閱日 2026-12-03）。本頁欄位與提醒僅供機構自行管理與備查參考，不代表主管機關的審查結果，也不是法律意見。法規可能修正，實際應備文件、金額與期限請以勞動部勞動力發展署與全國法規資料庫的最新公告為準。',
    failRead: '無法讀取仲介機構資料。', failSave: '儲存失敗', failUpload: '上傳失敗', failDelete: '刪除失敗',
    errors: {
      name_required: '請填寫仲介機構名稱。', business_id_invalid: '統一編號格式不正確（台灣仲介為 8 位數字）。', phone_invalid: '電話只能包含數字、空格與 + - ( ) # . 符號。', email_invalid: 'Email 格式不正確。',
      name_taken: '已經有同類型、同名稱的仲介機構，請換一個名稱。', forbidden: '只有仲介管理者可以編輯機構資料與證書。', not_found: '找不到仲介機構。',
      bad_date: '日期格式不正確。', amount_invalid: '金額與人數必須是 0 以上的整數。', grade_invalid: '評鑑等級只能是 A、B 或 C。', professionals_invalid: '就業服務專業人員資料格式不正確（最多 30 人，每人都要填姓名）。',
      bad_expiry: '到期日格式不正確。', bad_format: '目前只接受 PDF、JPG 與 PNG 文件。', bad_size: '文件大小需介於 1 byte 到 10 MB。',
      limit: '每個仲介機構最多保存 30 份證書，請先刪除不需要的舊文件。', no_key: '文件加密尚未設定，請聯絡系統管理者。', no_file: '請先選擇要上傳的檔案。',
    },
  },
  en: {
    profileTitle: 'Agency profile', profileLead: 'This information belongs to the whole agency. The name and country/region are shown to partner employers and agencies; the contact person, phone, email, address, license number and business ID number are visible only to your agency’s members and system administrators.',
    name: 'Agency name', country: 'Country / region', contactPerson: 'Contact person', phone: 'Phone', email: 'Email', address: 'Address', licenseNumber: 'License number', businessId: 'Business ID number',
    type: 'Agency type', typeTaiwan: 'Taiwan agency', typePhilippines: 'Philippine agency', save: 'Save agency profile', saving: 'Saving…', saved: 'Agency profile saved.',
    viewOnly: 'Only agency administrators can edit the agency profile and certificates; you can view them here. Please ask your agency administrator to make changes.', loading: 'Loading…',
    certTitle: 'Agency certificates', certLead: 'Upload the agency license, business registration certificate and similar documents (PDF, JPG or PNG, up to 10 MB per file). Files are stored encrypted and can be viewed and downloaded only by your agency’s members and system administrators.',
    certNone: 'No certificates have been uploaded yet.', certType: 'Certificate type', expiresOn: 'Expiry date (optional)', note: 'Note (optional)', notePlaceholder: 'For example: license number or issue date',
    upload: 'Upload certificate', uploading: 'Uploading…', uploaded: 'Certificate uploaded.', deleted: 'Certificate deleted.', preview: 'Preview', download: 'Download', remove: 'Delete',
    confirm: name => `Delete “${name}”? This cannot be undone.`, confirmLabel: 'Delete certificate', expires: 'Expires', expired: 'Expired', by: 'Uploaded by', pickFirst: 'Please choose a file to upload first.',
    types: { license: 'Agency license', registration: 'Business registration certificate', guarantee: 'Bank guarantee certificate', professional: 'Employment service professional certificate', recognition: 'Foreign agency recognition certificate', clearance: 'Local labor-law compliance certificate (with translation)', other: 'Other certificate' },
    legalTitleTw: 'Legal qualification details (Taiwan agency)', legalLeadTw: 'Compiled from the Regulations on Permission and Administration of Private Employment Service Institutions. All fields are optional and visible only to your agency’s members and system administrators.',
    legalTitlePh: 'Foreign agency recognition details (Philippine agency)', legalLeadPh: 'Compiled from Article 16 of the Regulations on Permission and Administration of Private Employment Service Institutions. All fields are optional and visible only to your agency’s members and system administrators.',
    licenseIssuedOn: 'License issue date', licenseExpiresOn: 'License expiry date', responsiblePerson: 'Responsible person', managerName: 'Manager',
    paidInCapital: 'Paid-in capital (NT$)', guaranteeAmount: 'Bank guarantee amount (NT$)', evaluationGrade: 'Evaluation grade', gradeNone: 'Not evaluated / not filled in',
    staffCount: 'Number of employees', branches: 'Branches (name and license number)', recognitionNumber: 'Recognition number', recognitionExpiresOn: 'Recognition expiry date (2 years)',
    notarizedOn: 'Local notarization / embassy authentication date', notarizedHint: 'Documents for the recognition application must be notarized locally and authenticated by the Taiwan representative office within 3 months before the application date.',
    professionalsTitle: 'Employment service professionals', professionalName: 'Name', professionalCertNo: 'Certificate number', addProfessional: 'Add professional', removeProfessional: 'Remove',
    warnExpired: 'Expired. Please renew as soon as possible.', warnLicenseSoon: 'Expires within 30 days. The license must be renewed within the 30 days before it expires (Article 25).', warnRecognitionSoon: 'Expires within 30 days. Apply for renewal of recognition within the 30 days before it expires (Article 16).',
    warnProfessionals: (need, have) => `Under Article 6, an agency with this number of employees needs at least ${need} employment service professionals; you have entered ${have}.`,
    legalNoticeTitle: 'Legal basis and disclaimer',
    legalNoticeItems: [
      'Agency qualifications: the license is valid for 2 years and must be renewed within the 30 days before it expires (Article 25). A for-profit agency placing foreign workers needs paid-in capital of at least NT$5 million, plus NT$2 million for each additional branch company (Article 11). It must submit a NT$3 million bank guarantee, which can be reduced at renewal if conditions are met, to a minimum of NT$1 million (Article 14).',
      'Personnel: an agency with 5 or fewer employees needs at least 1 employment service professional, 6 to 10 employees at least 2, and more than 10 employees at least 3, with more added as required (Article 6). Changes in professionals must be reported to the licensing authority within 30 days (Article 23).',
      'Registered items: changes to the agency name, address, capital, responsible person, manager or directors require prior approval (Article 18). Branches must be approved (Articles 10 and 12). Evaluations are graded A, B or C (Article 13-1).',
      'Foreign recruitment agencies: they must be recognized by the central competent authority for 2 years. The application needs the local license with a Chinese translation and proof of no labor-law violations in the past 2 years, notarized locally and authenticated by the Taiwan representative office within 3 months before applying. Renewal must be requested within the 30 days before expiry (Article 16).',
      'When handling cases (Taiwan agencies record these under “Legal records” in the Documents tab): written contracts with employers and with foreign workers (Articles 20 and 21); receipts for fees and retained stubs (Article 4); contracts, receipts, affidavits and similar records kept for 5 years (Article 8); and reporting a worker who is absent for 3 consecutive days or whose whereabouts are unknown, which is an entrusted service with a report form (Articles 3 and 33). Whereabouts-unknown cases between day 31 and 90 after arrival are counted in the ratio check (Article 15). Recruitment permit documents follow the Regulations on the Permission and Administration of the Employment of Foreign Workers.',
    ],
    legalNoticeDisclaimer: 'Source: the Regulations on Permission and Administration of Private Employment Service Institutions in the Laws & Regulations Database of the Republic of China (compiled through 27 November 2026 in the ROC calendar; checked 3 December 2026). The fields and reminders on this page are for your agency’s own management and record-keeping only. They are not a review result from the authorities and are not legal advice. Regulations may change, so check the latest announcements of the Workforce Development Agency, Ministry of Labor and the Laws & Regulations Database for the documents, amounts and deadlines that actually apply.',
    failRead: 'Unable to load the agency profile.', failSave: 'Save failed', failUpload: 'Upload failed', failDelete: 'Delete failed',
    errors: {
      name_required: 'Please enter the agency name.', business_id_invalid: 'The business ID number is not valid (Taiwan agencies use 8 digits).', phone_invalid: 'The phone number may only contain digits, spaces and the symbols + - ( ) # .', email_invalid: 'The email address is not valid.',
      name_taken: 'An agency of the same type and name already exists. Please choose another name.', forbidden: 'Only agency administrators can edit the agency profile and certificates.', not_found: 'Agency not found.',
      bad_date: 'A date is not valid.', amount_invalid: 'Amounts and headcounts must be whole numbers of 0 or more.', grade_invalid: 'The evaluation grade must be A, B or C.', professionals_invalid: 'The professionals list is not valid (up to 30 people, and each needs a name).',
      bad_expiry: 'The expiry date is not valid.', bad_format: 'Only PDF, JPG and PNG files are accepted.', bad_size: 'The file must be between 1 byte and 10 MB.',
      limit: 'Each agency can keep up to 30 certificates. Please delete old files you no longer need.', no_key: 'File encryption is not set up yet. Please contact a system administrator.', no_file: 'Please choose a file to upload first.',
    },
  },
};

const sizeText = bytes => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
const toForm = ({ agency, profile }) => ({
  name: agency.name || '', country: agency.country || '', contactPerson: profile.contact_person || '', phone: profile.phone || '',
  email: profile.email || '', address: profile.address || '', licenseNumber: profile.license_number || '', businessId: profile.business_id || '',
  licenseIssuedOn: profile.license_issued_on || '', licenseExpiresOn: profile.license_expires_on || '', responsiblePerson: profile.responsible_person || '', managerName: profile.manager_name || '',
  paidInCapital: profile.paid_in_capital ?? '', guaranteeAmount: profile.guarantee_amount ?? '', staffCount: profile.staff_count ?? '', evaluationGrade: profile.evaluation_grade || '',
  branches: profile.branches || '', recognitionNumber: profile.recognition_number || '', recognitionExpiresOn: profile.recognition_expires_on || '', notarizedOn: profile.notarized_on || '',
  professionals: (profile.professionals || []).map(row => ({ name: row.name || '', certificateNo: row.certificateNo || '' })),
});
const EMPTY_DRAFT = { certType: 'license', expiresOn: '', note: '', file: null, pickerKey: 0 };

// agencyId：系統管理者指定要看／編輯哪一間仲介；仲介管理者自己用時不用給（由登入身分決定）。
export default function HrAgencyProfile({ onSaved, agencyId = null }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const errorOf = json => t.errors[json?.code] || json?.error;

  // resetForm：只有第一次讀取與儲存成功後才用伺服器資料覆蓋表單，避免上傳證書時蓋掉還沒儲存的修改。
  const load = useCallback(async resetForm => {
    try {
      const response = await fetch(`/api/hr/agency-profile${agencyId ? `?agencyId=${encodeURIComponent(agencyId)}` : ''}`, { cache: 'no-store' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorOf(json) || t.failRead);
      setData(json);
      if (resetForm) setForm(toForm(json));
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, agencyId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
  useEffect(() => { void load(true); }, [load]);

  const setField = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const canManage = !!data?.canManage;

  async function save(event) {
    event.preventDefault();
    setSaving(true); setMessage(null);
    try {
      const response = await fetch('/api/hr/agency-profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(agencyId ? { ...form, agencyId } : form) });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorOf(json) || t.failSave);
      setData(json); setForm(toForm(json));
      setMessage({ type: 'success', text: t.saved });
      if (onSaved) await onSaved();
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  }

  async function upload() {
    if (!draft.file) { setMessage({ type: 'error', text: t.pickFirst }); return; }
    setBusyId('upload'); setMessage(null);
    try {
      const body = new FormData();
      if (agencyId) body.set('agencyId', String(agencyId));
      body.set('certType', draft.certType); body.set('expiresOn', draft.expiresOn); body.set('note', draft.note); body.set('file', draft.file);
      const response = await fetch('/api/hr/agency-certificates', { method: 'POST', body });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorOf(json) || t.failUpload);
      setDraft(current => ({ ...EMPTY_DRAFT, certType: current.certType, pickerKey: current.pickerKey + 1 }));
      await load(false);
      setMessage({ type: 'success', text: t.uploaded });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setBusyId(null); }
  }

  async function remove(cert) {
    if (!(await hrConfirm(t.confirm(cert.original_filename), { lang, confirmLabel: t.confirmLabel }))) return;
    setBusyId(`d${cert.id}`); setMessage(null);
    try {
      const response = await fetch(`/api/hr/agency-certificates?id=${encodeURIComponent(cert.id)}${agencyId ? `&agencyId=${encodeURIComponent(agencyId)}` : ''}`, { method: 'DELETE' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorOf(json) || t.failDelete);
      await load(false);
      setMessage({ type: 'success', text: t.deleted });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setBusyId(null); }
  }

  const feedback = message && <p className={message.type === 'error' ? 'hr-request-error' : 'hr-request-success'} style={{ maxWidth: 'none', margin: '0 0 16px' }} role={message.type === 'error' ? 'alert' : 'status'}>{message.text}</p>;
  if (!data || !form) return <section className="hr-member-card"><h2>{t.profileTitle}</h2>{message ? feedback : <p>{t.loading}</p>}</section>;

  const typeText = data.agency.agency_type === 'philippines' ? t.typePhilippines : t.typeTaiwan;
  const field = (key, label, extra = {}) => <label className={`${styles.field}${extra.wide ? ` ${styles.wide}` : ''}`}><span>{label}</span>
    <input type={extra.type || 'text'} inputMode={extra.type === 'number' ? 'numeric' : undefined} min={extra.type === 'number' ? 0 : undefined} value={form[key]} maxLength={extra.max} disabled={!canManage || saving} onChange={event => setField(key, event.target.value)} />{extra.warn && <small className={styles.warnText}>{extra.warn}</small>}{extra.hint && <small className={styles.hintText}>{extra.hint}</small>}</label>;
  const isTaiwan = data.agency.agency_type !== 'philippines';
  const expiryWarning = (value, soonText) => { const state = legalExpiryState(value); return state === 'expired' ? t.warnExpired : state === 'soon' ? soonText : ''; };
  const needProfessionals = minProfessionalsRequired(form.staffCount);
  const professionalsShort = isTaiwan && needProfessionals !== null && form.professionals.length < needProfessionals;
  const setProfessional = (index, key, value) => setForm(current => ({ ...current, professionals: current.professionals.map((row, i) => i === index ? { ...row, [key]: value } : row) }));
  const addProfessional = () => setForm(current => current.professionals.length >= AGENCY_PROFESSIONAL_LIMIT ? current : { ...current, professionals: [...current.professionals, { name: '', certificateNo: '' }] });
  const removeProfessional = index => setForm(current => ({ ...current, professionals: current.professionals.filter((_, i) => i !== index) }));

  return <>
    <section className="hr-member-card">
      <h2>{t.profileTitle}</h2>
      <p>{t.profileLead}</p>
      {!canManage && <p className={styles.notice}>{t.viewOnly}</p>}
      {feedback}
      <form onSubmit={save}>
        <div className={styles.grid}>
          {field('name', t.name, { max: 160 })}
          <label className={styles.field}><span>{t.type}</span><input type="text" value={typeText} disabled readOnly /></label>
          {field('country', t.country, { max: 80 })}
          {field('licenseNumber', t.licenseNumber, { max: 80 })}
          {field('businessId', t.businessId, { max: 40 })}
          {field('contactPerson', t.contactPerson, { max: 80 })}
          {field('phone', t.phone, { max: 40, type: 'tel' })}
          {field('email', t.email, { max: 254, type: 'email' })}
          {field('address', t.address, { max: 300, wide: true })}
        </div>
        <h3 className={styles.subTitle}>{isTaiwan ? t.legalTitleTw : t.legalTitlePh}</h3>
        <p className={styles.subLead}>{isTaiwan ? t.legalLeadTw : t.legalLeadPh}</p>
        {isTaiwan ? <>
          <div className={styles.grid}>
            {field('licenseIssuedOn', t.licenseIssuedOn, { type: 'date' })}
            {field('licenseExpiresOn', t.licenseExpiresOn, { type: 'date', warn: expiryWarning(form.licenseExpiresOn, t.warnLicenseSoon) })}
            {field('responsiblePerson', t.responsiblePerson, { max: 80 })}
            {field('managerName', t.managerName, { max: 80 })}
            {field('paidInCapital', t.paidInCapital, { type: 'number' })}
            {field('guaranteeAmount', t.guaranteeAmount, { type: 'number' })}
            {field('staffCount', t.staffCount, { type: 'number' })}
            <label className={styles.field}><span>{t.evaluationGrade}</span>
              <select value={form.evaluationGrade} disabled={!canManage || saving} onChange={event => setField('evaluationGrade', event.target.value)}>
                <option value="">{t.gradeNone}</option>
                {AGENCY_EVALUATION_GRADES.map(grade => <option key={grade} value={grade}>{grade}</option>)}
              </select></label>
            {field('branches', t.branches, { max: 1000, wide: true })}
          </div>
          <h4 className={styles.subTitle}>{t.professionalsTitle}</h4>
          {professionalsShort && <p className={styles.notice}>{t.warnProfessionals(needProfessionals, form.professionals.length)}</p>}
          {form.professionals.map((row, index) => <div className={styles.professionalRow} key={index}>
            <label className={styles.field}><span>{t.professionalName}</span><input type="text" maxLength={80} value={row.name} disabled={!canManage || saving} onChange={event => setProfessional(index, 'name', event.target.value)} /></label>
            <label className={styles.field}><span>{t.professionalCertNo}</span><input type="text" maxLength={80} value={row.certificateNo} disabled={!canManage || saving} onChange={event => setProfessional(index, 'certificateNo', event.target.value)} /></label>
            {canManage && <button type="button" className={styles.dangerInline} disabled={saving} onClick={() => removeProfessional(index)}>{t.removeProfessional}</button>}
          </div>)}
          {canManage && <div className={styles.formActions} style={{ justifyContent: 'flex-start', marginTop: 8 }}><button type="button" disabled={saving || form.professionals.length >= AGENCY_PROFESSIONAL_LIMIT} onClick={addProfessional}>{t.addProfessional}</button></div>}
        </> : <div className={styles.grid}>
          {field('recognitionNumber', t.recognitionNumber, { max: 80 })}
          {field('recognitionExpiresOn', t.recognitionExpiresOn, { type: 'date', warn: expiryWarning(form.recognitionExpiresOn, t.warnRecognitionSoon) })}
          {field('notarizedOn', t.notarizedOn, { type: 'date', hint: t.notarizedHint })}
        </div>}
        {canManage && <div className={styles.formActions}><button type="submit" disabled={saving || !form.name.trim()}>{saving ? t.saving : t.save}</button></div>}
      </form>
    </section>

    <section className="hr-member-card">
      <h2>{t.certTitle}</h2>
      <p>{t.certLead}</p>
      {data.certificates.length ? <ul className={styles.list}>{data.certificates.map(cert => {
        const previewable = /^(application\/pdf|image\/(png|jpeg))$/i.test(cert.content_type);
        const expired = isCertificateExpired(cert.expires_on);
        const typeLabel = AGENCY_CERTIFICATE_TYPES[cert.cert_type] ? t.types[cert.cert_type] : t.types.other;
        return <li className={styles.item} key={cert.id}>
          <span className={styles.itemMain}>
            <strong><span className={styles.badge}>{typeLabel}</span>{cert.original_filename}{expired && <span className={`${styles.badge} ${styles.badgeWarn}`}>{t.expired}</span>}</strong>
            <small>{sizeText(cert.size_bytes)} · {new Date(cert.created_at).toLocaleDateString(localeFor(lang))}{cert.expires_on ? ` · ${t.expires}：${cert.expires_on}` : ''}{cert.uploaded_by ? ` · ${t.by}：${cert.uploaded_by}` : ''}</small>
            {cert.note && <small>{cert.note}</small>}
          </span>
          <span className={styles.actions}>
            {previewable && <a href={`/api/hr/agency-certificates/${cert.id}?preview=1`} target="_blank" rel="noreferrer">{t.preview}</a>}
            <a href={`/api/hr/agency-certificates/${cert.id}`}>{t.download}</a>
            {canManage && <button type="button" className={styles.danger} disabled={busyId === `d${cert.id}`} onClick={() => void remove(cert)}>{t.remove}</button>}
          </span>
        </li>;
      })}</ul> : <p>{t.certNone}</p>}
      {canManage && <div className={styles.upload}>
        <label className={styles.field}><span>{t.certType}</span>
          <select value={draft.certType} disabled={busyId === 'upload'} onChange={event => setDraft(current => ({ ...current, certType: event.target.value }))}>
            {(AGENCY_CERTIFICATE_TYPES_BY_AGENCY[data.agency.agency_type] || AGENCY_CERTIFICATE_TYPES_BY_AGENCY.taiwan).map(key => <option key={key} value={key}>{t.types[key]}</option>)}
          </select></label>
        <label className={styles.field}><span>{t.expiresOn}</span><input type="date" value={draft.expiresOn} disabled={busyId === 'upload'} onChange={event => setDraft(current => ({ ...current, expiresOn: event.target.value }))} /></label>
        <label className={`${styles.field} ${styles.wide}`}><span>{t.note}</span><input type="text" maxLength={500} placeholder={t.notePlaceholder} value={draft.note} disabled={busyId === 'upload'} onChange={event => setDraft(current => ({ ...current, note: event.target.value }))} /></label>
        <div className={`${styles.uploadRow} ${styles.wide}`}>
          <HrFilePicker key={draft.pickerKey} accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg" disabled={busyId === 'upload'} onChange={event => { const file = event.currentTarget.files?.[0] || null; setDraft(current => ({ ...current, file })); }} />
          <button type="button" disabled={busyId === 'upload' || !draft.file} onClick={() => void upload()}>{busyId === 'upload' ? t.uploading : t.upload}</button>
        </div>
      </div>}
    </section>

    <section className="hr-member-card" aria-labelledby="agency-legal-notice">
      <h2 id="agency-legal-notice">{t.legalNoticeTitle}</h2>
      <ul className={styles.legalList}>{t.legalNoticeItems.map(item => <li key={item}>{item}</li>)}</ul>
      <p className={styles.legalDisclaimer}>{t.legalNoticeDisclaimer}</p>
    </section>
  </>;
}
