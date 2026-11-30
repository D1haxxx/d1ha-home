import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,access} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {videoInput,createVideoUploadHandler} from '../video-upload.js';

test('API uploads are private by default; scheduling needs an explicit future zoned time',()=>{
  const input=videoInput({title:'Approved fixture',madeForKids:'true'});
  assert.equal(input.status.privacyStatus,'private');
  assert.equal(input.status.publishAt,undefined);
  assert.equal(input.status.selfDeclaredMadeForKids,true);
  assert.equal(videoInput({title:'Fixture',scheduledAt:'2030-01-01T17:30:00+02:00'},new Date('2026-01-01')).status.publishAt,'2030-01-01T15:30:00.000Z');
  assert.throws(()=>videoInput({title:'Fixture',privacyStatus:'public'}));
  assert.throws(()=>videoInput({title:'Fixture',scheduledAt:'2020-01-01T12:00:00Z'}));
  assert.throws(()=>videoInput({title:'Fixture',scheduledAt:'2030-01-01T12:00:00'}));
  assert.throws(()=>videoInput({title:'Fixture',scheduledAt:'2030-01-01T12:00:00Z',autoSchedule:'true'}));
  assert.throws(()=>videoInput({title:'Fixture',autoSchedule:'sometimes'}));
});

for(const [code,uncertain] of [[403,false],['ECONNRESET',true]])test(`provider failure ${code} ${uncertain?'retains':'releases'} quota and slot`,async()=>{
  const file=await fixture(),res=response();let result;
  const handler=createVideoUploadHandler({authorize:async()=>({}),reserveUpload:async()=>({fail:async value=>{result=value;},complete:()=>{throw Error('Must not complete a rejected upload');}}),uploadVideo:async()=>{throw Object.assign(Error('Fixture provider failure'),{code});}});
  await handler({body:{title:'Fixture',approved:'true'},file:{path:file}},res);
  assert.equal(result,uncertain);assert.equal(res.body.uncertain,uncertain);await assert.rejects(access(file));
});

test('automatic upload uses its reserved time and finalizes quota after YouTube confirms',async()=>{
  const file=await fixture(),res=response();let completed=false;
  const handler=createVideoUploadHandler({authorize:async()=>({}),reserveUpload:async(req,input)=>{assert.equal(req.body.autoSchedule,'true');input.status.publishAt='2030-01-01T22:00:00.000Z';return {complete:async id=>{assert.equal(id,'auto_fixture');completed=true;}};},uploadVideo:async(client,input,stream)=>{assert.equal(input.status.publishAt,'2030-01-01T22:00:00.000Z');for await(const chunk of stream){}return {id:'auto_fixture'};},saveScheduled:async()=>{}});
  await handler({body:{title:'Fixture',approved:'true',autoSchedule:'true'},file:{path:file}},res);
  assert.equal(res.code,201);assert.equal(res.body.publishAt,'2030-01-01T22:00:00.000Z');assert.ok(completed);await assert.rejects(access(file));
});
async function fixture(){const dir=await mkdtemp(path.join(tmpdir(),'itt-upload-'));const file=path.join(dir,'fixture.mp4');await writeFile(file,'test fixture; never sent to YouTube');return file;}
const response=()=>({code:200,body:null,status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
test('unapproved uploads never contact YouTube and remove temporary files',async()=>{
  const file=await fixture();const res=response();
  const handler=createVideoUploadHandler({authorize:()=>{throw Error('Must not authorize an unapproved upload');}});
  await handler({body:{title:'Fixture'},file:{path:file}},res);
  assert.equal(res.code,403);await assert.rejects(access(file));
});
test('approved private uploads stream the video, return its ID and clean up',async()=>{
  const file=await fixture();const res=response();let received='';
  const handler=createVideoUploadHandler({authorize:async()=>({}),uploadVideo:async(client,input,stream)=>{for await(const chunk of stream)received+=chunk;assert.equal(input.status.publishAt,undefined);return {id:'fixture_id'};},saveScheduled:()=>{throw Error('A private upload must not create a schedule');}});
  await handler({body:{title:'Fixture',approved:'true'},file:{path:file}},res);
  assert.equal(res.code,201);assert.equal(res.body.videoId,'fixture_id');assert.equal(res.body.status,'uploaded');assert.equal(res.body.publishAt,null);assert.ok(received.includes('never sent to YouTube'));await assert.rejects(access(file));
});
test('a scheduled upload saves the schedule and uses the same shared handler',async()=>{
  const file=await fixture();const res=response();let saved;
  const handler=createVideoUploadHandler({authorize:async()=>({}),uploadVideo:async(client,input,stream)=>{for await(const chunk of stream){}return {id:'scheduled_fixture'};},saveScheduled:async record=>{saved=record;}});
  await handler({body:{title:'Fixture',approved:'true',scheduledAt:'2030-01-01T17:30:00+02:00'},file:{path:file}},res);
  assert.equal(res.code,201);assert.equal(res.body.status,'scheduled');assert.equal(saved.publishAt,'2030-01-01T15:30:00.000Z');await assert.rejects(access(file));
});
