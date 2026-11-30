import {createReadStream} from 'node:fs';
import {unlink} from 'node:fs/promises';
import {youtubeError} from './youtube-analytics.js';

export function videoInput(body, now = new Date()) {
  const title=String(body.title||'').trim().slice(0,100);
  if(!title)throw new Error('Video title required.');
  if(body.autoSchedule!==undefined&&!['true','false',true,false].includes(body.autoSchedule))throw new Error('autoSchedule must be true or false.');
  if((body.autoSchedule===true||body.autoSchedule==='true')&&body.scheduledAt)throw new Error('Choose automatic scheduling or a manual scheduledAt time, not both.');
  if(body.privacyStatus && body.privacyStatus!=='private')throw new Error('Uploads are private. To schedule a public release, supply a future scheduledAt time.');
  let scheduledAt=null;
  if(body.scheduledAt){
    const value=String(body.scheduledAt);
    scheduledAt=new Date(value);
    if(!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)||!Number.isFinite(scheduledAt.getTime())||scheduledAt<=now)throw new Error('scheduledAt must be a future ISO date/time with Z or a timezone offset.');
  }
  if(body.madeForKids!==undefined&&!['true','false',true,false].includes(body.madeForKids))throw new Error('madeForKids must be true or false.');
  return {
    snippet:{title,description:String(body.description||'').slice(0,5000),tags:String(body.tags||'').split(',').map(tag=>tag.trim()).filter(Boolean).slice(0,25),categoryId:'20'},
    status:{privacyStatus:'private',...(scheduledAt?{publishAt:scheduledAt.toISOString()}:{}),selfDeclaredMadeForKids:body.madeForKids===true||body.madeForKids==='true'},
  };
}

export function createVideoUploadHandler({authorize,uploadVideo,saveScheduled,reserveUpload}) {
  return async function uploadHandler(req,res){
    let stream,allocation,externalStarted=false;
    try{
      if(req.body.approved!=='true')return res.status(403).json({error:'The owner must approve this video and its upload details before uploading. Send approved=true after that approval.'});
      if(!req.file)return res.status(400).json({error:'Choose an MP4 video file.'});
      let input;try{input=videoInput(req.body);}catch(error){return res.status(400).json({error:error.message});}
      const client=await authorize();
      allocation=await reserveUpload?.(req,input);
      stream=createReadStream(req.file.path);
      externalStarted=true;
      const response=await uploadVideo(client,input,stream);
      const videoId=response.id;
      if(!videoId)throw new Error('Missing YouTube video ID');
      let recordSaved=true;
      try{await allocation?.complete(videoId);}catch{recordSaved=false;console.error('Video reached YouTube but its upload allocation could not be finalized.');}
      if(input.status.publishAt){try{await saveScheduled({videoId,title:input.snippet.title,publishAt:input.status.publishAt});}catch{recordSaved=false;console.error('Video reached YouTube but schedule history could not be saved.');}}
      res.status(201).json({videoId,title:input.snippet.title,privacyStatus:'private',publishAt:input.status.publishAt||null,status:input.status.publishAt?'scheduled':'uploaded',recordSaved,url:'https://www.youtube.com/watch?v='+encodeURIComponent(videoId),...(!recordSaved?{warning:'The video reached YouTube, but local schedule history could not be saved. Check YouTube Studio; do not upload it again.'}:{})});
    }catch(error){
      const status=Number(error.response?.status||error.code);
      const uncertain=externalStarted&&!(status>=400&&status<500);
      try{await allocation?.fail(uncertain);}catch{console.error('Could not release the upload allocation.');}
      const result=youtubeError(error);res.status(result.status).json({...result,uncertain,error:result.status===502?'YouTube upload could not be confirmed. Check YouTube Studio before retrying.':result.error});
    }
    finally{
      if(stream&&!stream.closed)await new Promise(resolve=>{stream.once('close',resolve);stream.destroy();});
      if(req.file)await unlink(req.file.path).catch(()=>{});
    }
  };
}
