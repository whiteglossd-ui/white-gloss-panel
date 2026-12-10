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
