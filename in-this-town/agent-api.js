import crypto from 'node:crypto';

const hash = key => crypto.createHash('sha256').update(key).digest('hex');

export async function registerAgentApi(app, {db, adminAuth, upload, uploadHandler, analyticsHandler, connected}) {
  await db.exec(`CREATE TABLE IF NOT EXISTS agent_keys(id TEXT PRIMARY KEY,name TEXT NOT NULL,key_hash TEXT UNIQUE NOT NULL,key_prefix TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,last_used_at TEXT,revoked_at TEXT);`);
  const noStore = (req,res,next) => {res.set('Cache-Control','no-store');next();};
  app.use('/api/agent', noStore);
  app.use('/api/admin/agent-keys', noStore);

  app.get('/api/admin/agent-keys', ...adminAuth, async(req,res) => {
    res.json(await db.all('SELECT id,name,key_prefix AS "prefix",created_at AS "createdAt",last_used_at AS "lastUsedAt",revoked_at AS "revokedAt" FROM agent_keys ORDER BY created_at DESC'));
  });
  app.post('/api/admin/agent-keys', ...adminAuth, async(req,res) => {
    const name=String(req.body.name||'Claude Code').trim().slice(0,60);
    if(!name)return res.status(400).json({error:'Give this key a name.'});
    const active=await db.get('SELECT CAST(COUNT(*) AS INTEGER) n FROM agent_keys WHERE revoked_at IS NULL');
    if(active.n>=20)return res.status(400).json({error:'Revoke an unused key before creating another.'});
    const key='itt_live_'+crypto.randomBytes(32).toString('base64url');
    const id=crypto.randomUUID();const prefix=key.slice(0,16);
    await db.run('INSERT INTO agent_keys(id,name,key_hash,key_prefix) VALUES(?,?,?,?)',[id,name,hash(key),prefix]);
    res.status(201).json({id,name,prefix,key,message:'Copy this key now. It is shown only once.'});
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
    const stored=await db.get('SELECT id,name FROM agent_keys WHERE key_hash=? AND revoked_at IS NULL',[hash(key)]);
    if(!stored)return res.status(401).json({error:'This studio API key is invalid or revoked.'});
    req.agentKey=stored;
    await db.run('UPDATE agent_keys SET last_used_at=? WHERE id=?',[new Date().toISOString(),stored.id]);
    next();
  }
  app.get('/api/agent/status',agentAuth,async(req,res)=>res.json({ok:true,keyName:req.agentKey.name,youtubeConnected:await connected(),capabilities:['private_upload','scheduled_upload','analytics_read','schedule_read']}));
  app.get('/api/agent/analytics',agentAuth,analyticsHandler);
  app.get('/api/agent/scheduled',agentAuth,async(req,res)=>res.json(await db.all('SELECT video_id AS "videoId",title,publish_at AS "publishAt",status FROM scheduled_videos ORDER BY publish_at')));
  app.post('/api/agent/upload',agentAuth,upload.single('video'),uploadHandler);
}
