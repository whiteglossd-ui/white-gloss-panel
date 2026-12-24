// Genuine Linux GitHub browser job only; browserFixture enforces that boundary.
// Etappe 2E-4 (T4.4) und 2E-6 (T6.1/T6.2/T6.4): Bereich „Webseite & Preise“ über die echte Anwendung und die eigene Seite /webseite-preise.
// Schalter nur in dieser Prüfung an (browserFixture datenkern:true), echte Route, echte Dateien aus dist/client,
// echte Datenkern-Schnittstelle im Prozess. Handy 390 und Desktop 1366, dunkel und hell. Keine CSP-Fehler.
// Etappe 2E-5: Mitarbeiter öffnen den Bereich über die echte Mitarbeiterseite /mitarbeiter (Recht datenkern.ansehen,
// Weg /api/team-work/datenkern/*). Das ersetzt den 2E-4-Bildbeleg mit getauschter Schnittstellen-Antwort (D116).
// Keine Kundendaten, keine Veröffentlichung nach außen (Mit der Webseite verbunden, im Test nichts veröffentlicht). Bilder landen im Artefakt panel-browser-evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {browserFixture} from './harness.mjs';
import {digest} from '../server/auth.mjs';
import {createEntry,updateEntry} from '../src/datenkern.mjs';
import {DATENKERN_STAFF_GRANT} from '../server/datenkern-rechte.mjs';

const lars={actor:'betreiber',actorKind:'betreiber'};
const scenarios=[
  {name:'390-dunkel',viewport:{width:390,height:844},mobile:true,colorScheme:'dark',full:true},
  {name:'1366-dunkel',viewport:{width:1366,height:800},colorScheme:'dark',full:true},
  {name:'390-hell',viewport:{width:390,height:844},mobile:true,colorScheme:'light'},
  {name:'1366-hell',viewport:{width:1366,height:800},colorScheme:'light'}
];

/** Öffnet /webseite-preise in der echten Anwendung (Betreiber). */
async function openPage(t,scenario){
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
  const idle=async()=>{await page.waitForLoadState('networkidle');await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(250);};
  const load=async()=>{
    const response=await page.goto(f.origin+'/webseite-preise');
    assert.equal(response.status(),200,'Seite lädt über die echte Route');
    await page.locator('#datenkern .dk-ui [data-gate]').filter({hasText:'Mit der Webseite verbunden'}).waitFor();
    await idle();
  };
  await load();
  // Selten gebrauchte Bereiche stehen hinter „Mehr“: wie Lars erst aufklappen, dann antippen.
  const click=async selector=>{
    const target=page.locator('#datenkern '+selector).first();
    if(selector.startsWith('[data-section=')&&!await target.isVisible())await page.locator('#datenkern .dk-mehr').click();
    await target.click();await idle();
  };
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
  // Mit der Webseite verbunden (Lars 22.12.2026): Hinweis nennt, dass genau die neueste Freigabe live wirkt.
  assert.match(await area.locator('[data-gate]').textContent(),/Mit der Webseite verbunden.*Was du veröffentlichst/);
  assert.equal(await area.locator('h2#dk-title').textContent(),'Webseite & Preise');
  assert.equal(await page.locator('#dk-start').isHidden(),true,'Ladehinweis verschwindet nach dem Start');
  assert.equal(await page.locator('.sidebar, .mobile-dock').count(),0,'eigene Seite ohne Panel-Menü und ohne Handy-Leiste');
  assert.equal(await page.title(),'Webseite & Preise · White Gloss');
  // Start: Kacheln führen an jede Stelle, die Reiter bleiben in einer Zeile, Seltenes steht hinter „Mehr“.
  assert.deepEqual(await area.locator('.dk-kachel strong').allTextContents(),['Preise & Pakete','Konfigurator','Fotos','Leistungen','Fragen & Antworten','Öffnungszeiten','Orte & Abholung','Seiten & Texte']);
  assert.equal(await area.locator('[data-section="protokoll"]').isVisible(),false,'Protokoll erst nach „Mehr“');
  assert.ok((await area.locator('.dk-nav').boundingBox()).height<=60,'Reiter in einer Zeile');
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

/**
 * 2E-5: Mitarbeiterkonto mit Sitzung (direkt in der Datenbank, wie lauf1-workflows) und die echte Seite /mitarbeiter.
 * Schalter nur in dieser Prüfung an (datenkern). Gleiche Beispieltexte wie beim Betreiber.
 */
async function openStaff(t,scenario,{permissions,datenkern=true}){
  const f=await browserFixture(t,{...scenario,identity:null,datenkern}),{page}=f;
  const consoleErrors=[],seen=[];
  page.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text());});
  page.on('request',request=>{
    const url=new URL(request.url());
    if(url.pathname.includes('datenkern'))seen.push({method:request.method(),path:url.pathname,body:request.postData()??''});
  });
  await page.addInitScript(()=>{window.__csp=[];document.addEventListener('securitypolicyviolation',event=>window.__csp.push(event.violatedDirective+' '+event.blockedURI));});
  if(datenkern)await createEntry(f.env.DB,{table:'dk_faq',values:{id:'beispiel-aktiv',question:'Beispiel-Frage, aktiv (Testdaten)?',answer:'Beispiel-Antwort, nur für den Bildbeleg.',shown_on:[],status:'aktiv'},...lars,now:'2026-12-21T02:05:00.000Z'});
  const member=randomUUID(),token=randomBytes(32).toString('hex');
  await f.env.DB.prepare('INSERT INTO team_accounts(id,email,enabled,permissions) VALUES(?,?,1,?)').bind(member,'staff@example.invalid',JSON.stringify(permissions)).run();
  await f.env.DB.prepare('INSERT INTO team_sessions VALUES(?,?,1,?)').bind(digest(token),member,Date.now()+3600000).run();
  await f.context.addCookies([{name:'__Host-wg-team',value:token,url:f.origin,secure:true,httpOnly:true,sameSite:'Strict'}]);
  const idle=async()=>{await page.waitForLoadState('networkidle');await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(250);};
  const response=await page.goto(f.origin+'/mitarbeiter');
  assert.equal(response.status(),200,'Mitarbeiterseite lädt');
  await page.getByRole('heading',{name:'Arbeitsbereich'}).waitFor();await idle();
  const fits=async label=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${label}: kein waagerechtes Scrollen der Seite`);
    for(const box of await page.locator('#datenkern .dk-ui button, #datenkern .dk-ui .dk-field input:not([type="file"]), #datenkern .dk-ui select').evaluateAll(nodes=>nodes.filter(node=>node.getClientRects().length).map(node=>{const rect=node.getBoundingClientRect();return {h:rect.height,text:(node.textContent||node.getAttribute('name')||'').trim().slice(0,30)};})))
      assert.ok(box.h>=43.5,`${label}: „${box.text}“ ist mindestens 44 px hoch (gemessen ${box.h})`);
    // Reiter in einer waagerecht scrollbaren Zeile wie auf /webseite-preise (D126, .advisor-shell nav bricht sonst um).
    const rows=await page.locator('#datenkern .dk-tabs [role="tab"]').evaluateAll(nodes=>new Set(nodes.map(node=>Math.round(node.getBoundingClientRect().top))).size);
    if(rows)assert.equal(rows,1,`${label}: Reiter in einer Zeile wie auf /webseite-preise`);
  };
  const clean=async()=>{
    assert.deepEqual(await page.evaluate(()=>window.__csp),[],'keine CSP-Verstöße');
    assert.deepEqual(consoleErrors.filter(text=>/Content Security Policy|Refused to (load|execute|apply|connect)/i.test(text)),[],'keine CSP-Fehler in der Konsole');
    if(consoleErrors.length)t.diagnostic('Weitere Konsolenmeldungen: '+JSON.stringify(consoleErrors.slice(0,5)));
    assert.deepEqual(f.errors,[]);
  };
  return {f,page,member,idle,fits,clean,seen};
}

for(const scenario of scenarios.filter(item=>item.full))test(`T5.2/T5.3 Webseite & Preise über /mitarbeiter · Mitarbeiter mit Recht · ${scenario.name}`,async t=>{
  const {f,page,member,idle,fits,clean,seen}=await openStaff(t,scenario,{permissions:['appointments.read',DATENKERN_STAFF_GRANT]});
  const entry=page.getByRole('button',{name:'Webseite & Preise',exact:true});
  assert.equal(await entry.count(),1,'Einstieg auf der Mitarbeiterseite');
  assert.equal(seen.length,0,'Oberfläche erst beim Öffnen geladen');
  await entry.click();
  const area=page.locator('#datenkern .dk-ui');
  await area.locator('[data-gate]').filter({hasText:'Mit der Webseite verbunden'}).waitFor();await idle();
  assert.equal(await entry.getAttribute('aria-pressed'),'true');
  assert.equal(await area.getAttribute('data-role'),'mitarbeiter','Rolle vom Server, nicht aus dem Browser');
  assert.equal(await area.locator('[data-action="veroeffentlichen-vorbereiten"]').count(),0,'kein Veröffentlichen');
  assert.match(await area.textContent(),/Veröffentlichen und Rückgängig macht nur Lars/);
  assert.equal(await area.locator('[data-section="papierkorb"],[data-section="protokoll"]').count(),0);
  assert.equal(await page.locator('link[data-datenkern-ui]').getAttribute('href'),'/api/team-work/datenkern-ui.css');
  assert.equal(await page.locator('.sidebar, .mobile-dock').count(),0,'Mitarbeiterseite ohne Panel-Menü und ohne Handy-Leiste');
  await fits('Übersicht Mitarbeiter');await f.screenshot('datenkern-2e5-mitarbeiter-uebersicht-'+scenario.name);

  // B-6 (Antigravity, Lars 22.12.2026): Mitarbeiter sehen nur. Kein „Neuer Entwurf“, kein „Bearbeiten“; der Server lehnt Schreiben ab.
  await area.locator('[data-section="faq"]').first().click();await idle();
  assert.equal(await area.locator('[data-action="neu"]').count(),0,'kein Anlegen');
  assert.equal(await area.locator('[data-action="bearbeiten"]').count(),0,'kein Bearbeiten');
  await fits('FAQ nur ansehen Mitarbeiter');
  await page.screenshot({path:`test-results/datenkern-b6-mitarbeiter-nur-ansehen-${scenario.name}.png`});
  const direct=await page.evaluate(async()=>(await fetch('/api/team-work/datenkern/eintraege/dk_faq',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({values:{id:'mitarbeiter-entwurf',question:'Beispiel-Frage (Testdaten)?',answer:'Beispiel-Antwort (Testdaten).',shown_on:[]}})})).status);
  assert.equal(direct,403,'Server lehnt Mitarbeiter-Entwurf ab');
  assert.equal((await f.env.DB.prepare("SELECT COUNT(*) AS n FROM dk_faq WHERE id='mitarbeiter-entwurf'").first()).n,0,'nichts gespeichert');

  assert.ok(seen.some(item=>item.path==='/api/team-work/datenkern/rolle'),'Rolle vom Server');
  assert.ok(seen.every(item=>!item.path.startsWith('/api/datenkern')&&!['/datenkern-ui.mjs','/datenkern-ui.css'].includes(item.path)),'nie der Betreiber-Weg');
  assert.ok(seen.every(item=>!/"(rolle|role|actor)"/i.test(item.body)),'Keine Rolle in Anfragen');
  assert.ok(seen.every(item=>!['/freigaben','/papierkorb','/protokoll'].some(end=>item.path.endsWith(end))),'Mitarbeiter laden keine Betreiber-Listen');
  assert.ok(seen.every(item=>item.method!=='DELETE'),'Kein Löschen');
  await clean();
});

test('T5.1 /mitarbeiter ohne Recht oder mit Schalter aus: kein Einstieg „Webseite & Preise“ · 390-dunkel',async t=>{
  for(const [label,options] of [['ohne Recht, Schalter an',{permissions:['appointments.read'],datenkern:true}],
    ['mit Recht, Schalter aus',{permissions:['appointments.read',DATENKERN_STAFF_GRANT],datenkern:false}]]){
    await t.test(label,async sub=>{
      const {f,page,clean,seen}=await openStaff(sub,scenarios[0],options);
      await page.getByRole('heading',{name:'Mein Tag'}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Webseite & Preise',exact:true}).count(),0,'kein Einstieg');
      assert.ok(!(await page.locator('body').textContent()).includes('Webseite & Preise'));
      assert.deepEqual(seen,[],'keine Datenkern-Datei, keine Datenkern-Anfrage');
      if(!options.datenkern)await f.screenshot('datenkern-2e5-mitarbeiter-schalter-aus-390',{fullPage:false});
      await clean();
    });
  }
});

/** Menü und Handy-Leiste der Panel-Startseite als vergleichbare Liste (Zahlen neutralisiert). */
async function startPage(t,viewport,datenkern){
  const f=await browserFixture(t,{viewport,mobile:viewport.width<=760,colorScheme:'dark',datenkern}),{page}=f;
  const consoleErrors=[];page.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text());});
  await page.goto(f.origin+'/');await page.locator('#content').waitFor();await page.waitForLoadState('networkidle');
  const items=await page.evaluate(()=>[...document.querySelectorAll('.sidebar [data-view], .sidebar a[href], .mobile-dock [data-view], .mobile-dock [data-click], .mobile-dock a[href]')]
    .map(node=>[node.closest('.mobile-dock')?'leiste':'menue',node.dataset.view??node.dataset.click??node.getAttribute('href'),node.textContent.replace(/\s+/g,' ').replace(/\d+/g,'#').trim()]));
  const dock=await page.evaluate(()=>[...document.querySelectorAll('.mobile-dock > button')].map(button=>button.querySelector('span:not(.dock-count)')?.textContent.trim()));
  const html=await page.content(),text=await page.locator('body').textContent();
  return {f,page,items,dock,html,text,consoleErrors};
}

// 2E-6 (Lars-Freigabe 21.12.2026 23:10, nur Entwurf): ersetzt T4.5 „Startseite mit Schalter an unverändert“.
// T6.1 Betreiber + Schalter an → im Bereich „Webseite“ genau ein Verweis „Pakete & Texte“ (Handy: über „Mehr“).
// T6.2 Schalter aus → kein Eintrag, kein Verweis. T6.4 Handy-Leiste nach O13, mit und ohne Schalter gleich.
const LEISTE=['Start','Kalender','Aufträge','Postfach','Mehr'];
for(const viewport of [{width:1366,height:800},{width:390,height:844}])test(`T6.1/T6.2/T6.4 Menüpunkt „Webseite & Preise“ und Handy-Leiste · ${viewport.width}`,async t=>{
  const phone=viewport.width<=760;
  // Je Schalterstellung eine eigene Unterprüfung: eigener Browser, eigene Datenbank, eigenes Aufräumen.
  let off,on;
  await t.test('Schalter aus',async sub=>{
    off=await startPage(sub,viewport,false);
    await off.f.screenshot('datenkern-2e6-startseite-schalter-aus-'+viewport.width,{fullPage:false});
    assert.deepEqual(off.f.errors,[]);assert.deepEqual(off.consoleErrors,[]);
  });
  await t.test('Schalter an',async sub=>{
    on=await startPage(sub,viewport,true);const {page}=on;
    await on.f.screenshot('datenkern-2e6-startseite-'+viewport.width,{fullPage:false});
    // Auf dem Handy über „Mehr“, am Desktop direkt in der Seitenleiste: „Webseite“ öffnen, dort steht der Verweis.
    if(phone){await page.locator('.mobile-dock [data-click="menu"]').click();await page.locator('.sidebar.open').waitFor();}
    await page.locator('#nav-group-3 [data-view="website"]').click();
    const link=page.locator('.area-tabs a[href="/webseite-preise"]');
    await link.scrollIntoViewIfNeeded();await link.waitFor({state:'visible'});
    const box=await link.boundingBox();
    assert.ok(box&&box.height>=(phone?44:40),phone?'Tippfläche mindestens 44 px hoch':'so hoch wie die übrigen Menüeinträge (mind. 40 px)');
    assert.ok(box.x>=0&&box.x+box.width<=viewport.width+.5,'Eintrag ganz im Bild');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'keine waagerechte Verschiebung');
    if(!phone)await page.mouse.move(viewport.width-4,viewport.height-4);
    await page.screenshot({path:`test-results/datenkern-2e6-menue-${phone?'mehr-':''}${viewport.width}.png`});
    // Der Eintrag führt auf die eigene Seite (D65); dort lädt der Bereich wie in 2E-4.
    await link.click();await page.waitForURL(url=>url.pathname==='/webseite-preise');
    await page.locator('#datenkern .dk-ui').waitFor();
    await page.screenshot({path:`test-results/datenkern-2e6-seite-ueber-menue-${viewport.width}.png`});
    assert.deepEqual(on.f.errors,[]);assert.deepEqual(on.consoleErrors,[]);
  });
  assert.ok(off.items.length>0,'Menü gefunden');
  // T6.4: Handy-Leiste nach O13, der Schalter ändert sie nicht.
  if(phone){assert.deepEqual(off.dock,LEISTE,'Handy-Leiste Schalter aus');assert.deepEqual(on.dock,LEISTE,'Handy-Leiste Schalter an');}
  assert.deepEqual(on.items.filter(item=>item[0]==='leiste'),off.items.filter(item=>item[0]==='leiste'),'Handy-Leiste mit und ohne Schalter gleich');
  // T6.1/T6.2: Der Schalter ändert das Menü nicht, nur den Verweis im Bereich „Webseite“.
  assert.deepEqual(on.items,off.items,'Menü mit und ohne Schalter gleich');
  assert.ok(!off.html.includes('webseite-preise')&&!off.text.includes('Webseite & Preise'),'Schalter aus: kein Verweis, kein Menüpunkt');
  assert.ok(!on.html.includes('datenkern-ui'),'Panel lädt die Oberfläche nicht selbst');
});

// Etappe 6: Editor „Preise, Texte & Fotos“ (Aufbau nach Lars' Vorlage, Optik des Panels). Echte App, echte Routen, Schalter nur hier an.
// Testfoto: im Test erzeugtes PNG (Farbverlauf), keine Kundendaten. Übernehmen speichert in den Arbeitsstand, veröffentlicht wird nichts.
function testPng(width=480,height=360){
  const table=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;return c>>>0;});
  const crc=buffer=>{let c=0xFFFFFFFF;for(const byte of buffer)c=table[(c^byte)&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0;};
  const chunk=(type,data)=>{const head=Buffer.alloc(8);head.writeUInt32BE(data.length,0);head.write(type,4,'latin1');const sum=Buffer.alloc(4);sum.writeUInt32BE(crc(Buffer.concat([head.subarray(4),data])),0);return Buffer.concat([head,data,sum]);};
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=2;
  const rows=[];
  for(let y=0;y<height;y++){const row=Buffer.alloc(1+width*3);for(let x=0;x<width;x++){row[1+x*3]=20+Math.round(60*x/width);row[2+x*3]=24+Math.round(40*y/height);row[3+x*3]=32+Math.round(90*(x+y)/(width+height));}rows.push(row);}
  return Buffer.concat([Buffer.from([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(Buffer.concat(rows))),chunk('IEND',Buffer.alloc(0))]);
}
for(const scenario of scenarios.filter(item=>item.full))test(`Etappe 6 Editor Preise, Texte & Fotos · Betreiber · ${scenario.name}`,async t=>{
  const {f,page,idle,click,fits,clean,seen}=await openPage(t,scenario);
  const shot=async(name,options)=>f.screenshot(`datenkern-e6-editor-${name}-${scenario.name}`,options);
  const uploaded=await page.evaluate(async bytes=>{
    const form=new FormData();
    form.set('datei',new File([new Uint8Array(bytes)],'testbild-verlauf.png',{type:'image/png'}));form.set('kennung','testbild-verlauf');
    form.set('dateiname','testbild-verlauf.png');form.set('alt_text','Erzeugtes Testbild mit Farbverlauf für den Bildbeleg');form.set('herkunft','eigen');
    const response=await fetch('/api/datenkern/medien',{method:'POST',body:form,credentials:'same-origin'});
    return response.status;
  },[...testPng()]);
  assert.equal(uploaded,201,'Testbild über die echte Upload-Route');
  await click('[data-section="bearbeiten"]');
  const groups=page.locator('#datenkern details[data-area]');
  assert.equal(await groups.count(),10,'zehn Bereiche als Akkordeon');
  await fits('Editor Bereiche');await shot('bereiche');
  await click('[data-area="pakete"] > summary');
  assert.match(await page.locator('#datenkern [data-area="pakete"]').textContent(),/Classic.*169 €.*Signature.*379 €.*Ceramic.*599 €.*Ceramic High End.*1\.199 €/s);
  await fits('Editor Pakete');await shot('pakete');
  await click('[data-entry="dk_packages:signature"]');
  const form=page.locator('#datenkern form[data-form="editor"]');await form.waitFor();
  await form.locator('[name="text"]').fill('Innen und außen gründlich, mit Lackpflege. (Beispieltext für den Bildbeleg)');
  await click('[data-action="editor-foto-waehlen"]');
  await page.locator('#datenkern [data-ed-picker]').waitFor();
  await fits('Editor Foto wählen');await shot('foto-waehlen');
  await click('[data-action="editor-foto"][data-media="testbild-verlauf"]');
  assert.match(await form.locator('[name="text"]').inputValue(),/Beispieltext/,'Getipptes bleibt beim Foto-Wechsel erhalten');
  const card=page.locator('#datenkern [data-ed-card]');
  assert.match(await card.textContent(),/Signature.*379 €.*Beispieltext/s,'Vorschau-Karte');
  assert.ok(await card.locator('img').evaluate(img=>img.complete&&img.naturalWidth>0),'Foto aus der eigenen Ablage lädt (angemeldet, Prüfsumme)');
  await fits('Editor Eintrag');await shot('eintrag');
  await form.locator('button[type="submit"]').click();await idle();
  await page.locator('#datenkern [data-status]').filter({hasText:'Live erst nach Veröffentlichen'}).waitFor();
  assert.ok(seen.some(entry=>entry.method==='POST'&&entry.path==='/api/datenkern/eintraege/dk_contents'),'Erklärung als Baustein im Arbeitsstand');
  assert.ok(!seen.some(entry=>entry.path==='/api/datenkern/veroeffentlichen'||entry.path==='/api/datenkern/rueckgaengig'),'Übernehmen veröffentlicht nicht');
  await shot('uebernommen');
  await click('[data-action="editor-verlauf"]');
  await page.locator('#datenkern [data-ed-verlauf]').waitFor();
  assert.match(await page.locator('#datenkern [data-ed-verlauf]').textContent(),/Noch keine Fassung veröffentlicht/);
  await fits('Editor Verlauf');await shot('verlauf');
  await clean();
});

// Lars, 24.12.2026: Pakete, Express, Empfehlungen, Regeln und gespiegelte Vorschau im echten Browser. Übernehmen veröffentlicht nie.
for(const scenario of scenarios.filter(item=>item.full))test(`Konfigurator: Vorschau, Empfehlungen, Express · Betreiber · ${scenario.name}`,async t=>{
  const {f,page,idle,click,fits,clean,seen}=await openPage(t,scenario);
  const shot=async(name,options)=>f.screenshot(`datenkern-konfigurator-${name}-${scenario.name}`,options);
  await click('[data-section="konfigurator"]');
  assert.deepEqual(await page.locator('#datenkern details[data-area]').evaluateAll(nodes=>nodes.map(node=>node.dataset.area)),['empfehlungen','regeln','ziele','abschnitte','fragen']);
  const ergebnis=page.locator('#datenkern [data-auto-ergebnis]'),waehlen=async(name,value)=>{await page.locator(`#datenkern [data-auto="${name}"]`).selectOption(value);await idle();};
  // Kontrollpreise aus der Matrix: Kompakt leicht, danach SUV stark.
  assert.match((await ergebnis.innerText()).replace(/\s+/g,' '),/Classic.*169 €.*Signature.*379 €.*Ceramic.*599 €.*High End.*1\.199 €/);
  assert.match(await ergebnis.innerText(),/Deine Pakete werden anhand deines Zustandes berechnet/);
  await fits('Konfigurator Vorschau');await shot('vorschau');
  await waehlen('klasse','mittelklasse');for(const feld of ['innen','aussen','lack','tierhaare','geruch','dachhimmel'])await waehlen(feld,'stark');
  assert.match((await ergebnis.innerText()).replace(/\s+/g,' '),/Classic.*619 €.*Signature.*839 €.*Ceramic.*1\.149 €.*High End.*1\.499 €/);
  await fits('Konfigurator Vorschau SUV stark');await shot('vorschau-suv-stark');
  assert.doesNotMatch(await page.locator('#datenkern').innerText(),/\d+\s*(?:Std|Stunden|Minuten|Tage)\b/,'keine Zeiten');
  await click('[data-area="empfehlungen"] > summary');await fits('Empfehlungen');await shot('empfehlungen');
  await click('[data-entry="dk_empfehlungen:leasing"]');
  const form=page.locator('#datenkern form[data-form="editor"]');await form.waitFor();
  assert.equal(await form.locator('[name="feld-paket"]').inputValue(),'signature');
  await fits('Leasing-Empfehlung');await shot('leasing-empfehlung');
  await click('[data-action="editor-zurueck"]');
  await click('[data-section="bearbeiten"]');await click('[data-area="express"] > summary');await fits('Express');await shot('express');
  await click('[data-entry="dk_express:komplett"]');await form.waitFor();await fits('Express komplett');await shot('express-komplett');
  await form.locator('[name="preis-0"]').fill('89');await form.locator('button[type="submit"]').click();await idle();
  await page.locator('#datenkern [data-status]').filter({hasText:'Live erst nach Veröffentlichen'}).waitFor();
  assert.ok(seen.some(entry=>entry.method==='PATCH'&&entry.path==='/api/datenkern/eintraege/dk_express/komplett'));
  assert.ok(!seen.some(entry=>entry.path==='/api/datenkern/veroeffentlichen'),'Übernehmen veröffentlicht nicht');
  await click('[data-action="editor-zurueck"]');await click('[data-area="pakete"] > summary');await click('[data-entry="dk_packages:high_end"]');
  await form.waitFor();await fits('Paket High End');await shot('paket-high-end');
  await clean();
});
