// Etappe 7 (O-6-1): Die Webseite liest Erklärungen und Fotos aus der veröffentlichten Fassung.
// Nur aktive Bausteine „preistext:…“ einer Freigabe, nie Entwürfe; Fotos nur server-zu-server, nur bei offenem V10-Gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {setting,protect} from '../src/worker.mjs';
import {applyDatenkernSchema,seedDatenkern,createEntry,updateEntry,publishRelease,loadReleaseCheck,loadPublishedRelease} from '../src/datenkern.mjs';
import {FASSUNG_HEADER,FASSUNG_PROTOCOL,FASSUNG_KARTE_PATTERN,fassungBody,fassungKarten,websiteMediumResponse} from '../server/website-fassung.mjs';
import {PRICE_MODEL_V10} from '../src/price-engine-v10.mjs';

const owner={actor:'betreiber@example.invalid',actorKind:'betreiber'};
const T=hour=>`2026-12-22T${String(hour).padStart(2,'0')}:00:00.000Z`;
const sha=text=>createHash('sha256').update(text).digest('hex');
// Testwerte, keine echten Inhalte.
const BYTES=Buffer.from('synthetisches-testbild-innenraum');
const media=(id,values={})=>({id,file_name:id+'.jpg',mime:'image/jpeg',width:1600,height:1067,byte_size:BYTES.length,sha256:sha(id),
  alt_text:'Innenraum eines Kombis nach der Aufbereitung',caption:null,origin:'eigen',metadata_removed:1,...values});
const block=(id,body,mediaIds=[],values={})=>({id,kind:'baustein',title:'Erklärung '+id,body,media_ids:mediaIds,...values});

async function datenkern(t){
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:T(1)});
  return db;
}
async function publish(db,now){
  const check=await loadReleaseCheck(db);
  return publishRelease(db,{...owner,expectedRevision:check.basisFreigabe,expectedHash:check.pruefsumme,confirmed:check.abweichungen.map(item=>item.key),now});
}

test('W1 Karten aus der Freigabe: nur aktive preistext-Bausteine, Entwurf nie, Änderungen erst nach Veröffentlichen',async t=>{
  const db=await datenkern(t);
  await createEntry(db,{table:'dk_media',values:media('innenraum-01'),...owner,now:T(2)});
  await updateEntry(db,{table:'dk_media',id:'innenraum-01',version:1,changes:{status:'aktiv'},...owner,now:T(3)});
  await createEntry(db,{table:'dk_contents',values:block('preistext:paket:signature','Innen und außen gründlich, mit Lackpflege und Wachs.',['innenraum-01'],{status:'aktiv'}),...owner,now:T(4)});
  await createEntry(db,{table:'dk_contents',values:block('preistext:extra:lederpflege','Leder reinigen und pflegen, ganz ohne Glanzfilm.',[],{status:'aktiv'}),...owner,now:T(4)});
  await createEntry(db,{table:'dk_contents',values:block('preistext:extra:alcantara','Entwurf: Alcantara schonend reinigen und bürsten.'),...owner,now:T(4)});
  await createEntry(db,{table:'dk_contents',values:block('hinweis-winter','Allgemeiner Baustein ohne Bezug zum Konfigurator.',[],{status:'aktiv'}),...owner,now:T(4)});
  await publish(db,T(5));
  const release=await loadPublishedRelease(db);
  assert.deepEqual(fassungKarten(release.content),[
    {key:'extra:lederpflege',text:'Leder reinigen und pflegen, ganz ohne Glanzfilm.',foto:null},
    {key:'paket:signature',text:'Innen und außen gründlich, mit Lackpflege und Wachs.',
      foto:{sha256:sha('innenraum-01'),mime:'image/jpeg',width:1600,height:1067,alt:'Innenraum eines Kombis nach der Aufbereitung'}},
  ],'Entwurf „alcantara“ und allgemeine Bausteine fehlen');
  await updateEntry(db,{table:'dk_contents',id:'preistext:paket:signature',version:1,changes:{body:'Neuer Text im Arbeitsstand, noch nicht veröffentlicht.'},...owner,now:T(6)});
  const unchanged=fassungKarten((await loadPublishedRelease(db)).content).find(item=>item.key==='paket:signature');
  assert.equal(unchanged?.text,'Innen und außen gründlich, mit Lackpflege und Wachs.','Arbeitsstand wirkt erst nach Veröffentlichen');
});

test('W2 Kennungen: nur paket/klasse/aufschlag/extra mit gültigem Schlüssel; fehlerhafte Inhalte werfen nicht, sie fehlen',()=>{
  for(const key of ['paket:classic','klasse:van_transporter','aufschlag:innen','extra:felgen_ceramic'])assert.match(key,FASSUNG_KARTE_PATTERN);
  for(const key of ['paket:','seite:start','paket:Classic','extra:a/b','paket:classic:x'])assert.doesNotMatch(key,FASSUNG_KARTE_PATTERN);
  const content={contents:[
    {id:'preistext:paket:classic',kind:'baustein',body:'  Text mit Leerzeichen.  ',mediaIds:['fehlt']},
    {id:'preistext:seite:start',kind:'baustein',body:'Unbekannte Art.',mediaIds:[]},
    {id:'preistext:paket:ceramic',kind:'seite',body:'Seite statt Baustein.',mediaIds:[]},
  ],media:[]};
  assert.deepEqual(fassungKarten(content),[{key:'paket:classic',text:'Text mit Leerzeichen.',foto:null}]);
  assert.deepEqual(fassungKarten({}),[]);
  assert.deepEqual(fassungKarten(undefined),[]);
});

test('W3 Vertrag v2: Live-Fassung trägt „karten“; Gate zu schlägt weiter jede Freigabe',()=>{
  const content={contents:[{id:'preistext:paket:classic',kind:'baustein',body:'Handwäsche und Innenraum.',mediaIds:['m1']}],
    media:[{id:'m1',mime:'image/png',width:800,height:600,sha256:'b'.repeat(64),altText:'Felge nach der Reinigung'}]};
  const release={revision:4,payloadHash:'a'.repeat(64),publishedAt:'2026-12-22T08:00:00.000Z',priceModel:PRICE_MODEL_V10,pickup:{},content};
  const body=JSON.parse(fassungBody({release,gateOpen:true,issuedAt:'2026-12-22T09:00:00.000Z'}));
  assert.equal(FASSUNG_PROTOCOL,'white-gloss-fassung/v2');
  assert.equal(body.protocol,FASSUNG_PROTOCOL);
  assert.deepEqual(Object.keys(body.live).sort(),['faq','karten','payloadHash','priceModel','publishedAt','revision','texte']);
  assert.deepEqual(body.live.karten,[{key:'paket:classic',text:'Handwäsche und Innenraum.',foto:{sha256:'b'.repeat(64),mime:'image/png',width:800,height:600,alt:'Felge nach der Reinigung'}}]);
  assert.equal(JSON.parse(fassungBody({release,gateOpen:false,issuedAt:'2026-12-22T09:00:00.000Z'})).live,null);
});

test('W4 Foto für die Webseite (Gate offen simuliert): nur Karten-Fotos der Freigabe, Bytes geprüft, sicher ausgeliefert',async()=>{
  const fotoSha=sha(BYTES),otherSha='c'.repeat(64);
  const content={contents:[{id:'preistext:paket:classic',kind:'baustein',body:'Handwäsche und Innenraum.',mediaIds:['m1']}],
    media:[{id:'m1',mime:'image/jpeg',width:800,height:600,sha256:fotoSha,altText:'Felge nach der Reinigung'},
      {id:'m2',mime:'image/jpeg',width:800,height:600,sha256:otherSha,altText:'Nicht in einer Karte verwendet'}]};
  const release={revision:4,content};
  const store=bytes=>({get:async hash=>hash===fotoSha||hash===otherSha?{bytes}:null});
  const ok=await websiteMediumResponse({release,sha256:fotoSha,store:store(BYTES)});
  assert.equal(ok.status,200);
  assert.deepEqual(Buffer.from(await ok.arrayBuffer()),BYTES);
  assert.equal(ok.headers.get('content-type'),'image/jpeg');
  assert.equal(ok.headers.get('content-length'),String(BYTES.length));
  assert.equal(ok.headers.get('cache-control'),'no-store');
  assert.equal(ok.headers.get('x-content-type-options'),'nosniff');
  assert.match(ok.headers.get('content-security-policy')??'',/sandbox/);
  assert.equal((await websiteMediumResponse({release,sha256:otherSha,store:store(BYTES)})).status,404,'Bild ohne Karte geht nicht an die Webseite');
  assert.equal((await websiteMediumResponse({release:null,sha256:fotoSha,store:store(BYTES)})).status,404,'ohne Live-Fassung kein Bild');
  assert.equal((await websiteMediumResponse({release,sha256:fotoSha,store:{get:async()=>null}})).status,503,'Bytes fehlen in der Ablage');
  assert.equal((await websiteMediumResponse({release,sha256:fotoSha,store:store(Buffer.from('anderes'))})).status,503,'Prüfsumme passt nicht');
});

const origin='https://panel.example.invalid',secret='synthetic-hub-secret-with-at-least-32-characters';
async function application(t,extra={}){
  const env={DB:new PanelDatabase(':memory:'),PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,6).toString('base64'),
    ASSETS:{fetch:async()=>new Response('asset')},BUCKET:{get:async()=>null},...extra};
  const app=await createApplication(env);t.after(()=>env.DB.close());
  await setting(env,'hubKey',await protect(env,secret));await setting(env,'hubVerified',true);
  const get=(path,headers={},method='GET')=>app.fetch(new Request(origin+path,{method,headers:{authorization:'Bearer '+secret,...headers}}));
  return {app,get};
}

test('W5 Route /api/website/medien/:sha256: Schalter aus wie unbekannt; an nur Server mit Schlüssel; Gate zu immer 404',async t=>{
  const path='/api/website/medien/'+'d'.repeat(64);
  const off=await application(t,{PANEL_DATENKERN_ENABLED:'false'});
  const unknown=await off.get('/api/website/gibt-es-nicht');
  const response=await off.get(path);
  assert.equal(response.status,unknown.status,'Schalter aus');
  const {get}=await application(t,{PANEL_DATENKERN_ENABLED:'true'});
  assert.equal((await get(path,{origin})).status,403,'Browser mit Origin');
  assert.equal((await get(path,{'sec-fetch-site':'cross-site'})).status,403,'Browser mit Fetch-Metadaten');
  assert.equal((await get(path,{authorization:'Bearer falsch-falsch-falsch-falsch-falsch-falsch'})).status,401);
  assert.equal((await get(path,{},'POST')).status,405);
  assert.equal((await get('/api/website/medien/ABC')).status,404,'ungültige Kennung');
  const closed=await get(path);
  assert.equal(closed.status,404,'V10-Gate zu: kein Bild für die Webseite');
  assert.equal(closed.headers.get('content-type')?.startsWith('image/'),false);
  // Die Fassung selbst bleibt beim Gate zu „live: keiner“.
  const fassung=await get('/api/website/fassung');
  const raw=await fassung.text();
  assert.equal(fassung.headers.get(FASSUNG_HEADER),createHmac('sha256',secret).update(raw).digest('hex'));
  assert.equal(JSON.parse(raw).live,null);
});

// Etappe 7T (Gegenprüfung Grok): Texte, FAQ und SEO aus dem Textpaket #125 über Editor und Fassung.
test('W6 Konfigurator-Texte: Vorlage nur als Entwurf, nie in der Fassung; erst nach Lars\' Freigabe mit Platzhaltern statt Preisen',async t=>{
  const {seedKonfiguratorTexte}=await import('../src/datenkern.mjs');
  const {konfiguratorTexteVorlage,KONFIGURATOR_TEXT_PATTERN}=await import('../src/konfigurator-texte-vorlage.mjs');
  const {checkPublicText}=await import('../src/datenkern-inhalte.mjs');
  const {fassungTexte,fassungFaq}=await import('../server/website-fassung.mjs');
  const vorlage=konfiguratorTexteVorlage();
  for(const {values} of vorlage){
    for(const text of [values.body,values.question,values.answer,values.seo_title,values.seo_description].filter(Boolean))
      assert.deepEqual(checkPublicText(text),[],values.id+': Faktenwächter');
    if(values.kind==='baustein')assert.match(values.id.slice('konfigurator:'.length),KONFIGURATOR_TEXT_PATTERN);
  }
  assert.ok(!JSON.stringify(vorlage).match(/\d\s*€/),'keine Preise im Text, nur Platzhalter');
  const db=await datenkern(t);
  await seedKonfiguratorTexte(db,{now:T(2)});
  await seedKonfiguratorTexte(db,{now:T(3)});
  const counts=db.sql.prepare("SELECT status,COUNT(*) n FROM dk_contents WHERE id LIKE 'konfigurator%' GROUP BY status").all();
  assert.deepEqual(counts.map(row=>[row.status,row.n]),[['entwurf',vorlage.filter(r=>r.table==='dk_contents').length]],'nur Entwürfe, zweiter Start doppelt nichts');
  await publish(db,T(4));
  let content=(await loadPublishedRelease(db)).content;
  assert.deepEqual([fassungTexte(content),fassungFaq(content)],[[],[]],'Entwurf nie in der Fassung');
  // FAQ ohne aktive Seite /konfigurator: schon das Aktivieren wird abgelehnt, nichts gespeichert.
  await assert.rejects(updateEntry(db,{table:'dk_faq',id:'konfigurator-termine',version:1,changes:{status:'aktiv'},...owner,now:T(5)}),/Seite „\/konfigurator“/);
  for(const [table,id] of [['dk_contents','konfigurator-seite'],['dk_contents','konfigurator:seite:h1'],['dk_contents','konfigurator:abschnitt:innen:tipp'],['dk_faq','konfigurator-termine']])
    await updateEntry(db,{table,id,version:1,changes:{status:'aktiv'},...owner,now:T(7)});
  await publish(db,T(8));
  content=(await loadPublishedRelease(db)).content;
  assert.deepEqual(fassungTexte(content).map(item=>item.key),['abschnitt:innen:tipp','seite:h1','seo:beschreibung','seo:titel']);
  assert.equal(fassungTexte(content).find(item=>item.key==='seo:titel').text,'Fahrzeugaufbereitung Horb ab {preis:classic}');
  assert.deepEqual(fassungFaq(content),[{frage:'Welche Termine sind möglich?',antwort:'Montag bis Freitag. Keine Wochenendtermine. Was du im Konfigurator angibst, ist ein Wunsch. Den Termin bestätigen wir persönlich.'}]);
});

test('W7 Konfigurator-Texte: KI und Mitarbeiter schlagen Texte vor, die Fassung kennt nur feste Schlüssel',async t=>{
  const {fassungTexte}=await import('../server/website-fassung.mjs');
  const content={contents:[
    {id:'konfigurator:seite:h1',kind:'baustein',body:'  Überschrift  '},
    {id:'konfigurator:abschnitt:fremd:text',kind:'baustein',body:'fremder Abschnitt'},
    {id:'konfigurator:seo:titel',kind:'baustein',body:'SEO nur aus der Seite'},
    {id:'konfigurator:seite:intro',kind:'baustein',body:'   '},
    {id:'seite-andere',kind:'seite',body:'x',seo:{path:'/preise',title:'Preise',description:'d'}},
  ]};
  assert.deepEqual(fassungTexte(content),[{key:'seite:h1',text:'Überschrift'}]);
  const db=await datenkern(t);
  const ki={actor:'ki-assistent',actorKind:'ki'};
  const {media_ids:_fotos,...nurText}=block('konfigurator:abschnitt:lack:tipp','Vorschlag für den Lack-Tipp.');
  assert.equal(await createEntry(db,{table:'dk_contents',values:nurText,...ki,now:T(2)}),1,'Text als Entwurf erlaubt (B-2 sperrt nur Preise und Fotos)');
});
