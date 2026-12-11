import {shortSummary} from './guardrails.mjs';
import {getOrder} from '../../src/worker.mjs';
import {need} from '../../src/domain.mjs';
import {runMiraTool} from './tool-registry.mjs';
import {recordOperationIssue} from '../../src/record-compat.mjs';
import {billedTotalCents} from '../../src/order-billing.mjs';

// Matches only a bounded status intent. Do not treat quoted text, mixed
// requests or a command with additional instructions as a local action.
const currentStatus=/^(?:bitte )?(?:status|auftragsstatus|wie ist der status)(?: bitte)?[.!?]?$/iu;
const explicitStatus=/^(?:bitte )?(?:status|auftragsstatus) (?:von |für )?(WG-\d{6,12})(?: bitte)?[.!?]?$/iu;
// Delimit the name explicitly so it cannot be folded into the service title.
const appendInvoice=/^(?:bitte )?füg(?:e)? (?:bei|zu) (?:der|die)(?: geöffneten?| aktuellen?)? rechnung(?: von ([\p{L}\p{M}\d -]{2,100}?)(?:,\s*| (?:spontan(?: noch)?|noch) )| (?:spontan )?(?:noch )?)([\p{L}\p{M}\d][^\n;]{0,160}?) für (\d{1,7})(?:[,.](\d{1,2}))? (?:euro|€) hinzu[.!]?$/iu;

async function previewInvoiceLine(env,match,orderId,synthetic){
  const [,customer,title,whole,fraction='']=match,amountCents=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  const fold=sql=>`replace(replace(replace(lower(${sql}),'Ä','ä'),'Ö','ö'),'Ü','ü')`;
  const customerName=customer?.trim();
  const rows=(await env.DB.prepare(`SELECT id,wg,version,data FROM orders WHERE synthetic=?
    AND json_extract(data,'$.trash.deletedAt') IS NULL
    AND COALESCE(json_extract(data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized')
    AND json_extract(data,'$.offer.totalCents') IS NOT NULL
    AND (json_extract(data,'$.invoice') IS NULL OR (json_extract(data,'$.invoice.provider')='qonto' AND json_extract(data,'$.invoice.status')='canceled'))
    AND (CASE WHEN ?='' THEN id=? ELSE instr(' '||${fold("json_extract(data,'$.source.name')")}||' ',' '||?||' ')>0 END)
    LIMIT 12`).bind(Number(synthetic),customerName??'',orderId,customerName?.toLowerCase()??'').all()).results
    .map(row=>({...JSON.parse(row.data),id:row.id,wg:row.wg,version:row.version})).filter(order=>!recordOperationIssue(order,'invoice'));
  const order=rows.length===1?rows[0]:customerName?undefined:rows.find(item=>item.id===orderId);
  const total=order&&billedTotalCents(order);
  if(!order||!Number.isSafeInteger(total)||!amountCents||total+amountCents>100000000){
    const question=rows.length>1?'Mehrere Aufträge passen. Öffne den gewünschten Auftrag und nenne keinen Kundennamen.':'Kein passender bearbeitbarer Rechnungsentwurf gefunden. Bitte den Auftrag und den Betrag prüfen.';
    return {action:'unclear',question};
  }
  const money=value=>new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(value/100);
  return {action:'invoice_draft_line',invoiceDraft:{orderId:order.id,version:order.version,title:title.trim(),amountCents},
    reply:order.wg+' · '+title.trim()+' für '+money(amountCents)+'. Neuer Entwurfsbetrag: '+money(total+amountCents)+'. Es wird nichts ausgestellt oder versendet.'};
}

const supplementLine=/^Nachtrag:\s*([^\n:]{2,160}?) für (\d{1,7})(?:[,.](\d{1,2}))? (?:Euro|€)[.!?]?$/iu;
export async function previewMiraSupplement(env,command,orderId,synthetic){
  const match=supplementLine.exec(command);
  if(!match)return null;
  need(!synthetic,'Ausgestellte Nachträge sind im Testbereich nicht verfügbar.',409);
  need(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(orderId??''),'Bitte zuerst den gewünschten Auftrag öffnen.');
  const order=await getOrder(env,orderId);
  need(!order.synthetic&&!recordOperationIssue(order,'invoice')&&order.invoice?.provider==='qonto'&&['paid','unpaid'].includes(order.invoice.status),
    'Für diesen Auftrag ist keine Ausgangsrechnung für einen Nachtrag verfügbar.',409);
  const title=match[1].trim(),amountCents=Number(match[2])*100+Number((match[3]??'').padEnd(2,'0'));
  need(amountCents>0&&amountCents<=100000000,'Betrag des Nachtrags ist ungültig.');
  const price=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(amountCents/100);
  return {input:{orderId:order.id,version:order.version,title,amountCents},
    summary:order.invoice.number+' · '+title+' · '+price+' brutto. Erst nach Freigabe wird ein separater Nachtrag ausgestellt. Das Original bleibt unverändert. Es wird keine E-Mail versendet.'};
}

export async function localMiraPlan(env,command,orderId,synthetic){
  const query=/^(Postfach|Cloud|WhatsApp) durchsuchen:\s*(.{2,160})$/iu.exec(command);
  const accounting=/^Monatsabschluss (20[0-9]{2}-(?:0[1-9]|1[0-2]))[.!?]?$/iu.exec(command);
  if(query||accounting){
    const type=accounting?'finance.month.status':({cloud:'cloud.search',whatsapp:'whatsapp.search',postfach:'mail.search'})[query[1].toLowerCase()];
    const result=await runMiraTool(env,type,accounting?{month:accounting[1]}:{query:query[2]}, {role:'owner',synthetic});
    return {ok:true,local:true,plan:{action:'tool_summary',reply:shortSummary(result.reply),question:''},items:result.items??[],candidates:[],notice:''};
  }
  const calendar=/^Kalender prüfen: (20[0-9]{2}-[0-9]{2}-[0-9]{2})$/iu.exec(command);
  if(calendar){
    const result=await runMiraTool(env,'calendar.day.inspect',{day:calendar[1]}, {role:'owner',synthetic});
    return {ok:true,local:true,plan:{action:'tool_summary',reply:shortSummary(result.reply),question:''},candidates:[],notice:''};
  }
  const line=appendInvoice.exec(command);
  if(line){
    const {invoiceDraft,...result}=await previewInvoiceLine(env,line,orderId,synthetic);
    return {ok:true,local:true,plan:{customer:'',subject:'',message:'',view:'',reply:'',question:'',...result},invoiceDraft,candidates:[],notice:''};
  }
  const explicit=explicitStatus.exec(command);
  if(!explicit&&!currentStatus.test(command))return null;
  const result=await runMiraTool(env,'order.status',explicit?{number:explicit[1].toUpperCase()}:{id:orderId}, {role:'owner',synthetic});
  return {ok:true,local:true,plan:{action:'order_status',customer:'',subject:'',message:'',view:'',reply:shortSummary(result.reply),question:''},candidates:[],notice:'',...result};
}

export async function previewMiraNativeAction(env,transcript,orderId,synthetic){
  const staged=await previewMiraApproval(env,transcript,orderId,synthetic);
  if(staged)return staged;

  const mail=/^(?:sende )?e-mail an ([^\s,;]+@[^\s,;]+?)[,; ]+betreff\s*:\s*([^\n;]{1,200})[;\n]+\s*text\s*:\s*(.{1,1800})$/iu.exec(transcript);
  const wa=/^(?:sende )?whatsapp an (\+?[0-9]{6,30})\s*:\s*(.{1,1800})$/iu.exec(transcript);
  if(!mail&&!wa)return null;
  need(!synthetic,'Im Testbereich werden keine Nachrichten gesendet.',409);
  const {previewMiraMessage}=await import('./tool-registry.mjs');
  if(mail)return previewMiraMessage('mail.send',{to:mail[1],subject:mail[2].trim(),text:mail[3].trim()});
  const phone=wa[1].replace(/^\+/,'');
  const message=await env.DB.prepare(`SELECT id,conversation_key FROM whatsapp_messages WHERE synthetic=0 AND inbox_incoming=1
    AND conversation_key IN (?,?) AND message_type!='reaction' ORDER BY sent_at DESC,received_at DESC,id LIMIT 1`).bind(phone,'+'+phone).first();
  need(message,'Keine WhatsApp-Unterhaltung für diese Nummer gefunden.',404);
  return previewMiraMessage('whatsapp.send',{conversationKey:message.conversation_key,sourceMessageId:message.id,body:wa[2].trim()});
}

export async function previewMiraApproval(env,command,orderId,synthetic){
  if(/^(Beleg-Jäger starten|Lieferantenentwürfe vorbereiten)[.!]?$/iu.test(command)){
    need(!synthetic,'Der Belegabgleich gehört zum Betriebsbereich.',409);
    const hunt=command.toLowerCase().startsWith('beleg');
    return {tool:hunt?'receipt.hunt':'supplier.prepare',input:{},summary:hunt?'Fehlende Belege suchen und eindeutige Treffer an Qonto übergeben.':'Offene Lieferantenbelege als Entwürfe vorbereiten.'};
  }
  const business=await (await import('./business-writes.mjs')).previewMiraBusinessWrite(env,command,orderId,synthetic);
  if(business)return business;
  const draft=await (await import('./draft-actions.mjs')).previewDraftAction(env,command,synthetic);
  if(draft)return draft;
  const supplement=await previewMiraSupplement(env,command,orderId,synthetic);
  if(supplement)return {...supplement,tool:'invoice.supplement.issue'};
  const answer=/^Kanzlei beantworten: ([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}),\s*(.{1,1800})$/iu.exec(command);
  if(answer){
    need(!synthetic,'Testbereich kann keine echten Kanzlei-Rückfragen beantworten.',409);
    return (await import('../advisor-finance.mjs')).previewMiraAdvisorAnswer(env,answer[1].toLowerCase(),answer[2]);
  }
  const notice=await (await import('./customer-notices.mjs')).previewMiraCustomerNotice(env,command,orderId,synthetic);
  if(notice)return notice;
  const followup=await (await import('./invoice-followups.mjs')).previewMiraFollowup(env,command,orderId,synthetic);
  if(followup)return followup;
  const qonto=await (await import('./qonto-drafts.mjs')).previewMiraQontoDraft(env,command,orderId,synthetic);
  if(qonto)return qonto;
  const invoice=await (await import('./invoice-issue.mjs')).previewMiraInvoice(env,command,orderId,synthetic);
  return invoice??await (await import('./calendar.mjs')).previewMiraCalendar(env,command,orderId,synthetic);
}

// Read-only summaries. Do not send search results, original records or attachment contents.
export async function nativePanelSummary(env,command,context){
  if(!/^(?:(?:Postfach|Cloud|WhatsApp) durchsuchen:\s*.{2,160}|Kalender prüfen: 20\d{2}-\d{2}-\d{2}|Monatsabschluss 20\d{2}-\d{2}[.!]?)$/iu.test(command))return null;
  if(!context.panelSpeech)return {reply:'Für diese Panel-Auskunft kannst du im Mira-Fenster die Sprachausgabe von Panel-Antworten freigeben.'};
  const result=await localMiraPlan(env,command,context.orderId,context.synthetic);
  return result?.plan.action==='tool_summary'?{reply:result.plan.reply}:null;
}
