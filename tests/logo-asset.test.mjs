// Das Logo im Panel ist Lars' gelieferte transparente PNG (mit Slogan), nur verkleinert, nicht nachgezeichnet.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,statSync} from 'node:fs';

const asset=name=>new URL('../public/'+name,import.meta.url);
const surface=readFileSync(new URL('../public/surface.css',import.meta.url),'utf8');

test('Logo-Datei ist eine PNG mit Transparenz (RGBA) und in Webgröße',()=>{
  assert.ok(existsSync(asset('wg-logo-auto.png')),'public/wg-logo-auto.png fehlt');
  const file=readFileSync(asset('wg-logo-auto.png'));
  assert.equal(file.subarray(1,4).toString(),'PNG');
  const width=file.readUInt32BE(16),height=file.readUInt32BE(20),colorType=file[25];
  assert.equal(colorType,6,'Farbtyp 6 = RGBA, also echte Transparenz');
  assert.ok(width>=1000&&width<=2258,'Breite '+width);
  assert.ok(Math.abs(width/height-2258/1079)<0.01,'Seitenverhältnis bleibt wie geliefert: '+width+'×'+height);
  assert.ok(statSync(asset('wg-logo-auto.png')).size<700*1024,'Datei bleibt unter 700 KB');
});

test('Seitenleiste zeigt dieses Logo, ohne festes #000 und ohne alte Wortmarke',()=>{
  const rule=surface.match(/\.sidebar \.brand \.brandmark\{[^}]*\}/)?.[0]??'';
  assert.match(rule,/wg-logo-auto\.png/,'Seitenleiste nutzt das gelieferte Logo');
  assert.doesNotMatch(rule,/#000/,'kein hart codiertes Schwarz');
  assert.match(rule,/(?:^|[;{])height:\d+px/,'ganze Pixelhöhe: Eine Bruchteil-Höhe (aspect-ratio ergibt 90,79 px) verschiebt alles darunter auf halbe Pixel');
  assert.doesNotMatch(rule,/aspect-ratio/,'kein aspect-ratio am Logo-Kasten');
  assert.ok(!existsSync(asset('wg-logo-wordmark.png')),'die alte Wortmarke wird nicht mehr ausgeliefert');
});
