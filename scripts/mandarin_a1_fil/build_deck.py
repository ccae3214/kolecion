"""Build the Unit 1 Filipino deck as PPTX + PNG (same layout) + element boxes JSON.

Usage: python scripts/mandarin_a1_fil/build_deck.py [--unit N]
"""
import argparse
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Emu, Pt

sys.path.insert(0, str(Path(__file__).resolve().parent))
from content import BG, H, W  # noqa: E402
from unit import BASE, OUT_DIR, SLIDES  # noqa: E402

EMU_PER_PX = 9525
from textfit import FONT_LATIN, FONT_ZH, LINE_GAP, font, runs_of, text_width, wrap  # noqa: E402


def hex_rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def layout_lines(el):
    x, y, w, h = el["box"]
    pad = el["pad"]
    inner_w = w - 2 * pad
    rendered = []
    for line in el["lines"]:
        for part in wrap(line["text"], line["size"], line["bold"], inner_w):
            rendered.append((part, line))
    total_h = sum(round(ln["size"] * LINE_GAP) for _, ln in rendered)
    limit = h - 2 * pad if el["valign"] == "top" and el["fill"] else h - 6
    if total_h > limit:
        raise ValueError(f"Text overflows element {el['id']}: {total_h}px > {h}px")
    return rendered, total_h


def render_png(slide, path):
    img = Image.new("RGB", (W, H), hex_rgb(BG))
    draw = ImageDraw.Draw(img)
    draw.rectangle((0, 0, 10, H), fill=hex_rgb("F59E0B"))
    for el in slide["elements"]:
        x, y, w, h = el["box"]
        if el["fill"]:
            draw.rounded_rectangle((x, y, x + w, y + h), radius=14, fill=hex_rgb(el["fill"]))
        rendered, total_h = layout_lines(el)
        pad = el["pad"]
        cy = y + pad if el["valign"] == "top" else y + (h - total_h) / 2
        for text, ln in rendered:
            size, bold = ln["size"], ln["bold"]
            tw = text_width(text, size, bold)
            if ln["align"] == "center":
                cx = x + (w - tw) / 2
            else:
                cx = x + pad
            for run, cjk in runs_of(text):
                f = font((FONT_ZH if cjk else FONT_LATIN)[bold], size)
                draw.text((cx, cy + size * 0.06), run, font=f, fill=hex_rgb(ln["color"]))
                cx += f.getlength(run)
            cy += round(size * LINE_GAP)
    img.save(path)


def set_run_font(run, ln):
    run.font.size = Pt(ln["size"] * 0.75)
    run.font.bold = ln["bold"]
    run.font.color.rgb = RGBColor.from_string(ln["color"])
    run.font.name = "Microsoft YaHei"
    rpr = run._r.get_or_add_rPr()
    for tag in ("a:ea", "a:cs"):
        node = rpr.find(qn(tag))
        if node is None:
            node = rpr.makeelement(qn(tag), {})
            rpr.append(node)
        node.set("typeface", "Microsoft JhengHei")


def build_pptx(path):
    prs = Presentation()
    prs.slide_width = Emu(W * EMU_PER_PX)
    prs.slide_height = Emu(H * EMU_PER_PX)
    blank = prs.slide_layouts[6]
    for slide in SLIDES:
        s = prs.slides.add_slide(blank)
        s.background.fill.solid()
        s.background.fill.fore_color.rgb = RGBColor.from_string(BG)
        bar = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, Emu(10 * EMU_PER_PX), Emu(H * EMU_PER_PX))
        bar.fill.solid()
        bar.fill.fore_color.rgb = RGBColor.from_string("F59E0B")
        bar.line.fill.background()
        for el in slide["elements"]:
            x, y, w, h = (Emu(v * EMU_PER_PX) for v in el["box"])
            shape = s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if el["fill"] else MSO_SHAPE.RECTANGLE, x, y, w, h)
            shape.name = el["id"]
            if el["fill"]:
                shape.fill.solid()
                shape.fill.fore_color.rgb = RGBColor.from_string(el["fill"])
                shape.adjustments[0] = 0.08
            else:
                shape.fill.background()
            shape.line.fill.background()
            shape.shadow.inherit = False
            tf = shape.text_frame
            tf.word_wrap = True
            pad = Emu(el["pad"] * EMU_PER_PX)
            tf.margin_left = tf.margin_right = pad
            tf.margin_top = tf.margin_bottom = pad if el["fill"] else 0
            tf.vertical_anchor = MSO_ANCHOR.TOP if el["valign"] == "top" else MSO_ANCHOR.MIDDLE
            for i, ln in enumerate(el["lines"]):
                p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
                p.alignment = PP_ALIGN.CENTER if ln["align"] == "center" else PP_ALIGN.LEFT
                p.line_spacing = 1.0
                set_run_font(p.add_run(), ln)
                p.runs[0].text = ln["text"]
        notes = " ".join(seg["text"] if seg["kind"] == "narration"
                         else f"[{seg['item']['zh']} {seg['item']['pinyin']} ×2]" for seg in slide["segments"])
        s.notes_slide.notes_text_frame.text = notes
    prs.save(path)


def validate():
    for slide in SLIDES:
        ids = [el["id"] for el in slide["elements"]]
        if len(ids) != len(set(ids)):
            raise ValueError(f"Duplicate element ids on slide {slide['number']}")
        for el in slide["elements"]:
            x, y, w, h = el["box"]
            if x < 0 or y < 0 or x + w > W or y + h > H:
                raise ValueError(f"Element {el['id']} on slide {slide['number']} is outside the slide")
        for seg in slide["segments"]:
            if seg["element"] not in ids:
                raise ValueError(f"Segment targets missing element {seg['element']} on slide {slide['number']}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=OUT_DIR)
    parser.add_argument("--unit", type=int, default=1)
    args = parser.parse_args()
    out = args.out.resolve()
    (out / "slides").mkdir(parents=True, exist_ok=True)
    validate()
    boxes = {}
    for slide in SLIDES:
        render_png(slide, out / "slides" / f"slide-{slide['number']:02d}.png")
        boxes[slide["number"]] = {el["id"]: el["box"] for el in slide["elements"]}
    build_pptx(out / f"{BASE}.pptx")
    (out / "slides" / "boxes.json").write_text(json.dumps(boxes, indent=1), encoding="utf-8")
    print(f"Built {len(SLIDES)} slides into {out}")


if __name__ == "__main__":
    main()
