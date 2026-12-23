// 備份心跳純邏輯（盲點 12-1）：備份腳本成功時把時間寫進 hr_system_meta，
// 這裡只判斷「多久沒有成功紀錄」。沒有紀錄＝從未成功，一律視為過期（失敗要現形，
// 不假裝有備份）。R2／SQLite 只有在「曾經成功過」或環境明示預期時才檢查，
// 避免沒啟用 R2 的環境天天誤報；一旦成功過之後停掉，就會被抓到。
export const BACKUP_HEARTBEAT_KEYS = {
  backup: 'last_backup_at',
  r2: 'last_r2_backup_at',
  sqlite: 'last_sqlite_backup_at',
};
export const BACKUP_HEARTBEAT_DEFAULT_MAX_AGE_HOURS = 36;

const ageHours = (value, now) => {
  const at = Date.parse(value || '');
  if (!Number.isFinite(at)) return null;
  return Math.max(0, (now.getTime() - at) / 3600000);
};

/**
 * @returns {{stale: Array<{kind:string,lastAt:string|null,ageHours:number|null}>, maxAgeHours:number}}
 */
export function evaluateBackupHeartbeat({
  lastBackupAt = null, lastR2At = null, lastSqliteAt = null,
  r2Expected = false, sqliteExpected = false,
  now = new Date(), maxAgeHours = BACKUP_HEARTBEAT_DEFAULT_MAX_AGE_HOURS,
} = {}) {
  const limit = Number.isFinite(Number(maxAgeHours)) && Number(maxAgeHours) > 0
    ? Number(maxAgeHours) : BACKUP_HEARTBEAT_DEFAULT_MAX_AGE_HOURS;
  const checks = [
    { kind: 'backup', lastAt: lastBackupAt, expected: true },
    { kind: 'r2', lastAt: lastR2At, expected: r2Expected || Boolean(lastR2At) },
    { kind: 'sqlite', lastAt: lastSqliteAt, expected: sqliteExpected || Boolean(lastSqliteAt) },
  ];
  const stale = [];
  for (const check of checks) {
    if (!check.expected) continue;
    const age = ageHours(check.lastAt, now);
    if (age === null || age > limit) {
      stale.push({ kind: check.kind, lastAt: check.lastAt || null, ageHours: age === null ? null : Math.floor(age) });
    }
  }
  return { stale, maxAgeHours: limit };
}

export function backupHeartbeatDetail(stale) {
  return stale.map(item => (item.ageHours === null
    ? `${item.kind}:never`
    : `${item.kind}:${item.ageHours}h`)).join(',');
}
