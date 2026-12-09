import test from 'node:test';
import assert from 'node:assert/strict';
import { poolOptions } from '../src/lib/db-pool-options.js';

test('資料庫連線池預設有連線與查詢 timeout', () => {
  const options = poolOptions({});
  assert.equal(options.connectionTimeoutMillis, 10_000);
  assert.equal(options.statement_timeout, 120_000);
  assert.equal(options.max, 10);
});

test('可用環境變數調整，0 代表不限制', () => {
  const options = poolOptions({ DB_CONNECTION_TIMEOUT_MS: '3000', DB_STATEMENT_TIMEOUT_MS: '0', DB_POOL_MAX: '25' });
  assert.equal(options.connectionTimeoutMillis, 3000);
  assert.equal(options.statement_timeout, 0);
  assert.equal(options.max, 25);
});

test('空值、負數、非數字、小數都退回預設值，連線上限至少 1', () => {
  for (const bad of ['', '  ', '-5', 'abc', '1.5', 'NaN', undefined]) {
    const options = poolOptions({ DB_CONNECTION_TIMEOUT_MS: bad, DB_STATEMENT_TIMEOUT_MS: bad, DB_POOL_MAX: bad });
    assert.equal(options.connectionTimeoutMillis, 10_000, String(bad));
    assert.equal(options.statement_timeout, 120_000, String(bad));
    assert.equal(options.max, 10, String(bad));
  }
  assert.equal(poolOptions({ DB_POOL_MAX: '0' }).max, 1);
});
