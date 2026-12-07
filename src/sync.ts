import {type Base,type Day,type Extra,type Entry,type Manifest,type Status,sha,validateDay,validateManifest,teacherDirectory} from './model.js';
const ROOT='https://kaspe81.github.io/ttgt-schedule-data/';
type Stored={entry:Entry;dayText:string;extras:Extra[];status:Status|null;checkedAt:string};
export type Result={day:Day|null;extras:Extra[];status:Status|null;state:'verified'|'missing'|'cached'|'unavailable';checkedAt?:string};
const prefix='ttgt:web:day:';
async function request(path:string){
  const c=new AbortController();const timer=setTimeout(()=>c.abort(),12000);
  try{const r=await fetch(ROOT+path,{cache:'no-store',signal:c.signal,credentials:'omit'});
    if(!r.ok)throw Error('HTTP '+r.status);const data=await r.arrayBuffer();
    if(data.byteLength>8_000_000)throw Error('Слишком большой ответ');return data
  }finally{clearTimeout(timer)}
}
function decode<T>(bytes:ArrayBuffer):T{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}
async function verifiedBytes(path:string,hash:string){
  const bytes=await request(path);if(await sha(bytes)!==hash)throw Error('Контрольная сумма не совпала');return bytes;
}
function put(key:string,value:Stored){
  try{
    localStorage.setItem(prefix+key,JSON.stringify(value));
    const keys=Object.keys(localStorage).filter(k=>k.startsWith(prefix)).sort();
    while(keys.length>30)localStorage.removeItem(keys.shift()!);
  }catch{/* Current verified response still works; offline storage is best-effort. */}
}
async function cached(base:Base,date:string):Promise<Result>{
  try{
    const text=localStorage.getItem(prefix+date);if(!text)throw Error('Нет сохранённого листа');
    const old:Stored=JSON.parse(text);
    if(old.entry.date!==date||await sha(new TextEncoder().encode(old.dayText))!==old.entry.sha256)throw Error('Повреждённый кеш');
    return {day:validateDay(JSON.parse(old.dayText),base,old.entry,old.extras),extras:old.extras,status:old.status,state:'cached',checkedAt:old.checkedAt};
  }catch{return {day:null,extras:[],status:null,state:'unavailable'}}
}
export async function synchronize(base:Base,date:string):Promise<Result>{
  try{
    const manifest=validateManifest(decode<Manifest>(await request('manifest.json')),base);
    let status:Status|null=null;
    try{status=decode<Status>(await request('status.json'))}catch{/* Verified day can still be displayed. */}
    let extras:Extra[]=[];
    if(manifest.teacherDirectory){
      const directory=decode<{formatVersion:number;teachers:Extra[]}>(await verifiedBytes(manifest.teacherDirectory.path,manifest.teacherDirectory.sha256));
      if(directory.formatVersion!==1)throw Error('Неизвестная версия справочника');
      teacherDirectory(base,directory.teachers);extras=directory.teachers;
    }
    const entry=manifest.dates.find(x=>x.date===date);
    if(!entry){
      const old=await cached(base,date);if(old.day)return {...old,status,extras:old.extras};
      return {day:null,extras,status,state:'missing',checkedAt:new Date().toISOString()};
    }
    const bytes=await verifiedBytes(entry.path,entry.sha256),dayText=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    const day=validateDay(JSON.parse(dayText),base,entry,extras);
    const checkedAt=new Date().toISOString();
    put(date,{entry,dayText,extras,status,checkedAt});
    return {day,extras,status,state:'verified',checkedAt};
  }catch{return cached(base,date)}
}
export {cached};
