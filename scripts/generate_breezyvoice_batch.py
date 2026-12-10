"""Generate normal and 0.75x audio from the Mandarin A1 TTS manifest.

Run inside the official BreezyVoice Python 3.10 environment after cloning its
repository and preparing a licensed Taiwanese Mandarin speaker prompt.
"""

from __future__ import annotations

import argparse
import importlib
import json
import os
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_MANIFEST = ROOT / "content" / "mandarin-a1" / "tts-manifest.json"
DEFAULT_MODEL = (
    Path.home()
    / ".cache"
    / "huggingface"
    / "hub"
    / "models--MediaTek-Research--BreezyVoice"
    / "snapshots"
    / "e33b502e0ac21c16b0ee0d00df66ac3fa737393d"
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--breezyvoice-dir", type=Path, required=True, help="Path to the cloned official BreezyVoice repository")
    parser.add_argument("--model-dir", type=Path, default=DEFAULT_MODEL, help="Local Hugging Face snapshot directory")
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--speaker-prompt-audio", type=Path, required=True, help="Licensed zh-TW voice prompt WAV")
    parser.add_argument("--speaker-prompt-text", required=True, help="Exact Traditional Chinese transcript of the prompt WAV")
    parser.add_argument("--output-root", type=Path, default=ROOT / "public")
    parser.add_argument("--limit", type=int, default=0, help="Optional maximum utterance count for a pilot run; 0 means all")
    parser.add_argument("--force", action="store_true", help="Regenerate existing output files")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    repo = args.breezyvoice_dir.resolve()
    model_dir = args.model_dir.resolve()
    prompt_audio = args.speaker_prompt_audio.resolve()
    manifest_path = args.manifest.resolve()
    output_root = args.output_root.resolve()

    for required in (repo / "single_inference.py", repo / "third_party" / "Matcha-TTS", model_dir / "cosyvoice.yaml", prompt_audio, manifest_path):
        if not required.exists():
            raise FileNotFoundError(f"Required BreezyVoice input not found: {required}")
    if args.limit < 0:
        raise ValueError("--limit must be zero or a positive integer")

    with manifest_path.open(encoding="utf-8") as handle:
        manifest = json.load(handle)
    items = manifest.get("items", [])
    if args.limit:
        items = items[: args.limit]

    sys.path.insert(0, str(repo))
    sys.path.insert(0, str(repo / "third_party" / "Matcha-TTS"))
    breezyvoice = importlib.import_module("single_inference")
    cosyvoice = breezyvoice.CustomCosyVoice(str(model_dir))
    bopomofo_converter = breezyvoice.G2PWConverter()

    failures: list[tuple[str, str]] = []
    for index, item in enumerate(items, start=1):
        text = item["zh"].strip()
        normal_path = (output_root / item["normal"]).resolve()
        slow_path = (output_root / item["slow"]).resolve()
        for path in (normal_path, slow_path):
            if output_root not in path.parents:
                raise ValueError(f"Manifest output escapes output root: {path}")
        normal_path.parent.mkdir(parents=True, exist_ok=True)
        slow_path.parent.mkdir(parents=True, exist_ok=True)
        print(f"[{index}/{len(items)}] {item['kind']} {item['utteranceId']}: {text}", flush=True)
        try:
            if args.force or not normal_path.is_file():
                breezyvoice.single_inference(
                    str(prompt_audio), text, str(normal_path), cosyvoice,
                    bopomofo_converter, args.speaker_prompt_text,
                )
            if args.force or not slow_path.is_file():
                temporary_path = slow_path.with_name(f".{slow_path.stem}.part.wav")
                result = subprocess.run(
                    [
                        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                        "-i", str(normal_path), "-af", "atempo=0.75", "-c:a", "pcm_s16le",
                        str(temporary_path),
                    ],
                    capture_output=True,
                    text=True,
                    check=False,
                )
                if result.returncode:
                    temporary_path.unlink(missing_ok=True)
                    raise RuntimeError(result.stderr[-1500:] or "ffmpeg slow-audio conversion failed")
                os.replace(temporary_path, slow_path)
        except Exception as error:  # Keep the batch resumable and report all failed utterances.
            failures.append((item["utteranceId"], str(error)))
            print(f"FAILED {item['utteranceId']}: {error}", file=sys.stderr, flush=True)

    print(f"Completed {len(items) - len(failures)}/{len(items)} utterances; {len(failures)} failed.")
    if failures:
        failure_path = manifest_path.with_name("tts-failures.json")
        failure_path.write_text(json.dumps(failures, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"Failure list: {failure_path}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"Batch TTS setup failed: {error}", file=sys.stderr)
        raise SystemExit(2)
