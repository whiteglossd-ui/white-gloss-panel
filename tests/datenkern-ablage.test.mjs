// Etappe 2E-3: Bildablage, Sicherung, Ratenbegrenzung des Datenkerns.
// Testspezifikation: docs/panel-zentrale/2026-12-21-etappe-2e-testspezifikation.md (T3.1–T3.8, Gegenproben G14–G18).
// Alles über das echte Panel mit Schalter (App → Schalter → API → Ablage) und einem privaten Speicher in einem
// temporären Ordner. Nur synthetische Bilder, keine Kundendaten, kein Server. V10-Gate bleibt zu.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {mkdtemp,mkdir,readdir,readFile,rm} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,dirname,basename} from 'node:path';
import {PanelDatabase,PrivateBucket} from '../server/storage.mjs';
import {createApplication,requestBodyLimit} from '../server/application.mjs';
import {digest,limited} from '../server/auth.mjs';
import {backupData} from '../server/backup.mjs';
import {handleDatenkernApi} from '../server/datenkern-api.mjs';
import {teamAuth,DATENKERN_STAFF_GRANT} from '../server/datenkern-rechte.mjs';
import {MEDIA_BYTES} from '../server/media-upload.mjs';
import {V10_LIVE_GATE} from '../src/datenkern.mjs';

const origin='https://panel.example.invalid';
const MB=1024*1024;
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const V1=JSON.parse(readFileSync(new URL('./fixtures/datenkern-v1-2e2k.json',import.meta.url),'utf8'));

/** Temporärer Datenordner (nur im System-Temp, wird danach entfernt). */
async function tempData(t){
  const root=await mkdtemp(resolve(tmpdir(),'white-gloss-panel-test-'));
  t.after(async()=>{assert.equal(dirname(root),resolve(tmpdir()));assert.ok(basename(root).startsWith('white-gloss-panel-test-'));await rm(root,{recursive:true,force:true});});
  const data=resolve(root,'data');await mkdir(data);
  return {root,data};
}

/**
 * Panel mit Schalter, echter Datenbank-Datei und echtem privatem Speicher.
 * @param {any} t @param {{bucket?:(real:PrivateBucket)=>any,before?:(db:PanelDatabase)=>void}} [options]
 */
async function panel(t,{bucket,before}={}){
  const {root,data}=await tempData(t);
  const db=new PanelDatabase(resolve(data,'panel.sqlite'));
  t.after(()=>db.close());
  before?.(db);
  const real=new PrivateBucket(resolve(data,'uploads'));
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:db,
    BUCKET:bucket?bucket(real):real,ASSETS:{fetch:async()=>new Response('asset')},PANEL_DATENKERN_ENABLED:'true'};
  const app=await createApplication(env);
  const session=email=>{const raw=randomBytes(32).toString('hex');db.sql.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(raw),email,Date.now()+3600000,Date.now());return '__Host-wg-session='+raw;};
  const owner=session('owner@example.invalid');
  async function call(method,path,{body,form,cookie=owner}={}){
    const headers={origin,...(cookie?{cookie}:{}),...(body===undefined?{}:{'content-type':'application/json'})};
    const response=await app.fetch(new Request(origin+'/api/datenkern'+path,{method,headers,body:form??(body===undefined?undefined:JSON.stringify(body))}));
    const text=await response.text();
    return {status:response.status,data:text?JSON.parse(text):null};
  }
  const upload=(fields={},bytes=jpeg(),cookie=owner)=>call('POST','/medien',{form:uploadForm(fields,bytes),cookie});
  const count=table=>db.sql.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  const files=async()=>(await readdir(resolve(data,'uploads')).catch(()=>[])).sort();
  return {env,app,db,data,root,real,owner,session,call,upload,count,files};
}

/** Künstliches JPEG (keine echten Fotos). seed macht das Bild eindeutig, scan bestimmt die Größe, exif hängt EXIF mit GPS-Zeiger an. */
function jpeg({seed=0,scan=16,exif=false}={}){
  const segment=(marker,payload)=>Buffer.concat([Buffer.from([0xFF,marker,(payload.length+2)>>8,(payload.length+2)&255]),payload]);
  const ifd=Buffer.alloc(18);ifd.writeUInt16BE(1,0);ifd.writeUInt16BE(0x8825,2);ifd.writeUInt16BE(4,4);ifd.writeUInt32BE(1,6);
  const data=Buffer.alloc(scan,0x55);data[0]=seed&0x7F;data[1]=(seed>>7)&0x7F;data[2]=(seed>>14)&0x7F;
  return Buffer.concat([Buffer.from([0xFF,0xD8]),segment(0xE0,Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0','latin1')),
    ...(exif?[segment(0xE1,Buffer.concat([Buffer.from('Exif\0\0MM\0*\0\0\0\x08','latin1'),ifd]))]:[]),
    segment(0xC0,Buffer.from([8,0,48,0,64,3,1,0x22,0,2,0x11,1,3,0x11,1])),segment(0xDA,Buffer.from([3,1,0,2,0x11,3,0x11,0,0x3F,0])),
    data,Buffer.from([0xFF,0xD9])]);
}
function uploadForm(fields={},bytes=jpeg()){
  const form=new FormData();
  const values={kennung:'werkstatt-01',dateiname:'werkstatt-01.jpg',alt_text:'Schwarzer Kombi nach der Aufbereitung',herkunft:'eigen',...fields};
  for(const [key,value] of Object.entries(values))if(value!==undefined)form.set(key,value);
  form.set('datei',new Blob([bytes],{type:'image/jpeg'}),'upload');
  return form;
}
const mapping=(db,hash)=>db.sql.prepare('SELECT sha256,file_id,mime,byte_size FROM dk_media_files WHERE sha256=?').get(hash);

test('T3.1 Upload: Datei unter eigener UUID im privaten Speicher, Zuordnung SHA-256 → Datei-ID, Prüfsumme der Datei = dk_media.sha256',async t=>{
  const p=await panel(t);
  const result=await p.upload({},jpeg({exif:true}));
  assert.equal(result.status,201,JSON.stringify(result.data));
  const media=p.db.sql.prepare("SELECT sha256,status,mime FROM dk_media WHERE id='werkstatt-01'").get();
  assert.equal(media.status,'entwurf','neues Bild startet als Entwurf');
  assert.equal(media.sha256,result.data.sha256);
  const row=mapping(p.db,media.sha256);
  assert.ok(row,'Zeile in dk_media_files');
  assert.match(row.file_id,UUID,'eigene Datei-ID (UUID), nicht die Prüfsumme');
  assert.notEqual(row.file_id,media.sha256);
  assert.equal(row.mime,'image/jpeg');
  assert.deepEqual(await p.files(),[row.file_id,row.file_id+'.json'].sort(),'genau eine Datei unter der Datei-ID, keine unter der Prüfsumme');
  const stored=await p.real.get(row.file_id);
  assert.equal(sha256(stored.body),media.sha256,'abgelegt ist genau die bereinigte Datei');
  assert.equal(row.byte_size,stored.body.byteLength);
  assert.ok(!Buffer.from(stored.body).includes('Exif'),'EXIF vor der Ablage entfernt');
  assert.equal(stored.httpMetadata.contentType,'image/jpeg');
  assert.ok(!JSON.stringify(result.data).includes(row.file_id),'Antwort verrät die interne Datei-ID nicht');
  assert.equal((await p.call('GET','/live')).data.live,null,'nichts veröffentlicht, also nichts live (Gate offen seit 22.12.2026)');
  assert.equal(V10_LIVE_GATE.open,true);
});

test('T3.2 Upload ohne Betreiber: andere Sitzung 403, ohne Sitzung 401, Mitarbeiter 403. Keine Datei, keine Zeile',async t=>{
  const p=await panel(t);
  const customer=p.session('kunde@example.invalid');
  assert.equal((await p.upload({},jpeg(),customer)).status,403,'angemeldet, aber nicht Betreiber');
  assert.equal((await p.call('POST','/medien',{form:uploadForm(),cookie:null})).status,401,'nicht angemeldet');
  const staff=teamAuth({id:'m1',enabled:true,permissions:['orders.read',DATENKERN_STAFF_GRANT]});
  const {createMediaStore}=await import('../server/datenkern-ablage.mjs');
  const response=await handleDatenkernApi(new Request(origin+'/api/datenkern/medien',{method:'POST',headers:{origin},body:uploadForm()}),
    {db:p.db,auth:staff,origin,mediaStore:createMediaStore(p.db,p.real),limit:async()=>false});
  assert.equal(response.status,403,'Mitarbeiter laden keine Bilder hoch');
  assert.deepEqual(await p.files(),[]);
  assert.equal(p.count('dk_media'),0);
  assert.equal(p.count('dk_media_files'),0);
});

test('T3.3 Doppeltes Bild: keine zweite Datei, klare Meldung (aktiv und im Papierkorb). Zweiter Versuch nach Fehler nutzt die vorhandene Datei',async t=>{
  const p=await panel(t);
  const image=jpeg({seed:1});
  const first=await p.upload({},image);
  assert.equal(first.status,201,JSON.stringify(first.data));
  const twice=await p.upload({kennung:'werkstatt-02'},image);
  assert.equal(twice.status,409);
  assert.match(twice.data.error,/schon in der Mediathek/);
  assert.match(twice.data.error,/werkstatt-01/,'Meldung nennt den vorhandenen Eintrag');
  assert.match(twice.data.error,/Nichts gespeichert/);
  assert.equal(p.count('dk_media'),1);assert.equal(p.count('dk_media_files'),1);
  assert.equal((await p.files()).length,2,'eine Datei plus Angaben');
  // Papierkorb: gleiches Bild wieder hochladen → Hinweis auf den Papierkorb statt einer zweiten Datei.
  assert.equal((await p.call('POST','/eintraege/dk_media/werkstatt-01/papierkorb',{body:{version:1}})).status,200);
  const trashed=await p.upload({kennung:'werkstatt-03'},image);
  assert.equal(trashed.status,409);
  assert.match(trashed.data.error,/Papierkorb/);
  assert.equal(p.count('dk_media'),1);assert.equal((await p.files()).length,2);
  // Eintrag scheitert nach der Ablage (Kennung schon vergeben): Datei und Zuordnung bleiben, beim zweiten Versuch keine zweite Datei.
  const other=jpeg({seed:2});
  const clash=await p.upload({kennung:'werkstatt-01'},other);
  assert.equal(clash.status,409);
  assert.equal(p.count('dk_media'),1,'kein Eintrag');
  const kept=mapping(p.db,sha256(other));
  assert.ok(kept,'Zuordnung zur abgelegten Datei bleibt (nichts gelöscht)');
  assert.equal((await p.files()).length,4);
  const retry=await p.upload({kennung:'werkstatt-04'},other);
  assert.equal(retry.status,201,JSON.stringify(retry.data));
  assert.equal((await p.files()).length,4,'keine zweite Datei');
  assert.equal(mapping(p.db,sha256(other)).file_id,kept.file_id);
});

test('T3.4 Sicherung: Datenkern-Bild liegt mit passender Prüfsumme im Archiv, Wiederherstellen liefert dieselben Bytes',async t=>{
  const p=await panel(t);
  assert.equal((await p.upload({},jpeg({seed:3,exif:true}))).status,201);
  const {sha256:hash}=p.db.sql.prepare("SELECT sha256 FROM dk_media WHERE id='werkstatt-01'").get();
  const {file_id:fileId}=mapping(p.db,hash);
  const original=Buffer.from((await p.real.get(fileId)).body);
  const saved=await backupData(p.data,resolve(p.root,'backups'));
  const manifest=JSON.parse(await readFile(resolve(saved.path,'manifest.json'),'utf8'));
  assert.equal(manifest.files.find(file=>file.name==='uploads/'+fileId)?.sha256,hash,'Datei im Archiv, Prüfsumme = dk_media.sha256');
  assert.ok(manifest.files.some(file=>file.name==='uploads/'+fileId+'.json'),'Angaben zur Datei im Archiv');
  const snapshot=new PanelDatabase(resolve(saved.path,'panel.sqlite'));
  try{assert.equal(snapshot.sql.prepare('SELECT file_id FROM dk_media_files WHERE sha256=?').get(hash).file_id,fileId);}finally{snapshot.close();}
  await p.real.delete(fileId);
  const restored=new PrivateBucket(resolve(saved.path,'uploads'));
  assert.deepEqual(Buffer.from((await restored.get(fileId)).body),original,'gleiche Bytes nach dem Wiederherstellen');
  // Beschädigte Datei: Sicherung wird nicht bestätigt.
  await p.real.put(fileId,Buffer.from('beschaedigt'),{httpMetadata:{contentType:'image/jpeg'}});
  await assert.rejects(backupData(p.data,resolve(p.root,'backups')),/Prüfsumme/);
});

test('T3.5 Bild von 20 MB erreicht den Datenkern (kein 413 durch die 16-MB-Grenze)',async t=>{
  const p=await panel(t);
  const image=jpeg({seed:4,scan:20*MB});
  const form=uploadForm({kennung:'gross-01'},image);
  const size=(await new Response(form).arrayBuffer()).byteLength;
  assert.ok(size>20*MB);
  assert.ok(requestBodyLimit('/api/datenkern/medien')>=size,'Server-Grenze für den Upload-Pfad reicht für 20 MB plus Formular');
  const result=await p.call('POST','/medien',{form});
  assert.equal(result.status,201,JSON.stringify(result.data));
  const row=mapping(p.db,result.data.sha256);
  assert.ok(row.byte_size>20*MB,'ganze Datei abgelegt');
});

test('T3.6 Grenze genau 26 MB nur für /api/datenkern/medien; darüber 413, bevor der ganze Körper gelesen ist',async t=>{
  assert.equal(requestBodyLimit('/api/datenkern/medien'),26*MB);
  assert.equal(requestBodyLimit('/api/datenkern/medien?x=1'),26*MB);
  for(const path of ['/api/datenkern/medien/x','/api/datenkern/medienx','/api/datenkern/eintraege/dk_faq','/api/datenkern/veroeffentlichen','/api/datenkern','/api/portal/me'])
    assert.equal(requestBodyLimit(path),16*MB,path+' bleibt bei 16 MB');
  for(const path of ['upload/a?kind=photo','chats/t/a/file?name=video.mov','kundenchat/a/file','order-media/a?stage=work','cloud/upload/fotos','accounting/document?name=scan.pdf'])
    assert.equal(requestBodyLimit('/api/'+path),MEDIA_BYTES,path+' unverändert');
  const p=await panel(t);
  // Mit Längenangabe: Abbruch vor dem ersten Lesen (höchstens ein Block Vorlauf). Ohne: Abbruch knapp über 25 MB plus Rahmen.
  const total=40*MB,chunk=MB;
  for(const withLength of [true,false]){
    let pulled=0;
    const body=new ReadableStream({pull(controller){if(pulled>=total){controller.close();return;}pulled+=chunk;controller.enqueue(new Uint8Array(chunk));}});
    const headers={origin,cookie:p.owner,'content-type':'multipart/form-data; boundary=x',...(withLength?{'content-length':String(total)}:{})};
    const response=await p.app.fetch(new Request(origin+'/api/datenkern/medien',{method:'POST',headers,body,duplex:'half'}));
    assert.equal(response.status,413,withLength?'mit Längenangabe':'ohne Längenangabe');
    assert.ok(pulled<=(withLength?2*MB:28*MB),'nicht ganz gelesen ('+pulled+' von '+total+')');
  }
  assert.deepEqual(await p.files(),[]);assert.equal(p.count('dk_media'),0);
});

/** Die Grenze zählt je voller Stunde. Der Test dauert länger als eine halbe Minute: Ohne feste Uhr fängt sie um :00 mittendrin neu an. */
const uhrAnhalten=t=>t.mock.timers.enable({apis:['Date'],now:Math.floor(Date.now()/3600000)*3600000+60000});

test('T3.7 Betreiber: höchstens 600 Änderungen je Stunde, dann 429 ohne Speichern; Lesen bleibt frei; nächste Stunde wieder frei',async t=>{
  uhrAnhalten(t);const p=await panel(t);
  const faq=i=>({values:{id:'grenze-'+i,question:'Wie lange dauert Termin '+i+'?',answer:'Das hängt vom Zustand ab.',shown_on:[]}});
  for(let i=1;i<=600;i++){const r=await p.call('POST','/eintraege/dk_faq',{body:faq(i)});assert.equal(r.status,201,i+': '+JSON.stringify(r.data));}
  const before=p.count('dk_faq'),log=p.count('dk_change_log');
  const blocked=await p.call('POST','/eintraege/dk_faq',{body:faq(601)});
  assert.equal(blocked.status,429);
  assert.match(blocked.data.error,/höchstens 600 je Stunde/);
  assert.match(blocked.data.error,/Nichts gespeichert/);
  assert.equal(p.count('dk_faq'),before);assert.equal(p.count('dk_change_log'),log);
  assert.equal((await p.call('PATCH','/eintraege/dk_faq/grenze-1',{body:{version:1,changes:{answer:'Neu'}}})).status,429,'auch Ändern');
  assert.equal((await p.call('GET','/vorschau')).status,200,'Lesen bleibt frei');
  p.db.sql.exec('UPDATE auth_rates SET bucket=bucket-1');
  assert.equal((await p.call('POST','/eintraege/dk_faq',{body:faq(601)})).status,201,'nächste Stunde wieder frei');
});

test('T3.7 Bild-Upload: höchstens 60 je Stunde, Texte prüfen höchstens 300 je Stunde; jeweils 429 ohne Speichern',async t=>{
  uhrAnhalten(t);const p=await panel(t);
  for(let i=1;i<=60;i++){const r=await p.upload({kennung:'bild-'+i},jpeg({seed:100+i}));assert.equal(r.status,201,i+': '+JSON.stringify(r.data));}
  const filesBefore=(await p.files()).length;
  const blocked=await p.upload({kennung:'bild-61'},jpeg({seed:161}));
  assert.equal(blocked.status,429);
  assert.match(blocked.data.error,/Bild-Uploads/);assert.match(blocked.data.error,/höchstens 60 je Stunde/);assert.match(blocked.data.error,/Nichts gespeichert/);
  assert.equal(p.count('dk_media'),60);assert.equal(p.count('dk_media_files'),60);assert.equal((await p.files()).length,filesBefore);
  assert.equal((await p.call('POST','/eintraege/dk_faq',{body:{values:{id:'frei',question:'Gilt die Bildgrenze auch hier?',answer:'Nein.',shown_on:[]}}})).status,201,'eigene Grenze je Art');
  for(let i=1;i<=300;i++){const r=await p.call('POST','/text-pruefen',{body:{text:'Text '+i}});assert.equal(r.status,200,String(i));}
  const text=await p.call('POST','/text-pruefen',{body:{text:'Text 301'}});
  assert.equal(text.status,429);assert.match(text.data.error,/Textprüfungen/);assert.match(text.data.error,/höchstens 300 je Stunde/);
  p.db.sql.exec('UPDATE auth_rates SET bucket=bucket-1');
  assert.equal((await p.upload({kennung:'bild-61'},jpeg({seed:161}))).status,201,'nächste Stunde wieder frei');
  assert.equal((await p.call('POST','/text-pruefen',{body:{text:'Text 302'}})).status,200);
});

// B-6 (Lars 22.12.2026): Mitarbeiter legen keine Entwürfe mehr an. Vorher: 120 je Stunde, dann 429.
test('T3.7 Mitarbeiter: kein Entwurf mehr (B-6), 403 ohne Speichern',async t=>{
  const p=await panel(t);
  const staff=teamAuth({id:'m1',enabled:true,permissions:['orders.read',DATENKERN_STAFF_GRANT]});
  let clock=Date.now();
  const limit=(subject,max)=>limited({DB:p.db},subject,clock,max);
  const draft=i=>handleDatenkernApi(new Request(origin+'/api/datenkern/eintraege/dk_faq',{method:'POST',headers:{origin,'content-type':'application/json'},
    body:JSON.stringify({values:{id:'team-'+i,question:'Frage vom Team '+i+'?',answer:'Antwort als Entwurf.',shown_on:[]}})}),{db:p.db,auth:staff,origin,limit});
  const before=p.count('dk_faq');
  const blocked=await draft(1);
  assert.equal(blocked.status,403);
  assert.match((await blocked.json()).error,/nur Lars/);
  assert.equal(p.count('dk_faq'),before,'nichts gespeichert');
  clock+=3600000;
  assert.equal((await draft(2)).status,403,'auch in der nächsten Stunde nicht');
});

test('T3.8 Ablage schlägt fehl: Fehlerantwort ohne Details, kein dk_media-Eintrag, keine Zuordnung',async t=>{
  const p=await panel(t,{bucket:real=>({get:key=>real.get(key),delete:key=>real.delete(key),stream:(...args)=>real.stream(...args),
    async put(){throw new Error('ENOSPC /var/lib/geheim/uploads');},async putStream(){throw new Error('ENOSPC /var/lib/geheim/uploads');}})});
  const result=await p.upload();
  assert.ok([500,503].includes(result.status),String(result.status));
  assert.ok(!JSON.stringify(result.data).includes('geheim'),'keine internen Details');
  assert.equal(p.count('dk_media'),0,'kein Eintrag ohne Datei');
  assert.equal(p.count('dk_media_files'),0,'keine Zuordnung ohne Datei');
});

// Migration v2 (D66): versioniert, Trigger werden neu angelegt, unbekannte Version → Datenkern 503, Panel läuft.

test('2E-3 Migration frisch: Version 7, dk_media_files mit Schutz (nie ändern, nie löschen)',async t=>{
  const p=await panel(t);
  assert.equal(p.db.sql.prepare('SELECT version FROM dk_schema_version').get().version,7);
  assert.equal(p.env.datenkernStatus.state,'an');
  assert.equal((await p.upload()).status,201);
  const row=p.db.sql.prepare('SELECT sha256 FROM dk_media_files').get();
  assert.throws(()=>p.db.sql.prepare('UPDATE dk_media_files SET file_id=? WHERE sha256=?').run('00000000-0000-4000-8000-000000000000',row.sha256),/nie geändert/);
  assert.throws(()=>p.db.sql.prepare('DELETE FROM dk_media_files').run(),/nie gelöscht/);
  for(const [file,label] of [['0'.repeat(63),'Prüfsumme zu kurz'],['A'.repeat(64),'Großbuchstaben']])
    assert.throws(()=>p.db.sql.prepare('INSERT INTO dk_media_files(sha256,file_id,mime,byte_size,created_at) VALUES(?,?,?,?,?)').run(file,'00000000-0000-4000-8000-000000000001','image/jpeg',1,new Date().toISOString()),/CHECK/,label);
  assert.throws(()=>p.db.sql.prepare('INSERT INTO dk_media_files(sha256,file_id,mime,byte_size,created_at) VALUES(?,?,?,?,?)').run('b'.repeat(64),'b'.repeat(64),'image/jpeg',1,new Date().toISOString()),/CHECK/,'Datei-ID muss eine UUID sein');
});

test('2E-3 Migration v1 → v7 (Stand 7f47edb): Tabelle neu, Trigger neu, Freigabe und Daten unverändert, Selbstkontrolle grün',async t=>{
  const p=await panel(t,{before:db=>{for(const sql of V1.statements)db.sql.exec(sql);}});
  assert.equal(p.env.datenkernStatus.state,'an',JSON.stringify(p.env.datenkernStatus));
  assert.equal(p.db.sql.prepare('SELECT version FROM dk_schema_version').get().version,7);
  // Vergleich mit dem unveränderten Stand v1 (gleiche Fixture, ohne Migration): jede alte Tabelle Zeile für Zeile gleich.
  const original=new PanelDatabase(':memory:');
  try{
    for(const sql of V1.statements)original.sql.exec(sql);
    const tables=original.sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name GLOB 'dk_*' AND name<>'dk_schema_version' ORDER BY name").all().map(row=>row.name);
    assert.ok(tables.includes('dk_releases')&&tables.length>=14);
    // Der Start ergänzt neue Zeilen (Texte der Webseite, Konfigurator, Paketmodell vom 24.12.2026) und stellt Startwerte um, die Lars nie
    // geändert hat. Alles andere bleibt Zeile für Zeile gleich, und das alte Protokoll steht unverändert vorn.
    const {fragenSeedRows}=await import('../src/konfigurator-fragen.mjs');
    const {webseiteStartzeilen}=await import('../src/webseite-startbestand.mjs');
    const aktiv=new Set([...fragenSeedRows(),...webseiteStartzeilen()].map(item=>item.values.id));
    const key=row=>row.id??row.revision;
    for(const table of tables){
      const now=new Map(p.db.sql.prepare(`SELECT * FROM ${table}`).all().map(row=>[key(row),row])),umgestellt=[];
      for(const alt of original.sql.prepare(`SELECT * FROM ${table}`).all()){
        const neu=now.get(key(alt));assert.ok(neu,table+' '+key(alt)+' ist noch da');
        if(neu.version!==alt.version){umgestellt.push(alt);assert.equal(neu.updated_by_kind,'system',table+' '+alt.id);continue;}
        assert.deepEqual(Object.fromEntries(Object.keys(alt).map(column=>[column,neu[column]])),{...alt},table+' '+key(alt)+' unverändert');
      }
      assert.ok(umgestellt.length===0||['dk_packages','dk_price_rules','dk_vehicle_classes'].includes(table),table+': nichts umgestellt');
      assert.ok(umgestellt.every(row=>row.updated_by_kind==='system'),table+': Änderungen von Lars bleiben');
      for(const row of now.values())if(/^konfigurator/.test(String(row.id??''))&&'status' in row)assert.equal(row.status,aktiv.has(row.id)?'aktiv':'entwurf',table+' '+row.id+': nur Entwurf');
    }
    const {loadDraftRelease}=await import('../src/datenkern.mjs'),{PRICE_MODEL_V10}=await import('../src/price-engine-v10.mjs');
    assert.deepEqual((await loadDraftRelease(p.db)).priceModel,structuredClone(PRICE_MODEL_V10),'Arbeitsstand ergibt danach das Paketmodell vom 24.12.2026');
  }finally{original.close();}
  assert.equal(p.count('dk_media_files'),0);
  const {checkDatenkernSchema,applyDatenkernMigrations}=await import('../src/datenkern-migration.mjs');
  const reference=new PanelDatabase(':memory:');
  try{await applyDatenkernMigrations(reference);assert.deepEqual(await checkDatenkernSchema(p.db,reference),[]);}finally{reference.close();}
  assert.equal((await p.upload()).status,201,'Upload nach dem Nachrüsten');
  assert.equal((await p.call('GET','/freigaben')).data.length,1,'alte Freigabe bleibt');
});

test('2E-3 Migration v1 mit fremdem dk_-Trigger: nichts gelöscht, nichts geändert, Version bleibt 1, Datenkern 503',async t=>{
  const p=await panel(t,{before:db=>{for(const sql of V1.statements)db.sql.exec(sql);db.sql.exec(`CREATE TRIGGER dk_fremd_trigger AFTER INSERT ON dk_faq BEGIN SELECT 1; END`);}});
  assert.equal(p.env.datenkernStatus.state,'fehler');
  assert.match(p.env.datenkernStatus.reason,/Trigger dk_fremd_trigger/);
  assert.equal(p.db.sql.prepare('SELECT version FROM dk_schema_version').get().version,1);
  assert.equal(p.db.sql.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='dk_media_files'").get().n,0);
  assert.ok(p.db.sql.prepare("SELECT 1 FROM sqlite_master WHERE name='dk_fremd_trigger'").get());
  assert.equal((await p.call('GET','/vorschau')).status,503);
  assert.equal((await p.app.fetch(new Request(origin+'/healthz'))).status,200,'Panel läuft weiter');
});

test('2E-3 Gleichzeitiger Start auf Stand v1 (Panel und Wartungsdienst): beide ohne Fehler, Version 7, Schema wie frisch',async t=>{
  const {applyDatenkernMigrations,checkDatenkernSchema}=await import('../src/datenkern-migration.mjs');
  const {data}=await tempData(t);
  const file=resolve(data,'panel.sqlite');
  const seed=new PanelDatabase(file);for(const sql of V1.statements)seed.sql.exec(sql);seed.close();
  const first=new PanelDatabase(file),second=new PanelDatabase(file),reference=new PanelDatabase(':memory:');
  t.after(()=>{first.close();second.close();reference.close();});
  const results=await Promise.allSettled([applyDatenkernMigrations(first),applyDatenkernMigrations(second)]);
  assert.deepEqual(results.map(result=>result.status),['fulfilled','fulfilled'],results.map(result=>result.reason?.message).join(' | '));
  assert.equal(first.sql.prepare('SELECT version FROM dk_schema_version').get().version,7);
  await applyDatenkernMigrations(reference);
  assert.deepEqual(await checkDatenkernSchema(first,reference),[]);
});

// B-4 (Antigravity, 22.12.2026): Die Vorschau-Datei behält auch nach der zentralen Absicherung ihre eigene CSP (sandbox) und no-store.
test('B-4 Bilddatei durch die echte App: CSP sandbox bleibt, Cache no-store, nosniff, kein Rahmen',async t=>{
  const p=await panel(t);
  assert.equal((await p.upload({},jpeg({seed:7}))).status,201);
  const response=await p.app.fetch(new Request(origin+'/api/datenkern/medien/werkstatt-01',{headers:{cookie:p.owner}}));
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'image/jpeg');
  assert.match(response.headers.get('content-security-policy')??'',/^sandbox; default-src 'none'$/,'zentrale CSP überschreibt die Bild-CSP nicht');
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  assert.equal(response.headers.get('x-frame-options'),'DENY');
});
