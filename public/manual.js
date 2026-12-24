import {packages,vehicleClasses,extras,cities,extraIncluded,catalogQuote,packageLineCents,pickupLabel,pickupForPackage,priceInfo,priceNote} from './catalog.mjs';
import {euroCents} from './pricing.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=c=>new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(c/100);
const field=(label,name,type='text',value='',attributes='')=>`<label>${label}<input type="${type}" name="${name}" value="${esc(value)}" ${attributes}></label>`;
// Erst beim Öffnen lesen: Orte und Mindestwert kommen aus der veröffentlichten Fassung (applyPriceState).
const deutsch=new Intl.ListFormat('de-DE');
const pickupHint=()=>`Kostenlos bei ${deutsch.format(packages.filter(pack=>pickupForPackage(pack.id)).map(pack=>pack.name))} in ${deutsch.format(cities.filter(city=>city.freePickup).map(city=>city.name))}. Alle anderen Orte: Preis nach Entfernung, ohne festen Tarif. Andere Pakete bringt der Kunde; holst du doch ab, trag den Preis selbst ein. Bei reinen Innenarbeiten ist die Abholung erst ab ${priceInfo.minInteriorEur} € Auftragswert kostenlos.`;
export function readManualSelection(form){
  const f=form.elements;
  const euro=f.customPickupEuro.value.trim();return {packageId:f.packageId.value,classId:f.classId.value,extraIds:[...form.querySelectorAll('[name=extraIds]:checked:not(:disabled)')].map(e=>e.value),delivery:f.delivery.value,citySlug:f.citySlug.value,pickupKm:f.pickupKm.value,customPickupCents:euro?euroCents(euro):''};
}
export function manualCreateModal({synthetic,modal,customer=null,vehicles=[],quickBooking=false,desiredDate='',onCustomerSearch=null,onCustomerLoad=null}){
  const c=customer??{},v=vehicles[0]??{};
  modal(synthetic?'Synthetischen Testauftrag anlegen':quickBooking?'Sofort buchen':'Neue manuelle Anfrage',`<form id="createform" data-quick-booking="${quickBooking}">
    <div class="sectiontitle">Kunde & Fahrzeug</div>
    ${!customer&&onCustomerSearch?`<details class="sectiongap"><summary>Bestehenden Kunden auswählen</summary><label>Suche nach Name, E-Mail, Telefon oder Kennzeichen<input type="search" data-manual-customer-search></label><div data-manual-customer-results aria-live="polite"></div></details><input type="hidden" name="customerId" value=""><label data-manual-vehicles hidden>Gespeichertes Fahrzeug<select name="vehicleId"></select></label>`:''}
    ${customer?`<input type="hidden" name="customerId" value="${esc(c.id)}"><p class="notice blue">Kunde aus dem Kundenstamm: <strong>${esc(c.name||c.company||'Ohne Namen')}</strong></p>`:''}
    <div class="grid2">${field('Name','name','text',c.name??(synthetic?'Musterkunde':''))}${field('Firma','company','text',c.company??'')}${field('Telefon','phone','tel',c.phone??'')}${field('E-Mail','email','email',c.email??'')}</div>
    ${vehicles.length?`<label>Fahrzeug aus dem Kundenstamm<select name="vehicleId"><option value="">Neues Fahrzeug eingeben</option>${vehicles.map(x=>`<option value="${esc(x.id)}" ${x.id===v.id?'selected':''}>${esc([x.label,x.plate].filter(Boolean).join(' · ')||'Fahrzeug')}</option>`).join('')}</select></label>`:''}
    <div class="grid2">${field('Fahrzeug','vehicle','text',vehicles.length?'':(synthetic?'Testfahrzeug':''))}${field('Kennzeichen','plate','text','','autocapitalize="characters"')}</div>
    <div class="sectiontitle">Paket & Fahrzeugklasse</div>
    <div class="grid2"><label>Paket<select name="packageId">${packages.map(p=>`<option value="${p.id}">${esc(p.name)} · ab ${money(p.priceCents)}</option>`).join('')}</select></label><label>Fahrzeugklasse<select name="classId">${vehicleClasses.map(c=>`<option value="${c.id}" ${c.id===v.classId?'selected':''}>${esc(c.label)}${c.factorPercent===100?'':` · Paketpreis +${c.factorPercent-100} %`}</option>`).join('')}</select></label></div>
    <div id="manual-package" class="catalog-package"></div>
    <fieldset class="catalog-options"><legend>Zubuchbare Optionen</legend>${extras.filter(e=>!e.retired).map(e=>`<label class="catalog-option"><input type="checkbox" name="extraIds" value="${e.id}" ${e.requestable?'':'disabled'}><span><strong>${esc(e.name)}</strong><small>${esc(e.hint)}${e.inspect?' · Begutachtung erforderlich':''}</small></span><span class="catalog-option-price" data-extra-price="${e.id}"></span></label>`).join('')}</fieldset>
    <div class="sectiontitle">Abholung / Kunde bringt</div>
    <label>Übergabeart<select name="delivery"><option>Kunde bringt</option><option>Abholung</option></select></label>
    <div id="manual-pickup" hidden><div class="grid2"><label>Abholort<select name="citySlug">${cities.map(c=>`<option value="${c.slug}">${esc(pickupLabel(c))}</option>`).join('')}<option value="">Anderer Ort · Preis nach Entfernung</option></select></label>${field('Einfache Entfernung ab Horb in km','pickupKm','number',0,'min="0" max="2000" step="0.1"')}</div><p class="hint">${esc(pickupHint())}</p><div id="manual-custom-pickup" hidden>${field('Abholpreis nach Entfernung in € (brutto)','customPickupEuro','text','','inputmode="decimal" placeholder="z. B. 85,00"')}<p class="hint">Ohne Betrag bleibt der Abholpreis als „auf Anfrage“ offen.</p></div></div>
    <div class="grid2">${field('Ort / individueller Abholort','city','text',c.city??'')}${field('Adresse','address','text',c.address??'')}${field('Wunschdatum','desiredDate','date',desiredDate)}${field('Zeitfenster','timeWindow')}</div>
    <div id="manual-quote" class="catalog-total" role="status" aria-live="polite"></div>
    <p class="hint">Bruttopreise inklusive 19 % MwSt. Die Berechnung ist der Anfragebetrag. Deinen Fixpreis legst du nach der Begutachtung fest. ${esc(priceNote)}</p>
    <label>Hinweis / zusätzliche Wünsche<textarea name="note"></textarea></label><label class="check"><input type="checkbox" name="reviewConsent" ${c.reviewConsent?'checked':''}>Kundeneinwilligung zur Bewertungsmail liegt vor.</label>
    ${synthetic?'<p class="hint">Testauftrag mit eigener TEST-Nummer. Kein Versand und keine Rechnungen.</p>':''}
    <div class="error" id="modal-error"></div><button class="primary" type="submit">${synthetic?'Testauftrag':quickBooking?'Auftrag':'Anfrage'} speichern${quickBooking?' und mit Preis & Termin fortfahren':''}</button></form>`);
  const form=document.getElementById('createform');
  let availableVehicles=vehicles;
  const search=form.querySelector('[data-manual-customer-search]'),results=form.querySelector('[data-manual-customer-results]');
  let searchVersion=0,searchTimer;
  search?.addEventListener('input',()=>{
    clearTimeout(searchTimer);const term=search.value.trim(),version=++searchVersion;
    if(term.length<2){results.textContent='Mindestens zwei Zeichen eingeben.';return;}
    searchTimer=setTimeout(async()=>{
      try{
        const matches=await onCustomerSearch(term);
        if(!form.isConnected||version!==searchVersion)return;
        results.replaceChildren();
        const pick=(label,id)=>{
          const button=document.createElement('button');button.type='button';button.className='smallbtn';button.textContent=label;
          button.addEventListener('click',async()=>{
            const selection=++searchVersion;button.disabled=true;const submit=form.querySelector('button[type=submit]');submit.disabled=true;
            try{
              const entry=id?await onCustomerLoad(id):{customer:{},vehicles:[]};
              if(!form.isConnected||selection!==searchVersion)return;
              const f=form.elements;f.customerId.value=entry.customer.id??'';
              for(const key of ['name','company','phone','email','address','city']){f[key].value=entry.customer[key]??'';if(!['address','city'].includes(key))f[key].readOnly=Boolean(id);}
              f.reviewConsent.checked=entry.customer.reviewConsent===true;
              availableVehicles=entry.vehicles??[];
              const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Neues Fahrzeug';
              f.vehicleId.replaceChildren(placeholder);
              for(const vehicle of availableVehicles){const opt=document.createElement('option');opt.value=vehicle.id;opt.textContent=[vehicle.label,vehicle.plate].filter(Boolean).join(' · ');f.vehicleId.append(opt);}
              f.vehicleId.closest('label').hidden=!availableVehicles.length;
              f.vehicleId.value=availableVehicles.length===1?availableVehicles[0].id:'';
              f.vehicleId.dispatchEvent(new window.Event('change'));
              search.value='';
              results.textContent=id?'Kundendaten übernommen. Leistungen und Termin bleiben unverändert.':'Neuer Kunde. Bitte Daten einmal eingeben.';
              if(id)pick('Auswahl aufheben',null);
            }catch(error){results.textContent=error.message;}finally{button.disabled=false;if(selection===searchVersion||form.isConnected)submit.disabled=false;}
          });
          results.append(button);
        };
        for(const entry of matches.slice(0,8))pick([entry.name||entry.company,entry.email||entry.phone].filter(Boolean).join(' · ')||'Kunde',entry.id);
        if(!matches.length)results.textContent='Kein passender Kunde gefunden.';
      }catch(error){if(form.isConnected&&version===searchVersion)results.textContent=error.message;}
    },220);
  });
  // The class follows the chosen vehicle from the customer master so its quote uses the right price.
  form.elements.vehicleId?.addEventListener('change',event=>{const chosen=availableVehicles.find(x=>x.id===event.target.value);if(chosen){form.elements.vehicle.value=chosen.label??'';form.elements.plate.value=chosen.plate??'';}else{form.elements.vehicle.value='';form.elements.plate.value='';}if(chosen?.classId)form.elements.classId.value=chosen.classId;updateManualQuote(form);});
  form.addEventListener('change',()=>updateManualQuote(form));
  form.addEventListener('input',event=>{if(['pickupKm','customPickupEuro'].includes(event.target.name))updateManualQuote(form);});
  updateManualQuote(form);
}
function updateManualQuote(form){
  const f=form.elements,pack=packages.find(p=>p.id===f.packageId.value),klass=vehicleClasses.find(c=>c.id===f.classId.value);
  const bringing=f.delivery.value==='Kunde bringt',city=cities.find(c=>c.slug===f.citySlug.value);
  form.querySelector('#manual-pickup').hidden=bringing;
  f.citySlug.disabled=bringing;f.pickupKm.disabled=bringing||!!city;
  if(city)f.pickupKm.value=city.km===null?'':String(city.km);
  f.city.readOnly=!bringing&&!!city;
  if(!bringing&&city)f.city.value=city.name;
  else if(f.city.dataset.knownCity===f.city.value)f.city.value='';
  f.city.dataset.knownCity=!bringing&&city?city.name:'';
    for(const e of extras.filter(e=>!e.retired)){
    const checkbox=form.querySelector(`[name=extraIds][value="${e.id}"]`),included=extraIncluded(pack.id,e.id);
    if(included)checkbox.checked=true;
    else if(checkbox.dataset.included==='true')checkbox.checked=false;
    checkbox.dataset.included=String(included);
    checkbox.disabled=!e.requestable||included;
    form.querySelector(`[data-extra-price="${e.id}"]`).textContent=!e.requestable?'Derzeit nicht buchbar':included?'Im Paket enthalten':'ab '+money(e.priceCents);
  }
  form.querySelector('#manual-package').innerHTML=`<strong>${esc(pack.name)} · ab ${money(packageLineCents(pack,klass))}</strong><small>${esc(klass.hint)}</small><ul>${pack.items.map(i=>`<li>${esc(i)}</li>`).join('')}</ul>`;
  const onRequest=!bringing&&!city?.freePickup;
  form.querySelector('#manual-custom-pickup').hidden=!onRequest;
  f.customPickupEuro.disabled=!onRequest;
  const output=form.querySelector('#manual-quote');
  try{
    const quote=catalogQuote(readManualSelection(form));
    output.innerHTML=`<div><span>Paket</span><strong>ab ${money(quote.packageCents)}</strong></div><div><span>Zusatzoptionen</span><strong>${quote.extrasCents>0?'ab ':''}${money(quote.extrasCents)}</strong></div><div><span>${bringing?'Kunde bringt':quote.pickupIncluded?'Abholung kostenlos':'Abholung nach Entfernung'}</span><strong>${quote.pickupCents===null?'Preis auf Anfrage':money(quote.pickupCents)}</strong></div><div class="catalog-grand-total"><span>Anfragebetrag</span><strong>${quote.totalCents===null?'Abholpreis noch offen':'ab '+money(quote.totalCents)}</strong></div>`;
  }catch(error){output.textContent=error.message;}
}
