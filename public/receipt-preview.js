// Private originals stay in the panel. No object URLs, remote viewer or automatic new tab.
let activePreview=null;
const types=new Set(['application/pdf','image/jpeg','image/png','image/webp']);
function receiptUrl(value){
 const url=new URL(value,window.location.href);
 if(url.origin!==window.location.origin||url.username||url.password||url.hash||!/^\/api\/(?:accounting\/document|mailbox\/attachment)\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(url.pathname)||[...url.searchParams].some(([key,value])=>key!=='test'||value!=='true'))throw Error('Diese Belegadresse kann nicht im Panel geöffnet werden.');
 return url;
}

export function openReceiptPreview({url,mime,name='Beleg',opener=document.activeElement,sourceRoot=opener}){
 if(!types.has(mime))throw Error('Für dieses Dateiformat ist keine Belegvorschau verfügbar.');
 const original=receiptUrl(url);activePreview?.();
 const dialog=document.createElement('dialog');dialog.className='modal receipt-preview';dialog.setAttribute('aria-label','Belegvorschau');
 dialog.innerHTML='<div class="modalhead"><h2></h2><button type="button" data-receipt-close aria-label="Belegvorschau schließen">×</button></div><div class="modalbody"><p data-receipt-status role="status" aria-live="polite"></p><div class="receipt-preview-content"></div><div class="receipt-preview-actions"><a class="button smallbtn" data-receipt-download>Original herunterladen</a><button type="button" data-receipt-close>Zurück zu den Belegen</button></div><p class="hint">Die Originaldatei bleibt unverändert. Heruntergeladene Dateien können außerhalb des geschützten Panels liegen.</p></div>';
 dialog.querySelector('h2').textContent=name;
 const content=dialog.querySelector('.receipt-preview-content'),status=dialog.querySelector('[data-receipt-status]'),download=dialog.querySelector('[data-receipt-download]');
 download.href=original.pathname+original.search;download.download=name;
 let closed=false,timer=null;
 const close=()=>{
  if(closed)return;closed=true;clearTimeout(timer);observer.disconnect();
  for(const event of ['popstate','hashchange','pagehide'])window.removeEventListener(event,close);
  for(const media of content.querySelectorAll('iframe,img')){media.removeAttribute('src');media.remove();}
  if(dialog.open)dialog.close();dialog.remove();if(activePreview===close)activePreview=null;
  if(opener?.isConnected)opener.focus();
 };
 const observer=new window.MutationObserver(()=>{if(!dialog.isConnected||sourceRoot&&!sourceRoot.isConnected)close();});
 const showError=()=>{if(closed)return;clearTimeout(timer);status.classList.add('error');status.textContent='Die Vorschau konnte nicht geladen werden. Du kannst das Original herunterladen oder die Ansicht schließen.';};
 const supportedPdf=mime==='application/pdf'&&window.navigator.pdfViewerEnabled===true;
 if(mime.startsWith('image/')){
  status.textContent='Belegvorschau wird geladen …';const image=document.createElement('img');image.dataset.receiptImage='';image.alt=name;
  image.addEventListener('load',()=>{if(!closed){clearTimeout(timer);status.textContent='';}});image.addEventListener('error',showError);
  image.src=original.pathname+original.search;content.append(image);
 }else if(supportedPdf){
  status.textContent='PDF-Vorschau wird geladen. Falls sie hier nicht erscheint, kannst du das Original herunterladen.';
  const frame=document.createElement('iframe');frame.dataset.receiptFrame='';frame.title=name+' · PDF-Vorschau';frame.setAttribute('sandbox','allow-same-origin');frame.referrerPolicy='no-referrer';
  frame.addEventListener('load',()=>{if(!closed){clearTimeout(timer);status.textContent='Die PDF-Anzeige hängt von deinem Browser ab. Bei leerer Vorschau kannst du das Original herunterladen.';}});frame.addEventListener('error',showError);
  const preview=new URL(original);preview.searchParams.set('preview','1');frame.src=preview.pathname+preview.search;content.append(frame);
 }else status.textContent='Dein Browser bietet hier keine sichere PDF-Vorschau. Lade das Original herunter; das Panel bleibt geöffnet.';
 document.body.append(dialog);activePreview=close;
 for(const event of ['popstate','hashchange','pagehide'])window.addEventListener(event,close);
 observer.observe(document.body,{childList:true,subtree:true});
 dialog.addEventListener('cancel',event=>{event.preventDefault();close();});dialog.addEventListener('close',close);
 for(const button of dialog.querySelectorAll('[data-receipt-close]'))button.addEventListener('click',close);
 if(mime.startsWith('image/')||supportedPdf)timer=setTimeout(showError,15000);
 try{dialog.showModal();dialog.querySelector('[data-receipt-close]').focus();}catch(error){close();throw error;}
 return close;
}
