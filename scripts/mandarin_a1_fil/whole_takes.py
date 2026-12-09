"""Whole-sentence takes for chosen Mandarin sentences, to compare with the clip joined from parts.

The pipeline splits a sentence at its punctuation, generates each part on its own and joins the parts with
PART_GAP of silence. Tested on 6 sentences (2026-12-09), generating the whole sentence in one pass (Pinyin
with the inner punctuation kept, the final 。！？ dropped) sounded more natural in some sentences but passed
QA far less often (3 of 6 sentences got a passing take in 5 attempts) and sometimes added an extra syllable
at the end, so the split pipeline stays the default; use this only for sentences the listener picks.

For each sentence: at most --attempts takes, stopping after --takes passing ones (same QA as the pipeline);
when none passes, the first failed take is kept so the listener can still judge it (Whisper writes 您 as 你,
which no automatic check can tell apart, so the ear decides there). Writes tmp/whole_test/ and the listening
page deliverables/review/whole.html (current clip vs 新1/新2/新（未通過）); paste the page's result into
polish.py --paste to use the chosen takes.

Usage: python scripts/mandarin_a1_fil/whole_takes.py "20:我叫安娜，今年三十二歲，結婚了，有兩個小孩。" "23:A：如果阿嬤跌倒了，你要做什麼？"
       [--attempts 5] [--takes 2]
"""
import argparse
import html
import json
import os
import re
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / "tmp" / "whole_test"
PAGE = ROOT / "deliverables" / "review" / "whole.html"


def model_input(entry, zh):
    """The clip's Pinyin parts joined with the sentence's inner punctuation (；：、 read as a comma pause)."""
    parts = [p.strip() for p in entry["tts"].split("|")]
    core = re.sub(r"^[AB]：", "", zh)
    marks = [{"；": "，", "：": "，", "、": "，"}.get(m, m) for m in re.findall(r"[，。！？、；：]", core)]
    return parts[0] + "".join(m + p for m, p in zip(marks[:len(parts) - 1], parts[1:])), core


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("sentences", nargs="+", help='"unit:sentence" exactly as in the course')
    ap.add_argument("--attempts", type=int, default=5)
    ap.add_argument("--takes", type=int, default=2)
    args = ap.parse_args()
    picks = [(int(s.split(":", 1)[0]), s.split(":", 1)[1]) for s in args.sentences]

    sys.argv = [sys.argv[0], "--unit", str(picks[0][0])]  # generate_voice reads --unit at import; only shared helpers are used
    sys.path.insert(0, str(HERE))
    sys.path.insert(0, str(HERE.parent))
    import numpy as np  # noqa: F401
    import soundfile as sf
    import generate_voice as gv
    import qa
    from moss_tts import MossTTS

    OUT.mkdir(parents=True, exist_ok=True)
    results_file = OUT / "results.json"
    results = json.loads(results_file.read_text(encoding="utf-8")) if results_file.exists() else []
    tts = MossTTS(gv.ZH_REFERENCE)
    ref, rr = sf.read(gv.ZH_REFERENCE, dtype="float32")
    baseline = qa.speaker_baseline(ref.mean(axis=1) if ref.ndim > 1 else ref, rr)
    for unit, zh in picks:
        man = json.loads((ROOT / f"tmp/unit{unit}_fil/voice/manifest.json").read_text(encoding="utf-8"))
        key, e = next((k, v) for k, v in man.items() if v.get("zh") == zh and v.get("status") == "pass")
        text, core = model_input(e, zh)
        takes, history, fail = [], [], None
        t0 = time.time()
        for attempt in range(1, args.attempts + 1):
            seed = 5000 + attempt * 11
            audio = gv.finish_mandarin(gv.to_sr(tts.synthesize(text, seed=seed, language="zh" if attempt % 2 else None),
                                                tts.sample_rate), gv.SR)
            problems, info = qa.check_mandarin(audio, gv.SR, e["tts"], baseline, zh_text=core)
            history.append({"attempt": attempt, "seed": seed, "problems": problems, "heard": info.get("heard")})
            print(f"u{unit} {zh} attempt {attempt}: {'OK' if not problems else problems}", flush=True)
            take = {"attempt": attempt, "heard": info.get("heard"), "duration": round(len(audio) / gv.SR, 2)}
            if not problems:
                take["file"] = f"u{unit}_{key}_{len(takes) + 1}.wav"
                sf.write(OUT / take["file"], audio, gv.SR)
                takes.append(take)
                if len(takes) >= args.takes:
                    break
            elif fail is None:
                fail = {**take, "file": f"u{unit}_{key}_fail.wav", "problems": problems}
                sf.write(OUT / fail["file"], audio, gv.SR)
        results = [r for r in results if (r["unit"], r["zh"]) != (unit, zh)]
        results.append({"unit": unit, "zh": zh, "key": key, "model_input": text, "old_file": e["file"],
                        "old_duration": e.get("duration"), "takes": takes, "fail_sample": None if takes else fail,
                        "attempts": len(history), "minutes": round((time.time() - t0) / 60, 1), "history": history})
        results_file.write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
    write_page(results)
    print("Wrote", PAGE, flush=True)


def why(problems, heard):
    return "；".join("句尾判定有雜音" if "noise/crack" in p else "句中靜音過長" if "internal silence" in p
                    else f"whisper 聽到「{heard}」" if "ASR mismatch" in p else p for p in problems)


def write_page(results):
    PAGE.parent.mkdir(parents=True, exist_ok=True)
    rel = lambda p: os.path.relpath(p, PAGE.parent).replace("\\", "/")
    rows = []
    for i, r in enumerate(results):
        opts = [("現有", rel(ROOT / f"tmp/unit{r['unit']}_fil/voice" / r["old_file"]), f"{r['old_duration']}s，分段接起來")]
        opts += [(f"新{k + 1}", rel(OUT / t["file"]), f"{t['duration']}s，第 {t['attempt']} 次通過") for k, t in enumerate(r["takes"])]
        if r.get("fail_sample"):
            f = r["fail_sample"]
            opts.append(("新（未通過）", rel(OUT / f["file"]), f"{f['duration']}s，第 {f['attempt']} 次：{why(f['problems'], f['heard'])}"))
        cells = "".join(
            f'<label class="cand"><input type="radio" name="c{i}" value="{n}" {"checked" if k == 0 else ""}> <b>{n}</b><br>'
            f'<audio controls preload="none" src="{html.escape(src)}"></audio><br><small>{html.escape(note)}</small></label>'
            for k, (n, src, note) in enumerate(opts))
        status = f"試 {r['attempts']} 次，{len(r['takes'])} 個通過，花 {r['minutes']} 分鐘"
        rows.append(f"""<tr data-unit="{r['unit']}" data-zh="{html.escape(r['zh'])}"><td class="num">{i + 1}</td>
<td><span class="zh">{html.escape(r['zh'])}</span><br><small>第 {r['unit']} 單元 · {status}</small><br><code>{html.escape(r['model_input'])}</code></td>
<td>{cells}</td><td><input class="note" placeholder="例：新1 比較自然"></td></tr>""")
    PAGE.write_text(f"""<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>整句產生試聽</title>
<style>body{{font-family:"Microsoft JhengHei",system-ui,sans-serif;margin:24px;background:#f8fafc;color:#0f172a}}
table{{border-collapse:collapse;width:100%;background:#fff}} td{{border-top:1px solid #e2e8f0;padding:10px 8px;vertical-align:top;font-size:14px}}
.num{{color:#94a3b8;width:24px}} .zh{{font-size:21px}} code{{color:#64748b;font-size:12px}} audio{{height:32px;width:210px}}
.cand{{display:inline-block;margin:0 14px 8px 0;vertical-align:top;max-width:240px}} tr.picked{{background:#ecfeff}}
.bar{{position:sticky;top:0;background:#f8fafc;padding:8px 0;z-index:1}} textarea{{width:100%;height:90px;margin-top:8px}}
button{{font-size:15px;padding:8px 14px;border-radius:8px;border:1px solid #0f172a;background:#0f172a;color:#fff;cursor:pointer}}</style></head><body>
<h1>整句一次產生 vs 現有分段版本（{len(rows)} 句）</h1>
<p>「現有」是逗號處切開分別產生再接起來的版本；「新1／新2」是整句一次產生並通過檢查的版本；「新（未通過）」是沒有任何一次通過時的第一次，給你判斷是不是檢查太嚴。每句選最好的一個，按「複製結果」貼回對話。</p>
<div class="bar"><button id="copy">複製結果</button><textarea id="out" readonly></textarea></div>
<table>{''.join(rows)}</table>
<script>
document.querySelectorAll('audio').forEach(a=>a.addEventListener('play',()=>document.querySelectorAll('audio').forEach(b=>{{if(b!==a)b.pause()}})));
function collect(){{const L=[];document.querySelectorAll('tr[data-unit]').forEach(tr=>{{const p=(tr.querySelector('input[type=radio]:checked')||{{}}).value;
tr.classList.toggle('picked',p&&p!=='現有');L.push(`第 ${{tr.dataset.unit}} 單元 | ${{tr.dataset.zh}} | 選 ${{p}} | ${{tr.querySelector('.note').value}}`)}});
const t=L.join(String.fromCharCode(10));document.getElementById('out').value=t;return t}}
document.addEventListener('input',collect);collect();
document.getElementById('copy').onclick=()=>{{const t=collect(),ta=document.getElementById('out'),b=document.getElementById('copy');
const done=ok=>{{b.textContent=ok?'已複製':'請手動複製下方文字';setTimeout(()=>b.textContent='複製結果',2500)}};
const fb=()=>{{ta.focus();ta.select();let ok=false;try{{ok=document.execCommand('copy')}}catch(e){{}}done(ok)}};
if(navigator.clipboard&&window.isSecureContext)navigator.clipboard.writeText(t).then(()=>done(true),fb);else fb()}};
</script></body></html>""", encoding="utf-8")


if __name__ == "__main__":
    main()
