import {reviewCard} from './mira-approval-card.js';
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
  <label>Bilder oder Fahrzeugschein-PDF für KI-Prüfung <input type="file" data-mira-vision-photos accept="image/jpeg,image/png,image/webp,application/pdf" multiple></label>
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
    const scopeQuery=synthetic?'?test=true':'';
    let target=null;
    if(kind==='registration'&&orderId){
      if(selected.length!==1)throw Error('Für die Aktenübernahme bitte genau einen Fahrzeugschein prüfen.');
      const reply=await fetchImpl('/api/ki-assistent/registration-target?orderId='+encodeURIComponent(orderId)+(synthetic?'&test=true':''),{credentials:'same-origin'});
      target=await reply.json();
      if(!reply.ok)throw Error(target.error||'Auftrag nicht verfügbar.');
    }
    let done=0;
    for(const file of selected){
      if(!valid())break;
      const pdf=kind==='registration'&&file.type==='application/pdf';
      if(pdf&&(!file.size||file.size>4*1024*1024))throw Error('Fahrzeugschein-PDF darf höchstens 4 MiB groß sein.');
      const derivative=pdf?file:await prepareMiraVisionImage(win,file);
      if(!valid())break;
      const reply=await fetchImpl('/api/ki-assistent/image-analysis?kind='+encodeURIComponent(kind)+(synthetic?'&test=true':''),{
        method:'POST',credentials:'same-origin',headers:{'Content-Type':derivative.type,'X-Mira-Confirmed':'true'},body:derivative});
      const data=await reply.json();
      if(!reply.ok)throw Error(done+' Bilder geprüft. '+(data.error||'KI-Prüfung fehlgeschlagen.'));
      if(!valid())break;
      const item=win.document.createElement('li');
      item.textContent=[file.name,...Object.values(data.fields??{}).filter(Boolean)].join(' · ');
      if(kind==='registration'&&target){
        const {customerName,vehicleLabel,vehicleId,vehicleVersion,...identity}=target;
        const info=win.document.createElement('p');
        info.textContent='Zuordnung: '+customerName+' · '+(vehicleLabel||'Neues Fahrzeug am Auftrag')+'. Der Halter wird beim Fahrzeug gespeichert, der Kundenname bleibt unverändert.';
        item.append(info);
        const inputs={};
        for(const [key,label,max] of [['holderName','Halter',180],['plate','Kennzeichen',40],['make','Marke',80],['model','Modell',80],['vin','FIN',17],['firstRegistered','Erstzulassung',10]]){
          const field=win.document.createElement('label'),input=win.document.createElement('input');
          field.textContent=label;input.type=key==='firstRegistered'?'date':'text';
          input.value=data.fields?.[key==='make'?'manufacturer':key]??'';input.maxLength=max;input.autocomplete='off';
          input.addEventListener('keydown',e=>{if(e.key==='Enter')e.preventDefault();});
          inputs[key]=input;field.append(input);item.append(field);
        }
        const apply=win.document.createElement('button');apply.type='button';apply.textContent='Geprüfte Daten am Auftrag übernehmen';apply.className='smallbtn';
        const requestId=win.crypto.randomUUID();
        apply.addEventListener('click',()=>void run(apply,async()=>{
          const response=await fetchImpl('/api/ki-assistent/tools'+scopeQuery,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({tool:'vehicle.registration.import',input:{...identity,...(vehicleId?{vehicleId,vehicleVersion}:{}),requestId,confirmed:true,
              ...Object.fromEntries(Object.entries(inputs).map(([field,input])=>[field,input.value]))}})});
          const result=await response.json();if(!response.ok)throw Error(result.error||'Fahrzeugdaten wurden nicht übernommen.');
          if(result.state==='pending_approval'){
            await reviewCard(item,result,{valid,perform:async(action,args)=>{
              const r=await fetchImpl('/api/ki-assistent/'+action+scopeQuery,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)});
              const data=await r.json();if(!r.ok)throw Error(data.error||'Freigabe fehlgeschlagen.');return data;
            }});
          }
          if(valid()){for(const input of Object.values(inputs))input.readOnly=true;apply.remove();}
          return 'Fahrzeugschein am Auftrag gespeichert.';
        }));
        item.append(apply);
      }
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
