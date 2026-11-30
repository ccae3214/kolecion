"""Generate and verify every voice clip for the Unit 1 Filipino lesson, one clip at a time.

Filipino narration: local VoxCPM2 (openbmb/VoxCPM2), one designed teacher voice reused for all segments.
Mandarin practice:  local MOSS-TTS (OpenMOSS-Team/MOSS-TTS-Local-Transformer), input is ONLY
                    tone-numbered Pinyin (spoken tones after sandhi), never Chinese characters.

Each clip is checked by qa.py right after it is generated (signal integrity, Whisper transcript,
and the F0 contour for single-syllable tones 1-4). A clip that fails is regenerated with a new seed;
the next clip is only generated after the current one passes. If a clip keeps failing, the run stops.

Results are cached in <work>/manifest.json so an interrupted run resumes where it stopped.

Usage: python scripts/mandarin_a1_fil/generate_voice.py [--unit N] [--only fil|zh]
"""
import argparse
import gc
import hashlib
import json
import re
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.stderr.reconfigure(encoding="utf-8", errors="replace")

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import qa  # noqa: E402
from pinyin_tts import is_hanzi  # noqa: E402
from unit import FIL_REFERENCE, SLIDES, WORK_DIR  # noqa: E402

SR = 24_000
PART_GAP = 0.35  # pause between sentences/syllables marked with " | "
FIL_ATTEMPTS = 6
ZH_ATTEMPTS = 24
ZH_SINGLE_ATTEMPTS = 80
FIL_VOICE = ("A clear, warm, friendly adult Filipina teacher speaking Tagalog with natural Filipino "
             "pronunciation, at a calm, moderate pace.")
FIL_REFERENCE_TEXT = ("Magandang araw sa inyong lahat. Ako ang inyong guro. "
                      "Makinig nang mabuti at ulitin ang bawat salita.")
ZH_REFERENCE = ROOT / "tmp" / "unit1_fil" / "ref" / "mandarin_demo_voice_reference.wav"


def key_of(kind, text):
    return f"{kind}-{hashlib.sha1(text.encode('utf-8')).hexdigest()[:12]}"


def to_sr(audio, rate):
    import librosa
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    return audio if rate == SR else librosa.resample(audio, orig_sr=rate, target_sr=SR)


def trim(audio, rate, pad=0.06):
    frame = int(rate * 0.01)
    rms = np.array([np.sqrt(np.mean(audio[i:i + frame] ** 2)) for i in range(0, len(audio) - frame, frame)])
    on = np.flatnonzero(rms > max(0.004, 0.03 * rms.max()))
    if on.size == 0:
        return audio
    a = max(0, on[0] * frame - int(pad * rate))
    b = min(len(audio), (on[-1] + 1) * frame + int(pad * rate))
    return audio[a:b]


def finish_mandarin(audio, rate, lead=0.06, tail=0.04):
    """Trim a Mandarin clip: keep a short lead-in, cut right after the speech ends and fade out, so faint
    hiss or a codec burst after the last syllable is not kept."""
    frame = int(rate * 0.01)
    rms = np.array([np.sqrt(np.mean(audio[i:i + frame] ** 2)) for i in range(0, len(audio) - frame, frame)])
    if rms.size == 0 or rms.max() <= 0:
        return audio
    start = np.flatnonzero(rms > max(0.004, 0.03 * rms.max()))
    end = np.flatnonzero(rms > 0.06 * rms.max())
    a = max(0, start[0] * frame - int(lead * rate))
    b = min(len(audio), (end[-1] + 1) * frame + int(tail * rate))
    out = audio[a:b].copy()
    fade = min(len(out), int(tail * rate))
    out[len(out) - fade:] *= np.linspace(1.0, 0.0, fade, dtype=np.float32)
    return out


def cut_to_last_voiced(audio, rate, tail=0.04):
    """Cut right after the last voiced (pitched) frame and fade out; None if nothing voiced is found."""
    import librosa
    hop = int(rate * 0.01)
    f0, voiced, _ = librosa.pyin(audio, fmin=60, fmax=450, sr=rate, frame_length=2048, hop_length=hop)
    idx = np.flatnonzero(voiced)
    if idx.size == 0:
        return None
    end = min(len(audio), (idx[-1] + 1) * hop + int(tail * rate))
    if end >= len(audio) - int(0.01 * rate):
        return None  # nothing to cut
    out = audio[:end].copy()
    fade = min(len(out), int(tail * rate))
    out[len(out) - fade:] *= np.linspace(1.0, 0.0, fade, dtype=np.float32)
    return out


class Manifest:
    def __init__(self, path):
        self.path = path
        self.data = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}

    def done(self, key, work):
        e = self.data.get(key)
        return bool(e and e.get("status") == "pass" and (work / e["file"]).exists())

    def put(self, key, entry):
        self.data[key] = entry
        self.path.write_text(json.dumps(self.data, ensure_ascii=False, indent=1), encoding="utf-8")


def collect():
    fil, zh = [], []
    for slide in SLIDES:
        for seg in slide["segments"]:
            if seg["kind"] == "narration":
                if seg["text"] not in fil:
                    fil.append(seg["text"])
            elif seg["item"]["tts"] not in [z["tts"] for z in zh]:
                zh.append(seg["item"])
    return fil, zh


def log(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


def run_filipino(texts, work, manifest):
    pending = [t for t in texts if not manifest.done(key_of("fil", t), work)]
    shared_ref = FIL_REFERENCE.is_file() and FIL_REFERENCE.parent.parent != work
    if not pending and (shared_ref or manifest.done("fil-reference", work)):
        log("Filipino narration already complete.")
        return
    import torch
    from voxcpm import VoxCPM
    log("Loading VoxCPM2 (local) ...")
    model = VoxCPM.from_pretrained("openbmb/VoxCPM2", load_denoiser=False, local_files_only=True,
                                   optimize=False, device="cpu")
    rate = int(model.tts_model.sample_rate)

    ref_path = FIL_REFERENCE if shared_ref else work / "fil" / "teacher_reference.wav"
    if shared_ref:
        log(f"Using the shared teacher voice from unit 1: {FIL_REFERENCE}")
    elif not manifest.done("fil-reference", work):
        for attempt in range(1, FIL_ATTEMPTS + 1):
            torch.manual_seed(1000 + attempt)
            audio = model.generate(text=f"({FIL_VOICE}){FIL_REFERENCE_TEXT}", cfg_value=2.0, inference_timesteps=10)
            audio = trim(to_sr(audio, rate), SR)
            problems, info = qa.check_filipino(audio, SR, FIL_REFERENCE_TEXT)
            log(f"[fil ref] attempt {attempt}: {'OK' if not problems else problems} heard={info['heard']!r}")
            if not problems:
                sf.write(ref_path, audio, SR)
                manifest.put("fil-reference", {"status": "pass", "file": "fil/teacher_reference.wav",
                                                "text": FIL_REFERENCE_TEXT, "attempts": attempt, "qa": info})
                break
        else:
            raise SystemExit("Could not create a verified Filipino teacher voice reference.")

    for n, text in enumerate(texts, 1):
        key = key_of("fil", text)
        if manifest.done(key, work):
            continue
        history = []
        for attempt in range(1, FIL_ATTEMPTS + 1):
            torch.manual_seed(2000 + attempt)
            audio = model.generate(text=text, reference_wav_path=str(ref_path), cfg_value=2.0, inference_timesteps=10)
            audio = trim(to_sr(audio, rate), SR)
            problems, info = qa.check_filipino(audio, SR, text)
            history.append({"attempt": attempt, "problems": problems, **info})
            log(f"[fil {n}/{len(texts)}] attempt {attempt}: {'OK' if not problems else problems}  "
                f"score={info['score']}")
            if not problems:
                sf.write(work / "fil" / f"{key}.wav", audio, SR)
                manifest.put(key, {"status": "pass", "file": f"fil/{key}.wav", "text": text,
                                   "duration": round(len(audio) / SR, 3), "attempts": attempt, "qa": info,
                                   "history": history})
                break
        else:
            manifest.put(key, {"status": "fail", "file": "", "text": text, "history": history})
            raise SystemExit(f"Filipino narration kept failing QA, stopping: {text!r}")
    del model
    gc.collect()


def run_mandarin(items, work, manifest):
    pending = [i for i in items if not manifest.done(key_of("zh", i["tts"]), work)]
    if not pending:
        log("Mandarin practice audio already complete.")
        return
    from moss_tts import MossTTS
    log("Loading MOSS-TTS (local) ...")
    tts = MossTTS(ZH_REFERENCE)
    ref_audio, ref_rate = sf.read(ZH_REFERENCE, dtype="float32")
    ref_audio = ref_audio.mean(axis=1) if ref_audio.ndim > 1 else ref_audio
    baseline = qa.speaker_baseline(ref_audio, ref_rate)
    log(f"Mandarin speaker baseline F0 {baseline:.1f} Hz")

    for n, item in enumerate(items, 1):
        key = key_of("zh", item["tts"])
        if manifest.done(key, work):
            continue
        prev = manifest.data.get(key) or {}
        rounds = prev.get("rounds", 1) if prev.get("status") == "fail" else 0  # new seeds after a failed round
        parts = [p.strip() for p in item["tts"].split("|")]
        part_zh = [seg for seg in re.split(r"[，。！？、；：,.!?;:\s]+", re.sub(r"^[AB]：", "", item["zh"]))
                   if any(is_hanzi(c) for c in seg)]
        if len(part_zh) != len(parts):
            part_zh = [None] * len(parts)
        audio_parts, part_info = [], []
        carrier = None
        for p_index, part in enumerate(parts):
            zh_char = part_zh[p_index] if part_zh[p_index] and len(part_zh[p_index]) == 1 else None
            single = len(part.split()) == 1
            label = f"[zh {n}/{len(items)}] {item['zh']}"
            # an isolated syllable that already failed a full round goes straight to the short phrase
            limit = (ZH_SINGLE_ATTEMPTS if rounds < 1 else 0) if single else ZH_ATTEMPTS
            audio, info, history = synth_verified(tts, baseline, part, label, rounds, p_index, zh_char, limit,
                                                  zh_text=part_zh[p_index])
            if audio is None and single and len(parts) == 1 and zh_char:
                # the isolated syllable cannot be produced clearly: practise it in a short phrase instead
                carrier = find_carrier(zh_char)
                if carrier:
                    log(f"{label}: isolated '{part}' kept failing; practising it in the phrase {carrier['zh']} ({carrier['tts']})")
                    audio, info, history = synth_verified(tts, baseline, carrier["tts"], label, rounds, p_index, None,
                                                          ZH_ATTEMPTS, zh_text=carrier["zh"])
                    part = carrier["tts"]
            if audio is None:
                manifest.put(key, {"status": "fail", "file": "", "zh": item["zh"], "tts": item["tts"],
                                   "rounds": rounds + 1, "history": history})
                raise SystemExit(f"Mandarin clip kept failing QA, stopping: {item['zh']} ({part})")
            audio_parts.append(audio)
            part_info.append({"tts": part, "attempts": len(history), "qa": info, "history": history})
        gap = np.zeros(int(PART_GAP * SR), dtype=np.float32)
        joined = audio_parts[0]
        for extra in audio_parts[1:]:
            joined = np.concatenate([joined, gap, extra])
        # every part already passed its own QA; this only guards the joining (a soft neutral-tone ending
        # next to the pause can look like ~1 s of silence)
        problems = qa.signal_problems(joined, SR, 0.2, 30, max_gap=PART_GAP + 1.0)
        if problems:
            raise SystemExit(f"Joined Mandarin clip failed signal QA: {item['zh']} {problems}")
        sf.write(work / "zh" / f"{key}.wav", joined, SR)
        manifest.put(key, {"status": "pass", "file": f"zh/{key}.wav", "zh": item["zh"], "tts": item["tts"],
                           "pinyin": item["pinyin"], "duration": round(len(joined) / SR, 3), "parts": part_info,
                           "carrier": carrier})


def synth_verified(tts, baseline, part, label, rounds, p_index, zh_char, max_attempts, zh_text=None):
    """Generate `part` until a clip passes QA. Returns (audio, qa_info, history); audio is None if all fail."""
    history = []
    for attempt in range(1, max_attempts + 1):
        # same voice reference every time; vary only seed / final punctuation / language tag
        text = part + ("", "。", "！")[attempt % 3]
        language = "zh" if attempt % 2 else None
        seed = 3000 + attempt * 7 + p_index + rounds * 1009
        audio = tts.synthesize(text, seed=seed, language=language)
        audio = finish_mandarin(to_sr(audio, tts.sample_rate), SR)
        problems, info = qa.check_mandarin(audio, SR, part, baseline, zh_char=zh_char, zh_text=zh_text)
        if problems and all(p.startswith("noise/crack at the end") for p in problems):
            # try cutting at the last voiced frame; the full check (incl. every syllable heard) must pass again
            repaired = cut_to_last_voiced(audio, SR)
            if repaired is not None:
                r_problems, r_info = qa.check_mandarin(repaired, SR, part, baseline, zh_char=zh_char, zh_text=zh_text)
                if not r_problems:
                    audio, problems, info = repaired, [], {**r_info, "tail_repaired": True}
        history.append({"attempt": attempt, "model_input": text, "problems": problems, **info})
        log(f"{label} '{part}' attempt {attempt}: {'OK' if not problems else problems}")
        if not problems:
            return audio, info, history
    return None, None, history


NUMBER_CARRIERS = {"一": ("一個", "yí ge"), "三": ("三個", "sān ge"), "四": ("四個", "sì ge"), "五": ("五個", "wǔ ge"),
                   "六": ("六個", "liù ge"), "七": ("七個", "qī ge"), "八": ("八個", "bā ge"), "九": ("九個", "jiǔ ge"),
                   "十": ("十個", "shí ge"), "兩": ("兩個", "liǎng ge"), "幾": ("幾個", "jǐ ge"), "二": ("二十", "èrshí"),
                   "百": ("一百", "yìbǎi"), "千": ("一千", "yìqiān"), "萬": ("一萬", "yíwàn"), "零": ("零九", "líng jiǔ")}


# short A1 phrases for characters that appear only on their own in the course data
PHRASE_CARRIERS = {
    "麵": ("吃麵", "chī miàn"), "甜": ("很甜", "hěn tián"), "鹹": ("很鹹", "hěn xián"), "餓": ("很餓", "hěn è"),
    "飽": ("吃飽", "chī bǎo"), "渴": ("很渴", "hěn kě"), "份": ("一份", "yí fèn"), "搭": ("搭車", "dā chē"),
    "騎": ("騎車", "qí chē"), "賣": ("賣菜", "mài cài"), "教": ("教書", "jiāo shū"), "累": ("很累", "hěn lèi"),
    "稅": ("繳稅", "jiǎo shuì"), "夠": ("不夠", "bú gòu"), "餵": ("餵飯", "wèi fàn"), "吞": ("吞藥", "tūn yào"),
    "咬": ("咬人", "yǎo rén"), "軟": ("很軟", "hěn ruǎn"), "硬": ("很硬", "hěn yìng"), "低": ("很低", "hěn dī"),
    "摺": ("摺衣服", "zhé yīfu"), "炒": ("炒菜", "chǎo cài"), "切": ("切菜", "qiē cài"), "玩": ("去玩", "qù wán"),
    "哭": ("別哭", "bié kū"), "搬": ("搬家", "bān jiā"), "輕": ("很輕", "hěn qīng"), "漏": ("漏水", "lòu shuǐ"),
    "田": ("種田", "zhòng tián"), "樹": ("大樹", "dà shù"), "花": ("開花", "kāi huā"), "蛇": ("有蛇", "yǒu shé"),
    "挖": ("挖土", "wā tǔ"), "土": ("挖土", "wā tǔ"), "腰": ("腰痛", "yāo tòng"), "顆": ("一顆", "yì kē"),
    "扣": ("扣錢", "kòu qián"), "只": ("只有", "zhǐ yǒu"), "寫": ("寫字", "xiě zì"), "扶": ("扶起來", "fú qǐlái"),
    "度": ("幾度", "jǐ dù"), "貼": ("貼好", "tiē hǎo"), "噴": ("噴藥", "pēn yào"), "撿": ("撿起來", "jiǎn qǐlái"),
    "蟲": ("有蟲", "yǒu chóng"), "傳": ("傳訊息", "chuán xùnxí"), "樓": ("三樓", "sān lóu"),
}


def find_carrier(char):
    """A short phrase with this character: number + 個, else a 2-4 character course word containing it."""
    from content_auto import load_units
    from pinyin_tts import to_tts
    if char in NUMBER_CARRIERS:
        zh, py = NUMBER_CARRIERS[char]
        return {"zh": zh, "pinyin": py, "tts": to_tts(zh, py)}
    units = load_units().values()
    words = [r for u in units for r in u["vocabulary"] if r and char in r["zh"] and 2 <= len(r["zh"]) <= 4]
    if words:
        best = min(words, key=lambda r: len(r["zh"]))
        return {"zh": best["zh"], "pinyin": best["pinyin"], "tts": to_tts(best["zh"], best["pinyin"])}
    if char in PHRASE_CARRIERS:
        zh, py = PHRASE_CARRIERS[char]
        return {"zh": zh, "pinyin": py, "tts": to_tts(zh, py)}
    # else: the character and its neighbour from a course sentence (syllables taken from that sentence)
    from pinyin_tts import syllabify
    for u in units:
        for field in ("examples", "dialogue"):
            for r in u[field]:
                zh = re.sub(r"^[AB]：", "", r["zh"])
                if char not in zh:
                    continue
                hanzi = [c for c in zh if is_hanzi(c)]
                sylls = syllabify(r["pinyin"], len(hanzi))
                i = hanzi.index(char)
                j = i + 1 if i + 1 < len(hanzi) else i - 1
                lo, hi = sorted((i, j))
                pair = "".join(hanzi[lo:hi + 1])
                py = " ".join(s + (str(t) if t else "") for s, t in sylls[lo:hi + 1])
                return {"zh": pair, "pinyin": py, "tts": py}
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", type=Path, default=WORK_DIR)
    ap.add_argument("--unit", type=int, default=1)
    ap.add_argument("--only", choices=["fil", "zh"])
    args = ap.parse_args()
    work = args.work.resolve()
    (work / "fil").mkdir(parents=True, exist_ok=True)
    (work / "zh").mkdir(parents=True, exist_ok=True)
    manifest = Manifest(work / ("manifest_fil.json" if args.only == "fil" else "manifest.json"))
    fil, zh = collect()
    log(f"{len(fil)} Filipino narration segments, {len(zh)} unique Mandarin practice clips")
    if args.only != "zh":
        run_filipino(fil, work, manifest)
    if args.only != "fil":
        run_mandarin(zh, work, manifest)
    log("All voice clips generated and verified.")


if __name__ == "__main__":
    main()
