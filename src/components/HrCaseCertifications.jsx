"use client";

// 案件必備證照（例如 Caregiving NC2）唯讀投影＋寫個人取證紀錄入口
// （訓練中心第二輪第 14 項）：案件列狀態一律讀個人取證紀錄
// （hr_tc_certification_records，GET 已投影），這裡不再有直接改案件狀態的下拉；
// 有權限者（管理員／仲介，與舊下拉相同）改的是個人紀錄：狀態、實際發證日期、
// 證書編號，儲存後投影回所有未結案案件。仲介成員端與管理員代入版共用同一元件，
// 權限由後端 PATCH type:'certification' 依登入身分驗證，不放寬。
import { useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { pickLang } from '@/lib/language';

const SOURCE_TEXT = {
  batch: ['批次', 'Batch', 'Batch'],
  backfill_batch: ['批次（舊資料）', 'Batch (legacy)', 'Batch (luma)'],
  cav_document: ['CAV 文件', 'CAV document', 'Dokumento ng CAV'],
  backfill_cav: ['CAV 文件（舊資料）', 'CAV document (legacy)', 'Dokumento ng CAV (luma)'],
  manual: ['手動標記', 'Manual', 'Manwal'],
  backfill_manual: ['手動標記（舊資料）', 'Manual (legacy)', 'Manwal (luma)'],
  case_certification: ['案件入口手動標記', 'Marked from case', 'Manwal mula sa kaso'],
  backfill_case: ['案件必備證照（舊資料）', 'Case requirement (legacy)', 'Kinakailangan ng kaso (luma)'],
};

export default function HrCaseCertifications({ cases = [], certifications = [], canUpdate = false, onChanged, onError, onMessage }) {
  const { lang } = useLanguage();
  const [drafts, setDrafts] = useState({});
  const [savingId, setSavingId] = useState(null);
  const labels = {
    not_started: pickLang(lang, '未開始', 'Not started', 'Hindi pa nagsisimula'),
    training: pickLang(lang, '訓練中', 'In training', 'Nagsasanay'),
    assessment: pickLang(lang, '考照中', 'Taking the exam', 'Sumasailalim sa pagsusulit'),
    obtained: pickLang(lang, '已取得', 'Obtained', 'Nakuha na'),
  };
  const shownCases = cases.filter(caseItem =>
    certifications.some(cert => Number(cert.case_id) === Number(caseItem.id)));
  if (!shownCases.length) return null;

  const draftOf = cert => drafts[cert.id] || {
    status: cert.status,
    issuedDate: cert.certification_issued_date || '',
    certificateNo: cert.certification_certificate_no || '',
  };
  const setDraft = (cert, patch) =>
    setDrafts(current => ({ ...current, [cert.id]: { ...draftOf(cert), ...patch } }));

  async function save(cert) {
    const draft = draftOf(cert);
    setSavingId(cert.id);
    try {
      const response = await fetch('/api/hr', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'certification', id: cert.id, status: draft.status,
          targetDate: cert.target_date ? String(cert.target_date).slice(0, 10) : '',
          note: cert.note || '',
          issuedDate: draft.status === 'obtained' ? draft.issuedDate : '',
          certificateNo: draft.certificateNo,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || pickLang(lang, '更新取證紀錄失敗', 'Failed to update certification record', 'Hindi na-update ang rekord ng sertipikasyon'));
      onMessage?.(pickLang(lang, '個人取證紀錄已更新，案件狀態已同步。', 'Personal certification record updated; case status synced.', 'Na-update ang personal na rekord; naka-sync ang status ng kaso.'));
      await onChanged?.();
    } catch (error) {
      onError?.(error.message);
    } finally {
      setSavingId(null);
    }
  }

  return <div className="worker-case">
    <h3>{pickLang(lang, '案件必備證照與取證進度', 'Required certificates for this case and progress', 'Mga kinakailangang sertipiko ng kaso at progreso')}</h3>
    <p className="stage-notice">{pickLang(lang,
      '狀態讀個人取證紀錄（單一事實來源），案件頁不再直接改案件狀態；有權限者在此更新個人紀錄，儲存後同步到未結案案件。已取得請填實際發證日期與證書編號，未填日期自動填今天。若其他來源（批次／CAV 文件）仍撐著已取得，狀態會維持已取得。',
      'Status comes from the personal certification record (single source of truth); the case page no longer edits case status directly. Authorized users update the personal record here and it syncs to open cases. For "obtained", enter the actual issue date and certificate number; a blank date defaults to today. If another source (batch / CAV document) still supports "obtained", the status stays obtained.',
      'Ang status ay mula sa personal na rekord ng sertipikasyon (iisang pinagmumulan ng katotohanan); hindi na direktang binabago ng pahina ng kaso ang status. Dito ina-update ng awtorisadong user ang personal na rekord at nagsi-sync ito sa mga bukas na kaso. Para sa "nakuha na", ilagay ang aktwal na petsa ng paglabas at numero ng sertipiko; kung walang petsa, ngayon ang gagamitin. Kung may ibang pinagmulan (batch / dokumento ng CAV) na sumusuporta pa sa "nakuha na", mananatili itong nakuha na.')}</p>
    {shownCases.map(caseItem => {
      const certs = certifications.filter(cert => Number(cert.case_id) === Number(caseItem.id));
      return <div key={caseItem.id}>
        <h4>{caseItem.case_number} · {caseItem.worker_name}（{caseItem.job_type}）</h4>
        {certs.map(cert => {
          const draft = draftOf(cert);
          const source = SOURCE_TEXT[cert.certification_record_source];
          return <div className="document-item" key={cert.id}>
            <div className="document-heading">
              <div>
                <strong>{cert.name}</strong>
                {cert.target_date && <small>{pickLang(lang, '預計取得', 'Expected', 'Inaasahan')}：{String(cert.target_date).slice(0, 10)}</small>}
                <small>
                  {cert.has_personal_record
                    ? <>{pickLang(lang, '個人取證紀錄', 'Personal record', 'Personal na rekord')}
                        {source ? ` · ${pickLang(lang, source[0], source[1], source[2])}` : ''}
                        {cert.certification_issued_date ? ` · ${pickLang(lang, '實際發證', 'Issued', 'Inisyu')} ${cert.certification_issued_date}` : ''}
                        {cert.certification_certificate_no ? ` · ${cert.certification_certificate_no}` : ''}</>
                    : pickLang(lang, '舊資料（尚無個人取證紀錄）', 'Legacy data (no personal record yet)', 'Lumang datos (wala pang personal na rekord)')}
                </small>
              </div>
              <span className={`doc-status doc-${cert.status === 'obtained' ? 'approved' : 'missing'}`}>{labels[cert.status] || cert.status}</span>
            </div>
            {canUpdate && <div className="document-actions">
              <label>{pickLang(lang, '取證狀態（個人紀錄）', 'Certification status (personal record)', 'Status ng sertipikasyon (personal na rekord)')}
                <select value={draft.status} aria-label={`${cert.name} ${pickLang(lang, '取證狀態', 'Certification status', 'Status ng sertipikasyon')}`}
                  onChange={event => setDraft(cert, { status: event.target.value })}>
                  {Object.entries(labels).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                </select>
              </label>
              {draft.status === 'obtained' && <>
                <label>{pickLang(lang, '實際發證日期', 'Actual issue date', 'Aktwal na petsa ng paglabas')}
                  <input type="date" value={draft.issuedDate}
                    onChange={event => setDraft(cert, { issuedDate: event.target.value })} />
                </label>
                <label>{pickLang(lang, '證書編號', 'Certificate no.', 'Numero ng sertipiko')}
                  <input value={draft.certificateNo} maxLength={80}
                    onChange={event => setDraft(cert, { certificateNo: event.target.value })} />
                </label>
              </>}
              <button type="button" className="table-action" disabled={savingId === cert.id}
                onClick={() => void save(cert)}>
                {savingId === cert.id
                  ? pickLang(lang, '儲存中…', 'Saving…', 'Sine-save…')
                  : pickLang(lang, '儲存個人紀錄', 'Save personal record', 'I-save ang personal na rekord')}
              </button>
            </div>}
          </div>;
        })}
      </div>;
    })}
  </div>;
}
