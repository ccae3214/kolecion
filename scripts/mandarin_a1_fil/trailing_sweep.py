"""Find Mandarin clips with a short extra sound after the speech has ended (a burst that follows near silence),
cut it, and check with Whisper that no real syllable was cut (the cut part must be heard at least as well).

Usage: python scripts/mandarin_a1_fil/trailing_sweep.py [--min-db -15] [--apply]
  --apply: the cut clip replaces the original (kept as zh/cand/<key>_orig.wav), and the clip is added to the
           current listening review (tmp/review_flags.json) with "cut" / "original" to choose from.
"""
import json
import shutil
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
import polish as P  # noqa: E402
import qa  # noqa: E402
import reverify  # noqa: E402

FLAGS = ROOT / "tmp" / "review_flags.json"


def island(part):
    """(gap s, burst s, burst peak dB) of a trailing burst, or None."""
    r = P.rms_track(part)
    db = 20 * np.log10(r / (r.max() + 1e-12) + 1e-9)
    loud = np.flatnonzero(db > -30)
    if loud.size == 0:
        return None
    end = i = int(loud[-1])
    while i > 0 and db[i] > -45:
        i -= 1
    j = i
    while j > 0 and db[j] <= -45:
        j -= 1
    gap, run = (i - j) * P.HOP, (end - i) * P.HOP
    if gap >= 0.1 and run < 0.2 and j > 0:
        return round(gap, 2), round(run, 2), round(float(db[i + 1:end + 1].max()), 1)
    return None


def main():
    min_db = float(sys.argv[sys.argv.index("--min-db") + 1]) if "--min-db" in sys.argv else -15.0
    apply = "--apply" in sys.argv
    flags = json.loads(FLAGS.read_text(encoding="utf-8"))
    flagged = {(f["unit"], f["zh"]) for f in flags["flags"]}
    report = []
    for unit in range(1, 21):
        g, work, manifest = P.unit_ctx(unit)
        mpath = work / "manifest.json"
        current = {g.key_of("zh", i["tts"]) for i in g.collect()[1]}  # clips the lesson uses now
        changed = False
        for key, e in manifest.items():
            if key not in current or e.get("status") != "pass" or (unit, e["zh"]) in flagged:
                continue
            if not (work / e["file"]).exists():
                continue
            spoken = (e.get("carrier") or {}).get("tts") or e["tts"]
            tts_parts = [p.strip() for p in spoken.split("|")]
            audio, _ = sf.read(work / e["file"], dtype="float32")
            parts = reverify.split_parts(audio, len(tts_parts)) or None
            if parts is None:
                continue
            hits = [(k, island(p)) for k, p in enumerate(parts)]
            hits = [(k, h) for k, h in hits if h and h[2] >= min_db]
            if not hits:
                continue
            new_parts, checks, ok = list(parts), [], True
            for k, h in hits:
                cut = P.drop_island(parts[k])
                n = min(int(0.01 * P.SR), len(cut))
                cut[-n:] *= np.linspace(1, 0, n, dtype=np.float32)
                before = qa.mandarin_score(tts_parts[k], qa.transcribe(parts[k], P.SR, "chinese"))[0]
                after = qa.mandarin_score(tts_parts[k], qa.transcribe(cut, P.SR, "chinese"))[0]
                keep = after >= before
                ok &= keep
                checks.append({"part": k, "gap": h[0], "burst": h[1], "peak_db": h[2],
                               "asr_before": round(before, 2), "asr_after": round(after, 2), "kept_words": keep})
                new_parts[k] = cut
            report.append({"unit": unit, "zh": e["zh"], "key": key, "ok": ok, "checks": checks})
            print(f"u{unit} {e['zh']} {'OK ' if ok else 'SKIP'} {checks}", flush=True)
            if apply and ok:
                orig = f"zh/cand/{key}_orig.wav"
                (work / "zh" / "cand").mkdir(exist_ok=True)
                if not (work / orig).exists():
                    shutil.copy2(work / e["file"], work / orig)
                joined = P.join(new_parts)
                sf.write(work / e["file"], joined, P.SR)
                e.update({"candidates": [e["file"], orig], "review_id": flags["id"],
                          "review_note": "唸完後多出的一小聲剪掉（A 剪掉，B 原本）",
                          "trailing_cut": checks, "duration": round(len(joined) / P.SR, 3),
                          "polish": {**(e.get("polish") or {}), "labels": ["剪掉雜音", "原本"]}})
                flags["flags"].append({"unit": unit, "zh": e["zh"], "note": e["review_note"], "targets": [],
                                       "focus": "all", "kind": "trailing_cut"})
                changed = True
        if changed:
            mpath.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    if apply:
        FLAGS.write_text(json.dumps(flags, ensure_ascii=False, indent=1), encoding="utf-8")
    out = ROOT / "tmp" / "trailing_sweep.json"
    out.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(report)} clips, {sum(r['ok'] for r in report)} safe to cut -> {out}")


if __name__ == "__main__":
    main()
