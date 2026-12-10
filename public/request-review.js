const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'});
const list=(title,items)=>items?.length?`<div><strong>${title}</strong><ul>${items.map(value=>`<li>${esc(value)}</li>`).join('')}</ul></div>`:'';
export function requestReviewHTML(data,editedDraft=null){
  const {review,checklist,photos,catalog}=data,pack=catalog.find(item=>item.id===(review?.packageId||checklist.requestedPackage));
  const draft=editedDraft??(review?.draft||checklist.localDraft);
  return `<p>${checklist.photoCount} gespeicherte Fahrzeugfotos${review?` · ${review.photosAnalyzed} im gespeicherten KI-Lauf ausgewertet`:''}</p>
  ${photos.length?`<div class="photos">${photos.map((id,i)=>`<a href="/api/asset/${encodeURIComponent(id)}" target="_blank" rel="noopener noreferrer"><img loading="lazy" src="/api/asset/${encodeURIComponent(id)}" alt="Fahrzeugfoto ${i+1}"></a>`).join('')}</div>`:''}
  ${list('Fehlende Angaben',Array.from(new Map([...checklist.missing,...(review?.missing??[])].map(item=>[item.toLocaleLowerCase('de').replace(/[\s.!?]+/g,' ').trim(),item])).values()).slice(0,4))}
  ${list('Auf den Fotos sichtbar',review?.observations)}${list('Selbst genauer prüfen',review?.uncertainties)}
  ${pack?`<p><strong>${review?.packageId?'KI-Paketvorschlag':'Angefragtes Paket'}:</strong> ${esc(pack.name)} · ab ${esc(money.format(pack.priceCents/100))}. Katalogpreis, kein Angebot.</p>`:''}
  ${review?.reason?`<p>${esc(review.reason)}</p>`:''}
  ${(draft||editedDraft!==null)?`<label>Antwortentwurf · nicht gesendet<textarea rows="4" data-review-draft>${esc(draft)}</textarea></label>${review?.draft||editedDraft!==null?'':'<p class="hint">Aus fehlenden Angaben im Panel erstellt. Keine Übertragung an einen KI-Anbieter.</p>'}<button type="button" class="smallbtn" data-review-chat>In Chat übernehmen</button><button type="button" class="smallbtn" data-review-copy>Entwurf kopieren</button>`:''}
  ${review?`<p class="hint">Stand der KI-Prüfung: ${esc(new Date(review.createdAt).toLocaleString('de-DE',{timeZone:'Europe/Berlin'}))}. Neue Nachrichten und Fotos können eine erneute Prüfung nötig machen.</p>`:''}`;
}
export async function mountRequestReview(root,{api,order,synthetic,useDraft=null}){
  if(!root)return;
  const path='request-review?order='+encodeURIComponent(order.id)+(synthetic?'&test=true':'');
  const output=root.querySelector('[data-review-output]'),status=root.querySelector('[role=status]');
  try{
    const data=await api(path,undefined,{signal:AbortSignal.timeout(10000)});
    if(!root.isConnected)return;
    output.innerHTML=requestReviewHTML(data);
    status.textContent=data.review?'':synthetic?'Lokale Vorprüfung.':data.provider?.ready?'Die automatische Vorprüfung ist vorgemerkt.':'Lokale Vorprüfung. KI in den Einstellungen aktivieren.';
    output.addEventListener('click',async event=>{
      if(event.target.closest('[data-review-chat]')){const ok=await useDraft?.(output.querySelector('[data-review-draft]').value);status.textContent=ok?'Entwurf im Chat.':'Vorhandenen Chatentwurf zuerst prüfen.';return;}
      if(!event.target.closest('[data-review-copy]'))return;
      const draft=output.querySelector('[data-review-draft]');draft.focus();draft.select();
      try{await navigator.clipboard.writeText(draft.value);status.textContent='Entwurf kopiert.';}catch{status.textContent='Der Entwurf ist markiert und kann manuell kopiert werden.';}
    });
  }catch(error){if(root.isConnected)status.textContent=error.message;}
}
