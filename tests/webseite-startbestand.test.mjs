// Startbestand der Webseite im Datenkern: Lars bearbeitet die heutigen Texte, statt sie neu zu tippen.
// Unbearbeitet ändert er auf der Webseite nichts, und er steht Lars nie beim Speichern oder Veröffentlichen im Weg.
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {cities} from '../src/catalog.mjs';
import {PanelDatabase} from '../server/storage.mjs';
import {applyDatenkernSchema,seedDatenkern,seedKonfiguratorTexte,seedWebseite,createEntry,updateEntry,moveToTrash,revertEntry,publishRelease,loadDraftRelease,loadReleaseCheck,loadPublishedRelease} from '../src/datenkern.mjs';
import {checkPublicText,textProblems} from '../src/datenkern-inhalte.mjs';
import {markenKurz,markenLang} from '../src/preismarken.mjs';
import {WEBSEITE_STARTBESTAND,webseiteStartzeilen} from '../src/webseite-startbestand.mjs';
import {fassungInhalte,wieAufDerWebseite} from '../server/website-inhalte.mjs';
import {handleDatenkernApi} from '../server/datenkern-api.mjs';
import {ownerAuth} from '../server/datenkern-rechte.mjs';
import {createDatenkernClient,mountDatenkernUi,releaseDiff} from '../src/datenkern-ui.mjs';

const NOW='2026-12-23T01:00:00.000Z',LARS={actor:'lars',actorKind:'betreiber'},ORIGIN='https://panel.example.invalid';
async function bestand(t,{vorher}={}){
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:NOW});await seedKonfiguratorTexte(db,{now:NOW});
  await vorher?.(db);
  const ergebnis=await seedWebseite(db,{now:NOW});
  return {db,ergebnis,row:(table,id)=>db.sql.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id)};
}
const publish=async db=>{const check=await loadReleaseCheck(db);await publishRelease(db,{...LARS,expectedRevision:check.basisFreigabe,expectedHash:check.pruefsumme});};
const geaendert=release=>{const i=fassungInhalte(release);return ['leistungen','seiten','bausteine','ortsseiten','faq'].flatMap(teil=>i[teil].filter(item=>item.geaendert).map(item=>teil+':'+item.id));};

test('Alle heutigen Texte liegen bearbeitbar im Panel, zweiter Start legt nichts doppelt an',async t=>{
  const {db,ergebnis}=await bestand(t);
  assert.deepEqual(ergebnis,{angelegt:webseiteStartzeilen().length});
  assert.deepEqual([WEBSEITE_STARTBESTAND.leistungen,WEBSEITE_STARTBESTAND.seiten,WEBSEITE_STARTBESTAND.ortsseiten,WEBSEITE_STARTBESTAND.faq].map(list=>list.length),[7,18,22,111]);
  assert.deepEqual(await seedWebseite(db,{now:NOW}),{angelegt:0});
  await loadDraftRelease(db,{scope:'vorschau'});
});

test('Unbearbeitet meldet der Vertrag nichts als geändert; eine Änderung meldet genau diesen Eintrag',async t=>{
  const {db}=await bestand(t);
  await publish(db);assert.deepEqual(geaendert(await loadPublishedRelease(db)),[]);
  await updateEntry(db,{table:'dk_services',id:'fahrzeugaufbereitung',version:1,changes:{summary:'Neue Einleitung für die Fahrzeugaufbereitung in Horb.'},...LARS});
  assert.deepEqual(geaendert(await loadPublishedRelease(db)),[],'gespeichert, aber noch nicht veröffentlicht');
  await publish(db);assert.deepEqual(geaendert(await loadPublishedRelease(db)),['leistungen:fahrzeugaufbereitung']);
  const leistung=fassungInhalte(await loadPublishedRelease(db)).leistungen.find(item=>item.id==='fahrzeugaufbereitung');
  assert.equal(leistung.seo.title,WEBSEITE_STARTBESTAND.leistungen.find(item=>item.id==='fahrzeugaufbereitung').seo.title,'Platzhalter in der vereinbarten Schreibweise');
  await revertEntry(db,{table:'dk_services',id:'fahrzeugaufbereitung',version:2,toVersion:1,...LARS});
  await publish(db);assert.deepEqual(geaendert(await loadPublishedRelease(db)),[],'zurückgesetzt gilt wieder als unbearbeitet');
});

test('Veröffentlichen zeigt nur echte Änderungen, nicht die 152 unveränderten Texte',async t=>{
  const {db}=await bestand(t),bereiche=check=>releaseDiff(check.basisStand,check.stand,wieAufDerWebseite(check.stand,check.basisStand)).map(part=>part.label);
  const erst=await loadReleaseCheck(db);
  for(const label of ['Leistungen','Ortsseiten','FAQ'])assert.ok(!bereiche(erst).includes(label),label);
  await publish(db);
  await updateEntry(db,{table:'dk_faq',id:WEBSEITE_STARTBESTAND.faq[0].id,version:1,changes:{answer:'Den Preis nennen wir dir nach der Begutachtung.'},...LARS});
  assert.deepEqual(bereiche(await loadReleaseCheck(db)),['FAQ']);
  await publish(db);
  await moveToTrash(db,{table:'dk_faq',id:WEBSEITE_STARTBESTAND.faq[0].id,version:2,...LARS});
  assert.deepEqual(bereiche(await loadReleaseCheck(db)),['FAQ'],'ein bearbeiteter Eintrag im Papierkorb bleibt sichtbar: dort gilt dann wieder der ursprüngliche Text');
});

test('Google-Texte zählen mit eingesetztem Preis, gespeichert und angezeigt wird sauber umgewandelt',async t=>{
  const {db,row}=await bestand(t);
  assert.equal(markenKurz('ab {preis:ceramic}').length,'ab 599 €'.length);assert.equal(markenLang(markenKurz('{preis:classic} {preis:signature} {preis:ceramic} {preis:high_end}')),'{preis:classic} {preis:signature} {preis:ceramic} {preis:high_end}');assert.equal(markenLang(markenKurz('{preis:leasing}')),'{preis:signature}','das Leasing-Paket ist seit 24.12.2026 Signature');
  const lang='Fahrzeugaufbereitung Horb am Neckar ab {preis:classic} mit Abholung';
  assert.ok(lang.length>65&&markenKurz(lang).length<=65);
  await updateEntry(db,{table:'dk_services',id:'innenraumreinigung',version:1,changes:{seo_title:lang},...LARS});
  assert.match(row('dk_services','innenraumreinigung').seo_title,/\{p:c\}/);
  const api=path=>handleDatenkernApi(new Request(ORIGIN+path),{db,auth:ownerAuth(),origin:ORIGIN}).then(async response=>JSON.stringify(await response.json()));
  for(const path of ['/api/datenkern/eintraege/dk_services','/api/datenkern/protokoll?entity=dk_services&id=innenraumreinigung','/api/datenkern/vorschau']){
    const text=await api(path);assert.ok(text.includes(lang),path);assert.ok(!/\{p:[cskl]\}/.test(text),path+': keine interne Schreibweise');
  }
  await assert.rejects(updateEntry(db,{table:'dk_services',id:'innenraumreinigung',version:2,changes:{seo_title:lang+' und Rückgabe'},...LARS}),/15–65 Zeichen/);
});

test('Heutiger Text darf bleiben, jede neue Fassung prüft der Faktenwächter',async t=>{
  const {db}=await bestand(t),startseite=WEBSEITE_STARTBESTAND.seiten.find(item=>item.id==='startseite');
  assert.ok(checkPublicText(startseite.seo.description).length>0,'enthält heute die Sternezahl');assert.deepEqual(textProblems(startseite.seo.description),[]);
  await updateEntry(db,{table:'dk_contents',id:'startseite',version:1,changes:{body:'Fahrzeugaufbereitung in Horb mit Hol- und Bringservice.'},...LARS});
  await assert.rejects(updateEntry(db,{table:'dk_contents',id:'startseite',version:2,changes:{seo_description:startseite.seo.description.replace('4,9','5,0')},...LARS}),/Bewertungen/);
  await assert.rejects(updateEntry(db,{table:'dk_contents',id:'startseite',version:2,changes:{body:'Classic kostet bei uns 149 €.'},...LARS}),/Preise nicht im Freitext/);
});

test('Eigene Einträge gewinnen: gleiche Kennung, Adresse oder gleicher Suchbegriff wird nie überschrieben',async t=>{
  const seo={path:'/galerie',seo_title:'Galerie der Fahrzeugaufbereitung',seo_description:'Bilder unserer Arbeiten an Lack, Innenraum und Felgen aus der Werkstatt.',schema_type:'WebPage',focus_keyword:'galerie werkstatt'};
  const {db,ergebnis,row}=await bestand(t,{vorher:async db=>{
    await createEntry(db,{table:'dk_contents',values:{id:'meine-galerie',kind:'seite',title:'Galerie',body:'Mein eigener Text.',...seo},...LARS});
    await createEntry(db,{table:'dk_faq',values:{id:WEBSEITE_STARTBESTAND.faq[0].id,question:'Meine eigene Frage?',answer:'Meine eigene Antwort.'},...LARS});
  }});
  assert.deepEqual(ergebnis,{angelegt:webseiteStartzeilen().length-2});
  assert.equal(row('dk_contents','galerie'),undefined);assert.equal(row('dk_contents','meine-galerie').body,'Mein eigener Text.');
  assert.equal(row('dk_faq',WEBSEITE_STARTBESTAND.faq[0].id).answer,'Meine eigene Antwort.');
});

test('Oberfläche: Fragen je Seite, Suche, ehrlicher Hinweis im Papierkorb, keine Fotowahl an Seiten',async t=>{
  const {db}=await bestand(t),dom=new JSDOM('<!doctype html><div id="root"></div>'),root=dom.window.document.getElementById('root');
  const ui=mountDatenkernUi(root,{client:createDatenkernClient((url,init={})=>handleDatenkernApi(new Request(new URL(url,ORIGIN),{...init,headers:{...init.headers,origin:ORIGIN}}),{db,auth:ownerAuth(),origin:ORIGIN})),role:'betreiber'});
  t.after(()=>ui.destroy());await ui.idle();
  const click=async selector=>{const node=root.querySelector(selector);assert.ok(node,selector);node.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true,cancelable:true}));await ui.idle();};
  await click('[data-section="faq"]');
  const gruppen=[...root.querySelectorAll('[data-gruppe]')];
  assert.ok(gruppen.length>5&&gruppen.every(gruppe=>!gruppe.open),'je Seite zugeklappt');
  assert.ok(gruppen.some(gruppe=>/Häufige Fragen/.test(gruppe.textContent)));
  const suche=root.querySelector('[data-suche="dk_faq"]');suche.value='vollfolierung';suche.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  const treffer=root.querySelectorAll('[data-row]');assert.ok(treffer.length>0&&treffer.length<20);assert.equal(root.querySelector('[data-suche="dk_faq"]'),suche,'Eingabefeld bleibt stehen');
  await click('[data-row] [data-action="papierkorb"]');assert.match(root.querySelector('[data-dialog]').textContent,/fest eingebaut/);await click('[data-dialog] [data-action="dialog-abbrechen"],[data-dialog] [data-action="abbrechen-dialog"],[data-dialog] .actions button:not(.primary)');
  await click('[data-section="bearbeiten"]');await click('[data-entry="dk_services:fahrzeugaufbereitung"]');
  assert.equal(root.querySelector('[data-action="editor-foto-waehlen"]'),null);assert.match(root.querySelector('[data-form="editor"]').textContent,/Fotos der Webseite/);
});

test('Hol- und Bringservice (Lars, 23.12.2026): 9 Orte kostenlos, sonst Preis nach Entfernung ab Horb, nirgends ein fester Aufschlag',async t=>{
  const neun=['alpirsbach','dornstetten','empfingen','freudenstadt','horb-am-neckar','lossburg','schopfloch','sulz-am-neckar','voehringen'];
  const {db}=await bestand(t),{pickup}=await loadDraftRelease(db,{scope:'vorschau'});
  assert.deepEqual(pickup.places.filter(place=>place.pickupMode==='kostenlos').map(place=>place.id).sort(),neun);
  assert.deepEqual(cities.filter(city=>city.freePickup).map(city=>city.slug).sort(),neun);
  // Alle Texte im Panel, auch Entwürfe: kein „ab … km“, kein „zzgl.“, kein Eurobetrag zusammen mit der Abholung.
  const texte=['dk_services','dk_contents','dk_faq','dk_location_pages','dk_places','dk_settings'].flatMap(table=>db.sql.prepare(`SELECT * FROM ${table}`).all()
    .flatMap(row=>Object.values(row).filter(value=>typeof value==='string')));
  assert.ok(texte.length>500);
  for(const text of texte){
    assert.doesNotMatch(text,/\bab\s*\d+\s*(?:km|kilometer)|(?:zzgl\.?|zuzüglich)\s*\d|(?:€|euro)\s*(?:pro|je|\/)\s*(?:km|kilometer)/i);
    for(const satz of text.split(/(?<=[.!?])\s+/))if(/abhol|bringservice|anfahrt/i.test(satz))assert.doesNotMatch(satz,/\d\s*(?:€|euro\b)/i,satz);
  }
  const seiten=WEBSEITE_STARTBESTAND.ortsseiten;
  for(const ort of seiten.filter(item=>!neun.includes(item.id)))assert.match(ort.seo.description,/Preis nach Entfernung ab Horb am Neckar, kein Festpreis/,ort.id);
  for(const ort of seiten.filter(item=>neun.includes(item.id)))assert.match(ort.seo.description,/Hol- und Bringservice: kostenlos/,ort.id);
  // Ein fester Aufschlag lässt sich auch nicht eintragen: weder als Regel noch als Text.
  await assert.rejects(updateEntry(db,{table:'dk_settings',id:'abholung_sonst',version:1,changes:{value:'ab_20_km_20_eur'},...LARS}));
  await assert.rejects(updateEntry(db,{table:'dk_contents',id:'abholservice',version:1,changes:{body:'Wir holen dein Auto ab. Ab 20 km zzgl. 20 €.'},...LARS}),error=>error.status===422);
  // Der Vergleich vor dem Veröffentlichen zeigt die Regel im Klartext, nicht die Kennung.
  const regeln=releaseDiff(null,{pickup}).find(teil=>teil.label==='Abholregeln');
  assert.match(JSON.stringify(regeln),/Alle anderen Orte.*Preis nach Entfernung ab Horb, kein Festpreis/);
  assert.doesNotMatch(JSON.stringify(regeln),/nach_pruefung/);
});
