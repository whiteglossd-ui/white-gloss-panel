// Datenkern „Panel als Zentrale“ (Etappe 2A, Inhalte ab 2B): Arbeitsstand (Entwurf) und unveränderliche Freigaben.
// Zwei Schichten: Alle Änderungen landen nur im Arbeitsstand. Live wirkt ausschließlich eine Freigabe
// (dk_releases), die nur der Betreiber anlegt – und auch die erst, wenn das V10-Gate offen ist (F1 A).
// Regeln: nie löschen (Papierkorb), jede Änderung im Protokoll (Trigger mit Wächter), Version Pflicht,
// Probe-Laden vor jedem Schreiben, KI und Mitarbeiter nur Entwürfe.
// Eine Freigabe enthält Preismodell, Abholung und Inhalte (src/datenkern-inhalte.mjs) als einen geprüften Stand.
// Noch NICHT in src/schema.mjs eingebunden (Build-Falle, siehe src/datenkern-schema.mjs).
import {PRICE_MODEL_V10,MAX_AMOUNT_EUR,validatePriceModel,priceDeviations,quoteV10,roundToNine} from './price-engine-v10.mjs';
import {ACTOR_KINDS,DATENKERN_SCHEMA,DATENKERN_TABLES,ENTRY_STATUSES,ID_PATTERN,ISO_TIME} from './datenkern-schema.mjs';
import {ANGEBOT_FELDER,ANGEBOT_V10,fahrzeugSchluessel,validateAngebot} from './konfigurator-angebot.mjs';
import {markeOffiziell} from './fahrzeugerkennung.mjs';
import {fahrzeugliste} from './fahrzeugliste.mjs';
import {MARKEN_SPALTEN,markenKurz,ohneLeasingMarke} from './preismarken.mjs';
import {ZEIT_MELDUNG,buildContent,contentSeedRows,nenntDauer,textProblems,validateContent,openingHoursDeviations,gepflegteAngaben} from './datenkern-inhalte.mjs';
export {DATENKERN_SCHEMA,DATENKERN_TABLES} from './datenkern-schema.mjs';

/** V10-Gate: Solange geschlossen, liefert loadLiveRelease nichts, auch nach einer Freigabe. Geöffnet per eigenem PR nach Lars' Freigabe (22.12.2026). */
export const V10_LIVE_GATE=Object.freeze({open:true,reason:'V10 freigegeben (Lars, 22.12.2026). Live wirkt nur eine Freigabe aus dem Editor. Ohne Freigabe gelten die eingebauten Preise: Classic 169 €, Signature 379 €, Ceramic 599 €, High End 1.199 €.'});

/**
 * Orte mit kostenlosem Hol- und Bringservice (Faktenblatt 3).
 * PLZ: öffentliche PLZ-Verzeichnisse, geprüft 21.12.2026. aliases: Schreibweisen und Teilorte, die die Webseite
 * für den Ort ausdrücklich nennt (site.ts, city-area-pages.ts). unconfirmedAliases: amtliche Teilorte laut
 * Gemeinde (horb.de/Stadtteile, Hauptsatzung Loßburg § 6), für die die Webseite nichts zusagt: nach Prüfung (O9).
 */
export const PICKUP_PLACES=Object.freeze([
  {id:'horb-am-neckar',name:'Horb am Neckar',postalCodes:['72160'],aliases:['Horb'],
    unconfirmedAliases:['Ahldorf','Altheim','Betra','Bildechingen','Bittelbronn','Dettensee','Dettingen','Dettlingen','Dießen','Grünmettstetten','Ihlingen','Isenburg','Mühlen','Mühringen','Nordstetten','Rexingen','Talheim']},
  {id:'voehringen',name:'Vöhringen',postalCodes:['72189'],aliases:['Vöhringen (Württemberg)','Vöhringen Württ','Wittershausen'],unconfirmedAliases:[]},
  {id:'sulz-am-neckar',name:'Sulz am Neckar',postalCodes:['72172'],aliases:['Sulz','Fischingen','Glatt','Holzhausen'],unconfirmedAliases:[]},
  {id:'schopfloch',name:'Schopfloch',postalCodes:['72296'],aliases:['Schopfloch (Schwarzwald)','Schopfloch Kr Freudenstadt','Oberiflingen','Unteriflingen'],unconfirmedAliases:[]},
  {id:'dornstetten',name:'Dornstetten',postalCodes:['72280'],aliases:['Aach','Hallwangen'],unconfirmedAliases:[]},
  {id:'empfingen',name:'Empfingen',postalCodes:['72186'],aliases:['Wiesenstetten','Dommelsberg'],unconfirmedAliases:[]},
  {id:'freudenstadt',name:'Freudenstadt',postalCodes:['72250'],aliases:['Wittlensweiler','Musbach','Grüntal','Kniebis'],unconfirmedAliases:[]},
  {id:'lossburg',name:'Loßburg',postalCodes:['72290'],aliases:[],
    unconfirmedAliases:['Betzweiler','Wälde','Betzweiler-Wälde','Lombach','Schömberg','Sterneck','24-Höfe','Vierundzwanzig Höfe','Wittendorf']},
  {id:'alpirsbach',name:'Alpirsbach',postalCodes:['72275'],aliases:['Peterzell','Reinerzau','Römlinsdorf'],unconfirmedAliases:[]},
  // Neun weitere Orte (Lars, 26.12.2026), auf der Webseite seit 27.12.2026 (PR #161).
  {id:'bad-rippoldsau-schapbach',name:'Bad Rippoldsau-Schapbach',postalCodes:['77776'],aliases:[],unconfirmedAliases:[]},
  {id:'baiersbronn',name:'Baiersbronn',postalCodes:['72270'],aliases:[],unconfirmedAliases:[]},
  {id:'eutingen-im-gaeu',name:'Eutingen im Gäu',postalCodes:['72184'],aliases:[],unconfirmedAliases:[]},
  {id:'glatten',name:'Glatten',postalCodes:['72293'],aliases:[],unconfirmedAliases:[]},
  {id:'groembach',name:'Grömbach',postalCodes:['72294'],aliases:[],unconfirmedAliases:[]},
  {id:'pfalzgrafenweiler',name:'Pfalzgrafenweiler',postalCodes:['72285'],aliases:[],unconfirmedAliases:[]},
  {id:'seewald',name:'Seewald',postalCodes:['72297'],aliases:[],unconfirmedAliases:[]},
  {id:'waldachtal',name:'Waldachtal',postalCodes:['72178'],aliases:[],unconfirmedAliases:[]},
  {id:'woernersberg',name:'Wörnersberg',postalCodes:['72299'],aliases:[],unconfirmedAliases:[]}
].map(place=>Object.freeze(place)));
export const FREE_PICKUP_PLACES=Object.freeze(PICKUP_PLACES.map(place=>[place.id,place.name]));
/** Die neun kostenlosen Orte bis zum 26.12.2026. */
const ORTE_FRUEHER=['horb-am-neckar','voehringen','sulz-am-neckar','schopfloch','dornstetten','empfingen','freudenstadt','lossburg','alpirsbach'];
/**
 * Eine Freigabe mit genau den früheren neun Orten hat Lars bei den Orten nie geändert. Dann gelten sofort die heutigen Orte, wie bei den
 * Texten der Seiten (aufHeutigenStand). Orte, die in der Freigabe schon mit eigener Regel stehen, bleiben unverändert.
 * @param {any[]} places @returns {any[]}
 */
export function orteAufHeutigenStand(places){
  const frei=places.filter(place=>place.pickupMode==='kostenlos').map(place=>place.id);
  if(frei.length!==ORTE_FRUEHER.length||!ORTE_FRUEHER.every(id=>frei.includes(id)))return places;
  return [...places,...PICKUP_PLACES.filter(place=>!places.some(item=>item.id===place.id)).map(place=>({...place,pickupMode:'kostenlos'}))];
}

/** Einstellungen, die der Datenkern kennt. Andere Kennungen werden abgelehnt. */
const SETTINGS=Object.freeze({
  preismodell_version:value=>typeof value==='string'&&value.trim().length>0,
  hoechstbetrag_gruppen:value=>Array.isArray(value),
  extra_buendel:value=>Array.isArray(value),
  summe_auf_neun:value=>typeof value==='boolean',
  abholung_mindestwert_innen_eur:value=>Number.isInteger(value)&&value>=0&&value<=MAX_AMOUNT_EUR,
  abholung_sonst:value=>value==='nach_pruefung',
  // Angebot des Konfigurators. Die genaue Prüfung macht validateAngebot.
  hol_bring_pakete:value=>Array.isArray(value),
  luxus_marken:value=>Array.isArray(value),
  oldtimer_jahre:value=>Number.isInteger(value),
  begutachtung_ab_eur:value=>Number.isInteger(value),
  upgrade_bis_eur:value=>Number.isInteger(value)
});

const SEED_ACTOR='system:faktenblatt-v10';
const bit=value=>value?1:0;
const json=value=>value===undefined||value===null?null:JSON.stringify(value);

/** Umfang, Standzeit und Garantie eines Pakets als Startwert. @param {string} id */
function paketAngebot(id){
  const item=ANGEBOT_V10.pakete.find(paket=>paket.id===id);
  return {enthalten:json(item?.enthalten??[]),standzeit:item?.standzeit??null,garantie:item?.garantie??null,im_konfigurator:bit(item)};
}

/** Startwerte aus dem Faktenblatt V10 für den Arbeitsstand. Live wirkt davon nichts ohne Freigabe. */
export function datenkernSeedRows(model=PRICE_MODEL_V10){
  const rows=[];
  const push=(table,values)=>rows.push({table,values});
  Object.entries(model.packages).forEach(([id,pkg],index)=>push('dk_packages',{id,label:pkg.label,base_price_eur:pkg.basePriceEur,lack_surcharge:bit(pkg.lackSurcharge),listed_as_from:bit(pkg.listedAsFrom),durations:json(pkg.durations),aufschlaege:json(pkg.surcharges),klassenpreise:json(pkg.classPricesEur),...paketAngebot(id),sort_order:index*10}));
  Object.entries(model.vehicleClasses).forEach(([id,vehicle],index)=>push('dk_vehicle_classes',{id,label:vehicle.label,factor_percent:vehicle.factorPercent,price_mode:vehicle.priceMode,sort_order:index*10}));
  let order=0;
  for(const [area,stages] of Object.entries(model.surcharges))for(const [stage,amount] of Object.entries(stages))
    push('dk_price_rules',{id:`aufschlag:${area}:${stage}`,kind:'aufschlag',rule_key:area,stage,label:`Aufschlag ${area} ${stage}`,amount_eur:amount,before_factor:bit(area==='innen'),rule_kind:'aufschlag',sort_order:(order++)*10});
  for(const [key,extra] of Object.entries(model.extras)){
    const base={kind:'extra',rule_key:key,only_for:json(extra.onlyFor),included_in:json(extra.includedIn),rule_kind:extra.kind||'extra',im_konfigurator:bit(ANGEBOT_V10.extras.some(item=>item.id===key))};
    if(extra.stages)for(const [stage,amount] of Object.entries(extra.stages))
      push('dk_price_rules',{...base,id:`extra:${key}:${stage}`,stage,label:extra.label,amount_eur:amount,from_price:bit((extra.fromStages||[]).includes(stage)),guide_value:bit((extra.guideStages||[]).includes(stage)),sort_order:(order++)*10});
    else push('dk_price_rules',{...base,id:`extra:${key}`,stage:'',label:extra.label,amount_eur:extra.priceEur??0,auf_anfrage:bit(extra.priceEur===null),from_price:bit(extra.from),sort_order:(order++)*10});
  }
  for(const rule of model.noPriceRules)push('dk_no_price_rules',{id:`${rule.vehicleClass}:${rule.package}:${rule.conditionStage}`,vehicle_class_id:rule.vehicleClass,package_id:rule.package,condition_stage:rule.conditionStage,protected:1,note:'Kein Online-Preis (Faktenblatt 2.7)'});
  PICKUP_PLACES.forEach((place,index)=>push('dk_places',{id:place.id,name:place.name,pickup_mode:'kostenlos',postal_codes:json(place.postalCodes),aliases:json(place.aliases),unconfirmed_aliases:json(place.unconfirmedAliases),note:null,sort_order:index*10}));
  push('dk_settings',{id:'preismodell_version',label:'Preismodell',value:json(model.version)});
  push('dk_settings',{id:'hoechstbetrag_gruppen',label:'Extras mit Höchstbetrag bei gemeinsamer Wahl',value:json(model.maxAmountGroups)});
  push('dk_settings',{id:'extra_buendel',label:'Höchstbetrag für mehrere Extras zusammen',value:json(model.bundles)});
  push('dk_settings',{id:'summe_auf_neun',label:'Auch die Summe mit Extras auf 9 enden lassen',value:json(model.roundTotalToNine)});
  push('dk_settings',{id:'abholung_mindestwert_innen_eur',label:'Mindestauftragswert für kostenlose Abholung bei reinen Innenarbeiten',value:json(200)});
  push('dk_settings',{id:'abholung_sonst',label:'Abholung außerhalb der kostenlosen Orte',value:json('nach_pruefung')});
  push('dk_settings',{id:'hol_bring_pakete',label:'Hol- und Bringservice für diese Pakete',value:json(ANGEBOT_V10.holBring.pakete)});
  push('dk_settings',{id:'luxus_marken',label:'Luxusmarken ohne Festpreis',value:json(ANGEBOT_V10.begutachtung.luxusMarken)});
  push('dk_settings',{id:'oldtimer_jahre',label:'Oldtimer ab diesem Alter (Jahre)',value:json(ANGEBOT_V10.begutachtung.oldtimerJahre)});
  push('dk_settings',{id:'begutachtung_ab_eur',label:'Begutachtung ab diesem Neupreis (€)',value:json(ANGEBOT_V10.begutachtung.abEur)});
  push('dk_settings',{id:'upgrade_bis_eur',label:'Hinweis auf das größere Paket bis zu diesem Aufpreis (€)',value:json(ANGEBOT_V10.upgradeBisEur)});
  ANGEBOT_V10.express.forEach((item,index)=>push('dk_express',{id:item.id,label:item.label,preis_kompakt:item.preise.kompakt,preis_suv:item.preise.suv,preis_transporter:item.preise.transporter,sort_order:index*10}));
  ANGEBOT_V10.partner.forEach((item,index)=>push('dk_partner',{id:item.id,label:item.label,preis_eur:item.preisEur,sort_order:index*10}));
  ANGEBOT_V10.empfehlungen.forEach((item,index)=>push('dk_empfehlungen',{id:item.id,label:item.titel,paket:item.paket,bedingungen:json(item.wenn),text:item.text,sort_order:index*10}));
  fahrzeugliste().forEach((item,index)=>push('dk_fahrzeuge',{id:item.id,marke:item.marke,modell:item.modell,aufbau:item.aufbau,baujahr_von:item.von,baujahr_bis:item.bis,weitere_namen:json(item.namen),
    verdeck:bit(item.verdeck),oben:bit(item.oben),wert_eur:item.wertEur,sort_order:index*10}));
  return rows;
}

/** Marke und Modell ohne Schreibweise: „VW Golf“ und „Volkswagen golf“ sind dasselbe. @param {{marke:string,modell:string}} item */
const modellSchluessel=item=>fahrzeugSchluessel(markeOffiziell(item.marke))+' '+fahrzeugSchluessel(item.modell);

function fail(message,status){throw Object.assign(new Error(message),{status});}
function need(ok,message,status=400){if(!ok)fail(message,status);}
const nowIso=()=>new Date().toISOString();
/** Zeit für die nächste Änderung: nie gleich oder älter als die letzte (der Trigger verlangt eine neue Zeit). */
const nextTime=(now,previous)=>!previous||now>previous?now:new Date(Date.parse(previous)+1).toISOString();

/** Übersetzt Datenbank-Sperren in klare Meldungen mit HTTP-Status. */
function mapDbError(error){
  const message=String(error?.message||error);
  /** @type {[RegExp,number,string?][]} */
  const rules=[[/Version veraltet/,409],[/UNIQUE constraint failed/,409,'Kennung oder Regel existiert schon (auch im Papierkorb).'],[/Nur der Betreiber|nur Entwürfe|nur der Betreiber/,403],
    [/Geschützte|unveränderlich|neue Zeit|lückenlos|neuer sein/,409],[/CHECK constraint failed/,422,'Ungültiger Wert: Die Datenbank hat ihn abgelehnt.']];
  for(const [pattern,status,text] of rules)if(pattern.test(message))return Object.assign(new Error(text||message),{status,cause:error});
  return error;
}
async function write(promise){try{return await promise;}catch(error){throw mapDbError(error);}}

function tableSpec(table){need(Object.hasOwn(DATENKERN_TABLES,table),'Unbekannte Datenkern-Tabelle.');return DATENKERN_TABLES[table];}
function checkActor(actor,actorKind,now){
  need(typeof actor==='string'&&actor.trim().length>0&&actor.length<=120,'Wer ändert, muss angegeben sein.');
  need(ACTOR_KINDS.includes(actorKind),'Unbekannte Rolle.');
  need(typeof now==='string'&&ISO_TIME.test(now),'Zeit bitte als ISO-Zeit mit Millisekunden (…T…Z).');
}
const ownerOnly=(actorKind,what)=>need(actorKind==='betreiber',what+' darf nur der Betreiber.',403);
/**
 * B-2 (Antigravity, Lars 22.12.2026): Preise, Einstellungen (Höchstbeträge, Abholung), Fotos, Foto-Zuordnung und der Editor
 * „Preise, Texte & Fotos“ (Bausteine „preistext:…“) nur der Betreiber. KI und Mitarbeiter legen dafür auch keine Entwürfe an.
 * Gilt in der Engine, also für API, Mitarbeiterweg, KI über MCP und KI-Assistent gleich.
 */
const OWNER_ONLY_TABLES=Object.freeze(['dk_packages','dk_vehicle_classes','dk_price_rules','dk_no_price_rules','dk_settings','dk_bausteine','dk_express','dk_partner','dk_empfehlungen','dk_fahrzeuge','dk_media']);
const EDITOR_PREFIX='preistext:';
function ownerOnlyDraft(actorKind,table,id,values){
  if(actorKind==='betreiber')return;
  need(!OWNER_ONLY_TABLES.includes(table),'Preise, Einstellungen und Fotos ändert nur Lars (Betreiber). KI und Mitarbeiter legen dafür keine Entwürfe an.',403);
  need(!String(id).startsWith(EDITOR_PREFIX),'Der Editor „Preise, Texte & Fotos“ gehört nur Lars (Betreiber).',403);
  need(!Object.hasOwn(values,'media_ids'),'Fotos ordnet nur Lars (Betreiber) zu.',403);
}
/** B-6 (Antigravity, Lars 22.12.2026): Editor strikt nur Lars, auch für Texte, FAQ, Leistungen und Orte. Mitarbeiter sehen nur. */
const noStaffWrites=actorKind=>need(actorKind!=='mitarbeiter','Inhalte der Webseite ändert nur Lars (Betreiber). Mitarbeiter sehen sie nur.',403);
const checkNote=note=>need(note===null||(typeof note==='string'&&note.length<=500),'Notiz: höchstens 500 Zeichen.');

/** Wandelt einen Eingabewert in den gespeicherten Wert um. Ungültiges wird abgelehnt, bevor es die Datenbank erreicht. */
function toDb(type,value,column){
  const bad=hint=>fail('Feld „'+column+'“: '+hint,422);
  const optional=type.endsWith('?');
  if(optional&&value===null)return null;
  switch(type.replace('?','')){
    case 'text':if(typeof value!=='string')bad('Text erwartet.');return MARKEN_SPALTEN.includes(column)?markenKurz(value):ohneLeasingMarke(value);
    case 'int':if(!Number.isInteger(value))bad('nur ganze Zahl.');return value;
    case 'bool':if(value===true||value===1)return 1;if(value===false||value===0)return 0;return bad('nur ja oder nein.');
    case 'json':if(!value||typeof value!=='object')bad('Liste oder Objekt erwartet.');return JSON.stringify(value);
    case 'value':if(value===undefined)bad('Wert fehlt.');return JSON.stringify(value);
    default:return bad('unbekannte Feldart.');
  }
}

/** Legt die Datenkern-Tabellen an (idempotent). */
export async function applyDatenkernSchema(db){
  await db.batch(DATENKERN_SCHEMA.map(sql=>db.prepare(sql)));
}

/** Schreibt die Startwerte (Preise, Orte, Öffnungszeiten, Slogan) in den Arbeitsstand. Vorhandenes bleibt unverändert. Live wirkt nichts. */
export async function seedDatenkern(db,{now=nowIso()}={}){
  // Lars hat ein Modell schon selbst eingetragen: Sein Eintrag gilt, der aus der Startliste kommt nicht dazu.
  const eigene=new Set((await db.prepare(`SELECT marke,modell FROM dk_fahrzeuge f WHERE deleted_at IS NULL AND EXISTS(SELECT 1 FROM dk_change_log l
    WHERE l.entity='dk_fahrzeuge' AND l.entity_id=f.id AND l.before_json IS NULL AND l.actor_kind<>'system')`).all()).results.map(modellSchluessel));
  const rows=[...datenkernSeedRows().filter(({table,values})=>table!=='dk_fahrzeuge'||!eigene.has(modellSchluessel(values))),...contentSeedRows()]
    .map(({table,values})=>({table,row:{...values,status:'aktiv',updated_at:now,updated_by:SEED_ACTOR,updated_by_kind:'system'}}));
  // Aufeinanderfolgende Zeilen mit denselben Spalten gehen in einem Befehl in die Datenbank. Reihenfolge, Sperren und Protokoll
  // bleiben gleich. Einzeln kostete die Fahrzeugliste (über 1.100 Autos) bei jedem Start mehr als eine halbe Sekunde.
  /** @type {{table:string,columns:string[],rows:any[]}[]} */ const gruppen=[];
  for(const {table,row} of rows){
    const columns=Object.keys(row),letzte=gruppen.at(-1);
    if(letzte?.table===table&&letzte.columns.join()===columns.join())letzte.rows.push(row);else gruppen.push({table,columns,rows:[row]});
  }
  // 2E-2K: DO NOTHING für jede Eindeutigkeit (nicht nur id): Belegt ein eigener Eintrag schon den Schlüssel eines später
  // hinzugekommenen Startwerts, gewinnt der eigene Eintrag und der Start bricht nicht ab. („WHERE true“ verlangt SQLite vor ON CONFLICT.)
  const statements=gruppen.map(({table,columns,rows})=>db.prepare(`INSERT INTO ${table}(${columns.join(',')})
    SELECT ${columns.map(column=>`json_extract(value,'$.${column}')`).join(',')} FROM json_each(?) WHERE true ORDER BY key ON CONFLICT DO NOTHING`).bind(json(rows)));
  await db.batch(statements);
}

/**
 * Etappe 7T: Texte, FAQ und SEO für /konfigurator (Textpaket #125) als Entwürfe. Nie aktiv ohne Lars.
 * DO NOTHING: Hat Lars einen Eintrag geändert, gelöscht (Papierkorb) oder selbst angelegt, bleibt seiner.
 */
export async function seedKonfiguratorTexte(db,{now=nowIso()}={}){
  const {konfiguratorTexteVorlage,KONFIGURATOR_TEXTE_FRUEHER}=await import('./konfigurator-texte-vorlage.mjs');
  const vorlage=konfiguratorTexteVorlage();
  const statements=vorlage.map(({table,values})=>{
    const row={...values,status:'entwurf',updated_at:now,updated_by:SEED_ACTOR,updated_by_kind:'system'};
    const columns=Object.keys(row);
    return db.prepare(`INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')}) ON CONFLICT DO NOTHING`).bind(...columns.map(column=>row[column]));
  });
  // Überholte Startentwürfe austauschen, nur wenn zuletzt das System sie geschrieben hat (Lars, Mitarbeiter oder KI: bleibt).
  for(const [table,id,alt] of KONFIGURATOR_TEXTE_FRUEHER){
    const column=table==='dk_faq'?'answer':'body',neu=vorlage.find(row=>row.table===table&&row.values.id===id).values[column];
    statements.push(db.prepare(`UPDATE ${table} SET ${column}=?,version=version+1,updated_at=?,updated_by=?,updated_by_kind='system' WHERE id=? AND status='entwurf' AND updated_by=? AND deleted_at IS NULL AND ${column}=? AND updated_at<?`)
      .bind(neu,now,SEED_ACTOR,id,SEED_ACTOR,alt,now));
  }
  await db.batch(statements);
}

/**
 * Heutige Texte der Webseite (Leistungen, Seiten, Ortsseiten, Fragen) als Arbeitsgrundlage. Status aktiv, weil sie genau so
 * schon live stehen: Unbearbeitet meldet der Vertrag v3 „geaendert:false“, die Webseite behält dann ihren eigenen Text.
 * Vorhandenes gewinnt immer (Kennung, Pfad, Suchbegriff). Würde ein Stand dadurch ungültig, wird nichts angelegt:
 * Ein Startwert darf Lars nie am Speichern oder Veröffentlichen hindern.
 */
export async function seedWebseite(db,{now=nowIso()}={}){
  const {webseiteStartzeilen}=await import('./webseite-startbestand.mjs');
  const rows=await loadRows(db),alle=Object.values(rows).flat().filter(row=>row.deleted_at===null);
  const ids=new Set(Object.entries(rows).flatMap(([table,list])=>list.map(row=>table+':'+row.id)));
  const key=value=>String(value).toLowerCase().replace(/\s+/g,' ').trim();
  const pfade=new Set(alle.map(row=>row.path).filter(Boolean)),begriffe=new Set(alle.map(row=>row.focus_keyword).filter(Boolean).map(key));
  const orte=new Set(rows.dk_places.filter(row=>row.deleted_at===null).map(row=>row.id));
  const neu=[];
  for(const {table,values} of webseiteStartzeilen()){
    if(ids.has(table+':'+values.id))continue;
    if(values.path&&(pfade.has(values.path)||begriffe.has(key(values.focus_keyword))))continue;
    if(values.place_id&&!orte.has(values.place_id))continue;
    const row={...DATENKERN_TABLES[table].defaults,...values,status:'aktiv',version:1,updated_at:now,updated_by:SEED_ACTOR,updated_by_kind:'system'};
    for(const column of MARKEN_SPALTEN)if(row[column])row[column]=markenKurz(row[column]);
    neu.push({table,row});
  }
  if(neu.length===0)return {angelegt:0};
  const probe=structuredClone(rows);
  for(const {table,row} of neu)probe[table].push({...row,deleted_at:null,deleted_by:null});
  for(const scope of ['freigabe','vorschau']){
    try{buildRelease(rows,scope);}catch{continue;}
    try{buildRelease(probe,scope);}catch(error){return {angelegt:0,grund:error.message};}
  }
  await insertRows(db,neu);
  return {angelegt:neu.length};
}

/**
 * Texte zu den Fragen, Stufen und Zielen des Konfigurators: heutiger Stand der Webseite, deshalb aktiv. Vorhandenes gewinnt immer,
 * auch im Papierkorb. Würde ein Stand dadurch ungültig, wird nichts angelegt, und das Dienstprotokoll nennt den Grund.
 */
export async function seedKonfigurator(db,{now=nowIso()}={}){
  const {fragenSeedRows}=await import('./konfigurator-fragen.mjs');
  const rows=await loadRows(db),ids=new Set(rows.dk_contents.map(row=>row.id));
  const neu=fragenSeedRows().filter(({values})=>!ids.has(values.id)).map(({table,values})=>({table,row:{...DATENKERN_TABLES[table].defaults,...values,status:'aktiv',version:1,updated_at:now,updated_by:SEED_ACTOR,updated_by_kind:'system'}}));
  if(neu.length===0)return {angelegt:0};
  const probe=structuredClone(rows);
  for(const {table,row} of neu)probe[table].push({...row,deleted_at:null,deleted_by:null});
  for(const scope of ['freigabe','vorschau']){
    try{buildRelease(rows,scope);}catch{continue;}
    try{buildRelease(probe,scope);}catch(error){return {angelegt:0,grund:error.message};}
  }
  await insertRows(db,neu);
  return {angelegt:neu.length};
}

/** Startwerte, die einem neuen eingebauten Stand folgen: Preismodell (Pakete, Aufschläge, Extras, Kein-Preis-Regeln, Höchstbeträge). */
const NACHZIEHEN=['dk_packages','dk_price_rules','dk_no_price_rules','dk_settings','dk_express','dk_partner','dk_empfehlungen','dk_fahrzeuge','dk_vehicle_classes','dk_places'];
/** Entfallen: Das Leasing-Paket geht in Signature auf (Lars, 24.12.2026, 02:12 Uhr). Die Zeile bleibt und steht auf „inaktiv“. */
const ENTFALLEN=Object.freeze({dk_packages:['leasing']});
/** Tabellen mit Texten der Webseite. */
const TEXTTABELLEN=['dk_services','dk_contents','dk_faq','dk_location_pages'];

/**
 * Zieht den eingebauten Stand in der Datenbank nach (Preismodell, Texte der Fragen, heutige Texte der Webseite), zum Beispiel Ceramic 599 € und High End vom
 * 24.12.2026. Läuft bei jedem Start und ändert nur Spalten, die laut Protokoll zuletzt das System gesetzt hat. Alles, was Lars selbst
 * geändert hat, bleibt. Passt das Ergebnis nicht zu Lars' Stand, wird nichts geändert und der Grund gemeldet.
 * Freigaben ändern sich nie: Live wirkt der neue Stand erst, wenn Lars veröffentlicht.
 */
export async function aktualisiereKonfigurator(db,{now=nowIso()}={}){
  const rows=await loadRows(db);
  const {fragenSeedRows}=await import('./konfigurator-fragen.mjs'),{webseiteStartzeilen}=await import('./webseite-startbestand.mjs');
  const tabellen=[...NACHZIEHEN,...TEXTTABELLEN];
  const log=(await db.prepare(`SELECT entity,entity_id,actor,before_json,after_json FROM dk_change_log WHERE entity IN (${tabellen.map(()=>'?').join(',')}) ORDER BY id`).bind(...tabellen).all()).results;
  /** Vom System angelegte Einträge, je Eintrag die Spalten, die zuletzt jemand anderes geändert hat. @type {Map<string,Set<string>>} */
  const start=new Map();
  for(const item of log){
    const key=item.entity+':'+item.entity_id;
    if(item.before_json===null){if(item.actor===SEED_ACTOR)start.set(key,new Set());continue;}
    const eigene=start.get(key);if(!eigene)continue;
    const before=JSON.parse(item.before_json),after=JSON.parse(item.after_json);
    for(const column of Object.keys(after))if(before[column]!==after[column])eigene[item.actor===SEED_ACTOR?'delete':'add'](column);
  }
  const ziel=[...datenkernSeedRows().filter(({table})=>NACHZIEHEN.includes(table)),...fragenSeedRows()];
  /** @type {{table:string,row:Record<string,any>}[]} */ const neu=[];
  /** @type {{table:string,row:any,changes:Record<string,any>}[]} */ const updates=[];
  for(const {table,values} of ziel){
    const soll={...DATENKERN_TABLES[table].defaults,...values},row=rows[table].find(item=>item.id===values.id),alt=start.get(table+':'+values.id);
    // Fahrzeuge legt schon seedDatenkern an. Was dort fehlt, hat Lars selbst eingetragen.
    if(!row&&table==='dk_fahrzeuge')continue;
    if(!row){neu.push({table,row:{...soll,status:'aktiv',version:1,updated_at:now,updated_by:SEED_ACTOR,updated_by_kind:'system'}});continue;}
    if(!alt||row.deleted_at!==null)continue;
    const changes=Object.fromEntries(Object.entries(soll).filter(([column,value])=>value!==row[column]&&!alt.has(column)));
    if(Object.keys(changes).length>0)updates.push({table,row,changes});
  }
  // Texte der Webseite: nur Vorhandenes nachziehen. Neue Einträge legt seedWebseite an, dort gewinnen Lars' eigene Seiten.
  for(const {table,values} of webseiteStartzeilen()){
    const row=rows[table].find(item=>item.id===values.id),alt=start.get(table+':'+values.id);
    if(!row||!alt||row.deleted_at!==null)continue;
    const soll=/** @type {Record<string,any>} */({...values});
    for(const column of MARKEN_SPALTEN)if(soll[column])soll[column]=markenKurz(soll[column]);
    const changes=Object.fromEntries(Object.entries(soll).filter(([column,value])=>value!==row[column]&&!alt.has(column)));
    if(Object.keys(changes).length>0)updates.push({table,row,changes});
  }
  const aendern=(/** @type {string} */table,/** @type {any} */row,/** @type {Record<string,any>} */changes)=>{
    if(Object.keys(changes).length===0)return;
    const vorhanden=updates.find(item=>item.table===table&&item.row.id===row.id);
    if(vorhanden)Object.assign(vorhanden.changes,changes);else updates.push({table,row,changes});
  };
  for(const [table,ids] of Object.entries(ENTFALLEN))for(const row of rows[table])
    if(ids.includes(row.id)&&row.status==='aktiv'&&row.deleted_at===null&&start.has(table+':'+row.id)&&!start.get(table+':'+row.id)?.has('status'))aendern(table,row,{status:'inaktiv'});
  // Texte und Verweise auf das frühere Leasing-Paket zeigen auf Signature, auch in Einträgen, die Lars bearbeitet hat: Der alte Preis entfällt überall.
  if(updates.some(item=>item.table==='dk_packages'&&item.row.id==='leasing')||!rows.dk_packages.some(row=>row.id==='leasing'&&row.status==='aktiv'&&row.deleted_at===null))
    for(const table of TEXTTABELLEN)for(const row of rows[table]){
      if(row.deleted_at!==null)continue;
      const aktuell={...row,...updates.find(item=>item.table===table&&item.row.id===row.id)?.changes};
      aendern(table,row,{...Object.fromEntries(Object.keys(DATENKERN_TABLES[table].columns).filter(column=>ohneLeasingMarke(aktuell[column])!==aktuell[column]).map(column=>[column,ohneLeasingMarke(aktuell[column])])),
        ...(aktuell.package_id==='leasing'?{package_id:'signature'}:{})});
    }
  if(neu.length+updates.length===0)return {geaendert:0};
  const probe=structuredClone(rows);
  for(const {table,row} of neu)probe[table].push({...row,deleted_at:null,deleted_by:null});
  for(const {table,row,changes} of updates)Object.assign(probe[table].find(item=>item.id===row.id),changes);
  for(const scope of ['freigabe','vorschau']){
    try{buildRelease(rows,scope);}catch{continue;}
    try{buildRelease(probe,scope);}catch(error){return {geaendert:0,grund:error.message};}
  }
  // Der Wächter lässt freigegebene Zeilen nur den Betreiber ändern. Für diese eine Umstellung ruht er innerhalb derselben Transaktion.
  // Das Protokoll läuft weiter und nennt „System“, nicht Lars.
  const waechter=[...new Set(updates.map(item=>item.table))].map(table=>table+'_update_guard');
  const anlegen=waechter.map(name=>DATENKERN_SCHEMA.find(sql=>sql.startsWith(`CREATE TRIGGER IF NOT EXISTS ${name} `)));
  await db.batch([...waechter.map(name=>db.prepare(`DROP TRIGGER IF EXISTS ${name}`)),
    ...neu.map(item=>insertStatement(db,item)),
    ...updates.map(({table,row,changes})=>db.prepare(`UPDATE ${table} SET ${Object.keys(changes).map(column=>column+'=?').join(',')},version=version+1,updated_at=?,updated_by=?,updated_by_kind='system' WHERE id=? AND version=?`)
      .bind(...Object.values(changes),nextTime(now,row.updated_at),SEED_ACTOR,row.id,row.version)),
    ...anlegen.map(sql=>db.prepare(sql))]);
  return {geaendert:neu.length+updates.length};
}

/** @param {any} db @param {{table:string,row:Record<string,any>}} item */
function insertStatement(db,{table,row}){
  const columns=Object.keys(row);
  return db.prepare(`INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')}) ON CONFLICT DO NOTHING`).bind(...columns.map(column=>row[column]));
}
/** @param {any} db @param {{table:string,row:Record<string,any>}[]} neu */
async function insertRows(db,neu){await db.batch(neu.map(item=>insertStatement(db,item)));}

async function loadRows(db){
  /** @type {Record<string,any[]>} */
  const rows={};
  for(const table of Object.keys(DATENKERN_TABLES))rows[table]=(await db.prepare(`SELECT * FROM ${table} ORDER BY sort_order,id`).all()).results;
  return rows;
}
const parseJson=value=>value===null||value===undefined?null:JSON.parse(value);

/** Normalisiert Ortsnamen: Groß/klein, ß, Umlaute (ä und ae gleich), „a. N.“, Satzzeichen. */
export function normalizePlaceName(value){
  return String(value??'').toLowerCase().replace(/ß/g,'ss').normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
    .replace(/ae/g,'a').replace(/oe/g,'o').replace(/ue/g,'u')
    .replace(/\ba\.\s*n\b\.?/g,'am neckar').replace(/[^a-z0-9]+/g,' ').trim();
}

/** Prüft die Abhol-Daten einer Freigabe (Orte, PLZ, Schreibweisen ohne Doppelungen). */
export function validatePickup(pickup){
  need(pickup&&Array.isArray(pickup.places),'Abholorte fehlen.');
  const owners=new Map();
  for(const place of pickup.places){
    need(typeof place.name==='string'&&place.name.trim().length>0,'Abholort ohne Namen.');
    need(['kostenlos','nach_pruefung'].includes(place.pickupMode),'Ort '+place.name+': unbekannte Abholregel.');
    need(Array.isArray(place.postalCodes)&&place.postalCodes.every(code=>typeof code==='string'&&/^\d{5}$/.test(code)),'Ort '+place.name+': PLZ nur fünfstellig.');
    for(const names of [place.aliases,place.unconfirmedAliases])need(Array.isArray(names)&&names.every(name=>typeof name==='string'&&normalizePlaceName(name).length>0),'Ort '+place.name+': Schreibweisen ungültig.');
    for(const name of [place.name,...place.aliases,...place.unconfirmedAliases]){
      const key=normalizePlaceName(name);
      need(!owners.has(key)||owners.get(key)===place.id,'Schreibweise „'+name+'“ gehört schon zu '+owners.get(key)+'.');
      owners.set(key,place.id);
    }
  }
  need(Number.isInteger(pickup.minInteriorOrderEur)&&pickup.minInteriorOrderEur>=0,'Mindestwert für kostenlose Abholung fehlt.');
  need(pickup.otherwise==='nach_pruefung','Abholung außerhalb der kostenlosen Orte: nur Preis nach Entfernung ab Horb, kein Festpreis.');
  return pickup;
}

/**
 * Kostenlose Abholung außerhalb des Faktenblatts (Korrektur 4, QA Muse): Ort nicht unter den kostenlosen Orten (PICKUP_PLACES),
 * zusätzliche bestätigte Schreibweisen/Teilorte (O9) oder zusätzliche PLZ bei einem dieser Orte.
 * @param {{places:any[]}} pickup @returns {{code:string,area:'abholung',text:string}[]}
 */
export function pickupDeviations(pickup){
  /** @type {{code:string,area:'abholung',text:string}[]} */ const result=[];
  const known=new Map(PICKUP_PLACES.map(place=>[normalizePlaceName(place.name),place]));
  for(const place of pickup?.places??[]){
    if(place.pickupMode!=='kostenlos')continue;
    const reference=known.get(normalizePlaceName(place.name));
    if(!reference){
      result.push({code:'abholung:'+place.id,area:'abholung',text:'„'+place.name+'“ steht auf kostenlos, gehört aber nicht zu den '+PICKUP_PLACES.length+' kostenlosen Orten (Faktenblatt 3).'});continue;
    }
    const confirmed=new Set([reference.name,...reference.aliases].map(normalizePlaceName));
    const added=place.aliases.filter(name=>!confirmed.has(normalizePlaceName(name)));
    if(added.length)result.push({code:'abholung:'+place.id+':orte',area:'abholung',text:place.name+': kostenlos auch für „'+added.join('“, „')+'“ (nicht im Faktenblatt bestätigt, O9).'});
    const codes=place.postalCodes.filter(code=>!reference.postalCodes.includes(code));
    if(codes.length)result.push({code:'abholung:'+place.id+':plz',area:'abholung',text:place.name+': zusätzliche PLZ '+codes.join(', ')+' (nicht im Faktenblatt).'});
  }
  return result;
}

/**
 * Paketpreise, die nicht auf 9 enden: Die Seiten nennen den Grundpreis, der Konfigurator den gerundeten Endpreis.
 * Kunden sähen zwei Beträge für dasselbe Paket. Deshalb nur mit ausdrücklicher Bestätigung.
 * @param {any} model @returns {{code:string,area:'preise',text:string}[]}
 */
export function endziffernDeviations(model){
  const factor=model?.vehicleClasses?.kompakt?.factorPercent;
  if(!Number.isInteger(factor))return [];
  return Object.entries(model.packages??{}).flatMap(([key,pkg])=>{
    const kunde=roundToNine(pkg.basePriceEur*factor);
    return kunde===pkg.basePriceEur?[]:[{code:'endziffer:'+key,area:/** @type {'preise'} */('preise'),text:'Paket „'+pkg.label+'“: Die Webseite nennt '+pkg.basePriceEur+' €, der Preis-Konfigurator rechnet für die Klasse Kompakt '+kunde+' €. Mit '+kunde+' € als Grundpreis sind beide gleich.'}];
  });
}

/** Express- und Partnerpreise, die nicht auf 9 enden, und Zusätze, die keine runden Zehner sind (Lars, 24.12.2026, 02:11 Uhr). @param {any} model @param {any} angebot @returns {{code:string,area:'preise',text:string}[]} */
export function rundungDeviations(model,angebot){
  /** @type {{code:string,area:'preise',text:string}[]} */ const result=[];
  const melde=(/** @type {string} */code,/** @type {string} */text)=>result.push({code,area:'preise',text});
  for(const item of angebot?.express??[]){const falsch=Object.values(item.preise).filter(preis=>preis%10!==9);if(falsch.length)melde('endziffer:express:'+item.id,'Express „'+item.label+'“: '+falsch.join(' €, ')+' € endet nicht auf 9.');}
  for(const item of angebot?.partner??[])if(item.preisEur!==null&&item.preisEur%10!==9)melde('endziffer:partner:'+item.id,'Partner „'+item.label+'“: '+item.preisEur+' € endet nicht auf 9.');
  const zehner=(/** @type {string} */code,/** @type {string} */name,/** @type {(number|null)[]} */betraege)=>{const falsch=betraege.filter(betrag=>betrag!==null&&betrag%10!==0);if(falsch.length)melde('zehner:'+code,name+': '+falsch.join(' €, ')+' € ist kein runder Zehner. Der Endpreis wird dann im Paketpreis auf 9 ausgeglichen.');};
  for(const [key,extra] of Object.entries(model?.extras??{}))zehner('extra:'+key,'Zusatz „'+extra.label+'“',extra.stages?Object.values(extra.stages):[extra.priceEur]);
  for(const [key,pkg] of Object.entries(model?.packages??{}))for(const [klasse,preis] of Object.entries(pkg.classPricesEur??{}))
    if(preis%10!==9)melde('endziffer:klasse:'+key+':'+klasse,'Klassenpreis „'+pkg.label+'“ '+(model.vehicleClasses[klasse]?.label??klasse)+': '+preis+' € endet nicht auf 9. Der Konfigurator rundet auf '+roundToNine(preis*100)+' €.');
  for(const [zone,stufen] of Object.entries(model?.surcharges??{}))zehner('aufschlag:'+zone,'Aufschlag '+zone,Object.values(stufen));
  for(const [key,pkg] of Object.entries(model?.packages??{}))if(pkg.surcharges)zehner('paket:'+key,'Aufschläge „'+pkg.label+'“',Object.values(pkg.surcharges).flatMap(stufen=>Object.values(stufen)));
  for(const [index,bundle] of (model?.bundles??[]).entries())zehner('buendel:'+(index+1),'Höchstbetrag „'+bundle.label+'“',[bundle.maxEur]);
  return result;
}

/** Zustände für den Vergleich der Pakete und die Preisübersicht im Panel: alles leicht, alles mittel, alles stark mit Tierhaaren, Geruch und Dachhimmel. */
export const VERGLEICH=Object.freeze([
  {name:'leicht',innen:'leicht',aussen:'leicht',lack:'leicht',extras:{}},
  {name:'mittel',innen:'mittel',aussen:'mittel',lack:'mittel',extras:{}},
  {name:'stark',innen:'stark',aussen:'stark',lack:'stark',extras:{tierhaare:'stark',geruch:'stark',dachhimmel:'stark'}}
]);
/**
 * Warnung, wenn ein kleineres Paket bei gleichem Auto und Zustand so viel oder mehr kostet als das nächstgrößere. Die Reihenfolge der
 * Pakete ist die Anzeigereihenfolge. Ohne Preis (Prüfung) kein Vergleich.
 * @param {any} model @param {any} angebot @returns {{code:string,area:'preise',text:string}[]}
 */
export function reihenfolgeDeviations(model,angebot){
  /** @type {{code:string,area:'preise',text:string}[]} */ const result=[];
  const ids=(angebot?.pakete??[]).map((/** @type {any} */item)=>item.id).filter((/** @type {string} */id)=>Object.hasOwn(model.packages,id));
  for(let index=1;index<ids.length;index++){
    const [klein,gross]=[ids[index-1],ids[index]],stellen=[];
    for(const [klasse,vehicle] of Object.entries(model.vehicleClasses)){
      if(vehicle.priceMode!=='price'||klasse==='kleinwagen')continue;
      for(const {name,...zustand} of VERGLEICH){
        const extras=Object.fromEntries(Object.entries(zustand.extras).filter(([key,stufe])=>Object.hasOwn(model.extras[key]?.stages??{},stufe)));
        const [a,b]=[klein,gross].map(id=>quoteV10({package:id,vehicleClass:klasse,innen:zustand.innen,aussen:zustand.aussen,lack:model.packages[id].lackSurcharge?zustand.lack:'leicht',extras},model).totalEur);
        if(a!==null&&b!==null&&a>=b)stellen.push(vehicle.label+' '+name+' ('+a+' € statt unter '+b+' €)');
      }
    }
    if(stellen.length)result.push({code:'reihenfolge:'+klein+':'+gross,area:'preise',text:'„'+model.packages[klein].label+'“ ist nicht günstiger als „'+model.packages[gross].label+'“: '+stellen.slice(0,3).join(', ')+(stellen.length>3?' und '+(stellen.length-3)+' weitere':'')+'.'});
  }
  return result;
}

/**
 * Alle Abweichungen einer Freigabe, die Lars ausdrücklich bestätigen muss (nie still, KI/Mitarbeiter nie).
 * Öffnungszeiten und Abholung: Vergleich mit dem Faktenblatt. Preise: mit der Vergleichs-Freigabe, sonst den V10-Werten.
 * @param {{priceModel:any,pickup:any,content:any,angebot?:any}} payload @param {any} [reference]
 */
export function releaseDeviations(payload,reference=null){
  return [...openingHoursDeviations(payload.content?.openingHours),...priceDeviations(payload.priceModel,reference?.priceModel??PRICE_MODEL_V10),...endziffernDeviations(payload.priceModel),...rundungDeviations(payload.priceModel,payload.angebot),...reihenfolgeDeviations(payload.priceModel,payload.angebot),...pickupDeviations(payload.pickup)];
}

/** Bestätigung muss genau zu den Abweichungen passen: keine fehlende, keine pauschale oder veraltete. */
function checkConfirmed(deviations,confirmed){
  need(Array.isArray(confirmed)&&confirmed.every(code=>typeof code==='string'&&code.length<=120)&&new Set(confirmed).size===confirmed.length,'Bestätigung: Liste der bestätigten Abweichungen erwartet.',422);
  const required=deviations.map(item=>item.code);
  const missing=deviations.filter(item=>!confirmed.includes(item.code));
  if(missing.length)fail('Bestätigung fehlt: '+missing.map(item=>item.text).join(' ')+' Bitte jede Abweichung einzeln bestätigen.',409);
  need(confirmed.every(code=>required.includes(code)),'Bestätigung passt nicht zum Stand. Bitte neu prüfen.',409);
  return deviations;
}

/**
 * Erkennt einen Abholort aus Ort und PLZ. Im Zweifel immer „nach_pruefung“, nie still kostenlos:
 * PLZ allein reicht nicht (72250 und 72160 teilen sich Orte außerhalb), PLZ muss zum Ort passen,
 * Teilorte ohne Zusage der Webseite gehen in die Prüfung (O9). Der Mindestwert prüft die Buchung.
 * @param {{places:any[],otherwise:string}} pickup @param {{ort?:string,plz?:string}} [address]
 */
export function matchPickupPlace(pickup,{ort,plz}={}){
  const code=String(plz??'').trim();
  need(code===''||/^\d{5}$/.test(code),'PLZ muss fünfstellig sein.');
  const result=(mode,reason,place=null)=>({mode,reason,placeId:place?place.id:null});
  const name=normalizePlaceName(ort);
  if(!name)return result(pickup.otherwise,code?'nur_plz':'ohne_ort');
  const rank={bestaetigt:3,teilort_offen:2,teilort_unbekannt:1};
  for(const place of pickup.places){
    const confirmed=[place.name,...place.aliases].map(normalizePlaceName);
    const open=place.unconfirmedAliases.map(normalizePlaceName);
    const classify=value=>confirmed.includes(value)?'bestaetigt':open.includes(value)?'teilort_offen':null;
    let hit=classify(name);
    for(const prefix of confirmed)if(name.startsWith(prefix+' ')){
      const found=classify(name.slice(prefix.length+1))||'teilort_unbekannt';
      if(!hit||rank[found]>rank[hit])hit=found;
    }
    if(!hit)continue;
    if(code&&place.postalCodes.length>0&&!place.postalCodes.includes(code))return result(pickup.otherwise,'plz_passt_nicht',place);
    return hit==='bestaetigt'?result(place.pickupMode,'ort',place):result(pickup.otherwise,hit,place);
  }
  return result(pickup.otherwise,'unbekannt');
}

/**
 * Feste Bausteine der Webseite: Jedes Paket, jede Fahrzeugklasse und jede Stufe aus V10 fragt der Preis-Konfigurator fest ab.
 * Preis, Text und Reihenfolge sind frei, entfernen geht nicht: Die Seite könnte sonst nicht rechnen (Codex-Befund zu
 * Webseite PR #128). Extras ohne Stufen dürfen weg, neue Einträge dürfen dazu, neue Extras aber nur mit festem Preis:
 * Für neue Stufen hat die Seite keine Frage. Die Webseite prüft dieselbe Liste
 * (`fehltImKonfigurator` in `src/lib/konfigurator.model.ts`).
 */
function validateWebsiteModel(model){
  // Pakete zuerst: Sonst meldet die Preisprüfung nur einen unklaren Verweis („Extra … enthalten in: unbekannter Verweis“).
  const pakete=Object.entries(PRICE_MODEL_V10.packages).filter(([key])=>!Object.hasOwn(model?.packages??{},key)).map(([,pkg])=>'Paket „'+pkg.label+'“');
  need(pakete.length===0,'Die Webseite braucht: '+pakete.join(', ')+'. Entfernen geht nicht. Zum Ausblenden im Paket „Im Konfigurator zeigen“ ausschalten.');
  validatePriceModel(model);
  const missing=[];
  for(const [key,vehicle] of Object.entries(PRICE_MODEL_V10.vehicleClasses))if(!Object.hasOwn(model.vehicleClasses,key))missing.push('Fahrzeugklasse „'+vehicle.label+'“');
  for(const [key,extra] of Object.entries(PRICE_MODEL_V10.extras))for(const stage of Object.keys(/** @type {{stages?:object}} */(extra).stages??{}))
    if(!Object.hasOwn(model.extras[key]?.stages??{},stage))missing.push('„'+extra.label+'“ Stufe '+stage);
  need(missing.length===0,'Die Webseite braucht: '+missing.join(', ')+'. Preis und Text kannst du ändern, entfernen geht nicht.');
  for(const [key,extra] of Object.entries(model.extras))need(!extra.stages||PRICE_MODEL_V10.extras[key]?.stages,'Neues Extra „'+extra.label+'“ braucht einen festen Preis. Stufen kann der Preis-Konfigurator dafür nicht abfragen.');
  return model;
}

/** Eigene Klassenpreise eines Pakets für das Preismodell, ohne leere Angabe. @param {any} row */
function klassenpreise(row){
  const preise=parseJson(row.klassenpreise);
  return preise===null||Object.keys(preise).length===0?{}:{classPricesEur:preise};
}

/**
 * Baut aus dem Arbeitsstand eine Freigabe (Preismodell, Abholung, Inhalte) und prüft sie vollständig.
 * scope „freigabe“: nur Status aktiv (das, was Veröffentlichen übernimmt). „vorschau“: aktiv und entwurf.
 */
function buildRelease(rows,scope){
  need(scope==='freigabe'||scope==='vorschau','Unbekannter Stand.');
  const take=table=>rows[table].filter(row=>row.deleted_at===null&&(row.status==='aktiv'||(scope==='vorschau'&&row.status==='entwurf')));
  /** @type {Record<string,any>} */ const packages={};
  /** @type {Record<string,any>} */ const vehicleClasses={};
  /** @type {Record<string,any>} */ const extras={};
  /** @type {Record<string,Record<string,number>>} */ const surcharges={innen:{},aussen:{},lack:{}};
  /** @type {Record<string,string>} */ const shape={};
  for(const row of take('dk_packages'))packages[row.id]={label:row.label,basePriceEur:row.base_price_eur,lackSurcharge:row.lack_surcharge===1,listedAsFrom:row.listed_as_from===1,durations:parseJson(row.durations),...(row.aufschlaege===null?{}:{surcharges:parseJson(row.aufschlaege)}),...klassenpreise(row)};
  for(const row of take('dk_vehicle_classes'))vehicleClasses[row.id]={label:row.label,factorPercent:row.factor_percent,priceMode:row.price_mode};
  for(const row of take('dk_price_rules')){
    if(row.kind==='aufschlag'){
      need(Object.hasOwn(surcharges,row.rule_key)&&['mittel','stark'].includes(row.stage)&&row.rule_kind==='aufschlag','Unbekannter Aufschlag „'+row.rule_key+' '+row.stage+'“.');
      surcharges[row.rule_key][row.stage]=row.amount_eur;continue;
    }
    need(row.kind==='extra'&&['extra','schutzwechsel'].includes(row.rule_kind),'Unbekannte Regelart „'+row.kind+'/'+row.rule_kind+'“.');
    const common=JSON.stringify([row.label,row.only_for,row.included_in,row.rule_kind]);
    need(shape[row.rule_key]===undefined||shape[row.rule_key]===common,'Extra „'+row.rule_key+'“: Alle Stufen brauchen dieselbe Bezeichnung und dieselben Paket-Angaben.');
    shape[row.rule_key]=common;
    const extra=extras[row.rule_key]??={label:row.label};
    const onlyFor=parseJson(row.only_for),includedIn=parseJson(row.included_in);
    if(onlyFor)extra.onlyFor=onlyFor;
    if(includedIn)extra.includedIn=includedIn;
    if(row.rule_kind==='schutzwechsel')extra.kind='schutzwechsel';
    need(row.auf_anfrage===0||(row.stage===''&&row.amount_eur===0&&row.from_price===0),'Extra „'+row.rule_key+'“: „Preis nach Prüfung“ geht nur ohne Stufen und ohne Betrag.');
    if(row.stage===''){
      need(row.guide_value===0,'Extra „'+row.rule_key+'“: Richtwert gibt es nur bei Stufen.');
      extra.priceEur=row.auf_anfrage===1?null:row.amount_eur;if(row.from_price)extra.from=true;continue;
    }
    (extra.stages??={})[row.stage]=row.amount_eur;
    if(row.guide_value)(extra.guideStages??=[]).push(row.stage);
    if(row.from_price)(extra.fromStages??=[]).push(row.stage);
  }
  const noPriceRules=take('dk_no_price_rules').map(row=>({vehicleClass:row.vehicle_class_id,package:row.package_id,conditionStage:row.condition_stage}));
  /** @type {Record<string,any>} */ const settings={};
  for(const row of take('dk_settings')){
    need(Object.hasOwn(SETTINGS,row.id),'Unbekannte Einstellung „'+row.id+'“.');
    settings[row.id]=JSON.parse(row.value);
  }
  // Ein Stand von vor Version 7 kennt die Preisgrenze noch nicht.
  if(!Object.hasOwn(settings,'begutachtung_ab_eur'))settings.begutachtung_ab_eur=ANGEBOT_V10.begutachtung.abEur;
  for(const [id,valid] of Object.entries(SETTINGS)){need(Object.hasOwn(settings,id),'Einstellung „'+id+'“ fehlt.');need(valid(settings[id]),'Einstellung „'+id+'“ ist ungültig.');}
  const priceModel=validateWebsiteModel({version:settings.preismodell_version,packages,surcharges,vehicleClasses,extras,noPriceRules,maxAmountGroups:settings.hoechstbetrag_gruppen,bundles:settings.extra_buendel,roundTotalToNine:settings.summe_auf_neun});
  const places=take('dk_places').map(row=>({id:row.id,name:row.name,pickupMode:row.pickup_mode,postalCodes:parseJson(row.postal_codes),aliases:parseJson(row.aliases),unconfirmedAliases:parseJson(row.unconfirmed_aliases)}));
  const pickup=validatePickup({places,minInteriorOrderEur:settings.abholung_mindestwert_innen_eur,otherwise:settings.abholung_sonst});
  const angebot=buildAngebot(take,priceModel,settings);
  const content=buildContent(take,{priceModel,pickup,angebot});
  return checkZeiten({priceModel,pickup,content,angebot});
}

/** Angebot des Konfigurators aus dem gewählten Stand (Vertrag v7, live.angebot). Nur Sichtbares, in Anzeigereihenfolge. */
function buildAngebot(take,priceModel,settings){
  const bausteine=new Map(take('dk_contents').filter(row=>row.kind==='baustein').map(row=>[row.id,row]));
  const text=id=>bausteine.get(id)?.body.trim()||null;
  const pakete=take('dk_packages').filter(row=>row.im_konfigurator===1).map(row=>({id:row.id,titel:row.label,text:text(EDITOR_PREFIX+'paket:'+row.id),enthalten:parseJson(row.enthalten),standzeit:row.standzeit,garantie:row.garantie}));
  /** @type {Map<string,{id:string,titel:string,text:string|null}>} */ const extras=new Map();
  for(const row of take('dk_price_rules'))if(row.kind==='extra'&&row.im_konfigurator===1&&!extras.has(row.rule_key))extras.set(row.rule_key,{id:row.rule_key,titel:row.label,text:text(EDITOR_PREFIX+'extra:'+row.rule_key)});
  const sichtbar=new Set(pakete.map(item=>item.id));
  const angebot=validateAngebot({pakete,extras:[...extras.values()],
    express:take('dk_express').map(row=>({id:row.id,label:row.label,preise:{kompakt:row.preis_kompakt,suv:row.preis_suv,transporter:row.preis_transporter},text:text(EDITOR_PREFIX+'express:'+row.id)})),
    partner:take('dk_partner').map(row=>({id:row.id,label:row.label,text:text(EDITOR_PREFIX+'partner:'+row.id),preisEur:row.preis_eur})),
    ziele:[...bausteine.values()].filter(row=>row.id.startsWith('konfigurator:ziel:')&&ANGEBOT_FELDER.ziel.includes(row.id.slice('konfigurator:ziel:'.length))).map(row=>({id:row.id.slice('konfigurator:ziel:'.length),titel:row.title,text:row.body})),
    // Eine Regel für ein ausgeblendetes Paket ruht, statt das Ausblenden zu verhindern.
    empfehlungen:take('dk_empfehlungen').filter(row=>sichtbar.has(row.paket)||!Object.hasOwn(priceModel.packages,row.paket)).map(row=>({id:row.id,paket:row.paket,wenn:parseJson(row.bedingungen),titel:row.label,text:row.text})),
    holBring:{pakete:settings.hol_bring_pakete,text:text('konfigurator:abschnitt:holbring:text')},
    begutachtung:{luxusMarken:settings.luxus_marken,oldtimerJahre:settings.oldtimer_jahre,abEur:settings.begutachtung_ab_eur},
    fahrzeuge:take('dk_fahrzeuge').map(row=>({id:row.id,marke:markeOffiziell(row.marke),modell:row.modell,aufbau:row.aufbau,von:row.baujahr_von,bis:row.baujahr_bis,namen:parseJson(row.weitere_namen),verdeck:row.verdeck===1,oben:row.oben===1,wertEur:row.wert_eur})),upgradeBisEur:settings.upgrade_bis_eur},priceModel);
  // Standzeit und Garantie pflegt nur Lars, sie stehen in eigenen Feldern. Alle anderen Texte prüft der Faktenwächter.
  const erlaubt=gepflegteAngaben(angebot);
  const pruefen=(/** @type {string} */wo,/** @type {(string|null)[]} */texte)=>{for(const value of texte){
    if(value===null)continue;
    const [problem]=textProblems(value,erlaubt);need(!problem,wo+': '+problem,422);need(!nenntDauer(value),wo+': '+ZEIT_MELDUNG,422);
    need(!value.includes('{'),wo+': Platzhalter wie {preis:signature} gehen hier nicht. Den Preis zeigt die Karte selbst.',422);
  }};
  for(const item of angebot.pakete)pruefen('Paket „'+item.titel+'“',[item.text,...item.enthalten]);
  for(const item of [...angebot.extras,...angebot.ziele])pruefen('„'+item.titel+'“',[item.titel,item.text]);
  pruefen('Hol- und Bringservice',[angebot.holBring.text]);
  for(const item of [...angebot.express,...angebot.partner])pruefen('„'+item.label+'“',[item.label,item.text]);
  for(const item of angebot.empfehlungen)pruefen('Empfehlung „'+item.titel+'“',[item.titel,item.text]);
  return angebot;
}

/** Fragen, Stufen und Ziele des Konfigurators nennen keine Dauer (Lars, 23.12.2026). */
function checkZeiten(payload){
  for(const item of payload.content.contents)
    if(/^konfigurator:(?:frage|option|ziel):/.test(item.id))need(!nenntDauer(item.body),'„'+item.title+'“: '+ZEIT_MELDUNG,422);
  return payload;
}

/**
 * Gespeicherte Freigabe prüfen. Freigaben vom 23.12.2026 können noch „bausteine“ enthalten (eigene Zusammenstellung ohne Pakete): Sie
 * bleiben lesbar, der Teil wirkt nicht mehr. Eine ältere Freigabe ohne High End darf weiter gelten, aber nicht neu veröffentlicht werden.
 */
function validateRelease(payload,{neu=false}={}){
  need(payload&&typeof payload==='object'&&['angebot,content,pickup,priceModel','content,pickup,priceModel','bausteine,content,pickup,priceModel'].includes(Object.keys(payload).sort().join()),'Freigabe hat ein unbekanntes Format.');
  need(!neu||payload.angebot,'Diese Freigabe stammt aus der Zeit vor den Paketen mit Express und Empfehlungen (24.12.2026).');
  if(payload.angebot)validateAngebot(payload.angebot,payload.priceModel);
  (neu?validateWebsiteModel:validatePriceModel)(payload.priceModel);validatePickup(payload.pickup);validateContent(payload.content,payload);
  return payload;
}

/**
 * Probe-Laden: Änderung erst im Speicher anwenden und beide Stände prüfen. Ungültig = nichts wird geschrieben.
 * KI und Mitarbeiter: Eine neue Abweichung bei Öffnungszeiten (Wochenende/Feiertag offen, außerhalb 09–17 Uhr) oder
 * Abholung (kostenlos außerhalb der Orte aus PICKUP_PLACES) wird abgelehnt, auch als Entwurf. Preis-Abweichungen dürfen sie als Entwurf
 * vorschlagen. Lars darf alles speichern; veröffentlicht wird jede Abweichung nur mit seiner Bestätigung.
 */
async function probe(db,mutate,actorKind='betreiber'){
  const rows=await loadRows(db);
  const guarded=actorKind!=='betreiber';
  const reference=guarded?(await readRelease(db))?.payload??null:null;
  const hard=release=>releaseDeviations(release,reference).filter(item=>item.area!=='preise');
  const codesOf=release=>new Set(hard(release).map(item=>item.code));
  let before=new Set();
  if(guarded)try{before=codesOf(buildRelease(rows,'vorschau'));}catch{before=new Set();}
  mutate(rows);
  let preview=null;
  for(const scope of ['freigabe','vorschau']){
    try{const built=buildRelease(rows,scope);if(scope==='vorschau')preview=built;}
    catch(error){
      if(error.status&&![400,422].includes(error.status))throw error;
      fail('Abgelehnt, nichts gespeichert: '+(scope==='freigabe'?'Der freigabefähige Stand':'Die Vorschau')+' wäre ungültig. '+error.message,422);
    }
  }
  if(!guarded)return;
  const added=hard(preview).filter(item=>!before.has(item.code));
  if(added.length)fail('Abgelehnt, nichts gespeichert: '+added.map(item=>item.text).join(' ')+' Abweichungen vom Faktenblatt entscheidet nur Lars (mit Bestätigung beim Veröffentlichen).',403);
}

/** Arbeitsstand als Preismodell, Abholung und Inhalte. Nur Vorschau im Panel, wirkt nie live. @param {any} db @param {{scope?:'vorschau'|'freigabe'}} [options] */
export async function loadDraftRelease(db,{scope='vorschau'}={}){
  return buildRelease(await loadRows(db),scope);
}

/**
 * Legt einen neuen Eintrag an (Version 1, Protokoll „anlegen“). Standard-Status: entwurf.
 * Nur der Betreiber darf direkt „aktiv“ oder „inaktiv“ anlegen.
 * @param {any} db @param {{table:string,values:Record<string,any>,actor:string,actorKind:string,now?:string}} input
 */
export async function createEntry(db,{table,values,actor,actorKind,now=nowIso()}){
  const spec=tableSpec(table);checkActor(actor,actorKind,now);noStaffWrites(actorKind);
  need(values&&typeof values==='object','Werte fehlen.');
  const fixed=['id',...spec.fixed];
  for(const key of Object.keys(values))need(fixed.includes(key)||Object.hasOwn(spec.columns,key)||key==='status'||key==='sort_order','Feld „'+key+'“ gibt es hier nicht.');
  need(typeof values.id==='string'&&ID_PATTERN.test(values.id),'Kennung: nur a–z, 0–9, „:“, „_“, „-“, höchstens 80 Zeichen.');
  const status=values.status??'entwurf';
  need(ENTRY_STATUSES.includes(status),'Unbekannter Status.');
  need(actorKind==='betreiber'||status==='entwurf','KI, Mitarbeiter und System legen nur Entwürfe an.',403);
  ownerOnlyDraft(actorKind,table,values.id,values);
  if(table==='dk_settings')need(Object.hasOwn(SETTINGS,values.id),'Unbekannte Einstellung.');
  /** @type {Record<string,any>} */
  const row={...spec.defaults,id:values.id};
  for(const column of spec.fixed)if(values[column]!==undefined)row[column]=toDb(spec.fixedTypes?.[column]??'text',values[column],column);
  for(const [column,type] of Object.entries(spec.columns))if(Object.hasOwn(values,column))row[column]=toDb(type,values[column],column);
  for(const column of [...spec.fixed,...Object.keys(spec.columns)])need(row[column]!==undefined,'Pflichtfeld „'+column+'“ fehlt.');
  Object.assign(row,{sort_order:values.sort_order===undefined?0:toDb('int',values.sort_order,'sort_order'),status,version:1,updated_at:now,updated_by:actor,updated_by_kind:actorKind});
  await probe(db,rows=>{
    need(!rows[table].some(entry=>entry.id===row.id),'Kennung „'+row.id+'“ existiert schon (auch im Papierkorb).',409);
    rows[table].push({...row,deleted_at:null,deleted_by:null});
  },actorKind);
  const columns=Object.keys(row);
  const created=await write(db.prepare(`INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')}) RETURNING version`).bind(...columns.map(column=>row[column])).first());
  need(created?.version===1,'Anlegen fehlgeschlagen.',500);
  return 1;
}

async function applyUpdate(db,{table,id,version,values,actor,actorKind,now}){
  need(Number.isInteger(version),'Version fehlt.');
  let previousTime='';
  await probe(db,rows=>{
    const row=rows[table].find(entry=>entry.id===id);
    need(row,'Eintrag nicht gefunden.',404);
    need(row.deleted_at===null,'Eintrag liegt im Papierkorb. Erst wiederherstellen.',409);
    need(row.version===version,'Version veraltet. Bitte neu laden.',409);
    if(actorKind!=='betreiber')need(row.status==='entwurf'&&(values.status===undefined||values.status==='entwurf'),'KI und Mitarbeiter ändern nur Entwürfe, nie Status oder freigegebene Einträge.',403);
    // B-7 (Antigravity, Lars 22.12.2026): KI ändert nur eigene Entwürfe. Hat zuletzt Lars, das System oder eine andere KI geändert, bleibt der Entwurf unberührt.
    if(actorKind==='ki')need(row.updated_by_kind==='ki'&&row.updated_by===actor,'KI ändert nur eigene Entwürfe. Diesen Entwurf hat zuletzt jemand anderes bearbeitet.',403);
    // Korrektur 7: Fotos lädt nur Lars hoch, Alt-Text, Bildunterschrift und Dateiname ändert auch nur er.
    if(actorKind!=='betreiber')need(table!=='dk_media','Fotos ändert nur Lars (Betreiber).',403);
    if(table==='dk_no_price_rules'&&row.protected===1){
      const keyChange=['vehicle_class_id','package_id','condition_stage'].some(column=>values[column]!==undefined&&values[column]!==row[column]);
      need(!keyChange&&!(row.status==='aktiv'&&values.status!==undefined&&values.status!=='aktiv'),'Geschützte Kein-Preis-Regel: erst den Schutz aufheben (eigener Schritt, nur Betreiber).',409);
    }
    previousTime=row.updated_at;
    Object.assign(row,values);
  },actorKind);
  const keys=Object.keys(values);
  const updated=await write(db.prepare(`UPDATE ${table} SET ${keys.map(key=>key+'=?').join(',')},version=?,updated_at=?,updated_by=?,updated_by_kind=? WHERE id=? AND version=? AND deleted_at IS NULL RETURNING version`)
    .bind(...keys.map(key=>values[key]),version+1,nextTime(now,previousTime),actor,actorKind,id,version).first());
  need(updated?.version===version+1,'Eintrag nicht gefunden, im Papierkorb oder Version veraltet.',409);
  return updated.version;
}

/**
 * Ändert fachliche Felder, Status oder Reihenfolge eines Eintrags im Arbeitsstand. Wirkt nicht live.
 * Nur mit aktueller Version; Protokoll schreibt der Trigger. KI und Mitarbeiter: nur Entwürfe.
 * @param {any} db @param {{table:string,id:string,version:number,changes:Record<string,any>,actor:string,actorKind:string,now?:string}} input
 */
export async function updateEntry(db,{table,id,version,changes,actor,actorKind,now=nowIso()}){
  const spec=tableSpec(table);checkActor(actor,actorKind,now);noStaffWrites(actorKind);
  const keys=Object.keys(changes||{});
  need(keys.length>0,'Keine Änderung angegeben.');
  /** @type {Record<string,any>} */
  const values={};
  for(const key of keys){
    if(key==='status'){need(ENTRY_STATUSES.includes(changes.status),'Unbekannter Status.');values.status=changes.status;}
    else if(key==='sort_order')values.sort_order=toDb('int',changes.sort_order,'sort_order');
    else{need(Object.hasOwn(spec.columns,key),'Feld „'+key+'“ ist hier nicht änderbar.');values[key]=toDb(spec.columns[key],changes[key],key);}
  }
  ownerOnlyDraft(actorKind,table,id,values);
  return applyUpdate(db,{table,id,version,values,actor,actorKind,now});
}

async function setTrash(db,{table,id,version,actor,actorKind,now=nowIso()},toTrash){
  tableSpec(table);checkActor(actor,actorKind,now);
  need(Number.isInteger(version),'Version fehlt.');
  ownerOnly(actorKind,toTrash?'In den Papierkorb legen':'Wiederherstellen');
  let previousTime='';
  await probe(db,rows=>{
    const row=rows[table].find(entry=>entry.id===id);
    need(row,'Eintrag nicht gefunden.',404);
    need(toTrash?row.deleted_at===null:row.deleted_at!==null,toTrash?'Eintrag liegt schon im Papierkorb.':'Eintrag liegt nicht im Papierkorb.',409);
    need(row.version===version,'Version veraltet. Bitte neu laden.',409);
    if(toTrash&&table==='dk_no_price_rules')need(row.protected!==1,'Geschützte Kein-Preis-Regel: erst den Schutz aufheben (eigener Schritt, nur Betreiber).',409);
    previousTime=row.updated_at;row.deleted_at=toTrash?now:null;row.deleted_by=toTrash?actor:null;
  });
  const at=nextTime(now,previousTime);
  const updated=await write(db.prepare(`UPDATE ${table} SET deleted_at=?,deleted_by=?,version=?,updated_at=?,updated_by=?,updated_by_kind=? WHERE id=? AND version=? AND deleted_at IS ${toTrash?'NULL':'NOT NULL'} RETURNING version`)
    .bind(toTrash?at:null,toTrash?actor:null,version+1,at,actor,actorKind,id,version).first());
  need(updated?.version===version+1,'Eintrag nicht gefunden oder Version veraltet.',409);
  return updated.version;
}

/** Legt einen Eintrag in den Papierkorb (nur Betreiber). Er bleibt vollständig erhalten. */
export const moveToTrash=(db,input)=>setTrash(db,input,true);
/** Holt einen Eintrag aus dem Papierkorb zurück (nur Betreiber). */
export const restoreFromTrash=(db,input)=>setTrash(db,input,false);

/**
 * Setzt die Reihenfolge (sort_order 10, 20, …) in einem Schritt. Eine veraltete Version stoppt alles (Trigger).
 * @param {any} db @param {{table:string,order:{id:string,version:number}[],actor:string,actorKind:string,now?:string}} input
 */
export async function reorderEntries(db,{table,order,actor,actorKind,now=nowIso()}){
  tableSpec(table);checkActor(actor,actorKind,now);ownerOnly(actorKind,'Reihenfolge ändern');
  need(Array.isArray(order)&&order.length>0,'Reihenfolge fehlt.');
  need(new Set(order.map(item=>item?.id)).size===order.length,'Eintrag doppelt in der Reihenfolge.');
  const rows=(await loadRows(db))[table];
  let latest='';
  for(const item of order){
    const row=rows.find(entry=>entry.id===item.id);
    need(row&&row.deleted_at===null,'Eintrag „'+item.id+'“ nicht gefunden oder im Papierkorb.',404);
    need(row.version===item.version,'Version veraltet: „'+item.id+'“. Bitte neu laden.',409);
    if(row.updated_at>latest)latest=row.updated_at;
  }
  const at=nextTime(now,latest);
  // Versionsprüfung im Trigger: Weicht eine Version ab, bricht der ganze Stapel ab (nichts halb geändert).
  await write(db.batch(order.map((item,index)=>db.prepare(`UPDATE ${table} SET sort_order=?,version=?,updated_at=?,updated_by=?,updated_by_kind=? WHERE id=? AND deleted_at IS NULL`)
    .bind((index+1)*10,item.version+1,at,actor,actorKind,item.id))));
  return Object.fromEntries(order.map(item=>[item.id,item.version+1]));
}

/**
 * Rückgängig für einen Eintrag: holt einen früheren Stand aus dem Protokoll als neue Version (nur Betreiber).
 * @param {any} db @param {{table:string,id:string,version:number,toVersion:number,actor:string,actorKind:string,now?:string}} input
 */
export async function revertEntry(db,{table,id,version,toVersion,actor,actorKind,now=nowIso()}){
  const spec=tableSpec(table);checkActor(actor,actorKind,now);ownerOnly(actorKind,'Zurücksetzen');
  need(Number.isInteger(toVersion)&&toVersion>=1,'Ziel-Version fehlt.');
  const entry=await db.prepare('SELECT after_json FROM dk_change_log WHERE entity=? AND entity_id=? AND entity_version=?').bind(table,id,toVersion).first();
  need(entry,'Diesen Stand gibt es im Protokoll nicht.',404);
  const target=JSON.parse(entry.after_json);
  need(target.deleted_at===null,'Dieser Stand lag im Papierkorb. Bitte „Wiederherstellen“ nutzen.',409);
  const current=await db.prepare(`SELECT * FROM ${table} WHERE id=?`).bind(id).first();
  /** @type {Record<string,any>} */
  const values={};
  for(const column of [...Object.keys(spec.columns),'status','sort_order'])values[column]=Object.hasOwn(target,column)?target[column]:spec.defaults[column]??null; // Spalte kam erst später dazu
  need(current&&Object.keys(values).some(column=>values[column]!==current[column]),'Der Eintrag hat diesen Stand bereits.',409);
  return applyUpdate(db,{table,id,version,values,actor,actorKind,now});
}

async function sha256(text){
  const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
const lastLogId=async db=>(await db.prepare('SELECT coalesce(max(id),0) AS n FROM dk_change_log').first()).n;

/** Liest eine Freigabe (ohne Nummer: die neueste) und prüft die Prüfsumme. @param {any} db @param {number|null} [revision] */
async function readRelease(db,revision=null){
  const row=await db.prepare('SELECT * FROM dk_releases WHERE revision=coalesce(?,(SELECT max(revision) FROM dk_releases))').bind(revision).first();
  if(!row)return null;
  need(await sha256(row.payload_json)===row.payload_hash,'Freigabe '+row.revision+' ist beschädigt (Prüfsumme passt nicht).',500);
  return {revision:row.revision,payloadHash:row.payload_hash,publishedAt:row.published_at,publishedBy:row.published_by,revertsTo:row.reverts_to,note:row.note,
    confirmed:JSON.parse(row.confirmed_json),payload:JSON.parse(row.payload_json)};
}

async function insertRelease(db,{payload,actor,actorKind,expectedRevision,note,now,logId,revertsTo,confirmed}){
  const text=JSON.stringify(payload);
  const hash=await sha256(text);
  const latest=await db.prepare('SELECT revision,payload_hash,published_at FROM dk_releases ORDER BY revision DESC LIMIT 1').first();
  const current=latest?latest.revision:0;
  need(expectedRevision===current,'Freigabe-Stand hat sich geändert (jetzt '+current+'). Bitte neu laden.',409);
  need(!latest||latest.payload_hash!==hash,revertsTo?'Dieser Stand ist bereits live.':'Keine Änderung seit Freigabe '+current+'.',409);
  const row=await write(db.prepare('INSERT INTO dk_releases(revision,payload_json,payload_hash,based_on_log_id,reverts_to,note,published_at,published_by,published_by_kind,confirmed_json) SELECT ?,?,?,?,?,?,?,?,?,? WHERE (SELECT coalesce(max(id),0) FROM dk_change_log)=? RETURNING revision')
    .bind(current+1,text,hash,logId,revertsTo,note,nextTime(now,latest?latest.published_at:''),actor,actorKind,JSON.stringify(confirmed),logId).first());
  need(row?.revision===current+1,'Der Arbeitsstand wurde währenddessen geändert. Bitte neu prüfen und erneut veröffentlichen.',409);
  return {revision:row.revision,payloadHash:hash};
}

/**
 * Veröffentlicht den Arbeitsstand (nur Status aktiv) als neue, unveränderliche Freigabe. Nur der Betreiber.
 * Live wirkt sie erst, wenn das V10-Gate offen ist. Abweichungen vom Faktenblatt (releaseDeviations) nur mit
 * ausdrücklicher Bestätigung je Abweichung (confirmed: Liste der Kennungen); sie stehen danach in der Freigabe.
 * @param {any} db @param {{actor:string,actorKind:string,expectedRevision:number,expectedHash:string,note?:string|null,confirmed?:string[],now?:string}} input
 */
export async function publishRelease(db,{actor,actorKind,expectedRevision,expectedHash,note=null,confirmed=[],now=nowIso()}){
  checkActor(actor,actorKind,now);ownerOnly(actorKind,'Veröffentlichen');checkNote(note);
  need(Number.isInteger(expectedRevision)&&expectedRevision>=0,'Erwartete Freigabe-Nummer fehlt.');
  checkHash(expectedHash);
  const logId=await lastLogId(db);
  const rows=await loadRows(db);
  let payload;
  try{payload=buildRelease(rows,'freigabe');}catch(error){fail('Veröffentlichen abgelehnt, der Stand ist ungültig: '+error.message,422);}
  // 2E-2/2E-2K: Nur der Stand, den der Dialog gezeigt hat (Prüfsumme aus GET /freigabe-pruefung). Pflicht, auch beim Direktaufruf.
  need(await sha256(JSON.stringify(payload))===expectedHash,'Der Stand hat sich seit dem Öffnen geändert. Bitte neu prüfen.',409);
  const deviations=checkConfirmed(releaseDeviations(payload,(await readRelease(db))?.payload??null),confirmed);
  return insertRelease(db,{payload,actor,actorKind,expectedRevision,note,now,logId,revertsTo:null,confirmed:deviations});
}

/**
 * Rückgängig für den Live-Stand: legt eine frühere Freigabe als neue Freigabe an (nur Betreiber).
 * Der Arbeitsstand bleibt unverändert.
 * Abweichungen gegenüber dem aktuellen Stand (z. B. starker Preissprung) ebenfalls nur mit Bestätigung.
 * @param {any} db @param {{toRevision:number,actor:string,actorKind:string,expectedRevision:number,expectedHash:string,note?:string|null,confirmed?:string[],now?:string}} input
 */
export async function rollbackRelease(db,{toRevision,actor,actorKind,expectedRevision,expectedHash,note=null,confirmed=[],now=nowIso()}){
  checkActor(actor,actorKind,now);ownerOnly(actorKind,'Rückgängig');checkNote(note);
  need(Number.isInteger(toRevision)&&toRevision>=1,'Ziel-Freigabe fehlt.');
  need(Number.isInteger(expectedRevision)&&expectedRevision>=0,'Erwartete Freigabe-Nummer fehlt.');
  checkHash(expectedHash);
  const logId=await lastLogId(db);
  const target=await readRelease(db,toRevision);
  need(target,'Freigabe '+toRevision+' gibt es nicht.',404);
  // 2E-2/2E-2K: Die Ziel-Freigabe muss genau die sein, die der Dialog gezeigt hat. Pflicht, auch beim Direktaufruf.
  need(target.payloadHash===expectedHash,'Die Ziel-Freigabe passt nicht zur geprüften Prüfsumme. Bitte neu prüfen.',409);
  let payload;
  try{payload=validateRelease(target.payload,{neu:true});}catch(error){fail('Freigabe '+toRevision+' ist nach heutigen Regeln ungültig: '+error.message,422);}
  const deviations=checkConfirmed(releaseDeviations(payload,(await readRelease(db))?.payload??null),confirmed);
  return insertRelease(db,{payload,actor,actorKind,expectedRevision,note,now,logId,revertsTo:toRevision,confirmed:deviations});
}

/** Prüfsumme: genau 64 Zeichen 0–9, a–f. @param {unknown} value */
function checkHash(value){
  need(typeof value==='string'&&/^[a-f0-9]{64}$/.test(value),'Prüfsumme fehlt oder ist ungültig (64 Zeichen 0–9, a–f). Bitte neu prüfen.',422);
}

/**
 * Freigabe-Prüfung für den Bestätigungsdialog (2E-2). Der Stand wird genau einmal gebaut; Prüfsumme und Abweichungen
 * kommen aus genau diesem Stand. Ohne toRevision: Arbeitsstand (nur aktiv, nie Entwürfe) für „Veröffentlichen“.
 * Mit toRevision: Inhalt dieser Freigabe für „Rückgängig“ (Prüfsumme = ihre gespeicherte payload_hash).
 * basisStand ist die neueste Freigabe (Alt im Alt→Neu-Vergleich), basisFreigabe ihre Nummer (0 = noch keine).
 * Ändert sich danach etwas, lehnt das Veröffentlichen mit 409 ab (die Prüfsumme passt nicht mehr).
 * 2E-2K: Alt und Neu stammen aus demselben Zeitpunkt. Jede Änderung an Datenkern-Tabellen und Freigaben schreibt per
 * Trigger einen Protokolleintrag; ändert sich die letzte Protokoll-Nummer während des Lesens, wird einmal neu gelesen,
 * danach 409. So zeigt der Dialog nie einen halb alten, halb neuen Stand.
 * @param {any} db @param {{toRevision?:number|null}} [options]
 */
export async function loadReleaseCheck(db,{toRevision=null}={}){
  if(toRevision!==null)need(Number.isInteger(toRevision)&&toRevision>=1,'Ziel-Freigabe fehlt.');
  for(let attempt=0;attempt<2;attempt++){
    const before=await lastLogId(db);
    const check=await readReleaseCheck(db,toRevision);
    if(await lastLogId(db)===before)return check;
  }
  return fail('Der Stand ändert sich gerade (anderes Gerät). Bitte in einem Moment neu prüfen.',409);
}

/** Ein Lesevorgang der Freigabe-Prüfung (ohne Stabilitätsprüfung). @param {any} db @param {number|null} toRevision */
async function readReleaseCheck(db,toRevision){
  const latest=await readRelease(db);
  let stand,pruefsumme;
  if(toRevision===null){
    try{stand=buildRelease(await loadRows(db),'freigabe');}catch(error){fail('Der Stand ist ungültig: '+error.message,422);}
    pruefsumme=await sha256(JSON.stringify(stand));
  }else{
    const target=await readRelease(db,toRevision);
    need(target,'Freigabe '+toRevision+' gibt es nicht.',404);
    stand=target.payload;pruefsumme=target.payloadHash;
  }
  const basisStand=latest?.payload??null;
  return {stand,pruefsumme,basisFreigabe:latest?.revision??0,basisStand,abweichungen:releaseDeviations(stand,basisStand)};
}

/**
 * Abweichungen, die Lars bestätigen müsste: ohne toRevision für „Veröffentlichen“ (Arbeitsstand, nur aktiv),
 * mit toRevision für „Rückgängig“ auf diese Freigabe. Vergleich jeweils mit der neuesten Freigabe.
 * @param {any} db @param {{toRevision?:number|null}} [options]
 */
export async function loadDeviations(db,{toRevision=null}={}){
  const latest=(await readRelease(db))?.payload??null;
  if(toRevision===null)return releaseDeviations(buildRelease(await loadRows(db),'freigabe'),latest);
  need(Number.isInteger(toRevision)&&toRevision>=1,'Ziel-Freigabe fehlt.');
  const target=await readRelease(db,toRevision);
  need(target,'Freigabe '+toRevision+' gibt es nicht.',404);
  return releaseDeviations(target.payload,latest);
}

/** Neueste Freigabe (Panel-Ansicht). null, wenn noch nichts veröffentlicht ist. */
export async function loadPublishedRelease(db){
  const release=await readRelease(db);
  if(!release)return null;
  try{validateRelease(release.payload);}catch(error){fail('Freigabe '+release.revision+' ist ungültig: '+error.message,500);}
  const {payload,...meta}=release;
  return {...meta,priceModel:payload.priceModel,pickup:payload.pickup,content:payload.content,angebot:payload.angebot??null};
}

/** Stand für Webseite und Kunden. Solange das V10-Gate zu ist: immer null (es gelten die Live-Preise). */
export async function loadLiveRelease(db){
  if(!V10_LIVE_GATE.open)return null;
  return loadPublishedRelease(db);
}

export async function listReleases(db){
  return (await db.prepare('SELECT revision,payload_hash,published_at,published_by,reverts_to,note FROM dk_releases ORDER BY revision DESC').all()).results;
}
export async function listTrash(db){return (await db.prepare('SELECT entity,id,label,deleted_at,deleted_by,version FROM dk_trash ORDER BY deleted_at DESC,entity,id').all()).results;}
/** @param {any} db @param {{entity?:string,entityId?:string}} [filter] */
export async function listChanges(db,{entity,entityId}={}){
  if(entity)return (await db.prepare('SELECT * FROM dk_change_log WHERE entity=? AND entity_id=? ORDER BY id').bind(entity,entityId).all()).results;
  return (await db.prepare('SELECT * FROM dk_change_log ORDER BY id').all()).results;
}
