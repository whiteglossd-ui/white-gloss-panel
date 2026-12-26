import {otherPreviewType,renderFileContent} from './file-content.js';
// Private originals stay in the panel. No object URLs, remote viewer or automatic new tab.
let activePreview=null;
const types=new Set(['application/pdf','image/jpeg','image/png','image/webp','image/gif']);
export const canPreviewDocument=mime=>types.has(mime)||otherPreviewType(mime);
const uuid='[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const uuidPattern=new RegExp('^'+uuid+'$','i');
const filePath=new RegExp('^/api/(?:accounting/document|advisor/document|mailbox/attachment|cloud/file|order-media/'+uuid+'|asset|whatsapp/(?:media|outgoing-file)|portal/business/photo|chats/t/'+uuid+'/file|kundenchat/[a-f0-9]{64}/file)/'+uuid+'$','i');
const maxPdfBytes=100_000_000;
export async function renderPdfInPanel({url,content,status,signal,isClosed,fullscreen=false}){
 status.textContent='PDF-Ansicht wird vorbereitet …';
 const pdfjs=await import('/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc='/pdf.worker.mjs';
 if(isClosed())return;
 let source;
 if(/^\/api\/(?:whatsapp\/media|chats\/t|kundenchat|order-media|cloud\/file)\//.test(url)){
  // The private WhatsApp endpoint verifies and stores the original before serving byte ranges.
  // Fetch only the required PDF sections, including for large mobile documents.
  source={url,disableStream:true,disableAutoFetch:true,rangeChunkSize:256*1024};
 }else{
  status.textContent='Original wird geladen …';
  const response=await fetch(url,{credentials:'same-origin',signal,cache:'no-store'});
  if(!response.ok||Number(response.headers.get('content-length'))>maxPdfBytes||!response.headers.get('content-type')?.toLowerCase().includes('application/pdf'))throw Error('PDF konnte nicht gelesen werden.');
  const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length<30||bytes.length>maxPdfBytes||new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw Error('PDF-Datei ist ungültig oder zu groß.');
  source={data:bytes};
 }
 if(isClosed())return;
 status.textContent='PDF-Seiten werden gelesen …';
 const task=pdfjs.getDocument({...source,useSystemFonts:true,isEvalSupported:false});signal.addEventListener('abort',()=>task.destroy(),{once:true});
 const document=await task.promise;if(isClosed())return;
 let pageNumber=1,renderTask=null,zoom=1;
 const make=(tag,text,cls)=>{const node=content.ownerDocument.createElement(tag);if(text)node.textContent=text;if(cls)node.className=cls;return node;};
 const controls=make('div','','receipt-preview-pages');
 const previous=make('button',fullscreen?'←':'← Vorherige Seite'),next=make('button',fullscreen?'→':'Nächste Seite →'),label=make('span');
 previous.type=next.type='button';previous.setAttribute('aria-label','Vorherige Seite');next.setAttribute('aria-label','Nächste Seite');controls.append(previous,label,next);
 const zoomOut=make('button','−','receipt-preview-zoom'),zoomFit=make('button','Breite','receipt-preview-zoom'),zoomIn=make('button','+','receipt-preview-zoom');
 if(fullscreen){for(const button of [zoomOut,zoomFit,zoomIn])button.type='button';zoomOut.setAttribute('aria-label','Verkleinern');zoomIn.setAttribute('aria-label','Vergrößern');zoomFit.setAttribute('aria-label','Auf Bildschirmbreite');controls.append(zoomOut,zoomFit,zoomIn);}
 const canvas=make('canvas');canvas.setAttribute('aria-label','PDF-Seite');
 const sheet=make('div','','receipt-preview-sheet');sheet.append(canvas);content.append(controls,sheet);
 async function show(number){if(isClosed())return;renderTask?.cancel();pageNumber=number;previous.disabled=number<=1;next.disabled=number>=document.numPages;zoomOut.disabled=zoom<=0.5;zoomIn.disabled=zoom>=4;label.textContent=`Seite ${number} von ${document.numPages}`;status.textContent='PDF-Seite wird angezeigt …';
  const page=await document.getPage(number);if(isClosed())return;const base=page.getViewport({scale:1}),fit=(fullscreen&&sheet.clientWidth?sheet.clientWidth-16:sheet.clientWidth||content.clientWidth||850)/base.width;
  // Fullscreen: sharp on retina screens, capped below the iOS Safari canvas limit (about 16.7 MP).
  const scale=fullscreen?Math.min(6,Math.max(0.2,fit*zoom)):Math.min(2,Math.max(0.5,fit)),viewport=page.getViewport({scale});
  const ratio=fullscreen?Math.max(0.05,Math.min(window.devicePixelRatio||1,3,Math.sqrt(16000000/Math.max(1,viewport.width*viewport.height)))):1;
  canvas.width=Math.ceil(viewport.width*ratio);canvas.height=Math.ceil(viewport.height*ratio);
  if(fullscreen){canvas.style.width=Math.ceil(viewport.width)+'px';canvas.style.height=Math.ceil(viewport.height)+'px';}
  renderTask=page.render({canvasContext:canvas.getContext('2d'),viewport,...(ratio!==1?{transform:[ratio,0,0,ratio,0,0]}:{})});await renderTask.promise;if(!isClosed())status.textContent='';}
 const failed=()=>{status.textContent='PDF-Seite konnte nicht angezeigt werden.';};
 previous.addEventListener('click',()=>show(pageNumber-1).catch(failed));next.addEventListener('click',()=>show(pageNumber+1).catch(failed));
 zoomOut.addEventListener('click',()=>{zoom=Math.max(0.5,zoom/1.25);show(pageNumber).catch(failed);});
 zoomIn.addEventListener('click',()=>{zoom=Math.min(4,zoom*1.25);show(pageNumber).catch(failed);});
 zoomFit.addEventListener('click',()=>{zoom=1;sheet.scrollTo?.(0,0);show(pageNumber).catch(failed);});
 await show(1);
 // Drehen des Handys: in Bildschirmbreite neu zeichnen, solange nicht manuell gezoomt ist.
 if(fullscreen&&typeof window.ResizeObserver==='function'){
  let width=sheet.clientWidth,timer=0;
  const observer=new window.ResizeObserver(()=>{if(isClosed()){observer.disconnect();return;}if(Math.abs(sheet.clientWidth-width)<24||zoom!==1)return;width=sheet.clientWidth;clearTimeout(timer);timer=setTimeout(()=>show(pageNumber).catch(failed),150);});
  observer.observe(sheet);signal.addEventListener('abort',()=>{observer.disconnect();clearTimeout(timer);},{once:true});
 }
}
export function validateDocumentUrl(value){
 const url=new URL(value,window.location.href),params=url.searchParams;
 const protocol=url.pathname==='/api/protocol/pdf',invoice=url.pathname==='/api/invoice/pdf';
 const calendar=url.pathname==='/api/calendar.ics',books=url.pathname==='/api/books/download';
 const period=url.pathname==='/api/books/period',advisorInvoice=url.pathname==='/api/advisor/invoice-pdf';
 const bankAttachment=new RegExp('^/api/accounting/qonto-overview/transaction/[1-9][0-9]{0,14}/attachment/'+uuid+'$','i').test(url.pathname);
 const keys=new Set(['test']);
 if(bankAttachment)keys.add('preview');
 if(advisorInvoice){keys.add('orderId');keys.add('invoiceId');}
 if(protocol||invoice||books||period)keys.add('id');
 if(protocol)keys.add('kind');
 const paramsValid=[...params.keys()].every(key=>keys.has(key)&&params.getAll(key).length===1)&&(!params.has('test')||params.get('test')==='true');
 const generated=(protocol||invoice||books)&&uuidPattern.test(params.get('id')??'')&&(!protocol||['acceptance','intake','return'].includes(params.get('kind')));
 const bookPeriod=period&&/^[1-9][0-9]{0,15}$/.test(params.get('id')??'');
 const archiveInvoice=advisorInvoice&&['orderId','invoiceId'].every(k=>uuidPattern.test(params.get(k)??''));
 const secondaryInvoice=new RegExp('^/api/order-invoices/'+uuid+'/'+uuid+'/pdf$','i').test(url.pathname);
 const allowedPath=filePath.test(url.pathname)||generated||calendar||bookPeriod||archiveInvoice||secondaryInvoice||(bankAttachment&&params.get('preview')==='true');
 if(url.origin!==window.location.origin||url.username||url.password||url.hash||!paramsValid||!allowedPath)throw Error('Diese Dokumentadresse kann nicht im Panel geöffnet werden.');
 return url;
}

export function openReceiptPreview({url,mime,name='Dokument',opener=document.activeElement,sourceRoot=opener,renderPdf=renderPdfInPanel,fullscreen=false,items=null,index=0,orderId=null,onDelete=null}){
 const list=(Array.isArray(items)&&items.length?items:[{url,mime,name,orderId,onDelete}]).map(entry=>({...entry,name:entry.name||'Dokument'}));
 let current=Math.max(0,Math.min(index,list.length-1));
 const initial=list[current];
 if(!canPreviewDocument(initial.mime))throw Error('Für dieses Dateiformat ist keine Dokumentvorschau verfügbar.');
 validateDocumentUrl(initial.url);
 activePreview?.();
 const dialog=document.createElement('dialog');dialog.className='modal receipt-preview'+(fullscreen?' receipt-preview-full':'');dialog.setAttribute('aria-label','Dokumentvorschau');
 dialog.innerHTML=`<div class="modalhead"><div class="receipt-preview-title"><h2></h2><span class="receipt-preview-counter" data-receipt-counter hidden></span></div><div class="receipt-preview-head-actions"><button type="button" class="smallbtn" data-receipt-prev aria-label="Vorherige Datei" hidden>←</button><button type="button" class="smallbtn" data-receipt-next aria-label="Nächste Datei" hidden>→</button><button type="button" class="fz-icon" data-receipt-close aria-label="Vorschau schließen"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div></div><div class="modalbody"><p data-receipt-status role="status" aria-live="polite"></p><div class="receipt-preview-content"></div><div class="receipt-preview-actions"><a class="button smallbtn" data-receipt-download aria-label="Original herunterladen">Herunterladen</a><a class="button smallbtn" data-receipt-order hidden>Zum Auftrag öffnen</a><button type="button" class="smallbtn danger" data-receipt-delete hidden>Löschen</button><button type="button" class="smallbtn" data-receipt-close>Schließen</button></div><p class="hint">Die Originaldatei bleibt unverändert. Heruntergeladene Dateien können außerhalb des geschützten Panels liegen.</p></div>`;
 const titleEl=dialog.querySelector('h2'),counterEl=dialog.querySelector('[data-receipt-counter]');
 const prevBtn=dialog.querySelector('[data-receipt-prev]'),nextBtn=dialog.querySelector('[data-receipt-next]');
 const content=dialog.querySelector('.receipt-preview-content'),status=dialog.querySelector('[data-receipt-status]');
 const download=dialog.querySelector('[data-receipt-download]'),orderBtn=dialog.querySelector('[data-receipt-order]'),deleteBtn=dialog.querySelector('[data-receipt-delete]');
 let closed=false,timer=null,itemAbort=null;
 const clearContent=()=>{
  itemAbort?.abort();itemAbort=null;clearTimeout(timer);timer=null;
  for(const media of content.querySelectorAll('iframe,img,audio,video')){media.removeAttribute('src');media.remove();}
  for(const canvas of content.querySelectorAll('canvas'))canvas.width=canvas.height=0;
  content.replaceChildren();
 };
 const close=()=>{
  if(closed)return;closed=true;clearContent();observer.disconnect();
  for(const event of ['popstate','hashchange','pagehide'])window.removeEventListener(event,close);
  window.removeEventListener('keydown',onKey);
  if(dialog.open)dialog.close();dialog.remove();if(activePreview===close)activePreview=null;
  if(opener?.isConnected)opener.focus();
 };
 const observer=new window.MutationObserver(()=>{if(!dialog.isConnected||sourceRoot&&!sourceRoot.isConnected)close();});
 const showError=()=>{if(closed)return;clearTimeout(timer);status.classList.add('error');status.textContent='Die Vorschau konnte nicht geladen werden. Du kannst das Original herunterladen oder die Ansicht schließen.';};
 const showItem=idx=>{
  if(closed||!list.length)return;
  current=Math.max(0,Math.min(idx,list.length-1));
  const entry=list[current];
  clearContent();
  status.classList.remove('error');
  titleEl.textContent=entry.name;
  const multi=list.length>1;
  counterEl.hidden=!multi;counterEl.textContent=multi?`${current+1} / ${list.length}`:'';
  prevBtn.hidden=!multi;nextBtn.hidden=!multi;
  prevBtn.disabled=current<=0;nextBtn.disabled=current>=list.length-1;
  let original;
  try{original=validateDocumentUrl(entry.url);}catch(err){status.classList.add('error');status.textContent=err.message;return;}
  download.href=original.pathname+original.search;download.download=entry.name;
  const targetOrder=entry.orderId??orderId;
  if(targetOrder){orderBtn.hidden=false;orderBtn.href='#auftrag='+encodeURIComponent(targetOrder);}else{orderBtn.hidden=true;orderBtn.removeAttribute('href');}
  const delFn=entry.onDelete??onDelete;
  deleteBtn.hidden=typeof delFn!=='function';
  if(!canPreviewDocument(entry.mime)){status.textContent='Für dieses Dateiformat ist keine Vorschau verfügbar. Nutze „Herunterladen“.';return;}
  itemAbort=new AbortController();
  const signal=itemAbort.signal;
  if(entry.mime.startsWith('image/')){
   status.textContent='Vorschau wird geladen …';
   let zoom=1;
   const controls=document.createElement('div');controls.className='receipt-preview-pages receipt-image-tools';
   const zOut=document.createElement('button');zOut.type='button';zOut.textContent='−';zOut.className='receipt-preview-zoom';zOut.setAttribute('aria-label','Verkleinern');
   const zLabel=document.createElement('button');zLabel.type='button';zLabel.textContent='100 %';zLabel.className='receipt-preview-zoom';zLabel.setAttribute('aria-label','Zoom zurücksetzen');
   const zIn=document.createElement('button');zIn.type='button';zIn.textContent='+';zIn.className='receipt-preview-zoom';zIn.setAttribute('aria-label','Vergrößern');
   controls.append(zOut,zLabel,zIn);
   const stage=document.createElement('div');stage.className='receipt-preview-sheet receipt-image-stage';
   const image=document.createElement('img');image.dataset.receiptImage='';image.alt=entry.name;
   const applyZoom=()=>{
    zOut.disabled=zoom<=0.5;zIn.disabled=zoom>=4;zLabel.textContent=Math.round(zoom*100)+' %';
    image.style.transform=zoom===1?'':`scale(${zoom})`;
    stage.classList.toggle('is-zoomed',zoom>1);
   };
   zOut.addEventListener('click',()=>{zoom=Math.max(0.5,Math.round((zoom-0.25)*100)/100);applyZoom();});
   zIn.addEventListener('click',()=>{zoom=Math.min(4,Math.round((zoom+0.25)*100)/100);applyZoom();});
   zLabel.addEventListener('click',()=>{zoom=1;applyZoom();});
   image.addEventListener('dblclick',()=>{zoom=zoom>1?1:2;applyZoom();});
   image.addEventListener('load',()=>{if(!closed&&!signal.aborted){clearTimeout(timer);status.textContent='';}});
   image.addEventListener('error',()=>{if(!signal.aborted)showError();});
   image.src=original.pathname+original.search;
   stage.append(image);content.append(controls,stage);applyZoom();
   timer=setTimeout(()=>{if(!signal.aborted)showError();},15000);
  }else if(/^(audio|video)\//.test(entry.mime)){
   const media=document.createElement(entry.mime.split('/')[0]);media.controls=true;media.preload='metadata';media.setAttribute('playsinline','');
   media.addEventListener('error',()=>{if(!signal.aborted)showError();});media.src=original.pathname+original.search;content.append(media);
  }else if(entry.mime==='application/pdf'){
   status.textContent='PDF-Vorschau wird geladen …';
   void renderPdf({url:original.pathname+original.search,content,status,signal,isClosed:()=>closed||signal.aborted,fullscreen}).catch(()=>{if(!closed&&!signal.aborted)showError();});
  }else{
   status.textContent='Vorschau wird geladen …';
   void renderFileContent({url:original.pathname+original.search,mime:entry.mime,name:entry.name,content,status,signal}).catch(error=>{if(!closed&&!signal.aborted)status.textContent=error.message||'Vorschau nicht verfügbar.';});
  }
 };
 const onKey=event=>{
  if(closed||!dialog.open)return;
  if(event.key==='ArrowLeft'&&current>0){event.preventDefault();showItem(current-1);}
  else if(event.key==='ArrowRight'&&current<list.length-1){event.preventDefault();showItem(current+1);}
 };
 // Wischen blättert durch Bilder. Vergrößerte Bilder und zwei Finger bleiben dem Verschieben und Zoomen vorbehalten.
 let swipe=null;
 content.addEventListener('touchstart',event=>{
  const stage=event.target.closest?.('.receipt-image-stage'),touch=event.touches[0];
  swipe=stage&&!stage.classList.contains('is-zoomed')&&event.touches.length===1&&(window.visualViewport?.scale??1)<1.05?{x:touch.clientX,y:touch.clientY}:null;
 },{passive:true});
 content.addEventListener('touchcancel',()=>{swipe=null;});
 content.addEventListener('touchend',event=>{
  const start=swipe,end=event.changedTouches[0];swipe=null;
  if(!start||!end||event.touches.length)return;
  const dx=end.clientX-start.x,dy=end.clientY-start.y;
  if(Math.abs(dx)<50||Math.abs(dx)<Math.abs(dy)*1.5)return;
  const target=current+(dx<0?1:-1);
  if(target>=0&&target<list.length)showItem(target);
 });
 prevBtn.addEventListener('click',()=>{if(current>0)showItem(current-1);});
 nextBtn.addEventListener('click',()=>{if(current<list.length-1)showItem(current+1);});
 orderBtn.addEventListener('click',()=>close());
 deleteBtn.addEventListener('click',async()=>{
  const entry=list[current],delFn=entry?.onDelete??onDelete;
  if(typeof delFn!=='function')return;
  deleteBtn.disabled=true;
  try{
   const removed=await delFn(entry);
   if(removed===false){deleteBtn.disabled=false;return;}
   list.splice(current,1);
   if(!list.length){close();return;}
   deleteBtn.disabled=false;
   showItem(Math.min(current,list.length-1));
  }catch(error){
   deleteBtn.disabled=false;
   status.classList.add('error');
   status.textContent=error.message||'Löschen fehlgeschlagen.';
  }
 });
 document.body.append(dialog);activePreview=close;
 for(const event of ['popstate','hashchange','pagehide'])window.addEventListener(event,close);
 window.addEventListener('keydown',onKey);
 observer.observe(document.body,{childList:true,subtree:true});
 dialog.addEventListener('cancel',event=>{event.preventDefault();close();});dialog.addEventListener('close',close);
 for(const button of dialog.querySelectorAll('[data-receipt-close]'))button.addEventListener('click',close);
 try{dialog.showModal();dialog.querySelector('[data-receipt-close]').focus();}catch(error){close();throw error;}
 showItem(current);
 return close;
}

export function mountFileLinks(root){
  root.addEventListener('click',async event=>{
    const link=event.target.closest?.('a[data-file-preview]');
    if(!link||event.defaultPrevented||event.ctrlKey||event.metaKey||event.shiftKey)return;
    event.preventDefault();
    let mime=link.dataset.filePreview;
    try{
      const url=validateDocumentUrl(link.href);
      if(mime==='auto'){
        const res=await fetch(url,{headers:{Range:'bytes=0-31'},credentials:'same-origin',cache:'no-store',redirect:'error'});
        const type=res.headers.get('content-type')?.split(';')[0];await res.body?.cancel();
        if(!res.ok)throw Error('Datei ist nicht verfügbar.');
        mime=type||'application/octet-stream';
      }
      if(!link.isConnected)return;
      const scope=link.closest('.evidence-media,.photos,.workshop-photos,.inquiry-photos,[data-preview-group]');
      const siblings=scope?[...scope.querySelectorAll('a[data-file-preview]')]:[link];
      const items=siblings.map(el=>({url:el.href,mime:el===link?mime:(el.dataset.filePreview==='auto'?mime:el.dataset.filePreview),name:el.dataset.fileName||el.textContent.trim()||'Dokument',orderId:el.dataset.orderId||null})).filter(it=>canPreviewDocument(it.mime));
      const idx=Math.max(0,siblings.indexOf(link));
      openReceiptPreview({url:url.href,mime,name:link.dataset.fileName||link.textContent.trim(),opener:link,fullscreen:true,items:items.length?items:null,index:idx,orderId:link.dataset.orderId||null});
    }catch(error){
      if(!link.isConnected)return;
      let status=link.nextElementSibling;
      if(!status?.hasAttribute('data-file-error')){status=link.ownerDocument.createElement('span');status.dataset.fileError='';status.setAttribute('role','status');link.after(status);}
      status.textContent=error.message;
    }
  });
}
