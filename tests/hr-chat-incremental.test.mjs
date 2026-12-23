import test from 'node:test';
import assert from 'node:assert/strict';
import { parseChatHistoryParams } from '../src/lib/hr-chat-history.js';

test('afterId 增量模式', () => {
  assert.deepEqual(parseChatHistoryParams({ afterId: '42' }), { mode: 'newer', afterId: 42, limit: 200 });
  assert.equal(parseChatHistoryParams({ afterId: 'x' }).error, '訊息編號不正確。');
  assert.equal(parseChatHistoryParams({}).mode, 'latest');
});
