import {euroCents} from './pricing.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const euro=cents=>new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR',minimumFractionDigits:cents%100?2:0,maximumFractionDigits:2}).format(cents/100);
const when=value=>new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Berlin'}).format(new Date(value))+' Uhr';
const input=cents=>(cents/100).toFixed(cents%100?2:0).replace('.',',');

/** Was die Webseite gerade zeigt, in einem Satz. */
export function webseiteStatus({revision,webseite}){
  if(!revision)return 'Die Webseite zeigt hier ihre bisherigen Preise.';
  if(webseite?.revision===revision)return 'Die Webseite zeigt die zuletzt veröffentlichten Preise.';
  return 'Veröffentlicht. Die Webseite übernimmt die Preise normalerweise innerhalb von zwei Minuten.';
}
const liste=new Intl.ListFormat('de-DE',{type:'unit'});
const unterschiede=(state,preise)=>liste.format(state.preise.filter(row=>Number.isSafeInteger(preise[row.key])&&preise[row.key]!==row.online).map(row=>`${row.name} ${euro(preise[row.key])}`));
const change=(name,from,to)=>`<li><span>${esc(name)}</span><strong><s><span class="visually-hidden">bisher </span>${euro(from)}</s> <span class="visually-hidden">neu </span>${euro(to)}</strong></li>`;

export function webseiteLiveHTML(state,{synthetic=false,entwurf={}}={}){
  const rows=state.preise.map(row=>({...row,neu:row.nurWebseite?entwurf[row.key]??row.online:row.panel}));
  const changes=rows.filter(row=>row.neu!==row.online),krumm=changes.filter(row=>row.neu%100!==0||row.neu<100);
  const off=synthetic?'disabled':'';
  return `<h2>Weitere Preise auf der Webseite</h2>
    <p class="hint">Hier geht es um ${esc(liste.format(state.preise.filter(row=>!row.nurWebseite).map(row=>row.name)))} und die Lederreparatur. Pakete, Größenfaktoren und die Extras des Preis-Konfigurators veröffentlichst du unter „Webseite &amp; Preise“.</p>
    <p role="status">${webseiteStatus(state)}${state.publishedAt?` Stand ${when(state.publishedAt)}.`:''}</p>
    <details class="webseite-gruppe" ${Object.keys(entwurf).length?'open':''}><summary>Preise der Lederreparatur, die nur auf der Webseite stehen</summary><div class="grid2">${rows.filter(row=>row.nurWebseite).map(row=>`<label>${esc(row.name)} in €<input inputmode="decimal" data-nur-webseite="${row.key}" value="${input(row.neu)}" ${off}></label>`).join('')}</div></details>
    ${changes.length?`<h3>${changes.length===1?'1 Preis wird':`${changes.length} Preise werden`} auf der Webseite geändert</h3><ul class="webseite-aenderungen">${changes.map(row=>change(row.name,row.online,row.neu)).join('')}</ul>
      <p class="hint">Alle Beträge sind Ab-Preise inkl. MwSt. und gelten für jede Fahrzeugklasse. Bestehende Anfragen, Angebote und Rechnungen bleiben gleich.</p>
      ${krumm.length?`<p class="notice">Auf der Webseite sind nur ganze Euro möglich. Bitte ändern: ${krumm.map(row=>esc(row.name)).join(', ')}.</p>`:''}`
    :'<p>Webseite und Panel haben dieselben Preise. Ändere oben einen Preis und speichere ihn, dann kannst du ihn hier veröffentlichen.</p>'}
    <div class="error" role="alert" data-webseite-fehler></div>
    <div class="actions"><button type="button" class="primary" data-webseite-veroeffentlichen ${off||!changes.length||krumm.length?'disabled':''}>Auf der Webseite veröffentlichen</button></div>
    ${state.verlauf.length>1?`<details class="webseite-gruppe"><summary>Frühere Preise wiederherstellen</summary><ul class="webseite-verlauf">${state.verlauf.slice(1).map(item=>`<li><span>Fassung ${item.revision} vom ${when(item.publishedAt)}<br><small>${esc(unterschiede(state,item.preise)||'Gleiche Preise wie jetzt')}</small></span><button type="button" data-webseite-zurueck="${item.revision}" ${off}>Wieder veröffentlichen</button></li>`).join('')}</ul><p class="hint">Das ändert nur die Webseite. Die Preise im Panel bleiben, wie sie sind.</p></details>`:''}`;
}

export async function mountWebseiteLive(root,{api,synthetic=false,toast=()=>{},wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  if(!root)return;
  let state,entwurf={};
  const alive=()=>root.isConnected;
  const fail=error=>{const box=root.querySelector('[data-webseite-fehler]');if(box)box.textContent=error.message;};
  const paint=()=>{root.innerHTML=webseiteLiveHTML(state,{synthetic,entwurf});};
  // Nach dem Veröffentlichen kurz mitlesen, bis die Webseite die neue Fassung meldet.
  async function follow(){
    for(let tries=0;tries<12&&alive()&&state.revision&&state.webseite?.revision!==state.revision;tries++){
      await wait(15_000);if(!alive())return;
      try{const next=await api('webseite-live');if(!alive())return;if(next.webseite?.revision===next.revision&&!Object.keys(entwurf).length){state=next;paint();return;}}catch{return;}
    }
  }
  async function send(body,message){
    const buttons=[...root.querySelectorAll('button')];buttons.forEach(button=>{button.disabled=true;});
    try{state=await api('webseite-live',{revision:state.revision,...body});entwurf={};if(!alive())return;paint();toast(message);void follow();}
    catch(error){if(alive()){paint();fail(error);}}
  }
  root.addEventListener('change',event=>{
    const field=event.target.closest?.('[data-nur-webseite]');if(!field)return;
    event.stopPropagation();
    try{const cents=euroCents(field.value),row=state.preise.find(item=>item.key===field.dataset.nurWebseite);if(cents===row.online)delete entwurf[row.key];else entwurf[row.key]=cents;paint();}
    catch(error){fail(error);}
  });
  root.addEventListener('click',event=>{
    if(synthetic)return;
    const back=event.target.closest?.('[data-webseite-zurueck]');
    if(back)return void send({action:'restore',aus:Number(back.dataset.webseiteZurueck)},'Frühere Preise sind wieder veröffentlicht.');
    if(event.target.closest?.('[data-webseite-veroeffentlichen]')){
      const nurWebseite=Object.fromEntries(state.preise.filter(row=>row.nurWebseite).map(row=>[row.key,entwurf[row.key]??row.online]));
      void send({action:'publish',preisVersion:state.preisVersion,nurWebseite},'Preise für die Webseite veröffentlicht.');
    }
  });
  try{state=await api('webseite-live');if(alive())paint();}
  catch(error){if(alive())root.innerHTML=`<h2>Weitere Preise auf der Webseite</h2><p class="error" role="alert">${esc(error.message)}</p>`;}
}
