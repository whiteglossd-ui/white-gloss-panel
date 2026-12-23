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
    root.innerHTML='<form class="card formsection mira-settings"><h2>Mira</h2><p class="hint">Wobei Mira dir hilft:</p>'+Object.entries(labels).map(([id,title])=>'<label class="mira-skill-toggle"><input type="checkbox" name="'+id+'" '+(config.enabled[id]?'checked':'')+'>'+title+'</label>').join('')+
      select('profile','Branche',[['automotive','Fahrzeugpflege'],['trades','Handwerk'],['services','Dienstleistungen']])+select('salutation','Anrede',[['Sie','Sie'],['Du','Du']])+select('tone','Tonfall',[['sachlich','Sachlich'],['freundlich','Freundlich'],['knapp','Kurz und direkt']])+'<details class="mira-mehr"><summary>Kundenbetreuung und Angebotsoptionen</summary><fieldset data-options><legend>Zusatzoptionen für Kundenangebote</legend><div></div><button type="button" data-option-add>Option hinzufügen</button></fieldset></details><button type="submit" class="primary">Speichern</button><p role="status"></p></form>';
    const rows=root.querySelector('[data-options] div');
    function addOption(option){
      const row=document.createElement('fieldset');
      row.dataset.option=option?.id??crypto.randomUUID();
      for(const [key,label,type] of [['title','Bezeichnung','text'],['service','Leistungskennung (optional)','text'],['amountCents','Preis brutto (€)','number'],['minutes','Zusätzliche Minuten','number']]){
        const wrap=document.createElement('label'),input=document.createElement('input');wrap.textContent=label;input.type=type;input.dataset.field=key;
        if(type==='number'){input.min='0';input.step=key==='minutes'?'1':'0.01';}
        input.required=key!=='service';input.value=key==='amountCents'?String((option?.amountCents??0)/100):String(option?.[key]??(key==='minutes'?0:''));wrap.append(input);row.append(wrap);
      }
      const remove=document.createElement('button');remove.type='button';remove.textContent='Option entfernen';remove.onclick=()=>row.remove();row.append(remove);rows.append(row);
    }
    const automation=config.automation??{},panel=document.createElement('fieldset');
    panel.innerHTML='<legend>Proaktive Kundenbetreuung</legend><label><input name="autoDraft" type="checkbox"> Antwortentwürfe für neue Anfragen vorbereiten</label>';
    root.querySelector('[data-options]').after(panel);
    panel.querySelector('input').checked=automation.autoDraft===true;
    for(const [key,label] of [['reminder','Terminerinnerung'],['review','Bewertungseinladung']]){
      const wrap=document.createElement('label'),select=document.createElement('select');wrap.textContent=label;select.name=key;
      for(const [value,title] of [['off','Aus'],['approval','Freigabe nötig'],['auto','Vollautomatisch senden']])select.add(new window.Option(title,value));
      select.value=automation[key]??'off';wrap.append(select);panel.append(wrap);
    }
    const intervalList=document.createElement('div'),plus=document.createElement('button');plus.type='button';plus.textContent='Wartungsintervall hinzufügen';panel.append(intervalList,plus);
    function interval(service='',months=6){
      const row=document.createElement('label');row.textContent='Leistung und Intervall in Monaten';
      const k=document.createElement('input'),n=document.createElement('input'),remove=document.createElement('button');k.placeholder='Leistungskennung';k.value=service;k.required=true;
      n.type='number';n.min='1';n.max='120';n.value=String(months);n.required=true;remove.type='button';remove.textContent='Entfernen';remove.onclick=()=>row.remove();row.append(k,n,remove);intervalList.append(row);
    }
    plus.onclick=()=>interval();for(const [k,n] of Object.entries(automation.intervals??{}))interval(k,n);
    for(const option of config.options??[])addOption(option);
    root.querySelector('[data-option-add]').onclick=()=>addOption();
    root.querySelector('form').onsubmit=async event=>{
      event.preventDefault();const form=event.currentTarget,data=new FormData(form),button=form.querySelector('[type=submit]');button.disabled=true;
      try{await request('/preferences',{automation:{autoDraft:data.has('autoDraft'),review:data.get('review'),reminder:data.get('reminder'),intervals:Object.fromEntries([...intervalList.children].map(row=>[row.children[0].value.trim(),Number(row.children[1].value)]))},options:[...rows.children].map(row=>{const val=k=>row.querySelector('[data-field='+k+']').value;return {id:row.dataset.option,title:val('title'),service:val('service'),amountCents:Math.round(Number(val('amountCents'))*100),minutes:Number(val('minutes'))};}),enabled:Object.fromEntries(Object.keys(labels).map(id=>[id,data.has(id)])),tone:data.get('tone'),profile:data.get('profile'),salutation:data.get('salutation')});form.querySelector('[role=status]').textContent='Gespeichert.';}
      catch(error){form.querySelector('[role=status]').textContent=error.message;}finally{button.disabled=false;}
    };
  }catch(error){root.textContent=error.message;}
}
