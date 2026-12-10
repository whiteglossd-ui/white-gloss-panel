export function displayWish(value){
  if(/^\d{4}-\d{2}-\d{2}$/.test(value??''))return value.split('-').reverse().join('.');
  if(/^\d{4}-\d{2}-\d{2}T/.test(value??'')&&Number.isFinite(Date.parse(value)))return new Date(value).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Berlin'});
  return value;
}
// Read-only view model: workflow annotations never replace document evidence.
export function orderAreas(order) {
  const pending = order.pending ?? {};
  const documentState = kind => pending[kind] ? 'Unterschrift offen' : order[kind] ? 'Protokoll vorhanden' : 'Kein Protokoll';
  const areas = [
    ['source', 'Kunde & Anfrage', 'Anfrage erfasst'],
    ['price', 'Angebot & Termin', pending.offer ? 'Unterschrift offen' : order.acceptance ? 'Angebot angenommen' : order.offer ? 'Annahme offen' : 'Preise prüfen'],
    ['intake', 'Annahme', documentState('intake')],
    ['return', 'Rückgabe', documentState('return')],
    ['payment', 'Zahlung & Rechnung', order.invoice ? 'Rechnung vorhanden' : 'Keine Rechnung'],
    ['notes', 'Kundenakte & Dokumente', 'Dokumente, Fotos & Verlauf'],
  ];
  return areas.map(([id, label, evidence]) => ({
    id, label, evidence,
    annotation: ({open: 'Wieder geöffnet', completed: 'Manuell erledigt', skipped: 'Übersprungen'})[order.workflow?.[id]?.state] ?? '',
    pending: Boolean(pending[id === 'price' ? 'offer' : id]),
  }));
}

export function orderAppointment(order) {
  if (order.appointment) return {
    label: order.appointment.confirmation ? 'Bestätigter Termin' : 'Terminvorschlag · unbestätigt',
    start: order.appointment.start,
    confirmed: Boolean(order.appointment.confirmation),
    wish: '',
  };
  return {label: 'Noch kein bestätigter Termin', start: null, confirmed: false,
    wish: [displayWish(order.source?.desiredDate), displayWish(order.source?.timeWindow)].filter(Boolean).join(' · ')};
}
