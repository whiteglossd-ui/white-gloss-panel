import {otherPreviewType,renderFileContent} from './file-content.js';
// Private originals stay in the panel. No object URLs, remote viewer or automatic new tab.
let activePreview=null;
const types=new Set(['application/pdf','image/jpeg','image/png','image/webp','image/gif']);
export const canPreviewDocument=mime=>types.has(mime)||otherPreviewType(mime);
const uuid='[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const uuidPattern=new RegExp('^'+uuid+'$','i');
const filePath=new RegExp('^/api/(?:accounting/document|advisor/document|mailbox/attachment|cloud/file|asset|whatsapp/(?:media|outgoing-file)|portal/business/photo|chats/t/'+uuid+'/file|kundenchat/[a-f0-9]{64}/file)/'+uuid+'$','i');
const maxPdfBytes=15*1024*1024;
export async function renderPdfInPanel({url,content,status,signal,isClosed,fullscreen=false}){
 status.textContent='PDF-Ansicht wird vorbereitet …';
 const pdfjs=await import('/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc='/pdf.worker.mjs';
 if(isClosed())return;
 let source;
 if(url.startsWith('/api/whatsapp/media/')){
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

export function openReceiptPreview({url,mime,name='Dokument',opener=document.activeElement,sourceRoot=opener,renderPdf=renderPdfInPanel,fullscreen=true,gallery=null,actions=[]}){
 if(!canPreviewDocument(mime))throw Error('Für dieses Dateiformat ist keine Dokumentvorschau verfügbar.');
 const original=validateDocumentUrl(url);activePreview?.();
 const dialog=document.createElement('dialog');dialog.className='modal receipt-preview'+(fullscreen?' receipt-preview-full':'');dialog.setAttribute('aria-label','Dokumentvorschau');
 dialog.innerHTML='<div class="modalhead"><h2></h2><button type="button" data-receipt-close aria-label="Vorschau schließen">×</button></div><div class="modalbody"><p data-receipt-status role="status" aria-live="polite"></p><div class="receipt-preview-content"></div><div class="receipt-preview-actions"><a class="button smallbtn" data-receipt-download>Original herunterladen</a><button type="button" data-receipt-close>Schließen</button></div><p class="hint">Die Originaldatei bleibt unverändert. Heruntergeladene Dateien können außerhalb des geschützten Panels liegen.</p></div>';
 dialog.querySelector('h2').textContent=name;
 const content=dialog.querySelector('.receipt-preview-content'),status=dialog.querySelector('[data-receipt-status]'),download=dialog.querySelector('[data-receipt-download]');
 download.href=original.pathname+original.search;download.download=name;
 let closed=false,timer=null;const abort=new AbortController();
 const close=()=>{
  if(closed)return;closed=true;abort.abort();clearTimeout(timer);observer.disconnect();
  for(const event of ['popstate','hashchange','pagehide'])window.removeEventListener(event,close);
  for(const media of content.querySelectorAll('iframe,img,audio,video')){media.removeAttribute('src');media.remove();}
  // iOS Safari gibt Canvas-Speicher erst frei, wenn die Fläche 0 ist; sonst scheitern spätere Vorschauen.
  for(const canvas of content.querySelectorAll('canvas'))canvas.width=canvas.height=0;content.replaceChildren();
  if(dialog.open)dialog.close();dialog.remove();if(activePreview===close)activePreview=null;
  if(opener?.isConnected)opener.focus();
 };
 const observer=new window.MutationObserver(()=>{if(!dialog.isConnected||sourceRoot&&!sourceRoot.isConnected)close();});
 const showError=()=>{if(closed)return;clearTimeout(timer);status.classList.add('error');status.textContent='Die Vorschau konnte nicht geladen werden. Du kannst das Original herunterladen oder die Ansicht schließen.';};
 const controls=dialog.querySelector('[data-receipt-download]').parentElement;
 const addAction=(title,run)=>{
  const button=document.createElement('button');button.type='button';button.textContent=title;
  button.addEventListener('click',run);controls.prepend(button);return button;
 };
 const selector=['[data-full],.chat-pdf','[data-wa-preview]','[data-mail-receipt-open]','[data-finance-gallery]','[data-file-preview]'].find(value=>opener?.matches?.(value));
 const group=sourceRoot!==opener?sourceRoot:opener?.closest?.('.photos,.photo-gallery,#finance-workspace,section');
 const peers=gallery??(selector&&group?[...group.querySelectorAll(selector)]:[]);
 const position=peers.indexOf(opener);
 if(position>=0&&peers.length>1){
  for(const [label,index] of [['Nächste Datei',position+1],['Vorherige Datei',position-1]]){
   const peer=peers[index];addAction(label,()=>{close();peer?.click();}).disabled=!peer;
  }
 }
 for(const action of actions)addAction(action.label,()=>{close();action.run();});
 if(mime.startsWith('image/')){
  status.textContent='Vorschau wird geladen …';const image=document.createElement('img');image.dataset.receiptImage='';image.alt=name;
  image.addEventListener('load',()=>{if(!closed){clearTimeout(timer);status.textContent='';}});image.addEventListener('error',showError);
  image.src=original.pathname+original.search;content.append(image);
  let zoomed=false;
  const zoom=addAction('Vergrößern',()=>{zoomed=!zoomed;image.classList.toggle('receipt-image-zoom',zoomed);zoom.textContent=zoomed?'Einpassen':'Vergrößern';zoom.setAttribute('aria-pressed',String(zoomed));});
 }else if(/^(audio|video)\//.test(mime)){
  const media=document.createElement(mime.split('/')[0]);media.controls=true;media.preload='metadata';media.setAttribute('playsinline','');
  media.addEventListener('error',showError);media.src=original.pathname+original.search;content.append(media);
 }else status.textContent=mime==='application/pdf'?'PDF-Vorschau wird geladen …':'Vorschau wird geladen …';
 document.body.append(dialog);activePreview=close;
 for(const event of ['popstate','hashchange','pagehide'])window.addEventListener(event,close);
 observer.observe(document.body,{childList:true,subtree:true});
 dialog.addEventListener('cancel',event=>{event.preventDefault();close();});dialog.addEventListener('close',close);
 for(const button of dialog.querySelectorAll('[data-receipt-close]'))button.addEventListener('click',close);
 if(mime.startsWith('image/'))timer=setTimeout(showError,15000);
 try{dialog.showModal();dialog.querySelector('[data-receipt-close]').focus();}catch(error){close();throw error;}
 if(mime==='application/pdf')void renderPdf({url:original.pathname+original.search,content,status,signal:abort.signal,isClosed:()=>closed,fullscreen}).catch(()=>{if(!closed)showError();});
 if(!/^(image|audio|video)\//.test(mime)&&mime!=='application/pdf')void renderFileContent({url:original.pathname+original.search,mime,name,content,status,signal:abort.signal}).catch(error=>{if(!closed)status.textContent=error.message||'Vorschau nicht verfügbar.';});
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
      if(link.isConnected)openReceiptPreview({url:url.href,mime,name:link.dataset.fileName||link.textContent.trim(),opener:link,fullscreen:true});
    }catch(error){
      if(!link.isConnected)return;
      let status=link.nextElementSibling;
      if(!status?.hasAttribute('data-file-error')){status=link.ownerDocument.createElement('span');status.dataset.fileError='';status.setAttribute('role','status');link.after(status);}
      status.textContent=error.message;
    }
  });
}
