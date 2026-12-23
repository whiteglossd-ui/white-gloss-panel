// Etappe 6: Editor „Preise, Texte & Fotos“ im Panel (Aufbau nach Lars' Vorlage, echte Datenkern-Logik).
// Bereiche als Akkordeon, Eintrag anklicken, Name, Erklärung, Foto wählen / Originalbild, Alt-Text, Vorschau-Karte,
// Verwerfen / Übernehmen (= Entwurf im Arbeitsstand), Verlauf mit Fassungen. Gilt für ALLE Preise und ALLE Fotos.
// Live wirkt nur eine Veröffentlichung (Betreiber, Prüfsumme) und nur bei offenem V10-Gate. Kein Server, jsdom.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {PanelDatabase} from '../server/storage.mjs';
import {applyDatenkernSchema,seedDatenkern,seedKonfigurator,listReleases,loadPublishedRelease,createEntry} from '../src/datenkern.mjs';
import {handleDatenkernApi} from '../server/datenkern-api.mjs';
import {createMediaStore} from '../server/datenkern-ablage.mjs';
import {ownerAuth,teamAuth,DATENKERN_STAFF_GRANT} from '../server/datenkern-rechte.mjs';
import {DATENKERN_UI_SECTIONS,EDITOR_TEXT_PREFIX,buildEditorAreas,createDatenkernClient,mountDatenkernUi} from '../src/datenkern-ui.mjs';

const ORIGIN='https://panel.example.invalid';
const SEED='2026-12-22T01:00:00.000Z';
const staff=()=>teamAuth({id:'m1',enabled:true,permissions:[DATENKERN_STAFF_GRANT]});

function jpeg(variant=0x34){
  const segment=(marker,payload)=>Buffer.concat([Buffer.from([0xFF,marker,(payload.length+2)>>8,(payload.length+2)&255]),payload]);
  return Buffer.concat([Buffer.from([0xFF,0xD8]),segment(0xE0,Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0','latin1')),
    segment(0xC0,Buffer.from([8,0,48,0,64,3,1,0x22,0,2,0x11,1,3,0x11,1])),segment(0xDA,Buffer.from([3,1,0,2,0x11,3,0x11,0,0x3F,0])),
    Buffer.from([0x12,variant,0xFF,0xD9])]);
}

async function fixture(t,{role='betreiber',konfigurator=false}={}){
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:SEED});if(konfigurator)assert.ok((await seedKonfigurator(db,{now:SEED})).angelegt>0);
  const files=new Map();
  const bucket={async put(key,value){files.set(key,Buffer.from(value));},async get(key){return files.has(key)?{body:new Uint8Array(files.get(key))}:null;}};
  const mediaStore=createMediaStore(db,bucket,{now:()=>SEED});
  /** @type {{method:string,path:string,body:string}[]} */ const requests=[];
  const authFor=kind=>kind==='betreiber'?ownerAuth():staff();
  const api=async(kind,url,init={})=>{
    const request=new Request(new URL(url,ORIGIN),init);
    const headers=Object.fromEntries(request.headers);
    return await handleDatenkernApi(new Request(request,{headers:{...headers,origin:ORIGIN}}),{db,auth:authFor(kind),origin:ORIGIN,mediaStore})
      ??new Response('{"error":"nicht gefunden"}',{status:404});
  };
  const fetchImpl=async(url,init={})=>{
    const request=new Request(new URL(url,ORIGIN),init);
    const copy=request.clone();
    requests.push({method:request.method,path:new URL(request.url).pathname+new URL(request.url).search,
      body:request.method==='GET'||request.headers.get('content-type')?.startsWith('multipart/')?'':await copy.text()});
    return api(role,url,init);
  };
  const dom=new JSDOM('<!doctype html><html lang="de"><body><div id="root"></div></body></html>');
  const root=dom.window.document.getElementById('root');
  const client=createDatenkernClient(fetchImpl);
  const ui=mountDatenkernUi(root,{client,role});
  t.after(()=>ui.destroy());
  await ui.idle();
  const $=selector=>root.querySelector(selector);
  const $$=selector=>[...root.querySelectorAll(selector)];
  const click=async target=>{const node=typeof target==='string'?$(target):target;assert.ok(node,'Element fehlt: '+target);node.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true,cancelable:true}));await ui.idle();};
  const type=(selector,value)=>{const node=$(selector);assert.ok(node,'Feld fehlt: '+selector);node.value=value;node.dispatchEvent(new dom.window.Event('input',{bubbles:true}));};
  const submit=async selector=>{$(selector).dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await ui.idle();};
  const openEditor=async()=>{await ui.open('bearbeiten');await ui.idle();};
  const openEntry=async(area,key)=>{
    if(!$(`[data-area="${area}"]`)?.hasAttribute('open'))await click(`[data-area="${area}"] > summary`);
    await click(`[data-entry="${key}"]`);
  };
  /** Veröffentlicht den Arbeitsstand wie Lars (Prüfsumme aus /freigabe-pruefung). */
  const publish=async note=>{
    const check=await (await api('betreiber','/api/datenkern/freigabe-pruefung')).json();
    const response=await api('betreiber','/api/datenkern/veroeffentlichen',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({expectedRevision:check.basisFreigabe,pruefsumme:check.pruefsumme,note,...(check.abweichungen.length?{bestaetigt:check.abweichungen.map(item=>item.code)}:{})})});
    assert.equal(response.status,201,JSON.stringify(await response.clone().json()));
  };
  let variant=0x30;
  const uploadPhoto=async(kennung,alt)=>{
    const form=new FormData();
    form.set('datei',new File([jpeg(variant++)],kennung+'.jpg',{type:'image/jpeg'}));form.set('kennung',kennung);form.set('dateiname',kennung+'.jpg');
    form.set('alt_text',alt);form.set('herkunft','eigen');
    const response=await api('betreiber','/api/datenkern/medien',{method:'POST',body:form});
    assert.equal(response.status,201,JSON.stringify(await response.clone().json()));
  };
  const patch=async(table,id,changes)=>{
    const row=await db.prepare(`SELECT version FROM ${table} WHERE id=?`).bind(id).first();
    const response=await api('betreiber',`/api/datenkern/eintraege/${table}/${id}`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({version:row.version,changes})});
    assert.equal(response.status,200,JSON.stringify(await response.clone().json()));
  };
  return {db,dom,root,ui,client,requests,files,$,$$,click,type,submit,openEditor,openEntry,publish,uploadPhoto,patch,api,
    text:()=>root.textContent.replace(/\s+/g,' ')};
}
const rowsOf=async db=>{
  /** @type {Record<string,any[]>} */ const rows={};
  for(const table of ['dk_packages','dk_vehicle_classes','dk_price_rules','dk_bausteine','dk_services','dk_location_pages','dk_contents','dk_media'])
    rows[table]=(await db.prepare(`SELECT * FROM ${table} WHERE deleted_at IS NULL ORDER BY sort_order,id`).all()).results;
  return rows;
};

test('Editor-Bereiche decken ALLE Preise und ALLE Foto-Plätze ab, V10-Werte aus dem Datenkern',async t=>{
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:SEED});
  const rows=await rowsOf(db);
  const areas=buildEditorAreas(rows,null);
  assert.deepEqual(areas.filter(area=>area.section==='konfigurator').map(area=>area.id),['bs-innen','bs-aussen','bs-lack','bs-schutz','bs-extra','bs-reparatur','bs-partner','fragen','ziele']);
  assert.deepEqual(areas.filter(area=>area.section==='bearbeiten').map(area=>area.id),['pakete','fahrzeuge','zustand','extras','leistungen','orte','inhalte','fotos']);
  const covered=new Map();
  for(const entry of areas.flatMap(area=>area.entries))for(const member of entry.members){
    const key=member.table+':'+member.id;
    assert.ok(!covered.has(key),key+' nur in einem Eintrag');covered.set(key,entry.key);
  }
  for(const table of ['dk_packages','dk_vehicle_classes','dk_price_rules','dk_services','dk_location_pages','dk_media'])
    for(const row of rows[table])assert.ok(covered.has(table+':'+row.id),'fehlt im Editor: '+table+':'+row.id);
  for(const row of rows.dk_contents.filter(row=>!row.id.startsWith(EDITOR_TEXT_PREFIX)))assert.ok(covered.has('dk_contents:'+row.id),'Inhalt fehlt: '+row.id);
  const price=key=>areas.flatMap(area=>area.entries).find(entry=>entry.key===key).priceText;
  assert.equal(price('dk_packages:classic'),'169 €');
  assert.equal(price('dk_packages:signature'),'379 €');
  assert.equal(price('dk_packages:ceramic'),'899 €');
  assert.equal(price('dk_packages:leasing'),'ab 349 €');
  assert.equal(price('dk_vehicle_classes:mittelklasse'),'125 %');
  assert.equal(price('dk_vehicle_classes:luxus'),'Preis nach Prüfung');
  assert.equal(price('regel:aufschlag:innen'),'mittel +60 € · stark +140 €');
  assert.equal(price('regel:extra:tierhaare'),'leicht 30 € · mittel 60 € · stark Richtwert 99 €');
  assert.equal(price('regel:extra:alcantara'),'ab 99 €');
  // Keine Sandbox-Elemente aus der Vorlage: keine Gutscheine, keine Rabatte, keine Cent-Preise.
  const all=JSON.stringify(areas);
  assert.doesNotMatch(all,/Gutschein|Rabatt|Sandbox|\d,\d\d €/);
});

test('Akkordeon, Eintrag öffnen, alle Felder der Vorlage, Vorschau-Karte folgt der Eingabe, Verwerfen sendet nichts',async t=>{
  const f=await fixture(t);
  await f.openEditor();
  assert.ok(DATENKERN_UI_SECTIONS.some(section=>section.id==='bearbeiten'&&section.label==='Preise'));
  const groups=f.$$('details[data-area]');
  assert.equal(groups.length,8);
  assert.ok(groups.every(group=>!group.hasAttribute('open')),'Bereiche starten zugeklappt');
  assert.match(f.$('[data-area="pakete"] > summary').textContent,/Pakete\s*4/);
  await f.click('[data-area="pakete"] > summary');
  assert.ok(f.$('[data-area="pakete"]').hasAttribute('open'));
  assert.match(f.$('[data-area="pakete"]').textContent,/Signature.*379 €/s);
  await f.click('[data-entry="dk_packages:signature"]');
  const form=f.$('form[data-form="editor"]');
  assert.ok(form,'Eintragsansicht');
  for(const name of ['name','preis-0','text','alt'])assert.ok(form.elements.namedItem(name),'Feld '+name);
  assert.equal(form.elements.namedItem('name').value,'Signature');
  assert.equal(form.elements.namedItem('preis-0').value,'379');
  assert.ok(f.$('[data-action="editor-foto-waehlen"]'),'Foto wählen');
  assert.ok(f.$('[data-action="editor-originalbild"]'),'Originalbild');
  assert.ok(f.$('[data-action="editor-verwerfen"]'),'Verwerfen');
  assert.match(form.querySelector('button[type="submit"]').textContent,/Übernehmen/);
  assert.match(f.$('[data-ed-card]').textContent,/Signature.*379 €/s);
  f.type('form[data-form="editor"] [name="text"]','Innen und außen gründlich, mit Lackpflege.');
  f.type('form[data-form="editor"] [name="preis-0"]','389');
  assert.match(f.$('[data-ed-card-text]').textContent,/gründlich/);
  assert.match(f.$('[data-ed-card-price]').textContent,/389 €/);
  const before=f.requests.length;
  await f.click('[data-action="editor-verwerfen"]');
  assert.equal(f.requests.length,before,'Verwerfen sendet nichts');
  assert.equal(f.$('form[data-form="editor"] [name="preis-0"]').value,'379');
  assert.equal(f.$('form[data-form="editor"] [name="text"]').value,'');
  await f.click('[data-action="editor-zurueck"]');
  assert.ok(f.$('details[data-area="pakete"]').hasAttribute('open'),'Akkordeon bleibt offen');
});

test('Übernehmen speichert nur als Entwurf: Preis im Arbeitsstand, Erklärung als Baustein, nichts veröffentlicht',async t=>{
  const f=await fixture(t);
  await f.openEditor();await f.openEntry('pakete','dk_packages:signature');
  f.type('form[data-form="editor"] [name="text"]','Innen und außen gründlich, mit Lackpflege.');
  await f.submit('form[data-form="editor"]');
  const saved=f.requests.filter(request=>request.method!=='GET');
  assert.deepEqual(saved.map(request=>request.method+' '+request.path),['POST /api/datenkern/eintraege/dk_contents']);
  const values=JSON.parse(saved[0].body).values;
  assert.deepEqual(values,{id:EDITOR_TEXT_PREFIX+'paket:signature',kind:'baustein',title:'Signature',body:'Innen und außen gründlich, mit Lackpflege.',media_ids:[]});
  const block=await f.db.prepare('SELECT status FROM dk_contents WHERE id=?').bind(values.id).first();
  assert.equal(block.status,'entwurf','neuer Baustein startet als Entwurf');
  assert.equal((await listReleases(f.db)).length,0,'nichts veröffentlicht');
  assert.match(f.text(),/Live erst nach Veröffentlichen/);
  // Zweite Änderung am selben Eintrag: Preis + Erklärung, Versionen kommen aus dem Arbeitsstand.
  f.type('form[data-form="editor"] [name="preis-0"]','389');
  f.type('form[data-form="editor"] [name="text"]','Innen und außen gründlich.');
  await f.submit('form[data-form="editor"]');
  const next=f.requests.filter(request=>request.method!=='GET').slice(1);
  assert.deepEqual(next.map(request=>request.method+' '+request.path),['PATCH /api/datenkern/eintraege/dk_packages/signature',`PATCH /api/datenkern/eintraege/dk_contents/${EDITOR_TEXT_PREFIX}paket:signature`]);
  assert.deepEqual(JSON.parse(next[0].body),{version:1,changes:{base_price_eur:389}});
  assert.deepEqual(JSON.parse(next[1].body),{version:1,changes:{body:'Innen und außen gründlich.'}});
  const log=(await f.db.prepare("SELECT entity,entity_id FROM dk_change_log WHERE entity IN ('dk_packages','dk_contents') AND at>?").bind(SEED).all()).results;
  assert.ok(log.length>=3,'jede Übernahme steht im Protokoll');
  assert.equal((await listReleases(f.db)).length,0,'weiterhin nichts veröffentlicht');
  // Ungültige Preise: keine Cent-Preise, nichts gesendet.
  const count=f.requests.length;
  f.type('form[data-form="editor"] [name="preis-0"]','389,50');
  await f.submit('form[data-form="editor"]');
  assert.equal(f.requests.filter(request=>request.method!=='GET').length,3);
  assert.match(f.$('[data-form-error]').textContent,/ganze Euro/);
  assert.ok(f.requests.length>=count);
});

test('Foto wählen aus der Mediathek, Alt-Text, Originalbild = Foto der veröffentlichten Fassung',async t=>{
  const f=await fixture(t);
  await f.uploadPhoto('werkstatt-01','Schwarzer Kombi nach der Aufbereitung in der Werkstatt');
  await f.uploadPhoto('innenraum-01','Sauberer Innenraum mit Ledersitzen nach der Pflege');
  await f.patch('dk_media','werkstatt-01',{status:'aktiv'});
  await f.patch('dk_media','innenraum-01',{status:'aktiv'});
  const created=await f.api('betreiber','/api/datenkern/eintraege/dk_contents',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({values:{id:'werkstatt',kind:'baustein',title:'Werkstatt',body:'Unsere Werkstatt in Horb am Neckar.',media_ids:['werkstatt-01'],status:'aktiv'}})});
  assert.equal(created.status,201);
  await f.publish('Fassung mit Werkstattfoto');
  await f.patch('dk_contents','werkstatt',{media_ids:['innenraum-01']});
  await f.openEditor();await f.openEntry('inhalte','dk_contents:werkstatt');
  const img=f.$('[data-ed-card] img');
  assert.ok(img,'Vorschau-Karte zeigt das Foto');
  assert.equal(img.getAttribute('src'),'/api/datenkern/medien/innenraum-01');
  assert.equal(f.$('form[data-form="editor"] [name="alt"]').value,'Sauberer Innenraum mit Ledersitzen nach der Pflege');
  await f.click('[data-action="editor-originalbild"]');
  assert.equal(f.$('[data-ed-card] img').getAttribute('src'),'/api/datenkern/medien/werkstatt-01','Originalbild aus Fassung 1');
  await f.click('[data-action="editor-foto-waehlen"]');
  const picks=f.$$('[data-action="editor-foto"]');
  assert.deepEqual(picks.map(node=>node.dataset.media),['innenraum-01','werkstatt-01',''],'Mediathek (Datenkern-Reihenfolge) plus „Kein Foto“');
  assert.ok(f.$('[data-ed-picker] form[data-form="upload"]')||f.$('form[data-form="upload"]'),'Betreiber kann neu hochladen');
  await f.click('[data-action="editor-foto"][data-media="werkstatt-01"]');
  f.type('form[data-form="editor"] [name="alt"]','Schwarzer Kombi glänzt nach der Aufbereitung vor der Werkstatt');
  await f.submit('form[data-form="editor"]');
  const saved=f.requests.filter(request=>request.method!=='GET');
  assert.deepEqual(saved.map(request=>request.method+' '+request.path),['PATCH /api/datenkern/eintraege/dk_contents/werkstatt','PATCH /api/datenkern/eintraege/dk_media/werkstatt-01']);
  assert.deepEqual(JSON.parse(saved[0].body).changes,{media_ids:['werkstatt-01']});
  assert.deepEqual(JSON.parse(saved[1].body).changes,{alt_text:'Schwarzer Kombi glänzt nach der Aufbereitung vor der Werkstatt'});
  assert.equal((await listReleases(f.db)).length,1,'Übernehmen veröffentlicht nicht');
});

test('Verlauf mit Fassungen: Versionen je Eintrag mit Unterschied, Zurücksetzen und Fassung wiederherstellen nur über Bestätigung',async t=>{
  const f=await fixture(t);
  await f.publish('Fassung 1');
  await f.patch('dk_packages','signature',{label:'Signature Plus'});
  await f.openEditor();await f.openEntry('pakete','dk_packages:signature');
  await f.click('[data-action="editor-verlauf"]');
  const history=f.$('[data-ed-verlauf]');
  assert.ok(history,'Verlauf');
  assert.match(history.textContent,/Version 2/);
  assert.match(history.textContent,/Name: Signature → Signature Plus/);
  assert.match(history.textContent,/Fassung 1/);
  const back=f.$('[data-ed-verlauf] [data-action="zuruecksetzen"][data-to="1"]');
  assert.ok(back,'auf Version 1 zurücksetzen');
  await f.click(back);
  assert.match(f.$('[data-dialog]').textContent,/Version 1/);
  await f.click('[data-dialog] [data-action="zuruecksetzen-bestaetigen"]');
  const row=await f.db.prepare('SELECT label,version FROM dk_packages WHERE id=?').bind('signature').first();
  assert.deepEqual({...row},{label:'Signature',version:3},'neue Version, nichts verloren');
  assert.ok(f.$('[data-ed-verlauf] [data-action="rueckgaengig-vorbereiten"]')===null,'die neueste Fassung braucht kein Wiederherstellen');
  assert.equal((await listReleases(f.db)).length,1);
});

// B-2 (Antigravity, Lars 22.12.2026): Editor strikt nur Betreiber. Preise, Foto-Zuordnung und Editor-Bausteine lehnt die Engine ab.
test('B-2 Mitarbeiter: Editor „Preise, Texte & Fotos“ nur Lars – nicht angeboten, Server lehnt Erklärung, Preis und Foto-Zuordnung ab',async t=>{
  const f=await fixture(t,{role:'mitarbeiter'});
  assert.equal(f.$$('[data-section="bearbeiten"], [data-action="section"][data-id="bearbeiten"]').length,0,'kein Eintrag für den Editor');
  assert.doesNotMatch(f.$('.dk-ui').textContent,/Preise, Texte & Fotos/);
  await f.openEditor();
  assert.equal(f.$('form[data-form="editor"]'),null,'Editor öffnet sich für Mitarbeiter nicht');
  const staff={actor:'mitarbeiter:m1',actorKind:'mitarbeiter'};
  // B-6 (Lars 22.12.2026): Mitarbeiter ändern gar nichts mehr, auch keine reinen Texte außerhalb des Editors.
  await assert.rejects(createEntry(f.db,{table:'dk_contents',values:{id:EDITOR_TEXT_PREFIX+'paket:classic',kind:'baustein',title:'Classic',body:'Gründliche Pflege.'},...staff}),/nur Lars/);
  await assert.rejects(createEntry(f.db,{table:'dk_packages',values:{id:'neu',label:'Neu',base_price_eur:199,lack_surcharge:0,listed_as_from:1,durations:{}},...staff}),/nur Lars/);
  await assert.rejects(createEntry(f.db,{table:'dk_contents',values:{id:'hinweis-foto',kind:'baustein',title:'Hinweis',body:'Text.',media_ids:['werkstatt-01']},...staff}),/nur Lars/);
  await assert.rejects(createEntry(f.db,{table:'dk_contents',values:{id:'hinweis-text',kind:'baustein',title:'Hinweis',body:'Nur Text.'},...staff}),/Mitarbeiter sehen sie nur/);
  assert.equal((await f.db.prepare("SELECT COUNT(*) n FROM dk_contents WHERE updated_by_kind='mitarbeiter'").first()).n,0,'nichts gespeichert');
  // Für KI gilt B-2 weiter mit eigenen Meldungen.
  const ki={actor:'ki-assistent',actorKind:'ki'};
  await assert.rejects(createEntry(f.db,{table:'dk_contents',values:{id:EDITOR_TEXT_PREFIX+'paket:classic',kind:'baustein',title:'Classic',body:'Gründliche Pflege.'},...ki}),/Editor „Preise, Texte & Fotos“ gehört nur Lars/);
  await assert.rejects(createEntry(f.db,{table:'dk_packages',values:{id:'neu',label:'Neu',base_price_eur:199,lack_surcharge:0,listed_as_from:1,durations:{}},...ki}),/Preise, Einstellungen und Fotos ändert nur Lars/);
  await assert.rejects(createEntry(f.db,{table:'dk_contents',values:{id:'hinweis-foto',kind:'baustein',title:'Hinweis',body:'Text.',media_ids:['werkstatt-01']},...ki}),/Fotos ordnet nur Lars/);
});

// B-2: Editor-Bausteine schreibt nur Lars. Escaping gilt trotzdem für jeden Text aus der Datenbank.
test('Texte aus Entwürfen werden nie als HTML ausgeführt',async t=>{
  const f=await fixture(t);
  await createEntry(f.db,{table:'dk_contents',values:{id:EDITOR_TEXT_PREFIX+'paket:ceramic',kind:'baustein',title:'<img src=x onerror=alert(1)>',body:'<script>alert(1)</script>'},
    actor:'betreiber',actorKind:'betreiber',now:'2026-12-22T02:00:00.000Z'});
  await f.openEditor();await f.click('[data-area="pakete"] > summary');
  assert.equal(f.$$('[data-area="pakete"] img[onerror], [data-area="pakete"] script').length,0);
  await f.click('[data-entry="dk_packages:ceramic"]');
  assert.equal(f.$$('[data-ed-card] script, [data-ed-card] img[onerror]').length,0);
  assert.match(f.$('form[data-form="editor"] [name="text"]').value,/<script>/);
});

test('Bilddatei für die Vorschau: nur angemeldet, Prüfsumme stimmt, nosniff, ohne Ablage 503',async t=>{
  const f=await fixture(t);
  await f.uploadPhoto('werkstatt-01','Schwarzer Kombi nach der Aufbereitung in der Werkstatt');
  const response=await f.api('betreiber','/api/datenkern/medien/werkstatt-01');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'image/jpeg');
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  assert.equal(response.headers.get('cache-control'),'no-store','B-4: gleich wie nach der zentralen Absicherung');
  assert.match(response.headers.get('content-security-policy'),/^sandbox[;\s]/,'B-4: zentrale Absicherung behält nur CSP, die mit sandbox beginnt');
  const bytes=Buffer.from(await response.arrayBuffer());
  const row=await f.db.prepare('SELECT sha256 FROM dk_media WHERE id=?').bind('werkstatt-01').first();
  assert.equal(createHash('sha256').update(bytes).digest('hex'),row.sha256);
  assert.equal((await f.api('mitarbeiter','/api/datenkern/medien/werkstatt-01')).status,200,'Mitarbeiter dürfen lesen');
  assert.equal((await f.api('betreiber','/api/datenkern/medien/gibt-es-nicht')).status,404);
  // Manipulierte Datei: Prüfsumme passt nicht, nichts ausliefern.
  const [fileId]=[...f.files.keys()];f.files.set(fileId,Buffer.from('kaputt'));
  assert.equal((await f.api('betreiber','/api/datenkern/medien/werkstatt-01')).status,503);
  const noStore=await handleDatenkernApi(new Request(ORIGIN+'/api/datenkern/medien/werkstatt-01'),{db:f.db,auth:ownerAuth(),origin:ORIGIN});
  assert.equal(noStore.status,503);
  const anonymous=await handleDatenkernApi(new Request(ORIGIN+'/api/datenkern/medien/werkstatt-01'),{db:f.db,auth:null,origin:ORIGIN});
  assert.equal(anonymous.status,401);
});

test('Aufschläge mit Stufen: Kennung mit „:“ geht roh in den Pfad (früher %3A → 400), nur geänderte Stufe wird gesendet',async t=>{
  const f=await fixture(t);
  await f.openEditor();await f.openEntry('zustand','regel:aufschlag:innen');
  const form=f.$('form[data-form="editor"]');
  assert.equal(form.elements.namedItem('name').disabled,true,'Name der Zone kommt aus der Engine-Zone');
  assert.equal(form.elements.namedItem('preis-0').value,'60');
  assert.equal(form.elements.namedItem('preis-1').value,'140');
  f.type('form[data-form="editor"] [name="preis-0"]','65');
  await f.submit('form[data-form="editor"]');
  const saved=f.requests.filter(request=>request.method!=='GET');
  assert.deepEqual(saved.map(request=>request.method+' '+request.path),['PATCH /api/datenkern/eintraege/dk_price_rules/aufschlag:innen:mittel']);
  assert.equal(f.$('[data-form-error]').textContent,'');
  const row=await f.db.prepare('SELECT amount_eur,status,version FROM dk_price_rules WHERE id=?').bind('aufschlag:innen:mittel').first();
  assert.deepEqual({...row},{amount_eur:65,status:'aktiv',version:2},'im Arbeitsstand, live erst nach Veröffentlichen');
  assert.equal((await listReleases(f.db)).length,0);
});

// Lars, 23.12.2026: Bausteine des Konfigurators mit Preis, Text, Tipp, Details, Foto und Empfehlungen im Panel pflegen.
const kasten=(f,name,an)=>{const node=f.$(`form[data-form="editor"] [name="${name}"]`);assert.ok(node,'Haken fehlt: '+name);node.checked=an;node.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));};
test('Konfigurator: Vorschlagspreis ändern gilt als bestätigt, Tipp und „Empfohlen, weil …“ ändern, alles nur als Entwurf',async t=>{
  const f=await fixture(t,{konfigurator:true});await f.patch('dk_bausteine','polymer',{bestaetigt:false});await f.publish('Ausgangsstand');
  const vorher=(await loadPublishedRelease(f.db)).bausteine;
  await f.ui.open('konfigurator');await f.ui.idle();
  assert.doesNotMatch(f.text(),/\d+\s*(?:Std|Stunden|Minuten|Tage)\b/,'keine Zeiten');
  await f.openEntry('bs-schutz','dk_bausteine:polymer');
  assert.equal(f.$('form[data-form="editor"] [name="preis-0"]').value,'69');
  f.type('form[data-form="editor"] [name="preis-0"]','79');
  f.type('form[data-form="editor"] [name="feld-tipp"]','Gut für Autos, die draußen stehen.');
  const regel=f.$('form[data-form="editor"] [data-regel] input[name$="-weil"]');assert.ok(regel,'Begründung ist ein Feld');
  f.type(`form[data-form="editor"] [name="${regel.name}"]`,'dein Auto viel draußen steht');
  await f.submit('form[data-form="editor"]');
  const row=await f.db.prepare("SELECT * FROM dk_bausteine WHERE id='polymer'").first();
  assert.deepEqual([row.preis_eur,row.bestaetigt,row.tipp,JSON.parse(row.empfehlungen)[0].weil],[79,1,'Gut für Autos, die draußen stehen.','dein Auto viel draußen steht'],f.$('[data-form-error]')?.textContent);
  assert.deepEqual((await loadPublishedRelease(f.db)).bausteine,vorher,'live unverändert');
  // Eine neue Empfehlung dazu, danach wieder entfernen (Begründung leeren).
  const neu=[...f.root.querySelectorAll('form[data-form="editor"] input[name$="-weil"]')].at(-1),vor=neu.name.slice(0,-4);
  assert.equal(neu.value,'');f.type(`form[data-form="editor"] [name="${neu.name}"]`,'der Lack im Winter leidet');kasten(f,vor+'zustand-lack:mittel',true);
  await f.submit('form[data-form="editor"]');
  const regeln=async()=>JSON.parse((await f.db.prepare("SELECT empfehlungen FROM dk_bausteine WHERE id='polymer'").first()).empfehlungen);
  assert.deepEqual((await regeln()).at(-1),{ziele:[],zustand:['lack:mittel'],weil:'der Lack im Winter leidet'});
  const anzahl=(await regeln()).length;
  const letzte=[...f.root.querySelectorAll('form[data-form="editor"] [data-regel] input[name$="-weil"]')].at(-1);
  f.type(`form[data-form="editor"] [name="${letzte.name}"]`,'');await f.submit('form[data-form="editor"]');
  assert.equal((await regeln()).length,anzahl-1);
});

test('Konfigurator: Abhängigkeiten, Sitzbezug und Extra-Preise sind im Editor pflegbar, unverändertes Speichern ändert nichts',async t=>{
  const f=await fixture(t,{konfigurator:true});await f.patch('dk_bausteine','dachhimmel',{bestaetigt:false});
  const lesen=async id=>f.db.prepare('SELECT * FROM dk_bausteine WHERE id=?').bind(id).first();
  await f.ui.open('konfigurator');await f.ui.idle();
  // Leder-Pflege: braucht die Leder-Reinigung, steckt in keiner Keramik, nur bei Ledersitzen.
  await f.openEntry('bs-innen','dk_bausteine:lederpflege');
  const an=name=>f.$(`form[data-form="editor"] [name="${name}"]`)?.checked;
  assert.ok(f.$('form[data-form="editor"] details[data-abhaengigkeiten]'));
  assert.deepEqual([an('feld-braucht-lederreinigung'),an('feld-enthalten_in-keramik'),an('feld-nur_material-leder'),an('feld-nur_material-stoff')],[true,false,true,false]);
  await f.submit('form[data-form="editor"]');
  assert.match(f.$('[data-form-error]').textContent,/Keine Änderung/);assert.equal((await lesen('lederpflege')).version,1);
  kasten(f,'feld-enthalten_in-keramik',true);kasten(f,'feld-nur_material-alcantara',true);kasten(f,'feld-ausschluss-kunststoffpflege',true);
  await f.submit('form[data-form="editor"]');
  const pflege=await lesen('lederpflege');
  assert.deepEqual([JSON.parse(pflege.enthalten_in),JSON.parse(pflege.nur_material),JSON.parse(pflege.ausschluss)],[['keramik'],['leder','alcantara'],['kunststoffpflege']],f.$('[data-form-error]')?.textContent);
  // Dachhimmel: Vorschlag aus den Preisregeln. Lars ändert die Stufe, damit ist der Preis bestätigt.
  await f.click('[data-action="editor-zurueck"]');await f.openEntry('bs-innen','dk_bausteine:dachhimmel');
  assert.match(f.text(),/leicht inklusive/);assert.equal((await lesen('dachhimmel')).bestaetigt,0);
  const felder=[...f.root.querySelectorAll('form[data-form="editor"] [name^="preis-"]')],mittel=felder.find(node=>node.value==='39');
  f.type(`form[data-form="editor"] [name="${mittel.name}"]`,'45');await f.submit('form[data-form="editor"]');
  assert.equal((await f.db.prepare("SELECT amount_eur FROM dk_price_rules WHERE id='extra:dachhimmel:flecken'").first()).amount_eur,45);
  assert.equal((await lesen('dachhimmel')).bestaetigt,1);
  // Inklusive heißt nicht Partner, und ohne Betrag gibt es nichts zu bestätigen.
  await f.click('[data-action="editor-zurueck"]');await f.openEntry('bs-innen','dk_bausteine:lederreinigung');
  assert.match(f.text(),/Kostet nie extra: steckt in „Innenreinigung“/);assert.doesNotMatch(f.$('form[data-form="editor"]').textContent,/Partner/);
  assert.equal(f.$('form[data-form="editor"] [name="feld-bestaetigt"]'),null);
});

test('Konfigurator: neuer Baustein startet als Entwurf, Pflichtbausteine haben keinen Papierkorb, Vorschläge stehen vor dem Veröffentlichen da',async t=>{
  const f=await fixture(t,{konfigurator:true});
  await f.ui.open('konfigurator');await f.ui.idle();
  await f.click('[data-action="baustein-neu"]');
  const feld=(name,value)=>f.type(`form[data-form="baustein"] [name="${name}"]`,value);
  feld('label','Sitzgurte reinigen');feld('bereich','innen');feld('preis','19,50');feld('text','Reinigt alle Gurte im Auto.');feld('tipp','Passt gut zur Innenreinigung.');
  await f.submit('form[data-form="baustein"]');
  assert.match(f.$('[data-form-error]').textContent,/ganze Euro/);
  feld('preis','19');await f.submit('form[data-form="baustein"]');
  const row=await f.db.prepare("SELECT status,preis_eur,bereich FROM dk_bausteine WHERE id='sitzgurte-reinigen'").first();
  assert.deepEqual({...row},{status:'entwurf',preis_eur:19,bereich:'innen'});
  const areas=buildEditorAreas(await rowsOf(f.db),null).flatMap(area=>area.entries);
  for(const id of ['innenreinigung','aussenwaesche','tierhaare','geruch','dachhimmel'])assert.equal(areas.find(entry=>entry.key==='dk_bausteine:'+id).papierkorb,null,id);
  assert.ok(areas.find(entry=>entry.key==='dk_bausteine:polymer').papierkorb);
  await f.ui.open('uebersicht');await f.ui.idle();
  await f.click('[data-action="veroeffentlichen-vorbereiten"]');
  // Lars hat alle Startpreise freigegeben (23.12.2026): Der Hinweis erscheint nur bei einem Preis, der wieder als Vorschlag gilt.
  assert.equal(f.$('[data-vorschlaege]'),null);
  await f.patch('dk_bausteine','polymer',{bestaetigt:false});await f.patch('dk_bausteine','kunststoffpflege',{bestaetigt:false});
  await f.ui.open('uebersicht');await f.ui.refresh?.();await f.ui.idle();
  await f.click('[data-action="veroeffentlichen-vorbereiten"]');
  assert.match(f.$('[data-vorschlaege]').textContent,/2 Preise sind noch Vorschläge/);assert.match(f.$('[data-vorschlaege]').textContent,/Polymer-Versiegelung: 69 €/);
  assert.doesNotMatch(f.$('[data-vorschlaege]').textContent,/Sitzgurte/,'Entwurf geht nicht online');
  // Motorraum, Scheiben und Reparaturen stehen auch auf Leistungsseiten: Dort wirkt ihr Preis erst nach dem zweiten Schritt.
  assert.equal(f.$('[data-einzelpreise]'),null);
  await f.publish('Ausgangsstand');await f.patch('dk_bausteine','motorraum',{preis_eur:109});
  await f.ui.open('uebersicht');await f.ui.refresh?.();await f.ui.idle();
  await f.click('[data-action="veroeffentlichen-vorbereiten"]');
  assert.match(f.$('[data-einzelpreise]').textContent,/Motorraum reinigen/);
});

test('Konfigurator: Mitarbeiter sehen und ändern ihn nicht',async t=>{
  const f=await fixture(t,{role:'mitarbeiter',konfigurator:true});
  assert.equal(f.$('[data-section="konfigurator"]'),null);
  const row=await f.db.prepare("SELECT version FROM dk_bausteine WHERE id='polymer'").first();
  const response=await f.api('mitarbeiter','/api/datenkern/eintraege/dk_bausteine/polymer',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({version:row.version,changes:{preis_eur:1}})});
  assert.equal(response.status,403);
});
