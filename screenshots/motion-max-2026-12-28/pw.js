'use strict';
const fs=require('fs'),path=require('path'),http=require('http');
const pwPath=fs.readdirSync(path.join(process.env.HOME,'.npm/_npx')).map(d=>path.join(process.env.HOME,'.npm/_npx',d,'node_modules/playwright-core')).find(p=>fs.existsSync(p));
const {chromium}=require(pwPath);
const OUT=__dirname, ROOT=path.join(__dirname,'..','..','frontend');
const svc=(n,p,d)=>({slug:'s'+p,kind:'digital',name_ar:n,name_en:n,summary_ar:'خدمة تجريبية لعرض الحركة والتفاعل في الواجهة.',summary_en:'Demo.',price_amount:p,currency:'SAR',vat_included:true,delivery_days:d});
const api={'/api/orbit/config':{store:{modules:{services:true,products:true,subscriptions:true,bookings:true,blog:true},sections:['services','products','subscriptions','booking','how','faq','inquiry'],hero:{},seo:{faq:[]}}},
'/api/orbit/catalog':{items:[svc('موقع ذكي متكامل',1490,7),svc('أتمتة العمليات',2900,14),svc('محرك محتوى ذكي',490,3),{...svc('منتج تجريبي',199,0),kind:'physical',in_stock:true,stock_qty:9,shipping_fee:25}]},
'/api/orbit/plans':{items:[{slug:'p1',name_ar:'باقة النمو',description_ar:'اشتراك تجريبي',features_ar:'تقارير شهرية\nدعم أولوية',price_monthly:99,currency:'SAR',vat_included:true}]},
'/api/orbit/booking-services':{items:[{slug:'b1',name_ar:'استشارة تجريبية',description_ar:'جلسة تعريفية',duration_min:30,cancel_free_hours:24,price_amount:0}]},
'/api/saas/plans-public':{items:[{slug:'basic',name_ar:'الأساسية (تجريبي)',description_ar:'ابدأ نشاطك',price_monthly:0,modules:{services:true,orders:true}},{slug:'pro',name_ar:'الاحترافية (تجريبي)',description_ar:'كل الوحدات',price_monthly:249,modules:{services:true,bookings:true,blog:true,subscriptions:true}}]}};
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const server=http.createServer((req,res)=>{const u=req.url.split('?')[0];
 if(api[u]){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify(api[u]));}
 if(u.startsWith('/api/')||u==='/t/e'){res.writeHead(200,{'content-type':'application/json'});return res.end('{"items":[]}');}
 let f=u.startsWith('/orbit-assets/')?path.join(ROOT,u.slice(14)):path.join(ROOT,'index.html');
 if(!fs.existsSync(f)||fs.statSync(f).isDirectory())f=path.join(ROOT,'index.html');
 res.writeHead(200,{'content-type':mime[path.extname(f)]||'text/plain'});res.end(fs.readFileSync(f));});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let PORT;
async function route(page){await page.route('**/*',async r=>{const u=new URL(r.request().url());
 if(u.hostname!=='127.0.0.1')return r.abort();
 try{const resp=await fetch(`http://127.0.0.1:${PORT}`+u.pathname+u.search);
  r.fulfill({status:resp.status,contentType:resp.headers.get('content-type')||'text/plain',body:Buffer.from(await resp.arrayBuffer())});}catch(e){r.abort();}});}
(async()=>{
 await new Promise(r=>server.listen(0,r));PORT=server.address().port;
 const browser=await chromium.launch({executablePath:'/opt/hatch/bin/hatch-chromium-sandbox',args:['--no-sandbox']});
 const ctx=await browser.newContext({viewport:{width:1440,height:900},recordVideo:{dir:path.join(OUT,'video'),size:{width:1100,height:688}}});
 const page=await ctx.newPage();const errs=[];
 page.on('pageerror',e=>errs.push(e.message));
 await route(page);
 await page.goto(`http://127.0.0.1:${PORT}/`);await sleep(3400);
 console.log('state',await page.evaluate(()=>{const h=document.querySelector('.hero');const r=h&&h.getBoundingClientRect();
  return JSON.stringify({hero:!!h,rect:r&&[r.top,r.height],opacity:h&&getComputedStyle(h).opacity,transform:h&&h.style.transform,
  h1op:getComputedStyle(document.querySelector('h1')).opacity,word:document.querySelector('.m-word')?.style.transform,
  scene:!!document.querySelector('.m-scene'),kinetic:!!document.querySelector('.m-kinetic'),cursor:!!document.querySelector('.m-cursor'),
  words:document.querySelectorAll('.m-word').length,overflow:document.documentElement.scrollWidth-innerWidth,
  h:document.documentElement.scrollHeight,scrollY,cls:h.className,inlineOp:h.style.opacity,st:window.ScrollTrigger?ScrollTrigger.getAll().map(t=>[t.progress,t.start,t.end]):[]});}));
 await page.screenshot({path:path.join(OUT,'landing-hero-desktop.png')});
 await page.mouse.move(720,450);
 const H=await page.evaluate(()=>document.documentElement.scrollHeight-innerHeight);
 for(let i=0;i<=110;i++){await page.evaluate(y=>window.scrollTo(0,y),Math.round(H*i/110));await page.mouse.move(720+Math.sin(i/6)*260,450+Math.cos(i/8)*130);await sleep(80);}
 await sleep(600);
 await page.evaluate(()=>window.scrollTo(0,0));await sleep(1300);
 const sceneY=await page.evaluate(()=>{const s=document.querySelector('.m-scene');return s?Math.round(s.getBoundingClientRect().top+scrollY):0;});
 await page.evaluate(y=>window.scrollTo(0,y),sceneY+800);await sleep(1200);
 await page.screenshot({path:path.join(OUT,'landing-scene-desktop.png')});
 await page.evaluate(y=>window.scrollTo(0,y),sceneY+2100);await sleep(1200);
 await page.screenshot({path:path.join(OUT,'landing-scene2-desktop.png')});
 const kinY=await page.evaluate(()=>{const s=document.querySelector('.m-kinetic');return s?Math.round(s.getBoundingClientRect().top+scrollY-300):0;});
 await page.evaluate(y=>window.scrollTo(0,y),kinY);await sleep(1000);
 await page.screenshot({path:path.join(OUT,'landing-kinetic-desktop.png')});
 console.log('errors',errs.slice(0,5));
 await ctx.close();
 const mctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,recordVideo:{dir:path.join(OUT,'video-mobile'),size:{width:390,height:844}}});
 const mp=await mctx.newPage();await route(mp);
 await mp.goto(`http://127.0.0.1:${PORT}/`);await sleep(3200);
 console.log('mobile',await mp.evaluate(()=>JSON.stringify({overflow:document.documentElement.scrollWidth-innerWidth,scene:!!document.querySelector('.m-scene'),cursor:!!document.querySelector('.m-cursor'),heroOp:getComputedStyle(document.querySelector('.hero')).opacity})));
 await mp.screenshot({path:path.join(OUT,'landing-hero-mobile.png')});
 const mH=await mp.evaluate(()=>document.documentElement.scrollHeight-innerHeight);
 for(let i=0;i<=70;i++){await mp.evaluate(y=>window.scrollTo(0,y),Math.round(mH*i/70));await sleep(75);}
 await mp.evaluate(()=>window.scrollTo(0,0));await sleep(1100);
 const msY=await mp.evaluate(()=>{const s=document.querySelector('.m-scene');return s?Math.round(s.getBoundingClientRect().top+scrollY):0;});
 await mp.evaluate(y=>window.scrollTo(0,y),msY+700);await sleep(1100);
 await mp.screenshot({path:path.join(OUT,'landing-scene-mobile.png')});
 await mctx.close();
 const rctx=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 const rp=await rctx.newPage();await route(rp);
 await rp.goto(`http://127.0.0.1:${PORT}/`);await sleep(2400);
 console.log('reduced',await rp.evaluate(()=>JSON.stringify({scene:!!document.querySelector('.m-scene'),h1:document.querySelector('h1')?.textContent.trim().slice(0,50),overflow:document.documentElement.scrollWidth-innerWidth})));
 await rp.screenshot({path:path.join(OUT,'landing-reduced-mobile.png')});
 await rctx.close();await browser.close();server.close();
})().catch(e=>{console.error(e);process.exit(1);});
