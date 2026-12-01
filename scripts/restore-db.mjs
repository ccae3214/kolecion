#!/usr/bin/env node
// 把備份檔還原到一個「暫時資料庫」（預設自動產生唯一名稱），讓你可以查看、找回被誤刪的資料。
// 不會碰到正在使用的正式資料庫。
//
//   npm run db:restore -- backups\kolecion_db_20261126-045932.dump
//   npm run db:restore -- backups\xxx.dump --db restore_0501
//
// 還原完成後可以這樣查看：
//   docker compose exec postgres psql -U postgres -d <輸出顯示的名稱>
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { detectCompose, isSafeDbName, parseEnvFile, resolveDbConfig } from './db-backup-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const probe = command => spawnSync(command[0], command.slice(1), { cwd: root, stdio: 'ignore' }).status === 0;

function parseArgs(argv) {
  const options = { file: '', db: `restore_${randomUUID().replaceAll('-', '')}` };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--db') options.db = argv[++index] || '';
    else if (arg.startsWith('--')) throw new Error(`不認得的參數：${arg}（可用：--db <暫時資料庫名稱>）`);
    else if (!options.file) options.file = arg;
    else throw new Error('只能指定一個備份檔。');
  }
  if (!options.file) throw new Error('請指定備份檔，例如：npm run db:restore -- backups\\kolecion_db_20261126-045932.dump');
  return options;
}

async function run(command, inputFile) {
  const child = spawn(command[0], command.slice(1), { cwd: root, stdio: [inputFile ? 'pipe' : 'ignore', 'inherit', 'inherit'] });
  const finished = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => code === 0 ? resolve() : reject(new Error(`指令未成功（${signal || `結束碼 ${code}`}）`)));
  });
  await Promise.all([finished, inputFile ? pipeline(createReadStream(inputFile), child.stdin) : undefined]);
}

export async function main(argv = process.argv.slice(2), { env = process.env, execute = run } = {}) {
  const { file: filename, db } = parseArgs(argv);
  const envFile = existsSync(path.join(root, '.env')) ? await readFile(path.join(root, '.env'), 'utf8') : '';
  const { user, db: liveDb } = resolveDbConfig(env, envFile);
  const notesDb = env.DEMO_NOTES_DATABASE_NAME || parseEnvFile(envFile).DEMO_NOTES_DATABASE_NAME;
  if (!isSafeDbName(db) || !db.startsWith('restore_') || db.length <= 8 || [liveDb, notesDb].includes(db)) {
    throw new Error('只接受未使用的 restore_ 開頭暫時資料庫；不能使用正式或 DEMO／NOTE 資料庫名稱。');
  }
  const file = path.resolve(filename);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile() || info.size === 0) throw new Error(`找不到可讀的備份檔，或檔案是空的：${file}`);
  const compose = detectCompose(probe, env.DOCKER_COMPOSE_CMD || '');
  if (!compose) throw new Error('找不到 docker compose。請確認 Docker Desktop 已啟動。');
  const exec = (...args) => [...compose, 'exec', '-T', 'postgres', ...args];
  // 不連資料庫，完整讀取備份並將產出的 SQL 丟棄。
  try { await execute(exec('pg_restore', '--exit-on-error', '--file=/dev/null'), file); }
  catch (error) { throw new Error(`備份預檢失敗，沒有建立資料庫：${error.message}`, { cause: error }); }
  // 直接 CREATE：同名或並行執行時，PostgreSQL 會拒絕，不覆蓋舊資料。
  try { await execute(exec('psql', '-X', '-U', user, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', `CREATE DATABASE "${db}" WITH TEMPLATE template0`)); }
  catch (error) { throw new Error(`無法建立新資料庫 ${db}（名稱可能已存在），沒有執行還原：${error.message}`, { cause: error }); }
  try { await execute(exec('pg_restore', '-U', user, '-d', db, '--no-owner', '--no-privileges', '--single-transaction', '--exit-on-error'), file); }
  catch (error) { throw new Error(`還原未完成；新建的 ${db} 保留供檢查，不會自動刪除：${error.message}`, { cause: error }); }
  console.log(`還原完成：${path.basename(file)} → ${db}`);
  console.log(`查看資料：docker compose exec postgres psql -U ${user} -d ${db}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(`還原失敗：${error.message}`); process.exitCode = 1; });
}
