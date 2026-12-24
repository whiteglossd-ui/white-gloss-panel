import {dilutionCalculatorHTML,mountDilutionCalculator} from './dilution.js';
import {mountWorkshop,workshopShortcuts} from './workshop.js';
const workshopGrant='workshop.operate';
const escape=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const profiles={werkstatt:[workshopGrant,'orders.read','orders.note','appointments.read'],buero:['orders.read','customers.read','appointments.read'],partner:['partner.auftrag']};
async function api(path,body){
  const r=await fetch(path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store'});
  const data=await r.json();if(!r.ok)throw Object.assign(new Error(data.error||'Anfrage fehlgeschlagen.'),{status:r.status});return data;
}
function matrix(grants,selected){
  return '<fieldset><legend>Berechtigungen</legend><label>Rollenprofil als Vorlage<select name="profile"><option value="">Individuell</option><option value="werkstatt">Werkstatt</option><option value="buero">Büro</option><option value="partner">Partner</option></select></label>'+Object.entries(grants).map(([id,label])=>'<label><input type="checkbox" name="permission" value="'+escape(id)+'" '+(selected.includes(id)?'checked':'')+'>'+escape(label)+'</label>').join('')+'</fieldset>';
}
export async function mountAccessSettings(root,endpoint='/api/team'){
  if(!root)return;
  async function load(message='',link=''){
    const {grants,accounts}=await api(endpoint);
    root.innerHTML='<details class="card formsection"><summary>Mitarbeiter und Rechte</summary><p role="status"></p><div data-link></div>'+accounts.map(a=>a.editable===false?'<p>'+escape(a.email)+' · vom Betreiber verwaltet</p>':'<details><summary>'+escape(a.email)+(a.enabled?'':' · Gesperrt')+'</summary><form data-id="'+escape(a.id)+'" data-revision="'+a.revision+'"><label><input type="checkbox" name="enabled" '+(a.enabled?'checked':'')+'>Zugang aktiv</label>'+matrix(grants,a.permissions)+'<button type="submit" value="update">Rechte speichern</button> <button type="submit" value="reset">Neuer Einrichtungslink</button></form></details>').join('')+'<details><summary>Mitarbeiter hinzufügen</summary><form><label>E-Mail-Adresse<input type="email" name="email" maxlength="180" required></label>'+matrix(grants,[])+'<button type="submit" value="create">Zugang erstellen</button></form></details></details>';
    if(message){root.querySelector('details').open=true;root.querySelector('[role=status]').textContent=message;}
    if(link){const label=document.createElement('label'),input=document.createElement('input');label.textContent='Einmaliger Einrichtungslink · 24 Stunden gültig';input.readOnly=true;input.value=link;label.append(input);root.querySelector('[data-link]').append(label);}
  }
  root.onchange=e=>{const el=e.target;
    if(el.name==='profile'&&Object.hasOwn(profiles,el.value)){for(const box of el.form.querySelectorAll('[name="permission"]'))box.checked=profiles[el.value].includes(box.value);return;}
    if(el.name!=='permission')return;el.form.elements.profile.value='';
    if(el.value==='orders.note'&&el.checked)el.form.querySelector('[value="orders.read"]').checked=true;
    if(el.value==='orders.read'&&!el.checked)el.form.querySelector('[value="orders.note"]').checked=false;
  };
  root.onsubmit=async e=>{
    e.preventDefault();e.stopPropagation();const form=e.target,data=new FormData(form),action=e.submitter?.value||(form.dataset.id?'update':'create');
    try{const response=await api(endpoint,{action,email:data.get('email'),permissions:data.getAll('permission'),enabled:data.has('enabled'),id:form.dataset.id,revision:Number(form.dataset.revision)});
      await load('Zugang gespeichert.',response.activationUrl);
    }catch(error){root.querySelector('[role=status]').textContent=error.message;}
  };
  try{await load();}catch(error){root.textContent=error.message;}
}
const work=document.querySelector('#team-work');
if(work){
  const status=document.querySelector('#team-status'),modules={orders:'Aufträge',appointments:'Termine',customers:'Kundenkontakte'};
  const special={team:['team.manage','Mitarbeiterverwaltung'],bank:['bank.assign','Bankkonto'],datenkern:['datenkern.ansehen','Webseite & Preise'],partner:['partner.auftrag','Partneraufträge']};
  const isWorkshop=()=>who?.permissions.includes(workshopGrant);
  const openWorkshop=async(id,pane)=>{
    const seq=++sequence,container=work.querySelector('[data-list]');if(!container)return;
    active='today';await mountWorkshop(container,id,pane,{api,back:()=>show('today'),active:()=>seq===sequence});
  };
  let token=new URLSearchParams(location.hash.slice(1)).get('einrichten'),who,active='',next=null,sequence=0,datenkern=null;
  // 2E-5: „Webseite & Preise“ nur mit Recht (der Server bietet es nur mit Schalter an). Oberfläche und Stile kommen erst
  // beim Öffnen und nur über den Mitarbeiter-Weg; die Rolle nennt der Server. Veröffentlichen bleibt beim Betreiber.
  async function mountDatenkern(panel,seq){
    // Erst die Rolle: Anmeldung und Recht prüft der Server (401 → Anmeldung, 403/503 nennen den Grund), dann Datei und Stile.
    const {rolle}=await api('/api/team-work/datenkern/rolle');
    if(seq!==sequence||!panel.isConnected)return;
    if(!document.querySelector('link[data-datenkern-ui]')){
      const link=document.createElement('link');link.rel='stylesheet';link.href='/api/team-work/datenkern-ui.css';link.dataset.datenkernUi='';document.head.append(link);
    }
    const {createDatenkernClient,mountDatenkernUi}=await import('/api/team-work/datenkern-ui.mjs');
    if(seq!==sequence||!panel.isConnected)return;
    const client=createDatenkernClient(window.fetch.bind(window),{base:'/api/team-work/datenkern'});
    datenkern=mountDatenkernUi(panel,{client,role:rolle==='betreiber'?'betreiber':'mitarbeiter'});
  }
  // Partnerbetrieb: nur Auto, Leistung und Hinweis. Kundendaten schickt der Server hier nie mit.
  function zeigePartner(container,items){
    const stand={offen:'Neu',angenommen:'Angenommen',fertig:'Fertig'};
    container.innerHTML=items.map(row=>'<article class="card"><h3>'+escape(row.leistung)+'</h3><p>'+escape([row.fahrzeug,stand[row.status]??row.status].join(' · '))+'</p>'+(row.hinweis?'<p>'+escape(row.hinweis)+'</p>':'')+'<form data-partner="'+escape(row.id)+'" data-version="'+row.version+'"><label>Rückmeldung<textarea name="rueckmeldung" maxlength="600">'+escape(row.rueckmeldung)+'</textarea></label><button value="angenommen">Annehmen</button> <button value="fertig">Fertig melden</button></form></article>').join('')||'Keine Partneraufträge.';
  }
  if(token)history.replaceState(null,'',location.pathname);
  function login(){
    document.querySelector('#team-title').textContent='Mitarbeiterzugang';
    document.querySelector('#team-login-back').hidden=false;
    work.innerHTML='<form class="card formsection"><label>E-Mail-Adresse<input type="email" name="email" maxlength="180" autocomplete="username" required></label><label>'+ (token?'Neues Passwort (mindestens 15 Zeichen)':'Passwort')+'<input type="password" name="password" autocomplete="'+(token?'new-password':'current-password')+'" minlength="'+(token?15:1)+'" maxlength="128" required></label><button class="primary">'+(token?'Zugang einrichten':'Anmelden')+'</button></form>';
  }
  async function show(module,append=false){
    active=module;const seq=++sequence;
    datenkern?.destroy();datenkern=null;
    const container=work.querySelector('[data-list]');
    if(!container)return;
    if(!append){container.replaceChildren();work.querySelector('[data-more]').hidden=true;}
    if(module==='today'||module==='dilution'){
      work.querySelectorAll('[data-module]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.module===module)));
      if(module==='dilution'){container.innerHTML=dilutionCalculatorHTML();mountDilutionCalculator(container);return;}
      const {day,orders,appointments}=await api('/api/team-work/today');if(seq!==sequence)return;
      const time=value=>new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'}).format(new Date(value));
      container.innerHTML=`<section class="card"><h2>Mein Tag</h2><p>${escape(day.split('-').reverse().join('.'))}</p>
        ${who.permissions.includes('appointments.read')?`<h3>Termine</h3>${appointments.length?'<ul>'+appointments.map(a=>'<li>'+escape(time(a.start)+' · '+a.title)+'</li>').join('')+'</ul>':'<p>Keine Termine heute.</p>'}`:''}
        ${(who.permissions.includes('orders.read')||isWorkshop())?`<h3>Werkstatt</h3>${orders.length?orders.map(o=>isWorkshop()?workshopShortcuts(o):'<p>'+escape(o.title+' · '+o.detail)+'</p>').join(''):'<p>Keine laufenden Werkstattaufträge.</p>'}`:''}</section>`;
      return;
    }
    if(module==='team'){
      const panel=document.createElement('section');container.append(panel);
      work.querySelectorAll('[data-module]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.module===module)));
      await mountAccessSettings(panel,'/api/team-work/team');if(panel.isConnected)panel.querySelector('details')?.setAttribute('open','');return;
    }
    if(module==='partner'){
      const {items}=await api('/api/team-work/partner');if(seq!==sequence)return;zeigePartner(container,items);
      work.querySelectorAll('[data-module]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.module===module)));return;
    }
    if(module==='datenkern'){
      const panel=document.createElement('section');panel.id='datenkern';container.append(panel);
      work.querySelectorAll('[data-module]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.module===module)));
      await mountDatenkern(panel,seq);return;
    }
    const data=await api('/api/team-work/'+module+'?offset='+(append?next:0));
    if(seq!==sequence||!work.querySelector('[data-list]'))return;
    const list=work.querySelector('[data-list]');if(!append)list.replaceChildren();
    work.querySelectorAll('[data-module]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.module===module)));
    if(module==='bank'){
      const {bankCard}=await import('./accounting.js');if(seq!==sequence)return;
      list.innerHTML=data.items.map(row=>bankCard(row,data.documents)).join('')||'Keine gespeicherten Bankumsätze.';
      return;
    }
    for(const row of data.items){
      if(isWorkshop()&&module==='orders'){list.insertAdjacentHTML('beforeend',workshopShortcuts(row));continue;}
      const detail=module==='appointments'?[row.start,row.end].map(d=>new Date(d).toLocaleString('de-DE',{timeZone:'Europe/Berlin'})).join(' – '):[row.detail,row.email,row.phone].filter(Boolean).join(' · ');
      list.insertAdjacentHTML('beforeend','<article class="card"><h3>'+escape(row.title)+'</h3><p>'+escape(detail)+'</p>'+(module==='orders'&&who.permissions.includes('orders.note')?'<details><summary>Notiz hinzufügen</summary><form data-order="'+escape(row.id)+'" data-version="'+row.version+'"><label>Auftragsnotiz<textarea name="note" maxlength="2000" required></textarea></label><button>Notiz speichern</button></form></details>':'')+'</article>');
    }
    if(!list.children.length)list.textContent='Keine Einträge.';
    next=data.next;work.querySelector('[data-more]').hidden=next===null;
  }
  async function session(){
    who=await api('/api/team-work/session');
    document.querySelector('#team-title').textContent='Arbeitsbereich';
    document.querySelector('#team-login-back').hidden=true;
    const daily=isWorkshop()||who.permissions.includes('orders.read')||who.permissions.includes('appointments.read');
    const allowed=[...(daily?['today']:[]),...Object.keys(modules).filter(m=>who.permissions.includes(m+'.read')),...((isWorkshop()||who.permissions.includes('orders.read'))?['dilution']:[]),...Object.keys(special).filter(m=>who.permissions.includes(special[m][0]))];
    const names={...modules,today:'Mein Tag',dilution:'Mischrechner'};
    work.innerHTML='<header><strong>'+escape(who.email)+'</strong> <button data-logout>Abmelden</button></header><nav aria-label="Arbeitsbereiche">'+allowed.map(m=>'<button data-module="'+m+'">'+(names[m]??special[m][1])+'</button>').join('')+'</nav><div data-list></div><button hidden data-more>Weitere laden</button>';
    if(isWorkshop()&&/^#auftrag=[a-f0-9-]{36}$/i.test(location.hash))await openWorkshop(location.hash.slice(9),'intake');
    else if(allowed.length)await show(allowed[0]);else status.textContent='Noch keine Bereiche freigegeben.';
  }
  function failed(error){status.textContent=error.message;if(error.status===401){sequence++;who=null;login();}}
  work.onsubmit=async e=>{if(e.defaultPrevented||e.target.closest('#datenkern'))return;e.preventDefault();const form=e.target,data=Object.fromEntries(new FormData(form));
    try{if(form.hasAttribute('data-bank-classify')){
        await api('/api/team-work/bank/classify',{revisionId:Number(form.dataset.bankClassify),version:Number(form.dataset.version),category:data.category,documentId:data.documentId||null,note:data.note});
        if(active==='bank')await show('bank');status.textContent='Zuordnung gespeichert.';
      }else if(form.dataset.partner){
        const {items}=await api('/api/team-work/partner',{id:form.dataset.partner,version:Number(form.dataset.version),status:e.submitter?.value||'angenommen',rueckmeldung:data.rueckmeldung});
        zeigePartner(work.querySelector('[data-list]'),items);status.textContent='Gespeichert.';
      }else if(form.dataset.order){await api('/api/team-work/orders/note',{id:form.dataset.order,version:Number(form.dataset.version),note:data.note});await show('orders');status.textContent='Notiz gespeichert.';}
      else{await api(token?'/api/team-activate':'/api/team-login',{...data,token});token=null;status.textContent='';await session();}
    }catch(error){failed(error);}
  };
  work.onclick=async e=>{const b=e.target.closest('button');if(!b)return;
    try{if(b.hasAttribute('data-logout')){await api('/api/team-work/logout',{});sequence++;who=null;status.textContent='Abgemeldet.';login();}
      else if(b.dataset.shopOrder)await openWorkshop(b.dataset.shopOrder,b.dataset.shopPane);else if(b.dataset.module)await show(b.dataset.module);else if(b.hasAttribute('data-more'))await show(active,true);
    }catch(error){failed(error);}
  };
  if(token)login();else session().catch(error=>{if(error.status===401)login();else failed(error);});
}
