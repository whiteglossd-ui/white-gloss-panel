// Korrektur-Etappe (QA Muse zu PR #104–#107): jede Gegenprobe aus dem QA-Bericht als Test.
// Grundsatz: Abweichungen vom Faktenblatt (Wochenende/Feiertage offen, Zeiten außerhalb 09:00–17:00, starke
// Preisänderung, kostenloser Ort außerhalb der 18 Orte) legen KI und Mitarbeiter nie an. Lars kann sie speichern,
// veröffentlicht werden sie nur mit ausdrücklicher Bestätigung je Abweichung (nie still), festgehalten in der Freigabe.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {loadReleaseCheck,applyDatenkernSchema,seedDatenkern,createEntry,updateEntry,publishRelease,rollbackRelease,loadDeviations,loadPublishedRelease,listChanges} from '../src/datenkern.mjs';
/** 2E-2K: Prüfsumme ist auch beim Direktaufruf Pflicht (wie der Dialog: frisch geladen). */
const pruefsumme=async(db,toRevision=null)=>(await loadReleaseCheck(db,{toRevision})).pruefsumme;
import {checkPublicText,openingHoursDeviations,WORKSHOP_HOURS} from '../src/datenkern-inhalte.mjs';
import {PRICE_MODEL_V10,PACKAGE_MIN_PRICE_EUR,PRICE_JUMP_PERCENT,validatePriceModel,quoteV10,priceDeviations} from '../src/price-engine-v10.mjs';
import {inspectImage,stripImageMetadata,prepareMediaEntry} from '../src/mediathek.mjs';
import {DATENKERN_MCP_TOOLS} from '../server/datenkern-mcp.mjs';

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
const codes=list=>list.map(item=>item.code).sort();
const row=async(db,table,id)=>db.prepare(`SELECT * FROM ${table} WHERE id=?`).bind(id).first();
const clone=value=>JSON.parse(JSON.stringify(value));

// ---------- 1 (HOCH, #105): strukturierte Öffnungszeiten ----------
test('1 Öffnungszeiten: Sa/So und Feiertage geschlossen, Mo–Fr nur 09:00–17:00; Lars nur mit ausdrücklicher Bestätigung',async t=>{
  assert.deepEqual(WORKSHOP_HOURS,{openDays:['mo','di','mi','do','fr'],opens:'09:00',closes:'17:00'});
  const db=await fixture(t);
  assert.deepEqual(await loadDeviations(db),[],'Startwerte = Faktenblatt, keine Abweichung');
  // Gegenprobe Muse: Samstag geöffnet ließ sich still speichern und veröffentlichen.
  await updateEntry(db,{table:'dk_opening_hours',id:'sa',version:1,changes:{closed:false,opens:'09:00',closes:'13:00'},...owner,now:T(2)});
  assert.deepEqual(codes(await loadDeviations(db)),['oeffnungszeiten:sa']);
  assert.match((await loadDeviations(db))[0].text,/Samstag.*geöffnet/);
  await assert.rejects(publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:0,now:T(3)}),status(409,/Bestätigung fehlt.*Samstag/),'nie still');
  await assert.rejects(publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:0,confirmed:['oeffnungszeiten:sa','oeffnungszeiten:so'],now:T(3)}),status(409,/passt nicht/),'keine Pauschal-Bestätigung');
  await assert.rejects(publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:0,confirmed:'oeffnungszeiten:sa',now:T(3)}),status(422));
  const release=await publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:0,confirmed:['oeffnungszeiten:sa'],now:T(3)});
  assert.equal(release.revision,1);
  const published=await loadPublishedRelease(db);
  assert.deepEqual(codes(published.confirmed),['oeffnungszeiten:sa'],'Bestätigung steht in der Freigabe');
  const log=(await listChanges(db,{entity:'dk_releases',entityId:'1'}))[0];
  assert.match(JSON.stringify(log),/oeffnungszeiten:sa/,'und im Protokoll');

  // Weitere Fälle: Sonntag, Feiertag offen, Mo vor 09:00, Fr nach 17:00 = Abweichung. Kürzer oder geschlossen = erlaubt.
  const week=[{day:'mo',closed:false,opens:'08:00',closes:'17:00'},{day:'di',closed:false,opens:'10:00',closes:'16:00'},{day:'mi',closed:true,opens:null,closes:null},
    {day:'do',closed:false,opens:'09:00',closes:'17:00'},{day:'fr',closed:false,opens:'09:00',closes:'18:30'},{day:'sa',closed:true,opens:null,closes:null},{day:'so',closed:false,opens:'10:00',closes:'12:00'}];
  const specialDays=[{date:'2026-12-24',closed:false,opens:'09:00',closes:'12:00'},{date:'2026-12-25',closed:true,opens:null,closes:null}];
  assert.deepEqual(codes(openingHoursDeviations({week,specialDays})),['oeffnungszeiten:2026-12-24','oeffnungszeiten:fr','oeffnungszeiten:mo','oeffnungszeiten:so']);

  // KI und Mitarbeiter: nie, auch nicht als Entwurf.
  for(const actor of [ki,staff])await assert.rejects(createEntry(db,{table:'dk_opening_hours',values:{id:'2027-04-05',label:'Ostermontag',closed:false,opens:'09:00',closes:'12:00'},...actor,now:T(4)}),
    status(403,actor===staff?/Mitarbeiter sehen sie nur/:/nichts gespeichert.*nur Lars/),actor.actorKind);// B-6: Mitarbeiter ändern gar nichts
  assert.equal(await row(db,'dk_opening_hours','2027-04-05'),null);
  assert.equal(await createEntry(db,{table:'dk_opening_hours',values:{id:'2027-04-05',label:'Ostermontag',closed:true},...ki,now:T(4)}),1,'geschlossener Feiertag geht');
});

// ---------- 2 (MITTEL, #105): Faktenwächter-Umgehungen ----------
test('2 Faktenwächter: Umgehungen aus der QA werden abgelehnt, echte Negationen gehen durch',()=>{
  const bad=['Termine am Samstag sind möglich, keine Frage.','Nicht nur Montag bis Freitag, auch Samstag Termine möglich.','Sa & So geöffnet','Täglich Termine möglich.',
    'Ohne jede Nachzahlung','Nachzahlung: null.','Classic kostet hundertneunundsechzig Euro.','Classic für 169,-','Classic EUR169','Abholung im Umkreis von 60 Kilometer',
    'Fünf Sterne bei Google','5 Jahre Haltbarkeit zugesichert','No-Compromise.',
    // Weitere Schreibweisen derselben Lücken
    'Sa und So geöffnet','Mo–Sa 09:00–17:00','Mo-So Termine möglich','Termine am Samstag möglich und nicht teuer','Wir sind sieben Tage die Woche für dich da.',
    'Leasingrückgabe: Nachzahlungen sind ausgeschlossen.','Signature für 379.-','Ceramic: neunhundert €','Abholung bis sechzig km','5-Sterne-Service','Hält bis zu 5 Jahre',
    'Lackschutz für drei Jahre zugesichert','No compromise','Only-Results',
    // Floskeln im selben Teilsatz verneinen nichts
    'Termine am Samstag sind kein Problem.','Nicht nur werktags auch samstags Termine möglich.'];
  for(const text of bad)assert.ok(checkPublicText(text).length>0,'muss abgelehnt werden: '+text);
  const good=['Wochenendtermine bieten wir nicht an.','Am Wochenende und an Feiertagen geschlossen.','Samstags und sonntags geschlossen.','Termine am Samstag sind nicht möglich.',
    'Mo–Fr 09:00–17:00 Uhr','No Compromise. Only Results.','Keine Garantie auf null Nachzahlung.','Leasingrückgabe: keine Garantie, dass keine Nachzahlung anfällt.',
    'Eine Nachzahlung ist nicht ausgeschlossen.','Wir holen dein Auto in Freudenstadt ab und bringen es wieder zurück.','Hinterlasse uns gern eine Bewertung.',
    'Die Haltbarkeit hängt von Pflege und Nutzung ab.','Der verbindliche Preis steht nach der Prüfung fest.','Termine nur Mo–Fr, samstags geschlossen.',
    'Das ist so.','Lederpflege ist im Ceramic-Paket enthalten.'];
  for(const text of good)assert.deepEqual(checkPublicText(text),[],'muss erlaubt sein: '+text);
});

// ---------- 3 (MITTEL, #104): Paket-Grundpreis ----------
test('3 Paketpreis: Untergrenze statt 9-€-Kundenpreis; starke Änderung nur mit Bestätigung; Extras dürfen 0 € sein',async t=>{
  assert.equal(PACKAGE_MIN_PRICE_EUR,50);assert.equal(PRICE_JUMP_PERCENT,20);
  for(const price of [0,1,49]){
    const model=clone(PRICE_MODEL_V10);model.packages.classic.basePriceEur=price;
    assert.throws(()=>validatePriceModel(model),/Grundpreis classic.*mindestens 50/,'Gegenprobe Muse: '+price+' € ergab 9 € Kundenpreis');
    assert.throws(()=>quoteV10({package:'classic',vehicleClass:'kompakt'},model),/Grundpreis/);
  }
  const zero=clone(PRICE_MODEL_V10);zero.extras.tierhaare.stages.leicht=0;zero.surcharges.aussen.mittel=0;
  assert.doesNotThrow(()=>validatePriceModel(zero),'Extras und Aufschläge dürfen 0 € bleiben (Geruch leicht 0 € ist gewollt)');
  assert.equal(PRICE_MODEL_V10.extras.geruch.stages.leicht,0);

  const cheap=clone(PRICE_MODEL_V10);cheap.packages.classic.basePriceEur=129;cheap.packages.signature.basePriceEur=399;
  assert.deepEqual(codes(priceDeviations(cheap,PRICE_MODEL_V10)),['preis:classic'],'−24 % ist stark, +5 % nicht');
  assert.match(priceDeviations(cheap,PRICE_MODEL_V10)[0].text,/Classic.*169 €.*129 €/);

  const db=await fixture(t);
  await assert.rejects(updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:1},...owner,now:T(2)}),status(422,/mindestens 50/));
  await updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:99},...owner,now:T(2)});
  assert.deepEqual(codes(await loadDeviations(db)),['preis:classic']);
  await assert.rejects(publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:0,now:T(3)}),status(409,/Bestätigung fehlt.*Classic/));
  await publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:0,confirmed:['preis:classic'],now:T(3)});
  assert.deepEqual(await loadDeviations(db),[],'Vergleich mit der letzten Freigabe: 99 € ist jetzt Stand');
  await updateEntry(db,{table:'dk_packages',id:'classic',version:2,changes:{base_price_eur:169},...owner,now:T(4)});
  assert.deepEqual(codes(await loadDeviations(db)),['preis:classic'],'Sprung zurück auf 169 € (+71 %) ebenfalls bestätigen');
  // Rückgängig auf eine Freigabe mit starkem Preisunterschied: ebenfalls nur mit Bestätigung.
  await publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:1,confirmed:['preis:classic'],now:T(5)});
  assert.deepEqual(codes(await loadDeviations(db,{toRevision:1})),['preis:classic']);
  await assert.rejects(rollbackRelease(db,{...owner,toRevision:1,expectedHash:await pruefsumme(db,1),expectedRevision:2,now:T(6)}),status(409,/Bestätigung fehlt/));
  assert.equal((await rollbackRelease(db,{...owner,toRevision:1,expectedHash:await pruefsumme(db,1),expectedRevision:2,confirmed:['preis:classic'],now:T(6)})).revision,3);
});

// ---------- 4 (MITTEL, #104): kostenlose Abholung nur in den 18 Orten ----------
test('4 Abholung: „Stuttgart, kostenlos“ nur mit Bestätigung; KI/Mitarbeiter nie; neue Teilorte und PLZ ebenso',async t=>{
  const db=await fixture(t);
  const stuttgart={id:'stuttgart',name:'Stuttgart',pickup_mode:'kostenlos',postal_codes:['70173'],aliases:[],unconfirmed_aliases:[],note:null};
  for(const actor of [ki,staff])await assert.rejects(createEntry(db,{table:'dk_places',values:stuttgart,...actor,now:T(2)}),status(403,actor===staff?/Mitarbeiter sehen sie nur/:/nichts gespeichert.*nur Lars/),actor.actorKind);
  assert.equal(await createEntry(db,{table:'dk_places',values:{...stuttgart,pickup_mode:'nach_pruefung'},...ki,now:T(2)}),1,'nach Prüfung geht');
  await updateEntry(db,{table:'dk_places',id:'stuttgart',version:1,changes:{pickup_mode:'kostenlos',status:'aktiv'},...owner,now:T(3)});
  assert.deepEqual(codes(await loadDeviations(db)),['abholung:stuttgart']);
  assert.match((await loadDeviations(db))[0].text,/Stuttgart.*kostenlos.*18/);
  await assert.rejects(publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:0,now:T(4)}),status(409,/Bestätigung fehlt.*Stuttgart/));
  // Teilort ohne Zusage der Webseite (O9) als bestätigte Schreibweise, fremde PLZ: ebenfalls Abweichung.
  const horb=await row(db,'dk_places','horb-am-neckar');
  await updateEntry(db,{table:'dk_places',id:'horb-am-neckar',version:horb.version,changes:{aliases:['Horb','Altheim'],unconfirmed_aliases:JSON.parse(horb.unconfirmed_aliases).filter(name=>name!=='Altheim'),postal_codes:['72160','72175']},...owner,now:T(5)});
  assert.deepEqual(codes(await loadDeviations(db)),['abholung:horb-am-neckar:orte','abholung:horb-am-neckar:plz','abholung:stuttgart']);
  await publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:0,confirmed:['abholung:horb-am-neckar:orte','abholung:horb-am-neckar:plz','abholung:stuttgart'],now:T(6)});
  assert.equal((await loadPublishedRelease(db)).confirmed.length,3);
});

// ---------- 6 (NIEDRIG, #105): Bildparser ----------
const latin=text=>Buffer.from(text,'latin1');
const CRC_TABLE=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;return c>>>0;});
const crc32=bytes=>{let c=0xFFFFFFFF;for(const byte of bytes)c=CRC_TABLE[(c^byte)&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0;};
const chunk=(type,data,{crc=true}={})=>{const length=Buffer.alloc(4);length.writeUInt32BE(data.length);const sum=Buffer.alloc(4);if(crc)sum.writeUInt32BE(crc32(Buffer.concat([latin(type),data])));return Buffer.concat([length,latin(type),data,sum]);};
const PNG_SIGNATURE=Buffer.from([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A]);
function png({idat=true,crc=true}={}){
  const header=Buffer.alloc(13);header.writeUInt32BE(800,0);header.writeUInt32BE(600,4);header[8]=8;header[9]=6;
  return Buffer.concat([PNG_SIGNATURE,chunk('IHDR',header,{crc}),...(idat?[chunk('IDAT',latin('BILDDATEN'),{crc})]:[]),chunk('IEND',Buffer.alloc(0),{crc})]);
}
const segment=(marker,payload)=>{const length=payload.length+2;return Buffer.concat([Buffer.from([0xFF,marker,length>>8,length&255]),payload]);};
function jpeg({thumbnail=false,scan=true}={}){
  const jfif=thumbnail?Buffer.concat([latin('JFIF\0\x01\x01\0\0\x01\0\x01\x02\x01'),Buffer.alloc(6,0x7F)]):latin('JFIF\0\x01\x01\0\0\x01\0\x01\0\0');
  return Buffer.concat([Buffer.from([0xFF,0xD8]),segment(0xE0,jfif),segment(0xE0,Buffer.concat([latin('JFXX\0\x13'),Buffer.alloc(8,0x55)])),
    segment(0xE2,latin('ICC_PROFILE\0\x01\x01Farbprofil')),segment(0xDB,Buffer.alloc(65,1)),
    segment(0xC0,Buffer.from([8,0x01,0xE0,0x02,0x80,3,1,0x22,0,2,0x11,1,3,0x11,1])),
    ...(scan?[segment(0xDA,Buffer.from([3,1,0,2,0x11,3,0x11,0,0x3F,0])),Buffer.from([0x12,0x34,0x56])]:[]),Buffer.from([0xFF,0xD9])]);
}
test('6 Bildparser: PNG braucht IDAT und gültige CRC, JPEG Bilddaten; Vorschaubilder weg, Farbprofil bleibt benannt',async()=>{
  assert.equal(inspectImage(png()).format,'png');
  assert.throws(()=>inspectImage(png({idat:false})),status(422,/beschädigt/),'Gegenprobe Muse: PNG ohne IDAT wurde angenommen');
  assert.throws(()=>inspectImage(png({crc:false})),status(422,/beschädigt/),'Gegenprobe Muse: CRC 0 wurde angenommen');
  const broken=png();broken[broken.length-5]^=1;
  assert.throws(()=>inspectImage(broken),status(422,/beschädigt/),'gekippte CRC');
  assert.throws(()=>inspectImage(jpeg({scan:false})),status(422,/beschädigt/));
  const info=inspectImage(jpeg({thumbnail:true}));
  assert.deepEqual(info.metadata.map(item=>item.kind).sort(),['jfif-vorschaubild','jfxx-vorschaubild']);
  assert.deepEqual(info.kept,['farbprofil'],'was bleibt, wird benannt');
  const clean=Buffer.from(stripImageMetadata(jpeg({thumbnail:true})));
  assert.deepEqual(inspectImage(clean).metadata,[],'keine Vorschaubilder mehr');
  assert.ok(clean.includes(latin('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),'JFIF-Kopf ohne Vorschaubild');
  assert.ok(!clean.includes(Buffer.alloc(6,0x7F))&&!clean.includes(latin('JFXX')),'Vorschaubild-Daten entfernt');
  assert.ok(clean.includes(latin('ICC_PROFILE')),'Farbprofil bleibt (für richtige Farben)');
  const prepared=await prepareMediaEntry(jpeg({thumbnail:true}),{id:'werkstatt',fileName:'werkstatt.jpg',altText:'Schwarzer Kombi nach der Aufbereitung',origin:'eigen'});
  assert.deepEqual(prepared.kept,['farbprofil']);
});

// ---------- 7 (NIEDRIG, #106): Fotos ändert nur Lars ----------
test('7 Fotos: KI und Mitarbeiter ändern keine Medien-Einträge, auch keine Entwürfe (Engine, Datenbank, MCP)',async t=>{
  const db=await fixture(t);
  const values={id:'werkstatt',file_name:'werkstatt.jpg',mime:'image/jpeg',width:640,height:480,byte_size:1234,sha256:'a'.repeat(64),
    alt_text:'Schwarzer Kombi nach der Aufbereitung in der Werkstatt',caption:null,origin:'eigen',metadata_removed:1};
  assert.equal(await createEntry(db,{table:'dk_media',values,...owner,now:T(2)}),1);
  assert.equal((await row(db,'dk_media','werkstatt')).status,'entwurf');
  for(const actor of [ki,staff])for(const changes of [{alt_text:'Neuer Alt-Text für das Werkstattfoto'},{caption:'Bildunterschrift'},{file_name:'anders.jpg'}])
    await assert.rejects(updateEntry(db,{table:'dk_media',id:'werkstatt',version:1,changes,...actor,now:T(3)}),status(403,actor===staff?/Mitarbeiter sehen sie nur/:/Fotos ändert nur Lars/),actor.actorKind+' '+Object.keys(changes));
  await assert.rejects(db.prepare("UPDATE dk_media SET alt_text='Umgangen über die Datenbank direkt',version=2,updated_at=?,updated_by='ki',updated_by_kind='ki' WHERE id='werkstatt'").bind(T(4)).run(),/Fotos ändert nur Lars/);
  assert.equal(await updateEntry(db,{table:'dk_media',id:'werkstatt',version:1,changes:{caption:'Werkstatt Horb'},...owner,now:T(5)}),2);
  const change=DATENKERN_MCP_TOOLS.find(tool=>tool.name==='datenkern_entwurf_aendern');
  assert.ok(!change.inputSchema.properties.tabelle.enum.includes('dk_media'),'MCP bietet Fotos nicht zum Ändern an');
});
