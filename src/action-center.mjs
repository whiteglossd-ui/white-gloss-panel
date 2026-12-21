// Read-only work list for the overview. It only combines data that the panel already has.
// No booking, message, invoice, status change or provider call is triggered here.
const berlinDay = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit'});
const berlinTime = new Intl.DateTimeFormat('de-DE', {timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
const monthName = new Intl.DateTimeFormat('de-DE', {timeZone: 'UTC', month: 'long', year: 'numeric'});
const euro = new Intl.NumberFormat('de-DE', {style: 'currency', currency: 'EUR'});

const LEVELS = ['overdue', 'today', 'waiting'];
const CLOSED = ['Abgelehnt', 'Storniert', 'Abgelaufen'];
const ACTIVE_APPOINTMENT = ['Preise prüfen', 'Angebot offen', 'Angenommen', 'Termin verbindlich', 'In Arbeit'];
const BEFORE_ACCEPTANCE = ['Preise prüfen', 'Angebot offen'];
const CANCELLED_INVOICE = ['canceled', 'cancelled', 'void', 'voided'];
const SIGNATURES = {offer: ['price', 'Angebot'], intake: ['intake', 'Annahmeprotokoll'], return: ['return', 'Rückgabeprotokoll']};
const REQUESTS = {extras: ['price', 'Zusatzleistungen'], details: ['source', 'Angaben korrigieren']};
const STATUS_PRIORITY = {'In Arbeit': 0, 'Termin verbindlich': 1, 'Preise prüfen': 2, 'Erledigt': 3, 'Angebot offen': 4, 'Angenommen': 5};
const OFFER_WARNING_MS = 48 * 3600000;

const validTime = value => {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
};
const validDay = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = validTime(value + 'T12:00:00Z');
  return time !== null && new Date(time).toISOString().slice(0, 10) === value;
};
const dayOf = value => {
  const time = validTime(value);
  return time === null ? null : berlinDay.format(new Date(time));
};
const germanDay = day => day.slice(8, 10) + '.' + day.slice(5, 7) + '.' + day.slice(0, 4);
const germanDateTime = value => germanDay(dayOf(value)) + ', ' + berlinTime.format(new Date(value));
const money = cents => euro.format((Number.isSafeInteger(cents) ? cents : 0) / 100);
const title = order => (order.wg ?? '') + ' · ' + (order.source?.name || 'Ohne Namen');

function item(order, kind, level, tab, label, detail, sort, key = '') {
  return {id: kind + ':' + order.id + (key ? ':' + key : ''), kind, level, orderId: order.id, view: null, tab, label, title: title(order), detail, sort: sort ?? ''};
}

function orderItems(order, now, today, review, dunning) {
  const out = [], status = order.status, closed = CLOSED.includes(status);
  const invoice = order.invoice;
  if (dunning && invoice) {
    dunning.detail = [invoice.number, Number.isSafeInteger(invoice.totalCents) && money(invoice.totalCents), dunning.detail].filter(Boolean).join(' · ');
  } else if (invoice?.provider === 'qonto' && invoice.status === 'unpaid' && status !== 'Bezahlt' && validDay(invoice.dueDate) && invoice.dueDate < today) {
    out.push(item(order, 'invoice-overdue', 'overdue', 'payment', 'Rechnung überfällig', `${invoice.number || 'Rechnung'} · ${money(invoice.totalCents)} · fällig seit ${germanDay(invoice.dueDate)}`, invoice.dueDate));
  }
  (order.notes ?? []).forEach((note, index) => {
    if (!validDay(note?.followUp) || note.followUp > today || note.doneAt) return;
    const overdue = note.followUp < today;
    // noteIndex and noteAt identify the note for „Erledigt“; the server checks both again.
    out.push({...item(order, 'followup', overdue ? 'overdue' : 'today', 'notes', overdue ? 'Wiedervorlage überfällig' : 'Wiedervorlage heute', note.note || 'Wiedervorlage ohne Notiz', note.followUp, String(index)), noteIndex: index, noteAt: note.at ?? null});
  });
  if (closed) return out;
  const appointment = order.appointment, start = validTime(appointment?.start), startDay = start === null ? null : dayOf(appointment.start);
  if (start !== null && ACTIVE_APPOINTMENT.includes(status)) {
    const beforeAcceptance = BEFORE_ACCEPTANCE.includes(status), proposed = (beforeAcceptance || status === 'Angenommen') && !appointment.confirmation;
    const when = berlinTime.format(new Date(start)), vehicle = order.source?.vehicle;
    if (startDay === today) {
      const [tab, label] = proposed ? ['price', 'Terminvorschlag heute · unbestätigt'] : beforeAcceptance ? ['price', 'Termin heute · Angebot nicht angenommen'] : status === 'In Arbeit' ? ['return', 'Termin heute · in Arbeit'] : ['intake', 'Termin heute'];
      out.push(item(order, 'appointment-today', 'today', tab, label, [when, vehicle].filter(Boolean).join(' · '), appointment.start));
    } else if (proposed) {
      const past = startDay < today;
      out.push(item(order, 'appointment-unconfirmed', past ? 'overdue' : 'waiting', 'price', past ? 'Terminvorschlag verstrichen · unbestätigt' : 'Terminbestätigung offen', germanDateTime(appointment.start), appointment.start));
    } else if (status === 'Termin verbindlich' && startDay < today) {
      out.push(item(order, 'appointment-missed', 'overdue', 'intake', 'Termin vorbei · Annahme fehlt', germanDateTime(appointment.start), appointment.start));
    }
  }
  if (status === 'Preise prüfen') {
    const detail = [order.source?.vehicle || review?.vehicle, review?.next, review?.draftReady && 'Entwurf liegt vor'];
    out.push(item(order, 'price-check', 'today', 'price', 'Preise prüfen', detail.filter(Boolean).join(' · '), order.createdAt));
  }
  const cancelled = CANCELLED_INVOICE.includes(invoice?.status);
  if (status === 'Erledigt' && (!invoice || cancelled)) out.push(item(order, 'invoice-missing', 'today', 'payment', cancelled ? 'Neue Rechnung ausstellen' : 'Abrechnen', order.completedAt && validTime(order.completedAt) !== null ? 'Arbeit erledigt am ' + germanDay(dayOf(order.completedAt)) : 'Arbeit erledigt', order.completedAt ?? order.updatedAt));
  const expires = validTime(order.offer?.expiresAt);
  const futureOffer = status === 'Angebot offen' && expires !== null && expires > now.getTime();
  const followUp = futureOffer && !order.synthetic && !order.acceptance;
  const expiring = futureOffer && expires - now.getTime() <= OFFER_WARNING_MS;
  const deadline = expires !== null ? 'gültig bis ' + germanDateTime(order.offer.expiresAt) : '';
  if (expiring) {
    const detail = [deadline, order.pending?.offer && 'Unterschrift offen', followUp && 'Angebot nachfassen'];
    out.push(item(order, 'offer-expiring', 'today', 'price', 'Angebot läuft ab', detail.filter(Boolean).join(' · '), order.offer.expiresAt));
  } else if (status === 'Angebot offen' && order.offer && !order.pending?.offer) {
    out.push(item(order, 'offer-waiting', 'waiting', 'price', followUp ? 'Angebot nachfassen' : 'Angebot wartet auf Annahme', deadline, followUp ? order.offer.expiresAt : order.offer.createdAt ?? order.updatedAt));
  }
  for (const key of Object.keys(order.pending ?? {})) {
    if (!SIGNATURES[key] || (key === 'offer' && expiring)) continue;
    const [tab, label] = SIGNATURES[key];
    const detail = key === 'offer' && followUp ? deadline + ' · Angebot nachfassen' : '';
    out.push(item(order, 'signature', 'waiting', tab, 'Unterschrift offen · ' + label, detail, order.pending[key]?.createdAt ?? order.updatedAt, key));
  }
  return out;
}

function requestItems(requests, synthetic) {
  return (requests ?? []).filter(request => request && request.status === 'offen' && request.synthetic === synthetic && request.orderId).map(request => {
    const [tab, label] = REQUESTS[request.kind] ?? ['price', 'Termin'];
    const detail = request.kind === 'extras' ? (request.extras ?? []).map(extra => extra.name).filter(Boolean).join(', ') : request.wish;
    return {id: 'portal-request:' + request.id, kind: 'portal-request', level: 'today', orderId: request.orderId, view: null, tab, label: 'Kundenwunsch · ' + label, title: (request.wg ?? '') + ' · ' + (request.name || 'Ohne Namen'), detail: detail || 'Im Auftrag ansehen', sort: request.createdAt ?? ''};
  });
}

function financeItems(finance,synthetic){
  if(synthetic||!finance)return [];
  const withdrawals=(finance.withdrawals??[]).map(row=>({id:'withdrawal:'+row.id,withdrawalId:row.id,kind:'withdrawal',level:'today',orderId:row.orderId,view:null,tab:'source',label:'Widerruf prüfen',title:row.wg+' · '+row.name,detail:'Eingegangen: '+new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'short'}).format(new Date(row.receivedAt)),sort:new Date(row.receivedAt).toISOString()}));
  const dunning=(finance.dunning??[]).map(row=>({id:'dunning:'+row.orderId,kind:'dunning',level:'overdue',orderId:row.orderId,view:null,tab:'payment',label:'Mahnstufe fällig · '+row.label,title:row.wg+' · '+row.name,detail:'Fällig seit '+germanDay(row.on)+' · nur zur Prüfung',sort:row.on}));
  const mailLabels={bounced:'E-Mail nicht zugestellt',suppressed:'E-Mail-Adresse gesperrt',complained:'E-Mail als Spam gemeldet',failed:'E-Mail-Versand fehlgeschlagen'};
  const mail=(finance.mailProblems??[]).map(row=>({id:'mail:'+row.jobId,mailJobId:row.jobId,kind:'mail-problem',level:'overdue',orderId:row.orderId,view:null,tab:'source',label:(mailLabels[row.status]??'E-Mail-Problem')+' · '+row.label,title:(row.wg??'Ohne Nummer')+' · '+(row.name??''),detail:'Adresse prüfen, dann Kunde anders erreichen',sort:row.checkedAt??''}));
  if(finance.mailCheck?.error)mail.push({id:'mail-check',kind:'mail-check',level:'today',orderId:null,view:'system',tab:null,label:'Zustellprüfung angehalten',title:finance.mailCheck.error,detail:'',sort:''});
  const questions=(finance.advisorQuestions??[]).map(row=>({id:'advisor:'+row.id,kind:'advisor-question',level:'today',orderId:null,view:'finance-advisor',tab:null,label:'Kanzlei-Rückfrage',title:row.title||row.company,detail:row.body,sort:row.created_at}));
  return [...withdrawals,...mail,...dunning,...questions];
}

/**
 * Builds the overview work list from existing orders and the optional results of the
 * existing endpoints /api/portal-admin/requests and /api/chats/summary.
 */
export function buildActionCenter(orders, now = new Date(), extras = {}) {
  const today = berlinDay.format(now), synthetic = extras.synthetic === true;
  const finance = financeItems(extras.finance, synthetic);
  const dunning = new Map(finance.filter(row => row.kind === 'dunning').map(row => [row.orderId, row]));
  const reviews = new Map((extras.reviews ?? []).map(review => [review.orderId, review]));
  const items = orders.flatMap(order => orderItems(order, now, today, reviews.get(order.id), dunning.get(order.id)));
  items.push(...requestItems(extras.portalRequests, synthetic));
  items.push(...finance);
  const unread = Number.isSafeInteger(extras.unreadChats) ? extras.unreadChats : 0;
  if (unread > 0) items.push({id: 'chat', kind: 'chat', level: 'today', orderId: null, view: 'chat', tab: null, label: 'Nachrichten', title: unread + (unread === 1 ? ' neue Kundennachricht' : ' neue Kundennachrichten'), detail: 'Im Kundenchat antworten', sort: ''});
  items.sort((a, b) => Number(b.kind==='withdrawal')-Number(a.kind==='withdrawal') || LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || String(a.sort).localeCompare(String(b.sort)) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const counts = {overdue: 0, today: 0, waiting: 0};
  for (const entry of items) counts[entry.level]++;
  return {today, items, counts};
}

/** Sum of active payments recorded in the panel during the current Berlin month. */
export function monthPayments(orders, now = new Date()) {
  const month = berlinDay.format(now).slice(0, 7);
  let cents = 0;
  for (const order of orders) for (const payment of order.payments ?? []) {
    if (payment?.cancelledAt || !Number.isSafeInteger(payment?.amountCents) || payment.amountCents <= 0) continue;
    if (dayOf(payment.at)?.slice(0, 7) === month) cents += payment.amountCents;
  }
  return {month, label: monthName.format(new Date(month + '-15T12:00:00Z')), cents};
}

/** Orders with overdue work first, then work for today, then all others by status. Waiting for a customer is no own work. */
export function sortByUrgency(orders, items) {
  const rank = new Map(), own = ['overdue', 'today'];
  for (const entry of items) if (entry.orderId && own.includes(entry.level)) rank.set(entry.orderId, Math.min(rank.get(entry.orderId) ?? own.length, own.indexOf(entry.level)));
  return [...orders].sort((a, b) => (rank.get(a.id) ?? own.length) - (rank.get(b.id) ?? own.length)
    || (STATUS_PRIORITY[a.status] ?? 9) - (STATUS_PRIORITY[b.status] ?? 9)
    || String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
}
