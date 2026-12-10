// KI-Schreibhilfe im Eingabefeld: Antwortvorschlag und „Text verbessern“.
// Der Text wird erst nach dem Klick übertragen. Das Ergebnis ersetzt nur den Entwurf;
// gesendet wird weiterhin ausschließlich über den Senden-Knopf. „Rückgängig“ stellt den alten Text her.
export const REPLY_STYLES=[['friendly','Freundlich'],['short','Kurz'],['professional','Professionell'],['appointment','Termin erfragen'],['question','Rückfrage'],['detailed','Ausführlich']];
export const REWRITE_MODES=[['improve','Verbessern'],['fix','Rechtschreibung'],['short','Kürzer'],['friendly','Freundlicher'],['professional','Professioneller']];
const sparkle='<svg class="chat-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

async function post(path,body){
  const response=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error||'KI-Vorschlag konnte nicht erstellt werden.');
  return data;
}
// Buttons instead of <details>: the menu also sits inside the mail editor's own <details> tool area.
let menuCount=0;
const menu=(kind,label,items,note)=>{const id='ai-menu-'+(++menuCount);return `<div class="ai-menu" data-ai-menu="${kind}"><button type="button" class="ai-menu-toggle" aria-label="${esc(label)}" aria-expanded="false" aria-controls="${id}">${kind==='suggest'?sparkle:''}<span>${esc(label)}</span></button><div class="ai-menu-panel" id="${id}" role="group" aria-label="${esc(label)}" hidden>${items.map(([value,name])=>`<button type="button" data-ai-${kind}="${esc(value)}">${esc(name)}</button>`).join('')}<small>${esc(note)}</small></div></div>`;};

/**
 * @param {HTMLElement} host
 * @param {{channel:'whatsapp'|'email', synthetic?:boolean, read:()=>string, write:(value:string)=>boolean|void,
 *   context?:()=>string, suggest?:((style:string,draft:string)=>Promise<string>)|null, canWrite?:()=>boolean}} options
 */
export function mountComposeAssistant(host,options){
  if(!host||host.dataset.aiReady)return;host.dataset.aiReady='true';
  const {channel,synthetic=false,read,write,context=()=>'',suggest=null,quickSuggest=false,canWrite=()=>true}=options;
  host.classList.add('ai-tools');
  host.innerHTML=(quickSuggest&&suggest?'<button type="button" class="smallbtn ai-quick-suggest" data-ai-suggest="short" aria-label="KI-Antwort vorschlagen">'+sparkle+' KI-Vorschlag</button>':'')+(suggest&&(!quickSuggest||options.suggestionStyles)?menu('suggest','KI-Vorschlag',REPLY_STYLES,'Der Verlauf wird erst nach deinem Klick an die KI übertragen. Eigener Text gilt als Stichpunkte. Es wird nichts gesendet.'):'')
    +menu('rewrite','Text verbessern',REWRITE_MODES,'Dein Text wird erst nach deinem Klick an die KI übertragen. Es wird nichts gesendet.')
    +'<button type="button" class="ai-undo" data-ai-undo hidden>Rückgängig</button><small class="ai-status" data-ai-status role="status" aria-live="polite"></small>';
  const status=host.querySelector('[data-ai-status]'),undo=host.querySelector('[data-ai-undo]');
  let busy=false,previous=null;
  const say=(message,error=false)=>{status.textContent=message;status.classList.toggle('error',error);};
  const closeMenus=(except=null)=>{for(const toggle of host.querySelectorAll('.ai-menu-toggle'))if(toggle!==except){toggle.setAttribute('aria-expanded','false');toggle.nextElementSibling.hidden=true;}};
  async function run(task){
    if(busy)return;
    if(synthetic){say('Im Testbereich wird kein Text an die KI übertragen.',true);closeMenus();return;}
    if(!canWrite()){say('Der Entwurf ist gerade gesperrt.',true);closeMenus();return;}
    busy=true;host.setAttribute('aria-busy','true');closeMenus();say('KI schreibt …');
    for(const button of host.querySelectorAll('button'))button.disabled=true;
    const started=context(),before=read();
    try{
      const value=await task(before);
      if(!host.isConnected||context()!==started){return;}
      if(read()!==before){say('Du hast inzwischen weitergeschrieben. Der Vorschlag wurde nicht eingesetzt.',true);return;}
      if(write(value)===false){say('Vorschlag konnte nicht eingesetzt werden.',true);return;}
      previous=before;undo.hidden=false;say('Vorschlag eingesetzt. Bitte prüfen, dann selbst senden.');
    }catch(error){if(host.isConnected)say(error.message,true);}
    finally{busy=false;host.removeAttribute('aria-busy');for(const button of host.querySelectorAll('button'))button.disabled=false;}
  }
  host.addEventListener('click',event=>{
    const toggle=event.target.closest('.ai-menu-toggle');
    if(toggle){const open=toggle.getAttribute('aria-expanded')!=='true';closeMenus(toggle);toggle.setAttribute('aria-expanded',String(open));toggle.nextElementSibling.hidden=!open;return;}
    const rewrite=event.target.closest('[data-ai-rewrite]'),style=event.target.closest('[data-ai-suggest]');
    if(rewrite)void run(async text=>{
      if(!text.trim())throw Error('Bitte zuerst einen Text eingeben.');
      return (await post('/api/assistant/rewrite',{text,mode:rewrite.dataset.aiRewrite,channel,confirmed:true})).text;
    });
    else if(style&&suggest)void run(text=>suggest(style.dataset.aiSuggest,text));
    else if(event.target.closest('[data-ai-undo]')&&previous!==null&&canWrite()){write(previous);previous=null;undo.hidden=true;say('Vorheriger Text wiederhergestellt.');}
  });
  // Closed by a tap outside or Escape.
  host.addEventListener('keydown',event=>{if(event.key==='Escape'){const open=host.querySelector('.ai-menu-toggle[aria-expanded="true"]');if(open){event.stopPropagation();closeMenus();open.focus();}}});
  const outside=event=>{if(!host.isConnected){document.removeEventListener('pointerdown',outside);return;}if(!host.contains(event.target))closeMenus();};
  document.addEventListener('pointerdown',outside);
}
export const postComposeAssistant=post;
