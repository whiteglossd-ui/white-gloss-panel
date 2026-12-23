// Datenkern Etappe 2C: HTTP-Schnittstelle und Rechte. Rolle nur aus der Anmeldung, KI und Mitarbeiter nur Entwürfe,
// Veröffentlichen, Papierkorb, Zurücksetzen und Bild-Upload nur Betreiber. Noch nicht verdrahtet (Etappe 2E).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PanelDatabase} from '../server/storage.mjs';
import {applyDatenkernSchema,seedDatenkern,listChanges,listReleases} from '../src/datenkern.mjs';
import {handleDatenkernApi,DATENKERN_API_PREFIX} from '../server/datenkern-api.mjs';
import {DATENKERN_ACTIONS,DATENKERN_STAFF_GRANT,DATENKERN_MCP_SCOPE,WORKSHOP_GRANT,datenkernActor,ownerAuth,teamAuth,mcpAuth,kiAssistantAuth} from '../server/datenkern-rechte.mjs';

const ORIGIN='https://panel.example.invalid';
const SEED='2026-12-21T01:00:00.000Z';
const staffGranted=()=>teamAuth({id:'m1',enabled:true,permissions:['orders.read',DATENKERN_STAFF_GRANT]});
const staffPlain=()=>teamAuth({id:'m2',enabled:true,permissions:['orders.read']});
// KI-Zugang mit Entwurfsrecht (eigener Scope, O12) und ohne (heutige ChatGPT-Verbindung: nur lesen).
const kiToken=()=>mcpAuth({id:'g1',scope:'panel:read '+DATENKERN_MCP_SCOPE});
const kiReadOnly=()=>mcpAuth({id:'g2',scope:'panel:read'});
const faq=(id,values={})=>({id,question:'Wie lange dauert eine Keramikversiegelung?',answer:'Das hängt vom Zustand ab. Wir sagen es dir nach der Prüfung.',shown_on:[],...values});

async function fixture(t,{mediaStore}={}){
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:SEED});
  /** @type {Map<string,{bytes:Buffer,mime:string}>} */ const stored=new Map();
  const store=mediaStore===null?undefined:mediaStore??{async put(hash,bytes,mime){stored.set(hash,{bytes:Buffer.from(bytes),mime});}};
  /** @param {any} auth @param {string} method @param {string} path */
  async function call(auth,method,path,body,{headers={},form,noOrigin=false}={}){
    /** @type {Record<string,string>} */ const head={...headers};
    /** @type {RequestInit} */ const init={method,headers:head};
    if(body!==undefined){init.body=typeof body==='string'?body:JSON.stringify(body);head['content-type']??='application/json';}
    if(form)init.body=form;
    if(!noOrigin&&!('origin' in head))head.origin=ORIGIN;
    const response=await handleDatenkernApi(new Request(ORIGIN+path,init),{db,auth,origin:ORIGIN,mediaStore:store});
    if(response===null)return null;
    return {status:response.status,data:await response.json(),headers:response.headers};
  }
  return {db,call,stored};
}
const P=DATENKERN_API_PREFIX;
const logCount=async db=>(await listChanges(db)).length;

/** 2E-2: Prüfsumme wie der Dialog (Betreiber, frisch). Ohne Ziel: Arbeitsstand; mit Ziel: diese Freigabe. */
async function pruefsumme(call,toRevision=null){
  const result=await call(ownerAuth(),'GET',P+'/freigabe-pruefung'+(toRevision===null?'':'?freigabe='+toRevision));
  assert.equal(result.status,200,JSON.stringify(result.data));
  return result.data.pruefsumme;
}

test('Rolle nur aus der Anmeldung: Eingabe, Kopfzeilen und Abfrage ändern sie nie',async t=>{
  assert.deepEqual(datenkernActor(ownerAuth()),{actor:'betreiber',actorKind:'betreiber',via:'owner_session',canDraft:true});
  assert.equal(datenkernActor(/** @type {any} */({via:'owner_session'})),null,'nachgebautes Objekt ist keine Anmeldung');
  assert.equal(datenkernActor(staffPlain()),null,'Mitarbeiter ohne Recht');
  assert.deepEqual(datenkernActor(staffGranted()),{actor:'mitarbeiter:m1',actorKind:'mitarbeiter',via:'team_session',canDraft:false});
  assert.equal(datenkernActor(teamAuth({id:'m3',enabled:false,permissions:[DATENKERN_STAFF_GRANT]})),null,'gesperrtes Konto');
  assert.equal(datenkernActor(teamAuth({id:'m4',enabled:true,permissions:[WORKSHOP_GRANT,DATENKERN_STAFF_GRANT]})),null,'Werkstattzugang bekommt keine erweiterten Rechte');
  const grantId='Ab3_x-9QrStUvWxYz0123456789abcdefghijklmnop';
  assert.deepEqual(datenkernActor(mcpAuth({id:grantId,scope:'panel:read'})),{actor:'ki:mcp:Ab3_x-9Q',actorKind:'ki',via:'mcp',canDraft:false},'nur Kurzkennung der Verbindung im Protokoll');
  assert.equal(datenkernActor(mcpAuth({id:grantId,scope:'panel:read '+DATENKERN_MCP_SCOPE})).canDraft,true);
  assert.equal(datenkernActor(mcpAuth({id:grantId,scope:'panel:read',revoked:1})),null,'widerrufene Verbindung');
  assert.equal(datenkernActor(mcpAuth({id:'',scope:'panel:read'})),null);
  assert.equal(datenkernActor(mcpAuth({id:grantId,scope:'panel:read',owner:'lars@example.invalid'})).actor.includes('@'),false,'nie E-Mail im Protokoll');
  assert.equal(datenkernActor(teamAuth({id:'m5',email:'team@example.invalid',enabled:true,permissions:[DATENKERN_STAFF_GRANT]})).actor,'mitarbeiter:m5');
  assert.deepEqual(datenkernActor(kiAssistantAuth()),{actor:'ki:assistent',actorKind:'ki',via:'ki_assistent',canDraft:true});
  const {db,call}=await fixture(t);
  assert.equal((await call(null,'GET',P+'/vorschau')).status,401);
  assert.equal((await call({via:'owner_session'},'GET',P+'/vorschau')).status,401,'Rolle aus Objekt der Eingabe wird nie übernommen');
  const before=await logCount(db);
  for(const key of ['actorKind','actor','rolle','role'])
    assert.deepEqual([(await call(kiToken(),'POST',P+'/eintraege/dk_faq',{values:faq('f-'+key.toLowerCase()),[key]:'betreiber'})).status],[400],key);
  assert.match((await call(kiToken(),'POST',P+'/eintraege/dk_faq',{values:faq('f1'),actorKind:'betreiber'})).data.error,/Rolle kommt aus der Anmeldung/);
  assert.equal(await logCount(db),before,'nichts gespeichert');
  // 2E-1 (T1.9): Rollen-Schlüssel in der Abfrage werden abgelehnt, nicht still ignoriert.
  for(const query of ['?actorKind=betreiber','?rolle=betreiber','?Role=betreiber','?actor_kind=betreiber'])
    assert.equal((await call(kiToken(),'POST',P+'/eintraege/dk_faq'+query,{values:faq('f2')})).status,400,query);
  assert.equal((await call(kiToken(),'GET',P+'/vorschau?rolle=betreiber')).status,400,'auch beim Lesen');
  assert.equal(await logCount(db),before,'nichts gespeichert');
  const created=await call(kiToken(),'POST',P+'/eintraege/dk_faq',{values:faq('f2')},{headers:{'x-rolle':'betreiber','x-actor-kind':'betreiber'}});
  assert.equal(created.status,201);
  const [entry]=await listChanges(db,{entity:'dk_faq',entityId:'f2'});
  assert.deepEqual([entry.actor_kind,entry.actor],['ki','ki:mcp:g1'],'Kopfzeilen ändern die Rolle nicht');
  assert.equal((await db.prepare("SELECT status FROM dk_faq WHERE id='f2'").first()).status,'entwurf');
  assert.equal((await call(kiToken(),'POST',P+'/eintraege/dk_faq',{values:{...faq('f3'),status:'aktiv'}})).status,403,'KI legt nie aktiv an');
  const readOnly=await call(kiReadOnly(),'POST',P+'/eintraege/dk_faq',{values:faq('f4')});
  assert.deepEqual([readOnly.status,/nur lesen/.test(readOnly.data.error)],[403,true],'Verbindung ohne Entwurfsrecht schreibt nichts');
  assert.equal((await call(kiReadOnly(),'GET',P+'/vorschau')).status,200,'lesen bleibt erlaubt');
});

test('Rechte-Matrix: KI lesen und Entwurf, Mitarbeiter nur lesen (B-6), alles andere nur Betreiber',()=>{
  const forOthers=Object.entries(DATENKERN_ACTIONS).filter(([,roles])=>roles.some(role=>role!=='betreiber')).map(([action])=>action);
  assert.deepEqual(forOthers,['lesen','entwurf']);
  assert.deepEqual(DATENKERN_ACTIONS.entwurf,['betreiber','ki'],'B-6: kein Entwurf vom Mitarbeiter');
  for(const action of ['veroeffentlichen','rueckgaengig','papierkorb','wiederherstellen','zuruecksetzen','reihenfolge','protokoll','freigaben','bild_hochladen'])
    assert.deepEqual(DATENKERN_ACTIONS[action],['betreiber'],action);
  assert.ok(Object.isFrozen(DATENKERN_ACTIONS)&&Object.isFrozen(DATENKERN_ACTIONS.lesen));
});

test('KI kann nicht veröffentlichen, zurücknehmen, löschen, zurücksetzen, sortieren oder hochladen; Gegenprobe Betreiber',async t=>{
  const {db,call}=await fixture(t);
  assert.equal((await call(ownerAuth(),'POST',P+'/eintraege/dk_faq',{values:{...faq('dauer'),status:'aktiv'}})).status,201);
  const forbidden=[['POST','/veroeffentlichen',{expectedRevision:0}],['POST','/rueckgaengig',{toRevision:1,expectedRevision:1}],
    ['POST','/eintraege/dk_faq/dauer/papierkorb',{version:1}],['POST','/eintraege/dk_faq/dauer/wiederherstellen',{version:1}],
    ['POST','/eintraege/dk_faq/dauer/zuruecksetzen',{version:1,toVersion:1}],['POST','/reihenfolge/dk_faq',{order:[{id:'dauer',version:1}]}],
    ['PATCH','/eintraege/dk_faq/dauer',{version:1,changes:{answer:'KI ändert einen aktiven Eintrag.'}}],
    ['PATCH','/eintraege/dk_opening_hours/mo',{version:1,changes:{note:'Vorschlag'}}],
    ['GET','/protokoll'],['GET','/papierkorb'],['GET','/freigaben'],['GET','/freigabe-pruefung']];
  for(const auth of [kiToken(),kiAssistantAuth(),staffGranted()])for(const [method,path,body] of forbidden){
    const result=await call(auth,method,P+path,body);
    assert.equal(result.status,403,datenkernActor(auth).actor+' '+method+' '+path);
  }
  const form=new FormData();form.set('kennung','bild');
  assert.equal((await call(kiToken(),'POST',P+'/medien',undefined,{form})).status,403,'KI lädt keine Bilder hoch');
  assert.deepEqual(await listReleases(db),[],'nichts veröffentlicht');
  // Gegenprobe: dieselben Wege funktionieren für den Betreiber.
  const published=await call(ownerAuth(),'POST',P+'/veroeffentlichen',{expectedRevision:0,note:'Erste Freigabe',pruefsumme:await pruefsumme(call)});
  assert.deepEqual([published.status,published.data.revision],[201,1]);
  assert.equal((await call(ownerAuth(),'GET',P+'/freigaben')).data.length,1);
  assert.equal((await call(ownerAuth(),'POST',P+'/eintraege/dk_faq/dauer/papierkorb',{version:1})).status,200);
  assert.equal((await call(ownerAuth(),'GET',P+'/papierkorb')).data.length,1);
  assert.equal((await call(ownerAuth(),'POST',P+'/eintraege/dk_faq/dauer/wiederherstellen',{version:2})).status,200);
  assert.ok((await call(ownerAuth(),'GET',P+'/protokoll?entity=dk_faq&id=dauer')).data.length>=3);
  const live=await call(ownerAuth(),'GET',P+'/live');
  // V10-Gate offen (Lars 22.12.2026): Live ist genau die neueste Freigabe, Entwürfe nie.
  assert.deepEqual([live.status,live.data.live?.revision,live.data.gate.open],[200,1,true],'Gate offen: Freigabe 1 wirkt live');
});

test('Mitarbeiterrecht aus den zentralen Einstellungen: ohne Recht kein Zugriff, mit Recht nur ansehen (B-6)',async t=>{
  assert.equal(DATENKERN_STAFF_GRANT,'datenkern.ansehen');
  assert.match(readFileSync('server/workshop.mjs','utf8'),new RegExp(`WORKSHOP_GRANT='${WORKSHOP_GRANT.replace('.','\\.')}'`),'gleiches Werkstattrecht wie im Team');
  // Ab 2E-5 steht das Recht in den Einstellungen (server/team.mjs, nur mit Schalter an). Name aus dem Schalter, gleich wie hier.
  assert.match(readFileSync('server/team.mjs','utf8'),/\[DATENKERN_TEAM_GRANT\]:DATENKERN_TEAM_LABEL/,'Recht in den Einstellungen verdrahtet (Etappe 2E-5)');
  assert.match(readFileSync('server/datenkern-schalter.mjs','utf8'),new RegExp(`DATENKERN_TEAM_GRANT='${DATENKERN_STAFF_GRANT.replace('.','\\.')}'`),'gleiches Recht im Schalter');
  const {call}=await fixture(t);
  assert.equal((await call(staffPlain(),'GET',P+'/vorschau')).status,403);
  assert.equal((await call(staffPlain(),'POST',P+'/eintraege/dk_faq',{values:faq('a')})).status,403);
  assert.equal((await call(staffGranted(),'GET',P+'/vorschau')).status,200);
  // B-6 (Lars 22.12.2026): Editor strikt nur Lars. Mitarbeiter mit Recht sehen den Arbeitsstand, ändern aber nichts.
  assert.equal((await call(staffGranted(),'POST',P+'/eintraege/dk_faq',{values:faq('a')})).status,403,'kein Entwurf vom Mitarbeiter');
  assert.equal((await call(ownerAuth(),'POST',P+'/eintraege/dk_faq',{values:faq('a')})).status,201);
  assert.equal((await call(staffGranted(),'PATCH',P+'/eintraege/dk_faq/a',{version:1,changes:{answer:'Eine bessere Antwort für die Kundschaft.'}})).status,403,'auch keinen Entwurf von Lars ändern');
  assert.equal((await call(staffGranted(),'PATCH',P+'/eintraege/dk_faq/a',{version:1,changes:{status:'aktiv'}})).status,403,'Mitarbeiter gibt nicht frei');
  assert.equal((await call(staffGranted(),'PATCH',P+'/eintraege/dk_opening_hours/mo',{version:1,changes:{note:'Vorschlag'}})).status,403,'aktive Einträge nur Betreiber');
  assert.equal((await call(staffGranted(),'POST',P+'/eintraege/dk_faq',{values:faq('b')},{noOrigin:true})).status,403,'Sitzung braucht eigenen Ursprung');
});

test('Betreiber: Entwurf → Freigabe → Rückgängig über die API; veraltete Version 409; live ist die neueste Freigabe',async t=>{
  const {call}=await fixture(t);
  assert.equal((await call(ownerAuth(),'POST',P+'/eintraege/dk_faq',{values:{...faq('dauer'),status:'aktiv'}})).status,201);
  assert.equal((await call(ownerAuth(),'GET',P+'/vorschau')).data.content.faq.length,1);
  assert.equal((await call(ownerAuth(),'GET',P+'/vorschau?stand=freigabe')).data.content.faq.length,1);
  assert.equal((await call(ownerAuth(),'POST',P+'/veroeffentlichen',{expectedRevision:0,pruefsumme:await pruefsumme(call)})).data.revision,1);
  assert.equal((await call(ownerAuth(),'PATCH',P+'/eintraege/dk_faq/dauer',{version:1,changes:{answer:'Geänderte Antwort im Arbeitsstand.'}})).data.version,2);
  assert.equal((await call(ownerAuth(),'PATCH',P+'/eintraege/dk_faq/dauer',{version:1,changes:{answer:'Veraltet.'}})).status,409);
  assert.equal((await call(ownerAuth(),'POST',P+'/veroeffentlichen',{expectedRevision:1,pruefsumme:await pruefsumme(call)})).data.revision,2);
  assert.equal((await call(ownerAuth(),'POST',P+'/veroeffentlichen',{expectedRevision:1,pruefsumme:await pruefsumme(call)})).status,409,'Freigabe-Stand veraltet');
  assert.equal((await call(ownerAuth(),'POST',P+'/rueckgaengig',{toRevision:1,expectedRevision:2,pruefsumme:await pruefsumme(call,1)})).data.revision,3);
  assert.equal((await call(ownerAuth(),'GET',P+'/freigabe')).data.content.faq[0].answer,faq('dauer').answer);
  assert.equal((await call(ownerAuth(),'POST',P+'/eintraege/dk_faq/dauer/zuruecksetzen',{version:2,toVersion:1})).data.version,3);
  assert.deepEqual((await call(ownerAuth(),'POST',P+'/reihenfolge/dk_faq',{order:[{id:'dauer',version:3}]})).data,{versions:{dauer:4}});
  const rows=(await call(ownerAuth(),'GET',P+'/eintraege/dk_faq')).data;
  assert.deepEqual(rows.map(row=>[row.id,row.version,row.status]),[['dauer',4,'aktiv']]);
  // Gate offen: live ist Freigabe 3 (Rückgängig auf 1), der spätere Entwurf (Version 4) wirkt nicht.
  const live=(await call(ownerAuth(),'GET',P+'/live')).data.live;
  assert.equal(live.revision,3);
  assert.equal(live.content.faq[0].answer,faq('dauer').answer,'Entwurf ist nicht live');
});

test('Faktenwächter und Slogan gelten auch über die API',async t=>{
  const {call}=await fixture(t);
  assert.match((await call(ownerAuth(),'POST',P+'/eintraege/dk_faq',{values:faq('preis',{answer:'Classic ab 149 €.'})})).data.error,/Preis/);
  assert.match((await call(ownerAuth(),'POST',P+'/eintraege/dk_faq',{values:faq('garantie',{answer:'Fünf Jahre Garantie auf die Versiegelung.'})})).data.error,/Garantie/);
  const slogan=await call(ownerAuth(),'PATCH',P+'/eintraege/dk_contents/slogan',{version:1,changes:{body:'No Compromises. Only Results.'}});
  assert.deepEqual([slogan.status,/Slogan/.test(slogan.data.error)],[422,true]);
  const check=await call(kiAssistantAuth(),'POST',P+'/text-pruefen',{text:'Termine am Wochenende nach Absprache möglich.'});
  assert.equal(check.status,200);
  assert.equal(check.data.problems.length,1);
  assert.match(check.data.problems[0],/O7/);
  assert.deepEqual((await call(kiAssistantAuth(),'POST',P+'/text-pruefen',{text:'No Compromise. Only Results.'})).data.problems,[]);
});

test('Ursprung, Format, Größe und Methode: fremde Seiten, Übergrößen und Löschen werden abgelehnt',async t=>{
  const {call}=await fixture(t);
  assert.match((await call(ownerAuth(),'POST',P+'/eintraege/dk_faq',{values:faq('a')},{headers:{origin:'https://fremd.example.invalid'}})).data.error,/Ursprung/);
  assert.equal((await call(ownerAuth(),'POST',P+'/eintraege/dk_faq',{values:faq('a')},{noOrigin:true})).status,403);
  assert.equal((await call(kiToken(),'POST',P+'/eintraege/dk_faq',{values:faq('a')},{noOrigin:true})).status,201,'Token-Zugang ohne Browser-Ursprung');
  assert.equal((await call(ownerAuth(),'POST',P+'/eintraege/dk_faq','{}',{headers:{'content-type':'text/plain'}})).status,415);
  assert.equal((await call(ownerAuth(),'POST',P+'/eintraege/dk_faq',{values:faq('b',{answer:'x'.repeat(300000)})})).status,413);
  assert.equal((await call(ownerAuth(),'POST',P+'/eintraege/dk_faq','{kaputt')).status,400);
  assert.equal((await call(ownerAuth(),'POST',P+'/eintraege/dk_faq','[]')).status,400);
  assert.equal((await call(ownerAuth(),'POST',P+'/eintraege/dk_gibt_es_nicht',{values:{id:'x'}})).status,400);
  assert.equal((await call(ownerAuth(),'GET',P+'/unbekannt')).status,404);
  const removal=await call(ownerAuth(),'DELETE',P+'/eintraege/dk_faq/a');
  assert.deepEqual([removal.status,/Papierkorb/.test(removal.data.error)],[405,true]);
  const media=await call(ownerAuth(),'POST',P+'/eintraege/dk_media',{values:{id:'bild',file_name:'bild.jpg'}});
  assert.deepEqual([media.status,/Upload/.test(media.data.error)],[400,true],'Bilder nur über den Upload (Metadaten entfernen Pflicht)');
  assert.equal(await call(ownerAuth(),'GET','/api/anderes'),null,'fremde Pfade gehören nicht zum Datenkern');
  const response=await call(ownerAuth(),'GET',P+'/vorschau');
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
});

// Künstliches JPEG mit EXIF (inkl. GPS-Zeiger) – keine echten Fotos.
function jpegWithExif(){
  const segment=(marker,payload)=>Buffer.concat([Buffer.from([0xFF,marker,(payload.length+2)>>8,(payload.length+2)&255]),payload]);
  const ifd=Buffer.alloc(18);ifd.writeUInt16BE(1,0);ifd.writeUInt16BE(0x8825,2);ifd.writeUInt16BE(4,4);ifd.writeUInt32BE(1,6);
  return Buffer.concat([Buffer.from([0xFF,0xD8]),segment(0xE0,Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0','latin1')),
    segment(0xE1,Buffer.concat([Buffer.from('Exif\0\0MM\0*\0\0\0\x08','latin1'),ifd])),
    segment(0xC0,Buffer.from([8,0,48,0,64,3,1,0x22,0,2,0x11,1,3,0x11,1])),segment(0xDA,Buffer.from([3,1,0,2,0x11,3,0x11,0,0x3F,0])),
    Buffer.from([0x12,0x34,0xFF,0xD9])]);
}
const uploadForm=(fields={},bytes=jpegWithExif(),type='image/jpeg')=>{
  const form=new FormData();
  const values={kennung:'werkstatt-01',dateiname:'werkstatt-01.jpg',alt_text:'Schwarzer Kombi nach der Aufbereitung',herkunft:'eigen',...fields};
  for(const [key,value] of Object.entries(values))if(value!==undefined)form.set(key,value);
  form.set('datei',new Blob([bytes],{type}),'upload');
  return form;
};

test('Bild-Upload: nur Betreiber, Metadaten weg vor der Ablage, Eintrag startet als Entwurf',async t=>{
  const {db,call,stored}=await fixture(t);
  assert.equal((await call(staffGranted(),'POST',P+'/medien',undefined,{form:uploadForm()})).status,403);
  assert.match((await call(ownerAuth(),'POST',P+'/medien',undefined,{form:uploadForm({alt_text:undefined})})).data.error,/Alt-Text/);
  assert.match((await call(ownerAuth(),'POST',P+'/medien',undefined,{form:uploadForm({herkunft:'stock'})})).data.error,/eigene Bilder/);
  assert.equal((await call(ownerAuth(),'POST',P+'/medien',undefined,{form:uploadForm({},Buffer.from('GIF89a\x01\0\x01\0','latin1'),'image/gif')})).status,415);
  assert.equal((await call(ownerAuth(),'POST',P+'/medien',undefined,{form:uploadForm(),noOrigin:true})).status,403);
  assert.equal(stored.size,0,'nichts abgelegt');
  const result=await call(ownerAuth(),'POST',P+'/medien',undefined,{form:uploadForm()});
  assert.equal(result.status,201);
  assert.deepEqual(result.data.removed,['exif']);
  assert.equal(result.data.gpsRemoved,true);
  const file=stored.get(result.data.sha256);
  assert.ok(file&&!file.bytes.includes('Exif'),'abgelegte Datei ohne EXIF');
  assert.equal(file.mime,'image/jpeg');
  const row=await db.prepare("SELECT status,origin,metadata_removed,sha256 FROM dk_media WHERE id='werkstatt-01'").first();
  assert.deepEqual([row.status,row.origin,row.metadata_removed,row.sha256],['entwurf','eigen',1,result.data.sha256]);
  const {call:noStore}=await fixture(t,{mediaStore:null});
  assert.equal((await noStore(ownerAuth(),'POST',P+'/medien',undefined,{form:uploadForm()})).status,503,'ohne Ablage kein Upload');
});

test('Interne Fehler verraten keine Details',async()=>{
  const db={prepare(){throw new Error('SQLITE_IOERR /var/lib/geheim/panel.db');}};
  const response=await handleDatenkernApi(new Request(ORIGIN+P+'/vorschau'),{db,auth:ownerAuth(),origin:ORIGIN});
  const data=await response.json();
  assert.equal(response.status,500);
  assert.ok(!JSON.stringify(data).includes('geheim'));
  assert.match(data.error,/Interner Fehler/);
});

test('Korrektur-Etappe: Abweichungen nur für Lars lesbar; Veröffentlichen und Rückgängig nehmen „bestaetigt“ an',async t=>{
  const {db,call}=await fixture(t);
  const sat=await call(ownerAuth(),'PATCH',P+'/eintraege/dk_opening_hours/sa',{version:1,changes:{closed:false,opens:'09:00',closes:'13:00'}});
  assert.equal(sat.status,200);
  const list=await call(ownerAuth(),'GET',P+'/abweichungen');
  assert.equal(list.status,200);
  assert.deepEqual(list.data.abweichungen.map(item=>item.code),['oeffnungszeiten:sa']);
  for(const auth of [staffGranted(),kiToken()])assert.equal((await call(auth,'GET',P+'/abweichungen')).status,403,'nur Betreiber');
  assert.equal((await call(ownerAuth(),'GET',P+'/abweichungen?freigabe=abc')).status,400);
  assert.equal((await call(ownerAuth(),'GET',P+'/abweichungen?freigabe=9')).status,404);
  const hash=await pruefsumme(call);
  const blocked=await call(ownerAuth(),'POST',P+'/veroeffentlichen',{expectedRevision:0,note:null,pruefsumme:hash});
  assert.equal(blocked.status,409);assert.match(blocked.data.error,/Bestätigung fehlt.*Samstag/);
  assert.equal((await call(ownerAuth(),'POST',P+'/veroeffentlichen',{expectedRevision:0,note:null,pruefsumme:hash,bestaetigt:'oeffnungszeiten:sa'})).status,422);
  const ok=await call(ownerAuth(),'POST',P+'/veroeffentlichen',{expectedRevision:0,note:'Samstag bestätigt',pruefsumme:hash,bestaetigt:['oeffnungszeiten:sa']});
  assert.equal(ok.status,201);
  const released=await call(ownerAuth(),'GET',P+'/freigabe');
  assert.deepEqual(released.data.confirmed.map(item=>item.code),['oeffnungszeiten:sa']);
  // KI/Mitarbeiter: Sonntag öffnen geht nicht, auch nicht über einen Entwurf.
  const sunday=await call(staffGranted(),'POST',P+'/eintraege/dk_opening_hours',{values:{id:'2027-04-05',label:'Ostermontag',closed:false,opens:'09:00',closes:'12:00'}});
  assert.equal(sunday.status,403);assert.match(sunday.data.error,/nur Lars/);
  assert.equal((await listReleases(db)).length,1);
});
