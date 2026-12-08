const route='/api/agent/n8n-pilot';
export function mountN8nPilot(root,{configured=false,fetchImpl=globalThis.fetch}={}){
  if(!root)return;
  root.innerHTML=`<section class="card formsection agent-settings" aria-label="White-Gloss Betriebsagent">
    <h2>White-Gloss Betriebsagent</h2>
    <p>n8n-Testbetrieb. Es werden nur erfundene Anfragen verwendet. Der Agent speichert, bucht und versendet nichts im Panel.</p>
    <p data-n8n-status role="status">Testverbindung wird geprüft …</p>
    <div><button type="button" class="primary" data-n8n-case="interior" disabled>Innenaufbereitung testen</button>
    <button type="button" data-n8n-case="ceramic" disabled>Keramik testen</button></div>
    <div data-n8n-result class="assistant-text-preview" aria-live="polite"></div>
  </section>`;
  const status=root.querySelector('[data-n8n-status]'),result=root.querySelector('[data-n8n-result]'),buttons=[...root.querySelectorAll('[data-n8n-case]')];
  let busy=false;
  status.textContent=configured?'Konfiguriert. Wähle einen Testfall, um die Antwort zu prüfen.':'Die n8n-Testverbindung ist noch nicht eingerichtet.';
  for(const button of buttons){
    button.disabled=!configured;
    button.addEventListener('click',async()=>{
      if(!configured||busy)return;
      busy=true;
      for(const action of buttons)action.disabled=true;
      result.textContent='';
      status.textContent='Test läuft …';
      try{
        const response=await fetchImpl(route,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({caseId:button.dataset.n8nCase})});
        const data=await response.json();
        if(!response.ok||data.testOnly!==true||data.caseId!==button.dataset.n8nCase||
            typeof data.summary!=='string'||!Array.isArray(data.missing)||typeof data.replyDraft!=='string')throw Error();
        result.textContent=[data.summary,data.missing.length?'Offen: '+data.missing.join(' · '):'Keine offenen Angaben gemeldet.','Antwortentwurf: '+data.replyDraft].join('\n\n');
        status.textContent='Testentwurf erhalten. Nichts wurde im Panel gespeichert oder verschickt.';
      }catch{status.textContent='Der Test lieferte keinen gültigen Entwurf. Keine automatische Wiederholung.';}
      finally{busy=false;for(const action of buttons)action.disabled=false;}
    });
  }
}
