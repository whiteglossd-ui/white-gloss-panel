import {randomBytes} from 'node:crypto';
import {customerBrand} from './customer-brand.mjs';
import {qontoSchema,qontoInventory,qontoCheck,qontoNumberCheck} from './qonto.mjs';
import {qontoInvoice,saveInvoiceDraft,syncQontoInvoice,qontoMarkPaid,resendInvoiceMail,sendReminderNow,pendingInvoiceWork,invoiceInfo,invoiceDownload,invoicePDF,invoicePortalView,pdfResponse} from './qonto-billing.mjs';
import {configuration,settings,setting,getOrder,saveOrder,claimJob,importWebsite,documentLinkUpdate,documentVisible,orderDetail} from '../src/worker.mjs';
import {AppError,need,berlin,berlinISO} from '../src/domain.mjs';
import {calendarAccessToken,verifySelectedCalendar} from './calendar-oauth.mjs';
import {digest,customerAccountAccess} from './auth.mjs';
import {appointmentSnapshot} from '../src/domain.mjs';
import {bookingPhotos,syncBookingPhotos,bookingPhotoSchema} from './booking-photos.mjs';
import {protocolMailSchema,protocolQueueStatements,deliverProtocol,pendingProtocolMails,protocolDownload} from './protocol-mail.mjs';
import {recordOperationIssue,assertRecordOperation,assertCurrentRecordOperation} from '../src/record-compat.mjs';
import {checkMailDelivery} from './mail-delivery-status.mjs';
import {savePayPalLink} from './paypal-link.mjs';
import {reviewMailInfo,sendReviewMail} from './review-mail.mjs';
export async function providerSchema(env){await bookingPhotoSchema(env);await protocolMailSchema(env);await qontoSchema(env);await env.DB.prepare('CREATE TABLE IF NOT EXISTS runtime_locks(name TEXT PRIMARY KEY,owner TEXT NOT NULL,expires_at INTEGER NOT NULL)').run();}
/** @param {RequestInit & {beforeSend?:()=>void}} options */
async function providerJSON(url,options={}){const {beforeSend,...requestOptions}=options;if(beforeSend)beforeSend();const result=await fetch(url,{...requestOptions,redirect:'manual',signal:AbortSignal.timeout(20000)});const data=await result.json().catch(()=>null);if(!result.ok){const service=new URL(url).hostname==='api.resend.com'?'Resend':'Google-Kalender';throw Object.assign(new AppError(service+' hat die Anfrage abgelehnt (HTTP '+result.status+').',502),{providerStatus:result.status});}need(data&&typeof data==='object','Anbieterergebnis ist nicht lesbar.',502);return data;}
async function finishJob(env,job,state,providerId,detail=null){await env.DB.prepare('UPDATE jobs SET state=?,provider_id=?,detail=?,updated_at=? WHERE id=?').bind(state,providerId??null,detail,new Date().toISOString(),job).run();}
async function notifyAppointmentProposal(env,order){
  if(order.synthetic||!order.appointment||order.appointment.confirmation||recordOperationIssue(order,'send'))return;
  const email=String(order.source?.email??'').trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return;
  const config=await configuration(env,['resendKey']);
  if(!config.emailVerified||!config.sendApproved||!config.resendKey||!config.sender)return;
  const kind='appointment-proposal-'+digest(JSON.stringify(appointmentSnapshot(order))),job=await claimJob(env,order,kind);
  if(!job)return;
  let attempted=false;
  try{
    const current=await getOrder(env,order.id);
    need(current.version===order.version&&!current.appointment?.confirmation&&digest(JSON.stringify(appointmentSnapshot(current)))===kind.slice('appointment-proposal-'.length),'Terminvorschlag wurde geändert.',409);
    const message='Hallo '+current.source.name+',\n\nWhite Gloss hat für Ihren Auftrag '+current.wg+' einen neuen Terminvorschlag eingetragen:\n'+berlin(current.appointment.start)+'\n\nBitte melden Sie sich persönlich im Kundenportal an, um den Vorschlag zu prüfen und zu bestätigen:\n'+env.PANEL_ORIGIN+'/kunde\n\nDer Termin ist bis zu Ihrer Bestätigung unverbindlich.\n\nViele Grüße\nLars Hägele\nWhite-Gloss Detailing';
    assertCurrentRecordOperation(env,current,'send',current.version);attempted=true;
    const result=await providerJSON('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+config.resendKey,'Content-Type':'application/json','Idempotency-Key':'wg-'+order.id+'-'+kind},body:JSON.stringify({from:config.sender,to:[email],subject:'Neuer Terminvorschlag · White Gloss '+current.wg,text:message})});
    need(typeof result.id==='string'&&result.id.length>0,'Versand nicht eindeutig bestätigt.',502);
    await finishJob(env,job,'sent',result.id,'Vom Versanddienst angenommen; Zustellung nicht bestätigt.');
  }catch(error){if([401,403].includes(error.providerStatus)){await finishJob(env,job,'failed',null,error.message);throw error;}await finishJob(env,job,attempted?'unknown':'failed',null,attempted?'Versandergebnis ungeklärt; kein automatischer Neuversuch.':'Vor dem Versand angehalten.');throw error;}
}
async function sendOffer(env,order){assertRecordOperation(order,'send');need(!order.synthetic,'Im Testbereich wird keine Kunden-E-Mail versendet.',409);need(order.status==='Angebot offen'&&order.offerToken&&Date.parse(order.offer.expiresAt)>Date.now(),'Das Angebot ist nicht mehr offen.',409);const tokenHash=digest(order.offerToken);need(await env.DB.prepare('SELECT hash FROM offer_tokens WHERE hash=? AND order_id=? AND revoked=0 AND expires_at>?').bind(tokenHash,order.id,new Date().toISOString()).first(),'Der Angebotslink ist nicht mehr aktiv. Bitte ausdrücklich einen neuen Link erstellen.',409);const config=await configuration(env,['resendKey']);need(config.emailVerified&&config.sendApproved&&config.resendKey,'E-Mail-Versand zuerst prüfen und freigeben.',409);need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.source.email??''),'Gültige Kunden-E-Mail fehlt.');need(!await env.DB.prepare("SELECT id FROM jobs WHERE order_id=? AND (kind='offer' OR kind LIKE 'offer-%') AND state IN ('pending','unknown','draft')").bind(order.id).first(),'Der bisherige Angebotsversand ist noch ungeklärt. Bitte zuerst das Anbieterresultat prüfen.',409);const job=await claimJob(env,order,'offer-'+tokenHash);need(job,'Dieses Angebot wurde bereits versendet oder der Providerabgleich ist noch offen.',409);
  let attempted=false;try{const current=await getOrder(env,order.id);need(current.version===order.version&&current.status==='Angebot offen','Angebot wurde verändert.',409);const access=customerAccountAccess(env,'/angebot/'+order.offerToken);const result=await providerJSON('https://api.resend.com/emails',{method:'POST',beforeSend:()=>{assertCurrentRecordOperation(env,order,'send',order.version);attempted=true;},headers:{Authorization:'Bearer '+config.resendKey,'Content-Type':'application/json','Idempotency-Key':'wg-'+order.id+'-offer-'+tokenHash},body:JSON.stringify({from:config.sender,to:[order.source.email],subject:'Ihr persönliches White-Gloss-Angebot '+order.wg,text:'Hallo '+order.source.name+',\n\nvielen Dank für Ihre Geduld. Ich habe Ihre Anfrage geprüft und Ihr persönliches Angebot vorbereitet.\n\nIhr Angebot über '+(order.offer.totalCents/100).toFixed(2).replace('.',',')+' € inkl. MwSt. finden Sie hier:\n'+access.url+'\n\n'+access.hint+'\n\nSchauen Sie sich alles in Ruhe an. Wenn das Angebot für Sie passt, bestätigen Sie es mit Ihrer Unterschrift. Ein im Angebot genannter Termin wird damit ebenfalls verbindlich. Falls noch kein Termin angegeben ist, stimmen wir ihn persönlich ab.\n\nPasst der vorgeschlagene Termin nicht oder haben Sie eine Frage? Antworten Sie einfach auf diese E-Mail oder schreiben Sie mir im Kundenbereich.\n\nViele Grüße\nLars Hägele\nWhite-Gloss Detailing'})});need(typeof result.id==='string','Versand nicht eindeutig bestätigt.',502);await finishJob(env,job,'sent',result.id);return current;}catch(error){if([401,403].includes(error.providerStatus)){const warning=error.message+' Angebot und Termin sind gespeichert. Bitte Absenderdomain und Versandrechte prüfen.';await finishJob(env,job,'failed',null,warning);return {...order,deliveryWarning:warning};}await finishJob(env,job,attempted?'unknown':'failed',null,attempted?'Versandergebnis ungeklärt. Kein automatischer Neuversuch.':'Vor dem Versand angehalten; keine Anbieteränderung.');throw error;}}
async function sendOfferFollowUp(env,order){
  assertRecordOperation(order,'send');
  need(!order.synthetic&&order.status==='Angebot offen'&&!order.acceptance&&order.offerToken&&Date.parse(order.offer?.expiresAt)>Date.now(),'Nur ein noch offenes Angebot kann nachgefasst werden.',409);
  const config=await configuration(env,['resendKey']);
  need(config.emailVerified&&config.sendApproved&&config.resendKey&&config.sender,'E-Mail-Versand zuerst prüfen und freigeben.',409);
  need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.source?.email??''),'Gültige Kunden-E-Mail fehlt.',409);
  const tokenHash=digest(order.offerToken),initial=await env.DB.prepare("SELECT id FROM jobs WHERE order_id=? AND kind IN (?, 'offer') AND state='sent'").bind(order.id,'offer-'+tokenHash).first();
  need(initial,'Das Angebot wurde noch nicht per E-Mail versendet.',409);
  const kind='offer-followup-'+tokenHash,job=await claimJob(env,order,kind);
  need(job,'Dieses Angebot wurde bereits nachgefasst oder das Versandergebnis ist ungeklärt.',409);
  let attempted=false;
  try{
    const current=await getOrder(env,order.id);
    need(current.version===order.version&&current.status==='Angebot offen'&&!current.acceptance&&current.offerToken===order.offerToken&&Date.parse(current.offer?.expiresAt)>Date.now(),'Angebot wurde verändert.',409);
    const message='Hallo '+current.source.name+',\n\nich wollte nachfragen, ob Sie Ihr Angebot für '+current.wg+' bereits ansehen konnten. Es ist bis '+new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'long'}).format(new Date(current.offer.expiresAt))+' gültig.\n\nBitte melden Sie sich persönlich im Kundenportal an, um es zu prüfen:\n'+env.PANEL_ORIGIN+'/kunde\n\nFalls Sie Fragen haben, antworten Sie gern auf diese E-Mail.\n\nViele Grüße\nLars Hägele\nWhite-Gloss Detailing';
    const result=await providerJSON('https://api.resend.com/emails',{method:'POST',beforeSend:()=>{assertCurrentRecordOperation(env,current,'send',current.version);attempted=true;},headers:{Authorization:'Bearer '+config.resendKey,'Content-Type':'application/json','Idempotency-Key':'wg-'+order.id+'-'+kind},body:JSON.stringify({from:config.sender,to:[current.source.email],subject:'Nachfrage zu Ihrem White-Gloss-Angebot '+current.wg,text:message})});
    need(typeof result.id==='string'&&result.id.length>0,'Versand nicht eindeutig bestätigt.',502);
    await finishJob(env,job,'sent',result.id,'Vom Versanddienst angenommen; Zustellung nicht bestätigt.');
    return current;
  }catch(error){if([401,403].includes(error.providerStatus)){await finishJob(env,job,'failed',null,error.message);throw error;}await finishJob(env,job,attempted?'unknown':'failed',null,attempted?'Versandergebnis ungeklärt. Kein automatischer Neuversuch.':'Vor dem Versand angehalten.');throw error;}
}
const inviteAccepted='Resend hat die E-Mail mit dem neuen Zugangslink angenommen.';
export async function sendFreshPortalInvite(env,{kind,id,requestId,email:displayedEmail}){
  const {issuePortalLink,inviteCustomer}=await import('./portal-access.mjs');
  const config=await configuration(env,['resendKey']);
  need(config.emailVerified&&config.sendApproved&&config.resendKey&&config.sender,'E-Mail-Versand zuerst prüfen und freigeben.',409);
  const order=kind==='order'?await getOrder(env,id):null;
  const email=String(displayedEmail??'').trim().toLowerCase();
  if(order){
    assertRecordOperation(order,'send');
    need(!order.synthetic&&String(order.source.email??'').trim().toLowerCase()===email,'Kundenadresse wurde geändert. Bitte den Auftrag neu öffnen.',409);
  }else inviteCustomer(env,id,email);
  const sender=env.PANEL_ORIGIN==='https://panel.white-gloss.de'||/^(?:.*<)?anfrage@white-gloss\.de>?$/i.test(config.sender)
    ?'White-Gloss Detailing <anfrage@white-gloss.de>':config.sender;
  const brand=await customerBrand(env);
  const key='portal-invite-'+requestId;
  let job,url,attempted=false;
  try{
    if(order){
      job=await claimJob(env,order,key);
      need(job,'Dieser Versand wurde bereits angefordert.',409);
      url=(await issuePortalLink(env,order)).url;
    }else{
      const token=randomBytes(32).toString('hex');
      const claim=await env.DB.prepare("INSERT INTO customer_portal_invites(request_id,customer_id,email,hash,expires,state) VALUES(?,?,?,?,?,'pending') ON CONFLICT(request_id) DO NOTHING").bind(requestId,id,email,digest(token),Date.now()+86400000).run();
      need(claim.meta.changes===1,'Dieser Versand wurde bereits angefordert.',409);
      job=requestId;url=new URL('/portal/'+token,env.PANEL_ORIGIN).href;
    }
    const result=await providerJSON('https://api.resend.com/emails',{method:'POST',beforeSend:()=>{
      if(order)assertCurrentRecordOperation(env,order,'send',order.version);else inviteCustomer(env,id,email);
      attempted=true;
    },headers:{Authorization:'Bearer '+config.resendKey,'Content-Type':'application/json','Idempotency-Key':key+'-'+id},
    body:JSON.stringify({from:sender,to:[email],subject:'Ihr neuer Zugangslink · '+brand.name,text:'Ihr persönlicher Zugang '+(order?'zum Auftrag '+order.wg:'zur Portalübersicht')+':\n\n'+url+'\n\nDer Link gilt 24 Stunden. Öffnen Sie ihn und bestätigen Sie mit „Kundenportal öffnen“. Ihr Passwort bleibt gültig.'})});
    need(typeof result.id==='string'&&result.id,'Resend hat die Annahme der E-Mail nicht bestätigt.',502);
    if(order)await finishJob(env,job,'sent',result.id);
    else await env.DB.prepare("UPDATE customer_portal_invites SET state='sent',provider_id=? WHERE request_id=?").bind(result.id,job).run();
    return {message:inviteAccepted};
  }catch(error){
    if(job){
      const state=attempted&&!error.providerStatus?'unknown':'failed';
      if(order)await finishJob(env,job,state,null,error.providerStatus?'Resend: HTTP '+error.providerStatus:'Versand nicht bestätigt.');
      else await env.DB.prepare('UPDATE customer_portal_invites SET state=? WHERE request_id=?').bind(state,job).run();
    }
    if(attempted&&!error.providerStatus)throw new AppError('Die Bestätigung von Resend fehlt. Bitte zuerst den Versandstatus prüfen.',502);
    throw error;
  }
}
async function sendPortalInvite(env,order){
  assertRecordOperation(order,'send');need(!order.synthetic,'Keine Einladungen für Testaufträge.',409);
  const email=String(order.source.email??'').trim().toLowerCase();need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Gültige Kunden-E-Mail erforderlich.');
  const config=await configuration(env,['resendKey']);need(config.emailVerified&&config.sendApproved&&config.resendKey,'E-Mail-Versand zuerst prüfen und freigeben.',409);
  const kind='portal-invite-'+digest(email),job=await claimJob(env,order,kind);need(job,'Einladung bereits versendet oder Ergebnis ungeklärt. Der Kunde kann auf der Anmeldeseite einen neuen Zugang anfordern.',409);
  let attempted=false;
  try{
    assertCurrentRecordOperation(env,order,'send',order.version);
    const {createCustomerSetupLink}=await import('./customer-auth.mjs');
    const target='/kunde#'+order.id, brand=await customerBrand(env);
    const setup=await createCustomerSetupLink(env,email,'portal-invite-'+job,Date.now(),target);
    const access=customerAccountAccess(env,target);
    if(setup){access.url=setup;access.hint='Dieser Link ist 24 Stunden gültig. Legen Sie Ihr Passwort fest, um Ihren Auftrag zu öffnen.';}
    const result=await providerJSON('https://api.resend.com/emails',{method:'POST',beforeSend:()=>{assertCurrentRecordOperation(env,order,'send',order.version);attempted=true;},headers:{Authorization:'Bearer '+config.resendKey,'Content-Type':'application/json','Idempotency-Key':'wg-'+order.id+'-'+kind},body:JSON.stringify({from:config.sender,to:[email],subject:'Ihr Kundenportal · '+brand.name,text:'Hallo '+order.source.name+',\n\nin Ihrem Kundenbereich finden Sie die Unterlagen, Termine und Nachrichten zu Ihrem Auftrag '+order.wg+'.\n\nHier geht es zu Ihrem persönlichen Zugang:\n'+access.url+'\n\n'+access.hint+'\n\nViele Grüße\n'+brand.name})});
    need(typeof result.id==='string','Versand nicht eindeutig bestätigt.',502);await finishJob(env,job,'sent',result.id);return {...await orderDetail(env,order.id),message:'Einladung vom Versanddienst angenommen. Die Zustellung ist noch nicht bestätigt.'};
  }catch(error){if([401,403].includes(error.providerStatus)){const warning=error.message+' Der persönliche Portal-Link bleibt im Panel verfügbar. Bitte Absenderdomain und Versandrechte prüfen.';await finishJob(env,job,'failed',null,warning);return {...await orderDetail(env,order.id),deliveryWarning:warning};}await finishJob(env,job,attempted?'unknown':'failed',null,attempted?'Versandergebnis ungeklärt; kein Neuversuch.':'Vor dem Versand angehalten.');throw error;}
}
// Sends the personal document reference. The customer signs after account login.
async function sendDocument(env,order,input){
  assertRecordOperation(order,'send');
  const kind=input.kind,labels={offer:'Angebot',intake:'Annahmeprotokoll',return:'Rückgabeprotokoll'};need(labels[kind],'Unbekanntes Dokument.');
  need(!order.synthetic,'Im Testbereich wird keine Kunden-E-Mail versendet.',409);const pending=order.pending?.[kind];need(pending,'Zuerst ein Dokument zur Unterschrift erstellen.',409);await documentVisible(env,order,kind,false);const label=pending.content?.amendment?'Nachtrag':(pending.replaces?'Ersatz-':'')+labels[kind];
  const config=await configuration(env,['resendKey']);need(config.emailVerified&&config.sendApproved&&config.resendKey,'E-Mail-Versand zuerst prüfen und freigeben.',409);need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.source.email??''),'Der Kunde hat keine gültige E-Mail-Adresse. Bitte vor Ort auf deinem Gerät unterschreiben lassen.',409);
  const job=await claimJob(env,order,'document-'+kind+'-'+(pending.requestId??pending.createdAt));need(job,'Dieses Dokument wurde bereits versendet oder der Providerabgleich ist offen.',409);
  let attempted=false,saved=null;try{
    const link=await documentLinkUpdate(env,order,kind);saved=await saveOrder(env,link.updated,order.version,'Kundendokument-Link erstellt','owner',link.statements);
    const access=customerAccountAccess(env,'/dokument/'+link.updated.pending[kind].token);
    const brand=await customerBrand(env);
    const replaced=pending.replaces?.signedAt?' vom '+berlin(pending.replaces.signedAt):'';
    const result=await providerJSON('https://api.resend.com/emails',{method:'POST',beforeSend:()=>{assertCurrentRecordOperation(env,saved,'send',saved.version);attempted=true;},headers:{Authorization:'Bearer '+config.resendKey,'Content-Type':'application/json','Idempotency-Key':'wg-'+order.id+'-'+job},body:JSON.stringify({from:config.sender,to:[order.source.email],subject:brand.name+' · '+label+' zur Unterschrift · '+order.wg,text:'Hallo '+(order.source.name||'')+',\n\nfür Ihren Auftrag '+order.wg+' liegt ein '+label+' zur Prüfung und Unterschrift bereit.'+(pending.replaces?' Es ersetzt nach Ihrer Unterschrift ausdrücklich das bisher unterschriebene Dokument'+replaced+'.':' Bitte prüfen Sie die Angaben und unterschreiben Sie persönlich in Ihrem Kundenzugang.')+'\n\nSchauen Sie sich die Angaben bitte in Ruhe an. Bei Fragen antworten Sie einfach auf diese E-Mail.\n\nHier können Sie das Dokument öffnen:\n'+access.url+'\n\n'+access.hint+'\n\nViele Grüße\n'+brand.name})});
    need(typeof result.id==='string','Versand nicht eindeutig bestätigt.',502);await finishJob(env,job,'sent',result.id);return saved;
  }catch(error){if([401,403].includes(error.providerStatus)){const warning=error.message+' Dokumentlink ist gespeichert und im Kundenportal bereit. Bitte Absenderdomain und Versandrechte prüfen.';await finishJob(env,job,'failed',null,warning);return {...(saved??order),deliveryWarning:warning};}await finishJob(env,job,attempted?'unknown':'failed',null,attempted?'Versandergebnis ungeklärt. Kein automatischer Neuversuch.':'Vor dem Versand angehalten; keine Anbieteränderung.');throw error;}
}
export function calendarEvent(order){need(!order.synthetic,'Testaufträge werden nicht in den Geschäftskalender geschrieben.',409);need(order.acceptance&&order.appointment&&['Termin verbindlich','In Arbeit','Erledigt','Bezahlt'].includes(order.status),'Nur angenommene Aufträge mit verbindlichem Termin werden abgeglichen.',409);return {id:digest('white-gloss-panel:'+order.id),summary:order.wg+' · '+order.source.name,description:order.source.vehicle+'\n'+order.offer.services,location:order.appointment.location,start:{dateTime:order.appointment.start,timeZone:'Europe/Berlin'},end:{dateTime:order.appointment.end,timeZone:'Europe/Berlin'},visibility:'private',transparency:'opaque',extendedProperties:{private:{whiteGlossOrder:order.id,whiteGlossSnapshot:digest(JSON.stringify(order.appointment))}}};}
export async function calendarAvailability(env,order,{preview=false,intervals=null}={}){
  if(order.synthetic)return;const config=await settings(env);if(!config.calendarVerified||!config.calendarOAuth||!config.calendarId)return;
  if(preview&&(!config.calendarReadApproved||(!config.calendarSubject&&!['primary',config.calendarAccount].includes(config.calendarId))))return;
  const accessToken=await calendarAccessToken(env,Date.now(),{diagnostic:preview,subject:config.calendarSubject}),seen=new Set();let token='',pages=0;
  do{need(++pages<=10&&!seen.has(token),'Google-Kalenderbestand ist unvollständig.',502);seen.add(token);
    const url=new URL('https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(config.calendarId)+'/events');
    for(const [key,value] of Object.entries({singleEvents:'true',showDeleted:'false',timeMin:order.appointment.start,timeMax:order.appointment.end,timeZone:'Europe/Berlin',maxResults:'2500',...(preview?{fields:'nextPageToken,items(status,transparency,start,end)'}:{}),...(token?{pageToken:token}:{})}))url.searchParams.set(key,value);
    const data=await providerJSON(url,{headers:{Authorization:'Bearer '+accessToken}});need(Array.isArray(data.items),'Google-Kalenderantwort ist unvollständig.',502);
    for(const event of data.items){if(event.status==='cancelled'||event.transparency==='transparent'||(!preview&&order.id&&event.extendedProperties?.private?.whiteGlossOrder===order.id))continue;
      const start=event.start?.dateTime??(event.start?.date?berlinISO(event.start.date+'T00:00'):null),end=event.end?.dateTime??(event.end?.date?berlinISO(event.end.date+'T00:00'):null);
      need(start&&end&&Number.isFinite(Date.parse(start))&&Number.isFinite(Date.parse(end)),'Ein Google-Termin hat keine sicher prüfbare Zeit.',502);
      if(Date.parse(start)<Date.parse(order.appointment.end)&&Date.parse(end)>Date.parse(order.appointment.start)){
        if(intervals){intervals.push({start,end});continue;}
        if(preview)return 'busy';
        throw new AppError('Dieser Zeitraum ist im geschäftlichen Google-Kalender bereits belegt.',409);
      }
    }
    token=data.nextPageToken??'';need(typeof token==='string'&&token.length<10000,'Google-Paginierung ungültig.',502);
  }while(token);
  if(preview)return 'clear';
}
async function cancelCalendar(env,order){
  need(!order.synthetic&&order.status==='Storniert'&&order.appointment,'Nur ein stornierter echter Termin kann im Kalender aufgehoben werden.',409);
  const config=await settings(env);need(config.calendarVerified&&config.calendarOAuth,'Google-Kalender zuerst prüfen.',409);
  const eventId=digest('white-gloss-panel:'+order.id),accessToken=await calendarAccessToken(env,Date.now(),{subject:config.calendarSubject}),headers={Authorization:'Bearer '+accessToken},url='https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(config.calendarId)+'/events/'+eventId;
  const job=await claimJob(env,order,'calendar-cancel');if(!job){need(order.calendar?.cancelled,'Kalenderstornierung ungeklärt. Zuerst Anbieterresultat lesen.',409);return order;}
  let attempted=false;try{
    const existing=await fetch(url,{headers,redirect:'manual',signal:AbortSignal.timeout(20000)});need(existing.ok||[404,410].includes(existing.status),'Google-Stornierung konnte nicht sicher geprüft werden.',502);
    if(existing.ok){const remote=await existing.json();if(remote.status!=='cancelled'){need(remote.extendedProperties?.private?.whiteGlossOrder===order.id&&remote.etag,'Google-Termin gehört nicht eindeutig zu diesem Auftrag.',409);attempted=true;const response=await fetch(url+'?sendUpdates=none',{method:'DELETE',headers:{...headers,'If-Match':remote.etag},redirect:'manual',signal:AbortSignal.timeout(20000)});need(response.ok||[404,410].includes(response.status),'Google-Stornierung nicht bestätigt.',502);}}
    await finishJob(env,job,'sent',eventId);const current=await getOrder(env,order.id);current.calendar={...current.calendar,eventId,cancelled:true,at:new Date().toISOString()};return saveOrder(env,current,current.version,'Eigenen Google-Termin nach Stornierung aufgehoben','provider');
  }catch(error){await finishJob(env,job,attempted?'unknown':'failed',attempted?eventId:null,'Kalenderstornierung angehalten; Anbieterresultat prüfen.');throw error;}
}
async function syncCalendar(env,order){assertRecordOperation(order,'calendarSync');const payload=calendarEvent(order),config=await settings(env);need(config.calendarVerified&&config.calendarId,'Google-Kalender zuerst verbinden und prüfen.',409);const accessToken=await calendarAccessToken(env,Date.now(),{subject:config.calendarSubject}),url='https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(config.calendarId)+'/events',headers={Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},kind='calendar-'+payload.extendedProperties.private.whiteGlossSnapshot;const job=await claimJob(env,order,kind);if(!job){const old=await env.DB.prepare('SELECT state FROM jobs WHERE order_id=? AND kind=?').bind(order.id,kind).first();need(old?.state==='sent','Kalenderergebnis ungeklärt. Zuerst Providerabgleich durchführen.',409);return order;}
  let attempted=false;try{await calendarAvailability(env,order);const existing=await fetch(url+'/'+payload.id,{headers,redirect:'manual',signal:AbortSignal.timeout(20000)});need(existing.ok||existing.status===404,'Google-Termin konnte nicht sicher geprüft werden.',502);let result;if(existing.ok){const remote=await existing.json();need(remote.extendedProperties?.private?.whiteGlossOrder===order.id,'Google-Termin gehört nicht eindeutig zu diesem Auftrag.',409);need(remote.etag,'Google-Terminversion fehlt.',502);result=await providerJSON(url+'/'+payload.id+'?sendUpdates=none',{method:'PATCH',beforeSend:()=>{assertCurrentRecordOperation(env,order,'calendarSync',order.version);attempted=true;},headers:{...headers,'If-Match':remote.etag},body:JSON.stringify(payload)});}else{result=await providerJSON(url+'?sendUpdates=none',{method:'POST',beforeSend:()=>{assertCurrentRecordOperation(env,order,'calendarSync',order.version);attempted=true;},headers,body:JSON.stringify(payload)});}need(result.id===payload.id&&result.start?.dateTime&&Date.parse(result.start.dateTime)===Date.parse(order.appointment.start)&&Date.parse(result.end?.dateTime)===Date.parse(order.appointment.end),'Google hat den Termin nicht eindeutig bestätigt.',502);await finishJob(env,job,'sent',result.id);const current=await getOrder(env,order.id);current.calendar={eventId:result.id,snapshot:payload.extendedProperties.private.whiteGlossSnapshot,at:new Date().toISOString()};return saveOrder(env,current,current.version,'Verbindlicher Google-Termin abgeglichen','provider');}catch(error){await finishJob(env,job,attempted?'unknown':'failed',attempted?payload.id:null,attempted?'Kalenderergebnis ungeklärt. Kein automatischer Neuversuch.':'Kalenderprüfung angehalten; keine Anbieteränderung.');throw error;}}
async function reconcile(env,order){
  need(!order.synthetic,'Testaufträge haben keine externen Anbieterresultate.',409);
  const jobs=await env.DB.prepare("SELECT * FROM jobs WHERE order_id=? AND state IN ('unknown','pending','draft','sent') ORDER BY created_at").bind(order.id).all();let current=order.invoice?.provider==='qonto'?await syncQontoInvoice(env,order):order;
  let lastMailCheckAt=0;
  for(const job of jobs.results){
    if(job.kind==='calendar-cancel'&&['unknown','pending'].includes(job.state)){
      const config=await settings(env),access=await calendarAccessToken(env,Date.now(),{subject:config.calendarSubject}),eventId=digest('white-gloss-panel:'+current.id);const response=await fetch('https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(config.calendarId)+'/events/'+eventId,{headers:{Authorization:'Bearer '+access},redirect:'manual',signal:AbortSignal.timeout(20000)});
      need(response.ok||[404,410].includes(response.status),'Google-Stornierung konnte nicht gelesen werden.',502);const remote=response.ok?await response.json():null;
      if(!remote||remote.status==='cancelled'){await finishJob(env,job.id,'sent',eventId);current.calendar={...current.calendar,eventId,cancelled:true,at:new Date().toISOString()};current=await saveOrder(env,current,current.version,'Google-Stornierung lesend bestätigt','provider');}
      else{need(remote.extendedProperties?.private?.whiteGlossOrder===current.id,'Google-Termin gehört nicht zu diesem Auftrag.',409);if(Date.parse(job.updated_at)<Date.now()-60000)await finishJob(env,job.id,'failed',eventId,'Google-Termin besteht noch. Manuellen Stornierungsabgleich erneut ausführen.');}
    }else if(job.kind.startsWith('calendar-')&&['unknown','pending'].includes(job.state)){
      const expected=calendarEvent(current),config=await settings(env),access=await calendarAccessToken(env,Date.now(),{subject:config.calendarSubject});const response=await fetch('https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(config.calendarId)+'/events/'+expected.id,{headers:{Authorization:'Bearer '+access},redirect:'manual',signal:AbortSignal.timeout(20000)});
      need(response.ok||response.status===404,'Google-Ergebnis konnte nicht gelesen werden.',502);
      if(response.status===404){if(Date.parse(job.updated_at)<Date.now()-60000)await finishJob(env,job.id,'failed',null,'Google bestätigt: Termin nicht vorhanden. Erneuter manueller Abgleich verwendet dieselbe eindeutige Termin-ID.');continue;}
      const remote=await response.json();need(remote.extendedProperties?.private?.whiteGlossOrder===current.id&&remote.extendedProperties?.private?.whiteGlossSnapshot===expected.extendedProperties.private.whiteGlossSnapshot&&Date.parse(remote.start?.dateTime)===Date.parse(current.appointment.start)&&Date.parse(remote.end?.dateTime)===Date.parse(current.appointment.end),'Google-Termin passt nicht zur aktuellen verbindlichen Vereinbarung.',409);
      await finishJob(env,job.id,'sent',remote.id);current.calendar={eventId:remote.id,snapshot:expected.extendedProperties.private.whiteGlossSnapshot,at:new Date().toISOString()};current=await saveOrder(env,current,current.version,'Vorhandenen Google-Termin lesend abgeglichen','provider');
    }else if((['offer','reminder','review'].includes(job.kind)||/^(offer|document|protocol|reminder|portal-invite)-/.test(job.kind))&&job.provider_id&&['unknown','sent'].includes(job.state)){
      const storedRecipient=job.kind.startsWith('protocol-')?await env.DB.prepare('SELECT recipient FROM protocol_deliveries WHERE job_id=? UNION ALL SELECT recipient FROM acceptance_deliveries WHERE job_id=?').bind(job.id,job.id).first():null;
      const delay=150-(Date.now()-lastMailCheckAt);if(delay>0)await new Promise(resolve=>setTimeout(resolve,delay));lastMailCheckAt=Date.now();
      const result=await checkMailDelivery(env,job,storedRecipient?.recipient??order.source.email);
      await env.DB.prepare('UPDATE jobs SET state=?,detail=?,updated_at=? WHERE id=? AND state=? AND provider_id=?').bind(result.state,result.detail,new Date().toISOString(),job.id,job.state,job.provider_id).run();
    }
  }
  return current;
}
export const providerOperations={
  verifySelectedCalendar,
  proposalMail:notifyAppointmentProposal,
  qontoCheck,qontoNumberCheck,invoiceInfo,invoiceDownload,invoicePDF,invoicePortalView,pdfResponse,reviewMailInfo,
  protocolQueue:protocolQueueStatements,
  protocolDelivery:deliverProtocol,
  protocolDownload,
  async validateAppointment(env,order,options={}){
    if(options.preview)return calendarAvailability(env,order,options);
    try{await calendarAvailability(env,order,options);if(order.calendarWarning&&(await settings(env)).calendarVerified)delete order.calendarWarning;}
    catch(error){
      if(error.status===409||(!error.providerStatus&&error.status!==502&&!['TypeError','TimeoutError','AbortError'].includes(error.name)))throw error;
      order.calendarWarning=(error instanceof AppError?error.message:'Google-Kalender ist nicht erreichbar.')+' Die externe Belegung konnte nicht geprüft werden. Kalenderverbindung prüfen.';
      if(order.id&&await env.DB.prepare('SELECT id FROM orders WHERE id=?').bind(order.id).first()){
        const at=new Date().toISOString();
        await env.DB.prepare("INSERT INTO jobs(id,order_id,kind,state,created_at,updated_at,detail) VALUES(?,?,'calendar-availability','failed',?,?,?) ON CONFLICT(order_id,kind) DO UPDATE SET updated_at=excluded.updated_at,detail=excluded.detail").bind(crypto.randomUUID(),order.id,at,at,order.calendarWarning).run();
      }
    }
  },
  async action(env,order,action,input){assertRecordOperation(order,action==='calendarSync'&&order.status==='Storniert'?'calendarCancel':action);if(action==='portalInvite')return sendPortalInvite(env,order);if(action==='sendOffer')return sendOffer(env,order);if(action==='offerFollowUp')return sendOfferFollowUp(env,order);if(action==='sendDocument')return sendDocument(env,order,input);if(action==='calendarSync')return order.status==='Storniert'?cancelCalendar(env,order):syncCalendar(env,order);if(action==='reconcile')return reconcile(env,order);
    // Qonto-Abrechnung: Antwort enthält die vollständige Auftragsansicht und eine Versandmeldung.
    const withDetail=async(saved,message)=>({...(await orderDetail(env,saved.id)),...(message?{invoiceMessage:message}:{})});
    if(action==='invoicePayPalLink')return withDetail(await savePayPalLink(env,order,input),'PayPal-Einstellung gespeichert. Es wurde nichts versendet.');
    if(action==='invoiceDraft')return withDetail(await saveInvoiceDraft(env,order,input),'Rechnungsentwurf gespeichert. Noch keine Rechnung ausgestellt oder versendet.');
    if(action==='invoice'){const result=await qontoInvoice(env,order,input);return withDetail(result.order,result.delivery?.message??null);}
    if(action==='invoiceSync')return withDetail(await syncQontoInvoice(env,order),'Zahlstatus mit Qonto abgeglichen.');
    if(action==='invoiceMarkPaid')return withDetail(await qontoMarkPaid(env,order),'Rechnung in Qonto als bezahlt markiert.');
    if(action==='invoiceMail'){const result=await resendInvoiceMail(env,order);return withDetail(order,result.message);}
    if(action==='reviewMail'){const result=await sendReviewMail(env,order,input);return {...await orderDetail(env,order.id),...result};}
    if(action==='invoiceReminder'){const result=await sendReminderNow(env,order,input?.reviewHash);return withDetail(order,result.message);}
    throw new AppError('Unbekannte Anbieteraktion.');},
  async background(env){
    const config=await settings(env),errors=[];const safe=async(label,fn)=>{try{return await fn();}catch(error){errors.push(label+': '+error.message);return null;}};
    if(config.emailVerified&&config.sendApproved)errors.push(...await pendingProtocolMails(env));
    errors.push(...await pendingInvoiceWork(env).catch(error=>['Rechnungen & Mahnwesen: '+error.message]));
    if(config.hubVerified&&config.numberAudit&&config.autoImportApproved)await safe('Website-Import',()=>importWebsite(env));
    if(config.hubVerified&&config.autoImportApproved){
      // Restricted rows must not occupy the bounded import batch on every run.
      const rows=await env.DB.prepare("SELECT o.id FROM orders o LEFT JOIN booking_photo_checks c ON c.order_id=o.id WHERE o.website_id IS NOT NULL AND o.synthetic=0 AND o.status<>'Storniert' AND json_extract(o.data,'$.trash.deletedAt') IS NULL AND COALESCE(json_extract(o.data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized') AND COALESCE(json_array_length(o.data,'$.documentCancellations'),0)=0 ORDER BY COALESCE(c.checked_at,''),o.updated_at LIMIT 2").all();
      for(const row of rows.results){const order=await getOrder(env,row.id);if(order.status==='Storniert'||recordOperationIssue(order,'bookingphotos'))continue;const result=await safe('Buchungsaufnahmen',()=>syncBookingPhotos(env,order,2));await env.DB.prepare('INSERT INTO booking_photo_checks VALUES(?,?,?) ON CONFLICT(order_id) DO UPDATE SET checked_at=excluded.checked_at,error=excluded.error').bind(row.id,new Date().toISOString(),result?null:errors.at(-1)).run();}
    }
    if(config.calendarVerified&&config.calendarOAuth&&config.calendarSyncApproved){const rows=await env.DB.prepare("SELECT id FROM orders WHERE synthetic=0 AND json_extract(data,'$.appointment.start') IS NOT NULL AND (status='Termin verbindlich' OR (status='Storniert' AND json_extract(data,'$.calendar.eventId') IS NOT NULL AND json_extract(data,'$.calendar.cancelled') IS NOT 1))").all();let remaining=3;for(const row of rows.results){const order=await getOrder(env,row.id);if(!order.appointment)continue;const cancelled=order.status==='Storniert',snapshot=digest(JSON.stringify(order.appointment));if(recordOperationIssue(order,cancelled?'calendarCancel':'calendarSync'))continue;if(cancelled?order.calendar?.cancelled:order.calendar?.snapshot===snapshot)continue;const previous=await env.DB.prepare('SELECT state FROM jobs WHERE order_id=? AND kind=?').bind(order.id,cancelled?'calendar-cancel':'calendar-'+snapshot).first();if(previous)continue;await safe('Google-Termin',()=>cancelled?cancelCalendar(env,order):syncCalendar(env,order));if(--remaining===0)break;}}
    return {errors};
  },
  async endpoint(env,url){if(url.pathname==='/api/bookingphotos'){const order=await getOrder(env,url.searchParams.get('id'));return bookingPhotos(env,order.id,url.searchParams.get('sync')!=='false'&&!recordOperationIssue(order,'bookingphotos'));}if(url.pathname==='/api/qonto/clients')return qontoInventory(env,await getOrder(env,url.searchParams.get('id')));throw new AppError('Funktion nicht gefunden.',404);}
};
