import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

// 系統管理列表的「操作」欄一直被擠到看不到的右邊（字型變寬、按鈕變多後更明顯）。
// 最後一欄固定貼右、按鈕在欄內換行；這個測試防止以後被改掉。
test('系統管理的列表：操作欄固定貼在右側，按鈕在欄內換行（不撐寬表格）', async () => {
  const css = await read('../src/components/HrManagement.module.css');
  assert.ok(css.includes('.desktopRecordTable th:last-child,.desktopRecordTable td:last-child{position:sticky;right:0;'));
  assert.ok(css.includes('.desktopRecordTable th:last-child{z-index:3;'), '標題列的固定欄要在表身固定欄之上');
  assert.ok(css.includes('.desktopRecordTable tbody tr:hover td:last-child{'), '滑過整列時，固定欄的底色要跟著變');
  assert.ok(css.includes('.desktopRecordTable .rowActions{flex-wrap:wrap;'));
});

test('會員帳號與已刪除帳號的表格都用 desktopRecordTable，操作在最後一欄', async () => {
  const source = await read('../src/components/HrManagement.jsx');
  const members = source.slice(source.indexOf('<th>會員</th><th>登入 Email</th><th>申請類型</th>'));
  assert.ok(members.includes('<th>操作</th></tr></thead>'), '會員帳號表格的最後一欄是操作');
  assert.ok(source.includes('<th>會員</th><th>登入 Email</th><th>會員類型</th><th>刪除時間</th><th>操作</th>'));
  const cells = source.match(/className=\{`\$\{styles\.tableWrap\} \$\{styles\.desktopRecordTable\}`\}/g) || [];
  assert.ok(cells.length >= 4, '雇主、工作者、會員、已刪除帳號四個表格');
});
