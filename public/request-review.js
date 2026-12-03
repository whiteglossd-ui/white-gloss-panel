const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'});
const list=(title,items)=>items?.length?`<div><strong>${title}</strong><ul>${items.map(value=>`<li>${esc(value)}</li>`).join('')}</ul></div>`:'';
export function requestReviewHTML(data){
  const {review,checklist,photos,catalog}=data,pack=catalog.find(item=>item.id===(review?.packageId||checklist.requestedPackage));
  return `<p>${checklist.photoCount} gespeicherte Fahrzeugfotos${review?` · ${review.photosAnalyzed} im gespeicherten KI-Lauf ausgewertet`:''}</p>
  ${photos.length?`<div class="photos">${photos.map((id,i)=>`<a href="/api/asset/${encodeURIComponent(id)}" target="_blank" rel="noopener noreferrer"><img loading="lazy" src="/api/asset/${encodeURIComponent(id)}" alt="Fahrzeugfoto ${i+1}"></a>`).join('')}</div>`:''}
  ${list('Fehlende Angaben',Array.from(new Set([...checklist.missing,...(review?.missing??[])])))}
  ${list('Auf den Fotos sichtbar',review?.observations)}${list('Selbst genauer prüfen',review?.uncertainties)}
  ${pack?`<p><strong>${review?.packageId?'KI-Paketvorschlag':'Angefragtes Paket'}:</strong> ${esc(pack.name)} · ab ${esc(money.format(pack.priceCents/100))}. Katalogpreis, kein Angebot.</p>`:''}
  ${review?.reason?`<p>${esc(review.reason)}</p>`:''}
  ${review?.draft?`<label>Antwortentwurf · nicht gesendet<textarea rows="4" data-review-draft>${esc(review.draft)}</textarea></label><button type="button" class="smallbtn" data-review-copy>Entwurf kopieren</button>`:''}
  ${review?`<p class="hint">Stand der KI-Prüfung: ${esc(new Date(review.createdAt).toLocaleString('de-DE',{timeZone:'Europe/Berlin'}))}. Neue Nachrichten und Fotos können eine erneute Prüfung nötig machen.</p>`:''}`;
}
export async function mountRequestReview(root,{api,order,synthetic}){
  if(!root)return;
  const path='request-review?order='+encodeURIComponent(order.id)+(synthetic?'&test=true':'');
  const output=root.querySelector('[data-review-output]'),form=root.querySelector('form'),status=root.querySelector('[role=status]');
  try{
    const data=await api(path);
    if(!root.isConnected)return;
    const provider=root.querySelector('[data-review-provider]');
    output.innerHTML=requestReviewHTML(data);
    if(!synthetic&&data.provider?.ready){
      const {maxPhotos,maxBytesPerPhoto,maxTotalBytes}=data.provider.photoLimits;
      provider.textContent=`Für diesen Auftrag werden Angaben aus der Anfrage einschließlich gewählter Zusatzleistungen, zugeordnete Kundenchat- und WhatsApp-Texte sowie bis zu ${maxPhotos} Fahrzeugfotos aus der Anfrage an ${data.provider.label} übertragen. Das Panel überträgt die Originale bis ${maxBytesPerPhoto/1000000} MB pro Foto und ${maxTotalBytes/1000000} MB insgesamt.`;
      form.hidden=false;
    }else status.textContent=synthetic?'Im Testbereich wird nichts übertragen.':'KI-Prüfassistent zuerst unter Einstellungen verbinden und freigeben.';
    form.addEventListener('submit',async event=>{
      event.preventDefault();event.stopPropagation();
      const button=form.querySelector('button');if(button.disabled||!form.elements.confirmed.checked)return;
      button.disabled=true;status.textContent='KI prüft die Anfrage …';
      try{
        const result=await api(path,{confirmed:form.elements.confirmed.checked,provider:data.provider.id,revision:data.provider.revision});
        if(root.isConnected){output.innerHTML=requestReviewHTML({...data,review:result.review});status.textContent='Interner Vorschlag gespeichert. Nichts wurde versendet.';form.reset();}
      }catch(error){status.textContent=error.message;}finally{button.disabled=false;}
    });
    output.addEventListener('click',async event=>{
      if(!event.target.closest('[data-review-copy]'))return;
      const draft=output.querySelector('[data-review-draft]');draft.focus();draft.select();
      try{await navigator.clipboard.writeText(draft.value);status.textContent='Entwurf kopiert.';}catch{status.textContent='Der Entwurf ist markiert und kann manuell kopiert werden.';}
    });
  }catch(error){if(root.isConnected)status.textContent=error.message;}
}
export function requestBriefingHTML(items){
  if(!items?.length)return '';
  return `<div class="planner-brief-next"><strong>Preisprüfungen</strong><ul>${items.map(item=>`<li><button type="button" class="smallbtn" data-order="${esc(item.orderId)}" data-order-tab="price">${esc([item.wg,item.vehicle,item.next,item.draftReady?'Entwurf liegt vor':''].filter(Boolean).join(' · '))}</button></li>`).join('')}</ul></div>`;
}
