import {parseQuickEntry,validateQuickEntry,taskTypes,replyKinds,replyTemplate,researchServices,researchURL} from './quick-entry-model.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const active=new WeakMap();
function dialogFor(doc,title,content){
  const existing=active.get(doc);if(existing){existing.dialog.focus();return {existing};}
  const previous=doc.activeElement,dialog=doc.createElement('dialog'),win=doc.defaultView;
  dialog.className='modal quick-entry';dialog.setAttribute('aria-label',title);
  dialog.innerHTML=`<div class="modalhead"><h2>${esc(title)}</h2><button type="button" data-quick-close aria-label="Schließen">×</button></div>${content}`;
  let closed=false;
  function close(){
    if(closed)return;closed=true;active.delete(doc);win.removeEventListener('popstate',close);win.removeEventListener('hashchange',close);
    if(dialog.open)dialog.close();dialog.remove();if(previous?.isConnected)previous.focus();
  }
  dialog.addEventListener('click',event=>{if(event.target.closest('[data-quick-close]'))close();});
  dialog.addEventListener('cancel',event=>{event.preventDefault();event.stopPropagation();close();});dialog.addEventListener('close',close);
  win.addEventListener('popstate',close);win.addEventListener('hashchange',close);
  doc.body.append(dialog);dialog.showModal();const handle={dialog,close,isClosed:()=>closed};active.set(doc,handle);return handle;
}
const priceTools=()=>`<details class="quick-entry-prices"><summary>Preise nachschlagen</summary><p><a class="smallbtn" href="#prices" data-quick-catalog>Eigene Katalogpreise öffnen</a></p><label>Leistung für die Websuche<select data-quick-service>${researchServices.map(service=>`<option>${esc(service)}</option>`).join('')}</select></label><p><a class="smallbtn" data-quick-research href="${esc(researchURL(researchServices[0]))}" target="_blank" rel="noopener noreferrer">Externe Websuche öffnen</a></p><p class="hint">Die Websuche enthält nur die ausgewählte Leistung. Das sind noch keine geprüften Marktpreise. Quelle, Umfang und Aktualität bitte selbst prüfen.</p></details>`;
function previewHTML(value){
  return `<h3>Vorschau prüfen</h3>${value.warnings.length?`<ul class="quick-entry-warnings">${value.warnings.map(warning=>`<li>${esc(warning)}</li>`).join('')}</ul>`:''}<label>Art<select name="kind"><option value="note" ${value.kind==='note'?'selected':''}>Notiz</option><option value="task" ${value.kind==='task'?'selected':''}>Aufgabe / Erinnerung</option></select></label><div data-quick-task ${value.kind==='note'?'hidden':''}><label>Typ<select name="type">${taskTypes.map(([id,label])=>`<option value="${id}" ${id===value.type?'selected':''}>${label}</option>`).join('')}</select></label><label>Titel<input name="title" maxlength="200" value="${esc(value.title)}"></label><div class="grid2"><label>Datum · Europe/Berlin<input type="date" name="due" value="${esc(value.due)}"></label><label>Uhrzeit<input type="time" name="time" value="${esc(value.time)}"></label></div><label class="check"><input type="checkbox" name="remind" ${value.remind?'checked':''}>An diese Aufgabe erinnern</label><p class="hint">Hintergrund-Erinnerungen benötigen einen aktivierten Gerätezugang. Browser-Push ist kein garantierter Systemwecker.</p></div><label>Notiz<textarea name="body" rows="3" maxlength="10000">${esc(value.body)}</textarea></label><div class="actions"><button class="primary" type="submit" data-quick-save>Geprüft speichern</button><button type="button" data-quick-close>Abbrechen</button></div>`;
}
export function openQuickEntry({document:doc=globalThis.document,fetchImpl=globalThis.fetch,synthetic=false,now=()=>new Date(),initialCommand,source={},onSaved,onCatalog}={}){
  const handle=dialogFor(doc,'Schnelleingabe',`<div class="modalbody"><p class="hint">Notizen und Aufgaben mit lokalen Regeln vorbereiten. Tippe den Text oder nutze das Diktat deiner Tastatur, zum Beispiel Gboard. Die Sprachverarbeitung bestimmt deine Tastatur.</p><form data-quick-input><label>Deine Eingabe<textarea name="command" rows="3" maxlength="10000" placeholder="Erinnerung morgen um 9 Uhr Kunde zurückrufen" autocomplete="off" spellcheck="true" required></textarea></label><button type="submit">Vorschau erstellen</button></form><form data-quick-preview hidden></form><p data-quick-status role="status" aria-live="polite"></p>${priceTools()}</div>`);
  if(handle.existing)return handle.existing;const {dialog,close,isClosed}=handle,inputForm=dialog.querySelector('[data-quick-input]'),preview=dialog.querySelector('[data-quick-preview]'),status=dialog.querySelector('[data-quick-status]');
  let busy=false,uncertain=false,parsed=false;
  const message=(value,error=false)=>{if(isClosed())return;status.textContent=value;status.classList.toggle('error',error);};
  inputForm.elements.command.addEventListener('input',()=>{if(busy||uncertain)return;parsed=false;preview.hidden=true;message('');});
  inputForm.addEventListener('submit',event=>{
    event.preventDefault();event.stopPropagation();if(busy||uncertain)return;
    try{const value=parseQuickEntry(inputForm.elements.command.value,{now:now()});preview.innerHTML=previewHTML(value);preview.hidden=false;parsed=true;message('Noch nicht gespeichert. Prüfe die Angaben und passe sie bei Bedarf an.');preview.querySelector('[name="kind"]').focus();}
    catch(error){message(error.message,true);}
  });
  preview.addEventListener('change',event=>{if(event.target.name==='kind')preview.querySelector('[data-quick-task]').hidden=event.target.value==='note';});
  preview.addEventListener('submit',async event=>{
    event.preventDefault();event.stopPropagation();if(busy||uncertain||!parsed||preview.hidden)return;
    let value;
    try{const fields=preview.elements;value=validateQuickEntry({kind:fields.kind.value,type:fields.type.value,title:fields.title.value,body:fields.body.value,due:fields.due.value,time:fields.time.value,remind:fields.remind.checked},{now:now()});}
    catch(error){message(error.message,true);return;}
    busy=true;const save=preview.querySelector('[data-quick-save]');save.disabled=true;save.textContent='Wird gespeichert …';inputForm.elements.command.disabled=true;inputForm.querySelector('button').disabled=true;
    for(const field of preview.querySelectorAll('input,textarea,select'))field.disabled=true;
    for(const button of preview.querySelectorAll('[data-quick-close]'))button.textContent='Schließen';message('Speicherung läuft. Schließen beendet nur die Ansicht.');
    try{
      const {kind,...payload}=value,response=await fetchImpl('/api/mailbox/'+kind+(synthetic?'?test=true':''),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(kind==='task'&&value.type==='call'?{...payload,...source}:payload)});
      let result;try{result=await response.json();}catch{throw Error('Unlesbare Antwort');}
      if(!response.ok){const error=Error(result.error||'Speichern nicht möglich.');error.definite=response.status>=400&&response.status<500;throw error;}
      if(result.ok!==true||typeof result.id!=='string')throw Error('Speicherergebnis fehlt');
      close();if(onSaved)Promise.resolve().then(()=>onSaved({...result,kind})).catch(()=>{});
    }catch(error){
      uncertain=error.definite!==true;
      message(uncertain?'Der Ausgang der Speicherung ist unklar. Prüfe die vorhandenen Notizen oder Aufgaben, bevor du erneut etwas anlegst. Es wird nicht automatisch wiederholt.':error.message,true);
      if(!isClosed()&&!uncertain){inputForm.elements.command.disabled=false;inputForm.querySelector('button').disabled=false;for(const field of preview.querySelectorAll('input,textarea,select'))field.disabled=false;save.disabled=false;save.textContent='Geprüft speichern';}
    }finally{busy=false;}
  });
  dialog.querySelector('[data-quick-service]').addEventListener('change',event=>{dialog.querySelector('[data-quick-research]').href=researchURL(event.target.value);});
  dialog.querySelector('[data-quick-catalog]').addEventListener('click',event=>{if(onCatalog){event.preventDefault();close();onCatalog();}else close();});
  if(typeof initialCommand==='string'&&initialCommand.trim()){
    inputForm.elements.command.value=initialCommand;
    inputForm.dispatchEvent(new doc.defaultView.Event('submit',{cancelable:true}));
  }else inputForm.elements.command.focus();
  return handle;
}
export function openReplyTemplate({document:doc=globalThis.document,text='',onApply}={}){
  const first=/termin|datum|zeitfenster/i.test(text)?'appointment':'received';
  const handle=dialogFor(doc,'Antwortvorlage',`<form data-reply-preview><div class="modalbody"><p class="hint">Lokale Textbausteine ohne externe KI-Übertragung. Prüfe den Entwurf vor der Übernahme. Es wird keine Nachricht versendet.</p>${text?`<details><summary>Anfrage nachlesen</summary><p class="quick-entry-source">${esc(String(text).slice(0,10000))}</p></details>`:''}<label>Vorlage<select name="template">${replyKinds.map(([id,label])=>`<option value="${id}" ${id===first?'selected':''}>${label}</option>`).join('')}</select></label><label>Bearbeitbarer Entwurf<textarea name="reply" rows="8" maxlength="10000" required>${esc(replyTemplate(first))}</textarea></label><p data-reply-status role="status" aria-live="polite"></p></div><div class="modalfooter"><button type="button" data-quick-close>Abbrechen</button><button type="submit" class="primary">In Antwort übernehmen</button></div></form>`);
  if(handle.existing)return handle.existing;const {dialog,close}=handle,form=dialog.querySelector('form');let applied=false;
  form.elements.template.addEventListener('change',()=>{form.elements.reply.value=replyTemplate(form.elements.template.value);});
  form.addEventListener('submit',event=>{event.preventDefault();event.stopPropagation();if(applied)return;const value=form.elements.reply.value.trim();if(!value||value.length>10000){dialog.querySelector('[data-reply-status]').textContent='Bitte einen Entwurf mit 1 bis 10.000 Zeichen eingeben.';return;}applied=true;try{onApply?.(value);close();}catch(error){applied=false;dialog.querySelector('[data-reply-status]').textContent=error.message||'Der Entwurf konnte nicht übernommen werden.';}});
  form.elements.reply.focus();return handle;
}
