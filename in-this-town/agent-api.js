import crypto from 'node:crypto';

const hash = key => crypto.createHash('sha256').update(key).digest('hex');

export async function registerAgentApi(app, {db, adminAuth, upload, uploadHandler, analyticsHandler, connected,previewSlots}) {
  await db.exec(`CREATE TABLE IF NOT EXISTS agent_keys(id TEXT PRIMARY KEY,name TEXT NOT NULL,key_hash TEXT UNIQUE NOT NULL,key_prefix TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,last_used_at TEXT,revoked_at TEXT);`);
  const noStore = (req,res,next) => {res.set('Cache-Control','no-store');next();};
  app.use('/api/agent', noStore);
  app.use('/api/admin/agent-keys', noStore);

  app.get('/api/admin/agent-keys', ...adminAuth, async(req,res) => {
    res.json(await db.all('SELECT k.id,k.name,k.key_prefix AS "prefix",k.created_at AS "createdAt",k.last_used_at AS "lastUsedAt",k.revoked_at AS "revokedAt",b.upload_limit AS "uploadLimit",b.uploads_used AS "uploadsUsed",b.uploads_completed AS "uploadsCompleted" FROM agent_keys k LEFT JOIN agent_key_budgets b ON k.id=b.key_id ORDER BY k.created_at DESC'));
  });
  app.post('/api/admin/agent-keys', ...adminAuth, async(req,res) => {
    const name=String(req.body.name||'Claude Code').trim().slice(0,60);
    if(!name)return res.status(400).json({error:'Give this key a name.'});
    const uploadLimit=req.body.uploadLimit===undefined?6:req.body.uploadLimit;
    if(typeof uploadLimit!=='number'||!Number.isInteger(uploadLimit)||uploadLimit<1||uploadLimit>2147483647)return res.status(400).json({error:'Choose a whole-number upload limit from 1 to 2,147,483,647.'});
    const active=await db.get('SELECT CAST(COUNT(*) AS INTEGER) n FROM agent_keys WHERE revoked_at IS NULL');
    if(active.n>=20)return res.status(400).json({error:'Revoke an unused key before creating another.'});
    const key='itt_live_'+crypto.randomBytes(32).toString('base64url');
    const id=crypto.randomUUID();const prefix=key.slice(0,16);
    await db.run('INSERT INTO agent_keys(id,name,key_hash,key_prefix) VALUES(?,?,?,?)',[id,name,hash(key),prefix]);
    try{await db.run('INSERT INTO agent_key_budgets(key_id,upload_limit) VALUES(?,?)',[id,uploadLimit]);}catch(error){await db.run('DELETE FROM agent_keys WHERE id=?',[id]);throw error;}
    res.status(201).json({id,name,prefix,key,uploadLimit,uploadsUsed:0,uploadsCompleted:0,message:'Copy this key now. It is shown only once.'});
  });
  app.post('/api/admin/agent-keys/:id/revoke', ...adminAuth, async(req,res) => {
    const key=await db.get('SELECT id FROM agent_keys WHERE id=?',[req.params.id]);
    if(!key)return res.status(404).json({error:'Key not found.'});
    await db.run('UPDATE agent_keys SET revoked_at=? WHERE id=? AND revoked_at IS NULL',[new Date().toISOString(),req.params.id]);
    res.json({revoked:true});
  });

  async function agentAuth(req,res,next){
    const bearer=String(req.headers.authorization||'');
    const key=bearer.startsWith('Bearer ')?bearer.slice(7):'';
    if(!/^itt_live_[A-Za-z0-9_-]{43}$/.test(key))return res.status(401).json({error:'A valid studio private API key is required.'});
    const stored=await db.get('SELECT k.id,k.name,b.upload_limit AS "uploadLimit",b.uploads_used AS "uploadsUsed",b.uploads_completed AS "uploadsCompleted" FROM agent_keys k LEFT JOIN agent_key_budgets b ON b.key_id=k.id WHERE k.key_hash=? AND k.revoked_at IS NULL',[hash(key)]);
    if(!stored)return res.status(401).json({error:'This studio API key is invalid or revoked.'});
    req.agentKey=stored;
    await db.run('UPDATE agent_keys SET last_used_at=? WHERE id=?',[new Date().toISOString(),stored.id]);
    next();
  }
  app.get('/api/agent/status',agentAuth,async(req,res)=>res.json({ok:true,keyName:req.agentKey.name,uploadLimit:req.agentKey.uploadLimit??null,uploadsUsed:req.agentKey.uploadsUsed??0,uploadsCompleted:req.agentKey.uploadsCompleted??0,uploadsRemaining:req.agentKey.uploadLimit==null?null:Math.max(0,req.agentKey.uploadLimit-req.agentKey.uploadsUsed),youtubeConnected:await connected(),capabilities:['private_upload','scheduled_upload','auto_schedule','analytics_read','schedule_read']}));
  app.get('/api/agent/analytics',agentAuth,analyticsHandler);
  app.get('/api/agent/slots',agentAuth,async(req,res)=>res.json(await previewSlots()));
  app.get('/api/agent/scheduled',agentAuth,async(req,res)=>res.json(await db.all('SELECT video_id AS "videoId",title,publish_at AS "publishAt",status FROM scheduled_videos ORDER BY publish_at')));
  app.post('/api/agent/upload',agentAuth,(req,res,next)=>req.agentKey.uploadLimit!=null&&req.agentKey.uploadsUsed>=req.agentKey.uploadLimit?res.status(429).json({error:'This key has no uploads remaining. Ask the administrator for a new key.'}):next(),upload.single('video'),uploadHandler);
}
