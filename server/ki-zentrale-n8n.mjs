// KI-Zentrale: Verbindung zu n8n. Das Panel schickt signierte Ereignisse in einer Warteschlange, n8n darf nur Aufgaben zurückgeben,
// die im Panel einen Entwurf oder einen Hinweis anlegen. Senden, Löschen, Veröffentlichen und Preise gibt es hier nicht.
// Ohne Einrichtung oder bei einem Ausfall läuft alles andere weiter.
import {createHash,createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {AppError,need} from '../src/domain.mjs';
import {protect,unprotect} from '../src/worker.mjs';
import {einstellungSetzen,jetzt,leseEinstellung,leseSchalter,protokoll} from './ki-zentrale-speicher.mjs';
import {pruefeAdresse,sendeHttps} from './ki-zentrale-transport.mjs';

export const EREIGNISSE=Object.freeze({
  verbindungstest:'Verbindungstest','anfrage.neu':'Neue Anfrage','fahrzeug.pruefen':'Fahrzeug prüfen','auftrag.termin':'Termin steht',
  'auftrag.fertig':'Auftrag fertig','woche.bericht':'Wochenbericht','alarm.fehler':'Fehleralarm','copilot.auftrag':'Copilot-Auftrag'
});
/** Einzige Aufgaben, die n8n im Panel anstoßen darf. */
export const AUFGABEN=Object.freeze(['verbindungstest','anfrage_zusammenfassen','lars_melden','checkliste_vorbereiten','nachsorge_entwerfen','wochenbericht_erstellen','fehler_melden','auftrag_schritt','copilot_test']);
/** Aufträge des Copiloten laufen in einem eigenen Workflow. So kann ein Fehler dort die White-Gloss Automatik nie aufhalten. */
const COPILOT_PFAD='ki-copilot';
/** Kurzer Weg zu den Modellen: Workflow „Copilot OpenRouter Route“. Der Zugang zu OpenRouter liegt nur in n8n. */
const MODELL_PFAD='copilot-openrouter';
export const ZEITFENSTER=5*60_000;
const MAX_VERSUCHE=8,WARTEN=[60_000,5*60_000,15*60_000,60*60_000,3*3600_000,6*3600_000,12*3600_000];
const HEX=/^[a-f0-9]{64}$/;

/** Signatur über Richtung, Kennung, Zeit, Art und Daten. Die Richtung verhindert, dass ein Ereignis als Antwort zurückgespielt wird. */
export const signiere=(geheimnis,richtung,brief)=>createHmac('sha256',geheimnis).update([richtung,brief.id,brief.zeit,brief.art,brief.daten].join('.')).digest('hex');
export function signaturGilt(geheimnis,richtung,brief,signatur){
  if(typeof signatur!=='string'||!HEX.test(signatur))return false;
  return timingSafeEqual(Buffer.from(signiere(geheimnis,richtung,brief),'hex'),Buffer.from(signatur,'hex'));
}
async function verbindung(env){return leseEinstellung(env,'n8n',null);}
async function geheimnisVon(env,daten){
  if(!daten?.geheimnis)return null;
  try{return await unprotect(env,daten.geheimnis);}catch{throw new AppError('Das n8n-Geheimnis kann nicht gelesen werden. Bitte neu eingeben.',503);}
}
/** Stand für die Maske. Das Geheimnis steht nie darin, nur ob es hinterlegt ist. */
export async function n8nStand(env){
  const daten=await verbindung(env),schalter=await leseSchalter(env);
  const letzte=(await env.DB.prepare('SELECT id,typ,status,versuche,letzter_fehler,erstellt_am,gesendet_am,naechster FROM kz_n8n_ausgang ORDER BY erstellt_am DESC,id LIMIT 25').all()).results;
  const zahl=Object.fromEntries((await env.DB.prepare('SELECT status,COUNT(*) n FROM kz_n8n_ausgang GROUP BY status').all()).results.map(row=>[row.status,row.n]));
  const zurueck=(await env.DB.prepare('SELECT aufgabe,ergebnis,empfangen_am FROM kz_n8n_eingang ORDER BY empfangen_am DESC LIMIT 10').all()).results;
  return {adresse:daten?.adresse??'',webhook:daten?.webhook??'',geheimnisHinterlegt:Boolean(daten?.geheimnis),eingerichtet:Boolean(daten?.webhook&&daten?.geheimnis),test:await leseEinstellung(env,'n8n-test',null),
    automatik:schalter.n8nAutomatik,notAus:schalter.n8nNotAus,zahlen:{wartet:zahl.wartet??0,gesendet:zahl.gesendet??0,fehler:zahl.fehler??0},
    ereignisse:letzte.map(row=>({id:row.id,typ:EREIGNISSE[row.typ]??row.typ,status:row.status,versuche:row.versuche,fehler:row.letzter_fehler,erstellt:row.erstellt_am,gesendet:row.gesendet_am,naechster:row.status==='wartet'&&row.naechster?jetzt(row.naechster):null})),
    rueckmeldungen:zurueck.map(row=>({aufgabe:row.aufgabe,ergebnis:row.ergebnis,zeit:row.empfangen_am}))};
}
export async function speichereN8n(env,{adresse,webhook,geheimnis=''}){
  const alt=await verbindung(env),neu={adresse:pruefeAdresse(adresse,'n8n-Adresse'),webhook:pruefeAdresse(webhook,'Webhook-Adresse'),geheimnis:alt?.geheimnis??''};
  need(!new URL(neu.webhook).pathname.includes('/webhook-test/'),'Das ist die Test-Adresse. Bitte in n8n beim Webhook „Production URL“ kopieren.');
  need(typeof geheimnis==='string','Geheimnis ist ungültig.');
  const roh=geheimnis.trim();
  if(roh){need(roh.length>=32&&roh.length<=200&&/^[\x21-\x7e]+$/.test(roh),'Das Geheimnis braucht 32 bis 200 Zeichen ohne Leerzeichen und Umlaute.');neu.geheimnis=await protect(env,roh);}
  need(neu.geheimnis,'Bitte ein Geheimnis eingeben.');
  // Neue Daten gelten erst nach einem neuen Test. Bis dahin ist die Automatik aus.
  const schalter=await leseSchalter(env),at=jetzt(),geaendert=!alt||alt.webhook!==neu.webhook||Boolean(roh);
  await env.DB.batch([einstellungSetzen(env,'n8n',neu,at),...(geaendert?[einstellungSetzen(env,'n8n-test',null,at),einstellungSetzen(env,'schalter',{...schalter,n8nAutomatik:false},at)]:[]),
    protokoll(env,'betreiber','n8n-Daten gespeichert','n8n',{geheimnisNeu:Boolean(roh)},at)]);
  return n8nStand(env);
}
/** Automatik nur nach bestandenem Test in beide Richtungen. */
export async function setzeAutomatik(env,an){
  const at=jetzt();
  if(an){
    const test=await leseEinstellung(env,'n8n-test',null);
    need(test?.hin&&test?.zurueck,'Bitte zuerst „Verbindung testen“ drücken. Beide Richtungen müssen grün sein.',409);
  }
  const schalter=await leseSchalter(env);
  // Nur was ab jetzt passiert, wird gemeldet. Alte Aufträge lösen nichts aus.
  await env.DB.batch([einstellungSetzen(env,'schalter',{...schalter,n8nAutomatik:an},at),...(an&&!schalter.n8nAutomatik?[einstellungSetzen(env,'n8n-seit',at,at)]:[]),protokoll(env,'betreiber',an?'n8n-Automatik an':'n8n-Automatik aus','n8n',{},at)]);
  return n8nStand(env);
}
const brief=(id,art,daten)=>({v:1,id,zeit:Date.now(),art,daten});
function fehlertext(error){
  const code=error?.cause?.code??error?.code;
  if(error?.name==='TimeoutError'||error?.name==='AbortError'||code==='ABORT_ERR')return 'n8n hat nicht rechtzeitig geantwortet.';
  if(error?.message==='Adresse gesperrt')return 'Diese Adresse ist gesperrt (eigenes Netz).';
  if(code==='ENOTFOUND')return 'Diese n8n-Adresse gibt es nicht.';
  return 'n8n ist nicht erreichbar.';
}
async function uebertrage(env,daten,geheimnis,nachricht,timeoutMs=10000){
  const text=JSON.stringify(nachricht),headers={'x-wg-signatur':signiere(geheimnis,'panel',nachricht)};
  let antwort;
  try{antwort=await (env.N8N_ADAPTER??sendeHttps)(daten.webhook,{text,headers,timeoutMs});}catch(error){return {ok:false,fehler:fehlertext(error)};}
  if(antwort.status===401||antwort.status===403)return {ok:false,fehler:'Das Geheimnis stimmt nicht überein.'};
  if(antwort.status===404)return {ok:false,fehler:'Workflow nicht gefunden. Ist er in n8n aktiv?'};
  if(antwort.status<200||antwort.status>=300)return {ok:false,fehler:'n8n meldet Fehler '+antwort.status+'.'};
  let inhalt=null;try{inhalt=JSON.parse(antwort.text);}catch{/* unten geprüft */}
  // Eine beliebige Seite mit Status 200 ist kein Erfolg: Nur unser Workflow antwortet mit der Kennung.
  if(inhalt?.ok!==true||inhalt.id!==nachricht.id)return {ok:false,fehler:'Die Antwort kommt nicht vom White-Gloss-Workflow.'};
  return {ok:true,antwort:inhalt};
}
/** Ob der Copilot n8n nutzen darf. Der Not-Aus gilt auch hier, die Automatik für Ereignisse muss dafür nicht an sein. */
export async function n8nWeg(env){
  const daten=await verbindung(env);if(!daten?.webhook||!daten?.geheimnis)return {bereit:false,grund:'n8n ist im Panel noch nicht eingerichtet.'};
  return (await leseSchalter(env)).n8nNotAus?{bereit:false,grund:'Der Not-Aus für n8n ist an.'}:{bereit:true,grund:''};
}
/** Eine Modellfrage über n8n, signiert wie jedes Ereignis. `ok:false` heißt: n8n selbst hat nicht geantwortet. Was OpenRouter meldet, steht in `antwort`. */
export async function frageUeberN8n(env,anfrage,timeoutMs){
  const daten=await verbindung(env),geheimnis=await geheimnisVon(env,daten);if(!daten?.webhook||!geheimnis)return {ok:false,fehler:'n8n ist im Panel noch nicht eingerichtet.'};
  return uebertrage(env,{...daten,webhook:new URL(MODELL_PFAD,daten.webhook).href},geheimnis,brief(randomUUID(),'copilot.frage',JSON.stringify(anfrage)),timeoutMs);
}
/** Testet beide Richtungen: Panel → n8n sofort, n8n → Panel über die Rückmeldung des Workflows. */
export async function testeN8n(env){
  const daten=await verbindung(env),geheimnis=await geheimnisVon(env,daten);
  need(daten?.webhook&&geheimnis,'Bitte zuerst die n8n-Daten speichern.',409);
  const id=randomUUID(),at=jetzt();
  await einstellungSetzen(env,'n8n-test',{id,zeit:at,hin:false,zurueck:false,fehler:null},at).run();
  const ergebnis=await uebertrage(env,daten,geheimnis,brief(id,'verbindungstest',JSON.stringify({text:'Test vom White-Gloss-Panel'})));
  const stand=await leseEinstellung(env,'n8n-test',null);
  if(stand?.id===id)await env.DB.batch([einstellungSetzen(env,'n8n-test',{...stand,hin:ergebnis.ok,fehler:ergebnis.ok?null:ergebnis.fehler}),protokoll(env,'betreiber','n8n getestet','n8n',{ok:ergebnis.ok})]);
  return n8nStand(env);
}
/** Ereignis einreihen. Gleicher Schlüssel = ein Ereignis, auch wenn es zweimal gemeldet wird. Nur ohne Personendaten. */
export async function reiheEin(env,{schluessel,typ,daten}){
  need(Object.hasOwn(EREIGNISSE,typ),'Unbekanntes Ereignis.');
  const schalter=await leseSchalter(env);if(!schalter.n8nAutomatik)return false;
  const result=await env.DB.prepare('INSERT INTO kz_n8n_ausgang(id,schluessel,typ,daten,erstellt_am) VALUES(?,?,?,?,?) ON CONFLICT(schluessel) DO NOTHING').bind(randomUUID(),schluessel,typ,JSON.stringify(daten),jetzt()).run();
  return result.meta.changes===1;
}
/** @type {WeakMap<object,Promise<any>>} */ const laeuft=new WeakMap();
/** Warteschlange abarbeiten. Läuft nie doppelt, damit kein Ereignis zweimal gleichzeitig hinausgeht. */
export function sendeWarteschlange(env,now=Date.now()){
  const alt=laeuft.get(env);if(alt)return alt;
  const lauf=abarbeiten(env,now).finally(()=>laeuft.delete(env));laeuft.set(env,lauf);return lauf;
}
async function abarbeiten(env,now){
  const schalter=await leseSchalter(env);if(!schalter.n8nAutomatik||schalter.n8nNotAus)return {gesendet:0,fehler:0};
  const daten=await verbindung(env),geheimnis=await geheimnisVon(env,daten);if(!daten?.webhook||!geheimnis)return {gesendet:0,fehler:0};
  const rows=(await env.DB.prepare("SELECT * FROM kz_n8n_ausgang WHERE status='wartet' AND naechster<=? ORDER BY erstellt_am,id LIMIT 20").bind(now).all()).results;
  let gesendet=0,fehler=0;
  for(const row of rows){
    // Not-Aus wirkt auch mitten im Lauf.
    if((await leseSchalter(env)).n8nNotAus)break;
    const copilot=row.typ.startsWith('copilot.');
    const ergebnis=await uebertrage(env,copilot?{...daten,webhook:new URL(COPILOT_PFAD,daten.webhook).href}:daten,geheimnis,brief(row.id,row.typ,row.daten)),versuche=row.versuche+1;
    if(ergebnis.ok){gesendet++;await env.DB.prepare("UPDATE kz_n8n_ausgang SET status='gesendet',versuche=?,letzter_fehler=NULL,gesendet_am=? WHERE id=?").bind(versuche,jetzt(),row.id).run();continue;}
    fehler++;
    await env.DB.prepare('UPDATE kz_n8n_ausgang SET status=?,versuche=?,letzter_fehler=?,naechster=? WHERE id=?').bind(versuche>=MAX_VERSUCHE?'fehler':'wartet',versuche,ergebnis.fehler,now+WARTEN[Math.min(versuche-1,WARTEN.length-1)],row.id).run();
    // n8n ist gerade weg: Den Rest nicht einzeln scheitern lassen. Beim Copiloten kann auch nur sein eigener Workflow fehlen.
    if(!copilot)break;
  }
  return {gesendet,fehler};
}
export async function wiederhole(env,id){
  const result=await env.DB.batch([env.DB.prepare("UPDATE kz_n8n_ausgang SET status='wartet',versuche=0,naechster=0 WHERE id=? AND status!='gesendet'").bind(String(id)),protokoll(env,'betreiber','n8n-Ereignis wiederholt','n8n')]);
  need(result[0].meta.changes===1,'Dieses Ereignis ist schon angekommen.',409);
  await sendeWarteschlange(env);return n8nStand(env);
}

const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
/**
 * POST /api/n8n/eingang: Rückmeldung aus n8n. Signatur, Zeitfenster und einmalige Kennung sind Pflicht.
 * @param {any} env @param {Request} request @param {(aufgabe:string,daten:any)=>Promise<string>} ausfuehren
 */
export async function empfangeN8n(env,request,ausfuehren,{now=Date.now()}={}){
  if(request.method!=='POST')return json({error:'Nur POST erlaubt.'},405);
  if(request.headers.has('origin')||request.headers.has('sec-fetch-site'))return json({error:'Nur Serverzugriff erlaubt.'},403);
  if(!request.headers.get('content-type')?.startsWith('application/json'))return json({error:'JSON erforderlich.'},415);
  if(Number(request.headers.get('content-length')??0)>8000)return json({error:'Anfrage zu groß.'},413);
  const roh=await request.text();if(roh.length>8000)return json({error:'Anfrage zu groß.'},413);
  const daten=await verbindung(env),geheimnis=await geheimnisVon(env,daten);if(!geheimnis)return json({error:'n8n ist nicht eingerichtet.'},503);
  let nachricht;try{nachricht=JSON.parse(roh);}catch{nachricht=null;}
  const form=nachricht&&typeof nachricht==='object'&&nachricht.v===1&&typeof nachricht.id==='string'&&/^[a-z0-9:._-]{8,120}$/i.test(nachricht.id)&&Number.isSafeInteger(nachricht.zeit)&&typeof nachricht.art==='string'&&nachricht.art.length<=60&&typeof nachricht.daten==='string'&&nachricht.daten.length<=4000;
  // Ein einziger Text für jeden Fehler: Er verrät nicht, was falsch war.
  if(!form||!signaturGilt(geheimnis,'n8n',nachricht,request.headers.get('x-wg-signatur')))return json({error:'Zugang ungültig.'},401);
  if(Math.abs(now-nachricht.zeit)>ZEITFENSTER)return json({error:'Nachricht ist abgelaufen.'},401);
  if(!AUFGABEN.includes(nachricht.art))return json({error:'Diese Aufgabe ist nicht erlaubt.'},403);
  const schalter=await leseSchalter(env),test=nachricht.art==='verbindungstest';
  if(schalter.n8nNotAus||!test&&!schalter.n8nAutomatik)return json({error:'Die Automatik ist im Panel ausgeschaltet.'},503);
  let inhalt;try{inhalt=JSON.parse(nachricht.daten);}catch{inhalt=null;}
  if(!inhalt||typeof inhalt!=='object'||Array.isArray(inhalt))return json({error:'Daten sind ungültig.'},422);
  // Erst die Kennung belegen, dann ausführen: Eine Wiederholung führt nie ein zweites Mal aus.
  const kennung=createHash('sha256').update(nachricht.id+'|'+nachricht.art).digest('hex');
  const belegt=await env.DB.prepare("INSERT INTO kz_n8n_eingang(id,aufgabe,ergebnis,empfangen_am) VALUES(?,?,'läuft',?) ON CONFLICT(id) DO NOTHING").bind(kennung,nachricht.art,jetzt(now)).run();
  if(belegt.meta.changes!==1)return json({ok:true,doppelt:true});
  try{
    let ergebnis;
    if(test){
      const stand=await leseEinstellung(env,'n8n-test',null);need(stand?.id===inhalt.ereignis,'Dieser Test ist abgelaufen.',409);
      await einstellungSetzen(env,'n8n-test',{...stand,zurueck:true}).run();ergebnis='Test angekommen';
    }else ergebnis=await ausfuehren(nachricht.art,inhalt);
    await env.DB.batch([env.DB.prepare('UPDATE kz_n8n_eingang SET ergebnis=? WHERE id=?').bind(String(ergebnis).slice(0,200),kennung),protokoll(env,'n8n',nachricht.art,typeof inhalt.auftrag==='string'?inhalt.auftrag.slice(0,60):null)]);
    return json({ok:true,ergebnis});
  }catch(error){
    // Fehlgeschlagen: Kennung wieder freigeben, damit n8n es noch einmal versuchen darf.
    await env.DB.prepare('DELETE FROM kz_n8n_eingang WHERE id=?').bind(kennung).run();
    return json({error:error instanceof AppError?error.message:'Aufgabe ist fehlgeschlagen.'},error instanceof AppError?error.status:500);
  }
}
