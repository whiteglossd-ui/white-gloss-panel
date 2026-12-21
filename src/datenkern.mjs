// Datenkern „Panel als Zentrale“, Etappe 1: Pakete, Preisregeln, Fahrzeugklassen, Orte,
// Papierkorb und Änderungsprotokoll. Rein additiv (Präfix dk_). Noch NICHT in src/schema.mjs
// eingebunden: Die Live-Datenbank bleibt unverändert, bis Etappe 2 einen Bildschirm dafür hat.
// Regeln: nie endgültig löschen (nur Papierkorb), jede Änderung landet automatisch im Protokoll,
// Änderungen nur mit passender Version (kein stilles Überschreiben).
import {PRICE_MODEL_V10,validatePriceModel} from './price-engine-v10.mjs';

const ACTOR_KINDS=['betreiber','mitarbeiter','ki','system'];
const COMMON=`sort_order INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'entwurf' CHECK(status IN ('entwurf','aktiv','inaktiv')),deleted_at TEXT,deleted_by TEXT,version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),updated_at TEXT NOT NULL,updated_by TEXT NOT NULL,updated_by_kind TEXT NOT NULL CHECK(updated_by_kind IN ('betreiber','mitarbeiter','ki','system'))`;
const COMMON_COLUMNS=['sort_order','status','deleted_at','deleted_by','version'];

/** Tabellen mit ihren fachlichen Spalten. Nur diese Spalten dürfen über updateEntry geändert werden. */
export const DATENKERN_TABLES=Object.freeze({
  dk_packages:{label:'label',columns:['label','base_price_eur','lack_surcharge','listed_as_from','durations'],
    sql:`id TEXT PRIMARY KEY,label TEXT NOT NULL,base_price_eur INTEGER NOT NULL CHECK(base_price_eur>=0),lack_surcharge INTEGER NOT NULL CHECK(lack_surcharge IN (0,1)),listed_as_from INTEGER NOT NULL DEFAULT 0 CHECK(listed_as_from IN (0,1)),durations TEXT CHECK(durations IS NULL OR json_valid(durations))`},
  dk_vehicle_classes:{label:'label',columns:['label','factor_percent','price_mode'],
    sql:`id TEXT PRIMARY KEY,label TEXT NOT NULL,factor_percent INTEGER CHECK(factor_percent IS NULL OR factor_percent>0),price_mode TEXT NOT NULL CHECK(price_mode IN ('price','inspection'))`,
    constraints:`CHECK((price_mode='price' AND factor_percent IS NOT NULL) OR (price_mode='inspection' AND factor_percent IS NULL))`},
  dk_price_rules:{label:'label',columns:['label','amount_eur','before_factor','from_price','guide_value','only_for','included_in','rule_kind'],
    sql:`id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('aufschlag','extra')),rule_key TEXT NOT NULL,stage TEXT NOT NULL DEFAULT '',label TEXT NOT NULL,amount_eur INTEGER NOT NULL CHECK(amount_eur>=0),before_factor INTEGER NOT NULL DEFAULT 0 CHECK(before_factor IN (0,1)),from_price INTEGER NOT NULL DEFAULT 0 CHECK(from_price IN (0,1)),guide_value INTEGER NOT NULL DEFAULT 0 CHECK(guide_value IN (0,1)),only_for TEXT CHECK(only_for IS NULL OR json_valid(only_for)),included_in TEXT CHECK(included_in IS NULL OR json_valid(included_in)),rule_kind TEXT NOT NULL DEFAULT 'extra' CHECK(rule_kind IN ('aufschlag','extra','schutzwechsel'))`},
  dk_no_price_rules:{label:'id',columns:['vehicle_class_id','package_id','condition_stage','note'],
    sql:`id TEXT PRIMARY KEY,vehicle_class_id TEXT NOT NULL,package_id TEXT NOT NULL,condition_stage TEXT NOT NULL CHECK(condition_stage IN ('mittel','stark')),note TEXT`},
  dk_places:{label:'name',columns:['name','pickup_mode','note'],
    sql:`id TEXT PRIMARY KEY,name TEXT NOT NULL,pickup_mode TEXT NOT NULL CHECK(pickup_mode IN ('kostenlos','nach_pruefung')),note TEXT`},
  dk_settings:{label:'label',columns:['label','value'],
    sql:`id TEXT PRIMARY KEY,label TEXT NOT NULL,value TEXT NOT NULL CHECK(json_valid(value))`}
});

const fixedColumns=table=>['id',...(table==='dk_price_rules'?['kind','rule_key','stage']:[])];
const rowJson=(alias,table)=>`json_object(${[...fixedColumns(table),...DATENKERN_TABLES[table].columns,...COMMON_COLUMNS].map(column=>`'${column}',${alias}.${column}`).join(',')})`;

function tableStatements(table){
  const {sql,constraints}=DATENKERN_TABLES[table];
  const action=`CASE WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN 'papierkorb' WHEN OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN 'wiederherstellen' ELSE 'aendern' END`;
  return [
    `CREATE TABLE IF NOT EXISTS ${table}(${sql},${COMMON}${constraints?','+constraints:''})`,
    `CREATE TRIGGER IF NOT EXISTS ${table}_no_delete BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT,'Datenkern-Einträge werden nicht gelöscht. Bitte in den Papierkorb legen.'); END`,
    `CREATE TRIGGER IF NOT EXISTS ${table}_version BEFORE UPDATE ON ${table} WHEN NEW.version IS NOT OLD.version+1 BEGIN SELECT RAISE(ABORT,'Version veraltet. Bitte neu laden.'); END`,
    `CREATE TRIGGER IF NOT EXISTS ${table}_id_fixed BEFORE UPDATE OF id ON ${table} WHEN NEW.id IS NOT OLD.id BEGIN SELECT RAISE(ABORT,'Die Kennung eines Eintrags ist unveränderlich.'); END`,
    `CREATE TRIGGER IF NOT EXISTS ${table}_log_insert AFTER INSERT ON ${table} BEGIN INSERT INTO dk_change_log(at,actor,actor_kind,entity,entity_id,action,before_json,after_json) VALUES(NEW.updated_at,NEW.updated_by,NEW.updated_by_kind,'${table}',NEW.id,'anlegen',NULL,${rowJson('NEW',table)}); END`,
    `CREATE TRIGGER IF NOT EXISTS ${table}_log_update AFTER UPDATE ON ${table} BEGIN INSERT INTO dk_change_log(at,actor,actor_kind,entity,entity_id,action,before_json,after_json) VALUES(NEW.updated_at,NEW.updated_by,NEW.updated_by_kind,'${table}',NEW.id,${action},${rowJson('OLD',table)},${rowJson('NEW',table)}); END`
  ];
}

/** SQL des Datenkerns. Idempotent (IF NOT EXISTS), rein additiv. */
export const DATENKERN_SCHEMA=Object.freeze([
  `CREATE TABLE IF NOT EXISTS dk_change_log(id INTEGER PRIMARY KEY AUTOINCREMENT,at TEXT NOT NULL,actor TEXT NOT NULL,actor_kind TEXT NOT NULL CHECK(actor_kind IN ('betreiber','mitarbeiter','ki','system')),entity TEXT NOT NULL,entity_id TEXT NOT NULL,action TEXT NOT NULL CHECK(action IN ('anlegen','aendern','papierkorb','wiederherstellen')),before_json TEXT,after_json TEXT)`,
  `CREATE INDEX IF NOT EXISTS dk_change_log_entity ON dk_change_log(entity,entity_id,id)`,
  `CREATE TRIGGER IF NOT EXISTS dk_change_log_no_update BEFORE UPDATE ON dk_change_log BEGIN SELECT RAISE(ABORT,'Das Änderungsprotokoll ist unveränderlich.'); END`,
  `CREATE TRIGGER IF NOT EXISTS dk_change_log_no_delete BEFORE DELETE ON dk_change_log BEGIN SELECT RAISE(ABORT,'Das Änderungsprotokoll ist unveränderlich.'); END`,
  ...Object.keys(DATENKERN_TABLES).flatMap(tableStatements),
  `CREATE UNIQUE INDEX IF NOT EXISTS dk_price_rules_active ON dk_price_rules(kind,rule_key,stage) WHERE deleted_at IS NULL`,
  `CREATE VIEW IF NOT EXISTS dk_trash AS ${Object.entries(DATENKERN_TABLES).map(([table,{label}])=>`SELECT '${table}' AS entity,id,${label} AS label,deleted_at,deleted_by,version FROM ${table} WHERE deleted_at IS NOT NULL`).join(' UNION ALL ')}`
]);

/** Orte mit kostenlosem Hol- und Bringservice (Faktenblatt 3). */
export const FREE_PICKUP_PLACES=Object.freeze([
  ['horb-am-neckar','Horb am Neckar'],['voehringen','Vöhringen'],['sulz-am-neckar','Sulz am Neckar'],
  ['schopfloch','Schopfloch'],['dornstetten','Dornstetten'],['empfingen','Empfingen'],
  ['freudenstadt','Freudenstadt'],['lossburg','Loßburg'],['alpirsbach','Alpirsbach']
]);

const SEED_ACTOR='system:faktenblatt-v10';
const bit=value=>value?1:0;
const json=value=>value===undefined||value===null?null:JSON.stringify(value);

/** Startwerte aus dem Faktenblatt V10 als Entwurf. Vorhandene Kennungen bleiben unberührt (ON CONFLICT DO NOTHING). */
export function datenkernSeedRows(model=PRICE_MODEL_V10){
  const rows=[];
  const push=(table,values)=>rows.push({table,values});
  Object.entries(model.packages).forEach(([id,pkg],index)=>push('dk_packages',{id,label:pkg.label,base_price_eur:pkg.basePriceEur,lack_surcharge:bit(pkg.lackSurcharge),listed_as_from:bit(pkg.listedAsFrom),durations:json(pkg.durations),sort_order:index}));
  Object.entries(model.vehicleClasses).forEach(([id,vehicle],index)=>push('dk_vehicle_classes',{id,label:vehicle.label,factor_percent:vehicle.factorPercent,price_mode:vehicle.priceMode,sort_order:index}));
  let order=0;
  for(const [area,stages] of Object.entries(model.surcharges))for(const [stage,amount] of Object.entries(stages))
    push('dk_price_rules',{id:`aufschlag:${area}:${stage}`,kind:'aufschlag',rule_key:area,stage,label:`Aufschlag ${area} ${stage}`,amount_eur:amount,before_factor:bit(area==='innen'),only_for:area==='lack'?json(Object.keys(model.packages).filter(key=>model.packages[key].lackSurcharge)):null,rule_kind:'aufschlag',sort_order:order++});
  for(const [key,extra] of Object.entries(model.extras)){
    const base={kind:'extra',rule_key:key,only_for:json(extra.onlyFor),included_in:json(extra.includedIn),rule_kind:extra.kind||'extra'};
    if(extra.stages)for(const [stage,amount] of Object.entries(extra.stages))
      push('dk_price_rules',{...base,id:`extra:${key}:${stage}`,stage,label:extra.label,amount_eur:amount,from_price:bit((extra.fromStages||[]).includes(stage)),guide_value:bit((extra.guideStages||[]).includes(stage)),sort_order:order++});
    else push('dk_price_rules',{...base,id:`extra:${key}`,stage:'',label:extra.label,amount_eur:extra.priceEur,from_price:bit(extra.from),sort_order:order++});
  }
  for(const rule of model.noPriceRules)push('dk_no_price_rules',{id:`${rule.vehicleClass}:${rule.package}:${rule.conditionStage}`,vehicle_class_id:rule.vehicleClass,package_id:rule.package,condition_stage:rule.conditionStage,note:'Kein Online-Preis (Faktenblatt 2.7)'});
  FREE_PICKUP_PLACES.forEach(([id,name],index)=>push('dk_places',{id,name,pickup_mode:'kostenlos',note:null,sort_order:index}));
  push('dk_settings',{id:'preismodell_version',label:'Preismodell',value:json(model.version)});
  push('dk_settings',{id:'hoechstbetrag_gruppen',label:'Extras mit Höchstbetrag bei gemeinsamer Wahl',value:json(model.maxAmountGroups)});
  push('dk_settings',{id:'abholung_mindestwert_innen_eur',label:'Mindestauftragswert für kostenlose Abholung bei reinen Innenarbeiten',value:json(200)});
  push('dk_settings',{id:'abholung_sonst',label:'Abholung außerhalb der kostenlosen Orte',value:json('nach_pruefung')});
  return rows;
}

function need(ok,message,status=400){if(!ok)throw Object.assign(new Error(message),{status});}
const nowIso=()=>new Date().toISOString();

/** Legt die Datenkern-Tabellen an (idempotent). */
export async function applyDatenkernSchema(db){
  await db.batch(DATENKERN_SCHEMA.map(sql=>db.prepare(sql)));
}

/** Schreibt die Startwerte als Entwurf. Vorhandene Einträge bleiben unverändert. */
export async function seedDatenkern(db,{now=nowIso()}={}){
  const statements=datenkernSeedRows().map(({table,values})=>{
    const row={...values,updated_at:now,updated_by:SEED_ACTOR,updated_by_kind:'system'};
    const columns=Object.keys(row);
    return db.prepare(`INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')}) ON CONFLICT(id) DO NOTHING`).bind(...columns.map(column=>row[column]));
  });
  await db.batch(statements);
}

function checkTable(table){need(Object.hasOwn(DATENKERN_TABLES,table),'Unbekannte Datenkern-Tabelle.');return table;}
function checkActor({actor,actorKind}){
  need(typeof actor==='string'&&actor.trim().length>0,'Wer ändert, muss angegeben sein.');
  need(ACTOR_KINDS.includes(actorKind),'Unbekannte Rolle.');
}

/** Ändert fachliche Felder eines Eintrags. Nur mit aktueller Version; Protokoll schreibt der Trigger. */
export async function updateEntry(db,{table,id,version,changes,actor,actorKind,now=nowIso()}){
  checkTable(table);checkActor({actor,actorKind});
  const allowed=DATENKERN_TABLES[table].columns;
  const keys=Object.keys(changes||{});
  need(keys.length>0,'Keine Änderung angegeben.');
  for(const key of keys)need(allowed.includes(key),'Feld „'+key+'“ ist hier nicht änderbar.');
  // RETURNING statt changes-Zähler: Der Protokoll-Trigger zählt sonst als zweite Änderung mit.
  const row=await db.prepare(`UPDATE ${table} SET ${keys.map(key=>key+'=?').join(',')},version=version+1,updated_at=?,updated_by=?,updated_by_kind=? WHERE id=? AND version=? AND deleted_at IS NULL RETURNING version`)
    .bind(...keys.map(key=>changes[key]),now,actor,actorKind,id,version).first();
  need(row?.version===version+1,'Eintrag nicht gefunden, im Papierkorb oder Version veraltet.',409);
  return row.version;
}

async function setTrash(db,{table,id,version,actor,actorKind,now=nowIso()},toTrash){
  checkTable(table);checkActor({actor,actorKind});
  const row=await db.prepare(`UPDATE ${table} SET deleted_at=?,deleted_by=?,version=version+1,updated_at=?,updated_by=?,updated_by_kind=? WHERE id=? AND version=? AND deleted_at IS ${toTrash?'NULL':'NOT NULL'} RETURNING version`)
    .bind(toTrash?now:null,toTrash?actor:null,now,actor,actorKind,id,version).first();
  need(row?.version===version+1,toTrash?'Eintrag nicht gefunden, schon im Papierkorb oder Version veraltet.':'Eintrag nicht im Papierkorb oder Version veraltet.',409);
  return row.version;
}

/** Legt einen Eintrag in den Papierkorb. Er bleibt vollständig erhalten. */
export const moveToTrash=(db,input)=>setTrash(db,input,true);
/** Holt einen Eintrag aus dem Papierkorb zurück. */
export const restoreFromTrash=(db,input)=>setTrash(db,input,false);

export async function listTrash(db){return (await db.prepare('SELECT entity,id,label,deleted_at,deleted_by,version FROM dk_trash ORDER BY deleted_at DESC,entity,id').all()).results;}
/** @param {any} db @param {{entity?:string,entityId?:string}} [filter] */
export async function listChanges(db,{entity,entityId}={}){
  if(entity)return (await db.prepare('SELECT * FROM dk_change_log WHERE entity=? AND entity_id=? ORDER BY id').bind(entity,entityId).all()).results;
  return (await db.prepare('SELECT * FROM dk_change_log ORDER BY id').all()).results;
}

const parse=value=>value===null||value===undefined?undefined:JSON.parse(value);
const live=`deleted_at IS NULL AND status!='inaktiv'`;

/** Baut aus dem Datenkern ein Preismodell für quoteV10. Papierkorb und inaktive Einträge zählen nicht. */
export async function loadPriceModel(db){
  const all=async sql=>(await db.prepare(sql).all()).results;
  const packages={},vehicleClasses={},surcharges={innen:{},aussen:{},lack:{}},extras={};
  for(const row of await all(`SELECT * FROM dk_packages WHERE ${live} ORDER BY sort_order,id`))
    packages[row.id]={label:row.label,basePriceEur:row.base_price_eur,lackSurcharge:row.lack_surcharge===1,listedAsFrom:row.listed_as_from===1,durations:parse(row.durations)??null};
  for(const row of await all(`SELECT * FROM dk_vehicle_classes WHERE ${live} ORDER BY sort_order,id`))
    vehicleClasses[row.id]={label:row.label,factorPercent:row.factor_percent,priceMode:row.price_mode};
  for(const row of await all(`SELECT * FROM dk_price_rules WHERE ${live} ORDER BY sort_order,id`)){
    if(row.kind==='aufschlag'){need(Object.hasOwn(surcharges,row.rule_key),'Unbekannter Aufschlag im Datenkern.',500);surcharges[row.rule_key][row.stage]=row.amount_eur;continue;}
    const extra=extras[row.rule_key]??={label:row.label};
    extra.label=row.label;
    const onlyFor=parse(row.only_for),includedIn=parse(row.included_in);
    if(onlyFor)extra.onlyFor=onlyFor;
    if(includedIn)extra.includedIn=includedIn;
    if(row.rule_kind==='schutzwechsel')extra.kind='schutzwechsel';
    if(row.stage===''){extra.priceEur=row.amount_eur;if(row.from_price)extra.from=true;continue;}
    (extra.stages??={})[row.stage]=row.amount_eur;
    if(row.guide_value)(extra.guideStages??=[]).push(row.stage);
    if(row.from_price)(extra.fromStages??=[]).push(row.stage);
  }
  const noPriceRules=(await all(`SELECT * FROM dk_no_price_rules WHERE ${live} ORDER BY sort_order,id`)).map(row=>({vehicleClass:row.vehicle_class_id,package:row.package_id,conditionStage:row.condition_stage}));
  const settings=Object.fromEntries((await all(`SELECT id,value FROM dk_settings WHERE ${live}`)).map(row=>[row.id,JSON.parse(row.value)]));
  return validatePriceModel({version:settings.preismodell_version??'unbekannt',packages,surcharges,vehicleClasses,extras,noPriceRules,maxAmountGroups:settings.hoechstbetrag_gruppen??[]});
}
