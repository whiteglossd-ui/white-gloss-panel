export function reviewCard(host,proposal,{perform,valid=()=>true}){
  const doc=host.ownerDocument,card=doc.createElement('section'),title=doc.createElement('strong'),details=doc.createElement('p'),controls=doc.createElement('div'),status=doc.createElement('p');
  card.className='mira-approval-card';controls.className='actions';status.setAttribute('role','status');
  title.textContent=proposal.summary;details.textContent=proposal.details.filter(Boolean).join(' · ');
  card.append(title,details,controls,status);host.append(card);
  return new Promise((resolve,reject)=>{
    const dialog=host.closest('dialog');
    const close=()=>finish(null,'Vorschau geschlossen.');
    function finish(value,error){
      dialog?.removeEventListener('close',close);card.remove();
      if(error)reject(Error(error));else resolve(value);
    }
    dialog?.addEventListener('close',close,{once:true});
    for(const [label,action] of [['Ausführen','confirm'],['Bearbeiten','edit'],['Verwerfen','discard']]){
      const button=doc.createElement('button');button.type='button';button.textContent=label;button.className=action==='confirm'?'primary':'smallbtn';controls.append(button);
      button.onclick=async()=>{
        if(!valid()||Date.now()>=proposal.approval.expiresAt){finish(null,'Vorschau abgelaufen. Bitte erneut prüfen.');return;}
        const buttons=Array.from(controls.querySelectorAll('button'));buttons.forEach(b=>b.disabled=true);
        try{
          const result=await perform(action==='confirm'?'confirm':'actions/undo',{id:proposal.approval.id,confirmed:true});
          finish(result,action==='edit'?'Daten bearbeiten und erneut prüfen.':action==='discard'?'Vorschlag verworfen.':'');
        }catch(error){status.textContent=error.message;buttons.forEach(b=>b.disabled=false);}
      };
    }
    controls.querySelector('button').focus();
  });
}

export function compactApproval(entry,{decide,proposal=false}){
 const row=document.createElement('article'),title=document.createElement('strong'),controls=document.createElement('div');
 const label=proposal?entry.title+' · an '+entry.recipient:entry.summary;
 title.textContent=label||'Freigabe im Aktionslog prüfen';title.title=title.textContent;
 row.append(title,controls);
 const action=(text,handler)=>{
  const button=document.createElement('button');button.type='button';button.textContent=text;button.onclick=handler;
  controls.append(button);return button;
 };
 let draft;
 const perform=async discard=>{
  const buttons=controls.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);
  try{await decide(entry,{discard,proposal,body:draft?.value});}
  finally{buttons.forEach(b=>b.disabled=false);}
 };
 if(label)action('✓ Bestätigen',()=>perform(false)).className='primary';
 action('✕ Verwerfen',()=>perform(true));
 if(proposal||label?.length>55){
  const show=action('Öffnen →',()=>{
   if(!draft){
    draft=document.createElement(proposal?'textarea':'p');
    if(proposal){
     draft.value=entry.body;draft.rows=4;draft.setAttribute('aria-label','Nachrichtenentwurf');
    }else draft.textContent=label;
    row.append(draft);
   }else draft.hidden=!draft.hidden;
   show.setAttribute('aria-expanded',String(!draft.hidden));
   show.textContent=draft.hidden?'Öffnen →':'Schließen';
  });
 }
 return row;
}
