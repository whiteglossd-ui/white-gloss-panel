import {need} from '../src/domain.mjs';
import {mainInvoicePaid} from '../src/order-billing.mjs';
import {saveOrder} from '../src/worker.mjs';
import {paypalCheckoutLink} from '../src/paypal-link.mjs';

export async function paypalLinkSchema(env){
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS paypal_link_bindings(url TEXT PRIMARY KEY,order_id TEXT NOT NULL,invoice_id TEXT NOT NULL)').run();
}
export async function savePayPalLink(env,order,input){
  const inv=order.invoice;
  need(!order.synthetic&&inv?.provider==='qonto'&&inv.id,'PayPal ist nur bei echten, ausgestellten Rechnungen verfügbar.',409);
  if(input.remove===true){
    need(order.paypalPayment,'Es ist kein PayPal-Zahlungslink hinterlegt.',409);
    const next={...order};delete next.paypalPayment;
    return saveOrder(env,next,order.version,'PayPal-Link entfernt');
  }
  const open=inv.totalCents-mainInvoicePaid(order),url=paypalCheckoutLink(input.url);
  need(inv.status==='unpaid'&&Number.isSafeInteger(open)&&open>0&&!['Abgelehnt','Storniert','Abgelaufen'].includes(order.status),'Für diese Rechnung ist kein Betrag offen.',409);
  need(url,'Bitte einen offiziellen PayPal-Zahlungslink einfügen.',400);
  need(input.confirmed===true&&input.amountCents===open,'Bestätige einen eigenen PayPal-Link mit dem aktuell offenen Festbetrag in EUR.',409);
  const used=await env.DB.prepare('SELECT order_id,invoice_id FROM paypal_link_bindings WHERE url=?').bind(url).first();
  need(!used||(used.order_id===order.id&&used.invoice_id===inv.id),'Dieser PayPal-Link gehört zu einer anderen Rechnung.',409);
  const binding=env.DB.prepare(`INSERT INTO paypal_link_bindings(url,order_id,invoice_id)
    SELECT ?,?,? WHERE changes()=1 ON CONFLICT(url) DO UPDATE SET invoice_id=CASE
    WHEN order_id=excluded.order_id AND invoice_id=excluded.invoice_id THEN invoice_id ELSE NULL END`).bind(url,order.id,inv.id);
  return saveOrder(env,{...order,paypalPayment:{url,invoiceId:inv.id,amountCents:open}},order.version,'PayPal-Link hinterlegt','owner',[binding]);
}
