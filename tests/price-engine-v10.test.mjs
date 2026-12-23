// Preis-Engine V10: Kontrollbeispiele, Rundung und Sonderfälle aus docs/panel-zentrale/faktenblatt.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import {FACTOR_PERCENT_RANGE,PRICE_MODEL_V10,quoteV10,roundToNine,validatePriceModel} from '../src/price-engine-v10.mjs';

const quote=(input,model)=>quoteV10(input,model);
const euro=input=>quote(input).totalEur;
const copy=()=>structuredClone(PRICE_MODEL_V10);

test('Kontrollbeispiele 1–5, 8–10 aus dem Faktenblatt stimmen exakt',()=>{
  assert.equal(euro({package:'classic',vehicleClass:'kompakt'}),169,'1 Kompakt leicht Classic');
  assert.equal(euro({package:'classic',vehicleClass:'kompakt',innen:'mittel'}),229,'2 Innen mittel Classic');
  assert.equal(euro({package:'classic',vehicleClass:'kompakt',aussen:'mittel'}),199,'3 Außen mittel Classic');
  const suv=quote({package:'signature',vehicleClass:'mittelklasse',innen:'mittel',aussen:'mittel',lack:'mittel'});
  assert.equal(suv.rawCents,65375,'4 Rohwert 653,75 €');
  assert.equal(suv.totalEur,649,'4 SUV mittel Signature Lack mittel');
  assert.equal(euro({package:'ceramic',vehicleClass:'kompakt'}),899,'5 Kompakt leicht Ceramic');
  for(const area of ['innen','aussen','lack']){
    const transporter=quote({package:'ceramic',vehicleClass:'van_transporter',[area]:'stark'});
    assert.equal(transporter.status,'inspection','8 Transporter Ceramic stark ('+area+')');
    assert.equal(transporter.totalEur,null);
  }
  // Gegenprüfung Grok 22.12.2026: Ein Extra auf „stark“ ist auch starke Verschmutzung (Transporter + Ceramic: Preis nach Prüfung).
  for(const extra of ['tierhaare','geruch','dachhimmel']){
    const transporter=quote({package:'ceramic',vehicleClass:'van_transporter',extras:{[extra]:'stark'}});
    assert.equal(transporter.status,'inspection','8b Transporter Ceramic '+extra+' stark');
    assert.equal(transporter.totalEur,null);
    assert.equal(quote({package:'ceramic',vehicleClass:'kompakt',extras:{[extra]:'stark'}}).status,'price','8b nur Transporter');
  }
  assert.equal(quote({package:'ceramic',vehicleClass:'van_transporter',extras:{tierhaare:'mittel'}}).status,'price','8b mittel bleibt Preis');
  assert.equal(quote({package:'signature',vehicleClass:'van_transporter',extras:{tierhaare:'stark'}}).status,'price','8b nur Ceramic');
  assert.equal(euro({package:'leasing',vehicleClass:'kompakt',innen:'mittel',aussen:'mittel'}),439,'9 Leasing Kompakt mittel');
  for(const vehicleClass of ['luxus','oldtimer']){
    const result=quote({package:'classic',vehicleClass});
    assert.equal(result.status,'inspection','10 '+vehicleClass);
    assert.equal(result.totalEur,null);
    assert.equal(result.lines.length,0,'kein Teilpreis sichtbar');
  }
});

test('Rundung: nächstgelegene Endziffer 9, Gleichstand nach oben, Anker bleiben exakt',()=>{
  assert.equal(roundToNine(65375),649);
  assert.equal(roundToNine(54125),539);
  assert.equal(roundToNine(65400),659,'654 liegt genau zwischen 649 und 659');
  assert.equal(roundToNine(64400),649,'644 liegt genau zwischen 639 und 649');
  assert.equal(roundToNine(65399),649);
  for(const anchor of [169,349,379,899])assert.equal(roundToNine(anchor*100),anchor);
  assert.equal(roundToNine(35495),359,'354,95 €');
  assert.throws(()=>roundToNine(12.5),/ganze Cent/);
});

test('Kundenpreis hat nie Cent und endet immer auf 9',()=>{
  const classes=['kleinwagen','kompakt','mittelklasse','van_transporter'],stages=['leicht','mittel','stark'];
  for(const pkg of ['classic','signature','ceramic','leasing'])for(const vehicleClass of classes)for(const innen of stages)for(const aussen of stages){
    const lack=PRICE_MODEL_V10.packages[pkg].lackSurcharge?'mittel':undefined;
    const result=quote({package:pkg,vehicleClass,innen,aussen,lack,extras:{tierhaare:'mittel',geruch:'deutlich'}});
    if(result.status==='inspection')continue;
    assert.ok(Number.isInteger(result.totalEur),pkg+' '+vehicleClass);
    assert.equal(result.totalEur%10,9,pkg+' '+vehicleClass+' '+innen+'/'+aussen+' = '+result.totalEur);
  }
});

test('Innenaufschlag vor dem Faktor, Außen und Extras ohne Faktor',()=>{
  assert.equal(euro({package:'classic',vehicleClass:'mittelklasse',innen:'mittel'}),289,'(169 + 60) × 1,25 = 286,25');
  assert.equal(euro({package:'classic',vehicleClass:'mittelklasse',aussen:'mittel'}),239,'169 × 1,25 + 30 = 241,25');
  assert.equal(euro({package:'classic',vehicleClass:'mittelklasse',extras:{tierhaare:'mittel'}}),269,'169 × 1,25 + 60 = 271,25');
  assert.equal(euro({package:'classic',vehicleClass:'van_transporter'}),259,'169 × 1,55 = 261,95');
  assert.equal(euro({package:'classic',vehicleClass:'kleinwagen'}),euro({package:'classic',vehicleClass:'kompakt'}),'Kleinwagen 1,00');
});

test('Leasing ist ein eigener Wert und hängt nicht an Signature',()=>{
  assert.equal(PRICE_MODEL_V10.packages.leasing.basePriceEur,349);
  assert.equal(PRICE_MODEL_V10.packages.leasing.listedAsFrom,true,'Anzeige „ab 349 €“');
  const signatureUp=copy();signatureUp.packages.signature.basePriceEur=999;
  assert.equal(quote({package:'leasing',vehicleClass:'kompakt'},signatureUp).totalEur,349,'Signature-Änderung zieht Leasing nicht mit');
  const leasingUp=copy();leasingUp.packages.leasing.basePriceEur=369;
  assert.equal(quote({package:'leasing',vehicleClass:'kompakt'},leasingUp).totalEur,369);
  assert.equal(quote({package:'signature',vehicleClass:'kompakt'},leasingUp).totalEur,379,'Leasing-Änderung zieht Signature nicht mit');
  assert.throws(()=>quote({package:'leasing',vehicleClass:'kompakt',lack:'mittel'}),/Lackaufschlag/,'kein Lackaufschlag bei Leasing');
  assert.throws(()=>quote({package:'classic',vehicleClass:'kompakt',lack:'stark'}),/Lackaufschlag/,'kein Lackaufschlag bei Classic');
});

test('Polymer +30 € nur bei Classic und Signature und nur als Differenz',()=>{
  assert.equal(euro({package:'classic',vehicleClass:'kompakt',extras:{polymer:true}}),199);
  assert.equal(euro({package:'signature',vehicleClass:'kompakt',extras:{polymer:true}}),409);
  const withPolymer=quote({package:'classic',vehicleClass:'mittelklasse',extras:{polymer:true}});
  const without=quote({package:'classic',vehicleClass:'mittelklasse'});
  assert.equal(withPolymer.rawCents-without.rawCents,3000,'Schutzwechsel: nur die Differenz, ohne Faktor');
  const line=withPolymer.lines.find(entry=>entry.key==='polymer');
  assert.equal(line.amountCents,3000);
  assert.equal(line.kind,'schutzwechsel');
  assert.throws(()=>quote({package:'ceramic',vehicleClass:'kompakt',extras:{polymer:true}}),/nicht verfügbar/);
  assert.throws(()=>quote({package:'leasing',vehicleClass:'kompakt',extras:{polymer:true}}),/nicht verfügbar/);
  const cheaper=copy();cheaper.extras.polymer.priceEur=20;
  assert.equal(quote({package:'classic',vehicleClass:'kompakt',extras:{polymer:true}},cheaper).totalEur,189,'Betrag kommt aus den Daten');
});

test('Extras: Stufenpreise, Inklusivleistungen und Ceramic-Zusätze',()=>{
  assert.equal(euro({package:'classic',vehicleClass:'kompakt',extras:{geruch:'leicht'}}),169,'Geruch leicht 0 €');
  assert.equal(euro({package:'classic',vehicleClass:'kompakt',extras:{geruch:'deutlich'}}),219,'Geruch deutlich 50 €');
  assert.equal(euro({package:'classic',vehicleClass:'kompakt',extras:{geruch:'stark'}}),269,'Geruch stark 99 € = 268');
  assert.equal(euro({package:'classic',vehicleClass:'kompakt',extras:{dachhimmel:'leicht'}}),169,'Dachhimmel Standard 0 €, in der Innenreinigung dabei');
  assert.equal(euro({package:'classic',vehicleClass:'kompakt',extras:{dachhimmel:'flecken'}}),209,'Dachhimmel Flecken 39 € = 208');
  assert.equal(euro({package:'classic',vehicleClass:'kompakt',extras:{lederpflege:true}}),319,'Lederpflege 149 € = 318');
  const ceramicLeather=quote({package:'ceramic',vehicleClass:'kompakt',extras:{lederpflege:true}});
  assert.equal(ceramicLeather.totalEur,899,'Lederpflege in Ceramic enthalten, keine Doppelberechnung');
  assert.equal(ceramicLeather.lines.find(entry=>entry.key==='lederpflege').included,true);
  assert.equal(euro({package:'ceramic',vehicleClass:'kompakt',extras:{politur_dreistufig:true}}),1149,'899 + 250');
  assert.throws(()=>quote({package:'signature',vehicleClass:'kompakt',extras:{politur_dreistufig:true}}),/nicht verfügbar/);
  assert.throws(()=>quote({package:'classic',vehicleClass:'kompakt',extras:{felgen_ceramic:true}}),/nicht verfügbar/);
  const rims=quote({package:'ceramic',vehicleClass:'kompakt',extras:{felgen_ceramic:true}});
  assert.equal(rims.totalEur,1019,'899 + ab 119 = 1018');
  assert.equal(rims.fromPrice,true,'„ab“-Preis wird gekennzeichnet');
});

test('„Stark“ ist Richtwert, Dachhimmel stark ist ab-Preis, Alcantara plus Dachhimmel ist Höchstbetrag',()=>{
  const light=quote({package:'classic',vehicleClass:'kompakt'});
  assert.equal(light.guideValue,false);
  assert.deepEqual(light.notes,[]);
  for(const input of [{innen:'stark'},{aussen:'stark'},{extras:{tierhaare:'stark'}},{extras:{geruch:'stark'}}]){
    const result=quote({package:'classic',vehicleClass:'kompakt',...input});
    assert.equal(result.guideValue,true,JSON.stringify(input));
    assert.ok(result.notes.includes('Richtwert – verbindlicher Preis nach Prüfung des Fahrzeugs.'));
  }
  const roof=quote({package:'classic',vehicleClass:'kompakt',extras:{dachhimmel:'stark'}});
  assert.equal(roof.totalEur,249,'169 + ab 79 = 248');
  assert.equal(roof.fromPrice,true);
  assert.equal(roof.guideValue,true);
  const both=quote({package:'classic',vehicleClass:'kompakt',extras:{dachhimmel:'flecken',alcantara:true}});
  assert.equal(both.maxAmount,true);
  // Gegenprüfung 22.12.2026 (Faktenblatt 2.5): derselbe Arbeitsgang an derselben Fläche nur einmal, der höhere Betrag zählt.
  assert.equal(both.totalEur,269,'169 + max(39, 99) = 268');
  assert.deepEqual(both.lines.filter(line=>line.maxAmount).map(line=>[line.key,line.amountCents]),[['dachhimmel',0]]);
  assert.ok(both.notes.some(note=>note.includes('Höchstbetrag')));
  const dearRoof=copy();dearRoof.extras.dachhimmel.stages.stark=139;
  const roofHigher=quote({package:'classic',vehicleClass:'kompakt',extras:{dachhimmel:'stark',alcantara:true}},dearRoof);
  assert.equal(roofHigher.totalEur,309,'169 + max(139, 99) = 308');
  assert.deepEqual(roofHigher.lines.filter(line=>line.maxAmount).map(line=>line.key),['alcantara']);
});

test('Transporter: kein Preis nur bei Ceramic mit starker Stufe, sonst Richtwert',()=>{
  const signature=quote({package:'signature',vehicleClass:'van_transporter',innen:'stark',aussen:'stark',lack:'stark'});
  assert.equal(signature.status,'price');
  assert.equal(signature.rawCents,103445,'(379 + 140) × 1,55 + 80 + 150');
  assert.equal(signature.totalEur,1039);
  assert.equal(signature.guideValue,true);
  assert.equal(quote({package:'ceramic',vehicleClass:'van_transporter',innen:'mittel'}).status,'price');
  // L1 geändert (Gegenprüfung Grok 22.12.2026): Ein Extra auf „stark“ zählt mit. Lieber kein Preis als ein falscher.
  assert.equal(quote({package:'ceramic',vehicleClass:'van_transporter',extras:{tierhaare:'stark'}}).status,'inspection','Regel gilt auch für Extras auf „stark“');
});

test('Sitzflecken und Innenraum zählen nur einmal mit der höheren Stufe',()=>{
  assert.equal(euro({package:'classic',vehicleClass:'kompakt',innen:'mittel',sitzflecken:'stark'}),309,'169 + 140');
  assert.equal(euro({package:'classic',vehicleClass:'kompakt',innen:'stark',sitzflecken:'mittel'}),309);
  assert.equal(euro({package:'classic',vehicleClass:'kompakt',sitzflecken:'mittel'}),229);
});

test('Ungültige Eingaben werden abgelehnt statt geraten',()=>{
  assert.throws(()=>quote({package:'gold',vehicleClass:'kompakt'}),/Unbekanntes Paket/);
  assert.throws(()=>quote({package:'classic',vehicleClass:'lkw'}),/Unbekannte Fahrzeugklasse/);
  assert.throws(()=>quote({package:'classic',vehicleClass:'kompakt',innen:'extrem'}),/Unbekannte Stufe/);
  assert.throws(()=>quote({package:'classic',vehicleClass:'kompakt',extras:{geruch:'mittel'}}),/Unbekannte Stufe/);
  assert.throws(()=>quote({package:'classic',vehicleClass:'kompakt',extras:{glitzer:true}}),/Unbekanntes Extra/);
  assert.throws(()=>quote({package:'classic',vehicleClass:'kompakt',extras:{tierhaare:true}}),/Stufe/);
});

test('Preismodell ist geprüft, unveränderlich und ohne Dauer-Auswahlregel',()=>{
  assert.equal(validatePriceModel(PRICE_MODEL_V10),PRICE_MODEL_V10);
  assert.ok(Object.isFrozen(PRICE_MODEL_V10.packages.leasing));
  assert.throws(()=>{PRICE_MODEL_V10.packages.signature.basePriceEur=1;},TypeError);
  const broken=copy();broken.packages.classic.basePriceEur=169.5;
  assert.throws(()=>validatePriceModel(broken),/ganze Euro/);
  const negative=copy();negative.surcharges.innen.mittel=-1;
  assert.throws(()=>validatePriceModel(negative),/ganze Euro/);
  assert.equal(PRICE_MODEL_V10.packages.leasing.durations,null,'Dauer Leasing offen (O1)');
  assert.equal(quote({package:'classic',vehicleClass:'kompakt'}).duration,undefined,'keine Dauer-Auswahl ohne Lars (O2)');
});

test('Leasing ist als „ab“-Preis gelistet und der Kundenpreis trägt das „ab“ (F7)',()=>{
  const leasing=quote({package:'leasing',vehicleClass:'kompakt'});
  assert.equal(leasing.totalEur,349);
  assert.equal(leasing.fromPrice,true);
  assert.ok(leasing.notes.includes('Ab-Preis – genauer Betrag nach Prüfung.'));
  assert.equal(quote({package:'ceramic',vehicleClass:'kompakt'}).fromPrice,false,'Ceramic ohne „ab“ bis zur Klärung (O8)');
});

test('Validierung: Verweise, Stufen, Regelarten, Faktor-Grenzen und unbekannte Felder',()=>{
  const cases=[
    [model=>{model.extras.felgen_ceramic.onlyFor=['gold'];},/unbekannter Verweis „gold“/],
    [model=>{model.extras.lederpflege.includedIn=['ceramic','ceramic'];},/doppelter Verweis/],
    [model=>{model.noPriceRules[0].package='gold';},/unbekanntes Paket/],
    [model=>{model.noPriceRules[0].vehicleClass='bus';},/unbekannte Fahrzeugklasse/],
    [model=>{model.noPriceRules[0].conditionStage='leicht';},/unbekannte Stufe/],
    [model=>{model.surcharges.innen.extrem=200;},/unbekanntes Feld „extrem“/],
    [model=>{model.surcharges.dach={mittel:1,stark:2};},/unbekanntes Feld „dach“/],
    [model=>{model.extras.tierhaare.guideStages=['extrem'];},/unbekannter Verweis/],
    [model=>{model.extras.polymer.kind='rabatt';},/unbekannte Regelart/],
    [model=>{model.extras.alcantara.stages={leicht:1};},/Stufen und Einzelpreis/],
    [model=>{model.vehicleClasses.kompakt.factorPercent=49;},/von 50 bis 300/],
    [model=>{model.vehicleClasses.van_transporter.factorPercent=301;},/von 50 bis 300/],
    [model=>{model.vehicleClasses.luxus.factorPercent=200;},/keinen Faktor/],
    [model=>{model.packages.classic.durations.extrem='ca. 9 Std.';},/unbekannte Stufe/],
    [model=>{model.packages.classic.listedAsFrom='ja';},/ja oder nein/],
    [model=>{model.packages.classic.rabatt=10;},/unbekanntes Feld „rabatt“/],
    [model=>{model.maxAmountGroups=[['alcantara']];},/mindestens zwei/],
    [model=>{model.maxAmountGroups=[['alcantara','glitzer']];},/unbekannter Verweis/],
    [model=>{model.packages.classic.basePriceEur=100001;},/ganze Euro/]
  ];
  for(const [change,pattern] of cases){const model=copy();change(model);assert.throws(()=>validatePriceModel(model),pattern,String(change));}
  assert.equal(FACTOR_PERCENT_RANGE[0],50);assert.equal(FACTOR_PERCENT_RANGE[1],300);
});
