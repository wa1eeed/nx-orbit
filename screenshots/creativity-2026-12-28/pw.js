'use strict';
const fs=require('fs'),path=require('path'),http=require('http');
const pwPath=fs.readdirSync(path.join(process.env.HOME,'.npm/_npx')).map(d=>path.join(process.env.HOME,'.npm/_npx',d,'node_modules/playwright-core')).find(p=>fs.existsSync(p));
const {chromium}=require(pwPath);
const OUT=__dirname, ROOT=path.join(__dirname,'..','..','frontend'), ADMIN=path.join(__dirname,'..','..','backend','src','admin','public');
const svc=(n,p,d)=>({slug:'s'+p,kind:'digital',name_ar:n,name_en:n,summary_ar:'خدمة تجريبية لعرض التصميم.',summary_en:'Demo service.',price_amount:p,currency:'SAR',vat_included:true,delivery_days:d,featured:true});
let session={ok:true,subscriber:false,admin:false,client:false};
const api={'/api/orbit/config':{store:{modules:{services:true,products:true,subscriptions:true,bookings:true,blog:true},sections:['services','products','subscriptions','booking','how','faq','inquiry'],hero:{},seo:{faq:[]}},blog_url:'/ar/blog/',site_name:'NX Orbit',contact_email:'hello@nx.sa'},
'/api/orbit/catalog':{items:[svc('موقع ذكي متكامل',1490,7),svc('أتمتة العمليات',2900,14),svc('محرك محتوى ذكي',490,3)]},
'/api/orbit/plans':{items:[{slug:'p1',name_ar:'باقة النمو (تجريبي)',name_en:'Growth (demo)',description_ar:'اشتراك تجريبي',features_ar:'تقارير شهرية\nدعم أولوية',price_monthly:99,currency:'SAR',vat_included:true}]},
'/api/orbit/booking-services':{items:[{slug:'b1',name_ar:'استشارة تجريبية',description_ar:'جلسة تعريفية',duration_min:30,cancel_free_hours:24,price_amount:0}]},
'/api/saas/plans-public':{items:[{slug:'basic',name_ar:'الأساسية (تجريبي)',description_ar:'ابدأ نشاطك',price_monthly:0,modules:{services:true,orders:true}},{slug:'pro',name_ar:'الاحترافية (تجريبي)',description_ar:'كل الوحدات',price_monthly:249,modules:{services:true,bookings:true,blog:true,subscriptions:true}}]}};
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{const u=req.url.split('?')[0];
 if(u==='/api/session-status'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify(session));}
 if(u==='/api/orbit/auth/me'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({ok:true,client:session.client?{name:'عميل تجريبي',email:'demo@example.com'}:null}));}
 if(api[u]){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify(api[u]));}
 if(u.startsWith('/api/')||u==='/t/e'){res.writeHead(200,{'content-type':'application/json'});return res.end('{"items":[]}');}
 let f;
 if(u.startsWith('/orbit-assets/'))f=path.join(ROOT,u.slice(14));
 else if(u.startsWith('/admin/_a/'))f=path.join(ADMIN,u.slice(10));
 else if(u.startsWith('/app'))f=path.join(ROOT,'subscriber.html');
 else if(u.startsWith('/admin'))f=path.join(ADMIN,'index.html');
 else f=path.join(ROOT,'index.html');
 if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);return res.end('nf');}
 res.writeHead(200,{'content-type':mime[path.extname(f)]||'text/plain'});res.end(fs.readFileSync(f));});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 await new Promise(r=>server.listen(0,r));const PORT=server.address().port;
 const browser=await chromium.launch({executablePath:'/opt/hatch/bin/hatch-chromium-sandbox',args:['--no-sandbox']});
 const errs=[];
 async function shot(name,url,w,h,opts={}){
  session=opts.session||{ok:true,subscriber:false,admin:false,client:false};
  const ctx=await browser.newContext({viewport:{width:w,height:h},recordVideo:opts.video?{dir:OUT,size:{width:w,height:h}}:undefined});
  const page=await ctx.newPage();page.on('pageerror',e=>errs.push(name+': '+e.message));
  await page.route('**/*',async r=>{const u=new URL(r.request().url());
   if(u.hostname!=='127.0.0.1')return r.abort();
   try{const resp=await fetch(`http://127.0.0.1:${PORT}`+u.pathname+u.search);
    r.fulfill({status:resp.status,contentType:resp.headers.get('content-type')||'text/plain',body:Buffer.from(await resp.arrayBuffer())});}catch(e){r.abort();}});
  if(opts.dark)await page.addInitScript(()=>{try{localStorage.setItem('orbit_theme','teal');localStorage.setItem('orbit_app_theme','dark');}catch(e){}});
  await page.goto(`http://127.0.0.1:${PORT}${url}`);await sleep(1700);
  const navCheck=await page.evaluate(()=>{const a=[...document.querySelectorAll('.primary-nav a')].map(x=>x.textContent.trim());
    const auth=[...document.querySelectorAll('[data-auth-actions] a')].map(x=>x.textContent.trim());
    return {nav:a,auth};});
  if(opts.scrollTo)await page.evaluate(sel=>{const el=document.querySelector(sel);if(el)window.scrollTo(0,el.getBoundingClientRect().top+scrollY-80);},opts.scrollTo);
  if(opts.scrollTo&&opts.scrollTo.includes('footer')){await sleep(900);await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));}
  if(opts.video){for(let y=0;y<5;y++){await page.mouse.wheel(0,650);await sleep(750);}await page.mouse.move(w*0.7,h*0.35);await sleep(600);}
  await sleep(1400);
  const ov=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  await page.screenshot({path:path.join(OUT,name+'.png')});
  console.log(name,'overflow',ov,'auth',JSON.stringify(navCheck.auth),'navHasLogin',navCheck.nav.some(x=>x.includes('تسجيل الدخول')));
  if(opts.video){const v=page.video();await ctx.close();if(v){const p=await v.path();fs.renameSync(p,path.join(OUT,'landing-motion.webm'));}}
  else await ctx.close();
 }
 await shot('landing-hero-desktop','/',1440,900);
 await shot('landing-motion-clip','/',1440,900,{video:true});
 await shot('navbar-loggedin-desktop','/',1440,900,{session:{ok:true,subscriber:true,admin:false,client:false}});
 await shot('landing-benefits-desktop','/',1440,900,{scrollTo:'.z-benefits'});
 await shot('landing-features-desktop','/',1440,900,{scrollTo:'.z-features'});
 await shot('landing-audience-desktop','/',1440,900,{scrollTo:'.z-audience'});
 await shot('landing-footer-desktop','/',1440,900,{scrollTo:'.footer-inner'});
 await shot('landing-hero-mobile','/',390,780);
 await shot('navbar-loggedin-mobile','/',390,780,{session:{ok:true,subscriber:true,admin:false,client:false}});
 await shot('landing-footer-mobile','/',390,780,{scrollTo:'.footer-inner'});
 await shot('landing-dark-desktop','/',1440,900,{dark:true});
 await shot('sector-clinics-desktop','/solutions/clinics',1440,900);
 await shot('app-login-desktop','/app#/login',1440,900);
 console.log('errors',errs);
 await browser.close();server.close();
})();
