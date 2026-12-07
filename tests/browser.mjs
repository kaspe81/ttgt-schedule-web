import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
const port=8321,url='http://127.0.0.1:'+port+'/';
const base=JSON.parse(await readFile('dist/data/base.json','utf8'));
const server=spawn('python3',['-m','http.server',String(port),'--bind','127.0.0.1','--directory','dist'],{stdio:'ignore'});
const term=base.semesters.find(t=>t.from<='2026-12-08'&&t.through>='2026-12-08');
const groups=base.groups.map(g=>({g,slots:base.baseSlots.filter(s=>s.groupId===g.id&&s.semesterId===term.id&&s.week===1&&s.weekday===2&&s.lessons.length)}));
const candidate=groups.sort((a,b)=>b.slots.length-a.slots.length)[0];
assert.ok(candidate.slots.some(s=>s.slot==='pair:5'),'Expected a five-pair Tuesday in actual base');
const prefs={mode:'group',selected:candidate.g.id,appearance:'dark',theme:'aurora',favorites:[],gestures:true,animations:false};
const cases=[[320,568],[375,667],[390,844],[430,932],[412,720],[844,390]];
try{
 for(let i=0;i<50;i++){try{if((await fetch(url)).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 for(const [browserType,label] of [[chromium,'Chromium'],[webkit,'WebKit']]){
  const browser=await browserType.launch({headless:true});
  try{
   for(const [width,height] of cases){
    const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});
    try{
     await context.addInitScript(p=>localStorage.setItem('ttgt:web:preferences:v1',JSON.stringify(p)),prefs);
     await context.route('https://kaspe81.github.io/**',route=>route.abort());
     const page=await context.newPage();
     await page.clock.install({time:new Date('2026-12-08T09:00:00+03:00')});
     await page.goto(url);await page.locator('#schedule .slot-summary').first().waitFor();
     await page.waitForFunction(()=>document.querySelector('#app')?.getAttribute('aria-busy')==='false');
     const dimensions=await page.evaluate(()=>{
      const view={w:innerWidth,h:innerHeight},root=document.documentElement;
      const area=document.querySelector('#schedule').getBoundingClientRect();
      const slots=[...document.querySelectorAll('#schedule .slot-summary')].map(e=>{
       const r=e.getBoundingClientRect();return {w:r.width,h:r.height,top:r.top,bottom:r.bottom,left:r.left,right:r.right};
      });
      return {view,root:{scroll:root.scrollHeight,height:root.clientHeight,width:root.scrollWidth},area:{top:area.top,bottom:area.bottom},slots};
     });
     assert.ok(dimensions.slots.length>=5,label+' expected five slots');
     assert.ok(dimensions.root.scroll<=dimensions.view.h+1,JSON.stringify(dimensions));
     assert.ok(dimensions.root.width<=dimensions.view.w+1,JSON.stringify(dimensions));
     for(const r of dimensions.slots){assert.ok(r.h>=18&&r.w>0&&r.top>=0&&r.bottom<=dimensions.view.h+1&&r.left>=0&&r.right<=dimensions.view.w+1,JSON.stringify(dimensions))}
     await page.locator('.slot-summary').first().click();assert.ok(await page.locator('#lesson-dialog').evaluate(e=>e.open));
     await page.locator('#lesson-dialog .close').click();
     await page.locator('#install').click();assert.ok(await page.locator('#install-dialog').evaluate(e=>e.open));
     await page.locator('#install-dialog .close').click();
     console.log(label,width+'x'+height,dimensions.slots.length+' slots', 'minimum row '+Math.round(Math.min(...dimensions.slots.map(r=>r.h)))+'px', 'no document scroll; details open');
     if(width===390){
      await page.evaluate(async()=>{await navigator.serviceWorker.ready});
      await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
      await context.setOffline(true);await page.reload();
      await page.locator('#schedule .slot-summary').first().waitFor();
      console.log(label,'offline reload passed');
     }
    }finally{await context.close()}
   }
  }finally{await browser.close()}
 }
}finally{server.kill()}
