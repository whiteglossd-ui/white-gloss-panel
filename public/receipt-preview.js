// Private originals stay in the panel. No object URLs, remote viewer or automatic new tab.
let activePreview=null;
const types=new Set(['application/pdf','image/jpeg','image/png','image/webp']);
async function renderPdfInPanel({url,content,status,signal,isClosed}){
 const pdfjs=await import('/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc='/pdf.worker.mjs';
 const response=await fetch(url,{credentials:'same-origin',signal,cache:'no-store'});
 if(!response.ok||!response.headers.get('content-type')?.toLowerCase().includes('application/pdf'))throw Error('PDF konnte nicht gelesen werden.');
 const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length<30||bytes.length>12*1024*1024||new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw Error('PDF-Datei ist ungültig oder zu groß.');
 const task=pdfjs.getDocument({data:bytes,useSystemFonts:true});signal.addEventListener('abort',()=>task.destroy(),{once:true});
 const document=await task.promise;if(isClosed())return;
 let pageNumber=1,renderTask=null;
 const controls=content.ownerDocument.createElement('div');controls.className='receipt-preview-pages';
 const previous=content.ownerDocument.createElement('button'),next=content.ownerDocument.createElement('button'),label=content.ownerDocument.createElement('span');
 previous.type=next.type='button';previous.textContent='← Vorherige Seite';next.textContent='Nächste Seite →';controls.append(previous,label,next);
 const canvas=content.ownerDocument.createElement('canvas');canvas.setAttribute('aria-label','PDF-Seite');content.append(controls,canvas);
 async function show(number){if(isClosed())return;renderTask?.cancel();pageNumber=number;previous.disabled=number<=1;next.disabled=number>=document.numPages;label.textContent=`Seite ${number} von ${document.numPages}`;status.textContent='PDF-Seite wird angezeigt …';
  const page=await document.getPage(number);if(isClosed())return;const base=page.getViewport({scale:1}),scale=Math.min(2,Math.max(0.5,(content.clientWidth||850)/base.width)),viewport=page.getViewport({scale});canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);renderTask=page.render({canvasContext:canvas.getContext('2d'),viewport});await renderTask.promise;if(!isClosed())status.textContent='';}
 previous.addEventListener('click',()=>show(pageNumber-1).catch(()=>{status.textContent='PDF-Seite konnte nicht angezeigt werden.';}));next.addEventListener('click',()=>show(pageNumber+1).catch(()=>{status.textContent='PDF-Seite konnte nicht angezeigt werden.';}));
 await show(1);
}
function receiptUrl(value){
 const url=new URL(value,window.location.href);
 if(url.origin!==window.location.origin||url.username||url.password||url.hash||!/^\/api\/(?:accounting\/document|mailbox\/attachment)\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(url.pathname)||[...url.searchParams].some(([key,value])=>key!=='test'||value!=='true'))throw Error('Diese Belegadresse kann nicht im Panel geöffnet werden.');
 return url;
}

export function openReceiptPreview({url,mime,name='Beleg',opener=document.activeElement,sourceRoot=opener,renderPdf=renderPdfInPanel}){
 if(!types.has(mime))throw Error('Für dieses Dateiformat ist keine Belegvorschau verfügbar.');
 const original=receiptUrl(url);activePreview?.();
 const dialog=document.createElement('dialog');dialog.className='modal receipt-preview';dialog.setAttribute('aria-label','Belegvorschau');
 dialog.innerHTML='<div class="modalhead"><h2></h2><button type="button" data-receipt-close aria-label="Belegvorschau schließen">×</button></div><div class="modalbody"><p data-receipt-status role="status" aria-live="polite"></p><div class="receipt-preview-content"></div><div class="receipt-preview-actions"><a class="button smallbtn" data-receipt-download>Original herunterladen</a><button type="button" data-receipt-close>Zurück zu den Belegen</button></div><p class="hint">Die Originaldatei bleibt unverändert. Heruntergeladene Dateien können außerhalb des geschützten Panels liegen.</p></div>';
 dialog.querySelector('h2').textContent=name;
 const content=dialog.querySelector('.receipt-preview-content'),status=dialog.querySelector('[data-receipt-status]'),download=dialog.querySelector('[data-receipt-download]');
 download.href=original.pathname+original.search;download.download=name;
 let closed=false,timer=null;const abort=new AbortController();
 const close=()=>{
  if(closed)return;closed=true;abort.abort();clearTimeout(timer);observer.disconnect();
  for(const event of ['popstate','hashchange','pagehide'])window.removeEventListener(event,close);
  for(const media of content.querySelectorAll('iframe,img')){media.removeAttribute('src');media.remove();}content.replaceChildren();
  if(dialog.open)dialog.close();dialog.remove();if(activePreview===close)activePreview=null;
  if(opener?.isConnected)opener.focus();
 };
 const observer=new window.MutationObserver(()=>{if(!dialog.isConnected||sourceRoot&&!sourceRoot.isConnected)close();});
 const showError=()=>{if(closed)return;clearTimeout(timer);status.classList.add('error');status.textContent='Die Vorschau konnte nicht geladen werden. Du kannst das Original herunterladen oder die Ansicht schließen.';};
 if(mime.startsWith('image/')){
  status.textContent='Belegvorschau wird geladen …';const image=document.createElement('img');image.dataset.receiptImage='';image.alt=name;
  image.addEventListener('load',()=>{if(!closed){clearTimeout(timer);status.textContent='';}});image.addEventListener('error',showError);
  image.src=original.pathname+original.search;content.append(image);
 }else status.textContent='PDF-Vorschau wird geladen …';
 document.body.append(dialog);activePreview=close;
 for(const event of ['popstate','hashchange','pagehide'])window.addEventListener(event,close);
 observer.observe(document.body,{childList:true,subtree:true});
 dialog.addEventListener('cancel',event=>{event.preventDefault();close();});dialog.addEventListener('close',close);
 for(const button of dialog.querySelectorAll('[data-receipt-close]'))button.addEventListener('click',close);
 if(mime.startsWith('image/'))timer=setTimeout(showError,15000);
 try{dialog.showModal();dialog.querySelector('[data-receipt-close]').focus();}catch(error){close();throw error;}
 if(mime==='application/pdf')void renderPdf({url:original.pathname+original.search,content,status,signal:abort.signal,isClosed:()=>closed}).catch(()=>{if(!closed)showError();});
 return close;
}
