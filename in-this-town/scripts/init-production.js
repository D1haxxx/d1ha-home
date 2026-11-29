import {randomBytes} from 'node:crypto';
import {writeFileSync,existsSync} from 'node:fs';
const file='.env.coolify';
if(existsSync(file)){console.log(file+' already exists; leaving it unchanged.');process.exit(0)}
const secret=()=>randomBytes(48).toString('base64url');
writeFileSync(file,[
'NODE_ENV=production','PORT=8000','DATABASE_URL=','DATA_DIR=/app/data',
'SESSION_SECRET='+secret(),'AUTH_SECRET='+secret(),'SETUP_KEY='+secret(),
'GOOGLE_CLIENT_ID=','GOOGLE_CLIENT_SECRET=',
'GOOGLE_REDIRECT_URI=https://town.d1ha.com/api/youtube/callback',
'OPENAI_API_KEY=','OPENAI_MODEL=gpt-5-mini','ANTHROPIC_API_KEY=',''
].join('\n'),{flag:'wx',mode:0o600});
console.log('Created private .env.coolify. Copy its values into Coolify; keep it out of Git and chat.');
