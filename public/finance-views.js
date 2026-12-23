import {esc,formatMoney,day,partner,signed,ledgerStatus,categoryLabels,isInternal,isHold,receiptValue} from './finance-data.js';
const pill=(label,name,value,active)=>`<button type="button" class="fz-pill" data-${name}="${value}" aria-pressed="${active===value}">${label}</button>`;
const status=([tone,label])=>`<span class="fz-chip" data-tone="${tone}">${esc(label)}</span>`;
const amount=(value,currency)=>`<strong class="fz-amount">${formatMoney(value,currency)}</strong>`;
const empty=text=>`<p class="fz-empty" role="status">${text}</p>`;
const phases={all:'Alle',missing:'Ohne Beleg',credit:'Einnahmen',debit:'Ausgaben'};
const invoicePhases={all:'Alle',draft:'Entwürfe',open:'Offen',late:'Überfällig',paid:'Bezahlt'};

export function overviewView({data,reviewCount,missing,late,known}){
  const net=Number.isSafeInteger(data?.income)&&Number.isSafeInteger(data?.expenses)?data.income-data.expenses:null;
  const total=data?.trend?.reduce((max,d)=>Math.max(max,d.income,d.expenses),1)??1;
  const monthLabel=period=>new Intl.DateTimeFormat('de-DE',{month:'short',timeZone:'UTC'}).format(new Date(period+'-15T12:00:00Z')).slice(0,3);
  const trend=data?.trend?.some(d=>/^\d{4}-\d{2}$/.test(d.month??''))?`<div class="fz-trend" role="group" aria-label="Liquiditätsverlauf nach Monat">${data.trend.filter(d=>/^\d{4}-\d{2}$/.test(d.month??'')).map(d=>{
    const label=monthLabel(d.month),value=`${label} · Einnahmen ${formatMoney(d.income)} · Ausgaben ${formatMoney(d.expenses)}`;
    return `<button type="button" class="fz-trend-month" data-finance-trend="${esc(value)}" title="${esc(value)}" aria-label="${esc(value)}"><meter value="${d.income}" max="${total}" aria-label="Einnahmen"></meter><meter value="${d.expenses}" max="${total}" aria-label="Ausgaben"></meter><span>${esc(label)}</span></button>`;
  }).join('')}</div><output class="fz-trend-value" aria-live="polite"></output>`:'';
  const actions=[[reviewCount,reviewCount===1?'Beleg zu klären':'Belege zu klären','finance-receipts'],[missing,missing===1?'Umsatz ohne Beleg':'Umsätze ohne Beleg','finance-bank'],[late,late===1?'überfällige Rechnung':'überfällige Rechnungen','finance-invoices']];
  const month=/^\d{4}-(0[1-9]|1[0-2])$/.test(data?.month??'')?new Intl.DateTimeFormat('de-DE',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(data.month+'-01T12:00Z')):'Aktueller Monat';
  const linked=Number(data?.autoLinked??0),open=actions.filter(([n])=>n);
  return `<section class="fz-account"><h2>Kontostand</h2><p class="fz-balance fz-amount">${formatMoney(data?.balance)}</p><p class="fz-account-note">${Number.isSafeInteger(data?.balance)?'Qonto-Geschäftskonto':'Noch kein bestätigter Stand von Qonto'}</p></section>
  <section class="fz-todo"><h2>Zu erledigen</h2>${open.length?`<div class="fz-followups fz-list">${open.map(([n,label,target])=>`<button type="button" class="fz-row" data-finance-jump="${target}"><strong class="fz-todo-count">${n}</strong><span class="fz-row-main">${label}</span><span class="fz-row-go" aria-hidden="true">›</span></button>`).join('')}</div>`:known?`<p class="fz-success">Alles erledigt – bereit für den Monatsabschluss</p>`:'<p class="fz-empty">Sobald Kontostand und Belege da sind, steht hier, was offen ist.</p>'}</section>
  <section class="fz-card fz-month"><h2>${month}</h2>
    <dl class="fz-kpis"><div><dt>Einnahmen</dt><dd data-tone="good">${amount(data?.income)}</dd></div><div><dt>Ausgaben</dt><dd>${amount(data?.expenses)}</dd></div><div><dt>Ergebnis</dt><dd data-tone="${net>0?'good':net<0?'danger':'neutral'}">${amount(net)}</dd></div></dl>${trend}
    ${linked?`<p class="fz-autolink">${linked} ${linked===1?'Beleg':'Belege'} automatisch zugeordnet und an Qonto übergeben.</p>`:''}</section>
  <section class="fz-quick" aria-label="Finanz-Schnellaktionen"><button type="button" data-finance-create>Rechnung erstellen</button><button type="button" data-finance-hunt>Beleg-Jäger</button></section>`;
}
export function ledgerView({items,proposals,filter,hideInternal,selected,searchAmount=null}){
  const filtered=items.filter(item=>(searchAmount===null||item.amountMinor===searchAmount)&&!(hideInternal&&(isInternal(item)||isHold(item)))&&(filter==='all'||(filter==='missing'?ledgerStatus(item,proposals.has(item.revisionId))[0]==='danger':item.side===filter)));
  let date='';
  return `<div class="fz-toolbar"><div class="fz-pills" role="group" aria-label="Umsätze filtern">${Object.entries(phases).map(([key,label])=>pill(label,'ledger-filter',key,filter)).join('')}</div>
    <label class="fz-toggle"><input type="checkbox" data-finance-internal ${hideInternal?'checked':''}> Interne ausblenden</label>
    <button class="fz-icon" type="button" data-ledger-refresh aria-label="Umsätze aktualisieren" title="Umsätze aktualisieren">↻</button></div>
    ${searchAmount===null?'':`<p><button class="fz-pill" data-clear-amount type="button">${formatMoney(searchAmount)} · Betragsfilter aufheben</button></p>`}<div class="fz-list" aria-label="Umsätze">${filtered.length?filtered.map(item=>{
      const parsed=day(item.settledAt??item.updatedAt);const title=parsed===date?'':`<h3 class="fz-date">${parsed}</h3>`;date=parsed;
      return title+`<button class="fz-row" type="button" data-finance-ledger="${item.revisionId}" aria-expanded="${Number(selected)===item.revisionId}"><span class="fz-row-main"><strong>${esc(partner(item))}</strong><small>${status(['neutral',categoryLabels[item.classification?.category]??'Nicht kategorisiert'])}</small></span><span class="fz-row-end"><strong class="fz-amount">${signed(item)}</strong>${status(ledgerStatus(item,proposals.has(item.revisionId)))}</span></button>`;
    }).join(''):empty('Keine Umsätze für diese Auswahl.')}</div>`;
}
export function receiptCard(doc,{folder,matches,supplier,selected,synthetic}){
    const d=receiptValue(doc),match=matches.get(doc.id),draft=supplier.get(doc.id)?.draft;
    const incoming=doc.aiReview?.kind==='invoice'&&Number.isSafeInteger(doc.aiReview.amountMinor)&&doc.aiReview.documentDate&&doc.aiReview.incomingInvoice!==false;
    return `<article class="fz-receipt" data-receipt-id="${esc(doc.id)}"><button type="button" class="fz-row" aria-expanded="${selected===doc.id}" data-finance-receipt="${esc(doc.id)}">
      <span class="fz-thumb" aria-hidden="true" data-finance-thumb="${esc(doc.id)}">${doc.mime==='application/pdf'?'<small>PDF</small>':''}</span>
      <span class="fz-row-main"><strong>${esc(d.partner)}</strong><small>${day(d.date)} · ${esc(d.source)}${doc.folder==='pending'?' · Wird geprüft':''}</small></span>
      <span class="fz-row-end">${amount(d.amount,d.currency)}${d.tax!=null?`<small>MwSt. ${formatMoney(d.tax,d.currency)}</small>`:''}</span>
    </button>${folder==='review'?'<div class="fz-row-actions">'+(match?`<button type="button" class="primary" data-finance-match="${esc(doc.id)}">Mit Qonto-Umsatz (${day(match.date)} · ${formatMoney(-match.amount)}) verknüpfen</button>`:
      (doc.aiReview?.authority||/bescheid/i.test(doc.filename))?`<button type="button" class="primary" data-finance-triage-doc="${esc(doc.id)}">In Cloud › Behörden verschieben</button>`:
      incoming?`<button type="button" class="primary" data-finance-adopt="${esc(doc.id)}">Als Eingangsrechnung übernehmen</button>`:
      draft?`<button type="button" class="primary" data-finance-receipt="${esc(doc.id)}" data-finance-supplier>Als Lieferantenbeleg übernehmen</button>`:
      `<button type="button" class="primary" data-finance-find-qonto="${esc(doc.id)}">Beleg in Qonto suchen</button>`)+
      `${incoming&&!match&&draft?`<button type="button" class="fz-subtle" data-finance-receipt="${esc(doc.id)}" data-finance-supplier>Als Lieferantenbeleg übernehmen</button>`:''}${incoming&&!match?`<button type="button" class="fz-subtle" data-finance-find-qonto="${esc(doc.id)}">In Qonto suchen</button>`:''}${!synthetic?`<button type="button" class="fz-subtle" data-finance-check="${esc(doc.id)}" title="${doc.aiReview?'Beleg erneut mit KI auslesen':'Beleg mit KI auslesen'}">${doc.aiReview?'Neu prüfen':'KI prüfen'}</button>`:''}<button type="button" class="fz-subtle" data-finance-receipt="${esc(doc.id)}" data-finance-edit>Bearbeiten</button><button type="button" class="fz-subtle" data-finance-ignore="${esc(doc.id)}">Ignorieren / Kein Beleg</button></div><p data-receipt-feedback role="status" hidden></p>`:''}</article>`;
}

export function receiptView({docs,reviewCount,folder,matches,supplier,selected,more,receiptStatus,synthetic}){
  const last=receiptStatus?.lastRun?new Date(receiptStatus.lastRun).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Berlin'}):'noch keiner';
  return `${receiptStatus?`<p class="fz-receipt-status">${receiptStatus.active?'Belege werden automatisch gelesen':'Automatisches Lesen ist aus'} · E-Mail (${Number(receiptStatus.mailboxes)||0} Postfächer), WhatsApp und Scan · Letzter Lauf: <span data-receipt-run>${esc(last)}</span></p>`:''}<div class="fz-toolbar"><div class="fz-pills" role="group" aria-label="Belege filtern">${pill(`Zu klären (${reviewCount})`,'receipt-filter','review',folder)}${pill('Erledigt &amp; Archiv','receipt-filter','done',folder)}<button type="button" class="fz-icon fz-inline-refresh" data-finance-receipt-refresh aria-label="Belege aktualisieren">↻</button></div>
  ${folder==='review'?'<button type="button" class="fz-pill fz-cleanup" data-finance-triage>Altbestand aufräumen</button>':''}</div>
  <div class="fz-list accounting-inbox" aria-label="Belege">${docs.length?docs.map(doc=>receiptCard(doc,{folder,matches,supplier,selected,synthetic})).join(''):empty(folder==='review'?'Keine Belege zu klären.':'Noch keine erledigten Belege.')}</div>${more?'<button type="button" data-finance-more>Mehr anzeigen</button>':''}`;
}

export function invoiceView({invoices,filter,selected}){
  const shown=invoices.filter(item=>filter==='all'||item.state===filter||filter==='open'&&item.state==='late');
  return `<div class="fz-toolbar"><div class="fz-pills" role="group" aria-label="Rechnungen filtern">${Object.entries(invoicePhases).map(([k,label])=>pill(label,'invoice-filter',k,filter)).join('')}</div><button type="button" class="fz-subtle" data-finance-create>Rechnung erstellen</button></div>
    <div class="fz-list" aria-label="Rechnungen">${shown.length?shown.map(({order,invoice,state,caption,payment,key})=>
      `<button type="button" class="fz-row" data-finance-invoice="${esc(key)}" aria-expanded="${selected===key}"><span class="fz-row-main"><strong>${esc(order.source.name||'Ohne Namen')}</strong><small>${esc(invoice.number??'Entwurf')} · ${day(invoice.issueDate)}</small>${state==='paid'&&(payment||invoice.paidAt)?`<small>Bezahlt am ${day(payment?.at??invoice.paidAt)}${payment?.method?' · '+esc(payment.method):''}</small>`:''}</span><span class="fz-row-end">${amount(invoice.totalCents)}${status([state==='late'?'danger':state==='paid'?'good':'neutral',caption])}</span></button>`).join(''):empty('Keine Rechnungen für diese Auswahl.')}</div>`;
}
