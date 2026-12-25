// Fahrzeugliste und Erkennung (Lars, 25.12.2026): Marke, Modell und Baujahr ergeben die Größe von allein. Gleiche Dateien wie auf der Webseite.
import test from 'node:test';
import assert from 'node:assert/strict';
import {ANGEBOT_V10,FAHRZEUG_AUFBAUTEN,nurBegutachtung,validateAngebot} from '../src/konfigurator-angebot.mjs';
import {PRICE_MODEL_V10,quoteV10} from '../src/price-engine-v10.mjs';
import {fahrzeugliste,mitFahrzeugliste} from '../src/fahrzeugliste.mjs';
import {ausfuehrungen,entpackeFahrzeuge,erkenneFahrzeug,jahreAuswahl,marken,markenAuswahl,modelleAuswahl,packeFahrzeuge} from '../src/fahrzeugerkennung.mjs';

const liste=fahrzeugliste(),abEur=ANGEBOT_V10.begutachtung.abEur,auto=(marke,modell,baujahr)=>erkenneFahrzeug(liste,marke,modell,{baujahr,abEur});
const groesse=(...angaben)=>{const x=auto(...angaben);return x.art==='erkannt'?x.aufbau:x.art;};

test('Prüfautos von Lars: Golf und GTI normal, MX-5 Kompakt, Touran und Caddy Van, 911 Begutachtung',()=>{
  for(const [marke,modell,baujahr,erwartet] of [['VW','Golf',2019,'kompakt'],['Volkswagen','Golf GTI',2022,'kompakt'],['VW','Golf 8 GTI',2022,'kompakt'],['Mazda','MX-5',2021,'kompakt'],['mazda','mx5',1995,'kompakt'],
    ['VW','Touran',2020,'van'],['VW','Caddy',2021,'van'],['VW','Caddy Maxi',2016,'van'],['Porsche','911',2022,'begutachtung'],['Porsche','911 Carrera',2005,'begutachtung'],['Porsche','718 Cayman',2021,'mittelklasse'],['Porsche','Macan',2020,'suv']])
    assert.equal(groesse(marke,modell,baujahr),erwartet,[marke,modell,baujahr].join(' '));
  assert.equal(auto('Mazda','MX-5',2021).verdeck,true,'Verdeck ist nur ein Zusatz, keine Preisklasse');
  const preise=klasse=>['classic','signature','ceramic','high_end'].map(paket=>quoteV10({package:paket,vehicleClass:klasse}).totalEur);
  assert.deepEqual(preise('kompakt'),[169,379,599,1199]);
});

test('Preisgrenze 100.000 €: darüber Begutachtung, darunter normal, ohne Neupreis normal',()=>{
  for(const [marke,modell,baujahr] of [['BMW','7er',2023],['Mercedes-Benz','S-Klasse',2022],['Audi','RS6',2021],['BMW','M5',2020],['Land Rover','Range Rover',2023]])assert.equal(groesse(marke,modell,baujahr),'begutachtung',marke+' '+modell);
  for(const [marke,modell,baujahr] of [['BMW','M3',2021],['Audi','TT',2018],['BMW','Z4',2020],['Porsche','Cayenne',2012],['Tesla','Model S',2018],['Mercedes-Benz','S-Klasse',2008]])assert.notEqual(groesse(marke,modell,baujahr),'begutachtung',marke+' '+modell);
  assert.deepEqual([99999,100000,null].map(wertEur=>nurBegutachtung({aufbau:'suv',wertEur},100000)),[false,true,false]);
});

test('Gleicher Name, anderes Auto: das Baujahr entscheidet, ein Jahr Spielraum',()=>{
  assert.equal(groesse('Ford','Puma',1999),'kleinwagen');assert.equal(groesse('Ford','Puma',2021),'suv');
  assert.equal(groesse('Peugeot','5008',2012),'van');assert.equal(groesse('Peugeot','5008',2020),'suv');
});

test('Unbekannt bleibt unbekannt und wird nie geraten, Tippfehler gibt nur einen Vorschlag',()=>{
  assert.deepEqual(auto('Fantasia','Turbo'),{art:'unbekannt',vorschlag:null});assert.deepEqual(auto('',''),{art:'unbekannt',vorschlag:null});
  const golf=auto('VW','Gollf');assert.equal(golf.art,'unbekannt');assert.deepEqual(golf.vorschlag,{marke:'Volkswagen',modell:'Golf'});
});

test('Liste ist sauber: Kennungen eindeutig, jeder Name findet genau sein Auto, Prüfung des Angebots grün',()=>{
  assert.ok(liste.length>1000);assert.equal(new Set(liste.map(item=>item.id)).size,liste.length);
  for(const item of liste){
    assert.ok(FAHRZEUG_AUFBAUTEN.includes(item.aufbau),item.id);
    const jahr=item.von??item.bis??undefined;
    for(const name of [item.modell,...item.namen]){
      const x=erkenneFahrzeug(liste,item.marke,name,{baujahr:jahr,abEur});
      assert.notEqual(x.art,'unbekannt',item.marke+' '+name);assert.equal(x.name,item.modell,item.marke+' '+name+' '+jahr);
    }
  }
  const angebot=mitFahrzeugliste(ANGEBOT_V10);assert.equal(validateAngebot(angebot,PRICE_MODEL_V10),angebot);assert.equal(angebot.fahrzeuge.length,liste.length);
});

test('Auswahl: häufige zuerst, Tippen findet Kurznamen und Ausführungen, Baujahr zeigt nur Passendes',()=>{
  assert.ok(markenAuswahl(liste,'').indexOf('Volkswagen')<12);assert.equal(markenAuswahl(liste,'').length,marken(liste).length);
  assert.deepEqual(markenAuswahl(liste,'vw'),['Volkswagen']);assert.equal(markenAuswahl(liste,'merc')[0],'Mercedes-Benz');
  assert.ok(modelleAuswahl(liste,'VW','').slice(0,12).includes('Golf'));assert.ok(modelleAuswahl(liste,'Volkswagen','gti').includes('Golf GTI'));
  assert.ok(!modelleAuswahl(liste,'VW','','1990').includes('Touran'));assert.ok(modelleAuswahl(liste,'VW','','2015').includes('Touran'));
  assert.ok(!markenAuswahl(liste,'','2000').includes('Tesla'));
  const jahre=jahreAuswahl(liste,'VW','Touran',2026);assert.deepEqual([jahre[0],jahre.at(-1)],['2026','2003']);assert.ok(jahreAuswahl(liste,'Fantasia','X',2026).length>50,'unbekannt: alle Jahre');
});

test('Eigene Einträge von Lars gehen vor, auch in der alten Form ohne Baujahre',()=>{
  const eigene=mitFahrzeugliste({...ANGEBOT_V10,fahrzeuge:[{id:'x',marke:'VW',modell:'Golf',aufbau:'van'},{id:'y',marke:'Neumarke',modell:'Eins',aufbau:'suv'}]}).fahrzeuge;
  assert.equal(erkenneFahrzeug(eigene,'Volkswagen','Golf',{baujahr:2020}).aufbau,'van');assert.equal(erkenneFahrzeug(eigene,'neumarke','eins').aufbau,'suv');assert.equal(erkenneFahrzeug(eigene,'VW','Polo').art,'erkannt');
});

test('Übertragung an den Browser: verlustfrei bis auf die Kennung und klein',()=>{
  const text=packeFahrzeuge(liste);assert.deepEqual(entpackeFahrzeuge(text),liste.map(item=>({...item,namen:[...item.namen],id:''})));assert.ok(text.length<40000,String(text.length));assert.deepEqual(entpackeFahrzeuge(''),[]);
});

test('Mehrdeutige Modelle: Die Ausführung entscheidet, die Klasse folgt daraus',()=>{
  const frage=(marke,modell,baujahr)=>ausfuehrungen(liste,marke,modell,{baujahr,abEur}),namen=(...angaben)=>frage(...angaben)?.wahl.map(x=>x.modell);
  // Prüfautos von Lars (25.12.2026, 23:19 Uhr).
  for(const [marke,modell,baujahr,erwartet,klasse] of [['Opel','Astra',2023,'Astra','kompakt'],['Opel','Astra',2023,'Astra Sports Tourer','mittelklasse'],['VW','Golf',2021,'Golf','kompakt'],['VW','Golf',2021,'Golf Variant','mittelklasse'],
    ['VW','Passat',2019,'Passat','mittelklasse'],['VW','Passat',2019,'Passat Variant','mittelklasse'],['Skoda','Octavia',2020,'Octavia Combi','mittelklasse'],['Ford','Focus',2020,'Focus Turnier','mittelklasse']]){
    const x=frage(marke,modell,baujahr);assert.equal(x.gewaehlt,null,modell+' bleibt offen, bis der Kunde wählt');assert.ok(x.wahl.some(w=>w.modell===erwartet),erwartet);
    assert.equal(groesse(marke,erwartet,baujahr),klasse,erwartet);
  }
  assert.deepEqual(frage('Opel','Astra',2023),{modell:'Astra',wahl:[{modell:'Astra',hinweis:'Schrägheck, Limousine oder Coupé'},{modell:'Astra Sports Tourer',hinweis:'Kombi'}],gewaehlt:null});
  // Keine Frage, wo der Name reicht.
  for(const [marke,modell,baujahr] of [['VW','Touran',2020],['VW','Caddy',2021],['Mazda','MX-5',2021],['Porsche','911',2022],['Porsche','Cayenne',2024],['VW','Tiguan',2020],['Fantasia','Turbo',2020],['VW','',2020]])assert.equal(frage(marke,modell,baujahr),null,marke+' '+modell);
  // Das Baujahr lässt weg, was es damals nicht gab.
  assert.deepEqual(namen('VW','Golf',2023),['Golf','Golf Variant']);assert.deepEqual(namen('VW','Golf',1990),['Golf','Golf Cabrio']);assert.equal(frage('Porsche','Macan',2020),null,'Macan Turbo über 100.000 € gibt es erst später');
});

test('Wer die Ausführung schon nennt, wird nicht noch einmal gefragt',()=>{
  const gewaehlt=(marke,modell,baujahr=2019)=>ausfuehrungen(liste,marke,modell,{baujahr,abEur})?.gewaehlt;
  for(const [marke,modell,erwartet] of [['VW','Golf Variant','Golf Variant'],['VW','Golf Kombi','Golf Variant'],['VW','Golf 7 Variant','Golf Variant'],['VW','Golf GTI','Golf'],['VW','Golf 8 GTI','Golf'],['Opel','Astra Kombi','Astra Sports Tourer'],['Opel','Astra Schrägheck','Astra'],
    ['VW','Passat Variant','Passat Variant'],['VW','Passat 2.0 TDI Variant','Passat Variant'],['BMW','3er Touring','3er Touring'],['BMW','320d',null],['Audi','A4 Avant','A4 Avant'],['Mercedes','C-Klasse T-Modell','C-Klasse T-Modell'],['VW','Golf',null],['VW','Golf 1.5 TSI',null],['VW','Golf R',null],['VW','Golf R Variant','Golf Variant'],['BMW','M3 Touring','3er Touring'],['Audi','RS3','A3']])assert.equal(gewaehlt(marke,modell),erwartet,marke+' '+modell);
});

test('Jede Antwort findet genau ihr Auto, und jeder Kombi eines Kleinwagens oder Kompakten wird gefragt',()=>{
  for(const item of liste){
    const baujahr=item.von??item.bis??undefined,x=ausfuehrungen(liste,item.marke,item.modell,{baujahr,abEur});if(!x)continue;
    assert.ok(x.wahl.length>1&&x.wahl.some(w=>w.modell===x.modell),item.id);assert.equal(new Set(x.wahl.map(w=>w.modell)).size,x.wahl.length,item.id+' doppelt');
    for(const w of x.wahl){assert.notEqual(groesse(item.marke,w.modell,baujahr),'unbekannt',w.modell);const y=ausfuehrungen(liste,item.marke,w.modell,{baujahr,abEur});if(w.modell!==x.modell&&y?.modell===x.modell)assert.equal(y.gewaehlt,w.modell,item.marke+' '+w.modell);}
  }
  const grund=new Set(liste.map(item=>item.marke+' '+item.modell));
  for(const item of liste.filter(x=>x.aufbau==='mittelklasse'&&/ (Kombi|Combi|Variant|Turnier|SW|Break|Sportswagon|Sportstourer|Sports Tourer|Grandtour|Touring Sports|MCV|ST|Tourer|Caravan)$/.test(x.modell))){
    const basis=item.modell.split(' ')[0];if(grund.has(item.marke+' '+basis))assert.ok(ausfuehrungen(liste,item.marke,basis,{baujahr:item.von??item.bis,abEur})?.wahl.some(w=>w.modell===item.modell),item.marke+' '+item.modell);
  }
});

test('Lars trägt im Panel eine neue Ausführung ein: Die Frage erscheint ohne Programmänderung',()=>{
  const eigene=x=>mitFahrzeugliste({...ANGEBOT_V10,fahrzeuge:[x]}).fahrzeuge;
  assert.equal(ausfuehrungen(liste,'VW','ID.3',{baujahr:2024,abEur}),null);
  const mit=eigene({id:'neu',marke:'VW',modell:'ID.3 Kombi',aufbau:'mittelklasse'});
  assert.deepEqual(ausfuehrungen(mit,'VW','ID.3',{baujahr:2024,abEur}).wahl.map(x=>x.modell),['ID.3','ID.3 Kombi']);assert.equal(erkenneFahrzeug(mit,'VW','ID.3 Kombi',{baujahr:2024,abEur}).aufbau,'mittelklasse');
  const anders=eigene({id:'vw-golf-variant',marke:'VW',modell:'Golf Variant',aufbau:'van'});assert.equal(erkenneFahrzeug(anders,'VW','Golf Variant',{baujahr:2020,abEur}).aufbau,'van','Seine Korrektur gilt');
});
