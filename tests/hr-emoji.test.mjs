import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { ALL_EMOJIS, EMOJI_GROUPS, MAX_RECENT_EMOJIS, addRecent, insertAtCursor, parseRecent } from '../src/lib/hr-emoji.js';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

test('emoji 清單：每個分類都有內容，全部不重複，不含需要組合的複合 emoji（零寬連接符）', () => {
  assert.equal(EMOJI_GROUPS.length, 5);
  const all = EMOJI_GROUPS.flatMap(group => group.emojis);
  assert.equal(new Set(all).size, all.length, 'emoji 不能重複');
  assert.equal(ALL_EMOJIS.size, all.length);
  for (const group of EMOJI_GROUPS) assert.ok(group.emojis.length >= 20 && group.icon, group.key);
  assert.ok(!all.some(emoji => emoji.includes('\u200d')), '舊手機與 Windows 會把複合 emoji 拆開顯示');
});

test('insertAtCursor：插在游標位置、取代選取的文字、游標移到 emoji 後面', () => {
  assert.deepEqual(insertAtCursor('hello', 5, 5, '😀'), { value: 'hello😀', caret: 7 });
  assert.deepEqual(insertAtCursor('helloworld', 5, 5, '👍'), { value: 'hello👍world', caret: 7 });
  assert.deepEqual(insertAtCursor('abcdef', 1, 4, '🙏'), { value: 'a🙏ef', caret: 3 }, '取代選取的 bcd');
  assert.deepEqual(insertAtCursor('abc', 3, 1, '❤️'), { value: 'a❤️', caret: 3 }, '選取方向相反也可以');
  assert.deepEqual(insertAtCursor('', undefined, undefined, '😀'), { value: '😀', caret: 2 }, '沒有游標資訊就加在最後');
  assert.deepEqual(insertAtCursor('ab', 99, 99, '😀'), { value: 'ab😀', caret: 4 }, '超出範圍當成最後');
  assert.deepEqual(insertAtCursor(undefined, 0, 0, '😀'), { value: '😀', caret: 2 });
});

test('insertAtCursor：超過字數上限就不插入（回傳 null）；選取文字被取代時算取代後的長度', () => {
  assert.equal(insertAtCursor('a'.repeat(2999), 2999, 2999, '😀'), null, '2999 + 2 = 3001 超過 3000');
  assert.deepEqual(insertAtCursor('a'.repeat(2998), 2998, 2998, '😀'), { value: `${'a'.repeat(2998)}😀`, caret: 3000 });
  assert.ok(insertAtCursor('a'.repeat(3000), 0, 10, '😀'), '取代 10 個字後有空間');
  assert.equal(insertAtCursor('abc', 3, 3, '😀', 4), null, '可以自訂上限');
});

test('addRecent：新的放最前面、不重複、最多 16 個、不認識的字元不加入', () => {
  assert.deepEqual(addRecent([], '😀'), ['😀']);
  assert.deepEqual(addRecent(['😀', '👍'], '👍'), ['👍', '😀']);
  assert.deepEqual(addRecent(['😀'], 'x'), ['😀']);
  assert.deepEqual(addRecent(['😀'], '<script>'), ['😀']);
  assert.deepEqual(addRecent(null, '😀'), ['😀']);
  const many = EMOJI_GROUPS[0].emojis.slice(0, 20);
  let list = [];
  for (const emoji of many) list = addRecent(list, emoji);
  assert.equal(list.length, MAX_RECENT_EMOJIS);
  assert.equal(list[0], many[19]);
});

test('parseRecent：壞掉或被竄改的儲存內容一律忽略', () => {
  assert.deepEqual(parseRecent('["😀","👍"]'), ['😀', '👍']);
  assert.deepEqual(parseRecent('["😀","😀","👍"]'), ['😀', '👍'], '重複的只留一個');
  assert.deepEqual(parseRecent('["😀","<img src=x onerror=alert(1)>",5,null]'), ['😀'], '不在清單裡的不信任');
  for (const bad of ['', 'null', '{"a":1}', 'not json', undefined, '123']) assert.deepEqual(parseRecent(bad), []);
});

test('emoji 面板元件：接到聊天室輸入框與通話裡的文字聊天，輸入框用 ref 取得游標位置', async () => {
  const chat = await read('../src/components/HrChat.jsx');
  assert.ok(chat.includes("import HrEmojiPicker, { pickInto } from '@/components/HrEmojiPicker';"));
  assert.ok(chat.includes('const draftRef=useRef(null);') && chat.includes('<textarea ref={draftRef}'));
  assert.ok(chat.includes('<HrEmojiPicker lang={lang} onPick={emoji=>pickInto(draftRef,draft,setDraft,emoji)} disabled={sending}/>'));
  const call = await read('../src/components/HrCallChat.jsx');
  assert.ok(call.includes('<HrEmojiPicker lang={lang} onPick={emoji => pickInto(inputRef, draft, setDraft, emoji)} disabled={sending} />'));
  const picker = await read('../src/components/HrEmojiPicker.jsx');
  assert.ok(picker.includes("type=\"button\"") && !picker.includes('dangerouslySetInnerHTML'));
  assert.ok(picker.includes("event.key === 'Escape'") && picker.includes("addEventListener('pointerdown'"), '點外面或按 Esc 要能關閉');
  assert.ok(picker.includes('ownerDocument'), '通話視窗彈出成獨立視窗時，要用元件所在的 document');
  assert.ok(picker.includes('aria-expanded={open}') && picker.includes('role="dialog"') && picker.includes('role="tablist"'));
  assert.ok(picker.includes("pointer: fine"), '手機不要自動聚焦，免得鍵盤一直彈出來');
});

test('emoji 按鈕不會被輸入框旁的「送出」按鈕樣式影響：送出鈕的樣式只套在 type=submit', async () => {
  const css = await read('../src/components/HrChat.module.css');
  assert.ok(!/\.composer button(?!\[)/.test(css), '不能再有套用到所有按鈕的 .composer button');
  assert.ok(css.includes('.composer button[type=submit]{'));
  const callCss = await read('../src/components/hr-call.css');
  assert.ok(!/\.hr-call-chat-composer button(?!\[)/.test(callCss));
  const mobile = await read('./hr-chat-mobile.test.mjs');
  assert.ok(mobile.includes('.composer textarea'), '手機輸入框 16px 的測試仍在');
});

test('emoji 面板的文字有中文、英文、Filipino，欄位完全一致', async () => {
  const source = await read('../src/components/HrEmojiPicker.jsx');
  const block = source.slice(source.indexOf('export const EMOJI_COPY = {'), source.indexOf('};', source.indexOf('export const EMOJI_COPY = {')));
  const lines = ['zh', 'en', 'tl'].map(code => block.split('\n').find(line => line.trim().startsWith(`${code}:`)));
  assert.ok(lines.every(Boolean), '三種語言都要有');
  const shape = line => line.trim().replace(/^\w+:/, '').replace(/'[^']*'/g, "''");
  assert.equal(shape(lines[0]), shape(lines[1]));
  assert.equal(shape(lines[0]), shape(lines[2]));
  assert.ok(lines[0].includes("open: '表情符號'") && lines[1].includes("open: 'Emoji'") && lines[2].includes("close: 'Isara ang emoji'"));
  const groupKeys = EMOJI_GROUPS.map(group => group.key);
  for (const line of lines) for (const key of groupKeys) assert.ok(line.includes(`${key}: '`), `缺分類名稱：${key}`);
});

test('emoji 面板的樣式：手機按鈕夠大，面板不超出畫面寬度', async () => {
  const css = await read('../src/components/hr-emoji.css');
  assert.ok(css.includes('width: min(300px, calc(100vw - 24px))'));
  assert.ok(css.includes('@media (max-width: 720px)') && css.includes('height: 44px'));
  assert.ok(css.includes('overscroll-behavior: contain'));
});
