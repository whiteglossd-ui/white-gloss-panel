// Etappe 2E-6 (Lars-Freigabe 21.12.2026 23:10, nur Entwurf): Menüpunkt „Webseite & Preise“, Handy-Leiste nach O13 und
// Neuzeichnen-Sperre für Dialoge mit role="dialog" und Formulare des Bereichs.
// Testspezifikation: docs/panel-zentrale/2026-12-21-etappe-2e-testspezifikation.md (T6.1–T6.4, Gegenprobe G24).
// jsdom mit der echten Anwendung (tests/panel-ui-support.mjs). Die Bilder (390/1366 px) liefert browser-tests/datenkern-ui.test.mjs in der CI.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fixture,boot,origin,pause} from './panel-ui-support.mjs';
import {digest} from '../server/auth.mjs';

const LINK='a[href="/webseite-preise"]';
const ON={PANEL_DATENKERN_ENABLED:'true'};

async function readState(f,cookie=f.cookie){
  return f.app.fetch(new Request(origin+'/api/state',{headers:{cookie,origin}}));
}

/** Handy-Leiste als vergleichbare Liste: Ziel und sichtbare Beschriftung. */
function dock(ui){
  return ui.$$('.mobile-dock > button').map(button=>[button.dataset.view??button.dataset.click,button.querySelector('span:not(.dock-count)')?.textContent.trim()]);
}

test('T6.1 Betreiber, Schalter an: „Webseite & Preise“ unter BETRIEB, auf dem Handy über „Mehr“',async t=>{
  const f=await fixture(t,ON);
  const response=await readState(f);
  assert.equal(response.status,200);
  assert.equal((await response.json()).datenkern,true,'der Server meldet den Bereich nur dem Betreiber und nur bei Schalter an');
  const ui=await boot(f);
  const links=ui.$$(LINK);
  assert.equal(links.length,1,'genau ein Eintrag');
  assert.equal(links[0].textContent.trim(),'Webseite & Preise');
  assert.equal(links[0].closest('[data-navigation-section]')?.dataset.navigationSection,'BETRIEB','unter BETRIEB');
  assert.ok(links[0].closest('.sidebar'),'in der Seitenleiste, die auf dem Handy „Mehr“ öffnet');
  assert.equal(ui.$$('.mobile-dock '+LINK).length,0,'kein sechster Platz in der Handy-Leiste');
  // Auf dem Handy: „Mehr“ öffnet die Seitenleiste, BETRIEB klappt auf, der Eintrag ist erreichbar.
  await ui.click('.mobile-dock [data-click="menu"]');
  assert.ok(ui.$('.sidebar.open'),'„Mehr“ öffnet die Seitenleiste');
  if(ui.$('#nav-group-3').hidden)await ui.click('[data-click="navGroup"][data-nav-group="3"]');
  assert.equal(ui.$('#nav-group-3').hidden,false,'BETRIEB aufgeklappt');
  assert.ok(ui.$('#nav-group-3 '+LINK),'Eintrag in BETRIEB sichtbar');
  // Der Menüpunkt ist nur ein Verweis auf die eigene Seite (D65): app.js lädt weder Oberfläche noch Schnittstelle.
  assert.ok(!ui.requests.some(url=>url.includes('/api/datenkern')||url.includes('datenkern-ui')),'keine Anfrage an den Datenkern aus dem Panel-Menü');
  assert.deepEqual(ui.errors,[]);
});

test('T6.2 Schalter aus (jeder Wert außer "true"): kein Menüpunkt, /api/state unverändert, keine Anfrage',async t=>{
  for(const value of ['false','','TRUE','1']){
    await t.test(`PANEL_DATENKERN_ENABLED=${String(value)}`,async sub=>{
      const f=await fixture(sub,{PANEL_DATENKERN_ENABLED:value});
      const state=await (await readState(f)).json();
      assert.ok(!Object.hasOwn(state,'datenkern'),'kein Feld datenkern: Antwort wie vor 2E-6');
      const ui=await boot(f);
      assert.equal(ui.$$(LINK).length,0,'kein Menüpunkt');
      assert.ok(!ui.w.document.body.textContent.includes('Webseite & Preise'),'kein Text „Webseite & Preise“');
      assert.ok(!ui.requests.some(url=>url.includes('datenkern')||url.includes('webseite-preise')),'keine Anfrage');
      assert.deepEqual(ui.errors,[]);
    });
  }
});

test('T6.2 Nur der Betreiber: Kundensitzung erhält /api/state nicht, also auch keinen Hinweis auf den Bereich',async t=>{
  const f=await fixture(t,ON),raw=randomBytes(32).toString('hex');
  await f.env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),'kunde@example.invalid',Date.now()+3600000,Date.now()).run();
  const response=await readState(f,'__Host-wg-session='+raw);
  assert.equal(response.status,403);
  assert.ok(!(await response.text()).includes('datenkern'));
});

test('T6.1 Zeile fehlt in der Umgebung (Livebetrieb): Menüpunkt da wie mit Schalter "true"',async t=>{
  const f=await fixture(t),state=await (await readState(f)).json();
  assert.equal(state.datenkern,true);
  const ui=await boot(f);
  assert.equal(ui.$$(LINK).length,1);assert.deepEqual(ui.errors,[]);
});

test('T6.2 Regel: Schalter an mit gestartetem Datenkern; im Fehlerzustand sichtbar, damit Lars den Grund sieht',async()=>{
  const {datenkernMenuVisible}=await import('../server/datenkern-schalter.mjs');
  assert.equal(typeof datenkernMenuVisible,'function');
  assert.equal(datenkernMenuVisible({PANEL_DATENKERN_ENABLED:'true',datenkernStatus:{state:'an'}}),true);
  assert.equal(datenkernMenuVisible({PANEL_DATENKERN_ENABLED:'true',datenkernStatus:{state:'fehler',reason:'Test'}}),true,'Seite nennt den Grund (503)');
  assert.equal(datenkernMenuVisible({PANEL_DATENKERN_ENABLED:'true',datenkernStatus:{state:'aus'}}),false);
  assert.equal(datenkernMenuVisible({PANEL_DATENKERN_ENABLED:'true'}),false,'ohne Start kein Eintrag');
  assert.equal(datenkernMenuVisible({PANEL_DATENKERN_ENABLED:'TRUE',datenkernStatus:{state:'an'}}),false);
  assert.equal(datenkernMenuVisible({PANEL_DATENKERN_ENABLED:true,datenkernStatus:{state:'an'}}),false,'nur die Zeichenkette "true"');
  assert.equal(datenkernMenuVisible({datenkernStatus:{state:'an'}}),true,'Zeile fehlt: an');
  assert.equal(datenkernMenuVisible({}),false);
  assert.equal(datenkernMenuVisible(undefined),false);
});

/**
 * Löst eine echte Aktualisierung aus (neuer Auftrag → Gruppe „state“, Fokus weckt die Abfrage) und meldet, ob neu gezeichnet wurde.
 * Ein Neuzeichnen (render) ersetzt #content und nimmt die Markierung mit.
 */
async function redrawn(f,ui){
  ui.$('#content').dataset.probe='2e6';
  await f.order();
  ui.w.dispatchEvent(new ui.w.Event('focus'));
  await pause(40);await ui.settle();await pause(40);await ui.settle();
  return ui.$('#content')?.dataset.probe!=='2e6';
}

/** Formular wie in „Webseite & Preise“ (src/datenkern-ui.mjs, .dk-ui .dk-form), außerhalb von #content eingehängt. */
function areaForm(document){
  const section=document.createElement('section');section.className='dk-ui';
  section.innerHTML='<form class="dk-form" data-form="neu" novalidate><label>Titel<input name="title" value="Politur"></label>'+
    '<label>Hinweis<textarea name="note">alt</textarea></label><label><input type="checkbox" name="aktiv"> aktiv</label>'+
    '<label>Bereich<select name="bereich"><option value="a" selected>A</option><option value="b">B</option></select></label></form>';
  document.body.append(section);
  return section.querySelector('form');
}

test('T6.3 Kontrolle: ohne Dialog und ohne Eingabe zeichnet die Aktualisierung neu',async t=>{
  const f=await fixture(t,ON),ui=await boot(f);
  assert.equal(await redrawn(f,ui),true,'Ausgangslage: Neuzeichnen findet statt');
  assert.deepEqual(ui.errors,[]);
});

test('T6.3 Offener Bestätigungsdialog (div role="dialog") → kein Neuzeichnen (Gegenprobe G24)',async t=>{
  const f=await fixture(t,ON),ui=await boot(f);
  const dialog=ui.w.document.createElement('div');
  dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.innerHTML='<h2>Veröffentlichen?</h2><button type="button">Abbrechen</button>';
  ui.w.document.body.append(dialog);
  assert.equal(await redrawn(f,ui),false,'offener Dialog bleibt stehen');
  dialog.remove();
  assert.deepEqual(ui.errors,[]);
});

test('T6.3 Versteckter Dialog (hidden, auch über einen versteckten Rahmen) sperrt nicht dauerhaft',async t=>{
  const f=await fixture(t,ON),ui=await boot(f);
  const own=ui.w.document.createElement('div');own.setAttribute('role','dialog');own.hidden=true;
  const frame=ui.w.document.createElement('div');frame.hidden=true;frame.innerHTML='<div role="dialog" aria-modal="true"></div>';
  ui.w.document.body.append(own,frame);
  assert.equal(await redrawn(f,ui),true,'z. B. Bildansicht im Chat oder geschlossener Datenkern-Dialog');
  assert.deepEqual(ui.errors,[]);
});

test('T6.3 Formular des Bereichs mit Eingabe → kein Neuzeichnen, auch ohne Fokus im Feld',async t=>{
  for(const [name,change] of [
    ['Textfeld',form=>{form.elements.title.value='Politur Plus';}],
    ['Textbereich',form=>{form.elements.note.value='neu';}],
    ['Häkchen',form=>{form.elements.aktiv.checked=true;}],
    ['Auswahl',form=>{form.elements.bereich.value='b';}]
  ]){
    await t.test(name,async sub=>{
      const f=await fixture(sub,ON),ui=await boot(f);
      const form=areaForm(ui.w.document);change(form);
      ui.w.document.activeElement?.blur?.();
      assert.equal(await redrawn(f,ui),false,'Eingabe bleibt erhalten');
      assert.deepEqual(ui.errors,[]);
    });
  }
});

test('T6.3 Formular des Bereichs ohne Eingabe sperrt nicht (auch Auswahl ohne Vorauswahl, erste Option gesperrt)',async t=>{
  const f=await fixture(t,ON),ui=await boot(f);
  const form=areaForm(ui.w.document);
  form.insertAdjacentHTML('beforeend','<select name="ohne"><option>eins</option><option>zwei</option></select>'+
    '<select name="platzhalter"><option disabled>Bitte wählen</option><option>A</option></select>');
  assert.equal(await redrawn(f,ui),true);
  assert.deepEqual(ui.errors,[]);
});

test('T6.4 Handy-Leiste nach Lars\' Entscheidung (O13): Start · Kalender · Aufträge · Postfach · Mehr, mit und ohne Schalter',async t=>{
  /** @type {Record<string,any>} */ const seen={};
  for(const [label,extra] of [['aus',{}],['an',ON]]){
    await t.test('Schalter '+label,async sub=>{
      const f=await fixture(sub,extra),ui=await boot(f);
      seen[label]=dock(ui);
      assert.deepEqual(seen[label],[['overview','Start'],['calendar','Kalender'],['orders','Aufträge'],['mailbox','Postfach'],['menu','Mehr']]);
      assert.equal(ui.$('.mobile-dock [data-view="inbox"]'),null,'Nachrichten liegt unter „Mehr“');
      assert.ok(ui.$('.mobile-dock [data-view="mailbox"] [data-mail-count]'),'Postfach zählt E-Mails wie vorher „E-Mail“');
      assert.ok(ui.$('.mobile-dock [data-click="menu"] [data-unified-count]'),'Nachrichten-Zahl bleibt auf dem Handy sichtbar: am Knopf „Mehr“');
      assert.equal(ui.$('.mobile-dock [data-click="menu"]').getAttribute('aria-label'),'Alle Bereiche öffnen');
      await ui.click('.mobile-dock [data-view="calendar"]');
      assert.equal(ui.$('#content h1').textContent.trim(),'Kalender');
      assert.equal(ui.$('.mobile-dock [data-view="calendar"]').getAttribute('aria-current'),'page');
      await ui.click('.mobile-dock [data-view="mailbox"]');
      assert.ok(ui.$('#mailbox-root'),'Postfach öffnet das Communication Center');
      assert.equal(ui.$('.mobile-dock [data-view="mailbox"]').getAttribute('aria-current'),'page');
      await ui.click('.mobile-dock [data-click="menu"]');
      await ui.click('.sidebar [data-view="inbox"]');
      assert.equal(ui.$('#unified-inbox-root h1')?.textContent,'Nachrichten','Nachrichten über „Mehr“ erreichbar');
      assert.deepEqual(ui.errors,[]);
    });
  }
  assert.deepEqual(seen.an,seen.aus,'der Schalter ändert die Handy-Leiste nicht');
});

// jsdom kennt kein CSS. Das Blatt „Mehr“ blendet auf dem Handy aus, was schon in der Leiste steht (public/surface.css).
// Nach O13 sind das Start, Kalender, Aufträge und Postfach; „Nachrichten“ muss im Blatt sichtbar bleiben (Browser: visual-phone).
test('T6.4 Blatt „Mehr“ (Handy): Leisten-Einträge ausgeblendet, Nachrichten sichtbar',()=>{
  const css=readFileSync('public/surface.css','utf8');
  const rule=/\.sidebar \[data-navigation-section\] :is\(([^)]*(?:\([^)]*\)[^)]*)*)\)\{display:none\}/.exec(css);
  assert.ok(rule,'Regel für das Blatt gefunden');
  const hidden=rule[1].split(',').map(item=>item.trim()).sort();
  assert.deepEqual(hidden,['.nav-primary [data-view="mailbox"]','[data-view="calendar"]','[data-view="orders"]','[data-view="overview"]'].sort(),'genau die vier Ziele der Leiste');
  assert.ok(!hidden.includes('.nav-primary'),'der Block mit Nachrichten bleibt sichtbar');
  // Die Beschriftung „Nachrichten“ hat sonst 13,5 px fett (communication.css) statt der 17 px der übrigen Zeilen im Blatt.
  const phone=css.slice(css.indexOf('html[data-area="operator"] .sidebar>.nav:not(.nav-primary) button,'));
  assert.match(phone.slice(0,phone.indexOf('\n}')),/html\[data-area="operator"\] \.sidebar>\.nav:not\(\.nav-primary\) \.nav-primary-label strong\{font-size:inherit;font-weight:inherit;color:inherit\}/,'„Nachrichten“ im Blatt wie die übrigen Zeilen');
});
