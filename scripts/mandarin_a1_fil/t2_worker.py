"""Second ASR for qa.py: Cohere Transcribe 2 Nano (KOLECION_T2_MODEL / KOLECION_T2_DTYPE choose another model
or precision), kept loaded between requests.

It needs Python 3.11+ and transformers from git main (architecture cohere_asr_v2), so it runs in its own venv
(default %USERPROFILE%\\venvs\\cohere-transcribe2, see README) and qa.py talks to it over stdin/stdout:
one JSON request per line {"wav": path-to-16kHz-mono-wav, "language": "zh"} -> one JSON line {"text": ...}
(or {"error": ...}). The first line it prints is {"ready": true, "model": ..., "dtype": ...}.
"""
import json
import os
import sys

os.environ.setdefault("HF_HUB_OFFLINE", "1")
# Nano (450M) in bfloat16: ~1.4 GB resident and 0.12 s per syllable on CPU, against 8.4 GB / 0.38 s for the 2B model
# in float32; on the A1 syllables Whisper cannot spell it got 9 of 11 right (the 2B model 8), bf16 = fp32 word for word
MODEL_ID = os.environ.get("KOLECION_T2_MODEL", "CohereLabs/cohere-transcribe-2.0-nano")
DTYPE = os.environ.get("KOLECION_T2_DTYPE", "bfloat16")  # bfloat16 | float32


def main():
    import soundfile as sf
    import torch
    from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

    out = sys.stdout
    sys.stdout = sys.stderr  # library prints must not mix with the replies
    processor = AutoProcessor.from_pretrained(MODEL_ID)
    model = AutoModelForSpeechSeq2Seq.from_pretrained(MODEL_ID, dtype=getattr(torch, DTYPE)).eval()

    def reply(obj):
        out.write(json.dumps(obj, ensure_ascii=False) + "\n")
        out.flush()

    reply({"ready": True, "model": MODEL_ID, "dtype": DTYPE})
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            req = json.loads(line)
            audio, rate = sf.read(req["wav"], dtype="float32")
            if rate != 16_000:
                raise ValueError(f"expected 16 kHz audio, got {rate}")
            inputs = processor.apply_transcription_request(audio, language=req.get("language", "zh"))
            inputs = inputs.to(model.device, dtype=model.dtype)
            with torch.inference_mode():
                ids = model.generate(**inputs)
            text = processor.decode(ids, skip_special_tokens=True, audio_chunk_index=inputs["audio_chunk_index"])[0]
            reply({"text": text.strip()})
        except Exception as exc:  # one bad request must not kill the worker
            reply({"error": f"{type(exc).__name__}: {exc}"})


if __name__ == "__main__":
    main()
