const rootPath='accounting/qonto-overview/friday';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value.split('-').reverse().join('.'):'Datum unbekannt';
const time=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Berlin'}).format(new Date(value)):'nicht bestätigt';
const count=value=>Number.isSafeInteger(value)&&value>=0?String(value):'—';
const statuses={to_pay:'Zu bezahlen',to_review:'Zur Prüfung',to_approve:'Freigabe erforderlich',awaiting_payment:'Zahlung steht aus',pending:'Zahlung angefragt',scheduled:'Zahlung geplant'};
const groups=[['open','Offene Lieferantenrechnungen'],['approval','Freigaben in Qonto'],['pending','Bereits im Zahlungslauf'],['review','In Qonto zuerst prüfen']];
const tomorrowSort=(a,b)=>(a.dueDate||'9999-12-31').localeCompare(b.dueDate||'9999-12-31');

export function mountFridayOverview(root,{api}){
  let generation=0,local=null,items=new Map(),next=null,busy=false,providerAt=null,retryPage=1;
  root.innerHTML=`<div class="card-title"><div><h2>Dein Finanz-Freitag</h2><p>Belege klären und fällige Lieferantenrechnungen in Qonto prüfen. Hier wird nichts gebucht oder bezahlt.</p></div><button type="button" class="smallbtn" data-friday-refresh>Aktualisieren</button></div>
    <section aria-label="Belege im Panel"><h3>Belege im Panel</h3><div data-friday-receipts aria-live="polite"></div><div class="actions"><button type="button" class="smallbtn" data-view="finance-receipts">Belege zuordnen</button><button type="button" class="smallbtn" data-view="finance-review">Unklare Bankzuordnungen prüfen</button></div></section>
    <section class="sectiongap" aria-label="Lieferantenrechnungen in Qonto"><h3>Lieferantenrechnungen in Qonto</h3><p class="hint" data-friday-status aria-live="polite"></p><div data-friday-rows></div><div class="actions"><button class="smallbtn" type="button" data-friday-next hidden>Weitere Seite lesen</button><a class="smallbtn" href="https://app.qonto.com/" target="_blank" rel="noopener noreferrer">Qonto öffnen</a></div></section>`;
  const receipts=root.querySelector('[data-friday-receipts]'),state=root.querySelector('[data-friday-status]'),rows=root.querySelector('[data-friday-rows]'),more=root.querySelector('[data-friday-next]');
  function renderRows(){
    const itemsList=[...items.values()].sort(tomorrowSort);
    rows.innerHTML=groups.map(([key,label])=>{
      const list=itemsList.filter(item=>item.action===key);
      if(!list.length)return '';
      return `<h4>${label} (${list.length})</h4><ul class="timeline">${list.map(item=>{
        const priority=item.dueDate&&local&&key==='open'?(item.dueDate<local.today?' · überfällig':item.dueDate<=local.friday?' · bis Freitag':''):'';
        const payable=item.payable&&typeof item.payable.value==='string'&&/^[A-Z]{3}$/.test(item.payable.currency)?item.payable.value+' '+item.payable.currency:'';
        return `<li><strong>${esc(item.label||'Qonto-Dokument')}${item.number?' · '+esc(item.number):''}</strong><small>${esc(statuses[item.status]??'Status unbekannt')} · ${item.dueDate?'fällig '+day(item.dueDate):'Fälligkeit unbekannt'}${priority}</small>${(payable&&key==='open')?'<small>Offen laut Qonto: '+esc(payable)+'</small>':''}${item.original&&/^[a-f0-9-]{36}$/i.test(item.id)?`<a class="smallbtn" href="/api/accounting/qonto-overview/supplier-invoices/${item.id}/original" target="_blank" rel="noopener noreferrer">Original prüfen</a>`:''}</li>`;
      }).join('')}</ul>`;
    }).join('');
  }
  async function loadPage(token,page){
    busy=true;more.disabled=true;
    state.textContent='Qonto-Stand wird gelesen …';
    try{
      const data=await api(rootPath+'/suppliers?page='+page);
      if(!root.isConnected||token!==generation)return;
      if(data?.page!==page||!Array.isArray(data.items)||!(data.nextPage===null||data.nextPage===page+1))throw Error('invalid page');
      for(const row of data.items)items.set(row.id,row);
      providerAt=data.observedAt;next=data.nextPage;retryPage=null;
      renderRows();
      state.textContent='Qonto gelesen: '+time(providerAt)+(next?' · Teilansicht, weitere Seite verfügbar.':items.size?' · Alle Seiten für diese Ansicht gelesen.':' · Qonto meldet keine offenen Prüffälle in dieser Ansicht.');
    }catch{
      if(!root.isConnected||token!==generation)return;
      next=null;retryPage=page;
      state.textContent='Qonto-Liste nicht vollständig bestätigt. '+(providerAt?'Letzter geladener Teilstand: '+time(providerAt)+'.':'Bitte in Qonto prüfen.');
    }finally{
      if(token===generation){busy=false;more.disabled=false;more.hidden=!next&&!retryPage;more.textContent=retryPage?'Erneut versuchen':'Weitere Seite lesen';}
    }
  }
  async function refresh(){
    const token=++generation;
    busy=true;local=null;items=new Map();next=null;providerAt=null;retryPage=1;rows.textContent='';more.hidden=true;
    receipts.textContent='Panel-Belege werden gelesen …';
    await Promise.all([loadPage(token,1),(async()=>{
      try{
        const data=await api(rootPath);
        if(!root.isConnected||token!==generation)return;
        if(!data?.receipts||!data?.friday)throw Error('invalid receipts');
        local=data;
        const f=data.receipts;
        receipts.innerHTML=`<p class="hint">Stand: ${time(data.observedAt)} · Belegtag: ${day(data.friday)}</p><ul><li>${count(f.invoices)} erkannte Rechnungen zuordnen</li><li>${count(f.cash)} Barbelege abgleichen</li><li>${count(f.review)} unklare Belege prüfen</li><li>${count(f.pending)} Belege warten auf die Erkennung</li></ul>`;
        renderRows();
      }catch{if(root.isConnected&&token===generation)receipts.textContent='Belegstand im Panel nicht bestätigt. Bitte direkt in der Belegablage prüfen.';}
    })()]);
  }
  root.addEventListener('click',event=>{
    if(event.target.closest('[data-friday-refresh]'))void refresh();
    else if(event.target.closest('[data-friday-next]')&&!busy&&(next||retryPage))void loadPage(generation,next||retryPage);
  });
  void refresh();
  return refresh;
}
