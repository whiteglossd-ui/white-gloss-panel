// Kundenanfrage als Tabelle, Leistungen mit Gesamtpreis und die Preisbeschriftung (Gesamtauftrag vom 26.12.2026).
// Die Texte unten hat `anfrageText` der Webseite erzeugt, Namen und Kontaktdaten sind erfunden.
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {normalizeSource} from '../src/domain.mjs';
import {assessmentSeed,linePriceLabel} from '../src/assessment.mjs';
import {anfrageAngaben,centAusText,leistungsUebersicht,leseKonfigurator} from '../src/anfrage-angaben.mjs';
import {anfrageHTML,anfrageKurzHTML,fehltHTML,leistungenHTML} from '../dist/client/anfrage-ansicht.js';

const ASTRA=`Anfrage aus dem Preis-Konfigurator
Fahrzeug: Opel Astra Sports Tourer, Baujahr 2023, SUV-Limousine
Ausführung: Astra Sports Tourer (Kombi)
Zustand: Innenraum Leicht, Sitzbezug Stoff, Sitze Ohne Flecken, Tierhaare Mittel, Geruch Keiner, Dachhimmel Sauber, Außen Leicht, Lack Gut erhalten
Ziel: Mehr Glanz
Paket: Signature (empfohlen)
Preis laut Konfigurator: ab 629 €
Leistungen: Signature 469 €; Tierhaare: Mittel 60 €; Motorraumreinigung ab 100 €
Hol- und Bringservice: Freudenstadt (kostenlos)
Nachricht: Bitte vormittags.
Ziel: egal`;
const OFFEN=`Anfrage aus dem Preis-Konfigurator
Fahrzeug: Opel Astra, Baujahr 2023, Kompakt
Ausführung: nicht angegeben (Astra oder Astra Sports Tourer), bitte nachfragen
Zustand: Innenraum Leicht, Sitzbezug Stoff, Sitze Ohne Flecken, Tierhaare Keine, Geruch Keiner, Dachhimmel Sauber, Außen Leicht, Lack Gut erhalten
Ziel: Sauber für den Alltag
Paket: Classic (empfohlen)
Preis laut Konfigurator: 169 €
Leistungen: Classic 169 €
Selbst bringen: Horb am Neckar`;
const ELFER=`Anfrage aus dem Preis-Konfigurator
Fahrzeug: Porsche 911, Baujahr 2020, Luxusauto oder Luxus-Sportwagen
Zustand: Innenraum Leicht, Sitzbezug Stoff, Sitze Ohne Flecken, Tierhaare Keine, Geruch Keiner, Dachhimmel Sauber, Außen Leicht, Lack Gut erhalten
Ziel: Rundum wie neu
Paket: Ceramic High End (empfohlen)
Preis laut Konfigurator: Preis nach Begutachtung
Bitte zurückrufen und den Preis nach der Begutachtung nennen.
Leistungen: Ceramic High End
Partnerleistungen auf Anfrage: Dellenentfernung
Hol- und Bringservice: 78628 Rottweil, Preis nach Entfernung (nicht im Preis enthalten)`;
const basis={id:1,intake_version:1,request_kind:'konfigurator',customer_name:'Erika Muster',email:'erika@example.invalid',phone:'0152 0000000',preferred_date:'2027-01-20'};
const auftrag=(note,over={},order={})=>({id:'a',wg:'WG-1',status:'Preise prüfen',source:normalizeSource({...basis,note,...over}),...order});
const astra=(order)=>auftrag(ASTRA,{vehicle:'Opel Astra Sports Tourer',package_id:'signature',class_id:'mittelklasse',extra_ids:['tierhaare','motorraum'],city_slug:'freudenstadt',total_cents:62900,pickup_requested:true},order);
const offen=()=>auftrag(OFFEN,{vehicle:'Opel Astra',package_id:'classic',class_id:'kompakt',total_cents:16900});
const elfer=()=>auftrag(ELFER,{vehicle:'Porsche 911',package_id:'high_end',class_id:'luxus',total_cents:0,pickup_requested:true});
const fehlt=(order,optionen)=>anfrageAngaben(order,optionen).fehlt.map(item=>item.text);
const seite=html=>new JSDOM('<main>'+html+'</main>').window.document;
const zelle=(doc,name)=>[...doc.querySelectorAll('.inquiry-table tr')].find(row=>row.querySelector('th').textContent===name)?.querySelector('td');

test('Konfigurator-Zeilen werden gelesen, die Nachricht des Kunden zählt nie als Angabe',()=>{
  const k=leseKonfigurator(ASTRA);
  assert.deepEqual([k.fahrzeug,k.baujahr,k.groesse,k.variante,k.ziel,k.paket,k.empfohlen,k.preis],['Opel Astra Sports Tourer','2023','SUV-Limousine','Astra Sports Tourer (Kombi)','Mehr Glanz','Signature',true,'ab 629 €']);
  assert.equal(k.nachricht,'Bitte vormittags.\nZiel: egal');
  assert.deepEqual(k.zustand.at(-1),['Lack','Gut erhalten']);assert.equal(k.zustand.length,8);
  assert.deepEqual(k.leistungen.map(item=>[item.name,item.preis,item.art]),[['Signature','469 €','paket'],['Tierhaare: Mittel','60 €','zusatz'],['Motorraumreinigung','ab 100 €','zusatz']]);
  assert.equal(leseKonfigurator('Hallo, was kostet es?'),null);assert.equal(leseKonfigurator(undefined),null);
  assert.equal(leseKonfigurator(OFFEN).varianteOffen,'Astra oder Astra Sports Tourer');assert.equal(leseKonfigurator(OFFEN).bringen,'Horb am Neckar');
  const anders=leseKonfigurator(ASTRA.replace('Signature (empfohlen)','Classic (empfohlen war Signature)'));assert.deepEqual([anders.paket,anders.empfohlen,anders.empfohlenWar],['Classic',false,'Signature']);
  // Zeilen, die das Panel an die Nachricht anhängt, stammen nicht vom Kunden.
  assert.equal(leseKonfigurator(ASTRA+'\n\nFotos: 3 hochgeladen (nicht öffentlich verlinkt)').nachricht,'Bitte vormittags.\nZiel: egal');
});
test('Beträge aus dem Text',()=>{for(const [text,cent] of [['469 €',46900],['ab 1.199 €',119900],['Richtwert 1.859 €',185900],['49,50 €',4950],['−20 €',-2000],['Preis nach Begutachtung',null],['',null]])assert.equal(centAusText(text),cent,text);});

test('Fehlende Angaben: nur was für den nächsten Schritt gebraucht wird',()=>{
  assert.deepEqual(fehlt(astra(),{abholung:true}),['Abholadresse']);assert.deepEqual(fehlt(astra(),{abholung:true,fotos:0}),['Abholadresse','Fotos']);
  assert.deepEqual(fehlt(astra({appointment:{start:'2027-01-20T08:00:00Z',location:'Musterweg 1, Freudenstadt'}}),{abholung:true}),[]);
  assert.deepEqual(fehlt(offen()),['Variante']);
  assert.deepEqual(fehlt({id:'x',status:'Preise prüfen',source:{}}),['Fahrzeug','Baujahr','Leistung','Telefon oder E-Mail','Wunschtermin']);
  assert.deepEqual(fehlt({id:'x',status:'Erledigt',source:{}},{fotos:0}),[],'abgeschlossene Aufträge mahnen nichts an');
  assert.equal(fehltHTML(astra({appointment:{location:'Musterweg 1'}}),{abholung:true}),'');
  assert.match(fehltHTML(offen()),/Fehlt noch<\/span> Variante/);
});

test('Tabelle: Kategorie links, Angabe rechts, in der Reihenfolge des Auftrags',()=>{
  const doc=seite(anfrageHTML(astra(),{abholung:true,paket:'White-Gloss Signature',ort:'Freudenstadt',termin:'20.01.2027 · Wunsch'}));
  assert.deepEqual([...doc.querySelectorAll('.inquiry-table th')].map(item=>item.textContent),['Fahrzeug','Baujahr','Variante','Zustand','Ziel','Paket','Preis','Hol- und Bringservice','Termin','Kontakt','Fotos','Hinweise']);
  assert.equal(zelle(doc,'Baujahr').textContent,'2023');assert.match(zelle(doc,'Paket').textContent,/^White-Gloss SignatureEmpfehlung des Konfigurators$/);assert.match(zelle(doc,'Preis').textContent,/^ab 629 €Laut Konfigurator$/);
  assert.equal(zelle(doc,'Hol- und Bringservice').textContent,'Adresse fehltJaFreudenstadt (kostenlos)');assert.equal(zelle(doc,'Hol- und Bringservice').parentElement.dataset.missing,'true');
  assert.equal(zelle(doc,'Hinweise').textContent,'Bitte vormittags.\nZiel: egal');assert.equal(doc.querySelectorAll('.inquiry-state li').length,8);
  assert.match(zelle(seite(anfrageHTML(offen())),'Variante').textContent,/^Fehlt nochAstra oder Astra Sports Tourer, bitte nachfragenGröße: Kompakt$/);
  assert.match(zelle(seite(anfrageHTML(elfer(),{abholung:true})),'Preis').textContent,/Preis nach BegutachtungLaut KonfiguratorKunde bittet um Rückruf/);
  const kurz=seite(anfrageKurzHTML(astra(),{paket:'White-Gloss Signature'}));assert.equal(kurz.querySelector('summary small').textContent,'Opel Astra Sports Tourer · 2023 · Mehr Glanz · White-Gloss Signature · ab 629 €');assert.equal(kurz.querySelector('details').open,false);
});
test('Eingaben des Kunden bleiben Text',()=>{
  const boese=auftrag(ASTRA.replace('Bitte vormittags.','<img src=x onerror=alert(1)>').replace('Mehr Glanz','<b>Glanz</b>'),{customer_name:'<script>x</script>',vehicle:'<i>Astra</i>',address:'"><svg onload=1>',pickup_requested:true});
  for(const html of [anfrageHTML(boese,{abholung:true}),anfrageKurzHTML(boese),leistungenHTML(boese)]){const doc=seite(html);assert.equal(doc.querySelectorAll('script,img,svg,i,b').length,0);assert.doesNotMatch(html,/<script>|<svg|<img/);}
});

test('Leistungen: Anfrage, Entwurf und Angebot mit enthalten, Zusatz, Preis und Gesamtpreis',()=>{
  const anfrage=leistungsUebersicht(astra());
  assert.deepEqual([anfrage.herkunft,anfrage.gesamtCent,anfrage.gesamtText],['Laut Konfigurator',62900,'ab 629 €']);
  assert.deepEqual(anfrage.zeilen.at(-1),{name:'Hol- und Bringservice',hinweis:'Freudenstadt',art:'abholung',cent:null,preis:'kostenlos',offen:false});
  const lines=[{id:'package',kind:'package',title:'White-Gloss Signature',description:'',amountCents:46900},{id:'e1',kind:'extra',title:'Tierhaare',description:'Im Gesamtpreis laut Konfigurator enthalten',amountCents:0},{id:'e2',kind:'extra',title:'Dellenentfernung',description:'Nicht in der Summe · Preis nach Prüfung',amountCents:0},{id:'pickup',kind:'pickup',title:'Abholung und Rückbringung',description:'Rottweil',amountCents:0,priceOpen:true}];
  const entwurf=leistungsUebersicht(astra({assessment:{lines,totalCents:44900,discountCents:2000}}));
  assert.equal(entwurf.herkunft,'Gespeicherter Entwurf');assert.equal(entwurf.gesamtText,'Einzelne Preise sind noch offen');assert.deepEqual(entwurf.zeilen.map(zeile=>[zeile.art,zeile.offen]),[['paket',false],['enthalten',false],['zusatz',true],['abholung',true]]);
  assert.equal(leistungsUebersicht(astra({offer:{lines:lines.slice(0,1),totalCents:46900}})).herkunft,'Freigegebenes Angebot');assert.equal(leistungsUebersicht(astra({offer:{lines:lines.slice(0,1),totalCents:46900},acceptance:{}})).herkunft,'Angenommenes Angebot');
  const doc=seite(leistungenHTML(astra(),{umfang:['Handwäsche','Politur']}));
  assert.equal(doc.querySelector('tfoot td').textContent,'ab 629 €');assert.match(doc.querySelector('.service-scope').textContent,/Im Paket enthalten \(2\)/);
  assert.match(leistungenHTML(elfer()),/Partnerleistung auf Anfrage, nicht im Preis: Dellenentfernung/);assert.match(leistungenHTML({id:'x',status:'Preise prüfen',source:{}}),/Noch keine Leistung gewählt/);
});
test('Null Euro steht nie nackt im Angebot',()=>{
  const format=cent=>'#'+cent,label=line=>linePriceLabel({kind:'extra',description:'',amountCents:0,...line},format);
  assert.equal(label({amountCents:6000,description:'Im Gesamtpreis enthalten'}),'#6000');assert.equal(label({description:'Im Gesamtpreis laut Konfigurator enthalten'}),'Enthalten');
  assert.equal(label({kind:'pickup'}),'Kostenlos');assert.equal(label({kind:'pickup',priceOpen:true}),'Preis offen');
  assert.equal(label({description:'Nicht in der Summe · Preis nach Prüfung'}),'Nach Prüfung');assert.equal(label({kind:'package',description:'Preis nach Prüfung des Fahrzeugs'}),'Nach Prüfung');
  assert.equal(label({description:'Nicht enthalten: Leder'}),'#0','eine eigene Beschreibung wird nicht umgedeutet');
  // Der Ort der Abholung steht mit Namen im Angebot, nicht als Kürzel.
  assert.equal(assessmentSeed(astra().source).lines.find(line=>line.kind==='pickup').description,'Freudenstadt');
});
