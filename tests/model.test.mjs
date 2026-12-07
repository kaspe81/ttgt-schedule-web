import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {academicWeek,bellsFor,cellsFor,canonical,dayString,epoch,sha,termFor,validateBase,validateDay,validateManifest,teacherDirectory} from '../dist/model.js';
const actual=JSON.parse(await readFile(new URL('../dist/data/base.json',import.meta.url),'utf8'));
const e=(id,name=id)=>({id,name});
const lesson=(id,teacher='t1',subgroup=null)=>({id,subjectId:'s1',teacherIds:[teacher],roomIds:['r1'],subgroup});
const fields={
 groups:[e('g1'),e('g2')],teachers:[e('t1'),e('t2')],subjects:[e('s1')],rooms:[e('r1')],
 semesters:[{id:'term',from:'2026-11-23',through:'2026-12-28',firstWeekMonday:'2026-11-23',bellProfileId:'b'}],
 bellProfiles:[{id:'b',usual:{'pair:1':[480,570],'pair:2':[580,670]},byWeekday:{'2':{'pair:1':[480,570],'classHour':[810,855],'pair:4':[865,955]}}}],
 baseSlots:[
 {semesterId:'term',groupId:'g1',week:1,weekday:2,slot:'pair:1',lessons:[lesson('a','t1','1 п/гр'),lesson('b','t2','2 п/гр')]},
 {semesterId:'term',groupId:'g2',week:1,weekday:2,slot:'pair:1',lessons:[lesson('c','t1')]}]};
const fake={formatVersion:1,baseVersion:'sha256:'+await sha(new TextEncoder().encode(canonical(fields)+'\n')),...fields};
const entry={date:'2026-12-08',path:'replacements/2026-12-08.json',baseVersion:fake.baseVersion,sha256:'a'.repeat(64),revision:'b'.repeat(64)};
const day={formatVersion:1,baseVersion:fake.baseVersion,date:entry.date,week:1,revision:entry.revision,overrides:[{id:'o',date:entry.date,groupId:'g1',slot:'pair:1',lessons:[lesson('b','t2','2 п/гр')]}]};
test('real public APK schedule matches server checksum and complete dictionaries',async()=>{
 await validateBase(actual);
 assert.equal(actual.baseVersion,'sha256:4a28f4930a09bb4be70f459f65668a2560205336c73fa9247bd58ce28b399d5e');
 assert.equal(actual.groups.length,76);assert.equal(actual.teachers.length,79);assert.ok(actual.baseSlots.length>1000);
 const term=termFor(actual,'2026-12-08');assert.ok(term);assert.equal(academicWeek(term,'2026-12-08'),1);
 assert.deepEqual(bellsFor(actual,term,'2026-12-08')['pair:4'],[865,955]);
});
test('date and Moscow week calculations',()=>{
 assert.equal(dayString(new Date('2026-12-06T21:01:00Z')),'2026-12-07');
 assert.equal(academicWeek(fake.semesters[0],'2026-12-01'),2);assert.equal(academicWeek(fake.semesters[0],'2026-12-08'),1);
 assert.equal(termFor(fake,'2026-12-29'),undefined);assert.throws(()=>epoch('2026-02-31'));
});
test('base validation rejects corrupted references and checksum',async()=>{
 await validateBase(fake);
 const bad=structuredClone(fake);bad.baseSlots[0].lessons[0].teacherIds=['unknown'];await assert.rejects(validateBase(bad));
 const other=structuredClone(fake);other.groups[0].name='edited';await assert.rejects(validateBase(other),/сумма/);
});
test('partial cancellation preserves subgroup and removes only its teacher',()=>{
 validateDay(day,fake,entry,[]);
 const group=cellsFor(fake,entry.date,day,'group','g1').find(x=>x.slot==='pair:1');
 assert.deepEqual(group.lessons.map(l=>l.id),['b']);assert.equal(group.changed,true);assert.equal(group.cancelled,false);
 const removed=cellsFor(fake,entry.date,day,'teacher','t1');
 assert.equal(removed.find(x=>x.groupId==='g1').cancelled,true);assert.equal(removed.find(x=>x.groupId==='g2').lessons[0].id,'c');
});
test('duplicate override, unknown subject and wrong date are rejected',()=>{
 for(const mutate of [x=>x.overrides.push(x.overrides[0]),x=>x.overrides[0].lessons[0].subjectId='bad',x=>x.date='2026-12-09',x=>x.week=2]){
 const bad=structuredClone(day);mutate(bad);assert.throws(()=>validateDay(bad,fake,entry,[]))}
});
test('manifest traversal and incompatible base are rejected',()=>{
 const m={formatVersion:1,baseVersion:fake.baseVersion,dates:[entry]};validateManifest(m,fake);
 assert.throws(()=>validateManifest({...m,baseVersion:'wrong'},fake));assert.throws(()=>validateManifest({...m,dates:[{...entry,path:'../bad'}]},fake));
});
test('extra teacher must be declared and can merge into base teacher',()=>{
 const extra={id:'ttgt:teacher-extra:'+'e'.repeat(64),name:'New teacher',mergedInto:'t1'};
 teacherDirectory(fake,[extra]);const x=structuredClone(day);
 x.additionalTeachers=[{id:extra.id,name:extra.name}];x.overrides[0].lessons[0].teacherIds=[extra.id];
 validateDay(x,fake,entry,[extra]);assert.throws(()=>validateDay(x,fake,entry,[]));
 assert.equal(cellsFor(fake,entry.date,x,'teacher','t1',[extra]).find(c=>c.groupId==='g1').lessons.length,1);
});
