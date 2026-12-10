const el=id=>document.getElementById(id),form=el('booking'),sections=[...form.querySelectorAll('section')];
const requestId=crypto.randomUUID();
let catalog,step=0,photos=[],loadingPhotos=false,slotRequest=0;
const selected=()=>catalog.services.find(s=>s.id===el('service').value);
const currency=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}),clock=new Intl.DateTimeFormat('de-DE',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Berlin'});
async function api(path,options){const res=await fetch('/api/book'+path,options),data=await res.json();if(!res.ok)throw Error(data.error||'Buchung konnte nicht geladen werden.');return data;}
function draw(){sections.forEach((s,i)=>{s.hidden=i!==step;for(const input of s.querySelectorAll('input,textarea,select'))input.disabled=i!==step;});
  el('back').hidden=!step;el('progress').textContent='Schritt '+(step+1)+' von 3';el('next').textContent=step===2?'Unverbindlich anfragen':'Weiter';el('status').textContent='';}
function serviceChanged(){const s=selected();el('description').textContent=s.summary;el('price').textContent=s.price==null?'Preis auf Anfrage':(s.from?'ab ':'')+currency.format(s.price/100);
  el('duration').textContent=s.duration+(s.duration&&!s.minutes?' · 30 Minuten für die Erstbesprechung':'')||(s.minutes?'Richtdauer '+s.minutes+' Minuten':'Dauer nach Absprache · 30 Minuten für die Erstbesprechung');
  el('addons').replaceChildren(...s.addons.map(value=>{const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=value;label.append(input,' '+value);return label;}));el('slot').replaceChildren();}
async function loadSlots(){const seq=++slotRequest;el('slot').replaceChildren();if(!el('day').value)return;
  try{const data=await api('/slots?'+new URLSearchParams({service:selected().id,day:el('day').value}));if(seq!==slotRequest)return;
    el('slot').replaceChildren(...data.slots.map(v=>new window.Option(clock.format(new Date(v))+' Uhr',v)));
    el('status').textContent=data.slots.length?'':'Für diesen Tag ist kein Zeitfenster frei.';
  }catch(error){if(seq===slotRequest)el('status').textContent=error.message;}}
async function addPhotos(files){
  if(loadingPhotos)return;loadingPhotos=true;el('next').disabled=true;
  try{if(files.length+photos.length>3)throw Error('Bitte höchstens drei Fotos auswählen.');
    const additions=[];for(const file of files){if(!file.type.startsWith('image/')||file.size>15000000)throw Error('Bitte eine Bilddatei bis 15 MB wählen.');
      const bitmap=await createImageBitmap(file);
      try{const scale=Math.min(1,1400/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
        const base64=canvas.toDataURL('image/jpeg',.72).split(',')[1];if(base64.length>1000000)throw Error('Bitte einen kleineren Bildausschnitt wählen.');additions.push(base64);
      }finally{bitmap.close();}}
    photos=photos.concat(additions);el('photo-status').textContent=photos.length+' / 3 Fotos';el('status').textContent='';
  }catch(error){el('status').textContent=error.message;}finally{loadingPhotos=false;el('next').disabled=false;}}
for(const id of ['photos','camera'])el(id).onchange=e=>void addPhotos([...e.target.files]);
el('drop').ondragover=e=>e.preventDefault();el('drop').ondrop=e=>{e.preventDefault();void addPhotos([...e.dataTransfer.files]);};
el('day').onchange=loadSlots;el('service').onchange=serviceChanged;el('back').onclick=()=>{step--;draw();};
form.onsubmit=async e=>{e.preventDefault();if(!catalog||!selected()||loadingPhotos)return;
  if(step<2){step++;draw();if(step===2)await loadSlots();return;}
  el('next').disabled=true;
  try{const input=Object.fromEntries(['object','category','address','note','name','email','phone','day','service'].map(id=>[id,el(id).value]));
    Object.assign(input,{requestId,addons:[...el('addons').querySelectorAll(':checked')].map(v=>v.value),pickup:el('pickup').checked,retentionConsent:el('retention').checked,reviewConsent:el('review-consent').checked,privacy:el('privacy').checked,start:el('slot').value,photos});
    const result=await api('',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
    form.replaceChildren();const h=document.createElement('h1');h.textContent='Anfrage eingegangen';form.append(h,'Ihre Referenz: '+result.reference+'. Die Terminbestätigung erhalten Sie nach der Prüfung.');photos=[];
  }catch(error){el('status').textContent=error.message;el('next').disabled=false;}};
try{catalog=await api('/catalog');const b=catalog.brand;el('brand').textContent=b.name;if(b.color)document.documentElement.style.setProperty('--brand',b.color);
  for(const [id,path] of [['privacy-link',b.privacy],['imprint',b.imprint]])if(path){const u=new URL(path,b.website);if(u.protocol==='https:'){el(id).href=u.href;el(id).target='_blank';el(id).rel='noopener';}}
  if(b.logo){const u=new URL(b.logo,b.website);if(u.protocol==='https:'){el('logo').src=u.href;el('logo').hidden=false;}}
  el('object-label').textContent=catalog.terms.object;el('object-title').textContent=catalog.terms.object+' & Details';el('pickup-label').hidden=el('category-label').hidden=catalog.profile!=='automotive';
  el('service').replaceChildren(...catalog.services.map(s=>new window.Option(s.name,s.id)));if(!catalog.services.length)throw Error('Aktuell sind keine Leistungen zur Buchung freigegeben.');
  const previous=new URLSearchParams(location.search).get('folgeauftrag');
  if(previous&&/^[a-f0-9-]{36}$/i.test(previous)){
    const response=await fetch('/api/portal/o/'+previous+'/folgetermin');
    if(response.ok){const values=await response.json();for(const key of ['name','email','phone','object','address'])el(key).value=values[key]??'';}
  }
  serviceChanged();draw();
}catch(error){el('status').textContent=error.message;el('next').disabled=true;}
