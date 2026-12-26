import {handleKiZentrale,handleN8nEingang,isKiZentralePath,isKiZentraleSeite,kiZentraleLauf,kiZentraleSchema,kiZentraleSeite,N8N_EINGANG} from './ki-zentrale.mjs';
import {copilotSchema,copilotSeite,copilotStart,handleCopilot,isCopilotPath,isCopilotSeite} from './copilot.mjs';
import {handleKundenpass} from './ki-zentrale-kunde.mjs';
import {handleWebsiteKi,WEBSITE_KI_PFADE} from './website-ki.mjs';
import {deliverInquiryNotifications,inquirySchema,inquiryRecipient} from './inquiry-notification.mjs';
import {collectProposals,proactiveSchema} from './mira/skills/proactive.mjs';
import {offerPresentation} from './portal-options.mjs';
import {openPortalLink} from './portal-access.mjs';
import {MEDIA_BYTES} from './media-upload.mjs';
// 2E-3: /api/datenkern/medien genau 26 MB (25 MB Bild plus Formular-Rahmen), alle anderen Datenkern-Pfade 16 MB.
export const requestBodyLimit=path=>isDatenkernUploadPath(path)?DATENKERN_UPLOAD_BYTES:/^\/api\/(?:accounting\/document|(?:order-media|upload|cloud\/upload)\/[\w-]+|(?:chats\/t|kundenchat)\/[\w-]+\/file)(?:\?|$)/.test(path)?MEDIA_BYTES:16*1024*1024;
import {formerBooking} from './public-booking.mjs';
import {runMiraJob} from './ai/jobs.mjs';
import {handleQontoSupplierIntake,qontoSupplierIntakeSchema} from './qonto-supplier-intake.mjs';
import {deliverWorkflowMail,workflowMailSettings,workflowMailSchema} from './workflow-mail.mjs';
import {mailboxOAuthSchema,mailboxOAuth} from './mailbox-oauth.mjs';
import {teamSchema,handleTeam,administerTeam,hasWorkshopSession} from './team.mjs';
import {administerWorkshop} from './workshop.mjs';
import {orderInvoicesSchema,handleOrderInvoices} from './order-invoices.mjs';
import {paypalLinkSchema} from './paypal-link.mjs';
import {mcpConfig,mcpSchema,mcpMaintenance} from './mcp-auth.mjs';
import {handleMcp} from './mcp.mjs';
import {handleMcpZugang,MCP_ZUGANG_PATH} from './mcp-zugang.mjs';
import {orderMediaSchema,handleOrderMedia} from './order-media.mjs';
import worker,{init,setting,protect,settings,configuration,background} from '../src/worker.mjs';
import {AppError} from '../src/domain.mjs';
import {authSchema,sessionIdentity,requestLogin,redeemLogin,logout,loginPage,pruneAuth,digest,customerReturn} from './auth.mjs';
import {passwordLogin,savePassword,passwordPage} from './password-auth.mjs';
import {customerAuthSchema,customerAuth,customerAuthPage,deliverCustomerCodes} from './customer-auth.mjs';
import {listDocuments} from './document-library.mjs';
import {readCustomerRecord} from './customer-record.mjs';
import {calendarOAuthSchema,calendarAuthorize,calendarCallback,verifySelectedCalendar} from './calendar-oauth.mjs';
import {calendarSourcesSchema,handleCalendarSources,calendarSourcesBackground} from './calendar-sources.mjs';
import {createStorage} from './storage.mjs';
import {trackPanelRevisions} from './panel-revisions.mjs';
import {providerOperations,providerSchema} from './providers.mjs';
import {chatSchema,handleChat,chatBackground,CUSTOMER_CHAT_PREFIXES} from './chat.mjs';
import {portalSchema,handlePortal,handlePortalAdmin,PORTAL_PATH,PORTAL_PREFIXES} from './portal.mjs';
import {businessPortalSchema,handleBusinessPortal,handleBusinessAdmin} from './business-portal.mjs';
import {accountingSchema,handleAccounting} from './accounting.mjs';
import {bankAccountingSchema,handleBankAccounting,bankAccountingBackground} from './bank-accounting.mjs';
import {financeTriageSchema,triageReceipts} from './finance-triage.mjs';
import {vendorRulesSchema} from './vendor-rules.mjs';
import {handleFinanceWorkspace} from './finance-workspace.mjs';
import {handleQontoOverview} from './qonto-overview.mjs';
import {advisorSchema} from './advisor-auth.mjs';
import {handleAdvisor} from './advisor.mjs';
import {bookkeepingSchema} from './bookkeeping-schema.mjs';
import {handleBookkeeping,reconcileInvoiceCredits} from './bookkeeping.mjs';
import {mailboxSchema,handleMailbox} from './mailbox.mjs';
import {requestReviewSchema,handleRequestReview} from './request-review.mjs';
import {assistantSchema,handleAssistant,verifyManagedGemini} from './assistant.mjs';
import {agentSchema,agentMaintenance,handleAgent,handleAgentBridge} from './agent.mjs';
import {agentDraftSchema,handleAgentDraftBridge,handleAgentDraftOwner} from './agent-drafts.mjs';
import {whatsappSchema,initializeWhatsAppReview,handleWhatsApp,handleWhatsAppWebhook,retainRecentWhatsAppAttachments} from './whatsapp.mjs';
import {pushSchema,handlePush,notifyOwner,revokePushSession,prunePush} from './push.mjs';
import {appointmentReminderSchema,sendAppointmentReminders} from './appointment-reminders.mjs';
import {documentOrganizationSchema,handleDocumentOrganization} from './document-organization.mjs';
import {sendMonthEndReminder} from './month-reminders.mjs';
import {receiptIntakeSchema} from './receipt-intake.mjs';
import {sendFridayReceiptReminder} from './friday-receipts.mjs';
import {autoBookConfiguredMatches} from './auto-bookkeeping.mjs';
import {releaseCommit} from './release.mjs';
import {handleWebsiteIntake} from './website-intake.mjs';
import {handleWebsiteFassung,handleWebsiteMedium} from './website-fassung.mjs';
import {WEBSEITE_FOTO_PATH,handleWebseiteAbruf,handleWebseiteFoto,handleWebseiteLive,isWebseiteLivePath,prepareWebseiteLive} from './webseite-live.mjs';
import {websiteReceiptSchema,ensureWebsiteReceipt,deliverWebsiteReceipts,retryWebsiteReceipt} from './website-receipts.mjs';
import {withdrawalSchema,handleWithdrawal,deliverWithdrawalReceipts} from './withdrawal.mjs';
import {dayPlannerSchema,handleDayPlanner} from './day-planner.mjs';
import {overviewWork,reviewWithdrawal} from './overview-work.mjs';
import {handlePanelCounts} from './panel-counts.mjs';
import {readMailDelivery} from './mail-delivery-status.mjs';
import {cloudSchema,handleCloud,cloudBackground} from './cloud.mjs';
import {kiAssistentSchema,handleKiAssistent} from './ki-assistent.mjs';
import {syncMailDeliveries,acknowledgeMailProblem} from './mail-delivery-sync.mjs';
import {androidRelease} from './android-release.mjs';
import {publishedPrices,syncCatalogPrices} from './fassung-preise.mjs';
import {startDatenkern,datenkernEnabled,isDatenkernPath,isDatenkernPagePath,datenkernRoute,datenkernPage,isDatenkernUploadPath,DATENKERN_UPLOAD_BYTES,datenkernMenuVisible} from './datenkern-schalter.mjs';
/** Schriften, Logo und die Bilder, die auch auf der Webseite stehen: keine Kundendaten. Der Browser darf sie einen Tag behalten, damit das Panel ohne Warten erscheint. */
const RUHENDE_DATEI=/^\/(?:(?:barlow-latin(?:-medium|-semibold)?|wg-display-(?:light|regular))\.woff2|(?:wg-logo-auto|wg-logo-mark|icon-192|icon-512|icon-maskable-512|apple-touch-icon)\.(?:png|webp)|(?:panel-kopf|webseite-foto-[a-z0-9-]+)\.webp)$/;
const lockedHeaders={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Strict-Transport-Security':'max-age=31536000','Permissions-Policy':'camera=(), microphone=(), geolocation=()','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://accounts.google.com"};
function errorResponse(message,status=500){return new Response(JSON.stringify({error:message}),{status,headers:{'Content-Type':'application/json'}});}
// A role change on a shared device revokes only the other sessions presented by that browser.
function endPreviousRole(env,request,response){
  const issued=response.headers.getSetCookie().map(value=>/^(__Host-wg-(?:session|advisor|team))=[a-f0-9]{64};/.exec(value)?.[1]).find(Boolean);
  if(!issued)return;
  const tables={'__Host-wg-session':'auth_sessions','__Host-wg-advisor':'advisor_sessions','__Host-wg-team':'team_sessions'};
  for(const entry of (request.headers.get('cookie')||'').split(';')){
    const [name,value]=entry.trim().split('=');
    if(name!==issued&&Object.hasOwn(tables,name)&&/^[a-f0-9]{64}$/.test(value||''))env.DB.sql.prepare('DELETE FROM '+tables[name]+' WHERE hash=?').run(digest(value));
  }
}
export async function createApplication(env){
  const origin=new URL(env.PANEL_ORIGIN);if((origin.protocol!=='https:'&&!(env.NODE_ENV==='test'&&origin.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(origin.hostname)))||origin.origin!==env.PANEL_ORIGIN||origin.username||origin.password)throw Error('PANEL_ORIGIN muss ein eindeutiger HTTPS-Ursprung sein.');
  if(!/^[a-f0-9]{64}$/.test(env.OWNER_EMAIL_SHA256??''))throw Error('Betreiberidentität fehlt.');
  await init(env);teamSchema(env);workflowMailSchema(env);await orderMediaSchema(env);await authSchema(env);await calendarOAuthSchema(env);await providerSchema(env);await orderInvoicesSchema(env);await paypalLinkSchema(env);await chatSchema(env);await portalSchema(env);await proactiveSchema(env);await businessPortalSchema(env);await accountingSchema(env);await receiptIntakeSchema(env);await bankAccountingSchema(env);await vendorRulesSchema(env);await financeTriageSchema(env);await qontoSupplierIntakeSchema(env);await advisorSchema(env);await bookkeepingSchema(env);await mailboxSchema(env);mailboxOAuthSchema(env);await assistantSchema(env);await requestReviewSchema(env);await documentOrganizationSchema(env);await cloudSchema(env);await agentSchema(env);await whatsappSchema(env);await pushSchema(env);await appointmentReminderSchema(env);
  if(mcpConfig(env))await mcpSchema(env);
  await customerAuthSchema(env);await websiteReceiptSchema(env);await inquirySchema(env);
  env.inquiryRecipient=settings=>inquiryRecipient(settings,env.PANEL_ORIGIN);
  env.deliverInquiry=id=>deliverInquiryNotifications(env,id);await withdrawalSchema(env);await agentDraftSchema(env);await calendarSourcesSchema(env);await kiAssistentSchema(env);await dayPlannerSchema(env);
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS public_booking_requests(id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,order_id TEXT NOT NULL UNIQUE)').run();
  env.offerPresentation=order=>offerPresentation(env,order);
  env.readPortalAccess=id=>env.DB.prepare(`SELECT MAX(opened) AS opened,(SELECT MAX(updated_at) FROM jobs WHERE order_id=? AND kind LIKE 'portal-invite-%' AND state='sent') AS sent FROM portal_links WHERE order_id=?`).bind(id,id).first();
  env.websiteReceipt=order=>ensureWebsiteReceipt(env,order);
  await initializeWhatsAppReview(env);
  await kiZentraleSchema(env);await copilotSchema(env);await copilotStart(env);
  await prepareWebseiteLive(env);
  env.CUSTOMER_ACCESS_APPROVED='true';env.STANDALONE_AUTH='true';env.operations=Object.create(providerOperations);env.operations.ownerActivity=notifyOwner;
  // Datenkern (2E-1): an, außer PANEL_DATENKERN_ENABLED steht auf 'false' (Notschalter). Ein Fehler hier hält das Panel nicht an.
  env.datenkernStatus=await startDatenkern(env);
  // 2E-6: Menüpunkt „Webseite & Preise“ nur bei Schalter an. Bei Schalter aus bleibt /api/state unverändert (kein Feld).
  env.panelStateExtras=()=>datenkernMenuVisible(env)?{datenkern:true}:{};
  // Veröffentlichte Preise gelten auch für neue Angebote und Aufträge. Notschalter aus: nur eingebaute und eigene Preise.
  if(datenkernEnabled(env))env.publishedPrices=()=>publishedPrices(env);
  await syncCatalogPrices(env);
  // Erst jetzt gibt es alle Tabellen, auch dk_releases: Andere Geräte laden nach einer Veröffentlichung die neuen Preise.
  env.panelRevisions=trackPanelRevisions(env.DB.sql);
  const handle=async request=>{
    try{
      const url=new URL(request.url);if(url.origin!==env.PANEL_ORIGIN)return errorResponse('Ungültiger Host.',400);
      if(url.pathname==='/healthz')return new Response('ok',{headers:{'Content-Type':'text/plain',...(releaseCommit?{'X-Panel-Commit':releaseCommit}:{}),...(env.agentSchemaError?{'X-Agent-Schema':env.agentSchemaError}:{})}});
      if(url.pathname.startsWith('/android/')){const release=await androidRelease(request,url,env.ASSETS);if(release)return release;}
      if(['/book','/api/book','/api/book/catalog','/api/book/slots'].includes(url.pathname))return formerBooking(request);
      if(['GET','HEAD'].includes(request.method)&&url.pathname==='/kunde.html')return Response.redirect(new URL('/kunde'+url.search,env.PANEL_ORIGIN),303);
      if(['GET','HEAD'].includes(request.method)&&url.pathname==='/auth/customer/link')return request.method==='HEAD'?new Response(null,{headers:customerAuthPage().headers}):customerAuthPage();
      if(request.method==='HEAD'&&url.pathname==='/auth/customer')return new Response(null,{headers:customerAuthPage().headers});
      if(url.pathname.startsWith('/portal/'))return await openPortalLink(env,request);
      // Preise und Fotos, die der Betreiber für die Webseite veröffentlicht hat (server-zu-server, signiert).
      if(url.pathname==='/api/website/live')return await handleWebseiteAbruf(env,request);
      if(url.pathname.startsWith(WEBSEITE_FOTO_PATH))return await handleWebseiteFoto(env,request);
      if(url.pathname==='/api/website/intake'){
        const saved=await handleWebsiteIntake(env,request);
        // Schattenbewertung und n8n laufen danach im Hintergrund. Ein Fehler dort ändert nie die Antwort an den Kunden.
        if(saved.status===200)env.kiZentraleLaeuft=kiZentraleLauf(env).catch(()=>null);
        return saved;
      }
      // Etappe 3: Fassung für die Webseite. Schalter aus → wie ein unbekannter Pfad (kein Hinweis auf die Funktion).
      if(url.pathname==='/api/website/fassung'&&datenkernMenuVisible(env))return await handleWebsiteFassung(env,request);
      // Etappe 7: Karten-Fotos der Live-Fassung für die Webseite (server-zu-server), gleiche Sperre.
      if(url.pathname.startsWith('/api/website/medien/')&&datenkernMenuVisible(env))return await handleWebsiteMedium(env,request,url.pathname.slice('/api/website/medien/'.length));
      // KI-Zentrale: Hilfe auf der Webseite (server-zu-server, Website-Schlüssel) und Rückmeldungen aus n8n (signiert).
      if(WEBSITE_KI_PFADE.includes(url.pathname))return await handleWebsiteKi(env,request);
      if(url.pathname===N8N_EINGANG)return await handleN8nEingang(env,request);
      const mcp=await handleMcp(env,request,r=>sessionIdentity(env,r));if(mcp)return mcp;
      // Scripts, styles, the web app manifest and icons are public; customer data never is.
      // Ausnahme (2E-4): Die Dateien der Seite „Webseite & Preise“ laufen durch die Datenkern-Sperre weiter unten.
      if(request.method==='GET'&&!isDatenkernPagePath(url.pathname)&&!isKiZentraleSeite(url.pathname)&&!isCopilotSeite(url.pathname)&&(url.pathname==='/pdf.worker.mjs'||url.pathname==='/wg-logo-auto.webp'||/^\/[a-zA-Z0-9_-]+\.(css|js|mjs|webmanifest|png|svg|woff2)$/.test(url.pathname)))return env.ASSETS.fetch(request);
      if(request.method==='GET'&&['/auth/login','/auth/verify'].includes(url.pathname))return loginPage();
      if(request.method==='GET'&&url.pathname==='/auth/customer'){
        if(url.searchParams.has('returnTo')&&!url.searchParams.has('step')){
          const activeCustomer=await sessionIdentity(env,request);
          if(activeCustomer&&digest(activeCustomer)!==env.OWNER_EMAIL_SHA256){
            const destination=customerReturn(url.searchParams.get('returnTo')),inquiry=destination.startsWith('/kunde#')?destination.slice(7):null;
            const own=!inquiry||await env.DB.prepare("SELECT 1 FROM orders WHERE id=? AND synthetic=0 AND lower(trim(json_extract(data,'$.source.email')))=? AND json_extract(data,'$.trash.deletedAt') IS NULL").bind(inquiry,String(activeCustomer).trim().toLowerCase()).first();
            // A receipt for another account must show login instead of silently opening
            // the currently signed-in person's unrelated overview.
            if(own)return Response.redirect(new URL(destination,env.PANEL_ORIGIN),303);
          }
        }
        return customerAuthPage();
      }
      if(request.method==='POST'&&url.pathname.startsWith('/auth/customer/'))return await customerAuth(env,request);
      if(request.method==='POST'&&url.pathname==='/auth/request')return await requestLogin(env,request);
      if(request.method==='POST'&&url.pathname==='/auth/redeem')return await redeemLogin(env,request);
      if(request.method==='POST'&&url.pathname==='/auth/password/login')return await passwordLogin(env,request);
      if(request.method==='POST'&&url.pathname==='/auth/logout'){const result=await logout(env,request);if(result.status===200)await revokePushSession(env,digest((request.headers.get('cookie')??'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-wg-session='))?.slice(18)??''));return result;}
      if(url.pathname==='/api/whatsapp/webhook')return await handleWhatsAppWebhook(env,request);
      if(url.pathname==='/api/agent-bridge'||url.pathname.startsWith('/api/agent-bridge/'))return await handleAgentBridge(env,request);
      if(url.pathname==='/api/agent-draft-bridge')return await handleAgentDraftBridge(env,request);
      if(['/mitarbeiter','/api/team-login','/api/team-activate'].includes(url.pathname)||url.pathname.startsWith('/api/team-work/'))return await handleTeam(env,request);
      const books=await handleBookkeeping(env,request);if(books)return books;
      const advisor=await handleAdvisor(env,request);if(advisor)return advisor;
      const changes=url.pathname==='/api/panel/changes';
      const identity=await sessionIdentity(env,request,Date.now(),!changes);
      if(request.method==='GET'&&url.pathname==='/vor-ort'&&(!identity||digest(identity)!==env.OWNER_EMAIL_SHA256)&&hasWorkshopSession(env,request))
        return Response.redirect(new URL('/mitarbeiter',env.PANEL_ORIGIN),303);
      if(!identity&&['GET','HEAD'].includes(request.method)&&(url.pathname===PORTAL_PATH||/^\/(?:angebot|dokument|rechnung|chat)\/[a-f0-9]{64}$/.test(url.pathname))){const login=new URL('/auth/customer',env.PANEL_ORIGIN);if(url.pathname!==PORTAL_PATH)login.searchParams.set('returnTo',url.pathname);return Response.redirect(login,303);}
      if(!identity){if(request.method==='GET'&&!url.pathname.startsWith('/api/')){const login=new URL('/auth/login',env.PANEL_ORIGIN);if(/^\/(?:angebot|dokument|rechnung|chat)\/[a-f0-9]{64}$/.test(url.pathname)||url.pathname==='/vor-ort'||url.pathname==='/copilot'||url.pathname===PORTAL_PATH)login.searchParams.set('returnTo',url.pathname);if(url.pathname==='/auth/password')login.searchParams.set('setup','1');return Response.redirect(login,303);}return errorResponse('Bitte persönlich anmelden.',401);}
      const isOwner=digest(identity)===env.OWNER_EMAIL_SHA256;
      if(isDatenkernPath(url.pathname)){
        const response=await datenkernRoute(env,request,{isOwner});
        if(response.status===201&&/\/(?:veroeffentlichen|rueckgaengig)$/.test(url.pathname))await syncCatalogPrices(env);
        return response;
      }
      if(isDatenkernPagePath(url.pathname))return await datenkernPage(env,request,{isOwner});
      if(isKiZentraleSeite(url.pathname))return await kiZentraleSeite(env,request,{isOwner});
      if(isKiZentralePath(url.pathname))return await handleKiZentrale(env,request,{isOwner});
      if(isCopilotSeite(url.pathname))return await copilotSeite(env,request,{isOwner});
      if(isCopilotPath(url.pathname))return await handleCopilot(env,request,{isOwner});
      if(['/auth/mailbox/start','/auth/mailbox/callback','/api/mailbox/oauth-redirect-uri','/api/mailbox/oauth-client'].includes(url.pathname))return await mailboxOAuth(env,request,isOwner);
      if(url.pathname==='/api/workflow-mail')return await workflowMailSettings(env,request,identity);
      if(isWebseiteLivePath(url.pathname))return await handleWebseiteLive(env,request,isOwner);
      if(url.pathname===MCP_ZUGANG_PATH)return await handleMcpZugang(env,request,isOwner);
      if(url.pathname==='/api/team')return await administerTeam(env,request,isOwner);
      if(url.pathname.startsWith('/api/order-invoices/'))return await handleOrderInvoices(env,request,isOwner);
      if(url.pathname==='/api/workshop/assignment')return await administerWorkshop(env,request,isOwner);
      if(changes){
        if(!isOwner)return errorResponse('Nur für den Betreiber.',403);
        if(request.method!=='GET')return errorResponse('Nur GET erlaubt.',405);
        return Response.json(env.panelRevisions());
      }
      if(url.pathname==='/api/panel/counts'||url.pathname==='/api/panel/notifications-read')return await handlePanelCounts(env,request,isOwner);
      if(url.pathname==='/api/system/website-receipt/retry'){
        if(!isOwner)return errorResponse('Nur für den Betreiber vorgesehen.',403);
        if(request.method!=='POST')return errorResponse('Nur POST erlaubt.',405);
        if(request.headers.get('origin')!==env.PANEL_ORIGIN||!request.headers.get('content-type')?.startsWith('application/json'))return errorResponse('Ungültiger Ursprung.',403);
        const input=await request.json();if(typeof input.id!=='string'||input.id.length>256)return errorResponse('Versandnachweis fehlt.',400);
        return Response.json(await retryWebsiteReceipt(env,input.id));
      }
      if(url.pathname==='/api/system/mail-problem/ack'){
        if(!isOwner)return errorResponse('Nur für den Betreiber vorgesehen.',403);
        if(request.method!=='POST')return errorResponse('Nur POST erlaubt.',405);
        if(request.headers.get('origin')!==env.PANEL_ORIGIN||!request.headers.get('content-type')?.startsWith('application/json'))return errorResponse('Ungültiger Ursprung.',403);
        const input=await request.json().catch(()=>null);if(typeof input?.id!=='string'||!input.id||input.id.length>256)return errorResponse('Versandnachweis fehlt.',400);
        return Response.json({ok:await acknowledgeMailProblem(env,input.id)});
      }
      if(url.pathname==='/api/system/mail-delivery'){
        if(!isOwner)return errorResponse('Nur für den Betreiber vorgesehen.',403);
        if(request.method!=='GET')return errorResponse('Nur lesender Zugriff vorgesehen.',405);
        return Response.json(await readMailDelivery(env,url.searchParams.get('id')));
      }
      if(url.pathname==='/api/documents'){
        if(!isOwner)return errorResponse('Nur für den Betreiber vorgesehen.',403);
        if(request.method!=='GET')return errorResponse('Nur GET erlaubt.',405);
        return Response.json(await listDocuments(env,url.searchParams));
      }
      if(url.pathname.startsWith('/api/customer-record/')){
        if(!isOwner)return errorResponse('Nur für den Betreiber vorgesehen.',403);
        if(request.method!=='GET')return errorResponse('Nur lesender Zugriff vorgesehen.',405);
        return Response.json(await readCustomerRecord(env,decodeURIComponent(url.pathname.slice('/api/customer-record/'.length))));
      }
      if(url.pathname==='/api/push'||url.pathname.startsWith('/api/push/')){const sessionCookie=(request.headers.get('cookie')??'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-wg-session='))?.slice(18)??'';const push=await handlePush(env,request,isOwner,digest(sessionCookie));if(push)return push;}
      if(url.pathname==='/auth/password'){
        if(!isOwner)return errorResponse('Nur für den Betreiber vorgesehen.',403);
        if(request.method==='GET')return passwordPage(env,request);
        if(request.method==='POST')return await savePassword(env,request);
        return errorResponse('Ungültige Anfrage.',405);
      }
      if(url.pathname==='/auth/calendar/start'&&request.method==='POST'){
        if(request.headers.get('origin')!==env.PANEL_ORIGIN)return errorResponse('Ungültiger Ursprung.',403);
        const authorization=await calendarAuthorize(env,identity);
        // Complete the same-origin request before navigating to Google's consent page.
        // This avoids submitting a cross-origin redirect through a generated form.
        if(request.headers.get('content-type')?.startsWith('application/json'))return new Response(JSON.stringify({authorizationUrl:authorization.headers.get('location')}),{headers:{'Content-Type':'application/json'}});
        return authorization;
      }
      if(url.pathname==='/auth/calendar/callback'&&request.method==='GET')return calendarCallback(env,request,identity);
      if(!isOwner&&url.pathname!==PORTAL_PATH&&!['/api/order-media/','/angebot/','/api/offer/','/dokument/','/api/document/','/rechnung/','/api/rechnung/',...CUSTOMER_CHAT_PREFIXES,...PORTAL_PREFIXES].some(prefix=>url.pathname.startsWith(prefix)))return errorResponse('Dieser Zugang ist für das persönliche Angebot vorgesehen.',403);
      if(url.pathname.startsWith('/api/order-media/'))return await handleOrderMedia(env,request,identity,isOwner);
      if(url.pathname.startsWith('/api/chats')||url.pathname.startsWith('/api/kundenchat/')){const chat=await handleChat(env,request,identity,isOwner);if(chat)return chat;}
      if(url.pathname==='/api/portal/widerruf'||url.pathname.startsWith('/api/portal/widerruf/')){const withdrawal=await handleWithdrawal(env,request,identity,isOwner);if(withdrawal)return withdrawal;}
      if(url.pathname==='/api/day-planner'||url.pathname==='/api/day-planner/delete')return await handleDayPlanner(env,request,isOwner);
      if(url.pathname==='/api/overview/work'){
        if(!isOwner)return errorResponse('Nur für den Betreiber.',403);
        if(request.method!=='GET')return errorResponse('Nur GET erlaubt.',405);
        return new Response(JSON.stringify(await overviewWork(env)),{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
      }
      if(url.pathname==='/api/overview/withdrawal/review'){
        if(!isOwner)return errorResponse('Nur für den Betreiber.',403);
        if(request.method!=='POST')return errorResponse('Nur POST erlaubt.',405);
        return reviewWithdrawal(env,request);
      }
      if(url.pathname.startsWith('/api/portal/business/')){const business=await handleBusinessPortal(env,request,identity,isOwner);if(business)return business;}
      if(url.pathname.startsWith('/api/portal-admin/business/')){const business=await handleBusinessAdmin(env,request,isOwner);if(business)return business;}
      if(url.pathname.startsWith('/api/portal/')){const pass=await handleKundenpass(env,request,identity,isOwner);if(pass)return pass;}
      if(url.pathname.startsWith('/api/portal/')){const portal=await handlePortal(env,request,identity,isOwner);if(portal)return portal;}
      if(url.pathname.startsWith('/api/portal-admin/')){const admin=await handlePortalAdmin(env,request,isOwner);if(admin)return admin;}
      if(url.pathname==='/api/mailbox'||url.pathname.startsWith('/api/mailbox/')){const mailbox=await handleMailbox(env,request,isOwner);if(mailbox)return mailbox;}
      if(url.pathname==='/api/calendar-sources'||url.pathname.startsWith('/api/calendar-sources/'))return await handleCalendarSources(env,request,isOwner);
      if(url.pathname==='/api/agent/drafts'||url.pathname==='/api/agent/drafts/decision')return isOwner?handleAgentDraftOwner(env,request):errorResponse('Nur für den Betreiber.',403);
      if(url.pathname==='/api/agent'||url.pathname.startsWith('/api/agent/'))return await handleAgent(env,request,isOwner);
      if(url.pathname==='/api/request-review'||url.pathname==='/api/request-review/briefing')return await handleRequestReview(env,request,isOwner);
      if(url.pathname==='/api/assistant'||url.pathname.startsWith('/api/assistant/')){const assistant=await handleAssistant(env,request,isOwner);if(assistant)return assistant;}
      if(url.pathname==='/api/ki-assistent'||url.pathname.startsWith('/api/ki-assistent/')){const ki=await handleKiAssistent(env,request,isOwner);if(ki)return ki;}
      if(url.pathname==='/api/cloud'||url.pathname.startsWith('/api/cloud/')){const cloud=await handleCloud(env,request,isOwner);if(cloud)return cloud;}
      if(url.pathname.startsWith('/api/document-organization/'))return await handleDocumentOrganization(env,request,isOwner);
      if(url.pathname==='/api/whatsapp'||url.pathname.startsWith('/api/whatsapp/')){const whatsapp=await handleWhatsApp(env,request,isOwner);if(whatsapp)return whatsapp;}
      if(url.pathname.startsWith('/api/accounting/qonto-overview')){const view=await handleQontoOverview(env,request,isOwner);if(view)return view;}
      if(url.pathname==='/api/accounting/bank'||url.pathname.startsWith('/api/accounting/bank/')){const bank=await handleBankAccounting(env,request,isOwner);if(bank)return bank;}
      if(url.pathname==='/api/accounting/qonto-supplier-intake')return await handleQontoSupplierIntake(env,request,isOwner);
      if(url.pathname.startsWith('/api/finance/'))return await handleFinanceWorkspace(env,request,isOwner);
      if(url.pathname==='/api/accounting'||url.pathname.startsWith('/api/accounting/')){const accounting=await handleAccounting(env,request,isOwner);if(accounting)return accounting;}
      if(url.pathname===PORTAL_PATH&&request.method==='HEAD')return new Response(null,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
      if(url.pathname===PORTAL_PATH&&request.method==='GET')return env.ASSETS.fetch(request);
      if(isOwner&&url.pathname==='/api/invoice/pdf'&&request.method==='GET')return await providerOperations.invoiceDownload(env,await (await import('../src/worker.mjs')).getOrder(env,url.searchParams.get('id')));
      if(isOwner&&url.pathname==='/api/protocol/pdf'&&request.method==='GET')return await providerOperations.protocolDownload(env,url.searchParams.get('id'),url.searchParams.get('kind'));
      const headers=new Headers(request.headers);headers.delete('oai-authenticated-user-email');headers.set('oai-authenticated-user-email',identity);
      const trusted=new Request(request,{headers});
      return worker.fetch(trusted,env);
    }catch(error){if(error?.message?.includes('BOOK_PAYMENT_LOCKED'))return errorResponse('Diese Zahlung ist mit einem Bankumsatz abgeglichen. Bitte zuerst die Bankzuordnung in der Monatsbuchhaltung lösen.',409);if(error?.message==='Eine Anbieteraktion ist noch nicht bestätigt. Bitte zuerst lesend abgleichen und danach löschen.')return errorResponse(error.message,409);if(error?.message==='Terminüberschneidung')return errorResponse('Dieser Termin überschneidet sich mit einem anderen Auftrag. Bitte den Termin zuerst ändern.',409);return errorResponse(error instanceof AppError?error.message:'Verbindung oder Speicherung fehlgeschlagen. Kein Erfolg wurde bestätigt.',error instanceof AppError?error.status:500);}
  };
  return {env,async fetch(request){const result=await handle(request);endPreviousRole(env,request,result);const secured=new Response(result.body,{status:result.status,headers:result.headers});
    // Only already-authorized receipt PDFs may be embedded in their own panel.
    // Errors, downloads, images and all other API responses retain frame denial.
    const url=new URL(request.url),pdfPreview=request.method==='GET'&&url.searchParams.get('preview')==='1'&&url.searchParams.get('download')!=='1'&&/^\/api\/(?:accounting\/document|mailbox\/attachment|cloud\/file)\/[a-f0-9-]{36}$/i.test(url.pathname)&&result.status===200&&result.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/pdf';
    if(pdfPreview){secured.headers.set('Content-Security-Policy',"sandbox; default-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'");secured.headers.set('X-Frame-Options','SAMEORIGIN');}
    const sandboxed=/^sandbox[\s;]/.test(secured.headers.get('content-security-policy')??''),frameable=sandboxed&&secured.headers.get('x-frame-options')==='SAMEORIGIN';
    // Preserve consent policies for a verifiable Origin and the registered OAuth callback.
    const consentPage=request.method==='GET'&&new URL(request.url).pathname==='/auth/mcp/authorize'&&result.status===200&&result.headers.get('content-type')?.startsWith('text/html')&&result.headers.get('referrer-policy')==='origin';
    // Only the operator panel itself may ask for the microphone (KI-Assistent, Copilot). Customer pages keep it blocked.
    const operatorPage=request.method==='GET'&&['/','/copilot','/copilot.html'].includes(url.pathname)&&result.status===200&&result.headers.get('content-type')?.startsWith('text/html');
    for(const [key,value] of Object.entries(lockedHeaders))if(!(sandboxed&&key==='Content-Security-Policy')&&!(frameable&&key==='X-Frame-Options')&&!(consentPage&&['Referrer-Policy','Content-Security-Policy'].includes(key)))secured.headers.set(key,value);
    if(request.method==='GET'&&result.status===200&&RUHENDE_DATEI.test(url.pathname))secured.headers.set('Cache-Control','private, max-age=86400');
    if(request.method==='GET'&&url.pathname==='/kunde'&&result.status===200){
      const {customerBrand}=await import('./customer-brand.mjs'),brand=await customerBrand(env);
      if(brand.logo)secured.headers.set('Content-Security-Policy',secured.headers.get('Content-Security-Policy').replace("img-src 'self' data:","img-src 'self' data: "+new URL(brand.logo).origin));
    }
    if(operatorPage){
      const copilotSeite=['/copilot','/copilot.html'].includes(url.pathname);
      // Mikrofon und Zwischenablage nur im Panel selbst und im eigenen Copilot-iframe.
      secured.headers.set('Permissions-Policy',copilotSeite?'camera=(), microphone=(self "https://copilot.white-gloss.de"), clipboard-write=(self "https://copilot.white-gloss.de"), geolocation=()':'camera=(), microphone=(self), geolocation=()');
      const basis=lockedHeaders['Content-Security-Policy'].replace("connect-src 'self'","connect-src 'self' wss://"+new URL(env.PANEL_ORIGIN).host);
      // Nur die eigene Copilot-Subdomain darf auf der Copilot-Seite gerahmt werden.
      const csp=copilotSeite?basis.replace("media-src 'self'","media-src 'self' blob:")+"; frame-src https://copilot.white-gloss.de":basis+"; frame-src 'self' https://drive.google.com";
      secured.headers.set('Content-Security-Policy',csp);
    }
    return secured;}};
}
export async function configureFromEnvironment(env){await init(env);const old=await settings(env);const secrets={HUB_SYNC_TOKEN:'hubKey',RESEND_API_KEY:'resendKey'};for(const [key,settingKey] of Object.entries(secrets))if(env[key]&&!old[settingKey])await setting(env,settingKey,await protect(env,env[key]));for(const [key,settingKey] of Object.entries({CALENDAR_ID:'calendarId',REVIEW_URL:'reviewUrl'}))if(env[key]&&old[settingKey]===undefined)await setting(env,settingKey,env[key]);if(old.sender===undefined&&(env.EMAIL_SENDER||env.MAIL_FROM))await setting(env,'sender',env.EMAIL_SENDER||env.MAIL_FROM);await setting(env,'standaloneAuth',true);}
/** @returns {Promise<any>} */
export async function applicationEnvironment(variables=process.env){const env={...variables,...await createStorage(variables.PANEL_DATA_DIR,variables.PANEL_ASSETS_DIR)};await configureFromEnvironment(env);return env;}
export async function maintenance(env,now=Date.now()){
  await providerSchema(env);await paypalLinkSchema(env);const lease=digest(String(now)+crypto.randomUUID());const claimed=await env.DB.prepare("INSERT INTO runtime_locks(name,owner,expires_at) VALUES('maintenance',?,?) ON CONFLICT(name) DO UPDATE SET owner=excluded.owner,expires_at=excluded.expires_at WHERE runtime_locks.expires_at<?").bind(lease,now+30*60000,now).run();if(!claimed.meta.changes)return {skipped:true,ok:true,deliveryError:null};
  try{
    await agentMaintenance(env,now);
    if(mcpConfig(env)){await mcpSchema(env);await mcpMaintenance(env,now);}
    await setting(env,'lastScheduledAttempt',new Date(now).toISOString());await pruneAuth(env,now);await prunePush(env);
    await env.DB.prepare('DELETE FROM auth_customer_codes WHERE expires_at<?').bind(now-86400000).run();
    await env.DB.prepare('DELETE FROM calendar_oauth_states WHERE expires_at<?').bind(now).run();
    let errors=[];try{await deliverInquiryNotifications(env,null,now);}catch{errors.push('Betreiberbenachrichtigung konnte nicht verarbeitet werden.');}try{await deliverWebsiteReceipts(env,now);}catch{errors.push('Anfragebestätigung: Versandvorbereitung fehlgeschlagen.');}
    try{await deliverWorkflowMail(env,now);}catch{errors.push('Statusmails: Versandvorbereitung fehlgeschlagen.');}
    try{await deliverWithdrawalReceipts(env,now);}catch{errors.push('Widerrufsbestätigung: Versandvorbereitung fehlgeschlagen.');}
    try{await deliverCustomerCodes(env,now);}catch{errors.push('Kontoeinrichtung: Versandvorbereitung fehlgeschlagen.');}
    try{errors.push(...(await providerOperations.background(env)).errors);}catch(error){errors.push('Anbieterabgleich: '+error.message);}
    // Read-only provider check; its findings appear as admin hints, not as job errors.
    try{await syncMailDeliveries(env,now);}catch(error){errors.push('E-Mail-Zustellprüfung: '+error.message);}
    await verifyManagedGemini(env);
    try{await runMiraJob(env,'mailbox');}catch(error){errors.push('Postfachabruf: '+error.message);}
    try{await runMiraJob(env,'receipts');}catch{errors.push('Belegsuche über E-Mail, WhatsApp und Cloud konnte nicht abgeschlossen werden.');}
    try{await triageReceipts(env);}catch(error){errors.push('Beleg-Triage: '+error.message);}
    try{await runMiraJob(env,'review');}catch(error){errors.push('KI-Belegprüfung: '+error.message);}
    try{await bankAccountingBackground(env,now);}catch(error){errors.push('Bankabgleich: '+error.message);}
    try{await runMiraJob(env,'supplierDrafts');}catch{errors.push('Lieferantenentwürfe konnten nicht vorbereitet werden.');}
    try{await reconcileInvoiceCredits(env);}catch(error){errors.push('Rechnungsabgleich: '+error.message);}
    try{await autoBookConfiguredMatches(env);}catch(error){errors.push('Automatische Buchung: '+error.message);}
    try{await sendAppointmentReminders(env,new Date(now));}catch(error){errors.push('Termin-Push: '+error.message);}
    try{await sendMonthEndReminder(env,new Date(now));}catch(error){errors.push('Monatsprüfung: '+error.message);}
    try{await sendFridayReceiptReminder(env,new Date(now));}catch(error){errors.push('Freitagsmappe: '+error.message);}
    try{const imports=await runMiraJob(env,'whatsapp');if(imports.failed)errors.push('WhatsApp-Belege: '+imports.failed+' Importe fehlgeschlagen. Bitte im WhatsApp-Eingang prüfen.');}catch{errors.push('WhatsApp-Belegimporte konnten nicht geprüft werden.');}
    const calendar=await settings(env);
    if(calendar.calendarOAuth&&calendar.calendarReadApproved&&calendar.calendarId&&!calendar.calendarVerified){
      try{
        await verifySelectedCalendar(env,calendar);
        await setting(env,'calendarCheckedAt',new Date().toISOString());
        await setting(env,'calendarError',null);
      }catch(error){errors.push('Arbeitskalender: '+(error instanceof AppError?error.message:'Google nicht erreichbar.'));}
    }
    try{errors.push(...(await calendarSourcesBackground(env,new Date(now))).errors);}catch{errors.push('Zusätzliche Kalender konnten nicht abgeglichen werden.');}
    try{errors.push(...await chatBackground(env,now));}catch(error){errors.push('Kundenchat: '+error.message);}
    try{await retainRecentWhatsAppAttachments(env);}catch{errors.push('WhatsApp-Anhänge konnten nicht gesichert werden.');}
    try{await runMiraJob(env,'whatsappAudio');}catch{errors.push('WhatsApp-Sprachnotizen konnten nicht verarbeitet werden.');}
    try{await kiZentraleSchema(env);await kiZentraleLauf(env,now);}catch(error){errors.push('KI-Zentrale: '+error.message);}
    try{await collectProposals(env,now);}catch(error){errors.push('Mira-Vorschläge: '+error.message);}
    let result;try{result=await background(env);if(result.deliveryError)errors.push(result.deliveryError);}catch(error){errors.push('Fälligkeitsprüfung: '+error.message);result={ok:false};}
    try{await runMiraJob(env,'documents');}catch{errors.push('Automatische Dokumentzuordnung konnte nicht abgeschlossen werden.');}
    try{await cloudBackground(env,now);}catch{errors.push('Cloud-Suchindex konnte nicht aktualisiert werden.');}
    const deliveryError=errors.length?errors.join(' · '):null;await setting(env,'lastScheduledError',deliveryError);
    if(!deliveryError)await setting(env,'lastScheduledAt',new Date().toISOString());
    return {...result,ok:!deliveryError,deliveryError};
  }finally{await env.DB.prepare("DELETE FROM runtime_locks WHERE name='maintenance' AND owner=?").bind(lease).run();}
}


