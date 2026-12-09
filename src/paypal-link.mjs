import {invoiceBalance} from './order-billing.mjs';

// Only PayPal-hosted payment links; exclude redirects, PayPal.Me and arbitrary PayPal pages.
export function paypalCheckoutLink(raw){
  if(typeof raw!=='string'||raw.length>180||/[\s\u0000-\u001f]/.test(raw))return null;
  try{
    const url=new URL(raw);
    if(url.protocol!=='https:'||!['www.paypal.com','paypal.com'].includes(url.hostname)||url.username||url.password||url.port||url.search||url.hash||!/^\/ncp\/payment\/[A-Za-z0-9_-]{6,80}$/.test(url.pathname))return null;
    return 'https://www.paypal.com'+url.pathname;
  }catch{return null;}
}
export function payablePayPalLink(order){
  const inv=order.invoice,link=order.paypalPayment;
  if(order.synthetic||order.trash?.deletedAt||['Abgelehnt','Storniert','Abgelaufen'].includes(order.status)||['blocked','anonymized'].includes(order.recordsRestriction?.status)||order.documentCancellations?.length||
    inv?.provider!=='qonto'||inv.status!=='unpaid'||!inv.id||!link||link.invoiceId!==inv.id||link.amountCents!==invoiceBalance(order,inv).open||link.amountCents<=0)return null;
  return paypalCheckoutLink(link.url);
}
