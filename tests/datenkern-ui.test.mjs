// Datenkern Etappe 2D: Oberfläche „Webseite & Preise“ (jsdom, Serverlogik im Prozess, kein Server).
// Entwurf ansehen/bearbeiten, Vorschau mit Unterschied, Veröffentlichen/Rückgängig nur Betreiber, Papierkorb statt Löschen,
// Protokoll, Fotos mit Pflicht-Alt-Text. Noch nicht verdrahtet (2E): kein Eintrag in Navigation, Build oder Server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {PanelDatabase} from '../server/storage.mjs';
import {applyDatenkernSchema,seedDatenkern,createEntry,updateEntry,loadReleaseCheck,listReleases,DATENKERN_TABLES} from '../src/datenkern.mjs';
import {handleDatenkernApi} from '../server/datenkern-api.mjs';
import {ownerAuth,teamAuth,DATENKERN_STAFF_GRANT} from '../server/datenkern-rechte.mjs';
import {DATENKERN_UI_SECTIONS,DATENKERN_UI_FIELDS,createDatenkernClient,mountDatenkernUi,releaseDiff} from '../src/datenkern-ui.mjs';

const ORIGIN='https://panel.example.invalid';
const SEED='2026-12-21T01:00:00.000Z';
const staff=()=>teamAuth({id:'m1',enabled:true,permissions:[DATENKERN_STAFF_GRANT]});

async function fixture(t,{role='betreiber',auth=role==='betreiber'?ownerAuth():staff(),mediaStore}={}){
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:SEED});
  /** @type {{method:string,path:string,contentType:string|null,body:string,headers:Record<string,string>}[]} */ const requests=[];
  const stored=new Map();
  const store=mediaStore===null?undefined:{async put(hash,bytes,mime){stored.set(hash,{bytes:Buffer.from(bytes),mime});}};
  const fetchImpl=async(url,init={})=>{
    const request=new Request(new URL(url,ORIGIN),init);
    const copy=request.clone();
    const headers=Object.fromEntries(request.headers);
    requests.push({method:request.method,path:new URL(request.url).pathname+new URL(request.url).search,contentType:request.headers.get('content-type'),
      body:request.method==='GET'?'':headers['content-type']?.startsWith('multipart/')?'[multipart]':await copy.text(),headers});
    // Der Browser setzt den Ursprung selbst; hier wie im echten Panel derselbe Ursprung.
    const withOrigin=new Request(request,{headers:{...headers,origin:ORIGIN}});
    return await handleDatenkernApi(withOrigin,{db,auth,origin:ORIGIN,mediaStore:store})??new Response('{"error":"nicht gefunden"}',{status:404});
  };
  const dom=new JSDOM('<!doctype html><html lang="de"><body><div id="root"></div></body></html>');
  const root=dom.window.document.getElementById('root');
  const ui=mountDatenkernUi(root,{client:createDatenkernClient(fetchImpl),role});
  t.after(()=>ui.destroy());
  await ui.idle();
  const $=selector=>root.querySelector(selector);
  const $$=selector=>[...root.querySelectorAll(selector)];
  const click=async(target)=>{const node=typeof target==='string'?$(target):target;assert.ok(node,'Element fehlt: '+target);node.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true,cancelable:true}));await ui.idle();};
  const submit=async(form)=>{const node=typeof form==='string'?$(form):form;assert.ok(node,'Formular fehlt: '+form);node.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await ui.idle();};
  const fill=(form,values)=>{for(const [name,value] of Object.entries(values)){const field=form.elements.namedItem(name);assert.ok(field,'Feld fehlt: '+name);if(field.type==='checkbox')field.checked=Boolean(value);else field.value=value;}};
  const open=async id=>click(`[data-section="${id}"]`);
  return {db,dom,root,ui,requests,stored,$,$$,click,submit,fill,open,text:()=>root.textContent.replace(/\s+/g,' ')};
}
const faqValues={id:'dauer',question:'Wie lange dauert eine Keramikversiegelung?',answer:'Das hängt vom Zustand ab. Wir sagen es dir nach der Prüfung.',shown_on:''};

test('Bereiche und Felder decken den Datenkern vollständig ab',()=>{
  assert.deepEqual(DATENKERN_UI_SECTIONS.map(section=>section.id),['uebersicht','bearbeiten','konfigurator','preise','angebot','leistungen','faq','oeffnungszeiten','orte','inhalte','fotos','papierkorb','protokoll']);
  const covered=DATENKERN_UI_SECTIONS.flatMap(section=>section.tables??[]);
  assert.deepEqual([...covered].sort(),Object.keys(DATENKERN_TABLES).filter(table=>table!=='dk_bausteine').sort(),'jede Tabelle genau in einem Bereich');
  // dk_bausteine gehört zum Ratgeber vom 23.12.2026. Die Daten bleiben erhalten, wirken aber nicht mehr und haben keine Oberfläche.
  const compatible={text:['text','textarea','select','time'],int:['int','euro'],bool:['bool'],json:['list','json','zeilen','auswahl','aufschlaege','klassenpreise','bedingungen'],value:['value']};
  for(const [table,spec] of Object.entries(DATENKERN_TABLES).filter(([name])=>name!=='dk_bausteine')){
    const fields=DATENKERN_UI_FIELDS[table];
    assert.ok(fields,table);
    assert.deepEqual(Object.keys(fields.columns).sort(),Object.keys(spec.columns).sort(),table+': alle Spalten mit Beschriftung');
    assert.deepEqual(Object.keys(fields.fixed??{}).sort(),[...spec.fixed].sort(),table+': feste Felder');
    for(const [column,type] of Object.entries({...spec.columns,...Object.fromEntries(spec.fixed.map(column=>[column,spec.fixedTypes?.[column]??'text']))})){
      const field=fields.columns[column]??fields.fixed[column];
      assert.ok(typeof field.label==='string'&&field.label.length>1,table+'.'+column);
      assert.equal(field.kind.endsWith('?'),type.endsWith('?'),table+'.'+column+': Pflicht/optional wie im Datenkern');
      assert.ok(compatible[type.replace('?','')].includes(field.kind.replace('?','')),table+'.'+column+': '+field.kind+' passt zu '+type);
    }
  }
});

test('Übersicht: V10-Gate-Hinweis, Arbeitsstand und Veröffentlichen nur für den Betreiber',async t=>{
  const owner=await fixture(t);
  assert.match(owner.text(),/Webseite & Preise/);
  // Mit der Webseite verbunden (Lars 22.12.2026): Hinweis sagt, dass genau die neueste Freigabe live wirkt.
  assert.match(owner.$('[data-gate]').textContent,/Mit der Webseite verbunden/);
  assert.match(owner.$('[data-gate]').textContent,/Was du veröffentlichst/);
  assert.match(owner.text(),/Noch keine Freigabe/);
  assert.ok(owner.$('[data-action="veroeffentlichen-vorbereiten"]'),'Betreiber sieht Veröffentlichen');
  const team=await fixture(t,{role:'mitarbeiter'});
  assert.equal(team.$('[data-action="veroeffentlichen-vorbereiten"]'),null);
  assert.match(team.text(),/Veröffentlichen und Rückgängig macht nur Lars/);
  assert.deepEqual(team.$$('[data-section]').map(node=>node.dataset.section),['uebersicht','preise','leistungen','faq','oeffnungszeiten','orte','inhalte','fotos'],'kein Editor (B-2: nur Lars), kein Papierkorb, kein Protokoll');
  assert.ok(!team.requests.some(request=>/freigaben|protokoll|papierkorb/.test(request.path)),'Mitarbeiter fragt Betreiber-Listen nicht ab');
});

// B-6 (Antigravity, Lars 22.12.2026): Mitarbeiter sehen nur. Vorher: eigene Entwürfe anlegen und ändern.
test('Mitarbeiter: nur ansehen – kein „Neuer Entwurf“, kein „Bearbeiten“, kein Papierkorb, keine Anfrage an den Server',async t=>{
  const f=await fixture(t,{role:'mitarbeiter'});
  await f.open('faq');
  assert.equal(f.$('[data-action="neu"]'),null,'kein Anlegen');
  await f.open('oeffnungszeiten');
  const monday=f.$('[data-row="dk_opening_hours:mo"]');
  assert.equal(monday.querySelector('[data-action="bearbeiten"]'),null,'kein Bearbeiten');
  assert.match(monday.textContent,/Nur Lars ändert Inhalte der Webseite/);
  assert.equal(f.$('[data-action="papierkorb"]'),null);
  assert.equal(f.$$('[data-action="bearbeiten"]').length,0,'nirgends Bearbeiten');
  assert.ok(!f.requests.some(request=>request.method!=='GET'),'keine schreibende Anfrage');
});

test('Betreiber: Veröffentlichen zeigt vorher Unterschied und Gate, danach Rückgängig',async t=>{
  const f=await fixture(t);
  await f.open('faq');
  await f.click('[data-action="neu"][data-table="dk_faq"]');
  const form=f.$('form[data-form="neu"][data-table="dk_faq"]');
  f.fill(form,{...faqValues,status:'aktiv'});
  await f.submit(form);
  await f.open('uebersicht');
  assert.match(f.$('[data-diff]').textContent,/FAQ: 1 neu/);
  await f.click('[data-action="veroeffentlichen-vorbereiten"]');
  const dialog=f.$('[data-dialog]');
  assert.equal(dialog.hidden,false);
  assert.match(dialog.textContent,/FAQ: 1 neu/);
  assert.match(dialog.textContent,/V10/,'Dialog nennt das Gate');
  assert.match(dialog.textContent,/neue Angebote und Aufträge im Panel/,'Dialog sagt, wo die Preise noch gelten');
  assert.match(dialog.textContent,/auf der ganzen Webseite.*innerhalb weniger Minuten/,'Dialog sagt, wo und wann es wirkt');
  assert.match(dialog.textContent,/Bestehende Aufträge bleiben unverändert/);
  assert.ok(!f.requests.some(request=>request.path.endsWith('/veroeffentlichen')),'erst nach Bestätigung');
  dialog.querySelector('textarea[name="note"]').value='Erste FAQ';
  await f.click(dialog.querySelector('[data-action="veroeffentlichen"]'));
  const publish=f.requests.find(request=>request.path==='/api/datenkern/veroeffentlichen');
  const {pruefsumme,...publishBody}=JSON.parse(publish.body);
  assert.match(pruefsumme,/^[a-f0-9]{64}$/,'2E-2: Prüfsumme des gezeigten Stands');
  assert.deepEqual(publishBody,{expectedRevision:0,note:'Erste FAQ'});
  assert.match(f.text(),/Freigabe 1/);
  assert.match(f.$('[data-diff]').textContent,/Keine Änderung seit Freigabe 1/);
  assert.match(f.$('[data-gate]').textContent,/Mit der Webseite verbunden/,'Hinweis sagt, wo es wirkt');
  // Zweite Freigabe, dann zurück auf 1.
  await f.open('faq');
  await f.click(f.$('[data-row="dk_faq:dauer"] [data-action="bearbeiten"]'));
  const edit=f.$('form[data-form="bearbeiten"][data-table="dk_faq"]');
  edit.elements.namedItem('answer').value='Geänderte Antwort für die zweite Freigabe.';
  await f.submit(edit);
  await f.open('uebersicht');
  assert.match(f.$('[data-diff]').textContent,/FAQ: 1 geändert/);
  await f.click('[data-action="veroeffentlichen-vorbereiten"]');
  await f.click(f.$('[data-dialog] [data-action="veroeffentlichen"]'));
  await f.click('[data-action="rueckgaengig-vorbereiten"][data-revision="1"]');
  assert.match(f.$('[data-dialog]').textContent,/Freigabe 1/);assert.match(f.$('[data-dialog]').textContent,/neue Angebote und Aufträge im Panel/);
  await f.click(f.$('[data-dialog] [data-action="rueckgaengig"]'));
  const rollback=f.requests.find(request=>request.path==='/api/datenkern/rueckgaengig');
  const {pruefsumme:target,...rollbackBody}=JSON.parse(rollback.body);
  assert.equal(target,(await listReleases(f.db)).find(item=>item.revision===1).payload_hash,'2E-2: Prüfsumme der Ziel-Freigabe');
  assert.deepEqual(rollbackBody,{toRevision:1,expectedRevision:2,note:null});
  assert.match(f.text(),/Freigabe 3/);
});

test('Papierkorb statt Löschen; Wiederherstellen; nirgends „Löschen“',async t=>{
  const f=await fixture(t);
  await f.open('faq');
  await f.click('[data-action="neu"][data-table="dk_faq"]');
  f.fill(f.$('form[data-form="neu"][data-table="dk_faq"]'),faqValues);
  await f.submit('form[data-form="neu"][data-table="dk_faq"]');
  await f.click('[data-row="dk_faq:dauer"] [data-action="papierkorb"]');
  assert.match(f.$('[data-dialog]').textContent,/Papierkorb/);
  await f.click(f.$('[data-dialog] [data-action="papierkorb-bestaetigen"]'));
  assert.deepEqual(JSON.parse(f.requests.find(request=>request.path.endsWith('/dk_faq/dauer/papierkorb')).body),{version:1});
  assert.equal(f.$('[data-row="dk_faq:dauer"]'),null);
  await f.open('papierkorb');
  const trashed=f.$('[data-trash="dk_faq:dauer"]');
  assert.ok(trashed);
  await f.click(trashed.querySelector('[data-action="wiederherstellen"]'));
  assert.deepEqual(JSON.parse(f.requests.find(request=>request.path.endsWith('/wiederherstellen')).body),{version:2});
  for(const id of DATENKERN_UI_SECTIONS.map(section=>section.id)){
    await f.open(id);
    assert.ok(!/löschen|Löschen|DELETE/.test(f.root.innerHTML),id+': kein Löschen');
  }
  assert.ok(!f.requests.some(request=>request.method==='DELETE'));
});

test('Protokoll: Wer, was, wann; Verlauf und Zurücksetzen auf einen alten Stand',async t=>{
  const f=await fixture(t);
  await createEntry(f.db,{table:'dk_faq',values:{...faqValues,shown_on:[]},actor:'ki:mcp:g1',actorKind:'ki',now:'2026-12-21T02:00:00.000Z'});
  await f.open('faq');
  await f.click(f.$('[data-row="dk_faq:dauer"] [data-action="bearbeiten"]'));
  const edit=f.$('form[data-form="bearbeiten"][data-table="dk_faq"]');
  edit.elements.namedItem('answer').value='Lars verbessert die Antwort der KI.';
  await f.submit(edit);
  await f.open('protokoll');
  const log=f.$('[data-log]').textContent;
  assert.match(log,/KI/);
  assert.match(log,/Lars \(Betreiber\)/);
  assert.match(log,/System \(Startwerte\)/);
  assert.match(log,/angelegt/);
  assert.match(log,/geändert/);
  assert.ok(!/ki:mcp:g1|mitarbeiter:/.test(log),'keine internen Kennungen');
  await f.open('faq');
  await f.click(f.$('[data-row="dk_faq:dauer"] [data-action="verlauf"]'));
  await f.click(f.$('[data-history] [data-action="zuruecksetzen"][data-to="1"]'));
  await f.click(f.$('[data-dialog] [data-action="zuruecksetzen-bestaetigen"]'));
  assert.deepEqual(JSON.parse(f.requests.find(request=>request.path.endsWith('/zuruecksetzen')).body),{version:2,toVersion:1});
  assert.match(f.$('[data-row="dk_faq:dauer"]').textContent,/Version 3/);
});

// Künstliches JPEG mit EXIF (keine echten Fotos).
function jpegWithExif(){
  const segment=(marker,payload)=>Buffer.concat([Buffer.from([0xFF,marker,(payload.length+2)>>8,(payload.length+2)&255]),payload]);
  const ifd=Buffer.alloc(18);ifd.writeUInt16BE(1,0);ifd.writeUInt16BE(0x8825,2);ifd.writeUInt16BE(4,4);ifd.writeUInt32BE(1,6);
  return Buffer.concat([Buffer.from([0xFF,0xD8]),segment(0xE0,Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0','latin1')),
    segment(0xE1,Buffer.concat([Buffer.from('Exif\0\0MM\0*\0\0\0\x08','latin1'),ifd])),
    segment(0xC0,Buffer.from([8,0,48,0,64,3,1,0x22,0,2,0x11,1,3,0x11,1])),segment(0xDA,Buffer.from([3,1,0,2,0x11,3,0x11,0,0x3F,0])),
    Buffer.from([0x12,0x34,0xFF,0xD9])]);
}

test('Fotos: nur Betreiber, nur JPEG/PNG, Alt-Text und eigenes Bild Pflicht, Metadaten-Ergebnis sichtbar',async t=>{
  const f=await fixture(t);
  await f.open('fotos');
  const form=f.$('form[data-form="upload"]');
  const file=form.elements.namedItem('datei');
  assert.equal(file.getAttribute('accept'),'image/jpeg,image/png','HEIC/WebP bleiben offen (D41)');
  assert.equal(form.elements.namedItem('alt_text').required,true);
  assert.equal(form.elements.namedItem('herkunft').required,true);
  Object.defineProperty(file,'files',{value:[new File([jpegWithExif()],'werkstatt.jpg',{type:'image/jpeg'})],configurable:true});
  f.fill(form,{kennung:'werkstatt-01',alt_text:'',herkunft:true});
  await f.submit(form);
  assert.match(form.querySelector('[role="alert"]').textContent,/Alt-Text/);
  f.fill(form,{alt_text:'Schwarzer Kombi nach der Aufbereitung',herkunft:false});
  await f.submit(form);
  assert.match(form.querySelector('[role="alert"]').textContent,/eigenes Foto/);
  Object.defineProperty(file,'files',{value:[new File([Buffer.from('GIF89a')],'bild.gif',{type:'image/gif'})],configurable:true});
  f.fill(form,{herkunft:true});
  await f.submit(form);
  assert.match(form.querySelector('[role="alert"]').textContent,/JPEG oder PNG/);
  assert.ok(!f.requests.some(request=>request.path.endsWith('/medien')),'ungültig: nichts gesendet');
  Object.defineProperty(file,'files',{value:[new File([jpegWithExif()],'werkstatt.jpg',{type:'image/jpeg'})],configurable:true});
  await f.submit(form);
  const upload=f.requests.find(request=>request.path==='/api/datenkern/medien');
  assert.match(upload.contentType,/^multipart\/form-data/);
  assert.equal(f.stored.size,1);
  assert.match(f.text(),/Metadaten entfernt: EXIF \(mit GPS\)/);
  assert.match(f.$('[data-row="dk_media:werkstatt-01"]').textContent,/Entwurf/);
  const team=await fixture(t,{role:'mitarbeiter'});
  await team.open('fotos');
  assert.equal(team.$('form[data-form="upload"]'),null);
  assert.match(team.text(),/Fotos lädt nur Lars hoch/);
  const noStore=await fixture(t,{mediaStore:null});
  await noStore.open('fotos');
  const blocked=noStore.$('form[data-form="upload"]');
  Object.defineProperty(blocked.elements.namedItem('datei'),'files',{value:[new File([jpegWithExif()],'a.jpg',{type:'image/jpeg'})],configurable:true});
  noStore.fill(blocked,{kennung:'a-1',alt_text:'Schwarzer Kombi nach der Aufbereitung',herkunft:true});
  await noStore.submit(blocked);
  assert.match(blocked.querySelector('[role="alert"]').textContent,/Bildablage ist noch nicht eingerichtet/);
});

test('Faktenwächter, Slogan exakt, Öffnungszeiten ohne Wochenendtermine',async t=>{
  const f=await fixture(t);
  await f.open('faq');
  await f.click('[data-action="neu"][data-table="dk_faq"]');
  const form=f.$('form[data-form="neu"][data-table="dk_faq"]');
  f.fill(form,{...faqValues,answer:'Classic ab 149 €.'});
  await f.click(form.querySelector('[data-action="text-pruefen"]'));
  assert.match(form.querySelector('[data-check]').textContent,/Preise nicht im Freitext/);
  await f.submit(form);
  assert.match(form.querySelector('[role="alert"]').textContent,/Preise nicht im Freitext/);
  assert.equal(f.$('[data-row="dk_faq:dauer"]'),null,'nichts gespeichert');
  await f.open('inhalte');
  assert.match(f.$('[data-row="dk_contents:slogan"]').textContent,/No Compromise\. Only Results\./);
  await f.open('oeffnungszeiten');
  for(const day of ['sa','so'])assert.match(f.$(`[data-row="dk_opening_hours:${day}"]`).textContent,/geschlossen/);
  assert.match(f.$('[data-row="dk_opening_hours:mo"]').textContent,/09:00–17:00/);
  assert.ok(!/Wochenende möglich|nach Absprache|außerhalb der/i.test(f.text()),'keine Wochenendtermine');
});

test('Sicherheit: Texte werden nie als HTML ausgeführt; Rolle wird nie gesendet; nur Datenkern-Pfade',async t=>{
  const f=await fixture(t);
  await createEntry(f.db,{table:'dk_faq',values:{id:'boese',question:'<img src=x onerror="globalThis.hacked=1">Wirklich?',answer:'<script>globalThis.hacked=1</script>Antwort mit Text.',shown_on:[]},actor:'ki:assistent',actorKind:'ki',now:'2026-12-21T02:00:00.000Z'});
  await f.open('faq');
  const row=f.$('[data-row="dk_faq:boese"]');
  assert.equal(row.querySelector('img,script'),null);
  assert.match(row.textContent,/<img src=x/);
  await f.click(row.querySelector('[data-action="bearbeiten"]'));
  assert.equal(f.$('form[data-form="bearbeiten"] img, form[data-form="bearbeiten"] script'),null);
  assert.ok(f.requests.length>3);
  for(const request of f.requests){
    assert.ok(request.path.startsWith('/api/datenkern/'),request.path);
    assert.ok(!/"(?:actor|actorKind|actor_kind|rolle|role|updated_by|updated_by_kind|via)"\s*:/.test(request.body),request.path+' '+request.body);
    assert.ok(!Object.keys(request.headers).some(key=>/rolle|role|actor/i.test(key)),request.path);
    if(request.method!=='GET'&&request.body!=='[multipart]')assert.equal(request.contentType,'application/json');
  }
});

test('Fehler vom Server sind sichtbar und nichts gilt als bestätigt',async t=>{
  const f=await fixture(t);
  await f.open('faq');
  await f.click('[data-action="neu"][data-table="dk_faq"]');
  f.fill(f.$('form[data-form="neu"][data-table="dk_faq"]'),{...faqValues,status:'aktiv'});
  await f.submit('form[data-form="neu"][data-table="dk_faq"]');
  await f.open('uebersicht');
  await f.click('[data-action="veroeffentlichen-vorbereiten"]');
  // 2E-2: Der Dialog lädt beim Öffnen frisch. Während er offen ist, veröffentlicht ein zweites Gerät denselben Stand.
  const check=await loadReleaseCheck(f.db);
  await handleDatenkernApi(new Request(ORIGIN+'/api/datenkern/veroeffentlichen',{method:'POST',headers:{'content-type':'application/json',origin:ORIGIN},body:JSON.stringify({expectedRevision:0,pruefsumme:check.pruefsumme})}),{db:f.db,auth:ownerAuth(),origin:ORIGIN});
  await f.click(f.$('[data-dialog] [data-action="veroeffentlichen"]'));
  assert.match(f.$('[data-dialog] [role="alert"]').textContent,/Freigabe-Stand hat sich geändert/);
  assert.ok(!/veröffentlicht ✓|Freigabe 2 veröffentlicht/.test(f.text()));
});

test('Tastatur: Pfeiltasten wechseln Bereiche, Escape schließt die Bestätigung, Fokus bleibt im Dialog',async t=>{
  const f=await fixture(t);
  const doc=f.dom.window.document;
  const key=async(target,name,extra={})=>{target.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true,...extra}));await f.ui.idle();};
  assert.equal(f.$$('[role="tab"]').filter(tab=>tab.getAttribute('tabindex')==='0').length,1,'genau ein Reiter in der Tab-Reihenfolge');
  assert.ok(f.$$('[role="tab"]').every(tab=>tab.getAttribute('aria-controls')===f.$('[role="tabpanel"]').id),'Reiter zeigen auf den Inhaltsbereich');
  f.$('[data-section="uebersicht"]').focus();
  await key(doc.activeElement,'ArrowRight');
  assert.equal(doc.activeElement?.dataset.section,'bearbeiten','Etappe 6: Editor direkt nach der Übersicht');
  await key(doc.activeElement,'ArrowRight');
  assert.equal(doc.activeElement?.dataset.section,'konfigurator');
  await key(doc.activeElement,'ArrowRight');
  assert.equal(doc.activeElement?.dataset.section,'preise');
  assert.equal(f.$('[data-section="preise"]').getAttribute('aria-selected'),'true');
  assert.match(f.$('[data-body]').textContent,/Pakete/);
  await key(doc.activeElement,'End');
  assert.equal(doc.activeElement?.dataset.section,'protokoll');
  await key(doc.activeElement,'ArrowRight');
  assert.equal(doc.activeElement?.dataset.section,'uebersicht','am Ende zurück zum Anfang');
  await key(doc.activeElement,'ArrowLeft');
  assert.equal(doc.activeElement?.dataset.section,'protokoll');
  await key(doc.activeElement,'Home');
  assert.equal(doc.activeElement?.dataset.section,'uebersicht');
  // Bestätigung: Fokus auf „Abbrechen“, Tab bleibt im Dialog, Escape schließt und gibt den Fokus zurück.
  const opener=f.$('[data-action="veroeffentlichen-vorbereiten"]');opener.focus();
  await f.click(opener);
  const dialog=f.$('[data-dialog]');
  assert.equal(dialog.hidden,false);
  assert.equal(doc.activeElement?.dataset.action,'dialog-schliessen');
  const items=[...dialog.querySelectorAll('button:not([disabled]),textarea,input,select')];
  assert.ok(items.length>=2);
  items.at(-1).focus();
  await key(items.at(-1),'Tab');
  assert.equal(doc.activeElement,items[0],'Tab springt vom letzten zum ersten Element im Dialog');
  await key(items[0],'Tab',{shiftKey:true});
  assert.equal(doc.activeElement,items.at(-1),'Umschalt+Tab springt vom ersten zum letzten Element');
  await key(doc.activeElement,'Escape');
  assert.equal(f.$('[data-dialog]').hidden,true);
  assert.equal(doc.activeElement,opener,'Fokus zurück auf den auslösenden Knopf');
  // „Abbrechen“ gibt den Fokus ebenso zurück.
  await f.click(opener);
  await f.click('[data-dialog] [data-action="dialog-schliessen"]');
  assert.equal(f.$('[data-dialog]').hidden,true);
  assert.equal(doc.activeElement,opener);
  assert.equal(f.requests.filter(entry=>entry.method!=='GET').length,0,'Escape und Abbrechen senden nichts');
});

test('Begutachtungsgrenze: Der Dialog zeigt „100.000 €“ mit Einheit am Wert, nirgends eine nackte Zahl oder Kilometer (Lars, 25.12.2026)',()=>{
  const regeln=abEur=>({angebot:{holBring:{pakete:['signature']},begutachtung:{luxusMarken:['ferrari'],oldtimerJahre:30,...(abEur?{abEur}:{})},upgradeBisEur:100}});
  const zeile=(before,after)=>releaseDiff(before,after).find(item=>item.label==='Konfigurator-Regeln').items.map(({name,kind,fields})=>[name,kind,...fields.map(field=>[field.before,field.after])]);
  // Genau dieser Schritt stand bei Freigabe 2 im Dialog: Die Regel kam neu dazu.
  assert.deepEqual(zeile(regeln(),regeln(100000)),[['Begutachtung ab diesem Neupreis (€)','neu',['—','100.000 €']]]);
  assert.deepEqual(zeile(regeln(100000),regeln(120000)),[['Begutachtung ab diesem Neupreis (€)','geändert',['100.000 €','120.000 €']]]);
  assert.deepEqual(zeile(regeln(100000),regeln()),[['Begutachtung ab diesem Neupreis (€)','entfernt',['100.000 €','—']]]);
  // Jahre bleiben Jahre.
  const alt=regeln(100000);alt.angebot.begutachtung.oldtimerJahre=25;
  assert.deepEqual(zeile(alt,regeln(100000)),[['Oldtimer ab (Jahre)','geändert',['25','30']]]);
  assert.doesNotMatch(JSON.stringify(releaseDiff(null,regeln(100000))),/\bkm\b|kilometer/i);
});

test('releaseDiff zählt neu, geändert und entfernt je Bereich',()=>{
  const base={priceModel:{packages:{classic:{basePriceEur:149}}},pickup:{places:[{id:'horb'}]},content:{faq:[{id:'a',answer:'x'}],services:[]}};
  const next={priceModel:{packages:{classic:{basePriceEur:169},signature:{basePriceEur:379}}},pickup:{places:[]},content:{faq:[{id:'a',answer:'y'},{id:'b'}],services:[]}};
  const lines=releaseDiff(base,next).map(item=>item.text);
  assert.ok(lines.includes('Pakete: 1 neu, 1 geändert'),lines.join(' | '));
  assert.ok(lines.includes('Orte: 1 entfernt'),lines.join(' | '));
  assert.ok(lines.includes('FAQ: 1 neu, 1 geändert'),lines.join(' | '));
  assert.deepEqual(releaseDiff(next,next),[]);
  assert.ok(releaseDiff(null,next).length>0,'ohne Freigabe: alles neu');
  // Korrektur 5 (QA Muse): je Eintrag alte und neue Werte, Preise/Zeiten/Orte als kritisch markiert.
  const packages=releaseDiff(base,next).find(item=>item.label==='Pakete');
  assert.equal(packages.critical,true);
  assert.deepEqual(packages.items.find(item=>item.key==='classic'),{key:'classic',name:'classic',kind:'geändert',fields:[{field:'basePriceEur',label:'Grundpreis (€)',before:'149 €',after:'169 €'}]});
  assert.equal(packages.items.find(item=>item.key==='signature').kind,'neu');
  assert.equal(releaseDiff(base,next).find(item=>item.label==='Orte').critical,true);
  assert.equal(releaseDiff(base,next).find(item=>item.label==='FAQ').critical,false);
  const hours=releaseDiff({content:{openingHours:{week:[{day:'sa',label:'Samstag',closed:true,opens:null,closes:null}],specialDays:[]}}},
    {content:{openingHours:{week:[{day:'sa',label:'Samstag',closed:false,opens:'09:00',closes:'13:00'}],specialDays:[]}}}).find(item=>item.label==='Öffnungszeiten');
  assert.equal(hours.critical,true);
  assert.deepEqual(hours.items[0].fields.map(({label,before,after})=>[label,before,after]),[['Geschlossen','ja','nein'],['Öffnet','—','09:00'],['Schließt','—','13:00']]);
  assert.equal(hours.items[0].name,'Samstag');
});

const lars={actor:'betreiber@example.invalid',actorKind:'betreiber'};
test('Korrektur 5: Veröffentlichen zeigt Alt und Neu je Eintrag, Kritisches hervorgehoben, Abweichungen einzeln bestätigen',async t=>{
  const f=await fixture(t);
  await f.click('[data-action="veroeffentlichen-vorbereiten"]');
  await f.click(f.$('[data-dialog] [data-action="veroeffentlichen"]'));
  assert.match(f.text(),/Freigabe 1/);
  await updateEntry(f.db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:99},...lars});
  await updateEntry(f.db,{table:'dk_opening_hours',id:'sa',version:1,changes:{closed:false,opens:'09:00',closes:'13:00'},...lars});
  await f.open('faq');await f.open('uebersicht');
  const deviations=f.$('[data-deviations]');
  assert.ok(deviations,'Übersicht nennt Abweichungen schon vor dem Veröffentlichen (nie still)');
  assert.match(deviations.textContent,/Samstag/);assert.match(deviations.textContent,/Classic/);
  await f.click('[data-action="veroeffentlichen-vorbereiten"]');
  const dialog=f.$('[data-dialog]');
  const classic=dialog.querySelector('[data-diff-item="Pakete:classic"]');
  assert.ok(classic,'Eintrag mit Werten statt nur Zähler');
  assert.match(classic.textContent.replace(/\s+/g,' '),/Grundpreis \(€\): 169 € → 99 €/);
  assert.ok(classic.closest('.dk-critical'),'Preisänderung hervorgehoben');
  const saturday=dialog.querySelector('[data-diff-item="Öffnungszeiten:sa"]');
  assert.match(saturday.textContent.replace(/\s+/g,' '),/Geschlossen: ja → nein/);
  assert.ok(saturday.closest('.dk-critical'),'Öffnungszeiten hervorgehoben');
  const boxes=[...dialog.querySelectorAll('input[name="bestaetigung"]')];
  assert.deepEqual(boxes.map(box=>box.value).sort(),['oeffnungszeiten:sa','preis:classic']);
  const publish=()=>f.$('[data-dialog] [data-action="veroeffentlichen"]');
  assert.equal(publish().disabled,true,'erst jede Abweichung einzeln bestätigen');
  const tick=box=>{box.checked=true;box.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));};
  tick(boxes[0]);
  assert.equal(publish().disabled,true);
  tick(boxes[1]);
  assert.equal(publish().disabled,false);
  await f.click(publish());
  const sent=f.requests.filter(request=>request.path==='/api/datenkern/veroeffentlichen').at(-1);
  assert.deepEqual(JSON.parse(sent.body).bestaetigt.sort(),['oeffnungszeiten:sa','preis:classic']);
  assert.match(f.text(),/Freigabe 2/);
  // Rückgängig auf Freigabe 1: Preis springt 99 → 169, ebenfalls einzeln bestätigen.
  await f.click('[data-action="rueckgaengig-vorbereiten"][data-revision="1"]');
  const rollbackBoxes=[...f.$$('[data-dialog] input[name="bestaetigung"]')];
  assert.deepEqual(rollbackBoxes.map(box=>box.value),['preis:classic']);
  assert.equal(f.$('[data-dialog] [data-action="rueckgaengig"]').disabled,true);
  tick(rollbackBoxes[0]);
  await f.click(f.$('[data-dialog] [data-action="rueckgaengig"]'));
  const rollback=f.requests.filter(request=>request.path==='/api/datenkern/rueckgaengig').at(-1);
  const {pruefsumme,...rollbackBody}=JSON.parse(rollback.body);
  assert.equal(pruefsumme,(await listReleases(f.db)).find(item=>item.revision===1).payload_hash,'2E-2: Prüfsumme der Ziel-Freigabe');
  assert.deepEqual(rollbackBody,{toRevision:1,expectedRevision:2,note:null,bestaetigt:['preis:classic']});
  assert.match(f.text(),/Freigabe 3/);
});

test('Korrektur 7: Fotos ändert nur Lars, auch Entwürfe',async t=>{
  const f=await fixture(t,{role:'mitarbeiter'});
  await createEntry(f.db,{table:'dk_media',values:{id:'werkstatt',file_name:'werkstatt.jpg',mime:'image/jpeg',width:640,height:480,byte_size:1234,sha256:'a'.repeat(64),
    alt_text:'Schwarzer Kombi nach der Aufbereitung in der Werkstatt',caption:null,origin:'eigen',metadata_removed:1},...lars});
  await f.open('fotos');
  const photo=f.$('[data-row="dk_media:werkstatt"]');
  assert.match(photo.textContent,/Entwurf/);
  assert.equal(photo.querySelector('[data-action="bearbeiten"]'),null,'kein Bearbeiten für Mitarbeiter');
  assert.match(photo.textContent,/Fotos ändert nur Lars/);
});

test('Start mit Kacheln: jede führt an ihre Stelle, Seltenes steht hinter „Mehr“',async t=>{
  const f=await fixture(t);
  const hidden=()=>f.$$('[role="tab"][hidden]').map(tab=>tab.dataset.section);
  assert.deepEqual(hidden(),['preise','angebot','inhalte','fotos','papierkorb','protokoll'],'selten Gebrauchtes ist eingeklappt');
  await f.click('.dk-mehr');assert.deepEqual(hidden(),[],'„Mehr“ zeigt alles');
  await f.click('.dk-mehr');assert.equal(hidden().length,6,'„Weniger“ klappt wieder ein');
  const tiles=f.$$('.dk-kachel');
  assert.equal(tiles.length,8);
  assert.match(tiles[0].textContent,/Classic 169 €.*Signature 379 €.*Ceramic 599 €.*Ceramic High End 1\.199 €/,'heutige Preise stehen auf der Kachel');
  for(const [id,area] of [['bearbeiten','pakete'],['konfigurator',''],['leistungen',''],['faq',''],['oeffnungszeiten',''],['orte',''],['inhalte','']]){
    await f.open('uebersicht');
    await f.click(area?`.dk-kachel[data-area-id="${area}"]`:`.dk-kachel[data-id="${id}"]`);
    assert.equal(f.$('[role="tab"][aria-selected="true"]').dataset.section,id);
    if(area)assert.equal(f.$(`details[data-area="${area}"]`).open,true,area+' ist schon aufgeklappt');
  }
});

test('Keine Zeitangaben mehr: weder im Paket-Eintrag noch in den Preisregeln, gespeicherte Werte bleiben unberührt',async t=>{
  const f=await fixture(t);
  await f.click('.dk-kachel[data-area-id="pakete"]');
  await f.click('[data-entry="dk_packages:signature"]');
  const form=f.$('form[data-form="editor"]');
  assert.doesNotMatch(form.innerHTML,/dauer|Zeitangabe|Std\./i);
  form.querySelector('[name="preis-0"]').value='389';
  await f.submit(form);
  assert.deepEqual(JSON.parse(f.requests.find(request=>request.method==='PATCH').body).changes,{base_price_eur:389});
  await f.open('preise');
  await f.click('[data-row="dk_packages:classic"] [data-action="bearbeiten"]');
  assert.doesNotMatch(f.$('form[data-form="bearbeiten"]').innerHTML,/Zeitangabe|durations/);
});

// 2E-4: Der Build liefert Modul und Stile an den Browser (dist/client), die Seite /webseite-preise bindet sie ein.
// Ab 2E-6 verweist das Panel-Menü (public/app.js) auf /webseite-preise, lädt das Modul aber nie selbst; der Server nennt die Dateien nur in der Sperre.
test('Nicht in der Navigation verdrahtet: kein Eintrag in Menü, Startseite oder Server außer der Sperre',()=>{
  for(const file of ['public/app.js','public/index.html',...readdirSync('server').filter(name=>name.endsWith('.mjs')&&name!=='datenkern-schalter.mjs').map(name=>'server/'+name)])
    assert.ok(!readFileSync(file,'utf8').includes('datenkern-ui'),file);
  assert.ok(!existsSync('public/datenkern-ui.mjs')&&!existsSync('public/datenkern-ui.css'),'eine Quelle: src/, der Build kopiert');
  assert.ok(existsSync('src/datenkern-ui.css'));
  const source=readFileSync('src/datenkern-ui.mjs','utf8');
  assert.ok(!/^import /m.test(source),'eigenständiges Modul (ab 2E direkt auslieferbar)');
  assert.ok(!/\bfetch\(/.test(source.replace(/fetchImpl\(/g,'')),'nur über den übergebenen Client');
});
