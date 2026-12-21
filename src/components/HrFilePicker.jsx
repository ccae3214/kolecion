"use client";

import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import styles from './HrFilePicker.module.css';
import { pickLang } from '@/lib/language';

// name／required 讓它可以直接放進 <form> 用 FormData 送出；onChange 可省略。
// multiple：一次選多檔（多檔上傳對應文件項目用）；capture：手機直接開相機拍照
//（例如 capture="environment" 後鏡頭），桌機瀏覽器會忽略。
export default function HrFilePicker({ accept, onChange, disabled = false, buttonClassName = '', hasValue = false, name, required = false, multiple = false, capture }) {
  const { lang } = useLanguage();
  const [fileName, setFileName] = useState('');
  const inputRef = useRef(null);
  const chooseFile = multiple
    ? pickLang(lang, '選擇多個檔案', 'Choose files', 'Pumili ng mga file')
    : capture
      ? pickLang(lang, '拍照上傳', 'Take a photo', 'Kumuha ng larawan')
      : pickLang(lang, '選擇檔案', 'Choose file');

  // 表單 reset()（例如上傳完成後）時，檔名顯示也要一起清掉。
  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return undefined;
    const clear = () => setFileName('');
    form.addEventListener('reset', clear);
    return () => form.removeEventListener('reset', clear);
  }, []);

  return <span className={styles.filePicker}>
    <span className={`${styles.fileButton}${disabled ? ` ${styles.disabled}` : ''}`}><span className={buttonClassName || styles.defaultButton}>{chooseFile}</span><input ref={inputRef} className={styles.input} type="file" name={name} required={required} accept={accept} disabled={disabled} multiple={multiple} capture={capture} aria-label={chooseFile} onChange={event => {
      const files = [...(event.currentTarget.files || [])];
      setFileName(files.length > 1
        ? pickLang(lang, `已選 ${files.length} 個檔案`, `${files.length} files chosen`, `${files.length} file ang napili`)
        : files[0]?.name || '');
      onChange?.(event);
    }}/></span>
    <span className={styles.fileName}>{fileName || (hasValue ? (pickLang(lang, '已載入照片', 'Photo loaded')) : pickLang(lang, '未選擇檔案', 'No file chosen'))}</span>
  </span>;
}
