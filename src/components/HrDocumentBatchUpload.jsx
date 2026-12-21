"use client";

// 多檔上傳對應文件項目（第三輪第 8 項）：一次選多個檔案，逐檔指定要上傳到哪個
// 文件項目（依檔名先猜，猜錯可在下拉選單改），一次送出、逐檔上傳。
// 上傳本身走呼叫端既有的 onUpload（同一支 /api/hr/documents、同一套權限），
// 這裡只負責選檔、對應與逐檔結果顯示；失敗的檔案留在清單上可重送。
import { useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { copyFor } from '@/lib/language';
import { matchFileToRequirement } from '@/lib/hr-document-review-queue';
import HrFilePicker from '@/components/HrFilePicker';
import styles from './HrDocumentBatchUpload.module.css';

const COPY = {
  zh: {
    title: n => `一次上傳多份文件（還有 ${n} 項待補）`,
    lead: '一次選多個檔案，系統會依檔名猜對應的文件項目，請確認每一檔的對應再送出。PDF、JPG、PNG，每份 10 MB 以內。',
    pickItem: '請選擇文件項目', uploadAll: n => `上傳 ${n} 份文件`, uploading: '上傳中…',
    done: '已上傳', failed: '上傳失敗，請重試', remove: '移除', needItem: '有檔案還沒選文件項目。',
    allDone: n => `已上傳 ${n} 份文件，已送交審核。`,
  },
  en: {
    title: n => `Upload several documents at once (${n} still needed)`,
    lead: 'Choose several files at once. We guess which document item each file belongs to from its name — please check each one before uploading. PDF, JPG or PNG, up to 10 MB each.',
    pickItem: 'Choose a document item', uploadAll: n => `Upload ${n} document(s)`, uploading: 'Uploading…',
    done: 'Uploaded', failed: 'Upload failed, please retry', remove: 'Remove', needItem: 'Some files do not have a document item selected yet.',
    allDone: n => `Uploaded ${n} document(s) for review.`,
  },
  tl: {
    title: n => `Mag-upload ng ilang dokumento nang sabay (${n} pa ang kailangan)`,
    lead: 'Pumili ng ilang file nang sabay. Huhulaan namin kung saang dokumento nabibilang ang bawat file base sa pangalan nito — pakisuri muna ang bawat isa bago i-upload. PDF, JPG o PNG, hanggang 10 MB bawat isa.',
    pickItem: 'Pumili ng dokumento', uploadAll: n => `I-upload ang ${n} dokumento`, uploading: 'Ina-upload…',
    done: 'Na-upload na', failed: 'Hindi na-upload, subukan muli', remove: 'Alisin', needItem: 'May mga file na wala pang napiling dokumento.',
    allDone: n => `Na-upload ang ${n} dokumento para sa pagsusuri.`,
  },
};

export default function HrDocumentBatchUpload({ items, onUpload, disabled = false }) {
  const { lang } = useLanguage();
  const t = copyFor(COPY, lang);
  const [entries, setEntries] = useState([]); // { key, file, requirementId, state: ''|'uploading'|'done'|'failed' }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!items?.length) return null;

  const addFiles = event => {
    const files = [...(event.currentTarget.files || [])];
    setError('');
    setEntries(current => [...current, ...files.map((file, index) => ({
      key: `${Date.now()}-${index}-${file.name}`,
      file,
      requirementId: String(matchFileToRequirement(file.name, items)?.id || ''),
      state: '',
    }))]);
  };
  const pending = entries.filter(entry => entry.state !== 'done');

  async function uploadAll() {
    if (!pending.length || busy) return;
    if (pending.some(entry => !entry.requirementId)) { setError(t.needItem); return; }
    setError(''); setBusy(true);
    let done = 0;
    for (const entry of pending) {
      const item = items.find(row => Number(row.id) === Number(entry.requirementId));
      setEntries(current => current.map(row => (row.key === entry.key ? { ...row, state: 'uploading' } : row)));
      let ok = false;
      try { ok = item ? await onUpload(entry.file, item) : false; } catch { ok = false; }
      if (ok) done += 1;
      setEntries(current => current.map(row => (row.key === entry.key ? { ...row, state: ok ? 'done' : 'failed' } : row)));
    }
    setBusy(false);
    if (done) setEntries(current => current.filter(entry => entry.state !== 'done'));
  }

  return <details className={styles.wrap}>
    <summary>{t.title(items.length)}</summary>
    <p className={styles.lead}>{t.lead}</p>
    <HrFilePicker multiple accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
      disabled={disabled || busy} onChange={addFiles} />
    {entries.length > 0 && <ul className={styles.list}>
      {entries.map(entry => <li key={entry.key} className={styles.row}>
        <span className={styles.fileName} title={entry.file.name}>{entry.file.name}</span>
        <select value={entry.requirementId} disabled={busy || entry.state === 'done'}
          aria-label={t.pickItem}
          onChange={event => setEntries(current => current.map(row => (row.key === entry.key ? { ...row, requirementId: event.target.value, state: '' } : row)))}>
          <option value="">{t.pickItem}</option>
          {items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        {entry.state === 'done' && <span className={styles.done}>{t.done}</span>}
        {entry.state === 'failed' && <span className={styles.failed}>{t.failed}</span>}
        {entry.state === 'uploading' && <span>{t.uploading}</span>}
        {!busy && entry.state !== 'done' && <button type="button" className={styles.remove}
          onClick={() => setEntries(current => current.filter(row => row.key !== entry.key))}>{t.remove}</button>}
      </li>)}
    </ul>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {pending.length > 0 && <button type="button" className={styles.upload} disabled={disabled || busy} onClick={uploadAll}>
      {busy ? t.uploading : t.uploadAll(pending.length)}
    </button>}
  </details>;
}
