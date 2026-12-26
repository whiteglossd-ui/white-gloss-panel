// Copilot im echten Browser: alle Bereiche auf Handy und PC, Auftrag vom Gespräch bis zur Freigabe, Schlüsselmaske, neues Projekt. Nur Testdaten.
import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture} from './harness.mjs';

const passt=async(page,name)=>{
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+': kein waagerechtes Scrollen');
  const klein=await page.locator('#cp button,#cp a,#cp select,#cp input:not([type=checkbox])').evaluateAll(nodes=>nodes.filter(node=>node.getClientRects().length&&node.getBoundingClientRect().height<43.5).map(node=>node.textContent||node.name));
  assert.deepEqual(klein,[],name+': Tippflächen mindestens 44 px');
};
for(const {name,...scenario} of [{name:'390-dunkel',viewport:{width:390,height:844},mobile:true,colorScheme:'dark'},{name:'1366-hell',viewport:{width:1366,height:800},colorScheme:'light'}])test('Copilot '+name,async t=>{
  const f=await browserFixture(t,scenario),{page,env}=f,status=page.locator('#cp-status');
  env.KI_ROUTER_ADAPTER=async(url,o)=>url.endsWith('/health')?new Response('{}'):Response.json({choices:[{message:{content:JSON.stringify({aktion:'auftrag',text:'Ich habe einen Auftrag vorbereitet.',titel:'Text für die Startseite',ziel:'Kurzer Text',schritte:[{wer:'helfer',titel:'Text schreiben',anweisung:'Schreibe'},{wer:'pruefung',titel:'Text prüfen',anweisung:'Prüfe'}]})}}],usage:{prompt_tokens:900,completion_tokens:300},extra_fields:{routing_info:{provider:'openrouter',model:JSON.parse(o.body).model.slice(11)}}});
  await page.goto(f.origin+'/copilot');await page.locator('#cp-eingabe').waitFor();
  await page.getByRole('button',{name:'Was ist offen?'}).click();await page.getByText('0 neue Anfragen').waitFor();
  await page.locator('#cp-text').fill('Schreib einen Text für die Startseite');await page.locator('#cp-senden').click();await page.getByText('Ich habe einen Auftrag vorbereitet.').waitFor();
  assert.equal(await page.locator('#cp-text').inputValue(),'');await passt(page,'gespraech');await f.screenshot('copilot-gespraech-'+name);
  await page.getByRole('button',{name:'Starten',exact:true}).click();assert.equal(await page.evaluate(()=>/** @type {any} */(document.activeElement).value),'nein','Fokus startet auf Abbrechen');
  await page.locator('#cp-dialog button[value=ja]').click();await status.filter({hasText:'Freigegeben'}).waitFor();
  for(const bereich of ['auftraege','freigaben','projekt','modelle']){
    await page.goto(f.origin+'/copilot#'+bereich);await page.locator('#cp-tabs a[aria-current=page][href="#'+bereich+'"]').waitFor();await page.waitForLoadState('networkidle');await passt(page,bereich);await f.screenshot('copilot-'+bereich+'-'+name);
  }
  await page.getByRole('button',{name:'Verbindung testen'}).click();await status.filter({hasText:'Verbindung steht. Mistral 5 Flash hat geantwortet.'}).waitFor();
  await page.locator('[data-aktion=anbieter]').first().click();await page.locator('#cp-dialog [name=schluessel]').fill('sk-or-testschluessel-0123456789');await page.locator('#cp-dialog button[value=ja]').click();await status.filter({hasText:'Gespeichert'}).waitFor();
  assert.ok(!(await page.content()).includes('sk-or-testschluessel')||!(await page.locator('#cp-dialog').isVisible()));assert.ok(!(await page.locator('#cp-body').innerHTML()).includes('sk-or-testschluessel'));
  await page.goto(f.origin+'/copilot#projekt');await page.locator('[data-aktion=projekt-neu]').click();await page.locator('#cp-dialog [name=name]').fill('Zweites Projekt');await page.locator('#cp-dialog [name=repos]').fill('firma/app');await page.locator('#cp-dialog button[value=ja]').click();
  await status.filter({hasText:'Projekt angelegt'}).waitFor();assert.equal(await page.locator('#cp-projekt').inputValue(),'zweites-projekt');
  await page.locator('#cp-projekt').selectOption('white-gloss');await page.waitForFunction(()=>/** @type {any} */(document.querySelector('#cp-projektform [name=name]'))?.value==='White-Gloss');assert.deepEqual(f.errors,[]);
});
test('Copilot ohne Internet: Text bleibt stehen, klare Meldung, danach geht es weiter',async t=>{
  const f=await browserFixture(t,{viewport:{width:390,height:844},mobile:true,colorScheme:'dark'}),{page,context}=f,status=page.locator('#cp-status'),text=page.locator('#cp-text');
  await page.goto(f.origin+'/copilot');for(let i=1;i<=3;i++){await page.getByRole('button',{name:'Was ist offen?'}).click();await page.waitForFunction(n=>document.querySelectorAll('.cp-nachricht[data-wer=copilot]').length===n,i);}
  const aus=route=>route.abort('internetdisconnected');await context.setOffline(true);await page.route('**/api/copilot/**',aus);
  await text.fill('Kosten zeigen');await page.locator('#cp-senden').click();await status.filter({hasText:'Keine Verbindung'}).waitFor();
  // Auch bei langem Verlauf muss die Meldung im Bild sein.
  await page.waitForFunction(()=>{const r=document.querySelector('#cp-status').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;});
  assert.equal(await text.inputValue(),'Kosten zeigen');assert.ok(await text.isVisible());assert.ok(await page.getByText('0 neue Anfragen').first().isVisible());
  assert.equal(await page.locator('.cp-nachricht[data-wer=lars]').count(),3,'nicht gesendeter Text steht nicht im Verlauf');await f.screenshot('copilot-ohne-internet');
  await page.getByRole('button',{name:'Claude Auftrag geben'}).click();await page.locator('#cp-dialog [name=titel]').fill('Test');await page.locator('#cp-dialog [name=text]').fill('Langer Text');await page.locator('#cp-dialog button[value=ja]').click();
  await page.locator('#cp-dialog [role=alert]').filter({hasText:'Keine Verbindung'}).waitFor();assert.equal(await page.locator('#cp-dialog [name=text]').inputValue(),'Langer Text');await page.locator('#cp-dialog button[value=nein]').click();
  await context.setOffline(false);await page.unroute('**/api/copilot/**',aus);await page.locator('#cp-senden').click();await page.getByText('KI-Kosten in diesem Monat').waitFor();assert.equal(await text.inputValue(),'');assert.deepEqual(f.errors,[]);
});
