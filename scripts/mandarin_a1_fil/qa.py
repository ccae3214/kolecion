"""Automatic checks for every generated clip (run before the next clip is generated).

1. Signal integrity: finite samples, not silent, no clipping, no long dropouts, not noise,
   plausible duration for the text.
2. Content: local Whisper (openai/whisper-small) transcribes the clip and it is compared with the
   expected text (Filipino words, or toneless Pinyin syllables for Mandarin). An isolated Mandarin syllable
   Whisper cannot spell goes to Cohere Transcribe 2 (t2_worker.py) before the forced choice.
3. Tone: for single-syllable Mandarin items in tones 1-4 the F0 contour must match the tone.
"""
import atexit
import difflib
import json
import os
import re
import subprocess
import tempfile
import unicodedata
from pathlib import Path

import numpy as np

os.environ.setdefault("HF_HUB_OFFLINE", "1")

ASR_RATE = 16_000
_asr = None
# Cohere Transcribe 2 needs Python 3.11+ and transformers from git main, so it runs in its own venv;
# KOLECION_T2_PYTHON points at that venv's python, KOLECION_T2=0 turns the second ASR off
T2_PYTHON = os.environ.get("KOLECION_T2_PYTHON",
                           str(Path.home() / "venvs" / "cohere-transcribe2" / "Scripts" / "python.exe"))
_t2 = None  # worker process; False once it is known to be unavailable
_t2_model = None  # "model dtype" the worker reported, recorded in each clip's second_asr


def syllable_nuclei(audio, rate):
    """Number of loudness peaks; an isolated syllable must have exactly one
    (two peaks = the model said the syllable twice, e.g. "ma...ma")."""
    import librosa
    from scipy.signal import find_peaks
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    rms = librosa.feature.rms(y=audio, frame_length=512, hop_length=int(rate * 0.01))[0]
    rms = np.convolve(rms, np.ones(3) / 3, mode="same")
    peaks, _ = find_peaks(rms, prominence=0.3 * rms.max(), height=0.25 * rms.max(), distance=8)
    return int(len(peaks))


def speaker_baseline(audio, rate):
    f0 = f0_track(audio, rate)
    return float(np.nanmedian(f0))


def _get_asr():
    global _asr
    if _asr is None:
        import torch
        from transformers import pipeline
        # bfloat16 halves whisper-small (0.83 GB instead of 1.69 GB) and on 36 A1 Mandarin clips gave the same
        # transcripts and forced-choice results as float32 (2026-12-09); KOLECION_WHISPER_DTYPE=float32 to go back.
        # whisper-base is not an option: it failed 8 of 23 good syllables and looped on 腳 (驾驾驾…)
        dtype = getattr(torch, os.environ.get("KOLECION_WHISPER_DTYPE", "bfloat16"))
        _asr = pipeline("automatic-speech-recognition", model="openai/whisper-small", device="cpu", dtype=dtype)
    return _asr


def _to_16k(audio, rate):
    import librosa
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    return audio if rate == ASR_RATE else librosa.resample(audio, orig_sr=rate, target_sr=ASR_RATE)


def transcribe(audio, rate, language):
    out = _get_asr()({"raw": _to_16k(audio, rate), "sampling_rate": ASR_RATE},
                     generate_kwargs={"language": language, "task": "transcribe"})
    return out["text"].strip()


def _get_t2():
    global _t2, _t2_model
    if _t2 is None:
        _t2 = False
        if os.environ.get("KOLECION_T2", "1") == "0" or not Path(T2_PYTHON).is_file():
            return None
        worker = Path(__file__).with_name("t2_worker.py")
        try:
            proc = subprocess.Popen([T2_PYTHON, str(worker)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                    stderr=subprocess.DEVNULL, text=True, encoding="utf-8")
            ready = json.loads(proc.stdout.readline() or "{}")
            if ready.get("ready"):
                _t2 = proc
                _t2_model = f"{ready.get('model', '?').split('/')[-1]} {ready.get('dtype', '?')}"
                atexit.register(proc.kill)
            else:
                proc.kill()
                print("[qa] Transcribe 2 worker did not start; second ASR off", flush=True)
        except (OSError, ValueError) as exc:
            print(f"[qa] Transcribe 2 worker failed ({exc}); second ASR off", flush=True)
    return _t2 or None


def transcribe_t2(audio, rate, language="zh"):
    """Cohere Transcribe 2's transcript, or None when the worker is unavailable."""
    global _t2
    proc = _get_t2()
    if proc is None:
        return None
    import soundfile as sf
    fd, path = tempfile.mkstemp(suffix=".wav")
    os.close(fd)
    try:
        sf.write(path, _to_16k(audio, rate), ASR_RATE)
        proc.stdin.write(json.dumps({"wav": path, "language": language}) + "\n")
        proc.stdin.flush()
        reply = json.loads(proc.stdout.readline() or "{}")
    except (OSError, ValueError):
        reply = {}
    finally:
        os.remove(path)
    if "text" not in reply:
        if not reply:  # the worker died: stop asking it
            proc.kill()
            _t2 = False
        print(f"[qa] Transcribe 2: {reply.get('error', 'no reply')}", flush=True)
        return None
    return reply["text"]


def signal_problems(audio, rate, min_dur, max_dur, max_gap):
    problems = []
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    if audio.size == 0:
        return ["empty audio"]
    if not np.isfinite(audio).all():
        return ["NaN/Inf samples"]
    dur = audio.size / rate
    if not (min_dur <= dur <= max_dur):
        problems.append(f"duration {dur:.2f}s outside {min_dur:.2f}-{max_dur:.2f}s")
    peak = float(np.max(np.abs(audio)))
    if peak < 0.05:
        problems.append(f"almost silent (peak {peak:.3f})")
    clipped = float(np.mean(np.abs(audio) >= 0.999))
    if clipped > 0.001:
        problems.append(f"clipping {clipped:.2%}")
    frame = int(rate * 0.02)
    frames = audio[: audio.size // frame * frame].reshape(-1, frame)
    rms = np.sqrt(np.mean(frames ** 2, axis=1))
    voiced = rms > max(0.01, 0.06 * float(rms.max()))
    idx = np.flatnonzero(voiced)
    if idx.size == 0:
        problems.append("no speech energy")
        return problems
    inner = voiced[idx[0]: idx[-1] + 1]
    longest, run = 0, 0
    for v in inner:
        run = 0 if v else run + 1
        longest = max(longest, run)
    if longest * 0.02 > max_gap:
        problems.append(f"internal silence {longest * 0.02:.2f}s (dropout?)")
    import librosa
    flat = float(np.median(librosa.feature.spectral_flatness(y=audio[idx[0] * frame:(idx[-1] + 1) * frame])))
    if flat > 0.3:
        problems.append(f"noise-like spectrum (flatness {flat:.2f})")
    return problems


DIGIT_WORDS = "zero one two three four five six seven eight nine".split()


def _norm_words(text):
    # Whisper may write numbers as digits: compare them as spoken English digits
    text = re.sub(r"\d", lambda m: f" {DIGIT_WORDS[int(m.group(0))]} ", text)
    text = unicodedata.normalize("NFKD", text.lower())
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = text.replace("-", " ")
    return re.findall(r"[a-z0-9]+", text)


def filipino_score(expected, heard):
    """max(word-level, character-level) similarity; the character level forgives ASR word splits
    such as 'uparin' for 'u pa rin'."""
    a, b = _norm_words(expected), _norm_words(heard)
    words = difflib.SequenceMatcher(None, a, b).ratio()
    chars = difflib.SequenceMatcher(None, "".join(a), "".join(b), autojunk=False).ratio()
    return max(words, chars - 0.1)


ZH_DIGITS = "零一二三四五六七八九"


def _arabic_to_chinese(match):
    """Whisper writes numbers as digits: '30' -> 三十; phone-like numbers digit by digit."""
    digits = match.group(0)
    if digits.startswith("0") or len(digits) > 4:
        return "".join(ZH_DIGITS[int(d)] for d in digits)
    n = int(digits)
    if n == 0:
        return "零"
    out, zero_gap = "", False
    for value, unit in ((1000, "千"), (100, "百"), (10, "十"), (1, "")):
        d = n // value % 10
        if d:
            if zero_gap and out:
                out += "零"
            out += ("" if (unit == "十" and d == 1 and not out) else ZH_DIGITS[d]) + unit
            zero_gap = False
        elif out:
            zero_gap = True
    return out


def _digit_by_digit(match):
    return "".join(ZH_DIGITS[int(d)] for d in match.group(0))


# Whisper sometimes writes an isolated syllable as the English letter that sounds like it ("E" for yī)
LETTER_PINYIN = {"e": "yi", "b": "bi", "d": "di", "t": "ti", "p": "pi", "r": "er", "o": "ou", "u": "you",
                 "a": "ei", "y": "wai", "g": "ji", "j": "jie"}


# ...or as an English word that sounds the same ("bye" for bǎi)
ENGLISH_PINYIN = {"bye": "bai", "by": "bai", "buy": "bai", "my": "mai", "high": "hai", "hi": "hai", "tie": "tai",
                  "thai": "tai", "die": "dai", "lie": "lai", "guy": "gai", "why": "wai", "shy": "shai", "how": "hao",
                  "now": "nao", "wow": "wao", "me": "mi", "tea": "ti", "see": "xi", "she": "xi", "bee": "bi", "knee": "ni",
                  "key": "ji", "way": "wei", "say": "sei", "may": "mei", "pay": "pei", "bay": "bei", "hey": "hei",
                  "lay": "lei", "so": "sou", "go": "gou", "no": "nou", "low": "lou", "toe": "tou", "show": "shou",
                  "ma": "ma", "pa": "pa", "ha": "ha", "la": "la", "ba": "ba", "da": "da", "yeah": "ye", "woo": "wu",
                  "who": "hu", "two": "tu", "do": "du", "shoe": "shu", "lou": "lou", "joe": "zhou", "chi": "chi",
                  "she's": "xi", "yo": "you", "you": "you", "ye": "ye", "sun": "san", "son": "san", "one": "wan",
                  "fun": "fan", "man": "man", "ban": "ban", "pan": "pan", "can": "kan", "turn": "ten", "ten": "ten"}


def _syllables_from_transcript(text, numbers="value"):
    from pypinyin import Style, lazy_pinyin
    bare = re.sub(r"[^A-Za-z]", "", text)
    if len(bare) == 1 and not re.search(r"[㐀-鿿]", text):
        return [LETTER_PINYIN.get(bare.lower(), bare.lower())]
    words = re.findall(r"[A-Za-z]+", text)
    if len(words) == 1 and not re.search(r"[㐀-鿿]", text) and words[0].lower() in ENGLISH_PINYIN:
        return [ENGLISH_PINYIN[words[0].lower()]]
    text = re.sub(r"(\d)\.(\d)", r"\g<1>點\g<2>", text)  # "12.5" is Whisper's spelling of 十二點五 (shí'èr diǎn wǔ)
    text = re.sub(r"\d+", _arabic_to_chinese if numbers == "value" else _digit_by_digit, text)
    sylls = []
    for token in lazy_pinyin(text, style=Style.NORMAL, errors=lambda s: _norm_words(s)):
        if isinstance(token, list):
            sylls.extend(token)
        else:
            sylls.extend(_norm_words(token) if not re.fullmatch(r"[a-zü]+", token) else [token])
    return [s.replace("ü", "v") for s in sylls if s]


def expected_syllables(tts):
    return [re.sub(r"[1-5]$", "", s) for s in tts.replace("|", " ").split()]


def mandarin_score(tts, heard):
    exp = expected_syllables(tts)
    canon = lambda syls: [x.replace("v", "u") for x in syls]
    best = (-1.0, [])
    # numbers written as digits can be read as a value (三十) or digit by digit (一九五五)
    for numbers in ("value", "digits"):
        got = _syllables_from_transcript(heard, numbers)
        score = difflib.SequenceMatcher(None, canon(exp), canon(got)).ratio()
        if score > best[0]:
            best = (score, got)
    return best


def f0_track(audio, rate):
    """Energy-gated F0 (Hz) every 5 ms; unvoiced / quiet frames are NaN."""
    import librosa
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    hop = int(rate * 0.005)
    f0, voiced, _ = librosa.pyin(audio, fmin=60, fmax=450, sr=rate, frame_length=2048, hop_length=hop)
    rms = librosa.feature.rms(y=audio, frame_length=2048, hop_length=hop)[0][: f0.size]
    keep = voiced & np.isfinite(f0) & (rms > 0.04 * rms.max())
    return np.where(keep, f0, np.nan)


def tone_contour(audio, rate, baseline_hz):
    return contour_from_f0(f0_track(audio, rate), baseline_hz)


def contour_from_f0(f0, baseline_hz, min_frames=12):
    f0 = f0[np.isfinite(f0)]
    if f0.size < min_frames:
        return None
    st = 12 * np.log2(f0 / baseline_hz)
    # octave errors are sudden jumps between neighbouring frames; real tone movement is gradual
    for i in range(1, st.size):
        jump = st[i] - st[i - 1]
        if abs(jump) > 8:
            st[i:] -= 12 * round(jump / 12)
    st += float(np.median(12 * np.log2(f0 / baseline_hz))) - float(np.median(st))
    trim = max(1, st.size // 20)
    st = st[trim:-trim]
    st = np.convolve(st, np.ones(5) / 5, mode="valid") if st.size >= 9 else st
    k = max(2, st.size // 5)
    return {"start": round(float(np.median(st[:k])), 2), "end": round(float(np.median(st[-k:])), 2),
            "low": round(float(np.min(st)), 2), "high": round(float(np.max(st)), 2),
            "median": round(float(np.median(st)), 2), "frames": int(st.size)}


def tone_problem(tone, c):
    if c is None:
        return "pitch track too short to verify the tone"
    rise = c["end"] - c["start"]
    span = c["high"] - c["low"]
    dip = c["start"] - c["low"]
    ok = {
        1: abs(rise) <= 2.5 and span <= 4.5 and c["median"] >= -3,
        2: rise >= 2.5 and c["end"] >= c["high"] - 1.5,
        3: (c["median"] <= -4 and rise > -6) or (dip >= 1.0 and c["end"] - c["low"] >= 1.5),
        4: -rise >= 4 and c["start"] >= -2,
    }[tone]
    return None if ok else f"tone {tone} contour mismatch {c}"


INTERJECTIONS = set("嗯呃喔哦啊欸誒哼呦嘿唉耶噢喲咦嗨呀哇啦嘛吧呢嗎")
_rep_chars = None


def _representative_chars():
    """toneless syllable -> a frequent single-token character (lowest Whisper token id), interjections excluded"""
    global _rep_chars
    if _rep_chars is None:
        from pypinyin import Style, lazy_pinyin
        tok = _get_asr().tokenizer
        reps = {}
        for token_id in range(tok.vocab_size):
            text = tok.decode([token_id])
            if len(text) == 1 and "一" <= text <= "鿿" and text not in INTERJECTIONS:
                syl = lazy_pinyin(text, style=Style.NORMAL)[0].replace("ü", "v")
                reps.setdefault(syl, text)
        _rep_chars = reps
    return _rep_chars


def _edit_distance(a, b):
    d = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        prev, d[0] = d[0], i
        for j, cb in enumerate(b, 1):
            prev, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, prev + (ca != cb))
    return d[-1]


def forced_choice(audio, rate, expected_char, expected_syl, before="", after="", extra=()):
    """Score the expected character against characters of similar-sounding syllables, inside the rest of
    the word (before + char + after) when one is given; `extra` adds rivals (e.g. what Whisper heard).
    Returns (passed, best_other_char, margin_in_nats)."""
    import torch
    from pinyin_tts import valid_syllables
    asr = _get_asr()
    model, tok = asr.model, asr.tokenizer
    feats = asr.feature_extractor(_to_16k(audio, rate), sampling_rate=ASR_RATE, return_tensors="pt").input_features
    feats = feats.to(model.dtype)
    prefix = tok.convert_tokens_to_ids(["<|startoftranscript|>", "<|zh|>", "<|transcribe|>", "<|notimestamps|>"])
    reps = _representative_chars()
    exp = expected_syl.replace("ü", "v")
    rivals = {reps[s]: s for s in valid_syllables() if s != exp and s in reps and _edit_distance(s, exp) <= 2}
    rivals.update({c: "" for c in extra if c and c != expected_char})
    with torch.no_grad():
        enc = model.model.encoder(feats).last_hidden_state

        def score(text):
            ids = prefix + tok.encode(text, add_special_tokens=False) + [tok.eos_token_id]
            logits = model(encoder_outputs=(enc,), decoder_input_ids=torch.tensor([ids[:-1]])).logits[0]
            logp = torch.log_softmax(logits.float(), dim=-1)
            return float(sum(logp[i, ids[i + 1]] for i in range(len(prefix) - 1, len(ids) - 1)))

        mine = score(before + expected_char + after)
        best_char, best = max(((c, score(before + c + after)) for c in rivals), key=lambda x: x[1])
    return mine >= best, best_char, round(mine - best, 2)


def _same_word(heard, zh_text):
    """Whisper wrote exactly the expected word (compared by dictionary reading, so simplified = traditional)."""
    from pypinyin import Style, lazy_pinyin
    heard = re.sub(r"(\d)\.(\d)", r"\g<1>點\g<2>", heard)
    heard = re.sub(r"\d+", _arabic_to_chinese, heard)  # Whisper writes 一百四十 as 140
    h = "".join(c for c in heard if "㐀" <= c <= "鿿")
    z = "".join(c for c in (zh_text or "") if "㐀" <= c <= "鿿")
    return bool(h) and bool(z) and lazy_pinyin(h, style=Style.TONE3) == lazy_pinyin(z, style=Style.TONE3)


def tail_problems(audio, rate):
    """Noise or a crack at the very end of the speech: Mandarin syllables end in a vowel or nasal, so the
    last ~150 ms should be voiced and darkening; hiss / harsh energy there is a TTS artefact."""
    m = tail_metrics(audio, rate)
    if m and m["flat"] > 0.1 and m["hf"] > 0.15 and m["cent"] > 0.9 * m["body_cent"]:
        return [f"noise/crack at the end (flatness {m['flat']:.2f}, HF {m['hf']:.2f}, "
                f"centroid {m['cent']:.0f}/{m['body_cent']:.0f} Hz)"]
    return []


def tail_metrics(audio, rate):
    import librosa
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    hop, n_fft = int(rate * 0.01), 1024
    S = np.abs(librosa.stft(audio, n_fft=n_fft, hop_length=hop))
    freqs = librosa.fft_frequencies(sr=rate, n_fft=n_fft)
    rms = librosa.feature.rms(y=audio, frame_length=n_fft, hop_length=hop)[0]
    speech = np.flatnonzero(rms > 0.06 * rms.max())
    if speech.size < 20:
        return []
    last, first = speech[-1], speech[0]
    tail = slice(max(first, last - 15), last + 1)
    body = slice(first, max(first + 1, last - 15))
    flat = librosa.feature.spectral_flatness(S=S)[0]
    hf = S[freqs > 4000].sum(0) / (S.sum(0) + 1e-9)
    cent = (S * freqs[:, None]).sum(0) / (S.sum(0) + 1e-9)
    return {"flat": float(flat[tail].max()), "hf": float(hf[tail].mean()),
            "cent": float(cent[tail].mean()), "body_cent": float(cent[body].mean())}


def tone_fit(tone, c):
    """0 = textbook contour for this tone; larger = further away (used to rank candidates, not to fail)."""
    if c is None:
        return 3.0
    rise, span, dip = c["end"] - c["start"], c["high"] - c["low"], c["start"] - c["low"]
    if tone == 1:
        return abs(rise) * 0.5 + max(0.0, span - 2) * 0.5 + max(0.0, -2 - c["median"]) * 0.5
    if tone == 2:
        return max(0.0, 4 - rise) + max(0.0, c["high"] - 1.5 - c["end"])
    if tone == 3:
        return min(max(0.0, c["median"] + 4), max(0.0, 2 - dip) + max(0.0, 2 - (c["end"] - c["low"])))
    if tone == 4:
        return max(0.0, 5 + rise) + max(0.0, -2 - c["start"]) * 0.5
    return abs(rise) * 0.3 + max(0.0, span - 4) * 0.3  # neutral: short and level, no big fall or rise


def _energy_spans(audio, rate, n):
    """Split the speech into n syllables at the n-1 deepest loudness dips (at least 70 ms apart)."""
    import librosa
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    rms = librosa.feature.rms(y=audio, frame_length=512, hop_length=int(rate * 0.01))[0]
    rms = np.convolve(rms, np.ones(5) / 5, mode="same")
    on = np.flatnonzero(rms > 0.06 * rms.max())
    if on.size == 0:
        return None
    a, b = int(on[0]), int(on[-1]) + 1
    if n == 1:
        return [(a * 0.01, b * 0.01)]
    mins = [i for i in range(a + 4, b - 4) if rms[i] <= rms[i - 1] and rms[i] <= rms[i + 1]]
    cuts = []
    for i in sorted(mins, key=lambda i: rms[i]):
        if all(abs(i - c) >= 7 for c in cuts) and i - a >= 5 and b - i >= 5:
            cuts.append(i)
        if len(cuts) == n - 1:
            break
    if len(cuts) < n - 1:
        step = (b - a) / n
        cuts = [int(a + step * (k + 1)) for k in range(n - 1)]
    edges = [a] + sorted(cuts) + [b]
    return [(edges[k] * 0.01, edges[k + 1] * 0.01) for k in range(n)]


def char_spans(audio, rate, n):
    """(start, end) seconds of each of the n syllables: Whisper word timestamps when it gives one chunk
    per character, else the loudness dips between syllables."""
    try:
        out = _get_asr()({"raw": _to_16k(audio, rate), "sampling_rate": ASR_RATE}, return_timestamps="word",
                         generate_kwargs={"language": "chinese", "task": "transcribe"})
        chunks = [c for c in out.get("chunks", []) if c["text"].strip()]
        if len(chunks) == n and all(len(c["text"].strip()) == 1 and None not in c["timestamp"] for c in chunks):
            return [tuple(c["timestamp"]) for c in chunks]
    except Exception:
        pass
    return _energy_spans(audio, rate, n)


def syllable_contour(audio, rate, baseline_hz, span):
    """Pitch contour of one syllable inside a longer clip (F0 tracked on the whole clip, then cut)."""
    import librosa
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    hop = int(rate * 0.005)
    f0 = librosa.yin(audio, fmin=60, fmax=450, sr=rate, frame_length=1024, hop_length=hop)
    rms = librosa.feature.rms(y=audio, frame_length=1024, hop_length=hop)[0][: f0.size]
    f0 = np.where(rms > 0.08 * rms.max(), f0, np.nan)
    a, b = span
    pad = (b - a) * 0.12
    seg = f0[int((a + pad) / 0.005):int((b - pad) / 0.005)]
    return contour_from_f0(seg, baseline_hz, min_frames=8)

# a word-level forced choice must win clearly: a small margin is too weak to call the syllable right
WORD_CHOICE_MARGIN = 2.0


def single_syllable_score(tts, heard):
    """mandarin_score for one expected syllable, also accepting a close spelling (e.g. "maw" for "ma");
    the tone is checked by F0 separately. Returns (score, heard syllables)."""
    score, got = mandarin_score(tts, heard)
    if score < 1.0 and len(got) == 1:  # an extra heard syllable never passes here
        exp_s, got_s = expected_syllables(tts)[0].replace("v", "u"), got[0].replace("v", "u")
        initial = lambda x: re.match(r"(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw]?)", x).group(1)
        letters = difflib.SequenceMatcher(None, exp_s, got_s).ratio()
        # never forgive a different initial (chi/shi) or nasal ending (man/ma, tang/ta)
        nasal = lambda x: "ng" if x.endswith("ng") else ("n" if x.endswith("n") else "")
        if initial(exp_s) == initial(got_s) and nasal(exp_s) == nasal(got_s) and letters >= 0.66:
            score = 1.0
    return score, got


def check_mandarin(audio, rate, tts, baseline_hz, zh_char=None, zh_text=None):
    sylls = expected_syllables(tts)
    pauses = tts.count("|")
    n = len(sylls)
    # longer sentences are naturally spoken faster (~5-6 syllables per second)
    min_dur = 0.22 * n if n <= 3 else 0.16 * n
    problems = signal_problems(audio, rate, min_dur=min_dur, max_dur=0.9 * n + 0.45 * pauses + 1.0,
                               max_gap=0.8)
    problems += tail_problems(audio, rate)
    heard = transcribe(audio, rate, "chinese")
    # every syllable must be heard, in order, with nothing extra (catches 移工→移工过, 阿嬤→阿嬷嬷, 您→你)
    need = 1.0
    score, got = single_syllable_score(tts, heard) if n == 1 else mandarin_score(tts, heard)
    if score < need:
        problems.append(f"ASR mismatch: heard {heard!r} -> {got}, expected {sylls} (score {score:.2f})")
    if n == 1:
        nuclei = syllable_nuclei(audio, rate)
        if nuclei != 1:
            problems.append(f"{nuclei} loudness peaks for one syllable (repeated/linked sound)")
        if audio.size / rate > 0.8:
            problems.append(f"single syllable too long ({audio.size / rate:.2f}s, drawn-out)")
    contour = None
    if n == 1 and tts[-1] in "1234":
        contour = tone_contour(audio, rate, baseline_hz)
        tp = tone_problem(int(tts[-1]), contour)
        if tp:
            problems.append(tp)
    word_match = False
    if any(p.startswith("ASR mismatch") for p in problems) and _same_word(heard, zh_text):
        # e.g. 垃圾 with the Taiwan reading lèsè: Whisper writes the right word, but its dictionary says lājī
        problems = [p for p in problems if not p.startswith("ASR mismatch")]
        word_match = True
    asr_problems = [p for p in problems if p.startswith("ASR mismatch")]
    fallback = None
    second_asr = None
    if n == 1 and asr_problems and len(asr_problems) == len(problems):
        # Whisper often writes an isolated syllable as English (路 -> LOO, 哭 -> Cool); everything else passed,
        # so ask Cohere Transcribe 2, which spells most of them as the right syllable
        heard2 = transcribe_t2(audio, rate)
        if heard2 is not None:
            # the close-spelling allowance is for English-like spellings ("maw"); a character Transcribe 2
            # writes is an exact syllable, and a near one is a different word (滿 man -> 门 men must not pass)
            has_hanzi = re.search(r"[㐀-鿿]", heard2)
            score2, got2 = mandarin_score(tts, heard2) if has_hanzi else single_syllable_score(tts, heard2)
            second_asr = {"model": _t2_model, "heard": heard2, "passed": score2 >= need}
            if second_asr["passed"]:
                problems = []
            else:
                problems.append(f"Transcribe 2 heard {heard2!r} -> {got2}")
    if n == 1 and zh_char and problems and all(p.startswith(("ASR mismatch", "Transcribe 2")) for p in problems):
        # neither ASR spells it (五 -> 嗯); everything else passed, so check that the expected character
        # beats every similar-sounding syllable instead
        ok, rival, margin = forced_choice(audio, rate, zh_char, sylls[0])
        fallback = {"rival": rival, "margin": margin, "passed": ok}
        if ok:
            problems = []
        else:
            problems.append(f"forced choice: {zh_char} loses to {rival} by {-margin} nats")
    hanzi = [c for c in (zh_text or "") if "\u3400" <= c <= "\u9fff"]
    wrong = [i for i, (e, g) in enumerate(zip(sylls, got)) if e != g] if len(got) == n else []
    if (fallback is None and 1 < n <= 4 and len(hanzi) == n and len(wrong) == 1 and asr_problems
            and len(asr_problems) == len(problems)):
        # a short word with exactly one syllable misheard, everything else passed (博愛座 -> 不愛座: Whisper
        # prefers the common 不): score the expected character against similar-sounding ones in the word
        i = wrong[0]
        # the character Whisper actually wrote there is always a rival, however different it is (衣架 -> 以上)
        heard_hanzi = [c for c in heard if "\u3400" <= c <= "\u9fff"]
        extra = [heard_hanzi[i]] if len(heard_hanzi) == n else []
        extra.append(_representative_chars().get(got[i].replace("ü", "v"), ""))
        ok, rival, margin = forced_choice(audio, rate, hanzi[i], sylls[i], "".join(hanzi[:i]), "".join(hanzi[i + 1:]),
                                          extra=extra)
        ok = ok and margin >= WORD_CHOICE_MARGIN
        fallback = {"rival": rival, "margin": margin, "passed": ok, "position": i}
        if ok:
            problems = []
        else:
            problems.append(f"forced choice: {hanzi[i]} vs {rival} in the word, margin {margin} < {WORD_CHOICE_MARGIN} nats")
    return problems, {"heard": heard, "score": round(score, 3), "contour": contour, "forced_choice": fallback,
                      "word_match": word_match, "second_asr": second_asr}


def check_filipino(audio, rate, text):
    words = len(_norm_words(text))
    problems = signal_problems(audio, rate, min_dur=0.18 * words, max_dur=0.75 * words + 2.0, max_gap=1.3)
    heard = transcribe(audio, rate, "tagalog")
    score = filipino_score(text, heard)
    if score < 0.72:
        problems.append(f"ASR mismatch (score {score:.2f}): heard {heard!r}")
    return problems, {"heard": heard, "score": round(score, 3)}
