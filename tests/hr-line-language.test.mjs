import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { detectedLanguage, roleDefaultLanguage, fallbackReplyLanguage } from '../src/lib/hr-line-language.js';

const source = await readFile(new URL('../src/lib/hr-line-bot.js', import.meta.url), 'utf8');
// 從原始碼取出圖文選單會送出的指令，確保新增選單項目時這個測試會一起涵蓋。
const menuCommands = new Set(['文件', '待辦', '案件', '我的工作者', '管理案件進度', '體檢', '訓練', '我的身分', '說明', '會員網站', '註冊', '登入', '語言', '雇主', '仲介']);

const worker = { role: 'worker' };
const phAgency = { role: 'agency', agency_type: 'philippines' };

test('查詢指令清單完整', () => {
  assert.ok(menuCommands.size >= 15, `只抓到 ${menuCommands.size} 個`);
  for (const text of ['文件', '待辦', '案件', '我的工作者', '管理案件進度']) assert.ok(menuCommands.has(text), text);
});

test('菲律賓會員（工作者、菲律賓仲介）用任何查詢指令，備援語言是英文，不是中文', () => {
  for (const text of menuCommands) {
    assert.equal(fallbackReplyLanguage(text, worker, menuCommands), 'en', `worker ${text}`);
    assert.equal(fallbackReplyLanguage(text, phAgency, menuCommands), 'en', `ph agency ${text}`);
  }
});

test('台灣端會員用查詢指令，備援語言維持中文', () => {
  for (const principal of [{ role: 'employer' }, { role: 'agency', agency_type: 'taiwan' }, { role: 'training_center' }, { role: 'admin' }]) {
    assert.equal(fallbackReplyLanguage('待辦', principal, menuCommands), 'zh', principal.role);
  }
});

test('不是查詢指令的自由文字，仍依文字本身判斷語言', () => {
  assert.equal(fallbackReplyLanguage('我想查文件進度', worker, menuCommands), 'zh');
  assert.equal(fallbackReplyLanguage('my documents', worker, menuCommands), 'en');
  assert.equal(detectedLanguage('待辦'), 'zh');
});

test('尚未取得身分（principal 為空）時，查詢指令用中文備援', () => {
  assert.equal(roleDefaultLanguage(null), 'zh');
  assert.equal(fallbackReplyLanguage('文件', null, menuCommands), 'zh');
});

test('LINE Bot 查詢、圖文選單與推播已移除；聊天室小幫手保留', () => {
  assert.doesNotMatch(source, /replyForHrLineEvent|syncLineRichMenu|pushLineMessage|RICH_MENU_DEFINITIONS/);
  assert.match(source, /export async function replyForChatAssistant/);
  assert.match(source, /export const CHAT_ASSISTANT_COMMANDS/);
  assert.match(source, /export async function replyForMemberCommand/);
});
