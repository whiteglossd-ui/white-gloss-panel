// Kundenanfrage und Leistungen als Tabellen (Gesamtauftrag vom 26.12.2026): Kategorie links, Angabe rechts, auf dem Handy untereinander.
// Reine Anzeige. Alles, was von Kunden kommt, geht durch esc(). Welche Angabe fehlt, entscheidet allein src/anfrage-angaben.mjs.
import {anfrageAngaben,leistungsUebersicht} from './anfrage-angaben.mjs';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const euro=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'});
const geld=cent=>euro.format(cent/100);
const leer='<span class="inquiry-empty">Nicht angegeben</span>';
const klein=text=>text?`<small>${text}</small>`:'';
const zeile=(name,inhalt,{fehlt=false,klasse=''}={})=>`<tr${fehlt?' data-missing="true"':''}><th scope="row">${esc(name)}</th><td${klasse?` class="${klasse}"`:''}>${fehlt?`<span class="inquiry-open">${typeof fehlt==='string'?esc(fehlt):'Fehlt noch'}</span>`:''}${inhalt}</td></tr>`;

/** „Fehlt noch: …“ am nächsten Schritt. Ohne offene Angabe leer. */
export function fehltHTML(order,optionen){
  const {fehlt}=anfrageAngaben(order,optionen);
  return fehlt.length?`<span class="inquiry-open">Fehlt noch</span> ${fehlt.map(item=>esc(item.text)).join(' · ')}`:'';
}

function tabelle(order,{objekt='Fahrzeug',termin='',paket='',ort='',telefonZiel='',fotosLaden=true,abholung=false,fotos=null}={}){
  const a=anfrageAngaben(order,{fotos,abholung,anzeigePaket:paket}),offen=new Set(a.fehlt.map(item=>item.text)),s=order.source??{};
  const txt=value=>String(value??'').trim(),wohin=ort||txt(s.city),adresse=[txt(s.address),wohin].filter(Boolean).join(', ');
  const variante=a.varianteOffen?klein(esc(a.varianteOffen)+', bitte nachfragen'):a.variante?esc(a.variante):a.konfigurator?'Eindeutig, keine Rückfrage nötig':leer;
  const zustand=a.zustand.length?`<ul class="inquiry-state">${a.zustand.map(([name,wert])=>`<li>${name?`<span>${esc(name)}</span> `:''}${esc(wert)}</li>`).join('')}</ul>`:order.assessment?.condition?esc(order.assessment.condition):leer;
  const preis=a.preis||(s.amountCents>0?geld(s.amountCents):'');
  // Der Hinweis der Webseite nennt den Ort schon („Freudenstadt (kostenlos)“). Dann zählt nur noch eine Straße als neue Angabe.
  const ortGenannt=Boolean(a.abholHinweis&&!txt(s.address)&&(!wohin||a.abholHinweis.toLocaleLowerCase('de').includes(wohin.toLocaleLowerCase('de'))));
  const holen=a.abholung?`Ja${klein(esc(a.abholHinweis||adresse))}${a.abholHinweis&&adresse&&!ortGenannt?klein(esc(adresse)):''}`:`Nein${klein(a.bringen?'Kunde bringt das Auto nach '+esc(a.bringen):'Kunde bringt das Auto selbst')}`;
  const kontakt=[a.name?`<strong>${esc(a.name)}</strong>`:'',a.telefon?`<a href="tel:${esc(telefonZiel||a.telefon.replace(/[^0-9+]/g,''))}">${esc(a.telefon)}</a>`:'',a.email?`<a href="#mailbox" data-compose-contact="${esc(a.email)}" data-contact-order="${esc(order.id)}" data-contact-name="${esc(order.wg)}">${esc(a.email)}</a>`:''].filter(Boolean).join('');
  return `<table class="inquiry-table"><caption class="sr-only">Angaben des Kunden</caption><tbody>${[
    zeile(objekt,(a.fahrzeug?esc(a.fahrzeug):'')+klein(esc(a.kennzeichen)),{fehlt:offen.has('Fahrzeug')||offen.has('Kennzeichen')}),
    zeile('Baujahr',esc(a.baujahr)||(offen.has('Baujahr')?'':leer),{fehlt:offen.has('Baujahr')}),
    zeile('Variante',variante+klein(a.groesse?'Größe: '+esc(a.groesse):''),{fehlt:offen.has('Variante')}),
    zeile('Zustand',zustand),
    zeile('Ziel',a.ziel?esc(a.ziel):leer),
    zeile('Paket',(a.paket?esc(a.paket):offen.has('Leistung')?'':leer)+klein(a.empfohlen?'Empfehlung des Konfigurators':a.empfohlenWar?'Empfohlen war '+esc(a.empfohlenWar):''),{fehlt:offen.has('Leistung')}),
    zeile('Preis',(preis?esc(preis)+klein(a.konfigurator?'Laut Konfigurator':'Laut Anfrage'):'Noch zu prüfen')+klein(a.rueckruf?'Kunde bittet um Rückruf nach der Begutachtung':'')),
    zeile('Hol- und Bringservice',holen,{fehlt:offen.has('Abholadresse')&&'Adresse fehlt'}),
    zeile('Termin',termin?esc(termin):offen.has('Wunschtermin')?'':leer,{fehlt:offen.has('Wunschtermin')}),
    zeile('Kontakt',kontakt||'',{fehlt:offen.has('Telefon oder E-Mail'),klasse:'inquiry-contact'}),
    zeile('Fotos',fotosLaden?'<div class="inquiry-photos" data-inquiry-photos></div>':'Unter „Ursprüngliche Anfrage“ ansehen',{fehlt:offen.has('Fotos')}),
    zeile('Hinweise',a.hinweis?esc(a.hinweis):'Keine Anmerkung',{klasse:'inquiry-wish'}),
  ].join('')}</tbody></table>`;
}

/** Tabelle der Kundenanfrage für den Reiter „Übersicht“. */
export const anfrageHTML=(order,optionen)=>`<section class="inquiry-card" aria-labelledby="inquiry-title"><div class="inquiry-head"><h3 id="inquiry-title">Kundenanfrage</h3>${optionen?.bearbeiten??''}</div>${tabelle(order,optionen)}</section>`;

/** Eine Zeile für den Reiter „Angebot“. Die ganze Anfrage klappt darunter auf. */
export function anfrageKurzHTML(order,optionen){
  const a=anfrageAngaben(order,{...optionen,anzeigePaket:optionen?.paket});
  const kurz=[a.fahrzeug,a.baujahr,a.ziel,a.paket,a.preis].filter(Boolean).join(' · ')||'Noch ohne Angaben';
  return `<details class="inquiry-card inquiry-short"><summary><span>Kundenanfrage</span><small>${esc(kurz)}</small></summary>${tabelle(order,optionen)}</details>`;
}

const ART={paket:'Paket',enthalten:'Enthalten',zusatz:'Zusatz',abholung:'Hol- und Bringservice'};
/** Leistungen mit enthalten, Zusatz, Preis und Gesamtpreis. `umfang` sind die Punkte des gewählten Pakets aus dem Katalog. */
export function leistungenHTML(order,{umfang=[]}={}){
  const u=leistungsUebersicht(order);
  if(!u.zeilen.length)return '<section class="service-card" aria-labelledby="service-title"><h3 id="service-title">Leistungen</h3><p class="hint">Noch keine Leistung gewählt.</p></section>';
  const preis=zeile=>zeile.art==='enthalten'?'Enthalten':zeile.preis?esc(zeile.preis):zeile.cent!==null&&!zeile.offen?geld(zeile.cent):'Noch offen';
  const gesamt=u.gesamtText&&u.herkunft==='Laut Konfigurator'?esc(u.gesamtText):u.gesamtCent!==null?geld(u.gesamtCent):esc(u.gesamtText);
  return `<section class="service-card" aria-labelledby="service-title"><div class="inquiry-head"><h3 id="service-title">Leistungen</h3><small>${esc(u.herkunft)}</small></div>
    <table class="service-table"><thead class="sr-only"><tr><th scope="col">Leistung</th><th scope="col">Preis</th></tr></thead><tbody>${u.zeilen.map(zeile=>`<tr data-art="${zeile.art}"${zeile.offen?' data-open="true"':''}><th scope="row">${esc(zeile.name)}${ART[zeile.art]&&zeile.name!==ART[zeile.art]?`<span class="service-kind">${ART[zeile.art]}</span>`:''}${klein(zeile.hinweis&&zeile.art!=='enthalten'?esc(zeile.hinweis):'')}</th><td>${preis(zeile)}</td></tr>`).join('')}${u.rabattCent?`<tr data-art="rabatt"><th scope="row">Rabatt</th><td>−${geld(Math.abs(u.rabattCent))}</td></tr>`:''}</tbody>
    <tfoot><tr><th scope="row">Gesamtpreis${u.gesamtText&&u.gesamtCent!==null&&u.herkunft!=='Laut Konfigurator'?klein(esc(u.gesamtText)):''}</th><td>${gesamt}</td></tr></tfoot></table>
    ${umfang.length?`<details class="service-scope"><summary>Im Paket enthalten (${umfang.length})</summary><ul>${umfang.map(item=>`<li>${esc(item)}</li>`).join('')}</ul></details>`:''}
    ${u.partner.length?`<p class="hint">Partnerleistung auf Anfrage, nicht im Preis: ${esc(u.partner.join(', '))}</p>`:''}${abgewaehlt(order)}</section>`;
}
function abgewaehlt(order){
  const {abgewaehlt:liste}=anfrageAngaben(order);
  return liste.length?`<p class="hint">Vom Kunden abgewählt: ${esc(liste.join(', '))}</p>`:'';
}
