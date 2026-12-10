import {mountProposals} from './proactive-cards.js';
import {chatHeader,chatInputRow,openChatContext} from './unified-chat-view.js';
import {mountChatVoice,voiceButton} from './chat-voice.js';
// WhatsApp Business: lesen, Vorschlag prüfen, Anfrage bewusst anlegen.
import {mountEmojiPicker} from './chat-emoji.js';
import {fileMime} from './file-content.js';
import {canPreviewDocument,openReceiptPreview} from './receipt-preview.js';
import {chatDay,chatFileType,chatIcons,chatTime} from './chat-ui.js';
import {watchPdfThumbs} from './pdf-thumb.js';
import {mountComposeAssistant,postComposeAssistant} from './compose-ai.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const date=value=>value?new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value)):'—';
async function request(path='',payload,synthetic=false,signal){const multipart=payload instanceof window.FormData;const query=synthetic&&(['/appointment-check','/transcribe','/analyze','/apply','/media/assign','/test-send','/documents/source','/documents/import','/done'].includes(path))?'?test=true':synthetic&&!path?'?test=true':'';const response=await fetch('/api/whatsapp'+path+query,{method:payload===undefined?'GET':'POST',headers:payload===undefined||multipart?{}:{'Content-Type':'application/json'},body:payload===undefined?undefined:multipart?payload:JSON.stringify(payload),credentials:'same-origin',signal});const result=await response.json().catch(()=>({error:'WhatsApp-Antwort konnte nicht gelesen werden.'}));if(!response.ok){const error=Error(result.error??'WhatsApp-Zugriff fehlgeschlagen.');error.notSent=result.notSent===true||multipart&&[400,413,415].includes(response.status);throw error;}return result;}
function status(root,value,error=false){const element=root.querySelector('[data-whatsapp-message]');if(element){element.textContent=value;element.classList.toggle('error',error);}}
function field(label,name,value='',type='text',extra=''){return `<label>${label}<input type="${type}" name="${name}" value="${esc(value)}" ${extra}></label>`;}
// Template for chats whose 24-hour window is closed. It must be approved in Meta and have no variables.
function reopenForm(settings){const t=settings?.reopenTemplate;return `<form id="whatsapp-reopen-form" class="whatsapp-reopen-settings"><h3>Vorlage für alte Chats</h3><p class="hint">Nach 24 Std. ohne Kundennachricht lässt WhatsApp nur freigegebene Vorlagen zu. Lege sie im Meta WhatsApp Manager an (Kategorie „Marketing“ oder „Werbung“, <strong>ohne Platzhalter</strong> wie {{1}}) und trage Name und Sprache hier genau so ein.</p><div class="grid2">${field('Vorlagenname','name',t?.name??'','text','maxlength="512" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="z. B. kontakt_wieder_aufnehmen"')}${field('Sprache','language',t?.language??'de','text','maxlength="9" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="de"')}</div><label>Text der Vorlage (nur zur Anzeige im Chat)<textarea name="preview" maxlength="1024" rows="3">${esc(t?.preview??'')}</textarea></label><div class="actions"><button class="primary" type="submit">Vorlage speichern</button></div><p class="hint">Name leer lassen und speichern entfernt die Vorlage.</p></form>`;}
function settingsForm(settings){if(settings?.reviewMode)return `<div class="whatsapp-review-settings"><p><span class="badge">Meta-Prüfzugang</span> Absender und Empfänger sind serverseitig festgelegt. Der Zugang erlaubt die Verbindungsprüfung und eine manuell bestätigte Testnachricht an die freigegebene Testnummer des Betreibers.</p><p>Phone Number ID: <strong>${esc(settings.phoneNumberId)}</strong><br>Graph-Version: ${esc(settings.graphVersion)}</p><button type="button" data-whatsapp-check ${settings.configured?'':'disabled'}>Verbindung lesend prüfen</button></div>`;return `<form id="whatsapp-settings-form"><div class="grid2">${field('Phone Number ID','phoneNumberId',settings?.phoneNumberId??'','text','required inputmode="numeric" maxlength="30" placeholder="Aus der Meta-App übernehmen"')}${field('Graph-Version','graphVersion',settings?.graphVersion??'','text','required maxlength="10" placeholder="Version aus der Meta-App, z. B. vXX.X"')}</div><label>Access Token<input type="password" name="accessToken" autocomplete="new-password" maxlength="5000" ${settings?.configured?'':'required'} placeholder="${settings?.configured?'Geschützt gespeichert · leer lassen zum Behalten':'System-User-Token aus Meta'}"></label><div class="grid2"><label>App Secret<input type="password" name="appSecret" autocomplete="new-password" maxlength="500" ${settings?.configured?'':'required'} placeholder="${settings?.configured?'Geschützt gespeichert · leer lassen zum Behalten':'Zur Signaturprüfung'}"></label><label>Verify Token<input type="password" name="verifyToken" autocomplete="new-password" maxlength="500" ${settings?.configured?'':'required'} placeholder="${settings?.configured?'Geschützt gespeichert · leer lassen zum Behalten':'Eigener langer Zufallswert'}"></label></div><div class="actions"><button class="primary" type="submit">WhatsApp-Zugang geschützt speichern</button><button type="button" data-whatsapp-check ${settings?.configured?'':'disabled'}>Verbindung lesend prüfen</button></div></form>`;}
export function mountWhatsAppSettings(root,{synthetic=false}={}){
  if(!root)return;let settings=null,busy=false;
  const draw=()=>{root.innerHTML=`<section class="card formsection whatsapp-settings"><div class="card-title"><div><h2>WhatsApp Business Cloud API</h2><small>${settings?.reviewMode?'Meta-Prüfzugang für Verbindung und manuellen Versandtest':'Signierter Nachrichteneingang · keine automatischen Antworten'}</small></div><span class="badge ${settings?.verifiedAt?'good':'warn'}">${settings?.verifiedAt?'Verbindung geprüft':'Nicht geprüft'}</span></div><p>${settings?.reviewMode?'Dieser getrennte Prüfzugang verwendet festgelegte Testdaten. Nachrichteneingang und Kundenübernahme sind hier deaktiviert.':'Für den automatischen Nachrichteneingang ist eine Meta-App mit WhatsApp Cloud API erforderlich. Der Zugang der normalen WhatsApp-Business-App allein reicht dafür nicht.'}</p>${settingsForm(settings)}${settings?.reviewMode?'':`<div class="whatsapp-webhook"><strong>Callback-URL für den Meta-Webhook</strong><code>${esc(location.origin+'/api/whatsapp/webhook')}</code><p class="hint">Feld „messages“ abonnieren. Beim Verify Token denselben Wert wie oben eintragen. Die Graph-Version nicht raten, sondern aus der eigenen Meta-App-Konfiguration übernehmen.</p></div>`}${settings?.reviewMode||synthetic?'':reopenForm(settings)}<div class="whatsapp-test"><h3>Manueller Versandtest</h3><p>${settings?.reviewMode?'Die fest vorgegebene Vorlage hello_world an die freigegebene Testnummer des Betreibers senden. Der einmalige Versand wird im nächsten Schritt bestätigt.':'Eine fest vorgegebene Meta-Testnachricht an deine eigene Testnummer senden. Empfänger und Versand bestätigst du im nächsten Schritt.'}</p><button type="button" data-whatsapp-test-prepare ${settings?.configured&&settings?.verifiedAt&&!synthetic?'':'disabled'}>Testnachricht vorbereiten</button><p class="hint">Erfordert eine geprüfte Verbindung und die Vorlage hello_world (en_US). ${settings?.reviewMode?'Der feste Empfänger muss in Meta freigeschaltet sein.':'Bei Metas Testnummer muss dein Empfänger in Meta freigeschaltet sein.'}</p></div>${settings?.lastReceivedAt?`<p class="hint">Letzter gespeicherter Nachrichteneingang: ${esc(date(settings.lastReceivedAt))}</p>`:''}${settings?.lastError?`<p class="error">${esc(settings.lastError)}</p>`:''}${synthetic?'<p class="hint">Im Testbereich wird keine echte Meta-Verbindung abgefragt und keine Nachricht versendet.</p>':''}<p data-whatsapp-message role="status" aria-live="polite"></p></section>`;};
  async function reload(){settings=(await request()).settings;draw();}
  async function run(action){if(busy)return;busy=true;try{await action();}catch(error){status(root,error.message,true);}finally{busy=false;}}
  root.addEventListener('submit',event=>{if(event.target.id==='whatsapp-reopen-form'){event.preventDefault();event.stopPropagation();run(async()=>{const values=new FormData(event.target),result=await request('/reopen-template',{name:values.get('name')??'',language:values.get('language')??'',preview:values.get('preview')??''});await reload();status(root,result.message);});return;}if(event.target.id!=='whatsapp-settings-form')return;event.preventDefault();event.stopPropagation();run(async()=>{const form=event.target,values=new FormData(form),result=await request('/settings',Object.fromEntries(values));await reload();status(root,result.message);});});
  root.addEventListener('click',event=>{
    if(event.target.closest('[data-whatsapp-check]'))run(async()=>{
      if(synthetic)throw Error('Im Testbereich wird keine echte Meta-Verbindung abgefragt.');
      let result;try{result=await request('/check',{});}catch(error){if(settings)settings={...settings,verifiedAt:null};draw();try{await reload();}catch{}throw error;}
      await reload();status(root,result.message);
    });
    if(event.target.closest('[data-whatsapp-test-prepare]'))run(async()=>{if(synthetic||!settings?.configured||!settings?.verifiedAt)return;await confirmTestSend(settings,synthetic);});
  });
  draw();reload().catch(error=>status(root,error.message,true));
}
function confirmTestSend(settings,synthetic){
  const requestId=crypto.randomUUID(),dialog=document.createElement('dialog');let attempted=false,sending=false;
  dialog.className='modal whatsapp-test-send';dialog.setAttribute('aria-labelledby','wa-test-'+requestId);
  dialog.innerHTML=`<div class="modalhead"><h2 id="wa-test-${requestId}">WhatsApp-Testnachricht senden</h2><button type="button" data-wa-test-close aria-label="Schließen">×</button></div><form><div class="modalbody"><p><strong>Absender:</strong> ${esc(settings.verifiedName||'Geprüfte WhatsApp-Verbindung')}<br>${esc(settings.displayPhoneNumber||'')}<br>Phone Number ID: ${esc(settings.phoneNumberId)}</p><p><strong>Vorlage:</strong> hello_world · Sprache en_US</p><blockquote lang="en">Welcome and congratulations!! This message demonstrates your ability to send a WhatsApp message notification from the Cloud API, hosted by Meta. Thank you for taking the time to test with us.</blockquote>${field(settings.reviewMode?'Freigegebene Testnummer des Betreibers':'Deine eigene Testnummer mit Ländervorwahl','recipient',settings.reviewMode?settings.reviewRecipient:'','tel','required inputmode="tel" maxlength="16" autocomplete="off" placeholder="+491700000000"'+(settings.reviewMode?' readonly':''))}<label class="check"><input type="checkbox" name="confirmed" required>${settings.reviewMode?'Ich bestätige den einmaligen Versand an die vom Betreiber freigegebene Testnummer.':'Das ist meine eigene Testnummer. Ich bestätige den einmaligen Versand dieser Testnachricht.'}</label><p class="hint">Der Versand erfolgt über die WhatsApp Cloud API. Die Annahme durch Meta bestätigt noch nicht den Empfang in WhatsApp. Zwischen Versuchen ist mindestens eine Minute Abstand nötig.</p><p data-wa-test-status role="status" aria-live="polite"></p></div><div class="modalfooter"><button type="button" data-wa-test-close>Abbrechen</button><button type="submit" class="primary">Eine Testnachricht senden</button></div></form>`;
  document.body.append(dialog);dialog.showModal();
  return new Promise(resolve=>{
    const form=dialog.querySelector('form'),button=form.querySelector('[type=submit]'),message=dialog.querySelector('[data-wa-test-status]'),closeButtons=dialog.querySelectorAll('[data-wa-test-close]');
    const close=()=>{if(sending)return;dialog.close();dialog.remove();resolve();};
    for(const closeButton of closeButtons)closeButton.addEventListener('click',close);
    dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(attempted||synthetic)return;
      const recipient=form.elements.recipient.value,confirmed=form.elements.confirmed.checked;
      if(!/^\+[1-9]\d{7,14}$/.test(recipient)||!confirmed){message.textContent=settings.reviewMode?'Bitte den einmaligen Versand an die freigegebene Testnummer des Betreibers bestätigen.':'Bitte deine internationale Testnummer ohne Leerzeichen eintragen und den einmaligen Versand bestätigen.';message.className='error';return;}
      attempted=true;sending=true;button.disabled=true;button.textContent='Versand wird angefragt …';form.elements.recipient.disabled=true;form.elements.confirmed.disabled=true;for(const closeButton of closeButtons)closeButton.disabled=true;message.textContent='';
      try{
        const result=await request('/test-send',{requestId,phoneNumberId:settings.phoneNumberId,recipient,confirmed:true},synthetic);
        if(result.accepted!==true||typeof result.providerMessageId!=='string'||!result.providerMessageId)throw Error('Keine eindeutige Versandbestätigung erhalten.');
        message.className='';message.textContent=settings.reviewMode?'Testnachricht von Meta angenommen. Der Betreiber kann den Empfang in WhatsApp auf seiner freigegebenen Testnummer prüfen.':'Testnachricht von Meta angenommen. Prüfe jetzt den Empfang in WhatsApp auf deiner Testnummer.';button.textContent='Von Meta angenommen';
      }catch(error){message.className='error';message.textContent=error.message+' Prüfe zuerst den Empfang in WhatsApp. Dieser Versuch wird nicht automatisch wiederholt.';button.textContent='Versandversuch beendet';}
      finally{sending=false;for(const closeButton of closeButtons)closeButton.disabled=false;form.querySelector('[data-wa-test-close]').textContent='Schließen';}
    });
  });
}
function confirmTransfer(synthetic=false){
  const dialog=document.createElement('dialog');dialog.className='modal whatsapp-confirm';dialog.innerHTML='<div class="modalhead"><h2>WhatsApp-Verlauf analysieren</h2><button type="button" data-wa-cancel aria-label="Schließen">×</button></div><form><div class="modalbody"><p>Die letzten bis zu 40 Nachrichten dieser Unterhaltung werden zur Analyse an den verbundenen KI-Anbieter übertragen.</p><p class="hint">Es entsteht ausschließlich ein interner Entwurf. Kein Kunde wird automatisch angelegt, kein Termin bestätigt und keine WhatsApp-Nachricht gesendet.</p><label class="check"><input type="checkbox" name="confirmed" required>Ich bestätige diese einmalige Übertragung zur Analyse.</label><p class="error" data-wa-dialog-error></p></div><div class="modalfooter"><button type="button" data-wa-cancel>Abbrechen</button><button class="primary" type="submit">Jetzt analysieren</button></div></form>';document.body.append(dialog);dialog.showModal();
  return new Promise(resolve=>{for(const button of dialog.querySelectorAll('[data-wa-cancel]'))button.addEventListener('click',()=>{dialog.close();dialog.remove();resolve(null);});dialog.querySelector('form').addEventListener('submit',async event=>{event.preventDefault();const button=event.target.querySelector('[type=submit]');button.disabled=true;button.textContent='Analyse läuft …';try{const result=await request('/analyze',{requestId:crypto.randomUUID(),conversationKey:dialog.dataset.conversation,confirmed:event.target.elements.confirmed.checked},synthetic);dialog.close();dialog.remove();resolve(result.suggestion);}catch(error){dialog.querySelector('[data-wa-dialog-error]').textContent=error.message;button.disabled=false;button.textContent='Erneut versuchen';}});});
}
function suggestionForm(suggestion,conversation,messages,appointmentHint){
  const r=suggestion.result;if(suggestion.decisionOrderId)return `<section class="card whatsapp-suggestion"><div class="eyebrow">ANFRAGE ERSTELLT</div><h2>Übernahme abgeschlossen</h2><p>Der geprüfte Entwurf wurde als unverbindliche Anfrage gespeichert. Preis und Termin sind weiterhin offen.</p><button class="primary" data-order="${esc(suggestion.decisionOrderId)}">Anfrage öffnen</button></section>`;
  const photoChoices=messages.filter(m=>m.direction==='incoming'&&m.messageType==='image'&&m.hasMedia&&!m.assignedOrderId
    &&['image/jpeg','image/png','image/webp'].includes(m.mediaMime)&&!['pending','processing','imported'].includes(m.receiptImport?.state)).slice(-20);
  const photos=photoChoices.length?`<fieldset class="whatsapp-photo-selection"><legend>Fahrzeugfotos zu dieser Anfrage (optional)</legend><p class="hint">Nur passende Bilder markieren, maximal zehn. Die Fotos bleiben geschützt im Auftrag.</p>${photoChoices.map(m=>`<label class="check"><input type="checkbox" name="photoIds" value="${esc(m.id)}">${esc(date(m.sentAt))} · ${esc((m.body||m.mediaName||'Foto ohne Beschreibung').slice(0,160))}</label>`).join('')}</fieldset>`:'';
  const hint=appointmentHint?`<div class="notice"><div><strong>Terminhinweis aus dem Chat: ${esc(appointmentHint.date)} · ${esc(appointmentHint.time)} · ${esc(appointmentHint.location)}</strong><p>${appointmentHint.startConflict?'Diese Startzeit ist im Panel bereits belegt.':'Dauer, Standort und externe Kalender noch prüfen.'} Es wird nichts gebucht.</p><button type="button" class="smallbtn" data-wa-appointment-hint>Als Wunsch übernehmen</button> <button type="button" class="smallbtn" data-wa-appointment-check>Startzeit im Google-Kalender prüfen</button><p class="hint" role="status" data-wa-appointment-status></p></div></div>`:'';
  return `<section class="card formsection whatsapp-suggestion"><div class="eyebrow">KI-PRÜFVORSCHLAG · ${esc(date(suggestion.createdAt))}</div><h2>Anfragedaten prüfen</h2><p>Alle Felder sind bearbeitbar. Erst deine Bestätigung erzeugt eine Anfrage; der gewünschte Termin bleibt ein unverbindlicher Text.</p>${r.uncertainties.length?`<div class="whatsapp-uncertainties"><strong>Bitte besonders prüfen</strong><ul>${r.uncertainties.map(item=>`<li>${esc(item)}</li>`).join('')}</ul></div>`:''}<form id="whatsapp-apply-form">${hint}<div class="grid2">${field('Name','name',r.name,'text','maxlength="180"')}${field('Telefon','phone',conversation.senderPhone,'tel','maxlength="80"')}${field('Fahrzeug','vehicle',r.vehicle,'text','maxlength="180"')}${field('Ort','city',r.city,'text','maxlength="180"')}${field('Wunschdatum','desiredDate',r.desiredDate,'text','maxlength="80"')}${field('Zeitfenster','timeWindow',r.timeWindow,'text','maxlength="100"')}${field('Kennzeichen','plate','','text','maxlength="80"')}${field('E-Mail (optional)','email','','email','maxlength="180"')}</div>${field('Adresse (optional)','address','','text','maxlength="600"')}<label>Leistungswunsch<textarea name="service" maxlength="1000">${esc(r.service)}</textarea></label><label>Interne Notiz<textarea name="note" maxlength="2000">${esc(r.note)}</textarea></label>${conversation.matches.length?`<label>Bestehenden Kunden zuordnen<select name="customerId"><option value="">Anhand der Telefonnummer zuordnen oder neu anlegen</option>${conversation.matches.map(match=>`<option value="${esc(match.id)}">${esc(match.name||match.company||'Ohne Namen')}${match.city?' · '+esc(match.city):''}</option>`).join('')}</select></label>`:'<input type="hidden" name="customerId" value="">'}${photos}<label class="check"><input type="checkbox" name="confirmed" required>Ich habe die Angaben geprüft und möchte genau eine unverbindliche Anfrage anlegen.</label><button class="primary" type="submit">Als Anfrage anlegen</button><p class="hint">Kein Angebot, kein bestätigter Kalendertermin, keine Zahlung und keine automatische Kundenbotschaft.</p></form></section>`;
}
function conversationContext(current,data){
  const related=data.orders.filter(order=>current.orderIds.includes(order.id)).slice(0,4);
  return `<details class="communication-context"><summary>Kunde &amp; Aufträge</summary><div>
    ${current.matches.map(item=>`<button class="smallbtn" type="button" data-customer="${esc(item.id)}">${esc(item.name||item.company||'Kundenakte')}</button>`).join('')}
    ${related.map(item=>`<p><button class="smallbtn" type="button" data-order="${esc(item.id)}">${esc(item.wg)} · ${esc(item.status)}</button>${item.appointment?' · '+esc(date(item.appointment)):''}${item.open>0?' · Rechnung offen '+esc(new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(item.open/100)):''}</p>`).join('')}
    ${data.mailMessageId?`<a class="smallbtn button" href="#mail=${encodeURIComponent(data.mailMessageId)}">E-Mail öffnen</a>`:''}
    ${!related.length&&!current.matches.length?'<p>Kein Kunde zugeordnet.</p>':''}<div class="wa-operator-actions">

    ${!data.settings?.reviewMode?'<button class="smallbtn" type="button" data-wa-edit-templates>Antwortvorlagen</button>':''}</div></div></details>`;
}
function mediaAssignment(message,current,orders){
  if(!message.hasMedia||!(message.messageType==='image'||message.mediaMime==='application/pdf')||['pending','processing','imported'].includes(message.receiptImport?.state))return '';
  if(message.assignedOrderId)return `<div class="whatsapp-media-assignment"><span class="badge good">Anhang zugeordnet</span> <button class="smallbtn" data-order="${esc(message.assignedOrderId)}">Auftrag öffnen</button></div>`;
  const suggested=current.orderIds.map(id=>orders.find(order=>order.id===id)).filter(Boolean),rest=orders.filter(order=>!current.orderIds.includes(order.id));
  const options=list=>list.map(order=>`<option value="${esc(order.id)}">${esc(order.wg)} · ${esc(order.name||'Ohne Namen')}${order.vehicle?' · '+esc(order.vehicle):''}</option>`).join('');
  return `<form class="whatsapp-media-assignment" data-wa-assign="${esc(message.id)}"><label>Auftrag auswählen<select name="orderId" required><option value="">Auftrag auswählen</option>${suggested.length?`<optgroup label="Anhand der Telefonnummer vorgeschlagen">${options(suggested)}</optgroup>`:''}${rest.length?`<optgroup label="Weitere Aufträge">${options(rest)}</optgroup>`:''}</select></label><button class="smallbtn" type="submit" ${orders.length?'':'disabled'}>An Auftrag anhängen</button><small>Der Anhang wird intern übernommen.</small></form>`;
}
function receiptImport(message,reviewMode){
  if(!message.receiptEligible||message.assignedOrderId||reviewMode)return '';
  const saved=message.receiptImport,state=saved?.state;
  if(state==='imported')return '<div class="whatsapp-media-assignment"><span class="badge good">Als interner Beleg gespeichert</span> <button type="button" class="smallbtn" data-view="finance-receipts">Belegablage öffnen</button></div>';
  return `<div class="whatsapp-media-assignment"><button type="button" class="smallbtn" data-wa-receipt="${esc(message.id)}" ${['pending','processing'].includes(state)?'disabled':''}>${state==='failed'?'Belegimport erneut versuchen':'An Finanzen (Beleg) übergeben'}</button><small>${esc(saved?.error||(['pending','processing'].includes(state)?'Import läuft. Über Aktualisieren den gespeicherten Status prüfen.':'Intern und ungeprüft · keine automatische Kanzleifreigabe.'))}</small></div>`;
}
function receiptSource(data,current,synthetic){
  if(data.settings?.reviewMode||!data.settings?.verifiedAt)return '';
  return `<details class="whatsapp-media-assignment"><summary>Automatischer Belegimport für diesen Absender</summary><form data-wa-receipt-source><p>Nur einschalten, wenn <strong>${esc(current.senderPhone)}</strong> Belege an diesen Geschäftsaccount schickt. Künftige PDF- und Bildanhänge werden als ungeprüfte interne Belege gespeichert. Fahrzeugfotos gehören gewöhnlich zum Auftrag.</p><label class="check"><input type="checkbox" name="enabled" ${data.receiptSource?.enabled?'checked':''}>Künftige Anhänge dieses Absenders automatisch als Belege übernehmen</label><button type="submit" class="smallbtn">Importregel speichern</button><small>${synthetic?'Regel gilt ausschließlich im Testbereich.':'Verarbeitung im regelmäßigen Panel-Hintergrundlauf. Bestehende Nachrichten werden nicht rückwirkend importiert.'}</small></form></details>`;
}
const replyDraftPrefix='wg-whatsapp-reply:v1:';
function readReplyDraft(key){
  try{
    const raw=window.sessionStorage.getItem(replyDraftPrefix+key);if(!raw)return {body:'',attempt:null};
    const state=JSON.parse(raw);
    if(typeof state.body!=='string'||state.body.length>4096||state.attempt&&(typeof state.attempt.requestId!=='string'||typeof state.attempt.body!=='string'||typeof state.attempt.sourceMessageId!=='string'))throw Error('Ungültiger Entwurf');
    return state;
  }catch{return {body:'',attempt:{state:'uncertain'}};}
}
function storeReplyDraft(key,state){try{const value=JSON.stringify(state);window.sessionStorage.setItem(replyDraftPrefix+key,value);return window.sessionStorage.getItem(replyDraftPrefix+key)===value;}catch{return false;}}
function outgoingStatus(message){
  const labels={pending:'Versand angefragt · Ergebnis offen',uncertain:'Versand unklar · nicht erneut senden',accepted:'Von Meta angenommen',sent:'Gesendet',delivered:'Zugestellt',read:'Gelesen',failed:'Zustellung fehlgeschlagen'};
  return labels[message.deliveryStatus]??labels[message.sendState]??'Versandstatus unbekannt';
}
const initials=value=>!/\p{L}/u.test(String(value??''))?'WA':String(value).replace(/[^\p{L}\p{N} ]/gu,' ').trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()||'WA';
// Grows with the text like in Panelchat, up to about six lines; then it scrolls.
function autosize(textarea){if(!textarea)return;textarea.style.height='auto';const height=Math.min(textarea.scrollHeight||0,160);if(height)textarea.style.height=height+'px';}
const icon=path=>`<svg class="chat-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
// The 24-hour rule is Meta's, so sending stays blocked outside it. While replying is possible,
// the hint stays hidden and only appears shortly before the window closes.
const SOON=2*60*60*1000;
function replyInfo(reply,allowed){
  if(!allowed)return `<p class="hint wa-reply-info">${esc(reply?.reason||'Wähle einen verfügbaren Nachrichteneingang.')}</p>`;
  const left=Date.parse(reply?.windowExpiresAt)-Date.now();
  if(!(left>0&&left<=SOON))return '';
  const minutes=Math.max(1,Math.ceil(left/60000)),text=minutes>=60?`${Math.floor(minutes/60)} Std. ${minutes%60} Min.`:`${minutes} Min.`;
  return `<p class="hint wa-reply-info wa-reply-soon">Noch ${esc(text)} frei antworten.</p>`;
}
function reopenBox(reply,armed){
  const t=reply?.reopen;if(!t||!reply.recipient||!reply.sourceMessageId)return '<div class="wa-reopen" hidden></div>';
  const preview=t.preview?`<blockquote class="wa-reopen-preview">${esc(t.preview)}</blockquote>`:'';
  return armed?`<div class="wa-reopen">${preview}<p class="hint">Vorlage „${esc(t.name)}“ jetzt an ${esc(reply.recipient)} senden?</p><div class="actions"><button type="button" class="primary" data-wa-reopen-send>Ja, senden</button><button type="button" data-wa-reopen-cancel>Abbrechen</button></div></div>`
    :`<div class="wa-reopen">${preview}<button type="button" class="primary" data-wa-reopen>WhatsApp-Vorlage senden</button></div>`;
}
function replyComposer(reply,state,{synthetic,reviewMode,reopenArmed=false,file,templates=[]}){
  if(synthetic||reviewMode)return '<section class="whatsapp-reply wa-composer wa-composer-off"><p class="hint">Direkte Antworten sind in diesem Prüf- oder Testbereich deaktiviert.</p></section>';
  const attempt=state.attempt,allowed=reply?.allowed===true&&Boolean(reply.recipient&&reply.sourceMessageId),blocked=!allowed||Boolean(attempt),limit=file?1024:4096;
  return `<form id="whatsapp-reply-form" class="whatsapp-reply wa-composer${allowed?'':' wa-composer-closed'}">${replyInfo(reply,allowed)}${allowed||attempt?'<div class="wa-reopen" hidden></div>':reopenBox(reply,reopenArmed)}<div class="wa-compose-toolbar unified-chat-tools"><div class="wa-ai" data-wa-ai></div>${allowed&&!blocked?`<details class="wa-templates"><summary class="ai-menu-toggle">Vorlagen</summary><div class="wa-template-strip" aria-label="Schnellvorlagen">${templates.map((item,index)=>`<button type="button" class="cc-chip" data-wa-template="${index}">${esc(item.label)}</button>`).join('')||'Keine Vorlagen hinterlegt.'}</div></details>`:''}</div><div data-wa-file-chip ${file?'':'hidden'}><span>${esc(file?.name??'')}</span> <button type="button" class="smallbtn" data-wa-remove-file ${attempt?'disabled':''}>Entfernen</button></div>${chatInputRow({attach:`<label class="chat-attach" title="Foto oder PDF anhängen">${icon(chatIcons.attach)}<input class="sr-only" type="file" data-wa-upload accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf" aria-label="Foto oder PDF anhängen" ${blocked?'disabled':''}></label>`,field:`<label class="wa-input"><span class="sr-only">Deine Nachricht</span><textarea name="body" rows="1" maxlength="${limit}" placeholder="Nachricht schreiben…" enterkeyhint="enter" ${blocked?'readonly':''} aria-describedby="whatsapp-reply-help">${esc(state.body)}</textarea></label>`,voice:blocked?'':voiceButton,send:`<button type="button" class="chat-send" data-wa-reply-send aria-label="Nachricht jetzt senden" title="Nachricht jetzt senden" ${blocked||!file&&!state.body.trim()||state.body.length>limit?'disabled':''}>${icon(chatIcons.send)}</button>`})}<div class="wa-composer-foot"><small class="sr-only" id="whatsapp-reply-help">Nachricht mit dem Pfeil senden.</small><small data-wa-reply-count ${state.body.length>limit*.8?'':'hidden'}>${state.body.length}/${limit} Zeichen</small></div>${attempt?`<p class="whatsapp-reply-pending" role="status">${attempt.state==='accepted'?'Meta hat den Versand angenommen.':attempt.state==='pending'?'Versand angefragt.':'Das Versandergebnis ist unklar.'} Nicht erneut senden. Über „Aktualisieren“ den gespeicherten Status prüfen. Text und Versand-ID bleiben in diesem Tab erhalten.</p>`:''}</form>`;
}
const attachmentNames={image:'Foto',sticker:'Sticker',video:'Video',audio:'Sprachnotiz',voice:'Sprachnotiz',document:'Dokument'};
const messageNames={...attachmentNames,location:'Standort',contacts:'Kontakt',button:'Antwort',interactive:'Antwort'};
const mediaMime=message=>String(message.mediaMime||'').split(';')[0].trim().toLowerCase();
const mediaName=message=>message.mediaName||(Object.hasOwn(attachmentNames,message.messageType)?attachmentNames[message.messageType]:'Datei');
export function whatsappPreview(type,body,filename){
  if(type==='reaction')return body?'Reaktion '+body:'Reaktion';
  return body||(type==='document'&&/\.pdf$/i.test(filename??'')?'PDF-Dokument':filename)||(Object.hasOwn(messageNames,type)?messageNames[type]:'Nachricht');
}
function mediaUrl(id,synthetic,download=false){
  const params=new URLSearchParams();
  if(synthetic)params.set('test','true');
  if(download)params.set('download','1');
  return '/api/whatsapp/media/'+encodeURIComponent(id)+(params.size?'?'+params:'');
}
function attachmentHTML(message,synthetic){
  const type=message.messageType,mime=mediaMime(message);
  const name=mediaName(message),url=esc(mediaUrl(message.id,synthetic));
  const previewButton=content=>`<button type="button" class="wa-media-preview" data-wa-preview="${esc(message.id)}" aria-label="${esc(name)} öffnen">${content}</button>`;
  const download=`<a class="wa-media-download" href="${esc(mediaUrl(message.id,synthetic,true))}" download>${esc(name)} herunterladen</a>`;
  let preview='';
  if(mime.startsWith('image/')&&canPreviewDocument(mime)){
    const image=`<img src="${url}" loading="lazy" decoding="async" alt="${esc(name)}">`;
    preview=previewButton(image);
  }else if(type==='video')preview=`<video controls playsinline preload="none" src="${url}" aria-label="${esc(name)}"></video>`;
  else if(type==='audio')preview=`<audio controls preload="none" src="${url}" aria-label="${esc(name)}"></audio><button type="button" class="smallbtn" data-wa-transcribe="${esc(message.id)}" ${message.audioTranscript?'hidden':''}>Transkribieren</button><p class="wa-transcript" data-wa-transcript ${message.audioTranscript?'':'hidden'}>${esc(message.audioTranscript??'')}</p>`;
  else if(mime==='application/pdf')preview=previewButton(`<span class="wa-pdf" data-pdf-card><span class="wa-pdf-thumb" data-pdf-thumb="${url}">${icon(chatIcons.file)}</span><span class="wa-pdf-meta">${icon(chatIcons.file)}<span><strong>${esc(name)}</strong><small><span data-pdf-pages>PDF</span> · Tippen zum Öffnen</small></span></span></span>`);
  else preview=previewButton(icon(chatIcons.file)+' '+esc(name));
  return `<div class="wa-attachment${type==='sticker'?' wa-sticker':''}${mime==='application/pdf'?' wa-attachment-pdf':''}">${preview}${download}<small data-wa-media-error role="status" hidden>Vorschau nicht verfügbar.</small></div>`;
}
function reactionHTML(emoji){
  return emoji?`<span class="wa-reaction" aria-label="Reaktion des Kunden">${esc(emoji)}</span>`:'';
}
function messageHTML(message,current,data,synthetic){
  const outgoing=message.direction==='outgoing';
  const attachment=message.attachmentName&&outgoing?`<button type="button" class="wa-media-preview" data-wa-preview="${esc(message.id)}">${icon(chatIcons.attach)} ${esc(message.attachmentName)}</button>`:message.hasMedia?attachmentHTML(message,synthetic):'';
  let body=outgoing&&message.attachmentName===message.body?'':message.body||'';
  if(!attachment&&!outgoing)body=whatsappPreview(message.messageType,body,message.mediaName);
  if(message.messageType==='reaction'&&message.reactionTo&&!message.body)body='Reaktion entfernt';
  const actions=outgoing?'':mediaAssignment(message,current,data.orders)+receiptImport(message,data.settings?.reviewMode);
  const reaction=reactionHTML(message.reaction);
  return `<article class="whatsapp-message ${outgoing?'whatsapp-message-outgoing':''}" data-wa-message="${esc(message.id)}" data-wa-direction="${outgoing?'outgoing':'incoming'}"><div class="chat-bubble">${attachment}${esc(body)}${message.audioSummary&&!message.audioTranscript?`<p class="hint">Auszug aus Transkription: ${esc(message.audioSummary)}</p>`:''}${message.audioOrderId?`<a href="#auftrag=${encodeURIComponent(message.audioOrderId)}">Zugehörigen Auftrag öffnen</a>`:''}${actions}</div>${reaction}<time datetime="${esc(message.sentAt??'')}" title="${esc(date(message.sentAt))}">${esc(message.sentAt?chatTime(message.sentAt):'—')}</time>${outgoing?`<small class="whatsapp-delivery-status" data-wa-delivery="${esc(message.deliveryStatus||message.sendState||'unknown')}">${esc(outgoingStatus(message))}${message.deliveryStatus==='failed'&&message.deliveryErrorCode?' · Fehlercode '+esc(message.deliveryErrorCode):''}</small>`:''}</article>`;
}

function reconcileMessages(list,previous,next,current,synthetic){
  const pinned=list.scrollHeight-list.clientHeight-list.scrollTop<32;
  const oldMessages=new Map(previous.map(message=>[message.id,message]));
  const ids=new Set(next.messages.map(message=>message.id));
  for(const node of [...list.children])if(!ids.has(node.dataset.waMessage))node.remove();
  const nodes=new Map([...list.children].map(node=>[node.dataset.waMessage,node]));
  for(const [index,message] of next.messages.entries()){
    let node=nodes.get(message.id);
    const previousMessage=oldMessages.get(message.id);
    if(node&&previousMessage?.reaction!==message.reaction&&JSON.stringify({...previousMessage,reaction:message.reaction})===JSON.stringify(message)){
      // Leave the media element in place while a customer reacts to a playing video or voice message.
      node.querySelector('.wa-reaction')?.remove();
      node.querySelector('time').insertAdjacentHTML('beforebegin',reactionHTML(message.reaction));
    }else if(!node||JSON.stringify(message)!==JSON.stringify(previousMessage)){
      const template=document.createElement('template');
      template.innerHTML=messageHTML(message,current,next,synthetic);
      const updated=template.content.firstElementChild;
      if(node)node.replaceWith(updated);
      node=updated;
    }
    if(node!==list.children[index])list.insertBefore(node,list.children[index]??null);
  }
  applyDays(list,next.messages);
  if(pinned)list.scrollTop=list.scrollHeight;
}
// Day labels like in Panelchat. Separators are rebuilt between unchanged message nodes, so media keeps playing.
function applyDays(list,messages){
  for(const separator of list.querySelectorAll(':scope>[data-wa-day-sep]'))separator.remove();
  const byId=new Map(messages.map(message=>[message.id,message]));let day='';
  for(const node of [...list.children]){
    const sentAt=byId.get(node.dataset.waMessage)?.sentAt;if(!sentAt||!Date.parse(sentAt))continue;
    const label=chatDay(sentAt);if(label===day)continue;day=label;
    const separator=document.createElement('div');separator.className='chat-day wa-day';separator.dataset.waDaySep='';separator.setAttribute('role','separator');
    const text=document.createElement('span');text.textContent=label;separator.append(text);list.insertBefore(separator,node);
  }
}

export function mountWhatsApp(root,{synthetic=false,toast=()=>{},conversationKey='',focusId=null,embedded=false,onDisplayed,files=new Map()}={}){
  if(!root)return;let data={settings:null,conversations:[],messages:[],suggestions:[],orders:[]},key=conversationKey,selectedSuggestion=null,busy=false;
  const transcripts=new Map();
  const drafts=new Map(),draftKey=value=>(synthetic?'test:':'live:')+value;
  const draft=()=>{if(!drafts.has(key))drafts.set(key,readReplyDraft(draftKey(key)));return drafts.get(key);};
  const saveDraft=(state,expectedAttempt,threadKey=key)=>{if(expectedAttempt&&readReplyDraft(draftKey(threadKey)).attempt?.requestId!==expectedAttempt)return false;return storeReplyDraft(draftKey(threadKey),state);};
  const reconcileReply=()=>{if(!key)return;const state=draft(),attemptId=state.attempt?.requestId,outgoing=attemptId&&data.messages.find(message=>message.direction==='outgoing'&&message.requestId===attemptId);if(outgoing?.sendState==='accepted'){files.delete(key);state.body='';state.attempt=null;delete state.miraDraftId;saveDraft(state,attemptId);}else if(outgoing&&state.attempt){state.attempt.state=outgoing.sendState;saveDraft(state,attemptId);}};
  let disposed=false,refreshing=false,refreshPending=false,revision=0,reopenArmed=false;
  let retryTimer=null,retryUsed=false,loadFailed=false;
  const conversation=()=>data.conversations.find(item=>item.conversationKey===key);
  let reader=null;
  function loadData(){
    reader=new AbortController();
    const path=key?'?conversation='+encodeURIComponent(key)+(embedded?'&detail=true':'')+(focusId?'&focus='+encodeURIComponent(focusId):'')+(synthetic?'&test=true':''):'';
    return request(path,undefined,synthetic,reader.signal);
  }
  const draw=()=>{
    const current=conversation(),suggestion=data.suggestions.find(item=>item.id===selectedSuggestion)??data.suggestions[0];
    const overview=embedded?'':`<section class="card whatsapp-status"><div>${data.settings?.reviewMode?'<span class="badge">Meta-Prüfzugang</span>':''}<strong>${esc(data.settings?.verifiedName||(data.settings?.reviewMode?'Verbindung und manueller Versandtest':'WhatsApp'))}</strong><small>${data.settings?.reviewMode?'Nachrichteneingang ist in diesem Prüfzugang deaktiviert.':data.settings?.lastReceivedAt?'Letzter Eingang: '+esc(date(data.settings.lastReceivedAt)):'Noch kein Nachrichteneingang gespeichert'}</small></div><div><span class="badge ${data.settings?.verifiedAt?'good':'warn'}">${data.settings?.verifiedAt?'Verbindung geprüft':'Einrichtung offen'}</span><button class="refresh-control smallbtn" data-wa-refresh aria-label="Aktualisieren" title="Aktualisieren"><span aria-hidden="true">↻</span></button></div></section><div class="whatsapp-workspace"><section class="card whatsapp-conversations"><div class="card-title"><div><h2>Unterhaltungen</h2><small>${data.conversations.length} Absender</small></div></div>${data.conversations.length?data.conversations.map(item=>`<button class="whatsapp-conversation ${item.conversationKey===key?'active':''}" data-wa-conversation="${esc(item.conversationKey)}"><span><strong>${esc(item.profileName||'Unbekannter Absender')}</strong><time>${esc(date(item.lastReceivedAt))}</time></span><small>${esc(item.senderPhone)}</small><p>${esc(whatsappPreview(item.lastMessageType,item.lastBody,item.lastMediaName))}</p>${item.matches.length?'<span class="badge good">Kunde erkannt</span>':''}</button>`).join(''):data.settings?.reviewMode?'<div class="empty-whatsapp"><h3>Prüfzugang bereit</h3><a class="smallbtn" href="#settings-whatsapp">Testversand öffnen</a></div>':'<div class="empty-whatsapp"><h3>Noch keine Nachrichten</h3><p>Nach dem Einrichten des Meta-Webhooks erscheinen neue eingehende Nachrichten hier.</p>'+(data.settings?.verifiedAt?'':'<a class="smallbtn" href="#settings-whatsapp">WhatsApp einrichten</a>')+'</div>'}</section>`;
    const matchText=current?(current.matches.length?esc(current.matches.map(item=>item.name||item.company).filter(Boolean).join(', ')):''):'';
    const linkedOrder=current&&data.orders.find(order=>current.orderIds.includes(order.id));
    const tools=current?`<details class="chat-menu wa-menu"><summary aria-label="Weitere Funktionen">⋯</summary><div class="chat-menu-panel"><span data-wa-emoji></span><button class="smallbtn" type="button" data-wa-done="${!current.done}">${current.done?'Wieder öffnen':'Erledigt'}</button><a class="smallbtn" href="https://wa.me/${esc(current.senderPhone.replace(/\D/g,''))}" target="_blank" rel="noopener noreferrer" aria-label="Chat in WhatsApp öffnen">In WhatsApp öffnen</a>${linkedOrder?`<button type="button" data-order="${esc(linkedOrder.id)}" data-order-tab="source">Kundenzugang</button>`:''}<button class="smallbtn" type="button" data-wa-edit-templates>Antwortvorlagen</button><div class="whatsapp-analysis"><div><strong>Interne Anfrageerfassung</strong><p>Name, Fahrzeug, Ort, Leistung und Terminwunsch als bearbeitbaren Vorschlag ermitteln.</p></div><button type="button" data-wa-analyze ${data.messages.length?'':'disabled'}>Kundendaten & Termin analysieren</button></div>${receiptSource(data,current,synthetic)}</div></details>`:'';
    root.innerHTML=`${overview}<section class="card whatsapp-thread wa-chat">${current?`<header class="whatsapp-thread-head wa-head chat-head">${chatHeader('WhatsApp',{avatar:esc(initials(current.profileName||current.senderPhone)),name:esc(current.profileName||'Unbekannter Absender'),subtitle:esc(linkedOrder?.wg??current.senderPhone)+(matchText?' · '+matchText:''),actions:'<button type="button" class="smallbtn" data-wa-context>Kontext</button>'+tools})}</header><div class="whatsapp-messages" aria-label="Nachrichtenverlauf" tabindex="0">${data.messages.map(message=>messageHTML(message,current,data,synthetic)).join('')}</div>${!synthetic&&data.miraReplyDraft&&!draft().body&&!draft().attempt?'<button type="button" class="smallbtn" data-wa-mira-draft>Mira-Entwurf übernehmen</button>':''}${replyComposer(data.reply,draft(),{synthetic,reviewMode:data.settings?.reviewMode,reopenArmed,file:files.get(key),templates:data.templates??[]})}`:data.settings?.reviewMode?'<div class="empty-whatsapp thread-empty"><h2>Verbindung und Versand prüfen</h2></div>':'<div class="empty-whatsapp thread-empty"><h2>Unterhaltung auswählen</h2></div>'}</section>${current&&suggestion?suggestionForm(suggestion,current,data.messages,data.appointmentHint):''}${embedded?'':'</div>'}<p data-whatsapp-message role="status" aria-live="polite"></p>`;
    const list=root.querySelector('.whatsapp-messages');
    if(list&&current){const cards=document.createElement('div');list.prepend(cards);void mountProposals(cards,synthetic,key);}
    if(list){applyDays(list,data.messages);list.scrollTop=list.scrollHeight;stuck=true;
      const target=focusId&&Array.from(list.querySelectorAll('[data-wa-message]')).find(el=>el.dataset.waMessage===focusId);
      if(target){target.dataset.waSelected='true';target.scrollIntoView({block:'center'});stuck=false;}}
    afterRender();
    if(suggestion)selectedSuggestion=suggestion.id;
    if(current&&root.isConnected&&!document.hidden)onDisplayed?.(data);
  };
  async function reload(){
    if(disposed||!root.isConnected)return;
    const next=await loadData();
    if(disposed||!root.isConnected)return;
    data=next;
    if(key)drafts.set(key,readReplyDraft(draftKey(key)));
    if(!selectedSuggestion)selectedSuggestion=data.suggestions[0]?.id??null;
    reconcileReply();draw();
  }

  async function refreshTranscript(){
    if(!refreshPending||refreshing||busy||disposed||!root.isConnected||document.hidden||!key)return;
    refreshPending=false;refreshing=true;
    const started=revision;
    try{
      const next=await loadData();
      if(disposed||!root.isConnected||started!==revision)return;
      if(document.hidden){refreshPending=true;return;}
      const previous=data,list=root.querySelector('.whatsapp-messages');
      if(loadFailed)status(root,'');
      loadFailed=false;
      data=next;reconcileReply();
      const current=conversation();
      if(!list||!current){draw();return;}
      reconcileMessages(list,previous.messages,next,current,synthetic);
      watchPdfThumbs(list);showTranscripts();
      updateReply();
      onDisplayed?.(data);
    }catch(error){
      if(!disposed&&root.isConnected&&started===revision){
        loadFailed=true;status(root,error.message,true);
        if(!retryUsed){
          retryUsed=true;
          retryTimer=setTimeout(()=>{refreshPending=true;void refreshTranscript();},4000);
        }
      }
    }finally{
      refreshing=false;
      if(refreshPending)void refreshTranscript();
    }
  }

  function syncEmojiPicker(){
    const form=root.querySelector('#whatsapp-reply-form');
    if(!form)return;
    mountEmojiPicker(root.querySelector('[data-wa-emoji]'),form.elements.body);
    autosize(form.elements.body);
    mountComposeAssistant(form.querySelector('[data-wa-ai]'),{
      channel:'whatsapp',synthetic,quickSuggest:true,suggestionStyles:true,context:()=>key,
      canWrite:()=>{const textarea=root.querySelector('#whatsapp-reply-form textarea');return Boolean(textarea&&!textarea.readOnly&&!draft().attempt);},
      read:()=>root.querySelector('#whatsapp-reply-form textarea')?.value??'',
      write:value=>{
        const textarea=root.querySelector('#whatsapp-reply-form textarea');if(!textarea||textarea.readOnly)return false;
        textarea.value=value.slice(0,4096);textarea.dispatchEvent(new window.Event('input',{bubbles:true}));textarea.focus({preventScroll:true});return true;
      },
      suggest:async(style,text)=>(await postComposeAssistant('/api/whatsapp/reply-suggestion',{conversationKey:key,style,draft:text,confirmed:true})).text
    });
  }
  function showTranscripts(){
    for(const button of root.querySelectorAll('[data-wa-transcribe]')){
      const text=transcripts.get(button.dataset.waTranscribe);
      if(!text)continue;
      button.hidden=true;const output=button.nextElementSibling;output.textContent=text;output.hidden=false;
    }
  }
  let stopVoice=()=>{},voiceNode=null;
  function syncVoice(){
    const node=root.querySelector('[data-chat-voice]');
    if(node===voiceNode)return;
    stopVoice();voiceNode=node;
    stopVoice=mountChatVoice(node,root.querySelector('#whatsapp-reply-form textarea'),{synthetic,report:(value,error)=>status(root,value,error)});
  }
  function afterRender(){syncVoice();syncEmojiPicker();watchPdfThumbs(root);showTranscripts();}

  function updateReply(){
    const composer=root.querySelector('.whatsapp-reply'),state=draft();
    if(!composer)return;
    const template=document.createElement('template');
    template.innerHTML=replyComposer(data.reply,state,{synthetic,reviewMode:data.settings?.reviewMode,reopenArmed,file:files.get(key),templates:data.templates??[]});
    const next=template.content.firstElementChild;
    if(composer.tagName!==next.tagName){composer.replaceWith(next);syncEmojiPicker();syncVoice();return;}
    if(!composer.matches('form'))return;
    composer.className=next.className;
    const oldTemplates=composer.querySelector('.wa-templates'),newTemplates=next.querySelector('.wa-templates');
    if(oldTemplates&&newTemplates){if(oldTemplates.innerHTML!==newTemplates.innerHTML)oldTemplates.replaceWith(newTemplates);}
    else if(oldTemplates)oldTemplates.remove();
    else if(newTemplates)composer.querySelector('[data-wa-ai]').after(newTemplates);

    // Keep the active textarea (and its IME composition, selection and scroll) in place.
    const textarea=composer.elements.body;
    const oldVoice=composer.querySelector('[data-chat-voice]'),newVoice=next.querySelector('[data-chat-voice]');
    if(oldVoice&&!newVoice)oldVoice.remove();else if(!oldVoice&&newVoice)composer.querySelector('.wa-input').before(newVoice);syncVoice();
    textarea.readOnly=next.elements.body.readOnly;textarea.maxLength=next.elements.body.maxLength;
    composer.querySelector('[data-wa-upload]').disabled=textarea.readOnly;
    composer.querySelector('[data-wa-file-chip]').replaceWith(next.querySelector('[data-wa-file-chip]'));syncEmojiPicker();
    if(textarea.value!==state.body){textarea.value=state.body;autosize(textarea);}
    // The info line is optional now; swap it and the template box as whole elements.
    const oldInfo=composer.querySelector('.wa-reply-info'),newInfo=next.querySelector('.wa-reply-info');
    if(oldInfo&&newInfo)oldInfo.replaceWith(newInfo);else if(oldInfo)oldInfo.remove();else if(newInfo)composer.prepend(newInfo);
    const oldReopen=composer.querySelector('.wa-reopen'),newReopen=next.querySelector('.wa-reopen');if(oldReopen&&newReopen)oldReopen.replaceWith(newReopen);
    composer.querySelector('[data-wa-reply-count]').replaceWith(next.querySelector('[data-wa-reply-count]'));
    composer.querySelector('[data-wa-reply-send]').disabled=next.querySelector('[data-wa-reply-send]').disabled;
    const oldPending=composer.querySelector('.whatsapp-reply-pending'),newPending=next.querySelector('.whatsapp-reply-pending');
    if(oldPending&&!newPending)oldPending.remove();
    else if(newPending){if(oldPending)oldPending.textContent=newPending.textContent;else composer.append(newPending);}
  }

  function onChange(event){
    if(!root.isConnected){dispose();return;}
    if(!event.detail?.groups?.some(group=>group==='whatsapp'||group==='whatsapp-detail'))return;
    clearTimeout(retryTimer);retryUsed=false;refreshPending=true;
    void refreshTranscript();
  }
  function wake(){
    if(!root.isConnected){dispose();return;}
    if(document.hidden)return;
    if(loadFailed)refreshPending=true;
    if(refreshPending)void refreshTranscript();
    else if(conversation())onDisplayed?.(data);
  }
  function dispose(){
    disposed=true;stopVoice();reader?.abort();
    clearTimeout(retryTimer);
    window.removeEventListener('wg-panel-change',onChange);
    window.removeEventListener('online',wake);
    document.removeEventListener('visibilitychange',wake);
  }
  async function sendReply(){
    if(synthetic||data.settings?.reviewMode||!key||data.reply?.allowed!==true||!data.reply.recipient||!data.reply.sourceMessageId)return;
    const state=draft(),form=root.querySelector('#whatsapp-reply-form');if(!form||state.attempt)return;
    const body=form.elements.body.value,file=files.get(key);
    if((!file&&!body.trim())||body.length>(file?1024:4096)){status(root,file?'Die Bildunterschrift darf höchstens 1024 Zeichen haben.':'Bitte eine Nachricht mit höchstens 4096 Zeichen eingeben.',true);return;}
    state.body=body;state.attempt={requestId:state.miraDraftId??crypto.randomUUID(),sourceMessageId:data.reply.sourceMessageId,body,state:'pending'};
    if(!saveDraft(state)){state.attempt=null;status(root,'Der Versandversuch kann in diesem Tab nicht sicher gespeichert werden. Es wurde keine Nachricht gesendet.',true);return;}
    const attempt=state.attempt,conversationKey=key;draw();
    try{
      const reply={requestId:attempt.requestId,conversationKey,sourceMessageId:attempt.sourceMessageId,body:attempt.body,confirmed:true};
      let payload=reply;
      if(file){payload=new window.FormData();payload.set('reply',JSON.stringify(reply));payload.set('file',file,file.name);}
      const result=await request('/reply',payload);
      if(result.accepted!==true||result.outgoing?.requestId!==attempt.requestId||result.outgoing?.sendState!=='accepted')throw Error('Keine eindeutige Versandbestätigung erhalten.');
      attempt.state='accepted';saveDraft(state,attempt.requestId,conversationKey);if(disposed||conversationKey!==key||!root.isConnected)return;
      data.messages=[...data.messages.filter(message=>message.requestId!==attempt.requestId),result.outgoing];draw();
      await reload();status(root,result.message||'Meta hat die Antwort angenommen. Der Zustellstatus kann über „Aktualisieren“ geprüft werden.');
    }catch(error){
      if(error.notSent===true){state.attempt=null;saveDraft(state,attempt.requestId,conversationKey);if(disposed||conversationKey!==key||!root.isConnected)return;draw();status(root,error.message+' Es wurde keine Nachricht gesendet. Dein Text bleibt erhalten.',true);return;}
      if(attempt.state!=='accepted')attempt.state='uncertain';saveDraft(state,attempt.requestId,conversationKey);if(disposed||conversationKey!==key||!root.isConnected)return;draw();
      status(root,attempt.state==='accepted'?'Meta hat die Antwort angenommen. Bitte die Ansicht über „Aktualisieren“ erneut laden.':error.message+' Der Versand bleibt gesperrt, bis „Aktualisieren“ den gespeicherten Status eindeutig bestätigt.',true);
    }
  }
  async function sendReopen(){
    const reply=data.reply;if(synthetic||data.settings?.reviewMode||!key||reply?.allowed===true||!reply?.reopen||!reply.recipient||!reply.sourceMessageId)return;
    reopenArmed=false;
    const result=await request('/reopen',{requestId:crypto.randomUUID(),conversationKey:key,sourceMessageId:reply.sourceMessageId,confirmed:true});
    await reload();status(root,result.message||'Meta hat die Vorlage angenommen.');
  }
  async function run(action){
    if(busy||disposed)return;
    busy=true;revision++;
    if(refreshing){refreshPending=true;reader?.abort();}
    root.setAttribute('aria-busy','true');
    try{await action();}catch(error){status(root,error.message,true);}
    finally{busy=false;root.removeAttribute('aria-busy');if(refreshPending)void refreshTranscript();}
  }
  // Like Panelchat: stay at the newest message while photos and PDF previews finish loading.
  let stuck=true;
  root.addEventListener('click',event=>{const message=event.target.closest('[data-wa-direction="incoming"]');if(message){root.querySelector('[data-wa-selected]')?.removeAttribute('data-wa-selected');message.dataset.waSelected='true';}});
  root.addEventListener('scroll',event=>{const list=event.target;if(list.matches?.('.whatsapp-messages'))stuck=list.scrollHeight-list.scrollTop-list.clientHeight<90;},true);
  const keepBottom=event=>{const list=event.target.closest?.('.whatsapp-messages');if(stuck&&list)list.scrollTop=list.scrollHeight;};
  root.addEventListener('load',keepBottom,true);root.addEventListener('pdf-thumb-ready',keepBottom);
  root.addEventListener('error',event=>{
    if(!event.target.matches?.('.wa-attachment img,.wa-attachment audio,.wa-attachment video'))return;
    const attachment=event.target.closest('.wa-attachment');
    attachment.querySelector('[data-wa-media-error]').hidden=false;
  },true);
  root.addEventListener('change',event=>{
    if(!event.target.matches('[data-wa-upload]'))return;
    const file=event.target.files?.[0];event.target.value='';
    if(!file||busy||draft().attempt)return;
    const type=chatFileType(file);
    if(!['image/jpeg','image/png','application/pdf'].includes(type)||!file.size||file.size>5*1024*1024){status(root,'Bitte ein JPEG, PNG oder PDF bis 5 MB wählen.',true);return;}
    const attachment=type===file.type?file:new window.File([file],file.name,{type,lastModified:file.lastModified});
    files.set(key,attachment);status(root,'');updateReply();
  });
  root.addEventListener('input',event=>{
    if(!event.target.matches('#whatsapp-reply-form textarea[name=body]')||!key)return;
    // A growing input field must not hide the newest message, unless the reader scrolled up.
    const list=root.querySelector('.whatsapp-messages'),pinned=list&&list.scrollHeight-list.scrollTop-list.clientHeight<90;
    autosize(event.target);if(pinned)list.scrollTop=list.scrollHeight;
    const state=draft();if(state.attempt)return;state.body=event.target.value;saveDraft(state);
    const form=event.target.form;form.querySelector('[data-wa-reply-count]').hidden=state.body.length<=(files.has(key)?1024:4096)*.8;form.querySelector('[data-wa-reply-count]').textContent=state.body.length+'/'+(files.has(key)?1024:4096)+' Zeichen';
    form.querySelector('[data-wa-reply-send]').disabled=synthetic||data.settings?.reviewMode||data.reply?.allowed!==true||!data.reply.recipient||!data.reply.sourceMessageId||(!files.has(key)&&!state.body.trim())||state.body.length>(files.has(key)?1024:4096);
  });
  root.addEventListener('click',event=>{
    const context=event.target.closest('[data-wa-context]');
    if(context){const box=document.createElement('div');box.innerHTML=conversationContext(conversation(),data);
      const content=box.querySelector('details>div');const settings=content.querySelector('[data-wa-edit-templates]');settings?.remove();
      openChatContext(context,content.innerHTML);return;
    }
    const done=event.target.closest('[data-wa-done]');
    if(done)return run(async()=>{
      const conversationKey=key,result=await request('/done',{conversationKey,done:done.dataset.waDone==='true'},synthetic);
      if(key===conversationKey&&done.isConnected){
        const current=conversation();if(current)current.done=result.done;
        done.dataset.waDone=String(!result.done);done.textContent=result.done?'Wieder öffnen':'Erledigt';
        window.dispatchEvent(new window.CustomEvent('wg-panel-change',{detail:{groups:['whatsapp']}}));
      }
    });
    const quick=event.target.closest('[data-wa-template]');
    if(quick){
      const field=root.querySelector('#whatsapp-reply-form textarea'),value=data.templates?.[Number(quick.dataset.waTemplate)]?.body;
      if(field&&!field.readOnly&&value){const next=[field.value.trimEnd(),value].filter(Boolean).join('\n');if(next.length>field.maxLength){status(root,'Die Vorlage passt nicht in den Entwurf.',true);return;}field.value=next;field.dispatchEvent(new window.Event('input',{bubbles:true}));field.focus();quick.closest('details').open=false;}
      return;
    }
    if(event.target.closest('[data-wa-edit-templates]'))return run(async()=>{
      const url='/api/mailbox/communication-preferences';
      const response=await fetch(url);if(!response.ok)throw Error('Vorlagen konnten nicht geladen werden.');
      const saved=await response.json(),dialog=document.createElement('dialog');
      dialog.className='modal communication-preferences';
      dialog.innerHTML=`<form><header class="modalhead"><h2>Kommunikation &amp; Vorlagen</h2><button type="button" data-template-close aria-label="Schließen">×</button></header><div class="modalbody">
        <label>Firmenname<input name="name" maxlength="120" value="${esc(saved.name)}"></label><label>Anrede<select name="salutation"><option>Sie</option><option ${saved.salutation==='du'?'selected':''}>du</option></select></label>
        <label>E-Mail-Signatur<textarea name="signature" maxlength="500">${esc(saved.signature)}</textarea></label>
        <label>Schnellvorlagen · je Zeile Name | Text<textarea name="templates" rows="6" maxlength="6200">${esc(saved.templates.map(item=>item.label+' | '+item.body.replace(/\n/g,' ')).join('\n'))}</textarea></label>
        <p role="status" data-template-status></p><button class="primary" type="submit">Speichern</button></div></form>`;
      dialog.querySelector('[data-template-close]').addEventListener('click',()=>dialog.close());
      dialog.addEventListener('close',()=>dialog.remove(),{once:true});
      dialog.querySelector('form').addEventListener('submit',async e=>{
        e.preventDefault();const controls=e.target.elements,save=e.submitter;save.disabled=true;
        const templates=controls.templates.value.split('\n').filter(line=>line.trim()).map(line=>{const [label,...body]=line.split('|');return {label,body:body.join('|').trim()};});
        try{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:controls.name.value,salutation:controls.salutation.value,signature:controls.signature.value,templates})});
          const result=await r.json();if(!r.ok)throw Error(result.error||'Speichern fehlgeschlagen.');if(data){data.templates=result.templates;updateReply();}dialog.close();
        }catch(error){dialog.querySelector('[data-template-status]').textContent=error.message;}finally{save.disabled=false;}
      });
      document.body.append(dialog);dialog.showModal();
    });
    const preview=event.target.closest('[data-wa-preview]');
    if(preview){
      const toEntry=msg=>{
        if(!(msg?.hasMedia||msg?.attachmentName))return null;
        const sent=msg.direction==='outgoing',name=sent?msg.attachmentName:mediaName(msg);
        const declared=sent?msg.attachmentMime:mediaMime(msg);
        const mime=canPreviewDocument(declared)&&declared!=='application/octet-stream'?declared:fileMime(name);
        if(!canPreviewDocument(mime))return null;
        return {id:msg.id,url:sent?'/api/whatsapp/outgoing-file/'+encodeURIComponent(msg.id):mediaUrl(msg.id,synthetic),mime,name};
      };
      const gallery=(data.messages??[]).map(toEntry).filter(Boolean);
      const idx=gallery.findIndex(item=>item.id===preview.dataset.waPreview);
      const message=data.messages.find(item=>item.id===preview.dataset.waPreview);
      if(idx>=0){
        try{openReceiptPreview({...gallery[idx],items:gallery,index:idx,opener:preview,sourceRoot:root,fullscreen:true});}
        catch(error){status(root,error.message,true);}
      }else if(message?.hasMedia||message?.attachmentName){
        const sent=message.direction==='outgoing',name=sent?message.attachmentName:mediaName(message);
        const declared=sent?message.attachmentMime:mediaMime(message);
        const mime=canPreviewDocument(declared)&&declared!=='application/octet-stream'?declared:fileMime(name);
        try{openReceiptPreview({url:sent?'/api/whatsapp/outgoing-file/'+encodeURIComponent(message.id):mediaUrl(message.id,synthetic),mime,name,opener:preview,sourceRoot:root,fullscreen:true});}
        catch(error){status(root,error.message,true);}
      }
      return;
    }
    const target=event.target.closest('[data-wa-conversation]');if(target)run(async()=>{key=target.dataset.waConversation;selectedSuggestion=null;reopenArmed=false;await reload();});
    const voiceNote=event.target.closest('[data-wa-transcribe]');
    if(voiceNote){run(async()=>{
      voiceNote.disabled=true;
      try{const id=voiceNote.dataset.waTranscribe,result=await request('/transcribe',{messageId:id},synthetic);transcripts.set(id,result.text);showTranscripts();}
      finally{voiceNote.disabled=false;}
    });return;}
    if(event.target.closest('[data-wa-mira-draft]')){
      const state=draft(),prepared=data.miraReplyDraft;
      if(prepared&&!state.body&&!state.attempt){
        state.body=prepared.body;state.miraDraftId=prepared.id;saveDraft(state);draw();
        root.querySelector('#whatsapp-reply-form textarea')?.focus();
      }
      return;
    }
    if(event.target.closest('[data-wa-remove-file]')){files.delete(key);updateReply();return;}
    if(event.target.closest('[data-wa-reply-send]'))run(sendReply);
    if(event.target.closest('[data-wa-reopen]')){reopenArmed=true;updateReply();root.querySelector('[data-wa-reopen-send]')?.focus({preventScroll:true});}
    if(event.target.closest('[data-wa-reopen-cancel]')){reopenArmed=false;updateReply();}
    if(event.target.closest('[data-wa-reopen-send]'))run(async()=>{try{await sendReopen();}catch(error){reopenArmed=false;try{await reload();}catch{}throw error;}});
    const calendarButton=event.target.closest('[data-wa-appointment-check]');
    if(calendarButton&&data.appointmentHint){
      const label=calendarButton.parentElement.querySelector('[data-wa-appointment-status]');
      const conversationKey=key,offerMessageId=data.appointmentHint.offerMessageId;
      calendarButton.disabled=true;label.textContent='Startzeit wird geprüft …';
      run(async()=>{
        try{
          const result=await request('/appointment-check',{conversationKey,offerMessageId},synthetic);
          label.textContent=({
            'panel-busy':'Diese Startzeit ist im Panel belegt.',
            busy:'Diese Startzeit ist im geschäftlichen Google-Kalender belegt.',
            clear:'Kein Konflikt zur Startzeit im geschäftlichen Google-Kalender. Dauer und Standort noch prüfen.',
            'not-connected':'Der primäre Geschäftskalender ist im Panel noch nicht verbunden oder geprüft.',
            'not-checked':'Im Testbereich wird Google nicht abgefragt.'
          })[result.calendar]??'Google-Kalender gerade nicht prüfbar. Bitte manuell prüfen.';
        }catch(error){label.textContent='Startzeit nicht geprüft. Chat aktualisieren und erneut versuchen.';throw error;}
        finally{calendarButton.disabled=false;}
      });return;
    }
    const appointmentButton=event.target.closest('[data-wa-appointment-hint]');
    if(appointmentButton&&data.appointmentHint){
      const form=appointmentButton.closest('form'),hint=data.appointmentHint;
      form.elements.desiredDate.value=hint.date;form.elements.timeWindow.value=hint.time;
      const note='Terminwunsch aus WhatsApp: '+hint.location+'. Noch zu prüfen.';
      if(!form.elements.note.value.includes(note))form.elements.note.value=[note,form.elements.note.value].filter(Boolean).join('\n').slice(0,2000);
      form.elements.desiredDate.focus();return;
    }
    if(event.target.closest('[data-wa-refresh]'))run(reload);
    const receipt=event.target.closest('[data-wa-receipt]');if(receipt)run(async()=>{const result=await request('/documents/import',{messageId:receipt.dataset.waReceipt,confirmed:true},synthetic);await reload();status(root,result.message,result.import?.state==='failed');});
    if(event.target.closest('[data-wa-analyze]'))run(async()=>{if(!key)return;const dialogPromise=confirmTransfer(synthetic);const dialog=document.querySelector('.whatsapp-confirm');dialog.dataset.conversation=key;const suggestion=await dialogPromise;if(!suggestion)return;selectedSuggestion=suggestion.id;await reload();toast('KI-Vorschlag gespeichert. Bitte Angaben vor der Übernahme prüfen.');});
    const prior=event.target.closest('[data-wa-suggestion]');if(prior){selectedSuggestion=prior.dataset.waSuggestion;draw();}
  });
  root.addEventListener('submit',event=>{
    if(event.target.hasAttribute('data-wa-receipt-source')){event.preventDefault();event.stopPropagation();run(async()=>{const result=await request('/documents/source',{conversationKey:key,enabled:event.target.elements.enabled.checked,confirmed:true},synthetic);await reload();status(root,result.message);});return;}
    if(event.target.id==='whatsapp-reply-form'){event.preventDefault();event.stopPropagation();return;}
    if(event.target.dataset.waAssign){event.preventDefault();event.stopPropagation();run(async()=>{const form=event.target,result=await request('/media/assign',{messageId:form.dataset.waAssign,orderId:form.elements.orderId.value,confirmed:true},synthetic);await reload();toast(result.duplicate?'Foto war diesem Auftrag bereits zugeordnet.':'Anhang zugeordnet und unter „Angebot & Termin“ verfügbar.');});return;}
    if(event.target.id!=='whatsapp-apply-form')return;event.preventDefault();event.stopPropagation();run(async()=>{const form=event.target,values=new FormData(form),source={};for(const name of ['name','phone','vehicle','city','desiredDate','timeWindow','plate','email','address','service','note'])source[name]=values.get(name)??'';const photoIds=values.getAll('photoIds');if(photoIds.length>10)throw new Error('Bitte höchstens zehn Fahrzeugfotos auswählen.');const result=await request('/apply',{suggestionId:selectedSuggestion,customerId:values.get('customerId')||null,source,photoIds,confirmed:form.elements.confirmed.checked},synthetic);await reload();toast(result.duplicate?'Vorhandene Anfrage geöffnet; kein Duplikat erstellt.':'Anfrage '+result.order.wg+' angelegt. Preis und Termin bleiben offen.');if(result.photos)status(root,result.photos.attached+' Foto(s) übernommen.'+(result.photos.failed?' '+result.photos.failed+' Foto(s) nicht übernommen. Bitte im Chat einzeln prüfen und zuordnen.':''),Boolean(result.photos.failed));});
  });
  window.addEventListener('wg-panel-change',onChange);
  window.addEventListener('online',wake);
  document.addEventListener('visibilitychange',wake);
  draw();void run(reload);
  dispose.hasPending=()=>files.has(key);
  dispose.hasSending=()=>Boolean(key&&draft().attempt?.state==='pending'&&busy);
  return dispose;
}
