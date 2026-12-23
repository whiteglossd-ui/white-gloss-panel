import test from 'node:test';
import assert from 'node:assert/strict';
import {PRICE_MODEL_V10,quoteV10} from '../src/price-engine-v10.mjs';
import {BAUSTEINE,VOREINSTELLUNGEN,PFLICHT,bausteinPreise,empfehle,ergaenze,kartenPreis,paketAbweichungen,pruefeBausteine,rechne as rechneBausteine,voreinstellung} from '../src/konfigurator-bausteine.mjs';
import {checkPublicText} from '../src/datenkern-inhalte.mjs';

const kopie=value=>JSON.parse(JSON.stringify(value));
const rechne=(fahrzeug,bausteine,zustand={},model=PRICE_MODEL_V10,liste=BAUSTEINE)=>rechneBausteine({fahrzeug,bausteine,...zustand},model,liste);
const reinigung=['innenreinigung','aussenwaesche'];
const zusammen=q=>q.grundpreis.eur+q.bausteine.reduce((sum,line)=>sum+line.eur,0)+q.rundungEur;

test('Eingebaute Bausteine sind gültig, Texte bestehen den Faktenwächter und nennen keine Zeiten',()=>{
  assert.equal(pruefeBausteine(BAUSTEINE),BAUSTEINE);
  for(const item of BAUSTEINE)for(const [key,text] of [['label',item.label],['text',item.text],['tipp',item.tipp],...item.details.map(line=>['details',line]),...item.empfehlungen.map(regel=>['weil',regel.weil])]){
    assert.deepEqual(checkPublicText(text),[],item.id+' '+key);
    assert.doesNotMatch(text,/\d\s*(?:std|stunden?|minuten?|min\b|tage?\b|wochen?)|\bdauert\b|haltbar|monate|jahre/i,item.id+' '+key);
  }
});

/** Jede Voreinstellung in jeder Klasse und jeder Stufe gegen quoteV10. @returns {number} Fälle */
function gleichWieV10(model){
  const stufen=['leicht','mittel','stark'];let faelle=0;
  for(const paket of ['classic','signature','ceramic','leasing'])for(const fahrzeug of Object.keys(model.vehicleClasses))
    for(const innen of stufen)for(const aussen of stufen)for(const lack of model.packages[paket].lackSurcharge?stufen:['leicht'])
      for(const [extras,dazu] of [[{},[]],[{tierhaare:'mittel',geruch:'stark'},['tierhaare','geruch']],[{dachhimmel:'flecken',alcantara:true},['dachhimmel','alcantara']],[{polymer:true},['polymer']],[{politur_dreistufig:true},['politur_dreistufig']]]){
        const nurFuer=extras.polymer?['classic','signature']:extras.politur_dreistufig?['ceramic']:null;
        if(nurFuer&&!nurFuer.includes(paket))continue;
        const alt=quoteV10({package:paket,vehicleClass:fahrzeug,innen,aussen,lack,extras},model);
        const neu=rechne(fahrzeug,dazu.reduce((wahl,id)=>ergaenze(wahl,{dazu:id}),VOREINSTELLUNGEN[paket]),{innen,aussen,lack,...extras},model);
        const fall=[paket,fahrzeug,innen,aussen,lack,JSON.stringify(extras)].join(' ');
        assert.equal(neu.status,alt.status,fall);assert.equal(neu.totalEur,alt.totalEur,fall);assert.equal(neu.richtwert,alt.guideValue,fall);assert.equal(neu.ab,alt.fromPrice,fall);
        if(neu.status==='price')assert.equal(zusammen(neu),neu.totalEur,fall);
        assert.equal(neu.paketKey,paket,fall);faelle++;
      }
  return faelle;
}
test('Jede Voreinstellung ergibt in jeder Klasse und jedem Zustand genau den V10-Paketpreis',()=>{
  assert.ok(gleichWieV10(PRICE_MODEL_V10)>1500);
  assert.deepEqual(paketAbweichungen(),[]);
});
test('Ändert Lars Paketpreise, folgen die Bausteine von selbst',()=>{
  const model=kopie(PRICE_MODEL_V10);
  model.packages.classic.basePriceEur=189;model.packages.signature.basePriceEur=419;model.packages.ceramic.basePriceEur=999;model.packages.leasing.basePriceEur=379;model.surcharges.lack.mittel=99;
  gleichWieV10(model);
  const preise=bausteinPreise(model);
  assert.deepEqual(['aussenwaesche','politur_einstufig','keramik','leasing'].map(id=>preise.get(id).eur),[100,140,810,190]);
  model.packages.signature.basePriceEur=199;
  assert.throws(()=>pruefeBausteine(BAUSTEINE,model),/bleibt kein Betrag übrig/);
});

test('Kontrollbeispiele von Hand',()=>{
  // 89 + 80 = 169
  assert.equal(rechne('kompakt',reinigung).totalEur,169);
  // Innen stark einzeln: 89 + 140 = 229
  assert.equal(rechne('kompakt',['innenreinigung'],{innen:'stark'}).totalEur,229);
  // Starker Zustand: 89 + 140 + 80 + 80 + 99 + 99 = 587 → 589
  const stark=rechne('kompakt',[...reinigung,'tierhaare','geruch'],{innen:'stark',aussen:'stark',tierhaare:'stark',geruch:'stark'});
  assert.equal(stark.rawCents,58700);assert.equal(stark.totalEur,589);assert.equal(stark.richtwert,true);assert.equal(stark.grundpreis.eur,587);assert.equal(stark.rundungEur,2);
  // SUV gut: 169 × 1,25 = 211,25 → 209
  assert.equal(rechne('mittelklasse',reinigung).totalEur,209);
  // SUV mittel: (89 + 60) × 1,25 + 80 × 1,25 + 30 = 316,25 → 319
  assert.equal(rechne('mittelklasse',reinigung,{innen:'mittel',aussen:'mittel'}).totalEur,319);
  // Transporter gut: 169 × 1,55 = 261,95 → 259
  assert.equal(rechne('van_transporter',reinigung).totalEur,259);
  // Signature mit Polymer: 379 + 30 = 409
  assert.equal(rechne('kompakt',ergaenze(voreinstellung('signature'),{dazu:'polymer'})).totalEur,409);
  for(const klasse of ['luxus','oldtimer']){const q=rechne(klasse,reinigung);assert.equal(q.status,'inspection');assert.equal(q.totalEur,null);assert.deepEqual(q.grundpreis.zeilen,[]);}
  const transporter=rechne('van_transporter',[...reinigung,'keramik'],{lack:'stark'});
  assert.equal(transporter.status,'inspection');assert.equal(transporter.totalEur,null);
});

test('Reparaturen und Partner stehen nie in der Summe, Zeiten nirgends',()=>{
  const ohne=rechne('mittelklasse',[...reinigung,'motorraum'],{innen:'mittel'}),mit=rechne('mittelklasse',[...reinigung,'motorraum','lederreparatur','textilreparatur','dellen'],{innen:'mittel'});
  assert.equal(mit.totalEur,ohne.totalEur);assert.equal(zusammen(mit),mit.totalEur);assert.equal(mit.totalEur%10,9);
  assert.deepEqual(mit.pruefung,[{id:'lederreparatur',label:'Leder reparieren',eur:139},{id:'textilreparatur',label:'Textil reparieren',eur:119}]);
  assert.deepEqual(mit.offen,[{id:'motorraum',label:'Motorraum reinigen'}]);
  assert.deepEqual(mit.partner,[{id:'dellen',label:'Dellen entfernen'}]);
  assert.doesNotMatch(JSON.stringify(mit),/std|stunde|minute|dauer|duration/i);
});

test('Nichts doppelt: Keramik enthält Lackarbeit, Leder und intensive Innenreinigung; Alcantara und Dachhimmel zählen einmal',()=>{
  const voll=rechne('kompakt',ergaenze([...voreinstellung('ceramic'),'politur_einstufig','glas']),{lack:'mittel'});
  assert.equal(voll.rawCents,(899+75)*100);
  assert.deepEqual(voll.bausteine.filter(line=>line.inklusive).map(line=>line.id).sort(),['glas','innen_intensiv','lackreinigung','lederpflege','politur_einstufig']);
  assert.equal(voll.grundpreis.zeilen.filter(line=>line.key==='zustand:lack').length,1);
  // Nicht gewählt, aber enthalten: steht als „inklusive“ da. Ohne Innenraum keine Innenarbeiten.
  const nurAussen=rechne('kompakt',ergaenze(['keramik']));
  assert.deepEqual(nurAussen.bausteine.map(line=>[line.id,line.eur,line.inklusive]),[['keramik',730,false],['glas',0,true],['lackreinigung',0,true]].sort((a,b)=>BAUSTEINE.findIndex(x=>x.id===a[0])-BAUSTEINE.findIndex(x=>x.id===b[0])).sort((a,b)=>a[2]-b[2]));
  const flaeche=rechne('kompakt',['alcantara','dachhimmel'],{dachhimmel:'stark'});
  assert.equal(flaeche.rawCents,13900);assert.equal(flaeche.hoechstbetrag,true);assert.equal(flaeche.nurInnen,true);
  const wachs=rechne('kompakt',ergaenze(['politur_einstufig','wachs']));
  assert.equal(wachs.rawCents,(80+30+120)*100);
});

test('Zustand zählt nur mit passendem Baustein, „unsicher“ ist ein Richtwert ohne Aufschlag',()=>{
  assert.equal(rechne('kompakt',reinigung,{lack:'mittel'}).totalEur,169);
  assert.equal(rechne('kompakt',['innenreinigung'],{aussen:'stark'}).totalEur,89);
  const unsicher=rechne('kompakt',ergaenze(['politur_einstufig']),{lack:'unsicher'});
  assert.equal(unsicher.rawCents,23000);assert.equal(unsicher.richtwert,true);assert.equal(unsicher.offen[0].id,'zustand:lack');
  // Geruch gewählt, Stufe offen: die günstigste bezahlte Stufe (50), nie still 0 €.
  assert.equal(rechne('kompakt',['innenreinigung','geruch']).rawCents,13900);
});

test('Wählen nimmt Grundlagen dazu, tauscht in der Gruppe und räumt Abhängiges weg',()=>{
  let wahl=ergaenze([],{dazu:'politur_dreistufig'});
  assert.deepEqual(wahl,['aussenwaesche','keramik','politur_dreistufig']);
  wahl=ergaenze(wahl,{dazu:'polymer'});
  assert.deepEqual(wahl,['aussenwaesche','polymer']);
  wahl=ergaenze(ergaenze(wahl,{dazu:'politur_einstufig'}),{dazu:'politur_mehrstufig'});
  assert.deepEqual(wahl,['aussenwaesche','lackreinigung','politur_mehrstufig','polymer']);
  assert.deepEqual(ergaenze(wahl,{ohne:'aussenwaesche'}),[]);
  assert.deepEqual(voreinstellung('classic',['tierhaare','keramik']),['innenreinigung','tierhaare','aussenwaesche']);
  assert.equal(rechne('kompakt',['innenreinigung']).paketKey,null);
});

test('Ungültige Auswahl und Tippfehler wirken nie still',()=>{
  assert.throws(()=>rechne('kompakt',['keramik']),/braucht „Außenwäsche“/);
  assert.throws(()=>rechne('kompakt',['gibtsnicht']),/Unbekannter Baustein/);
  assert.throws(()=>rechne('kompakt',['innenreinigung','innenreinigung']),/doppelt/);
  assert.throws(()=>rechne('kompakt',['innenreinigung','tierhaare'],{tierhaare:'riesig'}),/unbekannte Stufe/);
  assert.throws(()=>rechne('panzer',['innenreinigung']),/Fahrzeugklasse/);assert.throws(()=>rechne('constructor',['innenreinigung']),/Fahrzeugklasse/);
  assert.throws(()=>rechne('kompakt',['aussenwaesche','polymer','wachs']),/nur einer/);
  assert.equal(rechne('kompakt',[]).status,'leer');assert.equal(rechne('kompakt',['dellen','lederreparatur']).status,'leer');
  const kaputt=(aendern,muster)=>{const b=kopie(BAUSTEINE);aendern(b,id=>b.find(x=>x.id===id));assert.throws(()=>pruefeBausteine(b),muster);};
  kaputt(l=>{l[0].preisEur=89.5;},/ganzen Euro/);
  kaputt(l=>{l[0].dauer='3 Std.';},/unbekanntes Feld/);
  kaputt((_l,id)=>{id('tierhaare').preisQuelle='weg';},/Preismodell/);
  kaputt((_l,id)=>{Object.assign(id('dellen'),{preisArt:'eigen',preisEur:50});},/Partner/);
  kaputt(l=>{l[0].braucht=['innen_intensiv'];},/im Kreis/);
  kaputt((_l,id)=>{id('aussenwaesche').pakete=['classic'];},/braucht „Außenwäsche“/);
  kaputt((_l,id)=>{id('lackreinigung').faktor=false;},/Größenfaktor/);
  kaputt((_l,id)=>{Object.assign(id('innenreinigung'),{preisArt:'rest',preisEur:null,preisQuelle:'classic'});},/hängen voneinander ab/);
});

test('Kartenpreis passt zum Auto, eigene Preise statt Rest fallen als Abweichung auf',()=>{
  assert.deepEqual(kartenPreis('innenreinigung',{fahrzeug:'mittelklasse'}),{eur:111,ab:false,richtwert:false});
  assert.deepEqual(kartenPreis('tierhaare',{fahrzeug:'kompakt'}),{eur:30,ab:true,richtwert:false});
  assert.deepEqual(kartenPreis('geruch',{fahrzeug:'kompakt',stufe:'deutlich'}),{eur:50,ab:false,richtwert:false});
  assert.deepEqual(kartenPreis('dachhimmel',{fahrzeug:'kompakt',stufe:'stark'}),{eur:139,ab:true,richtwert:true});
  assert.equal(kartenPreis('dellen',{fahrzeug:'kompakt'}),null);assert.equal(kartenPreis('keramik',{fahrzeug:'luxus'}),null);
  const anders=kopie(BAUSTEINE);Object.assign(anders.find(x=>x.id==='aussenwaesche'),{preisArt:'eigen',preisEur:90,preisQuelle:null});
  assert.deepEqual(paketAbweichungen(PRICE_MODEL_V10,anders).map(x=>[x.paket,x.paketEur,x.summeEur]),[['classic',169,179]]);
});

const gut={innen:'leicht',sitze:'leicht',material:'stoff',tierhaare:'keine',geruch:'keine',dachhimmel:'keine',aussen:'leicht',felgen:'leicht',lack:'leicht',versiegelung:'unbekannt',leasing:'nein'};
const ids=liste=>liste.map(item=>item.id);
const RECHNET=['innen','sitze','aussen','felgen','lack','tierhaare','geruch','dachhimmel'];
const alsPreis=zustand=>Object.fromEntries(RECHNET.map(key=>[key,zustand[key]==='keine'?undefined:zustand[key]]));

test('Ratgeber: guter Zustand ergibt je Ziel nachvollziehbare Summen, ohne Pakete zu nennen',()=>{
  const summe=ziele=>rechne('kompakt',ids(empfehle({ziele,zustand:gut})),alsPreis(gut)).totalEur;
  // Grundpreis 89 + 80 = 169 · +60 +30 +120 = 379 · +30 +120 = 319 · +30 = 199 · +180 = 349 · +60 +30 = 259
  assert.deepEqual([[],...['alltag','wie_neu','lackglanz','schutz','leasing','verkauf'].map(ziel=>[ziel])].map(summe),[169,169,379,319,199,349,259]);
  assert.doesNotMatch(JSON.stringify(empfehle({ziele:['alltag','wie_neu','lackglanz','schutz','leasing','verkauf'],zustand:gut})),/classic|signature|ceramic/i);
});
test('Ratgeber: Zustand entscheidet mit, Begründung passt dazu',()=>{
  const stark=empfehle({ziele:['alltag'],zustand:{...gut,innen:'stark',tierhaare:'stark',geruch:'stark'}});
  assert.deepEqual(stark,[{id:'innenreinigung',weil:'dein Innenraum sichtbar verschmutzt ist'},{id:'tierhaare',weil:'du Tierhaare angegeben hast'},{id:'geruch',weil:'der Geruch nach dem Lüften bleibt'},{id:'aussenwaesche',weil:'jede Arbeit am Lack mit einer Wäsche beginnt'}]);
  assert.ok(ids(empfehle({ziele:['wie_neu'],zustand:{...gut,material:'leder'}})).includes('lederpflege'));
  assert.ok(!ids(empfehle({ziele:['alltag'],zustand:{...gut,material:'leder'}})).includes('lederpflege'));
  assert.throws(()=>empfehle({ziele:['reich']}),/Ziele/);assert.throws(()=>empfehle({ziele:[],zustand:{lack:'pink'}}),/Unbekannte Angabe/);
});
test('Ratgeber: empfiehlt ab Werk keinen ungedeckten Vorschlagspreis',()=>{
  // Innen intensiv, Lackreinigung und Politur sind Vorschläge, zusammen aber genau vom Paketpreis gedeckt.
  const gedeckt=BAUSTEINE.filter(item=>item.pakete.includes('signature')).map(item=>item.id);
  for(const item of BAUSTEINE)if(item.empfehlungen.length&&item.status==='vorschlag')assert.ok(gedeckt.includes(item.id),item.id);
});
test('Ratgeber: Grundlagen kommen mit und sind begründet, die gründlichere Arbeit gewinnt',()=>{
  const liste=kopie(BAUSTEINE),setze=(id,empfehlungen)=>{liste.find(item=>item.id===id).empfehlungen=empfehlungen;};
  for(const item of liste)item.empfehlungen=[];
  const regel=(zustand,weil)=>[{ziele:['lackglanz'],zustand,weil}];
  setze('politur_einstufig',regel([],'der Lack glänzen soll'));setze('politur_mehrstufig',regel(['lack:stark'],'ein Durchgang nicht reicht'));pruefeBausteine(liste);
  assert.deepEqual(empfehle({ziele:['lackglanz'],zustand:{lack:'stark'}},liste),[{id:'aussenwaesche',weil:'es die Grundlage für „Lack tief reinigen“ ist'},{id:'lackreinigung',weil:'es die Grundlage für „Lackkorrektur mehrstufig“ ist'},{id:'politur_mehrstufig',weil:'ein Durchgang nicht reicht'}]);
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
test('Lederpflege zeigt „ab“, wie von Lars vorgegeben',()=>{
  assert.deepEqual(kartenPreis('lederpflege',{fahrzeug:'kompakt'}),{eur:149,ab:true,richtwert:false});
  assert.equal(rechne('kompakt',['lederpflege']).ab,true);
});
