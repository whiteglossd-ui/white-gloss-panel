// Gemeinsame Design-Datei: Jeder Token muss exakt dem live gemessenen Beleg entsprechen.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const tokens=JSON.parse(read('design/white-gloss-tokens.json'));
const evidence=JSON.parse(read(tokens._meta.beleg));
const resolve=path=>{const [viewport,group,...rest]=path.split('.');return evidence[viewport]?.[group]?.[rest.join('.')];};

test('Jeder Token stammt aus der Live-Messung vom 21.12.2026',()=>{
  assert.equal(evidence._meta.quelle,'https://white-gloss.de/');
  assert.equal(evidence._meta.gemessen,'2026-12-21T00:19Z');
  const entries=Object.entries(tokens.tokens);
  assert.ok(entries.length>=30);
  for(const [name,token] of entries){
    const measured=resolve(token.quelle);
    assert.notEqual(measured,undefined,name+': Quelle '+token.quelle+' fehlt im Beleg');
    assert.notEqual(measured,'',name+': leerer Messwert ist kein Token');
    assert.equal(token.value,measured,name);
  }
});

test('CSS-Datei entspricht der Token-Datei ohne Abweichung',()=>{
  const css=read('design/white-gloss-tokens.css');
  const declared=Object.fromEntries([...css.matchAll(/--wg-([a-z0-9-]+):\s*([^;]+);/g)].map(match=>[match[1],match[2]]));
  assert.deepEqual(Object.keys(declared).sort(),Object.keys(tokens.tokens).sort());
  for(const [name,token] of Object.entries(tokens.tokens))assert.equal(declared[name],String(token.value)+(token.unit||''),name);
});

test('Chrome-Regel F9: kein Chrome-Token für Schrift',()=>{
  for(const name of Object.keys(tokens.tokens))if(name.startsWith('chrome-'))assert.ok(!/text|font|heading/.test(name),name);
  assert.match(tokens._meta.chrome,/nicht auf Schrift/);
});
