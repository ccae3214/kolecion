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
    const errors = []; const requests = []; const chatWrites = []; const assistantCalls = []; const threadReads = []; let fail;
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
      if(url.pathname==='/api/hr/assistant'){assistantCalls.push(req.postDataJSON());return route.fulfill({json:{reply:'Your case reply'}});}
      return route.fulfill({status:404,body:''});
    });
    await page.goto(base);
    try { await run({page,requests,assistantCalls,chatWrites,threadReads,setFail:value=>{fail=value;},releaseRoom,roomStarted:()=>seenSlowRoom,roomSettled:()=>slowRoomSettled}); }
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
  for(const [width,height,lang,label,chip] of [[320,740,'en','Kolecion assistant','Case progress'],[375,812,'zh','Kolecion 小幫手','案件進度'],[390,844,'tl','Kolecion assistant','Progreso ng kaso'],[844,390,'en','Kolecion assistant','Case progress'],[1280,900,'zh','Kolecion 小幫手','案件進度']]){
    await check(`${width}x${height} ${lang}: assistant is a chat in the room list, no notification switch, answers like a person`,{width,height,lang},async ({page,requests,assistantCalls})=>{
      await expect(page.getByRole('switch')).toHaveCount(0);
      const entry=page.getByRole('button',{name:new RegExp(label)}).first();
      await expect(entry).toBeVisible();
      const tapOrClick=locator=>width<1000?locator.tap():locator.click();
      await tapOrClick(entry);
      await expect(page.locator('[class*="conversationHeader"]').getByText(label,{exact:true})).toBeVisible();
      const chipButton=page.getByRole('button',{name:chip,exact:true});
      await tapOrClick(chipButton);
      await expect(page.locator('[class*="messageList"]').getByText('Your case reply').first()).toBeVisible();
      assert.deepEqual(assistantCalls.map(item=>item.command),['cases']);
      assert.equal(assistantCalls[0].lang,lang);
      // typing works too (Enter sends)
      const input=page.getByRole('textbox');
      await input.fill('documents'); await input.press('Enter');
      await expect.poll(()=>assistantCalls.length).toBe(2);
      assert.equal(assistantCalls[1].text,'documents');
      await expect(input).toHaveValue('');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.deepEqual(requests,[],'assistant never touches the push API');
      // switching to a normal room and back keeps the conversation
      if(width<=700)await page.locator('[class*="backButton"]').tap();
      await tapOrClick(page.getByRole('button',{name:/Fixture Room 2/}));
      await expect(page.getByText('Message for room 2')).toBeVisible();
      if(width<=700)await page.locator('[class*="backButton"]').tap();
      await tapOrClick(entry);
      await expect(page.locator('[class*="messageList"]').getByText('Your case reply').first()).toBeVisible();
    });
  }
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
    const sent=chatWrites.filter(item=>item.message);
    assert.deepEqual(sent.map(({roomId,message})=>({roomId,message})),[{roomId:2,message:'Fixture reply'}]);
    assert.match(sent[0].clientMsgId,/^[A-Za-z0-9_-]{8,64}$/,'send carries a clientMsgId for idempotent retry');
    assert.equal(threadReads.at(-1),2);
  });
} finally { await browser.close(); }
console.log(`${pass} passed, ${fail} failed; screenshots=${dir}`);
process.exitCode=fail?1:0;
