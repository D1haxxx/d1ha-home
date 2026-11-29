import {randomBytes} from 'node:crypto';
import {existsSync,writeFileSync} from 'node:fs';
const path='.env';
if(existsSync(path)){console.log('.env already exists; leaving it unchanged.');process.exit(0)}
const secret=()=>randomBytes(48).toString('base64url');
const content=[
  'PORT=3001',
  `SESSION_SECRET=${secret()}`,
  `AUTH_SECRET=${secret()}`,
  'ANTHROPIC_API_KEY=',
  'OPENAI_API_KEY=',
  'GOOGLE_CLIENT_ID=',
  'GOOGLE_CLIENT_SECRET=',
  'GOOGLE_REDIRECT_URI=http://localhost:3001/api/youtube/callback',
  ''
].join('\n');
writeFileSync(path,content,{mode:0o600,flag:'wx'});
console.log('Created private .env with random session and auth secrets. Local browser setup does not need SETUP_KEY.');
console.log('Add API keys later in this .env if you want Claude, ChatGPT API or YouTube integration.');
