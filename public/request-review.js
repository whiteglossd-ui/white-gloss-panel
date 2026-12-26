// KI-Vorprüfung einer Anfrage: ein kurzer Stand mit Status, Quelle und Freigabe (Gesamtauftrag vom 26.12.2026).
// Was n8n oder das Panel schon vorbereitet haben, steht hier nur als Zusammenfassung. Bearbeitet und freigegeben wird es in der KI-Zentrale.
// Angaben und Fotos gehen nur nach einem Klick an einen KI-Anbieter, nie von selbst beim Öffnen.
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'});
const zeit=value=>new Date(value).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})+' Uhr';
const ERGEBNIS={normal:'Normaler Preis',empfehlung:'Höherwertiges Paket empfehlen',begutachtung:'Persönliche Begutachtung',frage:'Rückfrage zum Auto nötig',ohne_wert:'Normaler Ablauf'};
const punkte=(title,items)=>items?.length?`<div><strong>${title}</strong><ul>${items.map(value=>`<li>${esc(value)}</li>`).join('')}</ul></div>`:'';
const einmal=items=>Array.from(new Map(items.map(item=>[item.toLocaleLowerCase('de').replace(/[\s.!?]+/g,' ').trim(),item])).values());

function standHTML({vorpruefung:v,review,checklist},pass){
  const status=v?'Erledigt am '+zeit(v.zeit):review?'Erledigt am '+zeit(review.createdAt):'Prüfliste ohne KI';
  const quelle=[v?.quelle==='n8n'?'n8n, automatisch':v?'Regeln im Panel':'',review?'KI-Anbieter, von dir gestartet':''].filter(Boolean).join(' · ')||'Panel';
  const freigabe=v?.entwurf?v.entwurf.status==='freigegeben'?'Antwort freigegeben':'Antwort wartet auf deine Freigabe':review?.draft||checklist.localDraft?'Antwort noch nicht freigegeben':'Nichts offen';
  const ergebnis=v?.einschaetzung?`<div><dt>Ergebnis</dt><dd>${esc(ERGEBNIS[v.einschaetzung.ergebnis]??v.einschaetzung.ergebnis)}${v.einschaetzung.grund?`<small>${esc(v.einschaetzung.grund)}</small>`:''}</dd></div>`:'';
  return `<dl class="review-facts"><div><dt>Status</dt><dd>${esc(status)}</dd></div><div><dt>Quelle</dt><dd>${esc(quelle)}</dd></div><div><dt>Freigabe</dt><dd>${esc(freigabe)}${v?.entwurf&&pass?`<a class="review-link" href="/ki-zentrale#pass=${encodeURIComponent(pass)}">In der KI-Zentrale öffnen</a>`:''}</dd></div>${ergebnis}</dl>`;
}
export function requestReviewHTML(data,editedDraft=null,pass=''){
  const {review,vorpruefung,checklist,photos,catalog}=data,pack=catalog.find(item=>item.id===(review?.packageId||checklist.requestedPackage));
  const draft=editedDraft??(review?.draft||vorpruefung?.entwurf?.text||checklist.localDraft);
  const herkunft=review?.draft||editedDraft!==null?'':vorpruefung?.entwurf?.quelle==='ki'?'Von der KI formuliert, ohne Namen und Kontaktdaten.':'Aus den Angaben im Panel erstellt. Keine Übertragung an einen KI-Anbieter.';
  return `${standHTML(data,pass)}
  ${photos.length?`<div class="review-photos" data-preview-group="inquiry-review">${photos.map((id,i)=>`<a href="/api/asset/${encodeURIComponent(id)}" data-file-preview="image/jpeg" data-file-name="Fahrzeugfoto ${i+1}.jpg"><img loading="lazy" src="/api/asset/${encodeURIComponent(id)}" alt="Fahrzeugfoto ${i+1} vergrößern"></a>`).join('')}</div>`:''}
  <div class="review-points">${punkte('Fehlt noch',einmal([...checklist.missing,...(review?.missing??[])]).slice(0,4))}${punkte('Auf den Fotos sichtbar',review?.observations)}${punkte('Selbst genauer prüfen',review?.uncertainties)}${review?.packageId&&pack?punkte('Vorschlag',[`${pack.name}, ab ${money.format(pack.priceCents/100)}. Katalogpreis, kein Angebot.`]):''}</div>
  ${review?.reason?`<p>${esc(review.reason)}</p>`:''}
  ${(draft||editedDraft!==null)?`<details class="review-draft"${editedDraft===null?'':' open'}><summary>Antwortentwurf · nicht gesendet</summary><label><span class="sr-only">Antwortentwurf</span><textarea rows="6" data-review-draft>${esc(draft)}</textarea></label>${herkunft?`<p class="hint">${herkunft}</p>`:''}<div class="actions"><button type="button" class="smallbtn" data-review-chat>In Chat übernehmen</button><button type="button" class="smallbtn" data-review-copy>Entwurf kopieren</button></div></details>`:''}`;
}
export async function mountRequestReview(root,{api,order,synthetic,useDraft=null}){
  if(!root)return;
  const path='request-review?order='+encodeURIComponent(order.id)+(synthetic?'&test=true':'');
  const output=root.querySelector('[data-review-output]'),form=root.querySelector('form'),status=root.querySelector('[role=status]');
  try{
    const data=await api(path,undefined,{signal:AbortSignal.timeout(10000)});
    if(!root.isConnected)return;
    const provider=root.querySelector('[data-review-provider]'),bereich=root.querySelector('[data-review-ki]');
    output.innerHTML=requestReviewHTML(data,null,order.id);
    const runReview=async()=>{
      const button=form?.querySelector('button');
      if(button?.disabled)return;
      if(button)button.disabled=true;
      status.textContent='KI prüft die Anfrage …';
      try{
        const result=await api(path,{confirmed:true,provider:data.provider.id,revision:data.provider.revision});
        if(root.isConnected){
          const prior=output.querySelector('[data-review-draft]'),edited=prior&&(prior.value!==prior.defaultValue||prior.dataset.reviewEdited==='true')?prior.value:null;
          output.innerHTML=requestReviewHTML({...data,review:result.review},edited,order.id);
          if(edited!==null){
            const next=output.querySelector('[data-review-draft]');
            if(next){next.value=edited;next.dataset.reviewEdited='true';}
          }
          status.textContent=edited!==null?'Interner Vorschlag gespeichert. Dein bearbeiteter Entwurf ist erhalten. Nichts wurde versendet.':'Interner Vorschlag gespeichert. Nichts wurde versendet.';
          form?.reset();
        }
      }catch(error){if(root.isConnected)status.textContent=error.message;}finally{if(button)button.disabled=false;}
    };
    if(!synthetic&&data.provider?.ready){
      const {maxPhotos,maxBytesPerPhoto,maxTotalBytes}=data.provider.photoLimits;
      if(provider)provider.textContent=`Für diesen Auftrag werden Angaben aus der Anfrage einschließlich gewählter Zusatzleistungen, zugeordnete Kundenchat- und WhatsApp-Texte sowie bis zu ${maxPhotos} Fahrzeugfotos aus der Anfrage an ${data.provider.label} übertragen. Das Panel überträgt die Originale bis ${maxBytesPerPhoto/1000000} MB pro Foto und ${maxTotalBytes/1000000} MB insgesamt.`;
      if(form)form.hidden=false;
      if(bereich)bereich.hidden=false;
    }else if(synthetic)status.textContent='Im Testbereich wird nichts übertragen.';
    form?.addEventListener('submit',async event=>{
      event.preventDefault();event.stopPropagation();
      if(form.elements.confirmed&&!form.elements.confirmed.checked)return;
      await runReview();
    });
    output.addEventListener('click',async event=>{
      if(event.target.closest('[data-review-chat]')){const ok=await useDraft?.(output.querySelector('[data-review-draft]').value);status.textContent=ok?'Entwurf im Chat.':'Vorhandenen Chatentwurf zuerst prüfen.';return;}
      if(!event.target.closest('[data-review-copy]'))return;
      const draft=output.querySelector('[data-review-draft]');draft.focus();draft.select();
      try{await navigator.clipboard.writeText(draft.value);status.textContent='Entwurf kopiert.';}catch{status.textContent='Der Entwurf ist markiert und kann manuell kopiert werden.';}
    });
  }catch(error){if(root.isConnected)status.textContent=error.message;}
}
