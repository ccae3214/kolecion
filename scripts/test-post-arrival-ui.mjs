// 在台工作者管理畫面的獨立元件瀏覽器測試。HTTP 是假的（記憶體裡的狀態機），不是登入後的完整網站／資料庫 E2E。
// 資料用真正的 hr-placement.js 規則算出來，所以畫面看到的階段、期限與伺服器實際回傳的格式一致。
// 執行：TMPDIR=<外部暫存資料夾> node scripts/test-post-arrival-ui.mjs   （要有 Playwright 的 Chromium）
// 想看截圖：SHOTS=<資料夾> 會把每個語言／寬度存成 PNG。
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, readFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, expect } from '@playwright/test';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = await mkdtemp(path.join(process.env.TMPDIR || os.tmpdir(), 'post-arrival-ui-'));
const shots = process.env.SHOTS;
if (shots) await mkdir(shots, { recursive: true });
const { buildPlacementView, sortPlacements, summarizePlacements } = await import(pathToFileURL(path.join(root, 'src/lib/hr-placement.js')).href);

const TODAY = '2026-12-06';
const steps = { actual_entry: '2026-01-01', work_start: '2026-01-10', arc_expiry: '2028-01-01' };
const raw = () => [
  { case_id: 1, case_number: 'C-2026-001', case_status: 'open', worker_id: 11, worker_name: 'Maria Santos', nationality: '菲律賓', employer_name: '王先生', agency_id: 11, step_dates: steps, permit_end_on: '2026-12-20', renewal_status: 'pending' },
  { case_id: 2, case_number: 'C-2026-002', case_status: 'open', worker_id: 12, worker_name: 'Joy Reyes', nationality: '菲律賓', employer_name: '陳小姐', agency_id: 11, step_dates: steps, permit_end_on: '2027-03-10', renewal_status: 'pending' },
  { case_id: 3, case_number: 'C-2026-003', case_status: 'open', worker_id: 13, worker_name: 'Ana Cruz', nationality: '菲律賓', employer_name: '林先生', agency_id: 11, step_dates: steps, permit_end_on: null, renewal_status: 'pending' },
  { case_id: 4, case_number: 'C-2026-004', case_status: 'open', worker_id: 14, worker_name: 'Grace Lim', nationality: '菲律賓', employer_name: '李小姐', agency_id: 11, step_dates: steps, placement_status: 'transferred', ended_on: '2026-12-05', end_note: '換到新雇主', updated_by: 'broker@example.com' },
];
let rows = raw();
const payload = () => { const views = sortPlacements(rows.map(row => buildPlacementView(row, TODAY))); return { placements: views, summary: summarizePlacements(views), canManage: true }; };
const find = id => rows.find(row => row.case_id === Number(id));

// 打包元件：Next 內建 webpack + babel；LanguageContext 換成讀 window.testLanguage；CSS module 換成「類別名稱＝原名」，真正的 CSS 另外注入頁面，才能截到真實版面。
const webpack = require('next/dist/compiled/webpack/webpack'); webpack.init();
const babelPath = require.resolve('next/dist/compiled/babel/core');
const presetPath = require.resolve('next/babel');
await writeFile(path.join(dir, 'loader.cjs'), `module.exports=function(source){return require(${JSON.stringify(babelPath)}).transformSync(source,{filename:this.resourcePath,babelrc:false,configFile:false,presets:[[${JSON.stringify(presetPath)},{'preset-react':{runtime:'automatic'}}]]}).code;};`);
await writeFile(path.join(dir, 'language.js'), 'export const useLanguage=()=>({lang:window.testLanguage || "zh"});');
await writeFile(path.join(dir, 'css.cjs'), 'module.exports=function(){return "export default new Proxy({}, {get:(_, key)=>typeof key===\\"string\\"?key:undefined});";};');
await writeFile(path.join(dir, 'entry.jsx'), `import React from 'react';import {createRoot} from 'react-dom/client';import Component from ${JSON.stringify(path.join(root, 'src/components/HrPostArrival.jsx'))};createRoot(document.getElementById('root')).render(<Component/>);`);
await new Promise((resolve, reject) => webpack.webpack({
  mode: 'development', entry: path.join(dir, 'entry.jsx'), output: { path: dir, filename: 'bundle.js' },
  resolve: { modules: [path.join(root, 'node_modules'), 'node_modules'], alias: { '@/context/LanguageContext$': path.join(dir, 'language.js'), '@': path.join(root, 'src'), '@babel/runtime': path.join(root, 'node_modules/next/dist/compiled/@babel/runtime') }, extensions: ['.js', '.jsx'] },
  module: { rules: [{ test: /\.jsx$/, use: path.join(dir, 'loader.cjs') }, { test: /\.css$/, use: path.join(dir, 'css.cjs') }] },
}, (error, stats) => error || stats.hasErrors() ? reject(error || new Error(stats.toString({ all: false, errors: true }))) : resolve()));
const bundle = await readFile(path.join(dir, 'bundle.js'), 'utf8');
const css = (await readFile(path.join(root, 'src/components/HrPostArrival.module.css'), 'utf8')).replaceAll(':global(.hr-member-shell)', '.hr-member-shell');
const pageCss = `body{font-family:system-ui,sans-serif;margin:0;padding:16px;background:#f6f8f7;color:#14231d}.hr-member-card{background:#fff;border:1px solid #e3ebe6;border-radius:16px;padding:18px}.card-title h2{margin:0 0 12px;font-size:20px}${css}`;

const L = {
  zh: { set: '設定聘僱許可', end: '登記聘僱結束', notice: '登記已通報', reopen: '改回在職', attention: '需處理', ended: '已結束', all: '全部', save: '儲存', record: '登記', saved: '聘僱許可資料已儲存。', endedMsg: '已登記聘僱結束。', noticeMsg: '已登記通報。', reopenedMsg: '已改回在職。', late: /已過建議時間/, window: /續聘申請期間，建議 2027-01-10 前提出/, noPermit: '尚未填寫聘僱許可到期日', abscondedHint: /連續曠職 3 日並失去聯繫的那一天/, errEnded: '這位工作者的在台聘僱已結束；如需修改，請先改回在職。', pending: /通報期限 2026-12-08/, sentOn: /已於 .+ 通報/, reason: '登記錯人' },
  en: { set: 'Set permit', end: 'Record end of employment', notice: 'Record notice sent', reopen: 'Reopen as active', attention: 'Needs action', ended: 'Ended', all: 'All', save: 'Save', record: 'Record', saved: 'Permit details saved.', endedMsg: 'End of employment recorded.', noticeMsg: 'Notice recorded.', reopenedMsg: 'Reopened as active.', late: /Past the recommended time/, window: /Renewal window is open; file by 2027-01-10/, noPermit: 'Permit expiry date not entered yet', abscondedHint: /absent for 3 consecutive days/, errEnded: 'Employment in Taiwan has ended for this worker. Reopen it first if you need to change anything.', pending: /Notice due 2026-12-08/, sentOn: /Sent on .+/, reason: 'wrong person' },
};

// 預設用 Playwright 自己的瀏覽器；環境裡的版本對不上時，用 PW_CHROMIUM 指定瀏覽器執行檔。
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}) });
let passed = 0;
try {
  for (const width of [1280, 390]) for (const language of ['zh', 'en']) {
    const t = L[language];
    rows = raw();
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    const sent = [];
    let forceError = null;
    page.on('dialog', dialog => dialog.accept(t.reason));
    await page.route('http://placement.test/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<div class="hr-member-shell"><div id="root"></div></div>' });
      if (request.method() === 'GET') return route.fulfill({ json: payload() });
      const body = JSON.parse(request.postData() || '{}');
      sent.push({ method: request.method(), body });
      if (forceError) return route.fulfill({ status: 409, json: { code: forceError, error: 'x' } });
      const row = find(body.caseId);
      if (body.type === 'permit') { row.permit_end_on = body.permitEndOn || null; row.renewal_status = body.renewalStatus; }
      if (body.type === 'end') Object.assign(row, { placement_status: body.status, ended_on: body.endedOn, end_note: body.note, notice_sent_on: null });
      if (body.type === 'notice') row.notice_sent_on = body.noticeSentOn;
      if (body.type === 'reopen') Object.assign(row, { placement_status: null, ended_on: null, end_note: '', notice_sent_on: null });
      return route.fulfill({ status: body.type === 'end' ? 201 : 200, json: { ok: true } });
    });
    await page.goto('http://placement.test/');
    await page.addStyleTag({ content: pageCss });
    await page.evaluate(lang => { window.testLanguage = lang; }, language);
    await page.addScriptTag({ content: bundle });

    // 1. 載入：四位工作者、需處理的排前面、版面沒有橫向溢出
    const items = page.locator('ul > li').filter({ has: page.locator('strong') });
    await expect(items.first()).toBeVisible();
    await expect(page.getByText('Maria Santos')).toBeVisible();
    await expect(page.getByText(t.late)).toBeVisible();
    await expect(page.getByText(t.window)).toBeVisible();
    await expect(page.getByText(t.noPermit)).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 0) throw new Error(`horizontal overflow ${overflow}px at ${width}px ${language}`);
    if (shots) await page.screenshot({ path: path.join(shots, `post-arrival-${width}-${language}-list.png`), fullPage: true });
    passed++;

    // 2. 篩選：需處理 → 只剩逾期／申請期間的；已結束 → 只剩 Grace
    await page.getByRole('tab', { name: t.attention }).click();
    await expect(page.getByText('Ana Cruz')).toHaveCount(0);
    await expect(page.getByText('Maria Santos')).toBeVisible();
    await page.getByRole('tab', { name: t.ended }).click();
    await expect(page.getByText('Grace Lim')).toBeVisible();
    await expect(page.getByText('Maria Santos')).toHaveCount(0);
    await expect(page.getByText(t.pending)).toBeVisible();
    await page.getByRole('tab', { name: t.all }).click();
    passed++;

    // 3. 設定聘僱許可：Ana（沒填）填到期日 → 儲存 → 階段文字變成「還沒到申請期間」，送出內容正確
    const ana = items.filter({ hasText: 'Ana Cruz' });
    await ana.getByRole('button', { name: t.set }).click();
    await ana.locator('input[type="date"]').fill('2027-09-30');
    await ana.getByRole('button', { name: t.save, exact: true }).click();
    await expect(page.getByText(t.saved)).toBeVisible();
    await expect(page.getByText(t.noPermit)).toHaveCount(0);
    const permitCall = sent.find(call => call.body.type === 'permit');
    if (!permitCall || permitCall.body.caseId !== 3 || permitCall.body.permitEndOn !== '2027-09-30' || permitCall.body.renewalStatus !== 'pending') throw new Error(`bad permit request ${JSON.stringify(permitCall)}`);
    passed++;

    // 4. 登記結束：Joy 選「失聯」→ 出現失聯提示 → 登記 → 變成已結束，並出現通報期限
    const joy = items.filter({ hasText: 'Joy Reyes' });
    await joy.getByRole('button', { name: t.end }).click();
    await joy.locator('select').selectOption('absconded');
    await expect(joy.getByText(t.abscondedHint)).toBeVisible();
    await joy.locator('input[type="date"]').fill('2026-12-05');
    await joy.getByRole('button', { name: t.record, exact: true }).click();
    await expect(page.getByText(t.endedMsg)).toBeVisible();
    const endCall = sent.find(call => call.body.type === 'end');
    if (!endCall || endCall.body.status !== 'absconded' || endCall.body.endedOn !== '2026-12-05') throw new Error(`bad end request ${JSON.stringify(endCall)}`);
    await page.getByRole('tab', { name: t.ended }).click();
    await expect(page.getByText('Joy Reyes')).toBeVisible();
    passed++;

    // 5. 登記已通報：Grace → 已通報 → 通報按鈕消失
    const grace = items.filter({ hasText: 'Grace Lim' });
    await grace.getByRole('button', { name: t.notice }).click();
    await grace.getByRole('button', { name: t.record, exact: true }).click();
    await expect(page.getByText(t.noticeMsg)).toBeVisible();
    await expect(grace.getByText(t.sentOn)).toBeVisible();
    await expect(grace.getByRole('button', { name: t.notice })).toHaveCount(0);
    if (shots) await page.screenshot({ path: path.join(shots, `post-arrival-${width}-${language}-ended.png`), fullPage: true });
    passed++;

    // 6. 改回在職：Grace（會跳出原因輸入）→ 回到在職；原因有送到伺服器
    await grace.getByRole('button', { name: t.reopen }).click();
    await expect(page.getByText(t.reopenedMsg)).toBeVisible();
    const reopenCall = sent.find(call => call.method === 'PATCH');
    if (!reopenCall || reopenCall.body.reason !== t.reason) throw new Error(`bad reopen request ${JSON.stringify(reopenCall)}`);
    passed++;

    // 7. 伺服器回錯誤：顯示對應語言的訊息（不是原始 code），而且畫面不壞
    forceError = 'ended';
    await page.getByRole('tab', { name: t.all }).click();
    const maria = items.filter({ hasText: 'Maria Santos' });
    await maria.getByRole('button', { name: t.set }).click();
    await maria.getByRole('button', { name: t.save, exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText(t.errEnded);
    if (errors.length) throw new Error(errors.join('\n'));
    passed++;
    await page.close();
    console.log(`PASS ${width}px ${language}: list/layout, filters, permit, end→notice, reopen, localized error; pageerror=0`);
  }
  console.log(`${passed} passed, 0 failed; mocked component browser checks, not authenticated app/database E2E`);
} finally { await browser.close(); }
