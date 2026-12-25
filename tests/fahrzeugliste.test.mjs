// Fahrzeugliste und Erkennung (Lars, 25.12.2026): Marke, Modell und Baujahr ergeben die Größe von allein. Gleiche Dateien wie auf der Webseite.
import test from 'node:test';
import assert from 'node:assert/strict';
import {ANGEBOT_V10,FAHRZEUG_AUFBAUTEN,nurBegutachtung,validateAngebot} from '../src/konfigurator-angebot.mjs';
import {PRICE_MODEL_V10,quoteV10} from '../src/price-engine-v10.mjs';
import {fahrzeugliste,mitFahrzeugliste} from '../src/fahrzeugliste.mjs';
import {entpackeFahrzeuge,erkenneFahrzeug,jahreAuswahl,marken,markenAuswahl,modelleAuswahl,packeFahrzeuge} from '../src/fahrzeugerkennung.mjs';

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
