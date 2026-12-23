export async function mountProposals(root,synthetic=false,thread=''){
  if(!root)return;
  const query=new URLSearchParams({test:String(synthetic),thread});
  const url='/api/ki-assistent/proposals?'+query;
  try{
    const response=await fetch(url);
    if(!response.ok||!root.isConnected)return;
    const {items}=await response.json();
    if(!root.isConnected||!items?.length)return;
    for(const item of items){
      const card=document.createElement('article'),title=document.createElement('h3'),recipient=document.createElement('p'),details=document.createElement('small'),body=document.createElement('textarea'),status=document.createElement('p');
      card.className='proactive-proposal';
      title.textContent=item.title;recipient.textContent=item.recipient;details.textContent=item.details.join(' · ');body.value=item.body;body.rows=3;body.readOnly=true;body.setAttribute('aria-label','Nachrichtenentwurf');status.setAttribute('role','status');
      const edit=document.createElement('button');edit.type='button';edit.textContent='Bearbeiten';edit.onclick=()=>{body.readOnly=false;body.focus();};
      card.append(title,recipient,details,body,edit);
      for(const [discard,label] of [[false,'Freigeben & senden'],[true,'Verwerfen']]){
        const button=document.createElement('button');button.type='button';button.textContent=label;
        button.onclick=async()=>{
          for(const action of card.querySelectorAll('button'))action.disabled=true;
          try{
            const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:item.id,body:body.value,discard})});
            if(!r.ok)throw Error((await r.json()).error);card.remove();
          }catch(error){status.textContent=error.message;for(const action of card.querySelectorAll('button'))action.disabled=false;}
        };card.append(button);
      }
      card.append(status);root.append(card);
    }
  }catch{ /* Other inbox and cockpit functions remain available while offline. */ }
}

import {compactApproval} from './mira-approval-card.js';
const actionLabels={
 'invoice.draft.addLine':'Rechnungsposition ergänzt','calendar.appointment.save':'Termin eingetragen',
 'order.setStatus':'Auftrag aktualisiert','order.offer.draft':'Angebot vorbereitet',
 'mail.message.organize':'E-Mail einsortiert','mail.reply.draft':'Antwort vorbereitet',
 'cloud.file.organize':'Datei abgelegt','task.setDone':'Aufgabe aktualisiert',
 'workshop.protocol.update':'Protokoll ergänzt','supplier.draft.prepare':'Beleg vorbereitet',
 'task.draft.save':'Aufgabe gespeichert','whatsapp.reply.draft':'Antwort vorbereitet'
};
const localTime=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});
const sessions=new WeakMap();
export async function mountMiraOverview(root,{api,synthetic,mira}){
 if(!root)return;
 const existing=sessions.get(root);
 if(existing){await existing(mira);return;}
 const summary=root.querySelector('summary span'),body=root.querySelector('[data-mira-overview]');
 const call=(path,data)=>api('ki-assistent/'+path+(synthetic?'?test=true':''),data);
 let sequence=0,busy=false,expiry=0;
 const node=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el;};
 const log=node('button','Aktionslog öffnen');log.type='button';log.dataset.miraLogOpen='';
 const status=node('p','');status.setAttribute('role','status');
 const accepted=new Map();
 async function decide(entry,{discard=false,proposal=false,body:message,undo=false}={}){
  if(busy||!root.isConnected)return;
  busy=true;status.textContent='Wird geprüft …';
  try{
   const result=proposal?await call('proposals',{id:entry.id,discard,body:message}):
    await call(discard||undo?'actions/undo':'confirm',{id:entry.id,confirmed:true});
   if(!result||result.ok===false||result.error)throw Error('Aktion nicht bestätigt.');
   status.textContent=undo?'Rückgängig gemacht':discard?'Verworfen':'';
   if(!discard&&!undo)accepted.set(entry.actionId||entry.id,{time:Date.now(),label:entry.title||entry.summary,proposal});
   if(undo)accepted.delete(entry.id);
   await refresh(undefined,true);
  }catch(error){status.textContent=error.message||'Bitte den aktuellen Stand prüfen.';}
  finally{busy=false;}
 }
 async function refresh(snapshot,force=false){
  if(!root.isConnected||!force&&(busy||body.querySelector('textarea')))return;
  const token=++sequence;
  try{
   const [history,proposals]=await Promise.all([snapshot||call('actions'),call('proposals')]);
   if(!root.isConnected||token!==sequence)return;
   const actions=history.actions.filter(a=>!a.undoneAt);
   const pending=actions.filter(a=>a.state==='pending'&&a.reversible&&(!a.expiresAt||a.expiresAt>Date.now()));
   const count=proposals.items.length+pending.length;
   const completed=actions.filter(a=>a.state!=='pending'&&(!String(a.id).startsWith('read-')||a.summary==='Nachricht versendet'));
   const rows=completed.map(a=>({...a,label:a.summary||[actionLabels[a.tool]||'Aktion abgeschlossen',a.number].filter(Boolean).join(' · ')}));
   for(const [id,entry] of accepted){
    const row=rows.find(a=>a.id===id||a.actionId===id||entry.proposal&&a.summary==='Nachricht versendet'&&Math.abs(Date.parse(a.createdAt)-entry.time)<5000&&!a.accepted);
    const confirmed={label:'✓ Bestätigt · '+entry.label,createdAt:new Date(entry.time).toISOString(),accepted:true};
    if(row)Object.assign(row,confirmed);else rows.push(confirmed);
   }
   summary.textContent='Mira · '+(count?count+' zu bestätigen · '+rows.length+' erledigt':'Alles erledigt'+(rows.length?' ('+rows.length+' im Hintergrund)':''));
   body.replaceChildren();
   if(count)body.append(node('h3','Was ich bestätigen muss'));
   for(const a of pending)body.append(compactApproval(a,{decide}));
   for(const p of proposals.items)body.append(compactApproval(p,{decide,proposal:true}));
   body.append(node('h3','Im Hintergrund erledigt'));
   if(!rows.length)body.append(node('p','Noch keine Aktionen.'));
   for(const a of rows.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,5)){
    const row=node('div',''),label=node('span',localTime.format(new Date(a.createdAt))+' · '+a.label);
    label.title=label.textContent;row.className='mira-done';row.append(label);
    if(a.reversible){const undo=node('button','Rückgängig');undo.type='button';undo.onclick=()=>decide(a,{undo:true});row.append(undo);}
    body.append(row);
   }
   body.append(status,log);
   clearTimeout(expiry);
   const until=Math.min(...pending.map(a=>a.expiresAt).filter(Boolean));
   if(Number.isFinite(until))expiry=window.setTimeout(()=>refresh(),Math.max(500,until-Date.now()+100));
  }catch{
   if(token!==sequence)return;
   summary.textContent='Mira · Stand nicht verfügbar';
   const retry=node('button','Erneut laden');retry.type='button';retry.onclick=()=>refresh();
   body.replaceChildren(retry,status,log);
  }
 }
 sessions.set(root,refresh);
 root.addEventListener('mira-refresh',()=>refresh());
 await refresh(mira);
}
