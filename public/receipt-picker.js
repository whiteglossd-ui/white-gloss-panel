import {day,formatMoney,receiptValue} from './finance-data.js';

export function receiptChoices(docs,entry){
  const seen=new Set(),choices=[];
  for(const doc of docs){
    const key=doc.sha256||doc.id;
    if(seen.has(key))continue;
    seen.add(key);
    const value=receiptValue(doc);
    choices.push({id:doc.id,supplier:doc.classification?.partner||doc.aiReview?.partner||'Lieferant offen',
      detail:[formatMoney(value.amount,value.currency),day(value.date),value.source].join(' · '),
      exact:value.amount===entry.amountMinor&&value.currency===(entry.currency||'EUR'),date:value.date||''});
  }
  return choices.sort((a,b)=>Number(b.exact)-Number(a.exact)||b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
}

export function mountReceiptPicker(panel,docs,entry){
  const button=panel.querySelector('[data-pick-receipt]'),field=panel.querySelector('[name=documentId]');
  const choices=receiptChoices(docs,entry);
  const title=c=>c.supplier+' · '+c.detail;
  const current=choices.find(c=>c.id===field.value);
  if(current)button.textContent=title(current);
  button.onclick=()=>{
    const dialog=document.createElement('dialog');
    dialog.className='fz-sheet receipt-picker';dialog.setAttribute('aria-label','Beleg auswählen');
    dialog.innerHTML='<header><h2>Beleg auswählen</h2><button type="button" class="fz-icon" aria-label="Schließen"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header><label>Suche<input type="search" placeholder="Lieferant, Betrag oder Datum"></label><div class="receipt-options"></div>';
    panel.append(dialog);
    dialog.querySelector('header button').onclick=()=>dialog.close();
    const search=dialog.querySelector('input'),options=dialog.querySelector('.receipt-options');
    const render=()=>{
      options.replaceChildren();
      for(const row of [{id:'',supplier:'Kein Beleg',detail:''},...choices]){
        const label=row.detail?title(row):row.supplier;
        if(!label.toLocaleLowerCase('de').includes(search.value.trim().toLocaleLowerCase('de')))continue;
        const pick=document.createElement('button');pick.type='button';pick.textContent=label;
        pick.onclick=()=>{field.value=row.id;button.textContent=label;dialog.close();};options.append(pick);
      }
      if(!options.childElementCount)options.textContent='Kein passender Beleg gefunden.';
    };
    search.oninput=render;render();
    dialog.addEventListener('close',()=>{dialog.remove();button.focus();},{once:true});
    dialog.showModal();search.focus();
  };
}
