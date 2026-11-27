import {mountConversation} from './chat-ui.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const phoneLink=value=>{
  const raw=String(value??'').trim();
  if(!/^[+\d\s()./-]+$/.test(raw))return '';
  const phone=raw.replace(/[^+\d]/g,'');
  return /^\+?\d{6,15}$/.test(phone)?'tel:'+phone:'';
};
const context=order=>[order.wg,order.source?.vehicle].filter(Boolean).join(' · ');
const templates={
  photos:order=>`Hallo, für deine Anfrage ${order.wg} benötigen wir noch Fotos vom Fahrzeug und den betroffenen Stellen. Du kannst sie direkt hier im Kundenbereich ergänzen. Vielen Dank!`,
  question:order=>`Hallo, wir haben eine Rückfrage zu deiner Anfrage ${order.wg}: `,
  pickup:order=>`Hallo, wir möchten den Hol- und Bringservice für deine Anfrage ${order.wg} mit dir abstimmen. Welche Abholadresse und welche Zeitfenster passen dir? Umfang, Termin und Kosten stimmen wir vorher gemeinsam ab.`
};

export function orderCommunicationHTML(order){
  const phone=phoneLink(order.source?.phone);
  return `<section class="order-communication" data-order-communication aria-labelledby="order-communication-title">
    <div class="order-communication-heading"><div><h3 id="order-communication-title">Direkt mit dem Kunden abstimmen</h3><p data-order-communication-context>${escape(context(order))}</p></div><span class="badge warn" data-order-communication-unread hidden></span></div>
    <p class="order-communication-summary" data-order-communication-summary role="status">Nachrichtenstatus wird geladen …</p>
    <div class="order-communication-actions"><button type="button" class="primary" data-order-communication-open aria-expanded="false" aria-controls="order-communication-panel">Kunden schreiben</button><a class="button" data-order-communication-call${phone?` href="${escape(phone)}"`:' hidden'}>Kunden anrufen</a><button type="button" data-order-communication-retry hidden>Status erneut laden</button></div>
    <p class="order-communication-notification" data-order-communication-notification role="status"></p>
    <p class="order-communication-error" data-order-communication-error role="alert" hidden></p>
    <div id="order-communication-panel" data-order-communication-panel hidden>
      <div class="order-communication-toolbar"><div class="order-communication-templates" data-order-communication-templates aria-label="Nachrichtenvorlagen"><span>Entwurf vorbereiten:</span><button type="button" data-order-communication-template="photos">Fotos erfragen</button><button type="button" data-order-communication-template="question">Rückfrage</button><button type="button" data-order-communication-template="pickup">Abholung abstimmen</button></div><button type="button" data-order-communication-close>Unterhaltung schließen</button></div>
      <p class="order-communication-draft-note" data-order-communication-draft-note role="status">Vorlagen kannst du bearbeiten. Gesendet wird erst mit „Senden“.</p>
      <div class="order-communication-conversation" data-order-communication-conversation aria-label="Unterhaltung zu dieser Anfrage"></div>
      <div class="order-communication-footer"><span>Nachrichten und Fotos bleiben dieser Anfrage zugeordnet.</span><button type="button" data-click="orderChat">Chatverwaltung öffnen</button></div>
    </div>
  </section>`;
}

export function mountOrderCommunication(root,{order}){
  if(!root)return null;
  const document=root.ownerDocument,window=document.defaultView;
  const abort=new window.AbortController(),find=key=>root.querySelector(`[data-order-communication-${key}]`);
  const summary=find('summary'),notification=find('notification'),unread=find('unread'),retry=find('retry'),errorBox=find('error'),openButton=find('open'),panel=find('panel');
  let currentOrder=order,disposed=false,loading=false,reloadPending=false,opening=false,conversation=null,lastSummary=null,summaryVersion=0,refreshSoon=null;
  const request=async(path,data)=>{
    const response=await fetch(path,{method:data===undefined?'GET':'POST',credentials:'same-origin',signal:abort.signal,...data===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}});
    const result=await response.json().catch(()=>({error:'Die Antwort konnte nicht gelesen werden.'}));
    if(!response.ok)throw Error(result.error??'Die Verbindung konnte nicht hergestellt werden.');
    return result;
  };
  const showError=message=>{errorBox.textContent=message;errorBox.hidden=!message;};
  const setNotification=status=>{
    if(!status||typeof status.message!=='string')return;
    notification.textContent=status.message;
    notification.dataset.state=status.state??'unknown';
    notification.classList.toggle('is-warning',status.ready===false||['failed','uncertain','not_configured','revoked','no_email','restricted'].includes(status.state));
  };
  const applySummary=data=>{
    lastSummary=data;
    const count=Math.max(0,Number(data.unread)||0);
    unread.hidden=count===0;
    unread.textContent=`${count} ${count===1?'ungelesene Nachricht':'ungelesene Nachrichten'}`;
    const last=data.last;
    summary.textContent=last?`${last.sender==='customer'?'Kunde':'White Gloss'}: ${last.text||'Foto / Anhang'}`:'Noch keine Nachrichten zu dieser Anfrage.';
    if(data.closed)summary.textContent+=' Die Unterhaltung ist geschlossen. Du kannst sie in der Chatverwaltung wieder öffnen.';
    else if(data.accessRevoked)summary.textContent+=' Der Chat-Zugangslink ist gesperrt. Bitte den Kundenzugang in der Chatverwaltung prüfen.';
    summary.classList.remove('is-warning');
    openButton.textContent=conversation?'Zur Nachricht':count?'Nachricht beantworten':'Kunden schreiben';
    setNotification(data.notification);
  };
  const loadSummary=async()=>{
    if(disposed)return;
    if(loading){reloadPending=true;return;}
    loading=true;retry.disabled=true;
    const version=summaryVersion;
    try{
      const data=await request(`/api/chats/order/${encodeURIComponent(order.id)}/summary`);
      if(disposed||version!==summaryVersion)return;
      applySummary(data);retry.hidden=true;
    }catch(error){
      if(disposed)return;
      summary.textContent=lastSummary?'Nachrichtenstatus konnte nicht aktualisiert werden. Die letzte Anzeige kann veraltet sein.':'Nachrichtenstatus konnte nicht geladen werden. Du kannst die Unterhaltung trotzdem öffnen.';
      summary.classList.add('is-warning');retry.hidden=false;
    }finally{
      loading=false;retry.disabled=false;
      if(reloadPending){reloadPending=false;void loadSummary();}
    }
  };
  const open=async()=>{
    if(opening||disposed)return;
    if(conversation){conversation.focus();return;}
    opening=true;openButton.disabled=true;openButton.textContent='Unterhaltung wird geöffnet …';showError('');
    try{
      const thread=await request('/api/chats/open',{orderId:order.id});
      if(disposed)return;
      if(!thread.id)throw Error('Die Unterhaltung konnte nicht zugeordnet werden. Bitte erneut öffnen.');
      panel.hidden=false;openButton.setAttribute('aria-expanded','true');
      conversation=mountConversation(find('conversation'),{base:'/api/chats/t/'+encodeURIComponent(thread.id),role:'owner',emptyText:'Hier könnt ihr Rückfragen, Fotos und die nächsten Schritte zu dieser Anfrage besprechen.',onData:data=>{
        if(disposed)return;
        summaryVersion+=1;
        if(!data.error)showError('');
        if(data.notificationStatus)setNotification(data.notificationStatus);
        const messages=data.messages??[],last=messages.at(-1);
        if(last)summary.textContent=`${last.sender==='customer'?'Kunde':'White Gloss'}: ${last.text||'Foto / Anhang'}`;
        find('templates').hidden=Boolean(data.closed||data.error);
        clearTimeout(refreshSoon);refreshSoon=setTimeout(()=>void loadSummary(),250);
      }});
      conversation.focus();
    }catch(error){if(!disposed)showError(`Unterhaltung nicht geöffnet: ${error.message} Bitte erneut versuchen.`);}
    finally{opening=false;if(!disposed){openButton.disabled=false;openButton.textContent=conversation?'Zur Nachricht':'Kunden schreiben';}}
  };
  root.addEventListener('click',event=>{
    if(event.target.closest('[data-order-communication-open]'))void open();
    if(event.target.closest('[data-order-communication-retry]'))void loadSummary();
    if(event.target.closest('[data-order-communication-close]')){
      if(conversation?.hasSending()){showError('Eine Nachricht wird gerade gespeichert. Bitte kurz warten und anschließend erneut schließen.');return;}
      if(conversation?.hasPending()&&!window.confirm('Es gibt eine ungesendete Nachricht oder ausstehende Anhänge. Wirklich verwerfen und die Unterhaltung schließen?'))return;
      conversation?.destroy();conversation=null;find('conversation').replaceChildren();panel.hidden=true;showError('');openButton.setAttribute('aria-expanded','false');openButton.textContent='Kunden schreiben';openButton.focus();void loadSummary();
    }
    const template=event.target.closest('[data-order-communication-template]');
    if(template&&conversation){
      const text=templates[template.dataset.orderCommunicationTemplate]?.(currentOrder);
      if(text)find('draft-note').textContent=conversation.setDraft(text)?'Entwurf vorbereitet. Bitte ergänzen und prüfen; erst „Senden“ verschickt die Nachricht.':'Dein vorhandener Entwurf bleibt erhalten. Bitte zuerst senden oder leeren, um eine Vorlage zu verwenden.';
    }
  },{signal:abort.signal});
  window.addEventListener('wg-panel-change',event=>{
    if(event.detail?.groups.includes('chat')&&!document.hidden)void loadSummary();
  },{signal:abort.signal});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void loadSummary();},{signal:abort.signal});
  void loadSummary();
  return {
    element:root,orderId:order.id,
    hasPending:()=>Boolean(conversation?.hasPending()),
    hasSending:()=>Boolean(conversation?.hasSending()),
    updateOrder(next){currentOrder=next;find('context').textContent=context(next);const call=find('call'),phone=phoneLink(next.source?.phone);call.hidden=!phone;if(phone)call.href=phone;else call.removeAttribute('href');},
    destroy(){disposed=true;clearTimeout(refreshSoon);abort.abort();conversation?.destroy();conversation=null;}
  };
}
