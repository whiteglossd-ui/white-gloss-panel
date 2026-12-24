import test from 'node:test';
import assert from 'node:assert/strict';
import {PRICE_MODEL_V10,quoteV10} from '../src/price-engine-v10.mjs';
import {BAUSTEINE,VOREINSTELLUNGEN,PFLICHT,passtZumMaterial,bausteinPreise,empfehle,ergaenze,kartenPreis,paketAbweichungen,pruefeBausteine,rechne as rechneBausteine,voreinstellung} from '../src/konfigurator-bausteine.mjs';
import {checkPublicText} from '../src/datenkern-inhalte.mjs';

const kopie=value=>JSON.parse(JSON.stringify(value));
const rechne=(fahrzeug,bausteine,zustand={},model=PRICE_MODEL_V10,liste=BAUSTEINE)=>rechneBausteine({fahrzeug,bausteine,...zustand},model,liste);
const reinigung=['innenreinigung','aussenwaesche']; // 89 + 39 = 128
const zusammen=q=>q.grundpreis.eur+q.bausteine.reduce((sum,line)=>sum+line.eur,0)+q.rundungEur;

test('Eingebaute Bausteine sind gültig, Texte bestehen den Faktenwächter und nennen keine Zeiten',()=>{
  assert.equal(pruefeBausteine(BAUSTEINE),BAUSTEINE);
  for(const item of BAUSTEINE)for(const [key,text] of [['label',item.label],['text',item.text],['tipp',item.tipp],...item.details.map(line=>['details',line]),...item.empfehlungen.map(regel=>['weil',regel.weil])]){
    assert.deepEqual(checkPublicText(text),[],item.id+' '+key);
    assert.doesNotMatch(text,/\d\s*(?:std|stunden?|minuten?|min\b|tage?\b|wochen?)|\bdauert\b|haltbar|monate/i,item.id+' '+key);
    // Standzeit nur bei Keramik, nur so wie Lars sie nennt, nie als Zusage.
    if(!item.id.startsWith('keramik'))assert.doesNotMatch(text.replace('Keramik 3–4 Jahre',''),/\d\s*jahr/i,item.id+' '+key);
    else if(key==='text')assert.match(text,/Standzeit bis zu (?:1 Jahr|4 Jahre), je nach Pflege\. Keine Garantie\./);
  }
});

/** Leasing und Ceramic in jeder Klasse und jeder Stufe gegen quoteV10. @returns {number} Fälle */
function gleichWieV10(model,liste=BAUSTEINE){
  const stufen=['leicht','mittel','stark'];let faelle=0;
  for(const paket of ['ceramic','leasing'])for(const fahrzeug of Object.keys(model.vehicleClasses))
    for(const innen of stufen)for(const aussen of stufen)for(const lack of model.packages[paket].lackSurcharge?stufen:['leicht']){
      const alt=quoteV10({package:paket,vehicleClass:fahrzeug,innen,aussen,lack,extras:{}},model);
      const neu=rechne(fahrzeug,voreinstellung(paket,[],model,liste),{innen,aussen,lack},model,liste),fall=[paket,fahrzeug,innen,aussen,lack].join(' ');
      assert.equal(neu.status,alt.status,fall);assert.equal(neu.totalEur,alt.totalEur,fall);assert.equal(neu.richtwert,alt.guideValue,fall);
      if(neu.status==='price'){assert.equal(zusammen(neu),neu.totalEur,fall);assert.equal(neu.ab,true,fall);}
      assert.equal(neu.paketKey,paket,fall);faelle++;
    }
  return faelle;
}
test('Leasing und Keramik mit Innenraum treffen den Paketpreis in jeder Klasse und jedem Zustand genau',()=>{
  assert.equal(gleichWieV10(PRICE_MODEL_V10),6*27+6*9);
});
test('Anker: Classic und Signature treffen die Bausteine ungefähr, die Abweichung ist bekannt',()=>{
  // 89 + 39 + 39 = 167 statt 169 · 89 + 60 + 89 + 129 = 367 statt 379
  assert.deepEqual(paketAbweichungen().map(x=>[x.paket,x.paketEur,x.summeEur]),[['classic',169,167],['signature',379,367]]);
  assert.equal(rechne('kompakt',VOREINSTELLUNGEN.classic).totalEur,169);
  assert.equal(rechne('kompakt',VOREINSTELLUNGEN.signature).totalEur,369);
});
test('Leasing folgt dem Paketpreis, die übrigen Bausteine haben ihren eigenen Preis',()=>{
  const model=kopie(PRICE_MODEL_V10);model.packages.leasing.basePriceEur=379;
  const preise=bausteinPreise(model);
  // 379 − 89 − 89 = 201
  assert.deepEqual(['aussenwaesche','aussen_intensiv','keramik','leasing'].map(id=>preise.get(id).eur),[39,89,899,201]);
  model.packages.leasing.basePriceEur=170;
  assert.throws(()=>pruefeBausteine(BAUSTEINE,model),/bleibt kein Betrag übrig/);
});

const auto=['kompakt','mittelklasse','van_transporter'];
const jeAuto=(wahl,zustand={})=>auto.map(fahrzeug=>rechne(fahrzeug,ergaenze(wahl),zustand).totalEur);
test('Kontrollbeispiele von Hand: Keramik nach Größe, Lack und Außen (Lars, 20:51 Uhr)',()=>{
  // 899 · 899 × 1,25 = 1123,75 · 899 × 1,55 = 1393,45
  assert.deepEqual(jeAuto(['keramik']),[899,1119,1389]);
  // 649 · 811,25 · 1005,95 → 1009. Lars nennt 999, unsere Rundung nimmt die nächste 9 (dem Betreiber gemeldet).
  assert.deepEqual(jeAuto(['keramik_1']),[649,809,1009]);
  const kompakt=(id,zustand)=>rechne('kompakt',ergaenze([id]),zustand).rawCents/100;
  assert.deepEqual([{lack:'mittel'},{lack:'stark'},{aussen:'mittel'},{aussen:'stark'},{lack:'stark',aussen:'stark'}].map(z=>kompakt('keramik_1',z)),[724,799,679,729,879]);
  assert.deepEqual([{lack:'mittel'},{lack:'stark'},{aussen:'mittel'},{aussen:'stark'}].map(z=>kompakt('keramik',z)),[974,1049,929,979]);
  const stark=rechne('kompakt',ergaenze(['keramik_1']),{lack:'stark'});
  assert.equal(stark.richtwert,true);assert.equal(stark.grundpreis.zeilen.find(line=>line.key==='zustand:lack').label,'Zustand Lack, 3-Stufen-Politur');
  for(const id of ['keramik','keramik_1'])for(const zustand of [{lack:'stark'},{aussen:'stark'}])assert.equal(rechne('van_transporter',ergaenze([id]),zustand).status,'inspection');
});
test('Preisliste von Lars, 24.12.2026, 01:15 Uhr: jede Karte zeigt genau seinen Betrag',()=>{
  const karte=(id,stufe=null)=>{const {eur,ab}=kartenPreis(id,{fahrzeug:'kompakt',stufe});return (ab?'ab ':'')+eur;};
  assert.deepEqual(Object.fromEntries(['innenreinigung','innen_intensiv','lederpflege','lederfarbe','aussenwaesche','aussen_intensiv','politur_einstufig','keramik_1','keramik'].map(id=>[id,karte(id)])),
    {innenreinigung:'89',innen_intensiv:'60',lederpflege:'ab 149',lederfarbe:'ab 99',aussenwaesche:'39',aussen_intensiv:'89',politur_einstufig:'129',keramik_1:'ab 649',keramik:'ab 899'});
  assert.deepEqual(['leicht','deutlich','stark'].map(stufe=>karte('geruch',stufe)),['0','50','99']);
  assert.deepEqual(['leicht','mittel','stark'].map(stufe=>karte('tierhaare',stufe)),['30','60','99']);
  assert.deepEqual(['keramik_1','keramik'].map(id=>BAUSTEINE.find(item=>item.id===id).label),['Keramik bis zu 1 Jahr','Keramik 3–4 Jahre']);
  // Leder-Pflege und Leder-Farbe sind bei Ledersitzen zwei eigene Karten, bei anderen Bezügen keine.
  for(const id of ['lederpflege','lederfarbe'])assert.deepEqual(['stoff','leder','alcantara'].map(material=>passtZumMaterial(BAUSTEINE.find(item=>item.id===id),material)),[false,true,false]);
});
test('Kontrollbeispiele von Hand: Außen in Stufen, Politur auf Intensiv (Lars, 20:55 Uhr)',()=>{
  // 39 · 48,75 · 60,45 und 89 · 111,25 · 137,95
  assert.deepEqual(jeAuto(['aussenwaesche']),[39,49,59]);assert.deepEqual(jeAuto(['aussen_intensiv']),[89,109,139]);
  // 89 + 129 = 218 und 89 + 249 = 338
  assert.equal(rechne('kompakt',ergaenze(['politur_einstufig'])).rawCents,21800);assert.equal(rechne('kompakt',ergaenze(['politur_mehrstufig'])).rawCents,33800);
  // SUV, Lack und Außen mittel: 218 × 1,25 + 75 + 30 = 377,50 → 379
  assert.equal(rechne('mittelklasse',ergaenze(['politur_einstufig']),{lack:'mittel',aussen:'mittel',felgen:'mittel'}).totalEur,379);
  assert.equal(rechne('kompakt',ergaenze(['politur_mehrstufig']),{lack:'stark'}).richtwert,true);
  assert.equal(rechne('kompakt',ergaenze(['politur_mehrstufig'])).richtwert,false);
});
test('Kontrollbeispiele von Hand: Innenraum mit Größenfaktor (Lars, 20:51 bis 20:56 Uhr)',()=>{
  // 89 · 111,25 · 137,95
  assert.deepEqual(jeAuto(['innenreinigung']),[89,109,139]);
  // Innen stark einzeln: 89 + 140 = 229. SUV: 229 × 1,25 = 286,25
  assert.deepEqual(jeAuto(['innenreinigung'],{innen:'stark'}).slice(0,2),[229,289]);
  // Intensiv: 89 + 60 = 149. Kunststoff: 89 + 39 = 128
  assert.equal(rechne('kompakt',ergaenze(['innen_intensiv'])).totalEur,149);assert.equal(rechne('kompakt',ergaenze(['kunststoffpflege'])).rawCents,12800);
  // Dachhimmel Standard 0, Flecken 39, stark ab 79 als Richtwert
  const dach=stufe=>rechne('kompakt',['innenreinigung','dachhimmel'],{dachhimmel:stufe});
  assert.deepEqual(['leicht','flecken','stark'].map(stufe=>dach(stufe).rawCents/100),[89,128,168]);
  assert.deepEqual([dach('leicht').richtwert,dach('flecken').richtwert,dach('stark').richtwert,dach('stark').ab],[false,false,true,true]);
  // Tierhaare 30 / 60 / 99, SUV: (89 + 60) × 1,25 = 186,25
  assert.deepEqual(['leicht','mittel','stark'].map(stufe=>rechne('kompakt',['innenreinigung','tierhaare'],{tierhaare:stufe}).rawCents/100),[119,149,188]);
  assert.equal(rechne('mittelklasse',['innenreinigung','tierhaare'],{tierhaare:'mittel'}).rawCents,18625);
  for(const klasse of ['luxus','oldtimer']){const q=rechne(klasse,['innenreinigung']);assert.equal(q.status,'inspection');assert.equal(q.totalEur,null);assert.deepEqual(q.grundpreis.zeilen,[]);}
});
test('Leder: Reinigung steckt in der Innenreinigung, Pflege und Farbauffrischung sind zwei eigene Schritte',()=>{
  assert.deepEqual(ergaenze([],{dazu:'lederpflege'}),['innenreinigung','lederreinigung','lederpflege']);
  assert.deepEqual(ergaenze([],{dazu:'lederfarbe'}),['innenreinigung','lederreinigung','lederfarbe']);
  // 89 + 149 = 238 · SUV 297,50 · Transporter 368,90
  assert.deepEqual(jeAuto(['lederpflege']),[239,299,369]);
  // 89 + 149 + 99 = 337
  const beide=rechne('kompakt',ergaenze(['lederpflege','lederfarbe']));
  assert.equal(beide.rawCents,33700);assert.equal(beide.ab,true);assert.equal(beide.richtwert,false);
  assert.deepEqual(beide.bausteine.find(line=>line.id==='lederreinigung'),{id:'lederreinigung',label:'Leder-Reinigung nach Größe',stufe:null,inklusive:true,imHoechstbetrag:false,richtwert:false,ab:false,eur:0});
  for(const id of ['lederpflege','lederfarbe']){
    assert.equal(rechne('kompakt',ergaenze([id]),{sitze:'stark'}).bausteine.find(line=>line.id===id).richtwert,true);
    assert.equal(rechne('kompakt',ergaenze([id]),{sitze:'mittel'}).bausteine.find(line=>line.id===id).richtwert,false);
  }
  assert.deepEqual(kartenPreis('lederpflege',{fahrzeug:'mittelklasse',sitze:'stark'}),{eur:186,ab:true,richtwert:true});
  assert.equal(kartenPreis('lederreinigung',{fahrzeug:'kompakt'}),null);
  // Pflege ist der zusätzliche Schritt nach der Reinigung, Intensiv gilt den Textilien: 89 + 60 + 149 = 298
  assert.equal(rechne('kompakt',ergaenze(['lederpflege','innen_intensiv'])).rawCents,29800);
});
test('Leder-Bausteine nur bei Ledersitzen: sonst weder empfohlen noch berechnet',()=>{
  const wahl=ergaenze(['lederpflege','lederfarbe']);
  for(const material of ['stoff','alcantara']){
    assert.deepEqual(ergaenze(wahl,{material}),['innenreinigung']);
    assert.equal(rechne('kompakt',wahl,{material}).rawCents,8900);
    for(const id of ['lederreinigung','lederpflege','lederfarbe'])assert.equal(passtZumMaterial(BAUSTEINE.find(item=>item.id===id),material),false);
  }
  assert.deepEqual(ergaenze(wahl,{material:'leder'}),wahl);assert.deepEqual(ergaenze(wahl,{material:null}),wahl);
  assert.throws(()=>rechne('kompakt',wahl,{material:'holz'}),/Sitzbezug/);
});

test('Reparaturen und Partner stehen nie in der Summe, Zeiten nirgends',()=>{
  const ohne=rechne('mittelklasse',[...reinigung,'motorraum'],{innen:'mittel'}),mit=rechne('mittelklasse',[...reinigung,'motorraum','lederreparatur','textilreparatur','dellen'],{innen:'mittel'});
  assert.equal(mit.totalEur,ohne.totalEur);assert.equal(zusammen(mit),mit.totalEur);assert.equal(mit.totalEur%10,9);
  assert.deepEqual(mit.pruefung,[{id:'lederreparatur',label:'Leder reparieren',eur:139},{id:'textilreparatur',label:'Textil reparieren',eur:119}]);
  assert.deepEqual(mit.offen,[{id:'motorraum',label:'Motorraum reinigen'}]);
  assert.deepEqual(mit.partner,[{id:'dellen',label:'Dellen entfernen'}]);
  assert.doesNotMatch(JSON.stringify(mit),/std|stunde|minute|dauer|duration/i);
});

test('Nichts doppelt: Keramik enthält Wäsche, Politur und Versiegelung; Alcantara und Dachhimmel zählen einmal',()=>{
  const inklusive=q=>q.bausteine.concat(q.grundpreis.zeilen.map(line=>({...line,id:line.key}))).filter(line=>line.inklusive).map(line=>line.id).sort();
  const voll=rechne('kompakt',ergaenze([...voreinstellung('ceramic'),'politur_einstufig','glas']),{lack:'mittel'});
  assert.equal(voll.rawCents,(899+75)*100);
  assert.deepEqual(inklusive(voll),['aussen_intensiv','glas','innenreinigung','lederreinigung','politur_einstufig']);
  assert.equal(voll.grundpreis.zeilen.filter(line=>line.key==='zustand:lack').length,1);
  for(const politur of ['politur_einstufig','politur_mehrstufig'])for(const id of ['keramik_1','keramik'])
    assert.equal(rechne('kompakt',ergaenze([id,politur])).rawCents,rechne('kompakt',ergaenze([id])).rawCents,id+' '+politur);
  // Innen (Lars, 24.12.2026, 0:13 Uhr): In beiden Keramiken steckt die normale Innenreinigung mit Dachhimmel Standard und Leder-Reinigung.
  assert.deepEqual(inklusive(rechne('kompakt',ergaenze(['keramik']))),['aussen_intensiv','glas','innenreinigung']);
  assert.deepEqual(inklusive(rechne('kompakt',ergaenze(['keramik_1']))),['aussen_intensiv','innenreinigung']);
  // Extra kosten Intensiv 60, Kunststoffpflege 39, Leder-Pflege 149, Leder-Farbe 99 und Tierhaare 30/60/99.
  const summe=(id,dazu,zustand={})=>rechne('kompakt',ergaenze([id,...dazu]),zustand).rawCents/100;
  for(const [id,basis] of [['keramik_1',649],['keramik',899]]){
    assert.deepEqual(['innen_intensiv','kunststoffpflege','lederreinigung','lederpflege','lederfarbe'].map(dazu=>summe(id,[dazu])-basis),[60,39,0,149,99],id);
    assert.deepEqual(['leicht','mittel','stark'].map(tierhaare=>summe(id,['tierhaare'],{tierhaare})-basis),[30,60,99],id);
    assert.deepEqual(['leicht','flecken','stark'].map(dachhimmel=>summe(id,['dachhimmel'],{dachhimmel})-basis),[0,39,79],id);
    // Zustand innen wie im heutigen Paket: mittel 60, stark 140.
    assert.deepEqual(['mittel','stark'].map(innen=>summe(id,[],{innen})-basis),[60,140],id);
  }
  // Versiegelung steckt in jeder Politur: 89 + 129
  for(const id of ['spruehversiegelung','polymer'])assert.equal(rechne('kompakt',ergaenze(['politur_einstufig',id])).rawCents,21800);
  const flaeche=rechne('kompakt',['alcantara','dachhimmel'],{dachhimmel:'stark'});
  assert.equal(flaeche.rawCents,9900);assert.equal(flaeche.hoechstbetrag,true);assert.equal(flaeche.nurInnen,true);
});

test('Zustand zählt nur mit passendem Baustein, „unsicher“ ist ein Richtwert ohne Aufschlag',()=>{
  assert.equal(rechne('kompakt',reinigung,{lack:'mittel'}).totalEur,129);
  assert.equal(rechne('kompakt',['innenreinigung'],{aussen:'stark'}).totalEur,89);
  const unsicher=rechne('kompakt',ergaenze(['politur_einstufig']),{lack:'unsicher'});
  assert.equal(unsicher.rawCents,21800);assert.equal(unsicher.richtwert,true);assert.equal(unsicher.offen[0].id,'zustand:lack');
  // Geruch gewählt, Stufe offen: die günstigste bezahlte Stufe (50), nie still 0 €.
  assert.equal(rechne('kompakt',['innenreinigung','geruch']).rawCents,13900);
});

test('Wählen nimmt Grundlagen dazu, tauscht in der Gruppe und räumt Abhängiges weg',()=>{
  let wahl=ergaenze(['aussenwaesche'],{dazu:'keramik_1'});
  assert.deepEqual(wahl,['innenreinigung','aussen_intensiv','keramik_1'],'Intensiv ersetzt normal');
  wahl=ergaenze(wahl,{dazu:'keramik'});assert.deepEqual(wahl,['innenreinigung','aussen_intensiv','keramik'],'nie zwei Keramiken');
  wahl=ergaenze(wahl,{ohne:'innenreinigung'});assert.deepEqual(wahl,['aussen_intensiv'],'ohne Innenreinigung keine Keramik');
  wahl=ergaenze(wahl,{dazu:'polymer'});
  assert.deepEqual(wahl,['aussen_intensiv','polymer']);
  wahl=ergaenze(ergaenze(wahl,{dazu:'politur_einstufig'}),{dazu:'politur_mehrstufig'});
  assert.deepEqual(wahl,['aussen_intensiv','politur_mehrstufig','polymer']);
  assert.deepEqual(ergaenze(wahl,{dazu:'aussenwaesche'}),['aussenwaesche','polymer'],'Politur setzt Intensiv voraus');
  // Sprühversiegelung braucht irgendeine Außenstufe: Der Wechsel auf Intensiv lässt sie stehen, ohne Wäsche fällt sie weg.
  const spruehen=ergaenze([],{dazu:'spruehversiegelung'});assert.deepEqual(spruehen,['aussenwaesche','spruehversiegelung']);
  const intensiv=ergaenze(spruehen,{dazu:'aussen_intensiv'});assert.deepEqual(intensiv,['aussen_intensiv','spruehversiegelung']);
  assert.equal(rechne('kompakt',intensiv).rawCents,12800);assert.deepEqual(ergaenze(intensiv,{ohne:'aussen_intensiv'}),[]);
  assert.deepEqual(ergaenze(intensiv),intensiv);
  assert.deepEqual(voreinstellung('classic',['tierhaare','keramik']),['innenreinigung','tierhaare','aussenwaesche','spruehversiegelung']);
  assert.equal(rechne('kompakt',['innenreinigung']).paketKey,null);
});

test('Ungültige Auswahl und Tippfehler wirken nie still',()=>{
  assert.throws(()=>rechne('kompakt',['keramik']),/braucht „Innenreinigung“/);assert.throws(()=>rechne('kompakt',['innenreinigung','keramik']),/braucht „Außen intensiv“/);
  assert.throws(()=>rechne('kompakt',['aussenwaesche','aussen_intensiv']),/nur einer/);
  assert.throws(()=>rechne('kompakt',['gibtsnicht']),/Unbekannter Baustein/);
  assert.throws(()=>rechne('kompakt',['innenreinigung','innenreinigung']),/doppelt/);
  assert.throws(()=>rechne('kompakt',['innenreinigung','tierhaare'],{tierhaare:'riesig'}),/unbekannte Stufe/);
  assert.throws(()=>rechne('panzer',['innenreinigung']),/Fahrzeugklasse/);assert.throws(()=>rechne('constructor',['innenreinigung']),/Fahrzeugklasse/);
  assert.throws(()=>rechne('kompakt',['aussenwaesche','polymer','spruehversiegelung']),/nur einer/);
  assert.equal(rechne('kompakt',[]).status,'leer');assert.equal(rechne('kompakt',['dellen','lederreparatur']).status,'leer');
  const kaputt=(aendern,muster)=>{const b=kopie(BAUSTEINE);aendern(b,id=>b.find(x=>x.id===id));assert.throws(()=>pruefeBausteine(b),muster);};
  kaputt(l=>{l[0].preisEur=89.5;},/ganzen Euro/);
  kaputt(l=>{l[0].dauer='3 Std.';},/unbekanntes Feld/);
  kaputt((_l,id)=>{id('tierhaare').preisQuelle='weg';},/Preismodell/);
  kaputt((_l,id)=>{Object.assign(id('dellen'),{preisArt:'eigen',preisEur:50});},/Partner/);
  kaputt(l=>{l[0].braucht=['innen_intensiv'];},/im Kreis/);
  kaputt((_l,id)=>{id('aussen_intensiv').pakete=[];},/braucht „Außen intensiv“/);
  kaputt((_l,id)=>{id('aussen_intensiv').faktor=false;},/Größenfaktor/);
  kaputt((_l,id)=>{Object.assign(id('innenreinigung'),{preisArt:'rest',preisEur:null,preisQuelle:'leasing'});},/hängen voneinander ab/);
  kaputt((_l,id)=>{id('lederreinigung').braucht=[];},/Inklusive/);
  kaputt((_l,id)=>{id('lederpflege').nurMaterial=['holz'];},/Sitzbezug/);
  const alt=kopie(BAUSTEINE);for(const item of alt)delete item.nurMaterial;assert.ok(pruefeBausteine(alt),'ältere Freigaben bleiben gültig');
});

test('Kartenpreis passt zum Auto, Abstand zum Paketpreis folgt den eigenen Preisen',()=>{
  assert.deepEqual(kartenPreis('innenreinigung',{fahrzeug:'mittelklasse'}),{eur:111,ab:false,richtwert:false});
  assert.deepEqual(kartenPreis('tierhaare',{fahrzeug:'kompakt'}),{eur:30,ab:true,richtwert:false});
  assert.deepEqual(kartenPreis('geruch',{fahrzeug:'kompakt',stufe:'deutlich'}),{eur:50,ab:false,richtwert:false});
  assert.deepEqual(kartenPreis('dachhimmel',{fahrzeug:'kompakt',stufe:'stark'}),{eur:79,ab:true,richtwert:true});
  assert.equal(kartenPreis('dellen',{fahrzeug:'kompakt'}),null);assert.equal(kartenPreis('keramik',{fahrzeug:'luxus'}),null);
  const anders=kopie(BAUSTEINE);anders.find(x=>x.id==='aussenwaesche').preisEur=49;
  assert.deepEqual(paketAbweichungen(PRICE_MODEL_V10,anders).map(x=>[x.paket,x.paketEur,x.summeEur]),[['classic',169,177],['signature',379,367]]);
});

const gut={innen:'leicht',sitze:'leicht',material:'stoff',tierhaare:'keine',geruch:'keine',dachhimmel:'keine',aussen:'leicht',felgen:'leicht',lack:'leicht',versiegelung:'unbekannt',leasing:'nein'};
const ids=liste=>liste.map(item=>item.id);
const RECHNET=['innen','sitze','aussen','felgen','lack','tierhaare','geruch','dachhimmel'];
const alsPreis=zustand=>Object.fromEntries(RECHNET.map(key=>[key,zustand[key]==='keine'?undefined:zustand[key]]));

test('Ratgeber: guter Zustand ergibt je Ziel nachvollziehbare Summen, ohne Pakete zu nennen',()=>{
  const summe=ziele=>rechne('kompakt',ids(empfehle({ziele,zustand:gut})),alsPreis(gut)).totalEur;
  // 89+39 = 128 · +39 = 167 · 89+60+89+129 = 367 · 89+89+129 = 307 · 89+39+69 = 197 · 349 · 89+60+89+39 = 277
  assert.deepEqual([[],...['alltag','wie_neu','lackglanz','schutz','leasing','verkauf'].map(ziel=>[ziel])].map(summe),[129,169,369,309,199,349,279]);
  assert.doesNotMatch(JSON.stringify(empfehle({ziele:['alltag','wie_neu','lackglanz','schutz','leasing','verkauf'],zustand:gut})),/classic|signature|ceramic/i);
});
test('Ratgeber: Zustand entscheidet mit, Begründung passt dazu',()=>{
  const stark=empfehle({ziele:['alltag'],zustand:{...gut,innen:'stark',tierhaare:'stark',geruch:'stark'}});
  assert.deepEqual(stark,[{id:'innenreinigung',weil:'dein Innenraum sichtbar verschmutzt ist'},{id:'tierhaare',weil:'du Tierhaare angegeben hast'},{id:'geruch',weil:'der Geruch nach dem Lüften bleibt'},{id:'aussenwaesche',weil:'dein Auto außen eine gründliche Wäsche bekommt'},{id:'spruehversiegelung',weil:'der Lack nach der Wäsche einen Grundschutz bekommt'}]);
  const fuer=(ziel,zustand)=>ids(empfehle({ziele:[ziel],zustand:{...gut,...zustand}}));
  // Leder: Pflege und Farbauffrischung nur, wenn Bezug und Sitzzustand passen.
  assert.ok(!fuer('wie_neu',{material:'leder'}).includes('lederpflege'));assert.ok(fuer('wie_neu',{material:'leder'}).includes('lederreinigung'));
  assert.ok(fuer('alltag',{material:'leder',sitze:'mittel'}).includes('lederpflege'));assert.ok(!fuer('alltag',{material:'leder',sitze:'stark'}).includes('lederfarbe'));
  assert.ok(fuer('verkauf',{material:'leder',sitze:'stark'}).includes('lederfarbe'));
  assert.ok(!fuer('verkauf',{material:'stoff',sitze:'stark'}).some(id=>id.startsWith('leder')));assert.ok(fuer('alltag',{sitze:'stark'}).includes('innen_intensiv'));
  // Außen und Lack: die Stufe passt zum Zustand.
  assert.ok(fuer('alltag',{felgen:'mittel'}).includes('aussen_intensiv'));assert.ok(!fuer('alltag',{felgen:'mittel'}).includes('aussenwaesche'));
  assert.ok(fuer('lackglanz',{lack:'mittel'}).includes('politur_einstufig'));assert.ok(fuer('lackglanz',{lack:'stark'}).includes('politur_mehrstufig'));
  assert.ok(!fuer('alltag',{dachhimmel:'leicht'}).includes('dachhimmel'));assert.ok(fuer('alltag',{dachhimmel:'flecken'}).includes('dachhimmel'));
  assert.throws(()=>empfehle({ziele:['reich']}),/Ziele/);assert.throws(()=>empfehle({ziele:[],zustand:{lack:'pink'}}),/Unbekannte Angabe/);
});
test('Ratgeber: Grundlagen kommen mit und sind begründet, die gründlichere Arbeit gewinnt',()=>{
  const liste=kopie(BAUSTEINE),setze=(id,empfehlungen)=>{liste.find(item=>item.id===id).empfehlungen=empfehlungen;};
  for(const item of liste)item.empfehlungen=[];
  const regel=(zustand,weil)=>[{ziele:['lackglanz'],zustand,weil}];
  setze('politur_einstufig',regel([],'der Lack glänzen soll'));setze('politur_mehrstufig',regel(['lack:stark'],'ein Durchgang nicht reicht'));pruefeBausteine(liste);
  assert.deepEqual(empfehle({ziele:['lackglanz'],zustand:{lack:'stark'}},liste),[{id:'aussen_intensiv',weil:'es die Grundlage für „Lackkorrektur 2 Gänge mit Versiegelung“ ist'},{id:'politur_mehrstufig',weil:'ein Durchgang nicht reicht'}]);
  assert.deepEqual(empfehle({ziele:['alltag'],zustand:{lack:'stark'}},liste),[]);
});
test('Ratgeber: jede Kombination aus Zielen und Zustand ist eine gültige Auswahl mit Begründung',()=>{
  const ziele=['alltag','wie_neu','lackglanz','schutz','leasing','verkauf'];let faelle=0;
  for(let bits=1;bits<64;bits++)for(const lack of ['leicht','mittel','stark','unsicher'])for(const material of ['stoff','leder','alcantara'])for(const leasing of ['nein','ja'])for(const stufe of ['leicht','stark']){
    const zustand={...gut,lack,material,leasing,innen:stufe,felgen:stufe,...(stufe==='stark'?{tierhaare:'stark',geruch:'stark',dachhimmel:'stark'}:{})};
    const wahl=empfehle({ziele:ziele.filter((_ziel,index)=>bits&(1<<index)),zustand});
    const ergebnis=rechne('kompakt',ids(wahl),alsPreis(zustand));
    assert.equal(ergebnis.status,'price');assert.equal(ergebnis.totalEur%10,9);assert.equal(new Set(ids(wahl)).size,wahl.length);
    for(const item of wahl){assert.ok(item.weil.length>4);assert.doesNotMatch(item.weil,/„“|\.$/);}
    faelle++;
  }
  assert.equal(faelle,63*4*3*2*2);
});
test('Ratgeber: Regeln sind Daten, Tippfehler und fehlende Pflicht-Bausteine fallen auf',()=>{
  const mit=(id,aendern)=>{const liste=kopie(BAUSTEINE);aendern(liste.find(item=>item.id===id),liste);return ()=>pruefeBausteine(liste);};
  const motor=kopie(BAUSTEINE);motor.find(item=>item.id==='motorraum').empfehlungen=[{ziele:['verkauf'],zustand:[],weil:'ein sauberer Motorraum beim Verkauf auffällt'}];
  assert.ok(ids(empfehle({ziele:['verkauf'],zustand:gut},pruefeBausteine(motor))).includes('motorraum'));
  assert.throws(mit('polymer',item=>{item.empfehlungen[0].zustand=['lack:pink'];}),/Zustand/);
  assert.throws(mit('polymer',item=>{item.empfehlungen[0].ziele=['geld'];}),/Ziele/);
  assert.throws(mit('polymer',item=>{item.empfehlungen[0].weil='Weil es schützt.';}),/ohne Punkt/);
  assert.throws(mit('dellen',item=>{item.empfehlungen=[{ziele:['leasing'],zustand:[],weil:'Dellen auffallen'}];}),/nicht von selbst/);
  for(const id of PFLICHT)assert.throws(()=>pruefeBausteine(BAUSTEINE.filter(item=>item.id!==id).map(item=>({...item,braucht:item.braucht.filter(x=>x!==id),enthaltenIn:item.enthaltenIn.filter(x=>x!==id)}))),/darf nicht fehlen/);
});
test('Ratgeber: Rechenbeispiele der Webseite, von Hand nachgerechnet',()=>{
  const preis=(ziel,zustand={},{fahrzeug='kompakt',dazu=[]}={})=>{const z={...gut,...zustand};
    const q=rechne(fahrzeug,dazu.reduce((wahl,id)=>ergaenze(wahl,{dazu:id}),ids(empfehle({ziele:[ziel],zustand:z}))),{...alsPreis(z),material:z.material});return [q.totalEur,q.richtwert,q.ab];};
  const mittel={innen:'mittel',aussen:'mittel',felgen:'mittel'};
  assert.deepEqual(preis('alltag',{innen:'mittel'}),[229,false,false],'167 + 60 = 227');
  assert.deepEqual(preis('alltag',{aussen:'mittel',felgen:'mittel'}),[249,false,false],'89 + 89 + 30 + 39 = 247');
  assert.deepEqual(preis('alltag',{innen:'stark',aussen:'stark',tierhaare:'stark',geruch:'stark'}),[639,true,false],'89+140+99+99+89+80+39 = 635');
  assert.deepEqual(preis('alltag',{innen:'mittel'},{fahrzeug:'mittelklasse'}),[279,false,false],'(89+60+39+39) × 1,25 = 283,75');
  assert.deepEqual(preis('leasing',mittel),[439,false,true],'349 + 60 + 30');
  assert.deepEqual(preis('wie_neu',{lack:'stark'}),[639,true,false],'89+60+89+249+150 = 637');
  assert.deepEqual(preis('wie_neu',{...mittel,lack:'mittel'},{fahrzeug:'mittelklasse'}),[639,false,false],'(367+60) × 1,25 + 30 + 75 = 638,75');
  assert.deepEqual(preis('wie_neu',{material:'leder'},{dazu:['lederpflege']}),[519,false,true],'367 + 149 = 516');
  assert.equal(rechne('kompakt',ergaenze(['keramik_1','innenreinigung'])).totalEur,649,'Innenreinigung ist enthalten');
  assert.equal(rechne('kompakt',ergaenze(['keramik','innen_intensiv'])).totalEur,959,'899 + 60');
  assert.equal(rechne('kompakt',ergaenze(['keramik','lederpflege'])).totalEur,1049,'899 + 149 = 1048');
  assert.equal(rechne('kompakt',ergaenze(['keramik_1','kunststoffpflege'])).totalEur,689,'649 + 39 = 688');
});
