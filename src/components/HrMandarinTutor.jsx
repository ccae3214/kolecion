"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "@/context/LanguageContext";
import { pickLang } from "@/lib/language";
import {
  TUTOR_LEVELS,
  getTutorWords,
  getDailyTutorItem,
  buildTutorQuiz,
  scoreTutorQuiz,
  SELF_INTRO_TEMPLATES,
  WORKPLACE_TEMPLATES,
  normalizeFlashcardId,
} from "@/lib/mandarin-tutor";
import { nextFlashcardSchedule, isDue } from "@/lib/hr-flashcard-srs";
import styles from "./HrMandarinTutor.module.css";
import { playPregeneratedAudio, pregeneratedAudioUrl, stopPregeneratedAudio } from "@/lib/hr-tts-audio";

const STORE_KEY = "hr-mandarin-tutor-v1";

function loadStore() {
  if (typeof window === "undefined") return {};
  try {
    const store = JSON.parse(localStorage.getItem(STORE_KEY) || "{}") || {};
    // 舊標記 id 帶 level 前綴，合併為詞主鍵（known 優先），同一詞一份進度。
    if (store.marks) {
      const marks = {};
      for (const [id, status] of Object.entries(store.marks)) {
        const key = normalizeFlashcardId(id);
        if (marks[key] !== "known") marks[key] = status;
      }
      store.marks = marks;
    }
    return store;
  } catch { return {}; }
}
function saveStore(next) {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORE_KEY, JSON.stringify(next));
}
function speak(text, lang = "zh-TW", rate = 0.85) {
  if (typeof window === "undefined" || !text) return;
  // 中文優先播預生成 MP3，失敗 fallback 瀏覽器 TTS。
  if (String(lang).toLowerCase().startsWith("zh") && pregeneratedAudioUrl(text)) {
    window.speechSynthesis?.cancel();
    playPregeneratedAudio(text, { playbackRate: rate < 0.85 ? 0.9 : 1 }).then(ok => { if (!ok) speakBrowser(text, lang, rate); });
    return;
  }
  speakBrowser(text, lang, rate);
}
function speakBrowser(text, lang = "zh-TW", rate = 0.85) {
  if (typeof window === "undefined" || !window.speechSynthesis || !text) return;
  stopPregeneratedAudio();
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  u.rate = rate;
  window.speechSynthesis.speak(u);
}
function levelLabel(levelId, lang) {
  const l = TUTOR_LEVELS.find((x) => x.id === levelId);
  if (!l) return levelId;
  return pickLang(lang, l.zh, l.en, l.tl);
}
function levelGoal(levelId, lang) {
  const l = TUTOR_LEVELS.find((x) => x.id === levelId);
  if (!l) return "";
  return pickLang(lang, l.goalZh, l.goalEn, l.goalTl);
}

export default function HrMandarinTutor() {
  const { lang } = useLanguage();
  const [level, setLevel] = useState("A1");
  const [tab, setTab] = useState("daily");
  const [store, setStore] = useState(() => loadStore());
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [quizQuestions, setQuizQuestions] = useState([]);
  const [quizAnswers, setQuizAnswers] = useState({});
  const [quizResult, setQuizResult] = useState(null);
  const [notice, setNotice] = useState("");
  const [schedules, setSchedules] = useState({}); // cardId -> {status, intervalDays, correctStreak, nextReviewAt}
  const dbReady = useRef(false);

  // 字卡進度以資料庫為準（換手機不消失）；localStorage 舊標記一次性匯入，失敗時 fallback 本機。
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const local = loadStore();
        if (local.marks && Object.keys(local.marks).length && !local.importedToDb) {
          await fetch("/api/hr/learning", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "flashcard-import", marks: local.marks }) });
        }
        const response = await fetch("/api/hr/learning?flashcards=1", { cache: "no-store" });
        if (!response.ok) return;
        const body = await response.json();
        if (cancelled) return;
        const map = {};
        const marks = {};
        for (const card of body.cards || []) { map[card.cardId] = card; marks[card.cardId] = card.status; }
        setSchedules(map);
        setStore((prev) => { const next = { ...prev, marks, importedToDb: true }; saveStore(next); return next; });
        dbReady.current = true;
      } catch { /* 離線或未登入：用 localStorage */ }
    })();
    return () => { cancelled = true; };
  }, []);

  function syncToDb(updates) {
    fetch("/api/hr/learning", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "flashcards", updates }) }).catch(() => {});
  }
  function applyResult(cardId, result) {
    setSchedules((prev) => {
      const next = { ...prev };
      if (result === "clear") delete next[cardId];
      else next[cardId] = { cardId, ...nextFlashcardSchedule(prev[cardId], result) };
      return next;
    });
    syncToDb([{ cardId, result }]);
  }

  function resetInteractive() {
    setCardIndex(0); setFlipped(false); setQuizQuestions([]); setQuizAnswers({}); setQuizResult(null);
    setNotice("");
  }
  function changeLevel(next) { setLevel(next); setCategory("all"); setQuery(""); resetInteractive(); }
  function changeTab(next) { setTab(next); resetInteractive(); }

  const words = useMemo(() => getTutorWords(level), [level]);
  const categories = useMemo(() => ["all", ...Array.from(new Set(words.map((w) => w.scene).filter(Boolean)))], [words]);
  const filteredWords = useMemo(() => {
    const q = query.trim().toLowerCase();
    return words.filter((w) => {
      if (category !== "all" && w.scene !== category) return false;
      if (!q) return true;
      return [w.zh, w.pinyin, w.en, w.tl, w.sentence?.zh, w.sentence?.en, w.sentence?.tl].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [words, category, query]);
  const daily = useMemo(() => getDailyTutorItem(level, new Date()), [level]);
  const marks = useMemo(() => store.marks || {}, [store.marks]);
  const reviewWords = useMemo(() => words.filter((w) => marks[w.id] === "review" && (!schedules[w.id] || isDue(schedules[w.id]))), [words, marks, schedules]);
  const upcomingReview = useMemo(() => words.filter((w) => marks[w.id] === "review" && schedules[w.id] && !isDue(schedules[w.id]))
    .sort((a, b) => new Date(schedules[a.id].nextReviewAt) - new Date(schedules[b.id].nextReviewAt))[0] || null, [words, marks, schedules]);
  const knownCount = useMemo(() => words.filter((w) => marks[w.id] === "known").length, [words, marks]);

  function setMark(wordId, value) {
    applyResult(wordId, value === null ? "clear" : value);
    setStore((prev) => {
      const next = { ...prev, marks: { ...(prev.marks || {}), [wordId]: value } };
      if (value === null) delete next.marks[wordId];
      saveStore(next);
      return next;
    });
  }
  function startQuiz(sourceWords) {
    const qs = buildTutorQuiz(sourceWords, { count: Math.min(5, sourceWords.length), optionCount: 4 });
    setQuizQuestions(qs); setQuizAnswers({}); setQuizResult(null);
    setNotice(qs.length ? "" : pickLang(lang, "目前沒有可測驗的字卡。", "No cards available for quiz.", "Walang card na available para sa quiz."));
  }
  function submitQuiz() {
    const result = scoreTutorQuiz(quizQuestions, quizAnswers);
    setQuizResult(result);
    quizQuestions.forEach((q, i) => applyResult(q.id, quizAnswers[i] === q.answer ? "correct" : "wrong"));
    setStore((prev) => {
      const nextMarks = { ...(prev.marks || {}) };
      quizQuestions.forEach((q, i) => {
        if (quizAnswers[i] !== q.answer) nextMarks[q.id] = "review";
        else if (!nextMarks[q.id]) nextMarks[q.id] = "known";
      });
      const next = { ...prev, marks: nextMarks };
      saveStore(next);
      return next;
    });
  }
  const t = {
    title: pickLang(lang, "華語家教（菲律賓移工）", "Mandarin Tutor (Filipino Workers)", "Mandarin Tutor (para sa mga Pilipinong Manggagawa)"),
    intro: pickLang(lang, "未報名先預習、報名後複習：字卡與 23 單元課程同一批詞彙、同一份進度，換程度不重練。目標通過台灣華語檢定 N1 / N2 / A1 / A2。", "Preview before enrolling, review after: flashcards share the 23-unit course vocabulary and one progress record; switching level does not restart. Goal: pass TOCFL N1/N2/A1/A2.", "Layunin: pumasa sa Taiwan Chinese proficiency N1/N2/A1/A2, may pagpapakilala sa sarili at komunikasyon sa trabaho. Isang salita + isang pangungusap araw-araw, may flashcards, review, at quiz."),
    level: pickLang(lang, "程度", "Level", "Antas"),
    daily: pickLang(lang, "每日一字一句", "Daily Word + Sentence", "Araw-araw na Salita + Pangungusap"),
    cards: pickLang(lang, "字卡", "Flashcards", "Flashcards"),
    review: pickLang(lang, "複習字卡", "Review", "Review"),
    quiz: pickLang(lang, "練習測驗（不記錄成績）", "Practice quiz (not recorded)", "Practice quiz (hindi nire-record)"),
    talk: pickLang(lang, "自我介紹/職場", "Self-intro / Workplace", "Pagpapakilala / Trabaho"),
    today: pickLang(lang, "今天", "Today", "Ngayong araw"),
    sentence: pickLang(lang, "例句", "Sentence", "Pangungusap"),
    listen: pickLang(lang, "聽發音", "Listen", "Pakinggan"),
    scene: pickLang(lang, "分類", "Category", "Kategorya"),
    markReview: pickLang(lang, "加入複習", "Mark for review", "I-review"),
    markKnown: pickLang(lang, "我會了", "I know this", "Alam ko na"),
    clearMark: pickLang(lang, "清除標記", "Clear mark", "Alisin ang marka"),
    flip: pickLang(lang, "翻面看意思", "Flip card", "Baliktarin"),
    next: pickLang(lang, "下一張", "Next", "Susunod"),
    prev: pickLang(lang, "上一張", "Prev", "Nakaraan"),
    shuffle: pickLang(lang, "隨機", "Shuffle", "I-shuffle"),
    progress: pickLang(lang, "進度", "Progress", "Progreso"),
    known: pickLang(lang, "已會", "Known", "Alam na"),
    needReview: pickLang(lang, "要複習", "Need review", "Kailangang i-review"),
    startQuiz: pickLang(lang, "開始測驗（5題）", "Start quiz (5 questions)", "Simulan ang quiz (5 tanong)"),
    submit: pickLang(lang, "交卷看分數", "Submit", "Isumite"),
    score: pickLang(lang, "分數", "Score", "Iskor"),
    passed: pickLang(lang, "通過", "Passed", "Pasado"),
    notPassed: pickLang(lang, "再加油", "Keep practicing", "Mag-practice pa"),
    correct: pickLang(lang, "答對", "Correct", "Tama"),
    emptyReview: pickLang(lang, "目前沒有要複習的字卡。你可以在字卡按「加入複習」。", "No cards marked for review yet. Mark cards as review in Flashcards.", "Wala pang card na naka-review. Markahan ang card sa Flashcards."),
    selfIntro: pickLang(lang, "自我介紹模板", "Self-introduction templates", "Template ng pagpapakilala"),
    workplace: pickLang(lang, "職場溝通模板", "Workplace communication templates", "Template sa komunikasyon sa trabaho"),
    fillBlank: pickLang(lang, "____ 可以換成你的名字/年數/工作內容。", "Replace ____ with your name/years/work.", "Palitan ang ____ ng pangalan/taon/trabaho mo."),
    playSentence: pickLang(lang, "聽例句", "Listen sentence", "Pakinggan ang pangungusap"),
    search: pickLang(lang, "搜尋字/拼音/英文/Tagalog", "Search word/pinyin/English/Tagalog", "Hanapin salita/pinyin/English/Tagalog"),
    allCats: pickLang(lang, "全部分類", "All categories", "Lahat ng kategorya"),
    cardsCount: pickLang(lang, "字卡數", "Cards", "Cards"),
  };

  const activeCard = filteredWords.length ? filteredWords[(cardIndex + filteredWords.length) % filteredWords.length] : null;

  return (
    <div className={styles.wrap}>
      <div className={styles.head}>
        <h3 className={styles.title}>{t.title}</h3>
        <p className={styles.intro}>{t.intro}</p>
      </div>

      <div className={styles.levelRow}>
        <span className={styles.levelLabel}>{t.level}</span>
        <div className={styles.levelBtns}>
          {TUTOR_LEVELS.map((l) => (
            <button key={l.id} type="button" className={`${styles.levelBtn} ${level === l.id ? styles.levelBtnActive : ""}`} onClick={() => changeLevel(l.id)}>{l.id}</button>
          ))}
        </div>
        <div className={styles.goal}><strong>{levelLabel(level, lang)}</strong><span>{levelGoal(level, lang)}</span><span className={styles.countPill}>{t.cardsCount} {words.length}</span></div>
      </div>

      <div className={styles.tabs}>
        {[ ["daily", t.daily], ["cards", t.cards], ["review", `${t.review} (${reviewWords.length})`], ["quiz", t.quiz], ["talk", t.talk] ].map(([id, label]) => (
          <button key={id} type="button" className={`${styles.tab} ${tab === id ? styles.tabActive : ""}`} onClick={() => changeTab(id)}>{label}</button>
        ))}
      </div>

      {tab === "daily" && daily && (
        <section className={styles.panel}>
          <div className={styles.dailyMeta}>{t.today}：{daily.dateKey} · {level} {daily.index + 1}/{daily.total}</div>
          <div className={styles.dailyCard}>
            <div className={styles.dailyWord}>
              <div className={styles.zhBig}>{daily.item.zh}</div>
              <div className={styles.pinyin}>{daily.item.pinyin}</div>
              <div className={styles.meaning}><span className={styles.badge}>EN</span>{daily.item.en}</div>
              <div className={styles.meaning}><span className={styles.badge}>TL</span>{daily.item.tl}</div>
              <div className={styles.scene}>{t.scene}：{daily.item.scene || "-"}</div>
              <div className={styles.rowActions}>
                <button type="button" className={styles.btn} onClick={() => speak(daily.item.zh, "zh-TW", 0.85)}>🔊 {t.listen}</button>
                <button type="button" className={styles.btn} onClick={() => setMark(daily.item.id, "review")}>☆ {t.markReview}</button>
                <button type="button" className={styles.btnPrimary} onClick={() => setMark(daily.item.id, "known")}>✓ {t.markKnown}</button>
              </div>
            </div>
            <div className={styles.dailySentence}>
              <div className={styles.label}>{t.sentence}</div>
              <div className={styles.zhSentence}>{daily.item.sentence.zh}</div>
              <div className={styles.pinyin}>{daily.item.sentence.pinyin}</div>
              <div className={styles.meaning}><span className={styles.badge}>EN</span>{daily.item.sentence.en}</div>
              <div className={styles.meaning}><span className={styles.badge}>TL</span>{daily.item.sentence.tl}</div>
              <div className={styles.rowActions}>
                <button type="button" className={styles.btn} onClick={() => speak(daily.item.sentence.zh, "zh-TW", 0.8)}>🔊 {t.playSentence}</button>
              </div>
            </div>
          </div>
        </section>
      )}

      {tab === "cards" && (
        <section className={styles.panel}>
          <div className={styles.filters}>
            <input className={styles.search} value={query} onChange={(e) => { setQuery(e.target.value); setCardIndex(0); setFlipped(false); }} placeholder={t.search} />
            <select className={styles.select} value={category} onChange={(e) => { setCategory(e.target.value); setCardIndex(0); setFlipped(false); }}>
              {categories.map((c) => <option key={c} value={c}>{c === "all" ? t.allCats : c}</option>)}
            </select>
            <span className={styles.filterMeta}>{filteredWords.length} / {words.length}</span>
          </div>

          {activeCard ? (
            <div className={styles.flashArea}>
              <div className={styles.cardCounter}>
                <span>{(cardIndex % filteredWords.length) + 1} / {filteredWords.length}</span>
                <span className={styles.counterDot}>{"\u00B7"}</span>
                <span>{activeCard.scene || level}</span>
              </div>

              <div className={styles.stage}>
                <div
                  role="button"
                  tabIndex={0}
                  className={`${styles.card} ${flipped ? styles.cardFlipped : ""}`}
                  onClick={() => setFlipped((v) => !v)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setFlipped((v) => !v); }
                  }}
                  aria-pressed={flipped}
                  aria-label={t.flip}
                >
                  <div className={`${styles.face} ${styles.faceFront}`} aria-hidden={flipped}>
                    <div className={styles.faceTop}>
                      <span className={styles.faceTag}>{level}</span>
                      <span className={styles.faceHint}>{t.flip}</span>
                    </div>
                    <div className={styles.frontBody}>
                      <div className={styles.cardWord}>{activeCard.zh}</div>
                      <div className={styles.cardPinyin}>{activeCard.pinyin}</div>
                    </div>
                    <div className={styles.faceBottom}>
                      <span className={styles.tapPill}>{"\u21BB"} {t.flip}</span>
                    </div>
                  </div>

                  <div className={`${styles.face} ${styles.faceBack}`} aria-hidden={!flipped}>
                    <div className={styles.faceTop}>
                      <span className={styles.faceTag}>{activeCard.scene || level}</span>
                      <span className={styles.faceHint}>{t.flip}</span>
                    </div>
                    <div className={styles.backBody}>
                      <div className={styles.backWord}>{activeCard.zh}</div>
                      <div className={styles.backPinyin}>{activeCard.pinyin}</div>
                      <div className={styles.meaningBlock}>
                        <div className={styles.meaningRow}><span className={styles.badge}>EN</span><span className={styles.meaningText}>{activeCard.en}</span></div>
                        <div className={styles.meaningRow}><span className={styles.badge}>TL</span><span className={styles.meaningText}>{activeCard.tl}</span></div>
                      </div>
                      <div className={styles.sentenceBox}>
                        <div className={styles.sentenceLabel}>{t.sentence}</div>
                        <div className={styles.sentenceZh}>{activeCard.sentence.zh}</div>
                        <div className={styles.sentencePy}>{activeCard.sentence.pinyin}</div>
                        <div className={styles.sentenceTr}>{activeCard.sentence.en}</div>
                        <div className={styles.sentenceTr}>{activeCard.sentence.tl}</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className={styles.cardNav}>
                <button type="button" className={styles.navBtn} onClick={() => { setCardIndex((i) => (i - 1 + filteredWords.length) % filteredWords.length); setFlipped(false); }} aria-label={t.prev}>{"\u2190"}</button>
                <button type="button" className={styles.navBtnMain} onClick={() => speak(flipped ? activeCard.sentence.zh : activeCard.zh, "zh-TW", flipped ? 0.8 : 0.85)} aria-label={t.listen}>{"\uD83D\uDD0A"} {t.listen}</button>
                <button type="button" className={styles.navBtn} onClick={() => { setCardIndex((i) => (i + 1) % filteredWords.length); setFlipped(false); }} aria-label={t.next}>{"\u2192"}</button>
              </div>

              <div className={styles.markActions}>
                <button type="button" className={`${styles.markBtn} ${marks[activeCard.id] === "review" ? styles.markBtnReviewActive : ""}`} onClick={() => setMark(activeCard.id, marks[activeCard.id] === "review" ? null : "review")}>{"\u2606"} {t.markReview}</button>
                <button type="button" className={`${styles.markBtn} ${styles.markBtnKnown} ${marks[activeCard.id] === "known" ? styles.markBtnKnownActive : ""}`} onClick={() => setMark(activeCard.id, marks[activeCard.id] === "known" ? null : "known")}>{"\u2713"} {t.markKnown}</button>
              </div>
              <div className={styles.progressText}>{t.known} {knownCount}/{words.length} {"\u00B7"} {t.needReview} {reviewWords.length}</div>
            </div>
          ) : <p className={styles.muted}>{pickLang(lang, "沒有符合的字卡。", "No matching cards.", "Walang tumugmang card.")}</p>}
        </section>
      )}

      {tab === "review" && (
        <section className={styles.panel}>
          {reviewWords.length === 0 ? <p className={styles.muted}>{upcomingReview
            ? pickLang(lang, `今天到期的字卡都複習完了，下次複習：${new Date(schedules[upcomingReview.id].nextReviewAt).toLocaleDateString()}`, `All due cards reviewed. Next review: ${new Date(schedules[upcomingReview.id].nextReviewAt).toLocaleDateString()}`, `Tapos na ang review ngayon. Susunod: ${new Date(schedules[upcomingReview.id].nextReviewAt).toLocaleDateString()}`)
            : t.emptyReview}</p> : (
            <div className={styles.reviewList}>
              {reviewWords.map((w) => (
                <div key={w.id} className={styles.reviewItem}>
                  <div className={styles.reviewMain}>
                    <div className={styles.zhMid}>{w.zh} <span className={styles.pinyinInline}>{w.pinyin}</span></div>
                    <div className={styles.smallMeaning}>{w.en} / {w.tl}</div>
                    <div className={styles.smallMeaning}>{w.sentence.zh}</div>
                    <div className={styles.pinyinSmall}>{w.sentence.en}</div>
                  </div>
                  <div className={styles.reviewActions}>
                    <button type="button" className={styles.btn} onClick={() => speak(w.zh, "zh-TW", 0.85)}>🔊</button>
                    <button type="button" className={styles.btnPrimary} onClick={() => setMark(w.id, "known")}>✓</button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {reviewWords.length > 0 && <div className={styles.rowActions}><button type="button" className={styles.btnPrimary} onClick={() => { changeTab("quiz"); startQuiz(reviewWords); }}>{t.startQuiz}</button></div>}
        </section>
      )}

      {tab === "quiz" && (
        <section className={styles.panel}>
          <div className={styles.rowActions}>
            <button type="button" className={styles.btnPrimary} onClick={() => startQuiz(words)}>{t.startQuiz}</button>
            {reviewWords.length > 0 && <button type="button" className={styles.btn} onClick={() => startQuiz(reviewWords)}>{t.review} ({reviewWords.length})</button>}
          </div>
          {notice && <p className={styles.muted}>{notice}</p>}
          {quizQuestions.length > 0 && (
            <div className={styles.quizList}>
              {quizQuestions.map((q, i) => {
                const picked = quizAnswers[i];
                const graded = !!quizResult;
                return (
                  <div key={q.id + i} className={styles.quizItem}>
                    <div className={styles.quizPrompt}><span className={styles.qNo}>{i + 1}.</span>{' '}
                      {q.type === "listening" ? <><span>{pickLang(lang, "聽發音，選正確意思", "Listen and choose the meaning", "Makinig at piliin ang kahulugan")}</span>{' '}
                        <button type="button" className={styles.iconBtn} onClick={() => speak(q.zh, "zh-TW", 0.85)}>🔊 {t.listen}</button>
                        {graded && <strong className={styles.zhMid}> {q.zh}</strong>}</>
                      : q.type === "tone" ? <><strong className={styles.zhMid}>{q.zh}</strong> <span className={styles.pinyinInline}>{q.pinyin}</span> <span>{pickLang(lang, "是第幾聲？", "Which tone?", "Anong tono?")}</span>
                        <button type="button" className={styles.iconBtn} onClick={() => speak(q.zh, "zh-TW", 0.85)}>🔊</button></>
                      : q.type === "cloze" ? <><strong className={styles.zhMid}>{q.prompt}</strong> <span>{pickLang(lang, "空格填哪個詞？", "Fill in the blank", "Punan ang patlang")}</span></>
                      : <><strong className={styles.zhMid}>{q.zh}</strong> <span className={styles.pinyinInline}>{q.pinyin}</span>
                        <button type="button" className={styles.iconBtn} onClick={() => speak(q.zh, "zh-TW", 0.85)}>🔊</button></>}
                    </div>
                    <div className={styles.options}>
                      {q.options.map((opt) => {
                        const isPicked = picked === opt;
                        const isAnswer = q.answer === opt;
                        let cls = styles.option;
                        if (graded && isAnswer) cls += ` ${styles.optionCorrect}`;
                        else if (graded && isPicked && !isAnswer) cls += ` ${styles.optionWrong}`;
                        else if (isPicked) cls += ` ${styles.optionPicked}`;
                        return (
                          <label key={opt} className={cls}>
                            <input type="radio" name={`q-${i}`} checked={isPicked} onChange={() => !graded && setQuizAnswers((a) => ({ ...a, [i]: opt }))} disabled={graded} />
                            <span>{opt}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              <div className={styles.rowActions}>
                {!quizResult ? <button type="button" className={styles.btnPrimary} onClick={submitQuiz} disabled={Object.keys(quizAnswers).length < quizQuestions.length}>{t.submit}</button>
                  : <div className={styles.resultBox}><strong>{t.score}: {quizResult.percent}%</strong> <span>({t.correct} {quizResult.correct}/{quizResult.total})</span> <span className={quizResult.passed ? styles.pass : styles.fail}>{quizResult.passed ? t.passed : t.notPassed}</span></div>}
              </div>
            </div>
          )}
        </section>
      )}

      {tab === "talk" && (
        <section className={styles.panel}>
          <div className={styles.templateBlock}>
            <h4 className={styles.blockTitle}>{t.selfIntro}</h4>
            <p className={styles.muted}>{t.fillBlank}</p>
            <div className={styles.templateList}>
              {SELF_INTRO_TEMPLATES.map((tpl) => (
                <div key={tpl.id} className={styles.templateItem}>
                  <div className={styles.zhSentence}>{tpl.zh}</div>
                  <div className={styles.pinyin}>{tpl.pinyin}</div>
                  <div className={styles.meaning}><span className={styles.badge}>EN</span>{tpl.en}</div>
                  <div className={styles.meaning}><span className={styles.badge}>TL</span>{tpl.tl}</div>
                  <button type="button" className={styles.btn} onClick={() => speak(tpl.zh.replace(/____/g, ""), "zh-TW", 0.8)}>🔊 {t.listen}</button>
                </div>
              ))}
            </div>
          </div>
          <div className={styles.templateBlock}>
            <h4 className={styles.blockTitle}>{t.workplace}</h4>
            <div className={styles.templateList}>
              {WORKPLACE_TEMPLATES.map((tpl) => (
                <div key={tpl.id} className={styles.templateItem}>
                  <div className={styles.zhSentence}>{tpl.zh}</div>
                  <div className={styles.pinyin}>{tpl.pinyin}</div>
                  <div className={styles.meaning}><span className={styles.badge}>EN</span>{tpl.en}</div>
                  <div className={styles.meaning}><span className={styles.badge}>TL</span>{tpl.tl}</div>
                  <button type="button" className={styles.btn} onClick={() => speak(tpl.zh.replace(/____/g, ""), "zh-TW", 0.8)}>🔊 {t.listen}</button>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}




