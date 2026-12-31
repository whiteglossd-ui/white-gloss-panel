// „Fotos der Webseite“: Foto wählen, Ausschnitt verschieben, veröffentlichen. Bis dahin bleibt die Webseite unverändert.
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MAX_EDGE=2400;
const src=(platz,foto)=>foto?`/api/webseite-live/foto/${foto.sha256}`:platz.vorschau??`/webseite-foto-${platz.key}.webp`;

function status({entwurf,geaendert}){
  if(geaendert)return entwurf?'Neu, noch nicht veröffentlicht':'Ursprüngliches Foto, noch nicht veröffentlicht';
  return entwurf?'Dein Foto ist auf der Webseite':'Ursprüngliches Foto';
}
export function fotoKarteHTML(platz,{synthetic=false}={}){
  const {key,name,entwurf,online,vorher,geaendert}=platz,off=synthetic?'disabled':'';
  return `<article class="webseite-foto" data-platz="${key}" ${geaendert?'data-geaendert':''}>
    <div class="webseite-foto-bild"><img src="${src(platz,entwurf)}" alt="${esc(entwurf?.alt||name)}" loading="lazy" decoding="async"></div>
    <h4>${esc(name)}</h4><p class="hint">${status(platz)}</p>
    ${entwurf?`<label hidden>Ausschnitt verschieben<input type="range" min="0" max="100" step="1" data-fokus ${off}></label>
      <label>Was ist zu sehen?<input data-alt maxlength="200" value="${esc(entwurf.alt)}" placeholder="z. B. Schwarzer Audi nach der Politur" ${off}></label>`:''}
    <div class="error" role="alert" data-foto-fehler></div>
    <div class="actions"><input type="file" accept="image/*" data-datei hidden ${off}><button type="button" data-waehlen aria-label="Foto ersetzen: ${esc(name)}" ${off}>Foto ersetzen</button>
      ${geaendert?`<button type="button" data-verwerfen ${off}>Verwerfen</button>`:''}
      ${entwurf&&online&&!geaendert?`<button type="button" data-original ${off}>Ursprüngliches Foto</button>`:''}
      ${vorher&&!geaendert?`<button type="button" data-vorher ${off}>Voriges Foto</button>`:''}</div>
  </article>`;
}
const summary=platze=>{const count=platze.filter(platz=>platz.geaendert).length;return count===0?'Keine offenen Änderungen.':count===1?'1 Foto wird auf der Webseite geändert.':`${count} Fotos werden auf der Webseite geändert.`;};
const online=({revision,webseite,fotos})=>fotos.some(platz=>platz.online)||fotos.length&&revision?webseite?.revision===revision?'Die Webseite zeigt alles, was du veröffentlicht hast.':'Veröffentlicht. Die Webseite übernimmt die Fotos normalerweise innerhalb weniger Minuten.':'Die Webseite zeigt ihre ursprünglichen Fotos.';

export function webseiteFotosHTML(state,{synthetic=false,offen=new Set()}={}){
  const bereiche=[...new Set(state.fotos.map(platz=>platz.bereich))],count=state.fotos.filter(platz=>platz.geaendert).length;
  return `<h2>Fotos der Webseite</h2><p role="status">${online(state)}</p>
    <p class="hint">Bereich antippen, Foto ersetzen, veröffentlichen. Größe, Zuschnitt und Helligkeit passen sich an. Standort und Kameradaten werden entfernt.</p>
    ${bereiche.map(bereich=>{const platze=state.fotos.filter(platz=>platz.bereich===bereich),neu=platze.filter(platz=>platz.geaendert).length;
      return `<details class="webseite-gruppe" data-bereich="${esc(bereich)}" ${offen.has(bereich)?'open':''}><summary><span class="webseite-gruppe-bild" aria-hidden="true"><img src="${src(platze[0],platze[0].entwurf)}" alt="" loading="lazy" decoding="async"></span><span class="webseite-gruppe-name"><strong>${esc(bereich)}</strong><small>${platze.length===1?'1 Foto':platze.length+' Fotos'}${neu?` · ${neu} geändert`:''}</small></span></summary><div class="webseite-fotos">${platze.map(platz=>fotoKarteHTML(platz,{synthetic})).join('')}</div></details>`;}).join('')}
    <div class="error" role="alert" data-fotos-fehler></div>
    <div class="actions webseite-fotos-leiste"><button type="button" class="primary" data-fotos-veroeffentlichen ${synthetic||!count?'disabled':''}>Fotos veröffentlichen</button><span>${summary(state.fotos)}</span></div>`;
}

/** Verkleinert und dreht das Foto richtig. Dabei fallen Standort und Kameradaten schon im Browser weg. */
export async function prepareFoto(file,win=window){
  let bitmap;
  try{bitmap=await win.createImageBitmap(file,{imageOrientation:'from-image'});}
  catch{throw Error('Dieses Foto kann der Browser nicht lesen. Bitte als JPG oder PNG speichern und noch einmal wählen.');}
  try{
    const scale=Math.min(1,MAX_EDGE/Math.max(bitmap.width,bitmap.height)),canvas=win.document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.9));if(!blob)throw Error('Das Foto konnte nicht verkleinert werden.');
    return await blob.arrayBuffer();
  }finally{bitmap.close?.();}
}
/** Dieselbe Abdunkelung wie auf der Webseite: mittlere Helligkeit höchstens `hell`. */
function helligkeit(img,hell){
  const canvas=img.ownerDocument.createElement('canvas');canvas.width=canvas.height=64;
  const context=canvas.getContext('2d',{willReadFrequently:true});context.drawImage(img,0,0,64,64);
  const {data}=context.getImageData(0,0,64,64);let sum=0;for(let i=0;i<data.length;i+=4)sum+=.2126*data[i]+.7152*data[i+1]+.0722*data[i+2];
  return Math.min(1,hell/Math.max(1,sum/4096));
}

export async function mountWebseiteFotos(root,{api,synthetic=false,toast=()=>{},fetch=(...args)=>window.fetch(...args),prepare=prepareFoto}={}){
  if(!root)return;
  let state,busy=Promise.resolve();const offen=new Set();
  const alive=()=>root.isConnected,platzOf=element=>state.fotos.find(platz=>platz.key===element.closest('[data-platz]')?.dataset.platz);
  const card=key=>root.querySelector(`[data-platz="${key}"]`);
  function dress(element){
    const platz=platzOf(element),box=element.querySelector('.webseite-foto-bild'),img=box.querySelector('img'),range=element.querySelector('[data-fokus]');
    box.style.aspectRatio=`${platz.breite} / ${platz.hoehe}`;
    if(!platz.entwurf)return;
    const [x,y]=platz.entwurf.fokus;img.style.objectPosition=`${x}% ${y}%`;
    const ready=()=>{
      if(!img.naturalWidth)return;
      // Nur in eine Richtung ist Spielraum: Quer- oder Hochformat gegenüber dem Platz.
      const seitlich=img.naturalWidth*platz.hoehe>img.naturalHeight*platz.breite;
      range.dataset.achse=seitlich?'0':'1';range.value=platz.entwurf.fokus[seitlich?0:1];
      range.closest('label').hidden=Math.abs(img.naturalWidth*platz.hoehe/(img.naturalHeight*platz.breite)-1)<.01;
      if(platz.hell)try{img.style.filter=`brightness(${helligkeit(img,platz.hell).toFixed(3)})`;}catch{/* Vorschau ohne Abdunkelung */}
    };
    if(img.complete)ready();else img.addEventListener('load',ready,{once:true});
  }
  function paint(){
    root.innerHTML=webseiteFotosHTML(state,{synthetic,offen});root.querySelectorAll('[data-platz]').forEach(dress);
    root.querySelectorAll('details[data-bereich]').forEach(details=>details.addEventListener('toggle',()=>{if(details.open)offen.add(details.dataset.bereich);else offen.delete(details.dataset.bereich);}));
  }
  const fail=(key,error)=>{const box=key?card(key)?.querySelector('[data-foto-fehler]'):root.querySelector('[data-fotos-fehler]');if(box)box.textContent=error.message;};
  /** Änderungen nacheinander speichern: Jede baut auf der Antwort der vorigen auf. */
  function run(key,work){
    const next=busy.then(async()=>{if(!alive())return;try{await work();if(alive())paint();}catch(error){if(alive()){paint();fail(key,error);}}});
    busy=next.catch(()=>{});return next;
  }
  const save=async(key,foto)=>{state=await api('webseite-live',{action:'foto',revision:state.revision,fotoVersion:state.fotoVersion,platz:key,foto});};
  const current=key=>state.fotos.find(platz=>platz.key===key);

  root.addEventListener('input',event=>{const range=event.target.closest?.('[data-fokus]');if(!range)return;const fokus=[50,50];fokus[Number(range.dataset.achse)]=Number(range.value);range.closest('[data-platz]').querySelector('img').style.objectPosition=`${fokus[0]}% ${fokus[1]}%`;});
  root.addEventListener('change',event=>{
    const field=event.target,key=field.closest?.('[data-platz]')?.dataset.platz;if(!key||synthetic)return;event.stopPropagation();
    if(field.matches('[data-datei]')){
      const file=field.files?.[0];if(!file)return;
      const button=card(key).querySelector('[data-waehlen]');button.textContent='Foto wird vorbereitet …';button.disabled=true;
      void run(key,async()=>{
        const bytes=await prepare(file);
        const response=await fetch('/api/webseite-live/foto',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'image/jpeg'},body:bytes}),data=await response.json().catch(()=>({}));
        if(!response.ok)throw Error(data.error??'Das Foto konnte nicht hochgeladen werden.');
        await save(key,{sha256:data.sha256,fokus:[50,50],alt:''});
        const platz=current(key);if(data.width<platz.breite*.7||data.height<platz.hoehe*.7)toast('Das Foto ist klein und kann auf der Webseite unscharf wirken.');
      });
    }else if(field.matches('[data-fokus]')){const fokus=[50,50];fokus[Number(field.dataset.achse)]=Number(field.value);void run(key,()=>save(key,{...current(key).entwurf,fokus}));}
    else if(field.matches('[data-alt]')){const alt=field.value;void run(key,()=>save(key,{...current(key).entwurf,alt}));}
  });
  root.addEventListener('click',event=>{
    const button=event.target.closest?.('button');if(!button||synthetic)return;
    const key=button.closest('[data-platz]')?.dataset.platz;
    if(key&&button.hasAttribute('data-waehlen'))card(key).querySelector('[data-datei]').click();
    else if(key&&button.hasAttribute('data-verwerfen'))void run(key,()=>save(key,current(key).online));
    else if(key&&button.hasAttribute('data-original'))void run(key,()=>save(key,null));
    else if(key&&button.hasAttribute('data-vorher'))void run(key,()=>save(key,current(key).vorher));
    else if(button.hasAttribute('data-fotos-veroeffentlichen')){
      button.disabled=true;
      void run(null,async()=>{state=await api('webseite-live',{action:'fotos-veroeffentlichen',revision:state.revision,fotoVersion:state.fotoVersion});toast('Fotos für die Webseite veröffentlicht.');});
    }
  });
  try{state=await api('webseite-live');if(alive())paint();}
  catch(error){if(alive())root.innerHTML=`<h2>Fotos der Webseite</h2><p class="error" role="alert">${esc(error.message)}</p>`;}
}
