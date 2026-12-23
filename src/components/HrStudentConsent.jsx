"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import {
  CONSENT_SECTIONS, CONSENT_TEXT, COURSE_LABELS, COURSE_OPTIONS, FORM_CODE, FORM_EFFECTIVE_DATE, FORM_VERSION, GENDERS, isSignatureImage, normalizeSignatureImage, sameName, taipeiToday,
} from '@/lib/hr-student-consent';
import { downloadConsentPdf } from '@/lib/hr-student-consent-pdf-client';
import styles from './HrStudentConsent.module.css';

// 學員報名及同意書（KLC-CLT-001）：工作者在自己的「訓練課程」分頁填寫並手寫簽名。簽署後內容不能修改。
// 表單內文固定中英對照（和紙本一致）；按鈕與提示依語言顯示，伺服器錯誤依 code 對應 COPY.errors。
const COPY = {
  zh: {
    title: '學員報名及同意書', docNo: '文件編號', version: '版本', effective: '生效日期',
    intro: '請填寫資料、閱讀全部內容並簽名。簽署後內容不能修改，請確認資料正確。',
    loading: '讀取中…', failRead: '無法讀取同意書。',
    signedTitle: '您已簽署學員報名及同意書', signedNote: '提醒：簽署同意書不等於已報名，報名仍由訓練中心確認安排。', signedOn: '簽署時間', viewDocument: '查看已簽署的內容', hideDocument: '收合', downloadPdf: '下載同意書 PDF 副本',
    noticeTitle: '請簽署學員報名及同意書', noticeText: '開始中文語言訓練課程前，請先完成學員報名及同意書。簽署同意書不等於已報名，報名仍由訓練中心確認安排。', noticeAction: '前往簽署',
    sectionInfo: '1. 學員基本資料', sectionSignature: '6. 簽名',
    fullName: '姓名（與護照相同）', passportNo: '護照號碼／居留證號碼', gender: '性別', male: '男', female: '女', birthDate: '出生日期', mobile: '手機號碼', email: '電子郵件（選填）',
    address: '地址', emergencyName: '緊急聯絡人', emergencyPhone: '緊急聯絡電話', course: '課程類別', courseOther: '其他課程類別',
    agree: '我已閱讀並同意以上內容', signatureName: '簽名姓名（打字，須與姓名一致）', signaturePad: '請在下方手寫簽名', clear: '清除簽名', submit: '簽署並送出', submitting: '送出中…',
    signedAs: '簽名', signedDate: '日期', close: '關閉', worker: '工作者', empty: '尚未簽署。',
    success: '同意書已簽署。',
    errors: {
      forbidden: '只有工作者本人可以簽署同意書。', bad_body: '請求內容不正確。', bad_name: '請填寫姓名（與護照相同）。',
      bad_passport: '請填寫護照號碼或居留證號碼（只能有英文字母、數字、空格與連字號）。', bad_gender: '請選擇性別。', bad_birth_date: '出生日期不正確，請使用 YYYY-MM-DD，且不能晚於今天。',
      bad_mobile: '請填寫手機號碼。', bad_email: '電子郵件格式不正確。', bad_address: '請填寫地址。', bad_emergency_name: '請填寫緊急聯絡人。', bad_emergency_phone: '請填寫緊急聯絡電話。',
      bad_course: '請至少選擇一個課程類別。', bad_course_other: '選擇「其他」時，請寫下課程類別。', not_accepted: '請勾選所有同意事項。', bad_signature_name: '簽名姓名要和上方姓名一致。',
      bad_signature: '請在簽名欄手寫簽名。', already_signed: '您已經簽署過這一版同意書，內容不能再修改。', worker_not_found: '找不到工作者資料。', not_found: '找不到這份同意書。',
      server: '操作失敗，請稍後再試。', origin: '請從本站提交資料。',
    },
  },
  en: {
    title: 'Student Registration and Consent Form', docNo: 'Document No.', version: 'Version', effective: 'Effective date',
    intro: 'Fill in your details, read everything and sign. The form cannot be changed after you sign, so please check it is correct.',
    loading: 'Loading…', failRead: 'Unable to load the consent form.',
    signedTitle: 'You have signed the Student Registration and Consent Form', signedNote: 'Note: signing the consent form does not mean you are enrolled — enrollment is confirmed and arranged by the training center.', signedOn: 'Signed on', viewDocument: 'View the signed form', hideDocument: 'Hide', downloadPdf: 'Download a PDF copy of the consent form',
    noticeTitle: 'Please sign the Student Registration and Consent Form', noticeText: 'Before the Chinese Language Training Program starts, please complete the Student Registration and Consent Form. Signing it does not mean you are enrolled — enrollment is confirmed and arranged by the training center.', noticeAction: 'Go and sign',
    sectionInfo: '1. Student Information', sectionSignature: '6. Signature',
    fullName: 'Full name (as in passport)', passportNo: 'Passport No. / ARC No.', gender: 'Gender', male: 'Male', female: 'Female', birthDate: 'Date of birth', mobile: 'Mobile number', email: 'Email address (optional)',
    address: 'Address', emergencyName: 'Emergency contact person', emergencyPhone: 'Emergency contact number', course: 'Course', courseOther: 'Other course',
    agree: 'I have read and agree to the above', signatureName: 'Signature name (type it; must match your full name)', signaturePad: 'Sign with your finger or mouse below', clear: 'Clear signature', submit: 'Sign and submit', submitting: 'Submitting…',
    signedAs: 'Signature', signedDate: 'Date', close: 'Close', worker: 'Worker', empty: 'Not signed yet.',
    success: 'The consent form has been signed.',
    errors: {
      forbidden: 'Only the worker can sign this consent form.', bad_body: 'The request is not valid.', bad_name: 'Please enter your full name as in your passport.',
      bad_passport: 'Please enter your passport or ARC number (letters, numbers, spaces and hyphens only).', bad_gender: 'Please select your gender.', bad_birth_date: 'The date of birth is not valid. Use YYYY-MM-DD, and it cannot be in the future.',
      bad_mobile: 'Please enter your mobile number.', bad_email: 'The email address is not valid.', bad_address: 'Please enter your address.', bad_emergency_name: 'Please enter an emergency contact person.', bad_emergency_phone: 'Please enter an emergency contact number.',
      bad_course: 'Please select at least one course.', bad_course_other: 'When you select "Other", please write the course.', not_accepted: 'Please tick every agreement box.', bad_signature_name: 'The signature name must match your full name above.',
      bad_signature: 'Please sign in the signature box.', already_signed: 'You have already signed this version of the form, and it cannot be changed.', worker_not_found: 'Worker record not found.', not_found: 'Consent form not found.',
      server: 'Something went wrong. Please try again later.', origin: 'Please submit from this site.',
    },
  },
};

const bi = text => <><span>{text.en}</span><small className={styles.zh}>{text.zh}</small></>;
const formatDate = value => { const date = new Date(value); return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }).replaceAll('-', '/'); };

function Header({ t }) {
  return <div className={styles.docHead}>
    <strong>{t.title}</strong>
    <small>{t.docNo}: {FORM_CODE} · {t.version}: {FORM_VERSION} · {t.effective}: {FORM_EFFECTIVE_DATE}</small>
  </div>;
}

// 表單內文（第 2 到 5 區）：中英對照，每區結尾可放勾選。
function SectionBody({ id }) {
  const section = CONSENT_TEXT[id];
  return <div className={styles.sectionText}>
    {section.lead && <p>{bi(section.lead)}</p>}
    {section.paragraphs?.map((paragraph, index) => <p key={index}>{bi(paragraph)}</p>)}
    {section.items && <ol>{section.items.map((item, index) => <li key={index}>{bi(item)}</li>)}</ol>}
    {section.numbered?.map(item => <div key={item.number} className={styles.numbered}><strong>{item.number}. {item.title.en} {item.title.zh}</strong><p>{bi(item)}</p></div>)}
  </div>;
}

// 手寫簽名板（滑鼠或手指）。只有真的畫過才會產生圖。
function SignaturePad({ onChange, clearLabel, hint }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const drawn = useRef(false);
  const point = event => {
    const canvas = canvasRef.current; const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * (canvas.width / rect.width), y: (event.clientY - rect.top) * (canvas.height / rect.height) };
  };
  const start = event => {
    event.preventDefault(); canvasRef.current.setPointerCapture?.(event.pointerId);
    const context = canvasRef.current.getContext('2d'); const { x, y } = point(event);
    drawing.current = true; context.lineWidth = 3; context.lineCap = 'round'; context.lineJoin = 'round'; context.strokeStyle = '#111'; context.beginPath(); context.moveTo(x, y);
  };
  const move = event => {
    if (!drawing.current) return;
    event.preventDefault();
    const context = canvasRef.current.getContext('2d'); const { x, y } = point(event);
    context.lineTo(x, y); context.stroke(); drawn.current = true;
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    if (drawn.current) onChange(canvasRef.current.toDataURL('image/png'));
  };
  const clear = () => {
    const canvas = canvasRef.current; canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height); drawn.current = false; onChange('');
  };
  return <div className={styles.pad}>
    <p className={styles.padHint}>{hint}</p>
    <canvas ref={canvasRef} width={600} height={200} className={styles.canvas} onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerLeave={end} onPointerCancel={end} aria-label={hint} />
    <button type="button" className={styles.linkButton} onClick={clear}>{clearLabel}</button>
  </div>;
}

// 已簽署的同意書（唯讀）：工作者自己查看、管理者與訓練中心檢視。
export function ConsentDocument({ record, t }) {
  const data = record.data || {};
  const rows = [
    [bi({ en: 'Full Name (as in passport)', zh: '姓名（與護照相同）' }), data.fullName],
    [bi({ en: 'Passport No. / ARC No.', zh: '護照號碼／居留證號碼' }), data.passportNo],
    [bi({ en: 'Gender', zh: '性別' }), data.gender === 'male' ? 'Male 男' : data.gender === 'female' ? 'Female 女' : ''],
    [bi({ en: 'Date of Birth', zh: '出生日期' }), data.birthDate],
    [bi({ en: 'Mobile Number', zh: '手機號碼' }), data.mobile],
    [bi({ en: 'Email Address', zh: '電子郵件' }), data.email],
    [bi({ en: 'Address', zh: '地址' }), data.address],
    [bi({ en: 'Emergency Contact Person', zh: '緊急聯絡人' }), data.emergencyName],
    [bi({ en: 'Emergency Contact Number', zh: '緊急聯絡電話' }), data.emergencyPhone],
    [bi({ en: 'Course', zh: '課程類別' }), (data.courses || []).map(key => `${COURSE_LABELS[key]?.en || key} ${COURSE_LABELS[key]?.zh || ''}`.trim() + (key === 'other' && data.courseOther ? `: ${data.courseOther}` : '')).join('；')],
  ];
  return <div className={styles.document}>
    <Header t={t} />
    <table className={styles.infoTable}><tbody>{rows.map(([label, value], index) => <tr key={index}><th>{label}</th><td>{value || '—'}</td></tr>)}</tbody></table>
    {CONSENT_SECTIONS.map((id, index) => <div key={id} className={styles.docSection}>
      <h4>{index + 2}. {CONSENT_TEXT[id].title.en} {CONSENT_TEXT[id].title.zh}</h4>
      <SectionBody id={id} />
      <p className={styles.accepted}>✔ {t.agree}</p>
    </div>)}
    <div className={styles.docSection}>
      <h4>6. Signature 簽署</h4>
      <p>{bi(CONSENT_TEXT.signature)}</p>
      <div className={styles.signedBlock}>
        <div><small>{t.signedAs}</small><strong>{record.signature_name}</strong>{normalizeSignatureImage(record.signature_image) && <img src={normalizeSignatureImage(record.signature_image)} alt={record.signature_name} className={styles.signatureImage} onError={event => { event.currentTarget.style.display = 'none'; }} />}</div>
        <div><small>{t.signedDate}</small><strong>{formatDate(record.signed_at)}</strong></div>
      </div>
    </div>
  </div>;
}

// 工作者首頁的提醒：尚未簽署時顯示，按下去到「訓練課程」分頁。
export function HrStudentConsentNotice({ onOpen }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [pending, setPending] = useState(false);
  useEffect(() => { fetch('/api/hr/student-consent', { cache: 'no-store' }).then(response => response.json()).then(json => setPending(Boolean(json?.canSign))).catch(() => {}); }, []);
  if (!pending) return null;
  return <section className="hr-member-card" role="status">
    <h2>{t.noticeTitle}</h2>
    <p>{t.noticeText}</p>
    <p><button type="button" className="table-action" onClick={onOpen}>{t.noticeAction}</button></p>
  </section>;
}

// 管理者／訓練中心檢視某位工作者的已簽署同意書（唯讀）。
export function HrStudentConsentViewer({ workerId, workerName, onClose }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [state, setState] = useState({ loading: true, record: null, error: '' });
  const dialogRef = useRef(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/hr/student-consent?workerId=${encodeURIComponent(workerId)}`, { cache: 'no-store' })
      .then(async response => { const json = await response.json().catch(() => ({})); if (!response.ok) throw new Error(t.errors[json.code] || json.error || t.failRead); return json; })
      .then(json => { if (!cancelled) setState({ loading: false, record: json.record, error: '' }); })
      .catch(error => { if (!cancelled) setState({ loading: false, record: null, error: error.message }); });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workerId]);
  useEffect(() => { dialogRef.current?.focus(); }, []);
  return <div className={styles.overlay} role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={styles.dialog} role="dialog" aria-modal="true" aria-label={t.title} tabIndex={-1} ref={dialogRef} onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
      <div className={styles.dialogBar}><strong>{t.worker}: {workerName}</strong><button type="button" className={styles.smallButton} onClick={onClose}>{t.close}</button></div>
      {state.loading ? <p>{t.loading}</p> : state.error ? <p className={styles.error} role="alert">{state.error}</p> : state.record ? <ConsentDocument record={state.record} t={t} /> : <p>{t.empty}</p>}
    </div>
  </div>;
}

const blankForm = prefill => ({
  fullName: prefill?.fullName || '', passportNo: prefill?.passportNo || '', gender: prefill?.gender || '', birthDate: prefill?.birthDate || '', mobile: prefill?.mobile || '', email: prefill?.email || '',
  address: prefill?.address || '', emergencyName: prefill?.emergencyName || '', emergencyPhone: prefill?.emergencyPhone || '', courses: prefill?.courses || [], courseOther: prefill?.courseOther || '',
  accepted: { declaration: false, consent: false, privacy: false, additional: false }, signatureName: prefill?.signatureName || prefill?.fullName || '', signatureImage: '',
});

// 工作者頁面（今日任務之下的提醒卡，不擋任何流程）：
// 尚未簽署時先收合成提醒卡，點「前往簽署」才展開表單；已簽署時只剩一行，可展開查看內容。
export default function HrStudentConsent() {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [openForm, setOpenForm] = useState(false);
  const [state, setState] = useState({ loading: true, record: null, canSign: false, error: '' });
  const [form, setForm] = useState(() => blankForm(null));
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);
  const [showDocument, setShowDocument] = useState(false);
  const [padKey, setPadKey] = useState(0);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/hr/student-consent', { cache: 'no-store' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(t.errors[json.code] || json.error || t.failRead);
      setState({ loading: false, record: json.record, canSign: Boolean(json.canSign), error: '' });
      if (json.prefill) setForm(blankForm(json.prefill));
    } catch (error) { setState({ loading: false, record: null, canSign: false, error: error.message }); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與伺服器資料同步（掛載時載入）
  useEffect(() => { void load(); }, [load]);

  const set = patch => setForm(current => ({ ...current, ...patch }));
  const toggleCourse = key => set({ courses: form.courses.includes(key) ? form.courses.filter(item => item !== key) : [...form.courses, key] });

  async function submit(event) {
    event.preventDefault();
    setMessage(null);
    if (!isSignatureImage(form.signatureImage)) { setMessage({ type: 'error', text: t.errors.bad_signature }); return; }
    if (!sameName(form.signatureName, form.fullName)) { setMessage({ type: 'error', text: t.errors.bad_signature_name }); return; }
    setSaving(true);
    try {
      const response = await fetch('/api/hr/student-consent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, lang }) });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(t.errors[json.code] || json.error || t.errors.server);
      await load();
      setMessage({ type: 'success', text: t.success });
    } catch (error) { setMessage({ type: 'error', text: error.message }); setPadKey(key => key + 1); set({ signatureImage: '' }); }
    finally { setSaving(false); }
  }

  if (state.loading) return <section className="hr-member-card"><h2>{t.title}</h2><p>{t.loading}</p></section>;
  if (state.error) return <section className="hr-member-card"><h2>{t.title}</h2><p className={styles.error} role="alert">{state.error}</p></section>;

  if (state.record) {
    return <section className="hr-member-card">
      <p className={styles.signedBanner}>✔ {t.signedTitle}（{t.signedOn}: {formatDate(state.record.signed_at)}）{message ? ` ${message.text}` : ''} {t.signedNote} <button type="button" className="table-action" onClick={() => setShowDocument(open => !open)}>{showDocument ? t.hideDocument : t.viewDocument}</button> <button type="button" className="table-action" onClick={() => void downloadConsentPdf(state.record)}>{t.downloadPdf}</button></p>
      {showDocument && <ConsentDocument record={state.record} t={t} />}
    </section>;
  }

  if (!openForm) {
    return <section className="hr-member-card" role="status">
      <h2>{t.noticeTitle}</h2>
      <p>{t.noticeText}</p>
      <p><button type="button" className="table-action" onClick={() => setOpenForm(true)}>{t.noticeAction}</button></p>
    </section>;
  }

  const today = taipeiToday();
  return <section className="hr-member-card">
    <h2>{t.title}</h2>
    <p><button type="button" className="table-action" onClick={() => setOpenForm(false)}>{t.hideDocument}</button></p>
    <Header t={t} />
    <p className={styles.intro}>{t.intro}</p>
    {message && <p className={message.type === 'error' ? styles.error : styles.success} role={message.type === 'error' ? 'alert' : 'status'}>{message.text}</p>}
    <form onSubmit={submit} className={styles.form}>
      <h3>{t.sectionInfo}</h3>
      <div className={styles.grid}>
        <label className={`${styles.field} ${styles.wide}`}>{t.fullName}<input value={form.fullName} maxLength={100} required onChange={event => set(form.signatureName === form.fullName ? { fullName: event.target.value, signatureName: event.target.value } : { fullName: event.target.value })} /></label>
        <label className={styles.field}>{t.passportNo}<input value={form.passportNo} maxLength={40} required onChange={event => set({ passportNo: event.target.value })} /></label>
        <label className={styles.field}>{t.gender}<select value={form.gender} required onChange={event => set({ gender: event.target.value })}><option value="" />{GENDERS.map(key => <option key={key} value={key}>{t[key]}</option>)}</select></label>
        <label className={styles.field}>{t.birthDate}<input type="date" max={today} value={form.birthDate} required onChange={event => set({ birthDate: event.target.value })} /></label>
        <label className={styles.field}>{t.mobile}<input type="tel" value={form.mobile} maxLength={30} required onChange={event => set({ mobile: event.target.value })} /></label>
        <label className={styles.field}>{t.email}<input type="email" value={form.email} maxLength={254} onChange={event => set({ email: event.target.value })} /></label>
        <label className={`${styles.field} ${styles.wide}`}>{t.address}<input value={form.address} maxLength={300} required onChange={event => set({ address: event.target.value })} /></label>
        <label className={styles.field}>{t.emergencyName}<input value={form.emergencyName} maxLength={100} required onChange={event => set({ emergencyName: event.target.value })} /></label>
        <label className={styles.field}>{t.emergencyPhone}<input type="tel" value={form.emergencyPhone} maxLength={30} required onChange={event => set({ emergencyPhone: event.target.value })} /></label>
      </div>
      <fieldset className={styles.courses}><legend>{t.course}</legend>
        {COURSE_OPTIONS.map(key => <label key={key} className={styles.check}><input type="checkbox" checked={form.courses.includes(key)} onChange={() => toggleCourse(key)} />{bi(COURSE_LABELS[key])}</label>)}
        {form.courses.includes('other') && <label className={styles.field}>{t.courseOther}<input value={form.courseOther} maxLength={60} onChange={event => set({ courseOther: event.target.value })} /></label>}
      </fieldset>

      {CONSENT_SECTIONS.map((id, index) => <div key={id} className={styles.formSection}>
        <h3>{index + 2}. {CONSENT_TEXT[id].title.en} <small className={styles.zh}>{CONSENT_TEXT[id].title.zh}</small></h3>
        <SectionBody id={id} />
        <label className={styles.check}><input type="checkbox" checked={form.accepted[id]} onChange={event => set({ accepted: { ...form.accepted, [id]: event.target.checked } })} /><strong>{t.agree}</strong></label>
      </div>)}

      <div className={styles.formSection}>
        <h3>{t.sectionSignature}</h3>
        <p>{bi(CONSENT_TEXT.signature)}</p>
        <label className={styles.field}>{t.signatureName}<input value={form.signatureName} maxLength={100} required onChange={event => set({ signatureName: event.target.value })} /></label>
        <SignaturePad key={padKey} hint={t.signaturePad} clearLabel={t.clear} onChange={signatureImage => set({ signatureImage })} />
      </div>
      <div className={styles.actions}><button type="submit" disabled={saving}>{saving ? t.submitting : t.submit}</button></div>
    </form>
  </section>;
}
