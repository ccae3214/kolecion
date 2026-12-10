import test from 'node:test';
import assert from 'node:assert/strict';
import { ownLineIdReply } from '../src/lib/hr-line-own-id.js';

test('direct text command replies with only the sender own LINE ID', () => {
  const userId = 'U1234567890abcdef';
  for (const text of ['我的LINE ID', '我的 LINE ID', ' 我的  line id ']) {
    assert.equal(ownLineIdReply({
      type: 'message',
      source: { type: 'user', userId },
      message: { type: 'text', text },
    }), userId);
  }
});

test('group and room messages never disclose a LINE ID', () => {
  for (const type of ['group', 'room']) {
    assert.equal(ownLineIdReply({
      type: 'message',
      source: { type, userId: 'Uprivate', groupId: 'Gprivate', roomId: 'Rprivate' },
      message: { type: 'text', text: '我的LINE ID' },
    }), null);
  }
});

test('other event types, message types, and non-exact text are not handled', () => {
  assert.equal(ownLineIdReply({ type: 'follow', source: { type: 'user', userId: 'Uprivate' } }), null);
  assert.equal(ownLineIdReply({
    type: 'message',
    source: { type: 'user', userId: 'Uprivate' },
    message: { type: 'image', text: '我的LINE ID' },
  }), null);
  assert.equal(ownLineIdReply({
    type: 'message',
    source: { type: 'user', userId: 'Uprivate' },
    message: { type: 'text', text: '請問我的LINE ID是多少' },
  }), null);
});
