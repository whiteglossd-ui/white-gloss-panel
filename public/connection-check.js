const labels={ok:'Geprüft',error:'Fehler',missing:'Nicht eingerichtet',previous:'Zuletzt bestätigt',unchecked:'Ungeprüft'};
// Erst was Aufmerksamkeit braucht, dann was läuft.
const groups=[['Braucht dich',['error','missing']],['Noch nicht geprüft',['unchecked']],['Läuft',['ok','previous']]];
export async function mountConnectionCheck(root,{synthetic=false}={}){
  if(!root)return;
  const button=document.createElement('button'),list=document.createElement('div'),status=document.createElement('p');
  button.type='button';button.className='smallbtn';button.textContent='Verbindungen prüfen';
  status.setAttribute('role','status');
  root.replaceChildren(button,status,list);
  async function load(live){
    button.disabled=true;status.textContent=live?'Verbindungen werden geprüft …':'';
    try{
      const response=await fetch('/api/ki-assistent/connections'+(synthetic?'?test=true':''),live?{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}:{});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'Status ist nicht verfügbar.');
      const connection=item=>{
        const row=document.createElement(item.section?'a':'div'),tag=document.createElement('small');
        if(item.section)row.setAttribute('href','#settings-'+item.section);
        row.className='connection-row';row.dataset.state=item.state;row.textContent=item.label;
        tag.textContent=labels[item.state];row.append(tag);
        if(item.hint){const hint=document.createElement('span');hint.className='sub connection-detail';hint.textContent=item.hint;row.append(hint);}
        return row;
      };
      list.className='connection-groups';
      list.replaceChildren(...groups.flatMap(([title,states])=>{
        const rows=result.rows.filter(item=>states.includes(item.state));
        if(!rows.length)return [];
        const group=document.createElement('section'),heading=document.createElement('h2');
        heading.textContent=`${title} (${rows.length})`;group.append(heading,...rows.map(connection));
        return [group];
      }));
      status.textContent=live?result.reply:'';
    }catch(error){status.textContent=error.message;}finally{button.disabled=synthetic;}
  }
  button.addEventListener('click',()=>load(true));await load(false);
}
