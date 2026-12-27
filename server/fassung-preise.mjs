// Codex-Befund P1 zu PR #125: Was Lars unter „Webseite & Preise“ veröffentlicht, gilt auch für neue Angebote und Aufträge im Panel.
// Diese Datei übersetzt die Live-Fassung (V10-Kennungen, ganze Euro) in den Panel-Katalog (Katalogkennungen, Cent). Sie rechnet keinen
// Endpreis: Das macht weiter catalogQuote mit diesen Werten. Der Test vergleicht jede Kombination mit der Preis-Engine.
// Der Datenkern wird erst beim Aufruf geladen (Notschalter aus: nie, siehe createApplication).
import {applyCatalogPrices} from '../src/website-catalog.mjs';
import {catalogIdFor,konfiguratorName,vehicleClasses} from '../src/catalog.mjs';
import {orteAufHeutigenStand} from '../src/datenkern.mjs';
import {readServicePrices} from '../src/worker.mjs';

// Im Panel hat jedes Extra einen Ab-Preis: die kleinste Stufe, die etwas kostet. Geringe Verschmutzung (0 €) ist kein Zusatz (Lars, 24.12.2026).
const STUFEN={tierhaare:['leicht','mittel','stark'],geruch:['leicht','deutlich','stark'],dachhimmel:['leicht','flecken','stark'],glas:['front']};
/** @param {Record<string,number>} stages @param {string[]} [reihe] */
const abPreis=(stages,reihe=[])=>reihe.map(stufe=>stages[stufe]).find(betrag=>betrag>0)??stages[reihe[0]];
// Größenfaktor je Katalogklasse. Kleinwagen und Kompakt sind im Katalog eine Klasse.
const CLASS={kompakt:'kompakt',suv:'mittelklasse',transporter:'van_transporter'};
// Pakete und Extras, die im Panel einen eigenen Preis haben. Fehlt eines in der Fassung, gilt der eingebaute.
const EXPECTED={packages:['classic','signature','ceramic','high_end'],extras:['tierhaare','geruch','dachhimmel','lederpflege','lederfarbe','alcantara','kunststoffpflege','felgen_ceramic','glas','motorraum','cabrio_reinigung','cabrio_impraegnierung','lederreparatur','textilreparatur']};

/** Preise, Größenfaktoren und Abholorte einer Freigabe, dazu Hinweise auf alles, was der Katalog nicht abbildet. @param {any} release */
export function publishedCatalog(release){
  const {packages,extras,vehicleClasses:classes,maxAmountGroups,bundles=[]}=release.priceModel;
  /** @type {Record<string,number>} */ const prices={};
  /** @type {Record<string,number>} */ const factors={};
  /** Eigene Klassenpreise der Pakete in Cent. @type {Record<string,Record<string,number>>} */ const classPrices={};
  /** @type {string[]} */ const notes=[];
  /** @param {'packages'|'extras'} kind @param {string} id @param {unknown} euro */
  const price=(kind,id,euro)=>{const catalogId=catalogIdFor(kind,id);if(catalogId&&Number.isSafeInteger(euro))prices[catalogId]=Number(euro)*100;};
  for(const [id,item] of Object.entries(packages))price('packages',id,item.basePriceEur);
  for(const [id,item] of Object.entries(extras))price('extras',id,item.stages?abPreis(item.stages,STUFEN[id]):item.priceEur);
  // In welchen Paketen ein Extra schon enthalten ist: gleich der Webseite, damit das Panel nichts doppelt berechnet.
  /** @type {Record<string,string[]>} */ const included={};
  for(const [id,item] of Object.entries(extras)){
    const catalogId=catalogIdFor('extras',id);
    if(catalogId)included[catalogId]=(item.includedIn??[]).map((/** @type {string} */pack)=>catalogIdFor('packages',pack)).filter(Boolean);
  }
  const missing=[...EXPECTED.packages.filter(id=>!packages[id]).map(id=>konfiguratorName('packages',id)),...EXPECTED.extras.filter(id=>!extras[id]).map(id=>konfiguratorName('extras',id))];
  if(missing.length)notes.push('Nicht in der veröffentlichten Fassung: '+missing.join(', ')+'. Dafür gilt im Panel der eingebaute Preis.');

  for(const klass of vehicleClasses){
    const published=classes[CLASS[klass.id]];
    if(published?.priceMode==='price')factors[klass.id]=published.factorPercent;
    else notes.push(klass.label+' hat in der Fassung keinen Größenfaktor (Preis nach Prüfung). Das Panel rechnet weiter mit '+klass.factorPercent+' %.');
  }
  for(const [id,item] of Object.entries(packages)){
    const catalogId=catalogIdFor('packages',id),own=vehicleClasses.filter(klass=>Object.hasOwn(item.classPricesEur??{},CLASS[klass.id]));
    if(catalogId&&own.length)classPrices[catalogId]=Object.fromEntries(own.map(klass=>[klass.id,item.classPricesEur[CLASS[klass.id]]*100]));
  }
  const small=classes.kleinwagen;
  if(small?.priceMode==='price'&&factors.kompakt!==undefined&&small.factorPercent!==factors.kompakt)
    notes.push('Kleinwagen haben in der Fassung '+small.factorPercent+' %. Das Panel kennt nur „Kompakt“ und rechnet mit '+factors.kompakt+' %.');

  // Feste Paketregeln im Panel-Katalog (src/catalog.mjs). Ändert die Fassung sie, sagt das Panel es, statt still anders zu rechnen.
  const sameArea=maxAmountGroups.length===1&&[...maxAmountGroups[0]].sort().join()==='alcantara,dachhimmel';
  if(!sameArea)notes.push('Die Höchstbetrag-Regel der Fassung weicht ab. Im Panel zählt bei Alcantara und Dachhimmel weiter nur der höhere Betrag.');
  // Der Höchstbetrag hängt an den genauen Stufen vom Fahrzeug. Das Panel kennt nur Ab-Preise und nennt ihn deshalb als Hinweis.
  for(const bundle of bundles)notes.push('Höchstbetrag '+bundle.maxEur+' € für '+bundle.label+': Trägst du im Angebot höhere Stufen ein, bitte zusammen höchstens diesen Betrag.');

  const places=orteAufHeutigenStand(release.pickup.places).map((/** @type {any} */place)=>({slug:place.id,name:place.name,free:place.pickupMode==='kostenlos'}));
  // Freigaben vor dem 24.12.2026 haben kein Angebot, dann gilt die eingebaute Regel (ab Signature).
  const holBring=release.angebot?.holBring.pakete.map((/** @type {string} */id)=>catalogIdFor('packages',id)).filter(Boolean);
  return {prices,rules:{factors,...(Object.keys(classPrices).length?{classPrices}:{}),included,roundTotalToNine:release.priceModel.roundTotalToNine===true,...(holBring?{holBring}:{}),places,minInteriorEur:release.pickup.minInteriorOrderEur},notes,revision:release.revision};
}

/** @param {string} event @param {unknown} error */
function warn(event,error){
  console.warn(JSON.stringify({component:'fassung-preise',event,detail:String(/** @type {any} */(error)?.message??error).slice(0,300)}));
}

/**
 * Für readServicePrices (src/worker.mjs). null = nichts veröffentlicht oder V10-Gate zu, dann gelten die eingebauten Werte.
 * Ein Fehler hält das Panel nicht an: eingebaute und eigene Preise, dazu ein sichtbarer Hinweis unter „Dienstleistungen“.
 * @param {any} env
 */
export async function publishedPrices(env){
  try{
    const {loadLiveRelease}=await import('../src/datenkern.mjs');
    const release=await loadLiveRelease(env.DB);
    return release?publishedCatalog(release):null;
  }catch(error){
    warn('load_failed',error);
    return {prices:{},notes:['Die veröffentlichten Preise lassen sich gerade nicht laden. Es gelten die eingebauten Preise und deine eigenen.']};
  }
}

/**
 * Der alte Leistungskatalog („Website“) speichert Preise in seinen Zeilen. Sie folgen beim Start und nach jeder Veröffentlichung
 * den geltenden Preisen, damit dort und in der öffentlichen Buchung nie ein alter Preis steht.
 * @param {any} env
 */
export async function syncCatalogPrices(env){
  try{await applyCatalogPrices(env,(await readServicePrices(env)).prices);}catch(error){warn('catalog_sync_failed',error);}
}
