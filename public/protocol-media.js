// Fotos aus dem Panel ins Protokoll holen: zuerst die Fotos des Auftrags, dazu eigene Bilder aus der Panel-Cloud.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const isPhoto=item=>/^image\/(?:jpeg|png|webp)$/.test(item.mime??'');
async function get(url){
  const response=await fetch(url,{credentials:'same-origin'}).catch(()=>null);
  if(!response)throw Error('Keine Verbindung. Panel-Fotos brauchen Internet.');
  const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(data.error||'Fotos konnten nicht geladen werden.');return data;
}
/** `link` verknüpft ein Foto des Auftrags, `add` nimmt eine Datei aus der Cloud auf, `linked` sagt, ob ein Foto schon dabei ist. */
export function mountPanelPhotos(box,{orderId,synthetic=false,link,add,linked}){
  let view='auftrag',folder='root',run=0;
  const base='/api/order-media/'+encodeURIComponent(orderId),test=synthetic?'&test=true':'';
  const tile=(item,attribute,pressed,note='')=>`<button type="button" class="panel-photo" ${attribute} aria-pressed="${pressed}"><img loading="lazy" src="${esc(item.preview&&typeof item.preview==='string'?item.preview:item.url)}" alt="${esc(item.description||item.name||'Foto')}"><span>${esc(note||item.description||item.name||'Foto')}</span></button>`;
  const shell=(content,status='')=>{box.innerHTML=`<div class="actions" role="group" aria-label="Quelle der Panel-Fotos"><button type="button" data-panel-view="auftrag" aria-pressed="${view==='auftrag'}">Fotos vom Auftrag</button><button type="button" data-panel-view="cloud" aria-pressed="${view==='cloud'}">Panel-Cloud</button></div>${content}<p class="hint" role="status">${esc(status)}</p>`;};
  const items=new Map();
  async function show(){
    const current=++run;shell('','Fotos werden geladen …');items.clear();
    try{
      if(view==='auftrag'){
        const photos=[];let next=0;
        do{const page=await get(base+'?offset='+next);photos.push(...page.items.filter(isPhoto));next=page.next;}while(next!==null&&photos.length<120);
        if(current!==run)return;
        for(const photo of photos)items.set(photo.id,photo);
        shell(photos.length?`<div class="panel-photo-grid">${photos.map(photo=>tile(photo,`data-link-photo="${esc(photo.id)}"`,linked(photo.id))).join('')}</div>`:'',photos.length?'Antippen fügt ein Foto hinzu. Noch einmal antippen nimmt es heraus.':'Zu diesem Auftrag gibt es noch keine Fotos.');
      }else{
        const data=await get('/api/cloud/folder?sort=newest&id='+encodeURIComponent(folder)+test);
        if(current!==run)return;
        const own=data.files.filter(isPhoto).map(file=>({...file,url:'/api/cloud/file/'+encodeURIComponent(file.id)+(synthetic?'?test=true':''),preview:null}));
        // Fotos anderer Aufträge bleiben draußen, damit nie das Auto eines anderen Kunden im Protokoll landet.
        const catalog=(data.auto?.items??[]).filter(item=>isPhoto(item)&&item.url&&(!item.orderId||item.orderId===orderId)).map(item=>({...item,preview:null}));
        const photos=[...own,...catalog];for(const photo of photos)items.set(photo.id,photo);
        const path=(data.path??[]).map(place=>`<button type="button" class="smallbtn" data-cloud-folder="${esc(place.id)}">${esc(place.name)}</button>`).join('<span aria-hidden="true">/</span>');
        shell(`<nav class="panel-photo-path" aria-label="Ordner">${path}</nav>${data.folders.length?`<div class="actions">${data.folders.map(place=>`<button type="button" class="smallbtn" data-cloud-folder="${esc(place.id)}">${esc(place.name)}</button>`).join('')}</div>`:''}${photos.length?`<div class="panel-photo-grid">${photos.map(photo=>tile(photo,`data-cloud-photo="${esc(photo.id)}"`,false)).join('')}</div>`:''}`,photos.length?'Antippen kopiert ein Foto ins Protokoll.':'In diesem Ordner liegen keine Fotos.');
      }
    }catch(error){if(current===run)shell('',error.message);}
  }
  box.addEventListener('click',async event=>{
    const button=event.target.closest('button');if(!button)return;
    if(button.dataset.panelView){view=button.dataset.panelView;await show();box.querySelector(`[data-panel-view="${view}"]`)?.focus();return;}
    if(button.dataset.cloudFolder){folder=button.dataset.cloudFolder;await show();return;}
    const status=box.querySelector('[role=status]');
    if(button.dataset.linkPhoto){const on=button.getAttribute('aria-pressed')!=='true';link(items.get(button.dataset.linkPhoto),on);button.setAttribute('aria-pressed',String(on));status.textContent=on?'Foto hinzugefügt.':'Foto entfernt.';return;}
    if(button.dataset.cloudPhoto){
      const item=items.get(button.dataset.cloudPhoto);button.disabled=true;status.textContent='Foto wird geladen …';
      try{const response=await fetch(item.url,{credentials:'same-origin'});if(!response.ok)throw Error('Foto konnte nicht geladen werden.');const blob=await response.blob();add([new File([blob],item.name||'Foto',{type:blob.type||item.mime})]);button.setAttribute('aria-pressed','true');status.textContent='Foto hinzugefügt.';}
      catch(error){button.disabled=false;status.textContent=error.message;}
    }
  });
  return show();
}
