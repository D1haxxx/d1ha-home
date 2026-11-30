import {cyprusSchedule} from './src/schedule.js';
import crypto from 'node:crypto';

export const TIMEZONE = 'Asia/Nicosia';
export const BASE_HOURS = [0, 4, 8, 12, 16, 20];
const formatter = new Intl.DateTimeFormat('en-CA', {timeZone: TIMEZONE, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', hourCycle:'h23'});
export function localParts(value) {
  const p = Object.fromEntries(formatter.formatToParts(new Date(value)).map(p=>[p.type,p.value]));
  return {date:`${p.year}-${p.month}-${p.day}`,hour:Number(p.hour)};
}
export function addDay(date, count=1) {
  const d=new Date(date+'T12:00:00Z'); d.setUTCDate(d.getUTCDate()+count); return d.toISOString().slice(0,10);
}
export function slotKey(value) {
  const p=localParts(value); return p.date+'T'+String(Math.floor(p.hour/2)*2).padStart(2,'0');
}
export function daySlots(date, now=new Date()) {
  return Array.from({length:12},(_,i)=>{
    const hour=i*2, time=String(hour).padStart(2,'0')+':00';
    const value=cyprusSchedule(date,time);
    return {key:date+'T'+time.slice(0,2),date,time,kind:BASE_HOURS.includes(hour)?'base':'extra',publishAt:value?.toISOString()||null,available:!!value&&value.getTime()>=now.getTime()+30*60*1000};
  });
}

// For each date, fill the six four-hour slots before filling its two-hour gaps.
export function nextSlot(occupied, {now=new Date(), startDate=localParts(now).date, days=366}={}) {
  for(let day=0;day<days;day++) {
    const slots=daySlots(addDay(startDate,day),now);
    for(const kind of ['base','extra']) {
      const slot=slots.find(s=>s.kind===kind&&s.available&&!occupied.has(s.key));
      if(slot)return slot;
    }
  }
  return null;
}

export async function createUploadAllocation(db, {clock=()=>new Date()}={}) {
  await db.exec(`CREATE TABLE IF NOT EXISTS agent_key_budgets(key_id TEXT PRIMARY KEY,upload_limit INTEGER NOT NULL,uploads_used INTEGER NOT NULL DEFAULT 0,uploads_completed INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS publishing_slots(slot_key TEXT PRIMARY KEY,publish_at TEXT NOT NULL,allocation_id TEXT UNIQUE NOT NULL,key_id TEXT,title TEXT NOT NULL,state TEXT NOT NULL,video_id TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);

  async function occupied(now=clock()) {
    const from=cyprusSchedule(localParts(now).date,'00:00').toISOString();
    const history=await db.all('SELECT publish_at AS "publishAt",title,video_id AS "videoId" FROM scheduled_videos WHERE publish_at>=? ORDER BY publish_at',[from]);
    const reservations=await db.all('SELECT slot_key AS "key",publish_at AS "publishAt",title,state,video_id AS "videoId" FROM publishing_slots WHERE publish_at>=?',[from]);
    const map=new Map(history.map(v=>[slotKey(v.publishAt),{...v,state:'scheduled'}]));
    for(const v of reservations)map.set(v.key,v);
    return map;
  }
  async function preview({now=clock(),startDate=addDay(localParts(now).date)}={}) {
    const taken=await occupied(now);
    return {timezone:TIMEZONE,dailyTarget:6,dailyMaximum:12,leadMinutes:30,startDate,next:nextSlot(taken,{now,startDate}),days:Array.from({length:7},(_,i)=>{
      const date=addDay(startDate,i), slots=daySlots(date,now).map(s=>({...s,...(taken.has(s.key)?{booking:taken.get(s.key)}:{})}));
      const scheduled=slots.filter(s=>s.booking?.state==='scheduled').length;
      return {date,scheduled,missing:Math.max(0,6-scheduled),slots};
    })};
  }
  async function reserve(req,input) {
    const keyId=req.agentKey?.id;
    let budgetClaimed=false, slot=null;
    const id=crypto.randomUUID();
    if(keyId) {
      const budget=await db.get('SELECT upload_limit FROM agent_key_budgets WHERE key_id=?',[keyId]);
      if(budget) {
        const claim=await db.get('UPDATE agent_key_budgets SET uploads_used=uploads_used+1 WHERE key_id=? AND uploads_used<upload_limit RETURNING key_id',[keyId]);
        if(!claim)throw Object.assign(new Error('This key has no uploads remaining. Ask the administrator for a new key.'),{safe:true,status:429});
        budgetClaimed=true;
      }
    }
    async function releaseBudget(){if(budgetClaimed){await db.run('UPDATE agent_key_budgets SET uploads_used=uploads_used-1 WHERE key_id=?',[keyId]);budgetClaimed=false;}}
    try {
      const auto=req.body.autoSchedule===true||req.body.autoSchedule==='true';
      if(auto||input.status.publishAt) {
        for(let retry=0;retry<50;retry++) {
          const taken=await occupied();
          const candidate=auto?nextSlot(taken,{now:clock(),startDate:addDay(localParts(clock()).date)}):{key:slotKey(input.status.publishAt),publishAt:input.status.publishAt};
          if(!candidate)throw Object.assign(new Error('No free publishing slots were found within the next year.'),{safe:true,status:409});
          if(taken.has(candidate.key)) {if(auto)continue;throw Object.assign(new Error('This two-hour publishing slot is already occupied. Choose another time or automatic scheduling.'),{safe:true,status:409});}
          const claimed=await db.get('INSERT INTO publishing_slots(slot_key,publish_at,allocation_id,key_id,title,state) VALUES(?,?,?,?,?,?) ON CONFLICT(slot_key) DO NOTHING RETURNING slot_key',[candidate.key,candidate.publishAt,id,keyId||null,input.snippet.title,'reserved']);
          if(claimed){slot=candidate;input.status.publishAt=candidate.publishAt;break;}
          if(!auto)throw Object.assign(new Error('Another upload just reserved that slot. Choose another time.'),{safe:true,status:409});
        }
        if(!slot)throw Object.assign(new Error('The publishing queue is busy. Try again shortly.'),{safe:true,status:409});
      }
    } catch(error) {await releaseBudget();throw error;}
    return {
      async complete(videoId) {
        if(slot)await db.run('UPDATE publishing_slots SET state=?,video_id=? WHERE allocation_id=?',['scheduled',videoId,id]);
        if(budgetClaimed)await db.run('UPDATE agent_key_budgets SET uploads_completed=uploads_completed+1 WHERE key_id=?',[keyId]);
      },
      async fail(uncertain) {
        if(uncertain) {
          if(slot)await db.run('UPDATE publishing_slots SET state=? WHERE allocation_id=?',['uncertain',id]);
        } else {
          if(slot)await db.run('DELETE FROM publishing_slots WHERE allocation_id=?',[id]);
          await releaseBudget();
        }
      },
    };
  }
  return {preview,reserve};
}
