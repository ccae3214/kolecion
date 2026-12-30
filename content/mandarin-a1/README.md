# Mandarin A1 vocabulary and audio manifest

Build the structured master list and TTS manifest from the course source files:

```powershell
node scripts/build-mandarin-a1-vocabulary.mjs
```

Validate generated content (IDs/refs/counts/review statuses/manifest paths):

```powershell
node scripts/check-mandarin-a1-content.mjs
```

Generated files:

- `vocabulary-master.json`: platform import source with stable IDs, Traditional Chinese, pinyin, English, Filipino/Tagalog, separated teaching notes (`noteEn`/`noteTl`), source unit, category, review status, and linked example IDs.
- `vocabulary-master.csv`: spreadsheet-friendly term table (includes note and review-status columns).
- `example-review.csv`: spreadsheet for reviewing each Chinese sentence, pinyin, English, Tagalog, separated notes, source and review status.
- `tts-manifest.json`: one audio job per word and per example sentence. Each job specifies a normal WAV and a 0.75x slow WAV output path under `public/`.

## Current source coverage

The 20 source units provide 995 vocabulary entries and 135 example sentences. Five Taiwan-context terms were added to reach 1,000 entries: 站牌、月台、騎樓、休息日、轉乘. Those 5 terms are placed in the `Living in Taiwan` category (aligned with the existing category) and each has a curated real-life example sentence.

Current totals (regenerated): 1,000 vocabulary entries, 1,000 example sentences, 1,000 word utterances + 1,000 sentence utterances = 2,000 TTS jobs (4,000 output clips at two speeds). Every term links to at least one example.

Review status (1,999 of 2,000 entries are `native-reviewed`; the 時薪 example sentence is `curated-draft-needs-native-review` since 2026-12-30, when its amount changed from 180 to 205 for the 2027 minimum hourly wage and the English/Tagalog wording still needs a fresh native-speaker review — see the `review` block in `vocabulary-master.json`):
- **2026-12-12 Filipino (tl) review.** Claude (AI), acting as a Filipino native-speaker reviewer, read all 1,386 English → Filipino course entries (unit names, learning notes, vocabulary, example sentences and dialogue lines) in full. 42 entries were rewritten and 4 learning-note paragraphs were corrected (for example the ordinal prefix, NT dollars no longer shown as `piso`, `hindi makadumi` → `hirap dumumi`, `tumutulong sipon` → `tumutulo ang sipon`, "turn over in bed" wording, and the unnatural "salamat sa pagod mo" calque). The fixes live in `scripts/mandarin-a1/units-*.mjs`; regenerate with the two build scripts.
- The 5 Taiwan-context terms and their 5 examples were reviewed and rewritten where needed.
- The 860 vocabulary example sentences (see below) were written in Filipino at the same time as the Chinese and English, in natural everyday Filipino, and checked in the same pass.
- `review.humanSignOff` is `false`: this is an AI review, not a human sign-off. Before using the content as a formal native-speaker approval record, have a human Filipino speaker confirm it, then set `humanSignOff` to `true` in `scripts/build-mandarin-a1-vocabulary.mjs` and rebuild.
- **2026-12-12 Chinese (zh / pinyin) review.** Claude (AI), acting as a Taiwan Mandarin teacher, read all 1,336 unique Chinese rows (995 vocabulary, 135 examples, 206 dialogue lines) and the 23 unit notes, cross-checked every pinyin string with an automatic converter (differences were Taiwan readings such as `lèsè`, `xiě`, `xīngqí`, which are intentional), and fixed: `兒子` → `érzi`, `老婆` → `lǎopó`, ten less natural dialogue lines (for example `你叫我陳太太` → `你可以叫我陳太太`, `不客氣，小心！` → `不客氣，路上小心！`, `我想起來` → `我想起床`, `這台機台` → `這台機器`, the residence-permit line now says 換新的居留證 to match its English), English glosses for `孫子` and `罵人`, and the example sentences (see below). Recorded in `review.zh` with `humanSignOff: false`.
- Courses that were already imported into a training center keep their old text (the import button never overwrites). To bring such a course up to date, run `scripts/update-mandarin-a1-course.sql` (it overwrites the units by position, so back up first).
- Older statuses (`course-source`, `existing-course-content`, `curated-draft-needs-native-review`, `draft-generated-needs-native-review`) are still accepted by `check-mandarin-a1-content.mjs`; provenance stays in each row's `source` field.

## Vocabulary example sentences (2026-12-12)

Every vocabulary entry has an example sentence that uses the word in a natural situation (caregiving, factory, farm, shopping, medical, daily life in Taiwan). The earlier drill-style frames ("請跟我唸…", "這個詞是…") were removed.

- Source: `scripts/mandarin-a1/sentences/*.txt`, one line per word: `詞 | 中文句子 | English | Filipino`. Chinese is Taiwan Mandarin at A1 level; the sentence must contain the word.
- Pinyin: `python3 scripts/mandarin-a1/make-sentence-pinyin.py` (needs `pip install pypinyin jieba`; the Traditional-Chinese jieba dictionary is downloaded to `scripts/mandarin-a1/.cache/` on first run). It writes `scripts/mandarin-a1/practice-sentences.json` and **verifies every sentence**: the course pinyin of the target word (Taiwan readings, neutral tones) must appear in the sentence pinyin. It follows the course style (`yí ge`, `yì bēi shuǐ`, `bú là`, `zhège`, `xià ge yuè`, `yìbǎi wǔshí`, `dì-èr cì`, `sānshí'èr`, `yī yī jiǔ`).
- Build: `node scripts/build-mandarin-a1-vocabulary.mjs` picks the sentence by word (`source: vocabulary-example`). Run the pinyin script first whenever a `.txt` file changes.
- Words that already had a course example, plus the 5 Taiwan terms, keep those examples; 40 words get a second sentence so the total stays at exactly 1,000.

## Data notes

- `en` / `tl` are kept as plain translations; pronunciation/usage teaching notes are split into `noteEn` / `noteTl` (extracted where the source embedded them in parentheses).
- Generated practice examples are intentionally labeled as draft practice frames (see `noteEn`/`noteTl` on those rows) so they are not mistaken for finalized conversational content.

## Batch synthesis (TTS)

`scripts/generate_breezyvoice_batch.py` loads the official BreezyVoice code once, synthesizes each normal clip, and creates its 0.75x copy with FFmpeg. It resumes by skipping existing files; `--force` regenerates them.

Pilot first (recommended), then full batch:

```powershell
python scripts/generate_breezyvoice_batch.py `
  --breezyvoice-dir C:\models\BreezyVoice `
  --speaker-prompt-audio C:\voices\zh-tw-teacher.wav `
  --speaker-prompt-text "請填入提示音檔逐字稿" `
  --limit 5
```

Before full synthesis, confirm:
- Official BreezyVoice inference repo + Python 3.10 dependencies are installed (HF model snapshot alone is not executable).
- A licensed Taiwan Mandarin speaker prompt WAV + exact transcript are available.
- Pilot QC passes (tone/pronunciation, truncation/silence, filename/path, normal vs 0.75x speed).
