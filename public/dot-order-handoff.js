export function mountDotOrderHandoff(dialog,call,getOrder,registerForms=()=>{}){
  const root=dialog.querySelector('[data-dot-order-handoff]');
  if(!root)return;
  const form=root.querySelector('form'),status=root.querySelector('[role="status"]');
  const select=form.elements.sender,recipient=form.elements.recipient;
  const enable=form.querySelector('[data-dot-order-enable]'),disable=form.querySelector('[data-dot-order-disable]');
  const send=root.querySelector('[data-dot-order-send]'),scope=root.querySelector('[data-dot-order-scope]');
  let loaded=false,busy=false,config=null,order=null;
  const ask=(body)=>call('ki-assistent/dot-order-handoff',body);
  function paint(value){
    config=value;loaded=true;order=getOrder();
    select.replaceChildren(...value.senders.map(row=>{
      const option=dialog.ownerDocument.createElement('option');
      option.value=String(row.id);option.textContent=row.email;option.selected=row.email===value.senderEmail;
      return option;
    }));
    recipient.value=value.recipient;
    registerForms(form.parentElement);
    enable.disabled=select.options.length===0;
    disable.disabled=!value.enabled;
    send.disabled=!value.enabled||!order?.id||!Number.isSafeInteger(order?.version);
    scope.textContent=!value.enabled?'Aus. Kein Auftrag wird übertragen.':order?.id?
      'Nur '+order.wg+' geht an deinen Dot. Das Arbeits-Postfach '+value.recipient+' erhält nur eine befristete Referenz.':
      'Aktiv. Öffne zuerst den Auftrag, den du an Dot übergeben möchtest.';
  }
  async function load(){
    if(!root.open||loaded||busy)return;
    busy=true;
    try{paint(await ask());}catch(error){status.textContent=error.message;}finally{busy=false;}
  }
  root.addEventListener('toggle',()=>void load());
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(busy||!loaded)return;
    busy=true;
    try{
      await ask({mode:'configure',enabled:true,senderId:Number(select.value),recipient:recipient.value,confirmed:true});
      paint(await ask());status.textContent='Aktiviert. Ohne deinen Klick wird kein Auftrag übergeben.';
    }catch(error){status.textContent=error.message;}finally{busy=false;}
  });
  disable.addEventListener('click',async ()=>{
    if(busy||!loaded||!config?.enabled)return;
    busy=true;
    try{
      await ask({mode:'configure',enabled:false,confirmed:true});paint(await ask());
      status.textContent='Ausgeschaltet. Noch offene Übergaben sind ungültig.';
    }catch(error){status.textContent=error.message;}finally{busy=false;}
  });
  send.addEventListener('click',async ()=>{
    if(busy||!order?.id||!config?.enabled||send.disabled)return;
    if(getOrder()?.id!==order.id||getOrder()?.version!==order.version){
      status.textContent='Auftrag wurde gewechselt oder geändert. Bitte öffne den Assistenten erneut.';
      send.disabled=true;return;
    }
    busy=true;send.disabled=true;
    try{
      const data=await ask({mode:'send',orderId:order.id,version:order.version,confirmed:true});
      status.textContent=data.status==='SENT'?'Vom Mailserver angenommen. Dot antwortet hier im Chat erst nach dem Abruf.':'Nicht übergeben. Der Mailserver hat die Benachrichtigung nicht angenommen.';
    }catch(error){status.textContent=error.message;}finally{busy=false;}
  });
}

export const dotOrderHandoffMarkup=`<details data-dot-order-handoff>
  <summary>Echten Auftrag bewusst an Dot übergeben</summary>
  <p class="ki-hint" data-dot-order-scope>Nur mit deinem Klick. Kein Rundumzugriff auf Kundenakten.</p>
  <button type="button" class="smallbtn ki-transfer" data-dot-order-send disabled>Geöffneten Auftrag an Dot übergeben</button>
  <details class="ki-advanced-link"><summary>Postfach &amp; Freigabe</summary><form>
    <label>Geprüftes Absenderpostfach<select name="sender" required></select></label>
    <label>Dein Arbeits-Gmail<input type="email" name="recipient" maxlength="180" required></label>
    <p class="ki-hint">Aktivieren erst nach geprüftem Dot-Empfang. Im Postfach erscheint „White-Gloss · Dot-Auftrag · [Test-/Zufallsreferenz]“. Keine Kundendaten in der E-Mail.</p>
    <div class="ki-row"><button type="submit" class="smallbtn" data-dot-order-enable disabled>Für ausgewählte Aufträge einschalten</button><button type="button" class="smallbtn" data-dot-order-disable disabled>Ausschalten</button></div>
  </form></details>
  <p class="ki-hint" role="status"></p>
</details>`;
