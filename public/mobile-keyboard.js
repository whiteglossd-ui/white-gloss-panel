// Handy-Tastatur: iOS Safari und Android Chrome verkleinern beim Tippen nur den sichtbaren Bereich
// (visualViewport), nicht 100dvh. Ohne Ausgleich schiebt der Browser die Seite hoch, Kopf und Verlauf
// verschwinden und die Navigationsleiste kann über der Eingabe liegen.
// Lösung: Bei offener Tastatur Navigationsleiste ausblenden; ein Chat füllt genau den sichtbaren Bereich.
const editable='textarea,select,[contenteditable="true"],[contenteditable=""],input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=reset]):not([type=file]):not([type=range]):not([type=color]):not([type=hidden])';
export const chatHosts='.wa-chat,.messages-panel-thread,.chat-page .chat-shell';
// Unterschied ab dem eine Bildschirmtastatur angenommen wird (Adressleisten-Wechsel bleibt darunter).
const keyboardThreshold=120;

export function keyboardState({innerHeight,viewportHeight,scale,typing,narrow}){
 return Boolean(typing&&narrow&&Math.abs((scale??1)-1)<0.05&&innerHeight-viewportHeight>keyboardThreshold);
}

export function installMobileKeyboard(win=window){
 const viewport=win.visualViewport,doc=win.document,root=doc.documentElement;
 if(!viewport||root.dataset.mobileKeyboard)return;
 root.dataset.mobileKeyboard='ready';
 const narrow=win.matchMedia('(max-width:850px)');
 let host=null,frame=0;
 const scroller=element=>element?.querySelector('.whatsapp-messages,.chat-scroll');
 const release=()=>{if(!host)return;host.classList.remove('kb-chat-host');host=null;root.classList.remove('kb-chat');};
 const update=()=>{
  frame=0;
  const active=doc.activeElement,typing=Boolean(active?.matches?.(editable));
  const open=keyboardState({innerHeight:win.innerHeight,viewportHeight:viewport.height,scale:viewport.scale,typing,narrow:narrow.matches});
  root.classList.toggle('kb-open',open);
  const next=open?active.closest(chatHosts):null;
  if(host&&!host.isConnected)release();
  if(next!==host){
   release();
   if(next){
    const list=scroller(next),atEnd=!list||list.scrollHeight-list.scrollTop-list.clientHeight<80;
    host=next;host.classList.add('kb-chat-host');root.classList.add('kb-chat');
    // Wer unten im Verlauf war, sieht nach dem Verkleinern weiter die neueste Nachricht.
    if(atEnd&&list)win.requestAnimationFrame(()=>{list.scrollTop=list.scrollHeight;});
   }
  }
  if(host){
   root.style.setProperty('--vv-top',Math.max(0,Math.round(viewport.offsetTop))+'px');
   root.style.setProperty('--vv-height',Math.round(viewport.height)+'px');
  }
 };
 const schedule=()=>{if(!frame)frame=win.requestAnimationFrame(update);};
 viewport.addEventListener('resize',schedule);
 viewport.addEventListener('scroll',schedule);
 doc.addEventListener('focusin',schedule);
 // Beim Wechsel zwischen zwei Feldern kommt focusout vor focusin: erst danach prüfen.
 doc.addEventListener('focusout',()=>win.setTimeout(schedule,60));
 win.addEventListener('pagehide',release);
}
