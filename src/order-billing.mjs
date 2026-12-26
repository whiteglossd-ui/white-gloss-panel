const validBillingAmount = value => Number.isSafeInteger(value) && value >= 0;
const inactiveInvoiceStatuses = new Set(['canceled', 'cancelled', 'void', 'voided']);

const emptyNote=/^(?:keine?|nichts|nein|[-–]+)\.?$/iu;
// Abschluss-Check vor der Rechnung: nur Belege aus dem Auftrag. Liefert die fehlenden Punkte;
// abgerechnet wird trotzdem, aber nur nach ausdrücklicher Bestätigung.
export function abschlussOffen(order){
  const offen=[],add=(id,text)=>offen.push({id,text});
  if(!order.acceptance)add('annahme','Angebot noch nicht angenommen');
  if(order.pending?.offer)add('nachtrag','Nachtrag oder Angebotsänderung wartet auf Unterschrift');
  for(const [kind,name] of [['intake','Übergabeprotokoll'],['return','Rückgabeprotokoll']]){
    const saved=order[kind];
    if(order.pending?.[kind])add(kind,name+' wartet auf Unterschrift');
    else if(!saved)add(kind,name+' fehlt');
    else if(!saved.customerSignature&&!saved.operatorSignature)add(kind,name+' ohne Unterschrift');
  }
  if(order.return?.workComplete===false)add('arbeiten','Arbeiten laut Rückgabe nicht abgeschlossen');
  const note=String(order.return?.openPoints??'').trim();
  if(note&&!emptyNote.test(note))add('punkte','Offene Punkte laut Rückgabe: '+note.slice(0,160));
  if(!['Erledigt','Bezahlt'].includes(order.status)&&!order.completedAt)add('status','Auftrag noch nicht als erledigt erfasst');
  return offen;
}

export function activeInvoices(order){
  return [...new Map([order.invoice,...(order.supplementaryInvoices??[])].filter(invoice=>
    invoice&&!inactiveInvoiceStatuses.has(invoice.status)&&invoice.status!=='draft'&&validBillingAmount(invoice.totalCents))
    .map((invoice,index)=>[invoice.id??String(index),invoice])).values()];
}
export function paymentsForInvoice(order,invoice){
  return (order.payments??[]).filter(payment=>!payment.cancelledAt&&
    (payment.invoiceId?payment.invoiceId===invoice.id:invoice===order.invoice||Boolean(invoice.id&&invoice.id===order.invoice?.id)));
}
export function invoiceBalance(order,invoice,total=invoice.totalCents){
  const paid=paymentsForInvoice(order,invoice).reduce((sum,payment)=>sum+payment.amountCents,0);
  return {paid,open:Math.max(0,total-paid)};
}
export function mainInvoicePaid(order){
  if(order.invoice?.status==='canceled'&&order.invoice?.creditNote)return 0;
  if(order.invoice&&order.supplementaryInvoices?.length)return invoiceBalance(order,order.invoice).paid;
  if(order.invoiceHistory?.some(invoice=>invoice.creditNote)&&order.invoice)return invoiceBalance(order,order.invoice).paid;
  return paidCents(order);
}
export function orderBalance(order){
  const total=billedTotalCents(order),invoices=activeInvoices(order);
  if((order.supplementaryInvoices??[]).length||order.invoice?.creditNote||order.invoiceHistory?.some(invoice=>invoice.creditNote)){
    const paid=invoices.reduce((sum,invoice)=>sum+invoiceBalance(order,invoice).paid,0);
    const open=invoices.reduce((sum,invoice)=>sum+invoiceBalance(order,invoice).open,0)+
      (order.invoice?.creditNote&&inactiveInvoiceStatuses.has(order.invoice.status)&&validBillingAmount(order.invoiceDraft?.totalCents)?order.invoiceDraft.totalCents:0);
    if(invoices.length)return {total,paid,open,settled:paid>0&&open===0};
    // A credit does not make available historical payments settle the replacement draft.
    return {total,paid:0,open:total,settled:false};
  }
  const paid=paidCents(order),open=Number.isSafeInteger(total)?Math.max(0,total-paid):undefined;
  return {total,paid,open,settled:(order.payments??[]).some(payment=>!payment.cancelledAt)&&open===0};
}

export function orderBilling(order) {
  const {invoice, invoiceDraft, offer} = order;
  if((order.supplementaryInvoices??[]).length){
    const active=activeInvoices(order);
    if(active.length){
      const replacement=invoice?.creditNote&&inactiveInvoiceStatuses.has(invoice.status)&&validBillingAmount(invoiceDraft?.totalCents)?invoiceDraft.totalCents:0;
      return {source:'invoice',totalCents:active.reduce((sum,record)=>sum+record.totalCents,0)+replacement};
    }
  }
  if (invoice && !inactiveInvoiceStatuses.has(invoice.status) && validBillingAmount(invoice.totalCents)) {
    return {source: 'invoice', totalCents: invoice.totalCents};
  }
  if (validBillingAmount(invoiceDraft?.totalCents)) return {source: 'draft', totalCents: invoiceDraft.totalCents};
  if (validBillingAmount(offer?.totalCents)) return {source: 'offer', totalCents: offer.totalCents};
  return {source: null, totalCents: undefined};
}

export function billedTotalCents(order) {
  return orderBilling(order).totalCents;
}

export function paidCents(order) {
  return (order.payments ?? []).filter(payment => !payment.cancelledAt).reduce((sum, payment) => sum + payment.amountCents, 0);
}

const invoiceMaxCents=100000000;
const invoiceTaxRates=[0,700,1900];
export function invoiceLineGross({quantityMilli,unitGrossCents,adjustmentCents=0}){
  if(!Number.isSafeInteger(quantityMilli)||quantityMilli<1||quantityMilli>1000000)
    throw Error('Bitte eine Menge größer als 0 und höchstens 1.000 angeben.');
  if(!validBillingAmount(unitGrossCents)||unitGrossCents>invoiceMaxCents||!Number.isSafeInteger(adjustmentCents)||Math.abs(adjustmentCents)>invoiceMaxCents)
    throw Error('Einzelpreis und Positionsanpassung müssen gültige Centbeträge sein.');
  const amount=Math.floor((quantityMilli*unitGrossCents+500)/1000)+adjustmentCents;
  if(!validBillingAmount(amount)||amount>invoiceMaxCents)throw Error('Der Positionsbetrag muss zwischen 0 und 1.000.000 € liegen.');
  return amount;
}

// Allocate an invoice-wide discount by taxable gross share, keeping every cent.
export function invoiceTaxBreakdown(serviceLines,discountCents,defaultRate){
  const groups=new Map();
  for(const line of serviceLines){
    const rate=line.vatBasisPoints??defaultRate;
    if(!invoiceTaxRates.includes(rate)||!validBillingAmount(line.amountCents))throw Error('Ungültiger Positionsbetrag oder Umsatzsteuersatz.');
    groups.set(rate,(groups.get(rate)??0)+line.amountCents);
  }
  const subtotalCents=[...groups.values()].reduce((sum,n)=>sum+n,0);
  if(!validBillingAmount(discountCents)||discountCents>subtotalCents)throw Error('Der Rabatt darf die Leistungssumme nicht überschreiten.');
  const totalCents=subtotalCents-discountCents;
  if(totalCents<=0||totalCents>invoiceMaxCents)throw Error('Der Rechnungsbetrag muss positiv sein und darf 1.000.000 € nicht überschreiten.');
  if(groups.has(0)&&groups.size>1)throw Error('§ 19 UStG kann nicht mit umsatzsteuerpflichtigen Positionen gemischt werden.');
  let running=0,allocated=0;
  const taxes=[...groups].sort(([a],[b])=>a-b).map(([vatBasisPoints,subtotal])=>{
    running+=subtotal;
    const cumulative=Number(BigInt(running)*BigInt(discountCents)/BigInt(subtotalCents));
    const discount=cumulative-allocated;allocated=cumulative;
    const grossCents=subtotal-discount,denominator=BigInt(10000+vatBasisPoints);
    const taxCents=Number((BigInt(grossCents)*BigInt(vatBasisPoints)+denominator/2n)/denominator);
    return {vatBasisPoints,discountCents:discount,grossCents,netCents:grossCents-taxCents,taxCents};
  });
  const taxCents=taxes.reduce((sum,row)=>sum+row.taxCents,0);
  return {subtotalCents,totalCents,netCents:totalCents-taxCents,taxCents,taxes};
}

export function invoiceDiscountLines(serviceLines,discountCents,fallbackRate){
  if(!discountCents)return [];
  if(!serviceLines.some(line=>line.vatBasisPoints!=null))
    return [{title:'Rabatt',description:'Nach Vereinbarung',amountCents:-discountCents,kind:'discount'}];
  return invoiceTaxBreakdown(serviceLines,discountCents,fallbackRate).taxes.filter(item=>item.discountCents).map(item=>({
    title:'Rabatt',description:'Nach Vereinbarung',amountCents:-item.discountCents,kind:'discount',vatBasisPoints:item.vatBasisPoints
  }));
}
