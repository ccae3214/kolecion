"use client";

import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { HrLanguageTools } from '@/lib/hr-translations';
import HrFilePicker from '@/components/HrFilePicker';
import HrDocumentPrecheck from '@/components/HrDocumentPrecheck';
import HrWorkerDocumentsZipLink from '@/components/HrWorkerDocumentsZipLink';
import HrDocumentBatchUpload from '@/components/HrDocumentBatchUpload';
import HrDocumentBatchApprove from '@/components/HrDocumentBatchApprove';
import { batchApproveCandidates, canBatchApprove, canBatchReview } from '@/lib/hr-document-review-queue';
import { reviewBatchRequest } from '@/lib/hr-review-batch-client';
import { workerNeedsUpload } from '@/lib/hr-worker-stages';
import HrStepDateFields from '@/components/HrStepDateFields';
import HrStepBatchBar from '@/components/HrStepBatchBar';
import { progressText } from '@/lib/hr-worker-progress-text';
import {
  CASE_STAGE_LABELS, DOCUMENT_STATUS_LABELS, HEALTH_TRAINING_STEP_KEYS, PROCESS_ROUTES, STATUS_LABELS, allowedNextStatuses, routeOfStep,
} from '@/lib/hr-worker-progress';
import { OWNER_LABELS, STEP_OWNERS } from '@/lib/hr-case-flow';
import styles from './HrWorkerProgress.module.css';

const shortDate = value => value ? String(value).slice(0, 10) : '—';

// 返回剛剛的工作者列表（上一頁），而不是回到管理介面首頁；沒有上一頁時才去 /hr。
function BackLink({ t }) {
  return <a href="/hr" className={styles.back} onClick={event => {
    if (window.history.length > 1) { event.preventDefault(); window.history.back(); }
  }}>← {t('返回工作者列表')}</a>;
}
const TONES = { submitted: 'warn', returned: 'danger', missing: 'muted', approved: 'ok', na: 'muted' };
const STATUS_TONES = { passed: 'ok', completed: 'ok', certified: 'ok', failed: 'danger', retest: 'warn', in_progress: 'warn', scheduled: 'info', not_scheduled: 'muted' };

function StepForm({ step, t, disabled, onSave }) {
  return (
    <form className={styles.stepForm} onSubmit={event => onSave(event, step)}>
      <HrStepDateFields step={step} disabled={disabled} t={t} noteMode="hidden" />
      <button type="submit" className={styles.primary} disabled={disabled}>{t('儲存')}</button>
    </form>
  );
}

// 訓練由訓練中心安排、抵台體檢由台灣仲介安排；沒有權限的角色只能查看。
const READ_ONLY_NOTES = {
  training: '訓練由訓練中心安排，這裡僅供查看。',
  medical: '抵台體檢由台灣仲介安排，這裡僅供查看。',
};

function HealthCard({ kind, title, status, canUpdate, blockReason, step, t, disabled, onStatus, onSaveStep, canEditStep }) {
  const next = canUpdate ? allowedNextStatuses(kind, status) : [];
  return (
    <section className={styles.card}>
      <header className={styles.cardHeader}>
        <h3>{t(title)}</h3>
        <span className={`${styles.pill} ${styles[`tone_${STATUS_TONES[status] || 'muted'}`]}`}>{t(STATUS_LABELS[kind][status] || status)}</span>
      </header>
      {next.length > 0 && (
        <div className={styles.actions}>
          <span className={styles.hint}>{t('更新狀態：')}</span>
          {next.map(value => (
            <button key={value} type="button" disabled={disabled || Boolean(blockReason)} onClick={() => onStatus(kind, value)}>{t(STATUS_LABELS[kind][value])}</button>
          ))}
        </div>
      )}
      {!canUpdate && <p className={styles.gateNote}>{t(READ_ONLY_NOTES[kind])}</p>}
      {canUpdate && blockReason && status === 'not_scheduled' && <p className={styles.gateNote}>{t(blockReason)}</p>}
      {step && <StepForm key={step.updated_at || `new-${step.started_on}-${step.completed_on}`} step={step} t={t} disabled={disabled || !canEditStep(step.step_key)} onSave={onSaveStep} />}
    </section>
  );
}

function DocumentCard({ doc, viewer, t, disabled, onReview, onApplicability, onUpload, batchChecked, onBatchToggle }) {
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState('');
  const state = doc.applicable ? doc.status : 'na';
  const canReview = doc.applicable && doc.status === 'submitted' && doc.latest_submission_id;
  const canToggle = (doc.applicability || viewer.is_admin) && doc.status !== 'submitted';
  return (
    <article className={styles.doc}>
      <header className={styles.docHeader}>
        <div>
          <strong>{t(doc.name)}</strong>
          {doc.entry_gate && <span className={styles.gate}>{t('初審文件')}</span>}
          {doc.applicability && <small>{t(doc.applicability)}</small>}
        </div>
        <span className={`${styles.pill} ${styles[`tone_${TONES[state] || 'muted'}`]}`}>{t(state === 'na' ? '不適用' : DOCUMENT_STATUS_LABELS[doc.status] || doc.status)}</span>
      </header>
      {doc.applicable && doc.status === 'returned' && doc.review_reason && <p className={styles.returnNote}>{t('補件原因：')}{doc.review_reason}</p>}
      {doc.status === 'submitted' && doc.submissions[0]?.precheck && <HrDocumentPrecheck submissionId={doc.submissions[0].id} check={doc.submissions[0].precheck} />}
      {doc.submissions.length > 0 && (
        <ul className={styles.history}>
          {doc.submissions.map(sub => (
            <li key={sub.id}>
              <span>{t('第')}{sub.version_number}{t('版')} · {sub.original_filename || sub.filename} · {shortDate(sub.created_at)}</span>
              <span>{sub.decision === 'approved' ? t('合格') : sub.decision === 'returned' ? `${t('退件：')}${sub.review_reason || ''}` : t('審核中')}</span>
              <a href={`/api/hr/documents/${sub.id}?preview=1`} target="_blank" rel="noreferrer">{t('檢視')}</a>
            </li>
          ))}
        </ul>
      )}
      {canBatchReview(doc) && onBatchToggle && (
        <label className={styles.batchCheck}>
          <input type="checkbox" checked={Boolean(batchChecked)} disabled={disabled} onChange={event => onBatchToggle(doc, event.target.checked)} />
          {t('加入批次審核')}{canBatchApprove(doc) ? `（${t('預檢通過')}）` : ''}
        </label>
      )}
      {canReview && !returning && (
        <div className={styles.actions}>
          <button type="button" className={styles.primary} disabled={disabled} onClick={() => onReview(doc, 'approved', '')}>{disabled ? t('儲存中…') : t('核准')}</button>
          <button type="button" className={styles.danger} disabled={disabled} onClick={() => { setReturning(true); setReason(''); }}>{t('退回')}</button>
        </div>
      )}
      {canReview && returning && (
        <form className={styles.returnForm} onSubmit={event => { event.preventDefault(); if (!reason.trim()) return; onReview(doc, 'returned', reason.trim()); setReturning(false); }}>
          <label>{t('退回原因（工作者會看到）')}<textarea value={reason} onChange={event => setReason(event.target.value)} maxLength={500} required autoFocus /></label>
          <div className={styles.actions}>
            <button type="submit" className={styles.danger} disabled={disabled}>{t('確認退回')}</button>
            <button type="button" onClick={() => setReturning(false)}>{t('取消')}</button>
          </div>
        </form>
      )}
      {doc.applicable && (
        <form className={styles.uploadRow} onSubmit={event => onUpload(event, doc)}>
          <HrFilePicker name="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" disabled={disabled} />
          <HrFilePicker name="file" accept="image/jpeg,image/png" capture="environment" disabled={disabled} />
          <input name="note" placeholder={t('補件說明（選填）')} maxLength={300} disabled={disabled} />
          <button type="submit" disabled={disabled}>{t(doc.status === 'returned' ? '重新上傳' : doc.status === 'missing' ? '上傳文件' : '上傳新版本')}</button>
        </form>
      )}
      {canToggle && (
        <div className={styles.actions}>
          <button type="button" disabled={disabled} onClick={() => onApplicability(doc)}>{t(doc.applicable ? '標示為不適用' : '改為適用')}</button>
        </div>
      )}
    </article>
  );
}

export function WorkerProgressView({ data, message, busy, t, onReview, onBatchReview, onApplicability, onUpload, onUploadFile, onSaveStep, onStatus, onSaveSim, onSaveSteps }) {
  const { worker, documents, steps, cases, health, viewer } = data;
  const required = documents.filter(doc => doc.required && doc.applicable);
  const counts = {
    approved: required.filter(doc => doc.status === 'approved').length,
    submitted: required.filter(doc => doc.status === 'submitted').length,
    returned: required.filter(doc => doc.status === 'returned').length,
    missing: required.filter(doc => doc.status === 'missing').length,
  };
  const stepOf = key => steps.find(step => step.step_key === key) || { step_key: key };
  const programSteps = steps.filter(step => !HEALTH_TRAINING_STEP_KEYS.has(step.step_key));
  // 文件待處理預設只展開需立即動作的（待審核／退件待修正）；待收件先收合，
  // 新工作者不會一進來就被整份待收清單推到好幾屏外，摘要數字點了會展開並捲過去。
  const groups = [
    ['submitted', '待審核', documents.filter(doc => doc.applicable && doc.status === 'submitted'), true],
    ['returned', '退件待修正', documents.filter(doc => doc.applicable && doc.status === 'returned'), true],
    ['missing', '待收件', documents.filter(doc => doc.applicable && doc.status === 'missing'), false],
  ];
  // 進度依路線分組摺疊（對齊會員端來台程序 ProcessRoutes）：預設只展開進行中的那條。
  const routeGroups = PROCESS_ROUTES.map(route => {
    const items = programSteps.filter(step => routeOfStep(step.step_key) === route.key);
    return { route, items, done: items.filter(step => step.completed_on).length };
  }).filter(group => group.items.length);
  const currentRouteKey = routeGroups.find(group => group.done < group.items.length)?.route.key;
  const jumpTo = id => {
    const target = document.getElementById(id);
    if (!target) return;
    if (target.tagName === 'DETAILS') target.open = true;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const [batchApproveIds, setBatchApproveIds] = useState({});
  const [batchStepKeys, setBatchStepKeys] = useState({});
  const batchCandidates = batchApproveCandidates(documents);
  const batchSelected = documents.filter(doc => batchApproveIds[doc.id] && canBatchReview(doc));
  const batchApproveSelected = batchSelected.filter(canBatchApprove);
  async function batchReview(decision, reason = '') {
    const targets = decision === 'approved' ? batchApproveSelected : batchSelected;
    if (!targets.length || busy || !onBatchReview) return false;
    const failedIds = await onBatchReview(targets, decision, reason);
    if (failedIds === null) return false;
    setBatchApproveIds(Object.fromEntries(batchSelected.filter(doc => !targets.includes(doc) || failedIds.includes(doc.id)).map(doc => [doc.id, true])));
    return !failedIds.length;
  }
  const batchApprove = () => batchReview('approved');
  const batchReturn = reason => batchReview('returned', reason);
  const approved = documents.filter(doc => doc.applicable && doc.status === 'approved');
  const notApplicable = documents.filter(doc => !doc.applicable);
  const cardProps = { viewer, t, disabled: busy, onReview, onApplicability, onUpload,
    onBatchToggle: (doc, checked) => setBatchApproveIds(current => ({ ...current, [doc.id]: checked })) };
  const canEditStep = key => !viewer.manageable_steps || viewer.manageable_steps.includes(key);
  const selectedSteps = onSaveSteps
    ? programSteps.filter(step => batchStepKeys[step.step_key] && canEditStep(step.step_key))
    : [];
  return (
    <div className={styles.page}>
      <nav className={styles.topBar}>
        <BackLink t={t} />
        <HrLanguageTools />
      </nav>
      <header className={styles.hero}>
        <div>
          <span className={styles.eyebrow}>{t('工作者文件與進度')}</span>
          <h1>{worker.name}</h1>
          <p>{[worker.reference_no, worker.nationality, t(worker.job_preference), worker.agency_name].filter(Boolean).join(' · ')}</p>
        </div>
        <span className={`${styles.pill} ${worker.status === 'active' ? styles.tone_ok : styles.tone_muted}`}>{t(worker.status === 'active' ? '啟用' : '停用')}</span>
      </header>
      <div className={styles.summary} aria-label={t('文件摘要')}>
        <button type="button" onClick={() => jumpTo('documents-approved')}><strong>{counts.approved}/{required.length}</strong><span>{t('必要文件已合格')}</span></button>
        <button type="button" onClick={() => jumpTo('documents-submitted')}><strong>{counts.submitted}</strong><span>{t('待審核')}</span></button>
        <button type="button" onClick={() => jumpTo('documents-returned')}><strong>{counts.returned}</strong><span>{t('退件待修正')}</span></button>
        <button type="button" onClick={() => jumpTo('documents-missing')}><strong>{counts.missing}</strong><span>{t('待收件')}</span></button>
      </div>
      <nav className={styles.anchorNav} aria-label={t('頁面區塊')}>
        <button type="button" onClick={() => jumpTo('entry-documents')}>{t('入境文件')}</button>
        <button type="button" onClick={() => jumpTo('documents')}>{t('文件審核')}</button>
        <button type="button" onClick={() => jumpTo('progress')}>{t('進度安排')}</button>
        {cases.length > 0 && <button type="button" onClick={() => jumpTo('cases')}>{t('案件中的狀態')}</button>}
      </nav>
      {message && <p className={message.type === 'error' ? styles.error : styles.success} role="status">{t(message.text)}</p>}

      <section id="entry-documents" className={styles.section}>
        <h2>{t('入境文件')}</h2>
        <p className={styles.hint}>{t('一鍵打包護照、簽證、OEC、照片 2x2、外國人入國工作費用及工資切結書與台灣 SIM 卡號碼；缺件會在清單中標示。')}</p>
        <form className={styles.uploadRow} onSubmit={event => onSaveSim?.(event)}>
          <label>{t('台灣 SIM 卡號碼')}<input name="taiwanSimNumber" defaultValue={worker.taiwan_sim_number || ''} maxLength={30} placeholder="09xx-xxx-xxx" disabled={busy} /></label>
          <button type="submit" disabled={busy}>{t('儲存')}</button>
          <HrWorkerDocumentsZipLink workerId={worker.id} variant="entry" className={styles.primary} />
        </form>
      </section>

      <section id="documents" className={styles.section}>
        <h2>{t('文件審核')}</h2>
        <HrDocumentBatchApprove candidateCount={batchCandidates.length} selectedCount={batchSelected.length} approveCount={batchApproveSelected.length} busy={busy}
          onSelectAll={() => setBatchApproveIds(Object.fromEntries(batchCandidates.map(doc => [doc.id, true])))}
          onClear={() => setBatchApproveIds({})} onApprove={batchApprove} onReturn={onBatchReview ? batchReturn : undefined} />
        {onUploadFile && <HrDocumentBatchUpload items={documents.filter(workerNeedsUpload)} onUpload={onUploadFile} disabled={busy} />}
        {documents.length === 0 && <p className={styles.empty}>{t('目前沒有必要文件項目。')}</p>}
        {groups.map(([key, title, list, defaultOpen]) => list.length > 0 && (
          <details key={key} id={`documents-${key}`} className={styles.group} open={defaultOpen}>
            <summary>{t(title)} <small>{list.length}</small></summary>
            {list.map(doc => <DocumentCard key={doc.id} doc={doc} batchChecked={batchApproveIds[doc.id]} {...cardProps} />)}
          </details>
        ))}
        {approved.length > 0 && (
          <details id="documents-approved" className={styles.group}>
            <summary>{t('已合格')} <small>{approved.length}</small></summary>
            {approved.map(doc => <DocumentCard key={doc.id} doc={doc} batchChecked={batchApproveIds[doc.id]} {...cardProps} />)}
          </details>
        )}
        {notApplicable.length > 0 && (
          <details className={styles.group}>
            <summary>{t('不適用')} <small>{notApplicable.length}</small></summary>
            {notApplicable.map(doc => <DocumentCard key={doc.id} doc={doc} batchChecked={batchApproveIds[doc.id]} {...cardProps} />)}
          </details>
        )}
      </section>

      <section id="progress" className={styles.section}>
        <h2>{t('進度安排')}</h2>
        <p className={styles.hint}>{t('這裡的進度屬於工作者本人，尚未有案件也可以先安排；已有案件時會同步更新案件的申請程序。')}</p>
        <div className={styles.twoColumns}>
          <HealthCard kind="training" title="訓練" status={health.training_status} canUpdate={Boolean(viewer.can_update_training)} blockReason={health.training_block_reason} step={stepOf('training')} canEditStep={canEditStep} t={t} disabled={busy} onStatus={onStatus} onSaveStep={onSaveStep} />
          <HealthCard kind="medical" title="抵台體檢" status={health.medical_status} canUpdate={Boolean(viewer.can_update_medical)} blockReason={health.medical_block_reason} canEditStep={canEditStep} t={t} disabled={busy} onStatus={onStatus} onSaveStep={onSaveStep} />
        </div>
        <div className={styles.group}>
          <h3>{t('來台程序')}</h3>
          {onSaveSteps && <HrStepBatchBar selectedSteps={selectedSteps} busy={busy} t={t}
            onSaveBatch={entries => onSaveSteps(entries)} onClear={() => setBatchStepKeys({})} />}
          {routeGroups.map(({ route, items, done }) => (
            <details key={route.key} className={styles.routeGroup} open={route.key === currentRouteKey}>
              <summary><span className={styles.routeBadge}>{t(route.badge)}</span>{t(route.title)}<small>{done}/{items.length}</small></summary>
              <p className={styles.hint}>{t(route.summary)}</p>
              {items.map(step => (
            <div key={step.step_key} className={`${styles.stepRow} ${step.completed_on ? styles.stepDone : ''}`}>
              <div className={styles.stepHead}>
                {onSaveSteps && canEditStep(step.step_key) && <input type="checkbox" className={styles.stepBatchCheck}
                  aria-label={t('勾選多步一次儲存')} checked={Boolean(batchStepKeys[step.step_key])}
                  onChange={event => setBatchStepKeys(current => ({ ...current, [step.step_key]: event.target.checked }))} />}
                <strong>{t(step.label)}{STEP_OWNERS[step.step_key] && <small className={styles.hint}> · {t(`${OWNER_LABELS[STEP_OWNERS[step.step_key]]}辦理`)}</small>}</strong>
                {step.completed_on && <span className={`${styles.pill} ${styles.tone_ok}`}>{t('已完成')}</span>}
              </div>
              <StepForm key={step.updated_at || `new-${step.started_on}-${step.completed_on}`} step={step} t={t} disabled={busy || !canEditStep(step.step_key)} onSave={onSaveStep} />
            </div>
              ))}
            </details>
          ))}
        </div>
      </section>

      {cases.length > 0 && (
        <section id="cases" className={styles.section}>
          <h2>{t('案件中的狀態')}</h2>
          <p className={styles.hint}>{t('案件的訓練與抵台體檢狀態分別由訓練中心與台灣仲介維護，這裡僅供參考。')}</p>
          <div className={styles.tableWrap}>
            <table>
              <thead><tr><th>{t('案件編號')}</th><th>{t('雇主')}</th><th>{t('階段')}</th><th>{t('訓練')}</th><th>{t('抵台體檢')}</th></tr></thead>
              <tbody>
                {cases.map(item => (
                  <tr key={item.id}>
                    <td>{item.case_number}</td><td>{item.employer_name}</td>
                    <td>{t(CASE_STAGE_LABELS[item.stage] || item.stage || '—')}</td>
                    <td>{t(STATUS_LABELS.training[item.training_status] || item.training_status || '—')}</td>
                    <td>{t(STATUS_LABELS.medical[item.medical_status] || item.medical_status || '—')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

export default function HrWorkerProgress({ workerId }) {
  const { lang } = useLanguage();
  const t = useCallback(text => progressText(text, lang), [lang]);
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/hr/agency-workers/${workerId}`, { cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '無法讀取工作者的文件與進度，請稍後再試。');
      setData(body);
      setLoadError('');
    } catch (error) { setLoadError(error.message); }
  }, [workerId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
  useEffect(() => { void load(); }, [load]);

  async function send(url, options, successText, fallbackError) {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch(url, options);
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || fallbackError);
      await load();
      setMessage({ type: 'success', text: successText });
      return true;
    } catch (error) { setMessage({ type: 'error', text: error.message }); return false; }
    finally { setBusy(false); }
  }

  const patchJson = body => ({ method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const onReview = (doc, decision, reason) => send('/api/hr', patchJson({ type: 'review', submissionId: doc.latest_submission_id, decision, reason }),
    decision === 'returned' ? '已退回文件並通知工作者補件。' : '文件已核准。', '文件審核失敗');
  // 批次審核（第 10 項）：一次打 review-batch，回傳失敗的文件要求 id。
  const onBatchReview = async (docs, decision, reason) => {
    setBusy(true); setMessage(null);
    try {
      const { done, failedIds } = await reviewBatchRequest(docs, decision, reason);
      await load();
      setMessage({ type: 'success', text: decision === 'returned' ? `已批次退回 ${done} 份文件。` : `已批次核准 ${done} 份文件。` });
      return failedIds;
    } catch (error) { setMessage({ type: 'error', text: error.message }); return null; }
    finally { setBusy(false); }
  };
  const onApplicability = doc => send('/api/hr', patchJson({ type: 'requirement-applicability', requirementId: doc.id, applicable: !doc.applicable }),
    '文件適用狀態已更新。', '更新文件適用狀態失敗');
  const onUpload = (event, doc) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    // 選檔案與拍照上傳是兩個 file 欄位，取有選到檔案的那個。
    const picked = form.getAll('file').find(file => file && file.size > 0);
    if (!picked) { setMessage({ type: 'error', text: '請先選擇檔案或拍照上傳。' }); return Promise.resolve(false); }
    const uploadForm = new FormData();
    uploadForm.set('requirementId', String(doc.id));
    uploadForm.set('file', picked);
    const note = String(form.get('note') || '');
    if (note) uploadForm.set('note', note);
    event.currentTarget.reset();
    return send('/api/hr/documents', { method: 'POST', body: uploadForm }, '文件已上傳，已送交審核。', '文件上傳失敗');
  };
  const onUploadFile = (file, doc) => {
    if (!file || file.size <= 0 || file.size > 10 * 1024 * 1024) {
      setMessage({ type: 'error', text: '文件大小需介於 1 byte 到 10 MB。' });
      return Promise.resolve(false);
    }
    const form = new FormData();
    form.set('requirementId', String(doc.id));
    form.set('file', file);
    return send('/api/hr/documents', { method: 'POST', body: form }, '文件已上傳，已送交審核。', '文件上傳失敗');
  };
  const onSaveStep = (event, step) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    return send(`/api/hr/agency-workers/${workerId}`, patchJson({
      type: 'step', stepKey: step.step_key, startedOn: form.get('startedOn') || '', completedOn: form.get('completedOn') || '', note: form.get('note') || '',
      detail: form.get('detail') || '',
    }), '進度已儲存。', '儲存失敗，請稍後再試。');
  };
  const onSaveSteps = entries => send(`/api/hr/agency-workers/${workerId}`, patchJson({
    type: 'steps',
    steps: entries.map(entry => ({ stepKey: entry.stepKey, startedOn: entry.startedOn, completedOn: entry.completedOn, note: entry.note, detail: entry.detail })),
  }), `已一次儲存 ${entries.length} 個步驟。`, '儲存失敗，請稍後再試。');
  const onSaveSim = event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    return send(`/api/hr/agency-workers/${workerId}`, patchJson({ type: 'taiwan-sim', taiwanSimNumber: form.get('taiwanSimNumber') || '' }),
      '台灣 SIM 卡號碼已儲存。', '儲存失敗，請稍後再試。');
  };
  const onStatus = (kind, status) => send(`/api/hr/agency-workers/${workerId}`, patchJson({ type: 'status', workflowType: kind, status }),
    '訓練與抵台體檢安排已更新。', '儲存失敗，請稍後再試。');

  if (loadError) return <main className={styles.page}><p className={styles.error} role="alert">{t(loadError)}</p><BackLink t={t} /></main>;
  if (!data) return <main className={styles.page}><p className={styles.hint}>{t('載入中…')}</p></main>;
  return <main><WorkerProgressView data={data} message={message} busy={busy} t={t} onReview={onReview} onBatchReview={onBatchReview} onApplicability={onApplicability} onUpload={onUpload} onUploadFile={onUploadFile} onSaveStep={onSaveStep} onSaveSteps={onSaveSteps} onStatus={onStatus} onSaveSim={onSaveSim} /></main>;
}
