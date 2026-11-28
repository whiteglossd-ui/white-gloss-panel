// Kleine Vorschau der ersten PDF-Seite direkt im Chat.
// Lädt erst, wenn die Nachricht sichtbar wird, höchstens zwei PDFs gleichzeitig,
// und merkt sich fertige Vorschaubilder, damit Aktualisierungen nicht neu rendern.
const cache=new Map(),waiting=[];let running=0,observer=null;
const THUMB_WIDTH=260;

async function render(url){
  const pdfjs=await import('/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc='/pdf.worker.mjs';
  // Range requests: only the first page is fetched, also for large documents on mobile data.
  const task=pdfjs.getDocument({url,disableStream:true,disableAutoFetch:true,rangeChunkSize:256*1024,useSystemFonts:true,isEvalSupported:false});
  try{
    const document=await task.promise,page=await document.getPage(1);
    const base=page.getViewport({scale:1}),ratio=Math.min(window.devicePixelRatio||1,2);
    const viewport=page.getViewport({scale:(THUMB_WIDTH*ratio)/base.width});
    const canvas=window.document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.min(Math.ceil(viewport.height),Math.ceil(viewport.width*1.5));
    const context=canvas.getContext('2d');context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);
    await page.render({canvasContext:context,viewport}).promise;
    const src=canvas.toDataURL('image/jpeg',0.82);
    // iOS Safari zählt Canvas-Speicher, bis die Fläche freigegeben ist: sofort auf 0 setzen.
    canvas.width=canvas.height=0;
    return {src,pages:document.numPages};
  }finally{void task.destroy();}
}
function pump(){
  while(running<2&&waiting.length){
    const job=waiting.shift();running++;
    render(job.url).then(job.resolve,job.reject).finally(()=>{running--;pump();});
  }
}
export function pdfThumbnail(url){
  if(!cache.has(url)){
    const promise=new Promise((resolve,reject)=>{waiting.push({url,resolve,reject});pump();});
    promise.catch(()=>cache.delete(url));
    cache.set(url,promise);
  }
  return cache.get(url);
}
function fill(host){
  if(host.dataset.pdfThumbState)return;host.dataset.pdfThumbState='loading';
  pdfThumbnail(host.dataset.pdfThumb).then(({src,pages})=>{
    const image=host.ownerDocument.createElement('img');image.alt='';image.src=src;image.decoding='async';
    host.replaceChildren(image);host.dataset.pdfThumbState='ready';
    const count=host.closest('[data-pdf-card]')?.querySelector('[data-pdf-pages]');
    if(count&&pages)count.textContent=pages===1?'1 Seite':pages+' Seiten';
    host.dispatchEvent(new window.CustomEvent('pdf-thumb-ready',{bubbles:true}));
  },()=>{host.dataset.pdfThumbState='failed';});
}
// Hosts: elements with data-pdf-thumb="<same-origin URL>". Without IntersectionObserver they load directly.
export function watchPdfThumbs(root){
  if(!root)return;
  const hosts=root.querySelectorAll('[data-pdf-thumb]:not([data-pdf-thumb-state])');
  if(!hosts.length)return;
  if(typeof window.IntersectionObserver!=='function'){for(const host of hosts)fill(host);return;}
  observer??=new window.IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);fill(entry.target);}},{rootMargin:'200px 0px'});
  for(const host of hosts)observer.observe(host);
}
