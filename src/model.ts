export type Entity = {id:string;name:string;course?:number};
export type Lesson = {id:string;subjectId:string|null;teacherIds:string[];roomIds:string[];subgroup?:string|null;unresolvedRoomLabels?:string[]};
export type Semester = {id:string;from:string;through:string;firstWeekMonday:string;bellProfileId:string;name?:string};
export type Bell = {id:string;usual:Record<string,[number,number]>;byWeekday:Record<string,Record<string,[number,number]>>};
export type BaseSlot = {id?:string;semesterId:string;groupId:string;week:number;weekday:number;slot:string;lessons:Lesson[]};
export type Base = {formatVersion:1;baseVersion:string;groups:Entity[];teachers:Entity[];subjects:Entity[];rooms:Entity[];semesters:Semester[];bellProfiles:Bell[];baseSlots:BaseSlot[]};
export type Extra = Entity & {mergedInto?:string};
export type Override = {id:string;date:string;groupId:string;slot:string;lessons:Lesson[]};
export type Day = {formatVersion:1;baseVersion:string;date:string;week:number;revision:string;overrides:Override[];additionalTeachers?:Extra[]};
export type Entry = {date:string;path:string;baseVersion:string;sha256:string;revision:string};
export type Manifest = {formatVersion:1;baseVersion:string;dates:Entry[];teacherDirectory?:{path:string;sha256:string}};
export type Status = {processingStatus:string;lastCheckAt:string|null;newerUnverifiedDates?:string[];lastDocumentDate?:string;hasNewerUnverifiedRevision?:boolean};
export type Mode = 'group'|'teacher';
export type Cell = {slot:string;groupId:string;lessons:Lesson[];known:boolean;changed:boolean;cancelled:boolean;original:Lesson[]};
export const TZ='Europe/Moscow';
const MS=86400000;
export const hashPattern=/^[a-f0-9]{64}$/;
export function dayString(d:Date):string{
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);
  return ['year','month','day'].map(k=>parts.find(p=>p.type===k)!.value).join('-');
}
export function epoch(d:string):number{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw Error('Неверная дата');
  const t=Date.parse(d+'T00:00:00Z');
  if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==d) throw Error('Неверная дата');
  return t;
}
export function shift(d:string,n:number){return new Date(epoch(d)+n*MS).toISOString().slice(0,10)}
export function weekday(d:string){return (new Date(epoch(d)).getUTCDay()+6)%7+1}
export function termFor(b:Base,d:string){return b.semesters.find(t=>t.from<=d&&d<=t.through)}
export function academicWeek(t:Semester,d:string){return ((Math.floor((epoch(d)-epoch(t.firstWeekMonday))/(7*MS))%2+2)%2)+1}
export function bellsFor(b:Base,t:Semester,d:string){const bell=b.bellProfiles.find(x=>x.id===t.bellProfileId);return bell?.byWeekday[String(weekday(d))]??bell?.usual??{}}
export function canonical(v:unknown):string{
  if(v===null||typeof v!=='object') return JSON.stringify(v);
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  const o=v as Record<string,unknown>;return '{'+Object.keys(o).sort().map(k=>JSON.stringify(k)+':'+canonical(o[k])).join(',')+'}';
}
export async function sha(bytes:ArrayBuffer|Uint8Array):Promise<string>{
  const data=bytes instanceof Uint8Array?new Uint8Array(bytes).buffer:bytes;
  const digest=await crypto.subtle.digest('SHA-256',data);
  return [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
function assert(ok:unknown,message:string):asserts ok {if(!ok)throw Error(message)}
function index<T extends {id:string}>(items:T[]):Map<string,T>{
  assert(Array.isArray(items),'Неверный справочник');
  const map=new Map<string,T>();for(const i of items){assert(i&&typeof i.id==='string'&&i.id&&!map.has(i.id),'Повтор или пустой ID');map.set(i.id,i)}return map;
}
function entities<T extends Entity>(items:T[]){const result=index(items);for(const item of result.values())assert(typeof item.name==='string'&&item.name.trim(),'Неверное имя');return result}
function validateLessons(list:Lesson[],subjects:Map<string,Entity>,teachers:Map<string,Entity>,rooms:Map<string,Entity>){
  index(list);
  for(const l of list){
    assert(l.subjectId==null||subjects.has(l.subjectId),'Неизвестный предмет');
    assert(Array.isArray(l.teacherIds)&&l.teacherIds.every(id=>teachers.has(id))&&new Set(l.teacherIds).size===l.teacherIds.length,'Неизвестный преподаватель');
    assert(Array.isArray(l.roomIds)&&l.roomIds.every(id=>rooms.has(id)),'Неизвестный кабинет');
    assert(l.subgroup==null||typeof l.subgroup==='string','Неверная подгруппа');
    assert(l.unresolvedRoomLabels===undefined||(Array.isArray(l.unresolvedRoomLabels)&&l.unresolvedRoomLabels.every(x=>typeof x==='string')),'Неверная пометка кабинета');
  }
}
export async function validateBase(value:Base):Promise<Base>{
  assert(value.formatVersion===1&&typeof value.baseVersion==='string','Неверная версия базы');
  const g=entities(value.groups),t=entities(value.teachers),s=entities(value.subjects),r=entities(value.rooms),terms=index(value.semesters),bells=index(value.bellProfiles);
  assert(g.size>0&&t.size>0&&terms.size>0,'Пустая база');
  for(const term of terms.values()){
    epoch(term.from);epoch(term.through);epoch(term.firstWeekMonday);
    assert(term.from<=term.through&&weekday(term.firstWeekMonday)===1&&bells.has(term.bellProfileId),'Неверный семестр');
  }
  for(const b of bells.values())for(const times of [b.usual,...Object.values(b.byWeekday)])for(const [start,end] of Object.values(times)){
    assert(Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&end>start&&end<=1440,'Неверные звонки');
  }
  const seen=new Set<string>();
  for(const c of value.baseSlots){
    const key=[c.semesterId,c.week,c.weekday,c.groupId,c.slot].join('|');
    assert(!seen.has(key)&&g.has(c.groupId)&&terms.has(c.semesterId)&&[1,2].includes(c.week)&&Number.isInteger(c.weekday)&&c.weekday>=1&&c.weekday<=7,'Неверная базовая ячейка');
    assert(/^pair:[1-9]\d*$|^classHour$/.test(c.slot),'Неверный номер пары');
    seen.add(key);validateLessons(c.lessons,s,t,r);
  }
  const {groups,teachers,subjects,rooms,semesters,bellProfiles,baseSlots}=value;
  const version='sha256:'+await sha(new TextEncoder().encode(canonical({groups,teachers,subjects,rooms,semesters,bellProfiles,baseSlots})+'\n'));
  assert(version===value.baseVersion,'Контрольная сумма базы не совпала');
  return value;
}
export function validateManifest(m:Manifest,b:Base){
  assert(m.formatVersion===1&&m.baseVersion===b.baseVersion&&Array.isArray(m.dates),'Сервер использует другую базу');
  const seen=new Set<string>();
  for(const e of m.dates){
    epoch(e.date);
    assert(!seen.has(e.date)&&e.path==='replacements/'+e.date+'.json'&&hashPattern.test(e.sha256)&&hashPattern.test(e.revision),'Неверный манифест');
    seen.add(e.date);
  }
  if(m.teacherDirectory)assert(m.teacherDirectory.path==='additional-teachers.json'&&hashPattern.test(m.teacherDirectory.sha256),'Неверный справочник сервера');
  return m;
}
export function teacherDirectory(b:Base,extra:Extra[]){
  const base=entities(b.teachers),all=entities(extra);
  for(const e of all.values()){
    assert(/^ttgt:teacher-extra:[a-f0-9]{64}$/.test(e.id)&&!base.has(e.id),'Неверный дополнительный преподаватель');
    if(e.mergedInto!==undefined)assert(base.has(e.mergedInto),'Неверное объединение преподавателей');
  }return all;
}
export function validateDay(d:Day,b:Base,e:Entry,extras:Extra[]){
  const term=termFor(b,e.date);
  assert(term&&d.formatVersion===1&&d.date===e.date&&d.baseVersion===b.baseVersion&&e.baseVersion===b.baseVersion&&d.revision===e.revision&&d.week===academicWeek(term,d.date),'Несовместимый лист замен');
  const g=entities(b.groups),s=entities(b.subjects),t=entities(b.teachers),r=entities(b.rooms),directory=teacherDirectory(b,extras),embedded=entities(d.additionalTeachers??[]);
  for(const x of embedded.values()){assert(directory.has(x.id)&&directory.get(x.id)!.name===x.name,'Неизвестный дополнительный преподаватель');t.set(x.id,x)}
  const used=new Set<string>(),seen=new Set<string>();
  for(const c of d.overrides){
    const key=c.groupId+'|'+c.slot;
    assert(c.date===d.date&&g.has(c.groupId)&&!seen.has(key)&&Object.hasOwn(bellsFor(b,term,d.date),c.slot),'Неверная позиция замены');
    seen.add(key);validateLessons(c.lessons,s,t,r);
    for(const l of c.lessons)for(const id of l.teacherIds)if(embedded.has(id))used.add(id);
  }
  assert(used.size===embedded.size,'Лишние записи преподавателей');
  return d;
}
export function cellsFor(b:Base,d:string,day:Day|null,mode:Mode,id:string,extras:Extra[]=[]):Cell[]{
  const term=termFor(b,d);if(!term)return [];
  const week=academicWeek(term,d),wd=weekday(d),times=bellsFor(b,term,d);
  const base=new Map<string,BaseSlot>();
  for(const s of b.baseSlots)if(s.semesterId===term.id&&s.week===week&&s.weekday===wd)base.set(s.groupId+'|'+s.slot,s);
  const overrides=new Map((day?.overrides??[]).map(o=>[o.groupId+'|'+o.slot,o]));
  const merge=new Map(extras.filter(x=>x.mergedInto).map(x=>[x.id,x.mergedInto!]));
  const includes=(l:Lesson)=>l.teacherIds.some(t=>(merge.get(t)??t)===id);
  const result:Cell[]=[];
  for(const group of b.groups){
    if(mode==='group'&&group.id!==id)continue;
    for(const slot of Object.keys(times)){
      const key=group.id+'|'+slot,original=base.get(key),change=overrides.get(key),lessons=change?.lessons??original?.lessons??[];
      const visible=mode==='teacher'?lessons.filter(includes):lessons,old=mode==='teacher'?(original?.lessons??[]).filter(includes):(original?.lessons??[]);
      if(mode==='teacher'&&!visible.length&&!old.length)continue;
      result.push({slot,groupId:group.id,lessons:visible,known:!!original||!!change,changed:!!change,cancelled:!!change&&old.length>0&&visible.length===0,original:old});
    }
  }
  return result.sort((a,b)=>(times[a.slot]?.[0]??9999)-(times[b.slot]?.[0]??9999)||a.groupId.localeCompare(b.groupId,'ru'));
}
