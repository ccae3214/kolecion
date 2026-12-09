# Mandarin A1（Kolecion）菲律賓語講解影片產生流程

把 `scripts/mandarin-a1/*.mjs` 的課程內容做成每個單元的菲律賓語講解 PPT 與影片：
講解者用菲律賓語說明，中文練習「唸一次 → 停 1 秒 → 再唸一次」，講到哪裡就在投影片上框出哪個文字框。

## 一鍵跑一個或多個單元

```bash
bash scripts/mandarin_a1_fil/run_units.sh 3 23   # 依序做第 3–23 單元，一個單元完整做完才做下一個
```

每個單元依序執行：

| 步驟 | 腳本 | 產出 |
|---|---|---|
| 1. 投影片 | `build_deck.py --unit N` | `deliverables/mandarin-a1-unitN-fil/*.pptx`、`slides/*.png`、元素座標 |
| 2. 語音 | `generate_voice.py --unit N --only zh` 與 `--only fil`（平行） | `tmp/unitN_fil/voice/`，每個音檔通過檢查才產生下一個 |
| 3. 影片 | `render_video.py --unit N` | `.mp4`（含內嵌字幕）、`.srt`、`.vtt`、時間軸 JSON |
| 4. 報告 | `write_report.py --unit N` | `QA-report.md`（每個音檔的嘗試次數、辨識結果、建議人工試聽項目） |

某個音檔一直不通過時會整輪重試（失敗的音檔每輪換新 seed），4 輪仍失敗就停在該單元，不會跳過。

網站讀取 `public/videos/mandarin-a1-unit-{N}-fil.mp4|mp3|vtt`；MP3 以 `ffmpeg -i <mp4> -vn -c:a libmp3lame -q:a 2` 從影片抽出。

## 本機模型（都在 CPU 上跑）

- 菲律賓語講解：VoxCPM2（`openbmb/VoxCPM2`），所有單元共用同一位老師聲音。
- 中文：MOSS-TTS-Local-Transformer（`scripts/moss_tts.py`），**只輸入拼音＋聲調數字**，不輸入漢字。每次最多產生「6 × 音節數 + 25」個音訊 token（每秒 12.5 個；現有音檔最多只用到 41%），模型停不下來時幾秒內就截斷，不會跑到 512 個（曾經一次跑了 2 小時）。
- 聲音參考檔放在 `voices/`（進 git）：`teacher_reference_fil.wav` 是菲律賓語老師、`mandarin_reference_zh.wav` 是中文聲音。所有單元都用這兩個檔，換掉會讓新產生的音檔跟現有影片聲音不一樣。
- 分段產生的中文句子（標點處切開，以 0.35 秒靜音接起來）在 `render_video.py` 合成影片時由 `join_fix.py` 處理接縫：停頓前淡出、停頓後淡入，停頓填入很輕的背景音，避免標點處有喀聲。存起來的音檔不改，之後重做某一段時仍找得到接縫。
- 檢查：whisper-small（語音辨識，以 bf16 載入，約 0.83 GB；`KOLECION_WHISPER_DTYPE=float32` 改回 1.69 GB 的 fp32）。2026-12-09 在 36 段中文上 bf16 與 fp32 的辨識和限定選擇結果相同、菲律賓語 10 段都通過；whisper-base 雖然更小，但 23 個好的單音節有 8 個判不通過、「腳」會無限重複，不能用。單音節 whisper 寫不出來時改問 Cohere Transcribe 2 Nano（`CohereLabs/cohere-transcribe-2.0-nano`，450M，以 bf16 載入）。
  - Transcribe 2 需要 Python 3.11+ 與 GitHub 主線版 transformers（`cohere_asr_v2`），所以裝在獨立的 venv，不動上面這組套件：
    `py -3.14 -m venv %USERPROFILE%\venvs\cohere-transcribe2`，裝 `torch`（CPU 版）、`transformers[audio] @ git+https://github.com/huggingface/transformers`、`soundfile`、`librosa`、`accelerate`，再 `hf download CohereLabs/cohere-transcribe-2.0-nano`。
  - `qa.py` 第一次需要時才啟動 `t2_worker.py`（模型常駐約 1.4 GB，之後每個單音節約 0.12 秒）。venv 在別處就設 `KOLECION_T2_PYTHON` 指向它的 `python.exe`；`KOLECION_T2=0` 或找不到 venv 時跳過這一步，行為和以前一樣。
  - 換模型或精度：`KOLECION_T2_MODEL`（例如 `CohereLabs/cohere-transcribe-2.0`，2B 標準版）、`KOLECION_T2_DTYPE`（`bfloat16`／`float32`）。2026-12-09 在 23 個單音節上比較：

    | 組合 | 常駐記憶體 | 每段 | whisper 聽不出的 11 個認出 |
    |---|---|---|---|
    | Nano bf16（預設） | 1.4 GB | 0.12 秒 | 9（錯 半、往） |
    | 標準版 bf16 | 4.5 GB | 0.31 秒 | 8（錯 點、半、滿） |
    | 標準版 fp32 | 8.4 GB | 0.38 秒 | 8 |

    bf16 與 fp32 的辨識結果逐字相同。Nano 的句子辨識比標準版差（灌食→钻石），但句子不送 Transcribe 2。

## 拼音（`pinyin_tts.py`）

課程拼音（聲調符號）自動轉成 MOSS 官方的 pypinyin TONE3 格式：一到四聲加數字、輕聲不加數字（`xie4 xie`）、ü 寫成 v。
音節切分限定「一個漢字一個音節」，並遵守 a/o/e 開頭的音節前須有隔音符號的規則（`kěnéng` → `ke3 neng2`）。
送給模型的是實際唸法：三聲連讀變調自動處理（`nǐ hǎo` → `ni2 hao3`），不／一 的變調依課程標注。

## 每個音檔的檢查（`qa.py`）

1. 訊號：非空、不靜音、削波 < 0.1%、無異常中斷、非雜訊、長度合理。
2. 單音節：只能有一個音量峰（防重複／連音）、≤ 0.8 秒（防拖音），第 1–4 聲用音高曲線檢查聲調。
3. 尾音：語音一結束就切掉並淡出（`finish_mandarin`）；最後約 150 ms 不能有高頻雜訊／破音。只有尾音問題時，先切到最後有聲處再完整重檢一次。
4. 內容：whisper 辨識後比對拼音，**每個音節都要聽到、不能多也不能少**（擋下「移工过」「阿嬷嬷」「認識你／您」），聲母與鼻音韻尾必須相同。
   - whisper 寫成英文字母或同音英文字（E→yi、Bye→bai）時換回對應拼音；阿拉伯數字換成中文數字。
   - 單音節寫不出來時，先交給 Transcribe 2 辨識，用同樣的規則比對（manifest 記在 `second_asr`）；它寫出漢字時拼音必須完全相同（不套用上面的近似拼寫，否則 滿 man→门 men 會通過）。whisper 直接通過的字 Transcribe 2 反而會錯幾個（Nano：大→爸、擦→草），所以只當備援、不取代 whisper。
   - 兩個都寫不出來時，改在發音相近的真實字之間打分，正確字必須最高（限定選擇，報告標「建議人工聽」）。
   - 寫出正確的詞但分不出台灣讀音（垃圾 lèsè）時通過並標記。
5. 單字試完仍唸不清楚時，改練含該字的短詞（數字＋個、課程詞彙或 `PHRASE_CARRIERS`），單字卡不變、字幕顯示實際唸的短詞。

## 重新檢查、試聽與讀音核對

- `reverify.py --unit N [--apply] [--force "字,詞"]`：用目前的規則重檢已產生的音檔（不重跑 TTS）；`--apply` 套用收尾修剪並把不合格的標成重做，`--force` 強制重做人工試聽指出的項目。同一單元不要重複 `--apply`（會重複修剪）。
- `make_review.py`：產生 `deliverables/review/index.html` 試聽頁（每個音檔可勾「有問題」、寫備註、複製清單）；以 `python -m http.server` 在專案根目錄開啟。`--flagged` 只列 `tmp/review_flags.json` 標記的音檔，每個有 A/B/C… 版本可選。
- 複聽標記：`tmp/review_flags.json`（`{"id", "flags": [{"unit", "zh", "note", "targets": [[字, 聲調]], "focus", "parts"}]}`）。`generate_voice.py` 會把標記的音檔重做成幾個合格版本（`ZH_CANDIDATES`，預設 3），依目標字聲調、收尾雜音排序，其他段落沿用舊錄音。
- `polish.py --paste 檔名`：把試聽頁「複製結果」的文字存成檔案後直接套用：`選 A–F` 換成該版本（`make_review.py --flagged`），`選 新1／新2／新（未通過）` 換成整句版本（`whole_takes.py`），`選 現有` 不動。
- `whole_takes.py "單元:句子" …`：替指定句子整句一次產生（最多 5 次、2 個通過就停；都不通過時保留第一次給人聽），產生 `deliverables/review/whole.html` 對照現有分段版本。
- `polish.py [--spec 檔名]`：不重跑 TTS 的後製（規格在 `tmp/polish_round.json`）：套用選定版本、每段柔和收尾、剪掉唸完後多出的一小聲、用 Praat PSOLA 改單一字的音高（如阿嬤的 á），或把核可過的詞接到句首；原檔備份在 `zh/round1/`。
- `trailing_sweep.py [--min-db -15] [--apply]`：找出唸完後隔一段靜音又冒出一小聲的音檔並剪掉；剪前剪後用 Whisper 比對，字沒少才剪，並加入複聽（A 剪掉、B 原本）。
- `audit_moe.py <dict-revised.json.xz> tmp/a1_units.json <out.md>`：把課程拼音逐條對照教育部《重編國語辭典修訂本》（g0v moedict-data），列出不一致；`KEEP` 放刻意保留的台灣讀音（目前只有阿嬤 ámà）。

## 聆聽回饋的處理順序

1. `make_review.py` 產生試聽頁，聽完把「複製清單」貼回來。
2. 念錯的字：寫進 `tmp/review_flags.json`（`targets` 填字和正確聲調，`focus: "targets"` 只重做含該字的那一段）。**新一輪要換新的 `id`，而且只列這一輪要重做的**：換了 `id` 之後，檔案裡每個標記都會重做。
3. `generate_voice.py --unit N --only zh` 產生候選版本，再用 `make_review.py --flagged` 試聽，把結果貼成檔案後跑 `polish.py --paste`。
4. 標點處的喀聲：`render_video.py` 會用 `join_fix.py` 處理，不必重做語音。整句一次產生（`whole_takes.py`）在 2026-12-09 試過 6 句，5 次內只有 3 句有通過的版本，而且常在句尾多出一兩個音，所以預設仍是分段；只有聽起來明顯比較好的個別句子才換成整句版本。
5. whisper 會把「您」寫成「你」，自動檢查分不出來（連真的念成 nǐ 的分數都差不多），所以這種情況由人聽決定；聽過沒問題的「新（未通過）」也可以用 `polish.py --paste` 套用，manifest 會記錄是聆聽確認的。
6. 重新合成影片後，把 `.mp4`、`.vtt` 和抽出的 `.mp3` 放進部署資料夾的 `public/videos`，再部署。部署資料夾有未提交的變更時，部署第一步就會失敗。

## 單元內容

- 第 1、2 單元：`content.py`、`content_unit2.py`（手寫講稿與版面）。
- 第 3–23 單元（20–22 是補充單元，23 是總複習）：`content_auto.py` 由課程資料（`export_units.mjs` 匯出）自動排版，搭配 `units_notes.py` 的各單元菲律賓語說明（目標、句型與發音、對話情境、文化提醒）。
- `unit.py` 依 `--unit N` 選擇單元內容與輸出路徑。

## 需求

Python 3.10+：`voxcpm`、`transformers`、`torch`、`soundfile`、`librosa`、`pypinyin`、`python-pptx`、`Pillow`；`ffmpeg`；Windows 字型 Microsoft JhengHei／YaHei。
`tmp/`、`deliverables/` 不進版控。
