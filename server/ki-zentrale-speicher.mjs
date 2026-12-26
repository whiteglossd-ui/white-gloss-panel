// KI-Zentrale: Tabellen, Protokoll, Schalter und Regel-Fassungen (Entwurf → Vorschau → Veröffentlichen → Rückgängig, Papierkorb).
// Eigene Tabellen mit dem Vorsatz `kz_`. Nur zusätzlich, vorhandene Tabellen bleiben unberührt. Nichts wird gelöscht.
import {createHash,randomUUID} from 'node:crypto';
import {AppError,need} from '../src/domain.mjs';
import {STARTREGEL,pruefeRegel} from './ki-zentrale-regeln.mjs';

export const jetzt=(now=Date.now())=>new Date(now).toISOString();
const fest=(tabelle,name)=>['UPDATE','DELETE'].map(op=>`CREATE TRIGGER IF NOT EXISTS ${name}_${op.toLowerCase()} BEFORE ${op} ON ${tabelle} BEGIN SELECT RAISE(ABORT,'Dieser Eintrag ist unveränderlich'); END`);
const bleibt=tabelle=>`CREATE TRIGGER IF NOT EXISTS ${tabelle}_bleibt BEFORE DELETE ON ${tabelle} BEGIN SELECT RAISE(ABORT,'Einträge der KI-Zentrale werden nicht gelöscht'); END`;

export const KZ_SCHEMA=[
  'CREATE TABLE IF NOT EXISTS kz_einstellungen(schluessel TEXT PRIMARY KEY,wert TEXT NOT NULL,geaendert_am TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS kz_regel_entwurf(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,inhalt TEXT NOT NULL,geaendert_am TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS kz_regel_fassungen(nr INTEGER PRIMARY KEY,inhalt TEXT NOT NULL,pruefsumme TEXT NOT NULL,notiz TEXT NOT NULL,setzt_zurueck_auf INTEGER,veroeffentlicht_am TEXT NOT NULL)',
  ...fest('kz_regel_fassungen','kz_regel_fassungen_fest'),
  'CREATE TABLE IF NOT EXISTS kz_papierkorb(id TEXT PRIMARY KEY,art TEXT NOT NULL,inhalt TEXT NOT NULL,entfernt_am TEXT NOT NULL,wiederhergestellt_am TEXT)',
  bleibt('kz_papierkorb'),
  'CREATE TABLE IF NOT EXISTS kz_protokoll(id INTEGER PRIMARY KEY AUTOINCREMENT,zeit TEXT NOT NULL,wer TEXT NOT NULL,was TEXT NOT NULL,bezug TEXT,daten TEXT NOT NULL)',
  ...fest('kz_protokoll','kz_protokoll_fest'),
  'CREATE TABLE IF NOT EXISTS kz_wert_speicher(schluessel TEXT PRIMARY KEY,wert TEXT NOT NULL,geholt_am TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS kz_kosten(tag TEXT NOT NULL,dienst TEXT NOT NULL,aufrufe INTEGER NOT NULL DEFAULT 0,fehler INTEGER NOT NULL DEFAULT 0,cent INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(tag,dienst))',
  'CREATE TABLE IF NOT EXISTS kz_bewertungen(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,eingabe TEXT NOT NULL,fahrzeug TEXT NOT NULL,wert TEXT,ergebnis TEXT NOT NULL,regel_nr INTEGER NOT NULL,korrektur TEXT,erstellt_am TEXT NOT NULL,korrigiert_am TEXT,UNIQUE(order_id,eingabe))',
  'CREATE INDEX IF NOT EXISTS kz_bewertungen_auftrag ON kz_bewertungen(order_id,erstellt_am)',
  bleibt('kz_bewertungen'),
  "CREATE TABLE IF NOT EXISTS kz_pruefliste(id TEXT PRIMARY KEY,schluessel TEXT NOT NULL UNIQUE,art TEXT NOT NULL,order_id TEXT,titel TEXT NOT NULL,grund TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'offen' CHECK(status IN ('offen','erledigt')),entscheidung TEXT,erstellt_am TEXT NOT NULL,entschieden_am TEXT)",
  bleibt('kz_pruefliste'),
  "CREATE TABLE IF NOT EXISTS kz_entwuerfe(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,art TEXT NOT NULL,text TEXT NOT NULL,vorschlag TEXT NOT NULL,quelle TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'entwurf' CHECK(status IN ('entwurf','freigegeben','verworfen')),version INTEGER NOT NULL DEFAULT 1,erstellt_am TEXT NOT NULL,geaendert_am TEXT NOT NULL,UNIQUE(order_id,art))",
  bleibt('kz_entwuerfe'),
  "CREATE TABLE IF NOT EXISTS kz_vorschlaege(id TEXT PRIMARY KEY,schluessel TEXT NOT NULL UNIQUE,titel TEXT NOT NULL,grund TEXT NOT NULL,daten TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'offen' CHECK(status IN ('offen','uebernommen','abgelehnt')),erstellt_am TEXT NOT NULL,entschieden_am TEXT)",
  bleibt('kz_vorschlaege'),
  "CREATE TABLE IF NOT EXISTS kz_garantien(order_id TEXT PRIMARY KEY,paket TEXT NOT NULL,beginn TEXT NOT NULL,ende TEXT NOT NULL,text TEXT NOT NULL,kontrollen TEXT NOT NULL,bestaetigt_am TEXT NOT NULL)",
  bleibt('kz_garantien'),
  "CREATE TABLE IF NOT EXISTS kz_n8n_ausgang(id TEXT PRIMARY KEY,schluessel TEXT NOT NULL UNIQUE,typ TEXT NOT NULL,daten TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'wartet' CHECK(status IN ('wartet','gesendet','fehler')),versuche INTEGER NOT NULL DEFAULT 0,naechster INTEGER NOT NULL DEFAULT 0,letzter_fehler TEXT,erstellt_am TEXT NOT NULL,gesendet_am TEXT)",
  'CREATE INDEX IF NOT EXISTS kz_n8n_ausgang_offen ON kz_n8n_ausgang(status,naechster)',
  bleibt('kz_n8n_ausgang'),
  'CREATE TABLE IF NOT EXISTS kz_n8n_eingang(id TEXT PRIMARY KEY,aufgabe TEXT NOT NULL,ergebnis TEXT NOT NULL,empfangen_am TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS kz_messung(tag TEXT NOT NULL,was TEXT NOT NULL,anzahl INTEGER NOT NULL,PRIMARY KEY(tag,was))',
  'CREATE TABLE IF NOT EXISTS kz_berichte(woche TEXT PRIMARY KEY,inhalt TEXT NOT NULL,erstellt_am TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS kz_einwilligungen(id INTEGER PRIMARY KEY AUTOINCREMENT,kunde TEXT NOT NULL,art TEXT NOT NULL,erteilt INTEGER NOT NULL,wortlaut TEXT NOT NULL,zeit TEXT NOT NULL)',
  ...fest('kz_einwilligungen','kz_einwilligungen_fest'),
  "CREATE TABLE IF NOT EXISTS kz_datenanfragen(id TEXT PRIMARY KEY,kunde TEXT NOT NULL,email TEXT NOT NULL,art TEXT NOT NULL CHECK(art IN ('auskunft','loeschung')),status TEXT NOT NULL DEFAULT 'offen' CHECK(status IN ('offen','erledigt')),notiz TEXT NOT NULL DEFAULT '',erstellt_am TEXT NOT NULL,erledigt_am TEXT)",
  bleibt('kz_datenanfragen'),
  "CREATE TABLE IF NOT EXISTS kz_partnerauftraege(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,account_id TEXT NOT NULL,leistung TEXT NOT NULL,fahrzeug TEXT NOT NULL,hinweis TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'offen' CHECK(status IN ('offen','angenommen','fertig','zurueckgezogen')),rueckmeldung TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL DEFAULT 1,erstellt_am TEXT NOT NULL,geaendert_am TEXT NOT NULL)",
  bleibt('kz_partnerauftraege')
];

/** Schalter. Alles, was Daten nach außen gibt, ist beim Start aus. */
export const SCHALTER=Object.freeze({
  wertdienst:{label:'Wertdienst abfragen',start:false},
  webseitenKi:{label:'Hilfe auf der Webseite',start:true},
  externeKi:{label:'KI-Anbieter für Webseite und Entwürfe',start:false},
  fotoErkennung:{label:'Auto am Foto erkennen',start:false},
  n8nAutomatik:{label:'n8n-Automatik',start:false},
  n8nNotAus:{label:'Not-Aus für n8n',start:false}
});
export const BUDGET_START=Object.freeze({aufrufeTag:50,centMonat:2000});

export async function kiZentraleSchema(env){await env.DB.batch(KZ_SCHEMA.map(sql=>env.DB.prepare(sql)));}

export async function leseEinstellung(env,schluessel,start=null){
  const row=await env.DB.prepare('SELECT wert FROM kz_einstellungen WHERE schluessel=?').bind(schluessel).first();
  if(!row)return start;
  try{return JSON.parse(row.wert);}catch{return start;}
}
export const einstellungSetzen=(env,schluessel,wert,at=jetzt())=>env.DB.prepare('INSERT INTO kz_einstellungen(schluessel,wert,geaendert_am) VALUES(?,?,?) ON CONFLICT(schluessel) DO UPDATE SET wert=excluded.wert,geaendert_am=excluded.geaendert_am').bind(schluessel,JSON.stringify(wert),at);
export async function leseSchalter(env){
  const gespeichert=await leseEinstellung(env,'schalter',{});
  return Object.fromEntries(Object.entries(SCHALTER).map(([key,{start}])=>[key,typeof gespeichert?.[key]==='boolean'?gespeichert[key]:start]));
}
export async function setzeSchalter(env,key,an,wer='betreiber'){
  need(Object.hasOwn(SCHALTER,key)&&typeof an==='boolean','Schalter ist unbekannt.');
  const alle={...await leseSchalter(env),[key]:an},at=jetzt();
  await env.DB.batch([einstellungSetzen(env,'schalter',alle,at),protokoll(env,wer,an?'Schalter an':'Schalter aus',key,{},at)]);
  return alle;
}
/** Protokollzeile. Nie Namen, Adressen, Telefonnummern oder Geheimnisse hineinschreiben. */
export const protokoll=(env,wer,was,bezug=null,daten={},at=jetzt())=>env.DB.prepare('INSERT INTO kz_protokoll(zeit,wer,was,bezug,daten) VALUES(?,?,?,?,?)').bind(at,wer,was,bezug,JSON.stringify(daten));

export const pruefsumme=regel=>createHash('sha256').update(JSON.stringify(regel)).digest('hex');
/** Geltende Regel: neueste veröffentlichte Fassung, sonst die Startregel (Nummer 0). */
export async function geltendeRegel(env){
  const row=await env.DB.prepare('SELECT nr,inhalt,pruefsumme FROM kz_regel_fassungen ORDER BY nr DESC LIMIT 1').first();
  if(!row)return {nr:0,regel:structuredClone(STARTREGEL)};
  const regel=JSON.parse(row.inhalt);
  if(pruefsumme(regel)!==row.pruefsumme)throw new AppError('Die veröffentlichte Wertregel ist beschädigt. Bitte im Panel zurücksetzen.',500);
  return {nr:row.nr,regel:pruefeRegel(regel)};
}
export async function leseEntwurf(env){
  const row=await env.DB.prepare('SELECT version,inhalt FROM kz_regel_entwurf WHERE id=1').first();
  if(row)return {version:row.version,regel:JSON.parse(row.inhalt),eigen:true};
  return {version:0,regel:(await geltendeRegel(env)).regel,eigen:false};
}
/** Entwurf speichern. Entfernte Stufen und Sonderfahrzeuge landen im Papierkorb. */
export async function speichereEntwurf(env,{regel,version}){
  pruefeRegel(regel);
  const alt=await leseEntwurf(env),at=jetzt(),inhalt=JSON.stringify(regel);
  need(version===alt.version,'Der Entwurf wurde inzwischen geändert. Bitte neu laden.',409);
  const entfernt=['stufen','sonderfahrzeuge'].flatMap(art=>alt.regel[art].filter(item=>!regel[art].some(neu=>neu.id===item.id)).map(item=>({art,item})));
  const schreiben=alt.eigen?env.DB.prepare('UPDATE kz_regel_entwurf SET version=version+1,inhalt=?,geaendert_am=? WHERE id=1 AND version=?').bind(inhalt,at,version)
    :env.DB.prepare('INSERT INTO kz_regel_entwurf(id,version,inhalt,geaendert_am) VALUES(1,1,?,?)').bind(inhalt,at);
  const result=await env.DB.batch([schreiben,...entfernt.map(({art,item})=>env.DB.prepare('INSERT INTO kz_papierkorb(id,art,inhalt,entfernt_am) VALUES(?,?,?,?)').bind(randomUUID(),art,JSON.stringify(item),at)),
    protokoll(env,'betreiber','Regel-Entwurf gespeichert','regel',{entfernt:entfernt.length},at)]);
  need(result[0].meta.changes===1,'Der Entwurf wurde inzwischen geändert. Bitte neu laden.',409);
  return leseEntwurf(env);
}
/** Veröffentlichen mit Prüfsumme des gesehenen Entwurfs: Was Lars in der Vorschau sah, ist genau das, was gilt. */
export async function veroeffentlicheRegel(env,{summe,notiz=''}){
  const entwurf=await leseEntwurf(env);need(entwurf.eigen,'Es gibt keinen Entwurf zum Veröffentlichen.',409);
  pruefeRegel(entwurf.regel);
  need(summe===pruefsumme(entwurf.regel),'Der Entwurf wurde seit der Vorschau geändert. Bitte Vorschau neu öffnen.',409);
  const geltend=await geltendeRegel(env);
  need(pruefsumme(geltend.regel)!==summe||geltend.nr===0,'Dieser Stand gilt schon.',409);
  return fassungAnlegen(env,entwurf.regel,geltend.nr,String(notiz).slice(0,300),null);
}
async function fassungAnlegen(env,regel,bisher,notiz,zurueck){
  const at=jetzt(),nr=bisher+1;
  await env.DB.batch([env.DB.prepare('INSERT INTO kz_regel_fassungen(nr,inhalt,pruefsumme,notiz,setzt_zurueck_auf,veroeffentlicht_am) VALUES(?,?,?,?,?,?)').bind(nr,JSON.stringify(regel),pruefsumme(regel),notiz,zurueck,at),
    env.DB.prepare('INSERT INTO kz_regel_entwurf(id,version,inhalt,geaendert_am) VALUES(1,1,?,?) ON CONFLICT(id) DO UPDATE SET version=version+1,inhalt=excluded.inhalt,geaendert_am=excluded.geaendert_am').bind(JSON.stringify(regel),at),
    protokoll(env,'betreiber',zurueck===null?'Regel veröffentlicht':'Regel zurückgesetzt','regel:'+nr,zurueck===null?{}:{auf:zurueck},at)]);
  return {nr};
}
/** Rückgängig: legt die gewählte Fassung als neue Fassung an. 0 = Startregel. */
export async function setzeRegelZurueck(env,{auf}){
  need(Number.isInteger(auf)&&auf>=0,'Bitte eine Fassung wählen.');
  const geltend=await geltendeRegel(env);need(auf<geltend.nr,'Diese Fassung gilt schon.',409);
  const row=auf===0?null:await env.DB.prepare('SELECT inhalt FROM kz_regel_fassungen WHERE nr=?').bind(auf).first();
  need(auf===0||row,'Fassung nicht gefunden.',404);
  return fassungAnlegen(env,auf===0?structuredClone(STARTREGEL):pruefeRegel(JSON.parse(row.inhalt)),geltend.nr,'Zurück auf Fassung '+auf,auf);
}
export async function stelleWiederHer(env,id){
  const row=await env.DB.prepare('SELECT * FROM kz_papierkorb WHERE id=? AND wiederhergestellt_am IS NULL').bind(String(id)).first();need(row,'Eintrag nicht im Papierkorb.',404);
  const entwurf=await leseEntwurf(env),item=JSON.parse(row.inhalt),regel=entwurf.regel;
  need(!regel[row.art].some(vorhanden=>vorhanden.id===item.id),'Diesen Eintrag gibt es schon wieder.',409);
  regel[row.art].push(item);if(row.art==='stufen')regel.stufen.sort((a,b)=>a.abEur-b.abEur);
  const neu=await speichereEntwurf(env,{regel,version:entwurf.version});
  await env.DB.batch([env.DB.prepare('UPDATE kz_papierkorb SET wiederhergestellt_am=? WHERE id=?').bind(jetzt(),row.id),protokoll(env,'betreiber','Aus dem Papierkorb geholt',row.art)]);
  return neu;
}
/** In die Prüfliste legen. Gleicher Schlüssel = ein Eintrag. @returns {Promise<boolean>} neu angelegt */
export async function zurPruefliste(env,{schluessel,art,orderId=null,titel,grund}){
  const result=await env.DB.prepare('INSERT INTO kz_pruefliste(id,schluessel,art,order_id,titel,grund,erstellt_am) VALUES(?,?,?,?,?,?,?) ON CONFLICT(schluessel) DO NOTHING').bind(randomUUID(),schluessel,art,orderId,String(titel).slice(0,160),String(grund).slice(0,400),jetzt()).run();
  return result.meta.changes===1;
}
export async function regelVorschlag(env,{schluessel,titel,grund,daten={}}){
  const result=await env.DB.prepare('INSERT INTO kz_vorschlaege(id,schluessel,titel,grund,daten,erstellt_am) VALUES(?,?,?,?,?,?) ON CONFLICT(schluessel) DO NOTHING').bind(randomUUID(),schluessel,String(titel).slice(0,160),String(grund).slice(0,400),JSON.stringify(daten),jetzt()).run();
  return result.meta.changes===1;
}

export async function letzteBewertung(env,orderId){
  const row=await env.DB.prepare('SELECT * FROM kz_bewertungen WHERE order_id=? ORDER BY erstellt_am DESC,rowid DESC LIMIT 1').bind(orderId).first();
  return row&&{id:row.id,fahrzeug:JSON.parse(row.fahrzeug),wert:row.wert?JSON.parse(row.wert):null,...JSON.parse(row.ergebnis),regelNr:row.regel_nr,korrektur:row.korrektur?JSON.parse(row.korrektur):null,zeit:row.erstellt_am};
}
/**
 * Was zu einer Anfrage schon vorbereitet ist: Einschätzung zum Auto und Antwort-Entwurf. Nur lesend, null = noch nichts.
 * `quelle` ist nur dann „n8n“, wenn n8n die Aufgabe für genau diesen Auftrag erledigt hat (Protokollzeile), sonst „panel“.
 */
export async function vorpruefung(env,orderId){
  const [lauf,entwurf,bewertung]=await Promise.all([
    env.DB.prepare("SELECT zeit FROM kz_protokoll WHERE wer='n8n' AND was='anfrage_zusammenfassen' AND bezug=? ORDER BY id DESC LIMIT 1").bind(orderId).first(),
    env.DB.prepare("SELECT text,quelle,status,geaendert_am FROM kz_entwuerfe WHERE order_id=? AND art='antwort' AND status!='verworfen'").bind(orderId).first(),
    letzteBewertung(env,orderId)
  ]);
  if(!lauf&&!entwurf&&!bewertung)return null;
  return {quelle:lauf?'n8n':'panel',zeit:lauf?.zeit??entwurf?.geaendert_am??bewertung?.zeit??null,
    einschaetzung:bewertung?{ergebnis:bewertung.korrektur?.ergebnis??bewertung.ergebnis,grund:bewertung.korrektur?'':bewertung.grund??''}:null,
    entwurf:entwurf?{text:entwurf.text,quelle:entwurf.quelle,status:entwurf.status}:null};
}
