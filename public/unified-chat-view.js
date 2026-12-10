// The caller supplies escaped content and keeps ownership of its transport.
export function chatHeader(channel,{avatar,name,subtitle,actions}){
  return `<a href="#inbox" class="messages-back thread-back" aria-label="Zurück zu Nachrichten"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></a><span class="unified-avatar"><span class="chat-avatar" data-head-avatar>${avatar}</span>${channelIcon(channel)}</span>
    <div class="chat-title"><strong data-head-name>${name}</strong><small data-head-sub>${subtitle}</small></div>
    <div class="chat-head-actions">${actions}</div>`;
}
export function channelIcon(channel){
  const phone=channel==='WhatsApp';
  return `<svg role="img" aria-label="${phone?'WhatsApp':'Kundenportal'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 19l1-4a8 8 0 1 1 4 4z"/>${phone?'<path d="M9 8c0 3 3 6 6 6l1-2-2-1-1 1-2-2 1-1-1-2z"/>':'<path d="M8 10h8m-8 3h5"/>'}</svg>`;
}
export function chatInputRow({attach,field,voice,send}){
  return `<div class="chat-inputrow wa-inputrow unified-inputrow">${attach}${field}${voice}${send}</div>`;
}

export function openChatContext(trigger,content){
  const sheet=document.createElement('dialog');
  sheet.className='fz-sheet unified-context-sheet';sheet.setAttribute('aria-label','Kunden- und Auftragskontext');
  sheet.innerHTML='<header><h2>Kontext</h2><button type="button" aria-label="Schließen">Schließen</button></header><div>'+content+'</div>';
  trigger.closest('dialog')?.append(sheet);
  if(!sheet.isConnected)document.body.append(sheet);
  sheet.querySelector('header button').onclick=()=>sheet.close();
  sheet.addEventListener('click',event=>{if(event.target.closest('a,[data-customer],[data-order]'))sheet.close();});
  sheet.addEventListener('close',()=>{sheet.remove();if(trigger.isConnected)trigger.focus();},{once:true});
  sheet.showModal();return sheet;
}
