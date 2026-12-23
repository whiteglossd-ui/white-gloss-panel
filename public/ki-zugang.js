// „ChatGPT“ auf der Seite „KI & Mira“: sehen, was verbunden ist, Kundendaten freigeben oder sperren, Verbindung trennen.
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const arten={webseite:['Webseite','Liest Inhalte und legt Entwürfe an. Sieht nie Kundendaten.'],panel:['Panel lesen','Liest Aufträge, Termine und Zahlen. Ändert nichts.']};
const datum=value=>new Date(value).toLocaleDateString('de-DE',{day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Berlin'});

export function kiZugangHTML(zugang,{synthetic=false}={}){
  const off=synthetic?'disabled':'';
  if(!zugang.eingerichtet)return `<section class="card formsection ki-zugang"><h2>ChatGPT</h2><p class="hint">Der Zugang für ChatGPT ist auf dem Server nicht eingerichtet. Mira funktioniert unabhängig davon.</p></section>`;
  const verbunden=zugang.verbindungen.length>0;
  return `<section class="card formsection ki-zugang"><div class="card-title"><h2>ChatGPT</h2><span class="badge ${verbunden?'good':''}">${verbunden?'Verbunden':'Nicht verbunden'}</span></div>
    <p class="hint">Veröffentlichen, löschen und Nachrichten senden kann ChatGPT nie. Das ist auf dem Server gesperrt.</p>
    ${verbunden?`<ul class="ki-verbindungen">${zugang.verbindungen.map(item=>{const [name,text]=arten[item.art]??arten.panel;
      return `<li><div><strong>${name}</strong><span>${text}</span><small>Gültig bis ${esc(datum(item.bis))}</small></div><button type="button" data-ki-trennen="${esc(item.id)}" aria-label="Verbindung „${name}“ trennen" ${off}>Trennen</button></li>`;}).join('')}</ul>`:''}
    <label class="ki-schalter"><span><strong>Kundendaten zeigen</strong><small>${zugang.kundendaten?'ChatGPT darf Namen, Kontakte und Nachrichten lesen.':'Namen, Kontakte und Nachrichten sind gesperrt.'}</small></span><input type="checkbox" role="switch" data-ki-kundendaten ${zugang.kundendaten?'checked':''} ${off}></label>
    <div class="ki-adresse"><span>Adresse zum Verbinden</span><code>${esc(zugang.adresse)}</code><button type="button" data-ki-kopieren>Kopieren</button></div>
    <p role="status" data-ki-status></p></section>`;
}

export async function mountKiZugang(root,{api,synthetic=false,confirm=text=>window.confirm(text)}={}){
  if(!root)return;
  let busy=false;
  const say=text=>{const box=root.querySelector('[data-ki-status]');if(box)box.textContent=text;};
  const paint=(zugang,text='')=>{if(!root.isConnected)return;root.innerHTML=kiZugangHTML(zugang,{synthetic});say(text);};
  /** @param {object} payload @param {string} text */
  async function send(payload,text){
    if(busy||synthetic)return;busy=true;
    try{paint(await api('ki/zugang',payload),text);}
    // Bei einem Fehler zählt der Stand vom Server, nicht der gerade angetippte Schalter.
    catch(error){try{paint(await api('ki/zugang'));}catch{/* Der erste Fehler wird angezeigt. */}say(error.message);}
    finally{busy=false;}
  }
  root.addEventListener('change',event=>{
    const field=event.target;if(!field.matches?.('[data-ki-kundendaten]'))return;event.stopPropagation();
    if(field.checked&&!confirm('ChatGPT darf dann Namen, Kontakte und Nachrichten deiner Kunden lesen. Erlauben?')){field.checked=false;return;}
    void send({kundendaten:field.checked},field.checked?'Kundendaten sind freigegeben.':'Kundendaten sind gesperrt.');
  });
  root.addEventListener('click',event=>{
    const button=event.target.closest?.('button');if(!button)return;
    if(button.dataset.kiTrennen&&confirm('Diese Verbindung trennen? ChatGPT muss sich danach neu anmelden.'))void send({trennen:button.dataset.kiTrennen},'Verbindung getrennt.');
    else if(button.hasAttribute('data-ki-kopieren'))navigator.clipboard.writeText(root.querySelector('.ki-adresse code').textContent).then(()=>say('Adresse kopiert.'),()=>say('Kopieren ist hier nicht möglich. Bitte die Adresse markieren.'));
  });
  try{paint(await api('ki/zugang'));}
  catch(error){if(root.isConnected)root.innerHTML=`<section class="card formsection"><h2>ChatGPT</h2><p class="error" role="alert">${esc(error.message)}</p></section>`;}
}
