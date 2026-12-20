import {taskSourcePath} from './task-source.js';
import {COUNT_GROUPS} from './panel-counts.js';
const memory=new Set();let disposeActive=()=>{};
const clock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const taskAlarmKey=task=>[task.id,task.due,task.time].join('|');
export function dueTaskAlarms(tasks,now=new Date()){
  const local=clock.format(now).replace(' ','T');
  return tasks.filter(task=>task.remind&&!task.done&&/^\d{4}-\d{2}-\d{2}$/.test(task.due??'')&&/^([01]\d|2[0-3]):[0-5]\d$/.test(task.time??'')&&task.due+'T'+task.time<=local);
}
function play(important=false){
  const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return ()=>{};
  const context=new Audio();
  const notes=important?[[880,0],[880,.35],[660,.7],[880,1.15],[880,1.5],[660,1.85]]:[[880,0],[660,.28]];
  for(const [frequency,start] of notes){const oscillator=context.createOscillator(),gain=context.createGain();oscillator.frequency.value=frequency;gain.gain.setValueAtTime(.0001,context.currentTime+start);gain.gain.exponentialRampToValueAtTime(important?.28:.14,context.currentTime+start+.02);gain.gain.exponentialRampToValueAtTime(.0001,context.currentTime+start+.26);oscillator.connect(gain).connect(context.destination);oscillator.start(context.currentTime+start);oscillator.stop(context.currentTime+start+.28);}
  const close=()=>{void context.close().catch(()=>{});};const timer=setTimeout(close,important?2500:800);return ()=>{clearTimeout(timer);close();};
}
export function mountTaskAlarms(root,{tasks,notify,synthetic=false}){
  disposeActive();if(synthetic)return {check:()=>{},dispose:()=>{}};
  const storageKey='wg-task-reminders-v1';let stopped=false,stopSound=()=>{};
  try{for(const key of JSON.parse(localStorage.getItem(storageKey)||'[]'))if(typeof key==='string'&&key.length<100)memory.add(key);}catch{/* Browser storage is optional. */}
  function check(){
    if(stopped)return;if(!root.isConnected){dispose();return;}
    const candidates=dueTaskAlarms(tasks()).filter(task=>!memory.has(taskAlarmKey(task)));if(!candidates.length)return;
    // A second tab may already have displayed this schedule on this device.
    try{for(const key of JSON.parse(localStorage.getItem(storageKey)||'[]'))if(typeof key==='string')memory.add(key);}catch{/* In-memory fallback. */}
    const due=candidates.filter(task=>!memory.has(taskAlarmKey(task)));if(!due.length)return;
    for(const task of due)memory.add(taskAlarmKey(task));while(memory.size>500)memory.delete(memory.values().next().value);
    try{localStorage.setItem(storageKey,JSON.stringify([...memory]));}catch{/* The reminder stays visible without storage. */}
    try{stopSound();stopSound=play(due.some(task=>task.important));}catch{/* Sound depends on browser permission and activity. */}
    notify(due.length===1?'Aufgabe fällig: '+due[0].title+(due[0].wg?' · '+due[0].wg:''):'Aufgaben fällig: '+due.slice(0,2).map(task=>task.title).join(' · ')+(due.length>2?' und '+(due.length-2)+' weitere':''),{href:(due.length===1&&taskSourcePath(due[0]))||'/#tasks'});
  }
  const timer=setInterval(check,1000);timer.unref?.();
  function dispose(){if(stopped)return;stopped=true;clearInterval(timer);stopSound();}
  disposeActive=dispose;return {check,dispose};
}

export function mountPanelTaskAlarms(root,{api,enabled,notify}){
  let tasks=[],version=0;
  const alarm=mountTaskAlarms(root,{tasks:()=>enabled()?tasks:[],notify});
  async function reload(){
    const token=++version;
    if(document.hidden||!enabled()){tasks=[];return;}
    try{
      const data=await api('mailbox/task-alarms');
      if(token===version&&enabled()){tasks=data.tasks;alarm.check();}
    }catch{ /* The next visible update retries. */ }
  }
  window.addEventListener('wg-panel-change',event=>{if(event.detail?.groups?.includes('mail'))void reload();});
  window.addEventListener('focus',reload);
  document.addEventListener('visibilitychange',reload);
  const interval=setInterval(reload,60000);interval.unref?.();
  void reload();
}

export const notificationCenter=`<details class="panel-notifications"><summary aria-label="Benachrichtigungen" title="Benachrichtigungen">
<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M6 9a6 6 0 1 1 12 0c0 6 2 6 2 8H4c0-2 2-2 2-8M10 20a3 3 0 0 0 4 0"/></svg>
<span hidden data-notification-count></span></summary><section aria-label="Benachrichtigungen"></section></details>`;

export function panelNoticeRows(orders,events,now=Date.now()){
 const confirmations=[],inquiries=[];
 const recent=at=>Number.isFinite(Date.parse(at))&&Date.parse(at)>=now-30*86400000;
 for(const o of orders){
  if(o.trash?.deletedAt||['blocked','anonymized'].includes(o.recordsRestriction?.status))continue;
  const href='#auftrag='+o.id;
  if(o.status==='Preise prüfen')inquiries.push({label:'Anfrage · '+o.wg,href,at:o.createdAt});
  const add=(at,label)=>{if(recent(at))confirmations.push({at,label:label+' · '+o.wg,href});};
  if(o.acceptance&&!o.acceptance.release&&(!o.acceptance.mode||o.acceptance.mode==='online'))add(o.acceptance.at,o.offer?.amendment?'Nachtrag bestätigt':'Angebot bestätigt');
  for(const kind of ['intake','return']){
   const handover=o.handover?.[kind];
   if(handover?.signature)add(handover.at,'Übergabe erlaubt');
  }
  add(o.appointment?.confirmation?.at,'Termin bestätigt');
 }
 for(const item of events.ratings??[])confirmations.push({at:item.at,stars:item.stars,label:'Bewertung · '+item.wg,href:'#auftrag='+item.id});
 const payments=(events.payments??[]).map(row=>({at:row.at,amount:row.amount,currency:row.currency,label:'Geldeingang · '+(row.amount/100).toLocaleString('de-DE',{minimumFractionDigits:2})+' '+row.currency,href:'#finance-bank'}));
 return {inquiries,confirmations,payments};
}

const berlinDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
const dayNumber=value=>Math.floor(Date.parse(value+'T12:00:00Z')/86400000);
const germanDate=value=>value.slice(8,10)+'.'+value.slice(5,7)+'.'+value.slice(0,4);
const BUCKETS=[['today','Heute'],['yesterday','Gestern'],['week','Diese Woche'],['older','Älter']];

/**
 * Sortiert den Verlauf nach Tag (Heute, Gestern, Diese Woche, Älter). Geldeingänge desselben Tages und derselben
 * Währung werden zu einer Sammelzeile mit Anzahl und Gesamtbetrag zusammengefasst.
 */
export function groupNoticeRows(rows,now=Date.now()){
  const today=dayNumber(berlinDay.format(new Date(now)));
  const merged=new Map(),single=[];
  for(const row of rows){
    const time=Date.parse(row.at);if(!Number.isFinite(time))continue;
    const day=berlinDay.format(new Date(time));
    if(!Number.isSafeInteger(row.amount)||typeof row.currency!=='string'){single.push({...row,day});continue;}
    const key=day+'|'+row.currency,entry=merged.get(key)??{day,at:row.at,href:row.href,currency:row.currency,count:0,amount:0};
    entry.count++;entry.amount+=row.amount;if(Date.parse(row.at)>Date.parse(entry.at))entry.at=row.at;merged.set(key,entry);
  }
  const collapsed=[...merged.values()].map(entry=>({at:entry.at,day:entry.day,href:entry.href,
    label:'Geldeingänge · '+entry.count+(entry.count===1?' Zahlung · ':' Zahlungen · ')+(entry.amount/100).toLocaleString('de-DE',{minimumFractionDigits:2})+' '+entry.currency+' · '+germanDate(entry.day)}));
  const result=new Map(BUCKETS.map(([id,label])=>[id,{id,label,rows:[]}]));
  for(const row of [...collapsed,...single].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))){
    const age=today-dayNumber(row.day);
    result.get(age<=0?'today':age===1?'yesterday':age<=7?'week':'older').rows.push(row);
  }
  return BUCKETS.map(([id])=>result.get(id)).filter(bucket=>bucket.rows.length);
}


/**
 * Glocke. Alle Zahlen stammen aus dem gemeinsamen Zählerspeicher (counts), derselben Quelle wie Startseite,
 * Leiste und Tab-Titel. Der Verlauf darunter ist Information und fließt nicht in die Zahl ein.
 */
export function panelNotices({api,model,counts}){
 let events={},failed=false,request=0;
 function draw(){
  const target=document.querySelector('.panel-notifications');if(!target)return;
  const {synthetic,orders}=model();
  const {inquiries,confirmations,payments}=panelNoticeRows(orders,synthetic?{}:events);
  const snapshot=counts.get(),readAt=snapshot.readAt,known=snapshot.values!==null;
  const section=target.querySelector('section'),counter=target.querySelector('[data-notification-count]');
  counter.hidden=!counts.visible('total');
  counter.textContent=snapshot.values&&snapshot.values.total>99?'99+':counts.text('total');
  const heading=document.createElement('strong');heading.textContent='Benachrichtigungen';section.replaceChildren(heading);
  const link=(text,href,count,{stars=0,unread=false,group=''}={})=>{
   const a=document.createElement('a');a.textContent=text;a.href=href;a.onclick=()=>{target.open=false;};
   if(group)a.dataset.notificationGroup=group;
   if(unread){a.dataset.unread='true';const mark=document.createElement('small');mark.textContent='neu';a.append(mark);}
   if(count!==undefined){const n=document.createElement('strong');n.textContent=String(count);a.append(n);}
   if(stars){const rating=document.createElement('span');rating.className='google-stars';rating.textContent='★'.repeat(stars);a.append(rating);}
   section.append(a);
  };
  if(snapshot.status==='error'){
   const notice=document.createElement('p');notice.setAttribute('role','status');notice.textContent='Zähler konnten nicht geladen werden. ';
   const retry=document.createElement('button');retry.type='button';retry.textContent='Erneut versuchen';retry.onclick=()=>void counts.refresh();
   notice.append(retry);section.append(notice);
  }
  for(const {id,label,view} of COUNT_GROUPS)link(label,'#'+view,counts.text(id),{group:id});
  if(failed&&!synthetic){const notice=document.createElement('p');notice.textContent='Zahlungen und Bewertungen werden erneut geprüft.';section.append(notice);}
  const history=groupNoticeRows([...payments,...confirmations,...inquiries]);
  let unread=0;
  for(const bucket of history){
   const title=document.createElement('strong');title.className='notice-day';title.dataset.noticeDay=bucket.id;title.textContent=bucket.label;section.append(title);
   for(const row of bucket.rows.slice(0,20)){const isNew=known&&Date.parse(row.at)>readAt;if(isNew)unread++;link(row.label,row.href,undefined,{stars:row.stars,unread:isNew});}
  }
  if(!synthetic&&unread){
   const seen=document.createElement('button');seen.type='button';seen.textContent='Verlauf als gelesen markieren';
   seen.onclick=()=>{seen.disabled=true;counts.markRead().catch(()=>{seen.disabled=false;seen.textContent='Markieren fehlgeschlagen – erneut versuchen';});};section.append(seen);
  }
 }
 async function refresh(){
  const token=++request;
  if(model().synthetic){draw();return;}
  try{const data=await api('portal-admin/notifications');if(token===request){events=data;failed=false;}}
  catch{if(token===request)failed=true;}
  if(token===request)draw();
 }
 window.addEventListener('focus',refresh);
 window.addEventListener('wg-panel-change',event=>{if(event.detail?.groups?.some(g=>['portal','finance','state'].includes(g)))void refresh();});
 document.addEventListener('click',e=>{if(!e.target.closest?.('.panel-notifications'))document.querySelector('.panel-notifications[open]')?.removeAttribute('open');});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelector('.panel-notifications[open]')?.removeAttribute('open');});
 const timer=setInterval(()=>{if(!document.hidden)void refresh();},60000);timer.unref?.();
 draw();void refresh();return {draw,refresh};
}
