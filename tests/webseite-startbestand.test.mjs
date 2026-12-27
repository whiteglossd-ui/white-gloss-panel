// Startbestand der Webseite im Datenkern: Lars bearbeitet die heutigen Texte, statt sie neu zu tippen.
// Unbearbeitet ändert er auf der Webseite nichts, und er steht Lars nie beim Speichern oder Veröffentlichen im Weg.
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {cities} from '../src/catalog.mjs';
import {PanelDatabase} from '../server/storage.mjs';
import {DATENKERN_TABLES,aktualisiereKonfigurator,applyDatenkernSchema,seedDatenkern,seedKonfigurator,seedKonfiguratorTexte,seedWebseite,createEntry,updateEntry,moveToTrash,revertEntry,publishRelease,loadDraftRelease,loadReleaseCheck,loadPublishedRelease} from '../src/datenkern.mjs';
import {checkPublicText,textProblems} from '../src/datenkern-inhalte.mjs';
import {MARKEN_SPALTEN,markenKurz,markenLang} from '../src/preismarken.mjs';
import {WEBSEITE_FRUEHER,WEBSEITE_STARTBESTAND,webseiteStartzeilen} from '../src/webseite-startbestand.mjs';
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
  assert.deepEqual([WEBSEITE_STARTBESTAND.leistungen,WEBSEITE_STARTBESTAND.seiten,WEBSEITE_STARTBESTAND.ortsseiten,WEBSEITE_STARTBESTAND.faq].map(list=>list.length),[7,21,22,111]);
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

test('Hol- und Bringservice (Lars, 26.12.2026): 18 Orte kostenlos, sonst Preis nach Entfernung ab Horb, nirgends ein fester Aufschlag',async t=>{
  const frei=['alpirsbach','bad-rippoldsau-schapbach','baiersbronn','dornstetten','empfingen','eutingen-im-gaeu','freudenstadt','glatten','groembach','horb-am-neckar','lossburg','pfalzgrafenweiler','schopfloch','seewald','sulz-am-neckar','voehringen','waldachtal','woernersberg'];
  const {db}=await bestand(t),{pickup}=await loadDraftRelease(db,{scope:'vorschau'});
  assert.deepEqual(pickup.places.filter(place=>place.pickupMode==='kostenlos').map(place=>place.id).sort(),frei);
  assert.deepEqual(cities.filter(city=>city.freePickup).map(city=>city.slug).sort(),frei);
  // Alle Texte im Panel, auch Entwürfe: kein „ab … km“, kein „zzgl.“, kein Eurobetrag zusammen mit der Abholung.
  const texte=['dk_services','dk_contents','dk_faq','dk_location_pages','dk_places','dk_settings'].flatMap(table=>db.sql.prepare(`SELECT * FROM ${table}`).all()
    .flatMap(row=>Object.values(row).filter(value=>typeof value==='string')));
  assert.ok(texte.length>500);
  for(const text of texte){
    assert.doesNotMatch(text,/\bab\s*\d+\s*(?:km|kilometer)|(?:zzgl\.?|zuzüglich)\s*\d|(?:€|euro)\s*(?:pro|je|\/)\s*(?:km|kilometer)/i);
    for(const satz of text.split(/(?<=[.!?])\s+/))if(/abhol|bringservice|anfahrt/i.test(satz))assert.doesNotMatch(satz,/\d\s*(?:€|euro\b)/i,satz);
  }
  const seiten=WEBSEITE_STARTBESTAND.ortsseiten;
  for(const ort of seiten.filter(item=>!frei.includes(item.id)))assert.match(ort.seo.description,/Preis nach Entfernung ab Horb am Neckar, kein Festpreis/,ort.id);
  for(const ort of seiten.filter(item=>frei.includes(item.id)))assert.match(ort.seo.description,/Hol- und Bringservice: ab Signature kostenlos/,ort.id);
  // Ein fester Aufschlag lässt sich auch nicht eintragen: weder als Regel noch als Text.
  await assert.rejects(updateEntry(db,{table:'dk_settings',id:'abholung_sonst',version:1,changes:{value:'ab_20_km_20_eur'},...LARS}));
  await assert.rejects(updateEntry(db,{table:'dk_contents',id:'abholservice',version:1,changes:{body:'Wir holen dein Auto ab. Ab 20 km zzgl. 20 €.'},...LARS}),error=>error.status===422);
  // Der Vergleich vor dem Veröffentlichen zeigt die Regel im Klartext, nicht die Kennung.
  const regeln=releaseDiff(null,{pickup}).find(teil=>teil.label==='Abholregeln');
  assert.match(JSON.stringify(regeln),/Alle anderen Orte.*Preis nach Entfernung ab Horb, kein Festpreis/);
  assert.doesNotMatch(JSON.stringify(regeln),/nach_pruefung/);
});

test('Abholung (Lars, 24.12.2026): kein vorbelegter Text verspricht sie ohne „ab Signature“ kostenlos',()=>{
  const saetze=[];
  const sammeln=(value,wo)=>{if(typeof value==='string')saetze.push([wo,value]);else if(value&&typeof value==='object')for(const [key,item] of Object.entries(value))sammeln(item,wo+'/'+(item?.id??key));};
  for(const teil of ['leistungen','seiten','ortsseiten','faq'])sammeln(WEBSEITE_STARTBESTAND[teil],teil);
  // Keramik und Leasingrückgabe gehören zu Ceramic und Signature, dort ist die Abholung dabei.
  const paketKlar=/keramik|leasing/;let gefunden=0;
  for(const [wo,text] of saetze){
    assert.doesNotMatch(text,/gratis|Abholung inklusive/i,wo);
    if(!/kostenlos/.test(text)||!/abhol|holen|bringservice/i.test(text))continue;
    gefunden+=1;if(!paketKlar.test(wo))assert.match(text,/Signature/,wo+': '+text);
  }
  // In der Google-Suche fehlt dieser Zusammenhang, deshalb steht es in jeder Beschreibung dabei.
  for(const [wo,text] of saetze)if(wo.endsWith('/seo/description')&&/kostenlos/.test(text)&&/abhol|holen|bringservice/i.test(text))assert.match(text,/Signature/,wo+': '+text);
  assert.ok(gefunden>25,String(gefunden));
});

/** Texte im Panel vor dem Abgleich: vom System angelegt, wie sie seit dem 23.12.2026 in der Datenbank stehen. */
const SPALTE={'leistungen':{table:'dk_services'},'seiten':{table:'dk_contents'},'ortsseiten':{table:'dk_location_pages'},'faq':{table:'dk_faq',antwort:'answer',frage:'question'}};
const SEO={'seo.title':'seo_title','seo.description':'seo_description'};
async function altbestand(t){
  const alt=new Map();
  for(const [teil,eintraege] of Object.entries(WEBSEITE_FRUEHER))for(const [id,felder] of Object.entries(eintraege))for(const [feld,texte] of Object.entries(felder)){
    const key=SPALTE[teil].table+':'+id;alt.set(key,{...alt.get(key),[SEO[feld]??SPALTE[teil][feld]??feld]:texte.at(-1)});
  }
  const basis=await bestand(t,{vorher:async db=>{
    for(const {table,values} of webseiteStartzeilen()){
      const row={...DATENKERN_TABLES[table].defaults,...values,...alt.get(table+':'+values.id),status:'aktiv',version:1,updated_at:NOW,updated_by:'system:faktenblatt-v10',updated_by_kind:'system'};
      for(const column of MARKEN_SPALTEN)if(row[column])row[column]=markenKurz(row[column]);
      const columns=Object.keys(row);
      db.sql.prepare(`INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')})`).run(...columns.map(column=>row[column]));
    }
  }});
  assert.equal(basis.ergebnis.angelegt,0);await seedKonfigurator(basis.db,{now:NOW});
  return {...basis,anzahl:alt.size};
}

test('Beim Start ziehen unberührte Texte auf den heutigen Stand der Webseite nach, Texte von Lars bleiben',async t=>{
  const {db,row,anzahl}=await altbestand(t),eigener='Wir holen dein Auto in Freudenstadt nach Absprache ab.';
  assert.match(row('dk_location_pages','empfingen').seo_title,/Abholung kostenlos/);
  await updateEntry(db,{table:'dk_location_pages',id:'freudenstadt',version:1,changes:{intro:eigener},...LARS});
  assert.equal((await aktualisiereKonfigurator(db,{now:'2026-12-24T13:00:00.000Z'})).geaendert,anzahl);
  assert.equal(row('dk_location_pages','freudenstadt').intro,eigener);
  assert.match(row('dk_location_pages','freudenstadt').seo_description,/ab Signature kostenlos/);
  for(const {table,values} of webseiteStartzeilen())for(const [column,value] of Object.entries(values)){
    if(values.id==='freudenstadt'&&column==='intro')continue;
    assert.equal(row(table,values.id)[column],MARKEN_SPALTEN.includes(column)?markenKurz(value):value,table+' '+values.id+' '+column);
  }
  assert.deepEqual(await aktualisiereKonfigurator(db,{now:'2026-12-24T14:00:00.000Z'}),{geaendert:0},'zweiter Start ändert nichts');
  await publish(db);assert.deepEqual(geaendert(await loadPublishedRelease(db)),['ortsseiten:freudenstadt']);
});

test('Eine Freigabe von vor dem Abgleich bringt den alten Text nie auf die Webseite zurück',async t=>{
  const {db}=await altbestand(t);
  await publish(db);assert.deepEqual(geaendert(await loadPublishedRelease(db)),[],'unbearbeitet bleibt unbearbeitet');
  await updateEntry(db,{table:'dk_location_pages',id:'freudenstadt',version:1,changes:{intro:'Meine Einleitung für Freudenstadt.'},...LARS});
  await publish(db);
  const release=await loadPublishedRelease(db),ort=fassungInhalte(release).ortsseiten.find(item=>item.id==='freudenstadt');
  assert.deepEqual(geaendert(release),['ortsseiten:freudenstadt']);
  assert.equal(ort.intro,'Meine Einleitung für Freudenstadt.');
  const heute=WEBSEITE_STARTBESTAND.ortsseiten.find(item=>item.id==='freudenstadt');
  assert.equal(ort.body,heute.body);assert.equal(ort.seo.description,heute.seo.description);
});

test('Frühere Fassungen: kein heutiger Text steht dort, jede Kennung gibt es noch',()=>{
  for(const [teil,eintraege] of Object.entries(WEBSEITE_FRUEHER))for(const [id,felder] of Object.entries(eintraege)){
    const heute=WEBSEITE_STARTBESTAND[teil].find(item=>item.id===id);assert.ok(heute,teil+'/'+id);
    for(const [feld,texte] of Object.entries(felder))assert.ok(!texte.includes(feld.startsWith('seo.')?heute.seo[feld.slice(4)]:heute[feld]),teil+'/'+id+'/'+feld);
  }
});
