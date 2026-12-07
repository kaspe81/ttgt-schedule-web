import {type Base,type Extra,type Mode,type Cell,type Lesson,academicWeek,bellsFor,cellsFor,dayString,epoch,shift,termFor,weekday,validateBase,TZ} from './model.js';
import {type Result,cached,synchronize} from './sync.js';

const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const btn=(id:string)=>$<HTMLButtonElement>(id);
const dlg=(id:string)=>$<HTMLDialogElement>(id);
const palette=[
 ['aurora','Aurora','#bda3fb'],['amethyst','Amethyst','#d1aaff'],['midnight','Midnight','#777'],['graphite','Graphite','#bdcede'],
 ['ocean','Ocean','#b3d5ff'],['turquoise','Turquoise','#9ee9e9'],['emerald','Emerald','#a9e7bc'],['olive','Olive','#d4e4a4'],
 ['crimson','Crimson','#ffbacd'],['sakura','Sakura','#ffc8ec'],['amber','Amber','#ffda9d'],['coffee','Coffee','#f1d0b1']
] as const;
type Theme=typeof palette[number][0];
type Pref={mode:Mode;selected:string;appearance:'system'|'light'|'dark';theme:Theme;favorites:string[];gestures:boolean;animations:boolean};
const defaults:Pref={mode:'group',selected:'',appearance:'system',theme:'aurora',favorites:[],gestures:true,animations:true};
const prefKey='ttgt:web:preferences:v1';
function readPref():Pref{
 try{const x=JSON.parse(localStorage.getItem(prefKey)??'{}') as Partial<Pref>;
 return {mode:x.mode==='teacher'?'teacher':'group',selected:typeof x.selected==='string'?x.selected:'',
 appearance:x.appearance==='light'||x.appearance==='dark'?x.appearance:'system',
 theme:palette.some(p=>p[0]===x.theme)?x.theme!:'aurora',
 favorites:Array.isArray(x.favorites)?x.favorites.filter(v=>typeof v==='string').slice(0,200):[],
 gestures:x.gestures!==false,animations:x.animations!==false}
 }catch{return {...defaults}}
}
let pref=readPref(),base:Base|null=null,date=dayString(new Date()),lastToday=date;
const empty=():Result=>({day:null,extras:[],status:null,state:'unavailable'});
let result=empty(),extras:Extra[]=[];
let token=0,pickerMode:Mode=pref.mode,loading=false,lastSync=0,lastSyncDate='';
type InstallPrompt=Event & {prompt:()=>Promise<void>;userChoice:Promise<{outcome:string}>};
let installPrompt:InstallPrompt|null=null;
const standaloneQuery=matchMedia('(display-mode: standalone)');
function installationUI(){
 const installed=standaloneQuery.matches||(navigator as Navigator & {standalone?:boolean}).standalone===true;
 document.documentElement.dataset.installed=String(installed);
 btn('install').hidden=installed;btn('install-settings').hidden=installed;
}
async function requestInstallation(){
 if(installPrompt){const p=installPrompt;installPrompt=null;try{await p.prompt();await p.userChoice;installationUI();return}catch{}}
 dlg('install-dialog').showModal();
}
const pending=new Map<string,Promise<Result>>();
const system=matchMedia('(prefers-color-scheme: dark)');
const dates=new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const shortDate=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'});
const clock=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',timeZone:TZ});
const dayNames=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
function save(){try{localStorage.setItem(prefKey,JSON.stringify(pref))}catch{}}
function node<K extends keyof HTMLElementTagNameMap>(tag:K,cls='',content=''):HTMLElementTagNameMap[K]{
 const e=document.createElement(tag);if(cls)e.className=cls;if(content)e.textContent=content;return e;
}
function makeButton(cls:string,content:string,action:()=>void){const e=node('button',cls,content);e.type='button';e.addEventListener('click',action);return e}
function fmt(d:string){return shortDate.format(new Date(epoch(d)))}
function cap(s:string){return s.charAt(0).toUpperCase()+s.slice(1)}
function time(m:number){return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')}
function favKey(mode:Mode,id:string){return mode+'|'+id}
function catalog(mode:Mode){return !base?[]:mode==='group'?base.groups:[...base.teachers,...extras.filter(e=>!e.mergedInto)]}
function name(id:string,kind:'groups'|'teachers'|'subjects'|'rooms'){
 if(kind==='teachers'){const extra=extras.find(e=>e.id===id);if(extra?.mergedInto)return base?.teachers.find(t=>t.id===extra.mergedInto)?.name??extra.name;if(extra)return extra.name}
 return base?.[kind].find(x=>x.id===id)?.name??'Не указано';
}
function theme(){
 document.documentElement.dataset.mode=pref.appearance==='system'?(system.matches?'dark':'light'):pref.appearance;
 document.documentElement.dataset.theme=pref.theme;
 document.documentElement.classList.toggle('no-animation',!pref.animations);
 document.querySelector('meta[name=theme-color]')?.setAttribute('content',getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
}
function selected(){return catalog(pref.mode).find(x=>x.id===pref.selected)}
function header(){
 $('mode-label').textContent=pref.mode==='group'?'Учебная группа':'Преподаватель';
 btn('choose').replaceChildren(document.createTextNode(selected()?.name??'Выбрать расписание'),node('span','',' ⌄'));
 btn('choose').disabled=!base;btn('star').disabled=!selected();
 const fav=pref.favorites.includes(favKey(pref.mode,pref.selected));
 btn('star').textContent=fav?'★':'☆';btn('star').setAttribute('aria-pressed',String(fav));
 btn('star').setAttribute('aria-label',fav?'Убрать из избранного':'Добавить в избранное');
 $('date-label').textContent=cap(dates.format(new Date(epoch(date))));
 const term=base?termFor(base,date):undefined,monday=shift(date,1-weekday(date));
 $('week-number').textContent=term?String(academicWeek(term,date)):'—';
 $('week-label').textContent=term?(academicWeek(term,date)===1?'Первая неделя':'Вторая неделя'):'Вне учебного периода';
 $('week-range').textContent=fmt(monday)+' — '+fmt(shift(monday,6));
 $('days').replaceChildren();
 for(let i=0;i<7;i++){
  const d=shift(monday,i),day=makeButton('day',dayNames[i],()=>void navigate(d));
  day.append(node('strong','',String(Number(d.slice(-2)))));
  day.setAttribute('aria-label',cap(dates.format(new Date(epoch(d)))));
  day.setAttribute('aria-pressed',String(d===date));day.classList.toggle('current',d===dayString(new Date()));$('days').append(day);
 }
}
let syncDetail='';
function status(){
 const target=$('status');target.classList.remove('warning');
 btn('refresh').disabled=!base||loading;
 function show(short:string,detail=short,warning=false){
  target.textContent=short;syncDetail=detail;target.classList.toggle('warning',warning);
  btn('status-info').title=detail;
  if(dlg('sync-details').open)$('sync-detail-text').textContent=detail;
 }
 if(!base){show('База недоступна','Базовое расписание недоступно',true);return}
 if(!termFor(base,date)){show('Вне учебного периода','Расписание на эту дату не подтверждено');return}
 if(loading){show('Проверка замен…',result.day?'Обновление сохранённых замен…':'Проверка замен…');return}
 const unverified=result.status?.newerUnverifiedDates?.includes(date)||(result.status?.lastDocumentDate===date&&['incomplete','invalid'].includes(result.status.processingStatus));
 if(unverified){show('Есть непроверенная редакция',result.day?'Есть непроверенная редакция · сохранены прежние замены':'Есть непроверенная редакция · показана база',true);return}
 if(result.state==='verified'){show('Замены получены'+(result.checkedAt?' · '+clock.format(new Date(result.checkedAt))+' МСК':''));return}
 if(result.state==='cached'){show('Сохранённые замены','Сохранённые замены · актуальность не подтверждена',true);return}
 if(result.state==='missing'){show('Показана база','Лист замен на эту дату не опубликован · показана база');return}
 show('Нет связи · показана база','Нет связи с сервером · показана база',true);
}
function card(l:Lesson,c:Cell,style:string){
 const e=node('article','lesson '+style);
 if(style==='added')e.append(node('div','tag','Добавлена пара'));
 else if(style==='changed')e.append(node('div','tag','Изменена пара'));
 if(pref.mode==='teacher')e.append(node('div','meta',name(c.groupId,'groups')));
 e.append(node('div','subject',l.subjectId?name(l.subjectId,'subjects'):c.slot==='classHour'?'Классный час':'Предмет не указан'));
 if(l.subgroup)e.append(node('div','meta',l.subgroup));
 if(pref.mode==='group'&&l.teacherIds.length)e.append(node('div','meta',l.teacherIds.map(x=>name(x,'teachers')).join(' · ')));
 const rooms=[...l.roomIds.map(x=>name(x,'rooms')),...(l.unresolvedRoomLabels??[])];
 if(rooms.length)e.append(node('div','meta','Каб. '+rooms.join(', ')));
 return e;
}
type Summary={subject:string;meta:string;style:string;cancelled:boolean};
function summarize(c:Cell):Summary[]{
 if(c.cancelled){
  const names=c.original.map(l=>l.subjectId?name(l.subjectId,'subjects'):'Занятие');
  return [{subject:'Пара снята',meta:[pref.mode==='teacher'?name(c.groupId,'groups'):'',...names].filter(Boolean).join(' · '),style:'cancelled',cancelled:true}];
 }
 return c.lessons.map(l=>{
  const style=c.changed&&!c.original.some(o=>o.id===l.id)?(c.original.length?'changed':'added'):'';
  const rooms=[...l.roomIds.map(x=>name(x,'rooms')),...(l.unresolvedRoomLabels??[])];
  const info=[pref.mode==='teacher'?name(c.groupId,'groups'):l.teacherIds.map(x=>name(x,'teachers')).join(' / '),
   rooms.length?'Каб. '+rooms.join(', '):'',l.subgroup??''].filter(Boolean);
  return {subject:l.subjectId?name(l.subjectId,'subjects'):c.slot==='classHour'?'Классный час':'Предмет не указан',meta:info.join(' · '),style,cancelled:false};
 });
}
function openLesson(slot:string,cells:Cell[],times:Record<string,[number,number]>,known:boolean){
 $('lesson-detail-title').textContent=(slot==='classHour'?'Классный час':slot.slice(5)+' пара')+(times[slot]?' · '+time(times[slot][0]):'');
 const detail=$('lesson-detail-content');detail.replaceChildren();
 for(const c of cells){
  if(c.cancelled){
   const removed=node('article','lesson cancelled');
   removed.append(node('div','tag','Отмена занятия'));
   if(pref.mode==='teacher')removed.append(node('div','meta',name(c.groupId,'groups')));
   removed.append(node('div','subject','Пара снята'));
   for(const l of c.original)if(l.subjectId)removed.append(node('div','meta',name(l.subjectId,'subjects')+(l.subgroup?' · '+l.subgroup:'')));
   detail.append(removed);
  }
  for(const l of c.lessons)detail.append(card(l,c,c.changed&&!c.original.some(o=>o.id===l.id)?(c.original.length?'changed':'added'):''));
  if(c.changed&&!c.cancelled&&c.original.length>c.lessons.length){
   detail.append(node('p','muted','Изменён состав занятий / подгрупп'));
   for(const l of c.original.filter(l=>!c.lessons.some(n=>n.id===l.id))) {
    const old=card(l,c,'cancelled');old.prepend(node('div','tag','Прежнее занятие'));detail.append(old);
   }
  }
 }
 if(!detail.children.length)detail.append(node('div','notice',known?'Пары нет':'Нет подтверждённых данных'));
 dlg('lesson-details').showModal();
}
function schedule(){
 const area=$('schedule');area.replaceChildren();area.style.removeProperty('grid-template-rows');
 if(!base){area.append(node('div','notice','Не удалось загрузить проверенную базу. Подключитесь к интернету и обновите страницу.'));return}
 const term=termFor(base,date);
 if(!term){area.append(node('div','notice','Расписание на эту дату пока не подтверждено.'));return}
 if(!selected()){const empty=node('div','notice','Выберите учебную группу или преподавателя.');empty.append(node('br'),makeButton('secondary','Выбрать расписание',openPicker));area.append(empty);return}
 const times=bellsFor(base,term,date),cells=cellsFor(base,date,result.day,pref.mode,pref.selected,extras);
 if(weekday(date)>5&&!cells.some(c=>c.lessons.length||c.cancelled)){area.append(node('div','notice','В базовом расписании на этот день занятия не указаны.'));return}
 const slots=new Set<string>(['pair:1','pair:2','pair:3','pair:4']);
 for(const c of cells)if(c.lessons.length||c.cancelled)slots.add(c.slot);
 const keys=[...slots].sort((a,b)=>(times[a]?.[0]??10000)-(times[b]?.[0]??10000)||a.localeCompare(b));
 area.style.gridTemplateRows=keys.map(k=>k==='classHour'?'minmax(0,.65fr)':'minmax(0,1fr)').join(' ');
 for(const slot of keys){
  const row=node('section','slot'+(slot==='classHour'?' class-hour':''));
  row.dataset.slot=slot;
  if(times[slot]){row.dataset.start=String(times[slot][0]);row.dataset.end=String(times[slot][1])}
  const left=node('div','slot-time'+(slot==='classHour'?' class-time':''));
  left.append(node('strong','',slot==='classHour'?'КЧ':slot.slice(5)));
  if(times[slot])left.append(document.createTextNode(time(times[slot][0])));
  row.append(left);
  const current=cells.filter(c=>c.slot===slot),items=current.flatMap(summarize);
  const known=pref.mode==='teacher'||current.some(c=>c.known);
  const multi=items.length>1,changed=current.some(c=>c.changed);
  const style=items.length&&items.every(x=>x.cancelled)?'cancelled':items.some(x=>x.style==='added')&&!items.some(x=>x.style==='changed')?'added':changed?'changed':'';
  const tile=makeButton('lesson slot-card '+style+(multi?' multi':'')+(!items.length?' empty':''),'',()=>openLesson(slot,current,times,known));
  if(!items.length)tile.append(node('div','subject',known?'Пары нет':'Нет подтверждённых данных'));
  else{
   // Every slot is visible; dense parallel groups are summarized. Full text
   // remains available by tapping any card, without scrolling the main screen.
   const display=items.slice(0,2);
   for(const item of display){
    const summary=node('div','summary-item');
    const subject=node('div','subject',item.subject);summary.append(subject);
    if(item.meta)summary.append(node('div','meta',item.meta));
    tile.append(summary);
   }
   if(items.length>2)tile.append(node('span','extra-count','+'+(items.length-2)));
   if(changed)tile.append(node('span','change-mark',style==='cancelled'?'−':style==='added'?'+':'↺'));
  }
  tile.setAttribute('aria-label',(slot==='classHour'?'Классный час':slot.slice(5)+' пара')+': '+(items.length?items.map(i=>i.subject+(i.meta?' · '+i.meta:'')).join('; '):(known?'Пары нет':'Нет подтверждённых данных'))+(changed?'. Есть изменения':'')+'. Открыть подробности');
  row.append(tile);area.append(row);
 }
 tick();
}
function render(){header();status();schedule();$('app').setAttribute('aria-busy','false')}
function tick(){
 const today=dayString(new Date()),parts=clock.formatToParts(new Date());
 const minutes=Number(parts.find(p=>p.type==='hour')?.value??0)*60+Number(parts.find(p=>p.type==='minute')?.value??0);
 for(const row of $('schedule').querySelectorAll<HTMLElement>('.slot')){
  const start=Number(row.dataset.start),end=Number(row.dataset.end);
  const active=date===today&&Number.isFinite(start)&&Number.isFinite(end)&&minutes>=start&&minutes<end;
  for(const c of row.querySelectorAll<HTMLElement>('.slot-card:not(.empty):not(.cancelled)')){
   c.classList.toggle('active',active);let bar=c.querySelector<HTMLElement>('.progress');
   if(!active){bar?.remove();continue}
   if(!bar){bar=node('div','progress');bar.append(node('span'));c.append(bar)}
   bar.setAttribute('aria-label','До конца занятия '+(end-minutes)+' мин.');
   (bar.firstElementChild as HTMLElement).style.width=Math.max(0,Math.min(100,(minutes-start)/(end-start)*100))+'%';
  }
 }
}
function accept(r:Result){
 result=r;if(r.extras.length)extras=r.extras;else if(r.state==='verified'||r.state==='missing')extras=[];
 const merged=extras.find(x=>x.id===pref.selected&&x.mergedInto);
 if(pref.mode==='teacher'&&merged?.mergedInto){pref.selected=merged.mergedInto;save()}
}
async function refresh(force=false){
 if(!base||!termFor(base,date))return;
 const b=base,d=date;
 if(!force&&lastSyncDate===d&&Date.now()-lastSync<60000)return;
 const t=++token;loading=true;status();
 try{
  let p=pending.get(d);
  if(!p){p=synchronize(b,d);pending.set(d,p);void p.finally(()=>{if(pending.get(d)===p)pending.delete(d)}).catch(()=>{})}
  const r=await p;if(t!==token||date!==d)return;
  accept(r);lastSync=Date.now();lastSyncDate=d;
 }finally{if(t===token){loading=false;render()}}
}
async function navigate(d:string){
 date=d;const t=++token;loading=false;lastSyncDate='';result=empty();render();
 if(!base||!termFor(base,d))return;
 const old=await cached(base,d);if(t!==token||date!==d)return;
 accept(old);render();await refresh();
}
function openPicker(){if(!base)return;pickerMode=pref.mode;$<HTMLInputElement>('search').value='';renderPicker();dlg('picker').showModal();$<HTMLInputElement>('search').focus()}
function renderPicker(){
 btn('groups-tab').setAttribute('aria-pressed',String(pickerMode==='group'));btn('teachers-tab').setAttribute('aria-pressed',String(pickerMode==='teacher'));
 const q=$<HTMLInputElement>('search').value.toLocaleLowerCase('ru').replace(/\s/g,'');
 const choices=$('choices');choices.replaceChildren();
 const all=catalog(pickerMode).filter(x=>x.name.toLocaleLowerCase('ru').replace(/\s/g,'').includes(q)).sort((a,b)=>{
 const fav=(id:string)=>Number(pref.favorites.includes(favKey(pickerMode,id)));return fav(b.id)-fav(a.id)||a.name.localeCompare(b.name,'ru',{numeric:true});
 });
 for(const x of all){
  const mode=pickerMode,active=mode===pref.mode&&x.id===pref.selected;
  const e=makeButton('choice'+(active?' selected':''),x.name,()=>{pref.mode=mode;pref.selected=x.id;save();dlg('picker').close();render();void refresh()});
  e.append(node('small','',active?'Выбрано':pref.favorites.includes(favKey(mode,x.id))?'★':''));choices.append(e);
 }
 if(!all.length)choices.append(node('div','notice','Ничего не найдено'));
}
function settings(){
 $<HTMLSelectElement>('appearance').value=pref.appearance;$<HTMLInputElement>('gesture').checked=pref.gestures;$<HTMLInputElement>('animation').checked=pref.animations;
 $('themes').replaceChildren();
 for(const [id,title,color] of palette){
  const e=makeButton('theme','',()=>{pref.theme=id;save();theme();settings()});
  const swatch=node('span','swatch');swatch.style.backgroundColor=color;e.append(swatch,document.createTextNode(title));e.setAttribute('aria-pressed',String(pref.theme===id));$('themes').append(e);
 }
}
function bind(){
 btn('choose').onclick=openPicker;
 btn('star').onclick=()=>{const key=favKey(pref.mode,pref.selected);if(!selected())return;pref.favorites=pref.favorites.includes(key)?pref.favorites.filter(k=>k!==key):[...pref.favorites,key];save();header()};
 btn('settings').onclick=()=>{settings();dlg('preferences').showModal()};
 btn('groups-tab').onclick=()=>{pickerMode='group';renderPicker()};btn('teachers-tab').onclick=()=>{pickerMode='teacher';renderPicker()};
 $('search').addEventListener('input',renderPicker);
 btn('prev').onclick=()=>void navigate(shift(date,-1));btn('next').onclick=()=>void navigate(shift(date,1));btn('today').onclick=()=>void navigate(dayString(new Date()));
 btn('refresh').onclick=()=>void refresh(true);
 $<HTMLSelectElement>('appearance').onchange=e=>{pref.appearance=(e.target as HTMLSelectElement).value as Pref['appearance'];save();theme()};
 $<HTMLInputElement>('gesture').onchange=e=>{pref.gestures=(e.target as HTMLInputElement).checked;save()};
 $<HTMLInputElement>('animation').onchange=e=>{pref.animations=(e.target as HTMLInputElement).checked;save();theme()};
 btn('reset').onclick=()=>{pref.appearance=defaults.appearance;pref.theme=defaults.theme;pref.gestures=true;pref.animations=true;save();theme();settings()};
 btn('install').onclick=()=>void requestInstallation();
 btn('install-settings').onclick=()=>{dlg('preferences').close();void requestInstallation()};
 btn('status-info').onclick=()=>{$('sync-detail-text').textContent=syncDetail;dlg('sync-details').showModal()};
 window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event as InstallPrompt;installationUI()});
 window.addEventListener('appinstalled',()=>{installPrompt=null;installationUI()});
 standaloneQuery.addEventListener('change',installationUI);
 installationUI();
 for(const close of document.querySelectorAll<HTMLButtonElement>('.close'))close.onclick=()=>close.closest('dialog')?.close();
 let touch:{x:number;y:number}|null=null;
 $('schedule').addEventListener('touchstart',e=>{touch=e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null},{passive:true});
 $('schedule').addEventListener('touchend',e=>{if(pref.gestures&&touch&&e.changedTouches.length===1){const dx=e.changedTouches[0].clientX-touch.x,dy=e.changedTouches[0].clientY-touch.y;if(Math.abs(dx)>65&&Math.abs(dx)>Math.abs(dy)*1.6)void navigate(shift(date,dx<0?1:-1))}touch=null},{passive:true});
 $('schedule').addEventListener('touchcancel',()=>{touch=null},{passive:true});
 system.addEventListener('change',theme);
 window.addEventListener('online',()=>void refresh(true));
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){const today=dayString(new Date());if(date===lastToday&&today!==lastToday)void navigate(today);else void refresh();lastToday=today;tick()}});
}
async function installWorker(){
 if(!('serviceWorker' in navigator))return;
 try{
  const reg=await navigator.serviceWorker.register('./sw.js');
  function offer(){
   if(!reg.waiting||!navigator.serviceWorker.controller)return;
   const update=btn('update-web');update.hidden=false;
   update.onclick=()=>reg.waiting?.postMessage({type:'ACTIVATE'});
  }
  reg.addEventListener('updatefound',()=>reg.installing?.addEventListener('statechange',offer));offer();void reg.update().catch(()=>{});
  let controlled=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(controlled)location.reload();controlled=true});
 }catch{}
}
async function main(){
 bind();theme();header();
 try{
  const r=await fetch('./data/base.json');if(!r.ok)throw Error('HTTP '+r.status);
  base=await validateBase(await r.json());accept(await cached(base,date));render();void installWorker();void refresh();
  if(!selected())openPicker();
  setInterval(()=>{if(document.hidden)return;const today=dayString(new Date());if(date===lastToday&&today!==lastToday)void navigate(today);lastToday=today;tick();if(Date.now()-lastSync>=300000)void refresh()},30000);
 }catch{base=null;render();$('schedule').append(makeButton('secondary','Повторить загрузку',()=>location.reload()))}
}
void main();
