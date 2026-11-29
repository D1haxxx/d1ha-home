// Match Cyprus wall time against both seasonal offsets. Reject skipped or ambiguous clock-change times.
export function cyprusSchedule(date,time){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(time))return null;
  const wall=Date.parse(date+'T'+time+':00Z');
  if(!Number.isFinite(wall))return null;
  const formatter=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Nicosia',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const matches=[2,3].map(offset=>new Date(wall-offset*3600000)).filter(value=>{
    const parts=Object.fromEntries(formatter.formatToParts(value).map(p=>[p.type,p.value]));
    return parts.year+'-'+parts.month+'-'+parts.day===date&&parts.hour+':'+parts.minute===time;
  });
  return matches.length===1?matches[0]:null;
}
