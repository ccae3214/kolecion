import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

// 雇主點「需求與配對」不能換頁：換頁會重建整個會員頁，每次都出現「載入中」再重新抓資料。
test('會員頁不再用 router 換頁，需求與配對只更換網址列', async () => {
  const source = await read('../src/components/HrMemberPortal.jsx');
  assert.ok(!/useRouter/.test(source), '不應再使用 useRouter');
  assert.ok(!/router\.(push|replace)\(/.test(source), '不應再用 router.push／router.replace 換頁');
  assert.ok(source.includes("window.history[replace ? 'replaceState' : 'pushState'](null, '', path);"));
});

test('新增需求單、挑選區、返回都走 setWorkspaceUrl；切換分頁由分頁狀態同步網址', async () => {
  const source = await read('../src/components/HrMemberPortal.jsx');
  assert.ok(source.includes("onClick={()=>setWorkspaceUrl('/hr/matching/new')}"));
  assert.ok(source.includes("onClick={()=>setWorkspaceUrl('/hr/matching')}"));
  // 第三輪第 5 項：建單成功直達該單挑選區（同樣走 setWorkspaceUrl 不換頁）。
  assert.ok(source.includes('/hr/matching/pick/${Number(result.id)}'), '送出需求單後直達挑選區');
  assert.ok(source.includes('setWorkspaceUrl(workspacePathForTab(activeWorkspaceTab));'), '切換分頁要更新網址列');
});

test('瀏覽器上一頁／下一頁時，分頁會跟著網址同步', async () => {
  const source = await read('../src/components/HrMemberPortal.jsx');
  assert.ok(source.includes("const pathTab = workspaceTabFromPath(pathname) || 'start';"));
  assert.ok(source.includes('if (syncedPathTab !== pathTab) { setSyncedPathTab(pathTab); setActiveWorkspaceTab(pathTab); }'));
});
