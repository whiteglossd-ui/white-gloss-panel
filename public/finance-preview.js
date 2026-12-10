import {openReceiptPreview,renderPdfInPanel,validateDocumentUrl} from './receipt-preview.js';
export function mountFinancePreview(root,{url,mime,name,thumbnail=false,signal}){
  if(!root||!url)return;
  if(!mime.startsWith('image/')&&mime!=='application/pdf')return;
  const original=validateDocumentUrl(url),src=original.pathname+original.search;
  if(thumbnail)root.dataset.financeGallery='';
  const show=event=>{
    if(event.target.closest('button,a')&&!thumbnail)return;
    event.preventDefault();event.stopPropagation();openReceiptPreview({url:src,mime,name,opener:root,sourceRoot:root});
  };
  root.addEventListener('click',show,{signal});
  if(mime.startsWith('image/')){
    const image=document.createElement('img');image.loading=thumbnail?'lazy':'eager';image.alt=thumbnail?'':name;
    image.addEventListener('error',()=>{root.textContent='Bild nicht verfügbar.';},{once:true,signal});image.src=src;root.append(image);return;
  }
  const status=document.createElement('span');status.className=thumbnail?'visually-hidden':'hint';root.append(status);
  renderPdfInPanel({url:src,content:root,status,signal,isClosed:()=>signal.aborted||!root.isConnected})
    .catch(()=>{if(!signal.aborted){status.className='hint';status.textContent='PDF-Vorschau nicht verfügbar.';}});
}
