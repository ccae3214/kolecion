import { readFile } from 'node:fs/promises';
import path from 'node:path';

// 預生成語音 MP3：以 base64 文字檔放在 public/tts/<hash>.mp3.b64（push 工具不能推二進位），
// 這裡解碼後以 audio/mpeg 回傳。hash 是中文文本的 ttsTextKey（src/lib/hr-tts-audio.js）。
export async function GET(request, { params }) {
  const { hash } = await params;
  if (!/^[0-9a-f]{16}$/.test(String(hash))) return new Response('Not found', { status: 404 });
  try {
    const b64 = await readFile(path.join(process.cwd(), 'public', 'tts', `${hash}.mp3.b64`), 'utf8');
    return new Response(Buffer.from(b64.trim(), 'base64'), {
      headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=31536000, immutable' },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}
