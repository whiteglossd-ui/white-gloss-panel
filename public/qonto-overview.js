const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const when=value=>value?new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Berlin'}).format(new Date(value)):'noch nicht bestätigt';
const money=(cents,currency='EUR')=>Number.isSafeInteger(cents)&&/^[A-Z]{3}$/.test(currency)?new Intl.NumberFormat('de-DE',{style:'currency',currency}).format(cents/100):'—';
const statuses={draft:'Entwurf',unpaid:'Offen',paid:'Bezahlt',canceled:'Storniert'};
const bankStatuses={pending:'Vorgemerkt',completed:'Gebucht',declined:'Abgelehnt',reversed:'Rückbuchung'};
const readStates={failed:'Letzter Abruf fehlgeschlagen · gespeicherter Stand',unknown:'Kein Prüfzeitpunkt vorhanden',stale:'Letzte Prüfung älter als 24 Stunden',checked:'Letzte Prüfung'};
const uploadStates={PENDING:'Übergabe läuft',ACCEPTED:'Upload angenommen · Beleg in Qonto prüfen',FAILED:'Upload fehlgeschlagen',UNKNOWN:'Übergabe unklar · Beleg in Qonto prüfen'};
const entry='accounting/qonto-overview';
const receiptPath=(revision,id)=>'/api/'+entry+'/transaction/'+encodeURIComponent(revision)+(id?'/attachment/'+encodeURIComponent(id):'');

export function mountQontoOverview(root,{api}){
  let generation=0;
  const heading='<div class="card-title"><div><h2>Qonto-Finanzübersicht</h2><small>Rechnungen am Auftrag und Belege zu Qonto-Umsätzen · nur lesend</small></div><div class="actions"><button type="button" class="smallbtn" data-qonto-refresh>Ansicht laden</button><a class="smallbtn" href="https://app.qonto.com/" target="_blank" rel="noopener noreferrer">Qonto öffnen</a></div></div>';
  async function refresh(){
    const token=++generation;
    if(!root.querySelector('[data-qonto-content]'))root.innerHTML=heading+'<div class="card-body" data-qonto-content aria-live="polite"></div>';
    const slot=root.querySelector('[data-qonto-content]');
    slot.setAttribute('aria-busy','true');
    try{
      const data=await api(entry);
      if(!root.isConnected||token!==generation)return;
      if(!data?.bank||!Array.isArray(data.invoices))throw Error('invalid view');
      const bank=data.bank;
      slot.innerHTML=`<p class="hint">Letzter gespeicherter Bankabgleich: ${when(bank.lastSyncAt)}.${bank.stale?' Daten können veraltet sein.':''}</p>
        <details open><summary>Kundenrechnungen am Auftrag (${data.invoices.length}${data.moreInvoices?'+':''})</summary>
          ${data.invoices.length?'<ul class="timeline">'+data.invoices.map(row=>`<li><strong>${esc(row.number)} · ${row.mismatch?'Abweichung prüfen':row.partial?'Teilzahlung im Panel erfasst':esc(statuses[row.status]??'Status unbekannt')}</strong>
           <small>Rechnung: ${money(row.totalCents)}${row.openSource?' · Restbetrag nach erfassten Panel-Zahlungen: '+money(row.openCents):''}${row.dueDate?' · fällig '+esc(row.dueDate):''}</small>
           <small>${esc(readStates[row.checkState])}${row.checkedAt?' · '+when(row.checkedAt):''}</small>
           <button class="smallbtn" type="button" data-order="${esc(row.orderId)}" data-order-tab="payment">Auftrag öffnen</button></li>`).join('')+'</ul>':'<p class="hint">Keine mit einem aktiven Auftrag verknüpfte Qonto-Rechnung im Panel gespeichert.</p>'}
        </details><details><summary>Letzte Kontobewegungen und Qonto-Originale (${bank.items.length}${data.moreTransactions?'+':''})</summary>
          ${bank.items.length?'<ul class="timeline">'+bank.items.map(row=>`<li><strong>${esc(row.label||'Umsatz')} · ${row.side==='debit'?'−':''}${money(row.amountCents,row.currency)}</strong>
           <small>${esc(bankStatuses[row.status]??'Status unbekannt')}${row.settledAt?' · '+when(row.settledAt):''}${row.attachmentRequested&&row.cachedAttachmentCount===0?' · beim gespeicherten Stand ohne Beleg':''}</small>
           ${row.uploadState?'<small>'+esc(uploadStates[row.uploadState])+'</small>':''}
           <button class="smallbtn" type="button" data-qonto-receipts="${row.revisionId}">Qonto-Belege abrufen</button><div class="qonto-receipts" aria-live="polite"></div></li>`).join('')+'</ul>':'<p class="hint">Keine Umsätze aus den aktuell verknüpften Qonto-Konten gespeichert.</p>'}
        </details><p class="hint">Lieferantenrechnungen und Belege ohne zugeordnete Kontobewegung weiterhin direkt in Qonto öffnen.</p>`;
    }catch{if(root.isConnected&&token===generation)slot.innerHTML='<p class="hint">Die Qonto-Übersicht konnte nicht geladen werden. Der Zahlungsstand wurde nicht geändert.</p>';}
    finally{if(token===generation)slot.removeAttribute('aria-busy');}
  }
  root.addEventListener('click',async event=>{
    if(event.target.closest('[data-qonto-refresh]')){await refresh();return;}
    const button=event.target.closest('[data-qonto-receipts]');if(!button||button.disabled)return;
    const slot=button.nextElementSibling,revision=button.dataset.qontoReceipts;
    button.disabled=true;slot.textContent='Qonto-Belege werden gelesen …';
    try{
      const result=await api(entry+'/transaction/'+encodeURIComponent(revision));
      slot.innerHTML=result.items.length?result.items.map(file=>`<a class="smallbtn" href="${receiptPath(revision,file.id)}" target="_blank" rel="noopener noreferrer">Original: ${esc(file.name)}</a>`).join(' '):'Qonto meldet zu diesem Umsatz keine Anhänge.';
    }catch{slot.textContent='Die Belege konnten nicht bestätigt werden. Bitte direkt in Qonto prüfen.';}
    finally{button.disabled=false;}
  });
  void refresh();
  return refresh;
}
