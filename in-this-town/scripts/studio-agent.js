import {openAsBlob, existsSync, readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {homedir} from 'node:os';
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';

const args=process.argv.slice(2);
const command=args.shift();
const configDir=path.join(homedir(),'.in-this-town');
const configFile=path.join(configDir,'credentials.json');
const option=(flag,fallback='')=>{const index=args.indexOf(flag);return index<0?fallback:args[index+1]||'';};
function serverUrl(value){const url=new URL(value);if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw Error('Use HTTPS for a remote studio.');if(url.username||url.password||url.search||url.hash||url.pathname!=='/')throw Error('Use only the studio origin, for example https://town.d1ha.com.');return url.origin;}
function config(){const saved=existsSync(configFile)?JSON.parse(readFileSync(configFile,'utf8')):{};const key=process.env.ITT_API_KEY||saved.key;if(!/^itt_live_[A-Za-z0-9_-]{43}$/.test(key||''))throw Error('Run node scripts/studio-agent.js configure first. Use a studio key from Settings, not a Google or Anthropic key.');return {url:serverUrl(process.env.ITT_BASE_URL||saved.url||'https://town.d1ha.com'),key};}
async function request(settings,route,body){const response=await fetch(settings.url+'/api/agent/'+route,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+settings.key},...(body?{body}:{}),signal:AbortSignal.timeout(body?30*60*1000:30000)});let data;try{data=await response.json();}catch{throw Error('The server did not return an API response. Check the studio URL.');}if(!response.ok)throw Error(data.error||'The studio request failed ('+response.status+').');return data;}
async function configure(){
  const url=serverUrl(option('--url','https://town.d1ha.com'));
  let key=process.env.ITT_API_KEY;
  if(!key){if(!process.stdin.isTTY)throw Error('Set ITT_API_KEY or run configure in an interactive terminal.');const muted=new Writable({write(chunk,encoding,done){done();}});const prompt=createInterface({input:process.stdin,output:muted,terminal:true});try{process.stdout.write('Paste the studio private API key (input hidden): ');key=(await prompt.question('')).trim();process.stdout.write('\n');}finally{prompt.close();}}
  if(!/^itt_live_[A-Za-z0-9_-]{43}$/.test(key||''))throw Error('Use the itt_live_ key created in your studio Settings.');
  await request({url,key},'status');
  mkdirSync(configDir,{recursive:true,mode:0o700});writeFileSync(configFile,JSON.stringify({url,key},null,2)+'\n',{mode:0o600});
  console.log('Connected. Private credentials saved outside the project folder.');
}
async function run(){
  if(!command||['help','--help','-h'].includes(command)){console.log(`In This Town — Claude Code upload helper\n\nnode scripts/studio-agent.js configure [--url https://town.d1ha.com]\nnode scripts/studio-agent.js status\nnode scripts/studio-agent.js analytics [--days 28]\nnode scripts/studio-agent.js scheduled\nnode scripts/studio-agent.js slots\nnode scripts/studio-agent.js upload "C:/path/video.mp4" --title "Video title" --approved [--auto-schedule | --publish-at "2026-12-01T17:30:00+02:00"] [--description "Description"] [--tags "roblox,shorts"] [--made-for-kids true|false]\n\nUploads stay private unless --auto-schedule or a future --publish-at time is provided. Automatic scheduling starts tomorrow in Cyprus: six core slots every four hours, then two-hour gaps (12 per day). Use --approved only after the owner approves this video and its details. No API key is printed.`);return;}
  if(command==='configure'){await configure();return;}
  const settings=config();
  if(command==='status'||command==='scheduled'||command==='slots'){console.log(JSON.stringify(await request(settings,command),null,2));return;}
  if(command==='analytics'){console.log(JSON.stringify(await request(settings,'analytics?days='+encodeURIComponent(option('--days','28'))),null,2));return;}
  if(command!=='upload')throw Error('Unknown command. Run with --help.');
  if(!args.includes('--approved'))throw Error('Get the owner’s approval for this video and its details, then add --approved.');
  const file=args[0];if(!file||file.startsWith('--'))throw Error('Provide the path to an MP4 file.');
  if(!file.toLowerCase().endsWith('.mp4'))throw Error('Choose an MP4 file.');
  const title=option('--title');if(!title.trim())throw Error('Provide --title.');
  const form=new FormData();form.set('video',await openAsBlob(path.resolve(file),{type:'video/mp4'}),path.basename(file));form.set('title',title);form.set('approved','true');form.set('description',option('--description'));form.set('tags',option('--tags'));form.set('madeForKids',option('--made-for-kids','false'));
  const publishAt=option('--publish-at');if(publishAt)form.set('scheduledAt',publishAt);
  if(args.includes('--auto-schedule')){if(publishAt)throw Error('Choose --auto-schedule or --publish-at, not both.');form.set('autoSchedule','true');}
  console.log(JSON.stringify(await request(settings,'upload',form),null,2));
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});
