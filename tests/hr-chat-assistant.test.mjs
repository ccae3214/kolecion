import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('聊天室不再有通知按鈕，改放小幫手', () => {
  const chat = read('src/components/HrChat.jsx');
  assert.doesNotMatch(chat, /HrCallNotify/);
  assert.match(chat, /HrChatAssistant/);
  // 小幫手是聊天室清單裡的一個對話對象，不是標題列的按鈕或浮動面板
  assert.match(chat, /<AssistantRoomButton /);
  assert.doesNotMatch(chat, /assistantToggle|onClose=/);
});

test('小幫手 API 需登入、同源、限流，並與 LINE 共用回覆函式', () => {
  const route = read('src/app/api/hr/assistant/route.js');
  assert.match(route, /requestIsSameOrigin/);
  assert.match(route, /Authentication required/);
  assert.match(route, /createRateLimiter/);
  assert.match(route, /replyForChatAssistant/);
  const bot = read('src/lib/hr-line-bot.js');
  assert.match(bot, /return replyForMemberCommand\(principal, text, activeLanguage\)/);
  assert.match(bot, /export async function replyForChatAssistant/);
});

test('小幫手元件具備中英菲三語文案', () => {
  const source = read('src/components/HrChatAssistant.jsx');
  for (const lang of ['zh', 'en', 'tl']) assert.match(source, new RegExp(`\\n  ${lang}: \\{ name:`));
});
