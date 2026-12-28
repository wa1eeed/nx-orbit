'use strict';
const fs=require('fs'),path=require('path'),http=require('http');
const pwPath=fs.readdirSync(path.join(process.env.HOME,'.npm/_npx')).map(d=>path.join(process.env.HOME,'.npm/_npx',d,'node_modules/playwright-core')).find(p=>fs.existsSync(p));
const {chromium}=require(pwPath);
const OUT=__dirname,ROOT=path.join(__dirname,'..','..','frontend'),ADMIN=path.join(__dirname,'..','..','backend','src','admin','public');
const api={'/api/orbit/config':{store:{modules:{services:true,products:true,subscriptions:true,bookings:true,blog:true},sections:['services','products','subscriptions','booking','how','faq','inquiry'],hero:{},seo:{faq:[]}},blog_url:'/ar/blog/',site_name:'NX Orbit',contact_email:'hello@nx.sa'},'/api/orbit/catalog':{items:[]},'/api/orbit/plans':{items:[]},'/api/orbit/booking-services':{items:[]},'/api/saas/plans-public':{items:[]}};
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{const u=req.url.split('?')[0];
 if(u==='/api/session-status'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({ok:true,subscriber:false,admin:false,client:false}));}
 if(api[u]){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify(api[u]));}
 if(u.startsWith('/api/')||u==='/t/e'){res.writeHead(200,{'content-type':'application/json'});return res.end('{"items":[]}');}
 let f; if(u.startsWith('/orbit-assets/'))f=path.join(ROOT,u.slice(14)); else if(u.startsWith('/admin/_a/'))f=path.join(ADMIN,u.slice(10)); else f=path.join(ROOT,'index.html');
 if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);return res.end('nf');}
 res.writeHead(200,{'content-type':mime[path.extname(f)]||'text/plain'});res.end(fs.readFileSync(f));});
(async()=>{await new Promise(r=>server.listen(0,r));const PORT=server.address().port;
 const browser=await chromium.launch({executablePath:'/opt/hatch/bin/hatch-chromium-sandbox',args:['--no-sandbox']});
 for(const [name,w,h] of [['desktop',1440,900],['mobile',390,844]]){
  const ctx=await browser.newContext({viewport:{width:w,height:h}});const page=await ctx.newPage();
  const errs=[];page.on('pageerror',e=>errs.push(e.message));
  await page.route('**/*',async r=>{const u=new URL(r.request().url());if(u.hostname!=='127.0.0.1')return r.abort();try{const resp=await fetch(`http://127.0.0.1:${PORT}`+u.pathname+u.search);r.fulfill({status:resp.status,contentType:resp.headers.get('content-type')||'text/plain',body:Buffer.from(await resp.arrayBuffer())});}catch(e){r.abort();}});
  await page.goto(`http://127.0.0.1:${PORT}/`,{waitUntil:'load'}).catch(e=>errs.push('goto '+e.message));
  await page.waitForTimeout(1200);
  const info=await page.evaluate(async()=>{await document.fonts.ready;const h=document.querySelector('.hero h1')||document.querySelector('h1');const cs=h?getComputedStyle(h):null;
   return {check900:document.fonts.check('900 64px Tajawal'),check800:document.fonts.check('800 32px Tajawal'),check400:document.fonts.check('400 16px Tajawal'),h1Family:cs&&cs.fontFamily,h1Weight:cs&&cs.fontWeight,h1Size:cs&&cs.fontSize,bodyFamily:getComputedStyle(document.body).fontFamily,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth};});
  console.log(name,JSON.stringify(info),'errors',errs.length);
  await page.screenshot({path:path.join(OUT,`hero-${name}.png`)});
  const h1=await page.$('.hero h1'); if(h1)await h1.screenshot({path:path.join(OUT,`headline-${name}.png`)});
  await ctx.close();}
 await browser.close();server.close();})();
