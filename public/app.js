import {needsPickup,orderPickupOpen,pickupOpenNote} from './assessment.mjs';
import {STATES,CLOSED_STATES,amendmentReasons,amendmentHistory} from './domain.mjs';
import {mountMiraOverview} from './proactive-cards.js';
import {taxFields,taxLabel} from './tax-profile.js';
import {mountMiraSkillSettings} from './mira-skill-settings.js';
import {loadCalendarFeed,shiftCalendarDay} from './calendar-feed.js';
import {billedTotalCents as billingTotal,orderBilling,activeInvoices,invoiceBalance,orderBalance,abschlussOffen} from './order-billing.mjs';
import {mountFileLinks} from './receipt-preview.js';
import {mountConnectionCheck} from './connection-check.js';
import {mountWorkflowMail} from './workflow-mail.js';
import {startPanelRefresh} from './panel-refresh.js';
import {createPanelCounts,combinedCount,COUNT_GROUPS} from './panel-counts.js';
import {installMobileKeyboard} from './mobile-keyboard.js';
import {rundumRequestHTML} from './rundum-request.js';
import {orderCommunicationHTML,mountOrderCommunication} from './order-communication.js';
let orderCommunication=null;
import {servicesHTML,mountServices} from './services.js';
import {mountWebseiteLive} from './webseite-live.js';
import {mountWebseiteFotos} from './webseite-fotos.js';
import {mountKiZugang} from './ki-zugang.js';
import {mountWebsite} from './website.js';
import {customerRecordHTML,mountCustomerRecord} from './customer-record.js';
import {orderGalleryHTML,mountOrderGallery} from './order-gallery.js';
let disposeSharedGallery=()=>{};
import {mountAppointmentHours,hoursLabel,hoursToMinutes} from './appointment-hours.js';
import {buildOrderEvidence} from './order-evidence.js';
import {orderEvidenceHTML,orderMediaHTML,mountOrderMedia} from './order-evidence-ui.js';
import {displayWish,orderAreas,orderAppointment} from './order-workspace.js';
import {anfrageHTML,anfrageKurzHTML,fehltHTML,leistungenHTML} from './anfrage-ansicht.js';
import {anfrageAngaben} from './anfrage-angaben.mjs';
import {showOffer} from './offer.js';
import {enableSheet} from './motion.js';
import {dilutionCalculatorHTML,mountDilutionCalculator} from './dilution.js';
import {showDocument} from './document.js';
// Customer pages share this entry point; the path decides which page is shown.
const isOffer=location.pathname.startsWith('/angebot/'),isDocument=location.pathname.startsWith('/dokument/');
import {manualCreateModal,readManualSelection} from './manual.js';
import {pricingHTML,mountPricing,readPricing,offerLinesHTML,euroCents,priceNoteHTML} from './pricing.js';
import {invoiceForm,invoiceInput,mountInvoiceForm,invoiceResultHTML,invoiceGermanDay,invoiceToday,invoiceStatusLabel,invoiceDraftSummaryHTML,invoiceDraftForm,invoiceDraftInput,mountInvoiceDraftForm} from './invoice-ui.js';
import {showInvoicePage,isInvoicePage} from './invoice-page.js';
import {downloadMigration} from './migration.js';
import {protocolFormHTML,mountProtocolForm,collectProtocol,protocolSummaryHTML,berlinLocal} from './protocol-form.js';
import {cancellationHTML} from './terms.js';
import {signatureBox,mountSignatures} from './signature.js';
import {findPackage,extras,vehicleClasses,packageMinutes,immediateStartNotice,applyPriceState,pickupCity} from './catalog.mjs';
import {openChatForOrder} from './chat-inbox.js';
import {mountBusinessAdmin} from './business.js';
import {mountAccounting} from './accounting.js';
import {financeMarkup,financeSection,mountFinanceWorkspace,focusFinanceReceipt} from './finance-workspace.js';
import {mountDocumentLibrary} from './document-library.js';
import {mountOrganizationSettings} from './document-organization.js';
import {mountPanelTaskAlarms,notificationCenter,panelNotices} from './task-alarms.js';
import {mountCloud} from './cloud.js';
import {openReceiptCapture} from './receipt-capture.js';
import {openQuickEntry} from './quick-entry.js';
import {mountCalendarSources} from './calendar-sources.js';
import {mountAccessSettings} from './team.js';
import {mountMailbox} from './mailbox.js';
import {priceQuickHTML,mountPriceQuick} from './price-quick.js';
import {mountKiAssistent,mountVoiceSettings,miraHeaderButton,miraLiveButton} from './mira-panel.js';
import {mountDeviceCenter} from './device.js';
import {mountAssistantSettings,mountTextAssistant,attachVehicleAssistant} from './assistant.js';
import {mountWhatsAppSettings} from './whatsapp.js';
import {mountUnifiedInbox} from './unified-inbox.js';
import {buildOperations} from './operations.mjs';
import {buildActionCenter,monthPayments,sortByUrgency} from './action-center.mjs';
import {systemStatusHTML,mountSystemStatus} from './system-status.js';
import {calendarWorkspaceHTML,calendarToday,calendarOffsetFor} from './calendar-ui.js';
import {mountRequestReview} from './request-review.js';
import {mountDayPlanner} from './day-planner.js';
import {cockpitTerms,cockpitDay,cockpitItems,runningWork,radarMarkup} from './chef-cockpit.mjs';
const packageName=value=>value==='rundum-service'?'Rundum-Service':findPackage(value)?.name??value;
// Paket eines Auftrags: erst die Paketzeile im Angebot, dann die Anfrage des Kunden.
const orderPackage=o=>o.offer?.lines?.find(line=>line.kind==='package'&&line.title)?.title||packageName(o.source.package)||'';
const extrasNames=values=>Array.isArray(values)?values.map(value=>extras.find(item=>item.id===value)?.name??value).join(', '):values;
const className=value=>vehicleClasses.find(item=>item.id===value)?.label??value;
const $=(s)=>document.querySelector(s);
const esc=(s)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const moneyFormat=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'});
const money=(c)=>moneyFormat.format((c??0)/100);
const euro=(c)=>((c??0)/100).toFixed(2).replace('.',',');
const longDate=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'medium',timeStyle:'short'}),shortDate=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit'}),dayKey=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
const date=(s,short=false)=>s?(short?shortDate:longDate).format(new Date(s)):'—';
// Die Status-Liste kommt aus src/domain.mjs (Build kopiert sie nach dist/client), damit Server und Oberfläche nie auseinanderlaufen.
const OPEN_STATES=STATES.filter(status=>status!=='Bezahlt'&&!CLOSED_STATES.includes(status));
let state={orders:[],jobs:[],integrations:{},settings:{}},view='overview',selected=null,tab='source',synthetic=false,filter='Alle',orderGroup='all',query='',calendarOffset=0,calendarDay='',calendarMode='month',protocolDraft=null,replacing=null,customerQuery='',customerTimer=null,chatThread=null,mailMessage=null,whatsappThread=null,whatsappFocus=null,searchReturn=null,quickBooking=false,locationHash=location.hash,mobileTasks=false;
const icons={phone:'M7 3H4c-2 8 8 18 16 17v-4l-5-2-2 2c-3-1-5-3-6-6l2-2z',map:'M19 9c0 5-7 12-7 12S5 14 5 9a7 7 0 1 1 14 0zM12 7v4',sun:'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',moon:'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z',home:'M3 10 12 3l9 7M5 9v11h14V9M9 20v-7h6v7',orders:'M5 5h14v16H5zM9 3h6v4H9zM8 11h8M8 15h5',people:'M16 21v-3a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v3M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-3a4 4 0 0 0-3-4M16 2a4 4 0 0 1 0 8',calendar:'M4 5h16v16H4zM8 3v4M16 3v4M4 10h16M8 14h1M13 14h1',docs:'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6M9 16h6',money:'M3 6h18v12H3zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M6 10v4M18 10v4',care:'M4 4h16v12H9l-5 4zM8 8h8M8 12h5',chat:'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12zM8 12h.01M12 12h.01M16 12h.01',web:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',settings:'M4 7h10M18 7h2M16 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4M4 17h2M10 17h10M8 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4M4 12h16',lock:'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4M12 15v2',plus:'M12 5v14M5 12h14',arrow:'M4 12h16M14 6l6 6-6 6',clock:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2',warn:'M12 3 2 21h20zM12 9v5M12 17v1',check:'M4 12l5 5L20 6',car:'M4 15h16l-2-7H6zM3 15v5M21 15v5M6 17h1M17 17h1M7 8l1-4h8l1 4',mail:'M3 5h18v14H3zM3 5l9 7 9-7',menu:'M4 6h16M4 12h16M4 18h16',back:'M20 12H4M10 6l-6 6 6 6'};
const icon=(n)=>`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[n]??icons.docs}"/></svg>`;
const menus=[
  ['calendar','calendar','Kalender'],['overview','home','Übersicht'],['orders','orders','Aufträge'],
  ['customers','people','Kunden'],['inbox','chat','Nachrichten'],['mailbox','mail','E-Mail'],['care','care','Kundenbetreuung'],['business','people','Firmenkunden'],['protocols','docs','Protokolle'],['documents','docs','Cloud'],
  ['finance','money','Finanzen'],['finance-friday','docs','Freitagsübersicht','finance'],['finance-ai','docs','KI-Zuordnung','finance'],['finance-review','docs','Überprüfen','finance'],['finance-income','money','Einnahmen','finance'],['finance-expenses','money','Ausgaben','finance'],['finance-invoices','docs','Rechnungen','finance'],['finance-receipts','docs','Belege','finance'],['finance-cash','money','Barkasse','finance'],['finance-private','money','Privat','finance'],['finance-bank','money','Bank','finance'],['finance-advisor','people','Steuerberater','finance'],
  ['prices','money','Preisrechner'],['website','web','Webseite'],['services','money','Dienstleistungen'],['dilution','docs','Mischrechner'],['trash','orders','Papierkorb'],['system','settings','System & Status'],['settings','settings','Einstellungen']
];
let toastTimer=null;
function toast(s,{error=false,href}={}){const box=$('#toast');clearTimeout(toastTimer);box.textContent=s;if(href){const link=document.createElement('a');link.href=href;link.textContent='Öffnen';box.append(' ',link);}box.classList.add('visible');box.classList.toggle('error-toast',error);box.setAttribute('role',error?'alert':'status');if(error)box.tabIndex=-1;else box.removeAttribute('tabindex');if(!error)toastTimer=setTimeout(()=>box.classList.remove('visible'),7000);}
async function panelFetch(url,options){
  try{return await fetch(url,{credentials:'same-origin',...options});}
  catch(error){
    if(error?.name==='AbortError')throw error;
    const message=options.method==='POST'?'Verbindung unterbrochen. Ob gespeichert wurde, ist nicht bestätigt. Bitte erst den aktuellen Stand prüfen.':'Verbindung unterbrochen. Bitte versuche, die Ansicht erneut zu öffnen.';
    throw Error(message,{cause:error});
  }
}
async function api(path,data,options={}){const r=await panelFetch('/api/'+path,{...options,method:data===undefined?'GET':'POST',headers:data===undefined?{}:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});const d=await r.json().catch(()=>{throw Object.assign(Error(r.status===413?'Datei ist zu groß.':'Die Antwort des Panels konnte nicht gelesen werden.'),{status:r.status});});if(!r.ok)throw Object.assign(Error(d.error??'Verbindung fehlgeschlagen.'),{status:r.status});return d;}
// Verlauf für die Zurück-Geste (Android) und den Zurück-Knopf des Browsers: Jeder Bildschirmwechsel ist ein Eintrag,
// das Blatt „Mehr“ eine eigene Ebene. Jeder eigene Eintrag trägt eine laufende Nummer (wgIndex), damit ein abgelehntes
// Zurück („Änderungen verwerfen?“) genau an die verlassene Stelle zurückkehrt. Eigene Sprünge meldet der Browser erst
// später; bis dahin warten weitere Verlaufsschritte in einer Schlange, damit kein Klick den Verlauf durcheinanderbringt.
let historyBusy=false,historyQueue=[],historyTimer=null,historyIndex=Number.isInteger(history.state?.wgIndex)?history.state.wgIndex:0,historyDelta=0,historyTraversed=false,historyRestoring=false;
const entryIndex=()=>Number.isInteger(history.state?.wgIndex)?history.state.wgIndex:null;
// Auch der Einstiegseintrag bekommt eine Nummer, damit ein abgelehntes Zurück bis zum ersten Bildschirm sauber umkehrt.
if(entryIndex()===null)history.replaceState({...(history.state??{}),wgIndex:historyIndex},'');
function historyStep(step){if(historyBusy)historyQueue.push(step);else step();}
function historySettled(){historyBusy=false;clearTimeout(historyTimer);historyIndex=entryIndex()??historyIndex;historyDelta=0;syncViewLayer(false);const queue=historyQueue;historyQueue=[];for(const step of queue)historyStep(step);}
function historyGo(delta){historyStep(()=>{historyBusy=true;historyTimer=setTimeout(historySettled,500);/** @type {any} */(historyTimer).unref?.();history.go(delta);});}
function historyBack(){historyGo(-1);}
function pushEntry(state,hash){historyIndex+=1;history.pushState({...state,wgIndex:historyIndex},'',hash);}
// Bildschirmwechsel: neuer Eintrag. Kommt der Wechsel aus dem Blatt „Mehr“, ersetzt das Ziel den Eintrag des Blatts.
function go(hash){const from=locationHash||location.hash||'#overview';locationHash=hash;historyStep(()=>{const layer=history.state?.wgLayer,here=(location.hash||'#overview')===hash;if(layer&&here)historyBack();else if(layer)history.replaceState({wgIndex:entryIndex()??historyIndex},'',hash);else if(here)history.replaceState(history.state,'',hash);else pushEntry({wgFrom:from},hash);});}
// Zurück zur Herkunft ohne toten Schritt: Liegt die Herkunft direkt davor, geht der Verlauf einen Schritt zurück.
// forget ersetzt vorher die Adresse des verlassenen Eintrags, damit „Vorwärts“ ihn nicht wieder öffnet (gelöschter Auftrag).
function backTo(hash,forget=false){locationHash=hash;historyStep(()=>{if(history.state?.wgFrom===hash&&!history.state?.wgLayer){if(forget)history.replaceState(history.state,'',hash);historyBack();}else history.replaceState({wgIndex:entryIndex()??historyIndex},'',hash);});}
// Das Blatt „Mehr“ folgt dem Verlauf in beide Richtungen, ohne selbst Einträge anzulegen.
function syncMenuLayer(){const wants=history.state?.wgLayer==='menu'&&mobileLayout?.matches!==false,open=Boolean($('.sidebar.open'));if(wants!==open)setMenu(wants,null,false);}
// Geöffnete E-Mail auf schmalen Bildschirmen: eigener Verlaufseintrag, damit Zurück zuerst zur Liste führt.
// user=true: Der Betreiber ist im Verlauf gegangen, die Ansicht folgt. Sonst folgt der Verlauf der Ansicht.
// Eine von außen geöffnete E-Mail (#mail=…) ist selbst der Eintrag: Zurück führt direkt zum Bildschirm davor.
let viewLayer=null;
function syncViewLayer(user){if(viewLayer&&!viewLayer.root.isConnected)viewLayer=null;const layer=history.state?.wgLayer;if(viewLayer&&!layer){if(user){const {close}=viewLayer;viewLayer=null;close();}else pushEntry({wgLayer:'view'});}else if(!viewLayer&&layer==='view')historyBack();}
function setViewLayer(root,open,close,id){if(open&&location.hash.toLowerCase()!=='#mail='+String(id).toLowerCase())viewLayer={root,close};else if(viewLayer?.root===root)viewLayer=null;else return;historyStep(()=>syncViewLayer(false));}
window.addEventListener('popstate',()=>{if(historyBusy){historySettled();return;}const before=historyIndex;historyIndex=entryIndex()??historyIndex;historyDelta=before-historyIndex;historyTraversed=true;setTimeout(()=>{historyDelta=0;historyTraversed=false;},0);syncMenuLayer();syncViewLayer(true);});
const ORDER_TABS=['source','price','intake','return','payment','notes'];
async function openOrder(id,targetTab,customerId){
  selected=await api('order/'+encodeURIComponent(id));
  tab=ORDER_TABS.includes(targetTab)?targetTab:'source';replacing=null;
  // Keep the dossier on both history entries for the panel button and the browser back gesture.
  const record=customerId&&view==='customers'&&location.hash==='#customers'?{customerId,orderId:id}:null;
  const remember=()=>history.replaceState({...history.state,wgDossier:record},'');
  if(record)historyStep(remember);
  go('#auftrag='+id);
  if(record)historyStep(remember);
  render();
}
async function refresh(){state=await api('state');applyPriceState(state.servicePrices);if(selected)selected=await api('order/'+encodeURIComponent(selected.id)).catch(()=>null);render();}
const areaOrders=()=>state.orders.filter(order=>order.synthetic===synthetic);
function list(){const q=query.toLowerCase();return areaOrders().filter(o=>(o.wg+' '+o.source.name+' '+o.source.vehicle+' '+o.source.phone+' '+(o.source.plate??'')).toLowerCase().includes(q));}
function badge(status){return `<span class="badge ${['Preise prüfen','Angebot offen'].includes(status)?'warn':['Erledigt','Bezahlt'].includes(status)?'good':['Abgelehnt','Storniert','Abgelaufen'].includes(status)?'bad':''}">${esc(status)}</span>`;}
function next(o){if(o.status==='Angenommen'&&o.appointment&&!o.appointment.confirmation)return 'Terminbestätigung abwarten: Kunde bestätigt im Kundenportal oder unterschreibt vor Ort';return ({'Preise prüfen':'Fahrzeugzustand und Preise prüfen','Angebot offen':'Kundenannahme abwarten oder vor Ort unterschreiben lassen','Angenommen':'Termin festlegen','Termin verbindlich':'Annahmeprotokoll erstellen','In Arbeit':'Arbeit abschließen und Rückgabe dokumentieren','Erledigt':'Schlussrechnung und Zahlung','Bezahlt':'Auftrag abgeschlossen'})[o.status]??'Auftrag geschlossen';}
function requestAge(order){const created=Date.parse(order.createdAt??'');if(!Number.isFinite(created))return '';const today=Date.parse(dayKey.format(new Date())+'T12:00:00Z'),received=Date.parse(dayKey.format(new Date(created))+'T12:00:00Z'),days=Math.max(0,Math.round((today-received)/86400000));return days===0?'Heute eingegangen':`Seit ${days} ${days===1?'Tag':'Tagen'}`;}
function empty(title,subtitle,button=''){return `<div class="empty"><div class="emptyicon">${icon('orders')}</div><strong>${esc(title)}</strong><p>${esc(subtitle)}</p>${button}</div>`;}
function heading(title,sub='',actions=''){
  return `<div class="heading"><div><h1>${title}</h1>${sub?'<p>'+sub+'</p>':''}</div>${actions?'<div class="actions">'+actions+'</div>':''}</div>`;
}
function notice(title,body,blue=false){return `<div class="notice ${blue?'blue':''}">${icon(blue?'lock':'warn')}<div><strong>${title}</strong>${body}</div></div>`;}
const billingLabels={invoice:'Rechnungsbetrag',draft:'Rechnungsentwurf',offer:'Angebotsfestpreis'};
function orderAmountCell(order){
  const billing=orderBilling(order);
  return billing.source?money(billing.totalCents)+'<span class="sub">'+billingLabels[billing.source]+'</span>':'Noch offen';
}
function orderListStep(order){
  if(order.status!=='Bezahlt')return next(order);
  const payment=(order.payments??[]).filter(item=>!item.cancelledAt).sort((a,b)=>String(b.at??'').localeCompare(String(a.at??'')))[0];
  const invoice=order.invoice?.status==='paid'?order.invoice:null;
  const at=payment?.at||invoice?.paidAt;
  const paymentDate=at&&Number.isFinite(Date.parse(at))?new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(at)):'';
  return [payment?.method||invoice?.paymentMethod,paymentDate].filter(Boolean).join(' · ')||'Zahlung erfasst';
}
function table(orders){return orders.length?`<div class="tablewrap"><table class="order-table" role="table"><thead><tr><th scope="col">Auftrag / Kunde</th><th>${esc(state.company?.terms?.object??'Objekt')}</th><th>Status</th><th>Nächster Schritt</th><th>Betrag</th><th></th></tr></thead><tbody>${orders.map(o=>`<tr data-order="${o.id}"><td><strong class="sub order-name">${esc(o.source.name||'Ohne Namen')}</strong></td><td class="order-subject">${esc([o.wg,o.source.vehicle,orderPackage(o)].filter(Boolean).join(' · '))}</td><td>${badge(o.status)}${o.pending&&Object.keys(o.pending).length?' <span class="badge warn">Unterschrift offen</span>':''}</td><td>${esc(['Preise prüfen','Angebot offen'].includes(o.status)?requestAge(o):orderListStep(o))}</td><td class="money">${orderAmountCell(o)}</td><td><button class="smallbtn" data-order="${o.id}">Öffnen</button></td></tr>`).join('')}</tbody></table></div>`:areaOrders().length?empty(query?'Keine Treffer für „'+query+'“':'Keine Aufträge in dieser Ansicht',query?'Prüfe die Schreibweise oder suche nach Nummer, Name, Fahrzeug oder Kennzeichen.':'Wähle eine andere Gruppe oder einen anderen Statusfilter.',query?'<button type="button" data-click="clearSearch">Suche löschen</button>':''):empty('Noch keine Aufträge',synthetic?'Erstelle einen eindeutig markierten Testauftrag. Es werden keine Kundennachrichten, Rechnungen oder Zahlungen ausgelöst.':'Website-Anfragen werden nach geprüfter Verbindung übernommen. Neue Aufträge legst du hier oder in der Vor-Ort-App an.',`<button data-click="create">${icon('plus')} ${synthetic?'Testauftrag':'Anfrage'} anlegen</button>`);}
const navigationSections=[
  [0,'ARBEIT & PLANUNG',['calendar','overview','orders']],
  [1,'Arbeitsbereiche',['customers','documents','finance']],
  [3,'BETRIEB',['website','services','dilution','trash','system','settings']]
];
const operatorNavigationSections=[
  [0,'ZENTRALE',['overview','inbox','mailbox','calendar']],
  [1,'WERKSTATT',['orders','customers','prices','dilution']],
  [2,'FINANZEN',['finance','documents']],
  // Dienstleistungen liegt als „Preise“ im Bereich Webseite, Papierkorb und System & Status in den Einstellungen.
  [3,'BETRIEB',['website','settings']]
];
const currentNavigationSections=()=>(state.settings.standaloneAuth?operatorNavigationSections:navigationSections).map(([index,title,ids])=>[index,title,ids.filter(id=>id!=='dilution'||(state.company?.profile??'automotive')==='automotive')]);
function parentView(id){
  if(id.startsWith('finance-'))return 'finance';
  if(['care','protocols','business'].includes(id))return 'customers';
  if(state.settings.standaloneAuth){
    if(id==='services')return 'website';
    if(['trash','system'].includes(id))return 'settings';
  }
  return id;
}
function storedNavGroups(){try{const value=JSON.parse(localStorage.getItem('wg-nav-groups')??'[0]');return new Set(Array.isArray(value)?value.filter(index=>Number.isInteger(index)&&index>=0&&[0,3].includes(index)):[0]);}catch{return new Set([0]);}}
const openNavGroups=storedNavGroups();let navigationView='';
function saveNavGroups(){try{localStorage.setItem('wg-nav-groups',JSON.stringify([...openNavGroups].sort((a,b)=>a-b)));}catch{/* Die Menüauswahl ist auch ohne lokalen Speicher nutzbar. */}}
function syncNavigationGroup(){
  if(navigationView===view)return;
  navigationView=view;
  const section=currentNavigationSections().find(([, ,ids])=>ids.includes(parentView(view)));
  if(section&&[0,3].includes(section[0])){openNavGroups.add(section[0]);saveNavGroups();}
}
// Communication Center steht als eigener Hauptzugang über allen Gruppen.
function primaryNavigation(includePrices=true){const active=view==='mailbox'&&!selected;return `<nav class="nav nav-primary" id="nav-primary" aria-label="Kommunikation"><button data-view="mailbox" class="nav-primary-item ${active?'active':''}" ${active?'aria-current="page"':''}>${icon('mail')}<span class="nav-primary-label"><strong>E-Mail</strong></span><span class="navcount" data-mail-count hidden></span></button><button data-view="inbox" class="nav-primary-item ${view==='inbox'&&!selected?'active':''}" ${view==='inbox'&&!selected?'aria-current="page"':''}>${icon('chat')}<span class="nav-primary-label"><strong>Nachrichten</strong></span><span class="navcount" data-unified-count hidden></span></button>${includePrices?`<button data-view="prices" class="nav-primary-sub ${view==='prices'&&!selected?'active':''}" ${view==='prices'&&!selected?'aria-current="page"':''}>${icon('money')}<span>Preisrechner</span></button>`:''}</nav>`;}
let notices;
// Alle Zähler kommen aus einem Speicher (Server: /api/panel/counts). Anzeigen lesen nur hieraus, vor dem Laden steht „…“.
const panelCounts=createPanelCounts({api,getArea:()=>synthetic});
const cappedCount=key=>{const {values}=panelCounts.get();const value=values?combinedCount(values,key):0;return value>99?'99+':panelCounts.text(key);};
const countsLive=()=>Boolean(state?.settings?.standaloneAuth);
function paintAppBadge(count){
  const nav=globalThis.navigator;if(!nav)return;
  const badge=Number.isSafeInteger(count)&&count>0?count:0;
  try{if(badge&&typeof nav.setAppBadge==='function')void nav.setAppBadge(badge);else if(typeof nav.clearAppBadge==='function')void nav.clearAppBadge();}catch{/* Ohne Badging-API bleibt das App-Symbol unverändert. */}
}
function todayGroupsHTML(){
  if(!countsLive())return '<div id="today-status"></div>';
  const target=group=>group.id==='orders'?'data-click="cockpitToday"':`data-view="${group.view}"`;
  return `<ul id="today-groups" class="today-groups" aria-label="Heute offen nach Quelle">${COUNT_GROUPS.map(group=>
    `<li><button type="button" class="today-group" data-today-group="${group.id}" ${target(group)}><span>${esc(group.label)}</span><strong data-today-count>${esc(panelCounts.text(group.id))}</strong></button></li>`).join('')}</ul><div id="today-status"></div>`;
}
// „Alles erledigt“ erscheint nur, wenn alle fünf Quellen 0 melden und keine Arbeitsliste mehr offen ist.
function todayStatusHTML(){
  const listed=Boolean($('#overview-work .action-item,#overview-work .cockpit-bank-alerts')),complete=Boolean(actionExtras)&&!actionExtras.failed.length;
  // Der historische Sites-Worker kennt keine Zähler; dort gilt weiter nur die Arbeitsliste.
  if(!countsLive())return !listed?'<div class="agenda-empty"><strong>Alles erledigt</strong></div>':'';
  const {status,values}=panelCounts.get();
  if(status==='error'&&!values)return `<p class="operations-note attention" role="status">Zähler konnten nicht geladen werden. <button type="button" class="smallbtn" data-click="refreshCounts">Erneut versuchen</button></p>`;
  if(!values)return loadingRows('Zähler werden geladen');
  return `${status==='error'?`<p class="operations-note attention" role="status">Zähler konnten nicht aktualisiert werden. <button type="button" class="smallbtn" data-click="refreshCounts">Erneut versuchen</button></p>`:''}${values.total===0&&!listed&&complete?'<div class="agenda-empty"><strong>Alles erledigt</strong></div>':''}`;
}
function paintCounts(){
  const status=$('#today-status');if(status)status.innerHTML=todayStatusHTML();
  if(!countsLive())return;
  const {values}=panelCounts.get(),total=values?.total;
  document.title=(total?'('+total+') ':'')+document.title.replace(/^\(\d+\+?\) /,'');
  for(const node of document.querySelectorAll('[data-mail-count]')){node.textContent=cappedCount('mailUnread');node.hidden=!panelCounts.visible('mailUnread');node.setAttribute('aria-label',(values?values.mailUnread??values.mail:'Wird geladen')+' neue E-Mails');}
  paintAppBadge(values?values.mailUnread??values.mail:0);
  // „…“ und „—“ sind nur Platzhalter. Sie gehören nicht in den Namen des Knopfs, die geladene Zahl schon.
  for(const [selector,key] of [['[data-unified-count]','messages'],['[data-post-count]','post']])for(const node of document.querySelectorAll(selector)){node.textContent=cappedCount(key);node.hidden=!panelCounts.visible(key);if(values)node.removeAttribute('aria-hidden');else node.setAttribute('aria-hidden','true');}
  for(const node of document.querySelectorAll('[data-cockpit-mail]'))node.textContent=panelCounts.text('mail')+' · Aktion nötig';
  for(const node of document.querySelectorAll('[data-today-total]'))node.textContent=panelCounts.text('total');
  for(const node of document.querySelectorAll('[data-today-group]')){node.querySelector('[data-today-count]').textContent=panelCounts.text(node.dataset.todayGroup);node.dataset.open=String(Boolean(values?.[node.dataset.todayGroup]));}
  notices?.draw();
}
panelCounts.subscribe(paintCounts);
// Öffnen oder Lesen in den Postfächern ändert Zahlen auf dem Server. Der Speicher lädt höchstens eine Anfrage gleichzeitig.
for(const name of ['wg-mail-count','wg-whatsapp-count','wg-chat-count'])window.addEventListener(name,()=>{if(countsLive())void panelCounts.refresh();});
// Wechselt die Breite über die Handy-Grenze (Drehen, Fenstergröße), folgen die Terminpunkte im Kalender sofort.
const mobileLayout=globalThis.matchMedia?.('(max-width:760px)');
mobileLayout?.addEventListener?.('change',event=>{
  for(const events of document.querySelectorAll('.schedule-events'))events.inert=event.matches;
  if(!event.matches&&$('.sidebar.open')){
    setMenu(false);
    $('.sidebar [aria-current="page"]')?.focus();
  }else syncMenuLayer();
});
function navigationGroups(){
  return currentNavigationSections().map(([group,label,ids])=>{
    const operator=state.settings.standaloneAuth,direct=operator||group===1||group===2, panelId='nav-group-'+group;
    const open=direct||openNavGroups.has(group), active=parentView(view);
    const toggle=direct?'':`<button type="button" class="navgroup" data-click="navGroup" data-nav-group="${group}" data-active="${ids.includes(active)}" aria-expanded="${open}" aria-controls="${panelId}"><span>${label}</span><svg class="icon navgroup-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></button>`;
    const buttons=ids.filter(id=>id!=='documents'||operator).map(id=>{
      if(operator&&id==='inbox')return primaryNavigation(false);if(operator&&id==='mailbox')return '';
      const [,glyph,title]=menus.find(([key])=>key===id),current=active===id&&!selected;
      return `<button data-view="${id}" class="${current?'active':''}" ${current?'aria-current="page"':''}>${icon(glyph)}${title}</button>`;
    }).join('');
    return toggle+`<nav class="nav${direct?' nav-workspaces':''}" id="${panelId}" aria-label="${label.toLowerCase()}" ${operator?'data-navigation-section=\"'+label+'\"':''} ${open?'':'hidden'}>${operator&&group?`<strong class="operator-nav-title">${label[0]+label.slice(1).toLowerCase()}</strong>`:''}${buttons}${group===(operator?1:3)?`<a class="navlink" href="/vor-ort">${icon('car')}Vor-Ort-App</a>`:''}${operator&&group===3?`<a class="navlink" href="/ki-zentrale">${icon('check')}KI-Zentrale</a><a class="navlink" href="/copilot">${icon('check')}Copilot</a>`:''}</nav>`;
  }).join('');
}
let disposeOrderMedia=()=>{};
let disposeMailbox=()=>{},messagesView=null,pendingMailDraft=null;
let reviewMailBusy=false,mailboxSection=null,mailboxWasOpen=false;
function panelQuickActions(){return '<button type="button" class="smallbtn" data-click="create">'+icon('plus')+'<span>Neue Anfrage / Auftrag</span></button><button type="button" class="smallbtn" data-click="quickEntry">'+icon('plus')+'<span>Notiz / Aufgabe</span></button><button type="button" class="smallbtn" data-click="receiptCapture">'+icon('docs')+'<span>Beleg scannen</span></button>'+(state.settings.standaloneAuth?'<button type="button" class="smallbtn" data-click="tasks">'+icon('check')+'<span>Aufgaben ansehen</span></button>'+miraLiveButton:'');}
function secondaryQuickActions(){return state.settings.standaloneAuth?'<details class="panel-tools"><summary aria-label="Neu anlegen" title="Neu anlegen">'+icon('plus')+'<span>Neu</span></summary><div>'+panelQuickActions()+'</div></details>':'';}
let refreshSection=null;
function render(){refreshSection=null;messagesView?.destroy();messagesView=null;disposeMailbox();disposeMailbox=()=>{};if(orderCommunication){if(selected?.id===orderCommunication.orderId&&!selected.trash?.deletedAt&&state.settings.standaloneAuth)orderCommunication.element.remove();else{orderCommunication.destroy();orderCommunication=null;}}disposeOrderMedia();syncNavigationGroup();$('#app').innerHTML=`<div class="layout"><aside class="sidebar" id="panelNavigation"><button class="sidebar-close" data-click="menuClose" aria-label="Menü schließen">×</button><div class="brand"><span class="brandmark">WG</span><div><strong>White Gloss</strong></div></div>${state.settings.standaloneAuth?'':primaryNavigation()}${navigationGroups()}<footer><button type="button" class="theme-toggle" data-theme-toggle aria-label="Zwischen Tag und Nacht wechseln" title="Tag/Nacht"><span class="ico-sun">${icon('sun')}</span><span class="ico-moon">${icon('moon')}</span><span class="theme-label">Hell / Dunkel</span></button><button ${state.settings.standaloneAuth&&!synthetic?'hidden':''} class="testswitch quiet-test ${synthetic?'on':''}" data-click="test" aria-pressed="${synthetic}">${synthetic?'Testbereich verlassen':'Testbereich'}</button>${state.settings.standaloneAuth?'<button class="smallbtn logout" data-click="logout">Abmelden</button>':''}</footer></aside><button class="sidebar-backdrop" data-click="menuClose" aria-label="Menü schließen" hidden></button><main class="workspace" data-screen="${esc(view)}"><header class="topbar"><button class="mobile-menu" data-click="menu" aria-label="Menü öffnen" aria-expanded="false" aria-controls="panelNavigation">${icon('menu')}</button> ${view==='overview'&&!selected?'<div class="crumb"><strong>Übersicht</strong></div>':''}<div class="top-actions"><span class="headerdate">${new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'numeric',month:'long',year:'numeric'}).format(new Date())}</span><div class="search"><input id="search" type="search" placeholder="Suchen" aria-label="Auftragssuche" value="${esc(query)}">${searchReturn?'<button type="button" class="smallbtn search-return" data-click="searchReturn" aria-label="Auftragssuche schließen">Zurück</button>':''}</div>${secondaryQuickActions()}${state.settings.standaloneAuth?notificationCenter+miraHeaderButton:''}${state.settings.standaloneAuth?'':'<span class="avatar" title="Betreiber">WG</span>'}</div></header>${synthetic?'<div class="testbanner">Synthetische Testdaten · getrennte TEST-Nummern · kein Versand und keine Rechnungen</div>':''}${postTabs()}<div class="content" id="content">${selected?detail():screen()}</div></main>${mobileNavigation()}</div>`;mountPlanning();mountDetail();markFormsSaved();mountDilutionCalculator($('#content'));$('#search')?.addEventListener('input',e=>{if(selected&&!confirmDiscard()){e.target.value=query;return;}query=e.target.value;if(selected||view==='overview'||view==='customers'||view==='inbox'||view==='mailbox'||view==='prices'||view==='services'||view==='website'||view==='business'||view==='documents'||view.startsWith('finance')){searchReturn??={view,orderId:selected?.id??null,tab};selected=null;view='orders';orderGroup='all';filter='Alle';go('#orders');render();$('#search').focus();$('#search').setSelectionRange(query.length,query.length);return;}$('#content').innerHTML=screen();mountPlanning();mountDilutionCalculator($('#content'));if(view==='calendar'&&state.settings.standaloneAuth)mountCalendarSources($('#calendar-sources-root'),{synthetic,loadFeed:previewCalendarRange});});if(view==='system'&&!selected)mountSystemStatus($('#system-status'));

if(view==='documents'&&!selected&&state.settings.standaloneAuth)refreshSection=mountCloud($('#document-library'),{api,synthetic,toast,initialFolder:location.hash.startsWith('#cloud-folder=')?location.hash.slice(14):'root'});
if($('#finance-workspace'))refreshSection=mountFinanceWorkspace($('#finance-workspace'),{view,api,synthetic,standalone:state.settings.standaloneAuth,orders:areaOrders(),toast,
  navigate:id=>{if(confirmDiscard()){selected=null;view=id;go('#'+id);render();}}});
if($('#finance-tax-profile'))loadFinanceTaxProfile($('#finance-tax-profile'));
if($('#order-status-select'))$('#order-status-select').onchange=e=>{filter=e.target.value;render();};
if($('#gmail-redirect-uri'))loadGmailRedirectUri($('#gmail-redirect-uri'));
if(view==='customers'&&!selected)mountCustomers();if(view==='settings'&&!selected&&state.settings.standaloneAuth&&$('#team-settings'))mountAccessSettings($('#team-settings'));if(view==='settings'&&!selected&&state.settings.standaloneAuth&&$('#workflow-mail'))mountWorkflowMail($('#workflow-mail'),markFormsSaved);if(view==='settings'&&!selected&&state.settings.standaloneAuth){mountCalendarSources($('#calendar-settings-sources'),{synthetic,settings:true});Promise.allSettled([mountOrganizationSettings($('#organization-settings'),{api,synthetic,toast}),mountConnectionCheck($('#connection-check'),{synthetic}),mountAssistantSettings($('#assistant-settings'),{synthetic}),mountMiraSkillSettings($('#mira-skill-settings'),{synthetic}),mountKiZugang($('#ki-zugang'),{api,synthetic}),mountVoiceSettings($('#ki-voice-settings')),mountWhatsAppSettings($('#whatsapp-settings'),{synthetic}),mountDeviceCenter($('#device-center'),{open:true})]).then(()=>{if(view==='settings'&&!selected&&$('#content')&&!hasUnsavedForms($('#content')))markFormsSaved($('#content'));});}if(view==='inbox'&&!selected&&state.settings.standaloneAuth)messagesView=mountUnifiedInbox($('#unified-inbox-root'),{synthetic,toast,threadId:chatThread,conversationKey:whatsappThread,focusId:whatsappFocus});if(view==='calendar'&&!selected&&state.settings.standaloneAuth)mountCalendarSources($('#calendar-sources-root'),{synthetic,loadFeed:previewCalendarRange});if(view==='prices'&&!selected)mountPriceQuick($('#content'));if(view==='services'&&!selected)mountServices($('#content'),{api,snapshot:state.servicePrices,synthetic,onSaved:saved=>{state.servicePrices=saved;applyPriceState(saved);render();toast('Dienstleistungspreise gespeichert.');}});if(view==='website'&&!selected)mountWebseiteFotos($('#webseite-fotos'),{api,synthetic,toast,fetch:panelFetch});if(view==='services'&&!selected)mountWebseiteLive($('#webseite-live'),{api,synthetic,toast});if((view==='services'||view==='website')&&!selected)mountWebsite($('#website-catalog'),{api,synthetic,section:view==='website'?'studio':'leistungen',registerRefresh:callback=>{if(view==='website')refreshSection=callback;},toast,markSaved:()=>markFormsSaved($('#content'))});if(view==='mailbox'&&!selected&&state.settings.standaloneAuth){const resetOnOpen=!mailboxWasOpen;mailboxWasOpen=true;disposeMailbox=mountMailbox($('#mailbox-root'),{startSmart:true,resetOnOpen,synthetic,toast,orders:()=>state.orders.filter(o=>o.synthetic===synthetic),markSaved:markFormsSaved,initialDraft:pendingMailDraft,openMessageId:mailMessage,openAction:location.hash==='#postfach-aktion',openSettings:location.hash.split('?')[0]==='#postfach-einstellungen',gmailAddress:new URLSearchParams(location.hash.split('?')[1]||'').get('gmail')||'',layer:setViewLayer})??(()=>{});}else mailboxWasOpen=false;mailMessage=null;pendingMailDraft=null;mailboxSection=null;if(view==='business'&&!selected&&state.settings.standaloneAuth)refreshSection=mountBusinessAdmin($('#business-root'),{synthetic});if(['finance-cash','finance-private'].includes(view)&&!selected&&state.settings.standaloneAuth)refreshSection=mountAccounting($('#accounting-root'),{synthetic,section:view.slice(8)});if(view==='overview'&&!selected&&state.settings.standaloneAuth)loadActionExtras();paintCounts();historyStep(()=>{if(historyRestoring)return;if(history.state?.wgLayer==='menu'&&!$('.sidebar.open'))historyBack();else syncViewLayer(false);});}
// 2E-6 (O13, Lars 20.12.2026): Start · Kalender · Aufträge · Postfach · Mehr. Seit dem Umbau zur App (Lars 23.12.2026) enthält das Postfach
// E-Mail und Nachrichten; die Segmente darüber wechseln zwischen beiden. Die Zahl am Postfach zählt beides zusammen.
function mobileNavigation(){
  const items=[['overview','home','Start'],['calendar','calendar','Kalender'],['orders','orders','Aufträge'],...(state.settings.standaloneAuth?[['mailbox','mail','Postfach']]:[])];
  const current=id=>!selected&&(view===id||id==='mailbox'&&view==='inbox');
  return `<nav class="mobile-dock" aria-label="Mobile Hauptnavigation">${items.map(([id,ic,label])=>`<button data-view="${id}" ${current(id)?'aria-current="page"':''}>${icon(ic)}<span>${label}</span>${id==='mailbox'?'<span class="dock-count" data-post-count hidden></span>':''}</button>`).join('')}<button data-click="menu" aria-label="Alle Bereiche öffnen" aria-expanded="false" aria-controls="panelNavigation">${icon('menu')}<span>Mehr</span></button></nav>`;
}
let menuOpener=null;
function setMenu(open,opener=null,record=true){if(open)menuOpener=opener??document.activeElement;const sidebar=$('.sidebar');sidebar?.classList.toggle('open',open);const backdrop=$('.sidebar-backdrop');if(backdrop)backdrop.hidden=!open;for(const button of document.querySelectorAll('[data-click="menu"]'))button.setAttribute('aria-expanded',String(open));if(open)sidebar?.querySelector('.sidebar-close')?.focus();else (menuOpener?.isConnected?menuOpener:[...document.querySelectorAll('[data-click="menu"]')].find(button=>button.offsetParent!==null)??$('.mobile-menu'))?.focus();if(!record)return;historyStep(()=>{const layer=history.state?.wgLayer==='menu';if(open&&!layer)pushEntry({wgLayer:'menu'});else if(!open&&layer)historyBack();});}
document.addEventListener('click',event=>{
  for(const menu of document.querySelectorAll('.context-actions[open],.panel-tools[open]')){
    if(!menu.contains(event.target)||event.target.closest('button,a'))menu.open=false;
  }
});
// Komfort: „/“ springt in die Suche (nicht beim Tippen, nicht mit Sondertasten); Verbindungswechsel wird gemeldet.
document.addEventListener('keydown',event=>{
  if(event.key!=='/'||event.ctrlKey||event.metaKey||event.altKey||event.defaultPrevented)return;
  const target=event.target;if(target?.closest?.('input,textarea,select,[contenteditable="true"],dialog[open]'))return;
  const search=$('#search');if(!search||search.offsetParent===null)return;
  event.preventDefault();search.focus();search.select();
});
window.addEventListener('offline',()=>toast('Keine Verbindung. Eingaben bleiben im Formular, Speichern ist erst mit Verbindung möglich.',{error:true}));
window.addEventListener('online',()=>toast('Wieder verbunden.'));
document.addEventListener('keydown',event=>{
  const menu=event.target.closest?.('.context-actions[open],.panel-tools[open]');
  if(event.key==='Escape'&&menu){event.preventDefault();menu.open=false;menu.querySelector('summary').focus();}
});
document.addEventListener('keydown',event=>{const sidebar=$('.sidebar.open');if(!sidebar)return;if(event.key==='Escape'){setMenu(false);return;}if(event.key!=='Tab')return;const controls=[...sidebar.querySelectorAll('button,a[href]')].filter(control=>!control.closest('[hidden]'));const first=controls[0],last=controls.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}});
document.addEventListener('keydown',event=>{const button=event.target.closest?.('[data-click="calendarDay"][data-day]');if(!button||selected||!['calendar','overview'].includes(view))return;const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key];if(!delta)return;event.preventDefault();const next=new Date(button.dataset.day+'T12:00:00Z');next.setUTCDate(next.getUTCDate()+delta);calendarDay=next.toISOString().slice(0,10);calendarOffset=calendarOffsetFor(calendarDay);render();$(`.schedule-date[data-day="${calendarDay}"]`)?.focus({preventScroll:true});});
document.addEventListener('keydown',event=>{const current=event.target.closest?.('.tabs [role="tab"]');if(!current||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const tabs=[...current.parentElement.querySelectorAll('[role="tab"]')],index=tabs.indexOf(current),next=event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):tabs[(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];next.click();document.getElementById(next.id)?.focus();});
function mountDetail(){disposeSharedGallery();if(!selected)return;
  for(const button of document.querySelectorAll('.detail .primary:not(dialog .primary,[data-click=bookingSend])')){
    button.classList.replace('primary','button');
  }
  const workflow=$('#workflowform');
  workflow?.elements.step.addEventListener('change',()=>{
    const step=selected.workflow?.[workflow.elements.step.value],state=step?.state??'open';
    workflow.elements.state.value=state;workflow.elements.reason.value=step?.reason??'';
    workflow.querySelector('.workflow-quick-head strong').textContent='Arbeitsschritt: '+({completed:'Manuell erledigt',skipped:'Übersprungen',open:'Offen / in Bearbeitung'})[state];
    const note=workflow.querySelector('.workflow-quick-head small');if(note)note.textContent=step?.reason||'';
    for(const button of workflow.querySelectorAll('[data-workflow-state]'))button.hidden=button.dataset.workflowState===state;
  });
  const photos=$('[data-inquiry-photos]');if(photos&&selected&&!selected.slim&&state.settings.standaloneAuth)void loadBookingPhotos(photos,selected.id,false);
  void mountRequestReview($('#request-review'),{api,order:selected,synthetic,useDraft:text=>orderCommunication?.useDraft(text)});const communicationRoot=document.querySelector('[data-order-communication]');if(communicationRoot){if(orderCommunication?.orderId===selected.id){communicationRoot.replaceWith(orderCommunication.element);orderCommunication.updateOrder(selected);}else orderCommunication=mountOrderCommunication(communicationRoot,{order:selected,businessName:state.company?.name});}if(tab==='notes'&&!selected.slim)disposeSharedGallery=mountOrderGallery(document.querySelector('[data-order-gallery]'),{id:selected.id});if(tab==='notes'&&!selected.slim)disposeOrderMedia=mountOrderMedia($('#order-panel-notes'),{order:selected,load:id=>state.settings.standaloneAuth?api('bookingphotos?id='+encodeURIComponent(id)+'&sync=false'):Promise.resolve({photos:[],warning:'Gespeicherte Anfragemedien sind in dieser Laufzeit nicht verfügbar.'})});const portalBox=$('#portalrequests');if(portalBox)loadPortalRequests(portalBox,selected.id);mountAppointmentHours($('#appointmentform'),berlinInputToISO);mountPricing($('#priceform'));mountProtocolForm($('#protocolform'));mountProtocolForm($('#replacementform'));mountTextAssistant(document.querySelector('#sourceform textarea[name="note"]'),{synthetic});mountTextAssistant(document.querySelector('#noteform textarea[name="note"]'),{synthetic});markFormsSaved();if(tab==='price'){const gallery=$('#websitephotos');if(gallery&&state.settings.standaloneAuth)loadBookingPhotos(gallery,selected.id);}}
let actionExtras=null,actionLoad=0;
function overviewExtras(){
  return actionExtras?.synthetic===synthetic&&actionExtras.today===calendarToday()?actionExtras:null;
}
async function loadActionExtras(){
  const area=synthetic,today=calendarToday(),token=++actionLoad;
  const results=await Promise.allSettled([
    api('portal-admin/requests'),api('chats/summary'+(area?'?test=true':'')),
    area?null:api('overview/work'),area?null:api('request-review/briefing'),
    api('day-planner?from='+today+'&to='+today+'&due=true'+(area?'&test=true':'')),
    api('finance/radar'+(area?'?test=true':'')),api('ki-assistent/actions'+(area?'?test=true':''))
  ]);
  if(token!==actionLoad||view!=='overview'||selected||area!==synthetic)return;
  const [requests,chats,finance,reviews,planner,radar,mira]=results.map(result=>result.status==='fulfilled'?result.value:null);
  const names=['Kundenwünsche','Kundennachrichten','Finanz- und Zustellhinweise','Preisprüfungen','Tagesplanung','Belegstatus','Mira-Aktionslog'];
  actionExtras={synthetic:area,today,portalRequests:requests?.requests,unreadChats:chats?.unread,finance,reviews:reviews?.items,planner,radar,mira,
    failed:names.filter((_,index)=>results[index].status==='rejected')};
  mountMiraOverview($('#today-proposals'),{api,synthetic:area,mira});
  const work=$('#overview-work'),radarRoot=$('#cockpit-radar-rows');
  if(!work||!radarRoot)return;
  const expanded=work.querySelector('.action-more')?.open,alertsOpen=work.querySelector('.cockpit-bank-alerts')?.open;
  const focus=work.contains(document.activeElement)?document.activeElement:null;
  const attributes=focus?[...focus.attributes].filter(attr=>attr.name.startsWith('data-')):[];
  work.innerHTML=overviewWorkHTML(areaOrders(),actionExtras);
  if(alertsOpen&&work.querySelector('.cockpit-bank-alerts'))work.querySelector('.cockpit-bank-alerts').open=true;
  if(expanded&&work.querySelector('.action-more'))work.querySelector('.action-more').open=true;
  if(attributes.length)[...work.querySelectorAll('button')].find(button=>attributes.every(attr=>button.getAttribute(attr.name)===attr.value))?.focus();
  if(focus?.matches('summary'))work.querySelector('.action-more summary')?.focus();
  radarRoot.innerHTML=radarMarkup(actionExtras,panelCounts.get().values?.mail);
  const status=$('#today-status');if(status)status.innerHTML=todayStatusHTML();
}
const ACTION_LEVELS={overdue:'Überfällig',today:'Heute',waiting:'Wartet auf Kunden'};
function actionItemHTML(item){
  if(item.alerts){
    const moneyFor=entry=>new Intl.NumberFormat('de-DE',{style:'currency',currency:/^[A-Z]{3}$/.test(entry.currency??'')?entry.currency:'EUR'}).format((entry.amount??0)/100);
    return `<details class="cockpit-bank-alerts"><summary>${item.alerts.length} abgelehnte ${item.alerts.length===1?'Zahlung':'Zahlungen'}</summary><ul>${item.alerts.map(entry=>
      `<li><span><strong>${esc(entry.label||'Qonto-Zahlung')}</strong><small>${esc(moneyFor(entry))} · ${esc(date(entry.at))}</small></span><button type="button" class="smallbtn" data-click="cockpitAlertDone" data-ids="${esc(entry.id)}">Erledigt</button></li>`).join('')}</ul>
      <button type="button" class="smallbtn" data-click="cockpitAlertDone" data-ids="${esc(item.alerts.map(entry=>entry.id).join(','))}">Alle erledigt</button></details>`;
  }
const target=item.control==='mira-log'?'data-mira-log-open':item.control?`data-click="${esc(item.control)}"`:item.orderId?`data-order="${esc(item.orderId)}" data-order-tab="${esc(item.tab)}"`:`data-view="${esc(item.view)}"`;const button=`<button type="button" class="agenda-item action-item level-${item.level}" data-action-kind="${esc(item.kind)}" data-action-id="${esc(item.id)}" ${target} aria-label="${esc(ACTION_LEVELS[item.level]+': '+item.label+', '+item.title+(item.detail?', '+item.detail:'')+'. Öffnen')}"><span class="agenda-kind">${ACTION_LEVELS[item.level]}</span><span class="agenda-main"><strong>${esc(item.label)}</strong><span>${esc(item.title)}${item.detail?' · '+esc(item.detail):''}</span></span><span class="agenda-when" aria-hidden="true">${icon('arrow')}</span></button>`;if(item.kind==='mail-problem'&&item.mailJobId)return `<div class="action-row">${button}<button type="button" class="smallbtn action-done" data-mail-ack="${esc(item.mailJobId)}" aria-label="${esc('E-Mail-Problem als erledigt markieren: '+item.title)}">${icon('check')} Erledigt</button></div>`;if(item.kind==='withdrawal'&&item.withdrawalId)return `<div class="action-row">${button}<button type="button" class="smallbtn action-done" data-withdrawal-reviewed="${esc(item.withdrawalId)}" aria-label="${esc('Widerruf als geprüft markieren: '+item.title)}">${icon('check')} Als geprüft markieren</button></div>`;if(item.kind!=='followup'||!item.orderId)return button;return `<div class="action-row">${button}<button type="button" class="smallbtn action-done" data-followup-done="${esc(item.orderId)}" data-note-index="${item.noteIndex}" data-note-at="${esc(item.noteAt??'')}" aria-label="${esc('Wiedervorlage erledigt: '+item.detail)}">${icon('check')} Erledigt</button></div>`;}
function actionsMenu(label,actions){
  return `<details class="context-actions"><summary aria-label="${esc(label)}" title="${esc(label)}"><span aria-hidden="true">…</span></summary>
    <div class="context-options">${actions}</div></details>`;
}
function loadingRows(label){
  return `<div class="loading-rows" role="status"><span class="visually-hidden">${esc(label)}</span><i></i><i></i></div>`;
}
function cockpitModel(orders,extras){return cockpitItems(buildActionCenter(orders,new Date(),{...extras,synthetic}),orders,extras);}
function overviewWorkHTML(orders,extras){
  const model=cockpitModel(orders,extras);
  const pending=state.settings.standaloneAuth&&!extras;
  const open=model.items.filter(item=>item.level!=='waiting'),more=[...open.slice(8),...model.items.filter(item=>item.level==='waiting')];
  const summary=Object.entries(model.counts).filter(([,count])=>count).map(([level,count])=>
    `<span data-level="${level}"><strong>${count}</strong>${{overdue:'überfällig',today:'heute',waiting:'wartend'}[level]}</span>`).join('');
  const rows=open.slice(0,8).map(actionItemHTML).join('');
  const status=extras?.failed.length?`<p class="operations-note attention" role="status">Daten fehlen für ${esc(extras.failed.join(', '))}. <button class="smallbtn" data-click="refresh">Erneut laden</button></p>`:'';
  return `${summary?`<div class="action-summary" aria-label="Anzahl nach Dringlichkeit">${summary}</div>`:''}${rows}
    ${more.length?`<details class="action-more"><summary>Weitere ${more.length} anzeigen</summary>${more.map(actionItemHTML).join('')}</details>`:''}
    ${pending?loadingRows('Offene Schritte werden geladen'):''}
    ${status}
    ${extras?.finance?.dunningTruncated?notice('Weitere Mahnstufen','Die Übersicht zeigt die ersten 100 fälligen Rechnungen. <a href="#finance-invoices">Rechnungen öffnen</a>'):''}`;
}
const portalStatus={offen:'offen',übernommen:'übernommen',erledigt:'erledigt',abgelehnt:'abgelehnt'};
async function loadPortalRequests(box,id){try{const {requests}=await api('portal-admin/requests?order='+encodeURIComponent(id));if(!box.isConnected||selected?.id!==id)return;const open=requests.filter(r=>r.status==='offen');if(!requests.length){box.innerHTML='';return;}box.innerHTML=`<div class="notice ${open.length?'':'blue'}">${icon(open.length?'warn':'lock')}<div><strong>${open.length?open.length+' offene Kundenwünsche aus dem Kundenportal':'Kundenwünsche aus dem Kundenportal'}</strong><ul class="timeline">${requests.map(r=>`<li><small>${date(r.createdAt)} · ${r.kind==='extras'?'Zusatzleistungen':r.kind==='details'?'Korrektur Anfragedaten':'Terminwunsch'} · ${esc(portalStatus[r.status]??r.status)}</small>${r.kind==='extras'?esc((r.extras??[]).map(e=>e.name+' ('+(e.countedCents===0?'ohne Aufpreis, gleiche Fläche':(e.inspect?'ab ':'')+money(e.countedCents??e.priceCents))+')').join(', ')):esc(r.wish??'')}${r.note?'<br>Hinweis: '+esc(r.note):''}${r.status==='offen'?`<div class="actions">${r.kind==='extras'?`<button class="smallbtn primary" data-click="portalRequest" data-request="${esc(r.id)}" data-decision="apply">In Leistungen übernehmen</button>`:`<button class="smallbtn" data-click="portalRequest" data-request="${esc(r.id)}" data-decision="done">Erledigt</button>`}<button class="smallbtn danger" data-click="portalRequest" data-request="${esc(r.id)}" data-decision="decline">Ablehnen</button></div>`:''}</li>`).join('')}</ul><small>Der Kunde sieht den Status im Portal. Benachrichtige ihn bei Bedarf im Kundenchat.</small></div></div>`;}catch{box.innerHTML='';}}
function markInquiryPhotos(gallery,id,count){
  inquiryPhotoCount.set(id,count);if(selected?.id!==id)return;
  const missing=$('[data-order-missing]');if(missing)missing.innerHTML=fehltHTML(selected,inquiryOptions(selected));
  const row=gallery.closest('tr');if(row&&!count&&anfrageAngaben(selected,{fotos:count}).fehlt.some(item=>item.feld==='fotos')){row.dataset.missing='true';if(!row.querySelector('.inquiry-open'))gallery.insertAdjacentHTML('beforebegin','<span class="inquiry-open">Fehlt noch</span>');}
}
async function loadBookingPhotos(gallery,id,sync=true){try{gallery.textContent='Buchungsaufnahmen werden geladen …';const photoData=await api(state.settings.standaloneAuth?'bookingphotos?id='+encodeURIComponent(id)+(sync?'':'&sync=false'):'websitephotos/'+id);const photos=Array.isArray(photoData)?photoData:photoData.photos;if(!gallery.isConnected)return;if(gallery.hasAttribute('data-inquiry-photos')){const fullGallery=document.querySelector('[data-offer-photos]');const shown=photos.filter(p=>p.mime.startsWith('image/')&&p.source!=='Kundenchat');gallery.innerHTML=shown.map(p=>`<a class="inquiry-photo-btn" href="${esc(p.url)}" data-file-preview="${esc(p.mime)}" data-file-name="${esc(p.name)}"><img loading="lazy" src="${esc(p.url)}" alt="${esc(p.name)}"></a>`).join('')||'<span class="inquiry-empty">Keine Fotos vorhanden</span>';markInquiryPhotos(gallery,id,shown.length);if(!fullGallery)return;gallery=fullGallery;}gallery.innerHTML=photos.length?photos.map(p=>{const asset=typeof p.url==='string'?p.url.match(/^\/api\/asset\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i):null;if(p.mime.startsWith('video/'))return `<video controls playsinline preload="metadata" src="${esc(p.url)}" aria-label="${esc(p.name)}"></video>`;if(!p.mime.startsWith('image/'))return `<a href="${esc(p.url)}" data-file-preview="${esc(p.mime)}" data-file-name="${esc(p.name)}">${esc(p.name)} öffnen</a>`;return `<figure class="photo-card"><a href="${esc(p.url)}" ${asset?'data-file-preview="'+esc(p.mime)+'" data-file-name="'+esc(p.name)+'"':'target="_blank" rel="noreferrer"'}><img src="${esc(p.url)}" alt="${esc(p.name)}"></a><figcaption>${esc(p.source??'Auftragsfoto')}</figcaption>${asset&&state.settings.standaloneAuth&&['Website-Anfrage','WhatsApp','Direkt im Panel'].includes(p.source)?`<div class="assistant-vehicle" data-assistant-vehicle="${asset[1]}"></div>`:''}</figure>`;}).join(''):'<p class="hint">Keine Buchungsaufnahmen vorhanden.</p>';for(const root of gallery.querySelectorAll('[data-assistant-vehicle]'))attachVehicleAssistant(root,root.dataset.assistantVehicle,{synthetic});if(photoData.warning)gallery.insertAdjacentHTML('beforeend','<p class="hint">'+esc(photoData.warning)+' · Geschützte Kopien bleiben verfügbar.</p>');}catch(error){gallery.textContent=error.message;}}
// Zusammengehörige Seiten stehen als Segmente oben: Webseite (Fotos · Einzelpreise · Pakete & Texte) und auf dem Handy das Postfach (E-Mail · Nachrichten).
function areaTabs(){
  if(!state.settings.standaloneAuth)return '';
  const tab=(id,label)=>`<button type="button" data-view="${id}" ${view===id?'aria-current="page"':''}>${label}</button>`;
  return `<nav class="area-tabs" aria-label="Bereiche der Webseite">${tab('website','Fotos')}${tab('services','Einzelpreise')}${state.datenkern===true?'<a href="/webseite-preise">Pakete &amp; Texte</a>':''}</nav>`;
}
// Wegweiser: was man an der Webseite ändern kann, in Alltagssprache.
function webseiteWegweiser(){
  if(!state.settings.standaloneAuth)return '';
  const link=(ziel,titel,text)=>`<a href="/webseite-preise#${ziel}"><strong>${titel}</strong><small>${text}</small></a>`;
  return `<section class="card formsection webseite-wege" aria-labelledby="webseite-wege-titel"><h2 id="webseite-wege-titel">Was möchtest du ändern?</h2><p class="hint">Fotos tauschst du direkt hier unten. Alles wird erst sichtbar, wenn du auf „Veröffentlichen“ tippst.</p><div class="webseite-wege-liste">
    ${state.datenkern===true?link('bearbeiten','Preise','Pakete, Express und Extras')+link('leistungen','Leistungstexte','Was jede Leistung beschreibt')+link('faq','Fragen &amp; Antworten','Die FAQ auf den Seiten')+link('oeffnungszeiten','Öffnungszeiten','Woche und besondere Tage')+link('orte','Orte','Hol- und Bringservice'):''}
    <button type="button" data-view="services"><strong>Lederreparatur</strong><small>Preise, die nur auf der Webseite stehen</small></button></div>
    <p class="hint">Nicht im Panel änderbar: der Startfilm mit den Autos, Design und Aufbau der Seiten. Dafür Claude Bescheid geben.</p></section>`;
}
function postTabs(){
  if(!state.settings.standaloneAuth||selected||!['mailbox','inbox'].includes(view))return '';
  const tab=(id,label,count)=>`<button type="button" data-view="${id}" ${view===id?'aria-current="page"':''}>${label}<span class="navcount" ${count} hidden></span></button>`;
  return `<nav class="area-tabs post-tabs" aria-label="Postfach">${tab('mailbox','E-Mail','data-mail-count')}${tab('inbox','Nachrichten','data-unified-count')}</nav>`;
}
function screen(){
  if(view==='overview')return overview();
  if(['finance','orders','inbox','mailbox'].includes(view))return sectionHTML();
  const back=`<nav class="section-back ${['customers','documents','website','services','prices','dilution','calendar'].includes(view)||view.startsWith('finance')||view==='settings'&&location.hash==='#settings'?'top-level-back':''}"><button type="button" class="button" data-click="backSection">${icon('back')} Zurück</button></nav>`;
  if(view==='settings')return settingsPage(back);
  return back+sectionHTML();
}
function sectionHTML(){if(view.startsWith('finance'))return financePage();switch(view){case'requests':return requestsPage();case'active':return activePage();case'orders':return ordersPage();case'trash':return trashPage();case'customers':return customersPage();case'business':return state.settings.standaloneAuth?heading('Firmenkunden')+'<div id="business-root"></div>':overview();case'calendar':return calendarPage();case'protocols':return protocolsPage();case'documents':return state.settings.standaloneAuth?'<section id="document-library" class="cloud" aria-labelledby="cloud-title"></section>':overview();case'finance':return financePage();case'care':return carePage();case'inbox':return state.settings.standaloneAuth?'<div id="unified-inbox-root"></div>':overview();case'mailbox':return state.settings.standaloneAuth?`<div id="mailbox-root" class="mailbox-root" ${mobileTasks?'data-open-tasks="1"':''} ${mailboxSection?'data-open-section="'+mailboxSection+'"':''}></div>`:overview();case'website':return heading('Webseite')+areaTabs()+webseiteWegweiser()+'<section class="card formsection" id="webseite-fotos" aria-label="Fotos der Webseite"></section><details class="card altbestand"><summary><span><strong>Älterer Katalog</strong><small>Wirkt nicht auf die Webseite. Preise, Leistungen und Texte änderst du unter „Pakete und Texte“.</small></span></summary><div id="website-catalog" data-section="studio"></div></details>';case'services':return heading(state.settings.standaloneAuth?'Webseite':'Dienstleistungen')+areaTabs()+servicesHTML(state.servicePrices,synthetic);case'prices':return heading('Preisrechner')+priceQuickHTML();case'system':return systemStatusHTML(state,synthetic);case'dilution':return heading('Mischverhältnisrechner')+'<section class="card formsection">'+dilutionCalculatorHTML()+'</section>';default:return overview();}}
function overview(){
  const orders=areaOrders(),extras=overviewExtras(),month=monthPayments(orders);
  const terms=cockpitTerms,stages=new Map();
  for(const order of orders)stages.set(order.status,(stages.get(order.status)??0)+1);
  const pipeline=OPEN_STATES.map(status=>`<li><a href="${orderStatusHash(status)}" data-view="orders" data-stage="${esc(status)}" data-populated="${stages.has(status)}"><span>${esc(status)}</span><strong>${stages.get(status)??0}</strong></a></li>`);
  return `<div class="overview-shell cockpit-shell">
    <header class="cockpit-head"><div><p>${esc(cockpitDay())}</p><h1>${terms.overview}</h1></div>
      <button type="button" class="primary" data-click="create">${icon('plus')} ${synthetic?terms.sandboxRequest:terms.request}</button></header>
    <div class="cockpit-kpis" aria-label="Kennzahlen">
      <a class="card cockpit-kpi" href="#action-center" data-click="cockpitToday"><span>${terms.open}</span><strong id="cockpit-open-count" data-today-total>${esc(panelCounts.text('total'))}</strong></a>
      <a class="card cockpit-kpi" href="#active" data-view="active"><span>${terms.running}</span><strong>${runningWork(orders)}</strong></a>
      <a class="card cockpit-kpi overview-payment" href="#finance" data-view="finance" title="Erfasste Zahlungseingänge im laufenden Monat · ${esc(month.label)}"><span>${terms.revenue}</span><strong class="money">${money(month.cents)}</strong></a></div>
    <section class="card operations-panel compact action-center" id="action-center" aria-labelledby="action-center-title" tabindex="-1">
      <div class="card-title"><h2 id="action-center-title">${terms.today}</h2>
      ${actionsMenu('Weitere Aktionen für heute','<button type="button" data-click="today">Planung öffnen</button><button type="button" data-click="refresh">Aktualisieren</button><button type="button" data-view="system">System &amp; Status</button>')}</div>
      ${todayGroupsHTML()}
      <div id="overview-work">${overviewWorkHTML(orders,extras)}</div>
    </section>
    <div class="cockpit-side">
    ${state.settings.standaloneAuth?'<details id="today-proposals" class="mira-overview"><summary><span aria-live="polite">Mira · Wird geladen …</span></summary><div data-mira-overview></div></details>':''}
    <nav class="card cockpit-pipeline" aria-label="${terms.orderPipeline}"><h2>${terms.orders}</h2><ol class="workflow-stages">${pipeline.join('')}</ol></nav>
    <aside class="card cockpit-radar" aria-labelledby="cockpit-radar-title"><h2 id="cockpit-radar-title">${terms.radar}</h2>
      <div id="cockpit-radar-rows">${radarMarkup(extras,panelCounts.get().values?.mail)}</div>
      ${!state.settings.numberAudit&&!synthetic?'<a class="cockpit-radar-foot" href="#settings-nummern">Nummernstand abgleichen</a>':''}
    </aside></div></div>`;
}
function trashTable(orders){return `<div class="tablewrap"><table class="order-table trash-table"><thead><tr><th scope="col">Auftrag / Kunde</th><th>${esc(state.company?.terms?.object??'Objekt')}</th><th>Gelöscht</th><th>Grund</th><th>Status davor</th><th></th></tr></thead><tbody>${orders.map(o=>`<tr><td><strong class="sub order-name">${esc(o.source.name||'Ohne Namen')}</strong></td><td class="order-subject">${esc([o.wg,o.source.vehicle].filter(Boolean).join(' · '))}</td><td>${esc(date(o.trash.deletedAt))}</td><td>${esc(o.trash.reason||'Kein Grund angegeben')}</td><td><span class="was-status">${esc(o.status)}</span></td><td class="trash-actions"><button type="button" class="smallbtn" data-order="${o.id}">Ansehen</button><button type="button" class="smallbtn primary" data-click="restoreRow" data-id="${o.id}">Wiederherstellen</button></td></tr>`).join('')}</tbody></table></div>`;}
function trashPage(){const q=query.toLowerCase();const os=(state.trash??[]).filter(o=>o.synthetic===synthetic).filter(o=>(o.wg+' '+o.source.name+' '+o.source.vehicle).toLowerCase().includes(q));return heading('Papierkorb')+notice('Kundenlinks und automatische Abläufe pausieren','Bisherige Kundenlinks bleiben gesperrt; vorbereiteter Versand wird nicht automatisch wiederholt. Neue fällige Abläufe folgen deinen bestehenden Freigaben.',true)+(os.length?trashTable(os):empty('Papierkorb ist leer','Gelöschte Aufträge erscheinen hier.'));}
function trashDetail(o){return heading(esc(o.wg)+' · Papierkorb',esc(o.source.name||'Ohne Namen'),'<button data-click="back">Zurück</button><button class="primary" data-click="restoreOrder">Auftrag wiederherstellen</button>')+notice('Auftrag gelöscht',date(o.trash.deletedAt)+(o.trash.reason?' · '+esc(o.trash.reason):'')+'. Zum Bearbeiten zuerst wiederherstellen.')+'<section class="card formsection">'+pairs({'Kunde':o.source.name,'Fahrzeug':o.source.vehicle,'Status':o.status})+['intake','return'].filter(k=>o[k]).map(k=>'<details class="protocolreview"><summary>'+ (k==='intake'?'Annahmeprotokoll':'Übergabeprotokoll')+'</summary>'+protocolSummaryHTML(o[k],{kind:k})+signatureImage(o[k].customerSignature)+(state.settings.standaloneAuth?'<a class="button" data-file-preview="application/pdf" href="/api/protocol/pdf?id='+encodeURIComponent(o.id)+'&kind='+k+'">PDF</a>':'')+historyHTML(o,k)+'</details>').join('')+(o.invoice?invoiceResultHTML(o).replace(/<button\b[^>]*>[\s\S]*?<\/button>/g,''):'')+'<button data-click="audit">Änderungsprotokoll ansehen</button></section>';}
function requestsPage(){return ordersPage('requests');}
function activePage(){return ordersPage('active');}
const orderStatusHash=status=>status==='Alle'?'#orders':'#orders?status='+encodeURIComponent(status);
function statusFromRoute(hash){
  const status=new URLSearchParams(hash.split('?')[1]).get('status');
  return STATES.includes(status)?status:'Alle';
}
function backDestination(){
  const from=history.state?.wgFrom;
  if(from?.startsWith('#orders?')||menus.some(([id])=>from==='#'+id))return from;
  if(selected)return '#orders';
  return parentView(view)!==view?'#'+parentView(view):'#overview';
}

function ordersPage(group=view==='requests'?'requests':view==='active'?'active':orderGroup){const primary=['Preise prüfen','Angebot offen','In Arbeit','Erledigt'],secondary=STATES.filter(status=>!primary.includes(status)),groups=[['all','Alle'],['requests','Anfragen'],['active','Laufend'],['closed','Abgeschlossen']],groupButton=([id,label])=>`<button type="button" data-order-group="${id}" class="${group===id?'active':''}" aria-pressed="${group===id}">${label}</button>`,filterButton=s=>`<button data-filter="${s}" class="${filter===s?'active':''}" aria-pressed="${filter===s}">${s}</button>`,matchesGroup=o=>group==='requests'?['Preise prüfen','Angebot offen'].includes(o.status):group==='active'?['Angenommen','Termin verbindlich','In Arbeit'].includes(o.status):group==='closed'?['Erledigt','Bezahlt','Abgelehnt','Storniert','Abgelaufen'].includes(o.status):true,rows=list().filter(matchesGroup).filter(o=>filter==='Alle'||o.status===filter||filter==='Erledigt'&&o.status==='Bezahlt');const shown=filter!=='Alle'?sortByUrgency(rows,buildActionCenter(rows,new Date(),{...overviewExtras(),synthetic}).items):rows;return heading('Aufträge','',`${(state.websiteInbox??[]).some(row=>!row.order_id&&row.validation==='ready')?'<button type="button" class="smallbtn" data-click="import" aria-label="Website-Anfragen übernehmen" title="Neue Website-Anfragen übernehmen">↻</button>':''}<button class="primary" data-click="create">${icon('plus')} ${synthetic?'Testauftrag':'Neue Anfrage'}</button>`)+`<section class="card order-directory"><div class="toolbar" aria-label="Aufträge gruppieren und nach Status filtern"><div class="order-groups" role="group" aria-label="Aufträge gruppieren">${groups.map(groupButton).join('')}</div><div class="order-filters" role="group" aria-label="Nach Status filtern">${primary.map(filterButton).join('')}<select class="order-status-select" id="order-status-select" aria-label="Weitere Statusfilter"><option value="Alle">Filter</option>${secondary.map(status=>`<option value="${esc(status)}" ${status===filter?'selected':''}>${esc(status)}</option>`).join('')}</select></div></div>${table(shown)}</section>`;}
const digits=value=>String(value??'').replace(/[^0-9+]/g,'');
const whatsapp=phone=>{let d=digits(phone).replace(/^\+/,'');if(d.startsWith('00'))d=d.slice(2);else if(d.startsWith('0'))d='49'+d.slice(1);return d.length>=8?'https://wa.me/'+d:'';};
const maps=address=>address?'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(address):'';
function contactLinks(c,compact=false){const wa=whatsapp(c.phone),map=maps([c.address,c.city].filter(Boolean).join(', '));const label=(name,glyph)=>compact?icon(glyph):name;return `${c.phone?`<a class="button" href="tel:${esc(digits(c.phone))}" aria-label="Anrufen" title="Anrufen">${label('Anrufen','phone')}</a>`:''}${wa?`<a class="button" href="${esc(wa)}" target="_blank" rel="noreferrer" aria-label="WhatsApp" title="WhatsApp">${label('WhatsApp','chat')}</a>`:''}${c.email?`<a class="button" href="#mailbox" data-compose-contact="${esc(c.email)}" data-contact-name="${esc(c.name||c.company||'')}" aria-label="E-Mail" title="E-Mail">${label('E-Mail','mail')}</a>`:''}${map?`<a class="button" href="${esc(map)}" target="_blank" rel="noreferrer" aria-label="Navigation" title="Navigation">${label('Navigation','map')}</a>`:''}`;}
function customersPage(){
  return heading('Kunden','',`<button class="primary" data-click="newCustomer">${icon('plus')} Neuer Kunde</button>`)+
    `<nav class="area-choices customer-directory-nav" aria-label="Kundenbereiche"><button data-view="care">Kundenbetreuung</button><button data-view="protocols">${esc(state.company?.terms?.protocols??'Protokolle')}</button>${state.settings.standaloneAuth?'<button data-view="business">Firmenkunden</button>':''}</nav><section class="card customer-directory"><div class="toolbar"><input id="customer-search" type="search" placeholder="Name, Telefon, E-Mail oder Kennzeichen" aria-label="Kunden suchen" value="${esc(customerQuery)}"></div>
    <div id="customer-list">${loadingRows('Kunden werden geladen')}</div></section>`;
}
function displayPhone(value){
  const number=String(value).replace(/[()\s-]/g,'').replace(/^00/,'+').replace(/^0(?=\d)/,'+49');
  return number.replace(/^(\+49)(1\d{2})(\d+)$/,'$1 $2 $3');
}
function customerRows(customers){
  if(!customers.length)return `<p class="directory-empty">${customerQuery?'Kein Kunde gefunden.':'Noch keine Kunden.'}</p>`;
  return `<ul class="customer-rows">${customers.map(c=>{
    const name=c.name||c.company||'Ohne Namen',contact=c.phone?displayPhone(c.phone):c.email;
    return `<li><button type="button" class="customer-identity" data-customer="${esc(c.id)}" aria-label="${esc('Kundenakte öffnen · '+name)}">
      <strong>${esc(name)}</strong>${contact?`<span>${esc(contact)}</span>`:''}</button><span class="customer-count">${c.orderCount} ${c.orderCount===1?'Auftrag':'Aufträge'}</span>
      ${actionsMenu('Aktionen für '+name,`<button type="button" data-new-order="${esc(c.id)}">Neue Anfrage</button>${contactLinks(c)}`)}</li>`;
  }).join('')}</ul>`;
}
let customerLoad=0;
async function loadCustomers(){
  const target=$('#customer-list'),term=customerQuery,area=synthetic,token=++customerLoad;
  if(!target)return;
  const current=()=>target.isConnected&&token===customerLoad&&term===customerQuery&&area===synthetic;
  try{
    const result=await api('customers?q='+encodeURIComponent(term)+(area?'&test=true':''));
    if(current())target.innerHTML=customerRows(result.customers);
  }catch{
    if(current())target.innerHTML='<p class="directory-empty" role="status">Kunden konnten nicht geladen werden. <button class="smallbtn" data-click="retryCustomers">Erneut laden</button></p>';
  }
}
function mountCustomers(){
  loadCustomers();
  $('#customer-search')?.addEventListener('input',e=>{
    customerQuery=e.target.value;clearTimeout(customerTimer);customerTimer=setTimeout(loadCustomers,250);
  });
}
const customerFields=c=>`<div class="grid2">${input('Name','name','text',c.name)}${input('Firma','company','text',c.company)}${input('Telefon','phone','tel',c.phone)}${input('E-Mail','email','email',c.email)}${input('Adresse','address','text',c.address)}${input('Ort','city','text',c.city)}</div>${input('Abweichende Rechnungsadresse','billingAddress','text',c.billingAddress)}<label>Notiz<textarea name="note">${esc(c.note)}</textarea></label><label class="check"><input type="checkbox" name="reviewConsent" ${c.reviewConsent?'checked':''}>Einwilligung zur Bewertungsmail liegt vor.</label>`;
const vehicleFields=v=>`<div class="grid2">${input('Kennzeichen','plate','text',v.plate,'autocapitalize="characters"')}${input('Bezeichnung','label','text',v.label)}${input('Marke','make','text',v.make)}${input('Modell','model','text',v.model)}${input('Farbe','color','text',v.color)}${input('Baujahr','year','number',v.year??'','min="1900" max="2100"')}${input('FIN','vin','text',v.vin)}${v.holderName?input('Halter laut Fahrzeugschein','holderName','text',v.holderName,'readonly'):''}${v.firstRegistered?input('Erstzulassung','firstRegistered','date',v.firstRegistered,'readonly'):''}<label>Fahrzeugklasse<select name="classId"><option value="">—</option>${vehicleClasses.map(k=>`<option value="${k.id}" ${k.id===v.classId?'selected':''}>${esc(k.label)}</option>`).join('')}</select></label></div><label>Notiz<textarea name="note">${esc(v.note)}</textarea></label>`;
async function customerModal(id,stillHere=()=>true){const d=id?await api((state.settings.standaloneAuth?'customer-record/':'customer/')+encodeURIComponent(id)):{customer:{},vehicles:[],orders:[]};if(!stillHere())return;const c=d.customer,object=state.company?.terms?.object??'Objekt';modal(id?'Kundenakte · '+esc(c.name||c.company||'Ohne Namen'):'Neuer Kunde',`${id?`<nav class="order-contact" aria-label="Kontakt">${contactLinks(c,true)}<button type="button" class="smallbtn" data-click="editCustomerContact" aria-label="Kontaktdaten bearbeiten">${icon('settings')}</button><button type="button" class="smallbtn" data-ki-mobile aria-label="Mira in der Kundenakte öffnen">Mira</button></nav>`+(c.synthetic?'':inviteButton('customer',c.id,c.email))+customerRecordHTML(d,state.company?.terms):''}<details ${id?'':'open'}><summary>Kontaktdaten bearbeiten</summary><form id="customerform" data-id="${esc(c.id??'')}" data-version="${c.version??''}">${customerFields(c)}<div class="actions">${contactLinks(c)}<button class="primary" type="submit">Kunde speichern</button></div><div class="error" id="modal-error"></div></form></details>${id?`<div class="sectiontitle">${esc(state.company?.terms?.objects??'Objekte')}</div>${d.vehicles.map(v=>`<details class="protocolreview"><summary>${esc([v.label,v.plate].filter(Boolean).join(' · ')||object)}</summary><form class="vehicleform" data-id="${esc(v.id)}" data-version="${v.version??''}">${vehicleFields(v)}<button type="submit">${esc(object)} speichern</button><div class="error"></div></form></details>`).join('')}<details class="protocolreview"><summary>${esc(state.company?.terms?.object??'Objekt')} hinzufügen</summary><form class="vehicleform" data-customer="${esc(c.id)}">${vehicleFields({})}<button type="submit">${esc(object)} anlegen</button><div class="error"></div></form></details>${d.record?'':`<div class="sectiontitle">Aufträge</div>${d.orders.length?`<ul class="timeline">${d.orders.map(o=>`<li><a href="#auftrag=${o.id}" data-order="${o.id}">${esc(o.wg)}</a> · ${esc(o.status)}<small>${date(o.updatedAt)}</small></li>`).join('')}</ul>`:'<p class="hint">Noch keine Aufträge.</p>'}`}${(c.history??[]).length?`<details><summary>Änderungsverlauf</summary><ul class="timeline">${c.history.slice().reverse().map(h=>`<li><small>${date(h.at)}</small>${esc(Object.entries(h.before).map(([k,v])=>k+': '+(v??'—')).join(' · '))}</li>`).join('')}</ul></details>`:''}`:''}`,id?`<div class="actions record-footer"><button class="primary" data-new-order="${esc(c.id)}">Neue Anfrage</button></div>`:'');mountCustomerRecord($('#modal'),{openCenter:()=>{if(!confirmDiscard())return;$('#modal').close();location.hash='mailbox';}});}
async function newOrderFor(customerId){const d=await api('customer/'+encodeURIComponent(customerId));manualCreateModal({synthetic,modal,customer:d.customer,vehicles:d.vehicles});}
function durationLabel(minutes){const hours=Math.floor(minutes/60),rest=minutes%60;return hours?`${hours} Std.${rest?' '+rest+' Min.':''}`:`${minutes} Min.`;}
function operationItemHTML(item){if(item.event)return `<article class="agenda-item"><time>${esc(item.event.start??'Ganztägig')}</time><strong>${esc(item.event.title)}</strong></article>`;const o=item.order;const kind=item.kind==='appointment'?(item.proposed?'Terminvorschlag':o.status==='In Arbeit'?'Laufende Arbeit':'Termin'):item.kind==='followup'?'Wiedervorlage':'Rechnungsfrist';const when=item.kind==='appointment'?date(item.order.appointment.start):invoiceGermanDay(item.day);const detail=item.kind==='appointment'?[o.source.vehicle,item.minutes?durationLabel(item.minutes):''].filter(Boolean).join(' · '):item.kind==='followup'?item.note.note:`${money(item.amountCents)} · ${o.invoice.number||'Qonto-Rechnung'} · unbezahlt`;return `<button type="button" class="agenda-item ${item.kind}${item.proposed?' proposed':''}" data-order="${esc(o.id)}" aria-label="${esc(kind+', '+when+', '+o.wg+', '+(o.source.name||'Ohne Namen')+'. Auftrag öffnen')}"><span class="agenda-kind">${esc(kind)}</span><span class="agenda-main"><strong>${esc(o.wg)} · ${esc(o.source.name||'Ohne Namen')}</strong><span>${esc(detail||'Auftrag öffnen')}</span></span><span class="agenda-when">${esc(when)}<small>Auftrag öffnen →</small></span></button>`;}
function operationDayLabel(day,today){if(day===today)return 'Heute · '+invoiceGermanDay(day);return new Intl.DateTimeFormat('de-DE',{weekday:'long',day:'2-digit',month:'2-digit',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));}
function operationsAgendaHTML(model,compact=false,extraCount=0){const items=[...model.overdue,...model.upcoming];const shown=compact?items.slice(0,5):items;const list=shown.length?shown.map(operationItemHTML).join(''):'<div class="agenda-empty"><strong>Keine Termine oder Fristen im Planungszeitraum</strong><span>Neue Einträge erscheinen hier automatisch aus deinen bestehenden Aufträgen.</span></div>';return `<section class="card operations-panel ${compact?'compact':''}" aria-labelledby="${compact?'overview-agenda-title':'calendar-agenda-title'}"><div class="card-title"><div><h2 id="${compact?'overview-agenda-title':'calendar-agenda-title'}">${compact?'Jetzt & als Nächstes':'Deine nächsten 7 Tage'}</h2><small>${compact?'Dringendes zuerst, danach chronologisch.':'Termine, Wiedervorlagen und unbezahlte Rechnungsfristen.'}</small></div>${compact?'<button class="smallbtn" data-view="calendar">Planung öffnen →</button>':''}</div>${compact?'':`<div class="operations-summary"><div><span>Termine heute</span><strong>${model.summary.todayAppointments}</strong><small>${model.summary.proposedAppointments} Vorschläge in 7 Tagen</small></div><div><span>Gebuchte Zeit heute</span><strong>${durationLabel(model.summary.todayMinutes)}</strong></div><div><span>Wiedervorlagen fällig</span><strong>${model.summary.followUpsDue}</strong><small>Aus der Kundenbetreuung</small></div><div class="${model.summary.overdueInvoiceCents?'attention':''}"><span>Überfällige Rechnungen</span><strong>${money(model.summary.overdueInvoiceCents)}</strong><small>Offene Rechnungen</small></div></div>`}${!compact&&model.overdue.length?`<section class="agenda-overdue" aria-label="Überfällige Einträge"><h3>Zurückliegend · Handlungsbedarf</h3>${model.overdue.map(operationItemHTML).join('')}</section>`:''}${compact?list:model.days.map(group=>`<section class="agenda-day"><h3>${esc(operationDayLabel(group.day,model.today))}</h3>${group.items.map(operationItemHTML).join('')}</section>`).join('')}${!compact&&!items.length&&!extraCount?list:''}</section>`;}
function planningOptions(){
  const connected=state.integrationReady?.calendar&&state.settings.calendarOAuth;
  const connectionLabel=connected?(state.settings.calendarSyncApproved?'Google-Kalender geprüft · Abgleich freigegeben':'Google-Kalender geprüft · Abgleich nicht freigegeben'):'Privater Kalenderexport verfügbar';
  return {offset:calendarOffset,selectedDay:calendarDay,synthetic,connectionLabel,mode:calendarMode,onSelect:day=>{calendarDay=day;calendarOffset=calendarOffsetFor(day);render();}};
}
function mountPlanning(){
  const root=$('#day-planner-root');if(root){mountDayPlanner(root,{api,orders:list(),linkedOrders:state.orders.filter(order=>order.synthetic===synthetic),options:planningOptions()});}
}
async function previewCalendarRange(from,to){
  const orders=list(),feed=await loadCalendarFeed(api,orders,from,to,synthetic);
  const model=buildOperations(orders,new Date(from+'T12:00:00Z'),Math.round((Date.parse(to)-Date.parse(from))/86400000));
  for(const item of [...model.overdue,...model.upcoming]){
    if(item.day>=to||item.day<from)continue;
    if(item.kind==='appointment')continue;
    feed.events.push({id:item.kind+':'+item.order.id+':'+item.sortAt,day:item.day,start:'',order:item.order,title:(item.kind==='invoice'?'Offene Rechnung':'Wiedervorlage')+' · '+item.order.wg});
  }
  feed.events.sort((a,b)=>a.day.localeCompare(b.day)||(a.start??'').localeCompare(b.start??''));
  return feed;
}
function calendarPage(){return heading('Kalender')+(state.settings.standaloneAuth?'<div id="day-planner-root"></div><div id="calendar-sources-root"></div>':calendarWorkspaceHTML(list(),planningOptions())+operationsAgendaHTML(buildOperations(list())));}

function protocolsPage(){const os=list().filter(o=>o.intake||o.return||o.pending?.intake||o.pending?.return);return heading(state.company?.terms?.protocols??'Protokolle')+(os.length?table(os):empty('Noch keine '+(state.company?.terms?.protocols??'Protokolle'),'Das Annahmeprotokoll erstellst du im Auftrag oder in der Vor-Ort-App.'));}
function financePage(){
  if(!state.settings.standaloneAuth&&!['finance','finance-invoices'].includes(view))return heading('Finanzen')+notice('Finanzdaten nicht verfügbar','Bitte im Betreiberpanel anmelden.');
  if(!financeSection(view))return financeMarkup('finance-bank').replace('id="finance-workspace"','').replace('<h1>Finanzen</h1>',heading(view==='finance-cash'?'Barkasse':'Private Vorgänge'))+'<div id="accounting-root"></div>';
  return financeMarkup(view);
}
async function loadFinanceTaxProfile(root){
  try{
    const {profile}=await api('accounting'+(synthetic?'?test=true':''));
    if(!root.isConnected)return;
    root.innerHTML='<dl class="fz-detail-data">'+Object.entries(taxFields).map(([key,[label]])=>'<div><dt>'+label+'</dt><dd>'+esc(taxLabel(key,profile[key]))+'</dd></div>').join('')+'</dl><button type="button" data-tax-edit>Steuerprofil bearbeiten</button>';
    root.querySelector('[data-tax-edit]').disabled=synthetic;
    root.querySelector('[data-tax-edit]').onclick=()=>{
      const uniqueOptions=(choices,current)=>{
        const seen=new Map();
        for(const [value,name] of Object.entries(choices)){
          if(!seen.has(name)||value===current)seen.set(name,value);
        }
        return [...seen.entries()].map(([name,value])=>`<option value="${value}" ${value===current?'selected':''}>${name}</option>`).join('');
      };
      const fields=Object.entries(taxFields).map(([key,[label,choices]])=>`<label>${label}<select name="${key}" required>${uniqueOptions(choices,profile[key])}</select></label>`).join('');
      const dialog=modal('Steuerprofil bearbeiten','<form data-tax-form>'+fields+'<p class="error" role="status"></p><button class="primary">Speichern</button></form>');
      const form=dialog.querySelector('[data-tax-form]');
      form.onsubmit=async event=>{event.preventDefault();form.querySelector('button').disabled=true;
        try{await api('accounting/profile',{values:Object.fromEntries(new FormData(form)),previous:Object.fromEntries(Object.keys(taxFields).map(k=>[k,profile[k]]))});dialog.close();await loadFinanceTaxProfile(root);}
        catch(error){form.querySelector('[role=status]').textContent=error.message;}finally{form.querySelector('button').disabled=false;}
      };
    };
  }catch(error){if(root.isConnected)root.textContent=error.message;}
}
function careFollowups(orders){const today=invoiceToday();return orders.flatMap(o=>(o.notes??[]).map((n,index)=>({n,index})).filter(({n})=>/^\d{4}-\d{2}-\d{2}$/.test(n.followUp??'')&&!n.doneAt).map(({n,index})=>({note:n,index,order:o,overdue:n.followUp<today,today:n.followUp===today}))).sort((a,b)=>a.note.followUp.localeCompare(b.note.followUp)||a.order.wg.localeCompare(b.order.wg));}
function careFollowupHTML(item){const {note:n,order:o,overdue,today}=item;return `<div class="care-queue-row"><button type="button" class="care-queue-item${overdue?' overdue':''}" data-order="${esc(o.id)}" data-order-tab="notes"><span class="care-queue-date">${overdue?'Überfällig':today?'Heute':'Geplant'}<strong>${esc(invoiceGermanDay(n.followUp))}</strong></span><span class="care-queue-main"><strong>${esc(o.wg)} · ${esc(o.source.name||'Ohne Namen')}</strong><span>${esc(n.note||'Wiedervorlage ohne Notiz')}</span><small>${esc([n.kind,o.source.vehicle].filter(Boolean).join(' · '))}</small></span><span class="care-queue-open">Auftrag öffnen →</span></button><button type="button" class="smallbtn action-done" data-followup-done="${esc(o.id)}" data-note-index="${item.index}" data-note-at="${esc(n.at??'')}" aria-label="${esc('Wiedervorlage erledigt: '+(n.note||'Wiedervorlage ohne Notiz'))}">${icon('check')} Erledigt</button></div>`;}
function carePage(){const notes=list().flatMap(o=>(o.notes??[]).map(n=>({...n,o}))).sort((a,b)=>b.at.localeCompare(a.at));const followups=careFollowups(list()),overdue=followups.filter(item=>item.overdue),today=followups.filter(item=>item.today),upcoming=followups.filter(item=>!item.overdue&&!item.today);const queue=[...overdue,...today,...upcoming];return heading('Kundenbetreuung')+`<div class="care-summary" aria-label="Betreuungsüberblick"><div class="card${overdue.length?' attention':''}"><span>Überfällig</span><strong>${overdue.length}</strong></div><div class="card"><span>Heute</span><strong>${today.length}</strong></div><div class="card"><span>Kommend</span><strong>${upcoming.length}</strong></div></div><section class="card care-queue"><div class="card-title"><div><h2>Wiedervorlagen nach Fälligkeit</h2><small>Aus den vorhandenen Auftragsnotizen · älteste zuerst</small></div></div>${queue.length?queue.map(careFollowupHTML).join(''):empty('Keine Wiedervorlagen geplant','Öffne einen Auftrag → Betreuung & Verlauf und speichere eine Notiz mit Wiedervorlagedatum.')}</section><div class="columns sectiongap"><section class="card"><div class="card-title"><h2>Betreuungsverlauf</h2></div>${notes.length?`<div class="card-body"><ul class="timeline">${notes.map(n=>`<li><small>${date(n.at)} · ${esc(n.o.wg)} · ${esc(n.kind)}${n.followUp?' · Wiedervorlage '+esc(n.followUp):''}</small><strong>${esc(n.o.source.name)}</strong><p>${esc(n.note)}</p><button class="smallbtn" data-order="${n.o.id}">Auftrag öffnen</button></li>`).join('')}</ul></div>`:empty('Noch keine Betreuungsnotizen','Öffne eine Kundenakte und halte Telefonate, Rückfragen oder nächste Schritte fest.')}</section><section class="card"><div class="card-title"><h2>Automatische Betreuung</h2></div><div class="card-body"><ol class="step-list"><li>${icon('clock')}<div>Terminerinnerung<br><small>Höchstens einmal, innerhalb der letzten 72 Stunden vor einem verbindlichen Termin.</small></div></li><li>${icon('mail')}<div>Bewertungsmail<br><small>Nur mit Einwilligung und frühestens 168 Stunden nach „Erledigt“. Keine zweite Nachfrage.</small></div></li><li>${icon('lock')}<div>Versandschutz<br><small>Dauerhafte Sperren verhindern Wiederholungen. Unklare Providerantworten verlangen einen Abgleich.</small></div></li></ol><p class="hint">${esc(state.integrations.background)} · ${esc(state.integrations.email)}</p>${state.jobs.length?`<ul class="timeline">${state.jobs.map(j=>`<li>${esc(j.kind)} · ${esc(j.state)}<small>${esc(j.detail??j.provider_id??'')}</small></li>`).join('')}</ul>`:''}</div></section></div>`;}
// Passende Bildschirmtastatur: Ziffern für Zahlen und Beträge, keine Autokorrektur in E-Mail-Adressen und Fahrgestellnummern.
function keyboardHints(name,type){return type==='email'?'autocapitalize="none" autocorrect="off" spellcheck="false"':type==='number'?'inputmode="numeric"':name==='amount'?'inputmode="decimal"':name==='vin'?'autocapitalize="characters" autocorrect="off" spellcheck="false"':'';}
function input(label,name,type='text',value='',extra=''){return `<label>${label}<input type="${type}" name="${name}" value="${esc(value)}" ${extra} ${keyboardHints(name,type)}></label>`;}
// Bestätigungspunkte vor der Unterschrift im Protokoll. Kunden sehen sie erst nach der Freigabe.
function protocolPointsHTML(points){
  if(!points)return '';
  const freigegeben=points.status==='freigegeben',feld=(label,name,list)=>`<label>${label}<textarea name="${name}" rows="6" data-protocol-points>${esc(list.join('\n'))}</textarea></label>`;
  return `<fieldset class="catalog-options"><legend>Bestätigungspunkte im Protokoll</legend><p class="notice${freigegeben?' blue':''}"><strong>${freigegeben?'Freigegeben am '+date(points.freigegebenAm):'Entwurf'}.</strong> ${freigegeben?'Kunden sehen diese Punkte vor der Unterschrift.':'Kunden sehen diese Punkte noch nicht. Lass sie am besten anwaltlich prüfen, bevor du sie freigibst.'}</p><p class="hint">Ein Punkt je Zeile. Zeilen, die dem Kunden Rechte nehmen, lässt das Panel nicht zu.</p>${feld('Annahme','protocolIntakePoints',points.intake)}${feld('Rückgabe','protocolReturnPoints',points.return)}${feld('Kontaktlose Übergabe, vorab im Kundenzugang','protocolContactlessPoints',points.kontaktlos)}<label class="check"><input type="checkbox" name="protocolPointsApproved" ${freigegeben?'checked':''}>Ich gebe diese Punkte für meine Kunden frei.</label></fieldset>`;
}
function settingsPage(back){
  const s=state.settings;
  const groups=[
    ['verbindungen','Verbindungen',[['status','Status'],['postfach','Postfach'],['whatsapp','WhatsApp'],['kalender','Kalender'],['website','Website'],['email','Resend'],['qonto','Qonto']]],
    ['mira','KI & Mira',[['ki','KI & Mira']]],
    ['finanzen','Finanzen & Steuer',[['steuerprofil','Steuerprofil']]],
    ['team','Team',[['rechte','Mitarbeiter'],['kanzlei','Steuerberater','/kanzlei']]],
    ['rechtliches','Rechtliches',[['kundentexte','Vertragstexte'],['agb','AGB','https://white-gloss.de/agb'],['widerruf','Widerruf','https://white-gloss.de/widerruf'],['datenschutz','Datenschutz','https://white-gloss.de/datenschutz'],['impressum','Impressum','https://white-gloss.de/impressum']]],
    ['betrieb','Abläufe',[['freigaben','Automatisierung'],['faelligkeiten','Fälligkeiten'],['nummern','Nummern']]],
    ['konto','Konto',[['zugang','Passwort'],['geraete','Geräte']]]
  ];
  // Seltene Bereiche stehen hier statt im Hauptmenü.
  const areas=s.standaloneAuth?'<nav class="settings-list" aria-label="Weitere Bereiche"><a href="#system" data-view="system">System &amp; Status</a><a href="#trash" data-view="trash">Papierkorb</a></nav>':'';
  const sharedKeys=['website','email','kalender','qonto','nummern','kundentexte','faelligkeiten','agb','widerruf','datenschutz','impressum'];
  const sections=groups.map(([id,label,items])=>({id,label,items:items.filter(([key])=>s.standaloneAuth||sharedKeys.includes(key))})).filter(group=>group.items.length);
  const requested=location.hash==='#notifications'?'geraete':location.hash.replace(/^#settings-?/,'');
  const key=['assistenz','mira','sprache','hermes','zuordnung'].includes(requested)?'ki':requested;
  const group=sections.find(section=>section.id===key);
  const parent=sections.find(section=>section.items.some(([id,,url])=>id===key&&!url));
  const current=parent?.items.find(([id])=>id===key)??(key==='hilfe'?['hilfe','Hilfe']:null);
  const up=id=>'<a class="settings-back" href="#settings'+(id?'-'+id:'')+'">‹ Zurück</a>';
  const links=(items,name)=>'<nav class="settings-list" aria-label="'+name+'">'+items.map(([id,label,url])=>'<a href="'+(url??'#settings-'+(id==='mira'?'ki':id))+'"'+(url?.startsWith('https://')?' target="_blank" rel="noopener noreferrer"':'')+'>'+label+'</a>').join('')+'</nav>';
  if(group)return '<section class="settings-screen">'+up('')+heading(group.label)+links(group.items,group.label)+'</section>';
  if(!current)return back+'<section class="settings-screen">'+heading('Einstellungen')+links([...sections.map(({id,label})=>[id,label]),['hilfe','Hilfe']],'Einstellungsbereiche')+areas+'</section>';
  const content={
    hilfe:()=>'<dl class="panel-help"><dt>Kundenchat</dt><dd>Nachrichten und Fotos gehören zum Auftrag. Bei aktiviertem Versand erhalten abwesende Kunden einen E-Mail-Hinweis.</dd><dt>Kundenportal</dt><dd>Kunden bestätigen ihre E-Mail-Adresse beim Einrichten des Passworts. Im Portal sehen sie ihre Aufträge, Termine, Nachrichten und freigegebenen Dokumente.</dd><dt>E-Mail</dt><dd>Die Postfachansichten gruppieren Nachrichten nach lokalen Regeln oder freigegebener KI-Zuordnung. Ordner und Markierungen gelten im Panel. Unter „Offene Anfragen“ zählen im Panel bestätigte Antworten. Antworten außerhalb des Panels werden dort nicht erfasst.</dd><dt>Aufgabenwecker</dt><dd>Uhrzeiten gelten für Berlin. Bei geöffnetem Panel kann ein Ton erklingen. Für Hinweise bei geschlossenem Panel Gerätebenachrichtigungen aktivieren. Die Hintergrundprüfung läuft alle 15 Minuten.</dd></dl>',
    status:()=>'<div id="connection-check"></div>',
    steuerprofil:()=>'<section class="formsection" id="finance-tax-profile">Steuerprofil wird geladen …</section>',
    postfach:()=>`<section class="formsection"><h2>Gmail</h2><div class="actions"><button type="button" class="primary" data-click="connectGmail" ${synthetic||!s.standaloneAuth?'disabled':''}>Privates Gmail-Konto verbinden</button><a class="smallbtn button" href="#postfach-einstellungen">Postfachverbindungen verwalten</a></div><p class="error" id="settings-error" role="status"></p><label for="gmail-redirect-uri">Gmail-Weiterleitungs-URI</label><div class="gmail-uri"><input id="gmail-redirect-uri" readonly spellcheck="false" aria-describedby="gmail-redirect-help"><button type="button" class="smallbtn" data-click="copyGmailRedirectUri" aria-label="Weiterleitungs-URI kopieren" disabled>Kopieren</button></div><label for="calendar-redirect-uri">Kalender-Weiterleitungs-URI</label><div class="gmail-uri"><input id="calendar-redirect-uri" readonly spellcheck="false"><button type="button" class="smallbtn" data-click="copyCalendarRedirectUri" disabled>Kopieren</button></div><p class="hint" id="gmail-redirect-help">In der Google Cloud Console als autorisierte Weiterleitungs-URI hinterlegen.</p><p class="hint">Kalender: ${esc(state.integrations.calendar||'Noch nicht verbunden')}</p>${s.standaloneAuth&&!synthetic?'<button type="button" class="smallbtn" data-click="calendarConnect">Google-Konto verbinden</button>':''}<p class="error" id="gmail-redirect-error" role="status"></p>${s.standaloneAuth&&!synthetic?`<details><summary>Google-Webclient für Gmail und Kalender einrichten</summary><form id="gmail-client-form"><label>Client-ID<input name="clientId" required autocomplete="off"></label><label>Client-Secret<input name="clientSecret" type="password" required autocomplete="new-password"></label><button type="submit">Für neue Verbindungen speichern</button></form></details>`:''}</section><section class="formsection"><h2>Statusmails</h2><div id="workflow-mail"></div></section>`,
    rechte:()=>'<div id="team-settings"></div>',
    // Oben, was Lars wirklich anfasst. Einmal eingerichtete Zugänge stehen zugeklappt darunter.
    ki:()=>{
      const fold=(title,hint,id,open)=>'<details class="card altbestand" '+(open?'open':'')+'><summary><span><strong>'+title+'</strong><small>'+hint+'</small></span></summary><div id="'+id+'"></div></details>';
      return '<p class="hint">KI bereitet vor, du entscheidest.</p><div id="mira-skill-settings"></div><div id="ki-zugang"></div>'
        +fold('Stimme','Wie Mira spricht','ki-voice-settings',requested==='sprache')
        +fold('Automatische Zuordnung','Wie Dokumente und E-Mails einsortiert werden','organization-settings',requested==='zuordnung')
        +fold('Gemini-Zugang','Schlüssel und Verbindungstest','assistant-settings',requested==='assistenz');
    },
    whatsapp:()=>'<div id="whatsapp-settings"></div>',geraete:()=>'<div id="device-center"></div>',
    nummern:()=>`<p>Vergleiche vor dem ersten echten Auftrag den bisherigen Buchungsbestand und vorhandene Rechnungen. Bereits verwendete Nummern werden nie wieder vergeben.</p>${s.numberAudit?notice('Nummernstand abgeglichen',esc(s.numberEvidence),true):`<div class="grid2">${input('Letzte bereits vergebene WG-Nummer','lastNumber','number',s.lastNumber,'min="0" step="1"')}<label>Abgleichnachweis<textarea name="numberEvidence" placeholder="Welche bisherigen Buchungen und Rechnungen wurden verglichen?">${esc(s.numberEvidence)}</textarea></label></div><label class="check"><input type="checkbox" name="numberAudit">Ich habe den bisherigen Nummernstand einschließlich vorhandener Rechnungen geprüft und bestätige die nächste freie Nummer.</label>`}`,
    website:()=>`<p class="hint">${esc(state.integrations.website)}</p>${input('Hub-Schlüssel','hubKey','password','','autocomplete="new-password" placeholder="'+(s.hubConfigured?'Bereits geschützt gespeichert · leer lassen zum Behalten':'Noch nicht hinterlegt')+'"')}<button type="button" data-check="website">Lesenden Zugriff prüfen</button>`,
    email:()=>`${s.migrationReady?'<button type="button" data-click="migration">Geprüfte Zugänge verschlüsselt für Hostinger übertragen</button>':''}<p>Verifizierte Absenderdomain erforderlich. Bei der Verbindungsprüfung wird keine E-Mail gesendet.</p><div class="grid2">${input('API-Schlüssel','resendKey','password','','autocomplete="new-password" placeholder="'+(s.resendConfigured?'Gespeichert · leer lassen zum Behalten':'Noch nicht hinterlegt')+'"')}${input('Verifizierte Absenderadresse','sender','email',s.sender)}</div>${input('E-Mail für neue Anfragen','inquiryRecipient','email',s.inquiryRecipient)}${input('Vorhandener Google-Bewertungslink','reviewUrl','url',s.reviewUrl)}<button type="button" data-check="email">Domain & Verbindung prüfen</button>`,
    kalender:()=>`<div class="grid2"><label>Kalenderanbieter<select name="calendarProvider"><option ${s.calendarProvider==='Google'?'selected':''}>Google</option><option ${s.calendarProvider==='Outlook'?'selected':''}>Outlook</option></select></label>${input('Kalender-ID','calendarId','text',s.calendarId)}</div>${s.standaloneAuth?'':input('Zugriffstoken für lesende Prüfung','calendarToken','password','','autocomplete="new-password" placeholder="'+(s.calendarConfigured?'Gespeichert · leer lassen zum Behalten':'Noch nicht hinterlegt')+'"')}${s.standaloneAuth?'<button type="button" data-click="calendarConnect">Google-Konto verbinden</button>':''}<button type="button" data-check="calendar">Lesenden Kalenderzugriff prüfen</button>`,
    qonto:()=>`<div class="grid2">${input('Qonto-Login','qontoLogin','text',s.qontoLogin??'','autocomplete="off" maxlength="200" placeholder="z. B. white-gloss-1234"')}${input('Secret Key','qontoKey','password','','autocomplete="new-password" placeholder="'+(s.qontoConfigured?'Geschützt gespeichert · leer lassen zum Behalten':'Noch nicht hinterlegt')+'"')}</div>${(s.qontoAccounts??[]).length?`<label>Zahlungskonto auf der Rechnung<select name="qontoIban">${s.qontoIban?'':'<option value="">Bitte Konto auswählen</option>'}${s.qontoAccounts.map(a=>`<option value="${esc(a.iban)}" ${a.iban===s.qontoIban?'selected':''}>${esc(a.name)} · ${esc(a.iban.slice(0,4)+' … '+a.iban.slice(-4))}</option>`).join('')}</select></label>`:''}<p class="hint">${s.qontoVerified?'Verbunden'+(s.qontoCompanyName?': '+esc(s.qontoCompanyName):'')+'.':'Die Prüfung liest nur Organisation und Konten. Es wird nichts erstellt oder versendet.'}</p><div class="actions"><button type="button" data-check="qonto">Qonto-Verbindung prüfen</button><button type="button" data-click="qontoNumbers">Vorhandene Qonto-Rechnungen abgleichen</button></div><p class="hint">${s.qontoNumberCheck?esc(s.qontoNumberCheck.count+' Qonto-Rechnungen gelesen · höchste WG-Nummer '+s.qontoNumberCheck.maxNumber+' · abweichende WG-Formate '+(s.qontoNumberCheck.otherWgNumbers??0)):'Vor dem ersten echten Auftrag gleichst du den WG-Nummernstand einmalig ab.'}</p>`,
    zugang:()=>`<p><a href="/auth/password">Passwort einrichten oder ändern</a></p>`,
    freigaben:()=>`${[['sendApproved','Angebotsmails und automatische Kundenmails über den geprüften Absender erlauben'],['backgroundApproved','Terminerinnerungen und Bewertungsmails gemäß den festgelegten Fristen erlauben'],['autoImportApproved','Neue Website-Anfragen regelmäßig lesend übernehmen'],['calendarSyncApproved','Verbindliche Termine im geschäftlichen Google-Kalender abgleichen'],['dunningApproved','Zahlungserinnerungen und Mahnungen zu offenen Qonto-Rechnungen automatisch senden (Erinnerung +3, 1. Mahnung +14, 2. Mahnung +28 Tage nach Fälligkeit, ohne Gebühren)']].map(([key,label])=>'<label class="check"><input type="checkbox" name="'+key+'" '+(s[key]?'checked':'')+'>'+label+'</label>').join('')}`,
    kundentexte:()=>`<label>Widerrufsbelehrung<textarea name="withdrawalText" rows="8">${esc(s.withdrawalText)}</textarea></label><label>Termin- und Stornobedingungen<textarea name="cancellationText" rows="8" placeholder="Regelungen zu kurzfristigen Absagen, Nichterscheinen, Terminverschiebungen und möglichen Ausfallkosten">${esc(s.cancellationText)}</textarea></label>${protocolPointsHTML(s.protocolPoints)}`,
    faelligkeiten:()=>`<p>${esc(state.integrations.background)}</p><p class="hint">${esc(s.lastBackgroundError??'Der Lauf prüft abgelaufene Angebote und fällige Vorgänge. Gesperrter Versand bleibt gesperrt.')}</p><button data-click="background">Jetzt prüfen</button>`,
  };
  const editable=['nummern','website','email','kalender','qonto','freigaben','kundentexte'].includes(key);
  const fields=content[key]();
  return '<section class="settings-screen">'+up(parent?.id==='mira'?'':parent?.id)+heading(current[1])+(editable?'<form class="formsection" id="settingsform">'+fields+'<div id="settings-error" class="error" role="status"></div><button class="primary" type="submit">Speichern</button></form>':fields)+(key==='kalender'&&s.standaloneAuth?'<div id="calendar-settings-sources"></div>':'')+'</section>';
}
function workflowControl(o){const step=o.workflow?.[tab],current=step?.state??'open',label=current==='skipped'?'Übersprungen':current==='completed'?'Manuell erledigt':'Offen / in Bearbeitung';const buttons=[['completed','✓ Erledigt'],['skipped','Überspringen'],['open','Wieder öffnen']].map(([value,title])=>`<button type="submit" class="smallbtn" data-workflow-state="${value}" ${value===current?'hidden':''}>${title}</button>`).join('');return `<details class="workflow-control sectiongap"${current==='open'?'':' open'}><summary>Schritt von Hand abhaken</summary><form id="workflowform" class="workflow-quick"><input type="hidden" name="state" value="${esc(current)}"><div class="workflow-quick-head"><label>Schritt<select name="step">${Object.entries({source:'Anfrage',price:'Angebot & Termin',intake:'Annahme',work:'In Arbeit',return:'Rückgabe',payment:'Rechnung',finish:'Abgeschlossen',notes:'Dateien'}).map(([id,title])=>`<option value="${id}" ${tab===id?'selected':''}>${title}</option>`).join('')}</select></label><strong>Arbeitsschritt: ${label}</strong>${step?.reason?`<small>Vermerk: ${esc(step.reason)} · ${date(step.at)}</small>`:''}</div><div class="workflow-quick-actions">${buttons}</div><details><summary>Vermerk hinzufügen (optional)</summary>${input('Grund / Vermerk','reason','text',step?.reason??'','maxlength="500"')}</details><div class="error"></div></form></details>`;}
function nextStepTab(o){return ({'Preise prüfen':'price','Angebot offen':'price','Angenommen':'price','Termin verbindlich':'intake','In Arbeit':'return','Erledigt':'payment','Bezahlt':'notes'})[o.status]??'notes';}
// Anzahl der Anfragefotos je Auftrag, sobald sie geladen sind. Vorher gilt „unbekannt“, nie „fehlt“.
const inquiryPhotoCount=new Map();
function inquiryOptions(o){
  const s=o.source,wish=[displayWish(s.desiredDate),displayWish(s.timeWindow)].filter(Boolean).join(' · ');
  return {objekt:state.company?.terms?.object??'Objekt',abholung:o.appointment?.manualDelivery?o.appointment.delivery==='Abholung':needsPickup(o),
    // Extras stehen einzeln unter „Leistungen“, hier zählt nur das Paket oder die gewünschte Leistung.
    paket:[...new Set([packageName(s.packageId||s.package),...(s.requestedServices??[])].filter(Boolean))].join(' · '),
    termin:o.appointment?date(o.appointment.start)+(o.appointment.confirmation?' · bestätigt':' · noch nicht bestätigt'):wish?wish+' · Wunsch':'',ort:pickupCity(s)?.name??'',
    fotos:inquiryPhotoCount.get(o.id)??null,fotosLaden:Boolean(state.settings.standaloneAuth),telefonZiel:digits(s.phone),
    bearbeiten:'<button type="button" class="smallbtn" data-click="editOrderSource">Stammdaten bearbeiten</button>'};
}
function inquiryCard(o){
  if(tab==='price')return anfrageKurzHTML(o,inquiryOptions(o));
  return `<div class="inquiry-grid">${anfrageHTML(o,inquiryOptions(o))}${leistungenHTML(o,{umfang:findPackage(o.offer?.lines?.find(line=>line.kind==='package')?.catalogId||o.source.packageId||o.source.package)?.items??[]})}</div>`;
}

function wishStart(source){
  const day=source.desiredDate,slot=source.timeWindow??'';
  if(/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(slot)&&Number.isFinite(Date.parse(slot)))return berlinLocal(slot);
  const time=/\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(slot);
  return /^\d{4}-\d{2}-\d{2}$/.test(day)&&time?day+'T'+time[1].padStart(2,'0')+':'+time[2]:'';
}
function orderOverview(o){
  const appointment=orderAppointment(o),billing=orderBilling(o),price=billing.totalCents??o.assessment?.totalCents,known=Number.isSafeInteger(price);
  // Ohne eigenes Angebot zählt der Preis, den der Kunde im Konfigurator gesehen hat. Er bleibt als solcher gekennzeichnet.
  const quoted=known||o.offer?'':anfrageAngaben(o).preis;
  return `<dl class="order-overview"><div><dt>${esc(appointment.label)}</dt><dd>${appointment.start?date(appointment.start):'Noch nicht vereinbart'}</dd>${appointment.wish?`<dd class="hint">Kundenwunsch: ${esc(appointment.wish)}</dd>`:''}</div><div><dt>${billingLabels[billing.source]??'Vorläufiger Preis'}</dt><dd class="money">${known?money(price):quoted?esc(quoted):'Noch zu prüfen'}</dd><dd class="hint">${o.acceptance?'Angebot angenommen':o.offer?'Annahme noch offen':quoted?'Laut Konfigurator, noch kein Angebot':'Noch kein freigegebenes Angebot'}</dd></div></dl>`;
}
// Der Weg eines Auftrags: immer dieselben fünf Schritte, der aktuelle ist hervorgehoben.
const orderSteps=['Anfrage','Angebot','Termin','Arbeit','Rechnung'];
const orderStepIndex={'Preise prüfen':1,'Angebot offen':1,'Angenommen':2,'Termin verbindlich':3,'In Arbeit':3,'Erledigt':4,'Bezahlt':5};
const nextStepLabel=o=>({'Preise prüfen':'Angebot erstellen','Angebot offen':'Angebot ansehen','Angenommen':o.appointment?'Termin ansehen':'Termin festlegen','Termin verbindlich':'Fahrzeug annehmen','In Arbeit':'Rückgabe starten','Erledigt':'Zur Rechnung'})[o.status]??'Öffnen';
function orderProgress(o){
  const current=orderStepIndex[o.status];if(current===undefined)return '';
  return `<ol class="order-steps" aria-label="Stand des Auftrags">${orderSteps.map((label,index)=>`<li data-step="${index<current?'done':index===current?'current':'open'}"${index===current?' aria-current="step"':''}><span aria-hidden="true">${index<current?icon('check'):index+1}</span>${label}${index<current?'<small class="sr-only"> erledigt</small>':''}</li>`).join('')}</ol>`;
}
function orderNextStep(o){
  if(['Bezahlt','Storniert','Abgelehnt','Abgelaufen'].includes(o.status))return '';
  const target=nextStepTab(o);
  return `<div class="order-next"><div><small>Nächster Schritt</small><strong>${esc(next(o))}</strong><p class="order-missing" data-order-missing>${fehltHTML(o,inquiryOptions(o))}</p></div>${tab===target?'':`<button class="primary" data-tab="${target}">${nextStepLabel(o)} ${icon('arrow')}</button>`}</div>`;
}
function orderNavigation(o){
  return `<div class="tabs order-tabs" role="tablist" aria-label="Auftragsbereiche">${orderAreas(o).filter(area=>area.id!==(tab==='return'?'intake':'return')).map(area=>`<button type="button" role="tab" id="order-tab-${area.id}" aria-controls="order-panel-${area.id}" aria-selected="${tab===area.id}" tabindex="${tab===area.id?'0':'-1'}" class="${tab===area.id?'active':''}" data-tab="${area.id}"${area.pending?' data-pending="true"':''}><strong>${({source:'Übersicht',price:'Angebot',intake:'Protokolle',return:'Protokolle',payment:'Rechnung',notes:'Dateien'})[area.id]}</strong><small class="sr-only">${area.label} · ${esc(area.evidence)}</small>${area.annotation?`<span class="order-annotation sr-only">${esc(area.annotation)}</span>`:''}</button>`).join('')}</div>`;
}
// Schnellkontakt im Auftragskopf: öffnet nur Telefon, WhatsApp, Mail oder Karten des Geräts, das Panel sendet nichts.
function orderContact(o){
  const s=o.source??{};
  const actions=[state.settings.standaloneAuth?`<button data-click="orderChat" aria-label="Kundenchat">${icon('chat')}</button>`:'',
    s.email?`<a href="#mailbox" data-compose-contact="${esc(s.email)}" data-contact-order="${esc(o.id)}" data-contact-name="${esc(o.wg)}" aria-label="E-Mail">${icon('mail')}</a>`:'',
    digits(s.phone)?`<a href="tel:${esc(digits(s.phone))}" aria-label="Anrufen">${icon('phone')}</a>`:''].filter(Boolean);
  return actions.length?`<nav class="order-contact" aria-label="Kunde kontaktieren">${actions.join('')}</nav>`:'';
}
function detail(){const o=selected;if(o.trash?.deletedAt)return trashDetail(o);return `<div class="order-commandbar"><button class="button" data-click="back">${icon('back')} Zurück${backDestination().startsWith('#orders')?'<span class="back-long"> zu Aufträgen</span>':''}</button><details class="order-more"><summary>Weitere Aktionen</summary><div class="actions"><button data-click="editOrderStatus">Status bearbeiten</button><button data-click="audit">Änderungsprotokoll</button>${state.settings.standaloneAuth?`<button data-click="orderChat">${icon('chat')} Kundenchat</button>${tab==='source'?'':`<a class="button" href="/kunde?vorschau=${esc(o.id)}" target="_blank" rel="noopener">Kundenportal-Vorschau</a>`}`:''}<a class="button" href="/vor-ort#auftrag=${esc(o.id)}">Vor-Ort-Rückfall öffnen</a><button class="danger" data-click="deleteOrder">Auftrag löschen</button></div></details></div><section class="card"><div class="detail-header"><div class="heading" data-layout="no-bottom"><div><div class="eyebrow">${esc(o.wg)} ${o.synthetic?'· Synthetischer Testauftrag':''}</div><h2>${esc(o.source.name||'Ohne Namen')}</h2><p>${esc([o.source.vehicle,o.source.plate].filter(Boolean).join(' · ')||(state.company?.terms?.object??'Objekt')+' offen')} · ${esc(orderPackage(o)||'Paket noch offen')}</p></div><div class="order-status-contact">${badge(o.status)}${orderContact(o)}</div></div></div>${o.calendarWarning?'<p role="status" class="notice">'+esc(o.calendarWarning)+'</p>':''}${orderProgress(o)}${orderNextStep(o)}${orderOverview(o)}${orderNavigation(o)}<div class="detail" role="tabpanel" id="order-panel-${tab}" aria-labelledby="order-tab-${tab}" tabindex="0">${state.settings.standaloneAuth?'<div id="portalrequests"></div>':''}${['intake','return'].includes(tab)?`<nav class="protocol-switch" aria-label="Protokoll wählen"><button data-tab="intake" aria-pressed="${tab==='intake'}">Annahme</button><button data-tab="return" aria-pressed="${tab==='return'}">Rückgabe</button></nav>`:''}${['source','price'].includes(tab)?inquiryCard(o):''}${tab==='price'?inquiryReview(o):''}${detailContent(o)}${workflowControl(o)}</div>${state.settings.standaloneAuth?orderCommunicationHTML(o):''}</section>`;}
function pairs(obj){return Object.entries(obj).map(([k,v])=>`<div class="fieldpair"><span>${k}</span><span>${esc(typeof v==='object'&&v!==null?JSON.stringify(v):v??'—')}</span></div>`).join('');}
function detailContent(o){switch(tab){case'source':return sourceDetail(o);case'price':return priceDetail(o);case'appointment':return appointmentDetail(o);case'intake':return protocolDetail(o,'intake');case'return':return protocolDetail(o,'return');case'payment':return paymentDetail(o);case'notes':return notesDetail(o);}return '';}
function changeSummary(o){const entry=o.changeLog?.[0];if(!entry)return '';const labels={name:'Name',company:'Firma',phone:'Telefon',email:'E-Mail',vehicle:'Fahrzeug',plate:'Kennzeichen',address:'Adresse',city:'Ort',desiredDate:'Wunschdatum',timeWindow:'Zeitfenster',note:'Hinweis / Wünsche',reviewConsent:'Bewertungseinwilligung'};const history=entry.action==='editSource'?o.sourceHistory?.at(-1):null;const fields=history?Object.keys(history.before??{}).filter(key=>JSON.stringify(history.before[key]??null)!==JSON.stringify(o.source?.[key]??null)).map(key=>labels[key]??key):[];const actors={owner:'Betreiber',customer:'Kunde',background:'System',qonto:'Qonto'};const actions={editSource:'Kunde & Anfrage',workflowStep:'Arbeitsschritt geändert'};return `<section class="change-summary sectiongap" aria-label="Letzte Änderung"><strong>Letzte Änderung</strong><p>${date(entry.at)} · ${esc(actors[entry.actor]??entry.actor)} · ${esc(actions[entry.action]??entry.action)}</p>${fields.length?`<p class="hint">Geändert: ${esc(fields.join(' · '))}</p>`:''}</section>`;}
function inviteButton(kind,id,mail){
  const email=String(mail??'').trim();
  return state.settings.standaloneAuth&&email?`<span><button type="button" class="smallbtn" data-portal-invite="${esc(kind)}" data-id="${esc(id)}" data-email="${esc(email)}">Neuen Zugangslink senden</button> <small>${esc(email)}</small></span>`:'';
}
function customerAccessHTML(o){
  const email=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(o.source.email??'').trim());
  if(!state.settings.standaloneAuth&&(!email||o.synthetic))return '';
  return `<details class="portal-access"><summary>Kundenportal</summary><div class="actions">${state.settings.standaloneAuth?`<a class="button" href="/kunde?vorschau=${esc(o.id)}" target="_blank" rel="noopener">Kundenansicht prüfen</a>`:''}${email&&!o.synthetic?'<button data-click="portalCopy">Portal-Link kopieren</button><button data-click="portalShare">Per WhatsApp teilen</button>'+(state.settings.standaloneAuth?inviteButton('order',o.id,o.source.email):'<button data-click="portalInvite">Per E-Mail senden</button>'):''}</div><p class="hint">${[o.portalAccess?.sent?'Link gesendet':null,o.portalAccess?.opened?'Zuletzt geöffnet am '+new Date(o.portalAccess.opened).toLocaleString('de-DE'):null,o.acceptance?.signature?'Angebot signiert':null].filter(Boolean).join(' · ')}</p>${email?'':'<p class="hint">E-Mail-Adresse fehlt.</p>'}</details>`;
}
function sourceDetail(o){const s=o.source;return `${changeSummary(o)}${rundumRequestHTML(s)}<section class="record-links">${o.customer?notice('Kundenstamm',`<span class="record-name">${esc(o.customer.name||o.customer.company||'Ohne Namen')}</span> <button class="smallbtn" data-customer="${esc(o.customer.id)}">Kundenakte öffnen</button>`,true):notice('Nicht mit dem Kundenstamm verknüpft','<button class="smallbtn" data-click="linkCustomer">Kunden zuordnen</button>')}${customerAccessHTML(o)}</section><dialog class="record-editor" aria-label="Stammdaten bearbeiten"><button type="button" data-click="closeOrderSource" aria-label="Schließen">×</button><form id="sourceform"><div class="sectiontitle">Kunde &amp; Anfrage</div><div class="grid2">${input('Name','name','text',s.name)}${input('Firma','company','text',s.company)}${input('Telefon','phone','tel',s.phone)}${input('E-Mail','email','email',s.email)}${input(state.company?.terms?.object??'Objekt','vehicle','text',s.vehicle)}${input('Kennzeichen','plate','text',s.plate,'autocapitalize="characters"')}${input('Adresse','address','text',s.address)}${input('Ort','city','text',s.city)}${input('Wunschdatum','desiredDate','text',s.desiredDate)}${input('Zeitfenster','timeWindow','text',s.timeWindow)}</div><label>Hinweis / Wünsche<textarea name="note">${esc(s.note)}</textarea></label><label class="check"><input type="checkbox" name="reviewConsent" ${s.reviewConsent?'checked':''}>Einwilligung zur Bewertungsmail liegt vor.</label><button class="primary" type="submit">Angaben speichern</button><div class="error" id="form-error"></div></form></dialog><details class="protocolreview sectiongap"><summary>Ursprüngliche Anfrage</summary>${pairs({'Paket':packageName(s.package),'Fahrzeugklasse':className(s.vehicleClass),'Extras':extrasNames(s.extras),'Anfragebetrag':s.requestKind==='rundum-service'?'Individuelles Angebot ausstehend':money(s.amountCents),'Abholung':s.requestKind==='rundum-service'?(s.pickupRequested?'Gewünscht; Preis vorab abstimmen':'Nicht gewünscht'):(s.delivery?s.delivery+' · ':'')+money(s.pickupCents)+(s.pickupKm!==null&&s.pickupKm!==undefined?' · '+s.pickupKm+' km':'')+(s.pickupOnRequest?' · Preis auf Anfrage':''),'Website-ID':s.id??'Manuelle Anfrage'})}${s.id?'<button data-click="websitephotos">Fotos der Website-Anfrage ansehen</button><div class="photos sectiongap" id="websitephotos" data-preview-group="website-photos"></div>':''}</details>${(o.sourceHistory??[]).length?`<details class="sectiongap"><summary>Änderungsverlauf der Angaben</summary><ul class="timeline">${o.sourceHistory.slice().reverse().map(h=>`<li><small>${date(h.at)}</small>${esc(Object.entries(h.before).map(([k,v])=>k+': '+(v??'—')).join(' · '))}</li>`).join('')}</ul></details>`:''}`;}
const signatureImage=value=>value?`<img class="signature" src="${esc(String(value).startsWith('data:')?value:'/api/asset/'+value)}" alt="Unterschrift">`:'';
function pendingHTML(o,kind){const p=o.pending?.[kind];if(!p)return '';const label=(p.replaces?{offer:'Korrekturangebot',intake:'Korrektur-Annahmeprotokoll',return:'Korrektur-Übergabeprotokoll'}:{offer:'Angebot',intake:'Annahmeprotokoll',return:'Übergabeprotokoll'})[kind];const remoteSigned=p.content?.customerAbsent===true&&Boolean(p.content.operatorSignature),legacy=kind!=='offer'&&!p.replaces&&!remoteSigned;const link=p.token?location.origin+'/dokument/'+p.token:'';const wa=whatsapp(o.source.phone);return `<section class="card formsection sectiongap pending"><h3>${label} · wartet auf Kundenunterschrift</h3><p class="hint">Erstellt ${date(p.createdAt)}. ${p.replaces?'Nach der Unterschrift ersetzt es ausdrücklich das '+(p.replaces.signedAt?'am '+date(p.replaces.signedAt)+' ':'')+'unterschriebene Dokument. Das bisherige Dokument bleibt im Verlauf erhalten.':'Der Kunde prüft dieses Protokoll in seinem persönlichen Zugang und unterschreibt dort.'}</p>${kind==='offer'?offerLinesHTML(p.content)+`<p><strong>Gesamtfestpreis: ${money(p.content.totalCents)}</strong></p>`+priceNoteHTML():protocolSummaryHTML(p.content,{kind})}${remoteSigned&&!p.releasedAt?'<p class="notice">Noch nicht für den Kunden freigegeben. Wähle unten die Bereitstellung im Kundenpanel oder den E-Mail-Versand.</p>':''}${link?`<label>Persönlicher Link für den Kunden<input readonly value="${esc(link)}"></label><p class="hint">Der Kunde meldet sich mit seiner E-Mail-Adresse und seinem Passwort an. Der Link allein gewährt keinen Zugriff.</p>${wa?`<a class="button" target="_blank" rel="noreferrer" href="${esc(wa+'?text='+encodeURIComponent('Dein '+label+' von White Gloss zur Unterschrift: '+link))}">Link per WhatsApp senden</a>`:''}`:''}<div class="actions">${remoteSigned?'<button data-click="replaceProtocol" data-kind="'+kind+'">Neue Fassung erstellen</button>':kind==='offer'?'<button data-click="replaceOffer">Korrekturangebot aus gespeicherten Preisen aktualisieren</button>':p.replaces?'<button data-click="replaceProtocol" data-kind="'+kind+'">Korrekturentwurf bearbeiten</button>':''}${legacy?'<p class="hint">Bitte zuerst „Kunde nicht vor Ort“ wählen und als Betrieb unterschreiben.</p>':`<button class="primary" data-click="signPending" data-kind="${kind}">Kunde unterschreibt jetzt auf diesem Gerät</button><button data-click="documentLink" data-kind="${kind}">${link?'Neuen Link erstellen':'Im Kundenpanel bereitstellen & Link erstellen'}</button>${state.settings.standaloneAuth&&!o.synthetic?`<button data-click="sendDocument" data-kind="${kind}">Per E-Mail senden</button>`:''}`}<button class="danger" data-click="discardPending" data-kind="${kind}">Unterschriftsanfrage verwerfen</button></div></section>`;}
function acceptanceLabel(a){if(!a)return 'Offen';const release=a.release;const label=release||a.mode==='ohne Unterschrift freigegeben'?'Ohne Unterschrift freigegeben (durch den Betrieb)':a.signature?(a.mode==='vor Ort'?'Vor Ort unterschrieben':'Online unterschrieben'):'Ohne Unterschrift angenommen';return label+' am '+date(release?.at??a.at)+(release?.reason?' · Grund: '+release.reason:'');}
function inquiryReview(o){return state.settings.standaloneAuth&&o.status==='Preise prüfen'?'<details id="request-review" class="review-card" data-request-review-box open><summary>KI-Vorprüfung</summary><div data-review-output></div><details class="review-ki" data-review-ki hidden><summary>Fotos und Texte von der KI prüfen lassen</summary><form hidden><p class="hint" data-review-provider></p><button type="submit" class="smallbtn">Jetzt an die KI geben und prüfen</button></form></details><p class="hint" role="status"></p></details>':'';}
function amendmentHistoryHTML(o){const list=amendmentHistory(o);if(!list.length)return '';const status=a=>a.state==='offen'?'Wartet auf die Unterschrift des Kunden':a.state==='verworfen'?'Verworfen':a.state==='unterschrieben'?'Vom Kunden unterschrieben'+(a.stateAt?' am '+date(a.stateAt):''):a.deltaCents>0?'Ohne Kundenunterschrift eingetragen':'Ohne Aufpreis übernommen';return `<details class="amendment-history"${list.some(a=>a.state==='offen')?' open':''}><summary>Nachträge (${list.length})</summary><ul class="timeline">${list.map(a=>`<li data-state="${esc(a.state)}"><strong>${esc(amendmentReasons[a.category]??'Nachtrag')}</strong> · ${date(a.at)}<br>${esc(a.description)}<br>${money(a.previousTotal)} → ${money(a.previousTotal+a.deltaCents)} · Differenz ${money(a.deltaCents)}<br><em>${esc(status(a))}</em></li>`).join('')}</ul></details>`;}
function priceDetail(o){const offer=o.offer?`<div class="sectiontitle">${o.acceptance?.signature?'Unterschriebenes Angebot':o.acceptance?(o.acceptance.release?'Vom Betrieb freigegebenes Angebot · ohne Kundenunterschrift, weiter bearbeitbar':'Angenommenes Angebot · ohne Unterschrift, weiter bearbeitbar'):'Freigegebenes Angebot · noch nicht unterschrieben'}</div>${offerLinesHTML(o.offer)}${pairs({'Festpreis':money(o.offer.totalCents),'Gültig bis':o.acceptance?'—':date(o.offer.expiresAt),'Annahme':acceptanceLabel(o.acceptance)})}${o.offer.replaces?'<p class="notice">Dieses Angebot ersetzt ausdrücklich das zuvor unterschriebene Angebot.</p>':''}${signatureImage(o.acceptance?.signature)}${priceNoteHTML()}${o.acceptance&&state.settings.standaloneAuth?`<div class="actions"><a class="button" data-file-preview="application/pdf" href="/api/protocol/pdf?id=${encodeURIComponent(o.id)}&kind=acceptance">Auftragsbestätigung (PDF)</a><button data-click="sharePdf" data-kind="acceptance">Auftragsbestätigung teilen</button></div>${protocolMailStatus(o,'acceptance')}`:''}`:'';const actions=`<div class="actions sectiongap">${!o.acceptance?.signature?`<button class="primary" data-click="onsiteAccept">${o.appointment?'Angebot & Termin gemeinsam unterschreiben':'Kunde unterschreibt jetzt vor Ort'}</button>`:''}${o.offer&&!o.acceptance&&o.offerToken?'<button data-click="offerLink">Persönlichen Angebotslink anzeigen</button>':''}${o.offer&&!o.acceptance&&o.status==='Angebot offen'&&state.settings.standaloneAuth&&state.settings.sendApproved&&!o.synthetic?'<button data-click="offerFollowUp">Angebot nachfassen</button>':''}${o.acceptance?.signature&&!o.pending?.offer?'<button data-click="replaceOffer">Ersatzangebot aus gespeicherten Preisen erstellen</button>':''}</div>`;const step=(nr,title)=>`<h2 class="sectiontitle offer-step"><span aria-hidden="true">${nr}</span>${title}</h2>`;
  return `<section class="offer-card">${step(1,'Leistungen &amp; Preis')}${o.acceptance&&o.offer?'<button type="button" class="smallbtn" data-click="amendOffer">Befund / Nachtrag erfassen</button>':''}${amendmentHistoryHTML(o)}${pricingHTML(o)}</section>`
    +`<section class="booking-appointment">${step(2,'Termin &amp; Übergabe')}${appointmentDetail(o)}</section>`
    +`<section class="booking-signature">${step(3,bookingSendable(o)?'Speichern &amp; senden':'Speichern &amp; Unterlagen')}${bookingBarHTML(o)}<details class="price-fold"${o.pending?.offer||o.offer&&!o.acceptance?' open':''}><summary>${o.acceptance?'Angebot und Auftragsbestätigung':o.offer||o.pending?.offer?'Angebot, Unterschrift und Link':'Weitere Aktionen'}</summary>${offer}${actions}${pendingHTML(o,'offer')}${o.status!=='Bezahlt'&&!['Abgelehnt','Storniert'].includes(o.status)?'<div class="actions"><button type="button" class="danger" data-click="reject">Anfrage ablehnen</button></div>':''}</details></section>`
    +(state.settings.standaloneAuth?'<details class="sectiongap"><summary>Buchungsaufnahmen &amp; Fotos nachreichen</summary><button type="button" data-click="bookingphotos">Buchungsaufnahmen aktualisieren</button><div id="websitephotos" data-offer-photos class="gallery"></div><form id="bookingphotoform" class="sectiongap"><label class="button">Fotos auswählen<input class="sr-only" name="bookingphotos" type="file" accept="image/jpeg,image/png,image/webp" multiple></label><button type="submit">Buchungsfotos geschützt speichern</button><div class="error" id="booking-photo-error"></div></form></details>':'')
    +(o.offerHistory?.length?`<details class="sectiongap"><summary>Frühere Angebotsfassungen (${o.offerHistory.length})</summary><ul class="timeline">${o.offerHistory.slice().reverse().map(h=>`<li><small>Ersetzt ${date(h.replacedAt)}</small>${h.offer?money(h.offer.totalCents):'—'}${h.acceptance?' · '+esc(acceptanceLabel(h.acceptance)):''}</li>`).join('')}</ul></details>`:'');}
function defaultDuration(o){const pack=o.source.packageId??o.offer?.lines?.find(l=>l.kind==='package')?.catalogId??findPackage(o.source.package)?.id;return packageMinutes[pack]??120;}
function appointmentConfirmation(o){const a=o.appointment;if(!a)return '';const c=a.confirmation;if(c)return `<p class="badge good">✓ Termin bestätigt · ${esc(c.mode)} · ${date(c.at)}${c.release?.reason?' · Grund: '+esc(c.release.reason):''}</p>`;if(!['Preise prüfen','Angebot offen','Angenommen'].includes(o.status))return o.status==='Termin verbindlich'?'<p class="badge good">✓ Termin verbindlich (vor Einführung der Kundenbestätigung)</p>':'';const closed=false;return `<div class="notice">${icon('warn')}<div><strong>Termin vorgeschlagen – noch nicht bestätigt</strong>${!o.acceptance?'Der Kunde unterschreibt Angebot und Termin gemeinsam auf einer Seite.':'Verbindlich wird er erst mit der Unterschrift des Kunden (im Kundenportal oder hier vor Ort) oder mit deiner Freigabe ohne Unterschrift.'}${o.calendar?.eventId&&!o.calendar.cancelled?'<p class="hint">Der bisherige Google-Termin bleibt bis zur erneuten Bestätigung reserviert.</p>':''}${closed?'':`<div class="actions"><button type="button" class="smallbtn primary" data-click="${!o.acceptance?'onsiteAccept':'confirmAppointmentSign'}">${!o.acceptance?'Angebot & Termin unterschreiben':'Kunde unterschreibt hier'}</button><button type="button" class="smallbtn" data-click="confirmAppointmentRelease">Ohne Unterschrift verbindlich machen</button></div>`}</div></div>`;}
function appointmentDetail(o){return `${o.appointment?.confirmation&&Date.parse(o.appointment.confirmation.at)>Date.parse(o.appointment.start)-72*3600000?notice('Kurzfristiger Termin','Bestätigung weniger als 72 Stunden vorher: keine automatische Termin-Erinnerung. Übergabe bitte persönlich abstimmen.'):''}${o.appointment?notice('Gespeicherter Termin',date(o.appointment.start)+' bis '+date(o.appointment.end)+' · '+esc(o.appointment.delivery)+(o.appointment.location?' · '+esc(o.appointment.location):''),true)+appointmentConfirmation(o):notice('Noch kein Termin','Wunschdatum: '+esc(displayWish(o.source.desiredDate)||'nicht angegeben')+(o.acceptance?'':'. Ohne Kundenannahme bleibt der Termin eine Reservierung.'))}<form id="appointmentform">${wishStart(o.source)?`<button type="button" class="smallbtn" data-click="appointmentWish">Wunschtermin übernehmen · ${esc(displayWish(o.source.desiredDate))} · ${esc(wishStart(o.source).slice(11))}</button>`:''}<div class="grid2">${input('Datum und Uhrzeit · Europe/Berlin','start','datetime-local',o.appointment?berlinLocal(o.appointment.start):'')}<input type="hidden" name="duration" value="${o.appointment?.duration??defaultDuration(o)}"><label>Arbeitsdauer in Stunden<input name="durationHours" type="text" inputmode="decimal" list="work-hours" value="${String((o.appointment?.duration??defaultDuration(o))/60).replace('.',',')}"><datalist id="work-hours">${[0.5,1,1.5,2,2.5,3,3.5,4,5,6,8,12,24,48,72].map(h=>`<option value="${String(h).replace('.',',')}">`).join('')}</datalist><span class="hint" data-hours-preview aria-live="polite">${hoursLabel(o.appointment?.duration??defaultDuration(o))}</span></label></div><div class="grid2"><label>Übergabeart<select name="delivery"><option>Kunde bringt</option><option value="Abholung" ${(!o.appointment?.manualDelivery&&needsPickup(o))||o.appointment?.delivery==='Abholung'?'selected':''}>Abholung & Rückgabe</option></select></label>${input('Ort / Adresse','location','text',o.appointment?.location||o.source.address)}</div><p class="hint">Überschneidungen werden abgelehnt. Individuelle Stundenangaben sind möglich. White-Gloss Ceramic: etwa 48 Stunden.</p>${['In Arbeit','Erledigt','Bezahlt'].includes(o.status)?`<div class="notice">${icon('warn')}<div><strong>Der Auftrag läuft bereits</strong>Eine Terminänderung braucht deine Freigabe (der Kunde kann jetzt nicht mehr unterschreiben). Entfernen ist nicht mehr möglich.<label class="check"><input type="checkbox" name="release">Änderung ohne neue Kundenunterschrift freigeben</label>${input('Grund (optional)','releaseReason','text','')}</div></div>`:''}<details><summary>Weitere Terminaktionen</summary><div class="actions"><button type="button" data-click="appointmentNow">Jetzt beginnen</button>${o.appointment&&!['In Arbeit','Erledigt','Bezahlt'].includes(o.status)?'<button type="button" class="danger" data-click="removeAppointment">Termin entfernen</button>':''}</div></details><div class="error" id="form-error"></div></form>${state.settings.standaloneAuth&&o.appointment&&o.acceptance&&['Termin verbindlich','In Arbeit','Erledigt','Bezahlt'].includes(o.status)&&!o.synthetic?'<button class="sectiongap" data-click="calendarSync">Termin bei Google abgleichen</button>':''}`;}
function mailJobDetail(job){return !job.detail||job.detail==='PDF an Kunden und Betreiber bestätigt'||job.detail==='Resend hat die vorhandene E-Mail lesend bestätigt.'?(job.state==='sent'?'An den Versanddienst übergeben. Zustellung noch nicht geprüft.':'Versandstatus im Ablaufprotokoll prüfen.'):job.detail;}
function protocolMailStatus(o,kind){const jobs=state.jobs.filter(j=>j.order_id===o.id&&j.kind.startsWith('protocol-'+kind));const job=jobs[0];return o.synthetic?'<p class="hint">Testauftrag: keine Kunden-E-Mail.</p>':job?`<p class="hint">${esc(mailJobDetail(job))}</p>`:'<p class="hint">Kein automatischer Versand (keine Kundenunterschrift oder keine E-Mail-Adresse). Das PDF kannst du herunterladen oder teilen.</p>';}
function protocolDetail(o,kind){const saved=o[kind],pending=o.pending?.[kind],remoteSigned=pending?.content?.customerAbsent===true&&Boolean(pending.content.operatorSignature),label=kind==='intake'?'Annahmeprotokoll':'Rückgabeprotokoll',signed=Boolean(saved?.customerSignature);const pdf=state.settings.standaloneAuth&&saved?`<div class="actions"><a class="button" data-file-preview="application/pdf" href="/api/protocol/pdf?id=${encodeURIComponent(o.id)}&kind=${kind}">PDF öffnen</a><button data-click="sharePdf" data-kind="${kind}">PDF teilen</button></div>${protocolMailStatus(o,kind)}`:'';
  const compare=kind==='return'&&o.intake?`<details class="protocolreview"><summary>Annahmeprotokoll zum Vergleich</summary>${protocolSummaryHTML(o.intake,{kind:'intake'})}</details>`:'';
  if(remoteSigned&&!signed)return `${compare}${pendingHTML(o,kind)}${replacing===kind?`<div class="sectiontitle">Neue Fassung erstellen</div><p class="hint">Die bisherige Unterschrift gilt nur für die vorige Fassung. Prüfe und unterschreibe die neue Fassung erneut.</p>${protocolFormHTML({kind,protocol:pending.content,order:o,company:state.company,punkte:state.settings.protocolPoints,submitLabel:'',signLabel:'',remoteLabel:'Neue Fassung selbst unterschreiben'})}`:''}${historyHTML(o,kind)}`;
  if(signed)return `<div class="sectiontitle">Unterschriebenes ${label}</div>${protocolSummaryHTML(saved,{kind})}<div class="grid2 sectiongap"><div>Unterschrift Kunde${saved.vorab?' · vorab digital':''}${signatureImage(saved.customerSignature)}</div>${saved.customerAbsent?'':`<div>Unterschrift Betrieb${signatureImage(saved.operatorSignature)||'<p class="hint">—</p>'}</div>`}</div><p class="hint">Unterschrieben am ${date(saved.signedAt??saved.savedAt)}${saved.signedRemotely?' über den persönlichen Kundenzugang':''}. Unterschriebene Protokolle bleiben unverändert.</p>${pdf}${pendingHTML(o,kind)}${replacing===kind?`<div class="sectiontitle">Ersatzprotokoll erstellen</div><p class="hint">Das Ersatzprotokoll ersetzt das unterschriebene Protokoll erst, wenn der Kunde es unterschreibt.</p>${protocolFormHTML({kind,protocol:o.pending?.[kind]?.content??saved,order:o,company:state.company,punkte:state.settings.protocolPoints,id:'replacementform',submitLabel:'Korrekturentwurf speichern',signLabel:'',remoteLabel:'Kunde nicht vor Ort · selbst unterschreiben'})}`:'<button data-click="replaceProtocol" data-kind="'+kind+'">Korrekturprotokoll erstellen</button>'}${historyHTML(o,kind)}${compare}`;
  return `${saved?`<p class="notice">Gespeichertes ${label} · noch nicht vom Kunden unterschrieben. Du kannst es frei bearbeiten.</p>`:''}${pdf}${compare}${protocolFormHTML({kind,protocol:o.pending?.[kind]?.content??saved,order:o,company:state.company,punkte:state.settings.protocolPoints,submitLabel:saved?'Änderungen speichern':'Protokoll speichern',signLabel:'Anzeigen & unterschreiben',remoteLabel:'Kunde nicht vor Ort · selbst unterschreiben'})}${pendingHTML(o,kind)}${historyHTML(o,kind)}`;}
function historyHTML(o,kind){const items=o[kind+'History']??[],requests=(o.pendingHistory??[]).filter(p=>p.kind===kind);return (items.length||requests.length)?`<details class="sectiongap"><summary>Frühere Fassungen (${items.length+requests.length})</summary>${items.slice().reverse().map(p=>`<details class="protocolreview"><summary>${p.customerSignature?'Unterschrieben':'Entwurf'} · gespeichert ${date(p.savedAt??p.at)} · ersetzt ${date(p.replacedAt)}</summary>${protocolSummaryHTML(p,{kind})}${signatureImage(p.customerSignature)}</details>`).join('')}${requests.slice().reverse().map(p=>`<details class="protocolreview"><summary>Frühere Unterschriftsanfrage · erstellt ${date(p.createdAt)} · beendet ${date(p.discardedAt)}</summary>${protocolSummaryHTML(p.content,{kind})}<p class="hint">Diese Anfrage ist nicht mehr aktiv.</p></details>`).join('')}</details>`:'';}
function additionalInvoiceActions(o){
  if(o.synthetic||!state.settings.standaloneAuth||o.invoice?.provider!=='qonto')return '';
  const main=o.invoice,extras=(o.supplementaryInvoices??[]).map(record=>`<li><strong>${esc(record.number)}</strong> · ${money(record.totalCents)} · ${invoiceStatusLabel(record.status)}
    <small>Bezug ${esc(record.relatedInvoiceNumber)} · ${record.status==='canceled'?'storniert':'offen '+money(invoiceBalance(o,record).open)}</small>
    <a class="smallbtn" href="/api/order-invoices/${encodeURIComponent(o.id)}/${encodeURIComponent(record.id)}/pdf">PDF</a></li>`).join('');
  return (extras?'<h3>Nachtragsrechnungen</h3><ul class="timeline">'+extras+'</ul>':'')+
    ([main,...(o.invoiceHistory??[])].filter(item=>item.creditNote).map(item=>`<p>Stornobeleg ${esc(item.creditNote.number)} zur Rechnung ${esc(item.number)} · ${money(item.creditNote.totalCents)}
      <a class="smallbtn" href="/api/order-invoices/${encodeURIComponent(o.id)}/${encodeURIComponent(item.creditNote.id)}/pdf">Stornobeleg als PDF</a>${item!==main?` <a class="smallbtn" href="/api/order-invoices/${encodeURIComponent(o.id)}/${encodeURIComponent(item.id)}/pdf">Original als PDF</a>`:''}</p>`).join(''))+
    (['unpaid','paid'].includes(main.status)?'<div class="actions"><button type="button" data-click="supplementInvoice">Nachtragsrechnung für Zusatzleistungen</button><button type="button" data-click="correctInvoice">Storno &amp; korrigierte Rechnung</button></div>':'');
}
function paymentTarget(o){
  const list=activeInvoices(o);
  if(list.length<2)return '';
  return '<label>Rechnung<select name="invoiceId" required><option value="">Bitte auswählen</option>'+list.map(record=>
    `<option value="${esc(record.id)}">${esc(record.number)} · offen ${money(invoiceBalance(o,record).open)}</option>`).join('')+'</select></label>';
}
function abschlussDetail(o){
  if(!o.offer||o.invoice||o.synthetic||['Abgelehnt','Storniert','Abgelaufen'].includes(o.status))return '';
  const offen=abschlussOffen(o);
  return '<div class="sectiontitle">Abschluss-Check</div>'+(offen.length?'<ul>'+offen.map(p=>`<li>${esc(p.text)}</li>`).join('')+'</ul><p class="hint">Abrechnen geht trotzdem, aber nur mit Bestätigung.</p>':'<p class="hint">✓ Alle Belege vollständig.</p>');
}
function paymentDetail(o){const ps=o.payments??[],{total,paid:sum,open}=orderBalance(o);return pairs({'Festpreis':o.offer?money(o.offer.totalCents):'Noch kein Angebot','Eingegangen':money(sum),'Abrechnungsbetrag':total!==undefined?money(total):'—','Noch offen':open!==undefined?money(open):'—'})+`${state.settings.standaloneAuth&&o.offer&&!['Abgelehnt','Storniert','Abgelaufen'].includes(o.status)?invoiceDraftSummaryHTML(o):''}${abschlussDetail(o)}${o.invoice?invoiceResultHTML(o)+additionalInvoiceActions(o):o.offer&&!['Abgelehnt','Storniert','Abgelaufen'].includes(o.status)&&state.settings.standaloneAuth&&state.integrationReady?.qonto&&state.settings.numberAudit&&!o.synthetic?'<button class="primary" data-click="invoice">Abrechnen · Rechnung oder Quittung</button><p class="hint">Rechnung mit 7 Tagen Zahlungsziel oder Quittung, wenn bereits bar oder per Karte bezahlt. Ohne dokumentierten Arbeitsabschluss gilt der Rechnungstag als Leistungsende.</p>':'<p class="hint">Für die Abrechnung müssen Angebot, Qonto-Verbindung und Nummernstand geprüft sein.</p>'}${ps.length?'<div class="sectiontitle">Zahlungen</div><ul class="timeline">'+ps.map((p,i)=>`<li class="${p.cancelledAt?'cancelled':''}">${money(p.amountCents)} · ${esc(p.method)}${p.cancelledAt?' · storniert':''}<small>${date(p.at)}${p.note?' · '+esc(p.note):''}${p.receipt?` · <a data-file-preview="auto" href="/api/asset/${esc(p.receipt)}">Beleg</a>`:''}${p.history?.length?' · '+p.history.length+'× korrigiert':''}</small><span class="actions"><button class="smallbtn" data-payment-edit="${i}">Korrigieren</button>${p.cancelledAt?`<button class="smallbtn" data-payment-reactivate="${i}">Storno aufheben</button>`:`<button class="smallbtn danger" data-payment-cancel="${i}">Stornieren</button>`}</span></li>`).join('')+'</ul>':''}<form id="paymentform" class="sectiongap"><div class="sectiontitle">Zahlung erfassen</div>${paymentTarget(o)}<div class="grid2">${input('Betrag in €','amount','text',open&&activeInvoices(o).length<2?euro(open):'','inputmode="decimal" placeholder="z. B. 349,00"')}${input('Zahlungszeitpunkt','at','datetime-local',berlinLocal())}<label>Zahlungsart<select name="method"><option>Bar</option><option>Karte</option><option>Überweisung</option><option>PayPal</option></select></label><label>Beleg (optional)<input name="receipt" type="file" accept="image/*"></label></div>${input('Notiz','note','text','')}<label class="check"><input name="cashConfirmed" type="checkbox">Bei Bargeld: Eingang bestätigt.</label><label class="check"><input name="allowOverpayment" type="checkbox">Überzahlung / Trinkgeld ausdrücklich zulassen.</label><button class="primary" type="submit">Zahlung speichern</button><div class="error" id="form-error"></div></form>`;}
function notesDetail(o){return `${orderEvidenceHTML(buildOrderEvidence(o))}${o.slim?'':orderGalleryHTML()}${o.slim?'':orderMediaHTML()}<section class="order-evidence"><h3>Kommunikation</h3><div class="actions">${state.settings.standaloneAuth?'<button type="button" data-click="orderChat">Kundenchat öffnen</button>':''}<button type="button" data-view="mailbox">Postfach öffnen</button></div>${[['acceptance','Auftragsbestätigung'],['intake','Annahme'],['return','Rückgabe']].map(([kind,label])=>state.jobs.some(j=>j.order_id===o.id&&j.kind.startsWith('protocol-'+kind))?'<div><strong>'+label+'</strong>'+protocolMailStatus(o,kind)+'</div>':'').join('')}</section><h3>Notizen & Status</h3><form id="noteform"><div class="grid2"><label>Art<select name="kind"><option>Notiz</option><option>Telefonat</option><option>Rückfrage</option><option>Protokollergänzung</option><option>Wiedervorlage</option></select></label>${input('Wiedervorlage (optional)','followUp','date')}</div><label>Notiz / Ergänzung<textarea name="note" placeholder="Besprochenes, Rückfrage oder nächsten Schritt festhalten"></textarea></label><button class="primary">In der Kundenakte speichern</button><div class="error" id="form-error"></div></form><div class="sectiontitle">Betreuungsverlauf</div><ul class="timeline">${(o.notes??[]).map((n,index)=>({n,index})).reverse().map(({n,index})=>`<li><small>${date(n.at)} · ${esc(n.kind)}${n.followUp?' · Wiedervorlage '+esc(n.followUp)+(n.doneAt?' · erledigt '+date(n.doneAt):''):''}</small>${esc(n.note)}${n.followUp&&!n.doneAt?`<div><button type="button" class="smallbtn action-done" data-followup-done="${esc(o.id)}" data-note-index="${index}" data-note-at="${esc(n.at??'')}" aria-label="${esc('Wiedervorlage erledigt: '+(n.note||'Wiedervorlage ohne Notiz'))}">${icon('check')} Wiedervorlage erledigt</button></div>`:''}</li>`).join('')||'<li class="hint">Noch keine Notizen.</li>'}</ul>${(o.statusHistory??[]).length?`<details class="sectiongap"><summary>Statusverlauf</summary><ul class="timeline">${o.statusHistory.slice().reverse().map(h=>`<li><small>${date(h.at)}</small>${esc(h.from)} → ${esc(h.to)}${h.reason?' · '+esc(h.reason):''}</li>`).join('')}</ul></details>`:''}<div class="actions sectiongap"><button data-click="audit">Änderungsprotokoll ansehen</button>${o.status!=='Bezahlt'&&o.status!=='Storniert'?'<button class="danger" data-click="cancel">Auftrag stornieren</button>':''}${state.settings.standaloneAuth&&o.status==='Storniert'&&o.appointment&&!o.synthetic?'<button data-click="calendarSync">Google-Stornierung abgleichen</button>':''}${state.settings.standaloneAuth&&!o.synthetic?'<button data-click="reconcile">Anbieterresultat lesend prüfen</button>':''}</div>`;}
const bookingFormStates=new WeakMap();
function bookingFormState(form){return JSON.stringify([...form.querySelectorAll('input,select,textarea')].map(field=>[field.name,field.type,field.value,field.checked,field.type==='file'?[...field.files].map(file=>[file.name,file.size,file.type,file.lastModified]):null]));}
function bookingFormDirty(form){return Boolean(form&&(form.dataset.dirty==='true'||bookingFormStates.get(form)!==bookingFormState(form)));}
function markFormsSaved(scope=document){for(const form of scope.querySelectorAll?.('form')??[])if(!['signform','signatureform'].includes(form.id))bookingFormStates.set(form,bookingFormState(form));}
function hasUnsavedForms(scope=document){return Boolean(messagesView&&scope.contains($('#unified-inbox-root'))&&messagesView.hasPending())||Boolean(orderCommunication&&(scope===orderCommunication.element||scope.contains(orderCommunication.element))&&orderCommunication.hasPending())||[...scope.querySelectorAll?.('form')??[]].filter(form=>!form.closest('[data-order-communication]')).some(bookingFormDirty);}
const formObserver=new window.MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes){if(node.nodeType!==1)continue;for(const form of node.matches('form')?[node]:node.querySelectorAll('form'))if(!bookingFormStates.has(form))markFormsSaved(form.parentElement??form);}});
for(const id of ['app','modal']){const root=document.getElementById(id);if(root)formObserver.observe(root,{childList:true,subtree:true});}
function showQuickEntry(initialCommand,closeAssistant,source={}){
  if(!confirmDiscard())return;
  closeAssistant?.();
  const entryArea=synthetic,entryContext=location.hash;
  openQuickEntry({synthetic:entryArea,initialCommand,source,onCatalog:()=>{selected=null;view='prices';go('#prices');render();},onSaved:({kind})=>{
    if(entryArea===synthetic&&entryContext===location.hash){selected=null;view='mailbox';mailboxSection=kind==='task'?'tasks':'notes';mobileTasks=kind==='task';go('#mailbox');render();}
    toast(kind==='task'?'Aufgabe gespeichert.':'Notiz gespeichert.');
  }});
}
function confirmDiscard(scope=document){if(messagesView&&scope.contains($('#unified-inbox-root'))&&messagesView.hasSending()){toast('Die Nachricht wird gerade gespeichert. Bitte kurz warten.',{error:true});return false;}if(orderCommunication&&(scope===orderCommunication.element||scope.contains(orderCommunication.element))&&orderCommunication.hasSending()){toast('Eine Nachricht wird gerade gespeichert. Bitte kurz warten und anschließend erneut versuchen.',{error:true});return false;}return !hasUnsavedForms(scope)||window.confirm('Es gibt ungespeicherte Änderungen. Wirklich verwerfen und fortfahren?');}
function closeModal(){const m=$('#modal');if(!m.open||confirmDiscard(m))m.close();}
function modal(title,content,footer=''){const m=$('#modal');m.innerHTML=`<div class="modalhead"><h2>${title}</h2><button data-click="close" aria-label="Schließen">×</button></div><div class="modalbody">${content}</div>${footer?`<div class="modalfooter">${footer}</div>`:''}`;if(!m.open)m.showModal();enableSheet(m,{canClose:()=>confirmDiscard(m)});markFormsSaved(m);return m;}
function createModal(quick=false,desiredDate=''){quickBooking=quick;manualCreateModal({synthetic,modal,quickBooking:quick,desiredDate,onCustomerSearch:async term=>(await api('customers?q='+encodeURIComponent(term)+(synthetic?'&test=true':''))).customers,onCustomerLoad:id=>api('customer/'+encodeURIComponent(id))});}
// Ein-Mann-Betrieb: Preise und Termin werden gemeinsam gespeichert und auf Wunsch in einem Schritt an den Kunden gesendet.
const MAIL_PATTERN=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function bookingSendable(o){return Boolean(o&&!o.acceptance&&['Preise prüfen','Abgelaufen','Angebot offen'].includes(o.status));}
function bookingMailReady(o){return Boolean(state.settings.standaloneAuth&&state.settings.sendApproved&&!o.synthetic&&MAIL_PATTERN.test(o.source?.email??''));}
function bookingBarHTML(o){const send=bookingSendable(o),mail=send&&bookingMailReady(o);return `<div class="booking-savebar" role="group" aria-label="Angebot und Termin speichern"><div class="booking-savebar-actions"><button type="button" data-click="bookingSave">Entwurf speichern</button>${send?`<button type="button" class="primary" data-click="bookingSend">${mail?'Angebot & Termin senden':'Angebotslink erstellen'}</button>`:''}</div>${send&&!mail?`<p class="hint">${o.synthetic?'Testbereich: keine Kunden-E-Mail.':'E-Mail-Versand nicht freigegeben oder Kunden-E-Mail fehlt.'} Du bekommst den Link zum Teilen per WhatsApp.</p>`:''}<div class="error" id="booking-bar-error"></div></div>`;}
function withFormError(form,error){if(!error.formError)error.formError=form.querySelector('.error');return error;}
async function saveAppointmentForm(f){const d=formData(f);if(!d.start)throw withFormError(f,Error('Bitte Datum und Uhrzeit wählen oder „Termin entfernen“ nutzen.'));if(f.elements.durationHours){try{d.duration=String(hoursToMinutes(f.elements.durationHours.value));}catch(error){throw withFormError(f,error);}}try{return await action('appointment',{...d,manualDelivery:true,release:f.elements.release?.checked===true,releaseReason:d.releaseReason||'Terminänderung durch den Betrieb bestätigt',duration:Number(d.duration)||defaultDuration(selected)});}catch(error){throw withFormError(f,error);}}
async function saveBookingForms(){let saved=0;const price=$('#priceform');// Vorbelegte Preise ohne gespeicherte Begutachtung werden immer übernommen, sonst würde ein 0-€-Angebot freigegeben.
if(price&&(bookingFormDirty(price)||!selected.assessment)){try{await action('price',readPricing(price));}catch(error){throw withFormError(price,error);}saved++;}const appointment=$('#appointmentform');if(bookingFormDirty(appointment)){await saveAppointmentForm(appointment);saved++;}return saved;}
// Der Server liefert den Versandstand des aktuellen Links (offerSent); die Aktivitätsliste ist gekürzt.
function offerAlreadySent(o){return Boolean(o.offerToken&&o.offerSent);}
function offerLinkModal(o){const link=location.origin+'/angebot/'+o.offerToken;const wa=whatsapp(o.source.phone);modal('Angebot freigegeben · Link für den Kunden',`<p>${esc(o.source.name)} · ${esc(o.wg)} · ${money(o.offer?.totalCents)}</p><label>Angebotslink<input readonly value="${esc(link)}"></label><div class="actions">${wa?`<a class="button primary" target="_blank" rel="noreferrer" href="${esc(wa+'?text='+encodeURIComponent('Dein Angebot von White Gloss: '+link))}">Per WhatsApp senden</a>`:''}<button type="button" data-click="copyOfferLink" data-url="${esc(link)}">Link kopieren</button></div>`);}
async function bookingSendModal(){const o=selected,mail=bookingMailReady(o),sent=o.status==='Angebot offen'&&offerAlreadySent(o),a=o.appointment,base=o.offer&&o.status==='Angebot offen'?o.offer:o.assessment;modal(mail?'An Kunden senden?':'Kundenlink erstellen?',`<p class="badge good">✓ Preise und Termin sind gespeichert.</p>${pairs({'Kunde':o.source.name||'—','Empfänger':mail?o.source.email:'Link zum Teilen (WhatsApp)','Festpreis':money(base?.totalCents),'Termin':a?date(a.start)+' · '+a.delivery:'Noch kein Termin · wird später abgestimmt'})}${sent?'<p class="notice">Dieses Angebot wurde bereits gesendet. Der Kunde bekommt einen neuen Link, der alte wird ungültig.</p>':''}<p class="hint">${mail?'Der Kunde erhält eine E-Mail mit seinem persönlichen Link und bestätigt Angebot und Termin mit einer Unterschrift.':'Das Angebot wird freigegeben. Danach kannst du den Link per WhatsApp senden oder kopieren.'}</p><div id="modal-error" class="error"></div>`,`<button data-click="close">Zurück</button><button class="primary" data-click="bookingSendConfirmed">${mail?(sent?'Neu an Kunden senden':'Jetzt an Kunden senden'):'Angebot freigeben'}</button>`);}
async function bookingSendConfirmed(){let o=selected;const mail=bookingMailReady(o);if(['Preise prüfen','Abgelaufen'].includes(o.status))o=await action('confirm');else if(o.status==='Angebot offen'&&(!o.offerToken||(mail&&offerAlreadySent(o))))o=await action('renewOfferLink');else if(!bookingSendable(o))throw Error('Dieses Angebot ist nicht mehr offen.');if(!mail){$('#modal').close();offerLinkModal(o);toast('Angebot freigegeben.');return;}try{const result=await action('sendOffer');$('#modal').close();if(result.deliveryWarning)offerLinkModal(result);toast(result.deliveryWarning||'Angebot & Termin an den Kunden gesendet. Zustellung siehe Ablauf.');}catch(error){$('#modal').close();toast('Angebot und Termin gespeichert. Versand nicht bestätigt: '+error.message);}}
function requireSavedBooking(){for(const [id,message] of [['priceform','Bitte geänderte Leistungen und Preise zuerst speichern.'],['appointmentform','Bitte den geänderten Termin zuerst speichern.']]){const form=document.getElementById(id);if(bookingFormDirty(form))throw Object.assign(Error(message),{formError:form.querySelector('.error')});}}
async function action(name,input={}){const sibling=name==='price'?$('#appointmentform'):name==='appointment'?$('#priceform'):null;const keepSibling=bookingFormDirty(sibling)?sibling:null;const o=await api('action',{id:selected.id,version:selected.version,action:name,input});selected=o;state=await api('state');applyPriceState(state.servicePrices);render();if(keepSibling)document.getElementById(keepSibling.id)?.replaceWith(keepSibling);return o;}
async function uploadFile(file,kind='photo',orderId=selected.id){const r=await panelFetch('/api/upload/'+encodeURIComponent(orderId)+'?kind='+kind+(kind==='signature'?'&draft='+protocolDraft.id+'&hash='+protocolDraft.hash:''),{method:'POST',headers:{'Content-Type':file.type},body:file});const d=await r.json().catch(()=>({error:r.status===413?'Datei ist zu groß (höchstens 100 MB).':'Upload nicht bestätigt.'}));if(!r.ok)throw Error(d.error??'Upload fehlgeschlagen.');return d.id;}
function signModal(title,summary,extra=''){const m=modal(title,`${summary}<form id="signform">${signatureBox('customerSign','Unterschrift Kunde')}${extra}<div class="error" id="modal-error"></div><button class="primary" type="submit">Unterschrift speichern</button></form>`);const pads=mountSignatures(m);return pads.customerSign;}
let activePad=null,signContext=null;
async function sharePdf(kind){const r=await fetch('/api/protocol/pdf?id='+encodeURIComponent(selected.id)+'&kind='+kind);if(!r.ok)throw Error('PDF konnte nicht erstellt werden.');const file=new File([await r.blob()],selected.wg+'-'+({intake:'Annahmeprotokoll',return:'Rueckgabeprotokoll',acceptance:'Auftragsbestaetigung'})[kind]+'.pdf',{type:'application/pdf'});if(navigator.canShare?.({files:[file]})){await navigator.share({files:[file],title:file.name});return;}const link=document.createElement('a');link.href=URL.createObjectURL(file);link.download=file.name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000);}
document.addEventListener('click',async e=>{if(isOffer||isDocument||isInvoicePage)return;const v=e.target.closest('[data-view]'),order=e.target.closest('[data-order]'),tb=selected?e.target.closest('[data-tab]'):null,f=e.target.closest('[data-filter]'),orderGroupButton=e.target.closest('[data-order-group]'),systemCheck=e.target.closest('[data-system-check]'),check=e.target.closest('[data-check]'),click=e.target.closest('[data-click]'),customer=e.target.closest('[data-customer]'),newOrder=e.target.closest('[data-new-order]'),payEdit=e.target.closest('[data-payment-edit]'),payCancel=e.target.closest('[data-payment-cancel]'),payReactivate=e.target.closest('[data-payment-reactivate]'),followDone=e.target.closest('[data-followup-done]'),withdrawalReviewed=e.target.closest('[data-withdrawal-reviewed]');try{
  const invite=e.target.closest('[data-portal-invite]');
  if(invite){
    if(invite.disabled||e.detail>1)return;
    invite.disabled=true;
    try{const result=await api('portal-admin/invite',{kind:invite.dataset.portalInvite,id:invite.dataset.id,email:invite.dataset.email,requestId:crypto.randomUUID()});toast(result.message);}
    catch(error){toast(error.status?error.message:'Versandbestätigung fehlt. Bitte die Verbindung prüfen.');}
    finally{setTimeout(()=>{invite.disabled=false;},600);}
    return;
  }
  const contactMail=e.target.closest('[data-compose-contact]');
  if(contactMail){e.preventDefault();if(!confirmDiscard())return;
    if($('#modal')?.open)$('#modal').close();
    pendingMailDraft={to:contactMail.dataset.composeContact,orderId:contactMail.dataset.contactOrder||'',subject:contactMail.dataset.contactName||''};
    go('#mailbox');await openLocation();return;
  }
  const mailAck=e.target.closest('[data-mail-ack]');if(mailAck){e.preventDefault();mailAck.disabled=true;try{await api('system/mail-problem/ack',{id:mailAck.dataset.mailAck});await loadActionExtras();toast('E-Mail-Problem als erledigt markiert.');}finally{if(mailAck.isConnected)mailAck.disabled=false;}return;}
  if(withdrawalReviewed){e.preventDefault();withdrawalReviewed.disabled=true;try{await api('overview/withdrawal/review',{id:withdrawalReviewed.dataset.withdrawalReviewed});await loadActionExtras();toast('Widerruf als geprüft markiert.');}finally{if(withdrawalReviewed.isConnected)withdrawalReviewed.disabled=false;}return;}
  if(followDone){e.preventDefault();if(!confirmDiscard())return;const id=followDone.dataset.followupDone,target=selected?.id===id?selected:state.orders.find(o=>o.id===id);if(!target)throw Error('Auftrag nicht gefunden. Bitte aktualisieren.');followDone.disabled=true;try{const updated=await api('action',{id,version:target.version,action:'followUpDone',input:{index:Number(followDone.dataset.noteIndex),at:followDone.dataset.noteAt||null}});if(selected?.id===id)selected=updated;state=await api('state');applyPriceState(state.servicePrices);render();toast('Wiedervorlage erledigt.');}finally{if(followDone.isConnected)followDone.disabled=false;}return;}
  if(v){
    if(v.tagName==='A'&&(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey))return;
    e.preventDefault();if(!confirmDiscard())return;
    if(v.closest('.overview-shell'))query='';
    mobileTasks=false;searchReturn=null;chatThread=null;whatsappThread=null;
    const target=v.dataset.view;
    if(target==='finance-receipts'&&v.dataset.financeFocus)focusFinanceReceipt(v.dataset.financeFocus);
    view=['requests','active'].includes(target)?'orders':['chat','whatsapp'].includes(target)?'inbox':target;
    if(v.closest('.mobile-dock')&&view==='mailbox')mailboxSection='mail';
    selected=null;
    if(view==='orders'){
      orderGroup=target==='requests'?'requests':target==='active'?'active':'all';
      filter=STATES.includes(v.dataset.stage)?v.dataset.stage:'Alle';
    }
    go(view==='orders'?orderStatusHash(filter):'#'+view);
    $('.sidebar')?.classList.remove('open');render();return;
  }
  if(orderGroupButton){e.preventDefault();if(!confirmDiscard())return;orderGroup=orderGroupButton.dataset.orderGroup;filter='Alle';view='orders';selected=null;go('#orders');render();return;}
  if(customer){e.preventDefault();await customerModal(customer.dataset.customer);return;}
  if(newOrder){e.preventDefault();await newOrderFor(newOrder.dataset.newOrder);return;}
  if(order){e.preventDefault();if(!confirmDiscard())return;searchReturn=null;const customerId=order.closest('.customer-record')?$('#modal #customerform')?.dataset.id:null;await openOrder(order.dataset.order,order.dataset.orderTab,customerId);if($('#modal').open)$('#modal').close();return;}
  if(tb){if(tb.dataset.tab===tab)return;if(!confirmDiscard(document.getElementById('order-panel-'+tab)??document))return;tab=tb.dataset.tab;replacing=null;render();document.getElementById('order-tab-'+tab)?.focus();document.getElementById('order-panel-'+tab)?.scrollIntoView({block:'start'});return;}if(f){
    filter=filter===f.dataset.filter?'Alle':f.dataset.filter;
    if(orderGroup==='all'){locationHash=orderStatusHash(filter);history.replaceState(history.state,'',locationHash);}
    render();return;
  }
  if(payEdit){const p=selected.payments[Number(payEdit.dataset.paymentEdit)];modal('Zahlung korrigieren',`<form id="paymenteditform" data-index="${payEdit.dataset.paymentEdit}"><div class="grid2">${input('Betrag in €','amount','text',euro(p.amountCents),'inputmode="decimal"')}${input('Zahlungszeitpunkt','at','datetime-local',berlinLocal(p.at))}<label>Zahlungsart<select name="method">${['Bar','Karte','Überweisung','PayPal'].map(m=>`<option ${m===p.method?'selected':''}>${m}</option>`).join('')}</select></label>${input('Notiz','note','text',p.note??'')}</div><label class="check"><input name="allowOverpayment" type="checkbox">Überzahlung / Trinkgeld ausdrücklich zulassen.</label><p class="hint">Die bisherige Angabe bleibt im Verlauf der Zahlung erhalten.</p><button class="primary" type="submit">Korrektur speichern</button><div class="error" id="modal-error"></div></form>`);return;}
  if(payReactivate){const index=Number(payReactivate.dataset.paymentReactivate),p=selected.payments[index];await action('paymentEdit',{id:p.id,index,reactivate:true});toast('Storno aufgehoben. Die Zahlung zählt wieder.');return;}
  if(payCancel){const p=selected.payments[Number(payCancel.dataset.paymentCancel)];await action('paymentEdit',{id:p.id,index:Number(payCancel.dataset.paymentCancel),cancelled:true});toast('Zahlung storniert. Sie bleibt im Verlauf sichtbar.');return;}
  if(systemCheck){systemCheck.disabled=true;try{const r=await api('check',{kind:systemCheck.dataset.systemCheck});toast(r.message);await refresh();}catch(error){await refresh().catch(()=>{});throw error;}finally{systemCheck.disabled=false;}return;}
  if(check){$('#settings-error').textContent='';const form=$('#settingsform');const data=formData(form);const fields={website:['hubKey'],email:['resendKey','sender','reviewUrl'],calendar:['calendarProvider','calendarId','calendarToken'],qonto:['qontoLogin','qontoKey']}[check.dataset.check];check.disabled=true;try{await api('settings',Object.fromEntries(fields.map(k=>[k,data[k]])));const r=await api('check',{kind:check.dataset.check});toast(r.message);state=await api('state');applyPriceState(state.servicePrices);for(const key of fields)if(form.elements[key]?.type==='password')form.elements[key].value='';if(check.dataset.check==='qonto')render();}finally{check.disabled=false;}return;}
  const financeAction=e.target.closest('[data-finance-order-action]');
  if(financeAction){
    e.preventDefault();if(!confirmDiscard())return;
    const command=financeAction.dataset.financeOrderAction;
    if(!['invoiceDraft','invoice','invoiceMail','invoiceReminder','supplementInvoice','correctInvoice'].includes(command))return;
    const id=financeAction.dataset.financeOrderId;
    await openOrder(id,'payment');
    if(selected?.id!==id)return;
    const control=document.createElement('button');control.type='button';control.dataset.click=command;
    $('#content').append(control);control.click();control.remove();return;
  }
  if(!click)return;const k=click.dataset.click,kind=click.dataset.kind;
  if(['create','quickEntry','receiptCapture'].includes(k))click.closest('.panel-tools')?.removeAttribute('open');
  if(k==='quickEntry'){e.preventDefault();showQuickEntry();return;}
  if(k==='receiptCapture'){e.preventDefault();if(!confirmDiscard())return;const captureArea=synthetic,captureContext=location.hash;click.disabled=true;try{const saved=await openReceiptCapture({synthetic:captureArea,onStatus:text=>toast(text)});if(saved&&captureArea===synthetic&&captureContext===location.hash){selected=null;view='finance-receipts';go('#finance-receipts');render();toast('Beleg gespeichert. Du findest ihn oben im Belegeingang.');}}finally{if(click.isConnected)click.disabled=false;}return;}
  if(k==='reviewMail'){e.preventDefault();if(reviewMailBusy||!selected)return;reviewMailBusy=true;click.disabled=true;const orderId=selected.id,version=selected.version;try{const result=await api('action',{id:orderId,version,action:'reviewMail',input:{confirmed:true}});state=await api('state');applyPriceState(state.servicePrices);if(selected?.id===orderId)selected=result;render();toast(result.message??'Versandstatus gespeichert.');}finally{reviewMailBusy=false;if(click.isConnected)click.disabled=false;}return;}
  if(k==='navGroup'){const group=Number(click.dataset.navGroup);if(!openNavGroups.delete(group))openNavGroups.add(group);const open=openNavGroups.has(group);saveNavGroups();click.setAttribute('aria-expanded',String(open));document.getElementById(click.getAttribute('aria-controls')).hidden=!open;return;}
  if(['onsiteAccept','confirm','replaceOffer','signPending','confirmAppointmentSign','confirmAppointmentRelease','sendOffer','offerFollowUp','offerLink','renewOfferLink','bookingSave','bookingSend'].includes(k)){const saved=await saveBookingForms();if(k==='bookingSave'){toast(saved?'Angebot & Termin gespeichert.':'Alles ist bereits gespeichert.');return;}}
  // Vor jeder Freigabe oder Unterschrift: kein Angebot mit offenem Abholpreis. Der Server prüft das ebenfalls.
  if(['onsiteAccept','confirm','replaceOffer','bookingSend'].includes(k)&&orderPickupOpen(selected))throw withFormError($('#priceform')??document.body,Error(pickupOpenNote));
  if(['confirmPrice','sendOfferConfirmed','offerFollowUpConfirmed','bookingSendConfirmed'].includes(k))requireSavedBooking();
  if(k==='bookingSend'){await bookingSendModal();return;}
  if(k==='bookingSendConfirmed'){click.disabled=true;try{await bookingSendConfirmed();}finally{click.disabled=false;}return;}
  if(k==='copyOfferLink'){const url=click.dataset.url;try{await navigator.clipboard.writeText(url);toast('Angebotslink kopiert.');}catch{window.prompt('Angebotslink',url);}return;}
  if(k==='portalRequest'){const r=await api('portal-admin/request',{id:click.dataset.request,decision:click.dataset.decision});toast(r.message??(click.dataset.decision==='decline'?'Kundenwunsch abgelehnt.':'Kundenwunsch erledigt.'));await refresh();return;}
  if(k==='portalCopy'||k==='portalShare'){
    const id=selected.id,phone=String(selected.source.phone??'').replace(/[^0-9+]/g,'').replace(/^0/,'+49').replace(/^\+/,'');
    const share=k==='portalShare'?window.open('about:blank','_blank'):null;
    if(share)share.opener=null;
    try{const link=await api('portal-admin/link',{orderId:id});
      if(share)share.location.replace('https://wa.me/'+phone+'?text='+encodeURIComponent(link.url));
      else{await navigator.clipboard.writeText(link.url);toast('Persönlicher Portal-Link kopiert.');}
    }catch(error){share?.close();throw error;}
    return;
  }
  if(k==='portalInvite'){const result=await action('portalInvite',{});toast(result.deliveryWarning||result.message||'Einladung vom Versanddienst angenommen.');return;}
  if(k==='logout'){if(!confirmDiscard())return;const response=await fetch('/auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!response.ok)throw Error('Abmeldung nicht bestätigt.');location.assign('/auth/login');return;}
  if(k==='tasks'){if(!confirmDiscard())return;mobileTasks=true;searchReturn=null;view='mailbox';selected=null;go('#mailbox');$('.sidebar')?.classList.remove('open');render();return;}if(k==='menu')setMenu(!$('.sidebar').classList.contains('open'),click);if(k==='menuClose')setMenu(false);if(k==='close')closeModal();if((k==='back'||k==='backSection')&&confirmDiscard()){
    const destination=backDestination();
    searchReturn=null;backTo(destination);await openLocation(destination);
  }if((k==='refresh'||k==='systemRefresh')&&confirmDiscard())await refresh();
  if(k==='searchReturn'&&searchReturn){const destination=searchReturn;searchReturn=null;query='';if(destination.orderId)await openOrder(destination.orderId);else{view=destination.view;selected=null;go('#'+view);render();}tab=destination.tab??tab;if(selected)render();}
  if(k==='newCustomer')await customerModal(null);
  if(k==='linkCustomer'){modal('Kunden zuordnen',`<label>Kunde suchen<input id="link-search" type="search" placeholder="Name, Telefon, E-Mail oder Kennzeichen"></label><div id="link-results"></div><p class="hint">Oder neuen Kunden aus den Auftragsangaben anlegen:</p><button data-click="linkNewCustomer">Neuen Kunden anlegen und zuordnen</button><div class="error" id="modal-error"></div>`);$('#link-search').addEventListener('input',async ev=>{const found=(await api('customers?q='+encodeURIComponent(ev.target.value)+(selected.synthetic?'&test=true':''))).customers;$('#link-results').innerHTML=found.map(c=>`<div class="row"><span>${esc(c.name||c.company||'Ohne Namen')} · ${esc(c.phone||c.email||'')}</span><button class="smallbtn" data-click="linkTo" data-id="${c.id}" data-vehicle="${esc(c.vehicles[0]?.id??'')}">Zuordnen</button></div>`).join('')||'<p class="hint">Kein Kunde gefunden.</p>';});}
  if(k==='linkTo'){selected=await api('link',{orderId:selected.id,customerId:click.dataset.id,vehicleId:click.dataset.vehicle||null});$('#modal').close();await refresh();toast('Kunde zugeordnet.');}
  if(k==='linkNewCustomer'){const s=selected.source;const c=await api('customer',{synthetic:selected.synthetic,customer:{name:s.name,company:s.company,phone:s.phone,email:s.email,address:s.address,city:s.city,reviewConsent:s.reviewConsent}});const veh=s.vehicle||s.plate?await api('vehicle',{customerId:c.id,vehicle:{label:s.vehicle,plate:s.plate}}):null;selected=await api('link',{orderId:selected.id,customerId:c.id,vehicleId:veh?.id??null});$('#modal').close();await refresh();toast('Kunde angelegt und zugeordnet.');}
  if(k==='qontoNumbers'){const r=await api('qonto/numbers',{});await refresh();toast(r.count+' Qonto-Rechnungen gelesen; höchste WG-Nummer '+r.maxNumber+'. Bisherige Buchungen zusätzlich abgleichen.');}
  if(k==='background'){const r=await api('background',{});await refresh();toast(r.deliveryError??'Angebote & Fälligkeiten geprüft.');}if(k==='migration'){const fingerprint=await downloadMigration();toast('Verschlüsselte Übertragung erstellt. Serverschlüssel: '+fingerprint.slice(0,16));}
  if(k==='calendarConnect'){const response=await fetch('/auth/calendar/start',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});const result=await response.json();if(!response.ok)throw Error(result.error??'Google-Verbindung konnte nicht begonnen werden.');const authorization=new URL(result.authorizationUrl);if(authorization.origin!=='https://accounts.google.com'||authorization.pathname!=='/o/oauth2/v2/auth')throw Error('Google-Anmeldeziel konnte nicht geprüft werden.');location.assign(authorization.href);return;}
  if(k==='calendarSync'){await action('calendarSync');toast('Google-Termin abgeglichen.');}
  if(k==='supplementInvoice'){
    const order=selected,endpoint='order-invoices/'+encodeURIComponent(order.id),{pending}=await api(endpoint);
    if(selected?.id!==order.id||selected?.version!==order.version)return;
    if(pending&&pending.kind!=='supplement')throw Error('Zuerst den offenen Storno abschließen.');
    const formHTML=invoiceDraftForm({...order,invoiceDraft:pending?.draft??(order.miraInvoiceFollowups?.supplement?.invoiceId===order.invoice.id?order.miraInvoiceFollowups.supplement:null)},{supplement:true});
    const dialog=modal('Nachtragsrechnung · '+esc(order.invoice.number),formHTML);
    const form=dialog.querySelector('#invoiceDraftform');form.dataset.supplement=order.id;form.dataset.version=order.version;
    form.dataset.requestId=pending?.id??crypto.randomUUID();mountInvoiceDraftForm(form);
  }
  if(k==='correctInvoice'){
    const order=selected,endpoint='order-invoices/'+encodeURIComponent(order.id),{pending}=await api(endpoint);
    if(selected?.id!==order.id||selected?.version!==order.version)return;
    if(pending&&pending.kind!=='correction')throw Error('Zuerst die offene Nachtragsrechnung abschließen.');
    modal('Storno &amp; korrigierte Rechnung',`<form id="correction-invoice-form" data-id="${esc(order.id)}" data-version="${order.version}" data-request-id="${esc(pending?.id??crypto.randomUUID())}">
      <p>Rechnung <strong>${esc(order.invoice.number)}</strong> über ${money(order.invoice.totalCents)}. Das Original bleibt erhalten. Qonto stellt einen vollständigen Stornobeleg aus. Der neue Entwurf wird nicht ausgestellt oder versendet.</p>
      ${order.invoice.status==='paid'?'<p class="notice">Die ursprüngliche Zahlung bleibt beim Original. Keine Erstattung oder Umbuchung wird ausgelöst.</p>':''}
      <label>Stornogrund<textarea name="reason" required minlength="3" maxlength="500">${esc(pending?.reason??(order.miraInvoiceFollowups?.correction?.invoiceId===order.invoice.id?order.miraInvoiceFollowups.correction.reason:''))}</textarea></label>
      <label>Ursprüngliche Rechnungsnummer bestätigen<input name="invoiceNumber" required autocomplete="off"></label>
      <button class="primary" type="submit">Stornobeleg erstellen und Korrekturentwurf öffnen</button><div id="modal-error" class="error"></div></form>`);
  }
  if(k==='invoiceDraft'){modal('Rechnungsentwurf bearbeiten · '+esc(selected.wg),invoiceDraftForm(selected));mountInvoiceDraftForm($('#invoiceDraftform'));}if(k==='invoice'){const invoiceOrder=structuredClone(selected);const inventory=await api('qonto/clients?id='+encodeURIComponent(invoiceOrder.id));if(selected?.id!==invoiceOrder.id||selected?.version!==invoiceOrder.version)throw Error('Der Auftrag hat sich geändert. Bitte erneut öffnen.');modal('Abrechnen · '+esc(invoiceOrder.wg),invoiceForm(invoiceOrder,inventory));mountInvoiceForm($('#invoiceform'),invoiceOrder,inventory);}
  if(k==='invoiceSync'){const r=await action('invoiceSync');toast(r.invoiceMessage??'Zahlstatus abgeglichen.');}
  if(k==='invoiceMarkPaid'){const r=await action('invoiceMarkPaid');toast(r.invoiceMessage??'In Qonto als bezahlt markiert.');}
  if(k==='invoicePayPalLink'){const amount=selected.invoiceInfo?.openCents??0;modal('PayPal-Zahlungslink hinterlegen',`<form id="paypal-link-form" data-amount="${amount}"><p>Rechnung ${esc(selected.invoice.number)} · noch offen: <strong>${money(amount)}</strong></p><label>PayPal-Zahlungslink<input type="url" name="url" required maxlength="180"></label><label class="check"><input type="checkbox" name="confirmed" required>Der Link gehört zu meinem PayPal-Geschäftskonto, ist nur für diese Rechnung und hat einen festen Gesamtbetrag von ${money(amount)}. Keine zusätzliche Steuer, Versandkosten oder veränderbare Menge.</label><button class="primary" type="submit">Im Kundenbereich anzeigen</button><div class="error" id="modal-error"></div></form>`);}
  if(k==='invoicePayPalRemove'){await action('invoicePayPalLink',{remove:true});toast('Der Link wird im Panel nicht mehr angezeigt. Falls nötig, auch in PayPal deaktivieren.');}
  if(k==='invoiceMail')modal('Rechnung per E-Mail senden',`<p>Empfänger: ${esc(selected.source.email||'Keine E-Mail hinterlegt')}</p><p>${esc(selected.invoice?.number??'')} · PDF im Anhang, Kopie an dich.</p><div id="modal-error" class="error"></div>`,`<button data-click="close">Zurück</button><button class="primary" data-click="invoiceMailConfirmed">Jetzt senden</button>`);
  if(k==='invoiceMailConfirmed'){click.disabled=true;try{const r=await action('invoiceMail');$('#modal').close();toast(r.invoiceMessage??'Versand angefordert.');}finally{click.disabled=false;}}
  if(k==='invoiceReminder'){const draft=selected.invoiceInfo?.reminderDraft;modal(draft?'Mahnentwurf prüfen':'Mahnstufe senden',`<p>Empfänger: ${esc(selected.source.email||'Keine E-Mail hinterlegt')}</p><p>${esc(selected.invoiceInfo?.pending?.label??selected.invoiceInfo?.next?.label??'Zahlungserinnerung')} zu ${esc(selected.invoice?.number??'')}. Vorher wird der Zahlstatus in Qonto geprüft; bei Zahlungseingang entfällt die E-Mail.</p>${draft?`<p><strong>${esc(draft.subject)}</strong></p><p class="invoice-mail-preview">${esc(draft.text)}</p><p class="hint">Beim Versand ergänzt das Panel einen gültigen Kundenlink.</p>`:''}<div id="modal-error" class="error"></div>`,`<button data-click="close">Zurück</button><button class="primary" data-click="invoiceReminderConfirmed" data-review-hash="${esc(draft?.reviewHash??'')}">Jetzt senden</button>`);}
  if(k==='invoiceReminderConfirmed'){click.disabled=true;try{const r=await action('invoiceReminder',{reviewHash:click.dataset.reviewHash||null});$('#modal').close();toast(r.invoiceMessage??'Versand angefordert.');}finally{click.disabled=false;}}
  if(k==='invoicePortal'){const url=click.dataset.url;try{await navigator.clipboard.writeText(url);toast('Kundenlink kopiert. Der Kunde meldet sich mit seiner E-Mail-Adresse an.');}catch{window.prompt('Kundenlink',url);}}

  if(k==='sendOffer')modal('Angebot versenden',`<p>Empfänger: ${esc(selected.source.email||'Keine E-Mail hinterlegt')}</p><p>${esc(selected.wg)} · ${money(selected.offer.totalCents)} brutto</p><p>Der Kunde erhält den persönlichen Link und meldet sich mit E-Mail-Adresse und Passwort an. Falls noch kein Passwort besteht, kann er sein Kundenkonto sicher einrichten.</p><div id="modal-error" class="error"></div>`,`<button data-click="close">Zurück</button><button class="primary" data-click="sendOfferConfirmed">Angebot jetzt senden</button>`);if(k==='sendOfferConfirmed'){click.disabled=true;const result=await action('sendOffer');$('#modal').close();toast(result.deliveryWarning||'Resend hat den Angebotsversand bestätigt.');}
  if(k==='offerFollowUp')modal('Angebot nachfassen',`<p>Empfänger: ${esc(selected.source.email||'Keine E-Mail hinterlegt')}</p><p>Nur ein bereits versendetes, noch offenes Angebot wird einmalig erinnert. Der Kunde erhält keinen Token in der URL.</p><div id="modal-error" class="error"></div>`,`<button data-click="close">Zurück</button><button class="primary" data-click="offerFollowUpConfirmed">Erinnerung ausdrücklich senden</button>`);if(k==='offerFollowUpConfirmed'){click.disabled=true;await action('offerFollowUp');$('#modal').close();toast('Der Versanddienst hat die Erinnerung angenommen. Die Zustellung ist nicht bestätigt.');}
  if(k==='renewOfferLink'){await action('renewOfferLink');toast('Neuer persönlicher Angebotslink erstellt.');}if(k==='offerLink'){const link=location.origin+'/angebot/'+selected.offerToken;const wa=whatsapp(selected.source.phone);modal('Persönlicher Angebotslink',`<p>${esc(selected.source.name)} · ${esc(selected.source.email||'Kunden-E-Mail fehlt')}</p><label>Angebotslink<input readonly value="${esc(link)}"></label>${wa?`<a class="button" target="_blank" rel="noreferrer" href="${esc(wa+'?text='+encodeURIComponent('Dein Angebot von White Gloss: '+link))}">Per WhatsApp senden</a>`:''}<p>Der Kunde meldet sich mit seiner E-Mail-Adresse und seinem Passwort an. Er sieht ausschließlich sein eigenes Angebot.</p>`);}
  if(k==='orderChat'){if(!confirmDiscard())return;const id=await openChatForOrder(selected.id);selected=null;view='inbox';whatsappThread=null;chatThread=id;go('#chat='+id);render();}
  if(k==='test'&&confirmDiscard()){searchReturn=null;setPanelArea(!synthetic);selected=null;chatThread=null;whatsappThread=null;if(view==='inbox')go('#inbox');render();}if(k==='create')createModal();if(k==='bookNow')createModal(true,click.dataset.day??'');if(k==='calendarMode'){calendarMode=click.dataset.mode==='agenda'?'agenda':'month';render();}
  if(k==='amendOffer'){
    const quote=readPricing($('#priceform')),previous=selected.offer.totalCents;
    if(orderPickupOpen(selected,quote))throw withFormError($('#priceform'),Error(pickupOpenNote));
    const delta=quote.totalCents-previous;
    modal(esc(state.company.terms.amendment),`<form id="amendOfferForm"><p>Geänderte Positionen aus dem Angebotsentwurf</p>${offerLinesHTML(quote)}<p>Alter Preis ${money(previous)} → Neuer Gesamtpreis ${money(quote.totalCents)} · Differenz ${money(delta)}</p><label>Grund<select name="category">${Object.entries(amendmentReasons).map(([key,label])=>`<option value="${key}">${esc(label)}</option>`).join('')}</select></label><label>Befund<textarea name="description" maxlength="1200" required></textarea></label><label>Beweisfotos (bei Befund Pflicht, höchstens 4)<input type="file" name="photos" multiple accept="image/jpeg,image/png,image/webp"></label><p class="hint">${delta>0?'Mehrkosten gelten erst, wenn der Kunde schriftlich bestätigt.':'Kein Aufpreis: Du kannst den Nachtrag direkt übernehmen.'}</p><div class="amendment-actions"><button type="submit" value="onsite">Kunde unterschreibt jetzt hier</button><button type="submit" value="portal">Nach Telefonat: an Kundenzugang senden</button>${delta<=0?'<button type="submit" value="owner">Ohne Aufpreis übernehmen</button>':''}</div><div class="error" role="alert"></div></form>`);
    return;
  }
  if(k==='editOrderStatus'){const o=selected;if(o)modal('Status bearbeiten',`<form id="statusform" class="formsection card sectiongap"><p class="hint">Als Admin kannst du jeden Status direkt setzen. Die Änderung wird mit Grund im Verlauf festgehalten. Dokumente und Kundenfreigaben werden separat geführt.</p><div class="grid2"><label>Neuer Status<select name="status">${STATES.map(s=>`<option ${s===o.status?'selected':''}>${s}</option>`).join('')}</select></label>${input('Grund (optional)','reason','text','')}</div><button type="submit">Status speichern</button><div class="error"></div></form>`);return;}
  if(k==='inboxCheck'){if(synthetic)throw Error('Website-Eingangsprüfung ist im Testbereich gesperrt.');const r=await api('system/inbox/check',{});await refresh();toast(`${r.checked} Anfragen geprüft, ${r.rejected} unvollständig. Es wurde kein Auftrag erstellt.`);}
  if(k==='import'){if(synthetic)throw Error('Website-Import ist im Testbereich gesperrt.');const r=await api('import',{});toast(`${r.created} neue Anfragen, ${r.updated} aktualisiert, ${r.checked} geprüft, ${r.skipped??0} ausgelassen, ${r.rejected??0} abgelehnt.`);await refresh();}

  if(k==='confirm')modal('Fixpreis freigeben',`<p>Leistungen: ${esc(selected.assessment?.services||'—')}</p><p><strong>Gesamtfestpreis: ${money(selected.assessment?.totalCents)}</strong></p>${priceNoteHTML()}<p class="hint">Danach kann der Kunde online annehmen. Solange er nicht unterschrieben hat, kannst du die Preise weiter anpassen.</p><div id="modal-error" class="error"></div>`,`<button data-click="close">Zurück</button><button class="primary" data-click="confirmPrice">Fixpreis freigeben</button>`);if(k==='confirmPrice'){await action('confirm');$('#modal').close();toast('Fixpreis freigegeben.');}
  if(k==='reject')modal('Anfrage ablehnen','<form id="rejectform"><label>Grund (optional)<textarea name="reason"></textarea></label><button class="danger">Ablehnung speichern</button><div id="modal-error" class="error"></div></form>');
  if(k==='appointmentWish'){const f=$('#appointmentform');f.elements.start.value=wishStart(selected.source);f.elements.start.dispatchEvent(new window.Event('input',{bubbles:true}));return;}
  if(k==='bookingphotos'){await loadBookingPhotos($('[data-inquiry-photos]')??$('#websitephotos'),selected.id);}
  if(k==='websitephotos'){const photos=await api('websitephotos/'+selected.id);$('#websitephotos').innerHTML=photos.length?photos.map(p=>p.mime.startsWith('image/')?`<a href="${esc(p.url)}" data-file-preview="${esc(p.mime)}" data-file-name="${esc(p.name)}"><img loading="lazy" src="${esc(p.url)}" alt="${esc(p.name)}"></a>`:`<a href="${esc(p.url)}" target="_blank" rel="noreferrer">${esc(p.name)} · Video öffnen</a>`).join(''):'<p class="hint">Keine Website-Fotos verfügbar.</p>';}
  if(k==='cancel')modal('Auftrag stornieren','<form id="cancelform"><label>Grund der Stornierung (optional)<textarea name="reason"></textarea></label><p>Ein vorhandener eigener Google-Termin wird nach freigegebenem Kalenderabgleich aufgehoben. Kundennachrichten werden hier nicht versendet. Über „Status bearbeiten“ lässt sich der Auftrag wieder aktivieren.</p><button class="danger">Stornierung speichern</button><div class="error" id="modal-error"></div></form>');
  if(k==='reconcile'){await action('reconcile');const mails=state.jobs.filter(j=>j.order_id===selected.id&&j.provider_id&&(['offer','reminder','review'].includes(j.kind)||/^(offer|document|protocol)-/.test(j.kind)));if(mails.length)modal('E-Mail-Zustellung geprüft',`<ul class="timeline">${mails.map(j=>`<li><strong>${j.kind.startsWith('protocol-')?'Protokoll-PDF':j.kind.startsWith('document-')?'Dokument zur Unterschrift':j.kind.startsWith('offer')?'Angebot':j.kind==='review'?'Bewertungsanfrage':'Terminerinnerung'}</strong><small>${date(j.created_at)}</small><p>${esc(mailJobDetail(j))}</p></li>`).join('')}</ul>`);else toast('Vorhandene Anbieterresultate gelesen.');}
  if(k==='deleteOrder')modal('Auftrag löschen',`<p>${esc(selected.wg)} · ${esc(selected.source.name)}</p><p>Der Auftrag wird in den Papierkorb verschoben und kann wiederhergestellt werden. Dokumente, Unterschriften, Rechnungen und Fotos bleiben erhalten. Kundenlinks und automatische Abläufe werden gestoppt.</p><form id="deleteorderform"><label>Grund (optional)<input name="reason" maxlength="2000"></label><div class="error"></div><button class="danger" type="submit">In den Papierkorb verschieben</button></form>`);if(k==='restoreOrder'){await action('restoreOrder');toast('Auftrag wiederhergestellt. Bisherige Kundenlinks bei Bedarf neu erstellen.');}if(k==='audit'){const audit=await api('audit');modal('Dauerhaftes Änderungsprotokoll','<ul class="timeline">'+audit.filter(a=>a.order_id===selected.id).map(a=>`<li><small>${date(a.at)} · ${esc(a.actor)} · Version ${a.version}</small>${esc(a.action)} → ${esc(a.status)}</li>`).join('')+'</ul>');}
  if(k==='calendarDay'){calendarDay=click.dataset.day;calendarOffset=Number(click.dataset.offset);render();$(`.schedule-date[data-day="${calendarDay}"]`)?.focus({preventScroll:true});}
  if(k==='prevMonth'){calendarOffset--;calendarDay='';render();}if(k==='nextMonth'){calendarOffset++;calendarDay='';render();}if(k==='today'){calendarOffset=0;calendarDay=calendarToday();if(view==='overview'){view='calendar';go('#calendar');}render();}
  if(k==='cockpitAlertDone'){click.disabled=true;try{
    await api('finance/alerts/review',{ids:click.dataset.ids.split(',').map(Number)});
    await loadActionExtras();
  }finally{if(click.isConnected)click.disabled=false;}return;}
  if(k==='cockpitToday'){e.preventDefault();$('#action-center')?.focus();return;}
  if(k==='refreshCounts'){void panelCounts.refresh();return;}
  if(k==='clearSearch'){query='';render();$('#search')?.focus();return;}
  if(k==='restoreRow'){const row=(state.trash??[]).find(o=>o.id===click.dataset.id);if(!row)return;click.disabled=true;
    try{await api('action',{id:row.id,version:row.version,action:'restoreOrder',input:{}});state=await api('state');applyPriceState(state.servicePrices);render();void panelCounts.refresh();toast('Auftrag wiederhergestellt. Bisherige Kundenlinks bei Bedarf neu erstellen.');}
    catch(error){click.disabled=false;toast(error.message,{error:true});}return;}
  if(k==='cockpitMail'){
    if(!confirmDiscard())return;selected=null;mobileTasks=false;mailboxSection=null;view='mailbox';go('#postfach-aktion');render();return;
  }
  if(k==='retryCustomers')await loadCustomers();
  if(k==='confirmAppointmentSign'){const a=selected.appointment;signContext={kind:'appointment'};activePad=signModal('Kunde bestätigt den Termin',`<div class="protocolreview"><p><strong>Termin: ${date(a.start)}</strong><br>voraussichtlich fertig: ${date(a.end)}<br>${esc(a.delivery)}${a.location?' · '+esc(a.location):''}</p></div>`,`<label class="check"><input type="checkbox" name="confirmed">Ich bestätige diesen Termin verbindlich.</label>${input('Name des Kunden','customerName','text',selected.source.name)}`);}
  if(k==='confirmAppointmentRelease')modal('Termin ohne Unterschrift verbindlich machen','<form id="appointmentreleaseform"><p>Der Kunde hat den Termin nicht unterschrieben. Mit deiner Freigabe wird er trotzdem verbindlich (z. B. telefonisch bestätigt). Der Grund wird dauerhaft im Auftrag gespeichert.</p><label>Grund<input name="releaseReason" required minlength="3" maxlength="300" placeholder="z. B. telefonisch am 15.10. bestätigt"></label><button class="primary">Termin verbindlich machen</button><div id="modal-error" class="error"></div></form>');
  if(k==='removeAppointment'){await action('appointment',{start:''});toast('Termin entfernt.');}
  if(k==='appointmentNow'){const form=$('#appointmentform');await action('appointment',{start:berlinLocal(),duration:Number(form.elements.duration.value)||defaultDuration(selected),delivery:form.elements.delivery.value,location:form.elements.location.value});toast('Termin beginnt jetzt.');}
  if(k==='onsiteAccept'){const o=selected,base=o.offer??o.assessment;signContext={kind:'onsite',displayedWithdrawalText:state.settings.withdrawalText??'',displayedCancellationText:state.settings.cancellationText??''};activePad=signModal(o.appointment?'Angebot & Termin gemeinsam unterschreiben':'Kunde unterschreibt vor Ort',`${base?offerLinesHTML(base)+`<p><strong>Gesamtfestpreis: ${money(base.totalCents)}</strong></p>`:'<p class="notice">Noch keine Preise gespeichert. Das Angebot wird mit 0,00 € angenommen.</p>'}${priceNoteHTML()}${o.appointment?`<section class="protocolreview sectiongap"><h3>Dein Termin</h3><p><strong>${date(o.appointment.start)}</strong><br>voraussichtlich fertig: ${date(o.appointment.end)}<br>${esc(o.appointment.delivery)}${o.appointment.location?' · '+esc(o.appointment.location):''}</p></section>`:''}${state.settings.withdrawalText?`<details class="protocolreview" open><summary>Widerrufsbelehrung</summary><p class="withdrawal-text">${esc(state.settings.withdrawalText)}</p></details>`:''}${cancellationHTML(state.settings.cancellationText)}`,`<label class="check"><input type="checkbox" name="paymentObligation">Ich nehme die angezeigten Leistungen, den Festpreis und die angezeigten Bedingungen zahlungspflichtig an.</label>${o.appointment&&!o.appointment.confirmation?'<label class="check"><input type="checkbox" name="confirmAppointment">Ich bestätige auch den oben angezeigten Termin verbindlich mit dieser Unterschrift.</label>':''}<label class="check"><input type="checkbox" name="immediateStart">${esc(immediateStartNotice)}</label>${state.settings.withdrawalText?'<label class="check"><input type="checkbox" name="withdrawalNotice">Die Widerrufsbelehrung wurde mir angezeigt.</label>':''}${input('Name des Kunden','customerName','text',o.source.name)}<details class="protocolreview"><summary>Kunde kann nicht unterschreiben?</summary><label class="check"><input type="checkbox" name="release">Ohne Kundenunterschrift freigeben (meine Verantwortung)</label>${input('Grund der Freigabe','releaseReason','text','')}</details>`);}
  if(k==='replaceOffer'){await action('replacement',{kind:'offer'});toast('Ersatzangebot erstellt. Es wartet auf die Unterschrift des Kunden.');}
  if(k==='replaceProtocol'){replacing=kind;render();($('#replacementform')??$('#protocolform'))?.scrollIntoView({behavior:'smooth'});}
  if(k==='signPending'){signContext={kind:'pending',document:kind,displayedWithdrawalText:state.settings.withdrawalText??'',displayedCancellationText:state.settings.cancellationText??''};const p=selected.pending[kind];activePad=signModal('Kunde unterschreibt das Dokument',`${kind==='offer'?offerLinesHTML(p.content)+`<p><strong>Gesamtfestpreis: ${money(p.content.totalCents)}</strong></p>`+priceNoteHTML()+cancellationHTML(state.settings.cancellationText):protocolSummaryHTML(p.content,{kind})}<p class="notice">${p.replaces?'Ersetzt ausdrücklich das '+(p.replaces.signedAt?'am '+date(p.replaces.signedAt)+' ':'')+'unterschriebene Dokument.':'Bitte das angezeigte Protokoll prüfen und persönlich unterschreiben.'}</p>`,kind==='offer'?`<label class="check"><input type="checkbox" name="paymentObligation">Ich nehme das Ersatzangebot einschließlich der angezeigten Bedingungen zahlungspflichtig an.</label>${state.settings.withdrawalText?`<details class="protocolreview"><summary>Widerrufsbelehrung</summary><p class="withdrawal-text">${esc(state.settings.withdrawalText)}</p></details><label class="check"><input type="checkbox" name="withdrawalNotice">Die Widerrufsbelehrung wurde mir angezeigt.</label>`:''}<label class="check"><input type="checkbox" name="immediateStart">${esc(immediateStartNotice)}</label>`:'');}
  if(k==='documentLink'){await action('documentLink',{kind});toast('Persönlicher Link erstellt.');}
  if(k==='sendDocument')modal('Dokument zur Unterschrift senden',`<p>Empfänger: ${esc(selected.source.email||'Keine E-Mail hinterlegt')}</p><p>${esc(selected.wg)} · ${kind==='intake'?'Annahmeprotokoll':kind==='return'?'Übergabeprotokoll':'Korrekturangebot'}</p><p>Der Kunde erhält den persönlichen Link und meldet sich mit E-Mail-Adresse und Passwort an. Einrichtung und Passwort vergessen sind im Kundenbereich verfügbar.</p><div id="modal-error" class="error"></div>`,`<button data-click="close">Zurück</button><button class="primary" data-click="sendDocumentConfirmed" data-kind="${kind}">Jetzt senden</button>`);if(k==='sendDocumentConfirmed'){click.disabled=true;try{const result=await action('sendDocument',{kind});$('#modal').close();toast(result.deliveryWarning||'Versanddienst hat die E-Mail mit dem persönlichen Link angenommen.');}finally{click.disabled=false;}}
  if(k==='discardPending'){await action('discardReplacement',{kind});toast('Unterschriftsanfrage verworfen. Gespeicherte Dokumente bleiben erhalten.');}
  if(k==='copyGmailRedirectUri'||k==='copyCalendarRedirectUri'){
    const field=$(k==='copyCalendarRedirectUri'?'#calendar-redirect-uri':'#gmail-redirect-uri');
    if(!field?.value)return;
    try{await navigator.clipboard.writeText(field.value);toast('Weiterleitungs-URI kopiert.');}
    catch{field.focus();field.select();toast('Weiterleitungs-URI markiert. Bitte manuell kopieren.');}
    return;
  }
  if(k==='connectGmail'&&!synthetic&&state.settings.standaloneAuth){
    const status=$('#settings-error');
    if(status)status.textContent='';
    const response=await panelFetch('/auth/mailbox/start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({gmailHistory:true})});
    const result=await response.json().catch(()=>null);
    if(!response.ok||!result?.authorizationUrl)throw Error(result?.error??'Google-Anmeldung konnte nicht vorbereitet werden.');
    const destination=new URL(result.authorizationUrl);
    if(destination.origin!=='https://accounts.google.com'||destination.pathname!=='/o/oauth2/v2/auth')throw Error('Google-Anmeldung konnte nicht bestätigt werden.');
    location.assign(destination.href);
  }
  if(k==='editOrderSource')$('.record-editor').showModal();
  if(k==='closeOrderSource')$('.record-editor').close();
  if(k==='editCustomerContact'){const form=$('#customerform');form.closest('details').open=true;form.elements.name.focus();}
  if(k==='sharePdf')await sharePdf(kind);
}catch(err){const el=err.formError??$('#modal[open] #modal-error')??$('#form-error:not(dialog:not([open]) #form-error)')??$('#settings-error');if(el){el.textContent=err.message;el.setAttribute('role','alert');if(err.formError)el.scrollIntoView({block:'center'});}else toast(err.message,{error:true});}});
async function loadGmailRedirectUri(field){
  try{
    const {redirectUri,calendarRedirectUri}=await api('mailbox/oauth-redirect-uri');
    if(typeof redirectUri!=='string'||!redirectUri)throw Error();
    if(!field.isConnected)return;
    field.value=redirectUri;
    if(calendarRedirectUri){$('#calendar-redirect-uri').value=calendarRedirectUri;$('[data-click="copyCalendarRedirectUri"]').disabled=false;}
    $('[data-click="copyGmailRedirectUri"]').disabled=false;
  }catch{if(field.isConnected)$('#gmail-redirect-error').textContent='Gmail-Weiterleitungs-URI konnte nicht geladen werden.';}
}
function formData(form){return Object.fromEntries(new FormData(form));}
function settingsData(form){const d=formData(form);if(form.elements.lastNumber)d.lastNumber=Number(d.lastNumber);if(form.elements.numberAudit)d.numberAudit=form.elements.numberAudit.checked;for(const key of ['sendApproved','backgroundApproved','autoImportApproved','calendarSyncApproved','dunningApproved','protocolPointsApproved'])if(form.elements[key])d[key]=form.elements[key].checked;return d;}
// Wer einen Punkt ändert, muss ihn neu freigeben.
document.addEventListener('input',event=>{if(event.target.matches?.('[data-protocol-points]')&&event.target.form)event.target.form.elements.protocolPointsApproved.checked=false;});
function berlinInputToISO(local){const base=Date.parse(local+'Z');const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});const matches=[60,120].map(n=>new Date(base-n*60000)).filter(d=>fmt.format(d).replace(' ','T')===local);if(matches.length!==1)throw Error('Uhrzeit ist ungültig oder bei der Zeitumstellung doppeldeutig.');return matches[0].toISOString();}
document.addEventListener('submit',async e=>{if(isOffer||isDocument||isInvoicePage)return;e.preventDefault();const f=e.target;const submit=e.submitter??f.querySelector('[type=submit]')??f.querySelector('button:not([type=button])');if(submit)submit.disabled=true;try{const d=formData(f);
  if(f.id==='paypal-link-form'){const button=f.querySelector('button[type="submit"]');button.disabled=true;try{const result=await action('invoicePayPalLink',{url:d.url,amountCents:Number(f.dataset.amount),confirmed:f.elements.confirmed.checked});$('#modal').close();toast(result.invoiceMessage);}finally{button.disabled=false;}}
  if(f.id==='gmail-client-form'){await api('mailbox/oauth-client',d);f.reset();toast('Google-Webclient gespeichert.');}
  if(f.id==='settingsform'){await api('settings',settingsData(f));await refresh();toast('Einstellungen geschützt gespeichert. Verbindungen separat prüfen.');}
  if(f.id==='createform'){const selection=readManualSelection(f),quick=f.dataset.quickBooking==='true';for(const key of ['extraIds','packageId','classId','citySlug','pickupKm','customPickupEuro','customerId','vehicleId'])delete d[key];d.reviewConsent=f.elements.reviewConsent.checked;const created=await api('create',{source:d,selection,synthetic,customerId:f.elements.customerId?.value||null,vehicleId:f.elements.vehicleId?.value||null});$('#modal').close();state=await api('state');applyPriceState(state.servicePrices);selected=created;tab=quick?'price':'source';go('#auftrag='+created.id);render();toast(quick?'Auftrag gespeichert. Jetzt Preis und Termin festlegen.':'Anfrage dauerhaft gespeichert.');}
  if(f.id==='customerform'){const customer={...d,reviewConsent:f.elements.reviewConsent.checked};const saved=await api('customer',{id:f.dataset.id||undefined,version:f.dataset.version?Number(f.dataset.version):undefined,customer,synthetic});await customerModal(saved.id);await loadCustomers();toast('Kunde gespeichert.');}
  if(f.classList.contains('vehicleform')){const saved=await api('vehicle',{id:f.dataset.id||undefined,version:f.dataset.version?Number(f.dataset.version):undefined,customerId:f.dataset.customer||undefined,vehicle:d});await customerModal(saved.customerId);await loadCustomers();toast('Fahrzeug gespeichert.');}
  if(f.id==='sourceform'){await action('editSource',{source:{...d,reviewConsent:f.elements.reviewConsent.checked}});toast('Angaben gespeichert.');}
  if(f.id==='priceform'){await action('price',readPricing(f));toast('Leistungen und Preise gespeichert.');}
  if(f.id==='workflowform'){const next=e.submitter?.dataset.workflowState??d.state,reason=String(d.reason??'').trim()||({completed:'Manuell abgehakt',skipped:'Ohne Vermerk übersprungen'})[next]||'';await action('workflowStep',{step:d.step||tab,state:next,reason});toast(next==='completed'?'Arbeitsschritt abgehakt.':next==='skipped'?'Arbeitsschritt übersprungen.':'Arbeitsschritt wieder geöffnet.');}
  if(f.id==='bookingphotoform'){for(const file of f.elements.bookingphotos.files)await uploadFile(file,'booking');await loadBookingPhotos($('[data-inquiry-photos]')??$('#websitephotos'),selected.id);f.reset();toast('Buchungsfotos geschützt gespeichert.');}
  if(f.id==='invoiceDraftform'&&f.dataset.supplement){
    const value=invoiceDraftInput(f),orderId=f.dataset.supplement,version=Number(f.dataset.version),requestId=f.dataset.requestId;
    if(value.reason.length>500)throw Error('Bitte den Änderungsgrund auf 500 Zeichen kürzen.');
    if(!window.confirm('Nachtragsrechnung über '+money(value.totalCents)+' nur für die aufgeführten Zusatzleistungen ausstellen? Es wird nichts per E-Mail versendet.'))return;
    await api('order-invoices/'+encodeURIComponent(orderId),{...value,kind:'supplement',version,requestId,confirmed:true});
    $('#modal').close();await refresh();await openOrder(orderId,'payment');toast('Nachtragsrechnung ausgestellt.');return;
  }
  if(f.id==='correction-invoice-form'){
    const orderId=f.dataset.id;
    await api('order-invoices/'+encodeURIComponent(orderId),{kind:'correction',version:Number(f.dataset.version),requestId:f.dataset.requestId,confirmed:true,reason:d.reason,invoiceNumber:d.invoiceNumber});
    $('#modal').close();await refresh();await openOrder(orderId,'payment');
    modal('Korrigierten Rechnungsentwurf prüfen',invoiceDraftForm(selected));mountInvoiceDraftForm($('#invoiceDraftform'));return;
  }
  if(f.id==='invoiceDraftform'){await action('invoiceDraft',invoiceDraftInput(f));$('#modal').close();toast('Rechnungsentwurf gespeichert. Vor dem Ausstellen unter Abrechnen prüfen.');}if(f.id==='invoiceform'){const r=await action('invoice',invoiceInput(f,selected));$('#modal').close();toast(r.invoiceMessage??(r.invoice?.mode==='paid'?'Quittung ausgestellt und Zahlung erfasst.':'Rechnung ausgestellt.'));}
  if(f.id==='appointmentform'){const saved=await saveAppointmentForm(f);toast(saved.appointment?.confirmation?'Termin gespeichert.':'Termin gespeichert – wartet auf die Bestätigung des Kunden (Kundenportal oder Unterschrift vor Ort).');}
  if(f.id==='noteform'){await action('note',d);toast('Kundenakte ergänzt.');}
  if(f.id==='amendOfferForm'){
    const files=[...f.elements.photos.files],approval=submit.value,category=f.elements.category.value;
    if(files.length>4||(!files.length&&(category==='werkstatt'||category==='uebergabe')))throw Error('Bitte ein bis vier Fotos auswählen.');
    const quote=readPricing($('#priceform')),photos=[],id=selected.id,version=selected.version;
    for(const button of f.querySelectorAll('button[type=submit]'))button.disabled=true;
    for(const file of files)photos.push(await uploadFile(file,'photo',id));
    if(!f.isConnected||!$('#modal').open||selected?.id!==id||selected.version!==version)throw Error('Auftrag geändert. Bitte den Nachtrag erneut prüfen.');
    const saved=await action('amendOffer',{category,description:d.description,photos,quote,approval});
    $('#modal').close();
    if(approval==='onsite'){toast('Bitte den Kunden jetzt unterschreiben lassen.');$('[data-click="signPending"][data-kind="offer"]')?.click();return;}
    if(approval==='portal'&&!selected.synthetic)toast(saved.deliveryWarning||'Nachtrag im Kundenportal bereit. Benachrichtigung zum Versand angenommen.');
    else toast(approval==='owner'?'Nachtrag freigegeben.':'Nachtrag im Testportal bereit.');
    return;
  }
  if(f.id==='statusform'){await action('setStatus',{...d,phaseOnly:true});$('#modal')?.close();toast('Status gespeichert.');}
  if(f.id==='deleteorderform'){await action('deleteOrder',d);$('#modal').close();selected=null;view='orders';backTo('#orders',true);render();toast('Auftrag in den Papierkorb verschoben.');}if(f.id==='cancelform'){await action('cancel',d);$('#modal').close();toast('Stornierung gespeichert.');}
  if(f.id==='rejectform'){await action('reject',d);$('#modal').close();toast('Ablehnung gespeichert.');}
  if(f.id==='paymentform'){const amountCents=euroCents(d.amount);if(!amountCents)throw Error('Bitte den eingegangenen Betrag in Euro angeben.');const receipt=f.elements.receipt.files[0]?await uploadFile(f.elements.receipt.files[0],'receipt'):null;await action('payment',{amountCents,...(d.invoiceId?{invoiceId:d.invoiceId}:{}),at:d.at?berlinInputToISO(d.at):undefined,method:d.method,note:d.note,receipt,cashConfirmed:f.elements.cashConfirmed.checked,allowOverpayment:f.elements.allowOverpayment.checked});toast('Zahlung gespeichert: '+money(amountCents)+'.');}
  if(f.id==='paymenteditform'){const index=Number(f.dataset.index),p=selected.payments[index];await action('paymentEdit',{id:p.id,index,amountCents:euroCents(d.amount),at:d.at?berlinInputToISO(d.at):undefined,method:d.method,note:d.note,allowOverpayment:f.elements.allowOverpayment.checked});$('#modal').close();toast('Zahlung korrigiert.');}
  if(f.id==='protocolform'||f.id==='replacementform'){
    const kind=f.dataset.kind,remote=submit?.dataset.submit==='remote';const protocol=await collectProtocol(f,uploadFile,selected.pending?.[kind]?.content??selected[kind]);
    if(remote||submit?.dataset.submit==='sign'){
      protocolDraft=await api('protocol/prepare',{id:selected.id,version:selected.version,kind,protocol:{...protocol,customerAbsent:remote}});
      const vorab=remote&&Boolean(protocolDraft.protocol.vorab);
      const m=modal(vorab?'Protokoll unterschreiben und abschließen':remote?'Kunde nicht vor Ort · Betrieb unterschreibt':'Protokoll prüfen & unterschreiben',`<div class="protocolreview">${protocolSummaryHTML(protocolDraft.protocol,{kind})}</div><p class="hint">${vorab?'Der Kunde hat vorab digital unterschrieben. Mit deiner Unterschrift ist das Protokoll fertig und bleibt unverändert.':remote?'Du unterschreibst diese Fassung zuerst. Danach kannst du sie im Kundenpanel bereitstellen oder per E-Mail zur persönlichen Unterschrift senden. Die Kundenunterschrift bleibt bis dahin offen.':'Die Unterschriften werden genau diesem angezeigten Protokoll zugeordnet. Eine Unterschrift ist nicht zwingend; ohne Kundenunterschrift bleibt das Protokoll bearbeitbar.'}</p><form id="signatureform"><div class="grid2">${remote?'':signatureBox('customerSign','Unterschrift Kunde')}${signatureBox('operatorSign','Unterschrift Betrieb')}</div><label class="check sectiongap"><input type="checkbox" name="confirmed">${remote?'Der Kunde ist nicht vor Ort. Ich habe das angezeigte Protokoll geprüft.':'Das angezeigte Protokoll wurde persönlich geprüft.'}</label><div id="modal-error" class="error"></div><button type="submit" class="primary">${vorab?'Unterschreiben und abschließen':remote?'Eigene Unterschrift speichern':'Protokoll speichern'}</button></form>`);
      signContext={kind:'protocol',document:kind,remote,vorab,pads:mountSignatures(m)};
    }else if(f.id==='replacementform'){await action('replacement',{kind,protocol});replacing=null;render();toast('Korrekturentwurf gespeichert. Das unterschriebene Original gilt bis zur neuen Kundenunterschrift weiter.');}
    else{const o=await action(kind,{protocol});toast(o.protocolDelivery?.message??'Protokoll gespeichert.');}
  }
  if(f.id==='signatureform'){
    const {pads,remote,vorab,document:kind}=signContext;
    if(remote&&!f.elements.confirmed.checked)throw Error('Bitte bestätigen, dass der Kunde nicht vor Ort ist und du das Protokoll geprüft hast.');
    const customer=await pads.customerSign?.file('Kunde'),operator=await pads.operatorSign.file('Betrieb');
    if(remote&&!operator)throw Error('Bitte zuerst als Betrieb unterschreiben.');
    const customerSignature=customer?await uploadFile(customer,'signature'):null,operatorSignature=operator?await uploadFile(operator,'signature'):null;
    const o=await action(remote?'protocolRequest':kind,{kind,customerAbsent:remote,draftId:protocolDraft.id,snapshotHash:protocolDraft.hash,customerSignature,operatorSignature,signaturesConfirmed:f.elements.confirmed.checked});
    $('#modal').close();protocolDraft=null;replacing=null;render();toast(remote&&!vorab?'Vom Betrieb unterschrieben. Jetzt im Kundenpanel bereitstellen oder per E-Mail senden.':o.protocolDelivery?.message??(vorab?'Protokoll abgeschlossen.':'Protokoll gespeichert.'));
  }
  if(f.id==='appointmentreleaseform'){await action('confirmAppointment',{release:true,releaseReason:f.elements.releaseReason.value});$('#modal').close();toast('Termin ohne Unterschrift verbindlich gemacht. Der Grund ist im Auftrag gespeichert.');}
  if(f.id==='signform'){const signature=activePad?.dataURL();if(signContext.kind==='appointment'){if(!f.elements.confirmed.checked)throw Error('Bitte die Bestätigung des Kunden ankreuzen lassen.');if(!signature)throw Error('Bitte den Kunden unterschreiben lassen.');await action('confirmAppointment',{signature,inPerson:true,customerName:f.elements.customerName.value});$('#modal').close();toast('Termin vom Kunden vor Ort bestätigt.');}else if(signContext.kind==='onsite'){if(!signature&&!f.elements.release?.checked)throw Error('Bitte den Kunden unterschreiben lassen – oder „Ohne Kundenunterschrift freigeben“ mit Grund wählen.');if(signature&&selected.appointment&&!selected.appointment.confirmation&&!f.elements.confirmAppointment?.checked)throw Error('Bitte Angebot und angezeigten Termin gemeinsam bestätigen.');const accepted=await action('onsiteAccept',{release:!signature&&f.elements.release?.checked===true,releaseReason:f.elements.releaseReason?.value??'',displayedWithdrawalText:signContext.displayedWithdrawalText,displayedCancellationText:signContext.displayedCancellationText,signature,paymentObligation:f.elements.paymentObligation?.checked===true,immediateStart:f.elements.immediateStart?.checked===true,withdrawalNotice:f.elements.withdrawalNotice?.checked===true,customerName:f.elements.customerName?.value??'',confirmAppointment:f.elements.confirmAppointment?.checked===true});$('#modal').close();toast((signature?'Angebot vor Ort unterschrieben.':'Angebot mit deiner Freigabe ohne Unterschrift angenommen.')+' '+(accepted.protocolDelivery?.message??''));}else{if(!signature)throw Error('Bitte das angezeigte Dokument persönlich unterschreiben.');const o=await action('signReplacement',{displayedWithdrawalText:signContext.displayedWithdrawalText,displayedCancellationText:signContext.displayedCancellationText,kind:signContext.document,signature,inPerson:true,paymentObligation:f.elements.paymentObligation?.checked===true,immediateStart:f.elements.immediateStart?.checked===true,withdrawalNotice:f.elements.withdrawalNotice?.checked===true});if(o.protocolDelivery?.state==='sent')toast(o.protocolDelivery.message);$('#modal').close();toast('Dokument unterschrieben und gespeichert.');}}
}catch(err){const el=f.querySelector('.error')??$('#modal-error');if(el)el.textContent=err.message;else toast(err.message,{error:true});}finally{if(submit)submit.disabled=false;if(f.id==='amendOfferForm')for(const button of f.querySelectorAll('button[type=submit]'))button.disabled=false;}});
function setPanelArea(next){
  if(synthetic===next)return;
  synthetic=next;actionExtras=null;
  messagesView?.destroy();messagesView=null;panelRefresh?.areaChanged();
}
async function openLocation(destination=location.hash){
  const hash=destination.slice(1);
  if(hash.startsWith('auftrag=')){const id=decodeURIComponent(hash.slice(8));if(selected?.id!==id)await openOrder(id);locationHash=location.hash;return;}
  const dossier=history.state?.wgDossier;
  const returnCustomer=hash==='customers'&&dossier&&dossier.orderId===selected?.id?dossier.customerId:null;
  let decodedHash=hash;try{decodedHash=decodeURIComponent(hash);}catch{}
  selected=null;whatsappFocus=null;chatThread=/^chat=[0-9a-f-]{36}$/i.test(decodedHash)?decodedHash.slice(5):null;mailMessage=/^mail=[0-9a-f-]{36}$/i.test(decodedHash)?decodedHash.slice(5):null;whatsappThread=/^whatsapp=[0-9+]{6,30}$/.test(decodedHash)?decodedHash.slice(9):null;mobileTasks=hash==='tasks';
  const legacyOrderGroup=['requests','active'].includes(hash)?hash:null;
  let requested='overview';
  if(hash.startsWith('settings-'))requested='settings';
  else if(/^cloud-folder=[a-z-]+$/.test(hash))requested='documents';
  else if(hash==='tasks'||hash==='postfach-aktion'||hash.split('?')[0]==='postfach-einstellungen')requested='mailbox';
  else if(hash==='notifications')requested='settings';
  else if(chatThread&&state.settings.standaloneAuth&&!messagesView?.listsChat(chatThread)){
    requested='inbox';
    try{
      const area=await api('chats/t/'+chatThread+'/scope');
      if(location.hash!=='#'+hash)return;
      setPanelArea(area.synthetic);
    }catch(error){
      if(location.hash!=='#'+hash)return;
      chatThread=null;toast(error.message,{error:true});
    }
  }
  else if(['chat','whatsapp','inbox'].includes(decodedHash)||chatThread||whatsappThread)requested='inbox';
  else if(/^whatsapp-message=[0-9a-f-]{36}$/i.test(decodedHash)&&state.settings.standaloneAuth){
    let resolved;
    try{
      const path='whatsapp/message/'+decodedHash.slice(17);
      if(synthetic)try{resolved=await api(path+'?test=true');}catch(error){if(error.status!==404)throw error;}
      if(!resolved){resolved=await api(path);if(location.hash==='#'+hash)setPanelArea(false);}
    }
    catch(error){if(location.hash==='#'+hash)toast(error.message,{error:true});}
    if(location.hash!=='#'+hash)return;
    whatsappFocus=resolved?decodedHash.slice(17):null;whatsappThread=resolved?.conversationKey??null;requested='inbox';
  }
  else if(mailMessage)requested='mailbox';
  else if(legacyOrderGroup||hash.startsWith('orders?'))requested='orders';
  else if(hash==='calendar'||menus.some(m=>m[0]===hash))requested=hash;
  if(requested==='orders'){orderGroup=legacyOrderGroup??'all';filter=statusFromRoute(hash);}
  locationHash=destination;
  if(requested==='inbox'&&messagesView){messagesView.select(chatThread,whatsappThread,whatsappFocus);return;}
  view=['inbox','documents','finance-ai','finance-review'].includes(requested)&&!state.settings.standaloneAuth?'overview':requested;render();
  if(returnCustomer)await customerModal(returnCustomer,()=>locationHash===destination&&view==='customers'&&!selected);
}
let panelRefresh;
// 2E-6 (T6.3): Bestätigungen als <div role="dialog"> (z. B. „Webseite & Preise“) sperren das Neuzeichnen wie <dialog open>.
// Versteckte Dialoge (hidden, auch über einen versteckten Rahmen) zählen nicht, sonst hielte z. B. die Bildansicht im Chat alles an.
const openRoleDialog=()=>[...document.querySelectorAll('[role="dialog"]')].some(node=>!node.closest('[hidden]'));
// Formulare des Bereichs „Webseite & Preise“ (.dk-ui) mit Eingabe sperren ebenfalls, auch ohne Fokus im Feld.
// Ohne Vorauswahl zeigt der Browser die erste nicht gesperrte Option: Das ist noch keine Eingabe.
const defaultIndex=select=>{const options=[...select.options],chosen=options.reduce((found,option,index)=>option.defaultSelected?index:found,-1);return chosen>=0?chosen:options.findIndex(option=>!option.disabled);};
const fieldChanged=field=>field.type==='checkbox'||field.type==='radio'?field.checked!==field.defaultChecked:
  field.tagName==='SELECT'?(field.multiple?[...field.options].some(option=>option.selected!==option.defaultSelected):field.selectedIndex!==defaultIndex(field)):
  'defaultValue' in field&&field.value!==field.defaultValue;
const areaInput=()=>[...document.querySelectorAll('.dk-ui form')].some(form=>[...form.elements].some(fieldChanged));
function canRefreshScreen(){
  return !document.hidden&&!document.querySelector('dialog[open],.sidebar.open,.context-actions[open],.panel-tools[open],.action-more[open],[aria-busy="true"]')&&!openRoleDialog()&&!areaInput()&&
    !document.activeElement?.matches('input,textarea,select,[contenteditable="true"]')&&!hasUnsavedForms($('#content')??document);
}
async function refreshPanelChanges(groups){
  const area=synthetic,retry=[];
  const recount=groups.some(key=>['counts','mail','chat','whatsapp','state','portal','finance'].includes(key));
  const updates=[];
  if(recount)updates.push(panelCounts.refresh().then(()=>{if(panelCounts.get().status==='error')retry.push('counts');}));
  const content=$('#content'),before=state,order=selected;
  const refreshState=groups.includes('state');
  const fresh=refreshState?await api('state'):state;
  await Promise.all(updates);
  if(state!==before)return retry;
  state=fresh;
  if(refreshState)applyPriceState(state.servicePrices);
  if(content!==$('#content')||synthetic!==area||order!==selected)return [...retry,...groups.filter(key=>key!=='counts')];
  // The inbox refreshes its list and the open transcript independently; a
  // rerender here would drop the draft and close its conversation.
  const viewGroups={documents:['cloud','state','finance','chat','whatsapp','mail','media','business','customers','settings'],overview:['state','portal','finance','chat','calendar','mail'],calendar:['state','calendar','mail'],customers:['state','customers'],business:['business','customers'],services:['state','website'],website:['website'],settings:['settings','state'],dilution:[],prices:['state']};
  if(!selected&&view==='inbox')return retry;
  if(!selected&&view==='mailbox'){
    if(groups.includes('mail')||groups.includes('mailboxView')||refreshState){
      if(disposeMailbox.refreshData&&!await disposeMailbox.refreshData(canRefreshScreen))retry.push('mailboxView');
    }
    return retry;
  }
  const relevant=selected?['state','portal','customers','media']:(viewGroups[view]??(view.startsWith('finance')?['state','finance']:['state']));
  if(!groups.includes('redraw')&&!groups.some(key=>relevant.includes(key)))return retry;
  // Defer only the redraw, without re-fetching all orders while the user types.
  if(!canRefreshScreen())return [...retry,'redraw'];
  if(!selected&&refreshSection){
    if(!await refreshSection(canRefreshScreen))retry.push('redraw');
    return retry;
  }
  if(!selected&&view==='overview'&&!refreshState&&!groups.some(key=>['calendar','mail','redraw'].includes(key))){await loadActionExtras();return retry;}
  if(selected){
    const current=await api('order/'+encodeURIComponent(order.id));
    if(selected!==order||content!==$('#content'))return retry;
    if(!canRefreshScreen())return [...retry,'redraw'];
    selected=current;
  }
  render();
  return retry;
}
async function start(){
  mountFileLinks(document);
  installMobileKeyboard();
  state=await api('state');applyPriceState(state.servicePrices);await openLocation();
  if(state.settings.standaloneAuth)mountKiAssistent({getSynthetic:()=>synthetic,getCurrentOrder:()=>selected?.id??'',getHandoffOrder:()=>selected?{id:selected.id,version:selected.version,wg:selected.wg}:null,registerForms:markFormsSaved,openTask:showQuickEntry,
    openMailDraft:(draft,close)=>{if(!confirmDiscard())return;close();pendingMailDraft=draft;go('#mailbox');void openLocation();},
    openOffer:(id,close)=>{if(!confirmDiscard())return;close();void openOrder(id,'price').catch(error=>toast(error.message,{error:true}));},
    toast,navigate:hash=>{if(location.hash===hash)openLocation();else location.hash=hash;}});
  if(state.settings.standaloneAuth)notices=panelNotices({api,counts:panelCounts,model:()=>({synthetic,orders:areaOrders()})});
  if(state.settings.standaloneAuth)mountPanelTaskAlarms($('#app'),{api,enabled:()=>!synthetic,notify:toast});
  if(state.settings.standaloneAuth)panelRefresh=startPanelRefresh({initial:state.revisions,read:()=>api('panel/changes'),apply:refreshPanelChanges});
}
window.addEventListener('hashchange',()=>{if(isOffer||isDocument||isInvoicePage)return;if(location.hash===locationHash)return;if(!confirmDiscard()){const delta=historyDelta;historyDelta=0;if(delta&&entryIndex()!==null)historyGo(delta);else history.replaceState(history.state,'',locationHash||'#overview');return;}if(!historyTraversed&&entryIndex()===null){historyIndex+=1;history.replaceState({...(history.state??{}),wgIndex:historyIndex},'');}searchReturn=null;historyRestoring=true;openLocation().catch(error=>toast(error.message,{error:true})).finally(()=>{historyRestoring=false;syncMenuLayer();});});
window.addEventListener('beforeunload',event=>{if(!hasUnsavedForms())return;event.preventDefault();event.returnValue='';});
$('#modal').addEventListener('cancel',event=>{if(!confirmDiscard($('#modal')))event.preventDefault();});
(isOffer?showOffer():isDocument?showDocument():isInvoicePage?showInvoicePage():start()).catch(err=>{$('#app').innerHTML=`<div class="appoff card"><span class="brandmark">WG</span><h1>Dein privates Panel</h1><p>${esc(err.message)}</p><p class="hint">Bitte mit deinem Betreiberkonto anmelden. Kundendaten werden ohne berechtigten Zugang nicht geladen.</p><button data-click="refresh">Erneut prüfen</button></div>`;});
