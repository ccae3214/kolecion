// Browser-check the actual chat components and CSS. Push and chat HTTP are fixtures; no app, login, DB or provider.
import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, webkit } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = await mkdtemp(path.join(tmpdir(), 'hr-chat-ui-'));
const require = createRequire(import.meta.url);
const webpack = require('next/dist/compiled/webpack/webpack'); webpack.init();
const babel = require.resolve('next/dist/compiled/babel/core'), preset = require.resolve('next/babel');
await writeFile(path.join(dir, 'jsx.cjs'), `module.exports=function(source){return require(${JSON.stringify(babel)}).transformSync(source,{filename:this.resourcePath,babelrc:false,configFile:false,presets:[[${JSON.stringify(preset)},{'preset-react':{runtime:'automatic'}}]]}).code;};`);
await writeFile(path.join(dir, 'css.cjs'), `module.exports=function(source){const names={};const prefix=require('node:path').basename(this.resourcePath).split('.')[0]+'_';const css=source.replace(/\\.([a-zA-Z_][\\w-]*)/g,(_,name)=>{names[name]=prefix+name;return '.'+names[name];});return 'const style=document.createElement("style");style.textContent='+JSON.stringify(css)+';document.head.append(style);export default '+JSON.stringify(names);};`);
await writeFile(path.join(dir, 'global-css.cjs'), `module.exports=function(source){return 'const style=document.createElement("style");style.textContent='+JSON.stringify(source)+';document.head.append(style);';};`);
await writeFile(path.join(dir, 'entry.jsx'), `import {createRoot} from 'react-dom/client';
import HrChat from '@/components/HrChat';
import {LanguageProvider} from '@/context/LanguageContext';
createRoot(document.getElementById('root')).render(<LanguageProvider><HrChat/></LanguageProvider>);`);
await new Promise((resolve,reject)=>webpack.webpack({mode:'development',entry:path.join(dir,'entry.jsx'),output:{path:dir,filename:'bundle.js'},resolve:{modules:[path.join(root,'node_modules'),'node_modules'],alias:{'@':path.join(root,'src'),'@babel/runtime':path.join(root,'node_modules/next/dist/compiled/@babel/runtime')},extensions:['.js','.jsx']},module:{rules:[{test:/\.jsx$/,use:path.join(dir,'jsx.cjs')},{test:/\.module\.css$/,use:path.join(dir,'css.cjs')},{test:/\.css$/,exclude:/\.module\.css$/,use:path.join(dir,'global-css.cjs')}]}},(error,stats)=>error||stats.hasErrors()?reject(error||new Error(stats.toString({all:false,errors:true}))):resolve()));
const bundle = await readFile(path.join(dir,'bundle.js'),'utf8');
const callCss = await readFile(path.join(root,'src/components/hr-call.css'),'utf8');
const base = 'http://127.0.0.1:7396';
const key = createECDH('prime256v1').generateKeys().toString('base64url');
const rooms = [1,2].map(id=>({id,roomType:'agency',agencyName:`Fixture Room ${id}`,unreadCount:0}));
const reply = id=>({messages:[{id,sender_name:`Fixture Sender ${id}`,body:`Message for room ${id}`,created_at:'2026-01-01T00:00:00.000Z'}],members:[{id,name:`Fixture Member ${id}`,role:'agency'}]});

async function fixture(browser, { width=390,height=844,lang='zh',ua,permission='default',stored=false,enabled=true,delayFirstRoom=false,configFailures=0 } = {}, run) {
  const context = await browser.newContext({viewport:{width,height},userAgent:ua,hasTouch:width<1000,reducedMotion:'reduce'});
  try {
    const page = await context.newPage();
    const errors = []; const requests = []; const chatWrites = []; const threadReads = []; let fail;
    let releaseRoom;
    const pendingRoom = new Promise(resolve=>{releaseRoom=resolve;});
    let seenSlowRoom = false, slowRoomSettled = false;
    page.on('pageerror', error=>errors.push(error.message));
    await page.addInitScript(({lang,permission,stored,key})=>{
      localStorage.setItem('language',lang);
      let current = localStorage.getItem('fixture-permission') || permission;
      const toArray=value=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),char=>char.charCodeAt(0));
      const endpoint = 'https://push.fixture.invalid/device';
      const makeSubscription = bytes=>({endpoint,options:{applicationServerKey:bytes.buffer},toJSON:()=>({endpoint}),unsubscribe:async()=>{window.pushTrace.push('browser-unsubscribe'); localStorage.setItem('fixture-subscribed','no'); subscription=null; return true;}});
      const saved = localStorage.getItem('fixture-subscribed');
      let subscription = (saved === null ? stored : saved === 'yes') ? makeSubscription(toArray(key)) : null;
      window.pushTrace = [];
      Object.defineProperty(window,'Notification',{configurable:true,value:{get permission(){return current;},requestPermission(callback){window.pushTrace.push('permission');current='granted';localStorage.setItem('fixture-permission',current);callback?.(current);return Promise.resolve(current);}}});
      Object.defineProperty(window,'PushManager',{configurable:true,value:function(){}});
      Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{register:async()=>({active:true,pushManager:{getSubscription:async()=>subscription,subscribe:async({applicationServerKey})=>{window.pushTrace.push('browser-subscribe');localStorage.setItem('fixture-subscribed','yes');return subscription=makeSubscription(applicationServerKey);}}})}});
    }, {lang,permission,stored,key});
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==base)return route.abort();
      if(url.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px system-ui,sans-serif}main{padding:12px}${callCss}</style><main id="root"></main><script src="/bundle.js"></script>`});
      if(url.pathname==='/bundle.js')return route.fulfill({contentType:'text/javascript',body:bundle});
      if(url.pathname==='/api/hr/push'){
        if(req.method()==='GET'){
          if(configFailures-->0)return route.fulfill({status:503,json:{}});
          return route.fulfill({json:{enabled,publicKey:key}});
        }
        const body=req.postDataJSON(); requests.push(body);
        if(fail===body.type)return route.fulfill({status:503,json:{}});
        return route.fulfill({json:{ok:true}});
      }
      if(url.pathname==='/api/hr/chat'){
        if(req.method()==='POST'){chatWrites.push(req.postDataJSON());return route.fulfill({json:{ok:true}});}
        if(url.searchParams.has('friends'))return route.fulfill({json:{friends:[]}});
        const id=Number(url.searchParams.get('roomId'));
        if(!id)return route.fulfill({json:{rooms}});
        threadReads.push(id);
        if(delayFirstRoom&&id===1&&!seenSlowRoom){
          seenSlowRoom=true;
          await pendingRoom;
          try { await route.fulfill({json:reply(id)}); }
          catch { /* The outgoing room request may already be cancelled. */ }
          finally { slowRoomSettled=true; }
          return;
        }
        const thread=reply(id);
        for(const [index,{roomId,message}] of chatWrites.entries())if(roomId===id&&message)thread.messages.push({id:100+index,sender_name:'Fixture Me',body:message,created_at:'2026-01-01T00:01:00.000Z'});
        return route.fulfill({json:thread});
      }
      return route.fulfill({status:404,body:''});
    });
    await page.goto(base);
    try { await run({page,requests,chatWrites,threadReads,setFail:value=>{fail=value;},releaseRoom,roomStarted:()=>seenSlowRoom,roomSettled:()=>slowRoomSettled}); }
    finally { releaseRoom(); }
    assert.deepEqual(errors,[],'No render error');
  } finally { await context.close(); }
}

const browser = await (process.argv.includes('--webkit') ? webkit : chromium).launch();
let pass=0,fail=0;
async function check(name,settings,fn){
  try { await fixture(browser,settings,fn); pass++; console.log(`PASS ${name}`); }
  catch(error){ fail++; console.error(`FAIL ${name}\n${error.stack}`); }
}
try {
  for(const [width,height,lang,label] of [[320,740,'en','Alerts'],[375,812,'zh','通知'],[390,844,'tl','Abiso'],[844,390,'en','Alerts'],[1280,900,'zh','通知']]){
    await check(`${width}x${height} ${lang}: visible compact toggle, one action on/off`,{width,height,lang},async ({page,requests})=>{
      const toggle=page.getByRole('switch',{name:label,exact:true});
      const heading=page.locator('#hr-chat-section header').first();
      await expect(toggle).toBeEnabled(); await expect(toggle).toHaveAttribute('aria-checked','false');
      await expect(toggle.locator('span')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      const box=await toggle.boundingBox(), area=await heading.boundingBox();
      assert.ok(box.width>=44&&box.height>=44&&box.x>=area.x&&box.x+box.width<=area.x+area.width);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      if(width<1000)await toggle.tap(); else await toggle.press('Space');
      await expect(toggle).toHaveAttribute('aria-checked','true');
      assert.deepEqual(requests.map(item=>item.type),['subscribe']);
      assert.deepEqual(await page.evaluate(()=>window.pushTrace),['permission','browser-subscribe']);
      await expect(toggle.locator('span')).toHaveCSS('background-color','rgb(23, 107, 84)');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(toggle).toBeEnabled();
      await heading.screenshot({path:path.join(dir,`${width}-${lang}.png`)});
      if(width<1000)await toggle.tap(); else await toggle.press('Enter');
      await expect(toggle).toHaveAttribute('aria-checked','false');
      assert.deepEqual(requests.map(item=>item.type),['subscribe','unsubscribe']);
      assert.equal(requests[1].endpoint,'https://push.fixture.invalid/device');
    });
  }
  await check('existing subscription sync, test notice, failed disable keeps lamp on and retry works',{permission:'granted',stored:true},async ({page,requests,setFail})=>{
    const toggle=page.getByRole('switch',{name:'通知',exact:true});
    await expect(toggle).toHaveAttribute('aria-checked','true');
    await page.getByRole('button',{name:'傳送測試通知'}).tap();
    await expect(page.getByText('已傳送測試通知，請看看是否收到。')).toBeVisible();
    setFail('unsubscribe'); await toggle.tap();
    await expect(page.getByText('無法關閉通知，請稍後再試。')).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-checked','true');
    assert.deepEqual(await page.evaluate(()=>window.pushTrace),[]);
    setFail(null); await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-checked','false');
    await page.reload(); await expect(toggle).toBeEnabled(); await expect(toggle).toHaveAttribute('aria-checked','false');
    assert.deepEqual(requests.map(item=>item.type),['subscribe','test','unsubscribe','unsubscribe']);
  });
  await check('failed subscribe does not light the lamp; retry after a failed config read',{configFailures:1},async ({page,requests,setFail})=>{
    const toggle=page.getByRole('switch',{name:'通知',exact:true});
    await expect(toggle).toBeEnabled(); setFail('subscribe'); await toggle.tap();
    await expect(page.getByText('無法開啟通知，請稍後再試。')).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-checked','false');
    setFail(null); await toggle.tap(); await expect(toggle).toHaveAttribute('aria-checked','true');
    assert.deepEqual(requests.map(item=>item.type),['subscribe','subscribe']);
  });
  await check('iPhone browser shows Home Screen guidance without a fake toggle',{ua:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1'},async ({page,requests})=>{
    const help=page.getByRole('button',{name:'通知',exact:true});
    await help.tap(); await expect(help).toHaveAttribute('aria-expanded','true');
    await expect(page.getByText('iPhone 要先加到主畫面')).toBeVisible();
    await help.tap(); await expect(help).toHaveAttribute('aria-expanded','false'); assert.deepEqual(requests,[]);
  });
  await check('denied permission displays browser guidance', {permission:'denied'}, async ({page,requests})=>{
    await page.getByRole('button',{name:'通知',exact:true}).tap();
    await expect(page.getByText('通知已被封鎖')).toBeVisible(); assert.deepEqual(requests,[]);
  });
  await check('unconfigured push hides toggle but leaves refresh', {enabled:false},async ({page})=>{
    await expect(page.getByRole('button',{name:/Fixture Room 1/})).toBeVisible();
    await expect(page.getByRole('switch')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'重新整理'})).toBeEnabled();
  });
  await check('slow response from previous room cannot overwrite selected messages or members',{delayFirstRoom:true},async ({page,roomStarted,roomSettled,releaseRoom})=>{
    await expect.poll(roomStarted).toBe(true);
    await page.getByRole('button',{name:/Fixture Room 2/}).tap();
    await expect(page.getByText('Message for room 2')).toBeVisible();
    await page.getByRole('button',{name:'群組會員'}).tap();
    await expect(page.getByText('Fixture Member 2')).toBeVisible();
    releaseRoom(); await expect.poll(roomSettled).toBe(true);
    // Allow completed HTTP + React to commit, including on browser engines that schedule separately.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await page.getByText('Message for room 2').isVisible(),true,'Selected room messages disappeared after another room finished');
    assert.equal(await page.getByText('Fixture Member 2').isVisible(),true,'Selected room members were replaced');
    assert.equal(await page.getByText('Message for room 1').count(),0);
  });
  await check('refresh and send both reload the current room',{width:320},async ({page,chatWrites,threadReads})=>{
    await expect.poll(()=>threadReads.at(-1)).toBe(1);
    const count=threadReads.length;
    await page.getByRole('button',{name:'重新整理'}).tap();
    await expect.poll(()=>threadReads.length).toBeGreaterThan(count);
    await page.getByRole('button',{name:/Fixture Room 2/}).tap();
    await expect(page.getByText('Message for room 2')).toBeVisible();
    const input=page.getByRole('textbox');
    await input.fill('Fixture reply');
    await page.getByRole('button',{name:'送出',exact:true}).tap();
    await expect(page.getByText('Fixture reply',{exact:true})).toBeVisible();
    await expect(input).toHaveValue('');
    assert.deepEqual(chatWrites.filter(item=>item.message),[{roomId:2,message:'Fixture reply'}]);
    assert.equal(threadReads.at(-1),2);
  });
  await check('phone conversation header has its own notification switch; state stays in sync with the list header',{width:390,lang:'zh'},async ({page,requests})=>{
    const toggle=page.getByRole('switch',{name:'通知',exact:true});
    await page.getByRole('button',{name:/Fixture Room 2/}).tap();
    await expect(page.getByText('Message for room 2')).toBeVisible();
    // The page heading (with its switch) is collapsed while a conversation is open, so exactly one switch is left: the one in the conversation header.
    await expect(toggle).toHaveCount(1);
    await expect(page.locator('[class*="conversationHeader"]').getByRole('switch',{name:'通知',exact:true})).toBeVisible();
    const box=await toggle.boundingBox();
    assert.ok(box.width>=40&&box.height>=40&&box.x>=0&&box.x+box.width<=390,'switch stays inside the phone screen');
    await expect(toggle).toHaveAttribute('aria-checked','false');
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-checked','true');
    assert.equal(requests[0].type,'subscribe');
    assert.equal(requests.some(item=>item.type==='unsubscribe'),false);
    await expect(page.locator('[class*="feedbackCompact"]')).toHaveCount(0); // nothing floats over the messages once it is on
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.locator('[class*="backButton"]').tap();
    await expect(toggle).toHaveCount(1);
    await expect(toggle).toHaveAttribute('aria-checked','true'); // list header was told about the change
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-checked','false');
    await page.getByRole('button',{name:/Fixture Room 2/}).tap();
    await expect(page.getByText('Message for room 2')).toBeVisible();
    await expect(toggle).toHaveCount(1);
    await expect(toggle).toHaveAttribute('aria-checked','false'); // and the other way around
  });
  await check('desktop keeps a single notification switch after opening a conversation',{width:1280,height:900,lang:'zh'},async ({page})=>{
    await page.getByRole('button',{name:/Fixture Room 2/}).click();
    await expect(page.getByText('Message for room 2')).toBeVisible();
    await expect(page.getByRole('switch',{name:'通知',exact:true})).toHaveCount(1);
  });
} finally { await browser.close(); }
console.log(`${pass} passed, ${fail} failed; screenshots=${dir}`);
process.exitCode=fail?1:0;
