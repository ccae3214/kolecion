"""Build a local listening-review page for the Mandarin practice clips of all units.

Every clip gets a play button, a "problem" checkbox and a note field; clips that were regenerated in the
last redo pass (tmp/redo_list.json) are listed first in each unit. The "copy problems" button copies a
plain-text list ("unit 2 | 阿嬤 | a2 ma4 | note") to paste back into the chat.

Usage: python scripts/mandarin_a1_fil/make_review.py   ->  deliverables/review/index.html (open in a browser)
       python scripts/mandarin_a1_fil/make_review.py --flagged  ->  deliverables/review/flagged.html
         only the clips regenerated after a listening review (tmp/review_flags.json) and clips that are new
         because their text/Pinyin changed; flagged clips offer their alternative takes (A = automatic pick).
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
    if "--flagged" in sys.argv:
        return flagged_page()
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


def label(entry, i, n):
    if entry.get("polish", {}).get("labels"):
        return f"（{entry['polish']['labels'][min(i, len(entry['polish']['labels']) - 1)]}）"
    if entry.get("polish"):
        return ("（輕微修正）", "（加強修正）")[min(i, 1)]
    return "（自動選）" if i == 0 and n > 1 else ""


def flagged_page():
    out = OUT.parent / "flagged.html"
    rows, total = [], 0
    snap = ROOT / "tmp" / "keys_before_review.json"  # clip keys before this redo: anything else is new content
    before = json.loads(snap.read_text(encoding="utf-8")) if snap.exists() else {}
    for n in range(1, 21):
        sys.argv = ["x", "--unit", str(n)]
        for mod in ("unit", "generate_voice", "content_auto"):
            sys.modules.pop(mod, None)
        sys.path.insert(0, str(HERE))
        import generate_voice as g
        work = ROOT / "tmp" / f"unit{n}_fil" / "voice"
        manifest = json.loads((work / "manifest.json").read_text(encoding="utf-8"))
        flags = g.review_flags()
        _, items = g.collect()
        for item in items:
            entry = manifest.get(g.key_of("zh", item["tts"]), {})
            spec = flags.get(item["zh"])
            fresh = g.key_of("zh", item["tts"]) not in before.get(str(n), [g.key_of("zh", item["tts"])])
            if entry.get("status") != "pass" or not (spec or fresh):
                continue
            said = entry.get("carrier") or {}
            files = entry.get("candidates") or [entry["file"]]
            choices = "".join(
                f'<label class="cand"><input type="radio" name="c{total}" value="{chr(65 + i)}" {"checked" if i == 0 else ""}>'
                f' {chr(65 + i)}{label(entry, i, len(files))}<br>'
                f'<audio controls preload="none" src="{html.escape(os.path.relpath(work / f, out.parent).replace(chr(92), "/"))}"></audio></label>'
                for i, f in enumerate(files))
            note = (spec or {}).get("note", "") or "（新內容）"
            rows.append(f"""
<tr data-unit="{n}" data-zh="{html.escape(item['zh'])}" data-tts="{html.escape(item['tts'])}">
  <td class="zh">{html.escape(said.get('zh') or item['zh'])}{' <small>(短詞)</small>' if said else ''}<br>
    <span class="py">{html.escape(said.get('pinyin') or item['pinyin'])}</span><br><code>{html.escape(said.get('tts') or item['tts'])}</code></td>
  <td><small>這次的處理：{html.escape(note)}</small></td>
  <td>{choices}</td>
  <td><label><input type="checkbox" class="bad"> 還是不好</label><br><input class="note" placeholder="例：B 比較好但尾音還有雜音"></td>
</tr>""")
            total += 1
    page = f"""<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>重做音檔複聽</title>
<style>
body{{font-family:"Microsoft JhengHei",system-ui,sans-serif;margin:24px;background:#f8fafc;color:#0f172a}}
table{{border-collapse:collapse;width:100%;background:#fff}} td{{border-top:1px solid #e2e8f0;padding:8px;vertical-align:top;font-size:14px}}
.zh{{font-size:20px}} .py{{color:#0369a1;font-size:14px}} code{{color:#64748b;font-size:12px}} audio{{height:32px;width:200px}}
.cand{{display:inline-block;margin:0 10px 6px 0}} tr.flagged{{background:#fee2e2}} tr.picked{{background:#ecfeff}}
.bar{{position:sticky;top:0;background:#f8fafc;padding:8px 0;z-index:1}} textarea{{width:100%;height:110px;margin-top:8px}}
button{{font-size:15px;padding:8px 14px;border-radius:8px;border:1px solid #0f172a;background:#0f172a;color:#fff;cursor:pointer}}
</style></head><body>
<h1>重做的音檔複聽（{total} 個）</h1>
<p>每個音檔有幾個版本，括號裡寫著是哪一種（自動選、輕微／加強修正、剪掉雜音／原本）。選比較好的那個；都不好就勾「還是不好」並寫備註。最後按「複製結果」貼回對話（只會列出改選或勾選的項目）。</p>
<div class="bar"><button id="copy">複製結果</button> <span id="count"></span><textarea id="out" readonly></textarea></div>
<table>{''.join(rows)}</table>
<script>
function collect(){{
  const lines=[];
  document.querySelectorAll('tr[data-unit]').forEach(tr=>{{
    const bad=tr.querySelector('.bad').checked, pick=(tr.querySelector('input[type=radio]:checked')||{{}}).value||'A';
    tr.classList.toggle('flagged',bad); tr.classList.toggle('picked',!bad&&pick!=='A');
    if(bad||pick!=='A') lines.push(`第 ${{tr.dataset.unit}} 單元 | ${{tr.dataset.zh}} | 選 ${{pick}} | ${{bad?'還是不好 ':''}}${{tr.querySelector('.note').value}}`);
  }});
  document.getElementById('out').value=lines.join('\\n');
  document.getElementById('count').textContent=lines.length+' 項';
  return lines.join('\\n');
}}
document.addEventListener('input',collect); collect();
document.getElementById('copy').onclick=()=>{{
  const text=collect(), ta=document.getElementById('out'), btn=document.getElementById('copy');
  const done=ok=>{{btn.textContent=ok?'已複製':'請手動複製下方文字'; setTimeout(()=>btn.textContent='複製結果',2500)}};
  const fallback=()=>{{ta.focus(); ta.select(); let ok=false; try{{ok=document.execCommand('copy')}}catch(e){{}} done(ok)}};
  if(navigator.clipboard&&window.isSecureContext) navigator.clipboard.writeText(text).then(()=>done(true),fallback); else fallback();
}};
</script></body></html>"""
    out.write_text(page, encoding="utf-8")
    print(f"Wrote {out} ({total} clips)")


if __name__ == "__main__":
    main()
