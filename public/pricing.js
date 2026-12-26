import {assessmentSeed,linePriceLabel,normalizeAssessment,pricingState,pickupOpenNote,pickupPriceMissing,orderPickupOpen} from './assessment.mjs';
import {packages,vehicleClasses,extras,priceNote,followCatalog,extraLineDescription,pickupCity} from './catalog.mjs';
const priceEsc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const priceMoney=cents=>new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(cents/100);
export function euroCents(value){const raw=String(value).trim().replace(/\s|€/g,'').replace(/^(\d{1,3}(?:\.\d{3})+)(,\d{1,2})?$/,(m,whole,fraction='')=>whole.replace(/\./g,'')+fraction)||'0';if(!/^\d{1,7}(?:[,.]\d{1,2})?$/.test(raw))throw Error('Preis bitte in Euro mit höchstens zwei Nachkommastellen angeben.');const [whole,fraction='']=raw.replace(',','.').split('.');const cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));if(cents>100000000)throw Error('Preis ist zu hoch.');return cents;}
function pricingSeed(o){
  const saved=o.assessment;if(!saved)return assessmentSeed(o.source);if(saved.lines)return structuredClone(saved);
  const open=pickupPriceMissing(saved,o.source);
  return {condition:saved.condition,lines:[{id:'package',kind:'package',title:saved.services,description:'',amountCents:saved.totalCents-saved.pickupCents},
    ...(saved.pickupCents||open?[{id:'pickup',kind:'pickup',title:'Abholung und Rückbringung',description:'',amountCents:saved.pickupCents,priceOpen:open}]:[])],pricesReviewed:false};
}
const tool=path=>`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const editIcon=tool('M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17l-1 3ZM14.5 7.5l3 3'),removeIcon=tool('M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5');
function priceLine(line){return `<div class="price-line" data-price-line data-id="${priceEsc(line.id)}" data-kind="${line.kind}" data-catalog-id="${priceEsc(line.catalogId??'')}" data-price-open="${line.priceOpen===true}"><div class="price-summary"><span><strong data-price-caption>${priceEsc(line.title)}</strong><small data-price-description>${priceEsc(line.description)}</small></span><b data-price-value>${linePriceLabel(line,priceMoney)}</b><button type="button" class="price-tool" data-price-edit aria-label="Position bearbeiten" title="Bearbeiten">${editIcon}</button><button type="button" class="price-tool" data-price-remove aria-label="Position entfernen" title="Entfernen">${removeIcon}</button></div><dialog class="price-editor" aria-label="Position bearbeiten"><label>Leistung<input data-line-title value="${priceEsc(line.title)}" maxlength="180"></label><label>Beschreibung<textarea data-line-description maxlength="1000">${priceEsc(line.description)}</textarea></label><label>Bruttopreis in €<input data-line-price inputmode="decimal" value="${(line.amountCents/100).toFixed(2).replace('.',',')}"></label><button type="button" data-price-apply>Übernehmen</button></dialog></div>`;}
export function offerLinesHTML(offer){return offer?.lines?`<div class="price-breakdown">${offer.lines.map(line=>`<div><span>${priceEsc(line.title)}${line.description?`<small>${priceEsc(line.description)}</small>`:''}</span><strong>${linePriceLabel(line,priceMoney)}</strong></div>`).join('')}${offer.discountCents?`<div><span>Rabatt</span><strong>− ${priceMoney(offer.discountCents)}</strong></div>`:''}</div>`:'';}
export const priceNoteHTML=()=>`<p class="hint price-note">${priceEsc(priceNote)}</p>`;
function packageGuidanceHTML(p){return `<section class="catalog-options package-guidance" data-package-guidance aria-label="Paketumfang">${p?`<strong>${priceEsc(p.scopeSummary)}</strong><p class="hint">${priceEsc(p.conditionNote)}</p><details><summary>Enthaltene Leistungen im Detail</summary><ul>${p.items.map(item=>`<li>${priceEsc(item)}</li>`).join('')}</ul></details>`:'<p class="hint">Kein Standardpaket ausgewählt. Die einzelnen Leistungen und Preise kannst du selbst festlegen.</p>'}</section>`;}
// Reihenfolge wie bei der Arbeit: erst die Zeilen, dann ändern, dann die Summe. Alles Seltene ist zugeklappt.
export function pricingHTML(o){
  const a=pricingSeed(o),{packageId:packId,classId:klass,baseCents}=pricingState(o.source,a.lines),selectedPackage=packages.find(p=>p.id===packId),discount=a.discountCents??0;
  const saved=o.acceptance?.signature?'Das unterschriebene Angebot bleibt unverändert. Gespeicherte Preise kannst du als Ersatzangebot unterschreiben lassen.':o.offer?'Speichern aktualisiert das noch nicht unterschriebene Angebot.':o.assessment?'Als Entwurf gespeichert. Senden steht unten in Schritt 3.':'Noch nicht gespeichert. Speichern und Senden stehen unten in Schritt 3.';
  return `<form id="priceform" data-base-cents="${baseCents??''}" data-free-pickup="${pickupCity(o.source)?.freePickup===true}" data-pickup-wanted="${orderPickupOpen(o,{lines:[]})}">
  ${a.reconciliationRequired?'<p class="notice">Die Website hat keine historischen Einzelpreise übermittelt. Der ursprüngliche Gesamtpreis bleibt erhalten; teile den Paketbetrag auf die Extras auf und prüfe jede Position vor Freigabe.</p>':''}
  <div id="price-lines">${a.lines.map(priceLine).join('')}</div>
  <div class="notice" data-pickup-open hidden><p>${priceEsc(pickupOpenNote)}</p><div class="actions"><button type="button" data-pickup-free>Abholung kostenlos</button></div></div>
  <div class="catalog-total"><div data-price-pickup-row>Abholung & Rückgabe <strong data-price-pickup></strong></div><div data-price-discount-row>Rabatt <strong data-price-discount></strong></div><div class="catalog-grand-total">Gesamtfestpreis brutto <strong data-price-total></strong></div></div>
  <details class="price-fold"><summary>Leistung hinzufügen</summary><label>Zusatzleistung auswählen<select data-price-extra><option value="">Zusatzleistung auswählen …</option>${extras.filter(x=>x.requestable).map(x=>`<option value="${x.id}">${priceEsc(x.name)}</option>`).join('')}</select></label><div class="actions"><button type="button" data-price-add-extra>Extra hinzufügen</button><button type="button" data-price-add-pickup>Abholung & Rückgabe hinzufügen</button><button type="button" data-price-add-custom>Eigene Leistung hinzufügen</button></div></details>
  <details class="price-fold"><summary>Paket oder Fahrzeugklasse ändern</summary><div class="grid2"><label>Paket auswählen<select data-price-package><option value="">Paket beibehalten</option>${packages.map(p=>`<option value="${p.id}" ${p.id===packId?'selected':''}>${priceEsc(p.name)}</option>`).join('')}</select></label><label>Fahrzeugklasse für Katalogpreise<select data-price-class>${vehicleClasses.map(c=>`<option value="${c.id}" ${c.id===klass?'selected':''}>${priceEsc(c.label)}</option>`).join('')}</select></label></div>${packageGuidanceHTML(selectedPackage)}<p class="hint">Paket und Extras ergeben zusammen einen Preis mit Endziffer 9. Der Ausgleich steht in der Paketzeile. Eigene Beträge bleiben unverändert.</p></details>
  <details class="price-fold"${a.condition||discount?' open':''}><summary>Begutachtung und Rabatt</summary><label>Eigene Begutachtung<textarea name="condition" placeholder="Zustand, Schäden und Aufwand">${priceEsc(a.condition)}</textarea></label><label>Rabatt auf den Bruttofestpreis in €<input name="discount" inputmode="decimal" value="${(discount/100).toFixed(2).replace('.',',')}"></label></details>
  <label class="check"><input type="checkbox" name="pricesReviewed" ${a.pricesReviewed?'checked':''}>Leistungen und Bruttopreise geprüft</label>
  <p class="hint" data-price-save-status>${saved}</p><div class="error" id="form-error"></div></form>`;
}
// Abholung ohne Preis: Die Zeile bleibt offen, bis ein Betrag darin steht oder „Abholung kostenlos“ gewählt ist.
const rowOpen=(row,cents)=>row.dataset.priceOpen==='true'&&cents===0;
export function readPricing(form){
  const lines=[...form.querySelectorAll('[data-price-line]')].map(row=>{
    const amountCents=euroCents(row.querySelector('[data-line-price]').value);
    return {id:row.dataset.id,kind:row.dataset.kind,catalogId:row.dataset.catalogId,title:row.querySelector('[data-line-title]').value,description:row.querySelector('[data-line-description]').value,amountCents,...(rowOpen(row,amountCents)?{priceOpen:true}:{})};
  });
  return normalizeAssessment({condition:form.elements.condition.value,discountCents:euroCents(form.elements.discount.value),pricesReviewed:form.elements.pricesReviewed.checked,lines});
}
const euroField=cents=>(cents/100).toFixed(2).replace('.',',');
export function mountPricing(form){
  if(!form)return;
  const rows=form.querySelector('#price-lines'),classField=form.querySelector('[data-price-class]'),packageField=form.querySelector('[data-price-package]');
  const dirty=(changed=true)=>{if(changed)form.elements.pricesReviewed.checked=false;form.dataset.dirty='true';form.querySelector('[data-price-save-status]').textContent='Ungespeicherte Änderungen · werden beim Speichern oder Senden übernommen.';};
  const totals=()=>{
    try{
      let sum=0,pickup=0,open=false;
      for(const row of rows.children){
        const value=euroCents(row.querySelector('[data-line-price]').value);
        row.querySelector('[data-price-caption]').textContent=row.querySelector('[data-line-title]').value;
        row.querySelector('[data-price-description]').textContent=row.querySelector('[data-line-description]').value;
        row.querySelector('[data-price-value]').textContent=linePriceLabel({kind:row.dataset.kind,description:row.querySelector('[data-line-description]').value,amountCents:value,priceOpen:rowOpen(row,value)},priceMoney);
        sum+=value;if(row.dataset.kind==='pickup')pickup+=value;
        open||=rowOpen(row,value);
      }
      // Abholung gewünscht, aber die Zeile fehlt: ebenfalls noch offen (orderPickupOpen).
      open||=form.dataset.pickupWanted==='true'&&!rows.querySelector('[data-kind="pickup"]');
      const discount=euroCents(form.elements.discount.value);if(discount>sum)throw Error('Rabatt ist zu hoch');
      form.querySelector('[data-price-discount]').textContent='− '+priceMoney(discount);
      form.querySelector('[data-price-discount-row]').hidden=discount===0;
      form.querySelector('[data-price-total]').textContent=priceMoney(sum-discount);
      form.querySelector('[data-price-pickup]').textContent=open?'Preis offen':pickup?priceMoney(pickup):'Kostenlos';
      form.querySelector('[data-price-pickup-row]').hidden=!open&&!rows.querySelector('[data-kind="pickup"]');
      form.querySelector('[data-pickup-open]').hidden=!open;
    }catch{form.querySelector('[data-price-total]').textContent='Preis prüfen';}
  };
  const cents=row=>{try{return euroCents(row.querySelector('[data-line-price]').value);}catch{return null;}};
  let baseCents=Number(form.dataset.baseCents);
  const snapshot=()=>({packageId:rows.querySelector('[data-kind="package"]')?.dataset.catalogId,classId:classField.value,baseCents,
    lines:[...rows.children].map(row=>({id:row.dataset.id,kind:row.dataset.kind,catalogId:row.dataset.catalogId,amountCents:cents(row)}))});
  // Stand vor der letzten Änderung. Nur im Vergleich damit ist zu erkennen, welche Zeilen noch auf Katalogpreis stehen (followCatalog).
  let known=snapshot();
  const follow=()=>{
    const now=snapshot();
    for(const [index,line] of followCatalog(known,now).entries()){
      if(line.amountCents===now.lines[index].amountCents)continue;
      const row=rows.children[index],extra=line.kind==='extra'&&extras.find(item=>item.id===line.catalogId);
      row.querySelector('[data-line-price]').value=euroField(line.amountCents);
      if(!extra)continue;
      const description=row.querySelector('[data-line-description]');
      description.value=extraLineDescription(description.value,extra,now.packageId,line.amountCents);
    }
    known=snapshot();totals();
  };
  const choosePackage=pack=>{
    form.querySelector('[data-package-guidance]').outerHTML=packageGuidanceHTML(pack);
    // Ausdrückliche Auswahl: Die Paketzeile steht danach auf Katalogpreis, auch statt eines eigenen Betrags oder des Konfigurator-Preises.
    const row=rows.querySelector('[data-kind="package"]'),html=priceLine({id:'package',kind:'package',catalogId:pack.id,title:pack.name,description:'',amountCents:0});
    if(row)row.outerHTML=html;else rows.insertAdjacentHTML('afterbegin',html);
    baseCents=0;known={...known,lines:known.lines.filter(line=>line.kind!=='package')};follow();
  };
  const pickupLine=()=>({id:'pickup',kind:'pickup',title:'Abholung und Rückbringung',description:'',amountCents:0,priceOpen:form.dataset.freePickup!=='true'});
  const newLine=target=>{
    if(target.closest('[data-price-add-extra]')){
      const extra=extras.find(item=>item.id===form.querySelector('[data-price-extra]').value);
      if(!extra)throw Error('Bitte zuerst eine Zusatzleistung auswählen.');
      if([...rows.children].some(row=>row.dataset.kind==='extra'&&(row.dataset.id==='extra-'+extra.id||row.dataset.catalogId===extra.id)))throw Error('Diese Zusatzleistung ist bereits vorhanden.');
      return {id:'extra-'+extra.id,kind:'extra',catalogId:extra.id,title:extra.name,description:extra.hint,amountCents:extra.priceCents};
    }
    if(target.closest('[data-price-add-pickup]')){
      if(rows.querySelector('[data-kind="pickup"]'))throw Error('Abholung ist bereits vorhanden.');
      return pickupLine();
    }
    return target.closest('[data-price-add-custom]')?{id:'custom-'+crypto.randomUUID(),kind:'custom',title:'Eigene Leistung',description:'',amountCents:0}:null;
  };
  form.addEventListener('input',event=>{dirty(event.target.name!=='pricesReviewed');totals();});
  form.addEventListener('change',event=>{
    dirty(event.target.name!=='pricesReviewed');
    if(event.target===packageField&&packageField.value)choosePackage(packages.find(pack=>pack.id===packageField.value));
    else if(event.target===classField||event.target.matches('[data-line-price]'))follow();
  });
  form.addEventListener('click',event=>{
    try{
      const row=event.target.closest('[data-price-line]');
      if(event.target.closest('[data-price-edit]')){row.querySelector('dialog').showModal();return;}
      if(event.target.closest('[data-price-apply]')){euroCents(row.querySelector('[data-line-price]').value);follow();row.querySelector('dialog').close();return;}
      if(event.target.closest('[data-price-remove]')){row.remove();dirty();follow();}
      if(event.target.closest('[data-pickup-free]')){
        if(!rows.querySelector('[data-kind="pickup"]'))rows.insertAdjacentHTML('beforeend',priceLine(pickupLine()));
        rows.querySelector('[data-kind="pickup"]').dataset.priceOpen='false';dirty();totals();
      }
      const line=newLine(event.target);
      if(line){rows.insertAdjacentHTML('beforeend',priceLine(line));dirty();follow();}
      form.querySelector('#form-error').textContent='';
    }catch(error){form.querySelector('#form-error').textContent=error.message;}
  });
  totals();
}
