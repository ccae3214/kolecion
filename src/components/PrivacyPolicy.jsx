"use client";

import Link from 'next/link';
import { useLanguage } from '@/context/LanguageContext';
import { LANGUAGES, localeFor } from '@/lib/language';
import { PRIVACY_CONTACT_EMAIL, PRIVACY_COPY, PRIVACY_STORAGE_ROWS, PRIVACY_UPDATED_ON } from '@/data/privacy-policy';
import styles from './PrivacyPolicy.module.css';

// 段落裡的 {email} 換成可點的信箱連結。
function withEmail(text) {
  const parts = text.split('{email}');
  return parts.flatMap((part, index) => (index === 0 ? [part] : [<a key={index} href={`mailto:${PRIVACY_CONTACT_EMAIL}`}>{PRIVACY_CONTACT_EMAIL}</a>, part]));
}

function StorageTable({ copy, lang }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead><tr><th>{copy.storageHead.name}</th><th>{copy.storageHead.kind}</th><th>{copy.storageHead.purpose}</th><th>{copy.storageHead.duration}</th></tr></thead>
        <tbody>
          {PRIVACY_STORAGE_ROWS.map(row => (
            <tr key={row.name}>
              <td data-label={copy.storageHead.name}><code>{row.name}</code></td>
              <td data-label={copy.storageHead.kind}>{copy.kinds[row.kind]}</td>
              <td data-label={copy.storageHead.purpose}>{row.purpose[lang]}</td>
              <td data-label={copy.storageHead.duration}>{row.duration[lang]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function PrivacyPolicy() {
  const { lang, setLang } = useLanguage();
  const copy = PRIVACY_COPY[lang] || PRIVACY_COPY.zh;
  const updated = new Date(`${PRIVACY_UPDATED_ON}T00:00:00`).toLocaleDateString(localeFor(lang), { year: 'numeric', month: 'long', day: 'numeric' });

  return (
    // translate="no"：內容已依語言提供，不要讓 HR 頁面的自動翻譯改字。
    <main className={styles.page} translate="no">
      <header className={styles.top}>
        <Link href="/" className={styles.brand}><span className={styles.mark}>K</span><span><strong>克雷迅</strong><small>KOLECION HR</small></span></Link>
        <div className={styles.langs} role="group" aria-label="Language">
          {LANGUAGES.map(item => (
            <button key={item.code} type="button" lang={item.htmlLang} aria-pressed={lang === item.code} className={lang === item.code ? styles.langOn : undefined} onClick={() => setLang(item.code)}>{item.short}</button>
          ))}
        </div>
      </header>

      <article className={styles.doc}>
        <h1>{copy.title}</h1>
        <p className={styles.subtitle}>{copy.subtitle}</p>
        <p className={styles.updated}>{copy.updated}{lang === 'zh' ? '：' : ': '}<time dateTime={PRIVACY_UPDATED_ON}>{updated}</time></p>

        <nav className={styles.toc} aria-label={copy.toc}>
          <strong>{copy.toc}</strong>
          <ol>{copy.sections.map(section => <li key={section.id}><a href={`#${section.id}`}>{section.heading.replace(/^\d+\.\s*/, '')}</a></li>)}</ol>
        </nav>

        {copy.sections.map(section => (
          <section key={section.id} id={section.id} className={styles.section}>
            <h2>{section.heading}</h2>
            {section.body?.map(text => <p key={text}>{withEmail(text)}</p>)}
            {section.list && <ul>{section.list.map(text => <li key={text}>{withEmail(text)}</li>)}</ul>}
            {section.table && <StorageTable copy={copy} lang={lang} />}
            {section.after?.map(text => <p key={text}>{withEmail(text)}</p>)}
          </section>
        ))}
      </article>

      <footer className={styles.foot}>
        <Link href="/">{copy.back}</Link>
        <span>© 克雷迅 Kolecion</span>
      </footer>
    </main>
  );
}
