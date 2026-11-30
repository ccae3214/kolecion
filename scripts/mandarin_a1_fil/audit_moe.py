"""Compare the course Pinyin with Taiwan MOE 《重編國語辭典修訂本》 (g0v moedict-data dict-revised.json.xz).

Course Pinyin writes the 一/不 tone changes (yí, yì, bú) and MOE writes citation tones, so those are
normalised before comparing. Words found in the dictionary are compared as a whole; otherwise (and for
example sentences / dialogue) every character's syllable must be one of that character's MOE readings.

Usage: python -I scripts/mandarin_a1_fil/audit_moe.py <dict-revised.json.xz> <a1_units.json> <out.md>
"""
import json
import lzma
import re
import sys
import unicodedata

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, __file__.rsplit("\\", 1)[0].rsplit("/", 1)[0])
from pinyin_tts import syllabify, is_hanzi  # noqa: E402

# Taiwan readings the user decided to keep even if MOE differs
KEEP = {"阿嬤": "a2 ma4"}
KEEP_CHARS = {"嬤": "ma4", "阿": "a2"}
# MOE's standard form of 台 (Taiwan) is 臺 tái; look characters/words up under the standard form
VARIANTS = {"台": "臺"}
TONE = {1: "̄", 2: "́", 3: "̌", 4: "̀"}


def num(syl, tone):
    return syl + (str(tone) if tone else "")


def moe_syllables(pinyin):
    """MOE pinyin string -> list of numbered syllables (one per character)."""
    out = []
    for token in re.split(r"[\s\-'’]+", pinyin.strip()):
        if not token:
            continue
        base, tone = "", 0
        for ch in unicodedata.normalize("NFD", token.lower()):
            if ch in "̄́̌̀":
                tone = {"̄": 1, "́": 2, "̌": 3, "̀": 4}[ch]
            elif ch == "̈":
                base = base[:-1] + "v"
            elif ch.isalpha():
                base += ch
        out.append(num(base, tone))
    return out


def citation(zh_chars, sylls):
    """Undo the written 一/不 tone changes so the course matches MOE citation tones."""
    out = []
    for c, s in zip(zh_chars, sylls):
        if c == "一" and s in ("yi2", "yi4"):
            s = "yi1"
        if c == "不" and s == "bu2":
            s = "bu4"
        out.append(s)
    return out


def main():
    dict_path, units_path, out_path = sys.argv[1:4]
    entries = json.load(lzma.open(dict_path, "rt", encoding="utf-8"))
    words, chars = {}, {}
    for e in entries:
        title = e.get("title", "")
        if "{" in title:
            continue
        readings = []
        for h in e.get("heteronyms", []):
            if h.get("pinyin"):
                readings.append(moe_syllables(h["pinyin"]))
        if not readings:
            continue
        words[title] = readings
        if len(title) == 1:
            chars[title] = {r[0] for r in readings if len(r) == 1}
    units = json.load(open(units_path, encoding="utf-8"))
    rows, checked = [], 0
    for u in units:
        for field in ("vocabulary", "examples", "dialogue"):
            for r in u[field]:
                if not r:
                    continue
                zh = re.sub(r"^[AB]：", "", r["zh"])
                hz = [c for c in zh if is_hanzi(c)]
                try:
                    course = [num(s, t) for s, t in syllabify(r["pinyin"], len(hz))]
                except ValueError as err:
                    rows.append((u["position"], field, r["zh"], r["pinyin"], f"cannot split: {err}"))
                    continue
                checked += 1
                cit = citation(hz, course)
                word = "".join(VARIANTS.get(c, c) for c in hz)
                if "".join(hz) in KEEP:
                    continue
                if field == "vocabulary" and word in words:
                    if cit not in words[word]:
                        moe = " / ".join(" ".join(x) for x in words[word])
                        rows.append((u["position"], field, r["zh"], " ".join(course), f"MOE word: {moe}"))
                    continue
                bad = []
                for c, s in zip(hz, cit):
                    if KEEP_CHARS.get(c) == s:
                        continue
                    ok = chars.get(VARIANTS.get(c, c))
                    # neutral tone is allowed where MOE has the same syllable with a tone (light-tone usage)
                    if ok and s not in ok and not (s.isalpha() and any(o.rstrip("12345") == s for o in ok)):
                        bad.append(f"{c} {s} (MOE: {', '.join(sorted(ok))})")
                if bad:
                    rows.append((u["position"], field, r["zh"], " ".join(course), "; ".join(bad)))
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("# 課程拼音與教育部《重編國語辭典修訂本》對照\n\n")
        f.write(f"檢查 {checked} 條（詞彙、例句、對話）。一／不 的變調已換回原調再比對；「阿嬤 ámà」依台灣口語保留。\n\n")
        f.write(f"不一致：{len(rows)} 條\n\n| 單元 | 類別 | 中文 | 課程拼音 | 教育部 |\n|---|---|---|---|---|\n")
        for row in rows:
            f.write("| " + " | ".join(str(x) for x in row) + " |\n")
    print(f"checked {checked}, mismatches {len(rows)} -> {out_path}")
    for row in rows[:80]:
        print(row)


if __name__ == "__main__":
    main()
