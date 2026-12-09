"""Select which unit the pipeline works on: every script accepts `--unit N` (default 1).

Unit content modules: content.py (unit 1), content_unit2.py (unit 2), ...
"""
import importlib
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

UNITS = {
    1: {"module": "content", "base": "Mandarin-A1-Yunit-1-Bigkas-at-mga-Tono"},
    2: {"module": "content_unit2", "base": "Mandarin-A1-Yunit-2-Pagbati-Paggalang-at-Pagpapakilala"},
}


def _unit_from_argv():
    argv = sys.argv
    for i, arg in enumerate(argv):
        if arg == "--unit" and i + 1 < len(argv):
            return int(argv[i + 1])
        if arg.startswith("--unit="):
            return int(arg.split("=", 1)[1])
    return 1


NUMBER = _unit_from_argv()
if NUMBER in UNITS:
    SLIDES = importlib.import_module(UNITS[NUMBER]["module"]).SLIDES
    BASE = UNITS[NUMBER]["base"]
elif 3 <= NUMBER <= 23:
    # units 3-23: generated from the course data + units_notes.py
    import re
    import unicodedata
    from content_auto import build, load_units
    SLIDES = build(NUMBER)
    name = unicodedata.normalize("NFKD", load_units()[NUMBER]["name_tl"])
    slug = re.sub(r"[^A-Za-z0-9]+", "-", "".join(c for c in name if not unicodedata.combining(c))).strip("-")
    BASE = f"Mandarin-A1-Yunit-{NUMBER}-{slug}"
else:
    raise SystemExit(f"Unknown unit {NUMBER}")
OUT_DIR = ROOT / "deliverables" / f"mandarin-a1-unit{NUMBER}-fil"
WORK_DIR = ROOT / "tmp" / f"unit{NUMBER}_fil" / "voice"
# one teacher voice for every unit (made by the first unit 1 run, kept in the repo so every unit sounds the same)
FIL_REFERENCE = ROOT / "scripts" / "mandarin_a1_fil" / "voices" / "teacher_reference_fil.wav"
