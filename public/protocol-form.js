import {vehiclePanels,damageKinds,soilingLevels,intakeChecks,retiredIntakeChecks} from './catalog.mjs';
import {prepareProtocolPhotos,linkedPhotoPreviews,mountPhotoCollection,newPhotos} from './protocol-photos.js';
import {REMOTE_HANDOVER_VERSION,remoteHandoverText} from './handover.mjs';
import {protokollLeistungen,leistungsArten,schluesselWege,paintParts,paintFinding,paintChoices,vorabUnterschrift,partnerleistungGewuenscht} from './protokoll.mjs';
// Shared vehicle protocol form for the panel and the Vor-Ort app. No field is required.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const berlinFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dateTimeFormat=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'medium',timeStyle:'short'});
export const berlinLocal=iso=>berlinFormat.format(iso?new Date(iso):new Date()).replace(' ','T');
export const shownDate=iso=>iso?dateTimeFormat.format(new Date(iso)):'—';
const options=(list,value,empty='—')=>`<option value="">${empty}</option>`+list.map(item=>`<option ${item===value?'selected':''}>${esc(item)}</option>`).join('');
const input=(label,name,value='',attributes='')=>`<label>${label}<input name="${name}" value="${esc(value)}" ${attributes}></label>`;
export function paintHint(values){if(!values.length)return '';const average=Math.round(values.reduce((a,b)=>a+b,0)/values.length),min=Math.min(...values),max=Math.max(...values);const notes=[];if(max>250)notes.push('Hinweis: möglicherweise nachlackiert');if(min<80)notes.push('Hinweis: dünner Lack, vorsichtig polieren');return `Ø ${average} µm · min ${min} · max ${max}${notes.length?' · '+notes.join(' · '):''}`;}
// Ein Bauteil, ein Durchschnittswert. Ältere Messungen mit mehreren Werten zeigen ihren Durchschnitt.
const average=values=>values?.length?Math.round(values.reduce((a,b)=>a+b,0)/values.length):'';
const paintState={'':'','duenn':'zu wenig','dick':'zu viel'};
const paintOptions=(finding,value='')=>'<option value="">Bitte wählen</option>'+[...new Set([...(paintChoices[finding]?.wahl??[]),...(value?[value]:[])])].map(item=>`<option ${item===value?'selected':''}>${esc(item)}</option>`).join('');
function paintRow(panel,reading){
  const value=average(reading?.values),finding=paintFinding(value);
  return `<div class="paint-part" data-paint-row data-panel="${esc(panel)}"${finding?` data-finding="${finding}"`:''}><label>${esc(panel)}<span class="paint-field"><input data-paint-value inputmode="numeric" maxlength="4" placeholder="µm" aria-label="${esc(panel)}: Durchschnitt in µm" value="${esc(value)}"><span class="paint-state" data-paint-state aria-live="polite">${paintState[finding]}</span></span></label>
    <div class="paint-detail" data-paint-detail${finding?'':' hidden'}><p class="hint" data-paint-hint>${esc(paintChoices[finding]?.hinweis??'')}</p><label>Mit dem Kunden besprochen<select data-paint-option>${paintOptions(finding,reading?.option)}</select></label><label>Notiz (optional)<input data-paint-note maxlength="500" value="${esc(reading?.note)}"></label></div></div>`;
}
function syncPaint(row){
  const raw=row.querySelector('[data-paint-value]').value.trim().replace(',','.'),finding=/^\d+(?:\.\d+)?$/.test(raw)?paintFinding(raw):'';
  if((row.dataset.finding??'')===finding)return;
  if(finding)row.dataset.finding=finding;else delete row.dataset.finding;
  const select=row.querySelector('[data-paint-option]');select.innerHTML=paintOptions(finding);
  row.querySelector('[data-paint-state]').textContent=paintState[finding];row.querySelector('[data-paint-hint]').textContent=paintChoices[finding]?.hinweis??'';row.querySelector('[data-paint-detail]').hidden=!finding;
}
// Messwerte früherer Fassungen für Bauteile, die das Formular nicht mehr einzeln führt. Sie bleiben im Protokoll stehen.
const olderReadings=paint=>(paint?.readings??[]).filter(reading=>!paintParts.includes(reading.panel));
function damageRow(damage={}){return `<div class="damage-row" data-damage-row data-photo="${esc(damage.photo??'')}"><label>Position<select data-damage-area>${options(vehiclePanels.includes(damage.area)||!damage.area?vehiclePanels:[damage.area,...vehiclePanels],damage.area,'Position wählen')}</select></label><label>Art<select data-damage-kind>${options(damageKinds,damage.kind,'Art wählen')}</select></label><label>Größe<input data-damage-size value="${esc(damage.size)}" placeholder="z. B. 3 cm"></label><label>Beschreibung<input data-damage-note value="${esc(damage.note)}"></label><label>Foto${damage.photo?' (vorhanden)':''}<input data-damage-file type="file" accept="image/*" capture="environment"></label><button type="button" data-damage-remove aria-label="Schaden entfernen">Entfernen</button></div>`;}
// Top view with clickable zones; a click adds a damage at that position.
const zones=[['Stoßfänger vorne',50,8,100,24],['Motorhaube',50,34,100,70],['Kotflügel vorne links',28,40,22,70],['Kotflügel vorne rechts',150,40,22,70],['Scheiben',55,104,90,18],['A-Säule links',44,104,11,22],['A-Säule rechts',145,104,11,22],['Dach',55,124,90,118],['Tür vorne links',28,114,24,70],['Tür vorne rechts',148,114,24,70],['Tür hinten links',28,186,24,70],['Tür hinten rechts',148,186,24,70],['Schweller links',20,114,8,142],['Schweller rechts',172,114,8,142],['Seitenteil hinten links',28,258,22,70],['Seitenteil hinten rechts',150,258,22,70],['Heckklappe / Kofferraum',50,244,100,84],['Stoßfänger hinten',50,330,100,24],['Außenspiegel links',8,116,16,12],['Außenspiegel rechts',176,116,16,12]];
export function damageSketch(marked=[]){return `<svg class="damage-sketch" viewBox="0 0 200 362" role="group" aria-label="Fahrzeugskizze: Bereich antippen, um einen Schaden hinzuzufügen"><text x="100" y="6" text-anchor="middle" class="sketch-label">vorne</text>${zones.map(([name,x,y,w,h])=>`<rect class="zone ${marked.includes(name)?'marked':''}" data-zone="${esc(name)}" x="${x}" y="${y}" width="${w}" height="${h}" rx="4" tabindex="0" role="button" aria-label="${esc(name)}"><title>${esc(name)}</title></rect>`).join('')}<text x="100" y="361" text-anchor="middle" class="sketch-label">hinten</text></svg>`;}
const pair=(label,value)=>`<div class="fieldpair"><span>${esc(label)}</span><span>${esc(value===null||value===undefined||value===''?'—':value)}</span></div>`;
const kilometer=value=>Number.isFinite(value)?value.toLocaleString('de-DE')+' km':'';
const mitEinheit=(value,einheit)=>value===null||value===undefined||value===''?'':value+' '+einheit;

// ---- 1. Leistungen: immer ohne Preise ----
const umfangHTML=leistung=>leistung.umfang?.length?`<details class="leistung-umfang"><summary>Das gehört dazu</summary><ul>${leistung.umfang.map(item=>`<li>${esc(item)}</li>`).join('')}</ul></details>`:'';
const leistungName=leistung=>`<span class="leistung-name">${esc(leistung.name)}</span> <small class="leistung-art">${esc(leistungsArten[leistung.art]??'')}</small>`;
const leistungenListe=(leistungen,stand=()=>'')=>`<ul class="leistungen">${leistungen.map(leistung=>`<li data-art="${esc(leistung.art)}">${leistungName(leistung)}${stand(leistung)}${umfangHTML(leistung)}</li>`).join('')}</ul>`;
const erledigtStand=leistung=>leistung.art==='offen'?'':leistung.erledigt===true?' <strong class="leistung-stand" data-stand="ja">ausgeführt</strong>':' <strong class="leistung-stand" data-stand="nein">noch offen</strong>';
function leistungenAbschnitt({kind,p,order,leistungen}){
  const leer='<p class="hint">Im Auftrag stehen noch keine Leistungen. Sie erscheinen hier, sobald das Angebot steht.</p>',unbestaetigt=order?.offer&&!order.acceptance?'<p class="notice">Das Angebot hat der Kunde noch nicht bestätigt.</p>':'';
  if(kind!=='return')return unbestaetigt+(leistungen.length?leistungenListe(leistungen):leer);
  const erledigt=new Set((p.leistungen??[]).filter(leistung=>leistung.erledigt===true).map(leistung=>leistung.id)),angebot=order?.offer?.services??'';
  // Früher stand hier die ganze Leistungsliste als Freitext. Die Liste oben ersetzt sie, eigene Ergänzungen bleiben.
  const weitere=leistungen.length?(p.services&&p.services!==angebot?p.services:''):p.services??angebot;
  return `${unbestaetigt}<fieldset class="catalog-options quick-checklist"><legend>Ausgeführte Leistungen</legend><div class="quick-checklist-head"><button type="button" class="smallbtn" data-check-all>Alle abhaken</button></div>
    ${leistungen.filter(leistung=>leistung.art!=='offen').map(leistung=>`<label class="check check-tile"><input type="checkbox" name="leistung" value="${esc(leistung.id)}" ${erledigt.has(leistung.id)?'checked':''}><span>${leistungName(leistung)}</span></label>${umfangHTML(leistung)}`).join('')}
    <label class="check check-tile"><input type="checkbox" name="workComplete" ${p.workComplete?'checked':''}>Die vereinbarten Arbeiten sind abgeschlossen.</label></fieldset>
    ${leistungen.some(leistung=>leistung.art==='offen')?`<p class="hint">Noch nicht vereinbart, deshalb ohne Haken:</p>${leistungenListe(leistungen.filter(leistung=>leistung.art==='offen'))}`:''}
    <label>${leistungen.length?'Weitere ausgeführte Arbeiten (optional)':'Ausgeführte Leistungen'}<textarea name="services">${esc(weitere)}</textarea></label><label>Offene Punkte<textarea name="openPoints">${esc(p.openPoints)}</textarea></label>`;
}

// ---- Angaben des Kunden vorab ----
function vorabKunde(vorab,frisch){
  if(!vorab?.at)return '';
  const schaeden=vorab.damages??[];
  return `<details class="vorab-kunde"${frisch?' open':''}><summary>Vom Kunden vorab ausgefüllt am ${esc(shownDate(vorab.at))}</summary>${frisch?'<p class="hint">Schon ins Protokoll übernommen. Bitte am Auto vergleichen.</p>':'<p class="hint">Dein Protokoll ist schon gespeichert. Bitte vergleichen und bei Bedarf selbst ändern.</p>'}${pair('Kennzeichen',vorab.plate)}${pair('Kilometer',kilometer(vorab.mileage))}${pair('Schlüssel',vorab.keys)}${pair('Tank / Ladung',mitEinheit(vorab.fuel,'%'))}${pair('Hinweis',vorab.note)}${pair('Bekannte Schäden',schaeden.length?schaeden.map(d=>[d.area,d.kind,d.size,d.note].filter(Boolean).join(', ')).join(' · '):'keine eingetragen')}</details>`;
}

// ---- Kontaktlose Übergabe ----
const uebergabeAngaben=(quelle,kind)=>pair('Schlüssel',schluesselWege[quelle.keyMethod]??quelle.keyMethod)+pair('Ort des Schlüssels',quelle.keyLocation)+pair(kind==='return'?'Fahrzeug nimmt entgegen':'Fahrzeug übergibt',quelle.recipientName)+pair('Kontakt',quelle.recipientContact)+pair('Hinweis',quelle.handoverNote);
function kontaktlosAbschnitt({kind,p,h,order,plan}){
  if(plan)return `<p class="notice blue">Der Kunde hat diese Übergabe am ${esc(shownDate(plan.at))} vorab digital unterschrieben. Er weiß, dass du das Protokoll allein ausfüllst. Deine Unterschrift schließt es ab.</p>${uebergabeAngaben(plan,kind)}`;
  const hinweis=h.signature?`<p class="notice"><strong>Vorab-Unterschrift ohne die neue Bestätigung.</strong> Der Kunde hat${h.at?' am '+esc(shownDate(h.at)):''} unterschrieben, aber noch nicht bestätigt, dass nur du das Protokoll ausfüllst.</p>`:'<p class="notice"><strong>Keine Vorab-Unterschrift des Kunden.</strong> Schlüsselort und Anweisungen trägt der Kunde in seinem Zugang unter „Übergabe“ ein und unterschreibt dort. Bitte vor dem Termin einholen.</p>';
  return `${hinweis}${h.mode==='contactless'?uebergabeAngaben(h,kind):''}<details class="kontaktlos-manuell"${p.customerAbsent===true?' open':''}><summary>Nach Telefonat selbst eintragen</summary><p class="hint">Der Kunde bestätigt das Protokoll danach mit seiner Unterschrift im Kundenzugang.</p>
    <div class="grid2"><label>Schlüsselübergabe<select name="keyMethod"><option value="">—</option>${Object.entries(schluesselWege).map(([value,label])=>`<option value="${value}" ${value===(p.keyMethod??h.keyMethod??'')?'selected':''}>${label}</option>`).join('')}</select></label>${input('Ort des Schlüssels','keyLocation',p.keyLocation??h.keyLocation??'','maxlength="600"')}${input(kind==='return'?'Person, die das Fahrzeug entgegennimmt':'Person, die das Fahrzeug übergibt','recipientName',p.recipientName??(h.recipientName||(order?.source?.name??'')),'maxlength="180"')}${input('Telefon / Kontakt (optional)','recipientContact',p.recipientContact??h.recipientContact??'','maxlength="180"')}</div>
    <label>Hinweis zur Übergabe<textarea name="handoverNote" maxlength="1000">${esc(p.handoverNote??h.handoverNote)}</textarea></label>
    <input type="hidden" name="handoverAuthorizationHash" value="${esc(p.handoverAuthorizationHash??h.snapshotHash??'')}"><input type="hidden" name="handoverOperatorOnly" value="${(p.handoverOperatorOnly??h.operatorOnlyProtocol)===true?'true':''}">
    <label>Rechtlich relevante Erklärung · Version ${REMOTE_HANDOVER_VERSION}<textarea name="authorizationText" rows="5" readonly>${esc(remoteHandoverText(kind))}</textarea></label><input type="hidden" name="authorizationVersion" value="${REMOTE_HANDOVER_VERSION}"></details>`;
}

// ---- Bestätigungspunkte: Kunden sehen sie erst nach Freigabe durch den Betreiber ----
const punkteListe=punkte=>`<ul class="bestaetigung-punkte">${punkte.map(punkt=>`<li>${esc(punkt)}</li>`).join('')}</ul>`;
function punkteAbschnitt(punkte,kind,plan){
  if(plan)return plan.bestaetigung?.punkte?.length?`<p><strong>Das hat der Kunde vorab bestätigt:</strong></p>${punkteListe(plan.bestaetigung.punkte)}`:'';
  if(!punkte?.[kind]?.length)return '';
  return punkte.status==='freigegeben'?`<p><strong>Das bestätigt der Kunde mit seiner Unterschrift:</strong></p>${punkteListe(punkte[kind])}`:`<details class="punkte-entwurf"><summary>Entwurf: Bestätigungspunkte vor der Unterschrift</summary><p class="notice">Der Kunde sieht diese Punkte noch nicht. Prüfe sie und gib sie frei: Einstellungen, Rechtliches, Vertragstexte.</p>${punkteListe(punkte[kind])}</details>`;
}

const auswahl=(label,attribute)=>`<label class="media-pick"><span>${label}</span><input type="file" ${attribute}></label>`;
/** `punkte` ist der Stand der Bestätigungspunkte (state.settings.protocolPoints), `leistungen` kommt sonst aus dem Auftrag. */
export function protocolFormHTML({kind,protocol={},order,company,submitLabel='Speichern',signLabel='Anzeigen & unterschreiben',id='protocolform',replacement=false,remoteLabel='',staffDraft=false,punkte=null,leistungen=protokollLeistungen(order),assetUrl=id=>'/api/asset/'+encodeURIComponent(id)}){
  const p=protocol??{},h=order?.handover?.[kind]??{},checklist=p.checklist??{},photos=p.photos??[],frisch=!Object.keys(p).length,vorab=kind==='intake'&&!staffDraft?order?.vorab:null,angaben=frisch&&vorab?{...vorab,condition:vorab.note}:p;
  // Ein Ersatz für ein unterschriebenes Protokoll braucht immer eine neue Unterschrift des Kunden.
  const plan=staffDraft||order?.[kind]?.customerSignature?null:vorabUnterschrift(order,kind),nurKontaktlos=!submitLabel&&!signLabel&&Boolean(remoteLabel),kontaktlos=!staffDraft&&(nurKontaktlos||(remoteLabel&&(p.customerAbsent===true||h.mode==='contactless'))),aus=an=>an?'':' hidden';
  const readings=p.paint?.readings??[],aeltere=olderReadings(p.paint),abholung=(p.delivery??order?.appointment?.delivery)==='Abholung',partner=partnerleistungGewuenscht(order);
  return `<form id="${id}" class="protocol-form" data-kind="${kind}" data-replacement="${replacement}">
  <details open><summary>1. Leistungen</summary>
  ${leistungenAbschnitt({kind,p,order,leistungen})}
  </details><details open><summary>2. Fahrzeug &amp; Übergabe</summary>
  ${staffDraft||!remoteLabel||nurKontaktlos?'':`<fieldset class="catalog-options"><legend>Ist der Kunde dabei?</legend><div class="vo-choice presence-choice"><label><input type="radio" name="presence" value="dabei" ${kontaktlos?'':'checked'}>Ja, beide unterschreiben vor Ort</label><label><input type="radio" name="presence" value="kontaktlos" ${kontaktlos?'checked':''}>Nein, kontaktlose Übergabe</label></div></fieldset>`}
  ${vorabKunde(vorab,frisch)}
  <div class="grid2">${input('Kennzeichen','plate',angaben.plate||(order?.source?.plate??''),'autocapitalize="characters"')}${input('Datum / Uhrzeit · Europe/Berlin','at',berlinLocal(p.at),'type="datetime-local"')}${input('Übergabeort','location',p.location??order?.appointment?.location??order?.source?.address??'')}<label>Übergabeart<select name="delivery">${['','Kunde bringt','Abholung'].map(v=>`<option value="${v}" ${v===(p.delivery??order?.appointment?.delivery??'')?'selected':''}>${v||'—'}</option>`).join('')}</select></label>${input('Kilometerstand','mileage',angaben.mileage??'','type="number" min="0" step="1" inputmode="numeric"')}${input('Anzahl Schlüssel','keys',angaben.keys??'','type="number" min="0" max="20" step="1" inputmode="numeric"')}${input('Tank- bzw. Ladestand in %','fuel',angaben.fuel??'','type="number" min="0" max="100" step="5" inputmode="numeric"')}${input('Name des Kunden','customerName',p.customerName??order?.source?.name??'')}${input('Name des Betriebsvertreters','operatorName',p.operatorName??company?.owner??'')}</div>
  ${abholung||partner?`<p class="hint">Genug Kraftstoff oder Ladung für die Fahrt nötig${partner?', auch zum Partnerbetrieb':''}.</p>`:''}
  </details>${staffDraft||!remoteLabel?'':`<details open data-when="kontaktlos"${aus(kontaktlos)}><summary>Kontaktlose Übergabe</summary>
  ${kontaktlosAbschnitt({kind,p,h,order,plan})}
  </details>`}<details open><summary>3. Zustand &amp; Schäden</summary>
  <fieldset class="catalog-options quick-checklist"><legend>Checkliste</legend><div class="quick-checklist-head"><button type="button" class="smallbtn" data-check-all>Alle abhaken</button><small>Warnleuchten bitte einzeln prüfen.</small></div>${intakeChecks.map(([key,label])=>`<label class="check check-tile"><input type="checkbox" name="check-${key}" ${key===FINDING_CHECK?'data-check-finding':''} ${checklist[key]?'checked':''}>${esc(label)}</label>`).join('')}${input('Anmerkung zur Checkliste','checklistNote',p.checklistNote??'')}</fieldset>
  <label>Fahrzeugzustand<textarea name="condition">${esc(angaben.condition)}</textarea></label>
  <div class="sectiontitle">Schäden und Vorschäden</div><p class="hint">Bereich in der Skizze antippen oder Schaden manuell hinzufügen.</p>
  <div class="damage-layout">${damageSketch((angaben.damages??[]).map(d=>d.area))}<div><div data-damages>${(angaben.damages??[]).map(damageRow).join('')}</div><button type="button" data-damage-add>Schaden hinzufügen</button></div></div>
  <label>Zusätzliche Hinweise<textarea name="notes">${esc(p.notes)}</textarea></label>
  </details><details open><summary>4. Lackschichtdicke</summary><p class="hint">Je Bauteil ein Durchschnittswert in µm. Ein Feld für die Besprechung öffnet sich nur unter 80 oder über 250 µm.</p>
  <div class="paint-parts" data-paint-rows>${paintParts.map(panel=>paintRow(panel,readings.find(reading=>reading.panel===panel))).join('')}</div>
  ${aeltere.length?`<p class="hint">Aus einer früheren Fassung: ${esc(aeltere.map(r=>(r.panel||'Bauteil')+' '+r.values.join(' / ')+' µm').join(' · '))}</p>`:''}<input type="hidden" data-paint-older value="${esc(JSON.stringify(aeltere))}">
  <div class="grid2">${input('Messgerät (optional)','paintDevice',p.paint?.device??'')}<label>Hinweise zur Lackmessung<textarea name="paintNotes">${esc(p.paint?.notes)}</textarea></label></div>
  </details><details open><summary>5. Fotos &amp; Videos</summary>
  <div class="media-picks">${auswahl('Kamera öffnen','data-photo-input accept="image/*" capture="environment"')}${auswahl('Aus Galerie wählen','data-photo-input accept="image/jpeg,image/png,image/webp" multiple')}${staffDraft||!order?.id?'':`<button type="button" data-panel-photos-open aria-expanded="false">Aus Panel-Fotos wählen</button>`}</div>
  ${staffDraft||!order?.id?'':`<div class="panel-photos" data-panel-photos="${esc(order.id)}"${order.synthetic?' data-synthetic="true"':''} hidden></div>`}
  <div class="photos keep-photos" data-kept-photos>${photos.map(photo=>keptPhoto(photo,assetUrl(photo))).join('')}</div><div class="photos new-photos" data-new-photos></div>
  <p class="hint">Fotos: <output data-photo-count>${photos.length}/20</output></p>
  ${staffDraft||!order?.id?'':`<div data-protocol-files="${esc(order.id)}">
    <div class="media-picks">${auswahl('Video aufnehmen','accept="video/*" capture="environment"')}${auswahl('Video oder Datei wählen','accept="video/*,.pdf,.doc,.docx,.xls,.xlsx,.txt" multiple')}</div>
    <p class="hint">Videos und Dateien bis 100 MB werden sofort intern beim Auftrag gespeichert.</p>
    <progress max="100" hidden aria-label="Datei hochladen"></progress><p role="status"></p></div>`}
  </details><details open><summary>6. Unterschrift &amp; Abschluss</summary>
  ${staffDraft?'':plan?`<div data-when="dabei"${aus(!kontaktlos)}>${punkteAbschnitt(punkte,kind,null)}</div><div data-when="kontaktlos"${aus(kontaktlos)}>${punkteAbschnitt(punkte,kind,plan)}</div>`:punkteAbschnitt(punkte,kind,null)}
  <div class="actions sectiongap">${submitLabel?`<button class="primary" type="submit" data-submit="save">${submitLabel}</button>`:''}${signLabel?`<button type="submit" data-submit="sign"${remoteLabel?` data-when="dabei"${aus(!kontaktlos)}`:''}>${signLabel}</button>`:''}${remoteLabel?`<button type="submit" data-submit="remote" data-when="kontaktlos"${aus(kontaktlos)}>${plan?'Selbst unterschreiben und abschließen':remoteLabel}</button>`:''}</div>
  </details><div class="error" id="form-error"></div></form>`;
}
const keptPhoto=(photo,url,linked=false)=>`<label class="keep-photo"${linked?' data-linked':''}><img src="${esc(url)}" alt="${linked?'Foto aus dem Panel':'Gespeichertes Zustandsfoto'}"><span><input type="checkbox" name="keepPhoto" value="${esc(photo)}"${linked?` data-url="${esc(url)}"`:''} checked> behalten</span></label>`;
// „Alle abhaken“ setzt nur die Routinepunkte seines Abschnitts. Warnleuchten sind ein Befund und werden nie automatisch angehakt.
const FINDING_CHECK='warningLights';
const routineBoxes=button=>[...button.closest('fieldset').querySelectorAll('input[type=checkbox]:not([data-check-finding])')];
const allDone=boxes=>boxes.length>0&&boxes.every(box=>box.checked);
function checkAll(button){const boxes=routineBoxes(button),done=allDone(boxes);for(const box of boxes){box.checked=!done;box.dispatchEvent(new box.ownerDocument.defaultView.Event('change',{bubbles:true}));}}
export function mountProtocolForm(form){
  if(!form)return;const damages=form.querySelector('[data-damages]');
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
  const allButtons=[...form.querySelectorAll('[data-check-all]')],syncAll=()=>{for(const button of allButtons)button.textContent=allDone(routineBoxes(button))?'Alle zurücksetzen':'Alle abhaken';};syncAll();form.addEventListener('change',e=>{if(e.target.matches?.('input[type=checkbox]'))syncAll();});
  const mark=()=>{const areas=[...damages.querySelectorAll('[data-damage-area]')].map(s=>s.value);for(const zone of form.querySelectorAll('[data-zone]'))zone.classList.toggle('marked',areas.includes(zone.dataset.zone));};
  const addDamage=area=>{damages.insertAdjacentHTML('beforeend',damageRow({area}));mark();damages.lastElementChild.querySelector('[data-damage-kind]').focus();};
  form.addEventListener('click',e=>{
    const all=e.target.closest('[data-check-all]');if(all){checkAll(all);return;}
    const zone=e.target.closest('[data-zone]');if(zone){addDamage(zone.dataset.zone);return;}
    if(e.target.closest('[data-damage-add]'))addDamage('');
    if(e.target.closest('[data-damage-remove]')){e.target.closest('[data-damage-row]').remove();mark();}
    const panel=e.target.closest('[data-panel-photos-open]');if(panel)togglePanelPhotos(panel);
  });
  form.addEventListener('keydown',e=>{const zone=e.target.closest?.('[data-zone]');if(zone&&(e.key==='Enter'||e.key===' ')){e.preventDefault();addDamage(zone.dataset.zone);}});
  form.addEventListener('input',e=>{if(e.target.matches?.('[data-paint-value]'))syncPaint(e.target.closest('[data-paint-row]'));});
  // Zähler der Zustandsfotos: neu gewählte plus behaltene Fotos, höchstens 20 pro Protokoll.
  const counter=form.querySelector('[data-photo-count]'),kept=form.querySelector('[data-kept-photos]');
  const countPhotos=()=>{if(counter)counter.textContent=form.querySelectorAll('[name=keepPhoto]:checked').length+newPhotos(form).length+'/20';};
  const collection=mountPhotoCollection(form,()=>{countPhotos();form.dispatchEvent(new form.ownerDocument.defaultView.Event('input',{bubbles:true}));});
  const linkedBox=id=>[...kept.querySelectorAll('[name=keepPhoto]')].find(box=>box.value===id);
  async function togglePanelPhotos(button){
    const box=form.querySelector('[data-panel-photos]'),open=box.hidden;box.hidden=!open;button.setAttribute('aria-expanded',String(open));
    if(!open||box.dataset.bereit)return;box.dataset.bereit='true';
    try{
      const {mountPanelPhotos}=await import('./protocol-media.js');
      await mountPanelPhotos(box,{orderId:box.dataset.panelPhotos,synthetic:box.dataset.synthetic==='true',add:collection.add,linked:id=>linkedBox(id)?.checked===true,link:(photo,on)=>{
        const existing=linkedBox(photo.id);
        if(existing)existing.checked=on;else if(on)kept.insertAdjacentHTML('beforeend',keptPhoto(photo.id,photo.url,true));
        countPhotos();form.dispatchEvent(new form.ownerDocument.defaultView.Event('input',{bubbles:true}));
      }});
    }catch{delete box.dataset.bereit;box.textContent='Panel-Fotos konnten nicht geladen werden. Bitte Verbindung prüfen und erneut öffnen.';}
  }
  // Direkte oder kontaktlose Übergabe: Es sind immer nur der passende Abschnitt und der passende Knopf zu sehen.
  const presence=()=>{const chosen=form.querySelector('[name=presence]:checked')?.value;if(chosen)for(const part of form.querySelectorAll('[data-when]'))part.hidden=part.dataset.when!==chosen;};
  form.addEventListener('change',e=>{if(e.target.matches('[name=presence]'))presence();if(e.target.matches('[data-damage-area]'))mark();if(e.target.matches('[name=keepPhoto]'))countPhotos();});
}
async function shrink(file){
  if(file.size>100000000)throw Error('Maximal 100 MB je Bild. Das Original wird nicht verkleinert.');
  return file;
}
function collectPaint(form){
  const readings=[];
  for(const row of form.querySelectorAll('[data-paint-row]')){
    const raw=row.querySelector('[data-paint-value]').value.trim().replace(',','.');if(!raw)continue;
    const value=Math.round(Number(raw));if(!Number.isFinite(value))throw Error('Lackschichtdicke '+row.dataset.panel+': Bitte eine Zahl in µm eintragen.');
    const finding=paintFinding(value),option=finding?row.querySelector('[data-paint-option]').value:'',note=finding?row.querySelector('[data-paint-note]').value.trim():'';
    readings.push({panel:row.dataset.panel,values:[value],...(option?{option}:{}),...(note?{note}:{})});
  }
  return [...readings,...JSON.parse(form.querySelector('[data-paint-older]')?.value||'[]')];
}

// Reads the form, uploads new photos and returns the protocol for the server.
export async function collectProtocol(form,upload,previous={}){
  const f=form.elements,value=name=>f[name]?.value??'';
  const readings=collectPaint(form),boxes=[...form.querySelectorAll('[name=keepPhoto]:checked')],kept=boxes.map(i=>i.value);
  const files=[];for(const file of newPhotos(form))files.push(await shrink(file));
  const added=files.length?await prepareProtocolPhotos(files,upload):{photos:[],photoPreviews:{}};
  Object.assign(added.photoPreviews,await linkedPhotoPreviews(boxes.filter(box=>box.dataset.url).map(box=>({id:box.value,url:box.dataset.url})),upload));
  const damages=[];for(const row of form.querySelectorAll('[data-damage-row]')){const file=row.querySelector('[data-damage-file]').files[0];let photo=row.dataset.photo||'';if(file){const prepared=await prepareProtocolPhotos([await shrink(file)],upload);photo=prepared.photos[0];added.photos.push(photo);Object.assign(added.photoPreviews,prepared.photoPreviews);}damages.push({area:row.querySelector('[data-damage-area]').value,kind:row.querySelector('[data-damage-kind]').value,size:row.querySelector('[data-damage-size]').value,note:row.querySelector('[data-damage-note]').value,photo});}
  const photos=[...new Set([...kept,...added.photos,...damages.map(d=>d.photo).filter(Boolean)])];
  const photoPreviews={...Object.fromEntries(Object.entries(previous.photoPreviews??{}).filter(([id])=>photos.includes(id))),...added.photoPreviews};
  return {plate:value('plate'),at:value('at'),location:value('location'),delivery:value('delivery'),mileage:value('mileage'),keys:value('keys'),fuel:value('fuel'),customerName:value('customerName'),operatorName:value('operatorName'),recipientName:value('recipientName'),recipientContact:value('recipientContact'),keyMethod:value('keyMethod'),keyLocation:value('keyLocation'),handoverNote:value('handoverNote'),handoverOperatorOnly:value('handoverOperatorOnly')==='true',handoverAuthorizationHash:value('handoverAuthorizationHash'),authorizationVersion:value('authorizationVersion'),authorizationText:value('authorizationText'),condition:value('condition'),notes:value('notes'),checklistNote:value('checklistNote'),checklist:Object.fromEntries(intakeChecks.map(([key])=>[key,f['check-'+key]?.checked===true])),damages,paint:{device:value('paintDevice'),notes:value('paintNotes'),readings},photos,photoPreviews,...(form.dataset.kind==='return'?{services:value('services'),openPoints:value('openPoints'),workComplete:f.workComplete?.checked===true,leistungenErledigt:[...form.querySelectorAll('[name=leistung]:checked')].map(i=>i.value)}:{})};
}
const paintResult=reading=>[reading.values.length>1?paintHint(reading.values):{duenn:'Dünner Lack',dick:'Möglicherweise nachlackiert'}[paintFinding(reading.values[0])]??'',reading.option?'Besprochen: '+reading.option:'',reading.note].filter(Boolean).join(' · ')||'unauffällig';
// Read-only view of a protocol, used in the panel, the Vor-Ort app and the customer's document page.
export function protocolSummaryHTML(p,{assetUrl=id=>'/api/asset/'+encodeURIComponent(id),kind='intake'}={}){
  if(!p)return '';const checks=[...intakeChecks,...retiredIntakeChecks].filter(([key])=>p.checklist?.[key]).map(([,label])=>label),leistungen=p.leistungen??[],grade=[['Verschmutzung innen',p.soilingInside],['Verschmutzung außen',p.soilingOutside]].filter(([,grad])=>soilingLevels[grad]);
  return `${p.replaces?`<p class="notice">Ersetzt ausdrücklich das ${p.replaces.signedAt?'am '+esc(shownDate(p.replaces.signedAt))+' ':''}unterschriebene Protokoll.</p>`:''}`+
  (leistungen.length?`<div class="sectiontitle">${kind==='return'?'Ausgeführte Leistungen':'Leistungen'}</div>${p.leistungenOffen?'<p class="hint">Das Angebot war bei diesem Protokoll noch nicht bestätigt.</p>':''}${leistungenListe(leistungen,kind==='return'?erledigtStand:undefined)}`:'')+
  (kind==='return'?(p.services||!leistungen.length?pair(leistungen.length?'Weitere Arbeiten':'Ausgeführte Leistungen',p.services):'')+pair('Offene Punkte',p.openPoints)+pair('Arbeitsabschluss',p.workComplete?'bestätigt':''):'')+
  (leistungen.length?'<div class="sectiontitle">Fahrzeug und Übergabe</div>':'')+
  (p.business?pair('Betrieb',[p.business.name,p.business.owner,p.business.street,p.business.city].filter(Boolean).join(' · ')):'')+pair('Kunde',p.customerName||p.customer)+pair('Betriebsvertreter',p.operatorName)+pair('Fahrzeug',p.vehicle)+pair('Kennzeichen',p.plate)+pair('Datum und Uhrzeit',p.at?shownDate(p.at):'')+pair('Ort',p.location)+pair('Übergabe',p.delivery)+pair('Kilometerstand',kilometer(p.mileage))+pair('Schlüssel',p.keys)+pair('Tank- bzw. Ladestand',mitEinheit(p.fuel,'%'))+grade.map(([label,grad])=>pair(label,soilingLevels[grad])).join('')+pair('Zustand / Schäden',p.condition)+pair('Checkliste',[...checks,p.checklistNote].filter(Boolean).join(' · '))+pair('Hinweise',p.notes)+
  ((p.damages??[]).length?`<div class="sectiontitle">Schäden</div><ul class="timeline">${p.damages.map(d=>`<li><strong>${esc([d.area,d.kind,d.size].filter(Boolean).join(' · ')||'Schaden')}</strong>${d.note?'<br>'+esc(d.note):''}${d.photo?`<br><img class="damage-photo" src="${esc(assetUrl(d.photo))}" alt="Schadensfoto">`:''}</li>`).join('')}</ul>`:'')+
  ((p.paint?.readings??[]).length?`<div class="sectiontitle">Lackschichtdicke${p.paint.device?' · '+esc(p.paint.device):''}</div><div class="tablewrap"><table><thead><tr><th>Bauteil</th><th>Messwert (µm)</th><th>Ergebnis</th></tr></thead><tbody>${p.paint.readings.map(r=>`<tr><td>${esc(r.panel||'—')}</td><td>${esc(r.values.join(' / '))}</td><td>${esc(paintResult(r))}</td></tr>`).join('')}</tbody></table></div>${p.paint.notes?`<p class="hint">${esc(p.paint.notes)}</p>`:''}`:'')+
  ((p.photos??[]).length?`<div class="photos sectiongap">${p.photos.map(id=>`<img src="${esc(assetUrl(id))}" alt="Zustandsfoto">`).join('')}</div>`:'')+
  (p.customerAbsent===true?`<div class="sectiontitle">Kontaktlose Übergabe</div>${p.vorab?`<p class="notice blue">Der Kunde hat am ${esc(shownDate(p.vorab.at))} vorab digital im Kundenzugang unterschrieben.</p>`:`<p class="notice">Kunde nicht vor Ort${p.operatorSignature&&!p.customerSignature?' · Vom Betrieb unterschrieben – Kundenunterschrift ausstehend':''}</p>`}${pair('Schlüsselübergabe',schluesselWege[p.keyMethod]??p.keyMethod)}${pair('Ort des Schlüssels',p.keyLocation)}${pair(p.vorab?'Beteiligte Person':'Übergabeberechtigte Person',p.recipientName)}${pair('Kontakt',p.recipientContact)}${pair('Hinweis zur Übergabe',p.handoverNote)}${p.vorab?'':pair('Vorab unterschriebene Übergabe',p.handoverAuthorizationHash?'Nachweis gespeichert':'')}${pair('Dokumentversion',p.authorizationVersion)}<p class="withdrawal-text">${esc(p.authorizationText)}</p>`:'')+
  (p.bestaetigung?.punkte?.length?`<div class="sectiontitle">${p.vorab?'Vorab bestätigt':'Bestätigung mit der Unterschrift'}</div>${punkteListe(p.bestaetigung.punkte)}`:'')+
  (p.customerAbsent===true&&p.operatorSignature?`<div class="sectiontitle">Unterschrift Betrieb${p.operatorName?' · '+esc(p.operatorName):''}</div><img class="signature" src="${esc(assetUrl(p.operatorSignature))}" alt="Unterschrift Betrieb">${p.operatorSignedAt?'<p class="hint">Unterschrieben am '+esc(shownDate(p.operatorSignedAt))+'</p>':''}`:'');
}
