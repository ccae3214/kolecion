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

Review status:
- `course-source` vocabulary / `existing-course-content` examples: from existing course content (135 example sentences).
- `curated-draft-needs-native-review`: 5 Taiwan-context vocabulary terms + their 5 curated real-life examples (drafted for realistic Taiwan use; **still needs native-speaker review before final use**).
- `draft-generated-needs-native-review`: 860 generated vocabulary-practice examples (safe study frames, not natural conversation). **Needs native-speaker review/rewriting before production conversational use.**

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
