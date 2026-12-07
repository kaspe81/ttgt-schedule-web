import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const base=JSON.parse(readFileSync('dist/data/base.json','utf8'));
const group=base.groups.find((x:{name:string})=>x.name==='А-4-1');
const dates=['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11'];
const viewports=[{width:320,height:568},{width:360,height:640},{width:390,height:700},{width:393,height:852},{width:430,height:932},{width:844,height:390}];
for(const viewport of viewports)test('one screen '+viewport.width+'×'+viewport.height,async({page})=>{
 await page.setViewportSize(viewport);
 await page.clock.install({time:new Date('2026-12-08T07:00:00Z')});
 await page.addInitScript(id=>localStorage.setItem('ttgt:web:preferences:v1',JSON.stringify({mode:'group',selected:id,appearance:'dark',theme:'aurora'})),group.id);
 await page.route('https://kaspe81.github.io/ttgt-schedule-data/**',route=>route.abort());
 await page.goto('http://127.0.0.1:8080/');
 await expect(page.locator('#app')).toHaveAttribute('aria-busy','false');
 await expect(page.locator('#choose')).toContainText('А-4-1');
 for(const [i,date] of dates.entries()){
  await page.locator('#days .day').nth(i).click();
  await expect(page.locator('#date-label')).toContainText(String(Number(date.slice(-2))));
  await expect(page.locator('#schedule .slot')).not.toHaveCount(0);
  const layout=await page.evaluate(()=>{
   const root=document.documentElement,schedule=document.getElementById('schedule')!;
   const cards=[...schedule.querySelectorAll<HTMLElement>('.slot-card')];
   return {pageHeight:root.scrollHeight,viewport:innerHeight,width:root.scrollWidth,innerWidth,
    minTop:Math.min(...cards.map(c=>c.getBoundingClientRect().top)),
    maxBottom:Math.max(...cards.map(c=>c.getBoundingClientRect().bottom)),
    minHeight:Math.min(...cards.map(c=>c.getBoundingClientRect().height)),
    scheduleHeight:schedule.clientHeight,scheduleScroll:schedule.scrollHeight};
  });
  expect(layout.pageHeight).toBeLessThanOrEqual(layout.viewport+1);
  expect(layout.width).toBeLessThanOrEqual(layout.innerWidth+1);
  expect(layout.minTop).toBeGreaterThanOrEqual(0);
  expect(layout.maxBottom).toBeLessThanOrEqual(layout.viewport+1);
  expect(layout.scheduleScroll).toBeLessThanOrEqual(layout.scheduleHeight+1);
  expect(layout.minHeight).toBeGreaterThan(24);
 }
 await page.locator('#schedule .slot-card').first().click();
 await expect(page.locator('#lesson-details')).toBeVisible();
 await expect(page.locator('#lesson-detail-content')).not.toBeEmpty();
 await page.locator('#lesson-details .close').click();
 await page.locator('#install').click();
 await expect(page.locator('#install-dialog')).toContainText('адресную строку');
 await page.locator('#install-dialog .close').click();
});
test('dense teacher schedules fit and open full details',async({page})=>{
 await page.setViewportSize({width:360,height:640});
 await page.clock.install({time:new Date('2026-12-08T07:00:00Z')});
 const teacher=base.teachers.find((x:{name:string})=>x.name==='Акиева Н.В.');
 await page.addInitScript(id=>localStorage.setItem('ttgt:web:preferences:v1',JSON.stringify({mode:'teacher',selected:id,appearance:'dark'})),teacher.id);
 await page.route('https://kaspe81.github.io/ttgt-schedule-data/**',route=>route.abort());
 await page.goto('http://127.0.0.1:8080/');
 await expect(page.locator('#choose')).toContainText('Акиева');
 await expect(page.locator('#schedule .slot-card')).not.toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1)).toBe(true);
 await page.locator('#schedule .slot-card').first().click();
 await expect(page.locator('#lesson-details')).toBeVisible();
});
