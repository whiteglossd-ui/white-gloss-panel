import {openReceiptPreview} from './receipt-preview.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=cents=>new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(cents/100);
const date=value=>value?new Date(value).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin'}):'';
export function mountBankReview(root,{api,synthetic}){
  let items=[],busy=false,sequence=0;
  async function refresh(){
    if(!root.isConnected||busy||synthetic)return;const mine=++sequence;
    try{
      const data=await api('accounting/bank/review');
      if(!root.isConnected||mine!==sequence)return;items=data.items;
      root.innerHTML='<div class="actions"><button type="button" data-bank-hunt>Belege suchen</button></div>'+(items.length?'<h2>Bankzuordnung prüfen</h2>'+items.map(b=>`<article class="card bank-review-case" data-bank-case="${b.revisionId}">
        <div><h3>${esc(b.label||'Abbuchung')}</h3><strong>−${money(b.amount)}</strong><small>${date(b.date)} · ${esc(b.reference)}</small><p><span class="badge warn">Gelb</span> ${esc(b.reason)}</p></div>
        <div>${b.documents.map(d=>`<div class="bank-review-option"><strong>${esc(d.name)}</strong><small>${esc(d.partner)} · ${date(d.date)} · ${money(d.amount)}</small><div><button type="button" class="smallbtn" data-bank-preview="${esc(d.id)}">Ansehen</button> <button type="button" class="primary" data-bank-choose="${esc(d.id)}">Diesen Beleg zuordnen</button> ${['application/pdf','image/jpeg','image/png'].includes(d.mime)?`<button type="button" data-bank-attach="${esc(d.id)}">Zuordnen und an Qonto anhängen</button>`:''}</div></div>`).join('')}</div></article>`).join(''):'');
      if(data.missingCount){
        root.insertAdjacentHTML('beforeend',`<details class="card"><summary>Rot · Buchungen ohne passenden Beleg (${Number(data.missingCount)})</summary>${data.missing.map(b=>`<p><strong>${esc(b.label||'Abbuchung')}</strong> · ${date(b.date)} · ${money(b.amount)} <small>${esc(b.reference)}</small></p>`).join('')}${data.missingCount>data.missing.length?'<small>Die neuesten 100 Buchungen werden angezeigt.</small>':''}</details>`);
      }
    }catch(error){if(mine===sequence)root.textContent=error.message;}
  }
  root.addEventListener('click',async event=>{
    const button=event.target.closest('button'),card=button?.closest('[data-bank-case]');if(busy||!button)return;
    if(button.hasAttribute('data-bank-hunt')){
      busy=true;button.disabled=true;let message;
      try{const r=await api('accounting/bank/hunt',{});message=r.skipped?'Qonto-Verbindung zuerst prüfen.':Number(r.searched)+' Dateien geprüft, '+Number(r.imported)+' Kandidaten zur Belegprüfung hinzugefügt.';}
      catch(error){message=error.message;}finally{busy=false;await refresh();report(message);}
      return;
    }
    if(!card)return;
    const bank=items.find(b=>b.revisionId===Number(card.dataset.bankCase));
    const doc=bank?.documents.find(d=>d.id===(button.dataset.bankPreview||button.dataset.bankChoose||button.dataset.bankAttach));if(!doc)return;
    if(button.dataset.bankPreview){openReceiptPreview({url:'/api/accounting/document/'+doc.id,mime:doc.mime,name:doc.name,opener:button,sourceRoot:root});return;}
    busy=true;sequence++;button.disabled=true;
    let message='Zuordnung gespeichert.';
    try{const result=await api('accounting/bank/review',{revisionId:bank.revisionId,version:bank.version,category:'OPERATING_EXPENSE',documentId:doc.id,...(button.dataset.bankAttach?{attach:true}:{})});
      if(result.attachment)message=result.attachment.status==='ACCEPTED'?'Grün · Beleg an Qonto übergeben, kanzleibereit.':'Zuordnung gespeichert. Qonto-Upload: '+result.attachment.detail;
    }
    catch(error){message=error.message;}
    finally{busy=false;await refresh();report(message);}
  });
  function report(message){if(root.isConnected){const status=document.createElement('p');status.setAttribute('role','status');status.textContent=message;root.prepend(status);}}
  void refresh();return refresh;
}
