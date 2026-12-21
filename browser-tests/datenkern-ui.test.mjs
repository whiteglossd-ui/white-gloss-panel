// Genuine Linux GitHub browser job only; browserFixture enforces that boundary.
// Etappe 2E-4 (T4.4, T4.5): Bereich „Webseite & Preise“ über die echte Anwendung und die eigene Seite /webseite-preise.
// Schalter nur in dieser Prüfung an (browserFixture datenkern:true), echte Route, echte Dateien aus dist/client,
// echte Datenkern-Schnittstelle im Prozess. Handy 390 und Desktop 1366, dunkel und hell. Keine CSP-Fehler.
// Bis 2E-5 erreicht ein Mitarbeiter die Seite nicht; der Mitarbeiter-Bildbeleg tauscht deshalb nur die Antwort der
// Schnittstelle (Mitarbeiter-Recht, im Prozess) und nutzt sonst dieselbe Seite. Keine Kundendaten, keine Veröffentlichung
// nach außen (V10-Gate zu). Bilder landen im Artefakt panel-browser-evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture} from './harness.mjs';
import {createEntry,updateEntry} from '../src/datenkern.mjs';
import {handleDatenkernApi} from '../server/datenkern-api.mjs';
import {teamAuth,DATENKERN_STAFF_GRANT} from '../server/datenkern-rechte.mjs';

const lars={actor:'betreiber',actorKind:'betreiber'};
const scenarios=[
  {name:'390-dunkel',viewport:{width:390,height:844},mobile:true,colorScheme:'dark',full:true},
  {name:'1366-dunkel',viewport:{width:1366,height:800},colorScheme:'dark',full:true},
  {name:'390-hell',viewport:{width:390,height:844},mobile:true,colorScheme:'light'},
  {name:'1366-hell',viewport:{width:1366,height:800},colorScheme:'light'}
];

/** Öffnet /webseite-preise in der echten Anwendung. role 'mitarbeiter': nur die Schnittstelle antwortet mit Mitarbeiter-Recht. */
async function openPage(t,scenario,role='betreiber'){
  const f=await browserFixture(t,{...scenario,datenkern:true}),{page}=f;
  const consoleErrors=[],seen=[];
  page.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text());});
  page.on('request',request=>{
    const url=new URL(request.url());
    if(url.pathname.startsWith('/api/datenkern'))seen.push({method:request.method(),path:url.pathname,body:request.postData()??''});
  });
  // CSP-Verstöße meldet der Browser als Ereignis; jede Seite der Prüfung sammelt sie ab dem ersten Byte.
  await page.addInitScript(()=>{window.__csp=[];document.addEventListener('securitypolicyviolation',event=>window.__csp.push(event.violatedDirective+' '+event.blockedURI));});
  // Ein KI-Entwurf und ein aktiver Eintrag, damit Unterschied und Protokoll etwas zeigen. Reine Beispieltexte.
  await createEntry(f.env.DB,{table:'dk_faq',values:{id:'beispiel-ki',question:'Beispiel-Frage aus dem KI-Entwurf (Testdaten)?',answer:'Beispiel-Antwort, nur für den Bildbeleg. Keine Aussage für die Webseite.',shown_on:[]},actor:'ki:mcp:bildbeleg',actorKind:'ki',now:'2026-12-21T02:00:00.000Z'});
  await createEntry(f.env.DB,{table:'dk_faq',values:{id:'beispiel-aktiv',question:'Beispiel-Frage, aktiv (Testdaten)?',answer:'Beispiel-Antwort, nur für den Bildbeleg.',shown_on:[],status:'aktiv'},...lars,now:'2026-12-21T02:05:00.000Z'});
  if(role==='mitarbeiter'){
    const auth=teamAuth({id:'m1',enabled:true,permissions:[DATENKERN_STAFF_GRANT]});
    await page.route(url=>url.pathname.startsWith('/api/datenkern'),async route=>{
      try{
        const request=route.request(),headers=new Headers(await request.allHeaders());
        if(!['GET','HEAD'].includes(request.method()))headers.set('origin',f.origin);
        const response=await handleDatenkernApi(new Request(request.url(),{method:request.method(),headers,body:request.postDataBuffer()??undefined}),{db:f.env.DB,auth,origin:f.origin,mediaStore:{async put(){}}})
          ??new Response(JSON.stringify({error:'Nicht gefunden.'}),{status:404,headers:{'content-type':'application/json'}});
        await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
      }catch(error){f.errors.push(String(error));await route.abort().catch(()=>{});}
    });
  }
  const idle=async()=>{await page.waitForLoadState('networkidle');await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(250);};
  const load=async()=>{
    const response=await page.goto(f.origin+'/webseite-preise');
    assert.equal(response.status(),200,'Seite lädt über die echte Route');
    await page.locator('#datenkern .dk-ui [data-gate]').filter({hasText:'V10'}).waitFor();
    await idle();
  };
  await load();
  const click=async selector=>{await page.locator('#datenkern '+selector).first().click();await idle();};
  const shot=async(name,options)=>{assert.equal(await page.locator('#datenkern .dk-ui').count(),1,'Bereich ist beim Bild eingehängt');await f.screenshot('datenkern-2e4-'+name,options);};
  const fits=async label=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${label}: kein waagerechtes Scrollen der Seite`);
    for(const box of await page.locator('#datenkern .dk-page-nav a, #datenkern .dk-ui button, #datenkern .dk-ui .dk-field input:not([type="file"]), #datenkern .dk-ui select').evaluateAll(nodes=>nodes.filter(node=>node.getClientRects().length).map(node=>{const rect=node.getBoundingClientRect();return {h:rect.height,text:(node.textContent||node.getAttribute('name')||'').trim().slice(0,30)};})))
      assert.ok(box.h>=43.5,`${label}: „${box.text}“ ist mindestens 44 px hoch (gemessen ${box.h})`);
  };
  const clean=async()=>{
    assert.deepEqual(await page.evaluate(()=>window.__csp),[],'keine CSP-Verstöße');
    assert.deepEqual(consoleErrors.filter(text=>/Content Security Policy|Refused to (load|execute|apply|connect)/i.test(text)),[],'keine CSP-Fehler in der Konsole');
    if(consoleErrors.length)t.diagnostic('Weitere Konsolenmeldungen: '+JSON.stringify(consoleErrors.slice(0,5)));
    assert.deepEqual(f.errors,[]);
  };
  return {f,page,idle,load,click,shot,fits,clean,seen};
}

for(const scenario of scenarios)test(`T4.4 Webseite & Preise über /webseite-preise · Betreiber · ${scenario.name}`,async t=>{
  const {f,page,idle,load,click,shot,fits,clean,seen}=await openPage(t,scenario);
  const area=page.locator('#datenkern .dk-ui');
  assert.equal(await area.getAttribute('data-role'),'betreiber','Rolle vom Server');
  assert.match(await area.locator('[data-gate]').textContent(),/149 €.*349 €/);
  assert.equal(await area.locator('h2#dk-title').textContent(),'Webseite & Preise');
  assert.equal(await page.locator('#dk-start').isHidden(),true,'Ladehinweis verschwindet nach dem Start');
  assert.equal(await page.locator('.sidebar, .mobile-dock').count(),0,'eigene Seite ohne Panel-Menü und ohne Handy-Leiste');
  assert.equal(await page.title(),'Webseite & Preise · White Gloss');
  await fits('Übersicht');await shot('uebersicht-'+scenario.name);

  // Erste Freigabe: der Dialog zeigt vorher den Unterschied; ohne Bestätigung geht nichts raus.
  await click('[data-action="veroeffentlichen-vorbereiten"]');
  const sheet=page.locator('#datenkern [data-dialog] .dk-sheet');await sheet.waitFor();
  assert.match(await sheet.textContent(),/FAQ: 1 neu/);
  assert.match(await sheet.textContent(),/V10/);
  const rect=await sheet.evaluate(node=>{const box=node.getBoundingClientRect();return {top:box.top,bottom:box.bottom,height:innerHeight};});
  assert.ok(rect.top>=0&&rect.bottom<=rect.height+1,'Bestätigung liegt ganz im Bild: '+JSON.stringify(rect));
  await fits('Veröffentlichen-Dialog');await shot('veroeffentlichen-'+scenario.name,{fullPage:false});
  assert.equal(seen.filter(entry=>entry.method!=='GET').length,0,'Vor der Bestätigung wird nichts gesendet');
  await click('[data-dialog] [data-action="veroeffentlichen"]');
  assert.ok(f.requests.some(entry=>entry.method==='POST'&&entry.path==='/api/datenkern/veroeffentlichen'&&entry.status===201),'Freigabe 1 über die echte Route');
  assert.match(await area.textContent(),/Freigabe 1/);

  // Wertediff und Häkchen: eine starke Preisänderung (Testwert, über 20 % → Pflicht-Häkchen) und eine Textänderung.
  await updateEntry(f.env.DB,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:219},...lars});
  await updateEntry(f.env.DB,{table:'dk_faq',id:'beispiel-aktiv',version:1,changes:{answer:'Geänderte Beispiel-Antwort, nur für den Bildbeleg.'},...lars});
  await load();
  await click('[data-action="veroeffentlichen-vorbereiten"]');
  const dialog=page.locator('#datenkern [data-dialog]');await dialog.locator('.dk-sheet').waitFor();
  const classic=dialog.locator('[data-diff-item="Pakete:classic"]');
  assert.match((await classic.textContent()).replace(/\s+/g,' '),/Grundpreis \(€\): 169 → 219/,'alter und neuer Wert');
  assert.equal(await classic.locator('xpath=ancestor::li[contains(@class,"dk-critical")]').count(),1,'Preisänderung hervorgehoben');
  assert.match((await dialog.locator('[data-diff-item="FAQ:beispiel-aktiv"]').textContent()).replace(/\s+/g,' '),/→ Geänderte Beispiel-Antwort/);
  const boxes=dialog.locator('input[name="bestaetigung"]');
  assert.deepEqual(await boxes.evaluateAll(nodes=>nodes.map(node=>node.value)),['preis:classic'],'Abweichung einzeln bestätigen');
  const publish=dialog.locator('[data-action="veroeffentlichen"]');
  assert.equal(await publish.isDisabled(),true,'erst nach dem Häkchen');
  await fits('Wertediff');await shot('wertediff-'+scenario.name,{fullPage:false});
  await boxes.first().check();await idle();
  assert.equal(await publish.isDisabled(),false,'Häkchen gesetzt: Veröffentlichen möglich');
  await dialog.locator('.dk-confirm').first().scrollIntoViewIfNeeded();
  await shot('haekchen-'+scenario.name,{fullPage:false});
  const before=seen.filter(entry=>entry.method!=='GET').length;
  await click('[data-action="dialog-schliessen"]');
  assert.equal(seen.filter(entry=>entry.method!=='GET').length,before,'Schließen sendet nichts');

  if(scenario.full){
    await click('[data-section="preise"]');await fits('Preise');await shot('preise-'+scenario.name,scenario.mobile?{fullPage:false}:undefined);
    await click('[data-row^="dk_packages:"] [data-action="bearbeiten"]');
    const form=page.locator('#datenkern form[data-form="bearbeiten"]');await form.waitFor();await form.scrollIntoViewIfNeeded();
    // theme.js markiert je Fläche alle Hauptknöpfe außer dem ersten sichtbaren als Nebenaktion (nach zwei Bildern).
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const layout=await page.evaluate(()=>{
      const node=document.querySelector('#datenkern form[data-form="bearbeiten"]'),card=node.closest('.dk-card');
      const checks=[...node.querySelectorAll('.dk-check-field')].map(item=>item.getBoundingClientRect().top);
      const submit=node.querySelector('[type="submit"]');
      return {form:node.getBoundingClientRect().width,card:card.getBoundingClientRect().width,checkStep:checks.length>1?checks[1]-checks[0]:0,
        submitPrimary:submit.classList.contains('primary')&&!submit.hasAttribute('data-secondary-action'),
        otherPrimary:[...document.querySelectorAll('#datenkern button.primary:not([data-secondary-action])')].filter(item=>item!==submit&&item.getClientRects().length).map(item=>item.textContent.trim())};
    });
    t.diagnostic('Formular-Lage: '+JSON.stringify(layout));
    assert.ok(layout.form>=layout.card*0.9,'Formular nutzt die Kartenbreite');
    assert.ok(layout.checkStep>0&&layout.checkStep<=72,'Häkchen-Felder ohne große Lücken');
    assert.ok(layout.submitPrimary,'„Speichern“ ist im offenen Formular die hervorgehobene Aktion');
    assert.deepEqual(layout.otherPrimary,[],'Keine zweite hervorgehobene Aktion in der Fläche');
    await fits('Paket bearbeiten');await page.screenshot({path:`test-results/datenkern-2e4-paket-bearbeiten-${scenario.name}.png`});
    await click('[data-action="abbrechen"]');
    await click('[data-section="faq"]');await fits('FAQ');await shot('faq-'+scenario.name,scenario.mobile?{fullPage:false}:undefined);
    await click('[data-section="fotos"]');
    assert.equal(await page.locator('#datenkern input[name="datei"]').getAttribute('accept'),'image/jpeg,image/png');
    await fits('Fotos');await shot('fotos-'+scenario.name,scenario.mobile?{fullPage:false}:undefined);
    await click('[data-section="protokoll"]');
    const log=await page.locator('#datenkern [data-log]').textContent();
    assert.match(log,/KI/);assert.doesNotMatch(log,/ki:mcp:bildbeleg/);
    await fits('Protokoll');await shot('protokoll-'+scenario.name,scenario.mobile?{fullPage:false}:undefined);
    await click('[data-section="papierkorb"]');await fits('Papierkorb');
  }
  assert.ok(seen.some(entry=>entry.path==='/api/datenkern/rolle'),'Startskript fragt die Rolle beim Server');
  assert.ok(seen.every(entry=>!/"(rolle|role|actor)"/i.test(entry.body)),'Keine Rolle in Anfragen');
  assert.ok(seen.every(entry=>entry.method!=='DELETE'),'Kein Löschen');
  await clean();
});

test('T4.4 Webseite & Preise über /webseite-preise · Mitarbeiter-Ansicht · 390-dunkel',async t=>{
  const {page,click,shot,fits,clean,seen}=await openPage(t,scenarios[0],'mitarbeiter');
  const area=page.locator('#datenkern .dk-ui');
  assert.equal(await area.getAttribute('data-role'),'mitarbeiter','Rolle vom Server, nicht aus dem Browser');
  assert.equal(await area.locator('[data-action="veroeffentlichen-vorbereiten"]').count(),0);
  assert.match(await area.textContent(),/Veröffentlichen und Rückgängig macht nur Lars/);
  assert.equal(await area.locator('[data-section="papierkorb"],[data-section="protokoll"]').count(),0);
  await fits('Übersicht Mitarbeiter');await shot('mitarbeiter-uebersicht-390-dunkel');
  await click('[data-section="faq"]');await click('[data-action="neu"][data-table="dk_faq"]');
  const form=page.locator('#datenkern form[data-form="neu"][data-table="dk_faq"]');await form.waitFor();
  assert.equal(await form.locator('[name="status"]').count(),0,'Mitarbeiter wählen keinen Status');
  await form.scrollIntoViewIfNeeded();await fits('FAQ-Entwurf Mitarbeiter');
  await page.screenshot({path:'test-results/datenkern-2e4-mitarbeiter-faq-neu-390-dunkel.png'});
  assert.ok(seen.every(entry=>!['/api/datenkern/freigaben','/api/datenkern/papierkorb','/api/datenkern/protokoll'].includes(entry.path)),'Mitarbeiter laden keine Betreiber-Listen');
  await clean();
});

/** Menü und Handy-Leiste der Panel-Startseite als vergleichbare Liste (Zahlen neutralisiert). */
async function startPage(t,viewport,datenkern){
  const f=await browserFixture(t,{viewport,mobile:viewport.width<=760,colorScheme:'dark',datenkern}),{page}=f;
  await page.goto(f.origin+'/');await page.locator('#content').waitFor();await page.waitForLoadState('networkidle');
  const items=await page.evaluate(()=>[...document.querySelectorAll('.sidebar [data-view], .sidebar a[href], .mobile-dock [data-view], .mobile-dock [data-click], .mobile-dock a[href]')]
    .map(node=>[node.closest('.mobile-dock')?'leiste':'menue',node.dataset.view??node.dataset.click??node.getAttribute('href'),node.textContent.replace(/\s+/g,' ').replace(/\d+/g,'#').trim()]));
  const html=await page.content(),text=await page.locator('body').textContent();
  return {f,items,html,text};
}

for(const viewport of [{width:1366,height:800},{width:390,height:844}])test(`T4.5 Panel-Startseite mit Schalter an unverändert · ${viewport.width}`,async t=>{
  // Je Schalterstellung eine eigene Unterprüfung: eigener Browser, eigene Datenbank, eigenes Aufräumen.
  let off,on;
  await t.test('Schalter aus',async sub=>{off=await startPage(sub,viewport,false);assert.deepEqual(off.f.errors,[]);});
  await t.test('Schalter an',async sub=>{on=await startPage(sub,viewport,true);await on.f.screenshot('datenkern-2e4-startseite-'+viewport.width,{fullPage:false});assert.deepEqual(on.f.errors,[]);});
  assert.ok(off.items.length>0,'Menü gefunden');
  if(viewport.width<=760)assert.ok(off.items.some(item=>item[0]==='leiste'),'Handy-Leiste gefunden');
  assert.deepEqual(on.items,off.items,'Menü und Handy-Leiste wie ohne Schalter');
  for(const {html,text} of [off,on]){
    assert.ok(!html.includes('webseite-preise')&&!html.includes('datenkern'),'kein Verweis auf die Seite');
    assert.ok(!text.includes('Webseite & Preise'),'kein Menüpunkt „Webseite & Preise“');
  }
});
