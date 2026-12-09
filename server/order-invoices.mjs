import {randomUUID} from 'node:crypto';
import {AppError,need} from '../src/domain.mjs';
import {invoiceLineGross,invoiceTaxBreakdown,orderBalance} from '../src/order-billing.mjs';
import {getOrder,saveOrder} from '../src/worker.mjs';
import {assertRecordOperation} from '../src/record-compat.mjs';
import {inputFor} from './password-auth.mjs';
import {authResponse,digest} from './auth.mjs';
import {qontoAccess,qontoJSON,readQontoInvoice,qontoInvoicePayload,findQontoInvoiceByNumber,qontoRequest,limitedBytes,remoteInvoiceProblem,invoiceTermsProblem,invoiceSummary,invoiceLines,hash,uuid,berlinDay,QontoError} from './qonto.mjs';
import {invoiceDownload,pdfResponse} from './qonto-billing.mjs';

export async function orderInvoicesSchema(env){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS order_invoice_operations(
    id TEXT PRIMARY KEY,order_id TEXT NOT NULL,kind TEXT NOT NULL,org_id TEXT NOT NULL,marker TEXT NOT NULL,snapshot TEXT NOT NULL,
    status TEXT NOT NULL,lease INTEGER NOT NULL,created_at TEXT NOT NULL,UNIQUE(org_id,marker))`).run();
}
function approvedLines(input){
  need(Array.isArray(input.lines)&&input.lines.length>0&&input.lines.length<=100,'Bitte Zusatzpositionen ergänzen.');
  const lines=input.lines.map(line=>{
    need(line&&typeof line.title==='string'&&line.title.trim().length>0&&line.title.trim().length<=180,
      'Jede Position benötigt einen Titel.');
    need(line.description==null||typeof line.description==='string'&&line.description.length<=2000,'Positionsbeschreibung ist ungültig.');
    const extended=line.quantityMilli!=null||line.unitGrossCents!=null||line.adjustmentCents!=null;
    let amount=line.amountCents;
    if(extended){try{amount=invoiceLineGross(line);}catch(error){throw new AppError(error.message);}}
    need(Number.isSafeInteger(amount)&&amount>=0&&amount<=100000000,'Positionsbetrag ist ungültig.');
    return {title:line.title.trim(),description:line.description?.trim()??'',amountCents:amount,
      ...(extended?{quantityMilli:line.quantityMilli,unitGrossCents:line.unitGrossCents,adjustmentCents:line.adjustmentCents??0}:{}),
      ...(line.vatBasisPoints!=null?{vatBasisPoints:line.vatBasisPoints}:{})};
  });
  const vatBasisPoints=input.vatBasisPoints??lines.find(line=>line.vatBasisPoints!=null)?.vatBasisPoints??1900;
  need([0,700,1900].includes(vatBasisPoints),'Bitte einen gültigen Umsatzsteuersatz auswählen.');
  const discountCents=input.discountCents??0;
  let totals;try{totals=invoiceTaxBreakdown(lines,discountCents,vatBasisPoints);}catch(error){throw new AppError(error.message);}
  const reason=typeof input.reason==='string'?input.reason.trim():'';
  need(reason.length>=3&&reason.length<=500,'Bitte den Grund und die Kundenvereinbarung angeben.');
  const {paymentTermDays=7,paymentMethod='Überweisung',note=''}=input.terms??{};
  need(Number.isInteger(paymentTermDays)&&paymentTermDays>=0&&paymentTermDays<=90&&['Überweisung','Bar','Karte','PayPal'].includes(paymentMethod)&&typeof note==='string'&&note.length<=240,'Zahlungsangaben sind ungültig.');
  return {...totals,lines,discountCents,vatBasisPoints,reason,terms:{paymentTermDays,paymentMethod,note}};
}

async function claim(env,config,order,id,kind,snapshot){
  const read=()=>env.DB.prepare('SELECT * FROM order_invoice_operations WHERE id=?').bind(id).first();
  const data=JSON.stringify(snapshot);
  let row=await read();
  if(!row){
    need(!await env.DB.prepare("SELECT 1 FROM order_invoice_operations WHERE order_id=? AND status='open'").bind(order.id).first(),
      'Ein früherer Rechnungsvorgang ist noch offen. Bitte zuerst mit denselben Angaben wiederholen.',409);
    const count=(await env.DB.prepare('SELECT COUNT(*) n FROM order_invoice_operations WHERE order_id=? AND kind=?').bind(order.id,kind).first()).n;
    const marker=kind==='supplement'?order.wg+'-N'+(count+1):order.invoice.number+'-S';
    await env.DB.prepare("INSERT OR IGNORE INTO order_invoice_operations SELECT ?,?,?,?,?,?,'open',0,? WHERE NOT EXISTS(SELECT 1 FROM order_invoice_operations WHERE order_id=? AND status='open')")
      .bind(id,order.id,kind,config.qontoOrganizationId,marker,data,new Date().toISOString(),order.id).run();
    row=await read();
  }
  need(row&&row.order_id===order.id&&row.org_id===config.qontoOrganizationId&&row.kind===kind&&row.snapshot===data,'Vorgang wurde mit anderen Angaben reserviert.',409);
  if(row.status==='done')return row;
  const lease=Date.now()+10*60000;
  const locked=await env.DB.prepare("UPDATE order_invoice_operations SET lease=? WHERE id=? AND status='open' AND lease<=?").bind(lease,id,Date.now()).run();
  need(locked.meta.changes===1,'Dieser Vorgang läuft bereits.',409);
  return {...row,lease};
}

async function guard(env,original,config){
  const current=await qontoAccess(env),latest=await getOrder(env,original.id);
  assertRecordOperation(latest,'invoice');
  need(latest.version===original.version&&current.qontoOrganizationId===config.qontoOrganizationId&&current.qontoLogin===config.qontoLogin&&current.qontoKey===config.qontoKey,
    'Auftrag oder Qonto-Verbindung wurde geändert. Bitte Rechnungsvorgang abgleichen.',409);
}
async function statusDone(env,id){
  await env.DB.prepare("UPDATE order_invoice_operations SET status='done',lease=0 WHERE id=?").bind(id).run();
}
export async function issueSupplement(env,order,input){
  assertRecordOperation(order,'invoice');
  need(order.invoice?.provider==='qonto'&&['unpaid','paid'].includes(order.invoice.status)&&!order.synthetic,'Nur zu einer ausgestellten Qonto-Rechnung ist ein Nachtrag möglich.',409);
  const draft=approvedLines(input);
  const prior=order.supplementaryInvoices?.find(inv=>inv.operationId===input.requestId);
  if(prior){
    need(prior.draftHash===hash(draft),'Diese Anfrage wurde mit anderem Inhalt verwendet.',409);
    await statusDone(env,input.requestId);return {ok:true,invoice:prior};
  }
  need(input.version===order.version,'Auftragsstand wurde geändert. Bitte Entwurf erneut prüfen.',409);
  const config=await qontoAccess(env);
  need(config.numberAudit===true&&config.qontoAccounts?.some(account=>account.iban===config.qontoIban),'Rechnungsnummern und Qonto-Zahlungskonto zuerst prüfen.',409);
  const parent=await readQontoInvoice(config,order.invoice.id);
  need(!remoteInvoiceProblem(parent,order)&&['paid','unpaid'].includes(parent.status)&&uuid(parent.client?.id)&&parent.client.id===order.invoice.clientId,
    'Ausgangsrechnung oder Rechnungskunde konnte nicht bestätigt werden.',409);
  const row=await claim(env,config,order,input.requestId,'supplement',{mainId:order.invoice.id,draft});
  need(row.status==='open','Abgeschlossener Vorgang kann nicht erneut ausgestellt werden.',409);
  const {payments:_paid,...base}=order,offer={lines:draft.lines,totalCents:draft.totalCents,services:''};
  const lane={...base,payments:[],offer,invoiceDraft:{...draft,offerHash:hash(offer)}};
  const invoiceInput={mode:'invoice',reviewed:true,vatBasisPoints:draft.vatBasisPoints};
  const payload=qontoInvoicePayload(lane,invoiceInput,parent.client.id,config.qontoIban,row.created_at,6,row.marker);
  payload.header=('Nachtragsrechnung zur Rechnung '+order.invoice.number+' · '+payload.header).slice(0,600);
  try{
    let remote=await findQontoInvoiceByNumber(config,row.marker,row.created_at);
    if(!remote){
      try{remote=(await qontoJSON(config,'/v2/client_invoices',{method:'POST',body:JSON.stringify(payload),beforeSend:()=>guard(env,order,config)})).client_invoice;}
      catch(error){if(!(error instanceof QontoError)||error.providerStatus!==409)throw error;remote=await findQontoInvoiceByNumber(config,row.marker,row.created_at);}
    }
    const agree=inv=>inv?.client?.id===parent.client.id&&!remoteInvoiceProblem(inv,lane,parent.client.id,row.marker,draft.totalCents)&&
      !invoiceTermsProblem(inv,payload,'invoice',true)&&String(inv.header??'').trim()===payload.header.trim();
    need(agree(remote),'Qonto-Nachtrag stimmt nicht mit der freigegebenen Vorschau überein.',409);
    if(remote.status==='draft'){
      const id=remote.id;
      remote=(await qontoJSON(config,'/v2/client_invoices/'+id+'/finalize',{method:'POST',beforeSend:()=>guard(env,order,config)})).client_invoice;
      need(remote?.id===id&&agree(remote),'Ausgestellter Qonto-Nachtrag weicht von der Vorschau ab.',409);
    }
    need(['unpaid','paid'].includes(remote.status),'Nachtrag wurde nicht ausgestellt.',409);
    await guard(env,order,config);
    const invoice={...invoiceSummary(remote),relatedInvoiceId:parent.id,relatedInvoiceNumber:order.invoice.number,operationId:row.id,
      draftHash:hash(draft),kind:'supplement',mode:'invoice',clientId:parent.client.id,terms:draft.terms,vatBasisPoints:draft.vatBasisPoints,
      lines:invoiceLines(lane,draft.vatBasisPoints),changeReason:draft.reason};
    const updated={...order,supplementaryInvoices:[...(order.supplementaryInvoices??[]),invoice]};
    if(updated.miraInvoiceFollowups?.supplement?.invoiceId===parent.id){
      updated.miraInvoiceFollowups={...updated.miraInvoiceFollowups};
      delete updated.miraInvoiceFollowups.supplement;
    }
    if(updated.status==='Bezahlt'&&!orderBalance(updated).settled){updated.status='Erledigt';updated.paidManually=false;}
    await saveOrder(env,updated,order.version,'Nachtragsrechnung '+invoice.number+' ausgestellt','provider');
    await statusDone(env,row.id);return {ok:true,invoice};
  }finally{await env.DB.prepare("UPDATE order_invoice_operations SET lease=0 WHERE id=? AND lease=?").bind(row.id,row.lease).run();}
}

async function findCreditNote(config,marker,createdAt){
  const found=[];let total=null,seen=0;
  const from=new Date(Date.parse(createdAt)-86400000).toISOString();
  for(let page=1;page<=30;page++){
    const query=new URLSearchParams({page:String(page),per_page:'100','filter[created_at_from]':from});
    const result=await qontoJSON(config,'/v2/credit_notes?'+query);
    const rows=result.credit_notes,meta=result.meta;
    need(Array.isArray(rows)&&meta?.current_page===page&&Number.isSafeInteger(meta.total_count)&&
      Number.isSafeInteger(meta.total_pages)&&(total===null||meta.total_count===total),'Qonto-Stornobelege sind nicht vollständig.',502);
    total=meta.total_count;seen+=rows.length;found.push(...rows.filter(note=>note.number===marker));
    if(page>=Math.max(1,meta.total_pages)){
      need(seen===total&&found.length<=1,'Qonto-Stornobeleg ist nicht eindeutig.',409);
      return found[0]??null;
    }
  }
  throw new AppError('Zu viele Stornobelege für einen sicheren Abgleich.',409);
}

export async function correctInvoice(env,order,input){
  assertRecordOperation(order,'invoice');
  const main=order.invoice;
  if(main?.creditNote?.operationId===input.requestId){await statusDone(env,input.requestId);return {ok:true,creditNote:main.creditNote};}
  need(main?.provider==='qonto'&&['unpaid','paid'].includes(main.status)&&!order.synthetic&&order.offer&&
    input.version===order.version&&input.invoiceNumber===main.number,'Die ursprüngliche Rechnung muss ausdrücklich bestätigt werden.',409);
  const reason=typeof input.reason==='string'?input.reason.trim():'';
  need(reason.length>=3&&reason.length<=500,'Bitte den Stornogrund angeben.');
  const preceding=Array.isArray(main.lines)?main.lines:null;
  need(preceding?.length,'Für diesen Altbeleg fehlt der unveränderliche Positionsstand. Bitte vor Korrektur abgleichen.',409);
  const discountCents=-preceding.filter(item=>item.amountCents<0).reduce((sum,item)=>sum+item.amountCents,0);
  const draft=approvedLines({lines:preceding.filter(item=>item.amountCents>=0),discountCents,terms:main.terms,vatBasisPoints:main.vatBasisPoints,reason});
  need(draft.totalCents===main.totalCents,'Ausgangspositionen stimmen nicht mit der gespeicherten Rechnung überein.',409);
  const config=await qontoAccess(env),remote=await readQontoInvoice(config,main.id);
  need(!remoteInvoiceProblem(remote,order)&&Array.isArray(remote.items)&&remote.items.length&&
    !remote.welfare_fund&&!remote.withholding_tax&&(!remote.stamp_duty_amount||/^(?:0|0\.0+)$/.test(String(remote.stamp_duty_amount))),'Qonto-Original kann nicht sicher vollständig storniert werden.',409);
  const items=remote.items.map(item=>{
    const quantity=String(item.quantity),value=String(item.unit_price?.value),rate=String(item.vat_rate);
    need(/^\d+(?:\.\d+)?$/.test(quantity)&&+quantity>0&&/^-?\d+(?:\.\d+)?$/.test(value)&&item.unit_price?.currency==='EUR'&&/^\d+(?:\.\d+)?$/.test(rate),
      'Qonto-Originalpositionen sind nicht eindeutig.',409);
    return {title:item.title,quantity:'-'+quantity,unit_price:{value,currency:'EUR'},vat_rate:rate,
      ...(item.description?{description:item.description}:{}),...(item.vat_exemption_reason?{vat_exemption_reason:item.vat_exemption_reason}:{}),
      ...(item.discount?{discount:item.discount}:{})};
  });
  const row=await claim(env,config,order,input.requestId,'correction',{mainId:main.id,reason,draft});
  need(row.status==='open','Storno wurde bereits abgeschlossen.',409);
  try{
    let note=await findCreditNote(config,row.marker,row.created_at);
    if(!note){
      need(remote.status==='paid'||remote.status==='unpaid','Qonto-Rechnung ist nicht mehr stornierbar. Kein weiterer Beleg wird erzeugt.',409);
      const payload={invoice_id:main.id,issue_date:berlinDay(row.created_at),reason,currency:'EUR',number:row.marker,items,
        ...(remote.discount?{discount:remote.discount}:{})};
      try{note=(await qontoJSON(config,'/v2/credit_notes',{method:'POST',body:JSON.stringify(payload),beforeSend:()=>guard(env,order,config)})).credit_note;}
      catch(error){if(!(error instanceof QontoError)||error.providerStatus!==409)throw error;note=await findCreditNote(config,row.marker,row.created_at);}
    }
    need(uuid(note?.id)&&note.number===row.marker&&note.invoice_id===main.id&&note.currency==='EUR'&&note.total_amount_cents===-main.totalCents,
      'Qonto hat keinen eindeutigen vollständigen Stornobeleg bestätigt. Bitte prüfen.',409);
    const canceled=await readQontoInvoice(config,main.id);
    need(canceled.status==='canceled'&&!remoteInvoiceProblem(canceled,order),'Qonto hat die Stornierung noch nicht bestätigt.',409);
    await guard(env,order,config);
    const creditNote={id:note.id,number:note.number,invoiceId:main.id,invoiceNumber:main.number,operationId:row.id,totalCents:note.total_amount_cents,issueDate:note.issue_date??berlinDay(row.created_at),reason};
    const updated={...order,invoice:{...main,originalStatus:main.status,status:'canceled',canceledAt:new Date().toISOString(),creditNote},
      payments:(order.payments??[]).map(payment=>payment.invoiceId?payment:{...payment,invoiceId:main.id}),
      ...(order.invoiceDraft?{invoiceDraftHistory:[...(order.invoiceDraftHistory??[]),{...order.invoiceDraft,replacedAt:new Date().toISOString()}]}:{}),
      invoiceDraft:{...draft,offerHash:hash(order.offer),createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()},paidManually:false,
      ...(order.status==='Bezahlt'?{status:'Erledigt'}:{})};
    delete updated.miraInvoiceFollowups;
    const check="EXISTS(SELECT 1 FROM orders WHERE id=? AND version=? AND json_extract(data,'$.invoice.creditNote.operationId')=?)";
    const args=[order.id,order.version+1,row.id];
    await saveOrder(env,updated,order.version,'Stornobeleg '+note.number+' und Korrekturentwurf gespeichert','provider',[
      env.DB.prepare('UPDATE invoice_tokens SET revoked=1 WHERE order_id=? AND '+check).bind(order.id,...args),
      env.DB.prepare("UPDATE jobs SET state='cancelled',detail='Stornorechnung erstellt' WHERE order_id=? AND kind LIKE 'invoice-%' AND state IN ('queued','failed','unknown') AND "+check).bind(order.id,...args)
    ]);
    await statusDone(env,row.id);return {ok:true,creditNote};
  }finally{await env.DB.prepare("UPDATE order_invoice_operations SET lease=0 WHERE id=? AND lease=?").bind(row.id,row.lease).run();}
}

export async function downloadCreditNote(env,order,note){
  need(note&&uuid(note.id),'Stornobeleg nicht gefunden.',404);
  const filename=note.number.replace(/[^a-zA-Z0-9_.-]/g,'_')+'-Storno.pdf';
  const stored=await env.DB.prepare("SELECT a.id,a.hash FROM invoice_document_history h JOIN assets a ON a.id=h.asset_id WHERE h.order_id=? AND h.invoice_id=?").bind(order.id,note.id).first();
  if(stored){
    const file=await env.BUCKET.get(stored.id);
    need(file&&digest(file.body)===stored.hash,'Gespeicherter Stornobeleg ist unvollständig.',409);
    return pdfResponse({bytes:file.body,filename});
  }
  const config=await qontoAccess(env);
  const response=await qontoRequest(config,'/v2/credit_notes/'+note.id+'/file',{headers:{Accept:'application/pdf'}});
  need(response.ok,'Qonto-Stornobeleg ist noch nicht abrufbar.',409);
  const bytes=await limitedBytes(response,15*1024*1024,'Qonto-Stornobeleg');
  need(bytes.subarray(0,5).toString()==='%PDF-','Qonto-Stornobeleg ist kein PDF.',502);
  const asset=randomUUID(),at=new Date().toISOString();
  await env.BUCKET.put(asset,bytes,{httpMetadata:{contentType:'application/pdf'}});
  try{
    const result=await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO invoice_document_history VALUES(?,?,?,?)').bind(order.id,note.id,asset,at),
      env.DB.prepare("INSERT INTO assets SELECT ?,?,'invoice','application/pdf',?,?,? WHERE EXISTS(SELECT 1 FROM invoice_document_history WHERE order_id=? AND invoice_id=? AND asset_id=?)")
        .bind(asset,order.id,digest(bytes),bytes.length,at,order.id,note.id,asset)
    ]);
    if(!result[0].meta.changes){await env.BUCKET.delete(asset);return downloadCreditNote(env,order,note);}
  }catch(error){await env.BUCKET.delete(asset).catch(()=>{});throw error;}
  return pdfResponse({bytes,filename});
}

export async function handleOrderInvoices(env,request,isOwner){
  need(isOwner,'Nur für den Betreiber.',403);
  const url=new URL(request.url),match=url.pathname.match(/^\/api\/order-invoices\/([a-f0-9-]{36})(?:\/([a-f0-9-]{36})\/pdf)?$/i);
  need(match,'Rechnungsfunktion nicht gefunden.',404);
  const order=await getOrder(env,match[1]);
  if(request.method==='GET'&&match[2]){
    const notes=[order.invoice,...(order.invoiceHistory??[])].map(item=>item?.creditNote).filter(Boolean);
    const note=notes.find(item=>item.id===match[2]);
    if(note)return downloadCreditNote(env,order,note);
    const invoice=[...(order.supplementaryInvoices??[]),...(order.invoiceHistory??[])].find(record=>record.id===match[2]);
    need(invoice,'Rechnung nicht gefunden.',404);return invoiceDownload(env,{...order,invoice},invoice.id);
  }
  if(request.method==='GET'){
    const pending=await env.DB.prepare("SELECT id,kind,snapshot FROM order_invoice_operations WHERE order_id=? AND status='open'").bind(order.id).first();
    return authResponse({pending:pending?{id:pending.id,kind:pending.kind,...JSON.parse(pending.snapshot)}:null});
  }
  need(!match[2]&&request.method==='POST','Methode nicht erlaubt.',405);
  const input=await inputFor(env,request,240000);
  need(input.confirmed===true&&uuid(input.requestId),'Bitte den Rechnungsentwurf ausdrücklich bestätigen.');
  if(input.kind==='correction')return authResponse(await correctInvoice(env,order,input));
  if(input.kind==='supplement')return authResponse(await issueSupplement(env,order,input));
  throw new AppError('Rechnungsfunktion nicht gefunden.',404);
}
