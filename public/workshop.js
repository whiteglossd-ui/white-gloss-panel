import {protocolFormHTML,mountProtocolForm,collectProtocol,showProtocolStep,clearProtocolDraft} from './protocol-form.js';
import {dilutionCalculatorHTML,mountDilutionCalculator} from './dilution.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const panes=[['intake','Annahmeprotokoll'],['return','Rückgabeprotokoll'],['photos','Schadensfotos'],['checklist','Checkliste'],['mix','Mischrechner'],['status','Status']];
const phases=['Gestartet','Wartet auf Partner','Fertig zur Endkontrolle'];
export function workshopShortcuts(order){
  return `<article class="card workshop-order"><h3>${esc(order.title)}</h3><p>${esc(order.detail)}</p><div class="workshop-actions">${panes.map(([id,label])=>`<button type="button" data-shop-order="${esc(order.id)}" data-shop-pane="${id}">${label}</button>`).join('')}</div></article>`;
}
export async function mountWorkshop(root,id,initial,{api,back,active}){
  const base='/api/team-work/shop/'+encodeURIComponent(id);
  let data=await api(base),pane=initial,busy=false;
  if(!active())return;
  const assetUrl=id=>base+'/photo/'+encodeURIComponent(id);
  const upload=async file=>{
    const response=await fetch(base+'/photo',{method:'POST',headers:{'Content-Type':file.type},body:file});
    const result=await response.json();if(!response.ok)throw Error(result.error||'Foto nicht gespeichert.');return result.id;
  };
  function render(focus=false){
    root.innerHTML=`<section class="card workshop-order"><button type="button" data-shop-back>Zurück zu Mein Tag</button>
      <h2 tabindex="-1">${esc(data.title)}</h2><p>${esc([data.vehicle,data.plate,data.status].filter(Boolean).join(' · '))}</p>
      <div class="workshop-actions" role="group" aria-label="Werkstattfunktionen">${panes.map(([id,label])=>`<button type="button" data-shop-view="${id}" aria-pressed="${id===pane}">${label}</button>`).join('')}</div>
      <p role="status" data-shop-message></p><div data-shop-content></div></section>`;
    const content=root.querySelector('[data-shop-content]'),message=root.querySelector('[data-shop-message]');
    if(focus)root.querySelector('h2').focus();
    if(pane==='mix'){content.innerHTML=dilutionCalculatorHTML();mountDilutionCalculator(content);}
    else if(pane==='status'){
      content.innerHTML='<div class="workshop-actions">'+phases.map(phase=>`<button type="button" aria-pressed="${data.status===phase}" data-shop-status="${esc(phase)}">${esc(phase)}</button>`).join('')+'</div>';
    }else if(pane==='photos'){
      content.innerHTML=`<form data-shop-photo><label>Schadensfoto aufnehmen<input type="file" name="photos" accept="image/jpeg,image/png,image/webp" capture="environment" required></label><button type="submit">Foto speichern</button></form>
        <div class="workshop-photos">${data.photos.map(photo=>`<a href="${esc(assetUrl(photo.id))}"><img loading="lazy" src="${esc(assetUrl(photo.id))}" alt="Werkstattfoto"></a>`).join('')}</div>`;
    }else{
      const kind=pane==='checklist'?'intake':pane;
      if(data.locked[kind]){content.textContent='Dieses Protokoll wurde bereits unterschrieben. Es bleibt unverändert.';return;}
      content.innerHTML='<p class="hint">Interner Entwurf für den Betrieb. Es wird nichts unterschrieben oder versendet.</p>'+
        protocolFormHTML({kind,protocol:data[kind]??{},order:{id,version:data.version,source:{plate:data.plate}},signLabel:'',staffDraft:true,assetUrl,submitLabel:'Internen Entwurf speichern'});
      const form=content.querySelector('form');mountProtocolForm(form);
      if(pane==='checklist')showProtocolStep(form,2,{scroll:false});
      form.addEventListener('submit',async e=>{
        e.preventDefault();e.stopPropagation();
        await perform(e.submitter,async()=>{
          const protocol=await collectProtocol(form,upload,data[kind]??{});
          data=await api(base+'/'+kind,{version:data.version,protocol});clearProtocolDraft(form);
          if(active()){render();root.querySelector('[data-shop-message]').textContent='Entwurf gespeichert.';}
        },message);
      });
    }
  }
  async function perform(button,fn,message){
    if(busy||!active())return;busy=true;if(button)button.disabled=true;
    try{await fn();}catch(error){if(active())message.textContent=error.message;}finally{busy=false;if(button?.isConnected)button.disabled=false;}
  }
  render(true);
  root.querySelector('.workshop-order')?.focus?.();
  // Root listeners remain scoped to this view and ignore later renders of Mein Tag.
  const listen=async e=>{
    if(!active()){root.removeEventListener('click',listen);root.removeEventListener('submit',uploadPhoto);return;}
    const button=e.target.closest('button');
    if(!button||busy)return;
    if(button.hasAttribute('data-shop-back')){back();return;}
    if(button.dataset.shopView){pane=button.dataset.shopView;render();root.querySelector('[data-shop-view="'+pane+'"]')?.focus();return;}
    if(button.dataset.shopStatus)await perform(button,async()=>{
      data=await api(base+'/status',{version:data.version,status:button.dataset.shopStatus});
      if(active()){render();root.querySelector('[data-shop-message]').textContent='Werkstattstatus gespeichert.';}
    },root.querySelector('[data-shop-message]'));
  };
  const uploadPhoto=async e=>{
    if(!active()||!e.target.matches('[data-shop-photo]'))return;
    e.preventDefault();e.stopPropagation();
    await perform(e.submitter,async()=>{
      await upload(e.target.elements.photos.files[0]);data=await api(base);
      if(active()){render();root.querySelector('[data-shop-message]').textContent='Foto gespeichert.';}
    },root.querySelector('[data-shop-message]'));
  };
  root.addEventListener('click',listen);root.addEventListener('submit',uploadPhoto);
}
