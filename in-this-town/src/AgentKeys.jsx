import React, {useEffect, useState} from 'react';
import {KeyRound} from 'lucide-react';

export default function AgentKeys({token}){
  const [keys,setKeys]=useState([]),[name,setName]=useState('Claude Code'),[created,setCreated]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  async function request(path,body){const response=await fetch('/api/admin/agent-keys'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json();if(!response.ok)throw Error(data.error||'Could not update API keys.');return data;}
  async function refresh(){try{setKeys(await request(''));}catch(error){setMessage(error.message);}}
  useEffect(()=>{refresh();},[token]);
  async function create(event){event.preventDefault();setBusy(true);setMessage('');try{setCreated(await request('',{name}));await refresh();}catch(error){setMessage(error.message);}finally{setBusy(false);}}
  async function revoke(key){if(!confirm(`Revoke the API key “${key.name}”? Claude will stop connecting with that key.`))return;try{await request('/'+key.id+'/revoke',{});if(created?.id===key.id)setCreated(null);await refresh();}catch(error){setMessage(error.message);}}
  async function copy(){try{await navigator.clipboard.writeText(created.key);setMessage('Key copied. Store it privately with the Claude Code upload helper.');}catch{setMessage('Select and copy the key from the field above.');}}
  return <section className="panel agent-keys"><div className="agent-keys-heading"><KeyRound size={22}/><div><h3>Claude Code private API key</h3><p>Allow Claude Code to upload approved MP4 files and read Analytics. Google channel authorization stays on this server.</p></div></div>
    <form className="agent-key-form" onSubmit={create}><label>Key name<input value={name} maxLength={60} onChange={event=>setName(event.target.value)} required/></label><button className="secondary" disabled={busy||!!created}>{busy?'Creating…':'Create Claude Code key'}</button></form>
    {created&&<div className="agent-key-created"><b>Copy this key now—it is shown only once.</b><input aria-label="New private API key" readOnly value={created.key} onFocus={event=>event.target.select()}/><div><button className="secondary" onClick={copy}>Copy key</button><button className="secondary" onClick={()=>{setCreated(null);setMessage('');}}>I saved the key</button></div></div>}
    {message&&<p className="notice" role="status">{message}</p>}
    <div className="agent-key-list">{keys.map(key=><div key={key.id}><div><b>{key.name}</b><small>{key.prefix}… · {key.revokedAt?'Revoked':key.lastUsedAt?'Last used '+new Date(key.lastUsedAt).toLocaleString('en-GB',{timeZone:'Asia/Nicosia'}):'Not used yet'}</small></div>{!key.revokedAt&&<button className="secondary" onClick={()=>revoke(key)}>Revoke</button>}</div>)}</div>
    <p className="fine-print">In your project folder, run <code>node scripts/studio-agent.js configure</code> and paste the key when asked. Then Claude Code can use <code>node scripts/studio-agent.js status</code> or upload an approved video. The key does not grant access to user management or Google credentials.</p>
  </section>;
}
