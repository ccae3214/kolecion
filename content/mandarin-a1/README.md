# Mandarin A1 vocabulary and audio manifest

Build the structured master list and TTS manifest from the course source files:

```powershell
node scripts/build-mandarin-a1-vocabulary.mjs
```

Generated files:

- `vocabulary-master.json`: platform import source with stable IDs, Traditional Chinese, pinyin, English, Filipino/Tagalog, source unit, category, example sentences, and each sentence's review status.
- `vocabulary-master.csv`: spreadsheet-friendly bilingual term table.
- `example-review.csv`: spreadsheet for reviewing each Chinese sentence, pinyin, English gloss, Tagalog translation, source and review status.
- `tts-manifest.json`: one audio job per word and available example sentence. Each job specifies a normal WAV and a 0.75x slow WAV output path under `public/`.

## Current source coverage

The 20 source units provide 995 vocabulary entries and 135 example sentences. Five Taiwan-context terms were added to reach 1,000 entries: 站牌、月台、騎樓、休息日、轉乘. Five more curated examples bring the imported sentence count to 140. Another 860 vocabulary-practice examples fill the gaps and bring the total to 1,000 sentences; every term now links to at least one example. The TTS manifest contains 1,000 word utterances and 1,000 sentence utterances, or 4,000 output clips for two speeds.

The 860 newly drafted practice examples use five varied study, meaning-check, and sentence-making frames. They include English and Tagalog counterparts and are marked `needs-native-speaker-review`; review these before using them as finalized conversational examples. Existing source and curated example sentences are preserved and marked separately.

## Batch synthesis

`scripts/generate_breezyvoice_batch.py` loads the official BreezyVoice code once, synthesizes each normal clip, and creates its 0.75x copy with FFmpeg. It resumes by skipping existing files; `--force` regenerates them. Use `--limit 5` for a small pilot before the full batch:

```powershell
python scripts/generate_breezyvoice_batch.py `
  --breezyvoice-dir C:\models\BreezyVoice `
  --speaker-prompt-audio C:\voices\zh-tw-teacher.wav `
  --speaker-prompt-text "請填入參考音檔逐字稿" `
  --limit 5
```

The batch runner is ready, but synthesis has not been run: the local machine currently has only the Hugging Face model snapshot. The official inference repository and Python 3.10 dependency environment are not installed, and synthesis needs a licensed Taiwan Mandarin speaker prompt WAV plus its exact transcript. The Hugging Face model alone is not an executable TTS environment.
