import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import {AppError,need} from '../src/domain.mjs';
import {configuration,createOrder,getOrder} from '../src/worker.mjs';
import {applyBausteinNames,inspectWebsiteSource,websiteInboxSnapshot} from '../src/website-intake.mjs';
import {ensureWebsiteReceipt,deliverWebsiteReceipts,receiptStatus} from './website-receipts.mjs';

const SERVICES=['Fahrzeugaufbereitung','Dellenentfernung','Smart Repair','Lackierarbeiten','Felgenreparatur','Brandlochreparatur','Beratung / noch unsicher'];
const digest=value=>createHash('sha256').update(value).digest();
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
function checkedInquiry(row){
 need(row&&typeof row==='object'&&!Array.isArray(row),'Anfragedaten fehlen.');
 need(row.intake_version===1,'Anfrageversion fehlt.');
 const entry=inspectWebsiteSource(row);need(entry.valid,entry.errors.join(' '));
 const source=entry.source;
 need(source.name.length>=2&&source.name.length<=120,'Name ist ungültig.');
 need(typeof row.email==='string'&&row.email.length<=160&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(source.email),'E-Mail-Adresse ist ungültig.');
 need(typeof row.note==='string'&&row.note.length<=2600,'Beschreibung ist zu lang.');
 need(!source.phone||source.phone.length>=6&&/^\+?[\d ()/.-]+$/.test(source.phone),'Telefonnummer ist ungültig.');
 need(Array.isArray(row.requested_services)&&row.requested_services.length<=7&&row.requested_services.every(value=>SERVICES.includes(value))&&new Set(row.requested_services).size===row.requested_services.length,'Leistungsauswahl ist ungültig.');
 need(typeof row.pickup_requested==='boolean','Abholwunsch ist ungültig.');
 // Etappe 4: Testanfragen gibt es nur aus dem Konfigurator. Ohne test ist es eine echte Anfrage (Livegang 22.12.2026):
 // gleicher Weg wie jede Webseiten-Anfrage mit WG-Nummer, Postfach, Betreiber-Mail und Eingangsbestätigung.
 const test=Object.hasOwn(row,'test');
 if(test)need(row.test===true&&source.requestKind==='konfigurator','Testanfragen gibt es nur aus dem Konfigurator.');
 need(['booking','rundum-service','photo-inquiry','service-inquiry','dent','condition','konfigurator'].includes(source.requestKind),'Anfrageart ist ungültig.');
 if(source.requestKind==='rundum-service')need(source.package==='rundum-service'&&source.requestedServices.length>0&&source.vehicleMake.length>0&&source.vehicleModel.length>0&&source.note.length>0&&source.amountCents===0&&source.pickupCents===0,'Rundum-Service-Angaben sind unvollständig.');
 if(source.desiredDate){
   const day=source.desiredDate;
   need(/^\d{4}-\d{2}-\d{2}$/.test(day)&&day>=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(new Date())&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day,'Bitte wähle einen Wunschtag ab heute.');
 }
 source.timeWindow='';
 return entry;
}
// Etappe 4: Testanfrage als synthetischer Auftrag (TEST-Nummer): keine Mail, kein Website-Postfach, keine echten Kontaktdaten.
// Eigener Schlüsselraum „test:<id>“ in website_intakes, damit echte Website-Nummern nie belegt werden.
function testSource(source){
 // Auch die Rohdaten (source.raw) ohne Kontaktdaten. Eigene synthetische Adresse je Testanfrage, damit die
 // Kundenansicht im Testbereich nur diesen Testauftrag zeigt.
 const raw={...(source.raw&&typeof source.raw==='object'?source.raw:{})};
 for(const key of ['email','phone','telefon','address','pickup_address','customer_name','name'])delete raw[key];
 // Fester Name: Der eingegebene Name kann echt sein und gehört nicht in einen Testauftrag.
 return {...source,name:'TEST · Konfigurator-Anfrage',email:'test-'+String(source.id).replace(/[^0-9A-Za-z]/g,'').slice(0,40)+'@example.invalid',phone:'',address:'',reviewConsent:false,raw};
}
async function handleTestIntake(env,source){
 const fingerprint=digest(JSON.stringify(websiteInboxSnapshot(source))).toString('hex'),key='test:'+source.id;
 const reply=order=>json({saved:true,test:true,reference:order.wg,emailStatus:'not_configured'});
 const known=async()=>{
  const previous=await env.DB.prepare('SELECT order_id,fingerprint FROM website_intakes WHERE website_id=?').bind(key).first();
  if(!previous)return null;
  need(previous.fingerprint===fingerprint,'Diese Test-ID wurde mit anderen Angaben verwendet.',409);
  return reply(await getOrder(env,previous.order_id));
 };
 const saved=await known();if(saved)return saved;
 const id=randomUUID();
 // Zuordnung im selben Schritt wie der Auftrag: Eine gleichzeitige Wiederholung scheitert hier ganz, statt einen zweiten Testauftrag anzulegen.
 const link=env.DB.prepare('INSERT INTO website_intakes(website_id,order_id,fingerprint,created_at) VALUES(?,?,?,?)').bind(key,id,fingerprint,new Date().toISOString());
 try{return reply(await createOrder(env,testSource(source),true,{id,action:'Testanfrage aus dem Konfigurator',extra:[link]}));}
 catch(error){const winner=await known();if(winner)return winner;throw error;}
}
export async function handleWebsiteIntake(env,request){
 if(request.method!=='POST')return json({error:'Nur POST erlaubt.'},405);
 // A browser has no reason to know the server-only bearer credential.
 if(request.headers.has('origin')||request.headers.has('sec-fetch-site'))return json({error:'Nur Serverzugriff erlaubt.'},403);
 const config=await configuration(env,['hubKey']),expected=String(config.hubKey??''),match=/^Bearer[ \t]+(\S+)[ \t]*$/i.exec(request.headers.get('authorization')??'');
 if(expected.length<32)return json({error:'Website-Verbindung ist nicht konfiguriert.'},503);
 if(!match||!timingSafeEqual(digest(expected),digest(match[1])))return json({error:'Website-Zugang ungültig.'},401);
 need(request.headers.get('content-type')?.startsWith('application/json'),'JSON-Eingabe erforderlich.',415);
 need(Number(request.headers.get('content-length')??0)<=16000,'Anfrage zu groß.',413);
 const raw=await request.text();need(raw.length<=16000,'Anfrage zu groß.',413);
 let input;try{input=JSON.parse(raw);}catch{throw new AppError('Ungültige Eingabe.');}
 const entry=applyBausteinNames(checkedInquiry(input?.inquiry),(await env.publishedPrices?.())?.namen),source=entry.source,snapshot=websiteInboxSnapshot(source),fingerprint=digest(JSON.stringify(snapshot)).toString('hex');
 if(input.inquiry.test===true)return await handleTestIntake(env,source);
 let row=await env.DB.prepare('SELECT id,data FROM orders WHERE website_id=?').bind(source.id).first(),created=false;
 const previous=await env.DB.prepare('SELECT fingerprint FROM website_intakes WHERE website_id=?').bind(source.id).first();
 if(previous)need(previous.fingerprint===fingerprint,'Diese Website-ID wurde mit anderen Angaben verwendet.',409);
 if(row&&!previous)need(JSON.stringify(websiteInboxSnapshot(JSON.parse(row.data).source))===JSON.stringify(snapshot),'Diese Website-ID gehört zu einer anderen gespeicherten Anfrage.',409);
 if(!row){
  try{const order=await createOrder(env,source,false,{notifyInquiry:true});row={id:order.id,data:JSON.stringify(order)};created=true;}
  catch(error){row=await env.DB.prepare('SELECT id,data FROM orders WHERE website_id=?').bind(source.id).first();if(!row)throw error;need(JSON.stringify(websiteInboxSnapshot(JSON.parse(row.data).source))===JSON.stringify(snapshot),'Diese Website-ID wurde gleichzeitig mit anderen Angaben verwendet.',409);}
 }
 const order=await getOrder(env,row.id),at=new Date().toISOString();
 await env.DB.batch([
  env.DB.prepare('INSERT OR IGNORE INTO website_intakes(website_id,order_id,fingerprint,created_at) VALUES(?,?,?,?)').bind(source.id,order.id,fingerprint,at),
  env.DB.prepare("INSERT INTO website_inbox(website_id,source,validation,errors,first_seen_at,last_checked_at,order_id) VALUES(?,?,'ready','[]',?,?,?) ON CONFLICT(website_id) DO UPDATE SET order_id=excluded.order_id,last_checked_at=excluded.last_checked_at").bind(source.id,JSON.stringify(snapshot),at,at,order.id)
 ]);
 // Everything before this point is persisted. Mail/provider failure never turns
 // the successful stored intake into an apparent failed booking.
 const ownerDelivery=env.deliverInquiry?.(order.id).catch(()=>null);
 let emailStatus='queued';
 try{await ensureWebsiteReceipt(env,order);await deliverWebsiteReceipts(env,Date.now(),order.id);emailStatus=await receiptStatus(env,order.id);}catch{emailStatus='failed';}
 await ownerDelivery;
 if(created)await env.operations?.ownerActivity?.(env,'website',{orderId:order.id}).catch(()=>null);
 return json({saved:true,reference:order.wg,emailStatus});
}
