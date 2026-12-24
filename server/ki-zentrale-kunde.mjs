// Digitaler Fahrzeugpass für Kunden im Kundenportal: eigene Autos, Zustand, Garantie, Pflege, nächste Schritte,
// Foto-Einwilligung, Datenauszug sowie Auskunft und Löschwunsch. Ein Kunde sieht nur Aufträge mit der eigenen, bestätigten E-Mail-Adresse.
import {randomUUID} from 'node:crypto';
import {AppError,need} from '../src/domain.mjs';
import {recordOperationIssue} from '../src/record-compat.mjs';
import {fahrzeugSchluessel} from '../src/konfigurator-angebot.mjs';
import {customerOrders} from './portal.mjs';
import {limited} from './auth.mjs';
import {notifyOwner} from './push.mjs';
import {jetzt,protokoll} from './ki-zentrale-speicher.mjs';
import {UUID,geltendesAngebot,paketVon} from './ki-zentrale-arbeit.mjs';
import {getOrder} from '../src/worker.mjs';

const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
const PFADE=['fahrzeugpass','einwilligung','daten/export','daten/anfrage'];
export const EINWILLIGUNG_FOTOS='White-Gloss darf freigegebene Vorher-Nachher-Fotos meines Autos auf der eigenen Webseite und in den eigenen sozialen Medien zeigen, ohne Namen und mit unkenntlichem Kennzeichen. Ich kann das jederzeit hier widerrufen.';
const normal=value=>String(value??'').trim().toLowerCase();
const zeileAus=(note,name)=>new RegExp('^'+name+': (.+)$','m').exec(String(note??''))?.[1]?.trim()??'';

export async function handleKundenpass(env,request,identity,isOwner){
  const url=new URL(request.url),pfad=url.pathname.slice('/api/portal/'.length);
  if(!PFADE.includes(pfad))return null;
  let email=normal(identity),testauftrag=false;
  if(isOwner){
    need(request.method==='GET','Betreibervorschau: Aktionen führt nur der Kunde selbst aus.',403);
    const id=url.searchParams.get('vorschau')??'';need(UUID.test(id),'Betreibervorschau: Bitte im Auftrag „Kundenportal-Vorschau“ öffnen.',400);
    const order=await getOrder(env,id);email=normal(order.source?.email);testauftrag=order.synthetic;need(email,'Zu diesem Auftrag gibt es keine E-Mail-Adresse.',404);
  }
  const orders=(await customerOrders(env,email,testauftrag)).filter(order=>!recordOperationIssue(order,'customer-document'));
  if(request.method==='GET'&&pfad==='fahrzeugpass')return json(await passAnsicht(env,email,orders));
  if(request.method==='GET'&&pfad==='daten/export')return new Response(JSON.stringify(await auszug(env,email,orders),null,2),{headers:{...headers,'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="meine-daten-white-gloss.json"'}});
  need(request.method==='POST'&&['einwilligung','daten/anfrage'].includes(pfad),'Methode nicht erlaubt.',405);
  need(request.headers.get('origin')===env.PANEL_ORIGIN,'Ungültiger Ursprung.',403);need(request.headers.get('content-type')?.startsWith('application/json'),'JSON-Eingabe erforderlich.',415);
  const roh=await request.text();need(roh.length<=2000,'Anfrage zu groß.',413);let input;try{input=JSON.parse(roh);}catch{throw new AppError('Ungültige Eingabe.');}
  need(orders.length,'Zu diesem Zugang gibt es keinen Auftrag.',404);
  need(!await limited(env,'portal:'+email,Date.now(),30),'Zu viele Anfragen in kurzer Zeit. Bitte später erneut versuchen.',429);
  const at=jetzt();
  if(pfad==='einwilligung'){
    need(typeof input?.erteilt==='boolean','Bitte ja oder nein wählen.');
    await env.DB.prepare('INSERT INTO kz_einwilligungen(kunde,art,erteilt,wortlaut,zeit) VALUES(?,?,?,?,?)').bind(email,'fotos',Number(input.erteilt),EINWILLIGUNG_FOTOS,at).run();
  }else{
    need(['auskunft','loeschung'].includes(input?.art),'Bitte Auskunft oder Löschung wählen.');
    const offen=await env.DB.prepare("SELECT 1 FROM kz_datenanfragen WHERE kunde=? AND art=? AND status='offen'").bind(email,input.art).first();
    if(!offen){await env.DB.prepare('INSERT INTO kz_datenanfragen(id,kunde,email,art,erstellt_am) VALUES(?,?,?,?,?)').bind(randomUUID(),email,email,input.art,at).run();await notifyOwner(env,'kiDaten').catch(()=>null);}
  }
  return json(await passAnsicht(env,email,orders));
}
const einwilligung=async(env,email)=>{const row=await env.DB.prepare("SELECT erteilt,zeit FROM kz_einwilligungen WHERE kunde=? AND art='fotos' ORDER BY id DESC LIMIT 1").bind(email).first();return {erteilt:row?.erteilt===1,seit:row?.zeit??null,wortlaut:EINWILLIGUNG_FOTOS};};
const anfragen=async(env,email)=>(await env.DB.prepare('SELECT art,status,erstellt_am,erledigt_am FROM kz_datenanfragen WHERE kunde=? ORDER BY erstellt_am DESC LIMIT 20').bind(email).all()).results.map(row=>({art:row.art,status:row.status,erstellt:row.erstellt_am,erledigt:row.erledigt_am}));
async function passAnsicht(env,email,orders){
  const {angebot}=await geltendesAngebot(env);/** @type {Map<string,any>} */ const autos=new Map();
  for(const order of orders){
    const s=order.source??{},name=s.vehicle||[s.vehicleMake,s.vehicleModel].filter(Boolean).join(' ')||'Dein Auto',schluessel=fahrzeugSchluessel(s.plate)||fahrzeugSchluessel(name);
    const auto=autos.get(schluessel)??{name,kennzeichen:s.plate??'',auftraege:[],garantien:[],naechstes:[]};autos.set(schluessel,auto);
    const paketId=paketVon(order),fertig=['Erledigt','Bezahlt'].includes(order.status),garantie=await env.DB.prepare('SELECT * FROM kz_garantien WHERE order_id=?').bind(order.id).first();
    const fotos=(await env.DB.prepare('SELECT COUNT(*) n FROM order_media WHERE order_id=? AND shared=1').bind(order.id).first()).n;
    auto.auftraege.push({id:order.id,nummer:order.wg,status:order.status,paket:angebot.pakete.find(item=>item.id===paketId)?.titel??s.package??'',zustand:zeileAus(s.note,'Zustand'),termin:order.appointment?.start??null,fotos,dokumente:['acceptance','intake','return'].filter(kind=>order[kind]).length});
    if(garantie){
      const kontrollen=JSON.parse(garantie.kontrollen);auto.garantien.push({paket:garantie.paket,beginn:garantie.beginn,ende:garantie.ende,text:garantie.text,kontrollen});
      const naechste=kontrollen.find(tag=>tag>=jetzt().slice(0,10));if(naechste)auto.naechstes.push({tag:naechste,text:'Jährliche Kontrolle der Keramik. Bitte vereinbare dafür rechtzeitig einen Termin.'});
    }
    if(order.appointment&&!fertig&&Date.parse(order.appointment.start)>Date.now())auto.naechstes.push({tag:order.appointment.start.slice(0,10),text:'Dein Termin bei White-Gloss.'});
  }
  for(const auto of autos.values())auto.naechstes.sort((a,b)=>a.tag<b.tag?-1:1);
  return {autos:[...autos.values()],pflege:['Wasch dein Auto am besten von Hand, mit einem weichen Tuch und mildem Shampoo.','Vogelkot, Insekten und Baumharz bitte bald entfernen.','Keine scharfen Reiniger und keine rauen Schwämme auf dem Lack.'],einwilligung:await einwilligung(env,email),anfragen:await anfragen(env,email)};
}
/** Datenauszug: was der Kunde angegeben hat und was zu seinen Aufträgen gehört. Keine internen Notizen, keine fremden Daten. */
async function auszug(env,email,orders){
  const felder=['name','company','phone','email','address','city','vehicle','vehicleMake','vehicleModel','vehicleClass','plate','package','extras','note','desiredDate','amountCents'];
  return {erstellt:jetzt(),email,auftraege:await Promise.all(orders.map(async order=>({nummer:order.wg,status:order.status,angaben:Object.fromEntries(felder.filter(feld=>order.source?.[feld]!==undefined&&order.source[feld]!=='').map(feld=>[feld,order.source[feld]])),
    termin:order.appointment?{start:order.appointment.start,ende:order.appointment.end}:null,angebot:order.status==='Preise prüfen'||!order.offer?null:{summeCent:order.offer.totalCents??null,positionen:(order.offer.lines??[]).map(line=>({titel:line.title,cent:line.amountCents}))},
    nachrichten:(await env.DB.prepare('SELECT m.sender,m.body,m.created_at FROM chat_messages m JOIN chat_threads t ON t.id=m.thread_id WHERE t.order_id=? ORDER BY m.id').bind(order.id).all()).results.map(row=>({von:row.sender==='customer'?'dir':'White-Gloss',text:row.body,zeit:row.created_at})),
    fotos:(await env.DB.prepare('SELECT name,description FROM order_media WHERE order_id=? AND shared=1').bind(order.id).all()).results}))),
    einwilligungen:(await env.DB.prepare('SELECT art,erteilt,wortlaut,zeit FROM kz_einwilligungen WHERE kunde=? ORDER BY id').bind(email).all()).results.map(row=>({...row,erteilt:row.erteilt===1})),datenanfragen:await anfragen(env,email),hinweis:'Rechnungen und unterschriebene Dokumente findest du als PDF im Kundenportal. Eine vollständige Auskunft kannst du dort anfordern.'};
}
/** Garantie bestätigt nur Lars, nur für Ceramic High End und nur mit dem veröffentlichten Wortlaut. */
export async function bestaetigeGarantie(env,order,{beginn}){
  const {angebot}=await geltendesAngebot(env),paket=angebot.pakete.find(item=>item.id==='high_end');
  need(paketVon(order)==='high_end'&&['Erledigt','Bezahlt'].includes(order.status),'Garantie gibt es nur für einen fertigen Auftrag mit Ceramic High End.',409);
  need(paket?.garantie,'Für das Paket ist kein Garantietext veröffentlicht.',409);
  need(typeof beginn==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(beginn)&&new Date(beginn).toISOString().slice(0,10)===beginn&&beginn<=jetzt().slice(0,10),'Bitte den Tag der Rückgabe eintragen.');
  const jahre=Number(/^(\d+) Jahre? Garantie/.exec(paket.garantie)?.[1]);need(jahre>=1&&jahre<=10,'Die Garantiezeit steht nicht eindeutig im veröffentlichten Text.',409);
  const plus=n=>{const tag=new Date(beginn+'T12:00:00Z');tag.setUTCFullYear(tag.getUTCFullYear()+n);return tag.toISOString().slice(0,10);};
  const result=await env.DB.prepare('INSERT INTO kz_garantien(order_id,paket,beginn,ende,text,kontrollen,bestaetigt_am) VALUES(?,?,?,?,?,?,?) ON CONFLICT(order_id) DO NOTHING').bind(order.id,paket.titel,beginn,plus(jahre),paket.garantie,JSON.stringify(Array.from({length:jahre},(_,i)=>plus(i+1))),jetzt()).run();
  need(result.meta.changes===1,'Die Garantie ist schon eingetragen.',409);await protokoll(env,'betreiber','Garantie bestätigt',order.id,{beginn}).run();
}
export async function erledigeDatenanfrage(env,{id,notiz=''}){
  const result=await env.DB.prepare("UPDATE kz_datenanfragen SET status='erledigt',notiz=?,erledigt_am=? WHERE id=? AND status='offen'").bind(String(notiz).trim().slice(0,300),jetzt(),String(id)).run();
  need(result.meta.changes===1,'Diese Anfrage ist schon erledigt.',409);await protokoll(env,'betreiber','Datenanfrage erledigt',String(id)).run();
}
