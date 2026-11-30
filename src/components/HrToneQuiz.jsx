"use client";

import { useMemo, useState } from 'react';
import { scoreQuiz } from '@/lib/hr-learning';
import { buildToneQuiz, toneQuizAvailable } from '@/lib/hr-tone-quiz';
import { SPEECH_LANG, SPEECH_RATES } from '@/lib/hr-speech';
import { useLessonSpeech } from '@/lib/use-lesson-speech';
import styles from './HrWorkerLearning.module.css';

// 聽音選聲調：用瀏覽器語音唸單元裡的單字，學員選出聽到的是第幾聲。
// 只是聽力練習，成績不會記錄（單元小測驗的成績記錄維持原樣）。瀏覽器不支援語音時整個區塊不顯示。
const TONE_LABELS = {
  1: '一聲（高平）',
  2: '二聲（上揚）',
  3: '三聲（先降再升）',
  4: '四聲（快速下降）',
  0: '輕聲（短而輕）',
};
const TONE_MARKS = { 1: 'ˉ', 2: 'ˊ', 3: 'ˇ', 4: 'ˋ', 0: '˙' };

export default function HrToneQuiz({ vocabulary }) {
  const available = useMemo(() => toneQuizAvailable(vocabulary), [vocabulary]);
  const speech = useLessonSpeech();
  const [questions, setQuestions] = useState(null);
  const [answers, setAnswers] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [notice, setNotice] = useState('');
  if (!available || !speech.supported) return null;

  const play = (i, slow = false) => speech.play([{ rowKey: `tone-${i}`, text: questions[i].zh, lang: SPEECH_LANG.zh }], { rate: slow ? SPEECH_RATES.slow : SPEECH_RATES.normal });
  const start = () => { speech.stop(); setQuestions(buildToneQuiz(vocabulary)); setAnswers({}); setSubmitted(false); setNotice(''); };
  const submit = () => {
    if (questions.some((_, i) => answers[i] === undefined)) return setNotice('請先回答所有題目。');
    setNotice(''); setSubmitted(true);
  };
  const result = submitted ? scoreQuiz(questions, answers) : null;

  return <div className={styles.section}>
    <h4>聽音選聲調</h4>
    {!questions && <>
      <p className={styles.muted}>先聽發音，再選出聽到的是第幾聲。這個練習不會記錄成績。</p>
      <div className={styles.actions}><button type="button" className={`${styles.button} ${styles.buttonPrimary}`} onClick={start}>開始聽力練習</button></div>
    </>}
    {questions && <>
      <ol className={styles.quizList}>
        {questions.map((question, i) => <li key={`${question.zh}-${i}`} className={`${styles.quizItem} ${speech.playingKey === `tone-${i}` ? styles.speaking : ''}`}>
          <div className={styles.actions}>
            <button type="button" className={`${styles.button} ${styles.buttonPrimary}`} onClick={() => play(i)}><span aria-hidden="true">🔊</span> <span>播放</span></button>
            <button type="button" className={styles.button} onClick={() => play(i, true)}><span aria-hidden="true">🐢</span> <span>慢速播放</span></button>
          </div>
          <p className={styles.muted}>你聽到的是第幾聲？</p>
          <div className={styles.quizOptions} role="radiogroup">
            {question.options.map(tone => {
              const picked = answers[i] === tone;
              const state = !submitted ? '' : tone === question.answer ? styles.quizRight : picked ? styles.quizWrong : '';
              return <label key={tone} className={`${styles.quizOption} ${picked ? styles.quizPicked : ''} ${state}`}>
                <input type="radio" name={`tone-${i}`} checked={picked} disabled={submitted} onChange={() => setAnswers(prev => ({ ...prev, [i]: tone }))} />
                <span translate="no" aria-hidden="true">{TONE_MARKS[tone]}</span>
                <span>{TONE_LABELS[tone]}</span>
              </label>;
            })}
          </div>
          {submitted && <>
            {answers[i] === question.answer
              ? <p className={styles.quizGood}>答對了</p>
              : <p className={styles.quizBad}><span>答錯了</span> <span>正確答案：</span><strong>{TONE_LABELS[question.answer]}</strong></p>}
            <p className={styles.quizPrompt} translate="no"><span className={styles.zh}>{question.zh}</span><small>{question.pinyin}</small>{question.meaning ? <small>{question.meaning}</small> : null}</p>
          </>}
        </li>)}
      </ol>
      {notice && <p className={styles.error}>{notice}</p>}
      {speech.error && <p className={styles.error}>無法播放發音，請稍後再試。</p>}
      {result && <div className={styles.quizResult}>
        <strong>{`答對 ${result.correct} / ${result.total} 題`}</strong>
        <p className={styles.muted}>{result.passed ? '通過！你的耳朵越來越會分辨聲調了。' : '多聽幾次慢速發音，再試一次吧。'}</p>
      </div>}
      <div className={styles.actions}>
        {!submitted && <button type="button" className={`${styles.button} ${styles.buttonPrimary}`} onClick={submit}>送出答案</button>}
        {submitted && <button type="button" className={styles.button} onClick={start}>重新練習</button>}
      </div>
    </>}
  </div>;
}
