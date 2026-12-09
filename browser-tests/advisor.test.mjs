import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {browserFixture,origin,owner,customer} from './harness.mjs';
import {PDFDocument} from 'pdf-lib';
import {digest} from '../server/auth.mjs';

for(const viewport of [{width:1280,height:850},{width:390,height:844}])test(`owner manually manages accountant access at ${viewport.width}x${viewport.height}`,async t=>{
  const f=await browserFixture(t,{viewport}),{page}=f;await page.goto(origin+'/kanzlei');
  await page.getByLabel('Kanzleiname').fill('Musterkanzlei · Testdaten');
  await page.getByLabel('Persönliche E-Mail-Adresse',{exact:true}).fill('kanzlei@example.invalid');
  await page.getByRole('button',{name:'Zugang und Einrichtungslink erstellen'}).click();
  await page.locator('.activation-link').waitFor();assert.match(await page.locator('.activation-link').inputValue(),/\/kanzlei#einrichten=[a-f0-9]{64}$/);
  assert.match(await page.locator('#activation-result').textContent(),/keine Einladung versendet/);
  // One-time setup credentials are never stored in the screenshot artifact.
  await page.locator('.activation-link').evaluate(el=>el.value='Einrichtungslink · nur synthetische Testdaten');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow');
  const linkWidth=await page.locator('.activation-link').evaluate(el=>el.getBoundingClientRect().width);
  assert.ok(linkWidth>viewport.width*.65,'setup link has enough readable space');
  await f.screenshot('steuerberater-verwaltung-'+viewport.width);
  page.on('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Zugang sperren',exact:true}).click();
  await page.getByText('Gesperrt',{exact:true}).waitFor();
  assert.equal((await f.env.DB.prepare('SELECT enabled FROM advisor_accounts').first()).enabled,0);assert.deepEqual(f.errors,[]);
});

for(const viewport of [{width:1366,height:850},{width:390,height:844}])test(`accountant enrolls and reads released documents at ${viewport.width}x${viewport.height}`,async t=>{
  const f=await browserFixture(t,{viewport,identity:customer}),{page}=f,raw=randomBytes(32).toString('hex');
  await f.env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  const response=await f.app.fetch(new Request(origin+'/api/advisor/accounts',{method:'POST',headers:{origin,cookie:'__Host-wg-session='+raw,'Content-Type':'application/json'},body:JSON.stringify({action:'create',company:'Musterkanzlei · Testdaten',email:'kanzlei@example.invalid'})}));
  assert.equal(response.status,200);const access=await response.json();
  const pdf=await PDFDocument.create();pdf.addPage([180,240]);
  const id=randomUUID(),bytes=Buffer.from(await pdf.save());f.files.set(id,{body:bytes});
  await f.env.DB.prepare('INSERT INTO accounting_documents VALUES(?,?,?,?,?,?,?,?)').bind(id,0,'Reiniger Oktober · Musterbeleg.pdf','application/pdf',digest(bytes),bytes.length,'2026-10-18T10:00:00.000Z','PANEL').run();
  await page.goto(access.activationUrl);await page.getByLabel('Persönliche E-Mail-Adresse',{exact:true}).fill('kanzlei@example.invalid');
  await page.getByLabel('Neues Passwort (mindestens 15 Zeichen)',{exact:true}).fill('Ein sehr langer synthetischer Testsatz!');
  await page.getByLabel('Passwort wiederholen',{exact:true}).fill('Ein sehr langer synthetischer Testsatz!');
  await page.getByRole('button',{name:'Zugang einrichten',exact:true}).click();await page.getByRole('heading',{name:'Monatsabschluss-Cockpit',exact:true}).waitFor();
  await page.getByRole('button',{name:'Eingangsbelege',exact:true}).click();await page.getByRole('heading',{name:'Eingangsbelege',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Zugänge verwalten',exact:true}).count(),0);
  await page.getByRole('link',{name:'Original öffnen'}).click();
  const preview=page.getByRole('dialog',{name:'Dokumentvorschau'});
  try{await preview.locator('canvas').waitFor({timeout:15000});}
  catch(error){
    const status=await page.locator('[data-receipt-status],[data-file-error]').allTextContents();
    const requests=f.requests.filter(r=>/advisor\/document|pdf\.(?:worker\.)?mjs/.test(r.path)).map(r=>[r.path,r.status]);
    throw Error(JSON.stringify({status,requests,errors:f.errors}),{cause:error});
  }
  assert.ok(await preview.getByRole('link',{name:'Original herunterladen'}).isVisible());
  await preview.getByRole('button',{name:'Vorschau schließen'}).click();
  assert.equal(await page.locator('[data-form="proposal"]').count(),0);
  await page.locator('[data-comments] summary').click();
  await page.getByLabel('Neuer Kommentar').fill('TEST · Leistungsdatum bitte prüfen.');
  await page.getByRole('button',{name:'Kommentar speichern',exact:true}).click();
  await page.getByRole('button',{name:'Rückfragen',exact:true}).click();
  await page.getByText('TEST · Leistungsdatum bitte prüfen.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Als Zuordnungsentwurf übernehmen'}).count(),0);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_classifications').first()).n,0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow');
  await page.getByRole('button',{name:'Eingangsbelege',exact:true}).click();await page.getByRole('heading',{name:'Eingangsbelege',exact:true}).waitFor();await f.screenshot('steuerberater-belege-'+viewport.width);
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();await page.getByRole('button',{name:'Anmelden',exact:true}).waitFor();assert.deepEqual(f.errors,[]);
});
