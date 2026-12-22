#!/usr/bin/env node
// 備份 PostgreSQL 資料庫（HR 資料及選填的 DEMO/NOTE 隔離資料庫）。
//
//   npm run db:backup                     備份到專案資料夾的 backups\
//   npm run db:backup -- --keep 30        保留最新 30 份（預設 14 份）
//   npm run db:backup -- --out D:\backup  改存到其他資料夾
//
// 用 Node 寫是為了 Windows PowerShell 也能安全使用：PowerShell 的 ">" 會把二進位檔案轉壞，
// 這裡改成直接把 pg_dump 的輸出串流寫進檔案。備份完成後會用 pg_restore --list 驗證檔案可以讀取，
// 驗證失敗或中途出錯都不會留下半成品，也不會刪掉舊備份。
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { backupFileName, backupsToPrune, detectCompose, isSafeDbName, parseDatabaseExists, parseEnvFile, resolveBackupDatabases, resolveDbConfig } from './db-backup-lib.mjs';
import { resolveR2Config, uploadBackupToR2, uploadBufferToR2 } from './r2-backup.mjs';
import { encryptEnvBackup } from './env-backup-crypto.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const options = { out: path.join(root, 'backups'), keep: 14, skipDemoNotes: false, envPublicKey: '' };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--out') options.out = path.resolve(argv[++index] || '');
    else if (arg === '--keep') options.keep = Number(argv[++index]);
    else if (arg === '--skip-demo-notes') options.skipDemoNotes = true;
    else if (arg === '--env-public-key') {
      const publicKeyPath = argv[++index];
      if (!publicKeyPath) throw new Error('--env-public-key 必須指定 RSA 公鑰檔案。');
      options.envPublicKey = path.resolve(publicKeyPath);
    } else throw new Error(`不認得的參數：${arg}（可用：--out <資料夾>、--keep <份數>、--skip-demo-notes、--env-public-key <RSA 公鑰檔案>）`);
  }
  if (!Number.isInteger(options.keep) || options.keep < 1) throw new Error('--keep 必須是 1 以上的整數。');
  return options;
}

// 資料庫名稱已經用 isSafeDbName 檢查過（只有小寫英數與底線），可以安全放進 SQL。
const databaseExists = (compose, user, database) => {
  const result = spawnSync(compose[0], [...compose.slice(1), 'exec', '-T', 'postgres', 'psql', '-U', user, '-d', 'postgres', '-Atc', `SELECT 1 FROM pg_database WHERE datname='${database}'`], { cwd: root, encoding: 'utf8' });
  return parseDatabaseExists(result);
};

const probe = command => spawnSync(command[0], command.slice(1), { cwd: root, stdio: 'ignore' }).status === 0;

// 把指令的 stdout 串流寫進檔案；指令失敗（結束碼不是 0）就丟出錯誤。
async function runToFile(command, file) {
  const child = spawn(command[0], command.slice(1), { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
  const output = createWriteStream(file);
  child.stdout.pipe(output);
  const exited = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', code => (code === 0 ? resolve() : reject(new Error(`${command.join(' ')} 失敗（結束碼 ${code}）`))));
  });
  const written = new Promise((resolve, reject) => { output.on('finish', resolve); output.on('error', reject); });
  await Promise.all([exited, written]);
}

// 把檔案餵給指令的 stdin（用來跑 pg_restore --list 驗證備份檔）。
async function runWithFileInput(command, file) {
  const child = spawn(command[0], command.slice(1), { cwd: root, stdio: ['pipe', 'ignore', 'inherit'] });
  child.stdin.on('error', () => {});
  createReadStream(file).pipe(child.stdin);
  await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', code => (code === 0 ? resolve() : reject(new Error('備份檔驗證失敗：pg_restore 讀不出這份備份。'))));
  });
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  const envFile = existsSync(path.join(root, '.env')) ? await readFile(path.join(root, '.env'), 'utf8') : '';
  const { user, db } = resolveDbConfig(process.env, envFile);
  const fileEnv = parseEnvFile(envFile);
  const r2Config = resolveR2Config(process.env, fileEnv);
  const demoNotesDb = options.skipDemoNotes ? '' : process.env.DEMO_NOTES_DATABASE_NAME || fileEnv.DEMO_NOTES_DATABASE_NAME;
  const databases = resolveBackupDatabases(db, demoNotesDb);
  if (databases.some(database => !isSafeDbName(database))) throw new Error('資料庫名稱只允許小寫英數與底線。');
  let encryptedEnv;
  if (options.envPublicKey) {
    if (!r2Config) throw new Error('--env-public-key 需要完整的 Cloudflare R2 設定。');
    const envPath = path.join(root, '.env');
    if (!existsSync(envPath)) throw new Error('找不到 .env，無法建立環境檔備份。');
    encryptedEnv = encryptEnvBackup(await readFile(envPath), await readFile(options.envPublicKey));
  }
  const compose = detectCompose(probe, process.env.DOCKER_COMPOSE_CMD || '');
  if (!compose) throw new Error('找不到 docker compose。請確認 Docker Desktop 已啟動。');

  await mkdir(options.out, { recursive: true });
  const skipped = [];
  let mainBackupName = '';
  for (const database of databases) {
    // 第一個是 HR 主資料庫，一定要備份成功；其餘是選填的 DEMO/NOTE，資料庫還沒建立就跳過並提醒，不要讓整個備份中斷。
    if (database !== db && databaseExists(compose, user, database) === false) {
      skipped.push(database);
      console.warn(`略過 ${database}：這台 PostgreSQL 裡沒有這個資料庫。若不使用 DEMO/NOTE，請刪除 .env 的 DEMO_NOTES_DATABASE_NAME，或加上 --skip-demo-notes。`);
      continue;
    }
    const finalPath = path.join(options.out, backupFileName(database));
    const partialPath = `${finalPath}.partial`;
    try {
      console.log(`備份資料庫 ${database} …`);
      await runToFile([...compose, 'exec', '-T', 'postgres', 'pg_dump', '-U', user, '-d', database, '-Fc'], partialPath);
      const { size } = await stat(partialPath);
      if (size === 0) throw new Error('備份檔是空的，備份失敗。');
      await runWithFileInput([...compose, 'exec', '-T', 'postgres', 'pg_restore', '--list'], partialPath);
      await rename(partialPath, finalPath);
      if (database === db) mainBackupName = path.basename(finalPath);
      console.log(`備份完成：${finalPath}（${(size / 1024 / 1024).toFixed(2)} MB）`);
      if (r2Config) {
        const uploaded = await uploadBackupToR2({ file: finalPath, database, config: r2Config });
        console.log(`R2 備份已驗證：${uploaded.key}（${uploaded.size} bytes，SHA-256 ${uploaded.sha256}）`);
      }
    } catch (error) {
      await rm(partialPath, { force: true });
      throw error;
    }
  }

  if (encryptedEnv) {
    const uploaded = await uploadBufferToR2({
      buffer: encryptedEnv,
      folder: 'environment',
      extension: 'env.enc',
      config: r2Config,
    });
    console.log(`加密 .env 已上傳並驗證：${uploaded.key}（${uploaded.size} bytes，SHA-256 ${uploaded.sha256}）`);
  }

  // 把最後備份時間寫回資料庫，管理員「系統狀態」頁看得到（第四輪第 12 項）。
  // 寫入失敗只警告，不讓已成功的備份變成失敗。
  try {
    const stamp = new Date().toISOString();
    const sql = `CREATE TABLE IF NOT EXISTS hr_system_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`
      + ` INSERT INTO hr_system_meta(key,value,detail,updated_at) VALUES('last_backup_at','${stamp}','${mainBackupName}',NOW())`
      + ` ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value, detail=EXCLUDED.detail, updated_at=NOW();`;
    const recorded = spawnSync(compose[0], [...compose.slice(1), 'exec', '-T', 'postgres', 'psql', '-U', user, '-d', db, '-v', 'ON_ERROR_STOP=1', '-Atc', sql], { cwd: root, encoding: 'utf8' });
    if (recorded.status !== 0) console.warn('備份完成，但最後備份時間寫入資料庫失敗（系統狀態頁會顯示舊時間或未設定）。');
  } catch {
    console.warn('備份完成，但最後備份時間寫入資料庫失敗（系統狀態頁會顯示舊時間或未設定）。');
  }

  // 新備份確定成功之後，才清掉超過保留份數的舊備份。
  const names = await readdir(options.out);
  for (const database of databases.filter(name => !skipped.includes(name))) {
    const stale = backupsToPrune(names, database, options.keep);
    for (const name of stale) await rm(path.join(options.out, name), { force: true });
    if (stale.length) console.log(`資料庫 ${database} 已清除 ${stale.length} 份舊備份（保留最新 ${options.keep} 份）。`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(`備份失敗：${error.message}`);
    process.exit(1);
  });
}
