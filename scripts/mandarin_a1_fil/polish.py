"""Second listening pass: apply the takes the listener picked, and fix clips that were still bad without
regenerating them: a soft ending on every sentence part (removes the squeak/crack after the last syllable)
and PSOLA pitch correction of single syllables (e.g. the rising á of 阿嬤; contours read off the F0 track by hand).

Spec: tmp/polish_round.json
  {"id": "...", "picks": [{"unit", "zh", "take"}],
   "choose": [{"unit", "zh", "variant": "A"|"B"}],   (keep one variant of an earlier fix)
   "fix": [{"unit", "zh", "note", "compose": [take per part] | "take", "soft_end": bool, "orig_key",
            "splice": {"unit", "file", "part", "until"}, "cut": {part: seconds}, "variants": [{overrides for A}, {overrides for B}],
            "contours": [[part, start_s, end_s, [hz gentle..], [hz strong..], stretch?]], "new_tts": "..."}]}
Each fixed clip gets two variants (A gentler, B stronger) for re-listening; originals are kept in zh/round1/.

--paste FILE instead of a spec: the text copied from a listening page ("第 N 單元 | 句子 | 選 X | 備註" per line).
  選 A–F uses that take of a regenerated clip (make_review.py --flagged); 選 新1/新2/新（未通過） uses that
  whole-sentence take (whole_takes.py, tmp/whole_test/results.json); 選 現有 and anything else changes nothing.

Usage: python scripts/mandarin_a1_fil/polish.py [--spec polish_round.json | --paste picks.txt] [--dry]
"""
import re
import json
import shutil
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
SPEC = ROOT / "tmp" / (sys.argv[sys.argv.index("--spec") + 1] if "--spec" in sys.argv else "polish_round.json")
SR = 24_000
GAP = 0.35
HOP = 0.005


def rms_track(audio, frame=0.02, hop=HOP):
    f, h = int(SR * frame), int(SR * hop)
    pad = np.pad(audio, (f // 2, f // 2))
    n = max(1, (len(pad) - f) // h + 1)
    return np.array([np.sqrt(np.mean(pad[i * h:i * h + f] ** 2)) for i in range(n)])


def soft_end(audio, drop_db=18.0, fade=0.06, keep=0.015):
    """Cut where the last syllable has faded drop_db below its own peak, with a cosine fade-out."""
    r = rms_track(audio)
    speech = np.flatnonzero(r > 0.06 * r.max())
    if speech.size == 0:
        return audio
    last = speech[-1]
    win = r[max(0, last - int(0.3 / HOP)):last + 1]
    peak_i = max(0, last - int(0.3 / HOP)) + int(np.argmax(win))
    thr = r[peak_i] * 10 ** (-drop_db / 20)
    above = np.flatnonzero(r[peak_i:] >= thr)
    end_i = peak_i + int(above[-1]) if above.size else last
    cut = min(len(audio), int((end_i * HOP + keep) * SR))
    out = audio[:cut].copy()
    n = min(int(fade * SR), len(out) - 1)
    out[len(out) - n:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, n))).astype(np.float32)
    return out


def drop_island(audio, gap=0.1, max_len=0.2):
    """Remove a short burst (squeak, click, half syllable) left after the speech has ended: a run of at most
    max_len seconds that follows at least gap seconds of near silence (< -45 dB)."""
    r = rms_track(audio)
    db = 20 * np.log10(r / (r.max() + 1e-12) + 1e-9)
    loud = np.flatnonzero(db > -30)
    if loud.size == 0:
        return audio
    end = i = int(loud[-1])
    while i > 0 and db[i] > -45:
        i -= 1
    j = i
    while j > 0 and db[j] <= -45:
        j -= 1
    if (i - j) * HOP >= gap and (end - i) * HOP < max_len and j > 0:
        return audio[:int((j + 1) * HOP * SR)].copy()
    return audio


def f0_track(audio):
    import parselmouth
    p = parselmouth.Sound(audio.astype(np.float64), SR).to_pitch(time_step=HOP, pitch_floor=70, pitch_ceiling=420)
    t = p.xs()
    f = p.selected_array["frequency"]
    return t, np.where(f > 0, f, np.nan)


def apply_contour(audio, a, b, hz, stretch=1.0):
    """Replace the pitch between a and b seconds with the contour hz (points spread evenly), by PSOLA;
    only the resynthesised stretch around it is used, crossfaded into the original."""
    import parselmouth
    from parselmouth.praat import call
    snd = parselmouth.Sound(audio.astype(np.float64), SR)
    manip = call(snd, "To Manipulation", 0.01, 70, 420)
    tier = call(manip, "Extract pitch tier")
    call(tier, "Remove points between", a, b)
    for k, h in enumerate(hz):
        call(tier, "Add point", a + (b - a) * k / max(1, len(hz) - 1), float(h))
    call([tier, manip], "Replace pitch tier")
    if stretch != 1.0:  # lengthen the syllable too; the whole part is resynthesised (its timing shifts)
        dur = call(manip, "Extract duration tier")
        for t, v in ((a - 0.001, 1.0), (a, stretch), (b, stretch), (b + 0.001, 1.0)):
            call(dur, "Add point", t, v)
        call([dur, manip], "Replace duration tier")
        return call(manip, "Get resynthesis (overlap-add)").values[0].astype(np.float32)
    out = call(manip, "Get resynthesis (overlap-add)").values[0].astype(np.float32)[:len(audio)]
    if len(out) < len(audio):
        out = np.pad(out, (0, len(audio) - len(out)))
    lo, hi = max(0, int((a - 0.04) * SR)), min(len(audio), int((b + 0.04) * SR))
    x = int(0.015 * SR)
    w = np.zeros(len(audio), dtype=np.float32)
    w[lo:hi] = 1.0
    w[lo:lo + x] = np.linspace(0, 1, x)
    w[hi - x:hi] = np.linspace(1, 0, x)
    return audio * (1 - w) + out * w


def unit_ctx(unit):
    sys.argv = ["x", "--unit", str(unit)]
    for mod in ("unit", "generate_voice", "content_auto", "qa"):
        sys.modules.pop(mod, None)
    import generate_voice as g
    work = ROOT / "tmp" / f"unit{unit}_fil" / "voice"
    return g, work, json.loads((work / "manifest.json").read_text(encoding="utf-8"))


def entry_for(manifest, zh, g, items):
    item = next(i for i in items if i["zh"] == zh)
    key = g.key_of("zh", item["tts"])
    return key, manifest[key], item


def split(audio, n):
    import reverify
    parts = reverify.split_parts(audio, n)
    if parts is None:
        raise SystemExit(f"cannot split into {n} parts")
    return parts


def join(parts):
    gap = np.zeros(int(GAP * SR), dtype=np.float32)
    out = parts[0]
    for p in parts[1:]:
        out = np.concatenate([out, gap, p])
    return out


def backup(work, files):
    (work / "zh" / "round1").mkdir(parents=True, exist_ok=True)
    for f in files:
        dst = work / "zh" / "round1" / Path(f).name
        if not dst.exists():
            shutil.copy2(work / f, dst)


def spec_from_paste(path):
    """Picks from a listening page's copied result; lines that keep the current clip are skipped."""
    spec = {"id": f"paste-{Path(path).stem}", "picks": [], "fix": [], "whole": []}
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        m = re.match(r"\s*第\s*(\d+)\s*單元\s*\|\s*(.+?)\s*\|\s*選\s*(\S+)\s*(?:\|(.*))?$", line)
        if not m:
            continue
        unit, zh, pick, note = int(m[1]), m[2], m[3], (m[4] or "").strip()
        if re.fullmatch(r"[A-F]", pick):
            spec["picks"].append({"unit": unit, "zh": zh, "take": pick})
        elif pick.startswith("新"):
            spec["whole"].append({"unit": unit, "zh": zh, "take": pick, "note": note})
    return spec


def use_whole(work, e, w):
    """Replace the joined clip with the whole-sentence take the listener chose."""
    results = json.loads((ROOT / "tmp" / "whole_test" / "results.json").read_text(encoding="utf-8"))
    r = next(r for r in results if (r["unit"], r["zh"]) == (w["unit"], w["zh"]))
    take = r["fail_sample"] if "未通過" in w["take"] else r["takes"][int(w["take"][1:]) - 1]
    backup(work, [e["file"]])
    shutil.copy2(ROOT / "tmp" / "whole_test" / take["file"], work / e["file"])
    passed = "未通過" not in w["take"]
    note = "整句產生，通過檢查" if passed else "整句產生，未通過自動檢查，聆聽確認沒問題"
    e.update({"duration": round(sf.info(work / e["file"]).duration, 3), "whole_sentence": True,
              "model_input": r["model_input"], "picked": w["take"],
              "review_note": note + (f"；{w['note']}" if w.get("note") else ""),
              "parts": [{"tts": r["model_input"], "attempts": take.get("attempt", 1),
                         "qa": {"heard": take["heard"], "whole_sentence": True, "passed": passed}}],
              "candidates": [e["file"]]})
    e.pop("redone_parts", None)


def main():
    dry = "--dry" in sys.argv
    if "--paste" in sys.argv:
        spec = spec_from_paste(sys.argv[sys.argv.index("--paste") + 1])
    else:
        spec = json.loads(SPEC.read_text(encoding="utf-8"))
    by_unit = {}
    for p in spec["picks"]:
        by_unit.setdefault(p["unit"], {"picks": [], "fix": [], "choose": []})["picks"].append(p)
    for f in spec["fix"]:
        by_unit.setdefault(f["unit"], {"picks": [], "fix": [], "choose": []})["fix"].append(f)
    for c in spec.get("choose", []):
        by_unit.setdefault(c["unit"], {"picks": [], "fix": [], "choose": []})["choose"].append(c)
    for w in spec.get("whole", []):
        by_unit.setdefault(w["unit"], {"picks": [], "fix": [], "choose": []}).setdefault("whole", []).append(w)
    for unit in sorted(by_unit):
        g, work, manifest = unit_ctx(unit)
        _, items = g.collect()
        for p in by_unit[unit]["picks"]:
            key, e, _ = entry_for(manifest, p["zh"], g, items)
            files = e["candidates"]
            src = files["ABCDEF".index(p["take"])]
            print(f"u{unit} {p['zh']}: use take {p['take']} ({src})")
            if not dry:
                backup(work, files)
                if src != e["file"]:  # copy the take itself: zh/round1/ may hold an older file of the same name
                    shutil.copy2(work / src, work / e["file"])
                e["picked"] = p["take"]
                e["candidates"] = [e["file"]]
                e["duration"] = round(sf.info(work / e["file"]).duration, 3)
        for c in by_unit[unit]["choose"]:
            key, e, _ = entry_for(manifest, c["zh"], g, items)
            i = "AB".index(c["variant"])
            print(f"u{unit} {c['zh']}: keep variant {c['variant']}")
            if not dry:
                if i:
                    shutil.copy2(work / e["candidates"][i], work / e["file"])
                e["polish"]["chosen"] = c["variant"]
                e["candidates"] = [e["file"]]
                e["duration"] = round(sf.info(work / e["file"]).duration, 3)
        for w in by_unit[unit].get("whole", []):
            key, e, _ = entry_for(manifest, w["zh"], g, items)
            print(f"u{unit} {w['zh']}: use whole-sentence take {w['take']}")
            if not dry:
                use_whole(work, e, w)
        for fx in by_unit[unit]["fix"]:
            key, e, item = entry_for(manifest, fx["zh"], g, items)
            files = e.get("candidates") or [e["file"]]
            if not dry:
                backup(work, files)
            okey = fx.get("orig_key", key)  # the first-round takes, kept in zh/round1/

            def src(t):
                i = "ABCDEF".index(t)
                return work / "zh" / "round1" / (f"{okey}.wav" if i == 0 else f"{okey}_{i}.wav")
            n_parts = len(item["tts"].split("|"))
            compose = fx.get("compose") or [fx.get("take", "A")] * n_parts
            cache = {}
            parts = []
            for i, t in enumerate(compose):
                if t not in cache:
                    a, _ = sf.read(src(t), dtype="float32")
                    cache[t] = split(a, n_parts)
                parts.append(cache[t][i].copy())
            variants = []
            for strength, override in enumerate(fx.get("variants") or [{}, {}]):
                v = {**fx, **override}
                drop, fade = [(18.0, 0.06), (13.0, 0.09)][strength]
                vp = [p.copy() for p in parts]
                info = []
                if v.get("splice"):  # put an approved recording of the opening word in place of this one
                    sp = v["splice"]
                    word, _ = sf.read(ROOT / "tmp" / f"unit{sp['unit']}_fil" / "voice" / sp["file"], dtype="float32")
                    rest = vp[sp["part"]][int(sp["until"] * SR):].copy()
                    x = int(0.005 * SR)
                    rest[:x] *= np.linspace(0, 1, x, dtype=np.float32)
                    vp[sp["part"]] = np.concatenate([word, rest])
                    info.append({"splice": sp})
                for c in v.get("contours", []):
                    pi, ca, cb, gentle, strong = c[:5]
                    hz = (gentle, strong)[strength]
                    vp[pi] = apply_contour(vp[pi], ca, cb, hz, c[5] if len(c) > 5 else 1.0)
                    info.append({"part": pi, "span": [ca, cb], "hz": hz, "stretch": c[5] if len(c) > 5 else 1.0})
                for pi, at in (v.get("cut") or {}).items():  # hand-picked end of a part (an extra sound after it)
                    cut = vp[int(pi)][:int(at * SR)].copy()
                    n = int(0.03 * SR)
                    cut[-n:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, n))).astype(np.float32)
                    vp[int(pi)] = cut
                if v.get("soft_end", True):
                    vp = [soft_end(drop_island(p), drop, fade) for p in vp]
                variants.append((join(vp), info))
            print(f"u{unit} {fx['zh']}: {compose} contours={[v[1] for v in variants]}")
            if dry:
                continue
            new_key = key
            if fx.get("new_tts") and fx["new_tts"] != e["tts"]:
                new_key = g.key_of("zh", fx["new_tts"])
                e = {**e, "tts": fx["new_tts"]}
                del manifest[key]
            names = [f"zh/{new_key}.wav", f"zh/cand/{new_key}_p1.wav"]
            (work / "zh" / "cand").mkdir(exist_ok=True)
            for name, (audio, _) in zip(names, variants):
                sf.write(work / name, audio, SR)
            e.update({"file": names[0], "candidates": names, "review_id": spec["id"],
                      "review_note": fx.get("note", ""), "polish": {"compose": compose, "variants": [v[1] for v in variants]},
                      "duration": round(len(variants[0][0]) / SR, 3)})
            manifest[new_key] = e
        if not dry:
            (work / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
