const labels={sales_leads:'Anfragen & Angebote',operations_calendar:'Aufträge & Kalender',communications:'Kommunikation',finance_accounting:'Finanzen & Belege',cloud_documents:'Cloud & Dokumente'};
export async function mountMiraSkillSettings(root,{synthetic}){
  if(!root)return;
  async function request(path='',body){
    const response=await fetch('/api/ki-assistent/skills'+path+(synthetic?'?test=true':''),body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
    const result=await response.json();if(!response.ok)throw Error(result.error||'Mira-Einstellungen konnten nicht geladen werden.');return result;
  }
  try{
    const {config}=await request();if(!root.isConnected)return;
    const select=(name,label,values)=>'<label>'+label+'<select name="'+name+'">'+values.map(([id,text])=>'<option value="'+id+'" '+(config[name]===id?'selected':'')+'>'+text+'</option>').join('')+'</select></label>';
    root.innerHTML='<form class="card formsection"><h2>Mira-Skills</h2>'+Object.entries(labels).map(([id,title])=>'<label class="mira-skill-toggle"><input type="checkbox" name="'+id+'" '+(config.enabled[id]?'checked':'')+'>'+title+'</label>').join('')+
      select('profile','Branche',[['automotive','Fahrzeugpflege'],['trades','Handwerk'],['services','Dienstleistungen']])+select('salutation','Anrede',[['Sie','Sie'],['Du','Du']])+select('tone','Tonfall',[['sachlich','Sachlich'],['freundlich','Freundlich'],['knapp','Kurz und direkt']])+'<button>Einstellungen speichern</button><p role="status"></p></form>';
    root.querySelector('form').onsubmit=async event=>{
      event.preventDefault();const form=event.currentTarget,data=new FormData(form),button=form.querySelector('button');button.disabled=true;
      try{await request('/preferences',{enabled:Object.fromEntries(Object.keys(labels).map(id=>[id,data.has(id)])),tone:data.get('tone'),profile:data.get('profile'),salutation:data.get('salutation')});form.querySelector('[role=status]').textContent='Gespeichert.';}
      catch(error){form.querySelector('[role=status]').textContent=error.message;}finally{button.disabled=false;}
    };
  }catch(error){root.textContent=error.message;}
}
