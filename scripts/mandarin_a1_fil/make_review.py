"""Build a local listening-review page for the Mandarin practice clips of all units.

Every clip gets a play button, a "problem" checkbox and a note field; clips that were regenerated in the
last redo pass (tmp/redo_list.json) are listed first in each unit. The "copy problems" button copies a
plain-text list ("unit 2 | 阿嬤 | a1 ma4 | note") to paste back into the chat.

Usage: python scripts/mandarin_a1_fil/make_review.py   ->  deliverables/review/index.html (open in a browser)
"""
import html
import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / "deliverables" / "review" / "index.html"


def main():
    redo = {}
    redo_file = ROOT / "tmp" / "redo_list.json"
    if redo_file.exists():
        redo = {int(k): {i["key"]: i for i in v} for k, v in json.loads(redo_file.read_text(encoding="utf-8")).items()}
    sections = []
    total = 0
    for n in range(1, 21):
        sys.argv = ["x", "--unit", str(n)]
        for mod in ("unit", "generate_voice", "content_auto"):
            sys.modules.pop(mod, None)
        sys.path.insert(0, str(HERE))
        import generate_voice as g  # re-imported per unit (unit.py reads --unit)
        work = ROOT / "tmp" / f"unit{n}_fil" / "voice"
        manifest = json.loads((work / "manifest.json").read_text(encoding="utf-8"))
        _, items = g.collect()
        rows = []
        for item in items:
            key = g.key_of("zh", item["tts"])
            entry = manifest.get(key, {})
            if entry.get("status") != "pass":
                continue
            redone = key in redo.get(n, {})
            said = entry.get("carrier") or {}
            src = os.path.relpath(work / entry["file"], OUT.parent).replace("\\", "/")
            reasons = "; ".join(redo[n][key]["reasons"]) if redone else ""
            rows.append((not redone, f"""
<tr class="{'redone' if redone else ''}" data-unit="{n}" data-zh="{html.escape(item['zh'])}" data-tts="{html.escape(item['tts'])}">
  <td><audio controls preload="none" src="{html.escape(src)}"></audio></td>
  <td class="zh">{html.escape(said.get('zh') or item['zh'])}{' <small>(短詞)</small>' if said else ''}</td>
  <td class="py">{html.escape(said.get('pinyin') or item['pinyin'])}<br><code>{html.escape(said.get('tts') or item['tts'])}</code></td>
  <td>{'<span class="tag">重做</span> ' if redone else ''}<small>{html.escape(reasons)}</small></td>
  <td><label><input type="checkbox" class="bad"> 有問題</label><br><input class="note" placeholder="例：尾音破音、聲調錯"></td>
</tr>"""))
            total += 1
        rows.sort(key=lambda r: r[0])
        n_redone = sum(1 for r in rows if not r[0])
        sections.append(f"""<details {'open' if n <= 2 else ''}><summary>第 {n} 單元 · {len(rows)} 個音檔 · 重做 {n_redone} 個</summary>
<table><thead><tr><th>播放</th><th>中文</th><th>拼音（送進模型）</th><th>說明</th><th>回報</th></tr></thead><tbody>{''.join(r[1] for r in rows)}</tbody></table></details>""")
    page = f"""<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>Mandarin A1 中文音檔試聽</title>
<style>
body{{font-family:"Microsoft JhengHei",system-ui,sans-serif;margin:24px;background:#f8fafc;color:#0f172a}}
h1{{font-size:22px}} details{{background:#fff;border:1px solid #e2e8f0;border-radius:10px;margin:10px 0;padding:6px 12px}}
summary{{cursor:pointer;font-weight:600;padding:6px 0}} table{{border-collapse:collapse;width:100%;margin:8px 0}}
td,th{{border-top:1px solid #e2e8f0;padding:6px 8px;text-align:left;vertical-align:middle;font-size:14px}}
.zh{{font-size:22px}} .py{{color:#0369a1}} code{{color:#64748b;font-size:12px}} audio{{height:32px;width:220px}}
tr.redone{{background:#fffbeb}} .tag{{background:#f59e0b;color:#fff;border-radius:6px;padding:1px 6px;font-size:12px}}
tr.flagged{{background:#fee2e2}} .bar{{position:sticky;top:0;background:#f8fafc;padding:8px 0;z-index:1}}
button{{font-size:15px;padding:8px 14px;border-radius:8px;border:1px solid #0f172a;background:#0f172a;color:#fff;cursor:pointer}}
textarea{{width:100%;height:120px;margin-top:8px}}
</style></head><body>
<h1>Mandarin A1 中文音檔試聽（共 {total} 個）</h1>
<p>每個單元把這次重做的音檔（黃底）排在最前面。聽到問題就勾「有問題」並寫備註，最後按「複製問題清單」貼回對話。</p>
<div class="bar"><button id="copy">複製問題清單</button> <span id="count">0 個問題</span><textarea id="out" readonly placeholder="勾選的項目會列在這裡"></textarea></div>
{''.join(sections)}
<script>
function collect(){{
  const lines=[];
  document.querySelectorAll('tr[data-unit]').forEach(tr=>{{
    const bad=tr.querySelector('.bad').checked; tr.classList.toggle('flagged',bad);
    if(bad) lines.push(`第 ${{tr.dataset.unit}} 單元 | ${{tr.dataset.zh}} | ${{tr.dataset.tts}} | ${{tr.querySelector('.note').value}}`);
  }});
  document.getElementById('out').value=lines.join('\\n');
  document.getElementById('count').textContent=lines.length+' 個問題';
  return lines.join('\\n');
}}
document.addEventListener('input',collect);
document.getElementById('copy').onclick=()=>{{navigator.clipboard.writeText(collect()); document.getElementById('copy').textContent='已複製';
  setTimeout(()=>document.getElementById('copy').textContent='複製問題清單',1500)}};
</script></body></html>"""
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(page, encoding="utf-8")
    print(f"Wrote {OUT} ({total} clips)")


if __name__ == "__main__":
    main()
