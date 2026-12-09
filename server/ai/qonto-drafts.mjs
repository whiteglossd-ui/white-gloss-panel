import {need} from '../../src/domain.mjs';
import {getOrder} from '../../src/worker.mjs';
import {recordOperationIssue} from '../../src/record-compat.mjs';
import {previewQontoSupplier,submitQontoSupplier} from '../qonto-supplier-intake.mjs';
import {invoiceInfo,sendReminderNow} from '../qonto-billing.mjs';

const supplier=/^Lieferantenentwurf übergeben: ([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})[.!]?$/iu;
const reminder=/^Mahnentwurf senden[.!]?$/iu;
const money=amount=>new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(amount/100);

export async function previewMiraQontoDraft(env,command,orderId,synthetic){
  const match=supplier.exec(command),sendReminder=reminder.test(command);
  if(!match&&!sendReminder)return null;
  need(!synthetic,'Testbereich kann keine Lieferantenbelege oder Mahnungen übergeben.',409);
  if(match){
    const {input,draft,filename}=await previewQontoSupplier(env,match[1].toLowerCase());
    return {tool:'supplier.document.submit',input,summary:'Unbezahlte Lieferantenrechnung '+draft.invoiceNumber+' über '+money(draft.amountMinor)+
      ' zur Prüfung an Qonto übergeben. Es wird keine Zahlung ausgelöst. Bestätige nur, wenn der Beleg in Qonto noch nicht vorhanden ist.',
      details:[filename,draft.supplier,'IBAN '+draft.iban,'Fällig '+draft.dueDate,'Verwendungszweck '+draft.reference].filter(Boolean)};
  }
  need(orderId,'Bitte zuerst den gewünschten Auftrag öffnen.');
  const order=await getOrder(env,orderId);
  need(!order.synthetic&&!recordOperationIssue(order,'send'),'Auftrag ist in diesem Bereich nicht verfügbar.',404);
  const info=await invoiceInfo(env,order),draft=info?.reminderDraft;
  need(draft&&info.next?.due&&!info.pending,'Es gibt keinen fälligen, geprüften Mahnentwurf.',409);
  return {tool:'invoice.reminder.send',input:{orderId,version:order.version,reviewHash:draft.reviewHash},
    summary:info.next.label+' zu '+order.invoice.number+' per E-Mail senden. Vor dem Versand wird der Zahlungsstatus erneut abgerufen.',
    details:[draft.recipient,draft.subject,draft.text]};
}
export async function executeMiraSupplier(env,input){
  const result=await submitQontoSupplier(env,{documentId:input.documentId,invoiceNumber:input.invoiceNumber,confirmedUnpaid:true},{reviewHash:input.reviewHash});
  need(result.status==='ACCEPTED',result.message,409);
  return {ok:true,reply:result.message};
}
export async function executeMiraReminder(env,input){
  const order=await getOrder(env,input.orderId);
  need(!order.synthetic&&order.version===input.version,'Der Rechnungsstand wurde seit der Mira-Vorschau geändert.',409);
  const result=await sendReminderNow(env,order,input.reviewHash,{requireDraft:true});
  return {ok:true,reply:result.message??'Versandstatus bitte am Auftrag prüfen.'};
}
