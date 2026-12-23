// Inhalte im Datenkern (Etappe 2B): Leistungen, Seiten und Bausteine, FAQ, Öffnungszeiten, Ortsseiten, Mediathek.
// Die Tabellen laufen über DATENKERN_TABLES (src/datenkern-schema.mjs) und bekommen damit dieselben Regeln wie 2A:
// Version Pflicht, Protokoll per Trigger mit Wächter, Papierkorb statt Löschen, KI und Mitarbeiter nur Entwürfe.
// Die SQL-Prüfungen sind die letzte Sperre. Die genaue Prüfung mit klaren Meldungen steht in src/datenkern-inhalte.mjs.
// Build-Falle: nicht in src/schema.mjs importieren (scripts/build.mjs). Keine Live-Wirkung vor Etappe 2E.
import {bool,idCheck,int,jsonOf,label,list,optional,pathCheck,text} from './datenkern-sql.mjs';

export const WEEKDAYS=Object.freeze(['mo','di','mi','do','fr','sa','so']);
/** Erlaubte Schema.org-Typen je Seite. BreadcrumbList und Offer entstehen später aus den Daten, nie von Hand. */
export const SCHEMA_TYPES=Object.freeze(['WebPage','Service','FAQPage','AutomotiveBusiness']);
/** Nur JPEG und PNG. WebP/HEIC (iPhone) erst mit der Upload-Strecke per Umwandlung. */
export const MEDIA_TYPES=Object.freeze({'image/jpeg':Object.freeze(['jpg','jpeg']),'image/png':Object.freeze(['png'])});
export const MEDIA_MAX_BYTES=25*1024*1024;
export const MEDIA_MAX_SIDE=20000;
/** Textlängen als Tippfehler- und Qualitätsschutz, keine Geschäftswerte. SEO-Werte nach gängiger Anzeige in Suchergebnissen. */
export const TEXT_LIMITS=Object.freeze({title:[1,120],summary:[10,300],body:[1,20000],question:[5,200],answer:[1,2000],
  seoTitle:[15,65],seoDescription:[50,160],focusKeyword:[2,80],llmsSummary:[1,300],altText:[10,200],caption:[1,300],hoursNote:[1,200]});

const limit=(column,key)=>text(column,...TEXT_LIMITS[key]);
const MEDIA_IDS=`media_ids TEXT NOT NULL DEFAULT '[]' CHECK(${jsonOf('media_ids','array')})`;
const DATE_GLOB=`'[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'`;
const TIME_OF_DAY=column=>optional(column,`typeof(${column})='text' AND ${column} GLOB '[0-2][0-9]:[0-5][0-9]'`);

/** SEO-Spalten einer Seite. required: Pflicht (Leistung, Ortsseite); sonst nur bei Seiten, nie bei Bausteinen. */
function seo(required){
  const notNull=required?' NOT NULL':'';
  const check=(column,rule)=>required?rule:optional(column,rule);
  return {
    columns:{path:required?'text':'text?',seo_title:required?'text':'text?',seo_description:required?'text':'text?',canonical_path:'text?',
      schema_type:required?'text':'text?',focus_keyword:required?'text':'text?',llms_summary:'text?'},
    defaults:required?{canonical_path:null,llms_summary:null}:{path:null,seo_title:null,seo_description:null,canonical_path:null,schema_type:null,focus_keyword:null,llms_summary:null},
    sql:[`path TEXT${notNull} CHECK(${check('path',pathCheck('path'))})`,
      `seo_title TEXT${notNull} CHECK(${check('seo_title',limit('seo_title','seoTitle'))})`,
      `seo_description TEXT${notNull} CHECK(${check('seo_description',limit('seo_description','seoDescription'))})`,
      `canonical_path TEXT CHECK(${optional('canonical_path',pathCheck('canonical_path'))})`,
      `schema_type TEXT${notNull} CHECK(${check('schema_type',`schema_type IN (${list(SCHEMA_TYPES)})`)})`,
      `focus_keyword TEXT${notNull} CHECK(${check('focus_keyword',limit('focus_keyword','focusKeyword'))})`,
      `llms_summary TEXT CHECK(${optional('llms_summary',limit('llms_summary','llmsSummary'))})`]
  };
}
const PAGE_SEO=seo(true),BLOCK_SEO=seo(false);

export const CONTENT_TABLES=Object.freeze({
  // Leistungen: Text und SEO. Preise nie im Text, nur über package_id aus dem Preis-Datenkern.
  dk_services:{label:'label',fixed:[],
    columns:{label:'text',summary:'text',body:'text',package_id:'text?',media_ids:'json',...PAGE_SEO.columns},
    defaults:{package_id:null,media_ids:'[]',...PAGE_SEO.defaults},
    sql:[`label TEXT NOT NULL CHECK(${label('label')})`,`summary TEXT NOT NULL CHECK(${limit('summary','summary')})`,`body TEXT NOT NULL CHECK(${limit('body','body')})`,
      `package_id TEXT CHECK(${optional('package_id',idCheck('package_id'))})`,MEDIA_IDS,...PAGE_SEO.sql]},
  // Inhalte: Seiten (mit Pfad und SEO) und Textbausteine (ohne), z. B. der Slogan.
  dk_contents:{label:'title',fixed:['kind'],
    columns:{title:'text',body:'text',media_ids:'json',...BLOCK_SEO.columns},
    defaults:{media_ids:'[]',...BLOCK_SEO.defaults},
    sql:[`kind TEXT NOT NULL CHECK(kind IN ('seite','baustein'))`,`title TEXT NOT NULL CHECK(${label('title')})`,`body TEXT NOT NULL CHECK(${limit('body','body')})`,MEDIA_IDS,...BLOCK_SEO.sql],
    constraints:[`CHECK((kind='seite' AND path IS NOT NULL AND seo_title IS NOT NULL AND seo_description IS NOT NULL AND schema_type IS NOT NULL AND focus_keyword IS NOT NULL) OR (kind='baustein' AND path IS NULL AND seo_title IS NULL AND seo_description IS NULL AND canonical_path IS NULL AND schema_type IS NULL AND focus_keyword IS NULL AND llms_summary IS NULL))`]},
  dk_faq:{label:'question',fixed:[],
    columns:{question:'text',answer:'text',shown_on:'json'},
    defaults:{shown_on:'[]'},
    sql:[`question TEXT NOT NULL CHECK(${limit('question','question')} AND question GLOB '*?')`,`answer TEXT NOT NULL CHECK(${limit('answer','answer')})`,
      `shown_on TEXT NOT NULL DEFAULT '[]' CHECK(${jsonOf('shown_on','array')})`]},
  // Öffnungszeiten: Kennung = Wochentag (mo–so) oder Datum (Sondertag). Telefon: null = keine Angabe.
  dk_opening_hours:{label:'label',fixed:[],
    columns:{label:'text',closed:'bool',opens:'text?',closes:'text?',phone_reachable:'bool?',note:'text?'},
    defaults:{opens:null,closes:null,phone_reachable:null,note:null},
    sql:[`label TEXT NOT NULL CHECK(${label('label')})`,`closed INTEGER NOT NULL CHECK(${bool('closed')})`,`opens TEXT CHECK(${TIME_OF_DAY('opens')})`,`closes TEXT CHECK(${TIME_OF_DAY('closes')})`,
      `phone_reachable INTEGER CHECK(${optional('phone_reachable',bool('phone_reachable'))})`,`note TEXT CHECK(${optional('note',limit('note','hoursNote'))})`],
    constraints:[`CHECK(id IN (${list(WEEKDAYS)}) OR id GLOB ${DATE_GLOB})`,
      `CHECK((closed=1 AND opens IS NULL AND closes IS NULL) OR (closed=0 AND opens IS NOT NULL AND closes IS NOT NULL AND opens<closes))`]},
  // Ortsseiten: auch für Orte ohne kostenlose Abholung (z. B. Reutlingen). place_id verweist auf einen Abholort.
  dk_location_pages:{label:'name',fixed:[],
    columns:{place_id:'text?',name:'text',intro:'text',body:'text',media_ids:'json',...PAGE_SEO.columns},
    defaults:{place_id:null,media_ids:'[]',...PAGE_SEO.defaults},
    sql:[`place_id TEXT CHECK(${optional('place_id',idCheck('place_id'))})`,`name TEXT NOT NULL CHECK(${label('name')})`,`intro TEXT NOT NULL CHECK(${limit('intro','summary')})`,
      `body TEXT NOT NULL CHECK(${limit('body','body')})`,MEDIA_IDS,...PAGE_SEO.sql]},
  // Mediathek: nur der Datensatz. Datei, Prüfsumme und Herkunft sind unveränderlich (neues Bild = neuer Eintrag).
  // origin='eigen': nur Lars' eigene Bilder. metadata_removed=1: EXIF/GPS sind entfernt (src/mediathek.mjs).
  dk_media:{label:'file_name',fixed:['sha256','mime','width','height','byte_size','origin','metadata_removed'],
    fixedTypes:{width:'int',height:'int',byte_size:'int',metadata_removed:'bool'},
    columns:{file_name:'text',alt_text:'text',caption:'text?'},
    defaults:{caption:null},
    // Korrektur 7 (QA Muse): Bilder lädt nur Lars hoch, also ändert auch nur Lars ihre Angaben (auch Entwürfe).
    guards:[['Fotos ändert nur Lars (Betreiber).',`NEW.updated_by_kind!='betreiber'`]],
    sql:[`sha256 TEXT NOT NULL CHECK(typeof(sha256)='text' AND length(sha256)=64 AND sha256 NOT GLOB '*[^0-9a-f]*')`,
      `mime TEXT NOT NULL CHECK(mime IN (${list(Object.keys(MEDIA_TYPES))}))`,
      `width INTEGER NOT NULL CHECK(${int('width',1,MEDIA_MAX_SIDE)})`,`height INTEGER NOT NULL CHECK(${int('height',1,MEDIA_MAX_SIDE)})`,
      `byte_size INTEGER NOT NULL CHECK(${int('byte_size',1,MEDIA_MAX_BYTES)})`,
      `origin TEXT NOT NULL CHECK(origin='eigen')`,`metadata_removed INTEGER NOT NULL CHECK(typeof(metadata_removed)='integer' AND metadata_removed=1)`,
      `file_name TEXT NOT NULL CHECK(typeof(file_name)='text' AND length(file_name) BETWEEN 5 AND 120 AND file_name NOT GLOB '*[^a-z0-9.-]*' AND (file_name GLOB '*.jpg' OR file_name GLOB '*.jpeg' OR file_name GLOB '*.png'))`,
      `alt_text TEXT NOT NULL CHECK(${limit('alt_text','altText')})`,`caption TEXT CHECK(${optional('caption',limit('caption','caption'))})`]}
});

/** Ein Pfad je Tabelle, ein Bild (Prüfsumme) nur einmal. Pfade über Tabellen hinweg prüft der Code. */
export const CONTENT_INDEXES=Object.freeze([
  ...['dk_services','dk_contents','dk_location_pages'].map(table=>`CREATE UNIQUE INDEX IF NOT EXISTS ${table}_path ON ${table}(path) WHERE deleted_at IS NULL AND path IS NOT NULL`),
  `CREATE UNIQUE INDEX IF NOT EXISTS dk_media_sha256 ON dk_media(sha256) WHERE deleted_at IS NULL`
]);
