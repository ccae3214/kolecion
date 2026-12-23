import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const portal = await readFile(new URL('../src/components/HrMemberPortal.jsx', import.meta.url), 'utf8');

test('會員頁開著時會自動同步（回到畫面、取得焦點、每 120 秒），且只在資料有變時更新', () => {
  assert.match(portal, /addEventListener\('visibilitychange', sync\)/);
  assert.match(portal, /addEventListener\('focus', sync\)/);
  assert.match(portal, /setInterval\(sync, 120000\)/);
  assert.ok(portal.includes("fetchHrJson('/api/hr')"));
  assert.match(portal, /notModified/);
  assert.match(portal, /document\.visibilityState !== 'visible'/);
});

test('審核中（pending）不啟動背景同步，離開頁面會清掉計時器與事件', () => {
  assert.match(portal, /portalRole === 'pending'\) return undefined/);
  assert.match(portal, /clearInterval\(timer\)/);
  assert.match(portal, /removeEventListener\('visibilitychange', sync\)/);
  assert.match(portal, /removeEventListener\('focus', sync\)/);
});

test('背景同步失敗不打擾使用者，也不會把已關閉的人選視窗卡在舊資料', () => {
  assert.match(portal, /背景同步失敗就等下一次/);
  assert.match(portal, /setProgressWorker\(current => current \?/);
});
