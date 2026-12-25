// Datenkern-Schema (Etappe 2A, erweitert in 2B): Tabellen, Prüfregeln und Trigger als reines SQL.
// Build-Falle: scripts/build.mjs fügt src/schema.mjs als Text zusammen und entfernt dort keine
// import-Zeilen. Deshalb steht der Datenkern in eigenen Dateien und ist NICHT in src/schema.mjs
// eingebunden. Die Verdrahtung kommt erst in Etappe 2E mit eigenem Test.
// Noch nie auf eine Live-Datenbank angewendet: Änderungen am Schema brauchen deshalb keine Migration.
// Ab 2E-1 versioniert: Jede Schemaänderung erhöht DATENKERN_SCHEMA_VERSION und braucht einen Schritt in src/datenkern-migration.mjs.
import {FACTOR_PERCENT_RANGE,MAX_AMOUNT_EUR} from './price-engine-v10.mjs';
import {FAHRZEUG_AUFBAUTEN,MAX_WERT_EUR} from './konfigurator-angebot.mjs';
import {TIME_GLOB,bool,idCheck,int,jsonOf,label,list,note,optional,text} from './datenkern-sql.mjs';
import {CONTENT_INDEXES,CONTENT_TABLES,MEDIA_MAX_BYTES} from './datenkern-inhalte-schema.mjs';

export const ACTOR_KINDS=Object.freeze(['betreiber','mitarbeiter','ki','system']);
export const ENTRY_STATUSES=Object.freeze(['entwurf','aktiv','inaktiv']);
export const ID_PATTERN=/^[a-z0-9][a-z0-9:_-]{0,79}$/;
export const ISO_TIME=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const [FACTOR_MIN,FACTOR_MAX]=FACTOR_PERCENT_RANGE;

/** Gemeinsame Spalten jeder Datenkern-Tabelle. */
export const COMMON_COLUMNS=Object.freeze(['sort_order','status','deleted_at','deleted_by','version']);
const COMMON=[
  `sort_order INTEGER NOT NULL DEFAULT 0 CHECK(${int('sort_order',0,1000000)})`,
  `status TEXT NOT NULL DEFAULT 'entwurf' CHECK(status IN (${list(ENTRY_STATUSES)}))`,
  `deleted_at TEXT CHECK(${optional('deleted_at',`deleted_at GLOB ${TIME_GLOB}`)})`,
  `deleted_by TEXT`,
  `version INTEGER NOT NULL DEFAULT 1 CHECK(${int('version',1,1000000000)})`,
  `updated_at TEXT NOT NULL CHECK(updated_at GLOB ${TIME_GLOB})`,
  `updated_by TEXT NOT NULL CHECK(${label('updated_by')})`,
  `updated_by_kind TEXT NOT NULL CHECK(updated_by_kind IN (${list(ACTOR_KINDS)}))`,
  `CHECK((deleted_at IS NULL)=(deleted_by IS NULL))`
];

/**
 * Tabellen mit ihren fachlichen Spalten und Feldarten.
 * fixed: nach dem Anlegen unveränderlich (Feldart text, abweichend in fixedTypes). columns: über updateEntry änderbar
 * (dazu status und sort_order).
 * Feldarten: text, text?, int, int?, bool, bool?, json (Liste, Pflicht), json? (optional), value (beliebiger JSON-Wert).
 * Inhalte (Leistungen, Seiten, FAQ, Öffnungszeiten, Ortsseiten, Mediathek) stehen in src/datenkern-inhalte-schema.mjs.
 */
export const DATENKERN_TABLES=Object.freeze({
  // Schema-Version 5 (Lars, 24.12.2026): eigene Zustands-Aufschläge je Paket {innen,aussen,lack:{mittel,stark}} (leer = allgemeine Aufschläge),
  // dazu „Was ist enthalten“, Standzeit, Garantie und ob das Paket im Konfigurator steht.
  dk_packages:{label:'label',fixed:[],
    columns:{label:'text',base_price_eur:'int',lack_surcharge:'bool',listed_as_from:'bool',durations:'json?',aufschlaege:'json?',enthalten:'json',standzeit:'text?',garantie:'text?',im_konfigurator:'bool',klassenpreise:'json?'},
    defaults:{listed_as_from:0,durations:null,aufschlaege:null,enthalten:'[]',standzeit:null,garantie:null,im_konfigurator:1,klassenpreise:null},
    nachgeruestet:[`aufschlaege TEXT CHECK(${optional('aufschlaege',jsonOf('aufschlaege','object'))})`,`enthalten TEXT NOT NULL DEFAULT '[]' CHECK(${jsonOf('enthalten','array')})`,
      `standzeit TEXT CHECK(${optional('standzeit',text('standzeit',1,600))})`,`garantie TEXT CHECK(${optional('garantie',text('garantie',1,600))})`,`im_konfigurator INTEGER NOT NULL DEFAULT 1 CHECK(${bool('im_konfigurator')})`,
      // Schema-Version 6: eigener Paketpreis je Fahrzeugklasse {klasse: Euro}. Leer = Grundpreis × Größenfaktor.
      `klassenpreise TEXT CHECK(${optional('klassenpreise',jsonOf('klassenpreise','object'))})`],
    sql:[`label TEXT NOT NULL CHECK(${label('label')})`,`base_price_eur INTEGER NOT NULL CHECK(${int('base_price_eur',0,MAX_AMOUNT_EUR)})`,
      `lack_surcharge INTEGER NOT NULL CHECK(${bool('lack_surcharge')})`,`listed_as_from INTEGER NOT NULL DEFAULT 0 CHECK(${bool('listed_as_from')})`,
      `durations TEXT CHECK(${optional('durations',jsonOf('durations','object'))})`]},
  dk_vehicle_classes:{label:'label',fixed:[],
    columns:{label:'text',factor_percent:'int?',price_mode:'text'},
    defaults:{factor_percent:null},
    sql:[`label TEXT NOT NULL CHECK(${label('label')})`,`factor_percent INTEGER CHECK(${optional('factor_percent',int('factor_percent',FACTOR_MIN,FACTOR_MAX))})`,
      `price_mode TEXT NOT NULL CHECK(price_mode IN ('price','inspection'))`],
    constraints:[`CHECK((price_mode='price' AND factor_percent IS NOT NULL) OR (price_mode='inspection' AND factor_percent IS NULL))`]},
  dk_price_rules:{label:'label',fixed:['kind','rule_key','stage'],
    columns:{label:'text',amount_eur:'int',before_factor:'bool',from_price:'bool',guide_value:'bool',only_for:'json?',included_in:'json?',rule_kind:'text',auf_anfrage:'bool',im_konfigurator:'bool'},
    defaults:{stage:'',before_factor:0,from_price:0,guide_value:0,only_for:null,included_in:null,rule_kind:'extra',auf_anfrage:0,im_konfigurator:1},
    // Schema-Version 5: auf_anfrage = „Preis nach Prüfung“, der Betrag bleibt dann 0 und zählt nicht in der Summe.
    // im_konfigurator = 0: Den Zusatz gibt es nur im Panel, der Konfigurator bietet ihn nicht an.
    nachgeruestet:[`auf_anfrage INTEGER NOT NULL DEFAULT 0 CHECK(${bool('auf_anfrage')})`,`im_konfigurator INTEGER NOT NULL DEFAULT 1 CHECK(${bool('im_konfigurator')})`],
    sql:[`kind TEXT NOT NULL CHECK(kind IN ('aufschlag','extra'))`,`rule_key TEXT NOT NULL CHECK(${idCheck('rule_key')})`,
      `stage TEXT NOT NULL DEFAULT '' CHECK(stage='' OR (${idCheck('stage')}))`,`label TEXT NOT NULL CHECK(${label('label')})`,
      `amount_eur INTEGER NOT NULL CHECK(${int('amount_eur',0,MAX_AMOUNT_EUR)})`,`before_factor INTEGER NOT NULL DEFAULT 0 CHECK(${bool('before_factor')})`,
      `from_price INTEGER NOT NULL DEFAULT 0 CHECK(${bool('from_price')})`,`guide_value INTEGER NOT NULL DEFAULT 0 CHECK(${bool('guide_value')})`,
      `only_for TEXT CHECK(${optional('only_for',jsonOf('only_for','array'))})`,`included_in TEXT CHECK(${optional('included_in',jsonOf('included_in','array'))})`,
      `rule_kind TEXT NOT NULL DEFAULT 'extra' CHECK(rule_kind IN ('aufschlag','extra','schutzwechsel'))`],
    // Aufschläge: nur innen/außen/Lack in mittel/stark. before_factor stammt aus dem ersten V10-Stand und wirkt
    // seit 24.12.2026 nicht mehr: Der Größenfaktor gilt nur für den Paket-Grundpreis.
    // Ob ein Paket Lackaufschlag hat, steht nur am Paket (lack_surcharge), nicht doppelt an der Regel.
    constraints:[`CHECK((kind='aufschlag' AND rule_kind='aufschlag' AND rule_key IN ('innen','aussen','lack') AND stage IN ('mittel','stark') AND before_factor=(rule_key='innen') AND from_price=0 AND guide_value=0 AND only_for IS NULL AND included_in IS NULL) OR (kind='extra' AND rule_kind IN ('extra','schutzwechsel') AND before_factor=0))`]},
  dk_no_price_rules:{label:'id',fixed:[],
    columns:{vehicle_class_id:'text',package_id:'text',condition_stage:'text',protected:'bool',note:'text?'},
    defaults:{protected:0,note:null},
    sql:[`vehicle_class_id TEXT NOT NULL CHECK(${idCheck('vehicle_class_id')})`,`package_id TEXT NOT NULL CHECK(${idCheck('package_id')})`,
      `condition_stage TEXT NOT NULL CHECK(condition_stage IN ('mittel','stark'))`,`protected INTEGER NOT NULL DEFAULT 0 CHECK(${bool('protected')})`,
      `note TEXT CHECK(${note('note')})`],
    // Geschützt: Solange protected=1, bleibt die Regel wirksam. Schutz aufheben ist ein eigener, protokollierter Schritt.
    guards:[[`Geschützte Kein-Preis-Regel: erst den Schutz aufheben (eigener Schritt, nur Betreiber).`,
      `OLD.protected=1 AND ((OLD.status='aktiv' AND NEW.status!='aktiv') OR (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) OR NEW.vehicle_class_id IS NOT OLD.vehicle_class_id OR NEW.package_id IS NOT OLD.package_id OR NEW.condition_stage IS NOT OLD.condition_stage)`]]},
  dk_places:{label:'name',fixed:[],
    columns:{name:'text',pickup_mode:'text',postal_codes:'json',aliases:'json',unconfirmed_aliases:'json',note:'text?'},
    defaults:{postal_codes:'[]',aliases:'[]',unconfirmed_aliases:'[]',note:null},
    sql:[`name TEXT NOT NULL CHECK(${label('name')})`,`pickup_mode TEXT NOT NULL CHECK(pickup_mode IN ('kostenlos','nach_pruefung'))`,
      `postal_codes TEXT NOT NULL DEFAULT '[]' CHECK(${jsonOf('postal_codes','array')})`,`aliases TEXT NOT NULL DEFAULT '[]' CHECK(${jsonOf('aliases','array')})`,
      `unconfirmed_aliases TEXT NOT NULL DEFAULT '[]' CHECK(${jsonOf('unconfirmed_aliases','array')})`,`note TEXT CHECK(${note('note')})`]},
  dk_settings:{label:'label',fixed:[],
    columns:{label:'text',value:'value'},
    defaults:{},
    sql:[`label TEXT NOT NULL CHECK(${label('label')})`,`value TEXT NOT NULL CHECK(typeof(value)='text' AND json_valid(value))`]},
  // Schema-Version 4 (Lars, 23.12.2026, 20:56 Uhr): nur_material, zum Beispiel Leder-Pflege nur bei Ledersitzen.
  // Schema-Version 3 (Lars, 23.12.2026): Bausteine des Konfigurators. Preise der Extras und Pakete stehen weiter nur in ihren Tabellen,
  // hier steht dann nur der Verweis (preis_quelle).
  // Seit 24.12.2026 ohne Wirkung: Lars hat Pakete zurückgeholt. Tabelle und Zeilen bleiben, weil im Datenkern nichts endgültig gelöscht wird.
  dk_bausteine:{label:'label',fixed:[],
    columns:{label:'text',bereich:'text',preis_art:'text',preis_eur:'int?',preis_quelle:'text?',faktor:'bool',ab:'bool',richtwert:'bool',zustand:'text?',grundlage:'bool',
      braucht:'json',enthalten_in:'json',ausschluss:'json',gruppe:'text?',regel_paket:'text?',pakete:'json',empfehlungen:'json',bestaetigt:'bool',text:'text',tipp:'text',details:'json',media_ids:'json',nur_material:'json'},
    defaults:{preis_art:'eigen',preis_eur:null,preis_quelle:null,faktor:0,ab:0,richtwert:0,zustand:null,grundlage:0,braucht:'[]',enthalten_in:'[]',ausschluss:'[]',gruppe:null,regel_paket:null,
      pakete:'[]',empfehlungen:'[]',bestaetigt:0,details:'[]',media_ids:'[]',nur_material:'[]'},
    // Nachgerüstete Spalten stehen in der Tabelle hinter den gemeinsamen Spalten: Dort setzt SQLite sie bei ADD COLUMN ein.
    nachgeruestet:[`nur_material TEXT NOT NULL DEFAULT '[]' CHECK(${jsonOf('nur_material','array')})`],
    sql:[`label TEXT NOT NULL CHECK(${label('label')})`,`bereich TEXT NOT NULL CHECK(${idCheck('bereich')})`,`preis_art TEXT NOT NULL CHECK(preis_art IN ('eigen','rest','extra','partner'))`,
      `preis_eur INTEGER CHECK(${optional('preis_eur',int('preis_eur',1,MAX_AMOUNT_EUR))})`,`preis_quelle TEXT CHECK(${optional('preis_quelle',idCheck('preis_quelle'))})`,
      ...['faktor','ab','richtwert','grundlage','bestaetigt'].map(column=>`${column} INTEGER NOT NULL DEFAULT 0 CHECK(${bool(column)})`),
      `zustand TEXT CHECK(${optional('zustand',`zustand IN ('innen','aussen','lack')`)})`,
      ...['braucht','enthalten_in','ausschluss','pakete','empfehlungen','details','media_ids'].map(column=>`${column} TEXT NOT NULL DEFAULT '[]' CHECK(${jsonOf(column,'array')})`),
      ...['gruppe','regel_paket'].map(column=>`${column} TEXT CHECK(${optional(column,idCheck(column))})`),
      `text TEXT NOT NULL CHECK(${text('text',1,1000)})`,`tipp TEXT NOT NULL CHECK(${text('tipp',1,1000)})`],
    // Ein Preis steht nie doppelt: eigener Betrag nur bei „eigen“, Verweis nur bei „rest“ (Paket) und „extra“ (Preisregel).
    constraints:[`CHECK((preis_art='eigen')=(preis_eur IS NOT NULL) AND (preis_art IN ('rest','extra'))=(preis_quelle IS NOT NULL))`]},
  // Schema-Version 5 (Lars, 24.12.2026, 02:11 und 02:12 Uhr): Express, Partnerleistungen und Empfehlungsregeln des Konfigurators.
  // Erklärung und Foto zu Express und Partnern stehen wie bei Paketen und Extras im Baustein preistext:express:… bzw. preistext:partner:….
  dk_express:{label:'label',fixed:[],
    columns:{label:'text',preis_kompakt:'int',preis_suv:'int',preis_transporter:'int'},
    defaults:{},
    sql:[`label TEXT NOT NULL CHECK(${label('label')})`,...['preis_kompakt','preis_suv','preis_transporter'].map(column=>`${column} INTEGER NOT NULL CHECK(${int(column,1,MAX_AMOUNT_EUR)})`)]},
  dk_partner:{label:'label',fixed:[],
    columns:{label:'text',preis_eur:'int?'},
    defaults:{preis_eur:null},
    sql:[`label TEXT NOT NULL CHECK(${label('label')})`,`preis_eur INTEGER CHECK(${optional('preis_eur',int('preis_eur',1,MAX_AMOUNT_EUR))})`]},
  // bedingungen: {feld:[antworten]} nach ANGEBOT_FELDER. Die erste passende Regel gewinnt, Reihenfolge = sort_order.
  dk_empfehlungen:{label:'label',fixed:[],
    columns:{label:'text',paket:'text',bedingungen:'json',text:'text'},
    defaults:{bedingungen:'{}'},
    sql:[`label TEXT NOT NULL CHECK(${label('label')})`,`paket TEXT NOT NULL CHECK(${idCheck('paket')})`,`bedingungen TEXT NOT NULL DEFAULT '{}' CHECK(${jsonOf('bedingungen','object')})`,`text TEXT NOT NULL CHECK(${text('text',1,600)})`]},
  // Schema-Version 6 (Lars, 24.12.2026, 13:57 Uhr): Der Konfigurator leitet die Größe aus Marke und Modell ab. Hier ordnet Lars einzelne
  // Modelle selbst ein, zum Beispiel VW Touran als Van (Startwert). „begutachtung“ = kein Festpreis. Geprüft mit validateAngebot.
  // Schema-Version 7 (Lars, 25.12.2026): ganze Fahrzeugliste mit Baujahren, weiteren Namen, Verdeck, „oben zeigen“ und Neupreis. Ab der
  // Einstellung begutachtung_ab_eur gibt es keinen Festpreis. „begutachtung“ als Größe gilt immer, egal was der Neupreis sagt.
  dk_fahrzeuge:{label:'modell',fixed:[],
    columns:{marke:'text',modell:'text',aufbau:'text',baujahr_von:'int?',baujahr_bis:'int?',weitere_namen:'json',verdeck:'bool',oben:'bool',wert_eur:'int?'},
    defaults:{baujahr_von:null,baujahr_bis:null,weitere_namen:'[]',verdeck:0,oben:0,wert_eur:null},
    nachgeruestet:[...['baujahr_von','baujahr_bis'].map(column=>`${column} INTEGER CHECK(${optional(column,int(column,1900,2100))})`),`weitere_namen TEXT NOT NULL DEFAULT '[]' CHECK(${jsonOf('weitere_namen','array')})`,
      ...['verdeck','oben'].map(column=>`${column} INTEGER NOT NULL DEFAULT 0 CHECK(${bool(column)})`),`wert_eur INTEGER CHECK(${optional('wert_eur',int('wert_eur',1,MAX_WERT_EUR))})`],
    sql:[`marke TEXT NOT NULL CHECK(${text('marke',1,60)})`,`modell TEXT NOT NULL CHECK(${text('modell',1,60)})`,`aufbau TEXT NOT NULL CHECK(aufbau IN (${list(FAHRZEUG_AUFBAUTEN)}))`]},
  ...CONTENT_TABLES
});

/** Alle Spalten, die das Protokoll je Eintrag festhält (ohne Zeit/Person, die stehen in eigenen Spalten). */
export const loggedColumns=table=>['id',...DATENKERN_TABLES[table].fixed,...Object.keys(DATENKERN_TABLES[table].columns),...COMMON_COLUMNS];
const rowJson=(alias,table)=>`json_object(${loggedColumns(table).map(column=>`'${column}',${alias}.${column}`).join(',')})`;
const releaseJson=alias=>`json_object('revision',${alias}.revision,'payload_hash',${alias}.payload_hash,'reverts_to',${alias}.reverts_to,'note',${alias}.note,'confirmed',json(${alias}.confirmed_json))`;
const raise=(message,condition)=>`SELECT RAISE(ABORT,'${message}') WHERE ${condition};`;
const trigger=(name,on,body)=>`CREATE TRIGGER IF NOT EXISTS ${name} ${on} BEGIN ${body} END`;

function tableStatements(table){
  const spec=DATENKERN_TABLES[table];
  const fixed=['id',...spec.fixed];
  const action=`CASE WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN 'papierkorb' WHEN OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN 'wiederherstellen' ELSE 'aendern' END`;
  const log=(kind,before)=>`INSERT INTO dk_change_log(at,actor,actor_kind,entity,entity_id,entity_version,action,before_json,after_json) VALUES(NEW.updated_at,NEW.updated_by,NEW.updated_by_kind,'${table}',NEW.id,NEW.version,${kind},${before},${rowJson('NEW',table)});`;
  // Eine Prüf-Reihenfolge je Trigger, damit die Meldung eindeutig ist.
  const updateGuards=[
    ['Kennung und Schlüssel eines Eintrags sind unveränderlich.',fixed.map(column=>`NEW.${column} IS NOT OLD.${column}`).join(' OR ')],
    ['Version veraltet. Bitte neu laden.','NEW.version IS NOT OLD.version+1'],
    ['Jede Änderung braucht eine neue Zeit und die ändernde Person.','NEW.updated_at<=OLD.updated_at'],
    ['Nur der Betreiber ändert freigegebene Einträge, Status und Papierkorb.',`NEW.updated_by_kind!='betreiber' AND (OLD.status!='entwurf' OR NEW.status!='entwurf' OR OLD.deleted_at IS NOT NULL OR NEW.deleted_at IS NOT NULL)`],
    ...(spec.guards||[])
  ];
  return [
    `CREATE TABLE IF NOT EXISTS ${table}(${[`id TEXT PRIMARY KEY CHECK(${idCheck('id')})`,...spec.sql,...COMMON.slice(0,-1),...(spec.nachgeruestet||[]),...COMMON.slice(-1),...(spec.constraints||[])].join(',')})`,
    trigger(`${table}_no_delete`,`BEFORE DELETE ON ${table}`,raise('Datenkern-Einträge werden nicht gelöscht. Bitte in den Papierkorb legen.','1')),
    trigger(`${table}_insert_guard`,`BEFORE INSERT ON ${table}`,
      raise('Neue Einträge starten mit Version 1 und außerhalb des Papierkorbs.','NEW.version IS NOT 1 OR NEW.deleted_at IS NOT NULL')+
      raise('KI und Mitarbeiter legen nur Entwürfe an.',`NEW.updated_by_kind IN ('ki','mitarbeiter') AND NEW.status!='entwurf'`)),
    trigger(`${table}_update_guard`,`BEFORE UPDATE ON ${table}`,updateGuards.map(([message,condition])=>raise(message,condition)).join(' ')),
    trigger(`${table}_log_insert`,`AFTER INSERT ON ${table}`,log(`'anlegen'`,'NULL')),
    trigger(`${table}_log_update`,`AFTER UPDATE ON ${table}`,log(action,rowJson('OLD',table)))
  ];
}

const RELEASES=[
  `CREATE TABLE IF NOT EXISTS dk_releases(revision INTEGER PRIMARY KEY CHECK(${int('revision',1,1000000000)}),payload_json TEXT NOT NULL CHECK(${jsonOf('payload_json','object')}),payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64 AND payload_hash NOT GLOB '*[^0-9a-f]*'),based_on_log_id INTEGER NOT NULL CHECK(${int('based_on_log_id',0,1000000000000)}),reverts_to INTEGER CHECK(${optional('reverts_to',`typeof(reverts_to)='integer' AND reverts_to>=1 AND reverts_to<revision`)}),note TEXT CHECK(${note('note')}),published_at TEXT NOT NULL CHECK(published_at GLOB ${TIME_GLOB}),published_by TEXT NOT NULL CHECK(${label('published_by')}),published_by_kind TEXT NOT NULL CHECK(published_by_kind='betreiber'),confirmed_json TEXT NOT NULL DEFAULT '[]' CHECK(${jsonOf('confirmed_json','array')}))`,
  trigger('dk_releases_insert_guard','BEFORE INSERT ON dk_releases',
    raise('Veröffentlichen darf nur der Betreiber.',`NEW.published_by_kind IS NOT 'betreiber'`)+
    raise('Freigabe-Nummer muss lückenlos steigen.','NEW.revision IS NOT (SELECT coalesce(max(revision),0)+1 FROM dk_releases)')+
    raise('Freigabe-Zeit muss neuer sein als die letzte Freigabe.','NEW.published_at<=(SELECT max(published_at) FROM dk_releases)')),
  trigger('dk_releases_no_update','BEFORE UPDATE ON dk_releases',raise('Freigaben sind unveränderlich.','1')),
  trigger('dk_releases_no_delete','BEFORE DELETE ON dk_releases',raise('Freigaben sind unveränderlich.','1')),
  trigger('dk_releases_log','AFTER INSERT ON dk_releases',`INSERT INTO dk_change_log(at,actor,actor_kind,entity,entity_id,entity_version,action,before_json,after_json) VALUES(NEW.published_at,NEW.published_by,NEW.published_by_kind,'dk_releases',CAST(NEW.revision AS TEXT),1,CASE WHEN NEW.reverts_to IS NULL THEN 'veroeffentlichen' ELSE 'rueckgaengig' END,NULL,${releaseJson('NEW')});`)
];

// Protokoll-Wächter: Ein Eintrag passt nur, wenn er genau den aktuellen Stand einer echten Änderung beschreibt
// (gleiche Version, Zeit, Person und Werte). Zusammen mit UNIQUE(entity,entity_id,entity_version) sind
// nachträglich eingeschobene oder gefälschte Zeilen ausgeschlossen.
const LOG_GUARD_SOURCES=[
  ...Object.keys(DATENKERN_TABLES).map(table=>`SELECT 1 FROM ${table} t WHERE NEW.entity='${table}' AND t.id=NEW.entity_id AND t.version=NEW.entity_version AND t.updated_at=NEW.at AND t.updated_by=NEW.actor AND t.updated_by_kind=NEW.actor_kind AND NEW.after_json=${rowJson('t',table)}`),
  `SELECT 1 FROM dk_releases r WHERE NEW.entity='dk_releases' AND NEW.entity_id=CAST(r.revision AS TEXT) AND NEW.entity_version=1 AND r.published_at=NEW.at AND r.published_by=NEW.actor AND r.published_by_kind=NEW.actor_kind AND NEW.after_json=${releaseJson('r')}`
];

/**
 * 2E-3 (Schema-Version 2): Zuordnung Bild-Prüfsumme → eigene Datei-ID im privaten Speicher (env.BUCKET verlangt 36-Zeichen-IDs).
 * Interne Ablage-Tabelle, kein Eintrag der Oberfläche: kein Entwurf, kein Protokoll. Eine Zeile wird nie geändert und nie gelöscht,
 * damit Sicherung und Anzeige immer die abgelegte Datei finden.
 */
const MEDIA_FILES=[
  `CREATE TABLE IF NOT EXISTS dk_media_files(sha256 TEXT PRIMARY KEY CHECK(typeof(sha256)='text' AND length(sha256)=64 AND sha256 NOT GLOB '*[^0-9a-f]*'),file_id TEXT NOT NULL UNIQUE CHECK(typeof(file_id)='text' AND length(file_id)=36 AND file_id GLOB '????????-????-????-????-????????????' AND file_id NOT GLOB '*[^0-9a-f-]*'),mime TEXT NOT NULL CHECK(mime IN ('image/jpeg','image/png')),byte_size INTEGER NOT NULL CHECK(typeof(byte_size)='integer' AND byte_size BETWEEN 1 AND ${MEDIA_MAX_BYTES}),created_at TEXT NOT NULL CHECK(created_at GLOB ${TIME_GLOB}))`,
  trigger('dk_media_files_no_update','BEFORE UPDATE ON dk_media_files',raise('Die Bild-Zuordnung wird nie geändert.','1')),
  trigger('dk_media_files_no_delete','BEFORE DELETE ON dk_media_files',raise('Die Bild-Zuordnung wird nie gelöscht.','1')),
];

/** SQL des Datenkerns. Idempotent (IF NOT EXISTS), rein additiv. */
export const DATENKERN_SCHEMA=Object.freeze([
  `CREATE TABLE IF NOT EXISTS dk_change_log(id INTEGER PRIMARY KEY AUTOINCREMENT,at TEXT NOT NULL CHECK(at GLOB ${TIME_GLOB}),actor TEXT NOT NULL,actor_kind TEXT NOT NULL CHECK(actor_kind IN (${list(ACTOR_KINDS)})),entity TEXT NOT NULL,entity_id TEXT NOT NULL,entity_version INTEGER NOT NULL CHECK(${int('entity_version',1,1000000000)}),action TEXT NOT NULL CHECK(action IN ('anlegen','aendern','papierkorb','wiederherstellen','veroeffentlichen','rueckgaengig')),before_json TEXT,after_json TEXT NOT NULL,UNIQUE(entity,entity_id,entity_version))`,
  trigger('dk_change_log_no_update','BEFORE UPDATE ON dk_change_log',raise('Das Änderungsprotokoll ist unveränderlich.','1')),
  trigger('dk_change_log_no_delete','BEFORE DELETE ON dk_change_log',raise('Das Änderungsprotokoll ist unveränderlich.','1')),
  ...Object.keys(DATENKERN_TABLES).flatMap(tableStatements),
  `CREATE UNIQUE INDEX IF NOT EXISTS dk_price_rules_active ON dk_price_rules(kind,rule_key,stage) WHERE deleted_at IS NULL`,
  ...CONTENT_INDEXES,
  ...RELEASES,
  `CREATE TRIGGER IF NOT EXISTS dk_change_log_guard BEFORE INSERT ON dk_change_log WHEN NOT EXISTS(${LOG_GUARD_SOURCES.join(' UNION ALL ')}) BEGIN SELECT RAISE(ABORT,'Protokolleintrag passt zu keiner echten Änderung.'); END`,
  ...MEDIA_FILES,
  `CREATE VIEW IF NOT EXISTS dk_trash AS ${Object.entries(DATENKERN_TABLES).map(([table,{label:column}])=>`SELECT '${table}' AS entity,id,${column} AS label,deleted_at,deleted_by,version FROM ${table} WHERE deleted_at IS NOT NULL`).join(' UNION ALL ')}`
]);
