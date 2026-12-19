import { readFile } from 'node:fs/promises';
import path from 'node:path';

// 安裝圖文步驟圖片：以 base64 文字檔放在 public/guide，這裡解碼後以 JPEG 回傳
// （LINE Reply 圖片需要公開 HTTPS 網址）。
export async function GET(request, { params }) {
  const { n } = await params;
  if (!/^[1-5]$/.test(String(n))) return new Response('Not found', { status: 404 });
  try {
    const b64 = await readFile(path.join(process.cwd(), 'public', 'guide', `kolecion-guide-${n}of5.jpg.b64`), 'utf8');
    return new Response(Buffer.from(b64.trim(), 'base64'), {
      headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}
