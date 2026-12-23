import {channelIcon} from './unified-chat-view.js';
import {esc} from './chat-ui.js';
import {mountPanelThread,setBadge} from './chat-inbox.js';
import {mountWhatsApp,whatsappPreview} from './whatsapp.js';

const dates=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'medium',timeStyle:'short'});
const berlinDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'});
const clock=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',timeStyle:'short'}),shortDay=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'2-digit'});
/** Heute nur die Uhrzeit, sonst Tag. Das volle Datum steht im Tooltip. */
export const inboxTime=(value,now=new Date())=>{const day=berlinDay.format(value);return day===berlinDay.format(now)?clock.format(value):day===berlinDay.format(new Date(now.getTime()-864e5))?'Gestern':shortDay.format(value);};
const timestamp=value=>Date.parse(value??'')||0;

export function combineInboxData({chats,whatsapp}){
  const items=(chats?.threads??[]).map(thread=>({
    channel:'Panelchat',kind:'chat',id:thread.id,name:thread.name||'Ohne Namen',
    description:[thread.wg,thread.vehicle,thread.closed?'beendet':''].filter(Boolean).join(' · '),
    preview:(thread.last?.sender==='owner'?'Du: ':'')+(thread.last?.text||(thread.last?.files?(thread.last.mime?.startsWith('image/')?'Foto':thread.last.mime==='application/pdf'?'PDF-Dokument':thread.last.mime?.startsWith('video/')?'Video':'Anhang'):'Noch keine Nachrichten')),
    done:thread.done===true||thread.closed===true,open:thread.last?.sender==='customer'||!thread.last?.sender&&Boolean(thread.unread),hasOrder:Boolean(thread.orderId||thread.wg),at:thread.lastAt,unreadCount:Number(thread.unread)||0,href:'#chat='+encodeURIComponent(thread.id)
  }));
  for(const conversation of whatsapp?.conversations??[]){
    items.push({
      channel:'WhatsApp',kind:'whatsapp',id:conversation.conversationKey,name:conversation.profileName||conversation.senderPhone||'Unbekannter Absender',
      description:conversation.profileName?conversation.senderPhone:'',
      preview:(conversation.lastDirection==='outgoing'?'Du: ':'')+whatsappPreview(conversation.lastMessageType,conversation.lastBody,conversation.lastMediaName),
      done:Boolean(conversation.done),open:conversation.needsReply===undefined?conversation.lastDirection!=='outgoing':Boolean(conversation.needsReply),hasOrder:Boolean(conversation.hasOrder),at:conversation.lastAt||conversation.lastReceivedAt,unreadCount:Number(conversation.unread)||0,href:'#whatsapp='+encodeURIComponent(conversation.conversationKey)
    });
  }
  return items.sort((a,b)=>timestamp(b.at)-timestamp(a.at)||a.href.localeCompare(b.href));
}

export function renderUnifiedInboxList(items,{query='',filter='all',active=''}={}){
  const needle=query.trim().toLocaleLowerCase('de-DE');
  const visible=items.filter(item=>(filter==='open'?!item.done&&item.open:filter==='done'?item.done:filter==='orders'?item.hasOrder:filter==='unread'?item.unreadCount:filter==='whatsapp'?item.kind==='whatsapp':filter==='portal'?item.kind==='chat':true)&&[item.name,item.description,item.preview,item.channel].join(' ').toLocaleLowerCase('de-DE').includes(needle));
  if(!visible.length)return '<p class="unified-inbox-empty">'+(items.length?'Keine passenden Unterhaltungen.':'Noch keine Unterhaltungen.')+'</p>';
  return `<ul class="unified-inbox-list">${visible.map(item=>`<li><a href="${esc(item.href)}" class="unified-inbox-item" ${active===item.href?'aria-current="true"':''}><span class="unified-avatar"><span class="chat-avatar">${esc(item.name.trim().slice(0,1).toUpperCase())}</span>${channelIcon(item.channel)}</span><span class="unified-inbox-main"><span class="unified-inbox-head"><strong>${esc(item.name)}</strong><time datetime="${esc(item.at??'')}" title="${timestamp(item.at)?esc(dates.format(new Date(item.at))):''}">${timestamp(item.at)?esc(inboxTime(new Date(item.at))):''}</time></span>${item.description?`<small class="unified-inbox-description">${esc(item.description)}</small>`:''}<span class="unified-inbox-preview">${esc(item.preview)}</span></span>${item.unreadCount?`<span class="unified-inbox-unread" aria-label="${item.unreadCount} ungelesen">${item.unreadCount}</span>`:''}</a></li>`).join('')}</ul>`;
}

export function mountUnifiedInbox(root,{synthetic=false,threadId=null,conversationKey=null,focusId=null,toast}={}){
  root.innerHTML=`<section class="unified-inbox"><header class="unified-inbox-header"><h1>Nachrichten</h1><details class="inbox-tools"><summary aria-label="Weitere Optionen">•••</summary><div><a class="smallbtn" href="#notifications">Benachrichtigungen</a><button class="smallbtn" type="button" data-unified-refresh>Aktualisieren</button></div></details></header>
    <div class="messages-workspace"><aside class="messages-overview" aria-label="Unterhaltungen">
    <div class="unified-inbox-controls"><label><span class="visually-hidden">Unterhaltungen durchsuchen</span><input type="search" data-unified-search placeholder="Name oder Nachricht suchen"></label><div class="communication-segments" tabindex="0" data-unified-filter role="group" aria-label="Nachrichten filtern">${[['all','Alle'],['unread','Ungelesen'],['whatsapp','WhatsApp'],['portal','Kundenportal']].map(([id,label])=>`<button type="button" class="cc-chip" tabindex="-1" data-message-filter="${id}" aria-pressed="${id==='all'}">${label}</button>`).join('')}</div></div>
    <p class="unified-inbox-status" data-unified-status role="status" aria-live="polite">Unterhaltungen werden geladen …</p><div data-unified-list></div></aside>
    <section class="messages-detail" aria-label="Unterhaltung"><a href="#inbox" class="smallbtn messages-back">Zurück zu Nachrichten</a><div data-thread-content></div></section></div></section>`;
  const list=root.querySelector('[data-unified-list]'),search=root.querySelector('[data-unified-search]'),filter=root.querySelector('[data-unified-filter]');
  const content=root.querySelector('[data-thread-content]'),status=root.querySelector('[data-unified-status]'),refresh=root.querySelector('[data-unified-refresh]');
  const scope=synthetic?'?test=true':'';
  const whatsappFiles=new Map();
  let chats=null,whatsapp=null,active='',previousHtml='',detail=null,disposeDetail=null,loading=false,queued=false,disposed=false,needsRetry=false,retryTimer=null,retryDelay=2000;
  let acknowledgeVisible=()=>{},mode='all';

  async function request(path,data){
    const options=data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{};
    const response=await fetch('/api/'+path,{...options,credentials:'same-origin'});
    if(!response.ok)throw Error((await response.json().catch(()=>({}))).error||'Abruf fehlgeschlagen.');
    return response.json();
  }
  function draw(){
    const html=renderUnifiedInboxList(combineInboxData({chats,whatsapp}),{query:search.value,filter:mode,active});
    if(previousHtml===html)return;
    const focusHref=list.contains(document.activeElement)?document.activeElement.getAttribute('href'):null;
    previousHtml=html;list.innerHTML=html;
    if(focusHref)[...list.querySelectorAll('a')].find(link=>link.getAttribute('href')===focusHref)?.focus({preventScroll:true});
  }
  async function reload(){
    if(disposed)return;
    if(loading){queued=true;return;}
    clearTimeout(retryTimer);loading=true;refresh.disabled=true;
    try{
      const [chatResult,waResult]=await Promise.allSettled([request('chats'+scope),request('whatsapp?list=true'+(synthetic?'&test=true':''))]);
      if(disposed)return;
      const errors=[];
      if(chatResult.status==='fulfilled'){
        chats=chatResult.value;
        if(chats.threads.length<500)setBadge(chats.threads.reduce((sum,thread)=>sum+Number(thread.unread||0),0));
      }
      else errors.push('Panelchat: '+chatResult.reason.message);
      if(waResult.status==='fulfilled'){
        whatsapp=waResult.value;
        window.dispatchEvent(new window.CustomEvent('wg-whatsapp-count',{detail:{unread:whatsapp.unread}}));
      }
      else errors.push('WhatsApp: '+waResult.reason.message);
      const count=(chats?.threads?.length??0)+(whatsapp?.conversations?.length??0);
      status.textContent=errors.length?errors.join(' · '):count+(count===1?' Unterhaltung':' Unterhaltungen');
      needsRetry=errors.length>0;
      status.classList.toggle('error',needsRetry);draw();
      if(needsRetry&&!document.hidden&&navigator.onLine!==false){
        retryTimer=setTimeout(reload,retryDelay);retryTimer.unref?.();retryDelay=Math.min(30000,retryDelay*2);
      }else retryDelay=2000;
    }finally{
      loading=false;refresh.disabled=false;
      if(queued&&!disposed){queued=false;void reload();}
    }
  }
  // Handy: Gespräch bündig unter die Kopfleiste schieben. Es füllt dann genau den Platz bis zur
  // Navigationsleiste, die Eingabe liegt nicht mehr dahinter (WhatsApp lädt verzögert, daher kurz warten).
  function alignThread(target,tries=30){
    if(disposed||active!==target)return;
    const chat=content.querySelector('.wa-chat')??(content.classList.contains('messages-panel-thread')?content:null);
    if(chat?.offsetHeight){chat.scrollIntoView({block:'start',behavior:'instant'});return;}
    if(tries>0)setTimeout(()=>alignThread(target,tries-1),100);
  }
  function select(chatId,waKey,messageId=null){
    const next=chatId?'#chat='+encodeURIComponent(chatId):waKey?'#whatsapp='+encodeURIComponent(waKey):'';
    if(active===next&&focusId===messageId)return;focusId=messageId;
    const previous=active;
    active=next;disposeDetail?.();disposeDetail=null;detail=null;acknowledgeVisible=()=>{};
    root.querySelector('.messages-workspace').classList.toggle('has-detail',Boolean(active));
    content.replaceChildren();draw();
    if(window.matchMedia?.('(max-width:850px)').matches){
      if(active){root.querySelector('.messages-back').focus();alignThread(active);}
      else ([...list.querySelectorAll('a')].find(link=>link.getAttribute('href')===previous)??search).focus();
    }
    if(chatId){
      content.className='messages-panel-thread';
      detail=mountPanelThread(content,chatId,{synthetic,toast,onDisplayed(data){
        if((data.messages??[]).length||chats?.threads?.some(thread=>thread.id===chatId&&thread.unread))void reload();
      }});
      disposeDetail=()=>detail.destroy();
    }else if(waKey){
      content.className='';
      const pane=document.createElement('div');pane.id='whatsapp-root';content.append(pane);
      let latest=null,acknowledged=null,reading=false;
      acknowledgeVisible=async()=>{
        if(reading||!pane.isConnected||document.hidden||!latest?.readThroughId||acknowledged===latest.readThroughId)return;
        const data=latest;
        reading=true;
        try{
          const result=await request('whatsapp/read'+scope,{conversationKey:waKey,throughId:data.readThroughId});
          acknowledged=data.readThroughId;
          if(!pane.isConnected)return;
          window.dispatchEvent(new window.CustomEvent('wg-whatsapp-count',{detail:{unread:result.unread}}));
          void reload();
        }catch(error){if(pane.isConnected)toast?.(error.message);}
        finally{reading=false;if(pane.isConnected&&latest!==data)void acknowledgeVisible();}
      };
      disposeDetail=mountWhatsApp(pane,{synthetic,files:whatsappFiles,toast,conversationKey:waKey,focusId:messageId,embedded:true,onDisplayed(data){latest=data;void acknowledgeVisible();}});
    }
  }
  const onChange=event=>{if(event.detail?.groups?.some(group=>['chat','whatsapp','state'].includes(group)))void reload();};
  const visibility=()=>{if(!document.hidden){void reload();void acknowledgeVisible();}};
  const retry=()=>{if(needsRetry&&!document.hidden)void reload();};
  window.addEventListener('focus',retry);window.addEventListener('online',retry);
  window.addEventListener('wg-panel-change',onChange);
  document.addEventListener('visibilitychange',visibility);
  function setFilter(next){
    mode=next;
    for(const button of filter.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.messageFilter===mode));
    draw();
  }
  search.addEventListener('input',draw);
  filter.addEventListener('click',event=>{const target=event.target.closest('button');if(target)setFilter(target.dataset.messageFilter);});
  filter.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();const choices=[...filter.querySelectorAll('button')],index=choices.findIndex(button=>button.dataset.messageFilter===mode);
    const next=event.key==='Home'?0:event.key==='End'?choices.length-1:(index+(event.key==='ArrowRight'?1:-1)+choices.length)%choices.length;
    setFilter(choices[next].dataset.messageFilter);choices[next].scrollIntoView({block:'nearest',inline:'nearest'});
  });

  refresh.addEventListener('click',()=>window.dispatchEvent(new window.CustomEvent('wg-panel-change',{detail:{groups:['chat','whatsapp']}})));
  select(threadId,conversationKey,focusId);void reload();
  return {
    select,listsChat:id=>Boolean(chats?.threads?.some(thread=>thread.id===id)),hasPending:()=>detail?.hasPending()??disposeDetail?.hasPending?.()??false,hasSending:()=>detail?.hasSending()??disposeDetail?.hasSending?.()??false,
    destroy(){disposed=true;clearTimeout(retryTimer);disposeDetail?.();window.removeEventListener('focus',retry);window.removeEventListener('online',retry);window.removeEventListener('wg-panel-change',onChange);document.removeEventListener('visibilitychange',visibility);}
  };
}
