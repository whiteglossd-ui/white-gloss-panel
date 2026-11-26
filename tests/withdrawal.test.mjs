import test from 'node:test';
import assert from 'node:assert/strict';
import {esc,berlin,receiptText,STATEMENT} from '../server/withdrawal.mjs';

test('Widerruf: HTML-Ausgabe wird maskiert',()=>{
  assert.equal(esc('<a href="x">&\'</a>'),'&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.equal(esc(null),'');
});

test('Widerruf: Eingangszeit nutzt Ortszeit Deutschland in Sommer- und Winterzeit',()=>{
  assert.match(berlin(Date.parse('2026-07-01T10:00:00Z')),/12:00:00/);
  assert.match(berlin(Date.parse('2026-11-27T10:00:00Z')),/11:00:00/);
});

test('Widerruf: Eingangsbestätigung enthält Erklärung, Auftrag, Zeitpunkt und keine Zustellzusage',()=>{
  const at=Date.parse('2026-11-27T10:00:00Z');
  const body=receiptText({wg:'WG-000123',name:'Max Muster',contactEmail:'max@example.invalid',note:'Bitte bestätigen',receivedAt:at});
  for(const part of [STATEMENT,'WG-000123','Max Muster','max@example.invalid','Bitte bestätigen','2026-11-27T10:00:00.000Z (UTC)','Ortszeit Deutschland'])assert.ok(body.includes(part),part);
  assert.match(body,/bestätigt nur den Eingang/);
  assert.ok(!/Zustellung (ist|wurde) bestätigt/.test(body));
});
