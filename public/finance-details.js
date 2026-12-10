import {esc,formatMoney,day,partner,signed,ledgerStatus,categoryLabels,isInternal,receiptValue} from './finance-data.js';

const item=(label,value)=>`<div><dt>${label}</dt><dd>${value}</dd></div>`;
const option=(value,label,current)=>`<option value="${esc(value)}" ${value===current?'selected':''}>${esc(label)}</option>`;
const formatValue=minor=>Number.isSafeInteger(minor)?(minor/100).toFixed(2).replace('.',','):'';
export const receiptURL=(id,synthetic)=>'/api/accounting/document/'+encodeURIComponent(id)+(synthetic?'?test=true':'');
const bankCategories={
  credit:['UNCLEAR','SERVICE_B2C','SERVICE_B2B','PRIVATE_CONTRIBUTION','TAX_REFUND','TRANSFER_IN','OTHER_INCOME'],
  debit:['UNCLEAR','OPERATING_EXPENSE','PRIVATE_WITHDRAWAL','TAX_PAYMENT','TRANSFER_OUT','CARD_FEE','OTHER_OUTGOING'],
};
export function bankDetail(entry,{proposal,docs}){
  const c=entry.classification,doc=docs.find(d=>d.id===c?.documentId),known=Boolean(c?.documentId);
  return {title:partner(entry),preview:doc,remote:!doc&&entry.attachment_count>0,
    html:`<dl class="fz-detail-data">${item('Betrag',`<strong class="fz-amount">${signed(entry)}</strong>`)}${item('Buchungstag',day(entry.settledAt??entry.updatedAt))}
      ${item('Belegstatus',esc(ledgerStatus(entry,proposal)[1]))}${item('Netto',formatMoney(entry.net_minor,entry.currency))}${item('MwSt.',formatMoney(entry.vat_minor,entry.currency))}
      ${entry.reference?item('Verwendungszweck',esc(entry.reference)):''}</dl>
    ${proposal?`<section class="fz-proposals"><h3>Belegvorschläge</h3>${proposal.documents.map(doc=>`<p><button type="button" class="fz-subtle" data-finance-proposed="${esc(doc.id)}">${esc(doc.name)}</button> <button type="button" class="primary" data-finance-ledger-match="${esc(doc.id)}">Verknüpfen</button> ${['application/pdf','image/jpeg','image/png'].includes(doc.mime)?`<button type="button" data-finance-ledger-match="${esc(doc.id)}" data-finance-attach>Verknüpfen &amp; an Qonto hängen</button>`:''}</p>`).join('')}</section>`:''}
    ${known&&c?.actor==='system'?`<p class="fz-hint">Automatisch zugeordnet · <button type="button" class="smallbtn" data-finance-undo-single="${entry.revisionId}" data-doc-id="${esc(c.documentId)}">Rückgängig</button></p>`:''}
    <div class="fz-detail-actions"><button type="button" data-finance-hunt="${entry.revisionId}">Beleg im Postfach/Cloud suchen</button>
    <button type="button" data-finance-scan="${entry.revisionId}">Beleg hochladen</button>
    ${entry.attachment?.status==='UNKNOWN'?'<button type="button" data-finance-inspect-attachment>Anhang in Qonto prüfen</button>':''}
    ${!known&&!isInternal(entry)&&!(entry.attachment_count>0)?`<button type="button" data-finance-no-receipt>${entry.receipt_decision==='RECEIPT_NOT_REQUIRED'?'Beleg wieder anfordern':'Ohne Beleg markieren'}</button>`:''}</div>
    <form class="fz-form" data-finance-bank-form><label>Kategorie<select name="category">${bankCategories[entry.side].map(k=>option(k,categoryLabels[k],c?.category)).join('')}</select></label>
    <div><input type="hidden" name="documentId" value="${esc(c?.documentId)}"><button type="button" data-pick-receipt>${known?'Verknüpften Beleg ändern':'Beleg auswählen'}</button></div>
    <label>Notiz<textarea name="note" rows="2" maxlength="800">${esc(c?.note)}</textarea></label><button type="submit" class="primary">Zuordnung speichern</button></form>`};
}
export function receiptDetail(doc,{supplier,edit}){
  const d=receiptValue(doc),c=doc.classification??{},r=doc.aiReview??{};
  if(doc.archived)return {title:d.partner,preview:doc,html:`<p>${({authority:'Behördenpost · in der Cloud abgelegt',invoice:'Archivierte Kopie einer Ausgangsrechnung',ignored:'Ignoriert · Original bleibt erhalten'})[doc.reason]??'Archiviert'}</p>
    ${doc.orderId?`<button type="button" data-order="${esc(doc.orderId)}" data-order-tab="payment">Rechnungsakte öffnen</button>`:''}
    ${doc.reason==='authority'?'<a class="button" href="#cloud-folder=behoerdenpost">Cloud › Behörden öffnen</a>':''}`};
  const categories={UNCLEAR:'Ungeklärt',SERVICE_INCOME:'Einnahme',PRIVATE_CONTRIBUTION:'Privateinlage',PRIVATE_WITHDRAWAL:'Privatentnahme',CLEANING_SUPPLIES:'Verbrauchsmaterial',RENT:'Miete',OTHER_EXPENSE:'Betriebsausgabe',PRIVATE_PAID_EXPENSE:'Privat bezahlt'};
  const ways={UNKNOWN:'Ungeklärt',QONTO_TRANSFER:'Überweisung',QONTO_CARD:'Geschäftskarte',CASH:'Bar',CUSTOMER_CARD:'Kundenzahlung per Karte',PRIVATE:'Privat bezahlt',UNPAID:'Offen'};
  return {title:d.partner,preview:doc,html:`<dl class="fz-detail-data">${item('Datum',day(d.date))}${item('Brutto',formatMoney(d.amount,d.currency))}${item('Netto',formatMoney(d.net,d.currency))}${item('MwSt.',formatMoney(d.tax,d.currency))}${item('Quelle',esc(d.source))}</dl>
    ${doc.bankException?`<p class="fz-hint">${esc(doc.bankException)}</p>`:r.status==='FAILED'?'<p class="fz-hint">Original manuell prüfen.</p>':''}
    ${supplier?.draft&&!supplier.state?`<form class="fz-form" data-finance-supplier-form><h3>Offene Lieferantenrechnung</h3>
      <p>${esc(supplier.draft.supplier)} · ${day(supplier.draft.dueDate)} · ${formatMoney(supplier.draft.amountMinor)}</p>
      <p>IBAN ${esc(supplier.draft.iban)} · ${esc(supplier.draft.reference)}</p>
      <label>Rechnungsnummer<input name="invoiceNumber" value="${esc(supplier.draft.invoiceNumber)}" maxlength="80" required></label>
      <label class="fz-toggle"><input type="checkbox" name="unpaid" required> Original geprüft, noch offen und nicht in Qonto vorhanden</label>
      <button type="submit" class="primary">Zur Prüfung an Qonto übergeben</button></form>`:''}
    <div data-fz-assistant></div><details class="fz-edit accounting-classify" ${edit?'open':''}><summary>Belegdaten bearbeiten</summary><form class="fz-form" data-finance-receipt-form>
      <label>Lieferant<input name="partner" value="${esc(c.partner||r.partner||'')}" maxlength="180"></label>
      <label>Belegdatum<input name="documentDate" type="date" value="${esc(c.documentDate||r.documentDate||'')}"></label>
      <label>Brutto in €<input name="amount" inputmode="decimal" value="${formatValue(d.amount)}"></label>
      <label>Kategorie<select name="category">${Object.entries(categories).map(([v,label])=>option(v,label,c.category)).join('')}</select></label>
      <label>Zahlungsweg<select name="paymentPath">${Object.entries(ways).map(([v,label])=>option(v,label,c.paymentPath||(r.payment==='cash'?'CASH':'UNKNOWN'))).join('')}</select></label>
      <label>Notiz<textarea name="note" rows="2" maxlength="800">${esc(c.note??'')}</textarea></label>
      <button type="submit" class="primary">Änderungen speichern</button></form></details>
    <button type="button" data-finance-share>${doc.advisorShared?'Kanzleifreigabe entziehen':'Für die Kanzlei freigeben'}</button>`};
}
export function invoiceDetail({order,invoice,state,caption,payment},synthetic){
  const id=encodeURIComponent(order.id),main=order.invoice?.id===invoice.id,allowed=order.invoice&&main&&['paid','unpaid'].includes(invoice.status)&&!synthetic;
  const pdf=invoice.id&&(state!=='draft')?(main?'/api/invoice/pdf?id='+id:'/api/order-invoices/'+id+'/'+encodeURIComponent(invoice.id)+'/pdf'):null;
  const action=(key,label)=>`<button type="button" data-finance-order-action="${key}" data-finance-order-id="${id}">${label}</button>`;
  return {title:invoice.number||'Rechnungsentwurf',preview:pdf?{url:pdf,filename:invoice.number,mime:'application/pdf'}:null,
    html:`<dl class="fz-detail-data">${item('Kunde',esc(order.source.name))}${item('Status',esc(caption))}${item('Betrag',formatMoney(invoice.totalCents))}
      ${state==='paid'?(payment||invoice.paidAt?item('Bezahlt am',day(payment?.at??invoice.paidAt)):'')+(payment?.method?item('Zahlart',esc(payment.method)):''):invoice.dueDate?item('Fällig am',day(invoice.dueDate)):''}</dl>
    <div class="fz-detail-actions">${state==='draft'?action('invoiceDraft','Entwurf bearbeiten')+action('invoice','Rechnung ausstellen'):''}
      ${allowed?action('invoiceMail','Rechnung senden')+action('supplementInvoice','Nachtragsrechnung')+action('correctInvoice','Storno &amp; Korrektur'):''}
      ${allowed&&state==='late'?action('invoiceReminder','Mahnung prüfen'):''}
      <button type="button" data-order="${id}" data-order-tab="payment">Auftrag öffnen</button></div>`};
}
