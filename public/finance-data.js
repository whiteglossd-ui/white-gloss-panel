import {invoiceToday,invoiceStatusLabel} from './invoice-ui.js';

export const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const formatMoney=(minor,currency='EUR')=>Number.isSafeInteger(minor)
  ?new Intl.NumberFormat('de-DE',{style:'currency',currency:/^[A-Z]{3}$/.test(currency)?currency:'EUR'}).format(minor/100):'—';
export const day=value=>value?new Date(value.length===10?value+'T12:00:00Z':value).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin'}):'—';
export const monthNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7);
export const isInternal=item=>['TRANSFER_OUT','TRANSFER_IN'].includes(item.classification?.category);
export const isHold=item=>item.status==='pending'&&item.amountMinor===0;
export const partner=item=>String(item.label||item.reference||'Umsatz').replace(/^(?:karten(?:zahlung|umsatz)|sepa[- ](?:lastschrift|überweisung))\s*[:–-]\s*/i,'').replace(/\s+/g,' ').trim();
export const signed=item=>formatMoney(item.side==='debit'?-item.amountMinor:item.amountMinor,item.currency);
export const categoryLabels={UNCLEAR:'Ungeklärt',SERVICE_B2C:'Privatkunde',SERVICE_B2B:'Firmenkunde',PRIVATE_CONTRIBUTION:'Privateinlage',TAX_REFUND:'Steuererstattung',TRANSFER_IN:'Umbuchung',OTHER_INCOME:'Sonstiger Eingang',OPERATING_EXPENSE:'Betriebsausgabe',PRIVATE_WITHDRAWAL:'Privatentnahme',TAX_PAYMENT:'Steuerzahlung',TRANSFER_OUT:'Umbuchung',CARD_FEE:'Kartengebühr',OTHER_OUTGOING:'Sonstige Ausgabe'};

export function ledgerStatus(item,proposal){
  if(isInternal(item))return ['neutral','Intern'];
  if(item.classification?.documentId||item.attachment?.status==='ACCEPTED'||item.attachment_count>0)return ['good','Beleg verknüpft'];
  if(item.receipt_decision==='RECEIPT_NOT_REQUIRED'||item.attachment_required===0)return ['neutral','Kein Beleg nötig'];
  if(proposal)return ['warn','KI-Vorschlag'];
  if(item.status==='completed'&&item.side==='debit')return ['danger','Beleg fehlt'];
  return ['neutral',({pending:'Vorgemerkt',declined:'Abgelehnt',reversed:'Storniert'})[item.status]??'—'];
}
export function invoiceRows(orders){
  const today=invoiceToday();
  const result=[];
  for(const order of orders){
    const records=[order.invoice,...(order.supplementaryInvoices??[]),...(order.invoiceHistory??[])].filter(Boolean);
    const seen=new Set();
    for(const invoice of records){
      const key=invoice.id||invoice.number||'main';if(seen.has(key))continue;seen.add(key);
      const payment=(order.payments??[]).findLast(p=>!p.cancelledAt&&(p.invoiceId===invoice.id||!p.invoiceId&&invoice===order.invoice));
      const state=invoice.status==='paid'?'paid':invoice.status==='canceled'?'archive':invoice.status==='draft'?'draft':invoice.dueDate&&invoice.dueDate<today?'late':'open';
      result.push({key:order.id+':'+key,order,invoice,state,caption:state==='late'?'Überfällig':invoiceStatusLabel(invoice.status),payment});
    }
    if(order.invoiceDraft&&(!order.invoice||order.invoice.status==='canceled')){
      result.push({key:order.id+':draft',order,invoice:{...order.invoiceDraft,status:'draft',number:'Entwurf',issueDate:order.invoiceDraft.updatedAt},state:'draft',caption:'Entwurf'});
    }
  }
  return result.sort((a,b)=>String(b.invoice.issueDate??'').localeCompare(String(a.invoice.issueDate??'')));
}

export const receiptValue=doc=>({
  partner:doc.classification?.partner||doc.aiReview?.partner||doc.filename,
  date:doc.classification?.documentDate||doc.aiReview?.documentDate||doc.receivedAt,
  amount:doc.classification?.amountMinor??doc.aiReview?.amountMinor,
  tax:doc.aiReview?.taxMinor,net:doc.aiReview?.netMinor,currency:doc.aiReview?.currency??'EUR',
  source:({EMAIL:'E-Mail',WHATSAPP:'WhatsApp',PANEL:'Panel'})[doc.source]??'Panel',
});

export const receiptReview=(doc,linked)=>doc.bankException||['review','cash','invoices'].includes(doc.folder)&&!linked;
export const receiptDone=(doc,linked)=>Boolean(linked||doc.folder==='done')&&!doc.bankException;
