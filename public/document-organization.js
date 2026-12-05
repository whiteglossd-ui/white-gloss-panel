import {esc} from './chat-ui.js';

const providerLabels={
  ready:'Der gewählte KI-Dienst ist für die Dokumentzuordnung freigegeben.',
  unconfigured:'Für die KI-Zuordnung fehlt der Anbieterzugang.',
  changed:'Der gewählte KI-Anbieter benötigt eine Freigabe für die Dokumentzuordnung.',
  unverified:'Die KI-Verbindung ist noch ungeprüft.'
};

export function organizationControls(setup){
  if(!setup)return '';
  const readyLabel={ready:'aktiv',unconfigured:'KI-Zugang fehlt',changed:'Anbieterfreigabe fehlt',unverified:'Verbindungsprüfung fehlt'};
  const run=setup.lastRun;
  const stamp=run&&new Date(run.at);
  const activity=stamp&&Number.isFinite(stamp.getTime())?`<p>Letzter Lauf am ${esc(stamp.toLocaleString('de-DE'))}. Neu erfasst: ${Number(run.indexed)} · Zugeordnet: ${Number(run.assigned)} · Zu prüfen: ${Number(run.review)} · Fehlgeschlagen: ${Number(run.failed)}.</p>`:'';
  return `<section class="document-organization-controls"><p>Automatische Zuordnung · ${setup.enabled?(readyLabel[setup.providerState]??'aktiv'):'pausiert'}</p>
    <p>Der Hintergrundlauf ordnet bestehende und neue Dateien nach Dokumentart und eindeutiger Auftragsnummer zu. Manuelle Zuordnungen haben Vorrang.</p>
    ${activity}<p>${esc(providerLabels[setup.providerState]??'')} ${setup.providerState==='ready'?'':'<a href="#settings-ki">KI-Verbindung öffnen</a>'}</p>
    <p>${setup.contents?'Für unklare PDFs und Bilder darf die KI das Original einsehen.':'Der KI-Dienst erhält nur Dateiname, Typ und Quelle.'}</p>
    ${setup.synthetic?'':`<button type="button" class="smallbtn" data-org-contents="${setup.contents?'off':'on'}">${setup.contents?'Dateiinhalte sperren':'PDF- und Bildinhalte freigeben'}</button>
    ${setup.providerState==='changed'?'<button type="button" class="smallbtn" data-org-provider>Gewählten KI-Dienst freigeben</button>':''}
    <button type="button" class="smallbtn" data-org-toggle="${setup.enabled?'off':'on'}">${setup.enabled?'Zuordnung pausieren':'Zuordnung aktivieren'}</button>`}
    </section>`;
}

export function categoryOptions(categories=[]){
  return `<template data-org-categories><select name="category" required>${categories.map(value=>`<option>${esc(value)}</option>`).join('')}</select></template>`;
}

export async function mountOrganizationSettings(root,{api,synthetic,toast}){
  if(!root)return;
  async function load(){
    root.setAttribute('aria-busy','true');
    try{
      const data=await api('document-organization/settings');
      if(root.isConnected)root.innerHTML=organizationControls({...data,synthetic});
    }catch(error){
      if(root.isConnected){
        root.innerHTML=`<p role="alert">${esc(error.message)}</p><button type="button" data-reload>Erneut laden</button>`;
        root.querySelector('[data-reload]').addEventListener('click',load,{once:true});
      }
    }finally{root.removeAttribute('aria-busy');}
  }
  bindOrganization(root,{synthetic,refresh:load,toast});
  await load();
}

export function organizationRow(doc){
  const a=doc.organization??{};
  const status=({processing:'KI prüft',review:'Zuordnung prüfen',pending:'Zur Zuordnung vorgemerkt',failed:'KI-Prüfung fehlgeschlagen'})[a.status??'pending'];
  const origin=({ai:'KI',owner:'Manuell',source:'Quelle'})[a.actor];
  const basis=({content:'Dateiinhalt',metadata:'Dateiname'})[a.basis];
  const summary=[a.category,origin,basis,status,!doc.wg&&a.wg?a.wg:''].filter(Boolean).join(' · ');
  const retry=a.status==='failed'?`<button type="button" class="smallbtn" data-org-retry="${esc(doc.id)}" data-org-version="${Number(a.version)||0}">KI-Prüfung wiederholen</button>`:'';
  return `<span class="document-organization-status">${esc(summary)}</span>${retry}
    <button type="button" class="smallbtn" data-org-edit="${esc(doc.id)}" data-org-current="${esc(a.category)}" data-org-wg="${esc(a.wg)}" data-org-fixed="${doc.orderId?'1':'0'}" data-org-version="${Number(a.version)||0}" aria-label="Zuordnung bearbeiten: ${esc(doc.name)}">Zuordnung bearbeiten</button>`;
}

export function bindOrganization(root,{synthetic=false,refresh,toast}){
  let dialog;
  async function post(path,body){
    const response=await fetch('/api/document-organization/'+path+(synthetic?'?test=true':''),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!response.ok){const error=await response.json().catch(()=>({}));throw Error(error.error||'Zuordnung konnte nicht gespeichert werden.');}
  }
  async function click(event){
    const retry=event.target.closest('[data-org-retry]');
    if(retry){
      retry.disabled=true;
      try{await post('retry',{id:retry.dataset.orgRetry,version:Number(retry.dataset.orgVersion)});await refresh();}
      catch(error){toast?.(error.message,{error:true});}finally{retry.disabled=false;}
      return;
    }
    const toggle=event.target.closest('[data-org-toggle],[data-org-contents],[data-org-provider]');
    if(toggle){
      toggle.disabled=true;
      try{
        const change=toggle.hasAttribute('data-org-provider')?{approveProvider:true}:toggle.hasAttribute('data-org-contents')?{contents:toggle.dataset.orgContents==='on'}:{enabled:toggle.dataset.orgToggle==='on'};
        await post('settings',change);await refresh();
      }
      catch(error){toast?.(error.message,{error:true});}finally{toggle.disabled=false;}
      return;
    }
    const button=event.target.closest('[data-org-edit]');
    if(!button||dialog?.open)return;
    const options=root.querySelector('[data-org-categories]')?.content.firstElementChild;
    if(!options)return;
    dialog=document.createElement('dialog');dialog.className='modal';
    dialog.setAttribute('aria-label','Dokument zuordnen');
    dialog.innerHTML='<form class="modalbody"><h2>Dokument zuordnen</h2><label data-type>Dokumentart</label><label>Auftragsnummer<input name="wg" maxlength="24" placeholder="WG-000123"></label><p role="alert"></p><div class="actions"><button type="button" data-close>Abbrechen</button><button class="primary" type="submit">Zuordnung speichern</button></div></form>';
    const form=dialog.querySelector('form'),selector=options.cloneNode(true);
    form.querySelector('[data-type]').append(selector);selector.value=button.dataset.orgCurrent||'Sonstiges';
    form.elements.wg.value=button.dataset.orgWg||'';form.elements.wg.readOnly=button.dataset.orgFixed==='1';
    const modal=dialog;
    modal.addEventListener('close',()=>{modal.remove();dialog=null;if(button.isConnected)button.focus();},{once:true});
    modal.querySelector('[data-close]').addEventListener('click',()=>modal.close());
    form.addEventListener('submit',async submit=>{
      submit.preventDefault();const save=form.querySelector('[type=submit]');if(save.disabled)return;save.disabled=true;
      try{
        await post('assign',{id:button.dataset.orgEdit,version:Number(button.dataset.orgVersion),category:selector.value,wg:form.elements.wg.value.trim()});
        modal.close();await refresh();
      }catch(error){form.querySelector('[role=alert]').textContent=error.message;}finally{save.disabled=false;}
    });
    root.append(modal);modal.showModal();
  }
  root.addEventListener('click',click);
  return ()=>{root.removeEventListener('click',click);dialog?.close();};
}
