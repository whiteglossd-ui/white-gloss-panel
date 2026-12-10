import {chatHeader,openChatContext} from './unified-chat-view.js';
import {mountComposeAssistant,postComposeAssistant} from './compose-ai.js';
// Auftragsgebundene Unterhaltung und Kundenkonto-Aktionen im Nachrichtenbereich.
import {mountConversation,esc} from './chat-ui.js';
const initials=name=>String(name||'?').split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join('').toUpperCase()||'?';
async function api(path,data){
  const response=await fetch('/api/'+path,{method:data===undefined?'GET':'POST',headers:data===undefined?{}:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),credentials:'same-origin'});
  const result=await response.json().catch(()=>({error:'Verbindung nicht lesbar.'}));
  if(!response.ok)throw Object.assign(Error(result.error??'Verbindung fehlgeschlagen.'),{status:response.status});
  return result;
}
export function whatsappNumber(phone){let digits=String(phone??'').replace(/[^\d+]/g,'');if(digits.startsWith('+'))digits=digits.slice(1);else if(digits.startsWith('00'))digits=digits.slice(2);else if(digits.startsWith('0'))digits='49'+digits.slice(1);return /^\d{8,15}$/.test(digits)?digits:'';}

// Opens (or creates) the chat that belongs to one order and returns its id.
export async function openChatForOrder(orderId){return (await api('chats/open',{orderId})).id;}

export function setBadge(unread){
  window.dispatchEvent(new window.CustomEvent('wg-chat-count',{detail:{unread}}));
}

function ownerHeader(){
  const head=document.createElement('header');head.className='chat-head';
  head.innerHTML=chatHeader('Panelchat',{avatar:'',name:'',subtitle:'',actions:`<button type="button" class="smallbtn" data-head-order>Kontext</button><details class="chat-menu"><summary class="smallbtn" aria-label="Weitere Chataktionen">⋯</summary><div class="chat-menu-panel"><button type="button" class="smallbtn" data-chat-do="done" data-head-done>Erledigt</button><span data-panel-emoji></span><strong>Kundenzugang</strong><div data-head-menu></div></div></details>`});
  return head;
}
function menuHTML(data){
  const link=data.link??{},until=link.expiresAt?new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'medium'}).format(new Date(link.expiresAt)):'';
  const wa=whatsappNumber(data.phone),canMail=Boolean(data.email)&&!data.synthetic;
  const rows=[],context=data.orderContext;
  if(context){
    const number=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}),date=new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Berlin'});
    const appointment=context.appointment&&Number.isFinite(Date.parse(context.appointment))?date.format(new Date(context.appointment)):'';
    rows.push(`<p class="chat-menu-note"><strong>${esc(context.wg)} · ${esc(context.status)}</strong>${appointment?'<br>Termin '+esc(appointment):''}${context.open>0?'<br>Rechnung offen '+esc(number.format(context.open/100)):''}</p>`);
    if(data.mailMessageId)rows.push(`<a class="button" href="#mail=${encodeURIComponent(data.mailMessageId)}">E-Mail öffnen</a>`);
    if(data.whatsapp)rows.push(`<a class="button" href="#whatsapp=${encodeURIComponent(data.whatsapp)}">WhatsApp-Verlauf öffnen</a>`);
  }

  if(link.active){
    rows.push(`<p class="chat-menu-note">Persönlicher Kundenlink aktiv bis ${esc(until)}. Der Kunde meldet sich mit der E-Mail-Adresse des Auftrags und seinem Passwort an.</p>`);
    rows.push(`<button type="button" data-chat-do="copy">Kundenlink kopieren</button>`);
    if(wa)rows.push(`<a class="button" target="_blank" rel="noopener noreferrer" href="https://wa.me/${wa}?text=${encodeURIComponent('Hallo '+(data.name||'')+', hier können Sie uns direkt schreiben und Fotos schicken: '+link.url+' – '+(data.businessName||'Ihr Team'))}">Link per WhatsApp senden</a>`);
    if(canMail)rows.push(`<button type="button" data-chat-do="invite">Einladung zum Kundenkonto per E-Mail</button>`);
    rows.push(`<button type="button" data-chat-do="renew">Neuen Link erzeugen</button>`,`<button type="button" class="danger" data-chat-do="revoke">Kundenlink sperren</button>`);
  }else{
    rows.push(`<p class="chat-menu-note">${data.synthetic?'Testauftrag: Link nur zur Vorschau, kein E-Mail-Versand.':'Noch kein Chatlink. Die Einladung führt zum Passwortkonto; die sichere Ersteinrichtung steht dort bereit.'}</p>`);
    if(canMail)rows.push(`<button type="button" class="primary" data-chat-do="invite">Einladung zum Kundenkonto per E-Mail</button>`);
    rows.push(`<button type="button" data-chat-do="create">Kundenlink erstellen</button>`);
  }
  rows.push(data.closed?`<button type="button" data-chat-do="reopen">Chat wieder öffnen</button>`:`<button type="button" data-chat-do="close">Chat beenden (Kunde kann nur noch lesen)</button>`);
  return rows.join('');
}

export function mountPanelThread(pane,id,{synthetic=false,toast,onDisplayed}){
  const head=ownerHeader();
  let meta=null;
  const describe=data=>{
    if(data.error){toast?.(data.error);return;}
    meta={...meta,...data};
    head.querySelector('[data-head-avatar]').textContent=initials(meta.name);
    head.querySelector('[data-head-name]').textContent=meta.name||'Ohne Namen';
    head.querySelector('[data-head-done]').textContent=meta.done?'Wieder öffnen':'Erledigt';
    head.querySelector('[data-head-sub]').textContent=[meta.wg,meta.vehicle,meta.closed?'beendet':''].filter(Boolean).join(' · ');
    head.querySelector('[data-head-order]').onclick=event=>{
      const context=meta.orderContext;
      const lines=[meta.name,meta.wg,context?.status,context?.appointment?new Date(context.appointment).toLocaleString('de-DE',{timeZone:'Europe/Berlin'}):'',meta.email,meta.phone].filter(Boolean);
      const invitation=head.querySelector('[data-chat-do="invite"]');
      const sheet=openChatContext(event.currentTarget,lines.map(value=>'<p>'+esc(value)+'</p>').join('')+'<button type="button" data-order="'+esc(meta.orderId)+'">Auftrag öffnen</button>'+(invitation?'<button type="button" data-context-invite>Kundenlink senden</button>':''));
      sheet.querySelector('[data-context-invite]')?.addEventListener('click',()=>{sheet.close();invitation.click();});
    };
    head.querySelector('[data-head-menu]').innerHTML=menuHTML(meta);
    const choices=pane.querySelector('[data-panel-templates]');
    if(choices&&Array.isArray(data.templates)){
      choices.hidden=false;
      choices.querySelector('div').innerHTML=data.templates.map((t,i)=>'<button type="button" class="smallbtn" data-panel-template="'+i+'">'+esc(t.label)+'</button>').join('')||'Keine Vorlagen hinterlegt.';
    }
    const empty=pane.querySelector('.chat-empty');
    if(empty&&!empty.querySelector('button')&&head.querySelector('[data-chat-do="invite"]')){
      const invite=document.createElement('button');invite.type='button';invite.textContent='Kundenlink senden';
      invite.onclick=()=>head.querySelector('[data-chat-do="invite"]')?.click();empty.append(' ',invite);
    }
    if(data.read&&head.isConnected)onDisplayed?.(data);
  };
  const conversation=mountConversation(pane,{base:'/api/chats/t/'+id,role:'owner',synthetic,header:head,emptyText:'Noch keine Nachrichten. Schreib dem Kunden oder sende ihm zuerst den Kundenlink über „Kontext“.',onData:describe});
  const emojis=pane.querySelector('[data-chat-emoji]');
  if(emojis)head.querySelector('[data-panel-emoji]').append(emojis);
  const field=pane.querySelector('.chat-composer textarea');
  if(field&&!synthetic){
    const tools=document.createElement('div');tools.className='unified-chat-tools';field.closest('.chat-inputrow').before(tools);
    mountComposeAssistant(tools,{channel:'whatsapp',quickSuggest:true,context:()=>id,read:()=>field.value,canWrite:()=>!field.disabled&&!field.readOnly,
      write:value=>{field.value=value.slice(0,4000);field.dispatchEvent(new window.Event('input',{bubbles:true}));field.focus();return true;},
      suggest:async(style,draft)=>(await postComposeAssistant('/api/chats/t/'+id+'/reply-suggestion',{style,draft,confirmed:true})).text});
    const templates=document.createElement('details');templates.className='panel-template-menu';templates.dataset.panelTemplates='';templates.hidden=true;
    templates.innerHTML='<summary class="ai-menu-toggle">Vorlagen</summary><div></div>';tools.append(templates);
    templates.onclick=event=>{const pick=event.target.closest('[data-panel-template]');if(!pick)return;
      const body=meta?.templates?.[Number(pick.dataset.panelTemplate)]?.body;if(!body)return;
      const next=[field.value.trimEnd(),body].filter(Boolean).join('\n');if(next.length>4000){toast?.('Die Vorlage passt nicht in den Entwurf.');return;}
      field.value=next;field.dispatchEvent(new window.Event('input',{bubbles:true}));templates.open=false;field.focus();};
  }
  head.addEventListener('click',async event=>{
    const target=/** @type {HTMLElement} */(event.target),action=target.closest('[data-chat-do]');
    if(!action)return;
    const kind=action.dataset.chatDo;action.setAttribute('disabled','');
    try{
      if(kind==='copy'){try{await navigator.clipboard.writeText(meta.link.url);toast?.('Kundenlink kopiert.');}catch{window.prompt('Kundenlink',meta.link.url);}}
      if(kind==='create'||kind==='renew'){if(kind==='renew'&&!window.confirm('Der bisherige Kundenlink wird damit ungültig. Fortfahren?'))return;const r=await api('chats/t/'+id+'/link',{action:kind});describe({link:r.link});toast?.(kind==='renew'?'Neuer Kundenlink erstellt. Der alte Link gilt nicht mehr.':'Kundenlink erstellt.');}
      if(kind==='revoke'){if(!window.confirm('Kundenlink sperren? Der Kunde kann den Chat dann nicht mehr öffnen.'))return;const r=await api('chats/t/'+id+'/link',{action:'revoke'});describe({link:r.link});toast?.('Kundenlink gesperrt.');}
      if(kind==='invite'){const r=await api('chats/t/'+id+'/invite',{});toast?.(r.message);if(r.link)describe({link:r.link});}
      if(kind==='done'){
        const button=head.querySelector('[data-head-done]');
        const r=await api('chats/t/'+id+'/done',{done:button.textContent!=='Wieder öffnen'});
        describe({done:r.done});
        window.dispatchEvent(new window.CustomEvent('wg-panel-change',{detail:{groups:['chat']}}));
      }
      if(kind==='close'||kind==='reopen'){const r=await api('chats/t/'+id+'/close',{closed:kind==='close'});describe({closed:r.closed});toast?.(r.closed?'Chat beendet.':'Chat wieder geöffnet.');}
    }catch(error){toast?.(error.message);}
    finally{action.removeAttribute('disabled');}
  });
  return conversation;
}
