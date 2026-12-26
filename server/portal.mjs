import {stripCustomerPhoto} from './kundenfoto-metadaten.mjs';
import {orderBalance} from '../src/order-billing.mjs';
// Kundenportal „Mein White Gloss“: Der Kunde meldet sich mit E-Mail-Adresse und Passwort an
// (bestehende Link-/PIN-Zugänge bleiben erhalten) und sieht eigene Aufträge: Status, Termin, Leistungen,
// unterschriebene Dokumente als PDF, offene Unterschriften, Rechnung, Chat mit Fotos und den
// Bewertungslink. Zusatzleistungen und Terminänderungen sind Anfragen: Erst der Betreiber
// übernimmt sie, gebucht wird über ein Ersatzangebot, das der Kunde selbst unterschreibt.
// Es werden keine Kundendaten gelöscht und keine E-Mails automatisch an Kunden versendet.
import {randomUUID} from 'node:crypto';
import {AppError,need,transition,text,appointmentSnapshot,protocolValid,amendmentReasons} from '../src/domain.mjs';
import {getOrder,saveOrder,settings,readServicePrices,documentLinkUpdate,storeDataSignature} from '../src/worker.mjs';
import {packages,findPackage,extras,catalogPrice,vehicleClasses,extraIncluded,catalogIdFor,followCatalog,unroundedCents,extrasEstimate,sameAreaCents,sameAreaNote,extraLineDescription} from '../src/catalog.mjs';
import {pricingState,needsPickup,linePriceLabel} from '../src/assessment.mjs';
const mitGrund=amendment=>amendment&&{...amendment,reason:amendmentReasons[amendment.category]??''};
import {schluesselWege,vorabUnterschrift,freigegebenePunkte,partnerleistungGewuenscht,tankHinweis} from '../src/protokoll.mjs';
import {customerBrand} from './customer-brand.mjs';
import {digest,limited} from './auth.mjs';
import {recordOperationIssue,assertRecordOperation} from '../src/record-compat.mjs';
import {isTrashedOrder} from '../src/order-trash.mjs';
import {portalChat,portalNotice,orderChatSummary} from './chat.mjs';
import {protocolDownload} from './protocol-mail.mjs';
import {invoicePDF,invoicePortalView,pdfResponse} from './qonto-billing.mjs';

export const PORTAL_PATH='/kunde';
export const PORTAL_PREFIXES=['/api/portal/'];
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const normal=value=>String(value??'').trim().toLowerCase();
const CLOSED=['Abgelehnt','Storniert','Abgelaufen'];
const EXTRA_STATES=['Preise prüfen','Angebot offen','Angenommen','Termin verbindlich','In Arbeit'];
const STEPS=['Anfrage','Angebot','Angenommen','Termin','In Arbeit','Fertig','Bezahlt'];
const STEP_OF={'Preise prüfen':0,'Angebot offen':1,'Angenommen':2,'Termin verbindlich':3,'In Arbeit':4,'Erledigt':5,'Bezahlt':6};
const STATUS_TEXT={
  'Preise prüfen':'Deine Anfrage ist eingegangen. Wir prüfen die Angaben und erstellen dein persönliches Festpreis-Angebot.',
  'Angebot offen':'Dein Angebot liegt bereit. Bitte prüfen und annehmen.',
  'Angenommen':'Vielen Dank für deinen Auftrag. Wir stimmen den Termin mit dir ab.',
  'Termin verbindlich':'Dein Termin ist verbindlich eingeplant.',
  'In Arbeit':'Dein Fahrzeug ist bei uns in Arbeit.',
  'Erledigt':'Dein Fahrzeug ist fertig. Vielen Dank für dein Vertrauen!',
  'Bezahlt':'Der Auftrag ist abgeschlossen. Vielen Dank!',
  'Abgelehnt':'Diese Anfrage konnten wir leider nicht annehmen.',
  'Storniert':'Dieser Auftrag wurde storniert.',
  'Abgelaufen':'Das Angebot ist abgelaufen. Melde dich gerne für ein neues Angebot.'
};
const DOCUMENT_LABEL={acceptance:'Auftragsbestätigung mit deiner Unterschrift',intake:'Annahmeprotokoll (Fahrzeugzustand bei Übergabe)',return:'Rückgabeprotokoll'};
const SIGN_LABEL={offer:'Ergänztes Angebot prüfen und unterschreiben',intake:'Annahmeprotokoll prüfen und unterschreiben',return:'Rückgabeprotokoll prüfen und unterschreiben'};

export async function portalSchema(env){
  await env.DB.batch([
    "CREATE TABLE IF NOT EXISTS portal_requests(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('extras','termin')),data TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'offen' CHECK(status IN ('offen','übernommen','erledigt','abgelehnt')),created_at TEXT NOT NULL,decided_at TEXT)",
    'CREATE TABLE IF NOT EXISTS portal_rsvps(order_id TEXT NOT NULL,snapshot TEXT NOT NULL,at TEXT NOT NULL,PRIMARY KEY(order_id,snapshot))',
    'CREATE TABLE IF NOT EXISTS portal_links(hash TEXT PRIMARY KEY,order_id TEXT NOT NULL,email TEXT NOT NULL,expires INTEGER NOT NULL,opened INTEGER)',
    'CREATE TABLE IF NOT EXISTS customer_portal_invites(request_id TEXT PRIMARY KEY,customer_id TEXT NOT NULL,email TEXT NOT NULL,hash TEXT NOT NULL UNIQUE,expires INTEGER NOT NULL,opened INTEGER,state TEXT NOT NULL,provider_id TEXT)',
    'CREATE INDEX IF NOT EXISTS portal_links_order ON portal_links(order_id,opened)',
    'CREATE TABLE IF NOT EXISTS portal_ratings(order_id TEXT PRIMARY KEY,stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5),at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS portal_feedback(order_id TEXT PRIMARY KEY,task_id TEXT UNIQUE NOT NULL,stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 3),at TEXT NOT NULL)',
    'CREATE INDEX IF NOT EXISTS portal_requests_order ON portal_requests(order_id,created_at)',
    "CREATE TRIGGER IF NOT EXISTS no_portal_request_delete BEFORE DELETE ON portal_requests BEGIN SELECT RAISE(ABORT,'Kundenwünsche werden nicht gelöscht'); END",
    "CREATE TABLE IF NOT EXISTS portal_change_requests(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,data TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'offen' CHECK(status IN ('offen','erledigt','abgelehnt')),created_at TEXT NOT NULL,decided_at TEXT)",
    'CREATE INDEX IF NOT EXISTS portal_change_requests_order ON portal_change_requests(order_id,created_at)',
    "CREATE TRIGGER IF NOT EXISTS no_portal_change_request_delete BEFORE DELETE ON portal_change_requests BEGIN SELECT RAISE(ABORT,'Kundenwünsche werden nicht gelöscht'); END"
  ].map(sql=>env.DB.prepare(sql)));
}

// Aufträge, die zu einer Kunden-E-Mail gehören (ohne Testdaten und ohne Papierkorb).
export async function customerOrders(env,email,synthetic=false){
  const rows=(await env.DB.prepare("SELECT id,wg,status,data,version FROM orders WHERE synthetic=? AND lower(trim(json_extract(data,'$.source.email')))=? ORDER BY updated_at DESC").bind(synthetic?1:0,String(email).trim().toLowerCase()).all()).results;
  // Match getOrder's canonical SQL metadata: the initial JSON does not contain wg,
  // and stale JSON identity must never select another inquiry's related records.
  return rows.map(row=>({...JSON.parse(row.data),id:row.id,wg:row.wg,version:row.version,status:row.status})).filter(o=>!isTrashedOrder(o));
}
async function owned(env,identity,orderId,isOwner){
  need(UUID.test(orderId??''),'Auftrag nicht gefunden.',404);
  const o=await getOrder(env,orderId);
  need(!isTrashedOrder(o),'Auftrag nicht gefunden.',404);
  need(isOwner||(!o.synthetic&&normal(o.source?.email)&&normal(o.source.email)===normal(identity)),'Dieser Auftrag gehört zu einem anderen Kundenkonto.',403);
  return o;
}
async function validLink(env,table,token,orderId){
  if(!/^[a-f0-9]{64}$/.test(token??''))return false;
  const row=await env.DB.prepare('SELECT expires_at FROM '+table+' WHERE hash=? AND order_id=? AND revoked=0').bind(digest(token),orderId).first();
  return Boolean(row&&Date.parse(row.expires_at)>Date.now());
}
function classOf(o){return vehicleClasses.find(c=>c.id===o.source?.classId)??vehicleClasses.find(c=>c.label===o.source?.vehicleClass)??null;}
function packageOf(o){return o.source?.packageId??(o.offer??o.assessment)?.lines?.find(l=>l.kind==='package')?.catalogId??findPackage(o.source?.package)?.id??'';}
// Bereits enthaltene oder schon angefragte Zusatzleistungen werden nicht erneut angeboten. Die Anfrage nennt sie mit Kennungen der
// Webseite oder des Konfigurators (raw.extra_ids), das Angebot mit Katalogkennungen.
function bookedExtras(o){
  const ids=new Set(o.source?.extraIds??[]),wanted=o.source?.raw?.extra_ids;
  for(const id of Array.isArray(wanted)?wanted:[]){const known=catalogIdFor('extras',id);if(known)ids.add(known);}
  for(const doc of [o.offer,o.assessment,o.pending?.offer?.content])for(const l of doc?.lines??[])if(l.kind==='extra'&&l.catalogId)ids.add(l.catalogId);
  return ids;
}
// Womit das Portal den Aufpreis schätzt (extrasEstimate). Nur Zahlen aus dem Angebot, das der Kunde sieht; ohne Angebot kein Gesamtpreis.
function extrasBase(o,prices,rules){
  const offer=offerView(o)?o.offer:null,lines=offer?.lines??[],state=pricingState(o.source??{},lines),totalCents=Number.isSafeInteger(offer?.totalCents)?offer.totalCents:null;
  const unrounded=totalCents===null?null:unroundedCents(state,prices,rules),catalogCents=lines.reduce((sum,l)=>sum+(['package','extra'].includes(l.kind)?l.amountCents:0),0);
  return {totalCents,areaCents:sameAreaCents(lines,bookedExtras(o),prices),unroundedCents:unrounded,otherCents:unrounded===null?0:totalCents-catalogCents};
}
// requested: Extras aus offenen oder übernommenen Kundenwünschen werden nicht erneut angeboten.
export function availableExtras(o,requested=new Set(),prices=null,rules=null){
  if(!EXTRA_STATES.includes(o.status))return [];
  const pack=packageOf(o),booked=bookedExtras(o);for(const id of requested)booked.add(id);
  return extras.filter(e=>e.requestable&&!booked.has(e.id)&&!extraIncluded(pack,e.id,rules)).map(e=>({id:e.id,name:e.name,hint:e.hint,group:e.group,inspect:e.inspect===true,priceCents:catalogPrice(e,prices)}));
}
// Auswahl und Schätzgrundlage gehören zusammen: Beide rechnen mit denselben geltenden Preisen.
async function tenantExtras(env,o,requests,config){
  const requested=requestedExtras(requests),prefs=config.miraSkills??{},{prices,rules}=await readServicePrices(env);
  if((prefs.profile??'automotive')==='automotive'&&!prefs.options?.length)return {extras:availableExtras(o,requested,prices,rules),extrasBase:extrasBase(o,prices,rules)};
  if(!EXTRA_STATES.includes(o.status))return {extras:[],extrasBase:null};
  const booked=bookedExtras(o),offer=offerView(o);
  return {extras:(prefs.options??[]).filter(opt=>(!opt.service||opt.service===(o.source.bookingServiceId??o.source.packageId))&&!requested.has(opt.id)&&!booked.has(opt.id))
    .map(opt=>({id:opt.id,name:opt.title,hint:'',group:'Zusatzleistungen',inspect:false,priceCents:opt.amountCents})),
    extrasBase:{totalCents:offer?.totalCents??null,areaCents:0,unroundedCents:null,otherCents:0}};
}
function requestedExtras(requests){return new Set(requests.filter(r=>r.kind==='extras'&&['offen','übernommen'].includes(r.status)).flatMap(r=>(r.extras??[]).map(e=>e.id)));}
async function requestsOf(env,orderId){
  const rows=(await env.DB.prepare("SELECT * FROM (SELECT id,kind,data,status,created_at,decided_at FROM portal_requests WHERE order_id=? UNION ALL SELECT id,'details' AS kind,data,status,created_at,decided_at FROM portal_change_requests WHERE order_id=?) ORDER BY created_at DESC LIMIT 50").bind(orderId,orderId).all()).results;
  return rows.map(r=>({id:r.id,kind:r.kind,status:r.status,createdAt:r.created_at,decidedAt:r.decided_at,...JSON.parse(r.data)}));
}
function offerView(o){
  const doc=['Preise prüfen'].includes(o.status)?null:o.offer;if(!doc)return null;
  return {lines:(doc.lines??[]).map(l=>({title:l.title,description:l.description??'',amountCents:l.amountCents,...(l.amountCents?{}:{priceLabel:linePriceLabel(l,()=>'0 €')})})),services:doc.lines?.length?'':doc.services??'',totalCents:doc.totalCents??null,signed:Boolean(o.acceptance)};
}
const RESCHEDULE=['Preise prüfen','Angebot offen','Angenommen','Termin verbindlich'];
// Nur noch nicht verbindliche Termine werden vom Kunden bestätigt; ältere verbindliche Termine bleiben es.
const CONFIRMABLE=['Preise prüfen','Angebot offen','Angenommen'];
function handoverPlan(input){
  const mode=input?.mode==='contactless'?'contactless':'present',plan={mode,keyMethod:'',keyLocation:'',recipientName:'',recipientContact:text(input?.recipientContact,180),handoverNote:text(input?.handoverNote,1000),operatorOnlyProtocol:mode==='contactless'&&input?.operatorOnlyProtocol===true};
  if(mode==='contactless'){
    plan.keyMethod=String(input?.keyMethod??'');need(Object.hasOwn(schluesselWege,plan.keyMethod),'Bitte die Art der Schlüsselübergabe auswählen.');
    plan.keyLocation=text(input?.keyLocation,600);need(plan.keyLocation.length>=3,'Bitte den Ort der Schlüsselübergabe oder Schlüsselablage genau angeben.');
    plan.recipientName=text(input?.recipientName,180);if(plan.keyMethod==='person')need(plan.recipientName.length>=3,'Bitte die Person für die Schlüsselübergabe benennen.');
  }
  return plan;
}
const handoverSnapshot=(o,kind)=>({wg:o.wg,kind,appointment:appointmentSnapshot(o)});
const handoverHash=(o,kind)=>digest(JSON.stringify(handoverSnapshot(o,kind)));
const protokollFertig=(o,kind)=>Boolean(o[kind]?.customerSignature||o[kind]?.operatorSignature||o.pending?.[kind]?.content?.operatorSignature);
// `punkte` sind die von Lars freigegebenen Bestätigungspunkte für die kontaktlose Übergabe, sonst null.
function handoverView(o,kind,punkte){const plan=o.handover?.[kind];return {kind,...handoverPlan(plan),signed:Boolean(plan?.signature),signedAt:plan?.at??null,ready:Boolean(vorabUnterschrift(o,kind)),snapshotHash:handoverHash(o,kind),punkte:punkte??null,locked:protokollFertig(o,kind)};}
// Fahrzeugdaten und bekannte Schäden, die der Kunde vor der Abgabe selbst einträgt. Offen, bis das Annahmeprotokoll unterschrieben ist.
const VORAB_STATES=['Preise prüfen','Angebot offen','Angenommen','Termin verbindlich'];
function vorabView(o){
  const v=o.vorab,offen=VORAB_STATES.includes(o.status)&&!protokollFertig(o,'intake'),holen=needsPickup(o)||o.appointment?.delivery==='Abholung';
  if(!v&&!offen)return null;
  return {offen,at:v?.at??null,plate:v?.plate??o.source?.plate??'',mileage:v?.mileage??null,keys:v?.keys??null,fuel:v?.fuel??null,damages:v?.damages??[],note:v?.note??'',tank:holen||partnerleistungGewuenscht(o)?tankHinweis(partnerleistungGewuenscht(o)):''};
}
// Only public inquiry fields cross into the customer projection; never the raw source.
function rundumInquiry(source){
  if(source?.requestKind!=='rundum-service')return {};
  const services=Array.isArray(source.requestedServices)?source.requestedServices:[];
  const clean=value=>typeof value==='string'?text(value,80):'';
  return {requestKind:'rundum-service',requestedServices:[...new Set(services.filter(value=>typeof value==='string').map(clean).filter(Boolean))].slice(0,7),pickupRequested:source.pickupRequested===true,vehicleMake:clean(source.vehicleMake),vehicleModel:clean(source.vehicleModel)};
}
async function portalOrder(env,o,config,preview){
  const restricted=recordOperationIssue(o,'customer-document');
  // Gesperrte Akten: nur die Kopfzeile, keine Inhalte (wie bei Angebots-, Rechnungs- und Chatlinks).
  if(restricted)return {id:o.id,wg:o.wg,status:o.status,statusText:'Dieser Vorgang ist derzeit gesperrt. Bitte kontaktiere uns telefonisch oder per E-Mail.',step:null,steps:STEPS,closed:true,restricted:true,vehicle:o.source?.vehicle??'',plate:'',package:'',createdAt:null,appointment:null,offer:null,todo:[],documents:[],invoice:null,extras:[],requests:[],review:null,canReschedule:false};
  /** @type {{kind:string,label:string,at:string|null,signed:boolean|null,url:string}[]} */
  const documents=[];const pdf=kind=>'/api/portal/o/'+o.id+'/pdf/'+kind;
  if(o.acceptance)documents.push({kind:'acceptance',label:o.acceptance.signature?DOCUMENT_LABEL.acceptance:'Auftragsbestätigung ohne Kundenunterschrift',at:o.acceptance.at??null,signed:Boolean(o.acceptance.signature),url:pdf('acceptance')});
  for(const kind of ['intake','return'])if(o[kind])documents.push({kind,label:DOCUMENT_LABEL[kind],at:o[kind].signedAt??o[kind].at??o[kind].savedAt??null,signed:Boolean(o[kind].customerSignature),url:pdf(kind)});
  const todo=[],openOffer=o.status==='Angebot offen'&&!o.acceptance&&await validLink(env,'offer_tokens',o.offerToken,o.id),punkte=freigegebenePunkte(config.protocolPoints,'kontaktlos'),handover={intake:handoverView(o,'intake',punkte),return:handoverView(o,'return',punkte)},vorab=vorabView(o);
  {
    if(openOffer||o.acceptance&&o.offer)documents.push({kind:'offer',label:'Angebot',at:o.offer.createdAt??null,signed:null,url:pdf('offer')});
    if(openOffer)todo.push({kind:'offer-open',label:o.appointment?'Angebot & Termin prüfen und unterschreiben':'Angebot prüfen und annehmen',url:'/angebot/'+o.offerToken});
    else if(o.status==='Angebot offen'&&!o.acceptance)todo.push({kind:'offer-expired',label:'Dein Angebotslink ist abgelaufen. Bitte schreibe uns – wir senden dir einen neuen.',url:null});
    if(!openOffer&&o.appointment&&!o.appointment.confirmation&&CONFIRMABLE.includes(o.status))todo.push({kind:'confirm-appointment',label:'Termin bestätigen und unterschreiben',anchor:'termin-'+o.id});
    if(vorab?.offen&&!vorab.at&&['Angenommen','Termin verbindlich'].includes(o.status))todo.push({kind:'vehicle-data',optional:true,label:'Fahrzeugdaten und bekannte Schäden eintragen',anchor:'fahrzeugdaten-'+o.id});
    if(o.appointment?.delivery==='Abholung'&&!handover.intake.signed&&!handover.intake.locked&&!CLOSED.includes(o.status))todo.push({kind:'handover-intake',label:'Übergabe und Schlüssel für die Abholung festlegen',anchor:'uebergabe-'+o.id});
    if(o.status==='In Arbeit'&&!handover.return.signed&&!handover.return.locked)todo.push({kind:'handover-return',label:'Rückgabe und Schlüsselübergabe festlegen',anchor:'uebergabe-'+o.id});
    for(const kind of ['offer','intake','return']){const pending=o.pending?.[kind];if(pending&&(pending.content?.customerAbsent!==true||pending.releasedAt))todo.push({kind:'sign-'+kind,document:kind,label:pending.content?.amendment?'Nachtrag freigeben':SIGN_LABEL[kind],action:'/api/portal/o/'+o.id+'/sign/'+kind});}
  }
  let invoice=null;
  if(o.invoice?.provider==='qonto'&&o.invoice.number&&!o.synthetic){try{const view=invoicePortalView(o,preview);invoice={...view.invoice,lines:view.lines,payment:view.payment,payUrl:view.payUrl,paypalUrl:view.paypalUrl,vat:view.vat,pdfUrl:'/api/portal/o/'+o.id+'/rechnung.pdf'};}catch{invoice=null;}}
  const supplementaryInvoices=[];
  if(!o.synthetic)for(const record of o.supplementaryInvoices??[]){
    if(record.provider!=='qonto')continue;
    const view=invoicePortalView(o,preview,record);
    supplementaryInvoices.push({...view.invoice,lines:view.lines,payment:view.payment,payUrl:view.payUrl,vat:view.vat,
      pdfUrl:'/api/portal/o/'+o.id+'/rechnung/'+record.id+'.pdf'});
  }
  const billing=supplementaryInvoices.length?orderBalance(o):null;
  const a=o.appointment&&!CLOSED.includes(o.status)?{start:o.appointment.start,end:o.appointment.end,duration:o.appointment.duration??null,delivery:o.appointment.delivery??'',location:o.appointment.location??'',workDays:o.appointment.workDays??null,curingNote:o.appointment.curing?.note??'',
    confirmed:Boolean(o.appointment.confirmation)||!CONFIRMABLE.includes(o.status),confirmedAt:o.appointment.confirmation?.at??null,confirmedHow:o.appointment.confirmation?.mode??null,
    // Der Kunde unterschreibt genau diesen Stand; der Server prüft den Hash beim Absenden.
    snapshotHash:digest(JSON.stringify(appointmentSnapshot(o))),canConfirm:!openOffer&&!o.appointment.confirmation&&CONFIRMABLE.includes(o.status)}:null;
  if(a)a.attending=Boolean(await env.DB.prepare('SELECT 1 FROM portal_rsvps WHERE order_id=? AND snapshot=?').bind(o.id,a.snapshotHash).first());
  const done=['Erledigt','Bezahlt'].includes(o.status),rundum=rundumInquiry(o.source);
  return {
    id:o.id,wg:o.wg,status:o.status,statusText:o.status==='Angenommen'&&o.appointment&&!o.appointment.confirmation?'Dein Termin ist vorgeschlagen. Bitte bestätige ihn mit deiner Unterschrift.':o.status==='Preise prüfen'&&rundum.requestKind?'Deine Rundum-Service-Anfrage ist eingegangen. Nach Begutachtung und Abstimmung mit unseren Partnerbetrieben erhältst du ein individuelles Angebot.':STATUS_TEXT[o.status]??o.status,step:STEP_OF[o.status]??null,steps:STEPS,closed:CLOSED.includes(o.status),restricted:false,canReschedule:Boolean(a)&&RESCHEDULE.includes(o.status),
    createdAt:o.createdAt??null,vehicle:o.source?.vehicle??'',plate:o.source?.plate??'',package:o.source?.requestKind==='rundum-service'?'Rundum-Service':packages.find(p=>p.id===packageOf(o))?.name??o.source?.package??'',vehicleClass:classOf(o)?.label??o.source?.vehicleClass??'',
    desiredDate:o.source?.desiredDate??'',delivery:o.source?.delivery??'',appointment:a,amendment:mitGrund(o.pending?.offer?.content?.amendment??o.offer?.amendment??null),amendmentPending:Boolean(o.pending?.offer?.content?.amendment),offer:offerView(o),todo,documents,invoice,supplementaryInvoices,billing,handover,vorab,
    inquiry:{...rundum,name:o.source?.name??'',phone:o.source?.phone??'',vehicle:o.source?.vehicle??'',plate:o.source?.plate??'',vehicleClass:classOf(o)?.label??o.source?.vehicleClass??'',package:o.source?.requestKind==='rundum-service'?'Rundum-Service':packages.find(p=>p.id===packageOf(o))?.name??o.source?.package??'',desiredDate:o.source?.desiredDate??'',timeWindow:o.source?.timeWindow??'',delivery:o.source?.delivery??'',address:[o.source?.address,o.source?.city].filter(Boolean).join(', '),note:o.source?.note??''},
    ...await (async()=>{const requests=await requestsOf(env,o.id);return {...await tenantExtras(env,o,requests,config),requests};})(),
    review:done&&/^https:\/\//.test(config.reviewUrl??'')?config.reviewUrl:null
  };
}
async function readJSON(request,max=8000){
  need(request.headers.get('origin')===new URL(request.url).origin,'Ungültiger Ursprung.',403);
  need(request.headers.get('content-type')?.startsWith('application/json'),'JSON-Eingabe erforderlich.',415);
  const raw=await request.text();need(raw.length<max,'Anfrage zu groß.',413);
  try{const value=JSON.parse(raw);need(value&&typeof value==='object','Ungültige Eingabe.');return value;}catch(error){if(error instanceof AppError)throw error;throw new AppError('Ungültige Eingabe.',400);}
}
// Ganze Euro ohne „,00“, wie im Kundenportal angezeigt.
const euro=cents=>(cents/100).toLocaleString('de-DE',{minimumFractionDigits:cents%100?2:0,maximumFractionDigits:2})+' €';

// Kundenseite: /api/portal/... – der Aufrufer ist angemeldet (Kunde oder Betreiber-Vorschau).
export async function handlePortal(env,request,identity,isOwner){
  const url=new URL(request.url),path=url.pathname,now=Date.now();
  if(!path.startsWith('/api/portal/'))return null;
  const email=normal(identity),rest=path.slice('/api/portal/'.length).split('/');
  if(request.method==='GET'&&rest.length===1&&rest[0]==='me'){
    let orders,customerEmail=email,preview=false;
    if(isOwner){
      const id=url.searchParams.get('vorschau')??'';need(UUID.test(id),'Betreibervorschau: Bitte im Auftrag „Kundenportal-Vorschau“ öffnen.',400);
      const o=await getOrder(env,id);need(!isTrashedOrder(o),'Auftrag liegt im Papierkorb.',404);customerEmail=normal(o.source?.email);preview=true;
      orders=customerEmail?await customerOrders(env,customerEmail,o.synthetic):[{...o}];
      if(!orders.some(x=>x.id===o.id))orders.unshift(o);
    }else orders=await customerOrders(env,email);
    const config=await settings(env);
    const views=[];for(const o of orders)views.push(await portalOrder(env,o,config,preview));
    const name=orders.find(o=>o.source?.name)?.source.name??'';
    const initialPassword=!preview&&Boolean(await (await import('./customer-auth.mjs')).initialPasswordGrant(env,request,now));
    return json({customer:{name,email:customerEmail},preview,initialPassword,company:await customerBrand(env),orders:views});
  }
  need(rest[0]==='o'&&rest.length>=3,'Funktion nicht gefunden.',404);
  const o=await owned(env,email,rest[1],isOwner),op=rest.slice(2).join('/');
  if(request.method==='GET'){
    assertRecordOperation(o,'customer-document');
    if(op.startsWith('befundfoto/')){
      const id=op.slice('befundfoto/'.length);
      need([o.offer?.amendment,o.pending?.offer?.content?.amendment].some(a=>a?.photos.includes(id)),'Foto nicht gefunden.',404);
      const asset=await env.DB.prepare("SELECT mime FROM assets WHERE id=? AND order_id=? AND kind='photo'").bind(id,o.id).first();
      const file=asset&&await env.BUCKET.get(id);need(file,'Foto nicht verfügbar.',404);
      // B-5: Befundfotos ohne Standort- und Kameradaten an Kunden.
      return new Response(new Uint8Array(stripCustomerPhoto(file.body,asset.mime)),{headers:{...headers,'Content-Type':asset.mime}});
    }
    if(op==='termin.ics'){
      need(o.appointment&&!CLOSED.includes(o.status),'Kein aktueller Termin vorhanden.',404);
      const {appointmentCalendar}=await import('../src/calendar.mjs');
      return new Response(appointmentCalendar(o,(await customerBrand(env)).name),{headers:{...headers,'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'attachment; filename="termin.ics"'}});
    }
    if(op==='chat-summary')return json({...await orderChatSummary(env,o,'customer'),orderStatus:o.status,orderStep:STEP_OF[o.status]??null,orderStatusText:STATUS_TEXT[o.status]??o.status});
    if(op==='pdf/offer'){
      need(o.offer&&(o.acceptance||o.status==='Angebot offen'&&await validLink(env,'offer_tokens',o.offerToken,o.id)),'Angebot nicht freigegeben.',404);
      const {offerDownload}=await import('./acceptance-document.mjs');return offerDownload(o,await customerBrand(env));
    }
    if(/^pdf\/(acceptance|intake|return)$/.test(op)){
      const kind=op.slice(4);need(kind==='acceptance'?o.acceptance:o[kind],'Dieses Dokument liegt noch nicht vor.',404);
      const r=await protocolDownload(env,o.id,kind);return new Response(r.body,{headers:{...Object.fromEntries(r.headers),...headers}});
    }
    const supplement=op.match(/^rechnung\/([a-f0-9-]{36})\.pdf$/i);
    if(supplement){
      const record=!o.synthetic&&(o.supplementaryInvoices??[]).find(inv=>inv.id===supplement[1]);
      need(record?.provider==='qonto','Nachtragsrechnung nicht gefunden.',404);
      const pdf=await invoicePDF(env,{...o,invoice:record},record.id);
      need(pdf,'Qonto erstellt das Rechnungs-PDF noch.',409);
      const response=pdfResponse(pdf);return new Response(response.body,{headers:{...Object.fromEntries(response.headers),...headers}});
    }
    if(op==='rechnung.pdf'){
      need(o.invoice?.provider==='qonto'&&o.invoice.number&&!o.synthetic,'Für diesen Auftrag liegt keine Rechnung vor.',404);
      const pdf=await invoicePDF(env,o);need(pdf,'Das Rechnungs-PDF wird gerade erstellt. Bitte in einer Minute erneut versuchen.',409);
      const r=pdfResponse(pdf);return new Response(r.body,{headers:{...Object.fromEntries(r.headers),...headers}});
    }
    throw new AppError('Funktion nicht gefunden.',404);
  }
  need(request.method==='POST','Methode nicht erlaubt.',405);
  need(!isOwner,'Betreibervorschau: Aktionen führt nur der Kunde selbst aus.',403);
  assertRecordOperation(o,'customer-document');
  // Eine Unterschrift als PNG braucht mehr Platz als die übrigen Formulare.
  const input=await readJSON(request,['termin-bestaetigen','uebergabe'].includes(op)?450000:op==='fahrzeugangaben'?60000:8000);
  if(op==='chat'){
    const chat=await portalChat(env,o.id,now);
    return json(chat);
  }
  need(!await limited(env,'portal:'+email,now,30),'Zu viele Anfragen in kurzer Zeit. Bitte später erneut versuchen.',429);
  if(/^sign\/(offer|intake|return)$/.test(op)){
    const kind=op.slice(5),pending=o.pending?.[kind];need(pending,'Dieses Dokument wartet nicht mehr auf deine Unterschrift.',409);
    need(pending.content?.customerAbsent!==true||pending.releasedAt,'Der Betrieb hat dieses Protokoll noch nicht zur Kundenunterschrift freigegeben.',409);
    if(pending.token&&await validLink(env,'document_requests',pending.token,o.id))return json({url:'/dokument/'+pending.token});
    const {updated,statements}=await documentLinkUpdate(env,o,kind,undefined,'customer');
    const saved=await saveOrder(env,updated,o.version,'Kunde hat Dokument im Kundenportal zur Unterschrift geöffnet','customer',statements);
    return json({url:'/dokument/'+saved.pending[kind].token});
  }
  if(op==='uebergabe-widerruf'){
    const kind=input.kind;need(['intake','return'].includes(kind),'Unbekannte Übergabe.',404);
    need(!CLOSED.includes(o.status)&&!protokollFertig(o,kind),'Diese Übergabe ist bereits dokumentiert.',409);
    const previous=o.handover?.[kind];need(previous?.signature&&input.signedAt===previous.at,'Die Übergabeangaben wurden geändert. Bitte neu laden.',409);
    const updated=structuredClone(o);updated.handoverHistory=[...(updated.handoverHistory??[]),{...previous,kind,revokedAt:new Date(now).toISOString()}];delete updated.handover[kind];
    await saveOrder(env,updated,o.version,'Kunde hat die Vorab-Übergabeerlaubnis widerrufen','customer');
    await portalNotice(env,o.id,'Vorab-Übergabeerlaubnis widerrufen. Bitte die Übergabe neu abstimmen.',now).catch(()=>null);
    return json({ok:true,message:'Die Vorab-Erlaubnis ist widerrufen. Bitte stimme die Übergabe mit uns ab.'});
  }
  if(op==='uebergabe'){
    const kind=input.kind,plan=handoverPlan(input);need(['intake','return'].includes(kind),'Unbekannte Übergabe.',404);
    // Ohne persönlichen Kontakt gilt die Regelung nur mit der ausdrücklichen Bestätigung, dass allein der Betrieb das Protokoll ausfüllt.
    if(plan.mode==='contactless')need(plan.operatorOnlyProtocol,'Bitte bestätige, dass der Schlüssel bereitliegt und nur White Gloss das Übergabeprotokoll ausfüllt.');
    need(!CLOSED.includes(o.status)&&!protokollFertig(o,kind),'Diese Übergabe ist bereits dokumentiert und kann hier nicht mehr geändert werden.',409);
    need(input.confirmed===true,'Bitte bestätige die angezeigten Übergabeangaben.');
    const punkte=plan.mode==='contactless'?freigegebenePunkte((await settings(env)).protocolPoints,'kontaktlos'):null;
    need((punkte?.version??0)===(Number(input.punkteVersion)||0),'Die Bestätigungspunkte wurden geändert. Bitte die Seite neu laden.',409);
    const snapshotHash=handoverHash(o,kind);need(input.snapshotHash===snapshotHash,'Termin oder Übergabeangaben wurden geändert. Bitte die Seite neu laden.',409);
    if(o.handover?.[kind]?.signature&&(o.handover[kind].bestaetigung?.version??0)===(punkte?.version??0)&&JSON.stringify(handoverPlan(o.handover[kind]))===JSON.stringify(plan))return json({ok:true,message:'Diese Übergabe ist bereits unterschrieben.'});
    const operationId=randomUUID(),guard={sql:"EXISTS(SELECT 1 FROM orders WHERE id=? AND version=? AND json_extract(data,'$.operationId')=?)",params:[o.id,o.version+1,operationId]};
    const signature=await storeDataSignature(env,o.id,input.signature,'signature',guard);
    try{
      const updated=structuredClone(o),previous=updated.handover?.[kind];if(previous)updated.handoverHistory=[...(updated.handoverHistory??[]),{...previous,kind,replacedAt:new Date(now).toISOString()}];
      updated.handover={...(updated.handover??{}),[kind]:{...plan,customerName:text(input.customerName,180),signature:signature.id,snapshotHash,at:new Date(now).toISOString(),...(punkte?{bestaetigung:punkte}:{})}};updated.operationId=operationId;
      await saveOrder(env,updated,o.version,'Kunde hat '+(kind==='intake'?'Abholung':'Rückgabe')+' und Schlüsselübergabe unterschrieben','customer',[signature.statement]);
    }catch(error){const bound=await env.DB.prepare('SELECT id FROM assets WHERE id=?').bind(signature.id).first();if(!bound)await env.BUCKET.delete(signature.id);throw error;}
    await portalNotice(env,o.id,(kind==='intake'?'Abholung':'Rückgabe')+' unterschrieben: '+(plan.mode==='contactless'?'Kontaktlos – Einzelheiten ausschließlich im geschützten Auftrag':'Persönliche Übergabe'),now).catch(()=>null);
    return json({ok:true,message:'Vielen Dank! Deine Übergabeangaben sind unterschrieben gespeichert.'});
  }
  if(op==='fahrzeugangaben'){
    need(VORAB_STATES.includes(o.status)&&!protokollFertig(o,'intake'),'Das Annahmeprotokoll ist schon ausgefüllt. Schreib uns bitte eine Nachricht, wenn etwas fehlt.',409);
    // Gleiche Prüfung wie im Protokoll. Fotos lädt der Kunde unter „Dokumente & Fotos“ hoch.
    const damages=Array.isArray(input.damages)?input.damages.slice(0,60).map(d=>({area:d?.area,kind:d?.kind,size:d?.size,note:d?.note})):[];
    const valid=protocolValid({plate:input.plate,mileage:input.mileage,keys:input.keys,fuel:input.fuel,condition:input.note,damages},'intake',new Set());
    const angaben={plate:valid.plate,mileage:valid.mileage,keys:valid.keys,fuel:valid.fuel,damages:valid.damages,note:valid.condition};
    need(angaben.plate||angaben.mileage!==null||angaben.keys!==null||angaben.fuel!==null||angaben.damages.length||angaben.note,'Bitte trage mindestens eine Angabe ein.');
    const at=new Date(now).toISOString(),updated=structuredClone(o),{at:_at,...bisher}=o.vorab??{};
    if(o.vorab&&JSON.stringify(bisher)===JSON.stringify(angaben))return json({ok:true,message:'Deine Angaben sind bereits gespeichert.'});
    if(o.vorab)updated.vorabHistory=[...(o.vorabHistory??[]),{...o.vorab,replacedAt:at}].slice(-20);
    updated.vorab={...angaben,at};
    // Fehlt das Kennzeichen im Auftrag, gilt die Angabe des Kunden. Ein vorhandenes ändert nur der Betrieb.
    if(angaben.plate&&!text(o.source?.plate)){updated.sourceHistory=[...(o.sourceHistory??[]),{at,by:'Kunde',before:{plate:o.source?.plate??null}}];updated.source={...o.source,plate:angaben.plate};}
    updated.updatedAt=at;
    await saveOrder(env,updated,o.version,'Kunde hat Fahrzeugdaten und bekannte Schäden eingetragen','customer');
    await portalNotice(env,o.id,'Fahrzeugdaten vorab ausgefüllt'+(angaben.damages.length?' · '+angaben.damages.length+(angaben.damages.length===1?' bekannter Schaden':' bekannte Schäden'):' · keine Schäden eingetragen')+'. Deine Angaben stehen im Annahmeprotokoll bereit.',now).catch(()=>null);
    return json({ok:true,message:'Danke! Deine Angaben sind gespeichert. Du kannst sie bis zur Übergabe ändern.'});
  }
  if(op==='teilnahme'){
    const snapshot=digest(JSON.stringify(appointmentSnapshot(o)));
    need(o.status==='Termin verbindlich'&&o.appointment&&input.snapshotHash===snapshot,'Termin wurde geändert. Bitte neu laden.',409);
    await env.DB.prepare('INSERT OR IGNORE INTO portal_rsvps SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND version=?)').bind(o.id,snapshot,new Date(now).toISOString(),o.id,o.version).run();
    need(await env.DB.prepare('SELECT 1 FROM portal_rsvps WHERE order_id=? AND snapshot=?').bind(o.id,snapshot).first(),'Termin wurde inzwischen geändert.',409);
    return json({ok:true,message:'Danke, deine Teilnahme ist bestätigt.'});
  }
  if(op==='rating'){
    need(['Erledigt','Bezahlt'].includes(o.status),'Bewertungen sind nach Abschluss möglich.',409);
    need(Number.isInteger(input.stars)&&input.stars>=1&&input.stars<=5,'Bitte einen bis fünf Sterne auswählen.');
    await env.DB.prepare(`INSERT INTO portal_ratings(order_id,stars,at) VALUES(?,?,?)
      ON CONFLICT(order_id) DO UPDATE SET stars=excluded.stars,at=excluded.at WHERE stars<>excluded.stars`)
      .bind(o.id,input.stars,new Date(now).toISOString()).run();
    return json({ok:true});
  }
  if(op==='feedback'){
    need(['Erledigt','Bezahlt'].includes(o.status),'Feedback ist nach Abschluss möglich.',409);
    const note=text(input.note,2000),stars=input.stars;
    need(Number.isInteger(stars)&&stars>=1&&stars<=3&&note,'Bitte Bewertung und Rückmeldung angeben.');
    const at=new Date(now).toISOString(),taskId=randomUUID();
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO portal_feedback(order_id,task_id,stars,at) VALUES(?,?,?,?)').bind(o.id,taskId,stars,at),
      env.DB.prepare(`INSERT INTO mail_tasks(id,synthetic,title,body,important,order_id,created_at,updated_at)
        SELECT task_id,?,?,?,?,order_id,at,at FROM portal_feedback WHERE order_id=? AND task_id=?`).bind(Number(o.synthetic),'Kundenfeedback · '+o.wg,note,1,o.id,taskId)
    ]);
    return json({ok:true,message:'Vielen Dank. Deine Rückmeldung liegt dem Betrieb vor.'});
  }
  if(op==='extras'){
    const available=await tenantExtras(env,o,await requestsOf(env,o.id),await settings(env)),offered=new Map(available.extras.map(e=>[e.id,e]));
    const ids=[...new Set(Array.isArray(input.extraIds)?input.extraIds:[])];
    need(ids.length>0&&ids.length<=10&&ids.every(id=>offered.has(id)),'Bitte mindestens eine verfügbare Zusatzleistung auswählen.');
    const note=text(input.note,500),chosen=ids.map(id=>offered.get(id)),id=randomUUID(),at=new Date(now).toISOString();
    // Alcantara und Dachhimmel: dieselbe Fläche, nur der höhere Betrag zählt. countedCents steht nur, wenn weniger als der Einzelpreis zählt.
    const {amounts}=extrasEstimate(chosen,available.extrasBase),counted=index=>amounts[index]<chosen[index].priceCents;
    const data={extras:chosen.map((e,index)=>({id:e.id,name:e.name,priceCents:e.priceCents,inspect:e.inspect,...(counted(index)?{countedCents:amounts[index]}:{})})),note};
    await env.DB.prepare("INSERT INTO portal_requests(id,order_id,kind,data,created_at) VALUES(?,?,'extras',?,?)").bind(id,o.id,JSON.stringify(data),at).run();
    await portalNotice(env,o.id,'Zusatzleistungen über das Kundenportal angefragt (noch nicht gebucht):\n'+chosen.map((e,index)=>'• '+e.name+' – '+(amounts[index]===0&&counted(index)?'ohne Aufpreis':'ab '+euro(amounts[index]))).join('\n')+(chosen.some((_,index)=>counted(index))?'\n'+sameAreaNote:'')+(note?'\n\nHinweis: '+note:''),now).catch(()=>null);
    return json({ok:true,id,message:'Danke! Deine Anfrage ist bei uns. Wir prüfen sie und senden dir ein ergänztes Angebot zur Unterschrift hier ins Portal.'});
  }
  if(op==='termin-bestaetigen'){
    if(o.appointment&&(o.appointment.confirmation||o.status==='Termin verbindlich'))return json({ok:true,message:'Dein Termin ist bereits bestätigt.'});
    need(o.appointment&&CONFIRMABLE.includes(o.status),'Für diesen Auftrag gibt es keinen Termin zum Bestätigen.',409);
    need(input.confirmed===true,'Bitte bestätige den angezeigten Termin.');
    need(input.snapshotHash===digest(JSON.stringify(appointmentSnapshot(o))),'Der Termin wurde inzwischen geändert. Bitte die Seite neu laden und den aktuellen Termin bestätigen.',409);
    const confirmation={confirmed:true,snapshotHash:input.snapshotHash,customerName:input.customerName};
    const preview=transition(o,'confirmAppointment',{...confirmation,signature:'pruefung'},new Date(now).toISOString(),'customer');
    if(env.operations?.validateAppointment)await env.operations.validateAppointment(env,preview);
    const operationId=randomUUID(),guard={sql:"EXISTS(SELECT 1 FROM orders WHERE id=? AND version=? AND json_extract(data,'$.operationId')=?)",params:[o.id,o.version+1,operationId]};
    const signature=await storeDataSignature(env,o.id,input.signature,'signature',guard);
    try{const updated=transition(o,'confirmAppointment',{...confirmation,signature:signature.id},new Date(now).toISOString(),'customer');updated.operationId=operationId;await saveOrder(env,updated,o.version,'Kunde hat den Termin im Kundenportal bestätigt und unterschrieben','customer',[signature.statement]);}catch(error){
      const bound=await env.DB.prepare('SELECT id FROM assets WHERE id=?').bind(signature.id).first();if(!bound)await env.BUCKET.delete(signature.id);
      if(error instanceof AppError&&error.status===409){const current=await getOrder(env,o.id);if(current.appointment?.confirmation&&input.snapshotHash===digest(JSON.stringify(appointmentSnapshot(current))))return json({ok:true,message:'Dein Termin ist bereits bestätigt.'});}
      throw error;
    }
    await portalNotice(env,o.id,'Termin im Kundenportal bestätigt und unterschrieben.',now).catch(()=>null);
    return json({ok:true,message:'Vielen Dank! Dein Termin ist jetzt verbindlich bestätigt.'});
  }
  if(op==='uebergabewunsch'){
    need(!CLOSED.includes(o.status),'Dieser Auftrag ist abgeschlossen.',409);
    const choices={bring:'Ich bringe das Fahrzeug selbst',pickup:'Bitte eine Abholung abstimmen',absent:'Ich bin bei der Übergabe nicht vor Ort'};need(Object.hasOwn(choices,input.choice),'Bitte eine Übergabeart wählen.');
    const id=randomUUID(),at=new Date(now).toISOString();await env.DB.prepare('INSERT INTO portal_change_requests(id,order_id,data,created_at) VALUES(?,?,?,?)').bind(id,o.id,JSON.stringify({choice:input.choice,wish:choices[input.choice]}),at).run();
    await portalNotice(env,o.id,'Übergabewunsch (noch nicht vereinbart): '+choices[input.choice],now).catch(()=>null);
    return json({ok:true,id,message:'Wunsch übermittelt. Leistungen und Preis bleiben unverändert, bis wir eine Änderung gemeinsam vereinbaren.'});
  }
  if(op==='angaben'){
    const wish=text(input.wish,1000);need(wish.length>=3,'Bitte beschreibe kurz, welche Wünsche oder Angaben du ergänzen oder ändern möchtest.');
    const id=randomUUID(),at=new Date(now).toISOString();
    await env.DB.prepare('INSERT INTO portal_change_requests(id,order_id,data,created_at) VALUES(?,?,?,?)').bind(id,o.id,JSON.stringify({wish}),at).run();
    await portalNotice(env,o.id,'Ergänzung oder Korrektur zur Anfrage (noch nicht übernommen):\n'+wish,now).catch(()=>null);
    return json({ok:true,id,message:'Danke! Dein Änderungswunsch ist bei uns. Wir prüfen ihn und bestätigen die Übernahme hier im Portal.'});
  }
  if(op==='termin'){
    need(o.appointment&&RESCHEDULE.includes(o.status),'Für diesen Auftrag kann kein Terminwunsch mehr gesendet werden.',409);
    const wish=text(input.wish,500);need(wish.length>=3,'Bitte beschreibe kurz deinen Wunsch.');
    const id=randomUUID(),at=new Date(now).toISOString();
    await env.DB.prepare("INSERT INTO portal_requests(id,order_id,kind,data,created_at) VALUES(?,?,'termin',?,?)").bind(id,o.id,JSON.stringify({wish,appointmentStart:o.appointment?.start??null}),at).run();
    await portalNotice(env,o.id,'Terminwunsch über das Kundenportal:\n'+wish,now).catch(()=>null);
    return json({ok:true,id,message:o.appointment?.confirmation?'Danke! Wir melden uns zu deinem Terminwunsch. Bis dahin gilt der bestätigte Termin.':'Danke! Wir stimmen einen passenden Termin im Kundenchat ab. Der bisherige Vorschlag bleibt unverbindlich.'});
  }
  throw new AppError('Funktion nicht gefunden.',404);
}

// Betreiber: offene Kundenwünsche ansehen und bearbeiten.
export async function handlePortalAdmin(env,request,isOwner){
  const url=new URL(request.url);if(!url.pathname.startsWith('/api/portal-admin/'))return null;
  need(isOwner,'Nur für den Betreiber.',403);
  if(request.method==='GET'&&url.pathname==='/api/portal-admin/notifications'){
    const config=await settings(env),since=new Date(Date.now()-30*86400000).toISOString();
    const accounts=(config.qontoAccounts??[]).map(a=>a.iban);
    const payments=config.qontoOrganizationId&&accounts.length?(await env.DB.prepare(`SELECT r.revision_id id,r.received_at at,r.amount_minor amount,r.currency
      FROM accounting_bank_revisions r WHERE r.organization_id=? AND r.account_iban IN (SELECT value FROM json_each(?))
       AND r.side='credit' AND r.status='completed' AND r.received_at>=?
       AND r.revision_id=(SELECT MAX(revision_id) FROM accounting_bank_revisions WHERE organization_id=r.organization_id AND account_iban=r.account_iban AND provider_id=r.provider_id)
      ORDER BY r.received_at DESC`).bind(config.qontoOrganizationId,JSON.stringify(accounts),since).all()).results:[];
    const ratings=(await env.DB.prepare(`SELECT o.id,o.wg,COALESCE(r.at,f.at) at,COALESCE(r.stars,f.stars) stars FROM orders o
      LEFT JOIN portal_ratings r ON r.order_id=o.id LEFT JOIN portal_feedback f ON f.order_id=o.id
      WHERE o.synthetic=0 AND COALESCE(r.at,f.at)>=? AND json_extract(o.data,'$.trash.deletedAt') IS NULL
      AND COALESCE(json_extract(o.data,'$.recordsRestriction.status'),'') NOT IN ('anonymized','blocked')`).bind(since).all()).results;
    return json({payments,ratings});
  }
  if(request.method==='POST'&&url.pathname==='/api/portal-admin/invite'){
    const {inputFor}=await import('./password-auth.mjs');
    const input=await inputFor(env,request);
    need(UUID.test(input.requestId??'')&&UUID.test(input.id??'')&&['order','customer'].includes(input.kind),'Versandauftrag ist ungültig.');
    const {sendFreshPortalInvite}=await import('./providers.mjs');
    return json(await sendFreshPortalInvite(env,input));
  }
  if(request.method==='POST'&&url.pathname==='/api/portal-admin/link'){
    const input=await readJSON(request);need(UUID.test(input.orderId??''),'Ungültiger Auftrag.');
    const {issuePortalLink}=await import('./portal-access.mjs');
    return json(await issuePortalLink(env,await getOrder(env,input.orderId)));
  }
  if(request.method==='GET'&&url.pathname==='/api/portal-admin/requests'){
    const order=url.searchParams.get('order'),condition=order?'r.order_id=?':"r.status='offen' AND json_extract(o.data,'$.trash.deletedAt') IS NULL",params=order?[order]:[];
    const regular=(await env.DB.prepare(`SELECT r.*,o.wg,o.data AS order_data FROM portal_requests r JOIN orders o ON o.id=r.order_id WHERE ${condition} ORDER BY r.created_at DESC LIMIT 100`).bind(...params).all()).results;
    const changes=(await env.DB.prepare(`SELECT r.*,o.wg,o.data AS order_data,'details' AS kind FROM portal_change_requests r JOIN orders o ON o.id=r.order_id WHERE ${condition} ORDER BY r.created_at DESC LIMIT 100`).bind(...params).all()).results;
    const rows=[...regular,...changes].sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,100);
    return json({requests:rows.map(r=>{const d=JSON.parse(r.order_data);return {id:r.id,orderId:r.order_id,wg:r.wg,name:d.source?.name??'',kind:r.kind,status:r.status,createdAt:r.created_at,decidedAt:r.decided_at,synthetic:d.synthetic===true,...JSON.parse(r.data)};})});
  }
  if(request.method==='POST'&&url.pathname==='/api/portal-admin/request'){
    const input=await readJSON(request);need(UUID.test(input.id??''),'Kundenwunsch nicht gefunden.',404);
    const regular=await env.DB.prepare('SELECT * FROM portal_requests WHERE id=?').bind(input.id).first();
    const change=regular?null:await env.DB.prepare("SELECT *,'details' AS kind FROM portal_change_requests WHERE id=?").bind(input.id).first(),row=regular??change,table=regular?'portal_requests':'portal_change_requests';need(row,'Kundenwunsch nicht gefunden.',404);
    need(row.status==='offen','Dieser Kundenwunsch wurde bereits bearbeitet.',409);
    const at=new Date().toISOString(),decide=status=>env.DB.prepare(`UPDATE ${table} SET status=?,decided_at=? WHERE id=? AND status='offen'`).bind(status,at,row.id);
    if(input.decision==='apply'){
      need(row.kind==='extras','Nur Zusatzleistungen lassen sich in die Leistungen übernehmen.');
      const o=await getOrder(env,row.order_id);assertRecordOperation(o,'operate');
      need(EXTRA_STATES.includes(o.status),'Der Auftrag ist bereits '+o.status+'. Zusatzleistungen lassen sich nicht mehr übernehmen.',409);
      const base=o.assessment??o.offer;need(Array.isArray(base?.lines),'Bitte zuerst die Leistungen im Preisformular als Positionen speichern.',409);
      const data=JSON.parse(row.data),present=new Set(base.lines.filter(l=>l.kind==='extra').map(l=>l.catalogId));
      const added=data.extras.filter(e=>!present.has(e.id)).map(e=>({id:'portal-'+e.id+'-'+row.id.slice(0,8),kind:'extra',catalogId:e.id,title:e.name,description:e.inspect?'Preis vorbehaltlich Prüfung vor Ort':'',amountCents:e.priceCents}));
      // Gleiche Rechnung wie im Preisformular und in der Schätzung für den Kunden. Für die gewünschten Extras gilt der Preis, den er gesehen hat.
      const {prices,rules}=await readServicePrices(env),shown={...prices,...Object.fromEntries(added.map(line=>[line.catalogId,line.amountCents]))};
      const before=pricingState(o.source??{},base.lines),all=[...base.lines,...added];
      const lines=followCatalog(before,{...before,lines:all},shown,rules).map((line,index)=>{
        const extra=line.amountCents===all[index].amountCents?undefined:extras.find(e=>line.kind==='extra'&&e.id===line.catalogId);
        return extra?{...line,description:extraLineDescription(line.description??'',extra,before.packageId,line.amountCents,shown,rules)}:{...line};
      });
      const updated=transition(o,'price',{lines,condition:base.condition??'',pricesReviewed:false},at);
      // Ein offenes, noch nicht unterschriebenes Angebot bleibt unverändert, bis der Betreiber die
      // Preise geprüft und im Preisformular gespeichert hat.
      if(!o.acceptance){updated.offer=o.offer;if(o.offerHistory===undefined)delete updated.offerHistory;else updated.offerHistory=o.offerHistory;}
      // Erst den Wunsch beanspruchen, damit „Übernehmen“ und „Ablehnen“ nie beide wirken.
      const claimed=await decide('übernommen').run();need(claimed.meta.changes===1,'Dieser Kundenwunsch wurde bereits bearbeitet.',409);
      try{await saveOrder(env,updated,o.version,'Zusatzleistungen aus dem Kundenportal übernommen','owner');}
      catch(error){await env.DB.prepare("UPDATE portal_requests SET status='offen',decided_at=NULL WHERE id=? AND status='übernommen' AND decided_at=?").bind(row.id,at).run();throw error;}
      return json({ok:true,signed:Boolean(o.acceptance),message:o.acceptance?'Übernommen. Bitte Preise prüfen und ein Ersatzangebot erstellen – der Kunde unterschreibt es im Portal.':'Übernommen. Bitte die Preise unter „Leistungen & Angebot“ prüfen und speichern – erst dann sieht der Kunde das ergänzte Angebot.'});
    }
    need(['done','decline'].includes(input.decision),'Unbekannte Entscheidung.');
    const r=await decide(input.decision==='done'?'erledigt':'abgelehnt').run();need(r.meta.changes===1,'Dieser Kundenwunsch wurde bereits bearbeitet.',409);
    return json({ok:true});
  }
  throw new AppError('Funktion nicht gefunden.',404);
}
