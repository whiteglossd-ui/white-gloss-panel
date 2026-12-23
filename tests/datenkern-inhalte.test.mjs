// Datenkern Etappe 2B: Leistungen, Inhalte, FAQ, Öffnungszeiten, Ortsseiten, Mediathek und SEO-Felder.
// Gleiche Regeln wie 2A: Version Pflicht, Protokoll per Trigger, Papierkorb, Entwurf → Freigabe, Probe-Laden,
// KI und Mitarbeiter nur Entwürfe, Veröffentlichen nur Betreiber, V10-Gate bleibt zu.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {PanelDatabase} from '../server/storage.mjs';
import {SCHEMA} from '../src/schema.mjs';
import {loadReleaseCheck,DATENKERN_TABLES,V10_LIVE_GATE,applyDatenkernSchema,seedDatenkern,loadDraftRelease,loadPublishedRelease,loadLiveRelease,publishRelease,rollbackRelease,
  createEntry,updateEntry,reorderEntries,revertEntry,moveToTrash,restoreFromTrash,listTrash,listChanges} from '../src/datenkern.mjs';
/** 2E-2K: Prüfsumme ist auch beim Direktaufruf Pflicht (wie der Dialog: frisch geladen). */
const pruefsumme=async(db,toRevision=null)=>(await loadReleaseCheck(db,{toRevision})).pruefsumme;
import {CONTENT_TABLES} from '../src/datenkern-inhalte-schema.mjs';
import {SLOGAN,SITE_ORIGIN,checkPublicText} from '../src/datenkern-inhalte.mjs';

const owner={actor:'betreiber@example.invalid',actorKind:'betreiber'};
const ki={actor:'ki-assistent',actorKind:'ki'};
const staff={actor:'mitarbeiter@example.invalid',actorKind:'mitarbeiter'};
const T=hour=>`2026-12-21T${String(hour).padStart(2,'0')}:00:00.000Z`;
async function fixture(t){
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:T(1)});
  return db;
}
const status=(code,pattern)=>error=>error.status===code&&(!pattern||pattern.test(error.message));
const logCount=async db=>(await db.prepare('SELECT COUNT(*) AS n FROM dk_change_log').first()).n;
const row=async(db,table,id)=>db.prepare(`SELECT * FROM ${table} WHERE id=?`).bind(id).first();

// Testwerte (keine echten Inhalte): nur so viel Text, wie die Prüfregeln verlangen.
const service=(id,values={})=>({id,label:'Keramikversiegelung',summary:'Langzeitschutz für den Lack, vorher mehrstufige Politur.',
  body:'Wir bereiten den Lack in mehreren Stufen vor und versiegeln ihn anschließend.',package_id:'ceramic',media_ids:[],path:'/leistungen/'+id,
  seo_title:'Keramikversiegelung in Horb am Neckar',seo_description:'Keramikversiegelung mit mehrstufiger Politur vorab. Beratung und Termin direkt in Horb am Neckar.',
  canonical_path:null,schema_type:'Service',focus_keyword:'keramikversiegelung horb '+id,llms_summary:null,...values});
const locationPage=(id,values={})=>({id,place_id:'freudenstadt',name:'Freudenstadt',intro:'Fahrzeugaufbereitung mit Hol- und Bringservice in Freudenstadt.',
  body:'Wir holen dein Auto in Freudenstadt ab und bringen es wieder zurück.',media_ids:[],path:'/abholservice/'+id,
  seo_title:'Fahrzeugaufbereitung Freudenstadt mit Abholung',seo_description:'Fahrzeugaufbereitung für Freudenstadt mit Hol- und Bringservice. Ablauf, Leistungen und Termin.',
  canonical_path:null,schema_type:'Service',focus_keyword:'fahrzeugaufbereitung '+id,llms_summary:null,...values});
const page=(id,values={})=>({id,kind:'seite',title:'Häufige Fragen',body:'Antworten auf häufige Fragen zur Fahrzeugaufbereitung.',media_ids:[],path:'/'+id,
  seo_title:'Häufige Fragen zur Fahrzeugaufbereitung',seo_description:'Antworten auf häufige Fragen zu Ablauf, Abholung und Pflege nach der Fahrzeugaufbereitung.',
  canonical_path:null,schema_type:'WebPage',focus_keyword:'fragen '+id,llms_summary:null,...values});
const faq=(id,values={})=>({id,question:'Wie lange dauert eine Keramikversiegelung?',answer:'Das hängt vom Zustand ab. Wir sagen es dir nach der Prüfung.',shown_on:[],...values});
const media=(id,values={})=>({id,file_name:id+'.jpg',mime:'image/jpeg',width:640,height:480,byte_size:1234,sha256:id.padEnd(64,'0').replace(/[^0-9a-f]/g,'a').slice(0,64),
  alt_text:'Schwarzer Kombi nach der Aufbereitung in der Werkstatt',caption:null,origin:'eigen',metadata_removed:1,...values});

test('Inhalte-Tabellen: additiv, eigene Module, nicht im Live-Build (Build-Falle)',async t=>{
  assert.deepEqual(Object.keys(CONTENT_TABLES),['dk_services','dk_contents','dk_faq','dk_opening_hours','dk_location_pages','dk_media']);
  for(const table of Object.keys(CONTENT_TABLES))assert.ok(Object.hasOwn(DATENKERN_TABLES,table),table+' läuft über dieselben Datenkern-Funktionen');
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await db.batch(SCHEMA.map(sql=>db.prepare(sql)));
  await applyDatenkernSchema(db);await applyDatenkernSchema(db);
  for(const sql of SCHEMA)assert.ok(!sql.includes(' dk_'),'Live-Schema unverändert');
  const schemaSource=readFileSync('src/schema.mjs','utf8'),build=readFileSync('scripts/build.mjs','utf8');
  assert.ok(!/^\s*import\s/m.test(schemaSource),'Build-Falle: keine import-Zeile in src/schema.mjs');
  // Ab 2E-4 kopiert der Build die Oberfläche nach dist/client (nur Browser). Sonst nennt er den Datenkern nirgends.
  assert.deepEqual(build.split('\n').filter(line=>line.includes('datenkern')),['copyFileSync(\'src/datenkern-ui.mjs\',\'dist/client/datenkern-ui.mjs\');','copyFileSync(\'src/datenkern-ui.css\',\'dist/client/datenkern-ui.css\');'],'Datenkern im Build nur als Browser-Datei');
  for(const name of ['datenkern','mediathek'])assert.ok(!schemaSource.includes(name),name+' ist nicht im Server-Bündel');
  assert.ok(!build.includes('mediathek'));
  if(existsSync('dist/server/index.js'))assert.ok(!readFileSync('dist/server/index.js','utf8').includes('dk_'),'gebautes Bündel enthält keinen Datenkern');
});

test('Startwerte: Öffnungszeiten und Slogan aus dem Faktenblatt, keine erfundenen Texte',async t=>{
  const db=await fixture(t);
  const {content}=await loadDraftRelease(db);
  const day=(closed,opens,closes,phoneReachable)=>({closed,opens,closes,phoneReachable});
  const week=Object.fromEntries(content.openingHours.week.map(({day:id,closed,opens,closes,phoneReachable})=>[id,{closed,opens,closes,phoneReachable}]));
  assert.deepEqual(week,{mo:day(false,'09:00','17:00',true),di:day(false,'09:00','17:00',true),mi:day(false,'09:00','17:00',true),do:day(false,'09:00','17:00',true),
    fr:day(false,'09:00','17:00',true),sa:day(true,null,null,null),so:day(true,null,null,null)},'Mo–Fr 09:00–17:00, Sa/So geschlossen; Telefon am Wochenende: keine Angabe');
  assert.deepEqual(content.openingHours.specialDays.map(({date,closed,phoneReachable})=>[date,closed,phoneReachable]),
    [['2026-12-24',true,true],['2026-12-25',true,true],['2026-12-26',true,true],['2026-12-31',true,true],['2027-01-01',true,true]]);
  assert.equal(SLOGAN,'No Compromise. Only Results.');
  assert.equal(content.contents.find(entry=>entry.id==='slogan').body,SLOGAN);
  for(const list of ['services','faq','locationPages','media'])assert.deepEqual(content[list],[],list+': keine erfundenen Texte oder Bilder');
  assert.equal(V10_LIVE_GATE.open,true);
  assert.equal(await loadLiveRelease(db),null,'nichts veröffentlicht, also nichts live');
});

test('Entwurf → Freigabe: Inhalte wirken nur über eine Freigabe, live ist die neueste Freigabe',async t=>{
  const db=await fixture(t);
  // B-2: KI schlägt Texte vor, Fotos ordnet nur Lars zu. Deshalb hier ohne media_ids; mit Foto-Zuordnung lehnt die Engine ab.
  const {media_ids:_fotos,...nurText}=service('keramik');
  await assert.rejects(createEntry(db,{table:'dk_services',values:service('keramik'),...ki,now:T(2)}),/Fotos ordnet nur Lars/);
  assert.equal(await createEntry(db,{table:'dk_services',values:nurText,...ki,now:T(2)}),1);
  assert.equal((await row(db,'dk_services','keramik')).status,'entwurf');
  assert.equal((await loadDraftRelease(db)).content.services.length,1,'Vorschau zeigt den Entwurf');
  assert.equal((await loadDraftRelease(db,{scope:'freigabe'})).content.services.length,0,'Freigabe übernimmt keinen Entwurf');
  await publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:0,now:T(3)});
  assert.deepEqual((await loadPublishedRelease(db)).content.services,[]);
  await updateEntry(db,{table:'dk_services',id:'keramik',version:1,changes:{status:'aktiv'},...owner,now:T(4)});
  await publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:1,now:T(5)});
  const published=(await loadPublishedRelease(db)).content.services;
  assert.equal(published.length,1);
  assert.equal(published[0].seo.canonical,SITE_ORIGIN+'/leistungen/keramik');
  assert.equal(SITE_ORIGIN,'https://white-gloss.de');
  await updateEntry(db,{table:'dk_services',id:'keramik',version:2,changes:{summary:'Geänderter Entwurf im Arbeitsstand ohne Freigabe.'},...owner,now:T(6)});
  assert.equal((await loadPublishedRelease(db)).content.services[0].summary,service('keramik').summary,'Änderung im Arbeitsstand wirkt nicht auf die Freigabe');
  await rollbackRelease(db,{toRevision:1,...owner,expectedHash:await pruefsumme(db,1),expectedRevision:2,now:T(7)});
  assert.deepEqual((await loadPublishedRelease(db)).content.services,[],'Rückgängig stellt den alten Inhalt her');
  // V10-Gate offen (Lars 22.12.2026): live ist die neueste Freigabe (Rückgängig auf 1, keine Leistungen), nie der Entwurf.
  assert.deepEqual((await loadLiveRelease(db)).content.services,[],'live = neueste Freigabe');
});

test('KI und Mitarbeiter: nur Entwürfe, auch bei Inhalten und Medien',async t=>{
  const db=await fixture(t);
  await assert.rejects(createEntry(db,{table:'dk_services',values:{...service('keramik'),status:'aktiv'},...ki,now:T(2)}),status(403));
  // B-6 (Lars 22.12.2026): Mitarbeiter legen auch bei Inhalten keine Entwürfe mehr an.
  await assert.rejects(createEntry(db,{table:'dk_faq',values:faq('dauer'),...staff,now:T(2)}),status(403,/nur Lars/));
  assert.equal(await createEntry(db,{table:'dk_faq',values:faq('dauer'),...owner,now:T(2)}),1);
  await assert.rejects(updateEntry(db,{table:'dk_faq',id:'dauer',version:1,changes:{status:'aktiv'},...staff,now:T(3)}),status(403));
  await updateEntry(db,{table:'dk_faq',id:'dauer',version:1,changes:{status:'aktiv'},...owner,now:T(3)});
  await assert.rejects(updateEntry(db,{table:'dk_faq',id:'dauer',version:2,changes:{answer:'Neue Antwort der KI auf die Frage.'},...ki,now:T(4)}),status(403));
  await assert.rejects(updateEntry(db,{table:'dk_opening_hours',id:'sa',version:1,changes:{note:'Vorschlag'},...ki,now:T(4)}),status(403));
  await assert.rejects(moveToTrash(db,{table:'dk_faq',id:'dauer',version:2,...ki,now:T(4)}),status(403));
  await assert.rejects(publishRelease(db,{...ki,expectedRevision:0,now:T(4)}),status(403));
  await assert.rejects(db.prepare(`INSERT INTO dk_media(id,file_name,mime,width,height,byte_size,sha256,alt_text,origin,metadata_removed,status,updated_at,updated_by,updated_by_kind)
    VALUES('x','x.jpg','image/jpeg',1,1,1,?,'Ein Bild mit Beschreibung','eigen',1,'aktiv',?,'ki','ki')`).bind('b'.repeat(64),T(5)).run(),/nur Entwürfe/);
  for(const table of ['dk_faq','dk_opening_hours','dk_contents'])await assert.rejects(db.prepare(`DELETE FROM ${table}`).run(),/nicht gelöscht/,table);
  assert.deepEqual((await listChanges(db,{entity:'dk_faq',entityId:'dauer'})).map(entry=>[entry.action,entry.actor_kind]),[['anlegen','betreiber'],['aendern','betreiber']]);
});

test('SEO-Felder werden geprüft; bei Fehlern wird nichts gespeichert',async t=>{
  const db=await fixture(t);
  await createEntry(db,{table:'dk_services',values:{...service('keramik'),status:'aktiv'},...owner,now:T(2)});
  const before=await logCount(db);
  const cases=[
    [{path:'leistungen/neu'},/Pfad/],[{path:'/Leistungen/Neu'},/Pfad/],[{path:'/leistungen//neu'},/Pfad/],[{path:'/leistungen/neu/'},/Pfad/],
    [{path:'/leistungen/keramik'},/Pfad .*doppelt/],
    [{seo_title:'Kurz'},/Titel/],[{seo_title:'Keramikversiegelung '.repeat(4)},/Titel/],
    [{seo_description:'Zu kurz.'},/Beschreibung/],
    [{schema_type:'Product'},/Schema/],
    [{canonical_path:'/gibt-es-nicht'},/Canonical/],
    [{focus_keyword:'Keramikversiegelung  Horb KERAMIK'},/Fokus/],
    [{llms_summary:'x'.repeat(301)},/llms/]
  ];
  for(const [values,pattern] of cases)
    await assert.rejects(createEntry(db,{table:'dk_services',values:service('neu',values),...owner,now:T(3)}),status(422,pattern),JSON.stringify(values));
  await assert.rejects(createEntry(db,{table:'dk_location_pages',values:locationPage('freudenstadt',{path:'/leistungen/keramik'}),...owner,now:T(3)}),status(422,/Pfad .*doppelt/));
  await assert.rejects(createEntry(db,{table:'dk_contents',values:page('fragen',{schema_type:'FAQPage'}),...owner,now:T(3)}),status(422,/FAQ/));
  await assert.rejects(createEntry(db,{table:'dk_contents',values:{...page('fragen'),schema_type:'AutomotiveBusiness'},...owner,now:T(3)}),status(422,/AutomotiveBusiness/));
  await assert.rejects(createEntry(db,{table:'dk_contents',values:{id:'hinweis',kind:'baustein',title:'Hinweis',body:'Text',path:'/hinweis'},...owner,now:T(3)}),status(422,/Baustein/));
  assert.equal(await logCount(db),before,'nichts gespeichert');
  // FAQPage geht nur mit echten Fragen auf genau dieser Seite: erst Seite, dann Frage, dann Schema.
  await createEntry(db,{table:'dk_contents',values:{...page('fragen'),status:'aktiv'},...owner,now:T(4)});
  await createEntry(db,{table:'dk_faq',values:{...faq('dauer',{shown_on:['/fragen']}),status:'aktiv'},...owner,now:T(5)});
  assert.equal(await updateEntry(db,{table:'dk_contents',id:'fragen',version:1,changes:{schema_type:'FAQPage'},...owner,now:T(6)}),2);
  await assert.rejects(moveToTrash(db,{table:'dk_faq',id:'dauer',version:1,...owner,now:T(7)}),status(422,/FAQ/),'letzte Frage einer FAQ-Seite bleibt');
  const {content}=await loadDraftRelease(db);
  assert.deepEqual(content.faq[0].shownOn,['/fragen']);
  assert.equal(content.contents.find(entry=>entry.id==='fragen').seo.schemaType,'FAQPage');
});

test('Faktenwächter: keine Preise, Garantien, Bewertungen, Entfernungen, Wochenendtermine; Slogan exakt',async t=>{
  const bad=['Classic ab 169 €','Signature für 379 Euro','Preis: EUR 899','Nur 149,00 €','Keramik mit 5 Jahren Garantie','Wir garantieren null Nachzahlung.',
    'Leasingrückgabe ohne Nachzahlung.','4,9 Sterne bei Google','Schon 22 Bewertungen','Abholung bis 60 km',
    'Hol- und Bringservice ab 20 km zzgl. 20 €','Ab 20 km Entfernung mit Aufschlag.','Abholung zuzüglich zwanzig Euro','Anfahrt 0,50 € pro km','Termine am Wochenende nach Absprache möglich.',
    'Samstags geöffnet.','Nach Absprache auch außerhalb der Öffnungszeiten.',
    // Live auf white-gloss.de am 21.12.2026 04:59 UTC (widerspricht „keine Wochenendtermine“, O7):
    'Nach vorheriger Absprache ist beides auch außerhalb der Werkstattzeiten und am Wochenende möglich.',
    'Termine & Abholungen nach Absprache auch außerhalb der Zeiten & am Wochenende','No Compromises. Only Results.','No compromise, only results','Only Result.'];
  for(const text of bad)assert.ok(checkPublicText(text).length>0,'muss abgelehnt werden: '+text);
  const good=['No Compromise. Only Results.','Keine Garantie auf null Nachzahlung.','Am Wochenende und an Feiertagen geschlossen.','Mo–Fr 09:00–17:00 Uhr',
    'Wir holen dein Auto in Freudenstadt ab.','Hol- und Bringservice: Preis nach Entfernung ab Horb, kein Festpreis.','Der verbindliche Preis steht nach der Prüfung fest.','Leasingrückgabe: keine Garantie, dass keine Nachzahlung anfällt.'];
  for(const text of good)assert.deepEqual(checkPublicText(text),[],'muss erlaubt sein: '+text);
  const db=await fixture(t);
  await assert.rejects(createEntry(db,{table:'dk_faq',values:faq('preis',{answer:'Classic kostet 149 €.'}),...ki,now:T(2)}),status(422,/Preis/));
  // B-2: Fotos legt nur Lars an; der Faktenwächter prüft auch seinen Alt-Text. KI bekommt vorher 403.
  await assert.rejects(createEntry(db,{table:'dk_media',values:media('bild',{alt_text:'Auto mit 5 Jahren Garantie'}),...owner,now:T(2)}),status(422,/Garantie/));
  await assert.rejects(createEntry(db,{table:'dk_media',values:media('bild2'),...ki,now:T(2)}),status(403,/nur Lars/));
  await assert.rejects(updateEntry(db,{table:'dk_contents',id:'slogan',version:1,changes:{body:'No Compromises. Only Results.'},...owner,now:T(2)}),status(422,/Slogan/));
  await assert.rejects(updateEntry(db,{table:'dk_contents',id:'slogan',version:1,changes:{body:'Glanz ohne Kompromisse.'},...owner,now:T(2)}),status(422,/Slogan/));
});

test('Verweise: Paket, Ort, Bilder und FAQ-Seiten müssen im selben Stand existieren',async t=>{
  const db=await fixture(t);
  await assert.rejects(createEntry(db,{table:'dk_services',values:service('neu',{package_id:'gibt-es-nicht'}),...owner,now:T(2)}),status(422,/Paket/));
  await assert.rejects(createEntry(db,{table:'dk_services',values:service('neu',{media_ids:['fehlt']}),...owner,now:T(2)}),status(422,/Bild/));
  await assert.rejects(createEntry(db,{table:'dk_location_pages',values:locationPage('reutlingen',{place_id:'reutlingen',name:'Reutlingen'}),...owner,now:T(2)}),status(422,/Ort/));
  assert.equal(await createEntry(db,{table:'dk_location_pages',values:locationPage('reutlingen',{place_id:null,name:'Reutlingen',intro:'Fahrzeugaufbereitung für Reutlingen, Abholung nach Prüfung.',body:'Abholung nach Adressprüfung.'}),...owner,now:T(2)}),1,'Ortsseite ohne kostenlosen Abholort erlaubt');
  await assert.rejects(createEntry(db,{table:'dk_faq',values:faq('dauer',{shown_on:['/fehlt']}),...owner,now:T(2)}),status(422,/Seite/));
  await createEntry(db,{table:'dk_media',values:media('werkstatt-01'),...owner,now:T(3)});
  // Eigenes Zusatzpaket: Die vier festen Pakete lassen sich ohnehin nicht entfernen (validateWebsiteModel).
  await createEntry(db,{table:'dk_packages',values:{id:'winter',label:'Winterpaket',base_price_eur:199,lack_surcharge:false,listed_as_from:false,durations:null,status:'aktiv'},...owner,now:T(3)});
  const winter=values=>service('winterpaket',{label:'Winterpaket',package_id:'winter',media_ids:['werkstatt-01'],...values});
  await assert.rejects(createEntry(db,{table:'dk_services',values:winter({status:'aktiv'}),...owner,now:T(4)}),status(422,/freigabefähige.*Bild/),'aktive Leistung mit Bild im Entwurf');
  await createEntry(db,{table:'dk_services',values:winter({}),...owner,now:T(4)});
  await updateEntry(db,{table:'dk_media',id:'werkstatt-01',version:1,changes:{status:'aktiv'},...owner,now:T(5)});
  await updateEntry(db,{table:'dk_services',id:'winterpaket',version:1,changes:{status:'aktiv'},...owner,now:T(6)});
  await assert.rejects(moveToTrash(db,{table:'dk_media',id:'werkstatt-01',version:2,...owner,now:T(7)}),status(422,/Leistung.*Bild/),'benutztes Bild bleibt');
  await assert.rejects(moveToTrash(db,{table:'dk_packages',id:'winter',version:1,...owner,now:T(7)}),status(422,/Leistung.*Paket/),'benutztes Paket bleibt');
  await moveToTrash(db,{table:'dk_places',id:'freudenstadt',version:1,...owner,now:T(7)});
  await assert.rejects(createEntry(db,{table:'dk_location_pages',values:locationPage('freudenstadt'),...owner,now:T(8)}),status(422,/Ort/),'Ortsseite nur zu vorhandenem Abholort');
});

test('Öffnungszeiten: Format, Reihenfolge der Zeiten, Woche vollständig',async t=>{
  const db=await fixture(t);
  await assert.rejects(updateEntry(db,{table:'dk_opening_hours',id:'mo',version:1,changes:{opens:'18:00'},...owner,now:T(2)}),status(422,/Uhrzeit/));
  await assert.rejects(updateEntry(db,{table:'dk_opening_hours',id:'mo',version:1,changes:{opens:'9:00'},...owner,now:T(2)}),status(422,/Uhrzeit/));
  await assert.rejects(updateEntry(db,{table:'dk_opening_hours',id:'mo',version:1,changes:{closes:'24:30'},...owner,now:T(2)}),status(422,/Uhrzeit/));
  await assert.rejects(updateEntry(db,{table:'dk_opening_hours',id:'sa',version:1,changes:{closed:false},...owner,now:T(2)}),status(422,/Uhrzeit/));
  await assert.rejects(updateEntry(db,{table:'dk_opening_hours',id:'mo',version:1,changes:{closed:true},...owner,now:T(2)}),status(422,/Uhrzeit/),'geschlossen ohne Zeiten');
  await assert.rejects(moveToTrash(db,{table:'dk_opening_hours',id:'mo',version:1,...owner,now:T(2)}),status(422,/Woche/));
  const special=(id,values={})=>({id,label:'Sondertag',closed:true,...values});
  await assert.rejects(createEntry(db,{table:'dk_opening_hours',values:special('2027-02-30'),...owner,now:T(2)}),status(422,/Datum/));
  await assert.rejects(createEntry(db,{table:'dk_opening_hours',values:special('montag'),...owner,now:T(2)}),status(422,/Tag/));
  await assert.rejects(createEntry(db,{table:'dk_opening_hours',values:special('mo'),...owner,now:T(2)}),status(409));
  assert.equal(await createEntry(db,{table:'dk_opening_hours',values:{...special('2027-01-06'),status:'aktiv'},...owner,now:T(3)}),1);
  assert.equal(await updateEntry(db,{table:'dk_opening_hours',id:'mo',version:1,changes:{closed:true,opens:null,closes:null},...owner,now:T(4)}),2,'Betreiber darf Zeiten ändern');
  const {content}=await loadDraftRelease(db);
  assert.deepEqual(content.openingHours.week.map(entry=>entry.day),['mo','di','mi','do','fr','sa','so']);
  assert.ok(content.openingHours.specialDays.some(entry=>entry.date==='2027-01-06'));
});

test('Mediathek: nur eigene Bilder, Alt-Text Pflicht, Metadaten entfernt, Datei unveränderlich',async t=>{
  // B-2: Fotos legt nur Lars an (KI und Mitarbeiter: 403). Die Feldprüfungen unten gelten unverändert.
  const db=await fixture(t);
  const {alt_text:_alt,...withoutAlt}=media('a');
  await assert.rejects(createEntry(db,{table:'dk_media',values:withoutAlt,...owner,now:T(2)}),status(400,/alt_text/),'Alt-Text Pflicht');
  const cases=[[media('b',{alt_text:'   '}),/Alt-Text/],[media('c',{origin:'stock'}),/eigene Bilder/],[media('d',{metadata_removed:0}),/Metadaten/],
    [media('e',{mime:'image/gif',file_name:'e.gif'}),/JPEG|PNG/],[media('f',{file_name:'Foto 1.JPG'}),/Dateiname/],[media('g',{file_name:'g.png'}),/Dateiname/]];
  for(const [values,pattern] of cases)await assert.rejects(createEntry(db,{table:'dk_media',values,...owner,now:T(2)}),status(422,pattern),JSON.stringify(values));
  await assert.rejects(createEntry(db,{table:'dk_media',values:media('k'),...ki,now:T(2)}),status(403,/nur Lars/),'B-2: KI legt keine Fotos an');
  assert.equal(await createEntry(db,{table:'dk_media',values:media('werkstatt-01'),...owner,now:T(3)}),1);
  assert.equal((await row(db,'dk_media','werkstatt-01')).status,'entwurf');
  await assert.rejects(updateEntry(db,{table:'dk_media',id:'werkstatt-01',version:1,changes:{sha256:'c'.repeat(64)},...owner,now:T(4)}),status(400,/nicht änderbar/));
  await assert.rejects(db.prepare("UPDATE dk_media SET sha256=?,version=2,updated_at=?,updated_by='x',updated_by_kind='betreiber' WHERE id='werkstatt-01'").bind('c'.repeat(64),T(4)).run(),/unveränderlich/);
  await assert.rejects(createEntry(db,{table:'dk_media',values:{...media('werkstatt-02'),sha256:media('werkstatt-01').sha256},...owner,now:T(5)}),status(409,/doppelt|schon/));
  // Korrektur 7 (QA Muse, O12 KI-Schreiben aus): Fotos ändert nur Lars, auch den Alt-Text im Entwurf.
  await assert.rejects(updateEntry(db,{table:'dk_media',id:'werkstatt-01',version:1,changes:{alt_text:'Innenraum eines Kombis nach der Reinigung'},...ki,now:T(6)}),status(403,/Fotos ändert nur Lars/));
  assert.equal(await updateEntry(db,{table:'dk_media',id:'werkstatt-01',version:1,changes:{alt_text:'Innenraum eines Kombis nach der Reinigung'},...owner,now:T(6)}),2,'Lars verbessert den Alt-Text');
});

test('Anlegen, Reihenfolge, Zurücksetzen und Papierkorb auch für Inhalte',async t=>{
  const db=await fixture(t);
  for(const [index,id] of ['a','b','c'].entries())
    await createEntry(db,{table:'dk_faq',values:{...faq(id,{question:'Frage '+id+'?'}),status:'aktiv'},...owner,now:T(2+index)});
  assert.deepEqual(await reorderEntries(db,{table:'dk_faq',order:[{id:'c',version:1},{id:'a',version:1},{id:'b',version:1}],...owner,now:T(6)}),{c:2,a:2,b:2});
  assert.deepEqual((await loadDraftRelease(db)).content.faq.map(entry=>entry.id),['c','a','b']);
  await updateEntry(db,{table:'dk_faq',id:'a',version:2,changes:{answer:'Eine geänderte Antwort auf die Frage.'},...owner,now:T(7)});
  assert.equal(await revertEntry(db,{table:'dk_faq',id:'a',version:3,toVersion:1,...owner,now:T(8)}),4);
  assert.equal((await row(db,'dk_faq','a')).answer,faq('a').answer);
  assert.equal(await moveToTrash(db,{table:'dk_faq',id:'b',version:2,...owner,now:T(9)}),3);
  assert.deepEqual((await listTrash(db)).map(entry=>[entry.entity,entry.id,entry.label]),[['dk_faq','b','Frage b?']]);
  assert.equal(await restoreFromTrash(db,{table:'dk_faq',id:'b',version:3,...owner,now:T(10)}),4);
  assert.deepEqual(await listTrash(db),[]);
});
