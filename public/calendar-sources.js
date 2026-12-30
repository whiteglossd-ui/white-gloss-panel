import {shiftCalendarDay} from './calendar-feed.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const COLORS={blue:'Blau',green:'Grün',orange:'Orange',purple:'Violett',red:'Rot',teal:'Türkis'};
const time=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'medium',timeStyle:'short'});
const date=value=>value&&Number.isFinite(Date.parse(value))?time.format(new Date(value)):'Noch nicht synchronisiert';
const colorOptions=value=>Object.entries(COLORS).map(([id,label])=>`<option value="${id}" ${value===id?'selected':''}>${label}</option>`).join('');
const color=value=>Object.hasOwn(COLORS,value)?value:'blue';
function eventTime(event){return event.allDay?`${event.start.split('-').reverse().join('.')} · ganztägig${Date.parse(event.end)-Date.parse(event.start)>86400000?' bis '+new Date(Date.parse(event.end)-86400000).toISOString().slice(0,10).split('-').reverse().join('.'):''}`:date(event.start)+' – '+date(event.end);}
function calendarFiles(event){
  return (event.files??[]).map(file=>{
    if(!/^[A-Za-z0-9_-]{10,180}$/.test(file.id))return '';
    const url='https://drive.google.com/file/d/'+file.id+'/preview'+(file.key?'?resourcekey='+encodeURIComponent(file.key):'');
    return `<details data-calendar-file><summary>${esc(file.name)}</summary><a class="smallbtn" href="${esc(url)}" target="_blank" rel="noopener noreferrer">In Google Drive öffnen</a></details>`;
  }).join('');
}
function calendarEventsHTML(data,message){
  if(!data.feed&&!data.sources.some(source=>source.enabled))return '';
  const rangeLabel=day=>day.split('-').reverse().join('.');
  const lastDay=new Date(Date.parse(data.range.to)-86400000).toISOString().slice(0,10);
  const rows=data.feed??data.events.map(external=>({external}));
  function row(item){
    const event=item.external;
    if(event)return `<article class="calendar-external-event calendar-source-color-${color(event.color)}"><strong>${esc(event.title)}</strong><span>${esc(eventTime(event))}</span><small>${esc(event.sourceName)}</small>${calendarFiles(event)}</article>`;
    return `<article class="calendar-feed-item"><strong>${esc(item.title)}</strong><span>${esc(rangeLabel(item.day))} · ${esc(item.start??'Ganztägig')}</span>${item.order?`<button class="smallbtn" data-order="${esc(item.order.id)}">Auftrag öffnen</button>`:''}</article>`;
  }
  return `<section class="calendar-sources card" data-calendar-events aria-labelledby="calendar-events-title">
    <h2 id="calendar-events-title">Terminvorschau</h2>
    <details class="calendar-period" ${message?'open':''}><summary>Zeitraum · ${esc(rangeLabel(data.range.from))} – ${esc(rangeLabel(lastDay))}</summary>
      <form class="calendar-source-range" data-calendar-range>
        <label>Von<input type="date" name="from" required value="${esc(data.range.from)}"></label>
        <label>Bis einschließlich<input type="date" name="to" required value="${esc(lastDay)}"></label>
        <button type="submit">Zeitraum anzeigen</button>
      </form>${message?`<p role="alert">${esc(message)}</p>`:''}
    </details>
    <div class="calendar-external-events" aria-label="Termine aus weiteren Kalendern">${rows.length?rows.map(row).join(''):'<p class="hint">Keine Termine in diesem Zeitraum.</p>'}</div>
    ${data.hasMore?'<p class="hint">Die ersten 1.000 Termine werden gezeigt. Bitte den Zeitraum eingrenzen.</p>':''}</section>`;
}
export function calendarSourcesHTML(data,{available=[],message='',error=false,settings=false,subject=''}={}){
  if(!settings)return calendarEventsHTML(data,message);
  const connected=data.connection?.readApproved===true||Boolean(data.connection?.accounts?.length);
  const accounts=data.connection?.accounts??[];
  const accountCards=accounts.map(account=>{
    const sources=data.sources.filter(source=>source.subject===account.subject);
    const choices=available.filter(item=>item.subject===account.subject);
    return `<article class="calendar-account" data-calendar-account-card="${esc(account.subject)}"><header><strong>${esc(account.email)}</strong><div class="actions"><button type="button" data-calendar-reconnect="${esc(account.subject)}">Neu verbinden</button><button type="button" data-calendar-disconnect="${esc(account.subject)}">Trennen</button></div></header>
      ${account.lastError?`<p class="error" role="alert">${esc(account.lastError)}</p><button type="button" data-calendar-reconnect="${esc(account.subject)}">Google-Konto neu verbinden</button>`:''}
      ${choices.length?`<form data-calendar-add="${esc(account.subject)}" class="calendar-source-form"><input type="hidden" name="subject" value="${esc(account.subject)}"><label>Google-Kalender<select name="providerId" aria-label="Google-Kalender ${esc(account.email)}" required><option value="">Bitte auswählen</option>${choices.map(item=>`<option data-subject="${esc(item.subject)}" value="${esc(item.providerId)}">${esc(item.name)}</option>`).join('')}</select></label><label>Name<input name="name" required maxlength="180" placeholder="z. B. Familie"></label><label>Farbe<select name="color">${colorOptions('blue')}</select></label><button type="submit">Lesend hinzufügen</button></form>`:''}
      <div class="calendar-source-list">${sources.length?sources.map(source=>`<article class="calendar-source-item calendar-source-color-${color(source.color)}"><strong>${esc(source.name)}</strong><form data-calendar-source="${esc(source.id)}" class="calendar-source-form"><label>Name<input name="name" required maxlength="180" value="${esc(source.name)}"></label><label>Farbe<select name="color">${colorOptions(source.color)}</select></label><label class="check"><input type="checkbox" name="enabled" ${source.enabled?'checked':''}>Anzeigen</label><label class="check"><input type="checkbox" name="autoSync" ${source.autoSync?'checked':''}>Automatisch abgleichen</label><button type="submit">Speichern</button>${source.enabled?`<button type="button" data-calendar-sync="${esc(source.id)}" ${source.syncing?'disabled':''}>${source.syncing?'Abgleich läuft …':'Jetzt abgleichen'}</button>`:''}</form><p class="hint">Letzter Abgleich: ${esc(date(source.lastSuccessAt))}${!source.autoSync?' · Automatik aus':''}${!source.enabled?' · Ausgeblendet':''}</p>${source.error?`<p class="error">${esc(source.error)} Der gespeicherte Stand kann veraltet sein.</p>`:''}</article>`).join(''):'<p class="hint">Noch keine Kalender dieses Kontos ausgewählt.</p>'}</div></article>`;
  }).join('');
  const orphan=data.sources.filter(source=>!accounts.some(account=>account.subject===source.subject));
  return `<section class="calendar-sources card" data-calendar-sources aria-labelledby="calendar-sources-title"><header><div><h2 id="calendar-sources-title">Weitere Kalender</h2></div><div class="actions">${connected?'<button type="button" data-calendar-available>Google-Kalender auswählen</button>':''}<button type="button" data-calendar-connect>Google-Konto verbinden</button></div></header>
  ${available.length&&accounts.length?'<button type="button" data-calendar-work disabled>Als Terminkalender verwenden</button>':''}
  <p class="hint">Jedes Google-Konto wird einzeln verbunden. Die Kontoauswahl bei Google bleibt Pflicht. Lesender Abgleich alle 15 Minuten.</p>
  ${!connected?'<p class="notice">Für zusätzliche Kalender ist eine Google-Freigabe erforderlich.</p>':''}
  <p class="calendar-sources-message ${error?'error':''}" data-calendar-message role="status">${esc(message)}</p>
  ${accountCards||''}
  ${orphan.length?`<div class="calendar-source-list">${orphan.map(source=>`<article class="calendar-source-item calendar-source-color-${color(source.color)}">${source.account?`<strong>${esc(source.account)} · ${esc(source.name)}</strong>`:`<strong>${esc(source.name)}</strong>`}<form data-calendar-source="${esc(source.id)}" class="calendar-source-form"><label>Name<input name="name" required maxlength="180" value="${esc(source.name)}"></label><label>Farbe<select name="color">${colorOptions(source.color)}</select></label><label class="check"><input type="checkbox" name="enabled" ${source.enabled?'checked':''}>Anzeigen</label><label class="check"><input type="checkbox" name="autoSync" ${source.autoSync?'checked':''}>Automatisch abgleichen</label><button type="submit">Speichern</button>${source.enabled?`<button type="button" data-calendar-sync="${esc(source.id)}" ${source.syncing?'disabled':''}>${source.syncing?'Abgleich läuft …':'Jetzt abgleichen'}</button>`:''}</form><p class="hint">Letzter Abgleich: ${esc(date(source.lastSuccessAt))}${!source.autoSync?' · Automatik aus':''}${!source.enabled?' · Ausgeblendet':''}</p>${source.error?`<p class="error">${esc(source.error)} Der gespeicherte Stand kann veraltet sein.</p>`:''}</article>`).join('')}</div>`:''}
  ${!accounts.length&&!orphan.length?'<p class="hint">Noch keine zusätzlichen Kalender ausgewählt.</p>':''}

  <details class="calendar-familywall"><summary>Google-Familienkalender und FamilyWall verbinden</summary><p>Den Google-Familienkalender kannst du oben auswählen, sobald das verbundene Google-Konto Zugriff hat.</p><p>FamilyWall ist ein eigener Dienst: Erzeuge dort den iCal-Link und füge ihn in Google Kalender unter „Weitere Kalender → Per URL“ hinzu. Wähle den danach in Google sichtbaren Kalender hier aus. Die Aktualisierung wird auch durch Google und FamilyWall bestimmt; sie ist weder sofortig noch in beide Richtungen.</p><a href="https://support.familywall.com/en/support/solutions/articles/47001239518-display-familywall-events-in-google-calendar" target="_blank" rel="noopener noreferrer">Offizielle FamilyWall-Anleitung</a></details></section>`;
}
export function mountCalendarSources(root,{synthetic=false,settings=false,loadFeed=null}={}){
  if(!root)return;
  if(synthetic&&!settings&&!loadFeed)return;
  if(synthetic&&settings){root.innerHTML='<section class="card formsection"><h2>Weitere Kalender</h2><p>Im Testbereich werden keine privaten externen Kalender geladen.</p></section>';return;}
  let data=null,available=[],busy=false,range='',generation=0,subject='';
  async function api(path='',body){const response=await fetch('/api/calendar-sources'+path,{credentials:'same-origin',method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json().catch(()=>({error:'Kalenderantwort konnte nicht gelesen werden.'}));if(!response.ok)throw Error(value.error||'Kalenderzugriff fehlgeschlagen.');return value;}
  function render(message='',error=false){if(root.isConnected&&data){root.innerHTML=calendarSourcesHTML(data,{available,message,error,settings,subject});root.setAttribute('aria-busy',String(busy));}}
  async function showAvailable(){
    const result=await api('/available',data.connection?.accounts?.length?{all:true}:{});
    available=result.items;
    await load();
    const failed=result.accountErrors??[];
    render(failed.length?failed.map(item=>item.error).join(' '):available.length?'Kalender auswählen und einzeln aktivieren.':'Keine freigegebenen Kalender gefunden.',Boolean(failed.length));
  }
  function selectedCalendar(select=root.querySelector('[name=providerId]')){
    if(!select?.value)return null;
    const account=select.closest('form')?.querySelector('[name=subject]')?.value||select.selectedOptions[0]?.dataset.subject||'';
    return available.find(item=>item.providerId===select.value&&(!account||item.subject===account))??null;
  }
  async function fetchFeed(query){
    const params=new URLSearchParams(query),from=params.get('from')||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(new Date());
    const to=params.get('to')||shiftCalendarDay(from,7);
    if(!(to>from&&Date.parse(to)-Date.parse(from)<=366*86400000))throw Error('Bitte bis zu zwölf Monate auswählen.');
    const {events,sources}=await loadFeed(from,to);
    return {...sources,feed:events};
  }
  async function load(nextRange=range){const token=++generation,result=loadFeed?await fetchFeed(nextRange):await api(nextRange);if(token===generation&&root.isConnected){data=result;range=nextRange;}}
  async function run(action){if(busy)return;busy=true;root.setAttribute('aria-busy','true');try{await action();}catch(error){if(root.isConnected){if(data)render(error.message,true);else root.innerHTML=`<section class="card formsection"><h2>Weitere Kalender</h2><p role="alert">${esc(error.message)}</p><button type="button" data-calendar-reload>Erneut laden</button></section>`;}}finally{busy=false;root.setAttribute('aria-busy','false');}}
  root.addEventListener('toggle',event=>{
    const details=event.target;if(!details.matches?.('[data-calendar-file]'))return;
    if(!details.open){details.querySelector('iframe')?.remove();return;}
    if(details.querySelector('iframe'))return;
    const frame=document.createElement('iframe');frame.title=details.querySelector('summary').textContent;
    frame.referrerPolicy='no-referrer';frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms');
    frame.src=details.querySelector('a').href;details.insertBefore(frame,details.querySelector('a'));
  },true);
  root.addEventListener('click',event=>{
    const target=event.target.closest('button');if(!target)return;
    if(target.hasAttribute('data-calendar-reload')){event.stopPropagation();void run(async()=>{await load();render();});}
    if(target.hasAttribute('data-calendar-disconnect')){void run(async()=>{
      const chosen=target.getAttribute('data-calendar-disconnect')||root.querySelector('[data-calendar-account]')?.value;
      const account=data.connection?.accounts?.find(item=>item.subject===chosen);
      if(!chosen||!window.confirm((account?.email||'Dieses Google-Konto')+' vom Kalender trennen?'))return;
      await api('/disconnect',{subject:chosen});
      subject='';available=[];await load();if(data.connection.accounts.length)await showAvailable();else render('Google-Konto getrennt.');
    });return;}
    if(target.hasAttribute('data-calendar-reconnect')||target.hasAttribute('data-calendar-connect')){event.stopPropagation();void run(async()=>{const response=await fetch('/auth/calendar/start',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'}),value=await response.json();if(!response.ok)throw Error(value.error||'Google-Verbindung konnte nicht gestartet werden.');const url=new URL(value.authorizationUrl);if(url.origin!=='https://accounts.google.com')throw Error('Google-Anmeldeadresse ist ungültig.');if(root.isConnected)location.assign(url.href);});return;}
    if(target.hasAttribute('data-calendar-work')){void run(async()=>{
      const selected=[...root.querySelectorAll('[data-calendar-add] [name=providerId]')].map(select=>selectedCalendar(select)).find(item=>item?.writable);if(!selected?.writable)throw Error('Bitte einen eigenen Kalender auswählen.');
      await api('/work-calendar',{subject:selected.subject,calendarId:selected.providerId});
      const field=document.querySelector('#settingsform [name=calendarId]');if(field)field.value=selected.providerId;
      subject=selected.subject;
      await load();render('Arbeitskalender gespeichert. Schreibabgleich in den Verbindungen prüfen.');
    });return;}
    if(target.hasAttribute('data-calendar-available')){event.stopPropagation();void run(async()=>{await showAvailable();root.querySelector('[name=providerId]')?.focus();});}
    if(target.hasAttribute('data-calendar-sync')){event.stopPropagation();void run(async()=>{try{await api('/sync',{id:target.dataset.calendarSync});await load();render('Kalender erfolgreich lesend abgeglichen.');}catch(error){await load();render(error.message,true);}});}
  });
  root.addEventListener('change',event=>{if(event.target.name==='providerId'){const selected=selectedCalendar(event.target);const work=root.querySelector('[data-calendar-work]');
    if(work)work.disabled=!selected?.writable;
    if(selected?.subject)subject=selected.subject;
    if(selected&&!selected.writable)root.querySelector('[data-calendar-message]').textContent='Nur lesend freigegeben. Für Termine bitte einen eigenen Kalender wählen.';
    else root.querySelector('[data-calendar-message]').textContent='';const field=event.target.closest('form')?.querySelector('[name=name]');if(field&&selected)field.value=selected.name;}});
  root.addEventListener('submit',event=>{
    const form=event.target;if(!form.matches('[data-calendar-add],[data-calendar-source],[data-calendar-range]'))return;event.preventDefault();event.stopPropagation();
    void run(async()=>{
      const fields=new FormData(form);
      if(form.hasAttribute('data-calendar-range')){
        const from=String(fields.get('from')),through=String(fields.get('to'));
        if(through<from)throw Error('Das Enddatum liegt vor dem Beginn.');
        const to=new Date(Date.parse(through)+86400000).toISOString().slice(0,10);
        await load('?'+new URLSearchParams({from,to}));render();
        root.querySelector('.calendar-period summary')?.focus();return;
      }
      const id=form.dataset.calendarSource,value={id,subject:fields.get('subject')||selectedCalendar()?.subject||undefined,providerId:fields.get('providerId'),name:fields.get('name'),color:fields.get('color'),enabled:id?fields.get('enabled')==='on':true,autoSync:id?fields.get('autoSync')==='on':true};
      const result=await api('/source',value);await load();render('Kalenderquelle gespeichert.');if(!id){try{await api('/sync',{id:result.id});await load();render('Kalender gespeichert und lesend abgeglichen.');}catch(error){await load();render('Kalender gespeichert. '+error.message,true);}}
    });
  });
  root.innerHTML='<section class="card formsection" aria-busy="true"><h2>Weitere Kalender</h2><p>Gespeicherten Kalenderstand laden …</p></section>';void run(async()=>{
    await load();
    const here=new URL(window.location.href),selected=here.searchParams.get('kalenderkonto');
    if(settings&&selected&&data.connection?.accounts?.some(account=>account.subject===selected)){
      subject=selected;here.searchParams.delete('kalenderkonto');window.history.replaceState(window.history.state,'',here);
    }
    render();if(settings&&data.connection?.accounts?.length)await showAvailable();
  });
}
