const root=document.querySelector('#customer-auth-content'),title=document.querySelector('#customer-auth-title'),description=document.querySelector('#customer-auth-description'),message=document.querySelector('#customer-auth-message');
let email='',busy=false;
let setupToken=new URLSearchParams(location.hash.slice(1)).get('setup');
let returnTo=new URL(location.href).searchParams.get('returnTo')??'/kunde';
// Fragments are never sent to the server; remove the bearer token from browser history
// before the customer interacts with the page. A GET alone never consumes the link.
const storageKey='customer-setup:'+location.pathname+location.search;
try{if(setupToken!==null)window.sessionStorage.setItem(storageKey,setupToken);else setupToken=window.sessionStorage.getItem(storageKey);}catch{/* Storage is optional. */}
if(location.hash&&setupToken!==null)history.replaceState(null,'',location.pathname+location.search);
function forgetToken(){setupToken=null;try{window.sessionStorage.removeItem(storageKey);}catch{/* Storage is optional. */}}
function existingAccount(result){
 forgetToken();email=result.email;returnTo=result.customerReturnTo;
 const url=new URL(location.href);url.searchParams.delete('step');url.searchParams.set('returnTo',returnTo);history.replaceState(null,'',url.pathname+url.search);
 show('login');message.textContent=result.message;
}
const emailField='<label>E-Mail-Adresse<input name="email" type="email" autocomplete="username" maxlength="180" required></label>';
const rememberField='<label class="check"><input name="remember" type="checkbox"><span>Auf diesem privaten Gerät 30 Tage angemeldet bleiben</span></label>';
const passwordFields='<label>Neues Passwort<input name="password" type="password" autocomplete="new-password" minlength="15" maxlength="128" required></label><label>Passwort wiederholen<input name="confirmation" type="password" autocomplete="new-password" minlength="15" maxlength="128" required></label>'+rememberField;
const steps={
 renew:['Zugangsdaten anfordern','Geben Sie die E-Mail-Adresse Ihrer Anfrage ein. Sie erhalten einen persönlichen Link zum Festlegen eines Passworts.',emailField,'Zugangsdaten anfordern'],
 link:['Ihr Kundenkonto einrichten','Bestätigen Sie Ihren persönlichen Link. Anschließend wählen Sie Ihr Passwort. Damit bestätigen Sie noch keinen Auftrag oder Termin.','','Passwort einrichten'],
 login:['Willkommen zurück','Melden Sie sich mit Ihrer E-Mail-Adresse und Ihrem Passwort an.',emailField+'<label>Passwort<input name="password" type="password" autocomplete="current-password" maxlength="128" required></label>'+rememberField,'Anmelden'],
 setup:['Ihr Kundenkonto einrichten','Bestätigen Sie zuerst die E-Mail-Adresse Ihrer Anfrage. Danach wählen Sie Ihr persönliches Passwort.',emailField,'Bestätigungscode anfordern'],
 reset:['Passwort vergessen?','Sie erhalten einen persönlichen Link und einen Wiederherstellungscode per E-Mail.',emailField,'Neuen Zugangslink anfordern'],
 verify:['E-Mail bestätigen','Geben Sie den sechsstelligen Code aus Ihrer E-Mail ein. Er gilt 10 Minuten.',emailField+'<label>Bestätigungscode<input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" minlength="6" maxlength="6" required></label>','E-Mail bestätigen'],
 password:['Ihr persönliches Passwort','Wählen Sie 15 bis 128 Zeichen, zum Beispiel einen langen Satz. Danach gelangen Sie direkt in Ihren Kundenbereich.',passwordFields,'Passwort speichern und weiter'],
 suggested:['Ihr persönliches Passwort','Wir haben ein sicheres Passwort für Sie erstellt. Notieren Sie es oder speichern Sie es im Passwortmanager.','','Passwort übernehmen und weiter']
};
let suggestion='';
const suggestionButton='<button type="button" data-step="suggested">Vorgeschlagenes Passwort verwenden</button>';
const suggestedFields=()=>'<div class="customer-password-suggestion"><input name="password" type="text" readonly autocomplete="new-password" autocapitalize="off" spellcheck="false" aria-label="Vorgeschlagenes Passwort" value="'+suggestion+'"><input name="confirmation" type="hidden" value="'+suggestion+'"><button type="button" class="smallbtn" data-copy-password>Kopieren</button></div><p class="customer-password-hint">7 Zeichen, nur Buchstaben und Zahlen. Groß- und Kleinschreibung beachten.</p>'+rememberField;
async function offerPassword(){
 const form=root.querySelector('form[data-action="password"]');
 try{
  const response=await fetch('/auth/customer/suggest',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  const result=await response.json();
  if(!response.ok||!/^[A-Za-z2-9]{7}$/.test(result.password??''))return;
  if(!form?.isConnected||busy)return;
  suggestion=result.password;
  if(form.elements.password.value||form.elements.confirmation.value||form.elements.remember.checked){
   form.nextElementSibling.insertAdjacentHTML('afterbegin',suggestionButton);
   return;
  }
  show('suggested');
 }catch{/* The customer can still set their own password. */}
}
function show(step,focus=true){
 message.textContent='';busy=false;
 if(step==='link-sent'){title.textContent='Bitte E-Mail prüfen';description.textContent='Wenn die Adresse zu einem Kundenkonto gehört, erhalten Sie einen persönlichen Zugangslink.';root.innerHTML='<button class="primary" type="button" data-step="login">Zur Anmeldung</button>';}
 else{
  if(!steps[step])step='login';const [heading,text,stepFields,button]=steps[step],fields=step==='suggested'?suggestedFields():stepFields;title.textContent=heading;description.textContent=text;
  root.innerHTML='<form data-action="'+step+'">'+fields+'<button class="primary" type="submit">'+button+'</button></form><nav class="customer-access-nav" aria-label="Kundenkonto">'+(step==='login'?'<button type="button" data-step="setup">Erstmals einrichten</button><button type="button" data-step="reset">Passwort vergessen?</button><button type="button" data-step="verify">Code eingeben</button>':(step==='suggested'?'<button type="button" data-step="password">Eigenes Passwort wählen</button>':step==='password'&&suggestion?suggestionButton:'')+'<button type="button" data-step="login">Zur Anmeldung</button>'+(['verify','link','password','suggested','setup'].includes(step)?'<button type="button" data-step="renew">Zugangsdaten per E-Mail anfordern</button>':'')+(['verify','link'].includes(step)?'<button type="button" data-step="setup">Neuen Einrichtungscode anfordern</button><button type="button" data-step="reset">Neuen Wiederherstellungscode anfordern</button>':''))+'</nav>';
  const field=root.querySelector('[name="email"]');if(field)field.value=email;
 }
 if(focus)title.focus();
}
root.addEventListener('click',async event=>{const copy=event.target.closest('[data-copy-password]');if(copy){try{await navigator.clipboard.writeText(suggestion);copy.textContent='Kopiert';}catch{root.querySelector('[name="password"]')?.select();}return;}const step=event.target.closest('[data-step]')?.dataset.step;if(step&&!busy){email=root.querySelector('[name="email"]')?.value??email;show(step);}});
root.addEventListener('submit',async event=>{
 event.preventDefault();if(busy)return;const form=event.target,step=form.dataset.action,data=Object.fromEntries(new FormData(form));if(data.email)data.email=data.email.trim().toLowerCase();email=data.email??email;
 const action=['setup','reset','renew'].includes(step)?'request':step==='suggested'?'password':step;data.returnTo=returnTo;if(action==='request')data.purpose=['renew','reset'].includes(step)?'access-link':step;if(step==='login'||step==='password'||step==='suggested')data.remember=form.elements.remember.checked;if(step==='link')data.token=setupToken;
 busy=true;for(const button of root.querySelectorAll('button'))button.disabled=true;message.textContent='Bitte warten …';
 try{const response=await fetch('/auth/customer/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw Object.assign(Error(result.error||'Bitte erneut versuchen.'),{confirmedFailure:true});
  if(result.login){existingAccount(result);return;}
  if(action==='login'||action==='password'){location.replace(result.returnTo??'/kunde');return;}
  if(action==='request'){show(step==='renew'?'link-sent':'verify');message.textContent=result.message;}
  else if(action==='verify'||action==='link'){
   forgetToken();
   if(typeof result.customerReturnTo==='string')returnTo=result.customerReturnTo;
   const url=new URL(location.href);
   url.searchParams.set('returnTo',returnTo);
   url.searchParams.set('step','password');
   history.replaceState(null,'',url.pathname+url.search);
   suggestion='';
   show('password');
   void offerPassword();
  }
 }catch(error){message.textContent=action==='password'&&!error.confirmedFailure?'Die Rückmeldung zur Passwortspeicherung fehlt. Das Passwort kann bereits gespeichert sein. Wählen Sie „Zur Anmeldung“ und melden Sie sich mit dem gerade gewählten Passwort an.':error.confirmedFailure?error.message:'Verbindung fehlgeschlagen. Bitte erneut versuchen.';}finally{busy=false;for(const button of root.querySelectorAll('button'))button.disabled=false;}
});
const initialStep=setupToken!==null?'link':new URL(location.href).searchParams.get('step')??'login';
show(initialStep,false);if(initialStep==='password')offerPassword();

if(setupToken)fetch('/auth/customer/link-status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:setupToken})}).then(async response=>{
 if(response.ok){const result=await response.json();if(result.login&&!busy&&root.querySelector('form[data-action="link"]'))existingAccount(result);}
}).catch(()=>{/* Manual confirmation remains available. */});
