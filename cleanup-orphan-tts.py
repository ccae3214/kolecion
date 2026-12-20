# 在 kolecion repo 根目錄執行：python cleanup-orphan-tts.py
# 依 manifest 動態計算孤兒語音檔並刪除，之後 git add -A && git commit && git push（開 PR 或直接推 main 依你的流程）
import re, os
manifest = set(re.findall(r'"([0-9a-f]{16})"', open('src/lib/tts-audio-manifest.js', encoding='utf-8').read()))
assert len(manifest) > 2000, len(manifest)
removed, size = 0, 0
for f in os.listdir('public/tts'):
    if f.endswith('.mp3.b64') and f[:-8] not in manifest:
        size += os.path.getsize('public/tts/' + f)
        os.remove('public/tts/' + f)
        removed += 1
print(f'removed {removed} files, {size/1e6:.1f} MB')
