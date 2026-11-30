import React,{useEffect,useState,useRef} from 'react';
import {Upload,CalendarDays,Clock3,Check,X,Youtube} from 'lucide-react';
import {cyprusSchedule} from './schedule.js';

const labelTime=value=>new Date(value).toLocaleString('en-GB',{timeZone:'Asia/Nicosia',dateStyle:'medium',timeStyle:'short'});
export default function UploadStudio({token,connected,onSettings,onQueue}) {
  const [videos,setVideos]=useState([]),[mode,setMode]=useState('auto'),[date,setDate]=useState(''),[time,setTime]=useState('12:00');
  const [description,setDescription]=useState(''),[tags,setTags]=useState(''),[kids,setKids]=useState(false),[approved,setApproved]=useState(false);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[preview,setPreview]=useState(null);
  const fileInput=useRef(null);
  async function refresh(){try{const r=await fetch('/api/youtube/slots',{headers:{Authorization:'Bearer '+token}});if(r.ok)setPreview(await r.json());}catch{}}
  useEffect(()=>{refresh();},[token]);
  function addFiles(files){const added=Array.from(files).map(file=>({id:crypto.randomUUID(),file,title:file.name.replace(/\.mp4$/i,''),state:'ready'}));if(added.some(v=>!v.file.name.toLowerCase().endsWith('.mp4')||v.file.size>1024**3)){setMessage('Choose MP4 files up to 1 GB each.');return;}setVideos(old=>[...old,...added]);setApproved(false);setMessage('');}
  function update(id,change){setVideos(old=>old.map(v=>v.id===id?{...v,...change}:v));}
  const pending=videos.filter(v=>['ready','failed'].includes(v.state));
  const uncertain=videos.some(v=>v.state==='uncertain');
  async function submit(event) {
    event.preventDefault();setMessage('');
    if(!pending.length||!approved||uncertain)return;
    if(mode==='manual'&&pending.length!==1){setMessage('Manual timing supports one video at a time. Use automatic scheduling for a batch.');return;}
    let manual;
    if(mode==='manual'){manual=cyprusSchedule(date,time);if(!manual||manual<=new Date()){setMessage('Choose a valid future Cyprus date and time.');return;}}
    setBusy(true);let successes=0,warning='';
    for(const video of pending) {
      update(video.id,{state:'uploading',error:''});
      const body=new FormData();body.set('video',video.file);body.set('title',video.title.trim());body.set('description',description);body.set('tags',tags);body.set('madeForKids',String(kids));body.set('approved','true');
      if(mode==='auto')body.set('autoSchedule','true');if(manual)body.set('scheduledAt',manual.toISOString());
      try{
        const r=await fetch('/api/youtube/upload',{method:'POST',headers:{Authorization:'Bearer '+token},body});
        let d;try{d=await r.json();}catch{update(video.id,{state:'uncertain',error:'The upload result could not be read. Check YouTube Studio before retrying.'});break;}
        if(!r.ok){update(video.id,{state:d.uncertain?'uncertain':'failed',error:d.error||'Upload failed.'});break;}
        update(video.id,{state:'done',result:d});successes++;
        if(d.warning){warning=d.warning;break;}
      }catch{update(video.id,{state:'uncertain',error:'The connection ended before the upload could be confirmed. Check YouTube Studio before retrying.'});break;}
    }
    setBusy(false);setApproved(false);await refresh();
    if(warning)setMessage(warning);else if(successes)setMessage(`${successes} video${successes===1?'':'s'} uploaded. Check the receipts below for publishing times.`);
  }
  return <section className="upload-studio"><header className="page-title"><div><div className="eyebrow muted">READY WHEN YOUR VIDEOS ARE</div><h1>Upload your next batch</h1><p>Add finished MP4s. We’ll give each one its own publishing slot.</p></div><button className="secondary" onClick={onQueue} disabled={busy}><CalendarDays size={16}/> View queue</button></header>
    {!connected&&<div className="notice">Connect the channel you want to publish to first. <button className="secondary" onClick={onSettings}>Open Settings</button></div>}
    <div className="batch-layout"><form className="panel batch-form" onSubmit={submit}>
      <div className="batch-drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!busy)addFiles(e.dataTransfer.files);}}><Upload size={28}/><h2>Drop your videos here</h2><p>MP4 · up to 1 GB per file · add several at once</p><button type="button" className="secondary" disabled={busy} onClick={()=>fileInput.current.click()}>Choose videos</button><input ref={fileInput} type="file" multiple accept="video/mp4,.mp4" aria-label="Choose MP4 videos" onChange={e=>{addFiles(e.target.files);e.target.value='';}} hidden/></div>
      <div className="batch-files" aria-live="polite">{videos.map((video,i)=><article className={'batch-file '+video.state} key={video.id}><div className="file-number">{video.state==='done'?<Check size={16}/>:i+1}</div><div className="file-details"><span>{video.file.name} · {(video.file.size/1024/1024).toFixed(1)} MB</span><label>Video title<input maxLength="100" required disabled={busy||video.state==='done'||video.state==='uncertain'} value={video.title} onChange={e=>{update(video.id,{title:e.target.value});setApproved(false);}}/></label>{video.state==='uploading'&&<p role="status">Uploading to YouTube…</p>}{video.result&&<p><a href={video.result.url} target="_blank" rel="noreferrer">{video.result.publishAt?'Scheduled · '+labelTime(video.result.publishAt):'Uploaded · private'} ↗</a>{!video.result.recordSaved&&' · Check YouTube Studio: local history is incomplete.'}</p>}{video.error&&<p className="error-msg">{video.error}</p>}</div><button type="button" className="icon-btn" disabled={busy} aria-label={`Remove ${video.file.name}`} onClick={()=>{setVideos(old=>old.filter(v=>v.id!==video.id));setApproved(false);}}><X size={16}/></button></article>)}</div>
      <div className="batch-metadata"><label>Description for this batch<textarea value={description} maxLength="5000" disabled={busy} onChange={e=>{setDescription(e.target.value);setApproved(false);}} placeholder="Optional description shared by these videos"/></label><label>Tags<input value={tags} disabled={busy} onChange={e=>{setTags(e.target.value);setApproved(false);}} placeholder="roblox, shorts, story"/></label><label className="checkbox-label"><input type="checkbox" checked={kids} disabled={busy} onChange={e=>{setKids(e.target.checked);setApproved(false);}}/> These videos are made for kids</label></div>
      <fieldset className="timing-picker" disabled={busy}><legend>Publishing</legend>{[['auto','Automatic schedule','Start tomorrow. Six core slots first, then two-hour gaps.'],['manual','Pick a time','Schedule one video at a Cyprus-local time.'],['private','Keep private','Upload for review without a public release date.']].map(([value,title,note])=><label key={value} className={mode===value?'selected':''}><input type="radio" name="timing" value={value} checked={mode===value} onChange={()=>{setMode(value);setApproved(false);}}/><span><b>{title}</b><small>{note}</small></span></label>)}</fieldset>
      {mode==='manual'&&<div className="schedule-fields"><label>Publish date<input type="date" required value={date} onChange={e=>{setDate(e.target.value);setApproved(false);}}/></label><label>Cyprus time<input type="time" required value={time} onChange={e=>{setTime(e.target.value);setApproved(false);}}/></label></div>}
      <label className="checkbox-label approval"><input type="checkbox" checked={approved} disabled={busy||!pending.length} onChange={e=>setApproved(e.target.checked)}/><span>I approve these {pending.length} video{pending.length===1?'':'s'}, their details and {mode==='auto'?'automatic public publishing times':mode==='manual'?'the selected public publishing time':'private uploads'}.</span></label>
      {uncertain&&<p className="notice">A result is uncertain. Check YouTube Studio before removing that entry and continuing, to avoid duplicate videos.</p>}
      <button className="primary full" disabled={busy||!connected||!approved||!pending.length||uncertain}><Youtube size={16}/>{busy?'Uploading batch…':mode==='private'?`Upload ${pending.length} privately`:`Upload & schedule ${pending.length} video${pending.length===1?'':'s'}`}</button>
      {message&&<p className="notice" role="status">{message}</p>}
    </form><aside className="batch-guide"><section className="panel rhythm-card"><div className="eyebrow">YOUR DAILY RHYTHM</div><h2>Six first.<br/><em>More in the gaps.</em></h2><div className="rhythm-example">{Array.from({length:12},(_,i)=><span className={i%2?'gap':'core'} key={i}><i/>{String(i*2).padStart(2,'0')}</span>)}</div><p><b>Core:</b> 00:00 · 04:00 · 08:00 · 12:00 · 16:00 · 20:00</p><p><b>Extra:</b> 02:00 · 06:00 · 10:00 · 14:00 · 18:00 · 22:00</p><div className="next-upload-slot"><Clock3 size={17}/><div><small>Next automatic slot</small><strong>{preview?.next?labelTime(preview.next.publishAt):'Loading queue…'}</strong></div></div><p>All times are Cyprus local time. Existing slots are skipped. After all 12 slots are filled, the next upload moves to the following day.</p></section><section className="panel batch-help"><h3>A target, filled by your videos</h3><p>Provide at least six videos for each full day you want covered. A two-video key can upload two videos; it cannot fill a six-video day by itself.</p><p>Automatic times are reserved when each upload starts. The preview can change if another upload takes the slot first.</p><p>Videos upload now as private. YouTube handles their scheduled public release after processing.</p></section></aside></div>
  </section>;
}
