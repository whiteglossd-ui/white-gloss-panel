// Lese-Werkzeuge des Copiloten. Keines schreibt, sendet, zahlt oder löscht, keines gibt Kundendaten weiter.
// Welches Werkzeug ein Projekt darf, steht in `werkzeuge` des Projekts. Geprüft wird hier, nicht im Modell.
import {AppError,need} from '../src/domain.mjs';
import {berlinTag} from './ki-zentrale-wert.mjs';
import {protokoll} from './ki-zentrale-speicher.mjs';
import {n8nWeg} from './ki-zentrale-n8n.mjs';
import {holeHttps} from './ki-zentrale-transport.mjs';
import {releaseCommit} from './release.mjs';
import {GEDAECHTNIS_ARTEN,gedaechtnis,sucheIm} from './copilot-speicher.mjs';

/** Name, nötiges Recht (null = immer) und die Zeile, die das Modell liest. */
export const WERKZEUG_LISTE=Object.freeze({
  offen:{recht:'panel_stand',info:'offen: offene Anfragen, Angebote, Termine und Aufträge (nur Zahlen)'},
  kosten:{recht:null,info:'kosten: KI-Kosten dieses Monats'},
  gedaechtnis:{recht:null,info:'gedaechtnis: im Gedächtnis suchen, "eingabe" sind die Suchwörter'},
  webseite:{recht:'webseite_pruefen',info:'webseite: Seiten und Preise der White-Gloss-Webseite prüfen'},
  seite:{recht:'web_lesen',info:'seite: eine öffentliche Seite lesen, "eingabe" ist die https-Adresse (nur white-gloss.de oder eine Adresse aus Lars’ Nachricht)'},
  github:{recht:'github_lesen',info:'github: offene Pull Requests, letzte Änderungen und Prüfungen, "eingabe" ist besitzer/name oder leer'},
  stand:{recht:'stand_lesen',info:'stand: welche Panel-Fassung live ist und ob n8n antwortet'},
  kalender:{recht:'kalender',info:'kalender: Termine der nächsten 14 Tage ohne Namen'},
  post:{recht:'post_zaehlen',info:'post: Anzahl ungelesener Mails ohne Inhalt'}
});
export const darf=(p,name)=>Object.hasOwn(WERKZEUG_LISTE,name)&&(!WERKZEUG_LISTE[name].recht||p.werkzeuge.includes(WERKZEUG_LISTE[name].recht));
export const erlaubteWerkzeuge=p=>Object.keys(WERKZEUG_LISTE).filter(name=>darf(p,name));

const zeit=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',weekday:'short',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
const uhr=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});

// ---------- Abruf ----------
const hole=(env,adresse,optionen)=>(env.WEB_ADAPTER??holeHttps)(adresse,optionen);
const merker=new Map();
async function github(env,pfad){
  const key=pfad,alt=merker.get(key);if(alt&&Date.now()-alt.zeit<60_000)return alt.wert;
  const r=await hole(env,'https://api.github.com'+pfad,{headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},timeoutMs:10000,maxBytes:2*1024*1024,weiterleitungen:1});
  need(r.status!==403&&r.status!==429,'GitHub lässt gerade keine weiteren Abfragen zu. Bitte in ein paar Minuten noch einmal.',429);
  need(r.status===200,'GitHub antwortet mit Fehler '+r.status+'.',502);
  let wert;try{wert=JSON.parse(r.text);}catch{throw new AppError('GitHub antwortet unlesbar.',502);}
  if(!env.WEB_ADAPTER){merker.set(key,{zeit:Date.now(),wert});if(merker.size>100)merker.delete(merker.keys().next().value);}
  return wert;
}
async function githubText(env,p,eingabe){
  const gewuenscht=String(eingabe??'').trim().toLowerCase(),repos=p.repos.filter(r=>!gewuenscht||r.toLowerCase()===gewuenscht||r.toLowerCase().endsWith('/'+gewuenscht));
  need(repos.length,p.repos.length?'Dieses Repository gehört nicht zum Projekt.':'Das Projekt hat kein Repository.',409);
  const teile=[];
  for(const repo of repos.slice(0,3)){
    const [prs,kopf]=await Promise.all([github(env,'/repos/'+repo+'/pulls?state=open&per_page=10'),github(env,'/repos/'+repo+'/commits?per_page=5')]);
    const sha=kopf?.[0]?.sha,pruef=sha?await github(env,'/repos/'+repo+'/commits/'+sha+'/check-runs?per_page=30'):null;
    teile.push(repo+':\nOffene Pull Requests: '+(prs.length?prs.map(x=>'#'+x.number+' '+x.title).join('; '):'keine')
      +'\nLetzte Änderungen auf main: '+(kopf??[]).map(c=>String(c.sha).slice(0,7)+' '+String(c.commit?.message??'').split('\n')[0].slice(0,90)).join('; ')
      +'\nPrüfungen am neuesten Stand: '+(pruef?.check_runs?.length?pruef.check_runs.map(c=>c.name+'='+(c.conclusion??c.status)).join(', '):'keine gemeldet'));
  }
  return teile.join('\n\n').slice(0,6000);
}

const entitaet={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',auml:'ä',ouml:'ö',uuml:'ü',Auml:'Ä',Ouml:'Ö',Uuml:'Ü',szlig:'ß',euro:'€',ndash:'–',mdash:'—'};
const entschluesseln=t=>t.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi,(ganz,e)=>{
  if(e[0]!=='#')return entitaet[e]??ganz;const n=e[1]==='x'||e[1]==='X'?parseInt(e.slice(2),16):parseInt(e.slice(1),10);return n>0&&n<=0x10ffff?String.fromCodePoint(n):ganz;});
/** HTML zu reinem Text. Skripte und Stile fallen weg, nichts wird ausgeführt. */
export function seitenText(html,max=6000){
  const roh=String(html??''),titel=/<title[^>]*>([\s\S]*?)<\/title>/i.exec(roh)?.[1]??'',beschreibung=/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(roh)?.[1]??'';
  const rumpf=roh.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(head|script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi,' ').replace(/<(?:br|p|div|li|h[1-6]|tr|section|article|header|footer|nav)\b[^>]*>/gi,'\n').replace(/<[^>]+>/g,' ');
  const text=entschluesseln(rumpf).replace(/[ \t ]+/g,' ').replace(/ ?\n\s*/g,'\n').trim();
  return [titel&&'Titel: '+entschluesseln(titel).trim(),beschreibung&&'Beschreibung: '+entschluesseln(beschreibung).trim(),text].filter(Boolean).join('\n').slice(0,max);
}
const EIGENE=/(^|\.)white-gloss\.de$/i;
/** Nur die eigene Webseite oder eine Adresse, die Lars selbst geschrieben hat. So kann keine fremde Seite das Modell zu einem Abruf verleiten. */
export function erlaubteAdresse(eingabe,nachricht){
  let url;try{url=new URL(String(eingabe??'').trim());}catch{return false;}
  if(url.protocol!=='https:'||url.username||url.password)return false;
  if(EIGENE.test(url.hostname))return true;
  return (String(nachricht??'').match(/https:\/\/[^\s<>"')\]]+/g)??[]).some(a=>{try{return new URL(a.replace(/[.,;:!?]+$/,'')).href===url.href;}catch{return false;}});
}
async function seiteText(env,eingabe,nachricht){
  need(erlaubteAdresse(eingabe,nachricht),'Diese Adresse darf ich nicht öffnen. Erlaubt sind die eigene Webseite und Adressen aus deiner Nachricht.',403);
  const r=await hole(env,String(eingabe).trim(),{timeoutMs:12000,maxBytes:600*1024});
  need(r.status===200,'Die Seite antwortet mit Status '+r.status+'.',502);
  need(/^text\/|html|xml|json/i.test(r.typ??''),'Diese Seite ist kein Text.',415);
  return 'Adresse: '+r.adresse+'\n'+(/html/i.test(r.typ??'')?seitenText(r.text):String(r.text).slice(0,6000));
}

// ---------- Panel ----------
async function standText(env,p){
  const teile=['Panel: '+(releaseCommit?'Fassung '+releaseCommit.slice(0,7)+' läuft':'Fassung nicht gestempelt (Testumgebung)')];
  if(releaseCommit&&p.werkzeuge.includes('github_lesen')){
    const repo=p.repos.find(r=>/panel/i.test(r));
    if(repo)try{const kopf=await github(env,'/repos/'+repo+'/commits?per_page=1'),neu=kopf?.[0]?.sha;teile.push(neu===releaseCommit?'Das ist der neueste Stand auf GitHub.':'Auf GitHub gibt es einen neueren Stand ('+String(neu).slice(0,7)+'). Die Veröffentlichung läuft noch oder ist gescheitert.');}
    catch(error){teile.push('GitHub-Stand nicht lesbar: '+(error instanceof AppError?error.message:'Fehler'));}
  }
  const weg=await n8nWeg(env);teile.push('n8n-Weg: '+(weg.bereit?'eingerichtet':weg.grund));
  const zeilen=(await env.DB.prepare('SELECT status,COUNT(*) n,MAX(erstellt_am) zuletzt FROM kz_n8n_ausgang GROUP BY status').all().catch(()=>({results:[]}))).results;
  if(zeilen.length)teile.push('Ereignisse an n8n: '+zeilen.map(z=>z.n+' '+z.status).join(', '));
  teile.push('Webseite: Den Veröffentlichungslauf zeigt „github“ bei glanz-buchung-meister.');
  return teile.join('\n');
}
async function kalenderText(env,now=Date.now()){
  const ab=new Date(now).toISOString(),bis=new Date(now+14*86400000).toISOString();
  const zeilen=(await env.DB.prepare('SELECT a.start,a.end,o.data FROM appointments a JOIN orders o ON o.id=a.order_id WHERE o.synthetic=0 AND a.end>=? AND a.start<? ORDER BY a.start LIMIT 60').bind(ab,bis).all()).results;
  const liste=zeilen.map(z=>{let paket='';try{paket=String(JSON.parse(z.data).source?.package??'').slice(0,40);}catch{/* ohne Paket */}return zeit.format(new Date(z.start))+' bis '+uhr.format(new Date(z.end))+(paket?' ('+paket+')':'');});
  return 'Heute ist der '+berlinTag(now)+'. '+(liste.length?liste.length+' Panel-Termine in 14 Tagen:\n- '+liste.join('\n- '):'Keine Panel-Termine in den nächsten 14 Tagen.')+'\nPrivate Google-Kalender sind hier bewusst nicht enthalten. Feiertage bitte selbst prüfen.';
}
async function postText(env){
  let zeile;try{zeile=await env.DB.prepare("SELECT COUNT(*) n FROM mail_messages m LEFT JOIN mail_message_state s ON s.message_id=m.id WHERE m.synthetic=0 AND m.direction='INBOUND' AND s.read_at IS NULL AND COALESCE((SELECT private_mode=0 FROM mailbox_automation_policy WHERE account_id=m.account_id),1)").first();}
  catch{return 'Das Postfach ist im Panel nicht eingerichtet.';}
  return Number(zeile?.n??0)+' ungelesene Mails im Panel-Postfach. Inhalte, Namen und Betreffs gebe ich nicht an eine KI.';
}
async function gedaechtnisText(env,p,eingabe){
  const gefunden=sucheIm((await gedaechtnis(env,p.id)).filter(g=>g.status==='gilt'),eingabe,15);
  return gefunden.length?gefunden.map(g=>'- ['+(GEDAECHTNIS_ARTEN[g.art]??'Projekt')+'] '+g.text).join('\n'):'Dazu steht nichts im Gedächtnis.';
}

/**
 * Führt ein Werkzeug aus und schreibt es ins Protokoll. `eigene` sind die Werkzeuge, die der Ablauf selbst kennt (offen, kosten, webseite).
 * Fehler kommen als Text zurück, damit das Modell sie nennen kann.
 * @param {any} env @param {any} p @param {string} name @param {string} eingabe
 * @param {{nachricht?:string,eigene?:Record<string,(env:any,p:any)=>Promise<string>>}} [kontext]
 */
export async function nutzeWerkzeug(env,p,name,eingabe,{nachricht='',eigene={}}={}){
  if(!darf(p,name))return {ok:false,text:Object.hasOwn(WERKZEUG_LISTE,name)?'Dieses Werkzeug ist für das Projekt nicht erlaubt.':'Dieses Werkzeug gibt es nicht.'};
  let ok=true,text;
  try{
    text=Object.hasOwn(eigene,name)?await eigene[name](env,p):name==='gedaechtnis'?await gedaechtnisText(env,p,eingabe):name==='seite'?await seiteText(env,eingabe,nachricht)
      :name==='github'?await githubText(env,p,eingabe):name==='stand'?await standText(env,p):name==='kalender'?await kalenderText(env):name==='post'?await postText(env):'Dieses Werkzeug ist hier nicht verfügbar.';
  }catch(error){ok=false;text='Fehler: '+(error instanceof AppError?error.message:'nicht verfügbar');}
  await protokoll(env,'ki:copilot','Werkzeug genutzt',name,{projekt:p.id,ok,zeichen:String(text).length}).run();
  return {ok,text:String(text).slice(0,8000)};
}
