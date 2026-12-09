import {need} from '../../src/domain.mjs';
import {getOrder} from '../../src/worker.mjs';
import {recordOperationIssue} from '../../src/record-compat.mjs';
import {hash} from '../qonto.mjs';

const tool='invoice.followup.prepare';
const correction=/^Korrekturentwurf:\s*(.{3,400})$/iu;
const supplement=/^Nachtragsentwurf:\s*([^\n:]{2,160}?) für (\d{1,7})(?:[,.](\d{1,2}))? (?:Euro|€)[.!?]?$/iu;
async function invoiceOrder(env,id,synthetic){
  const order=await getOrder(env,id);
  need(order.synthetic===synthetic&&!recordOperationIssue(order,'invoice'),'Auftrag ist in diesem Bereich nicht verfügbar.',404);
  need(order.invoice?.provider==='qonto'&&['unpaid','paid'].includes(order.invoice.status),'Nur zu einer ausgestellten Rechnung ist ein Entwurf möglich.',409);
  return order;
}
export async function previewMiraFollowup(env,text,id,synthetic){
  const s=supplement.exec(text),c=correction.exec(text);
  if(!s&&!c)return null;
  need(id,'Bitte zuerst den gewünschten Auftrag öffnen.');
  const order=await invoiceOrder(env,id,synthetic);
  const input={orderId:id,version:order.version,invoiceId:order.invoice.id,kind:s?'supplement':'correction',
    reason:c?.[1].trim()??'Zusatzleistung nach Absprache',...(s?{title:s[1].trim(),amountCents:Number(s[2])*100+Number((s[3]??'').padEnd(2,'0'))}:{})};
  return {tool,input,summary:(s?'Nachtragsentwurf':'Korrekturentwurf')+' zu '+order.invoice.number+
    ' vorbereiten. Es wird keine Rechnung ausgestellt, storniert oder versendet.',details:s?[input.title,new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(input.amountCents/100)]:[input.reason]};
}
export async function saveMiraFollowup(env,input,synthetic){
  const order=await invoiceOrder(env,input.orderId,synthetic);
  need(order.version===input.version&&order.invoice.id===input.invoiceId,'Die Originalrechnung oder der Auftrag wurde geändert.',409);
  need(!await env.DB.prepare("SELECT 1 FROM order_invoice_operations WHERE order_id=? AND status='open'").bind(order.id).first(),
    'Ein externer Rechnungsvorgang ist offen. Bitte zuerst abgleichen.',409);
  if(input.kind==='supplement')need(input.title&&input.amountCents>0&&input.amountCents<=100000000,'Zusatzposition ist ungültig.');
  const at=new Date().toISOString(),before=order.miraInvoiceFollowups??null;
  const draft={invoiceId:input.invoiceId,reason:input.reason,...(input.kind==='supplement'?{lines:[{title:input.title,amountCents:input.amountCents}],
    vatBasisPoints:order.invoice.vatBasisPoints,discountCents:0,terms:order.invoice.terms}:{})};
  const next={...order,miraInvoiceFollowups:{...before,[input.kind]:draft}};
  const audit=env.DB.prepare(`INSERT INTO mira_action_log SELECT ?,?,?,?,?,?,?,?,NULL WHERE changes()=1`)
    .bind(input.requestId,tool,order.id,Number(synthetic),order.version+1,JSON.stringify(before),hash(next.miraInvoiceFollowups),at);
  const [changed]=await env.DB.batch([
    env.DB.prepare(`UPDATE orders SET data=?,version=version+1,updated_at=?,actor='owner',action='Mira: Rechnungsfolgeentwurf gespeichert'
      WHERE id=? AND version=? AND synthetic=? AND NOT EXISTS(SELECT 1 FROM order_invoice_operations WHERE order_id=? AND status='open')`)
      .bind(JSON.stringify(next),at,order.id,order.version,Number(synthetic),order.id),
    audit
  ]);
  need(changed.meta.changes===1,'Entwurf oder Rechnungsvorgang wurde geändert. Bitte neu prüfen.',409);
  return {ok:true,actionId:input.requestId,orderId:order.id,reply:'Entwurf am Auftrag gespeichert. Keine Rechnung ausgestellt, storniert oder versendet.'};
}
export async function undoMiraFollowup(env,entry,synthetic){
  const order=await getOrder(env,entry.order_id);
  need(order.synthetic===synthetic&&!recordOperationIssue(order,'invoice'),'Auftrag ist in diesem Bereich nicht verfügbar.',404);
  if(entry.undone_at)return {ok:true,alreadyUndone:true,orderId:order.id};
  need(order.version===entry.resulting_version&&order.miraInvoiceFollowups&&hash(order.miraInvoiceFollowups)===entry.after_hash,'Entwurf wurde geändert. Rückgängig nicht möglich.',409);
  const before=JSON.parse(entry.before_state),next={...order},at=new Date().toISOString();
  if(before)next.miraInvoiceFollowups=before;
  else delete next.miraInvoiceFollowups;
  const [changed]=await env.DB.batch([
    env.DB.prepare(`UPDATE orders SET data=?,version=version+1,updated_at=?,actor='owner',action='Mira: Rechnungsfolgeentwurf rückgängig'
      WHERE id=? AND version=? AND synthetic=? AND NOT EXISTS(SELECT 1 FROM order_invoice_operations WHERE order_id=? AND status='open')`)
      .bind(JSON.stringify(next),at,order.id,order.version,Number(synthetic),order.id),
    env.DB.prepare('UPDATE mira_action_log SET undone_at=? WHERE id=? AND undone_at IS NULL AND changes()=1').bind(at,entry.id)
  ]);
  need(changed.meta.changes===1,'Entwurf oder Rechnungsvorgang wurde geändert. Rückgängig nicht möglich.',409);
  return {ok:true,orderId:order.id};
}
