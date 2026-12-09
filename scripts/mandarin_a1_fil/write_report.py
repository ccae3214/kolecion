"""Write QA-report.md for the clips the current content uses.

Usage: python scripts/mandarin_a1_fil/write_report.py [--unit N]
"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
import generate_voice as g  # noqa: E402

from unit import NUMBER, OUT_DIR, WORK_DIR  # noqa: E402

WORK = WORK_DIR
OUT = OUT_DIR / "QA-report.md"


def main():
    m = {}
    for name in ("manifest.json", "manifest_fil.json"):
        m.update(json.loads((WORK / name).read_text(encoding="utf-8")))
    fil_texts, zh_items = g.collect()
    zh = [m[g.key_of("zh", i["tts"])] for i in zh_items]
    fil = [m[g.key_of("fil", t)] for t in fil_texts]
    if not all(e["status"] == "pass" for e in zh + fil):
        raise SystemExit("Some clips have not passed QA yet.")
    lines = [
        f"# 第 {NUMBER} 單元語音品質檢查報告", "",
        "每個音檔產生後立即自動檢查，通過才產生下一個；不通過就換 seed 重新產生。",
        "- 訊號：非空、無 NaN、不靜音、削波 < 0.1%、無異常長的中斷、非雜訊頻譜、長度合理",
        "- 內容：本地 whisper-small 辨識後與原文比對（菲律賓語：字詞/字元相似度 ≥ 0.72；中文：無聲調拼音音節比對）",
        "- 單音節：只能有一個音量峰（防止「ma…ma」重複/連音）、長度 ≤ 0.8 秒（防止拖音）",
        "- 聲調：單音節第 1–4 聲用音高曲線（F0）檢查（平／升／降升或低／降）",
        "- whisper 寫不出單字時：先交給 Cohere Transcribe 2 辨識（同樣比對拼音音節），仍不對才在發音相近的真實字之間打分，正確字必須最高（限定選擇）",
        "- 短詞只有一個音節被聽錯時：其餘音節不變，該字與發音相近的字代入詞中比較，正確字必須高出至少 2 nats（限定選擇）",
        "- 單字試完仍唸不清楚時：改練課程中含該字的短詞（數字用「數字＋個」），單字卡畫面不變、字幕顯示實際唸的短詞",
        "- 中文拼音格式：MOSS-TTS 官方的 pypinyin TONE3 寫法——一到四聲加數字、輕聲不加數字（如 ma、xie4 xie）、ü 寫成 v；不使用時長提示",
        "",
        f"## 中文（MOSS-TTS，只輸入拼音＋聲調數字）— {len(zh)} 個，全部通過", "",
        "| 中文 | 送進模型的拼音 | 嘗試次數 | 長度 | whisper 聽到 |", "|---|---|---|---|---|",
    ]
    for e in zh:
        attempts = " + ".join(str(p["attempts"]) for p in e["parts"])
        heard = " / ".join(p["qa"]["heard"] for p in e["parts"])
        note = ""
        if e.get("carrier"):
            note = f" ⚠ 單字唸不清楚，改練短詞「{e['carrier']['zh']}」`{e['carrier']['tts']}`"
        if any((p["qa"] or {}).get("word_match") for p in e["parts"]):
            note += " ⚠ whisper 辨識出正確的詞，但分不出台灣讀音，建議人工聽"
        if any((p["qa"] or {}).get("forced_choice") and "position" in p["qa"]["forced_choice"] for p in e["parts"]):
            note += " ⚠ whisper 把詞中一個字聽成常見字，以詞內限定選擇驗證通過，建議人工聽"
        elif any((p["qa"] or {}).get("forced_choice") for p in e["parts"]):
            note += " ⚠ whisper 寫不出單字，以限定選擇驗證通過，建議人工聽"
        elif any(((p["qa"] or {}).get("second_asr") or {}).get("passed") for p in e["parts"]):
            heard2 = " / ".join(p["qa"]["second_asr"]["heard"] for p in e["parts"] if (p["qa"] or {}).get("second_asr"))
            note += f"（whisper 寫不出單字，Transcribe 2 聽到「{heard2}」通過）"
        lines.append(f"| {e['zh']} | `{e['tts']}` | {attempts} | {e['duration']:.2f}s | {heard}{note} |")
    total = sum(e["duration"] for e in fil) / 60
    lines += ["", f"## 菲律賓語講解（VoxCPM2）— {len(fil)} 段，全部通過，共 {total:.1f} 分鐘", "",
              "| 分數 | 嘗試 | 講稿（前 60 字） |", "|---|---|---|"]
    lines += [f"| {e['qa']['score']} | {e['attempts']} | {e['text'][:60]} |" for e in fil]
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
