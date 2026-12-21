// Genuine Linux GitHub browser job only; browserFixture enforces that boundary.
// Bildbeleg Etappe 2D: Bereich „Webseite & Preise“ im echten Panel-Rahmen (Kopf, Handy-Leiste), Handy 390 und
// Desktop 1366, dunkel und hell. Der Bereich ist noch nicht verdrahtet (2E): Die Prüfung lädt das Modul aus src/
// nur in diesen Prüf-Browser und beantwortet /api/datenkern im Prozess mit synthetischen Startwerten.
// Keine Kundendaten, kein Server, keine Veröffentlichung nach außen. Bilder landen im Artefakt panel-browser-evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {browserFixture} from './harness.mjs';
import {PanelDatabase} from '../server/storage.mjs';
import {applyDatenkernSchema,seedDatenkern,createEntry} from '../src/datenkern.mjs';
import {handleDatenkernApi} from '../server/datenkern-api.mjs';
import {ownerAuth,teamAuth,DATENKERN_STAFF_GRANT} from '../server/datenkern-rechte.mjs';

const SEED='2026-12-21T01:00:00.000Z';
const MODULES={'datenkern-ui.mjs':'text/javascript; charset=utf-8','datenkern-ui.css':'text/css; charset=utf-8'};
const scenarios=[
  {name:'390-dunkel',viewport:{width:390,height:844},mobile:true,colorScheme:'dark',full:true},
  {name:'1366-dunkel',viewport:{width:1366,height:800},colorScheme:'dark',full:true},
  {name:'390-hell',viewport:{width:390,height:844},mobile:true,colorScheme:'light'},
  {name:'1366-hell',viewport:{width:1366,height:800},colorScheme:'light'}
];

async function mountArea(t,scenario,role){
  const f=await browserFixture(t,scenario),{page}=f;
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:SEED});
  // Ein KI-Entwurf und ein aktiver Eintrag, damit Unterschied und Protokoll etwas zeigen. Reine Beispieltexte.
  await createEntry(db,{table:'dk_faq',values:{id:'beispiel-ki',question:'Beispiel-Frage aus dem KI-Entwurf (Testdaten)?',answer:'Beispiel-Antwort, nur für den Bildbeleg. Keine Aussage für die Webseite.',shown_on:[]},actor:'ki:mcp:bildbeleg',actorKind:'ki',now:'2026-12-21T02:00:00.000Z'});
  await createEntry(db,{table:'dk_faq',values:{id:'beispiel-aktiv',question:'Beispiel-Frage, aktiv (Testdaten)?',answer:'Beispiel-Antwort, nur für den Bildbeleg.',shown_on:[],status:'aktiv'},actor:'betreiber',actorKind:'betreiber',now:'2026-12-21T02:05:00.000Z'});
  const auth=role==='betreiber'?ownerAuth():teamAuth({id:'m1',enabled:true,permissions:[DATENKERN_STAFF_GRANT]});
  const store={async put(){}};
  await page.route(url=>url.pathname.startsWith('/__2d/'),async route=>{
    const name=new URL(route.request().url()).pathname.slice('/__2d/'.length);
    if(!Object.hasOwn(MODULES,name)){await route.fulfill({status:404,body:''});return;}
    await route.fulfill({status:200,headers:{'content-type':MODULES[name],'cache-control':'no-store'},body:await readFile(resolve('src',name))});
  });
  const seen=[];
  await page.route(url=>url.pathname.startsWith('/api/datenkern'),async route=>{
    try{
      const request=route.request(),headers=new Headers(await request.allHeaders());
      if(!['GET','HEAD'].includes(request.method()))headers.set('origin',f.origin);
      const response=await handleDatenkernApi(new Request(request.url(),{method:request.method(),headers,body:request.postDataBuffer()??undefined}),{db,auth,origin:f.origin,mediaStore:store})
        ??new Response(JSON.stringify({error:'Nicht gefunden.'}),{status:404,headers:{'content-type':'application/json'}});
      seen.push({method:request.method(),path:new URL(request.url()).pathname,status:response.status,body:request.method()==='GET'?'':request.postData()??''});
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    }catch(error){f.errors.push(String(error));await route.abort().catch(()=>{});}
  });
  await page.goto(f.origin+'/');await page.locator('#content').waitFor();
  await page.waitForLoadState('networkidle');
  await page.evaluate(async role=>{
    const link=document.createElement('link');link.rel='stylesheet';link.href='/__2d/datenkern-ui.css';
    const loaded=new Promise((ok,fail)=>{link.onload=ok;link.onerror=()=>fail(Error('Stildatei fehlt'));});
    document.head.append(link);await loaded;
    const ui=await import('/__2d/datenkern-ui.mjs');
    const content=document.querySelector('#content');content.style.display='none';
    const host=document.createElement('div');host.className='content';host.id='dk-2d';content.after(host);
    window.__dk=ui.mountDatenkernUi(host,{client:ui.createDatenkernClient(window.fetch.bind(window)),role});
    await window.__dk.idle();
  },role);
  const idle=async()=>{await page.evaluate(()=>window.__dk.idle());await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(250);};
  const click=async selector=>{await page.locator('#dk-2d '+selector).first().click();await idle();};
  const shot=async(name,options)=>{assert.equal(await page.locator('#dk-2d .dk-ui').count(),1,'Bereich ist beim Bild noch eingehängt');await f.screenshot('datenkern-2d-'+name,options);};
  const fits=async label=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${label}: kein waagerechtes Scrollen der Seite`);
    for(const box of await page.locator('#dk-2d .dk-ui button, #dk-2d .dk-ui .dk-field input:not([type="file"]), #dk-2d .dk-ui select').evaluateAll(nodes=>nodes.filter(node=>node.getClientRects().length).map(node=>{const rect=node.getBoundingClientRect();return {h:rect.height,text:(node.textContent||node.getAttribute('name')||'').trim().slice(0,30)};})))
      assert.ok(box.h>=43.5,`${label}: „${box.text}“ ist mindestens 44 px hoch (gemessen ${box.h})`);
  };
  return {f,page,idle,click,shot,fits,seen};
}

for(const scenario of scenarios)test(`Bildbeleg Etappe 2D Webseite & Preise · Betreiber · ${scenario.name}`,async t=>{
  const {f,page,click,shot,fits,seen}=await mountArea(t,scenario,'betreiber');
  const area=page.locator('#dk-2d .dk-ui');
  assert.match(await area.locator('[data-gate]').textContent(),/V10/);
  assert.match(await area.locator('[data-gate]').textContent(),/149 €.*349 €/);
  assert.equal(await area.locator('h2#dk-title').textContent(),'Webseite & Preise');
  await fits('Übersicht');await shot('uebersicht-'+scenario.name);

  // Veröffentlichen zeigt vorher den Unterschied; ohne Bestätigung geht nichts raus.
  await click('[data-action="veroeffentlichen-vorbereiten"]');
  const sheet=page.locator('#dk-2d [data-dialog] .dk-sheet');await sheet.waitFor();
  assert.match(await sheet.textContent(),/FAQ: 1 neu/);
  assert.match(await sheet.textContent(),/V10/);
  const rect=await sheet.evaluate(node=>{const box=node.getBoundingClientRect();return {top:box.top,bottom:box.bottom,height:innerHeight};});
  assert.ok(rect.top>=0&&rect.bottom<=rect.height+1,'Bestätigung liegt ganz im Bild: '+JSON.stringify(rect));
  await fits('Veröffentlichen-Dialog');await shot('veroeffentlichen-'+scenario.name,{fullPage:false});
  assert.equal(seen.filter(entry=>entry.method!=='GET').length,0,'Vor der Bestätigung wird nichts gesendet');
  await click('[data-action="dialog-schliessen"]');

  if(scenario.full){
    await click('[data-section="preise"]');await fits('Preise');await shot('preise-'+scenario.name,scenario.mobile?{fullPage:false}:undefined);
    await click('[data-row^="dk_packages:"] [data-action="bearbeiten"]');
    await page.locator('#dk-2d form[data-form="bearbeiten"]').waitFor();
    await page.locator('#dk-2d form[data-form="bearbeiten"]').scrollIntoViewIfNeeded();
    // theme.js markiert je Fläche alle Hauptknöpfe außer dem ersten sichtbaren als Nebenaktion (nach zwei Bildern).
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const layout=await page.evaluate(()=>{
      const form=document.querySelector('#dk-2d form[data-form="bearbeiten"]'),card=form.closest('.dk-card');
      const checks=[...form.querySelectorAll('.dk-check-field')].map(node=>node.getBoundingClientRect().top);
      const submit=form.querySelector('[type="submit"]');
      return {form:form.getBoundingClientRect().width,card:card.getBoundingClientRect().width,checkStep:checks.length>1?checks[1]-checks[0]:0,
        submitPrimary:submit.classList.contains('primary')&&!submit.hasAttribute('data-secondary-action'),
        otherPrimary:[...document.querySelectorAll('#dk-2d button.primary:not([data-secondary-action])')].filter(node=>node!==submit&&node.getClientRects().length).map(node=>node.textContent.trim())};
    });
    t.diagnostic('Formular-Lage: '+JSON.stringify(layout));
    assert.ok(layout.form>=layout.card*0.9,'Formular nutzt die Kartenbreite');
    assert.ok(layout.checkStep>0&&layout.checkStep<=72,'Häkchen-Felder ohne große Lücken');
    assert.ok(layout.submitPrimary,'„Speichern“ ist im offenen Formular die hervorgehobene Aktion');
    assert.deepEqual(layout.otherPrimary,[],'Keine zweite hervorgehobene Aktion in der Fläche');
    await fits('Paket bearbeiten');await page.screenshot({path:`test-results/datenkern-2d-paket-bearbeiten-${scenario.name}.png`});
    await click('[data-action="abbrechen"]');
    await click('[data-section="faq"]');await fits('FAQ');await shot('faq-'+scenario.name,scenario.mobile?{fullPage:false}:undefined);
    await click('[data-section="fotos"]');
    assert.equal(await page.locator('#dk-2d input[name="datei"]').getAttribute('accept'),'image/jpeg,image/png');
    await fits('Fotos');await shot('fotos-'+scenario.name,scenario.mobile?{fullPage:false}:undefined);
    await click('[data-section="protokoll"]');
    const log=await page.locator('#dk-2d [data-log]').textContent();
    assert.match(log,/KI/);assert.doesNotMatch(log,/ki:mcp:bildbeleg/);
    await fits('Protokoll');await shot('protokoll-'+scenario.name,scenario.mobile?{fullPage:false}:undefined);
    await click('[data-section="papierkorb"]');await fits('Papierkorb');
  }
  assert.ok(seen.every(entry=>!/"(rolle|role|actor)"/i.test(entry.body)),'Keine Rolle in Anfragen');
  assert.ok(seen.every(entry=>entry.method!=='DELETE'),'Kein Löschen');
  assert.deepEqual(f.errors,[]);
});

test('Bildbeleg Etappe 2D Webseite & Preise · Mitarbeiter · 390-dunkel',async t=>{
  const {f,page,click,shot,fits,seen}=await mountArea(t,scenarios[0],'mitarbeiter');
  const area=page.locator('#dk-2d .dk-ui');
  assert.equal(await area.locator('[data-action="veroeffentlichen-vorbereiten"]').count(),0);
  assert.match(await area.textContent(),/Veröffentlichen und Rückgängig macht nur Lars/);
  assert.equal(await area.locator('[data-section="papierkorb"],[data-section="protokoll"]').count(),0);
  await fits('Übersicht Mitarbeiter');await shot('mitarbeiter-uebersicht-390-dunkel');
  await click('[data-section="faq"]');await click('[data-action="neu"][data-table="dk_faq"]');
  const form=page.locator('#dk-2d form[data-form="neu"][data-table="dk_faq"]');await form.waitFor();
  assert.equal(await form.locator('[name="status"]').count(),0,'Mitarbeiter wählen keinen Status');
  await form.scrollIntoViewIfNeeded();await fits('FAQ-Entwurf Mitarbeiter');
  await page.screenshot({path:'test-results/datenkern-2d-mitarbeiter-faq-neu-390-dunkel.png'});
  assert.ok(seen.every(entry=>!['/api/datenkern/freigaben','/api/datenkern/papierkorb','/api/datenkern/protokoll'].includes(entry.path)),'Mitarbeiter laden keine Betreiber-Listen');
  assert.deepEqual(f.errors,[]);
});
