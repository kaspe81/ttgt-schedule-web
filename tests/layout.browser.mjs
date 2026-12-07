import {chromium,webkit} from 'playwright';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const base=JSON.parse(await readFile(new URL('../dist/data/base.json',import.meta.url),'utf8'));
const term=base.semesters.find(t=>t.from<='2026-12-08'&&t.through>='2026-12-08');
const slots=base.baseSlots.filter(s=>s.semesterId===term.id&&s.week===1&&s.weekday===2);
const groups=base.groups.map(g=>({id:g.id,name:g.name,cells:slots.filter(s=>s.groupId===g.id)}));
const group=groups.find(g=>g.cells.some(c=>c.slot==='pair:5'&&c.lessons.length)&&g.cells.some(c=>c.slot==='classHour'&&c.lessons.length))??groups.find(g=>g.cells.some(c=>c.slot==='pair:5'&&c.lessons.length));
assert.ok(group,'test needs a five-pair day');
const expected=new Set(['pair:1','pair:2','pair:3','pair:4','pair:5']);
if(group.cells.some(c=>c.slot==='classHour'&&c.lessons.length))expected.add('classHour');
const server=spawn('python3',['-m','http.server','8765','--bind','127.0.0.1','--directory','dist'],{stdio:'ignore'});
const url='http://127.0.0.1:8765/';
try{
 for(let i=0;i<60;i++){try{if((await fetch(url)).ok)break}catch{}await new Promise(r=>setTimeout(r,200))}
 for(const [browserType,kind] of [[chromium,'Chromium'],[webkit,'WebKit']]){
  const browser=await browserType.launch({headless:true});
  try{
   for(const [width,height] of [[320,568],[360,640],[390,664],[430,820],[844,390]]){
    const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:2,serviceWorkers:'block'});
    try{
     await context.addInitScript(({id})=>{localStorage.setItem('ttgt:web:preferences:v1',JSON.stringify({mode:'group',selected:id,appearance:'dark',theme:'aurora'}))},{id:group.id});
     await context.route('https://kaspe81.github.io/ttgt-schedule-data/**',r=>r.abort());
     const page=await context.newPage();
     const errors=[];page.on('pageerror',e=>errors.push(String(e)));
     await page.clock.setFixedTime(new Date('2026-12-08T07:00:00Z'));
     await page.goto(url);
     await page.locator('.slot-preview').first().waitFor({state:'visible',timeout:15000});
     const geometry=await page.evaluate(()=>{
      const view=innerHeight,root=document.documentElement;
      return {view,scrollHeight:root.scrollHeight,scrollWidth:root.scrollWidth,width:innerWidth,bodyScroll:document.body.scrollHeight,
       slots:[...document.querySelectorAll('.slot-preview')].map(e=>{const b=e.getBoundingClientRect();return {top:b.top,bottom:b.bottom,height:b.height,text:e.textContent}}),
       count:document.querySelectorAll('.slot-preview').length};
     });
     assert.equal(geometry.count,expected.size,kind+' all slots');
     assert.ok(geometry.scrollHeight<=geometry.view+1&&geometry.bodyScroll<=geometry.view+1,JSON.stringify(geometry));
     assert.ok(geometry.scrollWidth<=geometry.width+1,JSON.stringify(geometry));
     for(const r of geometry.slots)assert.ok(r.height>=22&&r.top>=0&&r.bottom<=geometry.view+1,JSON.stringify(geometry));
     await page.locator('.slot-preview:not(.empty)').first().click();
     await page.locator('#lesson-details[open] .detail-content .lesson').first().waitFor();
     assert.ok(await page.locator('#lesson-details .subject').first().textContent());
     await page.locator('#lesson-details .close').click();
     await page.locator('#install').click();
     await page.locator('#install-dialog[open]').waitFor();
     await page.locator('#install-dialog .close').click();
     assert.deepEqual(errors,[]);
     console.log(kind,width+'x'+height,geometry.count+' visible slots, no page scrolling, details and installation dialog OK');
    }finally{await context.close()}
   }
  }finally{await browser.close()}
 }
}finally{server.kill()}
