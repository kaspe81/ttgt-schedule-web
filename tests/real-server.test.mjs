import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validateBase,validateDay,validateManifest,sha,teacherDirectory,cellsFor} from '../dist/model.js';
const root='https://kaspe81.github.io/ttgt-schedule-data/';
const base=await validateBase(JSON.parse(await readFile(new URL('../dist/data/base.json',import.meta.url),'utf8')));
async function get(path,hash){
 const r=await fetch(root+path,{signal:AbortSignal.timeout(20000),cache:'no-store'});assert.equal(r.ok,true,path+' HTTP '+r.status);
 const bytes=await r.arrayBuffer();if(hash)assert.equal(await sha(bytes),hash);return JSON.parse(new TextDecoder().decode(bytes));
}
test('real server manifest, directory and compatible published days',async()=>{
 const manifest=validateManifest(await get('manifest.json'),base);
 const dir=manifest.teacherDirectory?await get(manifest.teacherDirectory.path,manifest.teacherDirectory.sha256):{teachers:[]};
 teacherDirectory(base,dir.teachers);const compatible=manifest.dates.filter(x=>x.baseVersion===base.baseVersion);assert.ok(compatible.length>0);
 for(const entry of compatible.slice(-14)){
  const day=validateDay(await get(entry.path,entry.sha256),base,entry,dir.teachers);console.log(entry.date,day.overrides.length+' verified positions');
  if(entry.date==='2026-12-08'){
   const group=base.groups.find(g=>g.name==='В-2-1');assert.ok(group);
   const slot=cellsFor(base,entry.date,day,'group',group.id,dir.teachers).find(c=>c.slot==='pair:3');
   assert.ok(slot?.changed&&slot.lessons.length===1);const l=slot.lessons[0];
   assert.match(base.subjects.find(x=>x.id===l.subjectId).name,/Иностранный язык/);
   assert.equal(base.teachers.find(x=>x.id===l.teacherIds[0]).name,'Акиева Н.В.');assert.equal(base.rooms.find(x=>x.id===l.roomIds[0]).name,'236');
  }
 }
});
