// KI-Prüfvorschläge: Übertragung, Ergebnis und Übernahme sind getrennte Schritte.
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money=value=>value===null||value===undefined?'Nicht erkannt':new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(value/100);
const categoryLabels={UNCLEAR:'Noch ungeklärt',SERVICE_INCOME:'Dienstleistung / Kundeneinnahme',PRIVATE_CONTRIBUTION:'Privateinlage',PRIVATE_WITHDRAWAL:'Privatentnahme',CLEANING_SUPPLIES:'Reiniger / Polituren',RENT:'Miete',OTHER_EXPENSE:'Sonstige Betriebsausgabe',PRIVATE_PAID_EXPENSE:'Betriebsausgabe privat bezahlt'};
const paymentLabels={UNKNOWN:'Noch ungeklärt',QONTO_TRANSFER:'Qonto-Überweisung',QONTO_CARD:'Qonto-Geschäftskarte',CASH:'Bar',CUSTOMER_CARD:'Kundenzahlung per Karte',PRIVATE:'Privat bezahlt',UNPAID:'Noch nicht bezahlt'};
async function api(path,payload,synthetic=false,signal){const query=synthetic&&path==='/analyze'?'?test=true':synthetic&&!path?'?test=true':'';const response=await fetch('/api/assistant'+path+query,{method:payload===undefined?'GET':'POST',headers:payload===undefined?{}:{'Content-Type':'application/json'},body:payload===undefined?undefined:JSON.stringify(payload),credentials:'same-origin',signal});const result=await response.json().catch(()=>({error:'KI-Antwort konnte nicht gelesen werden.'}));if(!response.ok)throw Error(result.error??'KI-Verbindung fehlgeschlagen.');return result;}
function statusMessage(root,value,error=false){const element=root.querySelector('[data-assistant-message]');if(element){element.textContent=value;element.classList.toggle('error',error);}}
const analysisAttempts=new WeakMap();
async function analyzeSelection(kind,{sourceId,text,synthetic=false,sourceRoot}={}){
  if(synthetic)throw Error('Im Testbereich werden keine Inhalte an einen KI-Anbieter übertragen.');
  const key=JSON.stringify([kind,sourceId,text]);
  let attempt=analysisAttempts.get(sourceRoot);
  if(attempt?.key!==key){attempt={key,id:crypto.randomUUID()};analysisAttempts.set(sourceRoot,attempt);}
  const status=sourceRoot.querySelector('[data-assistant-message]'),cancelButton=document.createElement('button');
  cancelButton.type='button';cancelButton.className='smallbtn';cancelButton.textContent='Abbrechen';cancelButton.dataset.assistantCancel='';
  status.classList.remove('error');status.replaceChildren('KI prüft … ',cancelButton);
  const controller=new AbortController();
  const cancel=()=>controller.abort(Error('Analyse abgebrochen.'));
  cancelButton.addEventListener('click',cancel);
  const observer=new window.MutationObserver(()=>{if(!sourceRoot.isConnected)cancel();});
  observer.observe(document.body,{subtree:true,childList:true});
  for(const name of ['hashchange','popstate','pagehide'])window.addEventListener(name,cancel);
  try{
    const cancelled=new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(Error('Analyse abgebrochen.')),{once:true}));
    const result=await Promise.race([api('/analyze',{requestId:attempt.id,kind,sourceId,text,confirmed:true},false,controller.signal),cancelled]);
    if(!sourceRoot.isConnected||controller.signal.aborted)throw Error('Analyse abgebrochen.');
    analysisAttempts.delete(sourceRoot);return result.suggestion;
  }finally{
    observer.disconnect();status.replaceChildren();
    for(const name of ['hashchange','popstate','pagehide'])window.removeEventListener(name,cancel);
  }
}
export function suggestionHTML(suggestion){const r=suggestion.result;if(suggestion.kind==='receipt')return `<div class="assistant-result"><div class="eyebrow">KI-PRÜFVORSCHLAG · ${esc(new Date(suggestion.createdAt).toLocaleString('de-DE'))}</div><dl><div><dt>Partner</dt><dd>${esc(r.partner||'Nicht erkannt')}</dd></div><div><dt>Datum</dt><dd>${esc(r.documentDate?.split('-').reverse().join('.')||'Nicht erkannt')}</dd></div><div><dt>Bruttobetrag</dt><dd>${esc(money(r.amountMinor))}</dd></div><div><dt>Kategorie</dt><dd>${esc(categoryLabels[r.category]??r.category)}</dd></div><div><dt>Zahlungsweg</dt><dd>${esc(paymentLabels[r.paymentPath]??r.paymentPath)}</dd></div></dl>${r.note?`<p>${esc(r.note)}</p>`:''}${r.warnings.length?`<ul class="assistant-warnings">${r.warnings.map(item=>`<li>${esc(item)}</li>`).join('')}</ul>`:''}<small>Modellkonfidenz: ${Math.round(r.confidence*100)} % · keine fachliche Prüfung</small></div>`;if(suggestion.kind==='text')return `<div class="assistant-result"><div class="eyebrow">KORRIGIERTER TEXTENTWURF</div><div class="assistant-text-preview">${esc(r.correctedText)}</div>${r.changes.length?`<ul>${r.changes.map(item=>`<li>${esc(item)}</li>`).join('')}</ul>`:''}${r.note?`<small>${esc(r.note)}</small>`:''}</div>`;return `<div class="assistant-result"><div class="eyebrow">INTERNE FOTOAUSWERTUNG · KEIN FESTPREIS</div><p><strong>${esc(r.conditionSummary||'Keine Zusammenfassung erkannt')}</strong></p>${r.findings.length?`<div class="assistant-findings">${r.findings.map(item=>`<article><span class="badge">${esc(item.severity)}</span><strong>${esc(item.area||'Bereich nicht angegeben')}</strong><p>${esc(item.observation)}</p><small>${esc(item.calculationHint)}</small></article>`).join('')}</div>`:''}${r.uncertainties.length?`<div class="assistant-uncertainties"><strong>Unsicherheiten</strong><ul>${r.uncertainties.map(item=>`<li>${esc(item)}</li>`).join('')}</ul></div>`:''}${r.calculationNote?`<p>${esc(r.calculationNote)}</p>`:''}</div>`;}
export function attachReceiptAssistant(root,doc,{synthetic=false}={}){
  if(!root||root.dataset.assistantReady)return;root.dataset.assistantReady='true';root.innerHTML=`<button type="button" class="smallbtn" data-assistant-start hidden ${synthetic?'disabled':''}>Erneut versuchen</button><div data-assistant-output></div><p data-assistant-message role="status"></p>`;
  root.querySelector('[data-assistant-start]').addEventListener('click',async()=>{const button=root.querySelector('[data-assistant-start]');button.disabled=true;button.hidden=true;try{const suggestion=await analyzeSelection('receipt',{sourceId:doc.id,synthetic,sourceRoot:root}),output=root.querySelector('[data-assistant-output]');output.innerHTML=suggestionHTML(suggestion)+'<button type="button" class="smallbtn" data-assistant-apply>Werte in das Prüfformular übernehmen</button>';output.querySelector('[data-assistant-apply]').addEventListener('click',()=>{const details=root.closest('.accounting-document').querySelector('.accounting-classify'),form=details.querySelector('form'),r=suggestion.result;details.open=true;form.elements.category.value=r.category;form.elements.paymentPath.value=r.paymentPath;form.elements.amount.value=r.amountMinor===null?'':(r.amountMinor/100).toFixed(2).replace('.',',');form.elements.documentDate.value=r.documentDate??'';form.elements.partner.value=r.partner;form.elements.note.value=[r.note,...r.warnings].filter(Boolean).join('\n').slice(0,800);form.elements.partner.focus();});}catch(error){if(error.message!=='Analyse abgebrochen.'){button.hidden=false;statusMessage(root,error.message,true);}}finally{button.disabled=synthetic;}});
  if(!synthetic)root.querySelector('[data-assistant-start]').click();
}
export function attachVehicleAssistant(root,assetId,{synthetic=false}={}){
  if(!root||root.dataset.assistantReady)return;root.dataset.assistantReady='true';root.innerHTML=`<button type="button" class="smallbtn" data-assistant-start hidden ${synthetic?'disabled':''}>Erneut versuchen</button><div data-assistant-output></div><p data-assistant-message role="status"></p>`;
  root.querySelector('[data-assistant-start]').addEventListener('click',async()=>{const button=root.querySelector('[data-assistant-start]');button.disabled=true;button.hidden=true;try{const suggestion=await analyzeSelection('vehicle',{sourceId:assetId,synthetic,sourceRoot:root});root.querySelector('[data-assistant-output]').innerHTML=suggestionHTML(suggestion);}catch(error){if(error.message!=='Analyse abgebrochen.'){button.hidden=false;statusMessage(root,error.message,true);}}finally{button.disabled=synthetic;}});
  if(!synthetic)root.querySelector('[data-assistant-start]').click();
}
// Optional read/write erlauben dieselbe Korrektur-KI auch für den formatierten Mail-Editor.
export function mountTextAssistant(textarea,{synthetic=false,read=()=>textarea.value,write=null,container=null}={}){
  if(!textarea||textarea.dataset.assistantReady)return;textarea.dataset.assistantReady='true';const root=document.createElement('div');root.className='assistant-inline';root.innerHTML=`<button type="button" class="smallbtn" data-assistant-start ${synthetic?'disabled':''}>Rechtschreibung & Grammatik prüfen</button><div data-assistant-output></div><p data-assistant-message role="status"></p>`;if(container)container.append(root);else textarea.insertAdjacentElement('afterend',root);
  root.querySelector('[data-assistant-start]').addEventListener('click',async()=>{const button=root.querySelector('[data-assistant-start]');button.disabled=true;try{const suggestion=await analyzeSelection('text',{text:read(),synthetic,sourceRoot:root}),output=root.querySelector('[data-assistant-output]');output.innerHTML=suggestionHTML(suggestion)+'<button type="button" class="smallbtn" data-assistant-apply>Korrektur in das Textfeld übernehmen</button>';output.querySelector('[data-assistant-apply]').addEventListener('click',()=>{if(write)write(suggestion.result.correctedText);else{textarea.value=suggestion.result.correctedText;textarea.dispatchEvent(new window.Event('input',{bubbles:true}));}textarea.focus();});}catch(error){if(error.message!=='Analyse abgebrochen.')statusMessage(root,error.message,true);}finally{button.disabled=synthetic;}});
}
export function mountAssistantSettings(root,{synthetic=false}={}){
  if(!root)return;let settings=null,busy=false;
  const draw=()=>{root.innerHTML=`<section class="card formsection assistant-settings"><div class="card-title"><h2>Gemini Flash</h2><span class="badge ${settings?.verifiedAt?'good':'warn'}">${settings?.verifiedAt?'Verbindung geprüft':'Nicht geprüft'}</span></div>
    <form id="assistant-settings-form"><label>Gemini-API-Schlüssel<input type="password" name="apiKey" autocomplete="new-password" maxlength="500" ${settings?.configured?'':'required'} placeholder="${settings?.configured?'Schlüssel aktiv · leer lassen':'Noch nicht hinterlegt'}"></label>
    <label>Gemini-Live-Stimme<select name="liveVoice"><option value="">Anbieterstandard</option>${(settings?.liveVoices??[]).map(voice=>`<option value="${esc(voice)}" ${voice===settings?.liveVoice?'selected':''}>${esc(voice)}</option>`).join('')}</select></label>
    <label class="check"><input type="checkbox" name="dataApproved" ${(!settings?.configured||settings.dataApproved)?'checked':''}>Übertragung von Inhalten für KI-Analysen an Google Gemini erlauben</label>
    <div class="actions"><button class="primary" type="submit">KI-Zugang geschützt speichern</button><button type="button" data-assistant-check ${settings?.configured?'':'disabled'}>Verbindung testen</button></div></form>
    <p class="hint">Der Verbindungstest überträgt keine Belege, Texte oder Fotos.</p>${settings?.lastError?`<p class="error">${esc(settings.lastError)}</p>`:''}<p data-assistant-message role="status" aria-live="polite"></p></section>`;};
  async function reload(){
    const result=await api(synthetic?'?test=true':'');settings=result.settings;draw();
    if(synthetic)return;
    const resp=await fetch('/api/cloud/settings',{credentials:'same-origin'});
    if(!resp.ok||!root.isConnected)return;
    const state=await resp.json(),label=document.createElement('label'),toggle=document.createElement('input');
    label.className='check';toggle.type='checkbox';toggle.checked=state.aiSearch;
    label.append(toggle,' KI-Suche in der Cloud');root.querySelector('form')?.after(label);
    toggle.onchange=async()=>{
      toggle.disabled=true;
      try{
        const saved=await fetch('/api/cloud/settings',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({aiSearch:toggle.checked})});
        if(!saved.ok)throw Error('Cloud-Einstellung konnte nicht gespeichert werden.');
      }catch(error){toggle.checked=!toggle.checked;statusMessage(root,error.message,true);}
      finally{toggle.disabled=false;}
    };
  }
  root.addEventListener('submit',event=>{if(event.target.id!=='assistant-settings-form')return;event.preventDefault();event.stopPropagation();if(busy)return;busy=true;const fields=new FormData(event.target);
    api('/settings',{apiKey:fields.get('apiKey'),liveVoice:fields.get('liveVoice'),dataApproved:fields.get('dataApproved')==='on'}).then(async result=>{await reload();statusMessage(root,result.message);}).catch(error=>statusMessage(root,error.message,true)).finally(()=>busy=false);});
  root.addEventListener('click',event=>{if(!event.target.closest('[data-assistant-check]')||busy)return;busy=true;api('/check',{}).then(async result=>{await reload();statusMessage(root,result.message);}).catch(async error=>{await reload().catch(()=>{});statusMessage(root,error.message,true);}).finally(()=>busy=false);});
  draw();reload().catch(error=>statusMessage(root,error.message,true));
}
