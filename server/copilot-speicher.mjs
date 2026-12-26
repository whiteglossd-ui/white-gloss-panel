// Copilot: Tabellen und Projekte. Alles hängt an einem Projekt: Regeln, Gedächtnis, Vorlagen, Aufträge, Freigaben und Kosten.
// White-Gloss ist nur das erste Projekt. Nichts in dieser Datei setzt White-Gloss voraus, außer der Startzeile START_PROJEKT.
import {randomUUID} from 'node:crypto';
import {AppError,need} from '../src/domain.mjs';
import {protect} from '../src/worker.mjs';
import {jetzt,protokoll} from './ki-zentrale-speicher.mjs';

const bleibt=tabelle=>`CREATE TRIGGER IF NOT EXISTS ${tabelle}_bleibt BEFORE DELETE ON ${tabelle} BEGIN SELECT RAISE(ABORT,'Einträge des Copiloten werden nicht gelöscht'); END`;
export const CP_SCHEMA=[
  'CREATE TABLE IF NOT EXISTS cp_einstellungen(schluessel TEXT PRIMARY KEY,wert TEXT NOT NULL,geaendert_am TEXT NOT NULL)',
  "CREATE TABLE IF NOT EXISTS cp_projekte(id TEXT PRIMARY KEY,name TEXT NOT NULL,beschreibung TEXT NOT NULL DEFAULT '',repos TEXT NOT NULL DEFAULT '[]',regeln TEXT NOT NULL DEFAULT '',werkzeuge TEXT NOT NULL DEFAULT '[]',budget_cent INTEGER NOT NULL,claude_adresse TEXT NOT NULL DEFAULT '',claude_token TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'aktiv' CHECK(status IN ('aktiv','archiv')),version INTEGER NOT NULL DEFAULT 1,erstellt_am TEXT NOT NULL,geaendert_am TEXT NOT NULL)",
  bleibt('cp_projekte'),
  "CREATE TABLE IF NOT EXISTS cp_gedaechtnis(id TEXT PRIMARY KEY,projekt TEXT NOT NULL,text TEXT NOT NULL,quelle TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('offen','gilt','entfernt')),erstellt_am TEXT NOT NULL,geaendert_am TEXT NOT NULL)",
  'CREATE INDEX IF NOT EXISTS cp_gedaechtnis_projekt ON cp_gedaechtnis(projekt,status)',
  bleibt('cp_gedaechtnis'),
  "CREATE TABLE IF NOT EXISTS cp_vorlagen(id TEXT PRIMARY KEY,projekt TEXT NOT NULL,titel TEXT NOT NULL,text TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'gilt' CHECK(status IN ('gilt','entfernt')),erstellt_am TEXT NOT NULL)",
  bleibt('cp_vorlagen'),
  "CREATE TABLE IF NOT EXISTS cp_verlauf(id INTEGER PRIMARY KEY AUTOINCREMENT,projekt TEXT NOT NULL,wer TEXT NOT NULL CHECK(wer IN ('lars','copilot')),text TEXT NOT NULL,daten TEXT NOT NULL DEFAULT '{}',zeit TEXT NOT NULL)",
  'CREATE INDEX IF NOT EXISTS cp_verlauf_projekt ON cp_verlauf(projekt,id)',
  "CREATE TABLE IF NOT EXISTS cp_auftraege(nr INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,projekt TEXT NOT NULL,titel TEXT NOT NULL,ziel TEXT NOT NULL,schritte TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('vorschlag','laeuft','wartet','fertig','fehler','abgelehnt')),hinweis TEXT NOT NULL DEFAULT '',pr TEXT,erstellt_am TEXT NOT NULL,geaendert_am TEXT NOT NULL)",
  'CREATE INDEX IF NOT EXISTS cp_auftraege_projekt ON cp_auftraege(projekt,nr)',
  bleibt('cp_auftraege'),
  "CREATE TABLE IF NOT EXISTS cp_freigaben(id TEXT PRIMARY KEY,projekt TEXT NOT NULL,auftrag TEXT NOT NULL,art TEXT NOT NULL CHECK(art IN ('starten','veroeffentlichen')),bezug TEXT NOT NULL DEFAULT '',titel TEXT NOT NULL,text TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'offen' CHECK(status IN ('offen','ja','nein')),erstellt_am TEXT NOT NULL,entschieden_am TEXT,UNIQUE(auftrag,art,bezug))",
  bleibt('cp_freigaben'),
  'CREATE TABLE IF NOT EXISTS cp_kosten(tag TEXT NOT NULL,projekt TEXT NOT NULL,rolle TEXT NOT NULL,modell TEXT NOT NULL,aufrufe INTEGER NOT NULL DEFAULT 0,fehler INTEGER NOT NULL DEFAULT 0,eingabe INTEGER NOT NULL DEFAULT 0,ausgabe INTEGER NOT NULL DEFAULT 0,mikro INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(tag,projekt,rolle,modell))',
  // Ein Lauf = eine Nachricht von Lars mit allen Schritten: Koordinator, Werkzeuge, Unterchats, Prüfung.
  "CREATE TABLE IF NOT EXISTS cp_laeufe(id TEXT PRIMARY KEY,projekt TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('laeuft','fertig','fehler','abgebrochen')),schritte TEXT NOT NULL DEFAULT '[]',mikro INTEGER NOT NULL DEFAULT 0,erstellt_am TEXT NOT NULL,geaendert_am TEXT NOT NULL)",
  'CREATE INDEX IF NOT EXISTS cp_laeufe_projekt ON cp_laeufe(projekt,erstellt_am)',
  bleibt('cp_laeufe')
];

/** Werkzeuge, die ein Projekt haben darf. Lesend oder mit eigener Freigabe, nie Geld, Löschen oder Kundennachrichten. */
export const WERKZEUGE=Object.freeze({
  panel_stand:'Offene Punkte im White-Gloss-Panel zählen',
  webseite_pruefen:'White-Gloss-Webseite prüfen (Seiten und Preise)',
  web_lesen:'Öffentliche Seiten lesen (eigene Webseite und Adressen aus deiner Nachricht)',
  github_lesen:'GitHub lesen: Pull Requests, letzte Änderungen, Prüfungen',
  stand_lesen:'Live-Stand des Panels und Verbindung zu n8n prüfen',
  kalender:'Termine der nächsten 14 Tage lesen, ohne Namen',
  post_zaehlen:'Ungelesene Mails zählen, ohne Inhalt',
  claude:'Programmieraufträge an Claude Code geben'
});
/** Startregeln für neue Projekte. Danach gehören sie dem Projekt und sind frei änderbar. */
export const PROJEKT_VORLAGEN=Object.freeze([
  {id:'webseite',name:'Webseite',regeln:'Texte auf Deutsch, kurz und einfach.\nVorhandenes Design, Adressen und Titel nicht ohne Freigabe ändern.\nJede Änderung auf Handy und PC prüfen.'},
  {id:'app',name:'App',regeln:'Muss auf Web, Windows, Mac, iPhone und Android laufen.\nVor jeder Änderung vorhandene Tests lesen, danach alle Tests laufen lassen.'},
  {id:'leer',name:'Leer',regeln:''}
]);
/** Aufgabenvorlagen für alle Projekte. Eigene Vorlagen kommen je Projekt dazu. */
export const AUFGABEN_VORLAGEN=Object.freeze([
  {id:'fehler',titel:'Fehler beheben',text:'Behebe diesen Fehler:\n\nWas passiert: \nWas soll passieren: \nWo (Seite, Gerät): '},
  {id:'funktion',titel:'Neue Funktion',text:'Baue diese Funktion:\n\nZiel: \nWer nutzt sie: \nFertig ist sie, wenn: '},
  {id:'text',titel:'Text entwerfen',text:'Schreibe einen Entwurf für:\n\nThema: \nFür wen: \nLänge: '}
]);
export const START_PROJEKT=Object.freeze({id:'white-gloss',name:'White-Gloss',beschreibung:'Fahrzeugaufbereitung in Horb am Neckar (Innenreinigung, Politur, Keramik). Webseite mit Konfigurator und Panel.',repos:['whiteglossd-ui/glanz-buchung-meister','whiteglossd-ui/white-gloss-panel'],
  werkzeuge:Object.keys(WERKZEUGE),budgetCent:1000,
  regeln:'Deutsch, du-Ansprache, kurz und einfach.\nPreise, Pakete, Adressen und Texte der Webseite nicht ohne Freigabe von Lars ändern.\nDunkles Studio-Design behalten, Chrome nur auf Knöpfen.\nNichts erfinden. Unbekanntes als „vorher prüfen“ kennzeichnen.\nKeine Namen, Telefonnummern oder Kennzeichen von Kunden verwenden.'});

export async function copilotSchema(env){
  await env.DB.batch(CP_SCHEMA.map(sql=>env.DB.prepare(sql)));
  const p=START_PROJEKT,at=jetzt();
  await env.DB.prepare('INSERT INTO cp_projekte(id,name,beschreibung,repos,regeln,werkzeuge,budget_cent,erstellt_am,geaendert_am) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').bind(p.id,p.name,p.beschreibung,JSON.stringify(p.repos),p.regeln,JSON.stringify(p.werkzeuge),p.budgetCent,at,at).run();
  // Die erste Fassung nannte die Branche nicht, Modelle rieten dann falsch (Teppich, Büro). Eigene Texte von Lars bleiben.
  await env.DB.prepare('UPDATE cp_projekte SET beschreibung=? WHERE id=? AND version=1 AND beschreibung=?').bind(p.beschreibung,p.id,'Webseite, Konfigurator und Panel').run();
  // Die Lese-Werkzeuge kamen am 26.12.2026 dazu. Nur das unveränderte Startprojekt bekommt sie von selbst.
  await env.DB.prepare('UPDATE cp_projekte SET werkzeuge=? WHERE id=? AND version=1 AND werkzeuge=?').bind(JSON.stringify(p.werkzeuge),p.id,JSON.stringify(['panel_stand','webseite_pruefen','claude'])).run();
  // Art eines Merksatzes (Vorliebe, Entscheidung, Projekt, Stand) kam nachträglich dazu.
  if(!(await env.DB.prepare('PRAGMA table_info(cp_gedaechtnis)').all()).results.some(spalte=>spalte.name==='art'))await env.DB.prepare("ALTER TABLE cp_gedaechtnis ADD COLUMN art TEXT NOT NULL DEFAULT 'projekt'").run();
}
export async function leseCp(env,schluessel,start=null){
  const row=await env.DB.prepare('SELECT wert FROM cp_einstellungen WHERE schluessel=?').bind(schluessel).first();
  if(!row)return start;
  try{return JSON.parse(row.wert);}catch{return start;}
}
export const setzeCp=(env,schluessel,wert,at=jetzt())=>env.DB.prepare('INSERT INTO cp_einstellungen(schluessel,wert,geaendert_am) VALUES(?,?,?) ON CONFLICT(schluessel) DO UPDATE SET wert=excluded.wert,geaendert_am=excluded.geaendert_am').bind(schluessel,JSON.stringify(wert),at);

export const text=(value,max,was,{leer=false}={})=>{const out=String(value??'').replace(/\r\n/g,'\n').trim();need(leer||out,was+' fehlt.');need(out.length<=max,was+' ist zu lang (höchstens '+max+' Zeichen).');return out;};
const REPO=/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;
const CLAUDE_ADRESSE=/^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/[A-Za-z0-9_-]{4,120}\/fire$/;

const projektAus=row=>({id:row.id,name:row.name,beschreibung:row.beschreibung,repos:JSON.parse(row.repos),regeln:row.regeln,werkzeuge:JSON.parse(row.werkzeuge),budgetCent:row.budget_cent,claudeAdresse:row.claude_adresse,claudeBereit:Boolean(row.claude_adresse&&row.claude_token),status:row.status,version:row.version});
/** Projekte ohne Geheimnis. Der Claude-Schlüssel verlässt den Server nie, sichtbar ist nur, ob er hinterlegt ist. */
export async function projekte(env){return (await env.DB.prepare("SELECT * FROM cp_projekte ORDER BY status,erstellt_am,id").all()).results.map(projektAus);}
export async function projekt(env,id){
  const row=await env.DB.prepare('SELECT * FROM cp_projekte WHERE id=?').bind(String(id??'')).first();
  need(row,'Projekt nicht gefunden.',404);need(row.status==='aktiv','Dieses Projekt ist im Archiv.',409);return projektAus(row);
}
export const claudeZugang=async(env,id)=>env.DB.prepare('SELECT claude_adresse adresse,claude_token token FROM cp_projekte WHERE id=?').bind(id).first();

function pruefeProjekt(input){
  const repos=(Array.isArray(input.repos)?input.repos:String(input.repos??'').split(/[\s,]+/)).map(r=>String(r).trim().replace(/^https:\/\/github\.com\//,'').replace(/(?:\.git)?\/?$/,'')).filter(Boolean);
  need(repos.length<=10,'Höchstens 10 Repositories je Projekt.');for(const repo of repos)need(REPO.test(repo),'„'+repo.slice(0,80)+'“ ist kein Repository. Bitte als besitzer/name eintragen.');
  const werkzeuge=[...new Set(Array.isArray(input.werkzeuge)?input.werkzeuge:[])];need(werkzeuge.every(w=>Object.hasOwn(WERKZEUGE,w)),'Unbekanntes Werkzeug.');
  need(Number.isInteger(input.budgetCent)&&input.budgetCent>=0&&input.budgetCent<=100000,'Bitte ein Monatsbudget zwischen 0 und 1.000 $ eintragen.');
  return {name:text(input.name,60,'Name'),beschreibung:text(input.beschreibung,200,'Beschreibung',{leer:true}),repos:[...new Set(repos)],regeln:text(input.regeln,4000,'Regeln',{leer:true}),werkzeuge,budgetCent:input.budgetCent};
}
export async function legeProjektAn(env,input){
  const p=pruefeProjekt(input),basis=p.name.toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss').normalize('NFD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)||'projekt',at=jetzt();
  let id=basis;for(let n=2;await env.DB.prepare('SELECT 1 FROM cp_projekte WHERE id=?').bind(id).first();n++)id=basis+'-'+n;
  await env.DB.batch([env.DB.prepare('INSERT INTO cp_projekte(id,name,beschreibung,repos,regeln,werkzeuge,budget_cent,erstellt_am,geaendert_am) VALUES(?,?,?,?,?,?,?,?,?)').bind(id,p.name,p.beschreibung,JSON.stringify(p.repos),p.regeln,JSON.stringify(p.werkzeuge),p.budgetCent,at,at),protokoll(env,'betreiber','Projekt angelegt','projekt:'+id,{},at)]);
  return projekt(env,id);
}
/** Ins Archiv: nichts wird gelöscht, aber das Projekt bekommt keine Aufträge und keinen Router-Schlüssel mehr. */
export async function archiviereProjekt(env,{projekt:id,version}){
  const p=await projekt(env,id);need((await projekte(env)).some(x=>x.status==='aktiv'&&x.id!==p.id),'Das letzte aktive Projekt kann nicht ins Archiv.',409);
  const at=jetzt(),r=await env.DB.prepare("UPDATE cp_projekte SET status='archiv',version=version+1,geaendert_am=? WHERE id=? AND version=?").bind(at,p.id,version).run();need(r.meta.changes===1,'Das Projekt wurde inzwischen geändert. Bitte neu laden.',409);
  await protokoll(env,'betreiber','Projekt archiviert','projekt:'+p.id,{},at).run();
}
export async function speichereProjekt(env,input){
  const alt=await projekt(env,input.id),p=pruefeProjekt(input),at=jetzt();
  const result=await env.DB.batch([env.DB.prepare('UPDATE cp_projekte SET name=?,beschreibung=?,repos=?,regeln=?,werkzeuge=?,budget_cent=?,version=version+1,geaendert_am=? WHERE id=? AND version=?').bind(p.name,p.beschreibung,JSON.stringify(p.repos),p.regeln,JSON.stringify(p.werkzeuge),p.budgetCent,at,alt.id,input.version)]);
  need(result[0].meta.changes===1,'Das Projekt wurde inzwischen geändert. Bitte neu laden.',409);
  await protokoll(env,'betreiber','Projekt gespeichert','projekt:'+alt.id,{budgetCent:p.budgetCent},at).run();
  return projekt(env,alt.id);
}
/** Zugang zu Claude Code je Projekt. Der Schlüssel wird verschlüsselt gespeichert und nie wieder angezeigt. */
export async function speichereClaude(env,{projekt:id,adresse,token=''}){
  const p=await projekt(env,id),url=String(adresse??'').trim(),roh=String(token??'').trim(),at=jetzt();
  if(!url&&!roh){await env.DB.batch([env.DB.prepare("UPDATE cp_projekte SET claude_adresse='',claude_token='',geaendert_am=? WHERE id=?").bind(at,p.id),protokoll(env,'betreiber','Claude-Zugang entfernt','projekt:'+p.id,{},at)]);return projekt(env,p.id);}
  need(CLAUDE_ADRESSE.test(url),'Das ist nicht die Adresse der Claude-Aufgabe. Sie beginnt mit https://api.anthropic.com/v1/claude_code/routines/ und endet mit /fire.');
  need(!roh||roh.length>=20&&roh.length<=400&&/^[\x21-\x7e]+$/.test(roh),'Der Schlüssel ist ungültig. Bitte ohne Leerzeichen einfügen.');
  need(roh||p.claudeBereit,'Bitte den Schlüssel einfügen.');
  await env.DB.batch([roh?env.DB.prepare('UPDATE cp_projekte SET claude_adresse=?,claude_token=?,geaendert_am=? WHERE id=?').bind(url,await protect(env,roh),at,p.id):env.DB.prepare('UPDATE cp_projekte SET claude_adresse=?,geaendert_am=? WHERE id=?').bind(url,at,p.id),protokoll(env,'betreiber','Claude-Zugang gespeichert','projekt:'+p.id,{schluesselNeu:Boolean(roh)},at)]);
  return projekt(env,p.id);
}

// ---------- Gedächtnis und Vorlagen ----------
export const GEDAECHTNIS_ARTEN=Object.freeze({vorliebe:'Vorliebe',entscheidung:'Entscheidung',projekt:'Projekt',stand:'Stand'});
const GEDAECHTNIS_MAX=500;
export async function gedaechtnis(env,id){return (await env.DB.prepare("SELECT id,text,art,quelle,status,erstellt_am zeit FROM cp_gedaechtnis WHERE projekt=? AND status!='entfernt' ORDER BY status DESC,erstellt_am DESC,rowid DESC LIMIT "+GEDAECHTNIS_MAX).bind(id).all()).results;}
/** Vorschläge der KI gelten erst, wenn Lars sie bestätigt. Einträge aus dem System (fertige Aufträge) sind Tatsachen und gelten sofort. */
export async function merke(env,{projekt:id,text:inhalt,quelle='lars',art='projekt'}){
  const wert=text(inhalt,400,'Merksatz'),at=jetzt(),n=(await env.DB.prepare("SELECT COUNT(*) n FROM cp_gedaechtnis WHERE projekt=? AND status!='entfernt'").bind(id).first()).n;
  need(n<GEDAECHTNIS_MAX,'Das Gedächtnis ist voll ('+GEDAECHTNIS_MAX+' Einträge). Bitte erst etwas entfernen.',409);
  if(await env.DB.prepare("SELECT 1 FROM cp_gedaechtnis WHERE projekt=? AND text=? AND status!='entfernt'").bind(id,wert).first())return null;
  const eintrag={id:randomUUID(),text:wert,art:Object.hasOwn(GEDAECHTNIS_ARTEN,art)?art:'projekt',status:quelle==='copilot'?'offen':'gilt'};
  await env.DB.prepare('INSERT INTO cp_gedaechtnis(id,projekt,text,art,quelle,status,erstellt_am,geaendert_am) VALUES(?,?,?,?,?,?,?,?)').bind(eintrag.id,id,wert,eintrag.art,quelle,eintrag.status,at,at).run();return eintrag;
}
export async function setzeGedaechtnis(env,{projekt:id,eintrag,status}){
  need(['gilt','entfernt'].includes(status),'Unbekannte Entscheidung.');
  const result=await env.DB.prepare("UPDATE cp_gedaechtnis SET status=?,geaendert_am=? WHERE id=? AND projekt=? AND status!='entfernt'").bind(status,jetzt(),String(eintrag),id).run();need(result.meta.changes===1,'Eintrag nicht gefunden.',404);
}
const einfach=wert=>String(wert??'').toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss');
const woerter=frage=>[...new Set(einfach(frage).split(/[^a-z0-9]+/).filter(w=>w.length>=3))].slice(0,20);
const treffer=(eintrag,liste)=>{const t=einfach(eintrag.text+' '+(GEDAECHTNIS_ARTEN[eintrag.art]??''));return liste.reduce((n,w)=>n+(t.includes(w)?1:0),0);};
/** Volltextsuche ohne KI: die besten Treffer zuerst. */
export function sucheIm(eintraege,frage,max=20){
  const liste=woerter(frage);if(!liste.length)return [];
  return eintraege.map(e=>({e,n:treffer(e,liste)})).filter(x=>x.n>0).sort((a,b)=>b.n-a.n).slice(0,max).map(x=>x.e);
}
/**
 * Was ein Modell vom Gedächtnis sieht: Vorlieben und Entscheidungen, der neueste Stand und was zur Frage passt.
 * Begrenzt, damit jede Anfrage klein und günstig bleibt.
 */
export function gedaechtnisAuswahl(eintraege,frage,{zeichen=3500}={}){
  const gilt=eintraege.filter(e=>e.status==='gilt'),wahl=new Set([...gilt.filter(e=>e.art==='vorliebe'||e.art==='entscheidung'),...sucheIm(gilt,frage,12),...gilt.filter(e=>e.art==='stand').slice(0,6),...gilt.filter(e=>e.art==='projekt').slice(0,12)]);
  let summe=0;const zeilen=[];
  for(const e of wahl){const zeile='- ['+(GEDAECHTNIS_ARTEN[e.art]??'Projekt')+'] '+e.text;if(summe+zeile.length>zeichen)continue;summe+=zeile.length;zeilen.push(zeile);}
  return zeilen.join('\n');
}
export async function vorlagen(env,id){return [...AUFGABEN_VORLAGEN.map(v=>({...v,eigen:false})),...(await env.DB.prepare("SELECT id,titel,text FROM cp_vorlagen WHERE projekt=? AND status='gilt' ORDER BY erstellt_am,rowid").bind(id).all()).results.map(v=>({...v,eigen:true}))];}
export async function speichereVorlage(env,{projekt:id,titel,text:inhalt}){await env.DB.prepare('INSERT INTO cp_vorlagen(id,projekt,titel,text,erstellt_am) VALUES(?,?,?,?,?)').bind(randomUUID(),id,text(titel,60,'Titel'),text(inhalt,3000,'Vorlage'),jetzt()).run();}
export async function entferneVorlage(env,{projekt:id,vorlage}){const r=await env.DB.prepare("UPDATE cp_vorlagen SET status='entfernt' WHERE id=? AND projekt=? AND status='gilt'").bind(String(vorlage),id).run();need(r.meta.changes===1,'Vorlage nicht gefunden.',404);}

// ---------- Verlauf ----------
// Der Hauptchat hat keine Kennung. Ein Unterchat ist ein eigenes Gespräch im selben Projekt: gleiches Gedächtnis, eigener Verlauf.
export async function schreibe(env,id,wer,inhalt,daten={},chat=''){await env.DB.prepare('INSERT INTO cp_verlauf(projekt,wer,text,daten,zeit) VALUES(?,?,?,?,?)').bind(id,wer,String(inhalt).slice(0,8000),JSON.stringify(chat?{...daten,chat}:daten),jetzt()).run();}
export async function verlauf(env,id,limit=60,chat=''){return (await env.DB.prepare("SELECT id,wer,text,daten,zeit FROM cp_verlauf WHERE projekt=? AND COALESCE(json_extract(daten,'$.chat'),'')=? ORDER BY id DESC LIMIT ?").bind(id,chat,limit).all()).results.reverse().map(row=>({...row,daten:JSON.parse(row.daten)}));}

export const UNTERCHATS_MAX=12;
const unterchatListe=id=>'unterchats:'+id;
export const unterchats=async(env,id)=>await leseCp(env,unterchatListe(id),[]);
/** '' ist der Hauptchat. Unbekannte oder geschlossene Unterchats werden abgelehnt. */
export async function pruefeChat(env,id,chat){
  const kennung=String(chat??'');if(!kennung)return '';
  need((await unterchats(env,id)).some(c=>c.id===kennung&&c.status==='offen'),'Unterchat nicht gefunden.',404);return kennung;
}
export async function legeUnterchatAn(env,id,titel){
  const liste=await unterchats(env,id);need(liste.filter(c=>c.status==='offen').length<UNTERCHATS_MAX,'Es sind schon '+UNTERCHATS_MAX+' Unterchats offen. Bitte zuerst einen schließen.',409);
  const neu={id:randomUUID().slice(0,8),titel:text(titel,60,'Titel'),status:'offen',erstellt_am:jetzt()};
  await setzeCp(env,unterchatListe(id),[...liste,neu]).run();return neu;
}
/** Schließen blendet nur aus. Der Verlauf bleibt gespeichert. */
export async function schliesseUnterchat(env,id,chat){
  const kennung=await pruefeChat(env,id,chat);need(kennung,'Der Hauptchat bleibt offen.',409);
  await setzeCp(env,unterchatListe(id),(await unterchats(env,id)).map(c=>c.id===kennung?{...c,status:'zu'}:c)).run();
}
/** Das letzte Ergebnis eines Unterchats in den Hauptchat legen, ohne weiteren KI-Aufruf. */
export async function uebergibUnterchat(env,id,chat){
  const kennung=await pruefeChat(env,id,chat);need(kennung,'Bitte einen Unterchat wählen.',409);
  const thema=(await unterchats(env,id)).find(c=>c.id===kennung).titel,letzte=(await verlauf(env,id,20,kennung)).findLast(v=>v.wer==='copilot'&&!v.daten.fehler);
  need(letzte,'In diesem Unterchat gibt es noch keine Antwort.',409);
  await schreibe(env,id,'copilot','Ergebnis aus dem Unterchat „'+thema+'“:\n\n'+letzte.text.slice(0,7000),{ohneKi:true,aus:kennung});
}
export {AppError};
