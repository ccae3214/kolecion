// 0001 baseline：版本化 migration 上線當下，正式站的現有 schema 就是
// baseline。這支不執行任何 SQL——舊的 41 步 ensure*Schema（hr-migrations.js
// 的 MIGRATION_STEPS）照常每次啟動冪等補齊，runner 只把「現況」標記進
// public.schema_migrations，之後的新 DDL 從 0002 起編號。
// 全新資料庫也一樣：ensure 步驟先建好表，baseline 只標記，不重跑舊 DDL。
export default {
  version: 1,
  name: '0001_baseline_ensure_schema',
  baseline: true,
  sql: '',
};
