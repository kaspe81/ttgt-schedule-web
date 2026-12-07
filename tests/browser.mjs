import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,mkdtemp,cp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {canonical,sha} from '../dist/model.js';
const port=8321,url='http://127.0.0.1:'+port+'/';
const base=JSON.parse(await readFile('dist/data/base.json','utf8'));

const term=base.semesters.find(t=>t.from<='2026-12-08'&&t.through>='2026-12-08');
const groups=base.groups.map(g=>({g,slots:base.baseSlots.filter(s=>s.groupId===g.id&&s.semesterId===term.id&&s.week===1&&s.weekday===2&&s.lessons.length)}));
const candidate=groups.sort((a,b)=>b.slots.length-a.slots.length)[0];
assert.ok(candidate.slots.length>0);
const work=await mkdtemp(join(tmpdir(),'ttgt-web-browser-'));
await cp('dist',work,{recursive:true});
const fixture=structuredClone(base);
const bell=fixture.bellProfiles.find(b=>b.id===term.bellProfileId);
const times=bell.byWeekday['2']??{...bell.usual};
bell.byWeekday['2']=times;
const expected=['pair:1','pair:2','pair:3','classHour','pair:4','pair:5'];
const defaultTimes={'pair:1':[480,570],'pair:2':[580,670],'pair:3':[710,800],classHour:[810,855],'pair:4':[865,955],'pair:5':[965,1055]};
for(const slot of expected){
 times[slot]??=defaultTimes[slot];
 let cell=fixture.baseSlots.find(s=>s.groupId===candidate.g.id&&s.semesterId===term.id&&s.week===1&&s.weekday===2&&s.slot===slot);
 if(!cell){cell={id:'browser-fixture:'+slot,groupId:candidate.g.id,semesterId:term.id,week:1,weekday:2,slot,lessons:[]};fixture.baseSlots.push(cell)}
 if(!cell.lessons.length){
  const source=candidate.slots.find(s=>s.lessons.length).lessons[0];
  cell.lessons=[{...source,id:'browser-fixture:lesson:'+slot,...(slot==='classHour'?{subjectId:null,teacherIds:[],roomIds:[],subgroup:null}:{})}];
 }
}
const {formatVersion,baseVersion,...fields}=fixture;
fixture.baseVersion='sha256:'+await sha(new TextEncoder().encode(canonical(fields)+'\n'));
await writeFile(join(work,'data/base.json'),canonical(fixture)+'\n');
const launchServer=()=>spawn('python3',['-m','http.server',String(port),'--bind','127.0.0.1','--directory',work],{stdio:'ignore'});
let server=launchServer();
async function waitServer(){for(let i=0;i<50;i++){try{if((await fetch(url)).ok)return}catch{}await new Promise(r=>setTimeout(r,100))}throw Error('Local test server not ready')}
async function stopServer(){if(server.exitCode!==null)return;const done=new Promise(resolve=>server.once('exit',resolve));server.kill();await done}
const prefs={mode:'group',selected:candidate.g.id,appearance:'dark',theme:'aurora',favorites:[],gestures:true,animations:false};
const cases=[[320,568],[375,667],[390,844],[430,932],[412,720],[844,390]];
try{
 await waitServer();
 for(const [browserType,label] of [[chromium,'Chromium'],[webkit,'WebKit']]){
  const browser=await browserType.launch({headless:true});
  try{
   for(const [width,height] of cases){
    const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});
    try{
     await context.addInitScript(p=>{localStorage.setItem('ttgt:web:preferences:v1',JSON.stringify(p));window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();e.stopImmediatePropagation()})},prefs);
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
     assert.equal(dimensions.slots.length,6,label+' expected five pairs and class hour');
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
      if(label==='Chromium'){
       await context.setOffline(true);await page.reload();
       await page.locator('#schedule .slot-summary').first().waitFor();
       console.log(label,'offline reload passed');
      }else{
       // WebKit's Playwright offline emulation fails navigation with an
       // internal error; test an actual unavailable origin instead.
       await stopServer();
       try{
        await assert.rejects(fetch(url));
        const reopened=await context.newPage();
        await reopened.clock.install({time:new Date('2026-12-08T09:00:00+03:00')});
        await reopened.goto(url,{waitUntil:'domcontentloaded'});
        await reopened.locator('#schedule .slot-summary').first().waitFor();
        assert.equal(await reopened.locator('#schedule .slot-summary').count(),6);
        console.log(label,'cached launch with origin offline passed');
       }finally{server=launchServer();await waitServer()}
      }
     }
    }finally{await context.close()}
   }
  }finally{await browser.close()}
 }
}finally{await stopServer();await rm(work,{recursive:true,force:true})}
