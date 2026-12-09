const photos=new Set(['image/jpeg','image/png','image/webp']);
const files=new Set(['application/pdf','application/xml','text/xml']);

async function thumbnail(win,file){
  const bitmap=await win.createImageBitmap(file);
  try{
    const scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height)),canvas=win.document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.8));
  }finally{bitmap.close();}
}
export async function prepareMiraVisionImage(win,file){
  if(!file?.size||file.size>30*1024*1024||!photos.has(file.type))throw Error('JPEG, PNG oder WebP bis 30 MiB erforderlich.');
  const bitmap=await win.createImageBitmap(file);
  try{
    const canvas=win.document.createElement('canvas');
    for(const edge of [1600,1300,1000,800]){
      const scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.79));
      if(blob?.type==='image/jpeg'&&blob.size>0&&blob.size<=450000)return blob;
    }
    throw Error('Bild konnte nicht ausreichend komprimiert werden.');
  }finally{bitmap.close();}
}

export const miraAttachmentsMarkup=order=>`<details class="ki-action-log" data-mira-attachments><summary>Datei und Kamera</summary>
  <label>Rechnung lokal prüfen <input type="file" data-mira-document accept="application/pdf,application/xml,text/xml,.xml"></label>
  <button type="button" class="smallbtn" data-mira-inspect>PDF oder XML prüfen</button>
  ${order?'<label>Fotos für diesen Auftrag <input type="file" data-mira-photos accept="image/jpeg,image/png,image/webp" multiple></label><label>Foto aufnehmen <input type="file" data-mira-camera accept="image/jpeg,image/png,image/webp" capture="environment"></label><button type="button" class="smallbtn" data-mira-attach>Privat am Auftrag speichern</button>':''}
  <label>Bilder für KI-Prüfung <input type="file" data-mira-vision-photos accept="image/jpeg,image/png,image/webp" multiple></label>
  <label>Prüfen als <select data-mira-vision-kind><option value="vehicle">Fahrzeugzustand</option><option value="registration">Fahrzeugschein</option><option value="receipt">Belegfoto</option></select></label>
  <button type="button" class="smallbtn" data-mira-vision>Komprimierte Bilder an KI senden</button>
  <ul data-mira-vision-results></ul>
  <p role="status" data-mira-file-status></p></details>`;

export function mountMiraAttachments(root,{win,fetchImpl,valid,orderId,synthetic}){
  const notice=root.querySelector('[data-mira-file-status]');let busy=false;
  async function post(url,file){
    const reply=await fetchImpl(url,{method:'POST',credentials:'same-origin',headers:{'Content-Type':file.type},body:file});
    const result=await reply.json();
    if(!reply.ok)throw Error(result.error||'Datei konnte nicht verarbeitet werden.');
    return result;
  }
  async function run(button,operation){
    if(busy||!valid())return;busy=true;button.disabled=true;notice.textContent='Wird verarbeitet …';
    try{const message=await operation();if(valid())notice.textContent=message;}
    catch(error){if(valid())notice.textContent=error.message;}
    finally{busy=false;button.disabled=false;}
  }
  root.querySelector('[data-mira-inspect]').addEventListener('click',event=>void run(event.currentTarget,async()=>{
    const file=root.querySelector('[data-mira-document]').files[0];
    if(!file)throw Error('Bitte eine Datei auswählen.');
    const contentType=file.type||(/\.xml$/i.test(file.name)?'application/xml':'');
    if(!files.has(contentType)||file.size>(contentType==='application/pdf'?8*1024*1024:512*1024))throw Error('Dateityp oder Dateigröße wird nicht unterstützt.');
    const result=await post('/api/ki-assistent/attachment-preview'+(synthetic?'?test=true':''),file.type?file:file.slice(0,file.size,contentType));
    if(result.kind!=='invoice')return result.note;
    const invoice=result.invoice,money=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(invoice.amountMinor/100);
    return invoice.partner+' · '+invoice.invoiceNumber+' · '+money+' · '+invoice.documentDate+'. Kein Upload an einen KI-Anbieter und keine Buchung.';
  }));
  root.querySelector('[data-mira-vision]').addEventListener('click',event=>void run(event.currentTarget,async()=>{
    const selected=[...root.querySelector('[data-mira-vision-photos]').files],kind=root.querySelector('[data-mira-vision-kind]').value;
    if(!selected.length||selected.length>20)throw Error('Bitte 1 bis 20 Bilder auswählen.');
    const list=root.querySelector('[data-mira-vision-results]');list.replaceChildren();
    let done=0;
    for(const file of selected){
      if(!valid())break;
      const derivative=await prepareMiraVisionImage(win,file);
      if(!valid())break;
      const reply=await fetchImpl('/api/ki-assistent/image-analysis?kind='+encodeURIComponent(kind)+(synthetic?'&test=true':''),{
        method:'POST',credentials:'same-origin',headers:{'Content-Type':'image/jpeg','X-Mira-Confirmed':'true'},body:derivative});
      const data=await reply.json();
      if(!reply.ok)throw Error(done+' Bilder geprüft. '+(data.error||'KI-Prüfung fehlgeschlagen.'));
      if(!valid())break;
      const item=win.document.createElement('li');
      item.textContent=[file.name,...Object.values(data.fields??{}).filter(Boolean)].join(' · ');
      list.append(item);done++;
    }
    return done+' Bilder geprüft. Vorschläge wurden nicht in eine Akte übernommen.';
  }));
  root.querySelector('[data-mira-attach]')?.addEventListener('click',event=>void run(event.currentTarget,async()=>{
    const selected=[...root.querySelector('[data-mira-photos]').files,...root.querySelector('[data-mira-camera]').files];
    if(!selected.length||selected.length>20)throw Error('Bitte 1 bis 20 Fotos auswählen.');
    if(selected.some(file=>!photos.has(file.type)||!file.size||file.size>30*1024*1024))throw Error('JPEG, PNG oder WebP bis 30 MiB je Foto erforderlich.');
    let saved=0,previews=0;
    for(const file of selected){
      if(!valid())break;
      try{
        const base='/api/order-media/'+encodeURIComponent(orderId),data=await post(base+'?stage=work&shared=false&name='+encodeURIComponent(file.name),file);
        if(data.id)saved++;
        if(valid()&&data.id&&!data.duplicate&&typeof win.createImageBitmap==='function'&&file.size>300000){
          try{
            const preview=await thumbnail(win,file);
            if(preview&&valid()){await post(base+'/'+encodeURIComponent(data.id)+'?preview=true',preview);previews++;}
          }catch{/* Original is already saved. */}
        }
      }catch(error){throw Error(saved+' Fotos bereits gespeichert. '+error.message);}
    }
    return saved+' Fotos privat am Auftrag gespeichert. '+previews+' komprimierte Vorschauen.';
  }));
}
