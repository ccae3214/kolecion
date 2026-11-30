"""Turn the course's written Pinyin (tone marks) into MOSS-TTS input (pypinyin TONE3 form).

* syllables are found with a DP over valid Mandarin syllables, constrained to exactly one syllable
  per Chinese character, so "Fēilǜbīnrén" -> fei1 lv4 bin1 ren2
* neutral tone (no mark) -> bare syllable ("xie4 xie"); ü -> v
* spoken tones: the course already writes 不 / 一 changes (bú, yí, yì); a run of 3rd tones inside one
  phrase is spoken as 2nd tones except the last (nǐ hǎo -> ni2 hao3, wǒ hěn hǎo -> wo2 hen2 hao3)
* Chinese punctuation splits the line into parts joined by " | " (a short pause)
"""
import re
import unicodedata
from functools import lru_cache

PUNCT = "，。！？、；：,.!?;:…—（）()「」『』“”\"'"
TONE_MARKS = {"̄": 1, "́": 2, "̌": 3, "̀": 4}


@lru_cache(maxsize=1)
def valid_syllables():
    from pypinyin.pinyin_dict import pinyin_dict
    out = set()
    for value in pinyin_dict.values():
        for p in value.split(","):
            base, _ = strip_tone(p)
            if base:
                out.add(base)
    out |= {"ng", "m", "n", "r", "lo", "yo", "o"}
    return out


def strip_tone(syllable):
    tone = 0
    letters = []
    for ch in unicodedata.normalize("NFD", syllable.lower()):
        if ch in TONE_MARKS:
            tone = TONE_MARKS[ch]
        elif ch == "̈":  # diaeresis: ü
            letters[-1] = "v"
        elif ch.isalpha():
            letters.append(ch)
    return "".join(letters), tone


def is_hanzi(ch):
    return "㐀" <= ch <= "鿿"


def syllabify(pinyin, count):
    """Split written Pinyin into exactly `count` (syllable, tone) pairs."""
    chunks = []
    for ch in unicodedata.normalize("NFD", pinyin.lower()):
        if ch in TONE_MARKS or ch == "̈":
            if not chunks:
                raise ValueError(f"tone mark without a letter in {pinyin!r}")
            chunks[-1] += ch
        elif ch.isalpha():
            chunks.append(ch)
        elif chunks:
            chunks[-1] += "|"  # word boundary (space, apostrophe, hyphen, punctuation)
    letters = [re.sub(r"[^a-z]", "", c.replace("̈", "")) for c in chunks]
    letters = ["v" if "̈" in c else l for c, l in zip(chunks, letters)]
    tones = [TONE_MARKS.get(next((t for t in c if t in TONE_MARKS), ""), 0) for c in chunks]
    boundary = [c.endswith("|") for c in chunks]
    n = len(letters)
    valid = valid_syllables()

    @lru_cache(maxsize=None)
    def best(i, k):
        if i == n:
            return () if k == 0 else None
        if k == 0:
            return None
        # Pinyin spelling rule: a syllable starting with a, o or e that follows another syllable is always
        # marked by an apostrophe (Xī'ān); without one it belongs to the previous syllable (kěnéng = kě néng)
        if i > 0 and letters[i] in "aoe" and not boundary[i - 1]:
            return None
        for j in range(min(n, i + 6), i, -1):  # prefer longer syllables
            if any(boundary[t] for t in range(i, j - 1)):
                continue  # syllables never cross a word boundary
            syl = "".join(letters[i:j])
            marks = [tones[t] for t in range(i, j) if tones[t]]
            if syl in valid and len(marks) <= 1:
                rest = best(j, k - 1)
                if rest is not None:
                    return ((syl, marks[0] if marks else 0),) + rest
        return None

    result = best(0, count)
    if result is None:
        raise ValueError(f"cannot split {pinyin!r} into {count} syllables")
    return list(result)


PRONOUNS = set("我你")


def to_tts(zh, pinyin):
    zh = zh.replace("A：", "").replace("B：", "")
    hanzi = [c for c in zh if is_hanzi(c)]
    if any(ch.isascii() and ch.isalnum() for ch in zh):
        raise ValueError(f"Latin letters/digits in Chinese text: {zh!r}")
    sylls = syllabify(pinyin, len(hanzi))
    # parts by Chinese punctuation
    parts, cur = [], 0
    for seg in re.split(f"[{re.escape(PUNCT)}]+", zh):
        chars = [c for c in seg if is_hanzi(c)]
        k = len(chars)
        if k:
            part, start = sylls[cur:cur + k], 0
            # two different characters with the same syllable and tone next to each other (農藥要 yao4 yao4)
            # make MOSS stutter ("yao yao yao"): give it a short pause between them
            for i in range(1, k):
                if part[i] == part[i - 1] and chars[i] != chars[i - 1]:
                    parts.append(part[start:i])
                    start = i
            parts.append(part[start:])
            cur += k
    out, cur = [], 0
    for part in parts:
        chars = hanzi[cur:cur + len(part)]
        cur += len(part)
        tones = [t for _, t in part]
        spoken = tones[:]
        i = 0
        while i < len(tones):  # 3-3 sandhi: every 3rd tone followed by a 3rd tone becomes 2nd
            if tones[i] == 3 and i + 1 < len(tones) and tones[i + 1] == 3:
                spoken[i] = 2
            i += 1
        for i in range(len(tones) - 2):
            # 我很好 = 我 + 很好: the pronoun before 很 + 3rd tone keeps its (half) 3rd tone (wo3 hen2 hao3)
            if chars[i] in PRONOUNS and chars[i + 1] == "很" and tones[i:i + 3] == [3, 3, 3]:
                spoken[i] = 3
            # 補給你 = 補 + 給你: a verb before 給 + pronoun keeps its (half) 3rd tone (bu3 gei2 ni3);
            # 請給我 stays qing2 gei2 wo3 (approved in the listening review as it is)
            if chars[i] != "請" and chars[i + 1] == "給" and chars[i + 2] in PRONOUNS and tones[i:i + 3] == [3, 3, 3]:
                spoken[i] = 3
        out.append(" ".join(s + (str(t) if t else "") for (s, _), t in zip(part, spoken)))
    return " | ".join(out)


if __name__ == "__main__":
    import sys
    print(to_tts(sys.argv[1], sys.argv[2]))
