// KI-Zentrale: Einstieg für das Panel. Schnittstelle /api/ki-zentrale (nur Lars), eigene Seite /ki-zentrale, Hintergrundlauf
// und die wenigen Aufgaben, die n8n anstoßen darf. Senden, Löschen und Preise ändern gibt es hier nicht.
import {createHash} from 'node:crypto';
import {AppError,need} from '../src/domain.mjs';
import {settings} from '../src/worker.mjs';
import {notifyOwner} from './push.mjs';
import {SCHALTER,BUDGET_START,einstellungSetzen,geltendeRegel,jetzt,leseEinstellung,leseEntwurf,leseSchalter,protokoll,pruefsumme,setzeRegelZurueck,setzeSchalter,speichereEntwurf,stelleWiederHer,veroeffentlicheRegel,zurPruefliste} from './ki-zentrale-speicher.mjs';
import {simuliere} from './ki-zentrale-regeln.mjs';
import {berlinTag} from './ki-zentrale-wert.mjs';
import * as arbeit from './ki-zentrale-arbeit.mjs';
import {qualitaetswache} from './ki-zentrale-qualitaet.mjs';
import * as n8n from './ki-zentrale-n8n.mjs';
import {n8nWorkflow} from './ki-zentrale-workflow.mjs';
import {fuehreSchritt,selbstTest} from './copilot-ablauf.mjs';
import {testeWeg} from './copilot-router.mjs';
import {bestaetigeGarantie,erledigeDatenanfrage} from './ki-zentrale-kunde.mjs';
import {legePartnerauftragAn,partnerStand,zieheZurueck} from './ki-zentrale-partner.mjs';

export {kiZentraleSchema} from './ki-zentrale-speicher.mjs';
const PREFIX='/api/ki-zentrale';
export const N8N_EINGANG='/api/n8n/eingang';
/** Seite und ihre Dateien: nur für Lars, nie öffentlich. */
const SEITEN=new Map([['/ki-zentrale','/ki-zentrale.html'],['/ki-zentrale.html','/ki-zentrale.html'],['/ki-zentrale.js','/ki-zentrale.js'],['/ki-zentrale.css','/ki-zentrale.css']]);
export const isKiZentralePath=path=>path===PREFIX||path.startsWith(PREFIX+'/');
export const isKiZentraleSeite=path=>SEITEN.has(path);
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
const nichtDa=()=>json({error:'Seite nicht gefunden.'},404);

export async function kiZentraleSeite(env,request,{isOwner}){
  if(!isOwner)return nichtDa();
  if(request.method!=='GET')return json({error:'Nur GET erlaubt.'},405);
  const ziel=new URL(request.url);ziel.pathname=SEITEN.get(ziel.pathname)??'';ziel.search='';
  return env.ASSETS.fetch(new Request(ziel));
}
async function lies(request,env){
  need(request.headers.get('origin')===env.PANEL_ORIGIN,'Ungültiger Ursprung.',403);
  need(request.headers.get('content-type')?.startsWith('application/json'),'JSON erforderlich.',415);
  const roh=await request.text();need(roh.length<=200000,'Anfrage zu groß.',413);
  let input;try{input=JSON.parse(roh);}catch{input=null;}
  need(input&&typeof input==='object'&&!Array.isArray(input),'Ungültige Eingabe.');return input;
}
async function regelStand(env){
  const [geltend,entwurf,{model,nr}]=await Promise.all([geltendeRegel(env),leseEntwurf(env),arbeit.geltendesAngebot(env)]);
  const fassungen=(await env.DB.prepare('SELECT nr,notiz,setzt_zurueck_auf,veroeffentlicht_am FROM kz_regel_fassungen ORDER BY nr DESC LIMIT 30').all()).results.map(row=>({nr:row.nr,notiz:row.notiz,zurueckAuf:row.setzt_zurueck_auf,zeit:row.veroeffentlicht_am}));
  const papierkorb=(await env.DB.prepare('SELECT id,art,inhalt,entfernt_am FROM kz_papierkorb WHERE wiederhergestellt_am IS NULL ORDER BY entfernt_am DESC LIMIT 30').all()).results.map(row=>{const item=JSON.parse(row.inhalt);return {id:row.id,art:row.art,name:item.label??item.marke+' '+item.modell,zeit:row.entfernt_am};});
  return {geltend,entwurf:{...entwurf,geaendert:pruefsumme(entwurf.regel)!==pruefsumme(geltend.regel)},fassungen,papierkorb,preisFassung:nr,klassen:Object.keys(model.vehicleClasses).length};
}
async function betrieb(env,now=Date.now()){
  const tag=berlinTag(now);
  const kosten=(await env.DB.prepare('SELECT dienst,SUM(aufrufe) aufrufe,SUM(fehler) fehler,SUM(cent) cent FROM kz_kosten WHERE tag>=? GROUP BY dienst ORDER BY dienst').bind(tag.slice(0,8)+'01').all()).results;
  const schalter=await leseSchalter(env);
  return {schalter:Object.entries(SCHALTER).filter(([key])=>!key.startsWith('n8n')).map(([key,{label}])=>({key,label,an:schalter[key]})),budget:{...BUDGET_START,...await leseEinstellung(env,'budget',{})},kosten,wertdienstVerbunden:Boolean(env.WERT_ADAPTER),
    protokoll:(await env.DB.prepare('SELECT zeit,wer,was,bezug FROM kz_protokoll ORDER BY id DESC LIMIT 60').all()).results};
}
async function berichte(env,now=Date.now()){
  const letzte=(await env.DB.prepare('SELECT woche,inhalt,erstellt_am FROM kz_berichte ORDER BY woche DESC LIMIT 12').all()).results.map(row=>({woche:row.woche,erstellt:row.erstellt_am,...JSON.parse(row.inhalt)}));
  return {dieseWoche:await arbeit.kennzahlen(env,arbeit.wocheVon(now)),berichte:letzte};
}
/** Vorschlag annehmen heißt: Er kommt in den Entwurf. Veröffentlichen bleibt ein eigener Schritt. */
async function entscheideVorschlag(env,{id,annehmen}){
  const row=await env.DB.prepare("SELECT * FROM kz_vorschlaege WHERE id=? AND status='offen'").bind(String(id)).first();need(row,'Dieser Vorschlag ist schon entschieden.',409);
  need(typeof annehmen==='boolean','Bitte annehmen oder ablehnen.');
  const daten=JSON.parse(row.daten);
  if(annehmen&&daten.art==='sonderfahrzeug'){
    const {regel,version}=await leseEntwurf(env),kennung=(daten.marke+'-'+daten.modell).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60)||'auto';
    if(!regel.sonderfahrzeuge.some(item=>item.id===kennung)){
      regel.sonderfahrzeuge.push({id:kennung,marke:daten.marke,modell:daten.modell,baujahrVon:null,baujahrBis:null,wertVonEur:null,wertBisEur:null,sicherheit:null,stand:null,quelle:null,begutachtung:true,notiz:String(daten.notiz??'').slice(0,300)});
      await speichereEntwurf(env,{regel,version});
    }
  }
  await env.DB.batch([env.DB.prepare('UPDATE kz_vorschlaege SET status=?,entschieden_am=? WHERE id=?').bind(annehmen?'uebernommen':'abgelehnt',jetzt(),row.id),protokoll(env,'betreiber',annehmen?'Vorschlag übernommen':'Vorschlag abgelehnt',row.schluessel)]);
}

/** @type {Record<string,(env:any,url:URL)=>Promise<any>>} */
const LESEN={
  heute:env=>arbeit.heute(env),
  regeln:regelStand,
  n8n:env=>n8n.n8nStand(env),
  betrieb:env=>betrieb(env),
  berichte:env=>berichte(env),
  partner:env=>partnerStand(env),
  pass:(env,url)=>arbeit.fahrzeugpass(env,url.searchParams.get('auftrag')??'')
};
/** @type {Record<string,(env:any,input:any)=>Promise<any>>} */
const SCHREIBEN={
  'regeln/entwurf':async(env,input)=>{await speichereEntwurf(env,input);return regelStand(env);},
  'regeln/vorschau':async(env,input)=>{const {model}=await arbeit.geltendesAngebot(env),regel=input.regel??(await leseEntwurf(env)).regel;return {...simuliere(regel,model),pruefsumme:pruefsumme(regel)};},
  'regeln/veroeffentlichen':async(env,input)=>{await veroeffentlicheRegel(env,{summe:input.pruefsumme,notiz:input.notiz});return regelStand(env);},
  'regeln/zuruecksetzen':async(env,input)=>{await setzeRegelZurueck(env,{auf:input.auf});return regelStand(env);},
  'regeln/wiederherstellen':async(env,input)=>{await stelleWiederHer(env,input.id);return regelStand(env);},
  'schalter':async(env,input)=>{need(!String(input.key).startsWith('n8n'),'n8n bitte unter „n8n“ schalten.');await setzeSchalter(env,input.key,input.an);return betrieb(env);},
  'budget':async(env,input)=>{
    need([input.aufrufeTag,input.centMonat].every(n=>Number.isInteger(n)&&n>=0)&&input.aufrufeTag<=5000&&input.centMonat<=100000,'Bitte ganze Zahlen eintragen (höchstens 5.000 Abrufe am Tag und 1.000 € im Monat).');
    await env.DB.batch([einstellungSetzen(env,'budget',{aufrufeTag:input.aufrufeTag,centMonat:input.centMonat}),protokoll(env,'betreiber','Kostenbremse geändert','budget',{aufrufeTag:input.aufrufeTag,centMonat:input.centMonat})]);return betrieb(env);},
  'pruefliste/erledigen':async(env,input)=>{await arbeit.erledige(env,input);return arbeit.heute(env);},
  'bewertung/neu':async(env,input)=>{await arbeit.bewerteAuftrag(env,await arbeit.ladeAuftrag(env,input.auftrag));return arbeit.fahrzeugpass(env,input.auftrag);},
  'bewertung/korrigieren':async(env,input)=>{await arbeit.korrigiereBewertung(env,input);return arbeit.fahrzeugpass(env,input.auftrag);},
  'entwurf/erstellen':async(env,input)=>{await arbeit.erstelleEntwurf(env,await arbeit.ladeAuftrag(env,input.auftrag),input.art,{neu:input.neu===true,mitKi:true});return arbeit.fahrzeugpass(env,input.auftrag);},
  'entwurf/entscheiden':(env,input)=>arbeit.entscheideEntwurf(env,input),
  'vorschlag/entscheiden':async(env,input)=>{await entscheideVorschlag(env,input);return arbeit.heute(env);},
  'garantie/bestaetigen':async(env,input)=>{await bestaetigeGarantie(env,await arbeit.ladeAuftrag(env,input.auftrag),input);return arbeit.fahrzeugpass(env,input.auftrag);},
  'daten/erledigen':async(env,input)=>{await erledigeDatenanfrage(env,input);return arbeit.heute(env);},
  'partner/anlegen':async(env,input)=>{await legePartnerauftragAn(env,await arbeit.ladeAuftrag(env,input.auftrag),input);return partnerStand(env);},
  'partner/zurueckziehen':async(env,input)=>{await zieheZurueck(env,input);return partnerStand(env);},
  'qualitaet/pruefen':env=>qualitaetswache(env),
  'berichte/erstellen':async env=>{await arbeit.wochenbericht(env);return berichte(env);},
  'n8n/speichern':(env,input)=>n8n.speichereN8n(env,input),
  'n8n/testen':env=>n8n.testeN8n(env),
  'n8n/automatik':(env,input)=>{need(typeof input.an==='boolean','Bitte an oder aus wählen.');return n8n.setzeAutomatik(env,input.an);},
  'n8n/notaus':async(env,input)=>{await setzeSchalter(env,'n8nNotAus',input.an);return n8n.n8nStand(env);},
  'n8n/wiederholen':(env,input)=>n8n.wiederhole(env,input.id)
};
/** @param {any} env @param {Request} request @param {{isOwner:boolean}} who */
export async function handleKiZentrale(env,request,{isOwner}){
  need(isOwner,'Nur für den Betreiber.',403);
  const url=new URL(request.url),name=url.pathname.slice(PREFIX.length+1);
  if(request.method==='GET'){
    if(name==='n8n/workflow.json')return new Response(JSON.stringify(n8nWorkflow(env.PANEL_ORIGIN),null,2),{headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Content-Disposition':'attachment; filename="white-gloss-n8n-workflow.json"'}});
    need(Object.hasOwn(LESEN,name),'Funktion nicht gefunden.',404);return json(await LESEN[name](env,url));
  }
  need(request.method==='POST','Nur GET oder POST erlaubt.',405);need(Object.hasOwn(SCHREIBEN,name),'Funktion nicht gefunden.',404);
  return json(await SCHREIBEN[name](env,await lies(request,env)));
}

// ---------- n8n ----------
/** Führt eine erlaubte Aufgabe aus. Ergebnis ist immer ein Entwurf, ein Hinweis oder ein Bericht im Panel. */
export async function fuehreAufgabe(env,aufgabe,daten){
  const auftrag=()=>arbeit.ladeAuftrag(env,daten.auftrag);
  if(aufgabe==='anfrage_zusammenfassen'){const order=await auftrag();await arbeit.bewerteAuftrag(env,order);await arbeit.erstelleEntwurf(env,order,'antwort',{wer:'n8n',mitKi:true});return 'Antwort-Entwurf liegt bereit';}
  if(aufgabe==='lars_melden'){
    if(daten.technik===true){await notifyOwner(env,'kiTechnik');return 'Hinweis an Lars';}
    const order=await auftrag();await notifyOwner(env,'kiPruefen',{orderId:order.id});return 'Hinweis an Lars';
  }
  if(aufgabe==='checkliste_vorbereiten'){
    const order=await auftrag();if(!order.appointment||order.status!=='Termin verbindlich')return 'Kein fester Termin mehr, nichts angelegt';
    await arbeit.erstelleEntwurf(env,order,'checkliste',{wer:'n8n'});await arbeit.erstelleEntwurf(env,order,'terminerinnerung',{wer:'n8n'});return 'Checkliste und Erinnerung liegen bereit';
  }
  if(aufgabe==='nachsorge_entwerfen'){
    const order=await auftrag();if(!['Erledigt','Bezahlt'].includes(order.status))return 'Auftrag ist nicht fertig, nichts angelegt';
    await arbeit.erstelleEntwurf(env,order,'bewertung',{wer:'n8n'});await arbeit.erstelleEntwurf(env,order,'pflege',{wer:'n8n'});return 'Bewertung und Pflegehinweis liegen bereit';
  }
  if(aufgabe==='wochenbericht_erstellen'){await arbeit.wochenbericht(env);await notifyOwner(env,'kiBericht');return 'Wochenbericht ist fertig';}
  if(aufgabe==='fehler_melden'){
    const schritt=String(daten.schritt??'').replace(/[^\p{L}\p{N} :?.-]/gu,'').slice(0,60)||'unbekannt';
    await zurPruefliste(env,{schluessel:'n8n-fehler:'+berlinTag()+':'+schritt,art:'technik',titel:'Fehler im n8n-Ablauf',grund:'Schritt „'+schritt+'“ ist fehlgeschlagen. Bitte in n8n unter „Executions“ ansehen.'});
    await notifyOwner(env,'kiTechnik');return 'Fehler steht in der Prüfliste';
  }
  // Ein Schritt eines Copilot-Auftrags, den Lars gestartet hat. Zurück geht nur, was n8n als Nächstes tun soll.
  if(aufgabe==='auftrag_schritt')return JSON.stringify(await fuehreSchritt(env,String(daten.auftrag??''),{github:daten.github??null}));
  // Fester Testsatz über den ganzen Weg Panel, n8n, OpenRouter. Keine Daten von außen, höchstens einmal je Minute.
  // Mit pipeline: true läuft die ganze Kette mit Unterchats und Prüfung, höchstens alle 10 Minuten.
  if(aufgabe==='copilot_test'&&daten.pipeline===true)return JSON.stringify(await selbstTest(env));
  if(aufgabe==='copilot_test'){const t=await testeWeg(env);return JSON.stringify({ok:t.ok,modell:t.modell,weg:t.weg,sekunden:t.sekunden,dollar:t.dollar,fehler:t.fehler});}
  throw new AppError('Diese Aufgabe ist nicht erlaubt.',403);
}
export const handleN8nEingang=(env,request)=>n8n.empfangeN8n(env,request,(aufgabe,daten)=>fuehreAufgabe(env,aufgabe,daten));

/** Neue Ereignisse aus dem Bestand sammeln. Der Schlüssel sorgt dafür, dass jedes nur einmal hinausgeht. */
export async function sammleEreignisse(env,now=Date.now()){
  if(!(await leseSchalter(env)).n8nAutomatik)return 0;
  const seit=await arbeit.n8nSeit(env);if(!seit)return 0;
  let neu=0;const melde=async(schluessel,typ,daten)=>{if(await n8n.reiheEin(env,{schluessel,typ,daten}))neu++;};
  const kurz=async id=>{const order=await arbeit.ladeAuftrag(env,id).catch(()=>null);return order&&{auftrag:order.id,nummer:order.wg};};
  const auftraege=async(sql,...werte)=>(await env.DB.prepare(sql).bind(...werte).all()).results;
  for(const row of await auftraege("SELECT o.id FROM orders o JOIN audit a ON a.order_id=o.id AND a.version=1 WHERE o.synthetic=0 AND o.status='Preise prüfen' AND a.at>=? ORDER BY a.at LIMIT 100",seit)){const daten=await kurz(row.id);if(daten)await melde('anfrage:'+row.id,'anfrage.neu',daten);}
  for(const row of await auftraege("SELECT id,order_id FROM kz_pruefliste WHERE status='offen' AND art='fahrzeug' AND erstellt_am>=? LIMIT 100",seit)){const daten=await kurz(row.order_id);if(daten)await melde('pruefen:'+row.id,'fahrzeug.pruefen',daten);}
  for(const row of await auftraege("SELECT o.id,a.start FROM appointments a JOIN orders o ON o.id=a.order_id WHERE o.synthetic=0 AND o.status='Termin verbindlich' AND a.start>? AND o.updated_at>=? LIMIT 100",new Date(now).toISOString(),seit)){const daten=await kurz(row.id);if(daten)await melde('termin:'+row.id+':'+row.start,'auftrag.termin',{...daten,start:row.start});}
  for(const row of await auftraege("SELECT o.id FROM orders o WHERE o.synthetic=0 AND o.status IN ('Erledigt','Bezahlt') AND (SELECT MIN(at) FROM audit WHERE order_id=o.id AND status IN ('Erledigt','Bezahlt'))>=? LIMIT 100",seit)){const daten=await kurz(row.id);if(daten)await melde('fertig:'+row.id,'auftrag.fertig',daten);}
  const woche=arbeit.wocheVon(now),stunde=Number(new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now)).find(part=>part.type==='hour')?.value);
  if(woche===berlinTag(now)&&stunde>=7)await melde('woche:'+woche,'woche.bericht',{woche});
  // Nur Tag und Kurzkennung, nie der Fehlertext: Er könnte Angaben aus einem Postfach enthalten.
  const fehler=(await settings(env)).lastScheduledError;
  if(fehler)await melde('alarm:'+berlinTag(now)+':'+createHash('sha256').update(String(fehler)).digest('hex').slice(0,12),'alarm.fehler',{tag:berlinTag(now)});
  return neu;
}
/** @type {WeakMap<object,Promise<any>>} */ const laeufe=new WeakMap();
/** Hintergrundlauf: bewerten, sammeln, senden. Läuft regelmäßig und gleich nach einer neuen Anfrage. */
export function kiZentraleLauf(env,now=Date.now()){
  const alt=laeufe.get(env);if(alt)return alt;
  const lauf=(async()=>{await arbeit.bewerteNeue(env,now);await sammleEreignisse(env,now);return n8n.sendeWarteschlange(env,now);})().finally(()=>laeufe.delete(env));
  laeufe.set(env,lauf);return lauf;
}
