const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const when=value=>value?new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Berlin'}).format(new Date(value)):'noch nicht bestätigt';
const money=(cents,currency='EUR')=>Number.isSafeInteger(cents)&&/^[A-Z]{3}$/.test(currency)?new Intl.NumberFormat('de-DE',{style:'currency',currency}).format(cents/100):'—';
const statuses={draft:'Entwurf',unpaid:'Offen',paid:'Bezahlt',canceled:'Storniert'};
const bankStatuses={pending:'Vorgemerkt',completed:'Gebucht',declined:'Abgelehnt',reversed:'Rückbuchung'};
const readStates={failed:'Letzter Abruf fehlgeschlagen · gespeicherter Stand',unknown:'Kein Prüfzeitpunkt vorhanden',stale:'Letzte Prüfung älter als 24 Stunden',checked:'Letzte Prüfung'};
const uploadStates={PENDING:'Übergabe läuft',ACCEPTED:'Upload angenommen · Beleg in Qonto prüfen',FAILED:'Upload fehlgeschlagen',UNKNOWN:'Übergabe unklar · Beleg in Qonto prüfen'};
const supplierStatuses={to_review:'Zur Prüfung',to_pay:'Zu bezahlen',to_approve:'Freigabe erforderlich',awaiting_payment:'Zahlung steht aus',pending:'Zahlung angefragt',scheduled:'Zahlung geplant',paid:'Bezahlt laut Qonto',archived:'Archiviert',rejected:'Abgelehnt',discarded:'Verworfen'};
const entry='accounting/qonto-overview';
const receiptPath=(revision,id)=>'/api/'+entry+'/transaction/'+encodeURIComponent(revision)+(id?'/attachment/'+encodeURIComponent(id):'');

export function mountQontoOverview(root,{api}){
  let generation=0,supplierSequence=0,invoicePage=1,bankPage=1,showBank=false;
  const heading='<div class="card-title"><div><h2>Qonto-Finanzübersicht</h2><small>Rechnungen am Auftrag und Belege zu Qonto-Umsätzen · nur lesend</small></div><div class="actions"><button type="button" class="smallbtn" data-qonto-refresh>Ansicht laden</button><a class="smallbtn" href="https://app.qonto.com/" target="_blank" rel="noopener noreferrer">Qonto öffnen</a></div></div>';
  async function refresh(){
    const token=++generation;
    if(!root.querySelector('[data-qonto-content]'))root.innerHTML=heading+'<div class="card-body" data-qonto-content aria-live="polite"></div>';
    const slot=root.querySelector('[data-qonto-content]');
    slot.setAttribute('aria-busy','true');
    try{
      const query=invoicePage===1&&bankPage===1?'':'?'+new URLSearchParams({invoicePage:String(invoicePage),bankPage:String(bankPage)});
      const data=await api(entry+query);
      if(!root.isConnected||token!==generation)return;
      if(!data?.bank||!Array.isArray(data.invoices))throw Error('invalid view');
      const bank=data.bank;
      const paging=(kind,page,more)=>page>1||more?`<nav class="actions" aria-label="${kind==='bank'?'Kontobewegungen':'Kundenrechnungen'} blättern">${page>1?`<button type="button" class="smallbtn" data-qonto-page="${kind}" data-number="${page-1}">Vorherige Seite</button>`:''}<span>Seite ${page}</span>${more?`<button type="button" class="smallbtn" data-qonto-page="${kind}" data-number="${page+1}">Nächste Seite</button>`:''}</nav>`:'';
      slot.innerHTML=`<p class="hint">Letzter gespeicherter Bankabgleich: ${when(bank.lastSyncAt)}.${bank.stale?' Daten können veraltet sein.':''}</p>
        <details open><summary>Kundenrechnungen am Auftrag (${data.invoices.length}${data.moreInvoices?'+':''})</summary>
          ${data.invoices.length?'<ul class="timeline">'+data.invoices.map(row=>`<li><strong>${esc(row.number)} · ${row.mismatch?'Abweichung prüfen':row.partial?'Teilzahlung im Panel erfasst':esc(statuses[row.status]??'Status unbekannt')}</strong>
           <small>Rechnung: ${money(row.totalCents)}${row.openSource?' · Restbetrag nach erfassten Panel-Zahlungen: '+money(row.openCents):''}${row.dueDate?' · fällig '+esc(row.dueDate):''}</small>
           <small>${esc(readStates[row.checkState])}${row.checkedAt?' · '+when(row.checkedAt):''}</small>
           <button class="smallbtn" type="button" data-order="${esc(row.orderId)}" data-order-tab="payment">Auftrag öffnen</button></li>`).join('')+'</ul>':'<p class="hint">Keine mit einem aktiven Auftrag verknüpfte Qonto-Rechnung im Panel gespeichert.</p>'}
          ${paging('invoices',invoicePage,data.moreInvoices)}
        </details><details ${showBank?'open':''}><summary>Letzte Kontobewegungen und Qonto-Originale (${bank.items.length}${data.moreTransactions?'+':''})</summary>
          ${bank.items.length?'<ul class="timeline">'+bank.items.map(row=>`<li><strong>${esc(row.label||'Umsatz')} · ${row.side==='debit'?'−':''}${money(row.amountCents,row.currency)}</strong>
           <small>${esc(bankStatuses[row.status]??'Status unbekannt')}${row.settledAt?' · '+when(row.settledAt):''}${row.attachmentRequested&&row.cachedAttachmentCount===0?' · beim gespeicherten Stand ohne Beleg':''}</small>
           ${row.uploadState?'<small>'+esc(uploadStates[row.uploadState])+'</small>':''}
           <button class="smallbtn" type="button" data-qonto-receipts="${row.revisionId}">Qonto-Belege abrufen</button><div class="qonto-receipts" aria-live="polite"></div></li>`).join('')+'</ul>':'<p class="hint">Keine Umsätze aus den aktuell verknüpften Qonto-Konten gespeichert.</p>'}
          ${paging('bank',bankPage,data.moreTransactions)}
        </details><details><summary>Lieferantenrechnungen und Belege zur Prüfung</summary>
          <p class="hint">Direkt in Qonto hochgeladene Dokumente sind hier abrufbar. Die Liste zeigt Qontos Status, keine Zahlungsfreigabe.</p>
          <button type="button" class="smallbtn" data-qonto-suppliers="1">Qonto-Dokumente lesen</button><div data-qonto-supplier-status aria-live="polite"></div><div data-qonto-supplier-list></div>
        </details>`;
    }catch{if(root.isConnected&&token===generation)slot.innerHTML='<p class="hint">Die Qonto-Übersicht konnte nicht geladen werden. Der Zahlungsstand wurde nicht geändert.</p>';}
    finally{if(token===generation)slot.removeAttribute('aria-busy');}
  }
  root.addEventListener('click',async event=>{
    if(event.target.closest('[data-qonto-refresh]')){await refresh();return;}
    const pageButton=event.target.closest('[data-qonto-page]');
    if(pageButton){const page=Number(pageButton.dataset.number);if(pageButton.dataset.qontoPage==='bank'){bankPage=page;showBank=true;}else invoicePage=page;await refresh();return;}
    const supplier=event.target.closest('[data-qonto-suppliers]');
    if(supplier&&!supplier.disabled){
      const token=++supplierSequence,list=root.querySelector('[data-qonto-supplier-list]'),status=root.querySelector('[data-qonto-supplier-status]');
      supplier.disabled=true;status.textContent='Qonto-Dokumente werden gelesen …';
      try{
        const result=await api(entry+'/supplier-invoices?page='+encodeURIComponent(supplier.dataset.qontoSuppliers));
        if(!root.isConnected||!list.isConnected||token!==supplierSequence)return;
        status.textContent='Qonto gelesen: '+when(result.observedAt)+' · Seite '+result.page;
        const paging=(page,label)=>`<button type="button" class="smallbtn" data-qonto-suppliers="${page}">${label}</button>`;
        list.innerHTML=(result.items.length?'<ul class="timeline">'+result.items.map(row=>`<li><strong>${esc(row.label)} · ${esc(supplierStatuses[row.status]??'Status unbekannt')}</strong>
          <small>${esc([row.number,row.total&&row.total.value+' '+row.total.currency,row.dueDate&&'fällig '+row.dueDate].filter(Boolean).join(' · '))}</small>
          <small>${row.matched===true?'Kontobewegung in Qonto zugeordnet':row.matched===false?'Keine bestätigte Kontobewegung':'Bankzuordnung unbekannt'}${row.review?' · Abweichung oder Dublette prüfen':''}</small>
          ${row.original?`<a class="smallbtn" href="/api/${entry}/supplier-invoices/${encodeURIComponent(row.id)}/original" target="_blank" rel="noopener noreferrer">Original in Qonto öffnen</a>`:''}</li>`).join('')+'</ul>':'<p class="hint">Qonto meldet auf dieser Seite keine Dokumente.</p>')+
          '<div class="actions">'+(result.page>1?paging(result.page-1,'Vorherige Seite'):'')+(result.nextPage?paging(result.nextPage,'Nächste Seite'):'')+'</div>';
      }catch{if(list.isConnected&&token===supplierSequence)status.textContent='Qonto-Dokumente nicht bestätigt. Gegebenenfalls wird der letzte geladene Stand angezeigt.';}
      finally{supplier.disabled=false;}
      return;
    }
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
