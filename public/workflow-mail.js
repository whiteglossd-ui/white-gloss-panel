export async function mountWorkflowMail(root,markSaved=()=>{}){
  if(!root)return;
  const endpoint='/api/workflow-mail';
  try{
    const response=await fetch(endpoint),data=await response.json();if(!response.ok)throw Error(data.error);
    const form=document.createElement('form'),group=document.createElement('fieldset'),legend=document.createElement('legend');
    legend.textContent='Statusmails an '+data.email;group.append(legend);
    for(const status of data.statuses){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.name='status';input.value=status;input.checked=data.selected.includes(status);label.append(input,' '+status);group.append(label);}
    const button=document.createElement('button'),message=document.createElement('p');button.textContent='Benachrichtigungen speichern';message.setAttribute('role','status');form.append(group,button,message);root.replaceChildren(form);
    form.onsubmit=async e=>{e.preventDefault();e.stopPropagation();button.disabled=true;try{const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({selected:new FormData(form).getAll('status')})});if(!r.ok)throw Error((await r.json()).error);markSaved(root);message.textContent='Benachrichtigungen gespeichert.';}catch(error){message.textContent=error.message;}finally{button.disabled=false;}};
    if(data.recent.length){const log=document.createElement('details'),title=document.createElement('summary');title.textContent='Letzte Statusmails';log.append(title);
      for(const row of data.recent){const p=document.createElement('p');p.textContent=[row.wg,row.status,row.state==='cancelled'?'Abbestellt':row.detail||'Eingeplant'].join(' · ');log.append(p);}root.append(log);}
  }catch(error){root.textContent=error.message;}
}
