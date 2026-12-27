import {need} from '../../src/domain.mjs';
import {getOrder} from '../../src/worker.mjs';
import {assertRecordOperation} from '../../src/record-compat.mjs';
import {eligibleForInvoice,invoiceLines,qontoInventory,berlinDay} from '../qonto.mjs';
import {qontoInvoice} from '../qonto-billing.mjs';
import {abschlussOffen} from '../../src/order-billing.mjs';

const syntax=/^Rechnung ausstellen: (0|7|19) (?:Prozent|%), (ohne E-Mail|mit E-Mail)[.!]?$/iu;
const euro=cents=>new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(cents/100);
export async function previewMiraInvoice(env,command,id,synthetic){
  const match=syntax.exec(command);
  if(!match)return null;
  need(!synthetic,'Testaufträge erzeugen keine echten Rechnungen.',409);
  need(id,'Bitte zuerst den gewünschten Auftrag öffnen.');
  const order=await getOrder(env,id);
  assertRecordOperation(order,'invoice');
  need(!order.invoice||order.invoice.provider==='qonto'&&order.invoice.status==='canceled','Die Rechnung ist bereits festgeschrieben.',409);
  const vatBasisPoints=Number(match[1])*100,sendMail=match[2].toLowerCase()==='mit e-mail';
  eligibleForInvoice(order,{mode:'invoice',reviewed:true,vatBasisPoints});
  const inventory=await qontoInventory(env,order);
  const candidates=inventory.clients.filter(client=>client.complete&&inventory.customerEmail&&client.email===inventory.customerEmail);
  need(inventory.clients.length===1&&candidates.length===1,'Bitte einen eindeutigen, vollständigen Qonto-Rechnungskunden im Abrechnungsdialog prüfen.',409);
  need(inventory.iban&&inventory.accounts.some(account=>account.iban===inventory.iban),'Bitte ein geprüftes Qonto-Zahlungskonto hinterlegen.',409);
  need(!sendMail||inventory.mailReady,'Rechnungsversand ist nicht freigegeben.',409);
  const client=candidates[0],lines=invoiceLines(order,vatBasisPoints),total=lines.reduce((sum,line)=>sum+line.amountCents,0);
  const offen=abschlussOffen(order).map(point=>point.text);
  return {tool:'invoice.regular.issue',input:{orderId:id,version:order.version,vatBasisPoints,sendMail,clientId:client.id,
    clientReviewHash:client.reviewHash,draftReviewHash:inventory.draftReviewHash??'',issueDate:inventory.issueDate,expectedIban:inventory.iban},
    summary:'Rechnung '+inventory.number+' über '+euro(total)+' brutto. '+lines.length+
      ' Positionen. Zahlungsziel '+inventory.dueDate+'. '+(offen.length?'Abschluss-Check offen: '+offen.join(' · ')+'. ':'')+(sendMail?'Ausstellen und an die hinterlegte E-Mail-Adresse senden.':'Ausstellen, ohne E-Mail zu senden.'),
    details:[client.name,client.billing_address.street_address,client.billing_address.zip_code+' '+client.billing_address.city,
      ...(sendMail?[inventory.customerEmail]:[]),...lines.map(line=>line.title+' · '+euro(line.amountCents)+' brutto · '+((line.vatBasisPoints??vatBasisPoints)/100)+' % USt.')]};
}
export async function issueMiraInvoice(env,input){
  const order=await getOrder(env,input.orderId);
  need(order.version===input.version,'Der Rechnungsstand wurde seit der Mira-Vorschau geändert.',409);
  need(berlinDay()===input.issueDate,'Rechnungsdatum wurde geändert.',409);
  // Offene Punkte standen in der Vorschau; die unveränderte Version belegt denselben Stand.
  const result=await qontoInvoice(env,order,{mode:'invoice',reviewed:true,vatBasisPoints:input.vatBasisPoints,offenBestaetigt:abschlussOffen(order).map(point=>point.id),
    sendMail:input.sendMail,clientId:input.clientId,clientReviewHash:input.clientReviewHash,draftReviewHash:input.draftReviewHash||null},{expectedIban:input.expectedIban});
  return {ok:true,orderId:order.id,number:result.order.invoice.number,reply:'Rechnung '+result.order.invoice.number+' ausgestellt. '+
    (input.sendMail?(result.delivery?.message??'Versandstatus bitte am Auftrag prüfen.'):'Es wurde keine E-Mail versendet.')};
}
