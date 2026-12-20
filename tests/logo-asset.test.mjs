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
  assert.match(rule,/padding:\d+px/,'innen Luft: Das Original ist randlos beschnitten, die Schrift stieße sonst an den Rand der Kachel');
  assert.match(rule,/background-origin:content-box/,'das Logo liegt im Innenraum, der Grund füllt die ganze Kachel');
  assert.ok(!existsSync(asset('wg-logo-wordmark.png')),'die alte Wortmarke wird nicht mehr ausgeliefert');
});

// ===== Original und alle Ableitungen =====
// Das Original liegt unverändert in brand/. Alle anderen Logo-Dateien entstehen daraus mit brand/make-assets.py
// (nur beschneiden, skalieren, auf den dunklen Grund legen).
import {createHash} from 'node:crypto';
const root=name=>new URL('../'+name,import.meta.url);
const png=name=>{const file=readFileSync(root(name));assert.equal(file.subarray(1,4).toString(),'PNG',name);return {width:file.readUInt32BE(16),height:file.readUInt32BE(20),colorType:file[25],bytes:file.length};};

test('Das Original-Logo liegt unverändert in brand/ (SHA-256, Größe, Transparenz)',()=>{
  const name='brand/White-Gloss-Logo-Auto-korrigiert-transparent.png';
  assert.equal(createHash('sha256').update(readFileSync(root(name))).digest('hex'),'474459a996ef1b5aba1d8eed7d5907275c6eda3867e7b07e01fd22cacdddfe48','Original ist byte-gleich zur gelieferten Datei');
  const info=png(name);
  assert.deepEqual([info.width,info.height,info.colorType],[2258,1079,6]);
  assert.ok(!existsSync(new URL('../public/White-Gloss-Logo-Auto-korrigiert-transparent.png',import.meta.url)),'das 1,5-MB-Original wird nicht ausgeliefert');
});

test('App-Symbole, Marke und PDF-Logo haben die erwarteten Maße und stammen aus dem Original',()=>{
  for(const [name,size] of [['public/icon-192.png',192],['public/icon-512.png',512],['public/icon-maskable-512.png',512],['public/apple-touch-icon.png',180],['public/wg-logo-mark.png',192]]){
    const info=png(name);assert.deepEqual([info.width,info.height],[size,size],name);
    assert.ok(info.bytes<130*1024,name+' bleibt klein: '+info.bytes);
  }
  const pdf=png('assets/brand/logo-pdf.png');
  assert.equal(pdf.width,720);assert.ok(Math.abs(pdf.width/pdf.height-2258/1079)<0.02,'Seitenverhältnis wie das Original');
  assert.equal(pdf.colorType,2,'Farbe bleibt (RGB), die Schrift hat im Original einen leichten Blaustich');
  assert.ok(pdf.bytes<260*1024,'PDF-Logo bleibt unter 260 KB: '+pdf.bytes);
  assert.ok(readFileSync(root('brand/make-assets.py'),'utf8').includes('474459a996ef1b5aba1d8eed7d5907275c6eda3867e7b07e01fd22cacdddfe48'),'der Generator prüft das Original');
});

test('Alle in den Manifesten genannten Symbole gibt es in der genannten Größe',()=>{
  for(const manifest of ['manifest.webmanifest','panel.webmanifest','kunde.webmanifest']){
    for(const icon of JSON.parse(readFileSync(root('public/'+manifest),'utf8')).icons){
      const info=png('public'+icon.src);assert.equal(icon.sizes,info.width+'x'+info.height,manifest+' '+icon.src);
    }
  }
});

test('Der Slogan im PDF-Kopf steht exakt „No Compromise. Only Results.“',async()=>{
  const {BRAND}=await import('../server/pdf-layout.mjs');
  assert.equal(BRAND.slogan,'No Compromise. Only Results.');
});

test('Anmelde-, Fehler- und Chat-Seiten zeigen das volle Logo, nicht nur die kleine Marke',()=>{
  const rule=surface.match(/\.appoff>\.brandmark\{[^}]*\}/)?.[0]??'';
  assert.match(rule,/wg-logo-auto\.png/,'volles Logo');
  assert.match(rule,/var\(--logo-ground\)/,'Grund aus dem Token');
  assert.doesNotMatch(rule,/#[0-9a-f]{3,8}\b|!important|aspect-ratio/i,'keine festen Farben, kein !important, kein aspect-ratio');
  assert.match(rule,/(?:^|[;{])height:\d+px/,'ganze Pixelhöhe');
  assert.match(rule,/padding:\d+px/,'innen Luft, die Schrift des Originals stößt sonst an den Rand der Kachel');
  assert.match(rule,/background-origin:content-box/,'das Logo liegt im Innenraum, der Grund füllt die ganze Kachel');
  const markup=readFileSync(root('server/auth.mjs'),'utf8')+readFileSync(root('public/kunde-chat.js'),'utf8')+readFileSync(root('public/app.js'),'utf8');
  assert.ok((markup.match(/<main class="appoff card"><span class="brandmark">WG<\/span>|<div class="appoff card"><span class="brandmark">WG<\/span>|<main class="appoff card chat-gate"><span class="brandmark">WG<\/span>/g)??[]).length>=3,'Login, Fehlerseite und Chat-Sperre nutzen die Marke als direktes Kind');
});
