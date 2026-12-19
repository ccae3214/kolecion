import test from 'node:test';
import assert from 'node:assert/strict';
import { removeAllLineRichMenus } from '../src/lib/hr-line-rich-menu-cleanup.js';

test('刪除所有 rich menu 並解除預設選單，會員綁定一併解除', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push([url, options.method || 'GET']);
    if (url.endsWith('/richmenu/list')) return { ok: true, json: async () => ({ richmenus: [{ richMenuId: 'menu-1' }, { richMenuId: 'menu-2' }] }) };
    return { ok: true, status: 200 };
  };
  const result = await removeAllLineRichMenus({ token: 'token', fetchImpl });
  assert.equal(result.deleted, 2);
  assert.deepEqual(calls, [
    ['https://api.line.me/v2/bot/richmenu/list', 'GET'],
    ['https://api.line.me/v2/bot/richmenu/menu-1', 'DELETE'],
    ['https://api.line.me/v2/bot/richmenu/menu-2', 'DELETE'],
    ['https://api.line.me/v2/bot/user/all/richmenu', 'DELETE'],
  ]);
});

test('沒設定 token 時略過；沒有預設選單（404）不算失敗', async () => {
  assert.deepEqual(await removeAllLineRichMenus({ token: '' }), { skipped: 'no_token', deleted: 0 });
  const fetchImpl = async url => url.endsWith('/richmenu/list')
    ? { ok: true, json: async () => ({ richmenus: [] }) }
    : { ok: false, status: 404 };
  assert.deepEqual(await removeAllLineRichMenus({ token: 'token', fetchImpl }), { deleted: 0 });
});
