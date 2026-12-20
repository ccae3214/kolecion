// 預生成語音 MP3：以中文文本的 hash 為鍵，前端查 manifest 決定播 MP3 或 fallback 瀏覽器 TTS。
// hash 用 cyrb53（同步、瀏覽器與 node 共用同一實作），生成腳本與前端必須用這支函式。
export function ttsTextKey(text) {
  const str = String(text ?? '').replace(/\s+/g, ' ').trim();
  let h1 = 0xdeadbeef ^ 0;
  let h2 = 0x41c6ce57 ^ 0;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export function ttsAudioUrl(text, manifest) {
  if (!text || !manifest) return null;
  const key = ttsTextKey(text);
  const has = Array.isArray(manifest) ? manifest.includes(key) : Boolean(manifest[key]);
  return has ? `/tts-audio/${key}` : null;
}

import manifest from './tts-audio-manifest.js';

export const TTS_AUDIO_MANIFEST = manifest;

// 中文文本有預生成 MP3 就回傳網址，否則 null（呼叫端 fallback 瀏覽器 TTS）。
export function pregeneratedAudioUrl(text) {
  return ttsAudioUrl(text, manifest);
}

let currentAudio = null;
export function stopPregeneratedAudio() {
  if (currentAudio) { currentAudio.pause(); currentAudio = null; }
}

// 播放預生成 MP3；成功播完 resolve(true)，沒有檔案/播放失敗 resolve(false) 讓呼叫端 fallback。
export function playPregeneratedAudio(text, { playbackRate = 1 } = {}) {
  const url = typeof window !== 'undefined' ? pregeneratedAudioUrl(text) : null;
  if (!url || typeof window.Audio !== 'function') return Promise.resolve(false);
  stopPregeneratedAudio();
  return new Promise(resolve => {
    const audio = new window.Audio(url);
    currentAudio = audio;
    audio.playbackRate = playbackRate;
    audio.onended = () => { if (currentAudio === audio) currentAudio = null; resolve(true); };
    audio.onerror = () => { if (currentAudio === audio) currentAudio = null; resolve(false); };
    audio.play().catch(() => resolve(false));
  });
}
