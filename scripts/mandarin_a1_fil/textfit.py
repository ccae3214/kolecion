"""Text measuring shared by the deck renderer and the content builders."""
from PIL import ImageFont

LINE_GAP = 1.22
FONT_ZH = {False: "C:/Windows/Fonts/msjh.ttc", True: "C:/Windows/Fonts/msjhbd.ttc"}
FONT_LATIN = {False: "C:/Windows/Fonts/msyh.ttc", True: "C:/Windows/Fonts/msyhbd.ttc"}
_font_cache: dict = {}


def font(path, size):
    key = (path, size)
    if key not in _font_cache:
        _font_cache[key] = ImageFont.truetype(path, size)
    return _font_cache[key]


def is_cjk(ch):
    return "\u3000" <= ch <= "\u9fff" or "\uff00" <= ch <= "\uffef"


def runs_of(text):
    runs, cur, cur_cjk = [], "", None
    for ch in text:
        c = is_cjk(ch)
        if cur and c != cur_cjk:
            runs.append((cur, cur_cjk))
            cur = ""
        cur += ch
        cur_cjk = c
    if cur:
        runs.append((cur, cur_cjk))
    return runs


def text_width(text, size, bold):
    return sum(font((FONT_ZH if c else FONT_LATIN)[bold], size).getlength(t) for t, c in runs_of(text))


def wrap(text, size, bold, max_w):
    words = text.split(" ")
    lines, cur = [], ""
    for word in words:
        trial = word if not cur else f"{cur} {word}"
        if text_width(trial, size, bold) <= max_w or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = word
    lines.append(cur)
    # hard-wrap CJK strings that still overflow
    out = []
    for line in lines:
        while text_width(line, size, bold) > max_w and len(line) > 1:
            cut = len(line)
            while cut > 1 and text_width(line[:cut], size, bold) > max_w:
                cut -= 1
            out.append(line[:cut])
            line = line[cut:]
        out.append(line)
    return out


