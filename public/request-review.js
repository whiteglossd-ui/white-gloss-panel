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
  const output=root.querySelector('[data-review-output]'),form=root.querySelector('form'),status=root.querySelector('[role=status]');
  try{
    const data=await api(path,undefined,{signal:AbortSignal.timeout(10000)});
    if(!root.isConnected)return;
    const provider=root.querySelector('[data-review-provider]');
    output.innerHTML=requestReviewHTML(data);
    if(!synthetic&&data.provider?.ready){
      const {maxPhotos,maxBytesPerPhoto,maxTotalBytes}=data.provider.photoLimits;
      provider.textContent=`Für diesen Auftrag werden Angaben aus der Anfrage einschließlich gewählter Zusatzleistungen, zugeordnete Kundenchat- und WhatsApp-Texte sowie bis zu ${maxPhotos} Fahrzeugfotos aus der Anfrage an ${data.provider.label} übertragen. Das Panel überträgt die Originale bis ${maxBytesPerPhoto/1000000} MB pro Foto und ${maxTotalBytes/1000000} MB insgesamt.`;
      form.hidden=false;status.textContent='Prüfliste bereit.';
    }else status.textContent=synthetic?'Im Testbereich wird nichts übertragen.':'KI-Prüfassistent zuerst unter Einstellungen verbinden und freigeben.';
    form.addEventListener('submit',async event=>{
      event.preventDefault();event.stopPropagation();
      const button=form.querySelector('button');if(button.disabled||form.elements.confirmed&&!form.elements.confirmed.checked)return;
      button.disabled=true;status.textContent='KI prüft die Anfrage …';
      try{
        const result=await api(path,{confirmed:true,provider:data.provider.id,revision:data.provider.revision});
        if(root.isConnected){
          const prior=output.querySelector('[data-review-draft]'),edited=prior&&(prior.value!==prior.defaultValue||prior.dataset.reviewEdited==='true')?prior.value:null;
          output.innerHTML=requestReviewHTML({...data,review:result.review},edited);
          if(edited!==null){
            const next=output.querySelector('[data-review-draft]');
            if(next){next.value=edited;next.dataset.reviewEdited='true';}
          }
          status.textContent=edited!==null?'Interner Vorschlag gespeichert. Dein bearbeiteter Entwurf ist erhalten. Nichts wurde versendet.':'Interner Vorschlag gespeichert. Nichts wurde versendet.';
          form.reset();
        }
      }catch(error){status.textContent=error.message;}finally{button.disabled=false;}
    });
    output.addEventListener('click',async event=>{
      if(event.target.closest('[data-review-chat]')){const ok=await useDraft?.(output.querySelector('[data-review-draft]').value);status.textContent=ok?'Entwurf im Chat.':'Vorhandenen Chatentwurf zuerst prüfen.';return;}
      if(!event.target.closest('[data-review-copy]'))return;
      const draft=output.querySelector('[data-review-draft]');draft.focus();draft.select();
      try{await navigator.clipboard.writeText(draft.value);status.textContent='Entwurf kopiert.';}catch{status.textContent='Der Entwurf ist markiert und kann manuell kopiert werden.';}
    });
  }catch(error){if(root.isConnected)status.textContent=error.message;}
}
