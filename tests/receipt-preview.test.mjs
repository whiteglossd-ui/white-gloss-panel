import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {openReceiptPreview,validateDocumentUrl} from '../public/receipt-preview.js';
const path='/api/accounting/document/00000000-0000-4000-8000-000000000001',tick=()=>new Promise(resolve=>setTimeout(resolve,0));
function fixture(t,{pdfViewer=false}={}){
 const dom=new JSDOM('<main><button id="open">Original öffnen</button></main>',{url:'https://panel.example.invalid/#finance-receipts'}),w=dom.window;
 w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new w.Event('close'));};
 Object.defineProperty(w.navigator,'pdfViewerEnabled',{value:pdfViewer,configurable:true});
 const descriptors=[];for(const [key,value] of Object.entries({window:w,document:w.document})){descriptors.push([key,Object.getOwnPropertyDescriptor(globalThis,key)]);Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});}
 const opener=w.document.querySelector('#open'),dialog=()=>w.document.querySelector('.receipt-preview');
 const errors=[];w.addEventListener('error',event=>errors.push(event.error??event.message));
 t.after(()=>{dialog()?.close();dom.window.close();for(const [key,descriptor] of descriptors)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];assert.deepEqual(errors,[]);});return {w,opener,dialog,open:(extra={})=>openReceiptPreview({url:path,mime:'image/png',name:'Beleg.png',opener,...extra})};
}
for(const method of ['button','cancel','close','back','navigation','removed source'])test(`private receipt ${method} closes cleanly and can reopen`,async t=>{
 const f=fixture(t);f.open();const image=f.dialog().querySelector('img');assert.equal(image.getAttribute('src'),path);image.dispatchEvent(new f.w.Event('load'));
 if(method==='button')f.dialog().querySelector('[data-receipt-close]').click();
 else if(method==='cancel')f.dialog().dispatchEvent(new f.w.Event('cancel',{cancelable:true}));
 else if(method==='close')f.dialog().close();
 else if(method==='back')f.w.dispatchEvent(new f.w.PopStateEvent('popstate'));
 else if(method==='navigation')f.w.dispatchEvent(new f.w.HashChangeEvent('hashchange'));
 else f.opener.remove();
 await tick();assert.equal(f.dialog(),null);assert.equal(image.hasAttribute('src'),false);assert.equal(image.isConnected,false);
 if(f.opener.isConnected){assert.equal(f.w.document.activeElement,f.opener);f.open();assert.ok(f.dialog());}
});
test('PDF is rendered in the panel independent of the browser viewer and keeps an explicit download',t=>{
 const f=fixture(t);let opened=null;f.open({mime:'application/pdf',name:'Rechnung.pdf',renderPdf:async options=>{opened=options.url;}});assert.equal(f.dialog().querySelector('iframe'),null);assert.equal(opened,path);
 const download=f.dialog().querySelector('[data-receipt-download]');assert.equal(download.target,'');assert.equal(download.download,'Rechnung.pdf');assert.equal(download.getAttribute('href'),path);assert.match(f.dialog().textContent,/PDF-Vorschau wird geladen/);
});
test('PDF preview uses the authenticated same-origin URL and aborts on close',t=>{
 const f=fixture(t,{pdfViewer:true});let options;f.open({url:path+'?test=true',mime:'application/pdf',name:'Test.pdf',renderPdf:async input=>{options=input;}});
 assert.equal(options.url,path+'?test=true');assert.equal(options.signal.aborted,false);f.dialog().querySelector('[data-receipt-close]').click();assert.equal(options.signal.aborted,true);
});
test('untrusted URLs, arbitrary paths and unsupported types cannot become a receipt viewer',t=>{
 const f=fixture(t);for(const url of ['https://evil.invalid'+path,'//evil.invalid'+path,'javascript:alert(1)','/api/settings',path+'?redirect=https://evil.invalid',path+'#script'])assert.throws(()=>f.open({url}),/Dokumentadresse/);
 assert.throws(()=>f.open({mime:'text/html'}),/Dateiformat/);assert.equal(f.dialog(),null);
});
test('image failures remain recoverable and filenames are text, not markup',t=>{
 const f=fixture(t);f.open({name:'<img src=x onerror=alert(1)>'});assert.equal(f.dialog().querySelector('h2').textContent,'<img src=x onerror=alert(1)>');assert.equal(f.dialog().querySelector('h2 img'),null);
 f.dialog().querySelector('img').dispatchEvent(new f.w.Event('error'));assert.match(f.dialog().querySelector('[role=status]').textContent,/nicht geladen/);assert.ok(f.dialog().querySelector('[data-receipt-download]'));
});
test('opening another receipt releases the previous media and dialog',t=>{
 const f=fixture(t);f.open();const previous=f.dialog(),image=previous.querySelector('img');f.open({name:'Zweiter Beleg.png'});
 assert.equal(previous.isConnected,false);assert.equal(image.hasAttribute('src'),false);assert.equal(f.w.document.querySelectorAll('.receipt-preview').length,1);assert.equal(f.dialog().querySelector('h2').textContent,'Zweiter Beleg.png');
});

test('document previews accept scoped file and generated PDF routes',t=>{
 const f=fixture(t),id=path.split('/').pop();
 for(const url of ['/api/asset/'+id,'/api/portal/business/photo/'+id,'/api/chats/t/'+id+'/file/'+id,'/api/kundenchat/'+'a'.repeat(64)+'/file/'+id,'/api/whatsapp/media/'+id+'?test=true','/api/invoice/pdf?id='+id,'/api/protocol/pdf?kind=intake&id='+id]){
   const checked=validateDocumentUrl(url);assert.equal(checked.origin,f.w.location.origin);assert.equal(checked.pathname+checked.search,url);
 }
 for(const url of ['/api/asset/'+id+'?id='+id,'/api/invoice/pdf','/api/protocol/pdf?id='+id+'&kind=other','/api/invoice/pdf?id='+id+'&id='+id,'/api/chats/t/'+id+'/file/other','/api/kundenchat/invalid/file/'+id]){
   assert.throws(()=>validateDocumentUrl(url),/Dokumentadresse/);
 }
});
test('chat previews open full screen and pass the mode to the PDF renderer',async t=>{
 const f=fixture(t),calls=[];
 f.open({mime:'application/pdf',name:'Rechnung.pdf',fullscreen:true,renderPdf:async input=>{calls.push(input);}});
 assert.ok(f.dialog().classList.contains('receipt-preview-full'));assert.equal(calls.length,1);assert.equal(calls[0].fullscreen,true);
 f.dialog().querySelector('[data-receipt-close]').click();
 f.open({mime:'application/pdf',name:'Rechnung.pdf',renderPdf:async input=>{calls.push(input);}});
 assert.equal(f.dialog().classList.contains('receipt-preview-full'),false,'other areas keep the compact dialog');assert.equal(calls[1].fullscreen,false);
 f.dialog().querySelector('[data-receipt-close]').click();
});
test('Fotos: Wischen, Pfeiltasten und Knöpfe blättern in der Seite, vergrößerte Bilder bleiben stehen',t=>{
 const f=fixture(t),fotos=[1,2,3].map(nr=>({url:path.slice(0,-1)+nr,mime:'image/jpeg',name:`Foto ${nr}.jpg`}));
 f.open({items:fotos,index:0,fullscreen:true});
 const titel=()=>f.dialog().querySelector('h2').textContent,buehne=()=>f.dialog().querySelector('.receipt-image-stage');
 const wische=(vonX,bisX,{vonY=200,bisY=200,finger=1}={})=>{
  const punkt=(clientX,clientY)=>({clientX,clientY}),sende=(typ,touches,changedTouches)=>{const event=new f.w.Event(typ,{bubbles:true});Object.assign(event,{touches,changedTouches});buehne().dispatchEvent(event);};
  sende('touchstart',Array.from({length:finger},()=>punkt(vonX,vonY)),[punkt(vonX,vonY)]);sende('touchend',[],[punkt(bisX,bisY)]);
 };
 wische(300,100);assert.equal(titel(),'Foto 2.jpg');wische(300,100);assert.equal(titel(),'Foto 3.jpg');
 wische(300,100);assert.equal(titel(),'Foto 3.jpg','nach dem letzten Foto ist Schluss');
 wische(100,300);assert.equal(titel(),'Foto 2.jpg');
 wische(200,170);assert.equal(titel(),'Foto 2.jpg','zu kurz');wische(200,110,{vonY:100,bisY:400});assert.equal(titel(),'Foto 2.jpg','senkrecht gescrollt');wische(300,100,{finger:2});assert.equal(titel(),'Foto 2.jpg','zwei Finger zoomen');
 f.dialog().querySelector('[aria-label="Vergrößern"]').click();wische(300,100);assert.equal(titel(),'Foto 2.jpg','vergrößert wird verschoben, nicht geblättert');
 f.w.dispatchEvent(new f.w.KeyboardEvent('keydown',{key:'ArrowRight'}));assert.equal(titel(),'Foto 3.jpg');
 f.dialog().querySelector('[data-receipt-prev]').click();assert.equal(titel(),'Foto 2.jpg');assert.equal(f.dialog().querySelector('[data-receipt-counter]').textContent,'2 / 3');
});
