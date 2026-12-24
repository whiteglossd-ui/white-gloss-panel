// KI-Zentrale im echten Browser: Seiten auf Handy und PC, n8n-Maske, Regeln veröffentlichen, Fahrzeugpass des Kunden. Nur Testdaten.
import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture} from './harness.mjs';
import {auftrag} from '../tests/ki-zentrale-hilfe.mjs';
import {kiZentraleLauf} from '../server/ki-zentrale.mjs';

const passt=async(page,name)=>{
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+': kein waagerechtes Scrollen');
  const klein=await page.locator('#kz button,#kz a,#kz select,#kz input').evaluateAll(nodes=>nodes.filter(node=>node.getClientRects().length&&node.getBoundingClientRect().height<43.5).map(node=>node.textContent||node.name));
  assert.deepEqual(klein,[],name+': Tippflächen mindestens 44 px');
};
for(const {name,...scenario} of [{name:'390-dunkel',viewport:{width:390,height:844},mobile:true,colorScheme:'dark'},{name:'1366-hell',viewport:{width:1366,height:800},colorScheme:'light'}])test('KI-Zentrale '+name,async t=>{
  const f=await browserFixture(t,scenario),{page,env}=f,status=page.locator('#kz-status');
  env.N8N_ADAPTER=async(_adresse,{text})=>({status:200,text:JSON.stringify({ok:true,id:JSON.parse(text).id})});
  const order=await auftrag(env);await kiZentraleLauf(env);
  for(const bereich of ['heute','regeln','n8n','berichte','betrieb','pass='+order.id]){
    await page.goto(f.origin+'/ki-zentrale#'+bereich);await page.reload();await page.locator('#kz-body > *').first().waitFor();await page.waitForLoadState('networkidle');await passt(page,bereich);await f.screenshot('ki-zentrale-'+bereich.split('=')[0]+'-'+name);
  }
  await page.goto(f.origin+'/ki-zentrale#n8n');await page.locator('#kz-n8n').waitFor();
  await page.locator('[name=adresse]').fill('https://n8n.example.com');await page.locator('[name=webhook]').fill('https://n8n.example.com/webhook/white-gloss-panel');
  await page.locator('[data-aktion=n8n-geheimnis]').click();const geheimnis=await page.locator('[name=geheimnis]').inputValue();assert.match(geheimnis,/^[a-f0-9]{64}$/);
  await page.locator('#kz-n8n [type=submit]').click();await status.filter({hasText:'Gespeichert'}).waitFor();
  assert.equal(await page.locator('[name=geheimnis]').inputValue(),'');assert.ok(!(await page.content()).includes(geheimnis),'Geheimnis steht nicht mehr auf der Seite');
  await page.goto(f.origin+'/ki-zentrale#regeln');await page.locator('[data-aktion=regel-vorschau]').click();await page.locator('[data-aktion=regel-live]').click();
  assert.equal(await page.evaluate(()=>/** @type {any} */(document.activeElement).value),'nein','Fokus startet auf Abbrechen');
  await page.locator('#kz-dialog button[value=ja]').click();await status.filter({hasText:'Veröffentlicht'}).waitFor();
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM kz_regel_fassungen').first()).n,1);assert.deepEqual(f.errors,[]);
});
test('Fahrzeugpass im Kundenportal',async t=>{
  const f=await browserFixture(t,{viewport:{width:390,height:844},mobile:true,colorScheme:'dark',identity:'kundin@example.invalid'}),{page}=f;await auftrag(f.env);
  await page.goto(f.origin+'/kunde');await page.locator('[data-portal-section=pass]').click();await page.locator('[data-pass=einwilligung]').click();await page.getByText('Zustimmung widerrufen').waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await f.screenshot('kundenpass-390-dunkel');assert.deepEqual(f.errors,[]);
});
