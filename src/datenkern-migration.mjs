// Datenkern Etappe 2E-1: Schema-Version, Nachrüsten älterer Stände und Selbstkontrolle beim Start.
// Nur additiv: Tabellen und Zeilen werden nie gelöscht. Bekannte Trigger, Sichten und Indizes eines älteren Stands werden
// gelöscht und neu angelegt, weil CREATE … IF NOT EXISTS einen alten Inhalt (z. B. die Fotos-Sperre aus 2K) still stehen ließe.
// 2E-2K: Unbekannte dk_-Trigger, -Sichten oder -Indizes werden nie gelöscht; der Start bricht dann ab (nichts geändert).
// 2E-3: Version 2 bringt dk_media_files (Bild-Prüfsumme → Datei-ID). Schritt 1→2 legt wie das Nachrüsten alle bekannten Trigger,
// Sichten und Indizes neu an. Älterer Code (Version 1) sieht Version 2 als unbekannt: nur der Datenkern antwortet 503, das Panel läuft.
// Version 3 (23.12.2026) bringt dk_bausteine (Bausteine des Konfigurators). Schritt 2→3 läuft gleich: neue Tabelle, Trigger neu.
// Version 4 (23.12.2026) bringt dk_bausteine.nur_material (Baustein nur bei passendem Sitzbezug). Schritt 3→4: Spalte dazu, Trigger neu.
// Version 5 (24.12.2026) bringt die Tabellen dk_express, dk_partner und dk_empfehlungen und neue Spalten in dk_packages (Aufschläge,
// Enthalten, Standzeit, Garantie, sichtbar) und dk_price_rules (Preis nach Prüfung, sichtbar). Schritt 4→5: Tabellen und Spalten dazu, Trigger neu.
// Version 6 (24.12.2026) bringt die Tabelle dk_fahrzeuge (Modell → Größe) und dk_packages.klassenpreise. Schritt 5→6 läuft gleich.
// Version 7 (25.12.2026) bringt die ganze Fahrzeugliste: Baujahre, weitere Namen, Verdeck, „oben zeigen“ und Neupreis in dk_fahrzeuge. Schritt 6→7 läuft gleich.
// Geladen wird dieses Modul nur, wenn der Bereich an ist (server/datenkern-schalter.mjs).
import {DATENKERN_SCHEMA,DATENKERN_TABLES} from './datenkern-schema.mjs';

/** Aktuelle Fassung des Datenkern-Schemas. Steigt mit jeder Schema-Änderung; jeder Schritt v→v+1 legt seine Trigger neu an. */
export const DATENKERN_SCHEMA_VERSION=7;

/** Genau eine Zeile. Sie wird nie gelöscht und geht nie zurück (älterer Code schreibt nie in ein neueres Schema). */
export const DATENKERN_VERSION_SCHEMA=Object.freeze([
  `CREATE TABLE IF NOT EXISTS dk_schema_version(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version>=1),updated_at TEXT NOT NULL CHECK(length(updated_at) BETWEEN 20 AND 30))`,
  `CREATE TRIGGER IF NOT EXISTS dk_schema_version_no_delete BEFORE DELETE ON dk_schema_version BEGIN SELECT RAISE(ABORT,'Die Datenkern-Version wird nie gelöscht.'); END`,
  `CREATE TRIGGER IF NOT EXISTS dk_schema_version_no_downgrade BEFORE UPDATE ON dk_schema_version WHEN NEW.id IS NOT OLD.id OR NEW.version<OLD.version BEGIN SELECT RAISE(ABORT,'Die Datenkern-Version geht nie zurück.'); END`,
]);

/**
 * Spalten, die ein älterer Stand nachgerüstet bekommt. Nur ADD COLUMN mit Standardwert: alte Zeilen bleiben gültig.
 * Die Definitionen stehen nur im Schema (`nachgeruestet`), allein dk_releases ist dort keine eigene Tabelle.
 */
const ADDED_COLUMNS=Object.freeze([
  {table:'dk_releases',column:'confirmed_json',definition:`TEXT NOT NULL DEFAULT '[]' CHECK(typeof(confirmed_json)='text' AND json_valid(confirmed_json) AND json_type(confirmed_json)='array')`},
  ...Object.entries(DATENKERN_TABLES).flatMap(([table,spec])=>(/** @type {{nachgeruestet?:string[]}} */(spec).nachgeruestet??[]).map(sql=>({table,column:sql.slice(0,sql.indexOf(' ')),definition:sql.slice(sql.indexOf(' ')+1)})))
]);
for(const {table,column,definition} of ADDED_COLUMNS)
  if(!DATENKERN_SCHEMA.some(sql=>sql.startsWith(`CREATE TABLE IF NOT EXISTS ${table}(`)&&sql.includes(`,${column} ${definition}`)))
    throw Error(`Nachrüst-Spalte ${table}.${column} passt nicht zum Schema.`);

/** Namen aller Trigger, Sichten und Indizes, die dieser Stand selbst anlegt (Form „typ:name“). Nur diese darf das Nachrüsten löschen. */
const KNOWN_OBJECTS=new Set([...DATENKERN_SCHEMA,...DATENKERN_VERSION_SCHEMA].flatMap(sql=>{
  const match=/^CREATE (?:UNIQUE )?(TRIGGER|VIEW|INDEX) IF NOT EXISTS (dk_\w+)/.exec(sql);
  return match?[match[1].toLowerCase()+':'+match[2]]:[];
}));

/** Gleiche Schreibweise für Tabellen: SQLite setzt bei ADD COLUMN ", " statt "," und speichert ohne IF NOT EXISTS. */
const normalize=(/** @type {string|null} */sql)=>(sql??'').replace(/^CREATE TABLE IF NOT EXISTS /,'CREATE TABLE ').replace(/\s+/g,' ').replace(/ ?, ?/g,',').trim();

/** Aufbau jeder eigenen Tabelle nach diesem Stand. @type {Map<string,string>} */
const TABLE_SQL=new Map([...DATENKERN_SCHEMA,...DATENKERN_VERSION_SCHEMA].flatMap(sql=>{
  const match=/^CREATE TABLE IF NOT EXISTS (dk_\w+)\(/.exec(sql);
  return match?[/** @type {[string,string]} */([match[1],normalize(sql)])]:[];
}));

/**
 * Codex #123: Eine vorhandene dk_-Tabelle mit anderem Aufbau erkennen, bevor die Version geschrieben wird. Sonst steht die Version auf
 * „aktuell“, und die Selbstkontrolle scheitert bei jedem weiteren Start. Nachrüst-Spalten dürfen fehlen, die kommen gleich dazu.
 * @param {{type:string,name:string,sql:string|null}[]} objects
 */
function incompatibleTables(objects){
  return objects.filter(item=>{
    let expected=item.type==='table'?TABLE_SQL.get(item.name):undefined;
    if(expected===undefined)return false;
    const sql=normalize(item.sql);
    for(const {table,column,definition} of ADDED_COLUMNS)
      if(table===item.name&&!sql.includes(`,${column} `))expected=expected.replace(normalize(`,${column} ${definition}`),'');
    return sql!==expected;
  });
}

/** Legt die Version an oder hebt sie an (nie zurück: Trigger dk_schema_version_no_downgrade). */
const VERSION_ROW=`INSERT INTO dk_schema_version(id,version,updated_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,updated_at=excluded.updated_at WHERE dk_schema_version.version<excluded.version`;
/** Versionen mit einem Schritt auf DATENKERN_SCHEMA_VERSION. null = Altstand ohne Version (vor 2E-1). */
const STEPS=new Set([null,1,2,3,4,5,6]);
const KIND={table:'Tabelle',trigger:'Trigger',view:'Sicht',index:'Index'};

/** @param {any} db */
async function readObjects(db){
  /** @type {{type:string,name:string,sql:string|null}[]} */
  const rows=(await db.prepare("SELECT type,name,sql FROM sqlite_master WHERE name GLOB 'dk_*' ORDER BY type,name").all()).results;
  return rows.map(row=>({type:row.type,name:row.name,sql:row.sql}));
}

/** Gespeicherte Version oder null (keine Versionstabelle bzw. keine Zeile). @param {any} db */
export async function readDatenkernVersion(db){
  const table=await db.prepare("SELECT 1 AS found FROM sqlite_master WHERE type='table' AND name='dk_schema_version'").first();
  if(!table)return null;
  const row=await db.prepare('SELECT version FROM dk_schema_version WHERE id=1').first();
  return row?row.version:null;
}

/** @param {any} db @param {string} table */
async function columnNames(db,table){
  return new Set((await db.prepare('SELECT name FROM pragma_table_xinfo(?)').bind(table).all()).results.map((/** @type {any} */row)=>row.name));
}

/** @param {{type:string,name:string}} item */
const objectLabel=item=>`${KIND[/** @type {keyof typeof KIND} */(item.type)]??item.type} ${item.name}`;

function versionError(version){
  const error=Error(version>DATENKERN_SCHEMA_VERSION
    ?`Unbekannte Datenkern-Version ${version} (dieser Stand kennt bis ${DATENKERN_SCHEMA_VERSION}). Nichts geändert.`
    :`Datenkern-Version ${version} hat keinen Nachrüst-Schritt. Nichts geändert.`);
  return Object.assign(error,{code:'DATENKERN_VERSION'});
}

/**
 * Bringt das Datenkern-Schema auf DATENKERN_SCHEMA_VERSION. Alles in einer Transaktion (batch).
 * - keine dk_-Objekte: aktuelles Schema und Version anlegen
 * - dk_-Objekte ohne Version (Altstand, z. B. aus einer früheren Prüfung): bekannte Trigger, Sichten, Indizes neu; fehlende Spalten
 *   nachrüsten. Ein unbekanntes dk_-Objekt: Fehler DATENKERN_UNBEKANNT, nichts wird gelöscht oder geschrieben.
 *   Eine eigene Tabelle mit anderem Aufbau: Fehler DATENKERN_TABELLE, nichts wird geschrieben (auch keine Version)
 * - Version 1 (2E-1 bis 2E-2K) bis 6: wie beim Altstand, neue Tabellen kommen über CREATE TABLE IF NOT EXISTS dazu, Version wird 7
 * - neuere Version: Fehler, nichts wird geschrieben
 * Startet ein zweiter Prozess gleichzeitig (Panel und Wartungsdienst), gewinnt einer; der andere sieht danach die aktuelle Version.
 * @param {any} db @param {{now?:string}} [options]
 */
export async function applyDatenkernMigrations(db,{now=new Date().toISOString()}={}){
  const version=await readDatenkernVersion(db);
  if(version===DATENKERN_SCHEMA_VERSION)return {result:'aktuell',version};
  if(!STEPS.has(version))throw versionError(/** @type {number} */(version));
  const objects=await readObjects(db);
  /** @type {string[]} */ const statements=[];
  if(objects.length>0){
    // 2E-2K: Nur bekannte Objekte löschen. Ein fremdes dk_-Objekt bleibt stehen, der Start bricht ab (Lars bzw. Entwicklung prüft).
    const unknown=objects.filter(item=>item.type!=='table'&&item.sql!==null&&!KNOWN_OBJECTS.has(item.type+':'+item.name));
    if(unknown.length>0)throw Object.assign(Error(`Unbekannte Datenkern-Objekte: ${unknown.map(objectLabel).join(', ')}. Nicht gelöscht, nichts geändert. Bitte prüfen.`),{code:'DATENKERN_UNBEKANNT'});
    const wrong=incompatibleTables(objects);
    if(wrong.length>0)throw Object.assign(Error(`${wrong.map(objectLabel).join(', ')}: anderer Aufbau als erwartet. Nicht überschrieben, nichts geändert. Bitte prüfen.`),{code:'DATENKERN_TABELLE'});
    for(const type of ['trigger','view','index'])
      for(const item of objects)if(item.type===type&&item.sql!==null)statements.push(`DROP ${type.toUpperCase()} IF EXISTS ${item.name}`);
    for(const {table,column,definition} of ADDED_COLUMNS)
      if(objects.some(item=>item.type==='table'&&item.name===table)&&!(await columnNames(db,table)).has(column))
        statements.push(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
  statements.push(...DATENKERN_SCHEMA,...DATENKERN_VERSION_SCHEMA);
  try{
    await db.batch([...statements.map(sql=>db.prepare(sql)),db.prepare(VERSION_ROW).bind(DATENKERN_SCHEMA_VERSION,now)]);
  }catch(error){
    if(await readDatenkernVersion(db)===DATENKERN_SCHEMA_VERSION)return {result:'parallel',version:DATENKERN_SCHEMA_VERSION};
    throw error;
  }
  return {result:version!==null?'aktualisiert':objects.length>0?'nachgeruestet':'neu',version:DATENKERN_SCHEMA_VERSION};
}

/**
 * Selbstkontrolle nach dem Start: Jedes Datenkern-Objekt der Referenz (frisch angelegt) ist vorhanden und gleich.
 * Trigger, Sichten und Indizes zeichengenau, Tabellen bis auf Leerzeichen. Fremde Trigger, Sichten oder Indizes zählen als Abweichung.
 * @param {any} db @param {any} reference frische Datenbank, auf der applyDatenkernMigrations lief
 * @returns {Promise<string[]>} leere Liste = in Ordnung
 */
export async function checkDatenkernSchema(db,reference){
  /** @type {string[]} */ const problems=[];
  const version=await readDatenkernVersion(db);
  if(version!==DATENKERN_SCHEMA_VERSION)problems.push(`Version ${version??'fehlt'} statt ${DATENKERN_SCHEMA_VERSION}`);
  const actual=await readObjects(db),expected=await readObjects(reference);
  for(const item of expected){
    const found=actual.find(other=>other.type===item.type&&other.name===item.name);
    const label=objectLabel(item);
    if(!found)problems.push(label+' fehlt');
    else if(item.type==='table'?normalize(found.sql)!==normalize(item.sql):found.sql!==item.sql)problems.push(label+' weicht ab');
  }
  for(const item of actual)
    if(item.type!=='table'&&!expected.some(other=>other.type===item.type&&other.name===item.name))
      problems.push(objectLabel(item)+' ist unbekannt');
  return problems;
}
