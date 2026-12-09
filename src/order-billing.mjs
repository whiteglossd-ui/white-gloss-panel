const validBillingAmount = value => Number.isSafeInteger(value) && value >= 0;
const inactiveInvoiceStatuses = new Set(['canceled', 'cancelled', 'void', 'voided']);

export function orderBilling(order) {
  const {invoice, invoiceDraft, offer} = order;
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
