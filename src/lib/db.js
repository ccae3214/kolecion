import pkg from 'pg';
import { poolOptions } from './db-pool-options.js';
const { Pool } = pkg;

// DATE 欄位（例如申請步驟完成日、預計到職日）直接回傳 'YYYY-MM-DD' 字串，不轉成 JavaScript Date。
// 轉成 Date 會用主機時區的午夜，主機不是 UTC 時（例如在台灣的電腦上跑），切日期字串會少一天。程式各處本來就以字串前 10 碼處理日期。
pkg.types.setTypeParser(1082, value => value);

// No fallback connection string: a default password in git protects nothing.
// `next build` imports route modules without a database, so the failure is raised on first use instead of at import.
const connectionString = process.env.DATABASE_URL;

function missingDatabaseUrl() {
  return new Error('DATABASE_URL is not set. Set it in the environment (see .env.example); there is no default connection string.');
}

const pool = connectionString
  ? new Pool({
    connectionString,
    // Disable SSL for local Docker network
    ssl: false,
    ...poolOptions(),
  })
  : new Proxy({}, {
    get(_target, property) {
      if (property === 'then') return undefined;
      return () => { throw missingDatabaseUrl(); };
    },
  });

export const query = async (sql, params = []) => {
  const result = await pool.query(sql, params);
  return result.rows;
};

export const get = async (sql, params = []) => {
  const result = await pool.query(sql, params);
  return result.rows[0] || null;
};

export const run = async (sql, params = []) => {
  const result = await pool.query(sql, params);
  return { changes: result.rowCount, id: result.rows[0]?.id };
};

export default pool;
