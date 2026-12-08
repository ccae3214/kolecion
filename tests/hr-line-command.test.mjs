import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isGuestPrompt, isLineCommand } from '../src/lib/hr-line-command.js';

const source = await readFile(new URL('../src/lib/hr-line-bot.js', import.meta.url), 'utf8');
// 圖文選單固定指令（中文）：新增選單項目時，這個測試會一起涵蓋。
const menuCommands = new Set([...source.matchAll(/type: 'message', label: '[^']*', text: '([^']+)'/g)].map(match => match[1]));

test('圖文選單送出的每一個指令都被當成指令', () => {
  assert.ok(menuCommands.size > 10);
  for (const command of menuCommands) assert.equal(isLineCommand(command, menuCommands), true, command);
});

test('明確的查詢指令（中英菲）仍然有效', () => {
  for (const text of ['案件', '我的案件', '文件', '待辦', '體檢／訓練', '登入', '會員網站', '註冊', '說明', 'help', 'cases', 'my documents', 'to-do list', 'Sign in', 'website', 'kaso', 'dokumento', '測試', 'ping']) {
    assert.equal(isLineCommand(text, menuCommands), true, text);
  }
});

test('會員一般聊天內容不是指令，不會被回覆登入／驗證／案件資料', () => {
  for (const text of ['好的，我已經登入了', '我登入不了網站', '請問我的案件進度怎麼還沒更新', '謝謝你', '收到', 'I already signed in, thanks', 'What is the status of my case?', 'ok register later', '網站打不開', 'Salamat po', '👍']) {
    assert.equal(isLineCommand(text, menuCommands), false, text);
  }
});

test('未綁定會員的人：打招呼或指令才回註冊引導，一般聊天不回', () => {
  for (const text of ['hi', '你好', '註冊', '說明', 'register']) assert.equal(isGuestPrompt(text, menuCommands), true, text);
  for (const text of ['我想問薪水怎麼算', '好的謝謝', 'I forgot my password, please help me']) assert.equal(isGuestPrompt(text, menuCommands), false, text);
});
