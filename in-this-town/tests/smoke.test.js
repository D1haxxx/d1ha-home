import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {cyprusSchedule} from '../src/schedule.js';
const root=fileURLToPath(new URL('../',import.meta.url));
for(const mode of ['local','production'])test(mode+' account and API flows',async()=>{
  const key=randomBytes(32).toString('hex');const data=await mkdtemp(path.join(tmpdir(),'itt-test-'));const port=mode==='local'?3021:3022;
  const child=spawn(process.execPath,[...(mode==='production'?['--import','./tests/postgres-preload.js']:[]),'server.js'],{cwd:root,env:{...process.env,NODE_ENV:mode==='production'?'production':'test',PORT:String(port),DATA_DIR:data,SESSION_SECRET:key,AUTH_SECRET:key,SETUP_KEY:key,DATABASE_URL:mode==='production'?'postgresql://test':''},stdio:'pipe'});
  let log='';child.stderr.on('data',d=>log+=d);
  const request=async(route,body,token)=>{const r=await fetch('http://127.0.0.1:'+port+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()}};
  try{
    let ready=false;for(let i=0;i<100;i++){try{if((await request('/api/health')).status===200){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,100));}assert.ok(ready,log);
    assert.equal((await request('/api/setup/status')).body.needsSetup,true);
    if(mode==='production')assert.equal((await request('/api/setup/admin',{username:'test_admin',password:key,setupKey:'wrong'})).status,403);
    const setup=await request('/api/setup/admin',{username:'test_admin',password:key,setupKey:key});assert.equal(setup.status,201,JSON.stringify(setup.body));const token=setup.body.token;
    assert.equal((await request('/api/setup/status')).body.needsSetup,false);
    assert.equal((await request('/api/auth/me',null,token)).body.user.role,'admin');
    assert.equal((await request('/api/auth/login',{username:'test_admin',password:key})).status,200);
    assert.equal((await request('/api/auth/login',{username:'test_admin',password:'wrong'})).status,401);
    assert.equal((await request('/api/videos')).status,401);
    assert.equal((await request('/api/claude/idea',{prompt:'test'})).status,401);
    assert.equal((await request('/api/chatgpt/idea',{prompt:'test'})).status,401);
    assert.equal((await request('/api/videos',{title:'Test video'},token)).status,201);
    assert.equal((await request('/api/videos',null,token)).body[0].title,'Test video');
    assert.equal((await request('/api/admin/users',{username:'test_member'},token)).status,201);
    assert.equal((await request('/api/leaderboard/submissions',{title:'Test submission'},token)).status,201);
    assert.equal((await request('/api/admin/submissions',null,token)).body.length,1);
    assert.equal((await request('/api/leaderboard')).status,200);
    assert.equal((await request('/api/youtube/scheduled',null,token)).status,200);
    assert.equal((await request('/api/youtube/connect',{},token)).status,503);
    assert.equal((await request('/api/chatgpt/chat',{messages:[{role:'user',content:'test'}]},token)).status,503);
    assert.equal((await fetch('http://127.0.0.1:'+port+'/privacy/')).status,200);
  }finally{child.kill();await new Promise(r=>child.once('exit',r));}
});
test('Cyprus winter, summer and clock changes',()=>{
  assert.equal(cyprusSchedule('2026-12-01','17:30').toISOString(),'2026-12-01T15:30:00.000Z');
  assert.equal(cyprusSchedule('2027-07-01','17:30').toISOString(),'2027-07-01T14:30:00.000Z');
  assert.equal(cyprusSchedule('2027-03-28','03:30'),null);assert.equal(cyprusSchedule('2027-10-31','03:30'),null);
});
