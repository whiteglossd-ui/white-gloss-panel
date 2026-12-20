// Etappe 2: sechs belegte Fehler der Oberfläche. Jeder Test war vor dem Fix rot.
// Echte Oberfläche in jsdom, synthetische Daten, kein Server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {STATES,CLOSED_STATES} from '../src/domain.mjs';
import {fixture,boot,pause} from './panel-ui-support.mjs';

const go=async(ui,hash)=>{ui.w.location.hash=hash;await ui.settle();await pause(30);await ui.settle();};
const offerLine={id:'package',kind:'package',catalogId:'premium',title:'Reinigung & Politur',description:'',amountCents:43625};

test('Website: alle fünf Reiter bleiben nach dem Klick aktiv',async t=>{
  const f=await fixture(t),ui=await boot(f);
  await go(ui,'#website');
  await ui.w.document.querySelector('#website-catalog .website-publication')||await ui.settle();
  const active=()=>ui.$$('#website-catalog .website-toolbar [data-tab].primary').map(button=>button.dataset.tab);
  assert.deepEqual(active(),['leistungen']);
  for(const id of ['seiten','medien','kontakt','seo','leistungen']){
    await ui.click(`#website-catalog [data-tab="${id}"]`);
    assert.deepEqual(active(),[id],'Reiter '+id+' bleibt aktiv');
  }
  assert.deepEqual(ui.errors,[]);
});

test('Suche ohne Treffer sagt „Keine Treffer“, nicht „Noch keine Aufträge“',async t=>{
  const f=await fixture(t);await f.order({status:'Preise prüfen'});await f.order({status:'Preise prüfen',source:{name:'Max Beispiel',email:'max@example.invalid',vehicle:'Audi A4',plate:'X-Y 1'}});
  const ui=await boot(f);await go(ui,'#orders');
  assert.equal(ui.$$('#content .order-table tbody tr').length,2);
  const search=ui.$('#search');search.value='Zzzzqx';search.dispatchEvent(new ui.w.Event('input',{bubbles:true}));await ui.settle();
  const text=ui.$('#content').textContent;
  assert.match(text,/Keine Treffer für „Zzzzqx“/);
  assert.doesNotMatch(text,/Noch keine Aufträge/,'es gibt Aufträge, nur nicht für diese Suche');
  await ui.click('#content [data-click="clearSearch"]');
  assert.equal(ui.$('#search').value,'','Suchfeld ist leer');
  assert.equal(ui.$$('#content .order-table tbody tr').length,2,'alle Aufträge sind wieder da');
  assert.deepEqual(ui.errors,[]);
});

test('Ohne jeden Auftrag bleibt „Noch keine Aufträge“ stehen',async t=>{
  const f=await fixture(t),ui=await boot(f);await go(ui,'#orders');
  assert.match(ui.$('#content').textContent,/Noch keine Aufträge/);
  assert.doesNotMatch(ui.$('#content').textContent,/Keine Treffer/);
});

test('Papierkorb: Löschdatum, Grund, früherer Status und Wiederherstellen je Zeile',async t=>{
  const f=await fixture(t);
  const deletedAt='2026-12-18T09:30:00.000Z';
  const gone=await f.order({status:'Angebot offen',trash:{deletedAt,reason:'Doppelt angelegt'}});
  await f.order({status:'Preise prüfen'});
  const ui=await boot(f);await go(ui,'#trash');
  const rows=ui.$$('#content .trash-table tbody tr');
  assert.equal(rows.length,1,'nur der gelöschte Auftrag steht im Papierkorb');
  const row=rows[0];
  assert.match(row.textContent,/18\.12\.2026/,'Löschdatum');
  assert.match(row.textContent,/Doppelt angelegt/,'Grund');
  assert.match(row.querySelector('.was-status').textContent,/Angebot offen/,'Status vor dem Löschen');
  assert.ok(row.querySelector('[data-click="restoreRow"]'),'Wiederherstellen-Knopf je Zeile');
  assert.equal(ui.$$('#content [data-click*="delete"],#content [data-click*="purge"]').length,0,'kein endgültiges Löschen');
  const countCalls=()=>ui.requests.filter(url=>url.includes('/api/panel/counts')).length,before=countCalls();
  await ui.click(row.querySelector('[data-click="restoreRow"]'));
  assert.match(ui.$('#content').textContent,/Papierkorb ist leer/);
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.ok(countCalls()>before,'nach dem Wiederherstellen werden die Zähler neu geladen');
  const stored=JSON.parse((await f.env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(gone.id).first()).data);
  assert.equal(stored.trash?.deletedAt,undefined,'Auftrag ist wiederhergestellt');
  assert.equal(stored.status,'Angebot offen','der Status bleibt erhalten');
  assert.deepEqual(ui.errors,[]);
});

test('Auftragskopf nennt das Paket aus dem Angebot, dann aus der Anfrage, sonst „Paket noch offen“',async t=>{
  const f=await fixture(t);
  const withOffer=await f.order({status:'Angenommen',offer:{lines:[offerLine],totalCents:43625,pickupCents:0,services:''},acceptance:{at:new Date().toISOString()}});
  const requested=await f.order({status:'Preise prüfen',source:{name:'Anfrage Paket',email:'a@example.invalid',vehicle:'Ford Fiesta',plate:'A-B 1',package:'rundum-service'}});
  const neither=await f.order({status:'Preise prüfen',source:{name:'Ohne Paket',email:'b@example.invalid',vehicle:'Opel Astra',plate:'C-D 2'}});
  const ui=await boot(f);
  const header=async id=>{await go(ui,'#auftrag='+id);return ui.$('.detail-header').textContent;};
  const offer=await header(withOffer.id);
  assert.match(offer,/Reinigung & Politur/,'angenommenes Angebot ohne source.package zeigt das Paket der Angebotszeile');
  assert.doesNotMatch(offer,/Paket noch offen/);
  assert.match(await header(requested.id),/Rundum-Service/,'ohne Angebot gilt die Anfrage');
  assert.match(await header(neither.id),/Paket noch offen/,'ohne beides bleibt es offen');
  assert.deepEqual(ui.errors,[]);
});

test('Reiterwechsel im Auftrag scrollt zum Inhalt des Reiters',async t=>{
  const f=await fixture(t),order=await f.order({status:'Angenommen',acceptance:{at:new Date().toISOString()}});
  const ui=await boot(f);await go(ui,'#auftrag='+order.id);
  const calls=[];ui.w.Element.prototype.scrollIntoView=function(){calls.push(this.id);};
  await ui.click('#order-tab-price');
  assert.equal(ui.$('#order-tab-price').getAttribute('aria-selected'),'true');
  assert.deepEqual(calls,['order-panel-price'],'der Inhalt des gewählten Reiters wird in den Blick gebracht');
  calls.length=0;
  await ui.click('#order-tab-source');
  assert.deepEqual(calls,['order-panel-source']);
  assert.deepEqual(ui.errors,[]);
});

test('Status-Liste hat eine Quelle: src/domain.mjs',async t=>{
  const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
  assert.doesNotMatch(source,/const OPEN_STATES=\[/,'der Client führt keine eigene Offen-Liste');
  assert.doesNotMatch(source,/const STATES=\[/,'der Client führt keine eigene Status-Liste');
  assert.match(source,/from '\.\/domain\.mjs'/,'der Client liest die Liste aus domain.mjs');
  assert.ok(existsSync(new URL('../dist/client/domain.mjs',import.meta.url)),'Build stellt domain.mjs dem Client bereit');
  const f=await fixture(t),ui=await boot(f);await go(ui,'#orders');
  const filters=[...ui.$$('#content [data-filter]').map(button=>button.dataset.filter),...ui.$$('#order-status-select option').map(option=>option.value)].filter(name=>name!=='Alle');
  assert.deepEqual([...filters].sort(),[...STATES].sort(),'jeder Status aus domain.mjs ist als Filter erreichbar, keiner mehr und keiner weniger');
  assert.ok(CLOSED_STATES.every(name=>STATES.includes(name)));
});
