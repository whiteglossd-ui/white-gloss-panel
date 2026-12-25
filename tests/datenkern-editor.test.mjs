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
  for(const table of ['dk_packages','dk_vehicle_classes','dk_price_rules','dk_settings','dk_express','dk_partner','dk_empfehlungen','dk_fahrzeuge','dk_no_price_rules','dk_services','dk_location_pages','dk_contents','dk_media'])
    rows[table]=(await db.prepare(`SELECT * FROM ${table} WHERE deleted_at IS NULL ORDER BY sort_order,id`).all()).results;
  return rows;
};

test('Editor-Bereiche decken ALLE Preise und ALLE Foto-Plätze ab, V10-Werte aus dem Datenkern',async t=>{
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:SEED});
  const rows=await rowsOf(db);
  const areas=buildEditorAreas(rows,null);
  assert.deepEqual(areas.filter(area=>area.section==='konfigurator').map(area=>area.id),['empfehlungen','regeln','modelle','ohnepreis','ziele','abschnitte','fragen']);
  assert.deepEqual(areas.filter(area=>area.section==='bearbeiten').map(area=>area.id),['pakete','fahrzeuge','zustand','extras','express','partner','leistungen','orte','inhalte','fotos']);
  const covered=new Map();
  for(const entry of areas.flatMap(area=>area.entries))for(const member of entry.members){
    const key=member.table+':'+member.id;
    assert.ok(!covered.has(key),key+' nur in einem Eintrag');covered.set(key,entry.key);
  }
  for(const table of ['dk_packages','dk_vehicle_classes','dk_price_rules','dk_express','dk_partner','dk_empfehlungen','dk_fahrzeuge','dk_no_price_rules','dk_services','dk_location_pages','dk_media'])
    for(const row of rows[table].filter(row=>row.id!=='kleinwagen'))assert.ok(covered.has(table+':'+row.id),'fehlt im Editor: '+table+':'+row.id);
  // Drei Preisklassen (Lars, 24.12.2026): Kleinwagen rechnen wie „Kompakt“. Die Webseite fragt nur noch nach diesen drei Größen.
  assert.deepEqual(areas.find(area=>area.id==='fahrzeuge').entries.map(entry=>entry.label),['Kompakt','SUV-Limousine','Van-Transporter','Luxus','Oldtimer']);
  const entfallen=['kleinwagen','mittelklasse','limousine','cabrio','oldtimer'].map(key=>'konfigurator:option:fahrzeug:'+key);
  for(const id of ['dk_vehicle_classes:kleinwagen',...entfallen.map(id=>'dk_contents:'+id)])assert.equal(covered.has(id),false,id+' wirkt nirgends');
  for(const row of rows.dk_contents.filter(row=>!row.id.startsWith(EDITOR_TEXT_PREFIX)&&!entfallen.includes(row.id)))assert.ok(covered.has('dk_contents:'+row.id),'Inhalt fehlt: '+row.id);
  const price=key=>areas.flatMap(area=>area.entries).find(entry=>entry.key===key).priceText;
  assert.equal(price('dk_packages:classic'),'169 €');
  assert.equal(price('dk_packages:signature'),'379 €');
  assert.equal(price('dk_packages:ceramic'),'599 €');
  assert.equal(price('dk_packages:high_end'),'1.199 €');
  assert.equal(price('dk_vehicle_classes:mittelklasse'),'125 %');
  assert.equal(price('dk_vehicle_classes:luxus'),'Preis nach Prüfung');
  assert.equal(price('regel:aufschlag:innen'),'mittel +60 € · stark +140 €');
  assert.equal(price('regel:extra:tierhaare'),'leicht kein Zusatz · mittel 60 € · stark Richtwert 100 €');
  assert.equal(price('regel:extra:alcantara'),'ab 100 €');
  // Keine Sandbox-Elemente aus der Vorlage: keine Gutscheine, keine Rabatte, keine Cent-Preise.
  const all=JSON.stringify(areas);
  assert.doesNotMatch(all,/Gutschein|Rabatt|Sandbox|\d,\d\d €/);
});

test('Akkordeon, Eintrag öffnen, alle Felder der Vorlage, Vorschau-Karte folgt der Eingabe, Verwerfen sendet nichts',async t=>{
  const f=await fixture(t);
  await f.openEditor();
  assert.ok(DATENKERN_UI_SECTIONS.some(section=>section.id==='bearbeiten'&&section.label==='Preise'));
  const groups=f.$$('details[data-area]');
  assert.equal(groups.length,10);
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
  assert.deepEqual(saved.map(request=>request.method+' '+request.path),['PATCH /api/datenkern/eintraege/dk_media/werkstatt-01','PATCH /api/datenkern/eintraege/dk_contents/werkstatt']);
  assert.deepEqual(JSON.parse(saved[1].body).changes,{media_ids:['werkstatt-01']});
  assert.deepEqual(JSON.parse(saved[0].body).changes,{alt_text:'Schwarzer Kombi glänzt nach der Aufbereitung vor der Werkstatt'});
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

test('Begutachtungsgrenze im Verlauf: „100.000 € → 150.000 €“ statt nackter Zahlen (Lars, 25.12.2026)',async t=>{
  const f=await fixture(t,{konfigurator:true});
  await f.patch('dk_settings','begutachtung_ab_eur',{value:150000});
  await f.ui.open('konfigurator');await f.ui.idle();await f.openEntry('regeln','dk_settings:begutachtung_ab_eur');
  await f.click('[data-action="editor-verlauf"]');
  const text=f.$('[data-ed-verlauf]').textContent;
  assert.match(text,/100\.000 € → 150\.000 €/,text);
  assert.doesNotMatch(f.$('[data-ed-verlauf]').textContent,/\b(100000|150000)\b|000 km/);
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

// Lars, 24.12.2026: Pakete, Express, Partner, Empfehlungen und Regeln im Panel pflegen, live erst nach dem Veröffentlichen.
const kasten=(f,name,an)=>{const node=f.$(`form[data-form="editor"] [name="${name}"]`);assert.ok(node,'Haken fehlt: '+name);node.checked=an;node.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));};
const lesen=(f,table,id)=>f.db.prepare(`SELECT * FROM ${table} WHERE id=?`).bind(id).first();
test('Paket: enthaltene Punkte, Standzeit, Garantie und „Im Konfigurator zeigen“ ändern, live bleibt der alte Stand',async t=>{
  const f=await fixture(t,{konfigurator:true});await f.publish('Ausgangsstand');
  const vorher=await loadPublishedRelease(f.db);
  await f.openEditor();await f.openEntry('pakete','dk_packages:high_end');
  await f.submit('form[data-form="editor"]');
  assert.match(f.$('[data-form-error]').textContent,/Keine Änderung/);assert.equal((await lesen(f,'dk_packages','high_end')).version,1);
  f.type('form[data-form="editor"] [name="feld-enthalten"]','Keramik auf Lack, Felgen und Glas\nInnenraum intensiv');
  kasten(f,'feld-im_konfigurator',false);await f.submit('form[data-form="editor"]');
  const row=await lesen(f,'dk_packages','high_end');
  assert.deepEqual([JSON.parse(row.enthalten),row.im_konfigurator,row.version],[['Keramik auf Lack, Felgen und Glas','Innenraum intensiv'],0,2],f.$('[data-form-error]')?.textContent);
  assert.deepEqual((await loadPublishedRelease(f.db)).angebot,vorher.angebot,'live unverändert');
});

test('Express: Preise je Größe und Schalter im Editor, ein neuer Eintrag startet als Entwurf',async t=>{
  const f=await fixture(t,{konfigurator:true});await f.publish('Ausgangsstand');
  await f.openEditor();await f.openEntry('express','dk_express:komplett');
  assert.deepEqual([0,1,2].map(index=>f.$(`form[data-form="editor"] [name="preis-${index}"]`).value),['79','99','119']);
  f.type('form[data-form="editor"] [name="preis-1"]','109');await f.submit('form[data-form="editor"]');
  assert.deepEqual([(await lesen(f,'dk_express','komplett')).preis_suv,(await loadPublishedRelease(f.db)).angebot.express.find(item=>item.id==='komplett').preise.suv],[109,99],f.$('[data-form-error]')?.textContent);
  await f.click('[data-action="editor-zurueck"]');await f.openEntry('express','dk_express:aussen');
  kasten(f,'feld-status',false);await f.submit('form[data-form="editor"]');
  assert.equal((await lesen(f,'dk_express','aussen')).status,'inaktiv',f.$('[data-form-error]')?.textContent);
});

test('Empfehlungen und Regeln: Leasing-Empfehlung, Begründung und Hol- und Bringservice stehen nicht fest im Code',async t=>{
  const f=await fixture(t,{konfigurator:true});await f.publish('Ausgangsstand');
  await f.ui.open('konfigurator');await f.ui.idle();
  assert.doesNotMatch(f.text(),/\d+\s*(?:Std|Stunden|Minuten|Tage)\b/,'keine Zeiten');
  await f.openEntry('empfehlungen','dk_empfehlungen:leasing');
  const paket=f.$('form[data-form="editor"] [name="feld-paket"]');assert.equal(paket.value,'signature');
  assert.equal(f.$('form[data-form="editor"] [name="feld-bedingungen-ziel-leasing"]').checked,true);
  f.type('form[data-form="editor"] [name="feld-paket"]','ceramic');kasten(f,'feld-bedingungen-lack-stark',true);
  await f.submit('form[data-form="editor"]');
  const row=await lesen(f,'dk_empfehlungen','leasing');
  assert.deepEqual([row.paket,JSON.parse(row.bedingungen)],['ceramic',{ziel:['leasing'],lack:['stark']}],f.$('[data-form-error]')?.textContent);
  await f.click('[data-action="editor-zurueck"]');await f.openEntry('regeln','dk_settings:hol_bring_pakete');
  const an=id=>f.$(`form[data-form="editor"] [name="feld-value-${id}"]`).checked;
  assert.deepEqual(['classic','signature','ceramic','high_end'].map(an),[false,true,true,true],'ab Signature');
  kasten(f,'feld-value-signature',false);await f.submit('form[data-form="editor"]');
  assert.deepEqual(JSON.parse((await lesen(f,'dk_settings','hol_bring_pakete')).value).sort(),['ceramic','high_end'],f.$('[data-form-error]')?.textContent);
  const {angebot}=await loadPublishedRelease(f.db);
  assert.deepEqual([angebot.holBring.pakete,angebot.empfehlungen.find(item=>item.id==='leasing').paket],[['signature','ceramic','high_end'],'signature'],'live unverändert');
});

test('Konfigurator: Mitarbeiter sehen und ändern ihn nicht',async t=>{
  const f=await fixture(t,{role:'mitarbeiter',konfigurator:true});
  assert.equal(f.$('[data-section="konfigurator"]'),null);
  for(const [table,id,changes] of [['dk_express','komplett',{preis_suv:1}],['dk_empfehlungen','leasing',{paket:'classic'}],['dk_partner','dellen',{preis_eur:1}]]){
    const {version}=await lesen(f,table,id);
    const response=await f.api('mitarbeiter',`/api/datenkern/eintraege/${table}/${id}`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({version,changes})});
    assert.equal(response.status,403,table);
  }
});

test('Neues Foto zu einem aktiven Paket: Foto und Erklärung werden zusammen übernommen, live erst nach Veröffentlichen',async t=>{
  const {db,$,type,submit,click,openEditor,openEntry,uploadPhoto,requests}=await fixture(t,{konfigurator:true});
  await uploadPhoto('testbild-paket','Erzeugtes Testbild für das Paket Signature');
  await openEditor();await openEntry('pakete','dk_packages:signature');
  type('form[data-form="editor"] [name="text"]','Innen und außen gründlich, mit Lackpflege.');
  await click('[data-action="editor-foto-waehlen"]');await click('[data-action="editor-foto"][data-media="testbild-paket"]');
  requests.length=0;await submit('form[data-form="editor"]');
  assert.match($('[data-status]').textContent,/übernommen.*Live erst nach Veröffentlichen/);
  assert.deepEqual(requests.filter(item=>item.method!=='GET').map(item=>item.method+' '+item.path),
    ['PATCH /api/datenkern/eintraege/dk_media/testbild-paket','PATCH /api/datenkern/eintraege/dk_contents/preistext:paket:signature'],'erst das Foto, dann der Eintrag');
  assert.equal((await listReleases(db)).length,0,'nichts veröffentlicht');
});

// Lars, 24.12.2026, 13:57 Uhr: alles im Panel anpassbar, auch Klassenpreise, Fahrzeuge und „Kein Festpreis“.
test('Klassenpreis im Paket: eigener Betrag je Fahrzeugklasse, Übersicht rechnet mit, live erst nach Veröffentlichen',async t=>{
  const f=await fixture(t,{konfigurator:true});await f.publish('Ausgangsstand');await f.openEditor();
  const zelle=(klasse,zustand,paket)=>{
    const tabelle=f.$$('[data-matrix] table').find(node=>node.querySelector('caption').textContent===klasse),spalte=[...tabelle.querySelectorAll('thead th')].findIndex(node=>node.textContent===paket);
    return [...tabelle.querySelectorAll('tbody tr')].find(node=>node.children[0].textContent===zustand).children[spalte].textContent.replace(/\u00ad/g,'');
  };
  const name=async id=>(await lesen(f,'dk_vehicle_classes',id)).label,suv=await name('mittelklasse'),transporter=await name('van_transporter');
  const zustaende=f.$$('[data-matrix] table')[0].querySelectorAll('tbody th'),[leicht,,stark]=[...zustaende].map(node=>node.textContent);
  assert.deepEqual([zelle(suv,leicht,'Signature'),zelle(suv,stark,'Signature'),zelle(transporter,stark,'Ceramic')],['469 €','839 €','Begutachtung']);
  await f.openEntry('pakete','dk_packages:signature');
  assert.equal(f.$('form[data-form="editor"] [name="feld-klassenpreise-mittelklasse"]').getAttribute('placeholder'),'469','errechneter Preis als Hinweis');
  assert.equal(f.$('form[data-form="editor"] [name="feld-klassenpreise-kompakt"]'),null,'Kompakt ist der Grundpreis selbst');
  f.type('form[data-form="editor"] [name="feld-klassenpreise-mittelklasse"]','489');await f.submit('form[data-form="editor"]');
  assert.deepEqual(JSON.parse((await lesen(f,'dk_packages','signature')).klassenpreise),{mittelklasse:489},f.$('[data-form-error]')?.textContent);
  await f.click('[data-action="editor-zurueck"]');
  assert.deepEqual([zelle(suv,leicht,'Signature'),zelle(suv,leicht,'Classic')],['489 €','209 €']);
  assert.equal((await loadPublishedRelease(f.db)).priceModel.packages.signature.classPricesEur,undefined,'live unverändert');
  await f.openEntry('pakete','dk_packages:signature');f.type('form[data-form="editor"] [name="feld-klassenpreise-mittelklasse"]','');await f.submit('form[data-form="editor"]');
  assert.equal((await lesen(f,'dk_packages','signature')).klassenpreise,null,'leer heißt wieder errechnet');
});

test('Fahrzeugliste: suchen, ohne Kennung anlegen, ändern und abschalten',async t=>{
  const f=await fixture(t,{konfigurator:true});await f.publish('Ausgangsstand');await f.ui.open('konfigurator');await f.ui.idle();
  await f.click('[data-area="modelle"] > summary');
  const zeilen=()=>f.$$('[data-ed-liste="modelle"] [data-entry]').map(node=>node.dataset.entry.replace('dk_fahrzeuge:','')),filter=(feld,value)=>f.type(`[data-ed-${feld}="modelle"]`,value);
  assert.deepEqual(zeilen(),[],'erst Marke wählen oder suchen');assert.match(f.$('[data-ed-liste="modelle"]').textContent,/1\d{3} Fahrzeuge/);
  filter('suche','golf gti');assert.deepEqual(zeilen(),['volkswagen-golf']);filter('suche','vw touran');assert.deepEqual(zeilen(),['vw-touran']);
  filter('suche','');filter('gruppe','Porsche');assert.ok(zeilen().length>5&&zeilen().every(id=>id.startsWith('porsche-')));filter('gruppe','');
  filter('suche','a');assert.equal(zeilen().length,60,'lange Trefferliste gekürzt');filter('suche','gibt es nicht');assert.match(f.$('[data-ed-liste="modelle"]').textContent,/Nichts gefunden/);
  await f.click('[data-area="modelle"] [data-action="editor-neu"]');
  const form='form[data-form="neu"]';assert.ok(f.$(form),f.$$('form').map(node=>node.dataset.form).join());
  assert.equal(f.$(form+' [name="id"]'),null,'Lars tippt keine Kennung');
  f.type(form+' [name="marke"]',' VW ');f.type(form+' [name="modell"]','Testbus');f.type(form+' [name="baujahr_von"]','2021');f.type(form+' [name="weitere_namen"]','Testbus Lang, Testbus R');f.type(form+' [name="aufbau"]','van');await f.submit(form);
  const row=await lesen(f,'dk_fahrzeuge','vw-testbus-ab-2021');assert.deepEqual([row?.marke,row?.modell,row?.aufbau,row?.status],['VW','Testbus','van','aktiv'],f.$('[data-form-error]')?.textContent);
  assert.ok(f.$('[data-area="modelle"][open]'),'Lars bleibt im Bereich');assert.equal(f.$(form),null);
  assert.deepEqual([row.baujahr_von,row.baujahr_bis,row.wert_eur,JSON.parse(row.weitere_namen)],[2021,null,null,['Testbus Lang','Testbus R']]);
  filter('suche','testbus lang');await f.click('[data-entry="dk_fahrzeuge:vw-testbus-ab-2021"]');
  f.type('form[data-form="editor"] [name="feld-aufbau"]','begutachtung');await f.submit('form[data-form="editor"]');
  assert.equal((await lesen(f,'dk_fahrzeuge','vw-testbus-ab-2021')).aufbau,'begutachtung',f.$('[data-form-error]')?.textContent);
  assert.deepEqual((await loadPublishedRelease(f.db)).angebot.fahrzeuge.some(item=>item.modell==='Testbus'),false,'live unverändert');
  kasten(f,'feld-status',false);await f.submit('form[data-form="editor"]');assert.equal((await lesen(f,'dk_fahrzeuge','vw-testbus-ab-2021')).status,'inaktiv',f.$('[data-form-error]')?.textContent);
});

test('Kein Festpreis: Kombination ergänzen, Übersicht zeigt Begutachtung, geschützte Regel erst nach dem Haken änderbar',async t=>{
  const f=await fixture(t,{konfigurator:true});await f.ui.open('konfigurator');await f.ui.idle();
  await f.click('[data-area="ohnepreis"] > summary');await f.click('[data-area="ohnepreis"] [data-action="editor-neu"]');
  const form='form[data-form="neu"]';
  f.type(form+' [name="vehicle_class_id"]','van_transporter');f.type(form+' [name="package_id"]','signature');f.type(form+' [name="condition_stage"]','stark');await f.submit(form);
  assert.equal((await lesen(f,'dk_no_price_rules','van_transporter:signature:stark'))?.status,'aktiv',f.$('[data-form-error]')?.textContent);
  const uebersicht=(await (await f.api('betreiber','/api/datenkern/konfigurator-vorschau')).json()).uebersicht;
  assert.deepEqual(uebersicht.klassen.find(item=>item.id==='van_transporter').zeilen.at(-1).preise,[669,null,null,null]);
  const geschuetzt=(await f.db.prepare('SELECT id FROM dk_no_price_rules WHERE protected=1 ORDER BY id').first())?.id;assert.ok(geschuetzt);
  await f.openEntry('ohnepreis','dk_no_price_rules:'+geschuetzt);assert.match(f.text(),/Diese Regel ist geschützt/);
  kasten(f,'feld-status',false);await f.submit('form[data-form="editor"]');assert.equal((await lesen(f,'dk_no_price_rules',geschuetzt)).status,'aktiv','geschützt bleibt aktiv');
  await f.click('[data-action="editor-zurueck"]');await f.openEntry('ohnepreis','dk_no_price_rules:'+geschuetzt);
  kasten(f,'feld-protected',false);await f.submit('form[data-form="editor"]');kasten(f,'feld-status',false);await f.submit('form[data-form="editor"]');
  assert.deepEqual([(await lesen(f,'dk_no_price_rules',geschuetzt)).protected,(await lesen(f,'dk_no_price_rules',geschuetzt)).status],[0,'inaktiv'],f.$('[data-form-error]')?.textContent);
});
