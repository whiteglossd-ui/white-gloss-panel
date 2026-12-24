import {vehiclePanels,damageKinds,soilingLevels,intakeChecks,protocolGaps} from './catalog.mjs';
import {prepareProtocolPhotos} from './protocol-photos.js';
import {REMOTE_HANDOVER_VERSION,remoteHandoverText} from './handover.mjs';
// Shared vehicle protocol form for the panel, the Vor-Ort app and the workshop draft: ein Schritt-Assistent mit fünf Schritten.
// Speichern ohne Unterschrift verlangt kein Feld. Vor dem Unterschreiben prüft protocolGaps (src/catalog.mjs) die Pflichtpunkte.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const berlinFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dateTimeFormat=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'medium',timeStyle:'short'});
export const berlinLocal=iso=>berlinFormat.format(iso?new Date(iso):new Date()).replace(' ','T');
export const shownDate=iso=>iso?dateTimeFormat.format(new Date(iso)):'—';
const options=(list,value,empty='—')=>`<option value="">${empty}</option>`+list.map(item=>`<option ${item===value?'selected':''}>${esc(item)}</option>`).join('');
const input=(label,name,value='',attributes='')=>`<label>${label}<input name="${name}" value="${esc(value)}" ${attributes}></label>`;
export function paintHint(values){if(!values.length)return '';const average=Math.round(values.reduce((a,b)=>a+b,0)/values.length),min=Math.min(...values),max=Math.max(...values);const notes=[];if(max>250)notes.push('Hinweis: möglicherweise nachlackiert');if(min<80)notes.push('Hinweis: dünner Lack, vorsichtig polieren');return `Ø ${average} µm · min ${min} · max ${max}${notes.length?' · '+notes.join(' · '):''}`;}
function paintRow(reading={panel:'',values:[]}){const values=[...reading.values,...Array(5).fill('')].slice(0,Math.max(5,reading.values.length));return `<div class="paint-row" data-paint-row><label>Bauteil<select data-paint-panel>${options(vehiclePanels,reading.panel,'Bauteil wählen')}</select></label><div class="paint-values">${values.map(v=>`<input data-paint-value inputmode="numeric" aria-label="Messwert in µm" placeholder="µm" value="${esc(v)}">`).join('')}</div><span class="hint" data-paint-summary>${esc(paintHint(reading.values))}</span><button type="button" data-paint-remove aria-label="Messpunkt entfernen">Entfernen</button></div>`;}
function damageRow(damage={}){return `<div class="damage-row" data-damage-row data-photo="${esc(damage.photo??'')}"><label>Position<select data-damage-area>${options(vehiclePanels.includes(damage.area)||!damage.area?vehiclePanels:[damage.area,...vehiclePanels],damage.area,'Position wählen')}</select></label><label>Art<select data-damage-kind>${options(damageKinds,damage.kind,'Art wählen')}</select></label><label>Größe<input data-damage-size value="${esc(damage.size)}" placeholder="z. B. 3 cm"></label><label>Beschreibung<input data-damage-note value="${esc(damage.note)}"></label><label>Foto${damage.photo?' (vorhanden)':''}<input data-damage-file type="file" accept="image/*" capture="environment"></label><button type="button" data-damage-remove aria-label="Schaden entfernen">Entfernen</button></div>`;}
// Top view with clickable zones; a click adds a damage at that position.
const zones=[['Stoßfänger vorne',50,8,100,24],['Motorhaube',50,34,100,70],['Kotflügel vorne links',28,40,22,70],['Kotflügel vorne rechts',150,40,22,70],['Scheiben',55,104,90,18],['A-Säule links',44,104,11,22],['A-Säule rechts',145,104,11,22],['Dach',55,124,90,118],['Tür vorne links',28,114,24,70],['Tür vorne rechts',148,114,24,70],['Tür hinten links',28,186,24,70],['Tür hinten rechts',148,186,24,70],['Schweller links',20,114,8,142],['Schweller rechts',172,114,8,142],['Seitenteil hinten links',28,258,22,70],['Seitenteil hinten rechts',150,258,22,70],['Heckklappe / Kofferraum',50,244,100,84],['Stoßfänger hinten',50,330,100,24],['Außenspiegel links',8,116,16,12],['Außenspiegel rechts',176,116,16,12]];
export function damageSketch(marked=[]){return `<svg class="damage-sketch" viewBox="0 0 200 362" role="group" aria-label="Fahrzeugskizze: Bereich antippen, um einen Schaden hinzuzufügen"><text x="100" y="6" text-anchor="middle" class="sketch-label">vorne</text>${zones.map(([name,x,y,w,h])=>`<rect class="zone ${marked.includes(name)?'marked':''}" data-zone="${esc(name)}" x="${x}" y="${y}" width="${w}" height="${h}" rx="4" tabindex="0" role="button" aria-label="${esc(name)}"><title>${esc(name)}</title></rect>`).join('')}<text x="100" y="361" text-anchor="middle" class="sketch-label">hinten</text></svg>`;}
// Schritt-Assistent: Titel, Kurzname im Fortschritt und die Hilfsfunktionen für die Kopfzeile.
const STEP_TITLES=['Fahrzeug & Übergabe','Zustand & Checkliste','Lackschichtdicke','Fotos & Videos','Unterschrift & Abschluss'];
const STEP_NAMES=['Fahrzeug','Zustand','Lack','Fotos','Abschluss'];
const STEP_COUNT=STEP_TITLES.length;
const stepOpen=number=>`<section class="protocol-step" data-step="${number}"${number>1?' hidden':''}><h3 class="protocol-step-title">${number}. ${esc(STEP_TITLES[number-1])}</h3><p class="protocol-step-alert" role="alert" data-step-alert hidden></p>`;
const progressHTML=()=>`<div class="protocol-progress" data-progress><p class="protocol-progress-label" data-progress-label aria-live="polite">Schritt 1 von ${STEP_COUNT} · ${esc(STEP_TITLES[0])}</p><ol class="protocol-progress-list">${STEP_NAMES.map((name,index)=>`<li data-progress-step="${index+1}"${index===0?' aria-current="step"':''}><button type="button" data-step-goto="${index+1}" aria-label="Schritt ${index+1} von ${STEP_COUNT}: ${esc(STEP_TITLES[index])}"><span class="protocol-progress-no">${index+1}</span><span class="protocol-progress-name">${name}</span></button></li>`).join('')}</ol></div>`;
// Der Entwurf gehört zu genau einem Auftrag und einer Protokollart. Ohne Auftrags-ID wird nichts zwischengespeichert.
export const protocolDraftKey=({kind,order,replacement=false,staffDraft=false})=>order?.id?`wg-protocol-draft:v1:${staffDraft?'werkstatt':'panel'}:${kind}:${replacement?'ersatz':'neu'}:${order.id}`:'';
export function protocolFormHTML({kind,protocol={},order,company,submitLabel='Speichern',signLabel='Anzeigen & unterschreiben',id='protocolform',replacement=false,remoteLabel='',staffDraft=false,assetUrl=id=>'/api/asset/'+encodeURIComponent(id)}){
  const p=protocol??{},h=order?.handover?.[kind]??{},checklist=p.checklist??{},photos=p.photos??[];
  return `<form id="${id}" class="protocol-form" data-kind="${kind}" data-replacement="${replacement}" data-current-step="1" data-draft-key="${esc(protocolDraftKey({kind,order,replacement,staffDraft}))}" data-order-version="${esc(order?.version??'')}">
  ${progressHTML()}<p class="notice protocol-draft-notice" data-draft-notice role="status" hidden><span data-draft-text></span> <button type="button" class="smallbtn" data-draft-discard>Entwurf verwerfen</button></p>
  ${stepOpen(1)}
  <div class="grid2">${input('Kennzeichen','plate',p.plate??order?.source?.plate??'','autocapitalize="characters"')}${input('Datum / Uhrzeit · Europe/Berlin','at',berlinLocal(p.at),'type="datetime-local"')}${input('Übergabeort','location',p.location??order?.appointment?.location??order?.source?.address??'')}<label>Übergabeart<select name="delivery">${['','Kunde bringt','Abholung'].map(v=>`<option value="${v}" ${v===(p.delivery??order?.appointment?.delivery??'')?'selected':''}>${v||'—'}</option>`).join('')}</select></label>${input('Kilometerstand','mileage',p.mileage??'','type="number" min="0" step="1" inputmode="numeric"')}${input('Anzahl Schlüssel','keys',p.keys??'','type="number" min="0" max="20" step="1" inputmode="numeric"')}${input('Tank- bzw. Ladestand in %','fuel',p.fuel??'','type="number" min="0" max="100" step="5" inputmode="numeric"')}${input('Name des Kunden','customerName',p.customerName??order?.source?.name??'')}${input('Name des Betriebsvertreters','operatorName',p.operatorName??company?.owner??'')}</div>
  </section>${stepOpen(2)}
  <p class="hint">Pflicht vor dem Unterschreiben: Verschmutzung innen und außen sowie die Punkte „Wertsachen“ und „Vorschäden“. Nichts ist vorausgewählt. Bei „Kunde nicht vor Ort“ entfällt „Vorschäden mit dem Kunden besprochen“.</p>
  <div class="grid2"><label>Verschmutzung innen<select name="soilingInside">${soilingLevels.map((label,i)=>`<option value="${i||''}" ${String(p.soilingInside??'')===String(i||'')?'selected':''}>${label||'Bitte wählen'}</option>`).join('')}</select></label><label>Verschmutzung außen<select name="soilingOutside">${soilingLevels.map((label,i)=>`<option value="${i||''}" ${String(p.soilingOutside??'')===String(i||'')?'selected':''}>${label||'Bitte wählen'}</option>`).join('')}</select></label></div>
  <label>Fahrzeugzustand / Schäden<textarea name="condition">${esc(p.condition)}</textarea></label>
  <fieldset class="catalog-options quick-checklist"><legend>Checkliste</legend><div class="quick-checklist-head"><button type="button" class="smallbtn" data-check-all>Routine abhaken</button><small>Hakt nur Wasser und Strom ab. Wertsachen, Vorschäden und Warnleuchten bitte einzeln prüfen.</small></div>${intakeChecks.map(([key,label])=>`<label class="check check-tile"><input type="checkbox" name="check-${key}" ${key===FINDING_CHECK?'data-check-finding':''} ${checklist[key]?'checked':''}>${esc(label)}</label>`).join('')}${input('Anmerkung zur Checkliste','checklistNote',p.checklistNote??'')}</fieldset>
  <div class="sectiontitle">Schäden und Vorschäden</div><p class="hint">Bereich in der Skizze antippen oder Schaden manuell hinzufügen.</p>
  <div class="damage-layout">${damageSketch((p.damages??[]).map(d=>d.area))}<div><div data-damages>${(p.damages??[]).map(damageRow).join('')}</div><button type="button" data-damage-add>Schaden hinzufügen</button></div></div>
  </section>${stepOpen(3)}<p class="hint">Bis zu 5 Messwerte pro Bauteil in µm. Werkslack liegt meist bei etwa 80–180 µm.</p>
  ${input('Messgerät','paintDevice',p.paint?.device??'')}
  <div data-paint-rows>${(p.paint?.readings??[]).map(paintRow).join('')}</div>
  <div class="actions"><button type="button" data-paint-add>Messpunkt hinzufügen</button><button type="button" data-paint-standard>Alle Standardbauteile hinzufügen</button></div>
  <label>Hinweise zur Lackmessung<textarea name="paintNotes">${esc(p.paint?.notes)}</textarea></label>
  <label>Zusätzliche Hinweise<textarea name="notes">${esc(p.notes)}</textarea></label>
  ${kind==='return'?`<label>Ausgeführte Leistungen<textarea name="services">${esc(p.services??order?.offer?.services??'')}</textarea></label><label>Offene Punkte<textarea name="openPoints">${esc(p.openPoints)}</textarea></label><label class="check"><input type="checkbox" name="workComplete" ${p.workComplete?'checked':''}>Die vereinbarten Arbeiten sind abgeschlossen.</label>`:''}
  </section>${stepOpen(4)}
  ${photos.length?`<div class="photos keep-photos">${photos.map(photo=>`<label class="keep-photo"><img src="${esc(assetUrl(photo))}" alt="Gespeichertes Zustandsfoto"><span><input type="checkbox" name="keepPhoto" value="${esc(photo)}" checked> behalten</span></label>`).join('')}</div>`:''}
  <div class="grid2"><label>Foto aufnehmen<input type="file" data-photo-input accept="image/*" capture="environment" multiple></label><label>Aus Galerie wählen<input type="file" data-photo-input accept="image/jpeg,image/png,image/webp" multiple></label></div>
  <p class="hint">Fotos: <output data-photo-count>${photos.length}/20</output></p>
  ${staffDraft||!order?.id?'':`<div class="grid2" data-protocol-files="${esc(order.id)}">
    <label>Video aufnehmen<input type="file" accept="video/*" capture="environment"></label>
    <label>Video oder Datei auswählen<input type="file" accept="video/*,.pdf,.doc,.docx,.xls,.xlsx,.txt" multiple></label>
    <p class="hint">Videos und Dateien werden intern beim Auftrag gespeichert und stehen im Medienbereich zur Verfügung.</p>
    <progress max="100" hidden aria-label="Datei hochladen"></progress><p role="status"></p></div>`}
  </section>${stepOpen(5)}
  ${staffDraft?'':`<fieldset class="catalog-options"><legend>Digitale Übergabeerlaubnis bei abwesendem Kunden</legend>${h.operatorOnlyProtocol?'':`<p class="notice"><strong>${h.signature?'Vorab-Unterschrift ohne die neue Bestätigung.':'Keine Vorab-Unterschrift des Kunden.'}</strong> Der Kunde hat im Kundenportal noch nicht bestätigt, wo der Schlüssel liegt und dass nur du das Protokoll ausfüllst. Bitte vor dem Termin einholen.</p>`}${h.signature?`<p class="notice blue">Der Kunde hat diese Übergabe bereits vorab im Kundenportal unterschrieben${h.at?' am '+esc(shownDate(h.at)):''}. Die konkrete Fahrzeugübergabe wird zusätzlich mit diesem Protokoll bestätigt.</p>${h.operatorOnlyProtocol?'<p class="notice blue">Der Kunde hat bestätigt, dass der Schlüssel wie angegeben bereitliegt und dass nur du das Übergabeprotokoll ausfüllst.</p>':''}`:'<p class="hint">Bei „Kunde nicht vor Ort“ sind die benannte übergabeberechtigte Person und die folgende Erklärung Pflicht. Der Kunde bestätigt das konkrete Protokoll zusätzlich mit seiner Unterschrift.</p>'}<div class="grid2"><label>Schlüsselübergabe<select name="keyMethod">${[['','—'],['person','Übergabe an eine benannte Person'],['deposit','Schlüssel an einem vereinbarten Ort hinterlegen'],['vehicle','Schlüssel im verschlossenen Fahrzeug belassen']].map(([value,label])=>`<option value="${value}" ${value===(p.keyMethod??h.keyMethod??'')?'selected':''}>${label}</option>`).join('')}</select></label>${input('Schlüsselübergabe- / Ablageort','keyLocation',p.keyLocation??h.keyLocation??'','maxlength="600"')}${input(kind==='return'?'Person, die das Fahrzeug entgegennimmt':'Person, die das Fahrzeug übergibt','recipientName',p.recipientName??h.recipientName??order?.source?.name??'','maxlength="180"')}${input('Telefon / Kontakt (optional)','recipientContact',p.recipientContact??h.recipientContact??'','maxlength="180"')}</div><label>Hinweis zur Übergabe<textarea name="handoverNote" maxlength="1000">${esc(p.handoverNote??h.handoverNote)}</textarea></label><input type="hidden" name="handoverAuthorizationHash" value="${esc(p.handoverAuthorizationHash??h.snapshotHash??'')}"><input type="hidden" name="handoverOperatorOnly" value="${(p.handoverOperatorOnly??h.operatorOnlyProtocol)===true?'true':''}"><label>Rechtlich relevante Erklärung · Version ${REMOTE_HANDOVER_VERSION}<textarea name="authorizationText" rows="5" readonly>${esc(remoteHandoverText(kind))}</textarea></label><input type="hidden" name="authorizationVersion" value="${REMOTE_HANDOVER_VERSION}"></fieldset>`}
  <div class="actions sectiongap">${submitLabel?`<button class="primary" type="submit" data-submit="save">${submitLabel}</button>`:''}${signLabel?`<button type="submit" data-submit="sign">${signLabel}</button>`:''}${remoteLabel?`<button type="submit" data-submit="remote">${remoteLabel}</button>`:''}</div>
  </section><div class="protocol-nav"><button type="button" data-step-prev disabled>Zurück</button><button type="button" class="primary" data-step-next>Weiter</button></div><div class="error" id="form-error"></div></form>`;
}
// „Routine abhaken“ setzt nur Wasser und Strom. Wertsachen und Vorschäden müssen einzeln bewusst bestätigt werden,
// Warnleuchten sind ein Befund und „Arbeiten abgeschlossen“ eine eigene Entscheidung: nichts davon wird je automatisch angehakt.
const FINDING_CHECK='warningLights';
const ROUTINE_CHECKS=['waterAvailable','powerAvailable'];
const routineBoxes=form=>ROUTINE_CHECKS.map(key=>form.elements['check-'+key]).filter(box=>box?.type==='checkbox');
function checkAll(form,button){const boxes=routineBoxes(form);const done=boxes.length>0&&boxes.every(box=>box.checked);for(const box of boxes){box.checked=!done;box.dispatchEvent(new box.ownerDocument.defaultView.Event('change',{bubbles:true}));}}
export function mountProtocolForm(form){
  if(!form)return;const damages=form.querySelector('[data-damages]'),rows=form.querySelector('[data-paint-rows]');
  const attachments=form.querySelector('[data-protocol-files]');
  attachments?.addEventListener('change',async event=>{
    const {uploadMedia}=await import('./media-upload.js');
    const field=event.target,progress=attachments.querySelector('progress'),status=attachments.querySelector('[role=status]');
    const files=[...field.files];
    if(!files.length)return;
    const controls=form.querySelectorAll('[type=submit],[data-protocol-files] input');
    const enabled=[...controls].filter(control=>!control.disabled);
    enabled.forEach(control=>control.disabled=true);progress.hidden=false;
    try{
      for(const file of files){
        const params=new URLSearchParams({stage:form.dataset.kind,name:file.name,shared:'false'});
        status.textContent=file.name+' wird hochgeladen …';
        await uploadMedia('/api/order-media/'+encodeURIComponent(attachments.dataset.protocolFiles)+'?'+params,file,value=>{progress.value=value;});
      }
      field.value='';status.textContent='Im Medienbereich gespeichert.';
    }catch(error){status.textContent=error.message;}finally{progress.hidden=true;enabled.forEach(control=>control.disabled=false);}
  });
  const allButton=form.querySelector('[data-check-all]'),syncAll=()=>{if(allButton){const boxes=routineBoxes(form);allButton.textContent=boxes.length&&boxes.every(box=>box.checked)?'Routine zurücksetzen':'Routine abhaken';}};syncAll();form.addEventListener('change',e=>{if(e.target.matches?.('input[type=checkbox]'))syncAll();});
  const mark=()=>{const areas=[...damages.querySelectorAll('[data-damage-area]')].map(s=>s.value);for(const zone of form.querySelectorAll('[data-zone]'))zone.classList.toggle('marked',areas.includes(zone.dataset.zone));};
  const addDamage=area=>{damages.insertAdjacentHTML('beforeend',damageRow({area}));mark();damages.lastElementChild.querySelector('[data-damage-kind]').focus();};
  form.addEventListener('click',e=>{
    const all=e.target.closest('[data-check-all]');if(all){checkAll(form,all);return;}
    const zone=e.target.closest('[data-zone]');if(zone){addDamage(zone.dataset.zone);return;}
    if(e.target.closest('[data-damage-add]'))addDamage('');
    if(e.target.closest('[data-damage-remove]')){e.target.closest('[data-damage-row]').remove();mark();}
    if(e.target.closest('[data-paint-add]'))rows.insertAdjacentHTML('beforeend',paintRow());
    if(e.target.closest('[data-paint-standard]')){const present=new Set([...rows.querySelectorAll('[data-paint-panel]')].map(s=>s.value));rows.insertAdjacentHTML('beforeend',vehiclePanels.slice(0,15).filter(panel=>!present.has(panel)).map(panel=>paintRow({panel,values:[]})).join(''));}
    if(e.target.closest('[data-paint-remove]'))e.target.closest('[data-paint-row]').remove();
  });
  form.addEventListener('keydown',e=>{const zone=e.target.closest?.('[data-zone]');if(zone&&(e.key==='Enter'||e.key===' ')){e.preventDefault();addDamage(zone.dataset.zone);}});
  form.addEventListener('input',e=>{const row=e.target.closest('[data-paint-row]');if(row)row.querySelector('[data-paint-summary]').textContent=paintHint(paintValues(row));});
  // Zähler der Zustandsfotos: neu gewählte plus behaltene Fotos, höchstens 20 pro Protokoll.
  const counter=form.querySelector('[data-photo-count]');
  const countPhotos=()=>{if(!counter)return;let total=form.querySelectorAll('[name=keepPhoto]:checked').length;for(const input of form.querySelectorAll('[data-photo-input]'))total+=input.files?.length??0;counter.textContent=total+'/20';};
  form.addEventListener('change',e=>{if(e.target.matches('[data-damage-area]'))mark();if(e.target.matches('[data-photo-input],[name=keepPhoto]'))countPhotos();});
  // Schritt-Assistent und Entwurf. Alle Felder bleiben im Formular; nur der aktuelle Schritt ist sichtbar.
  const store=draftStore(form);if(store)sweepDrafts(store);
  const draft=readDraft(form);
  if(draft){
    applyDraft(form,draft);syncAll();mark();countPhotos();
    const notice=form.querySelector('[data-draft-notice]');
    const changed=draft.version!=null&&form.dataset.orderVersion&&String(draft.version)!==form.dataset.orderVersion;
    if(notice){notice.querySelector('[data-draft-text]').textContent='Entwurf vom '+shownDate(draft.savedAt)+' wiederhergestellt. Er ist noch nicht gespeichert. Neu aufgenommene Fotos bitte erneut auswählen.'+(changed?' Der Auftrag wurde seit diesem Entwurf geändert. Bitte alle Angaben prüfen, bevor du speicherst.':'');notice.hidden=false;}
  }
  showProtocolStep(form,draft?.step??1,{scroll:false});
  form.addEventListener('click',e=>{
    const go=e.target.closest('[data-step-goto]');
    if(go)showProtocolStep(form,Number(go.dataset.stepGoto));
    else if(e.target.closest('[data-step-next]'))showProtocolStep(form,currentStep(form)+1);
    else if(e.target.closest('[data-step-prev]'))showProtocolStep(form,currentStep(form)-1);
    else if(e.target.closest('[data-draft-discard]')){clearProtocolDraft(form);try{form.ownerDocument.defaultView.location.reload();}catch(error){void error;}return;}
    saveDraft(form);
  });
  // Enter in einem Eingabefeld bedeutet „weiter“ und löst nie versehentlich „Speichern“ aus.
  form.addEventListener('keydown',e=>{
    if(e.key!=='Enter'||!e.target.matches?.('input:not([type=button]):not([type=submit]):not([type=file])'))return;
    e.preventDefault();if(currentStep(form)<STEP_COUNT)showProtocolStep(form,currentStep(form)+1);
  });
  // Die Browserprüfung (z. B. Tankstand in 5er-Schritten) kann ein Feld in einem versteckten Schritt nicht anzeigen: dann den Schritt öffnen.
  form.addEventListener('invalid',e=>{const section=e.target.closest?.('[data-step]');if(section?.hidden)showProtocolStep(form,Number(section.dataset.step),{scroll:false});},true);
  form.addEventListener('input',()=>saveDraft(form));
  form.addEventListener('change',()=>{saveDraft(form);refreshGaps(form);});
}
const currentStep=form=>Number(form.dataset.currentStep)||1;
// Wechselt den sichtbaren Schritt und aktualisiert Fortschritt, Beschriftung und Weiter/Zurück.
export function showProtocolStep(form,number,{scroll=true}={}){
  const step=Math.min(STEP_COUNT,Math.max(1,Math.trunc(Number(number))||1));
  for(const section of form.querySelectorAll('[data-step]'))section.hidden=Number(section.dataset.step)!==step;
  for(const item of form.querySelectorAll('[data-progress-step]')){
    const index=Number(item.dataset.progressStep);
    if(index===step)item.setAttribute('aria-current','step');else item.removeAttribute('aria-current');
    item.classList.toggle('is-done',index<step);
  }
  const label=form.querySelector('[data-progress-label]');if(label)label.textContent='Schritt '+step+' von '+STEP_COUNT+' · '+STEP_TITLES[step-1];
  const previous=form.querySelector('[data-step-prev]'),next=form.querySelector('[data-step-next]');
  if(previous)previous.disabled=step===1;if(next)next.hidden=step===STEP_COUNT;
  form.dataset.currentStep=String(step);
  if(scroll)form.querySelector('[data-progress]')?.scrollIntoView?.({block:'start'});
  return step;
}
// Zeigt fehlende Pflichtpunkte am betroffenen Schritt: Meldung, markierte Felder und Hinweis im Fortschritt.
function showGaps(form,gaps){
  for(const field of form.querySelectorAll('[aria-invalid]'))field.removeAttribute('aria-invalid');
  for(const item of form.querySelectorAll('[data-progress-step]'))delete item.dataset.incomplete;
  for(const alert of form.querySelectorAll('[data-step-alert]')){alert.hidden=true;alert.textContent='';}
  const steps=new Map();
  for(const gap of gaps){steps.set(gap.step,[...(steps.get(gap.step)??[]),gap]);form.elements[gap.field]?.setAttribute('aria-invalid','true');}
  for(const [step,list] of steps){
    const alert=form.querySelector(`[data-step="${step}"] [data-step-alert]`);
    if(alert){alert.textContent='Bitte vor dem Unterschreiben ergänzen: '+list.map(gap=>gap.message).join(' · ')+'.';alert.hidden=false;}
    const item=form.querySelector(`[data-progress-step="${step}"]`);if(item)item.dataset.incomplete='true';
  }
}
// Liest die Pflichtpunkte direkt aus dem Formular. Das geht vor dem Hochladen neuer Fotos und ergibt dieselben Werte wie collectProtocol.
function formGaps(form,remote){
  const f=form.elements;
  return protocolGaps({customerAbsent:remote,soilingInside:f.soilingInside?.value,soilingOutside:f.soilingOutside?.value,checklist:{valuablesRemoved:f['check-valuablesRemoved']?.checked===true,damageKnown:f['check-damageKnown']?.checked===true}});
}
// Sperre vor „Anzeigen & unterschreiben“, „Kunde nicht vor Ort“ und dem Ersatzprotokoll. Gibt false zurück und springt zum fehlenden Schritt.
// „Speichern“ (Entwurf ohne Unterschrift) ruft sie bewusst nicht auf. Aufruf vor collectProtocol, damit bei einer Lücke nichts hochgeladen wird.
export function protocolGuard(form,{remote=false}={}){
  const gaps=formGaps(form,remote);
  form.dataset.guard=gaps.length?(remote?'remote':'sign'):'';
  showGaps(form,gaps);
  if(!gaps.length)return true;
  showProtocolStep(form,gaps[0].step);form.elements[gaps[0].field]?.focus?.();
  return false;
}
// Nach einer Sperre verschwinden Meldungen, sobald der Nutzer die Lücke schließt.
function refreshGaps(form){
  if(!form.dataset.guard)return;
  const gaps=formGaps(form,form.dataset.guard==='remote');
  showGaps(form,gaps);if(!gaps.length)form.dataset.guard='';
}
// Entwurf im Browser: übersteht Neuladen und Netzabbruch. Dateien (neue Fotos) lassen sich nicht zwischenspeichern.
// Unterschriftstext und Vorab-Nachweis kommen immer frisch vom Server und stehen nicht im Entwurf.
const DRAFT_SKIP=new Set(['file','hidden','submit','button']);
const DRAFT_MAX_AGE=7*24*60*60*1000,DRAFT_PREFIX='wg-protocol-draft:';
const draftExpired=draft=>!(Date.now()-Date.parse(draft?.savedAt)<DRAFT_MAX_AGE);
// Räumt beim Öffnen eines Protokolls verfallene oder kaputte Entwürfe aller Aufträge weg, damit Kundendaten nicht liegen bleiben.
function sweepDrafts(store){
  const stale=[];
  for(let index=0;index<store.length;index++){
    const key=store.key(index);if(!key?.startsWith(DRAFT_PREFIX))continue;
    try{if(draftExpired(JSON.parse(store.getItem(key))))stale.push(key);}catch(error){stale.push(key);}
  }
  for(const key of stale)store.removeItem(key);
}
const draftStore=form=>{try{return form.ownerDocument.defaultView?.localStorage??null;}catch(error){return null;}};
function saveDraft(form){
  const key=form.dataset.draftKey,store=draftStore(form);if(!key||!store)return;
  const fields={},checks={};
  for(const element of form.elements){
    if(!element.name||DRAFT_SKIP.has(element.type)||element.readOnly||element.name==='keepPhoto')continue;
    if(element.type==='checkbox')checks[element.name]=element.checked;else fields[element.name]=element.value;
  }
  const damages=[...form.querySelectorAll('[data-damage-row]')].map(row=>({area:row.querySelector('[data-damage-area]').value,kind:row.querySelector('[data-damage-kind]').value,size:row.querySelector('[data-damage-size]').value,note:row.querySelector('[data-damage-note]').value,photo:row.dataset.photo||''}));
  const paint=[...form.querySelectorAll('[data-paint-row]')].map(row=>({panel:row.querySelector('[data-paint-panel]').value,values:[...row.querySelectorAll('[data-paint-value]')].map(input=>input.value)}));
  try{store.setItem(key,JSON.stringify({v:1,savedAt:new Date().toISOString(),version:form.dataset.orderVersion||null,step:currentStep(form),fields,checks,damages,paint}));}catch(error){void error;}
}
function readDraft(form){
  const key=form.dataset.draftKey,store=draftStore(form);if(!key||!store)return null;
  try{
    const draft=JSON.parse(store.getItem(key)??'null');
    if(!(draft&&draft.v===1&&draft.fields&&typeof draft.fields==='object'&&draft.checks&&typeof draft.checks==='object'))return null;
    // Ein alter Entwurf könnte neuere Angaben vom Server überdecken: nach sieben Tagen verfällt er.
    if(draftExpired(draft)){store.removeItem(key);return null;}
    return draft;
  }catch(error){return null;}
}
function applyDraft(form,draft){
  const text=value=>typeof value==='string'?value.slice(0,20000):'';
  for(const [name,value] of Object.entries(draft.fields)){const element=form.elements[name];if(element&&!DRAFT_SKIP.has(element.type)&&!element.readOnly&&element.type!=='checkbox')element.value=text(value);}
  for(const [name,checked] of Object.entries(draft.checks)){const element=form.elements[name];if(element?.type==='checkbox'&&name!=='keepPhoto')element.checked=checked===true;}
  const damages=form.querySelector('[data-damages]'),rows=form.querySelector('[data-paint-rows]');
  if(damages&&Array.isArray(draft.damages))damages.innerHTML=draft.damages.slice(0,50).map(d=>damageRow({area:text(d?.area),kind:text(d?.kind),size:text(d?.size),note:text(d?.note),photo:text(d?.photo)})).join('');
  if(rows&&Array.isArray(draft.paint))rows.innerHTML=draft.paint.slice(0,50).map(r=>paintRow({panel:text(r?.panel),values:(Array.isArray(r?.values)?r.values:[]).filter(v=>v!==''&&Number.isFinite(Number(v))).map(Number)})).join('');
  const step=Number(draft.step);draft.step=Number.isInteger(step)&&step>=1&&step<=STEP_COUNT?step:1;
}
// Entfernt den Entwurf nach erfolgreichem Speichern oder Unterschreiben. Akzeptiert das Formular oder den Schlüssel.
export function clearProtocolDraft(target){
  if(!target)return;
  try{
    if(typeof target==='string')window.localStorage.removeItem(target);
    else if(target?.dataset?.draftKey)draftStore(target)?.removeItem(target.dataset.draftKey);
  }catch(error){void error;}
}
function paintValues(row){return [...row.querySelectorAll('[data-paint-value]')].map(i=>i.value.trim()).filter(Boolean).map(Number).filter(Number.isFinite).map(Math.round);}
async function shrink(file){
  if(file.size>100000000)throw Error('Maximal 100 MB je Bild. Das Original wird nicht verkleinert.');
  return file;
}

// Reads the form, uploads new photos and returns the protocol for the server.
export async function collectProtocol(form,upload,previous={}){
  const f=form.elements,value=name=>f[name]?.value??'';
  const kept=[...form.querySelectorAll('[name=keepPhoto]:checked')].map(i=>i.value);
  const files=[];for(const fileInput of form.querySelectorAll('[data-photo-input]'))for(const file of fileInput.files)files.push(await shrink(file));
  const added=files.length?await prepareProtocolPhotos(files,upload):{photos:[],photoPreviews:{}};
  const damages=[];for(const row of form.querySelectorAll('[data-damage-row]')){const file=row.querySelector('[data-damage-file]').files[0];let photo=row.dataset.photo||'';if(file){const prepared=await prepareProtocolPhotos([await shrink(file)],upload);photo=prepared.photos[0];added.photos.push(photo);Object.assign(added.photoPreviews,prepared.photoPreviews);}damages.push({area:row.querySelector('[data-damage-area]').value,kind:row.querySelector('[data-damage-kind]').value,size:row.querySelector('[data-damage-size]').value,note:row.querySelector('[data-damage-note]').value,photo});}
  const photos=[...new Set([...kept,...added.photos,...damages.map(d=>d.photo).filter(Boolean)])];
  const photoPreviews={...Object.fromEntries(Object.entries(previous.photoPreviews??{}).filter(([id])=>photos.includes(id))),...added.photoPreviews};
  const readings=[...form.querySelectorAll('[data-paint-row]')].map(row=>({panel:row.querySelector('[data-paint-panel]').value,values:paintValues(row)})).filter(r=>r.panel||r.values.length);
  return {plate:value('plate'),at:value('at'),location:value('location'),delivery:value('delivery'),mileage:value('mileage'),keys:value('keys'),fuel:value('fuel'),customerName:value('customerName'),operatorName:value('operatorName'),recipientName:value('recipientName'),recipientContact:value('recipientContact'),keyMethod:value('keyMethod'),keyLocation:value('keyLocation'),handoverNote:value('handoverNote'),handoverOperatorOnly:value('handoverOperatorOnly')==='true',handoverAuthorizationHash:value('handoverAuthorizationHash'),authorizationVersion:value('authorizationVersion'),authorizationText:value('authorizationText'),soilingInside:value('soilingInside'),soilingOutside:value('soilingOutside'),condition:value('condition'),notes:value('notes'),checklistNote:value('checklistNote'),checklist:Object.fromEntries(intakeChecks.map(([key])=>[key,f['check-'+key]?.checked===true])),damages,paint:{device:value('paintDevice'),notes:value('paintNotes'),readings},photos,photoPreviews,...(form.dataset.kind==='return'?{services:value('services'),openPoints:value('openPoints'),workComplete:f.workComplete?.checked===true}:{})};
}
const pair=(label,value)=>`<div class="fieldpair"><span>${esc(label)}</span><span>${esc(value===null||value===undefined||value===''?'—':value)}</span></div>`;
// Read-only view of a protocol, used in the panel, the Vor-Ort app and the customer's document page.
export function protocolSummaryHTML(p,{assetUrl=id=>'/api/asset/'+encodeURIComponent(id),kind='intake'}={}){
  if(!p)return '';const checks=intakeChecks.filter(([key])=>p.checklist?.[key]).map(([,label])=>label);
  return `${p.replaces?`<p class="notice">Ersetzt ausdrücklich das ${p.replaces.signedAt?'am '+esc(shownDate(p.replaces.signedAt))+' ':''}unterschriebene Protokoll.</p>`:''}`+
  (p.business?pair('Betrieb',[p.business.name,p.business.owner,p.business.street,p.business.city].filter(Boolean).join(' · ')):'')+pair('Kunde',p.customerName||p.customer)+pair('Betriebsvertreter',p.operatorName)+pair('Fahrzeug',p.vehicle)+pair('Kennzeichen',p.plate)+pair('Datum und Uhrzeit',p.at?shownDate(p.at):'')+pair('Ort',p.location)+pair('Übergabe',p.delivery)+pair('Kilometerstand',p.mileage===null||p.mileage===undefined||p.mileage===''?'':p.mileage+' km')+pair('Schlüssel',p.keys)+pair('Tank- bzw. Ladestand',p.fuel===null||p.fuel===undefined||p.fuel===''?'':p.fuel+' %')+pair('Verschmutzung innen',soilingLevels[p.soilingInside]??'')+pair('Verschmutzung außen',soilingLevels[p.soilingOutside]??'')+pair('Zustand / Schäden',p.condition)+pair('Checkliste',[...checks,p.checklistNote].filter(Boolean).join(' · '))+pair('Hinweise',p.notes)+
  (kind==='return'?pair('Ausgeführte Leistungen',p.services)+pair('Offene Punkte',p.openPoints)+pair('Arbeitsabschluss',p.workComplete?'bestätigt':''):'')+
  ((p.damages??[]).length?`<div class="sectiontitle">Schäden</div><ul class="timeline">${p.damages.map(d=>`<li><strong>${esc([d.area,d.kind,d.size].filter(Boolean).join(' · ')||'Schaden')}</strong>${d.note?'<br>'+esc(d.note):''}${d.photo?`<br><img class="damage-photo" src="${esc(assetUrl(d.photo))}" alt="Schadensfoto">`:''}</li>`).join('')}</ul>`:'')+
  ((p.paint?.readings??[]).length?`<div class="sectiontitle">Lackschichtdicke${p.paint.device?' · '+esc(p.paint.device):''}</div><div class="tablewrap"><table><thead><tr><th>Bauteil</th><th>Messwerte (µm)</th><th>Auswertung</th></tr></thead><tbody>${p.paint.readings.map(r=>`<tr><td>${esc(r.panel||'—')}</td><td>${esc(r.values.join(' / '))}</td><td>${esc(paintHint(r.values))}</td></tr>`).join('')}</tbody></table></div>${p.paint.notes?`<p class="hint">${esc(p.paint.notes)}</p>`:''}`:'')+
  ((p.photos??[]).length?`<div class="photos sectiongap">${p.photos.map(id=>`<img src="${esc(assetUrl(id))}" alt="Zustandsfoto">`).join('')}</div>`:'')+
  (p.customerAbsent===true?`<p class="notice">Kunde nicht vor Ort${p.operatorSignature&&!p.customerSignature?' · Vom Betrieb unterschrieben – Kundenunterschrift ausstehend':''}</p><div class="sectiontitle">Digitale Übergabeerlaubnis</div>${pair('Schlüsselübergabe',({person:'Übergabe an eine benannte Person',deposit:'Schlüssel an einem vereinbarten Ort hinterlegen',vehicle:'Schlüssel im verschlossenen Fahrzeug belassen'})[p.keyMethod]??p.keyMethod)}${pair('Schlüsselübergabe- / Ablageort',p.keyLocation)}${pair('Übergabeberechtigte Person',p.recipientName)}${pair('Kontakt',p.recipientContact)}${pair('Hinweis zur Übergabe',p.handoverNote)}${pair('Vorab unterschriebene Übergabe',p.handoverAuthorizationHash?'Nachweis gespeichert':'')}${pair('Dokumentversion',p.authorizationVersion)}<p class="withdrawal-text">${esc(p.authorizationText)}</p>${p.operatorSignature?`<div class="sectiontitle">Unterschrift Betrieb${p.operatorName?' · '+esc(p.operatorName):''}</div><img class="signature" src="${esc(assetUrl(p.operatorSignature))}" alt="Unterschrift Betrieb">${p.operatorSignedAt?'<p class="hint">Unterschrieben am '+esc(shownDate(p.operatorSignedAt))+'</p>':''}`:''}`:'');
}
