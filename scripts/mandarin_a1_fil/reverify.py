"""Re-check already generated Mandarin clips with the current rules, without re-running TTS.

For every clip of the unit's current content:
  * split a joined clip back into its parts at the inserted 0.35 s digital silences
  * re-trim each part with finish_mandarin (cut right after the speech, fade out) and run qa.tail_problems
  * re-score the stored Whisper transcript with the strict syllable rule (nothing missing, nothing extra)
Clips that fail are reported; with --apply the trimmed audio is written back and failing clips are marked
"redo" in the manifest so generate_voice.py regenerates them. --force "zh1,zh2" marks listed items redo too.

Usage: python scripts/mandarin_a1_fil/reverify.py --unit 2 [--apply] [--force "阿嬤,你們"]
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import generate_voice as g  # noqa: E402
import qa  # noqa: E402
from unit import NUMBER, WORK_DIR  # noqa: E402

GAP = int(g.PART_GAP * g.SR)


def split_parts(audio, n_parts):
    if n_parts == 1:
        return [audio]
    zero = np.abs(audio) < 1e-7
    parts, start, run = [], 0, 0
    for i, z in enumerate(zero):
        run = run + 1 if z else 0
        if run == GAP - 50:  # the inserted gap is exact digital silence
            parts.append(audio[start:i - run + 1])
            start = None
        if start is None and not z:
            start = i
            run = 0
    parts.append(audio[start:] if start is not None else audio[:0])
    parts = [p for p in parts if len(p) > g.SR * 0.1]
    return parts if len(parts) == n_parts else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--unit", type=int, default=1)
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--force", default="")
    args = ap.parse_args()
    forced = {f.strip() for f in args.force.split(",") if f.strip()}
    mpath = WORK_DIR / "manifest.json"
    manifest = json.loads(mpath.read_text(encoding="utf-8"))
    _, items = g.collect()
    failed, retrimmed = [], 0
    for item in items:
        key = g.key_of("zh", item["tts"])
        entry = manifest.get(key)
        if not entry or entry.get("status") != "pass":
            continue
        tts_parts = [p.strip() for p in item["tts"].split("|")]
        if entry.get("carrier"):
            tts_parts = [entry["carrier"]["tts"]]
        audio, rate = sf.read(WORK_DIR / entry["file"], dtype="float32")
        parts = split_parts(audio, len(tts_parts))
        reasons = []
        if parts is None:
            reasons.append("could not split joined clip")
            parts = [audio]
        new_parts = []
        for p_index, (part_audio, part_tts) in enumerate(zip(parts, tts_parts)):
            fixed = g.finish_mandarin(part_audio, rate)
            new_parts.append(fixed)
            reasons += [f"{part_tts}: {r}" for r in qa.tail_problems(fixed, rate)]
            info = entry["parts"][p_index]["qa"] if p_index < len(entry["parts"]) else {}
            heard = (info or {}).get("heard", "")
            n = len(qa.expected_syllables(part_tts))
            if n > 1 and heard:
                score, got = qa.mandarin_score(part_tts, heard)
                zh_part = entry.get("carrier", {}).get("zh") if entry.get("carrier") else None
                if score < 1.0 and not qa._same_word(heard, zh_part or item["zh"]) and not (info or {}).get("word_match"):
                    reasons.append(f"{part_tts}: heard {heard!r} -> {got}")
        if item["zh"] in forced:
            reasons.append("flagged by listening review")
        if reasons:
            failed.append((item["zh"], reasons))
            if args.apply:
                entry["status"] = "redo"
                entry["redo_reasons"] = reasons
        elif args.apply and len(new_parts) == len(tts_parts):
            gap = np.zeros(GAP, dtype=np.float32)
            joined = new_parts[0]
            for extra in new_parts[1:]:
                joined = np.concatenate([joined, gap, extra])
            if len(joined) != len(audio):
                sf.write(WORK_DIR / entry["file"], joined, rate)
                entry["duration"] = round(len(joined) / rate, 3)
                retrimmed += 1
    if args.apply:
        mpath.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"unit {NUMBER}: {len(failed)} clip(s) to redo" + (f", {retrimmed} re-trimmed" if args.apply else ""))
    for zh, reasons in failed:
        print(f"  {zh}: " + " ; ".join(reasons))


if __name__ == "__main__":
    main()
