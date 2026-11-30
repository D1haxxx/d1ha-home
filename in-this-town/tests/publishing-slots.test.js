import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {openDatabase} from '../database.js';
import {daySlots,nextSlot,slotKey,createUploadAllocation} from '../publishing-slots.js';
import {videoInput,createVideoUploadHandler} from '../video-upload.js';

test('six four-hour core slots are allocated first, then the six two-hour gaps, then the next day',()=>{
  const occupied=new Map(),now=new Date('2026-11-30T10:00:00Z'),times=[];
  for(let i=0;i<13;i++){const slot=nextSlot(occupied,{now,startDate:'2026-12-01'});times.push(slot.date+' '+slot.time);occupied.set(slot.key,true);}
  assert.deepEqual(times,['2026-12-01 00:00','2026-12-01 04:00','2026-12-01 08:00','2026-12-01 12:00','2026-12-01 16:00','2026-12-01 20:00','2026-12-01 02:00','2026-12-01 06:00','2026-12-01 10:00','2026-12-01 14:00','2026-12-01 18:00','2026-12-01 22:00','2026-12-02 00:00']);
});
test('Cyprus slots stay on local wall time across DST and manual times occupy their two-hour cell',()=>{
  const now=new Date('2027-01-01');
  for(const date of ['2027-03-28','2027-10-31']){const slots=daySlots(date,now);assert.equal(slots.length,12);assert.equal(new Set(slots.map(s=>s.publishAt)).size,12);assert.ok(slots.every(s=>s.available));}
  assert.equal(slotKey('2026-12-01T15:30:00Z'),'2026-12-01T16');
  const past=nextSlot(new Map(),{now:new Date('2026-12-01T18:00:00Z'),startDate:'2026-12-01'});
  assert.equal(past.time,'22:00');
});

class TestPool {
  constructor(){this.db=new PGlite();}
  async query(sql,params=[]){if(sql.startsWith('CREATE TABLE')){await this.db.exec(sql);return {rows:[],rowCount:0};}const result=await this.db.query(sql,params);return {...result,rowCount:result.affectedRows??result.rows.length};}
  end(){return this.db.close();}
}
for(const engine of ['sqlite','postgres'])test(engine+': concurrent upload budgets, slot reservations, safe refunds and restart persistence',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'itt-slots-'));const previous=process.env.DATABASE_URL;
  let db;
  try{
    if(engine==='postgres')process.env.DATABASE_URL='postgresql://fixture';else delete process.env.DATABASE_URL;
    db=await openDatabase(dir,TestPool);
    await db.exec('CREATE TABLE scheduled_videos(id INTEGER PRIMARY KEY,video_id TEXT,title TEXT,publish_at TEXT,status TEXT);');
    const clock=()=>new Date('2026-11-30T12:00:00Z');
    let allocator=await createUploadAllocation(db,{clock});
    await db.run('INSERT INTO agent_key_budgets(key_id,upload_limit) VALUES(?,?)',['key1',2]);
    const req={agentKey:{id:'key1'},body:{autoSchedule:'true'}},a=videoInput({title:'A'}),b=videoInput({title:'B'});
    const claims=await Promise.allSettled([allocator.reserve(req,a),allocator.reserve(req,b),allocator.reserve(req,videoInput({title:'Over limit'}))]);
    assert.equal(claims.filter(r=>r.status==='fulfilled').length,2);assert.equal(claims.find(r=>r.status==='rejected').reason.status,429);
    assert.notEqual(a.status.publishAt,b.status.publishAt);
    assert.equal((await db.get('SELECT uploads_used FROM agent_key_budgets WHERE key_id=?',['key1'])).uploads_used,2);
    const successes=claims.filter(r=>r.status==='fulfilled');
    await successes[0].value.complete('video_a');await successes[1].value.fail(false);
    assert.equal((await db.get('SELECT uploads_used FROM agent_key_budgets WHERE key_id=?',['key1'])).uploads_used,1);
    allocator=await createUploadAllocation(db,{clock});
    const preview=await allocator.preview();assert.equal(preview.days[0].date,'2026-12-01');assert.equal(preview.days[0].scheduled,1);assert.equal(preview.days[0].missing,5);
    const retry=await allocator.reserve(req,videoInput({title:'Retry'}));await retry.fail(true);
    assert.equal((await allocator.preview()).days[0].slots.filter(s=>s.booking?.state==='uncertain').length,1);
    await assert.rejects(allocator.reserve(req,videoInput({title:'Over limit'})),e=>e.status===429);
    const privateClaim=await allocator.reserve({body:{}},videoInput({title:'Admin private upload'}));await privateClaim.complete('private');
    const oldSlot=await db.all('SELECT publish_at FROM publishing_slots');
    await assert.rejects(allocator.reserve({body:{}},videoInput({title:'Collision',scheduledAt:oldSlot[0].publish_at},clock())),e=>e.status===409);
    // Different keys still compete for the same shared publishing queue.
    await db.run('INSERT INTO agent_key_budgets(key_id,upload_limit) VALUES(?,?)',['key2',6]);
    const c=videoInput({title:'Key two'});const other=await allocator.reserve({agentKey:{id:'key2'},body:{autoSchedule:'true'}},c);assert.ok(!oldSlot.some(s=>s.publish_at===c.status.publishAt));await other.complete('other');
  }finally{if(previous===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=previous;await db?.close();await rm(dir,{recursive:true,force:true});}
});
