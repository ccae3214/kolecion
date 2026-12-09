"""Combine the Unit 1 slides and verified voice clips into the lesson video.

While the narrator explains a slide element, that element is highlighted on the slide; during each
Mandarin practice item the item's card is highlighted (word, 1 s pause, word again).

Usage: python scripts/mandarin_a1_fil/render_video.py [--unit N]
"""
import argparse
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
from content import H, W  # noqa: E402
from unit import BASE, OUT_DIR, SLIDES, WORK_DIR  # noqa: E402
from generate_voice import SR, key_of  # noqa: E402
from join_fix import smooth_joins  # noqa: E402

SLIDE_LEAD = 0.5
SLIDE_TAIL = 0.9
AFTER_NARRATION = 0.35
BEFORE_PRACTICE = 0.25
REPEAT_GAP = 1.0        # required: say once, pause 1 s, say again
AFTER_PRACTICE = 0.9    # time for the learner to repeat
HL_PAD = 5


def silence(sec):
    return np.zeros(int(round(sec * SR)), dtype=np.float32)


def ts(sec, sep="."):
    ms = int(round(sec * 1000))
    return f"{ms // 3600000:02d}:{ms % 3600000 // 60000:02d}:{ms % 60000 // 1000:02d}{sep}{ms % 1000:03d}"


def run(cmd, what):
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        raise RuntimeError(f"{what} failed:\n{r.stderr[-3000:]}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--deck", type=Path, default=OUT_DIR)
    ap.add_argument("--work", type=Path, default=WORK_DIR)
    ap.add_argument("--unit", type=int, default=1)
    args = ap.parse_args()
    deck, work = args.deck.resolve(), args.work.resolve()
    manifest = {}
    for name in ("manifest.json", "manifest_fil.json"):
        if (work / name).exists():
            for k, v in json.loads((work / name).read_text(encoding="utf-8")).items():
                if v.get("status") == "pass" or k not in manifest:
                    manifest[k] = v
    boxes = json.loads((deck / "slides" / "boxes.json").read_text(encoding="utf-8"))

    def clip(kind, text):
        e = manifest.get(key_of(kind, text))
        if not e or e.get("status") != "pass":
            raise SystemExit(f"Missing verified clip ({kind}): {text}")
        audio, rate = sf.read(work / e["file"], dtype="float32")
        assert rate == SR and audio.ndim == 1
        if kind == "zh":  # no click at the punctuation pauses of a clip joined from parts
            audio = smooth_joins(audio, rate)
        peak = float(np.max(np.abs(audio)))
        return audio * (0.9 / peak) if peak > 0.9 else audio

    audio_parts, cues, scenes, timeline_json = [], [], [], []
    t = 0.0
    for slide in SLIDES:
        n = slide["number"]
        start = t
        parts = [silence(SLIDE_LEAD)]
        local = SLIDE_LEAD
        highlights = []
        for seg in slide["segments"]:
            box = boxes[str(n)][seg["element"]]
            if seg["kind"] == "narration":
                a = clip("fil", seg["text"])
                d = len(a) / SR
                highlights.append((local, local + d, box))
                cues.append((t + local, t + local + d, seg["text"]))
                timeline_json.append({"slide": n, "element": seg["element"], "kind": "narration",
                                      "start": round(t + local, 3), "end": round(t + local + d, 3), "text": seg["text"]})
                parts += [a, silence(AFTER_NARRATION)]
                local += d + AFTER_NARRATION
            else:
                item = seg["item"]
                a = clip("zh", item["tts"])
                d = len(a) / SR
                practice = np.concatenate([silence(BEFORE_PRACTICE), a, silence(REPEAT_GAP), a])
                pd = len(practice) / SR
                highlights.append((local, local + pd + 0.3, box))
                carrier = (manifest.get(key_of("zh", item["tts"])) or {}).get("carrier")
                said_zh, said_py = (carrier["zh"], carrier["pinyin"]) if carrier else (item["zh"], item["pinyin"])
                cues.append((t + local + BEFORE_PRACTICE, t + local + pd, f"{said_zh}  {said_py}"))
                timeline_json.append({"slide": n, "element": seg["element"], "kind": "mandarin",
                                      "start": round(t + local, 3), "end": round(t + local + pd, 3),
                                      "zh": item["zh"], "pinyin": item["pinyin"], "tts": item["tts"],
                                      "first": [round(t + local + BEFORE_PRACTICE, 3), round(t + local + BEFORE_PRACTICE + d, 3)],
                                      "second": [round(t + local + pd - d, 3), round(t + local + pd, 3)]})
                parts += [practice, silence(AFTER_PRACTICE)]
                local += pd + AFTER_PRACTICE
        parts.append(silence(SLIDE_TAIL))
        local += SLIDE_TAIL
        scene_audio = np.concatenate(parts)
        audio_parts.append(scene_audio)
        dur = len(scene_audio) / SR
        scenes.append({"n": n, "dur": dur, "png": deck / "slides" / f"slide-{n:02d}.png", "hl": highlights})
        t = start + dur

    out_dir = deck
    master = np.concatenate(audio_parts)
    peak = float(np.max(np.abs(master)))
    master_path = work / "master.wav"
    sf.write(master_path, master, SR)
    total = len(master) / SR

    vtt = "WEBVTT\n\n" + "\n\n".join(f"{ts(a)} --> {ts(b)}\n{txt}" for a, b, txt in cues) + "\n"
    srt = "\n\n".join(f"{i}\n{ts(a, ',')} --> {ts(b, ',')}\n{txt}" for i, (a, b, txt) in enumerate(cues, 1)) + "\n"
    base = BASE
    (out_dir / f"{base}.vtt").write_text(vtt, encoding="utf-8")
    (out_dir / f"{base}.srt").write_text(srt, encoding="utf-8")
    (out_dir / f"{base}-timeline.json").write_text(json.dumps(timeline_json, ensure_ascii=False, indent=1), encoding="utf-8")

    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error"]
    for s in scenes:
        cmd += ["-loop", "1", "-framerate", "30", "-t", f"{s['dur']:.6f}", "-i", str(s["png"])]
    cmd += ["-i", str(master_path), "-i", str(out_dir / f"{base}.srt")]
    filters, labels = [], []
    for i, s in enumerate(scenes):
        f = f"[{i}:v]setpts=PTS-STARTPTS,setsar=1,format=yuv420p"
        for a, b, (x, y, w, h) in s["hl"]:
            x0, y0 = max(0, x - HL_PAD), max(0, y - HL_PAD)
            w0, h0 = min(W - x0, w + 2 * HL_PAD), min(H - y0, h + 2 * HL_PAD)
            en = f"between(t\\,{a:.3f}\\,{b:.3f})"
            f += (f",drawbox=x={x0}:y={y0}:w={w0}:h={h0}:color=0xFFD166@0.16:t=fill:enable='{en}'"
                  f",drawbox=x={x0}:y={y0}:w={w0}:h={h0}:color=0xFFB703@1.0:t=5:enable='{en}'")
        filters.append(f + f"[v{i}]")
        labels.append(f"[v{i}]")
    filters.append(f"{''.join(labels)}concat=n={len(scenes)}:v=1:a=0[outv]")
    script = work / "filter.txt"
    script.write_text(";".join(filters), encoding="utf-8")
    mp4 = out_dir / f"{base}.mp4"
    n_in = len(scenes)
    cmd += ["-/filter_complex", str(script), "-map", "[outv]", "-map", f"{n_in}:a:0", "-map", f"{n_in + 1}:s:0",
            "-c:v", "libx264", "-preset", "medium", "-tune", "stillimage", "-crf", "20", "-r", "30",
            "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
            "-c:s", "mov_text", "-metadata:s:s:0", "language=fil",
            "-movflags", "+faststart", "-t", f"{total:.3f}", str(mp4)]
    run(cmd, "Encoding lesson video")
    print(f"Video: {mp4} ({total / 60:.1f} min, source peak {peak:.2f})")


if __name__ == "__main__":
    main()
