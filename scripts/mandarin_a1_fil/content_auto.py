"""Build a unit's slides from the course data (tmp/a1_units.json) + hand-written notes (units_notes.py).

Same slide grammar as units 1-2: cover, goals, vocabulary (8 cards per slide), patterns / pronunciation,
example sentences, dialogue, culture + summary. Every Mandarin item is practised "once, 1 s pause, again"
and its MOSS-TTS input comes from pinyin_tts.to_tts (course Pinyin -> spoken-tone TONE3).
"""
import json
import re
import subprocess
from pathlib import Path

from content import (ACCENT, CARD, CARD_ALT, DARK, PINYIN, WHITE, E, L, M, N, P, footer, header, word_card)
from pinyin_tts import to_tts
from textfit import LINE_GAP, text_width, wrap
from units_notes import NOTES

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "tmp" / "a1_units.json"

ORDINAL = {1: "unang", 2: "ikalawang", 3: "ikatlong", 4: "ikaapat na", 5: "ikalimang", 6: "ikaanim na",
           7: "ikapitong", 8: "ikawalong", 9: "ikasiyam na", 10: "ikasampung", 11: "ikalabing-isang",
           12: "ikalabindalawang", 13: "ikalabintatlong", 14: "ikalabing-apat na", 15: "ikalabinlimang",
           16: "ikalabing-anim na", 17: "ikalabimpitong", 18: "ikalabingwalong", 19: "ikalabinsiyam na",
           20: "ikadalawampung", 21: "ikadalawampu't isang", 22: "ikadalawampu't dalawang",
           23: "ikadalawampu't tatlong"}
ZH_NUM = "一二三四五六七八九十"


def zh_number(n):
    if n <= 10:
        return ZH_NUM[n - 1]
    if n < 20:
        return "十" + ZH_NUM[n - 11]
    return "二十" + (ZH_NUM[n - 21] if n > 20 else "")


def load_units():
    if not DATA.exists():
        out = subprocess.run(["node", str(ROOT / "scripts" / "mandarin_a1_fil" / "export_units.mjs")],
                             capture_output=True, text=True, encoding="utf-8", check=True).stdout
        DATA.write_text(out, encoding="utf-8")
    return {u["position"]: u for u in json.loads(DATA.read_text(encoding="utf-8"))}


# example translations whose numbers must be read out in words
SPEAK = {
    "Ang numero ng telepono ko ay 0912-345-678.":
        "Ang numero ng telepono ko ay zero nine one two, three four five, six seven eight.",
    "Darating ako sa Taiwan sa Oktubre 1.": "Darating ako sa Taiwan sa unang araw ng Oktubre.",
    "Tuwing ika-5 ng buwan ang sahod.": "Tuwing ikalima ng buwan ang sahod.",
    "140 ang blood pressure ni Lola, medyo mataas.": "Isang daan at apatnapu ang blood pressure ni Lola, medyo mataas.",
    "May serbisyo sa English ang 1955.": "May serbisyo sa English ang one nine five five.",
    "Nandito ako sa No. 100, Zhongshan Road.": "Nandito ako sa number one hundred, Zhongshan Road.",
    "Ako si Anna, 32 taong gulang, may asawa at dalawang anak.":
        "Ako si Anna, tatlumpu't dalawang taong gulang, may asawa at dalawang anak.",
    "158 sentimetro ang taas ko at 55 kilo ang timbang ko.":
        "Isang daan at limampu't walong sentimetro ang taas ko, at limampu't limang kilo ang timbang ko.",
}


def speakable(text):
    text = SPEAK.get(text, text)
    """Narration must be plain Filipino: Chinese characters become toneless Pinyin."""
    from pypinyin import lazy_pinyin
    text = re.sub(r"[㐀-鿿]+", lambda m: " ".join(lazy_pinyin(m.group(0))), text)
    text = text.replace("…", "").replace("·", ",")
    if re.search(r"[　-鿿＀-￯]", text):
        raise ValueError(f"Narration still contains CJK text: {text!r}")
    return re.sub(r"\s+", " ", text).strip()


def fits(lines, w, h, pad, valign):
    total = 0
    for ln in lines:
        total += len(wrap(ln["text"], ln["size"], ln["bold"], w - 2 * pad)) * round(ln["size"] * LINE_GAP)
    limit = h - 2 * pad if valign == "top" else h - 6
    return total <= limit


def fitted(lines, w, h, pad, valign="middle", min_scale=0.6):
    """Shrink all font sizes together until the text fits the box."""
    scale = 1.0
    while scale >= min_scale:
        trial = [dict(ln, size=max(12, round(ln["size"] * scale))) for ln in lines]
        if fits(trial, w, h, pad, valign):
            return trial
        scale -= 0.05
    raise ValueError(f"Text does not fit even at {min_scale:.0%}: {[ln['text'] for ln in lines]}")


def card(eid, x, y, w, h, zh, py, tl):
    base = word_card(eid, x, y, w, h, zh, py, tl)
    base["lines"] = fitted(base["lines"], w, h, base["pad"])
    return base


def build(number):
    units = load_units()
    u = units[number]
    notes = NOTES[number]
    title_tl = notes.get("title_slide", f"Yunit {number}: {u['name_tl']}")
    title_zh = f"第{zh_number(number)}單元：{u['name']}"
    name_narr = notes.get("name_narr", u["name_tl"])
    slides = []

    # 1 cover
    slides.append({
        "elements": [
            E("hdr_brand", 40, 22, 900, 28,
              [L("KOLECION Training Center  ·  Mandarin A1 Course (Kolecion)", 17, ACCENT, True)], fill=None, pad=0),
            E("badge", 490, 150, 300, 44, [L(f"TOCFL A1 · CEFR A1 · {u['hours']} oras", 19, DARK, True, "center")],
              fill=ACCENT, pad=6),
            E("cover_title", 80, 220, 1120, 170,
              fitted([L(title_tl, 46, WHITE, True, "center"), L(title_zh, 32, PINYIN, False, "center")], 1120, 170, 14)),
            E("cover_sub", 80, 420, 1120, 130,
              fitted([L(t, 25, WHITE, False, "center") for t in notes["cover"]], 1120, 130, 14), fill=CARD_ALT),
        ],
        "segments": [
            N("cover_title", f"Maligayang pagdating sa Mandarin A1 Course ng Kolecion Training Center. "
                             f"Ito ang {ORDINAL[number]} yunit: {name_narr}."),
            N("cover_sub", notes["cover_narr"]),
        ],
    })

    # 2 goals
    goal_items = [g if isinstance(g, tuple) else (g, g) for g in notes["goals"]]
    words = ["Una", "Ikalawa", "Ikatlo", "At ikaapat"]
    slides.append({
        "elements": header("Mga Layunin ng Aralin", "學習目標")
        + [E(f"goal{i + 1}", 90, 170 + i * 118, 1100, 98, fitted([L(f"{i + 1}. {t}", 28, WHITE, True)], 1100, 98, 28),
             fill=CARD if i % 2 == 0 else CARD_ALT, pad=28) for i, (t, _) in enumerate(goal_items)],
        "segments": [N("title", "Ito ang mga layunin ng ating aralin.")]
        + [N(f"goal{i + 1}", f"{words[i]}, {narr[0].lower() + narr[1:]}.") for i, (_, narr) in enumerate(goal_items)],
    })

    # vocabulary, 8 per slide
    vocab = u["vocabulary"]
    chunks = [vocab[i:i + 8] for i in range(0, len(vocab), 8)]
    if len(chunks) > 1 and len(chunks[-1]) <= 2:  # avoid a nearly empty last slide
        chunks[-2] += chunks.pop()
    intro = notes.get("vocab_intro", "Narito ang mga bagong salita ng yunit na ito. Pakinggan ang bawat isa at ulitin.")
    for c_index, chunk in enumerate(chunks):
        per_row = 4 if len(chunk) <= 8 else 5
        rows = (len(chunk) + per_row - 1) // per_row
        gap = 18
        w = (1184 - gap * (per_row - 1)) // per_row
        h = 225 if rows <= 2 else 150
        els = header(f"Mga Salita ({c_index + 1}/{len(chunks)})", "詞彙")
        segs = [N("title", intro if c_index == 0 else "Ituloy natin ang mga salita. Makinig at ulitin.")]
        for i, row in enumerate(chunk):
            r, c = divmod(i, per_row)
            eid = f"v{i + 1}"
            els.append(card(eid, 48 + c * (w + gap), 165 + r * (h + gap), w, h, row["zh"], row["pinyin"], row["tl"]))
            segs.append(P(M(row["zh"], row["pinyin"], to_tts(row["zh"], row["pinyin"]), eid)))
        slides.append({"elements": els, "segments": segs})

    # patterns / pronunciation
    points = notes["points"]
    k = len(points)
    gap = 14
    box_h = (510 - gap * (k - 1)) // k
    els = header(notes.get("points_title", "Mga Pattern at Bigkas"), "句型與發音")
    segs = []
    for i, pt in enumerate(points):
        lines = [L(pt["title"], 25, ACCENT, True)] + [L(t, 22, WHITE) for t in pt["lines"]]
        els.append(E(f"pt{i + 1}", 48, 160 + i * (box_h + gap), 1184, box_h, fitted(lines, 1184, box_h, 16, "top"),
                     fill=CARD if i % 2 == 0 else CARD_ALT, valign="top", pad=16))
        segs.append(N(f"pt{i + 1}", pt["narr"]))
    slides.append({"elements": els, "segments": segs})

    # examples, at most 5 per slide (split evenly, like the dialogue)
    exs = u["examples"]
    e_parts = (len(exs) + 4) // 5
    e_size = (len(exs) + e_parts - 1) // e_parts
    for part in range(e_parts):
        lo, hi = part * e_size, min(len(exs), (part + 1) * e_size)
        title = "Mga Halimbawang Pangungusap" + (f" ({part + 1}/{e_parts})" if e_parts > 1 else "")
        els = header(title, "例句")
        segs = [N("title", "Ngayon, pakinggan ang mga halimbawang pangungusap. Ulitin ang bawat isa." if part == 0
                  else "Ituloy natin ang mga halimbawang pangungusap. Makinig at ulitin.")]
        for j, row in enumerate(exs[lo:hi]):
            eid = f"ex{lo + j + 1}"
            lines = fitted([L(row["zh"], 28, WHITE, True), L(f"{row['pinyin']}   —   {row['tl']}", 20, PINYIN)], 1184, 90, 24)
            els.append(E(eid, 48, 160 + j * 102, 1184, 90, lines, fill=CARD if j % 2 == 0 else CARD_ALT, pad=24))
            segs += [N(eid, speakable(row["tl"])), P(M(row["zh"], row["pinyin"], to_tts(row["zh"], row["pinyin"]), eid))]
        slides.append({"elements": els, "segments": segs})

    # dialogue
    dlg = u["dialogue"]
    n_parts = (len(dlg) + 4) // 5
    size = (len(dlg) + n_parts - 1) // n_parts
    for part in range(n_parts):
        lo, hi = part * size, min(len(dlg), (part + 1) * size)
        els = header(f"Usapan ({part + 1}/{n_parts})", "對話")
        els.append(E("roles", 860, 60, 372, 60, fitted([L(notes["roles"], 18, DARK, True, "center")], 372, 60, 6),
                     fill=ACCENT, pad=6))
        segs = [N("roles", notes["scene"])] if part == 0 else [N("title", "Ituloy natin ang usapan. Makinig at ulitin.")]
        for j, row in enumerate(dlg[lo:hi]):
            eid = f"d{lo + j + 1}"
            lines = fitted([L(row["zh"], 27, WHITE, True), L(f"{row['pinyin']}   —   {row['tl']}", 17, PINYIN)], 1184, 94, 24)
            els.append(E(eid, 48, 150 + j * 104, 1184, 94, lines, fill=CARD if j % 2 == 0 else CARD_ALT, pad=24))
            segs.append(P(M(row["zh"], row["pinyin"], to_tts(row["zh"], row["pinyin"]), eid)))
        slides.append({"elements": els, "segments": segs})

    # culture + summary
    cul = notes["culture"]
    nxt = units.get(number + 1)
    key_words = " · ".join(v["zh"] for v in vocab[:6])
    summary_lines = [L("Buod", 25, ACCENT, True),
                     L(f"• Mga salita: {key_words} …", 22, WHITE),
                     L(f"• Pangungusap: {u['examples'][0]['zh']}  {u['examples'][1]['zh']}", 22, WHITE)]
    if nxt:
        summary_lines.append(L(f"Susunod: Yunit {number + 1} · {nxt['name_tl']}", 21, PINYIN))
        next_narr = (f"Sa susunod na yunit, pag-aaralan natin ang "
                     f"{NOTES.get(number + 1, {}).get('name_narr', nxt['name_tl'])}.")
    else:
        summary_lines.append(L("Binabati kita sa pagtatapos ng buong kurso!", 21, PINYIN))
        next_narr = "Ito na ang pagtatapos ng buong Mandarin A1 Course. Ipagpatuloy ang pagsasanay araw-araw!"
    els = header("Kultura sa Taiwan at Buod", "台灣文化提醒與總結")
    els += [
        E("culture", 48, 160, 1184, 230, fitted([L("Kultura", 25, ACCENT, True)] + [L(t, 22, WHITE) for t in cul["lines"]],
                                                1184, 230, 22, "top"), fill=CARD, valign="top", pad=22),
        E("summary", 48, 410, 1184, 240, fitted(summary_lines, 1184, 240, 22, "top"), fill=CARD_ALT, valign="top", pad=22),
    ]
    slides.append({
        "elements": els,
        "segments": [N("culture", cul["narr"]),
                     N("summary", f"Binabati kita sa pagtatapos ng {ORDINAL[number]} yunit! Balikan ang mga salita, "
                                  f"pattern, at pangungusap. {next_narr}")],
    })

    total = len(slides)
    for n, slide in enumerate(slides, start=1):
        slide["number"] = n
        if n > 1:
            slide["elements"] += footer(n, total, title_tl)
        for seg in slide["segments"]:
            if seg["kind"] == "narration":
                seg["text"] = speakable(seg["text"])
    return slides
