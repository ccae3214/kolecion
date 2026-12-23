// 多寫入統一交易邊界（盲點 15）：同一功能不論從哪個入口進來，
// 「主寫入＋activity＋階段重算」要嘛全成功、要嘛全 rollback，
// 不留半套狀態，使用者重試也不會重複寫 activity。
//
// 用法：const result = await withTransaction(pool, async (client, run) => {
//   await client.query('UPDATE ...');
//   await recordActivity(id, actor, action, detail, client);
//   await refreshCaseStage(id, client);
//   return ...;
// });
// run(sql, params) 回傳 rows 陣列，給吃 run 函式的既有小工具
// （hr-case-stage、hr-step-source-store、hr-approval-date-sync 等）。
// 通知／推播等外部副作用不要放進 fn，commit 之後再做。

export const txRun = client => async (sql, params) => (await client.query(sql, params)).rows;

// runner 可以是 pool／transaction client（.query 回 {rows}）或 run 函式（回 rows）。
// 統一成 run 函式，呼叫端不用再自己分辨。
export function asRun(runner) {
  if (typeof runner === 'function') return runner;
  return async (sql, params) => (await runner.query(sql, params)).rows;
}

export async function withTransaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client, txRun(client));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    // rollback 本身失敗（連線已斷）不蓋掉原始錯誤：原始錯誤才是要回報的原因。
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
