// Vertrag v3: alle Inhalte der veröffentlichten Fassung für die Webseite. v2 bleibt unverändert, Entwürfe fehlen immer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {setting,protect} from '../src/worker.mjs';
import {applyDatenkernSchema,seedDatenkern,seedKonfiguratorTexte,createEntry,updateEntry,publishRelease,rollbackRelease,loadReleaseCheck,loadPublishedRelease,PICKUP_PLACES,orteAufHeutigenStand} from '../src/datenkern.mjs';
import {FASSUNG_HEADER,HOLBRING_FRUEHER,zieleAufHeutigenStand,fassungBody,signFassung,websiteMediumResponse} from '../server/website-fassung.mjs';
import {fassungDauer,fassungInhalte} from '../server/website-inhalte.mjs';

const owner={actor:'betreiber@example.invalid',actorKind:'betreiber'};
const T=hour=>`2026-12-22T${String(hour).padStart(2,'0')}:00:00.000Z`;
const seo={path:'/keramikversiegelung',seo_title:'Keramikversiegelung in Horb',seo_description:'Keramikversiegelung mit mehrstufiger Politur in Horb am Neckar. Unverbindlich anfragen.',canonical_path:null,schema_type:'Service',focus_keyword:'Keramikversiegelung Horb',llms_summary:null};
const service={id:'keramik',label:'Keramikversiegelung',summary:'Schutz für deinen Lack nach der Politur.',body:'Wir polieren zuerst. Danach kommt die Versiegelung.',package_id:'ceramic',media_ids:[],...seo};
async function datenkern(t){
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:T(1)});await seedKonfiguratorTexte(db,{now:T(1)});return db;
}
async function publish(db,now){const check=await loadReleaseCheck(db);
  return publishRelease(db,{...owner,expectedRevision:check.basisFreigabe,expectedHash:check.pruefsumme,confirmed:check.abweichungen.map(item=>item.key),now});}
const live=async db=>fassungInhalte(await loadPublishedRelease(db));

test('I1 Startbestand: nichts gilt als geändert, Zeiten kommen aus dem Preismodell, Leasing bleibt ohne Zeit',async t=>{
  const db=await datenkern(t);await publish(db,T(2));
  const inhalte=await live(db);
  assert.deepEqual(Object.keys(inhalte),['oeffnungszeiten','abholorte','leistungen','seiten','bausteine','ortsseiten','faq','dauer']);
  assert.equal(inhalte.oeffnungszeiten.geaendert,false);
  assert.equal(inhalte.oeffnungszeiten.week.length,7);
  assert.equal(inhalte.abholorte.geaendert,false);
  assert.equal(inhalte.abholorte.orte.length,18);
  assert.deepEqual(inhalte.bausteine.map(item=>[item.id,item.geaendert]),[['slogan',false]]);
  assert.deepEqual([...inhalte.seiten,...inhalte.faq],[],'Konfigurator-Vorlage ist nur Entwurf');
  assert.deepEqual(inhalte.dauer,{classic:{leicht:'ca. 3 Std.',mittel:'ca. 4 Std.',stark:'ca. 5 Std.'},signature:{leicht:'ca. 6 Std.',mittel:'ca. 7–8 Std.',stark:null},
    ceramic:{leicht:null,mittel:null,stark:null},leasing:{leicht:null,mittel:null,stark:null}});
});

test('I2 Entwurf wirkt nie: erst aktiv und veröffentlicht erscheint die Leistung, Rückgängig nimmt sie wieder weg',async t=>{
  const db=await datenkern(t);await publish(db,T(2));
  await createEntry(db,{table:'dk_services',values:service,...owner,now:T(3)});
  await publish(db,T(4)).catch(error=>assert.equal(error.status,409));
  assert.deepEqual((await live(db)).leistungen,[],'Entwurf fehlt');
  await updateEntry(db,{table:'dk_services',id:'keramik',version:1,changes:{status:'aktiv'},...owner,now:T(5)});
  assert.deepEqual((await live(db)).leistungen,[],'aktiv, aber noch nicht veröffentlicht');
  await publish(db,T(6));
  const [leistung]=(await live(db)).leistungen;
  assert.equal(leistung.geaendert,true);assert.equal(leistung.packageId,'ceramic');
  assert.deepEqual(leistung.seo,{path:'/keramikversiegelung',title:seo.seo_title,description:seo.seo_description,canonicalPath:null,schemaType:'Service',focusKeyword:'Keramikversiegelung Horb',llmsSummary:null});
  const revision=(await loadPublishedRelease(db)).revision,check=await loadReleaseCheck(db,{toRevision:1});
  await rollbackRelease(db,{...owner,toRevision:1,expectedRevision:revision,expectedHash:check.pruefsumme,confirmed:check.abweichungen.map(item=>item.key),now:T(7)});
  assert.deepEqual((await live(db)).leistungen,[],'nach Rückgängig wieder weg');
});

test('I3 geaendert gilt je Eintrag: Zeiten, Abholorte und Bearbeitungszeit folgen dem Panel',async t=>{
  const db=await datenkern(t);
  await updateEntry(db,{table:'dk_opening_hours',id:'mi',version:1,changes:{closes:'16:00'},...owner,now:T(2)});
  await updateEntry(db,{table:'dk_places',id:'alpirsbach',version:1,changes:{pickup_mode:'nach_pruefung'},...owner,now:T(2)});
  await updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{durations:{leicht:'ein halber Tag'}},...owner,now:T(2)});
  await publish(db,T(3));
  const inhalte=await live(db);
  assert.equal(inhalte.oeffnungszeiten.geaendert,true);assert.equal(inhalte.oeffnungszeiten.week[2].closes,'16:00');
  assert.equal(inhalte.abholorte.geaendert,true);assert.ok(!inhalte.abholorte.orte.some(ort=>ort.id==='alpirsbach'));
  assert.deepEqual(inhalte.dauer.classic,{leicht:'ein halber Tag',mittel:null,stark:null});
});

test('I4 Startbestand-Vergleich: gleicher Text gilt als unverändert, ein Wort Unterschied oder ein Bild als geändert',()=>{
  const faq={id:'termin',question:'Welche Termine gibt es?',answer:'Montag bis Freitag.',shownOn:['/faq']};
  const start={leistungen:[],bausteine:[],ortsseiten:[],faq:[{id:'termin',antwort:'Montag bis Freitag.',frage:'Welche Termine gibt es?',seiten:['/faq']}],
    seiten:[{id:'start',title:'Startseite',body:'Text.',seo:{path:'/',title:'T',description:'D',schemaType:'WebPage',focusKeyword:'K'}}]};
  const page={id:'start',kind:'seite',title:'Startseite',body:'Text.',mediaIds:[],seo:{path:'/',title:'T',description:'D',canonicalPath:null,canonical:'https://white-gloss.de/',schemaType:'WebPage',focusKeyword:'K',llmsSummary:null}};
  const media=[{id:'m',sha256:'a'.repeat(64),mime:'image/jpeg',width:8,height:6,altText:'Testbild ohne echten Inhalt'}];
  const of=(faqs,contents)=>fassungInhalte({content:{faq:faqs,contents,media},pickup:{places:[]},priceModel:{}},start);
  assert.deepEqual([of([faq],[page]).faq[0].geaendert,of([faq],[page]).seiten[0].geaendert],[false,false]);
  assert.equal(of([{...faq,answer:'Montag bis Donnerstag.'}],[]).faq[0].geaendert,true);
  const withPhoto=of([],[{...page,mediaIds:['m','fehlt']}]).seiten[0];
  assert.equal(withPhoto.geaendert,true);
  assert.deepEqual(withPhoto.bilder,[{sha256:'a'.repeat(64),mime:'image/jpeg',width:8,height:6,alt:'Testbild ohne echten Inhalt'}]);
});

test('I5 Zeit: „nach Prüfung“, leer, zu lang und mehrzeilig werden null, nichts wird ergänzt',()=>{
  const dauer=fassungDauer({packages:{classic:{durations:{leicht:'  ca. 3 Std. ',mittel:'nach Prüfung',stark:'x'.repeat(81)}},signature:{durations:{leicht:'eins\nzwei',mittel:''}}}});
  assert.deepEqual(dauer.classic,{leicht:'ca. 3 Std.',mittel:null,stark:null});
  assert.deepEqual(dauer.signature,{leicht:null,mittel:null,stark:null});
  assert.deepEqual(dauer.ceramic,{leicht:null,mittel:null,stark:null});
});

test('I6 Fotos: jedes gezeigte Bild der Fassung ist abrufbar, ein nur hochgeladenes nicht',async()=>{
  const bytes=Buffer.from('synthetisches-testbild'),sha256=createHash('sha256').update(bytes).digest('hex');
  const release={content:{services:[{id:'s',mediaIds:['m1']}],contents:[],locationPages:[],media:[{id:'m1',mime:'image/jpeg',sha256},{id:'m2',mime:'image/jpeg',sha256:'b'.repeat(64)}]}};
  const store={get:async()=>({bytes})};
  assert.equal((await websiteMediumResponse({release,sha256,store})).status,200);
  assert.equal((await websiteMediumResponse({release,sha256:'b'.repeat(64),store})).status,404);
});

test('I7 Route: ?v=3 liefert v3 signiert, ohne Angabe bleibt v2 ohne „inhalte“; ohne Freigabe ist live null',async t=>{
  const origin='https://panel.example.invalid',secret='synthetic-hub-secret-with-at-least-32-characters';
  const env={DB:new PanelDatabase(':memory:'),PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,6).toString('base64'),
    ASSETS:{fetch:async()=>new Response('asset')},BUCKET:{get:async()=>null},PANEL_DATENKERN_ENABLED:'true'};
  const app=await createApplication(env);t.after(()=>env.DB.close());
  await setting(env,'hubKey',await protect(env,secret));await setting(env,'hubVerified',true);
  const get=async path=>{const response=await app.fetch(new Request(origin+path,{headers:{authorization:'Bearer '+secret}})),raw=await response.text();
    assert.equal(response.headers.get(FASSUNG_HEADER),signFassung(raw,secret));return JSON.parse(raw);};
  assert.deepEqual([(await get('/api/website/fassung?v=3')).protocol,(await get('/api/website/fassung?v=3')).live],['white-gloss-fassung/v3',null]);
  await publish(env.DB,new Date().toISOString());
  const v2=await get('/api/website/fassung'),v3=await get('/api/website/fassung?v=3');
  assert.equal(v2.protocol,'white-gloss-fassung/v2');assert.equal(Object.hasOwn(v2.live,'inhalte'),false);
  const {inhalte,...rest}=v3.live;assert.deepEqual(rest,v2.live,'v3 enthält v2 unverändert');assert.equal(inhalte.abholorte.orte.length,18);
  assert.doesNotMatch(JSON.stringify(v3),/betreiber@|updated_by|actorKind/);
  assert.equal(fassungBody({release:null,gateOpen:true,issuedAt:'x'}),'{"protocol":"white-gloss-fassung/v2","issuedAt":"x","gate":{"open":true},"live":null}');
});

test('I9 Ältere Freigabe mit den früheren neun Orten: sofort 18 Orte und neuer Satz, eigene Regeln von Lars bleiben',()=>{
  const neun=PICKUP_PLACES.slice(0,9).map(place=>({...place,pickupMode:'kostenlos'}));
  assert.deepEqual(orteAufHeutigenStand(neun).map(place=>place.id),PICKUP_PLACES.map(place=>place.id));
  const inhalte=fassungInhalte({pickup:{places:neun},content:{}});assert.equal(inhalte.abholorte.geaendert,false);assert.equal(inhalte.abholorte.orte.length,18);
  const eigene=[...neun,{...PICKUP_PLACES[9],pickupMode:'nach_pruefung'}];
  assert.equal(orteAufHeutigenStand(eigene).find(place=>place.id===PICKUP_PLACES[9].id).pickupMode,'nach_pruefung','von Lars gesetzte Regel bleibt');
  assert.deepEqual(orteAufHeutigenStand(neun.slice(1)),neun.slice(1),'weniger Orte sind eine Entscheidung von Lars');
  const angebot=text=>zieleAufHeutigenStand({ziele:[],holBring:{pakete:['signature'],text}}).holBring.text;
  assert.match(angebot(HOLBRING_FRUEHER[0]),/in unseren 18 Orten kostenlos/);assert.equal(angebot('Eigener Satz.'),'Eigener Satz.');
});
