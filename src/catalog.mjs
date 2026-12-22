// Geprüfter Auszug aus White-Gloss/glanz-buchung-meister, src/data/site.ts und src/data/prices.ts (Preissystem V10), 22.12.2026.
export const catalogCheckedAt='2026-12-22';
function catalogNeed(ok,message){if(!ok)throw Object.assign(new Error(message),{status:400});}
// Fester Kundenhinweis zu allen Preisen; gilt für Angebote, Vor-Ort-Annahme und PDFs.
export const priceNote='Stellt sich der Aufwand vor Ort als höher heraus, kann sich der Preis nach Absprache mit dem Kunden noch ändern.';
// Ausdrückliches Verlangen des sofortigen Beginns samt Kenntnis vom Erlöschen des Widerrufsrechts (§ 356 Abs. 4 BGB).
export const immediateStartNotice='Ich verlange ausdrücklich, dass White Gloss vor Ablauf der Widerrufsfrist mit der Ausführung beginnt. Mir ist bekannt, dass mein Widerrufsrecht bei vollständiger Vertragserfüllung erlischt.';
// Richtwerte für die Termindauer je Paket in Minuten (White-Gloss Ceramic ca. 2 Tage).
export const packageMinutes={basis:180,premium:360,keramik:2880};
// Existing requests may store only the pre-rename display name. Never rewrite their source.
const packageLegacyNames={basis:'Basisreinigung',premium:'Reinigung & Politur',keramik:'Keramikschutz'};
export function findPackage(nameOrId){
  if(typeof nameOrId!=='string')return undefined;
  return packages.find(p=>p.id===nameOrId||p.name===nameOrId||packageLegacyNames[p.id]===nameOrId);
}
// Preis-Konfigurator (V10) der Webseite: eigene Kennungen, keine Katalogpositionen. Hier nur Namen für die Anzeige, nie Preise.
// Gleich den Bezeichnungen in src/price-engine-v10.mjs (tests/website-fassung.test.mjs, K5). Unbekannte Kennungen bleiben stehen.
const konfiguratorNames={
  packages:{classic:'White-Gloss Classic',signature:'White-Gloss Signature',ceramic:'White-Gloss Ceramic',leasing:'Leasingrückgabe'},
  classes:{kleinwagen:'Kleinwagen',kompakt:'Kompakt',mittelklasse:'Mittelklasse, Limousine, SUV, Cabrio',van_transporter:'Van, Transporter',luxus:'Luxus',oldtimer:'Oldtimer'},
  extras:{tierhaare:'Tierhaare',geruch:'Geruch',dachhimmel:'Dachhimmel',lederpflege:'Lederpflege',alcantara:'Alcantara',felgen_ceramic:'Felgen (Demontage, Tiefenreinigung)',politur_dreistufig:'Dreistufige Politur',polymer:'Polymer-Upgrade'}
};
export function konfiguratorName(kind,id){return typeof id==='string'&&Object.hasOwn(konfiguratorNames[kind],id)?konfiguratorNames[kind][id]:id;}
export const vehiclePanels=['Motorhaube','Dach','Heckklappe / Kofferraum','Kotflügel vorne links','Kotflügel vorne rechts','Tür vorne links','Tür vorne rechts','Tür hinten links','Tür hinten rechts','Seitenteil hinten links','Seitenteil hinten rechts','Stoßfänger vorne','Stoßfänger hinten','Schweller links','Schweller rechts','A-Säule links','A-Säule rechts','Außenspiegel links','Außenspiegel rechts','Felgen','Scheiben','Innenraum'];
export const damageKinds=['Kratzer','Delle','Steinschlag','Lackabplatzer','Riss','Swirls / Hologramme','Ätzung / Vogelkot','Wasserflecken','Rost','Fleck / Verschmutzung','Brandloch','Sonstiges'];
export const soilingLevels=['','1 · Leicht','2 · Normal','3 · Stark','4 · Extrem'];
export const intakeChecks=[['valuablesRemoved','Wertsachen entnommen bzw. mit Kunde geklärt'],['warningLights','Warnleuchten im Kombiinstrument aktiv'],['damageKnown','Vorschäden mit dem Kunden besprochen'],['waterAvailable','Wasser vor Ort verfügbar'],['powerAvailable','Strom vor Ort verfügbar']];
export function extraIncluded(packageId,extraId){return packageId==='keramik'&&['glas','leder'].includes(extraId);}
// V10-Endpreis: ganze Euro mit Endziffer 9, nächstgelegen, Gleichstand nach oben. Gleich roundToNine der Preis-Engine (tests/catalog.test.mjs).
// Eigene Hilfsfunktion, weil diese Datei beim Bau ohne Importe in das Server-Bündel kopiert wird.
function catalogNine(cents){return Math.max(9,Math.floor((cents-400)/1000)*10+9)*100;}
// Betrag der Paketzeile. Der Größenfaktor gilt nur für das Paket. Die Rundung liegt auf dieser Zeile, damit Paket + Extras auf 9 enden.
export function packageLineCents(pack,klass,extrasCents=0,prices=null){
  return catalogNine(Math.round(catalogPrice(pack,prices)*klass.factorPercent/100)+extrasCents)-extrasCents;
}
// Extras kosten in jeder Fahrzeugklasse gleich viel. Alcantara und Dachhimmel können dieselbe Fläche betreffen: nur der höhere Betrag zählt.
export function extraAmounts(ids,prices=null){
  const amounts=new Map(ids.map(id=>[id,catalogPrice(extras.find(e=>e.id===id),prices)]));
  if(amounts.has('alcantara')&&amounts.has('dachhimmel'))amounts.set(amounts.get('alcantara')<amounts.get('dachhimmel')?'alcantara':'dachhimmel',0);
  return amounts;
}
export function pickupLabel(city){return city.name+' · '+(city.freePickup?'kostenlos':'Preis nach Entfernung'+(city.km?' ('+city.km+' km)':''));}
export function catalogQuote(selection,prices=null){
  const pack=packages.find(p=>p.id===selection.packageId),klass=vehicleClasses.find(c=>c.id===selection.classId);
  catalogNeed(pack&&klass,'Bitte Paket und Fahrzeugklasse auswählen.');
  catalogNeed(Array.isArray(selection.extraIds)&&selection.extraIds.every(id=>typeof id==='string'),'Zusatzoptionen sind ungültig.');
  const ids=[...new Set(selection.extraIds)];
  const chosen=ids.map(id=>extras.find(e=>e.id===id));
  catalogNeed(chosen.every(e=>e&&e.requestable),'Eine Zusatzoption ist unbekannt oder derzeit nicht buchbar.');
  const selectedExtras=chosen.filter(e=>!extraIncluded(pack.id,e.id));
  catalogNeed(['Kunde bringt','Abholung'].includes(selection.delivery),'Bitte Abholung oder Kunde bringt auswählen.');
  const city=selection.citySlug?cities.find(c=>c.slug===selection.citySlug):null;
  catalogNeed(!selection.citySlug||city,'Abholort ist unbekannt.');
  let distanceKm=null,pickupCents=0,pickupOnRequest=false,pickupIncluded=false;
  if(selection.delivery==='Abholung'){
    // Wie auf der Webseite: neun Orte kostenlos, sonst Preis nach Entfernung ohne festen Tarif. Die Kilometer sind nur eine Angabe.
    distanceKm=city?city.km:selection.pickupKm===''||selection.pickupKm==null?null:Number(selection.pickupKm);
    catalogNeed(distanceKm===null||Number.isFinite(distanceKm)&&distanceKm>=0&&distanceKm<=2000,'Bitte eine gültige einfache Abholentfernung in km angeben.');
    pickupIncluded=city?.freePickup===true;
    pickupOnRequest=!pickupIncluded;
    pickupCents=pickupIncluded?0:null;
    if(pickupOnRequest&&selection.customPickupCents!==undefined&&selection.customPickupCents!==''){
      pickupCents=Number(selection.customPickupCents);
      catalogNeed(Number.isSafeInteger(pickupCents)&&pickupCents>=0,'Individuelle Abholung bitte in ganzen Centbeträgen angeben.');
    }
  }
  const amounts=extraAmounts(selectedExtras.map(e=>e.id),prices);
  const extraLines=selectedExtras.map(e=>({id:e.id,name:e.name,amountCents:amounts.get(e.id),inspect:e.inspect}));
  const extrasCents=extraLines.reduce((sum,e)=>sum+e.amountCents,0);
  const packageCents=packageLineCents(pack,klass,extrasCents,prices);
  return {packageId:pack.id,packageName:pack.name,classId:klass.id,className:klass.label,packageCents,extras:extraLines,extrasCents,delivery:selection.delivery,city:city?.name??'',citySlug:city?.slug??'',distanceKm,pickupIncluded,pickupOnRequest,pickupCents,totalCents:pickupCents===null?null:packageCents+extrasCents+pickupCents,checkedAt:catalogCheckedAt};
}
export function manualCatalogSource(selection,prices=null){
  const quote=catalogQuote(selection,prices);
  // A pickup by distance without own price is recorded as "on request" with 0 € until priced.
  const pickupCents=quote.pickupCents??0;
  return {package:quote.packageName,packageId:quote.packageId,vehicleClass:quote.className,classId:quote.classId,extras:quote.extras.map(e=>e.name),extraIds:quote.extras.map(e=>e.id),delivery:quote.delivery,pickupKm:quote.distanceKm,amountCents:quote.packageCents+quote.extrasCents+pickupCents,pickupCents,pickupOnRequest:quote.pickupCents===null,...(quote.city?{city:quote.city,citySlug:quote.citySlug}:{}),catalogQuote:quote};
}
export const vehicleClasses = [
  {
    "id": "kompakt",
    "label": "Kompaktklasse",
    "hint": "Kleinwagen und Kompaktwagen bis 4,30 m",
    "factorPercent": 100
  },
  {
    "id": "suv",
    "label": "SUV / Limousine",
    "hint": "Mittelklasse, Kombi, SUV bis 5,00 m",
    "factorPercent": 125
  },
  {
    "id": "transporter",
    "label": "Transporter",
    "hint": "Vans und Nutzfahrzeuge über 5,00 m; Grenzfälle klären wir vor Auftragsannahme",
    "factorPercent": 155
  }
];

export const packages = [
  {
    "id": "basis",
    "name": "White-Gloss Classic",
    "priceCents": 16900,
    "duration": "ca. 3 Std.",
    "scopeSummary": "Innen- und Außenreinigung",
    "conditionNote": "Verschmutzung und Materialzustand vor Beginn prüfen.",
    "items": [
      "Handwäsche mit pH-neutralem Shampoo",
      "Felgen- und Reifenreinigung",
      "Innenraum: saugen, entstauben, materialgerecht reinigen",
      "Scheiben innen und außen",
      "Sprühversiegelung, Haltbarkeit ca. 3 Monate"
    ]
  },
  {
    "id": "premium",
    "name": "White-Gloss Signature",
    "priceCents": 37900,
    "duration": "ca. 6 Std.",
    "scopeSummary": "Tiefenreinigung & Lackpolitur – ideal zur Leasingrückgabe",
    "conditionNote": "Umfang und Eignung der Politur nach Prüfung des Lackzustands festlegen.",
    "items": [
      "Alle Leistungen des Pakets White-Gloss Classic",
      "Entfernung von Lackablagerungen mit Reinigungsknete und Eisenentferner",
      "Einstufige Lackpolitur für gleichmäßigen Glanz",
      "Tiefenreinigung von Innenraum und Textilien",
      "Wachs, Haltbarkeit ca. 6 Monate"
    ]
  },
  {
    "id": "keramik",
    "name": "White-Gloss Ceramic",
    "priceCents": 89900,
    "duration": "ca. 2 Tage",
    "scopeSummary": "Alle Leistungen aus Signature inklusive mehrstufiger Lackkorrektur & Keramikversiegelung",
    "conditionNote": "Umfang der Lackkorrektur nach Lackzustand und Messwerten festlegen; Keramik ersetzt den Wachsauftrag.",
    "items": [
      "Reinigung und Innenraumpflege wie im Paket White-Gloss Signature; Keramikversiegelung ersetzt den Wachsauftrag",
      "Lackdickenmessung",
      "Mehrstufige Politur und Lackkorrektur, soweit der Lackzustand es zulässt",
      "Keramikversiegelung mit Abperleffekt und passenden Pflegehinweisen",
      "Glas- und Felgenversiegelung für Rundumschutz",
      "Lederpflege und Tiefenimprägnierung im Innenraum"
    ]
  }
];

export const extras = [
  {
    "id": "felgen",
    "name": "Felgenreinigung und Versiegelung",
    "hint": "Felgen demontiert, tiefengereinigt und versiegelt",
    "priceCents": 11900,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "ozon",
    "name": "Geruchsbehandlung mit Ozon",
    "hint": "Ozonbehandlung gegen Nikotin-, Tier- und Feuchtigkeitsgerüche",
    "priceCents": 5000,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "motor",
    "name": "Motorraumreinigung",
    "hint": "Schonende Nassreinigung des Motorraums mit anschließender Kunststoffpflege",
    "priceCents": 9900,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "leder",
    "name": "Lederpflege",
    "hint": "Tiefenreinigung und Imprägnierung aller Lederflächen",
    "priceCents": 14900,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "alcantara",
    "name": "Alcantarareinigung",
    "hint": "Faserschonende Reinigung von Sitzen, Lenkrad und Dachhimmel",
    "priceCents": 9900,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "dachhimmel",
    "name": "Dachhimmelreinigung",
    "hint": "Entfernung von Flecken und Grauschleiern, soweit der Materialzustand es zulässt",
    "priceCents": 3900,
    "group": "pflege",
    "inspect": true,
    "requestable": true
  },
  {
    "id": "scheinwerfer",
    "name": "Scheinwerferaufbereitung",
    "hint": "Derzeit nicht buchbar: Verfahren und Zulässigkeit müssen geklärt werden.",
    "priceCents": 9900,
    "group": "pflege",
    "inspect": false,
    "requestable": false
  },
  {
    "id": "glas",
    "name": "Scheibenversiegelung",
    "hint": "Versiegelung von Front- und Seitenscheiben für besseres Abperlen und weniger Wischergeräusche",
    "priceCents": 9900,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "keramik-ultra",
    "name": "Zusätzliche Keramikschichten",
    "hint": "Zusätzlicher Schichtaufbau, nur nach Prüfung des Lacks",
    "priceCents": 69900,
    "group": "pflege",
    "inspect": true,
    "requestable": false,
    "retired": true
  },
  {
    "id": "cabrio",
    "name": "Cabrioverdeckpflege",
    "hint": "Reinigung und Imprägnierung von Stoff- oder Vinylverdecken",
    "priceCents": 17900,
    "group": "pflege",
    "inspect": true,
    "requestable": true
  },
  {
    "id": "tierhaar",
    "name": "Tierhaarentfernung",
    "hint": "Zusätzliche Entfernung von Tierhaaren aus Polstern, Teppichen und Kofferraum",
    "priceCents": 3000,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "leder-repair",
    "name": "Lederreparatur",
    "hint": "Reparatur von Brandlöchern, Rissen und kleinen Löchern nach Materialprüfung",
    "priceCents": 13900,
    "group": "reparatur",
    "inspect": true,
    "requestable": true
  },
  {
    "id": "stoff-loch",
    "name": "Textilreparatur",
    "hint": "Reparatur an Sitz, Teppich oder Dachhimmel, sofern das Gewebe geeignet ist",
    "priceCents": 11900,
    "group": "reparatur",
    "inspect": true,
    "requestable": true
  }
];

// Gleiche Orte wie auf der Webseite. freePickup = Hol- und Bringservice kostenlos (Lars, 16.12.2026, für alle Pakete).
// Die Kilometer gelten bis zur Ortsmitte und dienen nur der Orientierung; null = auf der Webseite nicht angegeben.
export const cities = [
  {
    "slug": "horb-am-neckar",
    "name": "Horb am Neckar",
    "km": 0,
    "freePickup": true
  },
  {
    "slug": "sulz-am-neckar",
    "name": "Sulz am Neckar",
    "km": 12,
    "freePickup": true
  },
  {
    "slug": "empfingen",
    "name": "Empfingen",
    "km": 10,
    "freePickup": true
  },
  {
    "slug": "voehringen",
    "name": "Vöhringen",
    "km": 17,
    "freePickup": true
  },
  {
    "slug": "dornhan",
    "name": "Dornhan",
    "km": 20
  },
  {
    "slug": "dornstetten",
    "name": "Dornstetten",
    "km": 19,
    "freePickup": true
  },
  {
    "slug": "schopfloch",
    "name": "Schopfloch",
    "km": 11,
    "freePickup": true
  },
  {
    "slug": "nagold",
    "name": "Nagold",
    "km": 20
  },
  {
    "slug": "rottenburg-am-neckar",
    "name": "Rottenburg am Neckar",
    "km": 25
  },
  {
    "slug": "freudenstadt",
    "name": "Freudenstadt",
    "km": 30,
    "freePickup": true
  },
  {
    "slug": "lossburg",
    "name": "Loßburg",
    "km": null,
    "freePickup": true
  },
  {
    "slug": "alpirsbach",
    "name": "Alpirsbach",
    "km": null,
    "freePickup": true
  },
  {
    "slug": "baiersbronn",
    "name": "Baiersbronn",
    "km": null
  },
  {
    "slug": "oberndorf-am-neckar",
    "name": "Oberndorf am Neckar",
    "km": 30
  },
  {
    "slug": "herrenberg",
    "name": "Herrenberg",
    "km": 35
  },
  {
    "slug": "tuebingen",
    "name": "Tübingen",
    "km": 35
  },
  {
    "slug": "calw",
    "name": "Calw",
    "km": 40
  },
  {
    "slug": "balingen",
    "name": "Balingen",
    "km": 45
  },
  {
    "slug": "rottweil",
    "name": "Rottweil",
    "km": 45
  },
  {
    "slug": "boeblingen",
    "name": "Böblingen",
    "km": 50
  },
  {
    "slug": "reutlingen",
    "name": "Reutlingen",
    "km": 50
  },
  {
    "slug": "sindelfingen",
    "name": "Sindelfingen",
    "km": 52
  }
];

// Website baseline stays immutable; only browser sessions apply panel defaults to display objects.
export const websiteServicePrices=Object.freeze(Object.fromEntries([...packages,...extras].map(item=>[item.id,item.priceCents])));
export function catalogPrice(item,prices=null){return prices&&Object.hasOwn(prices,item.id)?prices[item.id]:item.priceCents;}
export function applyServicePrices(prices={}){for(const item of [...packages,...extras])item.priceCents=Object.hasOwn(prices,item.id)?prices[item.id]:websiteServicePrices[item.id];}
export function normalizeServicePrices(input){
  catalogNeed(input&&typeof input==='object'&&!Array.isArray(input),'Dienstleistungspreise fehlen.');
  const result={};
  for(const [id,value] of Object.entries(input)){
    catalogNeed([...packages,...extras].some(item=>item.id===id&&(item.requestable!==false)),'Dienstleistung ist unbekannt oder nicht buchbar.');
    catalogNeed(Number.isSafeInteger(value)&&value>=0&&value<=10000000,'Preis muss zwischen 0 und 100.000 Euro in ganzen Cent liegen.');
    result[id]=value;
  }
  return result;
}
