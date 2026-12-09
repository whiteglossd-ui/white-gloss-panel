import {esc,monthNow} from './finance-data.js';

export function mountFinanceClose(root,{api,toast,synthetic}){
  if(synthetic){root.textContent='Der Monatsabschluss verwendet ausschließlich Geschäftsdaten.';return;}
  root.innerHTML=`<section class="fz-card"><h2>Monatsabschluss</h2><label>Monat <input type="month" data-fz-month value="${monthNow()}"></label><div data-fz-period></div><p data-fz-close-status role="status"></p></section>`;
  const month=root.querySelector('[data-fz-month]'),body=root.querySelector('[data-fz-period]'),status=root.querySelector('[data-fz-close-status]');
  let current=null,serial=0,busy=false;
  async function load(){
    const token=++serial,value=month.value;if(!value)return;
    body.textContent='Monatsstand wird geladen …';status.textContent='';
    try{
      const [books,questions]=await Promise.all([api('books?month='+encodeURIComponent(value)),api('advisor/questions')]);
      if(token!==serial||!root.isConnected)return;
      current=books;
      const view=books.view,open=questions.items.filter(q=>!q.reviewed_at),relevant=view.items.filter(item=>item.status!=='pending'&&item.status!=='declined');
      const complete=relevant.filter(i=>i.resolution&&!i.resolution.stale&&(i.kind!=='bank'||i.remaining===0)).length;
      const percentage=relevant.length?Math.round(100*complete/relevant.length):null;
      const closed=view.period?.kind==='close'&&!view.period.changed;
      body.innerHTML=`<div class="fz-progress"><strong>${percentage===null?'Keine Buchungsquellen':percentage+' % vollständig'}</strong>
        ${percentage===null?'':`<progress value="${percentage}" max="100" aria-label="Vollständigkeit"></progress>`}</div>
        ${view.problems.length?`<h3>Offene Prüfpunkte</h3><ul>${view.problems.slice(0,8).map(problem=>`<li>${esc(problem)}</li>`).join('')}</ul>${view.problems.length>8?`<p>${view.problems.length-8} weitere Prüfpunkte in der Monatsbuchhaltung.</p>`:''}`:'<p>Keine offenen Buchungsprüfungen.</p>'}
        ${open.length?`<p><a href="/kanzlei?rueckfragen=1">${open.length} offene Kanzlei-Rückfragen</a></p>`:''}
        <div class="fz-detail-actions"><a class="button" href="/buchhaltung">Buchungen &amp; Abgleich prüfen</a><a class="button" href="/kanzlei?ansicht=kanzlei">Kanzlei-Freigaben &amp; GoBD-Nachweise</a>
        ${closed?`<a class="button" href="/api/books/period?id=${view.period.id}" download>Abschlussnachweis herunterladen</a><button type="button" class="primary" data-fz-export>DATEV-Export erstellen</button>`:
        `<a class="button" href="/buchhaltung">Abschluss prüfen und bestätigen</a>`}</div>`;
    }catch(error){if(token===serial){current=null;body.textContent='';status.textContent=error.message;}}
  }
  month.addEventListener('change',()=>void load());
  body.addEventListener('click',async event=>{
    const button=event.target.closest('[data-fz-export]');if(!button||busy||!current||current.view.month!==month.value)return;
    busy=true;button.disabled=true;month.disabled=true;
    try{
      const result=await api('books/export',{month:month.value,version:current.version});
      status.replaceChildren(...(result.ids??[result.id]).map((id,index)=>{
        const link=document.createElement('a');link.className='button';link.href='/api/books/download?id='+encodeURIComponent(id);link.textContent='DATEV-Datei '+(index+1)+' herunterladen';return link;
      }));
      toast('DATEV-Export erstellt.');
    }catch(error){status.textContent=error.message;}finally{busy=false;month.disabled=false;if(button.isConnected)button.disabled=false;}
  });
  void load();
}
