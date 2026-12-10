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
