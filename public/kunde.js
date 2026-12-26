import {orderGalleryHTML,mountOrderGallery} from './order-gallery.js';
let disposeGallery=()=>{};
let disposeNavigation=()=>{};
let disposeChatSummary=()=>{},refreshChatSummary=()=>{};
// Kundenportal „Mein White Gloss“ unter /kunde. Der Kunde ist über sein persönliches Kundenkonto angemeldet
// und sieht nur Aufträge mit seiner E-Mail-Adresse. Der Betreiber öffnet mit ?vorschau=<Auftrag>
// eine schreibgeschützte Vorschau.
import {mountConversation,esc} from './chat-ui.js';
import {signatureBox,mountSignatures} from './signature.js';
import {giroCodePayload} from './girocode-data.js';
import {openReceiptPreview} from './receipt-preview.js';
import {mountKundenpass} from './kundenpass.js';
import {extrasEstimate,sameAreaNote,vehiclePanels,damageKinds} from './catalog.mjs';
const app=document.querySelector('#app');
const params=new URLSearchParams(location.search),previewId=params.get('vorschau');
let installation=null,ratingQueue=Promise.resolve();
function installButton(){const button=app.querySelector('[data-install-portal]');if(button)button.hidden=!installation;}
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installation=event;installButton();});
window.addEventListener('appinstalled',()=>{installation=null;app.querySelector('[data-portal-install]')?.remove();});
if(!previewId&&navigator.serviceWorker)navigator.serviceWorker.register('/sw.js',{scope:'/kunde',updateViaCache:'none'}).catch(()=>{});
function portalInstall(){
 if(data.preview||window.matchMedia?.('(display-mode: standalone)').matches||navigator.standalone)return '';
 return `<section class="portal-card" data-portal-install>
  <h2>Kundenportal als App auf dem Handy speichern</h2>
  <button type="button" class="primary" data-install-portal${installation?'':' hidden'}>App installieren</button>
  <div class="portal-install-steps"><div><strong>iPhone</strong><ol><li>In Safari „Teilen“ wählen.</li><li>„Zum Home-Bildschirm“ antippen.</li></ol></div>
  <div><strong>Android</strong><ol><li>In Chrome das Menü ⋮ öffnen.</li><li>„App installieren“ antippen.</li></ol></div></div></section>`;
}
app.addEventListener('click',async event=>{
 if(!event.target.closest('[data-install-portal]')||!installation)return;
 const prompt=installation;installation=null;installButton();
 try{await prompt.prompt();await prompt.userChoice;}catch{toast('Bitte die Anleitung für dein Handy verwenden.');}
});
function passwordCard(){
 if(!data.initialPassword||data.preview)return '';
 return `<section class="portal-card"><h2>Eigenes Passwort festlegen</h2><p>Wähle 15 bis 128 Zeichen, zum Beispiel einen langen Satz.</p>
 <form data-form="initial-password"><label>Neues Passwort<input name="password" type="password" autocomplete="new-password" minlength="15" maxlength="128" required></label>
 <label>Passwort wiederholen<input name="confirmation" type="password" autocomplete="new-password" minlength="15" maxlength="128" required></label>
 <button type="submit" class="primary">Passwort speichern</button><p class="error" role="alert"></p></form></section>`;
}
const loginUrl='/auth/customer';
const moneyFormat=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'});
const money=cents=>cents===null||cents===undefined?'—':moneyFormat.format(cents/100);
// Preise zum Aussuchen in ganzen Euro ohne „,00“ (Lars, 24.12.2026). Angebote und Rechnungen bleiben mit Cent.
const preisFormat=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR',trailingZeroDisplay:'stripIfInteger'}),preis=cents=>preisFormat.format(cents/100);
const dateTime=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
const dateShort=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric'});
const when=iso=>iso?dateTime.format(new Date(iso))+' Uhr':'';
// Freitext (z. B. „KW 42“) bleibt unverändert stehen statt die Seite abstürzen zu lassen.
const day=value=>{if(!value)return '';if(/^\d{4}-\d{2}-\d{2}$/.test(value))return value.slice(8,10)+'.'+value.slice(5,7)+'.'+value.slice(0,4);const d=new Date(value);return Number.isFinite(+d)?dateShort.format(d):String(value);};
const INVOICE_STATUS={open:'Offen',overdue:'Überfällig',paid:'Bezahlt',canceled:'Storniert'};
const REQUEST_STATUS={offen:'Angefragt – wir prüfen',übernommen:'Übernommen – ergänztes Angebot folgt',erledigt:'Erledigt',abgelehnt:'Leider nicht möglich'};
const icon=path=>`<svg class="portal-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
const ICONS={doc:'M6 3h8l4 4v14H6zM14 3v5h4M9 13h6M9 17h6',down:'M12 4v11M7 10l5 5 5-5M5 20h14',sign:'M4 18c3-6 5-9 7-9s-1 9 2 9 3-4 4-4 1 2 3 2M4 21h16',star:'M12 3l2.6 5.5 6 .7-4.5 4.1 1.2 5.9L12 16.3 6.7 19.2l1.2-5.9L3.4 9.2l6-.7z',phone:'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',mail:'M3 6h18v12H3zM3 7l9 6 9-6',cal:'M4 5h16v16H4zM8 3v4M16 3v4M4 10h16',camera:'M4 8h4l2-3h4l2 3h4v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8',plus:'M12 5v14M5 12h14'};
let data=null,businessData={accounts:[]},portalSection='orders',portalTab='termin',selectedId=null,chat=null,pads={},chatOpening=null,chatGeneration=0;

async function api(path,body){
  const r=await fetch('/api/portal/'+path,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),credentials:'same-origin'});
  const d=await r.json().catch(()=>({error:'Antwort nicht lesbar. Bitte Seite neu laden.'}));
  if(!r.ok)throw Object.assign(Error(d.error??'Verbindung fehlgeschlagen.'),{status:r.status});return d;
}
function toast(message){const t=document.querySelector('#toast');t.textContent=message;t.classList.add('visible');setTimeout(()=>t.classList.remove('visible'),6000);}
function gate(message,login=false){
  disposeNavigation();
  disposeChatSummary();chat?.destroy();chat=null;
  app.innerHTML=`<main class="appoff card portal-gate"><h1>Mein Kundenportal</h1><p>${esc(message)}</p>${login?`<p><a class="button primary" href="${esc(loginUrl)}">Mit E-Mail-Adresse anmelden</a></p><p class="hint">Melde dich mit E-Mail-Adresse und Passwort an. Beim ersten Zugang legst du über den Link in deiner E-Mail dein Passwort fest.</p>`:''}</main>`;
}
async function load(preserveChat=false){
  const previousId=selectedId;
  try{data=await api('me'+(previewId?'?vorschau='+encodeURIComponent(previewId):''));}
  catch(error){if(error.status===401){const target=!previewId&&/^#[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(location.hash)?'?returnTo='+encodeURIComponent('/kunde'+location.hash):'';location.replace(loginUrl+target);return;}gate(error.message,error.status===403);return;}
  try{businessData=await api('business/me'+(previewId?'?vorschau='+encodeURIComponent(previewId):''));}
  catch(error){businessData={accounts:[]};toast('Der Firmenbereich konnte nicht geladen werden: '+error.message);}
  const wanted=preserveChat?selectedId:location.hash.slice(1);
  selectedId=data.orders.find(o=>o.id===wanted)?.id??data.orders.find(o=>o.id===previewId)?.id??data.orders.find(o=>o.todo?.some(t=>!t.optional))?.id??data.orders.find(o=>!o.closed&&o.step!==null&&o.step<5)?.id??data.orders.find(o=>!o.closed)?.id??data.orders[0]?.id??null;
  if(!data.orders.length&&businessData.accounts.length)portalSection='business';
  render(preserveChat&&selectedId===previousId);
}

function render(preserveChat=false){
  const preservedBox=preserveChat&&chat?app.querySelector('#portal-chat'):null;
  disposeGallery();
  disposeNavigation();
  disposeChatSummary();
  if(!preservedBox){chatGeneration++;chatOpening=null;chat?.destroy();chat=null;}
  const o=data.orders.find(x=>x.id===selectedId);
  document.title=data.company.name+' · Kundenportal';
  if(/^#[a-f0-9]{6}$/i.test(data.company.color??''))document.documentElement.style.setProperty('--gold',data.company.color);
  const first=(data.customer.name||businessData.accounts[0]?.name||'').split(/\s+/)[0];
  app.innerHTML=`<div class="portal">
  <header class="portal-top"><a class="portal-brand" href="/kunde">${data.company.logo?`<img class="portal-brand-logo" src="${esc(data.company.logo)}" alt="">`:'<img class="portal-brand-logo portal-brand-wg" src="/wg-logo-auto.webp" width="520" height="248" alt="">'}<span><strong>${esc(data.company.name)}</strong><small>Mein Kundenportal</small></span></a><button class="portal-logout" data-act="logout"${data.preview?' disabled':''}>Abmelden</button></header>
  ${data.preview?'<p class="portal-preview" role="status">Betreibervorschau: So sieht der Kunde sein Portal. Aktionen sind hier gesperrt.</p>':''}
  <main class="portal-main">
    <div class="portal-heading"><h1 class="portal-hello">${first?'Hallo '+esc(first):'Willkommen'}</h1></div>
    ${passwordCard()}
    ${data.orders.length||businessData.accounts.length?`<nav class="portal-sections" aria-label="Kundenbereiche"><button type="button" data-portal-section="orders" aria-current="${portalSection==='orders'?'page':'false'}">Meine Aufträge</button>${data.orders.length?`<button type="button" data-portal-section="pass" aria-current="${portalSection==='pass'?'page':'false'}">Fahrzeugpass</button>`:''}${businessData.accounts.length?`<button type="button" data-portal-section="business" aria-current="${portalSection==='business'?'page':'false'}">Firmenbereich</button>`:''}</nav>`:''}
    ${portalSection==='pass'?'<div class="portal-section" id="kundenpass"></div>':portalSection==='business'&&businessData.accounts.length?businessView():`${data.orders.length>1?`<nav class="portal-orders" aria-label="Deine Aufträge">${data.orders.map(x=>`<button data-order="${x.id}" aria-current="${x.id===selectedId?'true':'false'}"><strong>${esc(x.vehicle||x.wg)}</strong><span>${esc(x.wg)}, ${esc(x.status)}</span></button>`).join('')}</nav>`:''}${o?orderView(o):'<section class="portal-card"><h2>Noch kein Auftrag</h2><p>Unter dieser E-Mail-Adresse gibt es keinen aktiven Auftrag. Neue Anfragen stellst du im <a href="https://white-gloss.de/konfigurator">Konfigurator</a>.</p></section>'}`}
    ${portalInstall()}
  </main>
  <footer class="portal-foot"><strong>${esc(data.company.name)}</strong><span>${esc(data.company.owner)}, ${esc(data.company.street)}, ${esc(data.company.city)}</span><span><a href="tel:${esc(tel(data.company.phone))}">${esc(data.company.phone)}</a> · <a href="mailto:${esc(data.company.email)}">${esc(data.company.email)}</a></span>${[['Datenschutz',data.company.privacy],['Impressum',data.company.imprint]].filter(([,url])=>url).map(([label,url])=>`<a href="${esc(url)}" rel="noopener" target="_blank">${label}</a>`).join('')}</footer></div>`;
  if(data.company.color)app.style.setProperty('--portal-brand-color',data.company.color);
  if(preservedBox){const replacement=app.querySelector('#portal-chat');if(replacement){replacement.replaceWith(preservedBox);const button=app.querySelector('[data-act="chat"]');button.textContent='Chat ist geöffnet';button.setAttribute('aria-expanded','true');}else{chatGeneration++;chat?.destroy();chat=null;}}
  // Alle sichtbaren Unterschriftsfelder werden nach jedem Neuzeichnen sauber neu aufgebaut.
  if(o)disposeGallery=mountOrderGallery(app.querySelector('[data-order-gallery]'),{id:o.id,preview:data.preview});
  pads=mountSignatures(app);
  for(const form of app.querySelectorAll('[data-form="handover"]'))form.querySelector('[data-contactless]').hidden=form.elements.mode.value!=='contactless';
  disposeNavigation=mountPortalNavigation(app);
  markPendingTabs(app);
  if(portalSection==='pass')mountKundenpass(app.querySelector('#kundenpass'),{api,previewId,toast});
  if(o&&!o.restricted&&portalSection==='orders'&&!data.preview)disposeChatSummary=mountChatSummary(o);
}

// Die Sprungziele berücksichtigen die echte Höhe von Kopf und mehrzeiliger Navigation, auch nach Font-/Breitenwechsel.
function mountPortalNavigation(root){
  const portal=root.querySelector('.portal'),top=root.querySelector('.portal-top'),progress=root.querySelector('.portal-progress');
  // Vorhandene Same-Origin-CSS-Regel verwenden: kein Inline-Style und keine Lockerung der CSP.
  const rule=[...(root.ownerDocument.querySelector('link[href="/kunde.css"]')?.sheet?.cssRules??[])].find(rule=>rule.selectorText==='.portal');
  if(!portal||!rule)return ()=>{};
  const measure=()=>{if(!portal.isConnected)return;const header=top?.getBoundingClientRect().height??0,rail=progress?.getBoundingClientRect().height??0;rule.style.setProperty('--portal-top-height',header+'px');rule.style.setProperty('--portal-scroll-offset',Math.ceil(header+rail+16)+'px');};
  const observer=typeof window.ResizeObserver==='function'?new window.ResizeObserver(measure):null;
  if(top)observer?.observe(top);
  if(progress)observer?.observe(progress);
  window.addEventListener('resize',measure);document.fonts?.ready.then(measure);measure();
  return ()=>{observer?.disconnect();window.removeEventListener('resize',measure);rule.style.removeProperty('--portal-top-height');rule.style.removeProperty('--portal-scroll-offset');};
}
const tel=phone=>String(phone??'').replace(/[^\d+]/g,'').replace(/^0/,'+49');

// Auftrag wie im Admin-Panel: Status und Kontakt oben, darunter vier klar getrennte Bereiche als Tabs.
// Alle Bereiche bleiben im DOM (nur ausgeblendet), damit Chat, Unterschriften und Formulare beim Wechsel erhalten bleiben.
const PORTAL_TABS=[{id:'termin',label:'Übersicht'},{id:'dokumente',label:'Dokumente & Fotos'},{id:'profil',label:'Nachrichten'}];
function tabHint(o,id){
  const a=o.appointment,inv=o.invoice;
  if(id==='termin')return a?(a.confirmed?'Bestätigt · '+day(a.start):a.canConfirm?'Bitte bestätigen':'Vorgeschlagen'):o.closed?'Abgeschlossen':'Wird abgestimmt';
  if(id==='dokumente'){if(inv)return 'Rechnung '+(INVOICE_STATUS[inv.status]??inv.status).toLowerCase();if(o.documents.length)return o.documents.length+(o.documents.length===1?' PDF':' PDFs');if(o.offer)return o.offer.signed?'Leistungen gebucht':'Angebot liegt vor';return 'Noch keine Dokumente';}
  if(id==='fahrzeug'){const h=o.handover??{},signed=['intake','return'].filter(kind=>h[kind]?.signed||h[kind]?.locked).length;return signed?signed+' von 2 Übergaben geregelt':'Schlüssel, Protokoll, Fotos';}
  return o.requests.some(r=>r.kind==='details'&&r.status==='offen')?'Änderung angefragt':'Deine Daten · Kontakt';
}
function emptyPanel(title,text){return `<section class="portal-card portal-empty"><h2>${title}</h2><p>${text}</p></section>`;}
function locationCard(o){
  // Bewusst nur der Ort, keine Straße (Betreiberwunsch vom 28.11.2026). Impressum und Rechnungen bleiben unverändert.
  const c=data.company,area=c.serviceLocation||c.city,place=o.appointment?.location;
  const maps=value=>'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(value);
  return `<section class="portal-card portal-location" id="standort-${esc(o.id)}"><h2>Standort & Kontakt</h2><dl class="portal-facts"><div><dt>Betrieb</dt><dd>${esc(c.name)}${c.owner?`<small>${esc(c.owner)}</small>`:''}</dd></div><div><dt>Standort</dt><dd><a href="${esc(maps(area))}" target="_blank" rel="noopener noreferrer">${esc(area)} <span aria-hidden="true">↗</span></a></dd></div>${place?`<div><dt>Ort deines Termins</dt><dd><a href="${esc(maps(place))}" target="_blank" rel="noopener noreferrer">${esc(place)} <span aria-hidden="true">↗</span></a></dd></div>`:''}${c.phone?`<div><dt>Telefon</dt><dd><a href="tel:${esc(tel(c.phone))}">${esc(c.phone)}</a></dd></div>`:''}${c.email?`<div><dt>E-Mail</dt><dd><a href="mailto:${esc(c.email)}">${esc(c.email)}</a></dd></div>`:''}</dl></section>`;
}
function amendmentCard(o){
  if(!o.amendment)return '';
  const canSign=o.amendmentPending&&o.todo.some(t=>t.document==='offer'&&t.action);
  return `<section class="portal-card"><h2>${o.amendmentPending?'Nachtrag zur Freigabe':'Bestätigter Nachtrag'}</h2>${o.amendment.reason?`<p class="hint">${esc(o.amendment.reason)}</p>`:''}<p>${esc(o.amendment.description)}</p><p>${money(o.amendment.previousTotal)} → ${money(o.amendment.previousTotal+o.amendment.deltaCents)} · Differenz ${money(o.amendment.deltaCents)}</p><div class="portal-photo-strip" data-portal-lightbox-group>${o.amendment.photos.map((id,i)=>`<button type="button" class="portal-photo-btn" data-portal-photo="/api/portal/o/${esc(o.id)}/befundfoto/${esc(id)}" data-portal-photo-name="Befundfoto ${i+1}.jpg"><img width="80" alt="Befundfoto ${i+1}" src="/api/portal/o/${esc(o.id)}/befundfoto/${esc(id)}"></button>`).join('')}</div>${canSign?`<button class="portal-action" type="button" data-act="sign" data-kind="offer"${data.preview?' disabled':''}>Nachtrag freigeben</button>`:''}</section>`;
}
function orderView(o){
  if(o.restricted)return `${hero(o)}<div class="portal-grid"><div class="portal-col">${todo(o)}<div class="portal-section">${appointment(o)}${handover(o)}${services(o)}${extrasView(o)}</div></div><div class="portal-col">${orderGalleryHTML()}${invoice(o)}${review(o)}</div></div>`;
  const panels={
    termin:`${appointment(o)}${extrasView(o)}${review(o)}`||emptyPanel('Termin',o.closed?'Für diesen Auftrag ist kein Termin mehr offen.':'Den genauen Termin stimmen wir mit dir ab und tragen ihn hier ein.'),
    dokumente:`${services(o)}${invoice(o)}${documents(o)}${vehicleData(o)}${handover(o)}${orderGalleryHTML()}`,
    profil:`${messages(o)}${inquiry(o)}${locationCard(o)}`
  };
  if(!PORTAL_TABS.some(t=>t.id===portalTab))portalTab='termin';
  return `${progressStepper(o)}${amendmentCard(o)}${hero(o)}${todo(o)}
  <div class="portal-tabs" role="tablist" aria-label="Bereiche deines Auftrags">${PORTAL_TABS.map(t=>`<button type="button" role="tab" id="portal-tab-${t.id}" aria-controls="portal-panel-${t.id}" aria-selected="${portalTab===t.id}" tabindex="${portalTab===t.id?'0':'-1'}" data-portal-tab="${t.id}"><strong>${t.label}</strong><small${t.id==='profil'?' data-portal-message-hint':''}>${esc(tabHint(o,t.id))}</small></button>`).join('')}</div>
  ${PORTAL_TABS.map(t=>`<div class="portal-panel" role="tabpanel" id="portal-panel-${t.id}" aria-labelledby="portal-tab-${t.id}" data-portal-panel="${t.id}" tabindex="0"${portalTab===t.id?'':' hidden'}>${panels[t.id]}</div>`).join('')}`;
}
// Wechselt den Tab ohne Neuzeichnen: Chat, Unterschriftsfelder und angefangene Eingaben bleiben erhalten.
function selectPortalTab(id,{focus=false,scroll=false}={}){
  const tabs=[...app.querySelectorAll('[data-portal-tab]')];if(!tabs.some(tab=>tab.dataset.portalTab===id))return false;
  portalTab=id;
  for(const tab of tabs){const active=tab.dataset.portalTab===id;tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;}
  for(const panel of app.querySelectorAll('[data-portal-panel]'))panel.hidden=panel.dataset.portalPanel!==id;
  const current=app.querySelector('#portal-tab-'+id);if(focus)current?.focus({preventScroll:true});
  if(scroll){const bar=app.querySelector('.portal-tabs'),header=app.querySelector('.portal-top')?.getBoundingClientRect().bottom??0,rail=app.querySelector('.portal-progress')?.getBoundingClientRect().height??0;if(bar&&bar.getBoundingClientRect().top<header+rail)bar.scrollIntoView({behavior:motion(),block:'start'});}
  return true;
}
// Ein Sprungziel in einem ausgeblendeten Bereich öffnet zuerst dessen Tab.
function revealPortalTarget(element){const panel=element?.closest('[data-portal-panel]');if(panel&&panel.hidden)selectPortalTab(panel.dataset.portalPanel);return Boolean(element);}
const motion=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
function markPendingTabs(root){
  for(const link of root.querySelectorAll('.portal-todo a[href^="#"]:not([data-optional])')){const id=link.getAttribute('href').slice(1),panel=id&&root.ownerDocument.getElementById(id)?.closest('[data-portal-panel]');if(panel)root.querySelector('[data-portal-tab="'+panel.dataset.portalPanel+'"]')?.setAttribute('data-pending','true');}
}
// Fahrzeugdaten und bekannte Schäden vorab: freiwillig, änderbar, bis das Annahmeprotokoll unterschrieben ist.
const FUEL_STEPS=[[10,'Fast leer'],[25,'Viertel voll'],[50,'Halb voll'],[75,'Drei Viertel voll'],[100,'Voll']];
const choiceList=(list,value,empty)=>`<option value="">${empty}</option>`+[...new Set([...(value?[value]:[]),...list])].map(item=>`<option${item===value?' selected':''}>${esc(item)}</option>`).join('');
const knownDamage=(damage={})=>`<div class="portal-damage" data-known-damage><label>Stelle<select data-damage="area">${choiceList(vehiclePanels,damage.area,'Bitte wählen')}</select></label><label>Art<select data-damage="kind">${choiceList(damageKinds,damage.kind,'Bitte wählen')}</select></label><label>Beschreibung (optional)<input data-damage="note" maxlength="1000" value="${esc(damage.note)}" placeholder="z. B. etwa 3 cm lang"></label><button type="button" data-damage-drop>Entfernen</button></div>`;
function vehicleData(o){
  const v=o.vorab;if(!v||data.company.terms.object!=='Fahrzeug')return '';
  const fuel=v.fuel===null||v.fuel===''?'':(FUEL_STEPS.find(([value])=>value===v.fuel)?.[1]??v.fuel+' %'),damages=v.damages??[],off=data.preview?' disabled':'';
  const facts=[['Kennzeichen',v.plate],['Kilometerstand',v.mileage===null?'':Number(v.mileage).toLocaleString('de-DE')+' km'],['Schlüssel',v.keys],['Tank oder Ladung',fuel],['Bekannte Schäden',damages.length?damages.map(d=>[d.area,d.kind,d.note].filter(Boolean).join(', ')).join(' · '):v.at?'Keine angegeben':''],['Hinweis',v.note]].filter(([,value])=>value!==null&&value!=='');
  return `<section class="portal-card portal-vehicle" id="fahrzeugdaten-${esc(o.id)}"><div class="portal-card-heading"><h2>Fahrzeugdaten & bekannte Schäden</h2><span>${v.at?'ausgefüllt am '+esc(day(v.at)):'vorab ausfüllen'}</span></div>
    ${v.offen&&v.tank?`<p class="portal-note">${esc(v.tank)}</p>`:''}${v.at?`<dl class="portal-facts">${facts.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`:''}
    ${v.offen?`<details class="portal-more"${v.at?'':' open'}><summary>${v.at?'Angaben ändern':'Jetzt ausfüllen'}</summary><p class="hint">Alle Angaben sind freiwillig. Deine Angaben stehen dann im Übergabeprotokoll bereit, das spart dir Zeit vor Ort.</p><form data-form="fahrzeugangaben"><div class="portal-form-grid"><label>Kennzeichen<input name="plate" maxlength="24" autocapitalize="characters" value="${esc(v.plate)}"></label><label>Kilometerstand<input name="mileage" type="number" min="0" max="9999999" step="1" inputmode="numeric" value="${esc(v.mileage??'')}"></label><label>Anzahl Schlüssel<input name="keys" type="number" min="0" max="20" step="1" inputmode="numeric" value="${esc(v.keys??'')}"></label><label>Tank oder Ladung<select name="fuel"><option value="">Bitte wählen</option>${[...(v.fuel!==null&&v.fuel!==''&&!FUEL_STEPS.some(([value])=>value===v.fuel)?[[v.fuel,v.fuel+' %']]:[]),...FUEL_STEPS].map(([value,label])=>`<option value="${value}"${value===v.fuel?' selected':''}>${label}</option>`).join('')}</select></label></div>
      <fieldset class="portal-damages"><legend>Bekannte Schäden</legend><div data-known-damages>${damages.map(knownDamage).join('')}</div><button type="button" data-damage-new${off}>Schaden hinzufügen</button><p class="hint">Fotos dazu kannst du unten bei „Fotos, Videos und Dateien“ hochladen.</p></fieldset>
      <label>Hinweis (optional)<textarea name="note" rows="2" maxlength="2000">${esc(v.note)}</textarea></label><button class="primary" type="submit"${off}>Angaben speichern</button><p class="error" role="alert"></p></form></details>`:'<p class="portal-confirmed">Das Annahmeprotokoll ist ausgefüllt. Wenn etwas fehlt, schreib uns bitte eine Nachricht.</p>'}</section>`;
}
const HANDOVER_METHODS={person:'Übergabe an eine benannte Person',deposit:'Schlüssel an einem vereinbarten Ort hinterlegen',vehicle:'Schlüssel im verschlossenen Fahrzeug belassen'};
function handoverCard(o,kind){
  const h=o.handover?.[kind];if(!h)return '';
  const title=kind==='intake'?'Abholung und Fahrzeugannahme':'Rückgabe des fertigen Fahrzeugs',name=kind==='intake'?'Abholung':'Rückgabe';
  const summary=`<dl class="portal-facts"><div><dt>Übergabe</dt><dd>${h.mode==='contactless'?'Ohne persönlichen Kontakt':'Persönlich mit '+esc(data.company.name)}</dd></div>${h.mode==='contactless'?`<div><dt>Schlüssel</dt><dd>${esc(HANDOVER_METHODS[h.keyMethod])}</dd></div><div><dt>Übergabe- / Ablageort</dt><dd>${esc(h.keyLocation)}</dd></div>${h.recipientName?`<div><dt>Person</dt><dd>${esc(h.recipientName)}</dd></div>`:''}${h.recipientContact?`<div><dt>Kontakt</dt><dd>${esc(h.recipientContact)}</dd></div>`:''}${h.operatorOnlyProtocol?'<div><dt>Protokoll</dt><dd>Nur '+esc(data.company.name)+' füllt es aus (von dir bestätigt)</dd></div>':''}${h.handoverNote?`<div><dt>Hinweis</dt><dd>${esc(h.handoverNote)}</dd></div>`:''}`:''}</dl>`;
  if(h.locked)return `<section class="portal-handover"><h3>${title}</h3>${summary}<p class="portal-confirmed">Übergabeprotokoll vorhanden – Angaben sind abgeschlossen.</p></section>`;
  return `<section class="portal-handover"><h3>${title}</h3>${h.signed?`<p class="portal-confirmed">Von dir unterschrieben am ${esc(day(h.signedAt))}</p>`:''}${summary}${h.signed?`<form data-form="handover-revoke" data-kind="${kind}" data-signed-at="${esc(h.signedAt)}"><p class="hint">Vorab-Erlaubnis zurücknehmen: Anschließend muss die Übergabe neu abgestimmt werden. Vorhandene Protokolle bleiben erhalten.</p><button type="submit"${data.preview?' disabled':''}>Vorab-Erlaubnis widerrufen</button><p class="error" role="alert"></p></form>`:''}<details class="portal-more"${!h.signed&&h.mode==='contactless'?' open':''}><summary>${h.signed?'Angaben prüfen oder neu unterschreiben':name+' festlegen und unterschreiben'}</summary><form data-form="handover" data-kind="${kind}" data-hash="${esc(h.snapshotHash)}"><label>Wie erfolgt die Übergabe?<select name="mode" data-handover-mode><option value="present"${h.mode==='present'?' selected':''}>Persönlich mit ${esc(data.company.name)}</option><option value="contactless"${h.mode==='contactless'?' selected':''}>Ohne persönlichen Kontakt</option></select></label><div data-contactless><label>Schlüsselübergabe<select name="keyMethod">${Object.entries(HANDOVER_METHODS).map(([value,label])=>`<option value="${value}"${h.keyMethod===value?' selected':''}>${label}</option>`).join('')}</select></label><label>Übergabe- oder Ablageort<textarea name="keyLocation" rows="2" maxlength="600" placeholder="z. B. Schlüssel bei Frau Müller im Erdgeschoss oder im Briefkasten neben der Garage">${esc(h.keyLocation)}</textarea></label><div class="portal-form-grid"><label>Name der Person (bei Übergabe)<input name="recipientName" maxlength="180" value="${esc(h.recipientName)}"></label><label>Telefon / Kontakt (optional)<input name="recipientContact" maxlength="180" value="${esc(h.recipientContact)}"></label></div><label>Hinweis zur Übergabe (optional)<textarea name="handoverNote" rows="2" maxlength="1000" placeholder="z. B. Fahrzeug steht in der Einfahrt, bitte vorher kurz klingeln">${esc(h.handoverNote)}</textarea><label class="check portal-check"><input type="checkbox" name="operatorOnlyProtocol"${h.operatorOnlyProtocol?' checked':''}> Ich bestätige: Der Schlüssel liegt wie oben angegeben bereit. Das Übergabeprotokoll füllt allein ${esc(data.company.name)} aus; ich bin damit einverstanden, dass das ohne mich geschieht.</label>${h.punkte?.punkte?.length?`<div class="portal-points" data-points="${esc(h.punkte.version)}"><p><strong>Mit deiner Unterschrift bestätigst du außerdem:</strong></p><ul>${h.punkte.punkte.map(punkt=>`<li>${esc(punkt)}</li>`).join('')}</ul></div>`:''}</div><p class="hint">Mit deiner Unterschrift bestätigst du genau die oben gewählte Übergabe- und Schlüsselregelung. Bei einer Änderung ist eine neue Unterschrift erforderlich.</p><label>Dein Name<input name="customerName" maxlength="180" autocomplete="name" value="${esc(data.customer.name)}"></label>${signatureBox('handover-'+kind,'Deine Unterschrift')}<label class="check portal-check"><input type="checkbox" name="confirmed"> Ich bestätige diese Übergabe- und Schlüsselregelung verbindlich.</label><button class="primary" type="submit"${data.preview?' disabled':''}>${name+' unterschreiben'}</button><p class="error" role="alert"></p></form></details></section>`;
}
function handover(o){if(data.company.terms.object!=='Fahrzeug'&&!o.handover?.intake?.signed&&!o.handover?.return?.signed)return '';return `<section class="portal-card" id="uebergabe-${esc(o.id)}"><div class="portal-card-heading"><h2>Übergabe & Schlüssel</h2><span>vorab planen</span></div><p>Lege Abholung und Rückgabe getrennt fest. Bei einer kontaktlosen Übergabe unterschreibst du die Schlüsselregelung vorab hier.</p><form data-form="handover-preference"><label>Wie möchtest du übergeben?<select name="choice"><option value="bring">Ich bringe das Fahrzeug</option><option value="pickup">Abholung anfragen</option><option value="absent">Ich bin nicht vor Ort</option></select></label><p class="hint">Dies ist ein Wunsch. Preise und vereinbarte Leistungen ändern sich dadurch nicht. Wenn du nicht vor Ort bist, unterschreibe zusätzlich die passende Schlüsselregelung unten.</p><button type="submit"${data.preview?' disabled':''}>Wunsch mitteilen</button><p class="error" role="alert"></p></form>${handoverCard(o,'intake')}${handoverCard(o,'return')}</section>`;}
function inquiry(o){
  if(o.restricted||!o.inquiry)return '';
  const values=[...(o.inquiry.requestKind==='rundum-service'?[['Anfrageart','Rundum-Service · unverbindlich'],['Gewünschte Leistungen',(o.inquiry.requestedServices??[]).join(' · ')],[data.company.terms.pickup,o.inquiry.pickupRequested?'Gewünscht · Kosten vorab abstimmen':'Nicht gewünscht']]:[]),['Name',o.inquiry.name],['E-Mail',data.customer.email],['Telefon',o.inquiry.phone],[data.company.terms.object,[o.inquiry.vehicleMake,o.inquiry.vehicleModel].filter(Boolean).join(' ')||o.inquiry.vehicle],['Kennzeichen',o.inquiry.plate],['Kategorie',o.inquiry.vehicleClass],['Gewünschtes Paket',o.inquiry.package],['Wunschtermin',o.inquiry.desiredDate?day(o.inquiry.desiredDate)+' · unverbindlicher Wunsch':''],['Zeitfenster',o.inquiry.timeWindow],['Übergabe',o.inquiry.delivery],['Adresse',o.inquiry.address],['Deine Anmerkung',o.inquiry.note]].filter(([,value])=>value);
  const requests=o.requests.filter(r=>r.kind==='details');
  return `<section class="portal-card portal-inquiry" id="angaben-${esc(o.id)}"><h2>Deine Anfrage und Angaben</h2><p>Bitte prüfe deine Angaben. Weitere Wünsche, Besonderheiten oder Korrekturen kannst du unten ergänzen.</p>${o.inquiry.requestKind==='rundum-service'?'<p class="hint">Individuelles Angebot nach Begutachtung und Abstimmung mit unseren Partnerbetrieben. Erst nach deiner Freigabe werden die vereinbarten Arbeiten ausgeführt. Ein Wunschtermin ist noch kein bestätigter Termin.</p>':''}<dl class="portal-facts">${values.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>${requests.length?`<ul class="portal-requests">${requests.map(r=>`<li><span><strong>Ergänzung / Änderungswunsch</strong><small>${esc(r.wish)}</small></span><span class="portal-state">${esc(REQUEST_STATUS[r.status]??r.status)}</span></li>`).join('')}</ul>`:''}<details class="portal-more"><summary>Anfrage ergänzen oder Angaben korrigieren</summary><form data-form="angaben"><label>Deine Ergänzung oder Korrektur<textarea name="wish" rows="4" maxlength="1000" required placeholder="z. B. eine weitere Leistung, besondere Verschmutzung, ein Lackschaden oder korrigierte Fahrzeugdaten"></textarea></label><button class="primary" type="submit"${data.preview?' disabled':''}>Ergänzung senden</button><p class="hint">Zusätzliche Wünsche sind unverbindlich. Leistungen, Preise und Termine ändern sich erst nach Abstimmung und deiner Freigabe. Ein unterschriebenes Angebot wird dadurch nicht automatisch geändert.</p><p class="error" role="alert"></p></form></details></section>`;
}
const businessStatus={OPEN:'Eingegangen',IN_PROGRESS:'In Bearbeitung',DONE:'Erledigt',DECLINED:'Abgelehnt'};
function businessView(){const terms=data.company.terms,objects=esc(terms.objects);return `<div class="business-portal">${businessData.accounts.map(account=>`<section aria-labelledby="business-${esc(account.id)}"><div class="business-portal-head"><div><h2 id="business-${esc(account.id)}">${esc(account.company)}</h2></div><span class="badge good">Geschäftskunde</span></div><div class="business-portal-grid"><div class="portal-col"><section class="portal-card"><h2>${terms.object==='Fahrzeug'?'Fahrzeuge zur Reinigung melden':objects+' anmelden'}</h2><p>Teile uns die Anzahl mit. Wir stimmen anschließend Leistungen und Termin mit dir ab. Das ist noch keine Buchung.</p><form data-form="business-request" data-account="${esc(account.id)}" class="business-request-form"><label>Anzahl ${objects}<input type="number" name="count" min="1" max="100" step="1" inputmode="numeric" required placeholder="z. B. 5"></label><label>Wunschtermin (optional)<input type="date" name="desiredDate"></label><label>Hinweis (optional)<textarea name="note" rows="3" maxlength="500" placeholder="z. B. gewünschter Zeitraum"></textarea></label><button class="primary" type="submit"${data.preview?' disabled':''}>Anfrage senden</button><p class="error" role="alert"></p></form></section><section class="portal-card"><h2>Deine Anfragen</h2>${account.requests.length?`<ul class="portal-requests">${account.requests.map(request=>`<li><span><strong>${request.count} ${request.count===1?esc(terms.object):objects}</strong>${request.desiredDate?` · Wunschtermin ${esc(day(request.desiredDate))}`:''}${request.note?`<small>${esc(request.note)}</small>`:''}</span><span class="portal-state">${esc(businessStatus[request.status]??request.status)}</span></li>`).join('')}</ul>`:'<p>Noch keine Anfrage.</p>'}</section></div><div class="portal-col"><section class="portal-card"><h2>Erledigte ${objects}</h2>${account.vehicles.length?account.vehicles.map(vehicle=>`<article class="business-fleet-card"><h3>${esc(vehicle.title)}${vehicle.plate?' · '+esc(vehicle.plate):''}</h3><p>Erledigt am ${esc(day(vehicle.completedOn))}</p><p class="business-fleet-price">${money(vehicle.netPriceMinor)} netto</p>${vehicle.note?`<p>${esc(vehicle.note)}</p>`:''}${vehicle.photos.length?`<div class="business-fleet-gallery" data-portal-lightbox-group>${vehicle.photos.map((photo,i)=>`<a href="${esc(photo.url)}" data-portal-photo="${esc(photo.url)}" data-portal-photo-name="${esc(vehicle.title)} Foto ${i+1}.jpg"><img src="${esc(photo.url)}" alt="${esc(vehicle.title)} nach Abschluss" loading="lazy"></a>`).join('')}</div>`:''}</article>`).join(''):`<p>Hier erscheinen abgeschlossene ${objects}, sobald ${esc(data.company.name)} sie für dich freigegeben hat.</p>`}<p class="hint">Die Übersicht dient deiner Information. Rechnungen findest du wie bisher beim jeweiligen Auftrag.</p></section></div></div></section>`).join('')}</div>`;}
function progressItems(o){return o.steps.map((label,i)=>`<li class="${i<o.step?'is-done':i===o.step?'is-now':''}"${i===o.step?' aria-current="step"':''}><span class="portal-dot" aria-hidden="true">${i<o.step?'✓':''}</span><span class="portal-steplabel">${esc(label)}</span></li>`).join('');}
function progressStepper(o){
  if(o.step===null||!Array.isArray(o.steps)||!o.steps.length)return '';
  return `<div class="portal-progress"><ol class="portal-rail" aria-label="Fortschritt">${progressItems(o)}</ol></div>`;
}
function hero(o){
  const early=!o.restricted&&o.status==='Preise prüfen'&&!o.offer,request=o.inquiry??{},rundum=request.requestKind==='rundum-service';
  const facts=early?[['Gewünschte Leistungen',rundum?(request.requestedServices??[]).join(' · '):request.package],...(rundum?[[data.company.terms.pickup,request.pickupRequested?'Gewünscht · Kosten vorher abstimmen':'Nicht gewünscht']]:[]),['Wunschtermin',request.desiredDate?day(request.desiredDate)+' · noch nicht bestätigt':'Noch offen']].filter(([,value])=>value):[];
  const description=early&&request.note?(request.note.length>180?`<details class="portal-more portal-inquiry-description"><summary>Deine Beschreibung ansehen</summary><p>${esc(request.note)}</p></details>`:`<p class="portal-inquiry-description"><strong>Dein Anliegen:</strong> ${esc(request.note)}</p>`):'';
  return `<section class="portal-hero${o.closed?' is-closed':''}${early?' is-inquiry':''}" aria-labelledby="hero-${o.id}">
    <p class="portal-vehicle">${esc(o.vehicle||data.company.terms?.object||'Objekt')}${o.plate?` <span class="portal-plate">${esc(o.plate)}</span>`:''}</p>
    <h2 id="hero-${o.id}">${early?'Deine Anfrage ist eingegangen':esc(o.statusText)}</h2>
    ${early?`<p class="portal-inquiry-intro">${rundum?'Nach Begutachtung und Abstimmung mit unseren Partnerbetrieben erhältst du ein individuelles Angebot.':'Wir prüfen deine Angaben und erstellen dein persönliches Festpreis-Angebot.'}</p>`:''}
    <p class="portal-meta">Auftrag ${esc(o.wg)}${o.package&&(!early||rundum||request.package!==o.package)?', '+esc(o.package):''}${o.createdAt?', angefragt am '+esc(day(o.createdAt)):''}</p>
    ${facts.length?`<dl class="portal-facts portal-inquiry-summary" data-inquiry-summary>${facts.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>${description}<a class="portal-inquiry-link" href="#angaben-${esc(o.id)}">Alle Angaben ansehen</a>`:''}</section>`;
}
function todo(o){
  const open=o.todo.filter(t=>o.restricted||!o.amendmentPending||t.document!=='offer'||!t.action),tasks=open.filter(t=>!t.optional),optional=open.filter(t=>t.optional);
  if(!tasks.length&&o.amendmentPending&&!o.restricted)return '';
  const waiting=o.requests.some(r=>r.status==='offen');
  const title=o.closed?(o.status==='Bezahlt'?'Vielen Dank – dein Auftrag ist abgeschlossen.':'Für diesen Vorgang ist nichts mehr offen.'):o.appointment?.confirmed?'Dein Termin ist verbindlich bestätigt.':waiting?'Deine Anfrage ist bei uns.':'Aktuell ist nichts zu unterschreiben.';
  const action=(t,index)=>{
    const style=index===0?'portal-action':'portal-secondary-action';
    const content=`${icon(t.kind==='offer-open'||t.kind==='confirm-appointment'?ICONS.doc:ICONS.sign)}<span>${esc(t.label)}</span>`;
    if(data.preview&&(t.anchor||t.url||t.action))return `<span class="${style}" aria-disabled="true">${content}</span>`;
    if(t.anchor)return `<a class="${style}" href="#${esc(t.anchor)}"${t.optional?' data-optional':''}>${content}</a>`;
    if(t.url)return `<a class="${style}" href="${esc(t.url)}">${content}</a>`;
    if(t.action)return `<button type="button" class="${style}" data-act="sign" data-kind="${esc(t.document)}">${content}</button>`;
    if(t.kind==='offer-expired')return `<p class="portal-note">${esc(t.label)}</p><button type="button" class="${style}" data-act="contact"${data.preview?' disabled':''}>${icon(ICONS.mail)}<span>Neuen Angebotslink anfragen</span></button>`;
    return `<p class="portal-note">${esc(t.label)}</p>`;
  };
  return `<section class="portal-card portal-next${tasks.length?' portal-todo':' portal-next-clear'}" aria-labelledby="next-${esc(o.id)}"><h2 id="next-${esc(o.id)}">${tasks.length?(tasks.length===1?'Dein nächster Schritt':'Deine nächsten Schritte'):title}</h2>${tasks.length?`<ul>${tasks.map((t,index)=>`<li>${action(t,index)}</li>`).join('')}</ul>`:`<p>${o.closed?'Deine vorhandenen Dokumente bleiben hier für dich abrufbar.':o.appointment?.confirmed?'Die Details zu Termin, Übergabe und Leistungen findest du direkt darunter.':waiting?'Wir prüfen deinen Wunsch. Bis zu unserer Bestätigung bleibt der bisherige Stand gültig.':'Sobald ein Angebot oder Dokument deine Bestätigung benötigt, erscheint es hier.'}</p>${o.restricted?'':`<button type="button" class="portal-text-action" data-act="contact"${data.preview?' disabled':''}>Frage zu diesem Auftrag? Nachricht schreiben <span aria-hidden="true">→</span></button>`}`}${optional.length?`<div class="portal-next-optional"><p>Wenn du magst, erledige das schon jetzt. Es spart dir Zeit bei der Übergabe.</p>${optional.map(t=>action(t,1)).join('')}</div>`:''}</section>`;
}
function appointment(o){
  const a=o.appointment;
  if(!a)return o.closed||o.step===null||o.step>=4?'':`<section class="portal-card"><h2>Termin</h2><p>${o.desiredDate?'Dein Wunschtermin: '+esc(day(o.desiredDate))+'. ':''}Den genauen Termin stimmen wir mit dir ab und tragen ihn hier ein.</p></section>`;
  const open=o.requests.find(r=>r.kind==='termin'&&r.status==='offen');
  const status=a.confirmed?`<p class="portal-confirmed"><span aria-hidden="true">✓</span> Verbindlich bestätigt${a.confirmedAt?' am '+esc(day(a.confirmedAt)):''}</p>`:`<p class="portal-pending"><span aria-hidden="true">◌</span> Vorgeschlagen – noch nicht bestätigt</p>`;
  const confirm=a.canConfirm?`<div class="portal-confirm" id="termin-${esc(o.id)}"><p>Bitte bestätige diesen Termin mit deiner Unterschrift. Erst dann ist er für beide Seiten verbindlich.</p><form data-form="confirm" data-hash="${esc(a.snapshotHash)}"><label>Dein Name<input name="customerName" maxlength="180" autocomplete="name" value="${esc(data.customer.name)}"></label>${signatureBox('confirm-sign','Deine Unterschrift')}<label class="check portal-check"><input type="checkbox" name="confirmed"> Ich bestätige den oben angezeigten Termin verbindlich.</label><button class="primary" type="submit"${data.preview?' disabled':''}>Termin verbindlich bestätigen</button><p class="error" role="alert"></p></form></div>`:'';
  return `<section class="portal-card portal-termin"><h2>Termin</h2>${status}
    <p class="portal-when">${icon(ICONS.cal)}<span><strong>${esc(when(a.start))}</strong>${a.end?`<span>Voraussichtlich fertig: ${esc(when(a.end))}</span>`:''}</span></p>
    <dl class="portal-facts"><div><dt>Übergabe</dt><dd>${a.delivery==='Abholung'?'Abholung':'Vor Ort'}</dd></div>${a.location?`<div><dt>Ort</dt><dd>${esc(a.location)}</dd></div>`:''}${a.workDays>1?`<div><dt>Dauer</dt><dd>${a.workDays} Arbeitstage</dd></div>`:''}</dl>
    ${a.delivery==='Abholung'&&o.vorab?.offen&&o.vorab.tank?`<p class="portal-note">${esc(o.vorab.tank)}</p>`:''}${a.curingNote?`<p class="portal-note">Nach der Versiegelung: ${esc(a.curingNote)}</p>`:''}
    <a class="button" download href="/api/portal/o/${esc(o.id)}/termin.ics">In Kalender speichern</a>
    ${o.status==='Termin verbindlich'?(a.attending?'<p class="portal-confirmed">Deine Teilnahme ist bestätigt.</p>':`<form data-form="teilnahme" data-hash="${esc(a.snapshotHash)}"><button type="submit"${data.preview?' disabled':''}>Ich komme zum Termin</button><p class="error" role="alert"></p></form>`):''}
    ${confirm}
    ${open?`<p class="portal-note">Dein Terminwunsch vom ${esc(day(open.createdAt))} liegt uns vor. Wir melden uns.</p>`:!o.canReschedule?'':`<details class="portal-more"><summary>${a.confirmed?'Termin verschieben?':'Termin passt nicht'}</summary><form data-form="termin"><label>Dein Wunsch<textarea name="wish" rows="3" maxlength="500" required placeholder="z. B. lieber eine Woche später, vormittags"></textarea></label><button class="primary" type="submit"${data.preview?' disabled':''}>Terminwunsch senden</button><p class="hint">${a.confirmed?'Bis zur bestätigten Änderung gilt der bisherige Termin.':'Der Vorschlag ist noch nicht verbindlich. Wir stimmen einen passenden Termin im Kundenchat ab.'}</p><p class="error" role="alert"></p></form></details>`}
  </section>`;
}
function services(o){
  if(!o.offer)return '';
  const lines=o.offer.lines.length?`<table class="portal-lines"><tbody>${o.offer.lines.map(l=>`<tr><td>${esc(l.title)}${l.description?`<small>${esc(l.description)}</small>`:''}</td><td>${l.priceLabel?esc(l.priceLabel):money(l.amountCents)}</td></tr>`).join('')}</tbody><tfoot><tr><th scope="row">Festpreis gesamt</th><td>${money(o.offer.totalCents)}</td></tr></tfoot></table>`:`<p>${esc(o.offer.services)}</p><p><strong>Festpreis ${money(o.offer.totalCents)}</strong></p>`;
  return `<section class="portal-card"><h2>${o.offer.signed?'Deine gebuchten Leistungen':'Dein Angebot'}</h2>${lines}<p class="hint">Alle Preise inklusive Mehrwertsteuer.</p></section>`;
}
function extrasView(o){
  const requests=o.requests.filter(r=>r.kind==='extras');
  if(!o.extras.length&&!requests.length)return '';
  const list=o.extras.length?`<details class="portal-more portal-extrasbox"><summary>${requests.length?'Weitere Zusatzleistungen ansehen':o.extras.length+' Zusatzleistungen ansehen'}</summary><form data-form="extras" class="portal-extras"><fieldset><legend class="sr-only">Zusatzleistungen auswählen</legend>${o.extras.map(e=>`<label class="portal-extra"><input type="checkbox" name="extra" value="${esc(e.id)}"><span><strong>${esc(e.name)}</strong><small>${esc(e.hint)}</small></span><span class="portal-price">ab ${preis(e.priceCents)}</span></label>`).join('')}</fieldset><p class="portal-extras-total" data-extras-total aria-live="polite" hidden></p><label>Hinweis (optional)<textarea name="note" rows="2" maxlength="500"></textarea></label><button class="primary" type="submit"${data.preview?' disabled':''}>Unverbindlich anfragen</button><p class="hint">Die Anfrage ist noch keine Buchung. Wir prüfen sie und schicken dir ein ergänztes Angebot, das du hier unterschreibst.</p><p class="error" role="alert"></p></form></details>`:'';
  return `<section class="portal-card"><h2>Zusatzleistungen</h2>${requests.length?`<ul class="portal-requests">${requests.map(r=>`<li><span>${esc((r.extras??[]).map(e=>e.name).join(', '))}</span><span class="portal-state">${esc(REQUEST_STATUS[r.status]??r.status)}</span></li>`).join('')}</ul>`:''}${list}</section>`;
}
function messages(o){
  if(o.restricted)return '';
  const number=String(data.company.whatsapp??''),whatsapp=/^[0-9]{8,15}$/.test(number)?'https://api.whatsapp.com/send?phone='+number+'&text='+encodeURIComponent('Hallo '+data.company.name+', ich habe eine Frage zu meiner Anfrage '+o.wg+'.'):null;
  return `<section class="portal-card portal-chatcard" id="nachrichten-${esc(o.id)}" aria-labelledby="chat-heading-${esc(o.id)}"><div class="portal-card-heading"><h2 id="chat-heading-${esc(o.id)}">Nachrichten</h2><span class="portal-unread" data-chat-unread hidden></span></div><p class="portal-chat-summary" data-chat-summary role="status">${data.preview?'Betreibervorschau: Nachrichten bitte im Panel öffnen.':'Nachrichten werden geprüft …'}</p><div class="portal-chatactions"><button type="button" class="primary" data-act="chat" aria-controls="portal-chat" aria-expanded="false"${data.preview?' disabled':''}>Nachricht schreiben</button><button type="button" data-act="photo"${data.preview?' disabled':''}>${icon(ICONS.camera)}Fotos senden</button></div>${o.inquiry?`<button type="button" class="portal-text-action portal-amend" data-act="amend" aria-controls="angaben-${esc(o.id)}"${data.preview?' disabled':''}>Anfrage ergänzen <span aria-hidden="true">→</span></button>`:''}<div class="portal-contact">${whatsapp?`${data.preview?'<span data-customer-whatsapp aria-disabled="true">Lieber per WhatsApp</span>':`<a class="portal-whatsapp" data-customer-whatsapp href="${esc(whatsapp)}" target="_blank" rel="noopener noreferrer">Lieber per WhatsApp <span aria-hidden="true">↗</span></a>`}<details><summary>Zum WhatsApp-Kontakt</summary>WhatsApp öffnet separat. Nachrichten erscheinen nicht automatisch im Kundenbereich.</details>`:''}<span class="portal-contact-other">Telefon: <a href="tel:${esc(tel(data.company.phone))}">${esc(data.company.phone)}</a> · <a href="mailto:${esc(data.company.email)}">${esc(data.company.email)}</a></span></div><div class="portal-chat" id="portal-chat" hidden></div></section>`;
}
function documents(o){
  if(o.restricted)return '';
  if(!o.documents.length)return `<section class="portal-card" id="dokumente-${esc(o.id)}"><div class="portal-card-heading"><h2>Dokumente</h2><span>Noch keine freigegeben</span></div></section>`;
  return `<section class="portal-card" id="dokumente-${esc(o.id)}"><div class="portal-card-heading"><h2>Dokumente</h2><span>${o.documents.length} ${o.documents.length===1?'Datei':'Dateien'}</span></div><ul class="portal-docs">${o.documents.map(d=>`<li><a href="${esc(d.url)}" download>${icon(ICONS.doc)}<span><strong>${esc(d.label)}</strong><small>${d.at?esc(day(d.at)):''}${d.signed===false?(d.at?', ':'')+'ohne deine Unterschrift':''}</small></span>${icon(ICONS.down)}</a></li>`).join('')}</ul></section>`;
}
function invoice(o){
  const items=[o.invoice,...(o.supplementaryInvoices??[])].filter(Boolean);
  return (o.billing?`<section class="portal-card"><h2>Rechnungen zum Auftrag</h2><p>Gesamt ${money(o.billing.total)} · offen ${money(o.billing.open)}</p></section>`:'')+items.map(invoiceCard).join('');
}
function invoiceCard(inv){
  const open=inv.status==='open'||inv.status==='overdue',p=inv.payment??{},lines=inv.lines??[],giro=!data.preview&&giroCodePayload(inv);
  return `<section class="portal-card portal-invoice"><h2>Rechnung ${esc(inv.number)}</h2>
    <div class="portal-amount"><span><small>${open?'Noch zu zahlen':'Rechnungsbetrag'}</small><strong>${money(open?inv.openCents:inv.totalCents)}</strong></span><span class="portal-state ${inv.status}">${esc(INVOICE_STATUS[inv.status]??inv.status)}</span></div>
    ${lines.length?`<details class="portal-more portal-invoice-lines"><summary>Rechnungspositionen ansehen</summary><table class="portal-lines"><tbody>${lines.map(line=>`<tr><td>${esc(line.title)}${line.description?`<small>${esc(line.description)}</small>`:''}</td><td>${money(line.amountCents)}</td></tr>`).join('')}</tbody><tfoot><tr><th scope="row">Rechnungsbetrag</th><td>${money(inv.totalCents)}</td></tr></tfoot></table></details>`:''}
    <dl class="portal-facts">${open&&inv.openCents<inv.totalCents?`<div><dt>Rechnungsbetrag</dt><dd>${money(inv.totalCents)}</dd></div><div><dt>Bereits gezahlt</dt><dd>${money(inv.totalCents-inv.openCents)}</dd></div>`:''}${inv.issueDate?`<div><dt>Rechnungsdatum</dt><dd>${esc(day(inv.issueDate))}</dd></div>`:''}${open&&inv.dueDate?`<div><dt>Zahlbar bis</dt><dd>${esc(day(inv.dueDate))}</dd></div>`:''}${open&&p.beneficiary?`<div><dt>Empfänger</dt><dd>${esc(p.beneficiary)}</dd></div>`:''}${open&&p.iban?`<div><dt>IBAN</dt><dd class="portal-iban">${esc(p.iban)}</dd></div>`:''}${open?`<div><dt>Verwendungszweck</dt><dd>${esc(p.reference??inv.number)}</dd></div>`:''}</dl>
    <div class="portal-row"><a class="button" href="${esc(inv.pdfUrl)}" download>${icon(ICONS.down)}Rechnung als PDF</a>${!data.preview&&inv.payUrl?`<a class="button primary" href="${esc(inv.payUrl)}" target="_blank" rel="noopener noreferrer">Online bezahlen</a>`:''}${!data.preview&&open&&inv.paypalUrl?`<a class="button" href="${esc(inv.paypalUrl)}" target="_blank" rel="noopener noreferrer">Mit PayPal bezahlen</a>`:''}</div>
    ${giro?`<details class="portal-more" data-girocode="${esc(encodeURIComponent(giro))}"><summary>GiroCode für die Banking-App</summary><p role="status">Bitte Betrag, Empfänger und Verwendungszweck vor dem Absenden in deiner Banking-App prüfen.</p></details>`:''}</section>`;
}

app.addEventListener('toggle',async event=>{
  const box=event.target;
  if(!box.matches?.('[data-girocode][open]')||box.querySelector('img')||box.dataset.loading)return;
  box.dataset.loading='true';
  try{
    const {renderGiroCode}=await import('./girocode-renderer.js');
    const image=document.createElement('img');image.alt='GiroCode zur Überweisung';image.width=image.height=200;
    image.src=await renderGiroCode(decodeURIComponent(box.dataset.girocode));
    if(box.isConnected)box.append(image);
  }catch{if(box.isConnected)box.querySelector('[role="status"]').textContent='Der GiroCode konnte nicht angezeigt werden. Die Überweisungsdaten stehen in der Rechnung.';}
  finally{delete box.dataset.loading;}
},true);
function review(o){
  if(!['Erledigt','Bezahlt'].includes(o.status)||o.restricted)return '';
  return `<section class="portal-card portal-review"><h2>Wie zufrieden bist du?</h2>
    <div role="group" aria-label="Bewertung">${[1,2,3,4,5].map(n=>`<button type="button" data-rating="${n}" aria-pressed="false" aria-label="${n} ${n===1?'Stern':'Sterne'}">☆</button>`).join('')}</div>
    <div data-thanks hidden><p>Vielen Dank für deine Bewertung, ${esc(data.customer.name)}!</p>${o.review?`<a class="button" href="${esc(o.review)}" target="_blank" rel="noopener noreferrer">Auf Google bewerten</a>`:''}</div>
    <form data-form="feedback" hidden><label>Was können wir verbessern?<textarea name="note" required maxlength="2000"></textarea></label><button type="submit"${data.preview?' disabled':''}>Privates Feedback senden</button><p class="error" role="alert"></p></form>
    ${data.preview?'':`<a class="button" href="https://white-gloss.de/konfigurator">Nächsten Termin anfragen</a>`}</section>`;
}

async function openChat(attach=false,scroll=true){
  const o=data.orders.find(x=>x.id===selectedId),box=document.querySelector('#portal-chat'),generation=chatGeneration;
  if(!o||!box)return;
  revealPortalTarget(box);
  const current=()=>generation===chatGeneration&&selectedId===o.id&&box.isConnected&&document.querySelector('#portal-chat')===box;
  // Ist der Chat schon offen, öffnet „Fotos senden“ die Auswahl direkt (noch innerhalb des Tippens).
  if(chat&&attach){box.querySelector('input[type=file]')?.click();return;}
  if(!chat){
    if(chatOpening?.generation===generation&&chatOpening.box===box)return;
    const opening={generation,box};chatOpening=opening;
    try{
      const result=await api('o/'+o.id+'/chat',{});
      if(!current()||chatOpening!==opening)return;
      if(!result.available){toast(result.message);return;}
      box.hidden=false;
      chat=mountConversation(box,{base:result.base,role:'customer',header:null,emptyText:'Deine erste Nachricht.',onData(d){if(!current())return;if(d?.error)toast(d.error);else if(d?.messages?.length)refreshChatSummary();}});
      const button=document.querySelector('[data-act="chat"]');button.textContent='Chat ist geöffnet';button.setAttribute('aria-expanded','true');
    }catch(error){if(current())throw error;return;}
    finally{if(chatOpening===opening)chatOpening=null;}
  }
  if(!current())return;
  if(scroll)box.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
  if(attach)toast('Tippe unten im Chat auf die Büroklammer, um Fotos aus der Kamera oder Galerie zu senden.');
  else chat?.focus();
}

// Nur die Zusammenfassung abfragen: Eine geschlossene Unterhaltung wird dabei weder angelegt noch als gelesen markiert.
function mountChatSummary(order){
  const status=app.querySelector('[data-chat-summary]'),badge=app.querySelector('[data-chat-unread]'),hint=app.querySelector('[data-portal-message-hint]'),defaultHint=hint?.textContent;
  if(!status||!badge)return ()=>{};
  let alive=true,timer=null,busy=false;
  async function refresh(){
    if(!alive||busy||document.hidden)return;busy=true;
    try{
      const summary=await api('o/'+order.id+'/chat-summary');if(!alive)return;
      // Im geöffneten, geladenen Chat sind die Antworten bereits sichtbar. Die Server-Lesemarkierung
      // folgt mit der nächsten Chat-Abfrage; die Zusammenfassung selbst verändert sie weiterhin nicht.
      if(summary.orderStatus&&summary.orderStatus!==order.status){
        // Keep chat drafts and signature canvases mounted while updating the live timeline.
        order.status=summary.orderStatus;order.step=summary.orderStep;order.statusText=summary.orderStatusText;
        const rail=app.querySelector('.portal-progress .portal-rail');
        if(rail)rail.innerHTML=progressItems(order);
        const headline=document.getElementById('hero-'+order.id);if(headline)headline.textContent=order.statusText;
      }
      const unread=chat?.data?.read?0:Math.max(0,Number(summary.unread)||0);
      badge.hidden=!unread;badge.textContent=unread===1?'1 neue Antwort':unread+' neue Antworten';
      if(hint)hint.textContent=unread?badge.textContent:defaultHint;
      if(summary.closed)status.textContent='Diese Unterhaltung ist beendet. Vorhandene Nachrichten kannst du weiterhin lesen.';
      else if(summary.accessRevoked)status.textContent='Der Chat-Zugang ist derzeit gesperrt. Bitte melde dich telefonisch oder per E-Mail bei uns.';
      else if(unread)status.textContent=data.company.name+' hat geantwortet. Öffne die Unterhaltung, um die Antwort zu lesen.';
      else if(summary.last?.sender==='owner')status.textContent='Letzte Antwort von '+data.company.name+': '+(summary.last.text||'Foto oder Datei');
      else if(summary.last)status.textContent='Deine Nachricht ist im Kundenbereich gespeichert. Unsere Antwort findest du hier.';
      else status.textContent='Deine direkte Verbindung zu uns – auch vor dem Angebot.';
    }catch{if(alive){badge.hidden=true;status.textContent='Der Nachrichtenstatus konnte gerade nicht aktualisiert werden. Du kannst den Chat öffnen oder es später erneut versuchen.';}}
    finally{busy=false;if(alive){clearTimeout(timer);timer=setTimeout(refresh,30000);timer.unref?.();}}
  }
  const visible=()=>{if(!document.hidden)refresh();};
  refreshChatSummary=refresh;document.addEventListener('visibilitychange',visible);refresh();
  return ()=>{alive=false;clearTimeout(timer);document.removeEventListener('visibilitychange',visible);if(refreshChatSummary===refresh)refreshChatSummary=()=>{};};
}
function confirmDiscardChat(){if(chat?.hasSending()){toast('Eine Nachricht wird gerade gespeichert. Bitte warte kurz und versuche es erneut.');return false;}return !chat?.hasPending()||window.confirm('Im Chat gibt es noch ungesendeten Text, Dateien oder eine nicht bestätigte Nachricht. Diesen Entwurf verlassen und verwerfen?');}
window.addEventListener('pagehide',event=>{if(!event.persisted){disposeChatSummary();chat?.destroy();}});
window.addEventListener('pageshow',event=>{if(event.persisted)refreshChatSummary();});

document.addEventListener('click',async event=>{
  const portalPhoto=event.target.closest('[data-portal-photo]');
  if(portalPhoto&&app.contains(portalPhoto)){
    event.preventDefault();
    const group=portalPhoto.closest('[data-portal-lightbox-group]')??app;
    const nodes=[...group.querySelectorAll('[data-portal-photo]')];
    const items=nodes.map(node=>({url:node.dataset.portalPhoto,mime:'image/jpeg',name:node.dataset.portalPhotoName||'Foto'}));
    const idx=Math.max(0,nodes.indexOf(portalPhoto));
    openReceiptPreview({...items[idx],items,index:idx,opener:portalPhoto,sourceRoot:app,fullscreen:true});
    return;
  }
  const rating=event.target.closest('[data-rating]');
  if(rating){
    const value=Number(rating.dataset.rating),card=rating.closest('.portal-review'),form=card.querySelector('form');
    for(const button of card.querySelectorAll('[data-rating]')){
      button.textContent=Number(button.dataset.rating)<=value?'★':'☆';
      button.setAttribute('aria-pressed',String(button===rating));
    }
    if(!data.preview){
      const id=selectedId;
      ratingQueue=ratingQueue.then(()=>api('o/'+id+'/rating',{stars:value})).catch(()=>toast('Bewertung konnte nicht gespeichert werden.'));
    }
    form.dataset.stars=String(value);form.hidden=value>3;card.querySelector('[data-thanks]').hidden=value<4;
    return;
  }
  const tab=event.target.closest('[data-portal-tab]');if(tab&&data){selectPortalTab(tab.dataset.portalTab,{scroll:true});return;}
  const link=event.target.closest('a[href^="#"]');
  if(link&&data&&app.contains(link)){const id=decodeURIComponent(link.getAttribute('href').slice(1)),destination=id&&document.getElementById(id);if(destination&&app.contains(destination)){event.preventDefault();revealPortalTarget(destination);destination.scrollIntoView({behavior:motion(),block:'start'});return;}}
  const target=event.target.closest('[data-order],[data-act],[data-portal-section]');if(!target||!data)return;
  if(target.dataset.portalSection){if(target.dataset.portalSection===portalSection||!confirmDiscardChat())return;portalSection=target.dataset.portalSection;render();return;}
  if(target.dataset.order){if(target.dataset.order===selectedId&&portalSection==='orders'||!confirmDiscardChat())return;selectedId=target.dataset.order;portalSection='orders';portalTab='termin';history.replaceState(null,'','#'+selectedId);render();return;}
  const act=target.dataset.act;
  try{
    if(act==='logout'){if(!confirmDiscardChat())return;const response=await fetch('/auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin'});if(!response.ok)throw Error('Abmelden war nicht möglich. Bitte versuche es erneut.');chat?.destroy();location.replace(loginUrl);}
    if(act==='chat'||act==='contact')await openChat(false);
    if(act==='photo')await openChat(true);
    if(act==='amend'){const section=document.getElementById('angaben-'+selectedId),form=section?.querySelector('[data-form="angaben"]');if(form){revealPortalTarget(form);form.closest('details').open=true;form.scrollIntoView({behavior:motion(),block:'start'});form.querySelector('[name="wish"]').focus({preventScroll:true});}}
    if(act==='sign'){if(!confirmDiscardChat())return;target.disabled=true;const r=await api('o/'+selectedId+'/sign/'+target.dataset.kind,{});chat?.destroy();location.assign(r.url);}
  }catch(error){target.disabled=false;toast(error.message);}
});
document.addEventListener('keydown',event=>{
  const current=event.target.closest?.('[data-portal-tab]');if(!current||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();
  const tabs=[...current.parentElement.querySelectorAll('[data-portal-tab]')],index=tabs.indexOf(current),next=event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):tabs[(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];
  selectPortalTab(next.dataset.portalTab,{focus:true});
});
document.addEventListener('click',event=>{
  const add=event.target.closest?.('[data-damage-new]');
  if(add){const list=add.closest('form').querySelector('[data-known-damages]');list.insertAdjacentHTML('beforeend',knownDamage());list.lastElementChild.querySelector('select').focus();return;}
  const drop=event.target.closest?.('[data-damage-drop]');
  if(drop){const form=drop.closest('form');drop.closest('[data-known-damage]').remove();form.querySelector('[data-damage-new]').focus();}
});
document.addEventListener('change',event=>{
  const mode=event.target.closest('[data-handover-mode]');
  if(mode)mode.form.querySelector('[data-contactless]').hidden=mode.value!=='contactless';
  const extraCheck=event.target.closest('[data-form="extras"] input[name="extra"]');
  if(extraCheck){
    const form=extraCheck.form,out=form?.querySelector('[data-extras-total]'),o=data.orders.find(x=>x.id===selectedId);
    if(out&&o?.extrasBase){
      // Der Server liefert Preise und Grundlage, gerechnet wird mit derselben Funktion wie bei Anfrage und Übernahme.
      const ids=new Set([...form.querySelectorAll('input[name="extra"]:checked')].map(el=>el.value)),chosen=o.extras.filter(e=>ids.has(e.id));
      const {amounts,extraCents,totalCents}=extrasEstimate(chosen,o.extrasBase),reduced=chosen.some((e,index)=>amounts[index]<e.priceCents);
      out.hidden=!chosen.length;
      out.textContent=!chosen.length?'':(totalCents===null?`Ausgewählte Extras (${chosen.length}): ab ${preis(extraCents)}`
        :`Ausgewählte Extras: + ab ${preis(extraCents)} · Voraussichtlich gesamt: ab ${preis(totalCents)}`+(totalCents-o.extrasBase.totalCents===extraCents?'':' (gerundet auf Endziffer 9)'))
        +(reduced?' · '+sameAreaNote:'');
    }
  }
});
document.addEventListener('submit',async event=>{
  const form=event.target.closest('[data-form]');if(!form)return;event.preventDefault();
  const button=form.querySelector('[type=submit]'),error=form.querySelector('.error');button.disabled=true;error.textContent='';
  try{
    let r;
    if(form.dataset.form==='initial-password'){
      const response=await fetch('/auth/customer/initial-password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(form)))});
      r=await response.json();if(!response.ok)throw Error(response.status===401?'Bitte erneut mit deinem Startpasswort anmelden.':r.error);
    }
    if(form.dataset.form==='business-request'){form.dataset.requestKey??=crypto.randomUUID();r=await api('business/request',{accountId:form.dataset.account,requestKey:form.dataset.requestKey,count:Number(form.elements.count.value),desiredDate:form.elements.desiredDate.value,note:form.elements.note.value});}
    if(form.dataset.form==='teilnahme')r=await api('o/'+selectedId+'/teilnahme',{snapshotHash:form.dataset.hash});
    if(form.dataset.form==='feedback')r=await api('o/'+selectedId+'/feedback',{stars:Number(form.dataset.stars),note:form.elements.note.value});
    if(form.dataset.form==='extras'){const extraIds=[...form.querySelectorAll('input[name=extra]:checked')].map(x=>x.value);if(!extraIds.length)throw Error('Bitte mindestens eine Zusatzleistung auswählen.');r=await api('o/'+selectedId+'/extras',{extraIds,note:form.elements.note.value});}
    if(form.dataset.form==='handover-preference')r=await api('o/'+selectedId+'/uebergabewunsch',{choice:form.elements.choice.value});
    if(form.dataset.form==='handover-revoke')r=await api('o/'+selectedId+'/uebergabe-widerruf',{kind:form.dataset.kind,signedAt:form.dataset.signedAt});
    if(form.dataset.form==='angaben')r=await api('o/'+selectedId+'/angaben',{wish:form.elements.wish.value});
    if(form.dataset.form==='fahrzeugangaben')r=await api('o/'+selectedId+'/fahrzeugangaben',{...Object.fromEntries(['plate','mileage','keys','fuel','note'].map(name=>[name,form.elements[name].value])),damages:[...form.querySelectorAll('[data-known-damage]')].map(row=>Object.fromEntries([...row.querySelectorAll('[data-damage]')].map(field=>[field.dataset.damage,field.value.trim()])))});
    if(form.dataset.form==='termin')r=await api('o/'+selectedId+'/termin',{wish:form.elements.wish.value});
    if(form.dataset.form==='confirm'){const signature=pads['confirm-sign']?.dataURL();if(!form.elements.confirmed.checked)throw Error('Bitte bestätige den angezeigten Termin.');if(!signature)throw Error('Bitte unterschreibe im Feld „Deine Unterschrift“.');r=await api('o/'+selectedId+'/termin-bestaetigen',{signature,confirmed:true,customerName:form.elements.customerName.value,snapshotHash:form.dataset.hash});}
    if(form.dataset.form==='handover'){const kind=form.dataset.kind,signature=pads['handover-'+kind]?.dataURL();if(!form.elements.confirmed.checked)throw Error('Bitte bestätige die Übergabe- und Schlüsselregelung.');if(form.elements.mode.value==='contactless'&&!form.elements.operatorOnlyProtocol.checked)throw Error('Bitte bestätige, dass der Schlüssel bereitliegt und nur '+data.company.name+' das Protokoll ausfüllt.');if(!signature)throw Error('Bitte unterschreibe im Feld „Deine Unterschrift“.');r=await api('o/'+selectedId+'/uebergabe',{kind,mode:form.elements.mode.value,keyMethod:form.elements.keyMethod.value,keyLocation:form.elements.keyLocation.value,recipientName:form.elements.recipientName.value,recipientContact:form.elements.recipientContact.value,handoverNote:form.elements.handoverNote.value,operatorOnlyProtocol:form.elements.operatorOnlyProtocol.checked,punkteVersion:form.elements.mode.value==='contactless'?Number(form.querySelector('[data-points]')?.dataset.points??0):0,customerName:form.elements.customerName.value,confirmed:true,snapshotHash:form.dataset.hash,signature});}
    const reopen=Boolean(chat);toast(r.message);await load(true);if(reopen||form.dataset.form==='termin')await openChat(false,false);
  }catch(e){error.textContent=e.message;button.disabled=false;}
});
load();
