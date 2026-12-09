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

export async function localMiraPlan(env,command,orderId,synthetic){
  const query=/^(Postfach|Cloud) durchsuchen:\s*(.{2,160})$/iu.exec(command);
  const accounting=/^Monatsabschluss (20[0-9]{2}-(?:0[1-9]|1[0-2]))[.!?]?$/iu.exec(command);
  if(query||accounting){
    const type=accounting?'finance.month.status':query[1].toLowerCase()==='cloud'?'cloud.search':'mail.search';
    const result=await runMiraTool(env,type,accounting?{month:accounting[1]}:{query:query[2]}, {role:'owner',synthetic});
    return {ok:true,local:true,plan:{action:'tool_summary',reply:result.reply,question:''},items:result.items??[],candidates:[],notice:''};
  }
  const line=appendInvoice.exec(command);
  if(line){
    const {invoiceDraft,...result}=await previewInvoiceLine(env,line,orderId,synthetic);
    return {ok:true,local:true,plan:{customer:'',subject:'',message:'',view:'',reply:'',question:'',...result},invoiceDraft,candidates:[],notice:''};
  }
  const explicit=explicitStatus.exec(command);
  if(!explicit&&!currentStatus.test(command))return null;
  const result=await runMiraTool(env,'order.status',explicit?{number:explicit[1].toUpperCase()}:{id:orderId}, {role:'owner',synthetic});
  return {ok:true,local:true,plan:{action:'order_status',customer:'',subject:'',message:'',view:'',reply:result.reply,question:''},candidates:[],notice:'',...result};
}
