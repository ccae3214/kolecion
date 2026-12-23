"use client";

import { groupUnitsByCategory } from '@/lib/hr-learning-units';
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { learningProgress, parseLessonLines, unitLearningSteps, quizAvailable } from '@/lib/hr-learning';
import { SPEECH_RATES, SPEECH_TEXT, buildUnitSpeechQueue, rowSpeechItems } from '@/lib/hr-speech';
import { useLessonSpeech } from '@/lib/use-lesson-speech';
import { parseVocabularyEntries } from '@/lib/hr-vocabulary';
import HrLessonVocabulary from '@/components/HrLessonVocabulary';
import HrUnitVideo from '@/components/HrUnitVideo';
import { unitVideoSrc } from '@/lib/hr-unit-video';
import HrUnitQuiz from '@/components/HrUnitQuiz';
import HrToneQuiz from '@/components/HrToneQuiz';
import { toneQuizAvailable } from '@/lib/hr-tone-quiz';
import styles from './HrWorkerLearning.module.css';
import { pickLang, copyFor } from '@/lib/language';
import { tlText } from '@/lib/language';
import { useLessonTl } from '@/lib/use-lesson-tl';
import { getTutorCardByWord, normalizeFlashcardId } from '@/lib/mandarin-tutor';

// 工作者的學習頁：單元清單（含進度）→ 單元內容（學習重點、詞彙、例句、對話）→ 標記讀完。
// 系統管理者與訓練中心預覽時為唯讀（不能標記進度）。
// 單元內容可朗讀：每個詞彙／例句／對話旁有播放鈕，也可以朗讀整個單元（瀏覽器內建語音）。
export default function HrWorkerLearning({ courseId, onClose, initialUnitId = null }) {
  const { lang } = useLanguage();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [unitId, setUnitId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [completed, setCompleted] = useState([]);
  const [stepIndex, setStepIndex] = useState(0);
  const [autoNotice, setAutoNotice] = useState('');
  const speech = useLessonSpeech();
  const { stop: stopSpeech } = speech;
  const [includeEnglish, setIncludeEnglish] = useState(true);
  const [slow, setSlow] = useState(false);
  const [cardMarks, setCardMarks] = useState({});
  // 字卡與單元詞彙同一份進度：詞彙列顯示家教字卡狀態。
  useEffect(() => { fetch('/api/hr/learning?flashcards=1', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(body => { if (body?.cards) { const m = {}; for (const c of body.cards) m[normalizeFlashcardId(c.cardId)] = c.status; setCardMarks(m); } }).catch(() => {}); }, []);
  const cardStatus = (zh) => { const card = getTutorCardByWord(zh); return card ? cardMarks[card.id] || null : null; };
  const speechText = copyFor(SPEECH_TEXT, lang);
  const lessonTl = useLessonTl(lang);

  const isMandarinA1Course = /mandarin a1 course|中文a1/i.test(`${data?.course?.name || ''} ${data?.course?.certification_name || ''}`);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 與瀏覽器／伺服器資料同步（掛載或參數變更時載入、讀取 window 等瀏覽器 API），需在 effect 內更新 state
    setData(null); setError(''); setUnitId(null);
    fetch(`/api/hr/learning?courseId=${encodeURIComponent(courseId)}`, { cache: 'no-store' })
      .then(async response => ({ ok: response.ok, body: await response.json().catch(() => ({})) }))
      .then(({ ok, body }) => {
        if (cancelled) return;
        if (!ok) return setError(body.error || '無法讀取學習內容，請稍後再試。');
        setData(body); setCompleted(body.completedUnitIds || []); if (initialUnitId && (body.units || []).some(unit => Number(unit.id) === Number(initialUnitId))) setUnitId(initialUnitId);
      })
      .catch(() => { if (!cancelled) setError('無法讀取學習內容，請稍後再試。'); });
    return () => { cancelled = true; };
  }, [courseId, initialUnitId]);

  // 換單元或回到清單時停止朗讀，並回到第一段。
  useEffect(() => { stopSpeech(); setStepIndex(0); setAutoNotice(''); }, [unitId, stopSpeech]);

  // 開啟單元/播放影片就記錄學習活動（同一單元同一種只送一次）：
  // 學員有在學但還沒標記完成時，訓練中心才看得到最近學習，不會誤判沒在學。
  const reportedActivity = useRef(new Set());
  const reportActivity = (targetUnitId, kind) => {
    if (!targetUnitId || data?.readOnly) return;
    const key = `${targetUnitId}:${kind}`;
    if (reportedActivity.current.has(key)) return;
    reportedActivity.current.add(key);
    fetch('/api/hr/learning', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'activity', unitId: targetUnitId, kind }) }).catch(() => {});
  };
  useEffect(() => { if (unitId) reportActivity(unitId, 'study'); }, [unitId, data?.readOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  // 中文 A1 課程之後可能整改：單元講解影片（菲律賓語）已提供，內容調整後可能重製。
  const courseNotice = isMandarinA1Course && <p className={styles.notice} role="note">{pickLang(lang,
    '課程說明：這門中文 A1 課程的內容仍在持續調整，單元內容與講解影片之後可能會修改或重新製作。先看單元講解影片，再練習詞彙、例句與對話。',
    'About this course: the Mandarin A1 course is still being refined. Unit content and lesson videos may be revised or remade later. Watch the lesson video first, then practice the vocabulary, examples and dialogues.',
    'Paalala: Patuloy pang inaayos ang kursong Mandarin A1. Maaaring baguhin o gawing muli ang nilalaman ng mga yunit at ang mga video ng aralin. Panoorin muna ang video ng aralin, tapos magsanay sa mga salita, halimbawa at usapan.')}</p>;

  const pick = (zh, en) => lang !== 'zh' && en ? (lang === 'tl' ? lessonTl(en) || tlText(en) : en) : zh;
  const units = data?.units || [];
  const progress = learningProgress(units, completed);
  const unit = units.find(item => Number(item.id) === Number(unitId)) || null;
  const index = unit ? units.indexOf(unit) : -1;

  async function toggle(target) {
    const next = !completed.includes(Number(target.id));
    setSaving(true); setError('');
    try {
      const response = await fetch('/api/hr/learning', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unitId: target.id, completed: next }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '無法記錄學習進度，請稍後再試。');
      setCompleted(body.completedUnitIds || []);
    } catch (err) { setError(err.message || '無法記錄學習進度，請稍後再試。'); }
    finally { setSaving(false); }
  }

  // 工作者送出小測驗後，把成績記錄下來給訓練中心查看；失敗時丟出錯誤，由測驗元件顯示。
  async function recordQuiz(target, result) {
    const response = await fetch('/api/hr/learning', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'quiz', unitId: target.id, correct: result.correct, total: result.total }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || '無法記錄測驗成績，請稍後再試。');
    // 小測驗通過就自動標記單元完成，不必再手動按「標記為已讀完」。
    if (result.passed && !completed.includes(Number(target.id))) {
      const doneResponse = await fetch('/api/hr/learning', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unitId: target.id, completed: true }),
      });
      const doneBody = await doneResponse.json().catch(() => ({}));
      if (doneResponse.ok) {
        setCompleted(doneBody.completedUnitIds || []);
        setAutoNotice('小測驗通過，這個單元已自動標記完成。');
      }
    }
  }

  const header = <div className={styles.header}>
    <h3>{`學習：${data?.course?.name || ''}`}</h3>
    <button type="button" className={styles.button} onClick={onClose}>回到課程</button>
  </div>;
  if (error && !data) return <div className={styles.panel}>{header}<p className={styles.error}>{error}</p></div>;
  if (!data) return <div className={styles.panel}>{header}<p className={styles.muted}>讀取中…</p></div>;

  if (unit) {
    const isDone = completed.includes(Number(unit.id));
    const next = units[index + 1];
    const prev = units[index - 1];
    const vocabulary = parseVocabularyEntries(unit.vocabulary);
    const examples = parseLessonLines(unit.examples);
    const dialogue = parseLessonLines(unit.dialogue, { speaker: true });
    const topics = pick(unit.topics, unit.topics_en);
    const steps = unitLearningSteps({
      hasVocabulary: vocabulary.length > 0,
      hasExamples: examples.length > 0,
      hasDialogue: dialogue.length > 0,
      hasQuiz: quizAvailable(unit.vocabulary, units.map(item => item.vocabulary).join('\n')) || toneQuizAvailable(unit.vocabulary),
    });
    const currentStep = steps[Math.min(stepIndex, Math.max(steps.length - 1, 0))] || null;
    const stepLabels = {
      vocabulary: pickLang(lang, '詞彙', 'Vocabulary', 'Mga salita'),
      examples: pickLang(lang, '例句', 'Examples', 'Mga halimbawa'),
      dialogue: pickLang(lang, '對話', 'Dialogue', 'Usapan'),
      quiz: pickLang(lang, '小測驗', 'Quick quiz', 'Maikling quiz'),
    };

    const rate = slow ? SPEECH_RATES.slow : SPEECH_RATES.normal;
    const hasSpeakable = [...vocabulary, ...examples, ...dialogue].some(row => row.zh);
    const isSpeaking = (section, i) => speech.playingKey === `${section}-${i}`;
    const playUnit = () => speech.play(buildUnitSpeechQueue({ vocabulary, examples, dialogue }, { includeEnglish }), { rate });
    const playRow = (section, i, row, part) => {
      if (isSpeaking(section, i)) return speech.stop();
      speech.play(rowSpeechItems(section, i, row, part), { rate });
    };
    const speakButtons = (section, i, row) => speech.supported ? <span className={styles.speakGroup}>
      <button type="button" className={`${styles.speakButton} ${isSpeaking(section, i) ? styles.speakActive : ''}`} aria-label={speechText.playZh} title={speechText.playZh} disabled={!row.zh} onClick={() => playRow(section, i, row, 'zh')}>
        <span aria-hidden="true">🔊</span>
      </button>
      {row.en && <button type="button" className={`${styles.speakButton} ${isSpeaking(section, i) ? styles.speakActive : ''}`} aria-label={speechText.playEn} title={speechText.playEn} onClick={() => playRow(section, i, row, 'en')}>
        <span aria-hidden="true">EN</span>
      </button>}
    </span> : null;

    return <div className={styles.panel}>
      {header}
      <p className={styles.muted}>{`${index + 1} / ${units.length}${unit.hours ? ` · ${unit.hours} 小時` : ''}`}{vocabulary.length ? <>{' '}<span>{`· ${vocabulary.length} 個詞彙`}</span></> : null}</p>
      {pick(unit.category, unit.category_en) && <p className={styles.category}>{pick(unit.category, unit.category_en)}</p>}
      <h3>{pick(unit.name, unit.name_en)}</h3>
      {courseNotice}
      {!data.preview && <HrUnitVideo key={unit.id} onPlay={() => reportActivity(unit.id, 'video')} src={unitVideoSrc(index, isMandarinA1Course)} title={pickLang(lang, '講解影片（菲律賓語）', 'Lesson video (Filipino)', 'Video ng aralin (Filipino)')} />}
      {speech.supported && hasSpeakable && <div className={styles.speechBar}>
        <button type="button" className={`${styles.button} ${speech.playingKey ? '' : styles.buttonPrimary}`} onClick={speech.playingKey ? speech.stop : playUnit}>
          <span aria-hidden="true">{speech.playingKey ? '⏹' : '🔊'}</span>{' '}<span>{speech.playingKey ? speechText.stop : speechText.playUnit}</span>
        </button>
        <label className={styles.speechOption}><input type="checkbox" checked={includeEnglish} onChange={event => setIncludeEnglish(event.target.checked)} /><span>{speechText.includeEnglish}</span></label>
        <label className={styles.speechOption}><span>{speechText.speed}</span>
          <select value={slow ? 'slow' : 'normal'} onChange={event => setSlow(event.target.value === 'slow')}>
            <option value="normal">{speechText.speedNormal}</option>
            <option value="slow">{speechText.speedSlow}</option>
          </select>
        </label>
      </div>}
      {speech.checked && !speech.supported && hasSpeakable && <p className={styles.muted}>{speechText.unsupported}</p>}
      {speech.missingChineseVoice && hasSpeakable && <p className={styles.muted}>{speechText.noChineseVoice}</p>}
      {speech.error && <p className={styles.error}>{speechText.failed}</p>}
      {topics && <div className={styles.section}><h4>學習重點</h4><p translate="no">{topics}</p></div>}
      {steps.length > 1 && <div className={styles.stepTabs} role="tablist" aria-label={pickLang(lang, '學習步驟', 'Learning steps', 'Mga hakbang sa pag-aaral')}>
        {steps.map((step, i) => <button key={step} type="button" role="tab" aria-selected={step === currentStep} className={`${styles.stepTab} ${step === currentStep ? styles.stepTabActive : ''}`} onClick={() => setStepIndex(i)}>{`${i + 1}. ${stepLabels[step]}`}</button>)}
      </div>}
      {currentStep === 'vocabulary' && vocabulary.length > 0 && <div className={styles.section}><h4>詞彙</h4><HrLessonVocabulary entries={vocabulary} speechOn={speech.supported} listenLabel={speechText.listen} isSpeaking={isSpeaking} speakButtons={speakButtons} cardStatus={cardStatus} /></div>}
      {currentStep === 'examples' && examples.length > 0 && <div className={styles.section}><h4>例句</h4><div className={styles.dialogue}>
        {examples.map((row, i) => <div className={`${styles.line} ${isSpeaking('examples', i) ? styles.speaking : ''}`} key={i}>
          <div className={styles.lineText} translate="no"><span className={styles.zh}>{row.zh}</span> {row.pinyin}<small>{row.en}</small>{lessonTl(row.en) && <small lang="fil">{lessonTl(row.en)}</small>}</div>
          {speakButtons('examples', i, row)}
        </div>)}
      </div></div>}
      {currentStep === 'dialogue' && dialogue.length > 0 && <div className={styles.section}><h4>對話</h4><div className={styles.dialogue}>
        {dialogue.map((row, i) => <div className={`${styles.line} ${isSpeaking('dialogue', i) ? styles.speaking : ''}`} key={i}>
          <span className={styles.speaker}>{row.speaker || '•'}</span>
          <div className={styles.lineText} translate="no"><span className={styles.zh}>{row.zh}</span> {row.pinyin}<small>{row.en}</small>{lessonTl(row.en) && <small lang="fil">{lessonTl(row.en)}</small>}</div>
          {speakButtons('dialogue', i, row)}
        </div>)}
      </div></div>}
      {data.preview
        ? <p className={styles.muted}>{pickLang(lang, '預覽模式：補齊學費後開通這個單元的內容。', 'Preview mode: this unit opens once your tuition is paid in full.', 'Preview mode: bubukas ang yunit na ito kapag nabayaran nang buo ang matrikula.')}</p>
        : !topics && !vocabulary.length && !examples.length && !dialogue.length && <p className={styles.muted}>這個單元還沒有學習內容。</p>}
      {currentStep === 'quiz' && <>
        <HrToneQuiz key={`tone-${unit.id}`} vocabulary={unit.vocabulary} />
        <HrUnitQuiz key={unit.id} vocabulary={unit.vocabulary} poolText={units.map(item => item.vocabulary).join('\n')} onResult={data.readOnly ? undefined : result => recordQuiz(unit, result)} />
      </>}
      {autoNotice && <p className={styles.autoNotice} role="status">{autoNotice}</p>}
      {steps.length > 1 && <div className={styles.stepNav}>
        <button type="button" className={styles.button} disabled={stepIndex <= 0} onClick={() => setStepIndex(stepIndex - 1)}>{pickLang(lang, '上一步', 'Previous step', 'Nakaraang hakbang')}</button>
        <span className={styles.muted}>{`${Math.min(stepIndex + 1, steps.length)} / ${steps.length} · ${stepLabels[currentStep] || ''}`}</span>
        {stepIndex < steps.length - 1
          ? <button type="button" className={`${styles.button} ${styles.buttonPrimary}`} onClick={() => setStepIndex(stepIndex + 1)}>{pickLang(lang, '下一步', 'Next step', 'Susunod na hakbang')}</button>
          : next && <button type="button" className={`${styles.button} ${styles.buttonPrimary}`} onClick={() => setUnitId(next.id)}>{pickLang(lang, '下一單元', 'Next unit', 'Susunod na yunit')}</button>}
      </div>}
      {error && <p className={styles.error}>{error}</p>}
      <div className={styles.actions}>
        <button type="button" className={styles.button} onClick={() => setUnitId(null)}>回到單元清單</button>
        {prev && <button type="button" className={styles.button} onClick={() => setUnitId(prev.id)}>上一單元</button>}
        {!data.readOnly && <button type="button" className={`${styles.button} ${isDone ? '' : styles.buttonPrimary}`} disabled={saving} onClick={() => toggle(unit)}>{isDone ? '取消已讀完標記' : '標記為已讀完'}</button>}
        {next && <button type="button" className={styles.button} onClick={() => setUnitId(next.id)}>下一單元</button>}
      </div>
    </div>;
  }

  return <div className={styles.panel}>
    {header}
    <p className={styles.muted}>{[data.course.certification_name, data.course.center_name].filter(Boolean).join(' · ')}</p>
    {data.preview && <p className={styles.notice} role="note">{pickLang(lang,
      '部分繳費預覽：目前只能看單元標題。補齊學費並經訓練中心確認後，即可開始上課（詞彙、例句、對話與影片會開通）。',
      'Partial-payment preview: you can only see the unit titles for now. Pay the rest and, once the training center confirms, the full lessons (vocabulary, examples, dialogues and videos) will open.',
      'Preview ng bahagyang bayad: mga pamagat lang ng yunit ang makikita mo sa ngayon. Bayaran ang kulang at, kapag nakumpirma ng training center, bubukas ang buong aralin (mga salita, halimbawa, usapan at video).')}</p>}
    {courseNotice}
    {units.length > 0 && !data.readOnly && <div className={styles.progress}>
      <div className={styles.bar} role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progress.percent}><div className={styles.barFill} style={{ width: `${progress.percent}%` }} /></div>
      <p className={styles.muted}>{`已讀完 ${progress.done} / ${progress.total} 個單元`}</p>
    </div>}
    {units.length === 0 && <p className={styles.muted}>這門課程還沒有單元內容，訓練中心建立後就能在這裡學習。</p>}
    {error && <p className={styles.error}>{error}</p>}
    {groupUnitsByCategory(units, item => pick(item.category, item.category_en)).map((group, groupIndex) => <div key={groupIndex}>
      {group.category && <h4 className={styles.categoryHeading}>{group.category}</h4>}
      <ol className={styles.unitList}>
        {group.items.map(({ unit: item, index: i }) => {
          const isDone = completed.includes(Number(item.id));
          return <li key={item.id} className={`${styles.unitRow} ${isDone ? styles.unitDone : ''}`}>
            <span className={styles.unitNo}>{i + 1}</span>
            <span className={styles.unitTitle}><strong id={`unit-title-${item.id}`}>{pick(item.name, item.name_en)}</strong>{item.hours ? <small>{`${item.hours} 小時`}</small> : null}{item.hours && parseVocabularyEntries(item.vocabulary).length ? <small aria-hidden="true">{' · '}</small> : null}{parseVocabularyEntries(item.vocabulary).length ? <small>{`${parseVocabularyEntries(item.vocabulary).length} 個詞彙`}</small> : null}</span>
            {!data.readOnly && <span className={`${styles.badge} ${isDone ? styles.badgeDone : ''}`}>{isDone ? '已讀完' : '未讀'}</span>}
            <button type="button" className={`${styles.button} ${!isDone && item.id === progress.nextUnitId ? styles.buttonPrimary : ''}`} aria-describedby={`unit-title-${item.id}`} onClick={() => setUnitId(item.id)}>{isDone ? '複習' : item.id === progress.nextUnitId && progress.done > 0 ? '繼續學習' : '開始學習'}</button>
          </li>;
        })}
      </ol>
    </div>)}
  </div>;
}
