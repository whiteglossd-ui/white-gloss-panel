import {esc,monthNow} from './finance-data.js';

export function mountFinanceClose(root,{api,toast,synthetic}){
  if(synthetic){root.textContent='Der Monatsabschluss verwendet ausschließlich Geschäftsdaten.';return;}
  const [year,index]=monthNow().split('-').map(Number),previous=new Date(Date.UTC(year,index-2,1)).toISOString().slice(0,7);
  root.innerHTML=`<section class="fz-card"><h2>Monatsabschluss</h2><label>Monat <input type="month" data-fz-month value="${previous}"></label><div data-fz-period></div><p data-fz-close-status role="status"></p></section>`;
  const month=root.querySelector('[data-fz-month]'),body=root.querySelector('[data-fz-period]'),status=root.querySelector('[data-fz-close-status]');
  let current=null,serial=0,busy=false;
  async function load(){
    const token=++serial,value=month.value;if(!value)return;
    body.textContent='Monatsstand wird geladen …';status.textContent='';
    try{
      const [books,questions]=await Promise.all([api('books?month='+encodeURIComponent(value)),api('advisor/questions')]);
      if(token!==serial||!root.isConnected)return;
      current=books;
      const monthParam=encodeURIComponent(value);
      const view=books.view,open=questions.items.filter(q=>!q.reviewed_at),relevant=view.items.filter(item=>item.status!=='pending'&&item.status!=='declined');
      const complete=relevant.filter(i=>i.resolution&&!i.resolution.stale&&(i.kind!=='bank'||i.remaining===0)).length;
      const percentage=relevant.length?Math.round(100*complete/relevant.length):null;
      const closed=view.period?.kind==='close'&&!view.period.changed;
      const canClose=!closed&&!view.period?.changed&&view.month<monthNow()&&!view.problems.length
        &&!view.positions.items.some(item=>item.uncertain);
      const closingForm=canClose?`<form class="fz-form" data-fz-close><label>Abschlussnotiz<textarea name="note" required minlength="8" maxlength="800" rows="2"></textarea></label>
        <label class="fz-toggle"><input type="checkbox" name="complete" required> Kontoauszüge, Bar- und Kartenzahlungen und Belege sind vollständig geprüft.</label>
        <button type="submit" class="primary">Monat festschreiben</button></form>`:'';
      const shareable=view.items.filter(item=>item.kind==='document'&&!item.missing&&!item.resolution?.stale&&item.category&&item.category!=='UNCLEAR');
      body.innerHTML=`<div class="fz-progress"><strong>${percentage===null?'Keine Buchungsquellen':percentage+' % vollständig'}</strong>
        ${percentage===null?'':`<progress value="${percentage}" max="100" aria-label="Vollständigkeit"></progress>`}</div>
        ${view.problems.length?`<h3>Offene Prüfpunkte</h3><ul>${view.problems.slice(0,8).map(problem=>`<li>${esc(problem)}</li>`).join('')}</ul>${view.problems.length>8?`<p>${view.problems.length-8} weitere Prüfpunkte in der Monatsbuchhaltung.</p>`:''}`:'<p>Keine offenen Buchungsprüfungen.</p>'}
        ${open.length?`<p><a href="/kanzlei?rueckfragen=1">${open.length} offene Kanzlei-Rückfragen</a></p>`:''}
        ${shareable.length?`<details class="fz-period-share"><summary>Belege für die Kanzlei freigeben</summary>
          ${shareable.slice(0,12).map(item=>`<p><span>${esc(item.label)}</span> <button type="button" class="fz-subtle" data-fz-share="${esc(item.id)}">Freigeben</button></p>`).join('')}
          ${shareable.length>12?`<a href="#finance-receipts">Weitere Belege prüfen</a>`:''}</details>`:''}
        <div class="fz-detail-actions"><a class="button" href="/buchhaltung?month=${monthParam}">Buchungen &amp; Abgleich prüfen</a><a class="button" href="/kanzlei?ansicht=kanzlei">Kanzlei-Freigaben &amp; GoBD-Nachweise</a>
        ${closed?`<a class="button" href="/api/books/period?id=${view.period.id}" download>Abschlussnachweis herunterladen</a><button type="button" class="primary" data-fz-export>DATEV-Export erstellen</button>`:
        `<a class="button" href="/buchhaltung?month=${monthParam}">Abschlussdetails öffnen</a>`}</div>${closingForm}`;
    }catch(error){if(token===serial){current=null;body.textContent='';status.textContent=error.message;}}
  }
  month.addEventListener('change',()=>void load());
  body.addEventListener('click',async event=>{
    const button=event.target.closest('[data-fz-export],[data-fz-share]');if(!button||busy||!current||current.view.month!==month.value)return;
    busy=true;button.disabled=true;month.disabled=true;
    try{
      if(button.dataset.fzShare){
        await api('accounting/advisor-share',{documentId:button.dataset.fzShare,shared:true});
        button.textContent='Freigegeben';button.removeAttribute('data-fz-share');status.textContent='Für Kanzleizugänge freigegeben.';return;
      }
      const result=await api('books/export',{month:month.value,version:current.version});
      status.replaceChildren(...(result.ids??[result.id]).map((id,index)=>{
        const link=document.createElement('a');link.className='button';link.href='/api/books/download?id='+encodeURIComponent(id);link.textContent='DATEV-Datei '+(index+1)+' herunterladen';return link;
      }));
      toast('DATEV-Export erstellt.');
    }catch(error){status.textContent=error.message;}finally{busy=false;month.disabled=false;if(button.isConnected)button.disabled=false;}
  });
  body.addEventListener('submit',async event=>{
    const form=event.target.closest('[data-fz-close]');if(!form)return;
    event.preventDefault();event.stopPropagation();
    if(busy||!current||current.view.month!==month.value)return;
    const fields=new FormData(form),button=event.submitter;
    busy=true;month.disabled=true;if(button)button.disabled=true;
    try{
      await api('books/close',{version:current.version,month:month.value,complete:fields.get('complete')==='on',note:fields.get('note')});
      toast('Monatsabschluss gespeichert.');await load();
    }catch(error){status.textContent=error.message;}finally{busy=false;month.disabled=false;if(button?.isConnected)button.disabled=false;}
  });
  void load();
}
