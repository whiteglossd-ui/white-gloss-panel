// Preis-Engine V10: Kontrollbeispiele, Rundung und Sonderfälle aus docs/panel-zentrale/faktenblatt.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EXTREME_STAGE,FACTOR_PERCENT_RANGE,PRICE_MODEL_V10,quoteV10,roundToNine,validatePriceModel} from '../src/price-engine-v10.mjs';

const quote=(input,model)=>quoteV10(input,model);
const euro=input=>quote(input).totalEur;
const copy=()=>structuredClone(PRICE_MODEL_V10);

const PAKETE=['classic','signature','ceramic','high_end'];
/** Preis-Matrix (Lars, 24.12.2026, 02:04 und 02:11 Uhr). null = persönliche Begutachtung. „stark“ mit Tierhaaren, Geruch und Dachhimmel stark. */
const MATRIX={
  kompakt:{leicht:[169,379,599,1199],mittel:[259,379,659,1199],stark:[579,749,999,1199]},
  mittelklasse:{leicht:[209,469,749,1499],mittel:[299,469,809,1499],stark:[619,839,1149,1499]},
  van_transporter:{leicht:[259,589,929,1859],mittel:[349,589,989,1859],stark:[669,959,null,null]}
};
const matrixInput=(pkg,vehicleClass,stage)=>({package:pkg,vehicleClass,innen:stage,aussen:stage,lack:PRICE_MODEL_V10.packages[pkg].lackSurcharge?stage:'leicht',
  extras:stage==='stark'?{tierhaare:'stark',geruch:'stark',dachhimmel:'stark'}:{}});

test('Preis-Matrix: jeder Wert exakt, je Fahrzeug, Zustand und Paket',()=>{
  for(const [vehicleClass,rows] of Object.entries(MATRIX))for(const [stage,prices] of Object.entries(rows))PAKETE.forEach((pkg,index)=>{
    const result=quote(matrixInput(pkg,vehicleClass,stage));
    assert.equal(result.totalEur,prices[index],[vehicleClass,stage,pkg].join(' '));
    assert.equal(result.status,prices[index]===null?'inspection':'price');
    if(prices[index]===null)assert.deepEqual(result.lines,[],'kein Teilpreis sichtbar');
  });
});

test('Luxus, Oldtimer und katastrophaler Zustand: nie ein Festpreis, in keinem Paket',()=>{
  for(const pkg of PAKETE){
    for(const vehicleClass of ['luxus','oldtimer'])assert.equal(quote({package:pkg,vehicleClass}).totalEur,null,vehicleClass+' '+pkg);
    for(const area of ['innen','aussen','lack','sitzflecken'])assert.equal(quote({package:pkg,vehicleClass:'kompakt',[area]:EXTREME_STAGE}).status,'inspection',area+' '+pkg);
  }
});

test('Reihenfolge: Classic ist immer günstiger als Signature, Signature als Ceramic, Ceramic als High End, jeder Endpreis endet auf 9',()=>{
  const stages=['leicht','mittel','stark'],klein=['keine','leicht','mittel','stark'],geruch=['keine','deutlich','stark'],dach=['keine','leicht','flecken','stark'];
  let geprueft=0;
  for(const vehicleClass of ['kleinwagen','kompakt','mittelklasse','van_transporter'])for(const innen of stages)for(const aussen of stages)for(const lack of stages)
    for(const t of klein)for(const g of geruch)for(const d of dach){
      const extras=Object.fromEntries([['tierhaare',t],['geruch',g],['dachhimmel',d]].filter(([,stage])=>stage!=='keine'));
      const prices=PAKETE.map(pkg=>quote({package:pkg,vehicleClass,innen,aussen,lack:PRICE_MODEL_V10.packages[pkg].lackSurcharge?lack:'leicht',extras})).map(result=>{
        if(result.totalEur!==null){
          assert.ok(Number.isInteger(result.totalEur)&&result.totalEur%10===9,String(result.totalEur));
          assert.equal(result.customerLines.reduce((sum,line)=>sum+line.eur,0),result.totalEur,'Zeilen ergeben genau den Preis');
        }
        return result.totalEur;}).filter(price=>price!==null);
      for(let index=1;index<prices.length;index++)assert.ok(prices[index]>prices[index-1],[vehicleClass,innen,aussen,lack,t,g,d,prices].join(' '));
      geprueft++;
    }
  assert.equal(geprueft,4*27*48);
});

test('Höchstbetrag: Tierhaare, Geruch und Dachhimmel kosten zusammen höchstens 190 €, darunter der genaue Betrag',()=>{
  const all=quote({package:'classic',vehicleClass:'kompakt',extras:{tierhaare:'stark',geruch:'stark',dachhimmel:'stark'}});
  assert.equal(all.totalEur,359,'169 + 190');
  assert.deepEqual(all.customerLines.filter(line=>line.eur<0).map(line=>[line.label,line.eur]),[['Tierhaare, Geruch und Dachhimmel zusammen: höchstens 190 €',-150]]);
  assert.equal(euro({package:'classic',vehicleClass:'kompakt',extras:{tierhaare:'mittel',geruch:'deutlich'}}),279,'60 + 50 bleibt unter dem Höchstbetrag');
  const other=copy();other.bundles[0].maxEur=150;
  assert.equal(quote({package:'classic',vehicleClass:'kompakt',extras:{tierhaare:'stark',geruch:'stark'}},other).totalEur,319,'Betrag kommt aus den Daten');
});

test('High End berechnet nichts doppelt: Zustand und enthaltene Zusätze kosten 0 €',()=>{
  const extras=Object.fromEntries(Object.entries(PRICE_MODEL_V10.extras).filter(([,extra])=>extra.includedIn?.includes('high_end')).map(([key,extra])=>[key,extra.stages?Object.keys(extra.stages).at(-1):true]));
  assert.ok(Object.keys(extras).length>=10);
  const result=quote({package:'high_end',vehicleClass:'kompakt',innen:'stark',aussen:'stark',lack:'stark',extras});
  assert.equal(result.totalEur,1199);
  for(const line of result.customerLines.slice(1))assert.deepEqual([line.eur,line.included],[0,true],line.label);
});

test('Rundung: nächstgelegene Endziffer 9, Gleichstand nach oben, Anker bleiben exakt',()=>{
  assert.equal(roundToNine(65375),649);
  assert.equal(roundToNine(54125),539);
  assert.equal(roundToNine(65400),659,'654 liegt genau zwischen 649 und 659');
  assert.equal(roundToNine(64400),649,'644 liegt genau zwischen 639 und 649');
  assert.equal(roundToNine(65399),649);
  for(const anchor of [169,379,599,1199])assert.equal(roundToNine(anchor*100),anchor);
  assert.equal(roundToNine(35495),359,'354,95 €');
  assert.throws(()=>roundToNine(12.5),/ganze Cent/);
});

test('Größenfaktor nur auf den Paketpreis, Aufschläge und Zusätze ohne Faktor',()=>{
  assert.equal(euro({package:'classic',vehicleClass:'mittelklasse',innen:'mittel'}),269,'209 + 60');
  assert.equal(euro({package:'classic',vehicleClass:'mittelklasse',aussen:'mittel'}),239,'209 + 30');
  assert.equal(euro({package:'classic',vehicleClass:'mittelklasse',extras:{tierhaare:'mittel'}}),269,'209 + 60');
  assert.equal(euro({package:'classic',vehicleClass:'van_transporter'}),259,'169 × 1,55 = 261,95');
  assert.equal(euro({package:'classic',vehicleClass:'kleinwagen'}),euro({package:'classic',vehicleClass:'kompakt'}),'Kleinwagen 1,00');
  assert.throws(()=>quote({package:'classic',vehicleClass:'kompakt',lack:'stark'}),/Lackaufschlag/,'kein Lackaufschlag bei Classic');
});

test('Kein eigenes Leasing-Paket: Leasing läuft über Signature (Lars, 24.12.2026, 02:12 Uhr)',()=>{
  assert.equal(Object.hasOwn(PRICE_MODEL_V10.packages,'leasing'),false);
  assert.throws(()=>quote({package:'leasing',vehicleClass:'kompakt'}),/Unbekanntes Paket/);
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
  assert.throws(()=>quote({package:'high_end',vehicleClass:'kompakt',extras:{polymer:true}}),/nicht verfügbar/);
  const cheaper=copy();cheaper.extras.polymer.priceEur=20;
  assert.equal(quote({package:'classic',vehicleClass:'kompakt',extras:{polymer:true}},cheaper).totalEur,189,'Betrag kommt aus den Daten');
});

test('Extras: Stufenpreise, Inklusivleistungen und Ceramic-Zusätze',()=>{
  const classic=extras=>euro({package:'classic',vehicleClass:'kompakt',extras});
  assert.equal(classic({geruch:'leicht'}),169,'Geruch leicht 0 €');
  assert.equal(classic({geruch:'deutlich'}),219,'Geruch deutlich 50 €');
  assert.equal(classic({geruch:'stark'}),269,'Geruch stark 100 €');
  assert.equal(classic({dachhimmel:'standard'}),169,'Dachhimmel Standard 0 €, in der Innenreinigung dabei');
  assert.equal(classic({dachhimmel:'leicht'}),169,'Dachhimmel leicht 0 €');
  assert.equal(classic({dachhimmel:'flecken'}),249,'Dachhimmel Flecken 80 €');
  assert.equal(classic({lederpflege:true}),319,'Lederpflege ab 150 €');
  assert.equal(classic({kunststoffpflege:true}),209);
  assert.equal(euro({package:'signature',vehicleClass:'kompakt',extras:{kunststoffpflege:true}}),379,'in Signature enthalten');
  // Lars, 24.12.2026: Lederpflege, Glas- und Felgenversiegelung sind bei Ceramic nicht enthalten.
  assert.equal(euro({package:'ceramic',vehicleClass:'kompakt',extras:{lederpflege:true}}),749);
  assert.equal(euro({package:'ceramic',vehicleClass:'kompakt',extras:{glas:'front'}}),659);
  const rims=quote({package:'ceramic',vehicleClass:'kompakt',extras:{felgen_ceramic:true}});
  assert.equal(rims.totalEur,719,'599 + ab 120');
  assert.equal(rims.fromPrice,true,'„ab“-Preis wird gekennzeichnet');
  assert.equal(euro({package:'ceramic',vehicleClass:'kompakt',extras:{politur_dreistufig:true}}),849,'599 + 250');
  assert.throws(()=>quote({package:'signature',vehicleClass:'kompakt',extras:{politur_dreistufig:true}}),/nicht verfügbar/);
});

test('Klavierlack: kein erfundener Betrag, nach Prüfung und nicht in der Summe',()=>{
  const result=quote({package:'signature',vehicleClass:'kompakt',extras:{klavierlack:true}});
  assert.equal(result.totalEur,379);
  assert.equal(result.customerLines.find(line=>line.key==='klavierlack').onRequest,true);
  assert.ok(result.notes.some(note=>note.includes('nur nach Prüfung')));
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
  assert.equal(roof.totalEur,309,'169 + ab 140');
  assert.equal(roof.fromPrice,true);
  assert.equal(roof.guideValue,true);
  const both=quote({package:'classic',vehicleClass:'kompakt',extras:{dachhimmel:'flecken',alcantara:true}});
  assert.equal(both.maxAmount,true);
  // Gegenprüfung 22.12.2026 (Faktenblatt 2.5): derselbe Arbeitsgang an derselben Fläche nur einmal, der höhere Betrag zählt.
  assert.equal(both.totalEur,269,'169 + max(80, 100)');
  assert.deepEqual(both.lines.filter(line=>line.maxAmount).map(line=>[line.key,line.amountCents]),[['dachhimmel',0]]);
  assert.ok(both.notes.some(note=>note.includes('Höchstbetrag')));
  const dearRoof=copy();dearRoof.extras.dachhimmel.stages.stark=180;
  const roofHigher=quote({package:'classic',vehicleClass:'kompakt',extras:{dachhimmel:'stark',alcantara:true}},dearRoof);
  assert.equal(roofHigher.totalEur,349,'169 + max(180, 100)');
  assert.deepEqual(roofHigher.lines.filter(line=>line.maxAmount).map(line=>line.key),['alcantara']);
});

test('Transporter: kein Preis nur bei Ceramic und High End mit starker Stufe, sonst Richtwert',()=>{
  const signature=quote({package:'signature',vehicleClass:'van_transporter',innen:'stark',aussen:'stark',lack:'stark'});
  assert.equal(signature.status,'price');
  assert.equal(signature.rawCents,76745,'379 × 1,55 + 60 + 50 + 70');
  assert.equal(signature.totalEur,769);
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
  assert.ok(Object.isFrozen(PRICE_MODEL_V10.packages.high_end));
  assert.throws(()=>{PRICE_MODEL_V10.packages.signature.basePriceEur=1;},TypeError);
  const broken=copy();broken.packages.classic.basePriceEur=169.5;
  assert.throws(()=>validatePriceModel(broken),/ganze Euro/);
  const negative=copy();negative.surcharges.innen.mittel=-1;
  assert.throws(()=>validatePriceModel(negative),/ganze Euro/);
  assert.equal(quote({package:'classic',vehicleClass:'kompakt'}).duration,undefined,'keine Dauer-Auswahl ohne Lars (O2)');
});

test('Ein Paket mit „ab“-Preis gibt das „ab“ an den Kundenpreis weiter',()=>{
  const from=copy();from.packages.signature.listedAsFrom=true;
  const result=quote({package:'signature',vehicleClass:'kompakt'},from);
  assert.equal(result.fromPrice,true);
  assert.ok(result.notes.includes('Ab-Preis – genauer Betrag nach Prüfung.'));
  assert.equal(quote({package:'signature',vehicleClass:'kompakt'}).fromPrice,false);
});

test('Validierung: Verweise, Stufen, Regelarten, Faktor-Grenzen und unbekannte Felder',()=>{
  const cases=[
    [model=>{model.extras.felgen_ceramic.onlyFor=['gold'];},/unbekannter Verweis „gold“/],
    [model=>{model.extras.lederpflege.includedIn=['high_end','high_end'];},/doppelter Verweis/],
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

test('Geringe Verschmutzung ist kein Zusatz: keine Zeile, kein Betrag, kein Hinweis; ein Betrag über 0 € bringt sie zurück',()=>{
  // Lars, 24.12.2026, 08:52 Uhr: „Wenig Tierhaare“ nicht auflisten, erst ab mittlerem Grad.
  const wenig={tierhaare:'leicht',geruch:'leicht',dachhimmel:'leicht'};
  for(const [name,total] of [['classic',169],['signature',379],['ceramic',599],['high_end',1199]]){
    const result=quote({package:name,vehicleClass:'kompakt',extras:wenig});
    assert.equal(result.totalEur,total,name);assert.deepEqual(result.customerLines.map(line=>line.key),['paket'],name+': auch nicht als „enthalten“');
  }
  const alcantara=quote({package:'classic',vehicleClass:'kompakt',extras:{alcantara:true,dachhimmel:'leicht'}});
  assert.equal(alcantara.totalEur,269);assert.equal(alcantara.maxAmount,false,'kein Hinweis auf eine Regel für etwas, das nicht dasteht');
  assert.deepEqual(quote({package:'classic',vehicleClass:'kompakt',extras:{tierhaare:'mittel'}}).customerLines.map(line=>[line.key,line.eur]),[['paket',169],['tierhaare',60]]);
  const eigenes=copy();eigenes.extras.tierhaare.stages.leicht=30;
  assert.deepEqual(quote({package:'classic',vehicleClass:'kompakt',extras:wenig},eigenes).customerLines.map(line=>[line.label,line.eur]),[['Classic',169],['Tierhaare leicht',30]],'im Panel einstellbar');
  // Die Regel „stark = persönlich ansehen“ zählt weiter, auch wenn die Stufe selbst nichts kostet.
  const frei=copy();frei.extras.tierhaare.stages.stark=0;
  assert.equal(quote({package:'ceramic',vehicleClass:'van_transporter',extras:{tierhaare:'stark'}},frei).status,'inspection');
});
