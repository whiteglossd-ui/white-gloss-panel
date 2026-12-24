import {euroCents} from './pricing.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const when=value=>value&&Number.isFinite(new Date(value).getTime())?new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Berlin'}).format(new Date(value))+' Europe/Berlin':'noch nicht';
const money=cents=>cents==null?'—':new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(cents/100);
const lines=value=>Array.isArray(value)?value.map(item=>typeof item==='string'?item:`${item.title??''}${item.text?' | '+item.text:''}${item.question?' | '+item.answer:''}${item.src?item.src+' | '+(item.alt??''):''}${item.before?item.before+' | '+item.after+' | '+item.alt:''}${item.quote?item.quote+' | '+item.author:''}`).join('\n'):'';
const field=(label,name,value,{kind='text',list='',required=false,rows=3,hint='',readonly=false,options=null}={})=>options?`<label>${esc(label)}<select data-field="${name}" ${readonly?'disabled':''}>${options.map(([id,text])=>`<option value="${esc(id)}" ${value===id?'selected':''}>${esc(text)}</option>`).join('')}</select>${hint?`<small class="hint">${esc(hint)}</small>`:''}</label>`:`<label>${esc(label)}${kind==='area'?`<textarea data-field="${name}" ${list?`data-kind="${list}"`:''} rows="${rows}" ${required?'required':''} ${readonly?'readonly':''}>${esc(value??'')}</textarea>`:`<input data-field="${name}" ${kind==='cents'?'data-kind="cents" inputmode="decimal"':''} value="${esc(kind==='cents'&&value!=null?(value/100).toFixed(2).replace('.',','):value??'')}" ${required?'required':''} ${readonly?'readonly':''}>`}${hint?`<small class="hint">${esc(hint)}</small>`:''}</label>`;
const check=(label,name,checked)=>`<label class="check"><input data-field="${name}" type="checkbox" ${checked?'checked':''}>${esc(label)}</label>`;
function readFields(form){
  const data={};
  for(const input of form.querySelectorAll('[data-field]')){
    const key=input.dataset.field;
    if(input.type==='checkbox')data[key]=input.checked;
    else if(input.dataset.kind==='cents')data[key]=input.value.trim()?euroCents(input.value):null;
    else if(input.dataset.kind==='lines')data[key]=input.value.split('\n').map(line=>line.trim()).filter(Boolean);
    else if(input.dataset.kind==='gallery')data[key]=input.value.split('\n').map(line=>line.trim()).filter(Boolean).map(line=>{const [src,alt='']=line.split('|');return {src:src.trim(),alt:alt.trim()};});
    else if(input.dataset.kind==='pairs')data[key]=input.value.split('\n').map(line=>line.trim()).filter(Boolean).map(line=>line.split('|').map(part=>part.trim()));
    else data[key]=input.value;
  }
  return data;
}
function servicePayload(data){
  return {name:data.name,shortTitle:data.shortTitle,summary:data.summary,description:data.description,priceCents:data.priceCents,priceFrom:data.priceFrom!==false,internalPriceCents:data.internalPriceCents,vehicleCategory:data.vehicleCategory,scopeSummary:data.scopeSummary,steps:data.steps??[],addons:data.addons??[],duration:data.duration,previewImage:data.previewImage,gallery:data.gallery??[],icon:data.icon,category:data.category,featured:data.featured===true,landingSlug:data.landingSlug,internalLinks:data.internalLinks??[],slug:data.slug,seoTitle:data.seoTitle,metaDescription:data.metaDescription,socialImage:data.socialImage,ctaText:data.ctaText,kind:data.kind,status:data.status};
}
function pagePayload(data){
  return {title:data.title,kicker:data.kicker,lead:data.lead,body:data.body,advantages:data.advantages??[],steps:(data.stepPairs??[]).map(([title,text])=>({title,text})),priceNote:data.priceNote,faqs:(data.faqPairs??[]).map(([question,answer])=>({question,answer})),images:data.images??[],beforeAfter:(data.beforePairs??[]).map(([before,after,alt])=>({before,after,alt})),reviews:(data.reviewPairs??[]).map(([quote,author])=>({quote,author})),ctaText:data.ctaText,showForm:data.showForm!==false,seoTitle:data.seoTitle,metaDescription:data.metaDescription,socialImage:data.socialImage,links:data.links??[]};
}
function settingsPayload(data,current){const next={...current};for(const [key,value] of Object.entries(data))next[key]=value;return next;}
const contentStatus=value=>({active:'Für Übertragung vorgesehen',inactive:'Ausgeblendet',draft:'Entwurf',archived:'Archiviert',deleted:'Gelöscht'}[value]??value);
const revisionKind=value=>({published:'Für Übertragung vorbereitet',draft:'Entwurf',baseline:'Ausgangsstand',archive:'Archiviert',restore:'Wiederhergestellter Entwurf'}[value]??value);
function diffList(changes){return changes?.length?`<ul class="website-diff">${changes.map(change=>`<li><strong>${esc(change.field)}</strong> geändert</li>`).join('')}</ul>`:'<p class="hint">Keine Abweichung zur vorbereiteten Katalogfassung.</p>';}
function mediaList(catalog){
  const found=new Map();
  const add=(src,alt)=>src&&found.set(src,alt||found.get(src)||'');
  for(const service of catalog.services){const content=service.draft??{};add(content.previewImage,content.name);add(content.socialImage,content.seoTitle);for(const image of content.gallery??[])add(image.src,image.alt);}
  for(const page of catalog.pages){const content=page.draft??{};add(content.socialImage,content.title);for(const image of content.images??[])add(image.src,image.alt);}
  const settings=catalog.settings.draft??{};add(settings.logo,'Logo');add(settings.profileImage,'Profilbild');add(settings.socialImage,'Social-Media-Bild');
  return [...found].map(([src,alt])=>`<li><code>${esc(src)}</code>${alt?' · '+esc(alt):''}</li>`).join('')||'<li>Noch keine Bildpfade hinterlegt.</li>';
}
function previewPanel(preview){return preview?`<section class="card website-preview"><h3>Gespeicherte Inhaltsdaten</h3><p class="hint">Hier siehst du die Daten des gespeicherten Entwurfs. Das ist keine Layout-Vorschau der Website. Noch nicht gespeicherte Eingaben sind nicht enthalten.</p><pre>${esc(JSON.stringify(preview,null,2))}</pre></section>`:'';}
const transferActions=new Set(['publish','publish-page','publish-settings','publish-site','retry-publish','archive','archive-page']);
function publicationStatus(publication){
  if(publication?.state==='delivered'&&publication.active===false)return {state:'delivered',label:'Übertragen, noch nicht aktiv',message:'Übertragen – Aktivierung der Website-Inhalte folgt nach Übernahme des vollständigen Bestands.'};
  if(publication?.state==='failed')return {state:'failed',label:'Übertragung fehlgeschlagen',message:'Die Website hat den Empfang nicht bestätigt. Du kannst dieselbe Fassung erneut übertragen.'};
  if(publication?.state==='pending')return {state:'pending',label:'Empfang noch offen',message:'Die Katalogfassung ist zur Übertragung vorgemerkt. Der Empfang wurde noch nicht bestätigt.'};
  if(publication?.state==='unpublished')return {state:'unpublished',label:'Noch nicht übertragen',message:'Die Katalogfassung wurde noch nicht an die Website übertragen.'};
  return {state:'unknown',label:'Empfang nicht bestätigt',message:'Für diese Fassung liegt keine bestätigte Empfangsprüfung vor. Bitte den Status aktualisieren.'};
}
function preparationIssues(preparation){
  return `<ul class="website-preparation-issues" aria-label="Zu korrigierende Einträge">${(preparation.issues??[]).map(issue=>{
    const kind={service:'Leistung',page:'Seite',settings:'Kontakt und SEO'}[issue.kind]??'Eintrag';
    const name=issue.name||issue.id;
    const action=issue.kind==='settings'?`<button type="button" data-fix-kind="settings" data-fix-id="settings">Kontakt bearbeiten</button><button type="button" data-fix-kind="settings" data-fix-id="settings" data-fix-mode="seo">SEO bearbeiten</button>`:['service','page'].includes(issue.kind)?`<button type="button" data-fix-kind="${esc(issue.kind)}" data-fix-id="${esc(issue.id)}" aria-label="${esc(kind+' '+name+' bearbeiten')}">Bearbeiten</button>`:'';
    return `<li><div><strong>${esc(kind)}: ${esc(name)}</strong><p>${esc(issue.message)}</p></div>${action?`<div class="website-preparation-actions">${action}</div>`:''}</li>`;
  }).join('')}</ul>`;
}
function publicationPanel(catalog,{synthetic,studio}){
  const publication=catalog.publication,receiptStatus=publicationStatus(publication),blocked=catalog.preparation?.blocked===true,prepared=catalog.preparation?.pending===true;
  const status=blocked?{state:'blocked',label:'Übertragung blockiert',message:'Die vorbereitete Katalogfassung enthält noch ungültige Angaben. Öffne die genannten Einträge und wähle nach der Korrektur „Korrektur übernehmen“. Solange weitere Einträge ungültig sind, bleibt die Korrektur im Panel. Sobald alle Einträge gültig sind, wird die vollständige Fassung übertragen.'}:prepared?{state:'prepared',label:'Änderungen vorbereitet',message:'Die Änderungen sind im Panel vorbereitet und noch nicht übertragen. Übertrage jetzt die vorbereitete Fassung. Die öffentliche Website wird dadurch noch nicht aktiviert.'}:receiptStatus;
  const drafts=[...catalog.services,...catalog.pages,catalog.settings].filter(item=>!['deleted','archived'].includes(item.status)&&(!item.published||item.changes?.length)).length;
  const retryable=!blocked&&!prepared&&['failed','pending'].includes(status.state)&&Number.isSafeInteger(publication?.revision)&&publication.revision>0;
  return `<section class="card website-publication" data-publication-state="${status.state}"><div class="website-publication-heading"><h3>Inhalte und Übertragung</h3><span class="website-publication-badge" role="status">${esc(status.label)}</span></div><div class="website-publication-grid"><div><span>Öffentliche Website</span><strong>Bisheriger Website-Stand</strong><p>Die öffentlichen Seiten werden erst nach Übernahme des vollständigen Bestands auf die Panel-Inhalte umgestellt.</p></div><div><span>Entwürfe im Panel</span><strong>${drafts?drafts+' gespeicherte'+(drafts===1?'r Entwurf':' Entwürfe'):'Keine offenen Entwürfe'}</strong><p>„Entwurf speichern“ behält Änderungen im Panel. Im jeweiligen Formular kannst du sie zur Übertragung übernehmen.</p></div></div><p class="website-publication-message">${esc(status.message)}</p>${blocked?preparationIssues(catalog.preparation):''}${(blocked||prepared)&&publication?.revision>0?`<p class="hint website-publication-previous"><strong>Bisheriger Übertragungsstand: ${esc(receiptStatus.label)}.</strong> Dieser Stand gehört zu einer älteren Fassung. Die jetzt vorbereiteten Änderungen sind darin noch nicht enthalten.</p>`:''}${status.state==='failed'&&publication?.detail?`<p class="website-publication-error">${esc(publication.detail)}</p>`:''}${!blocked&&(studio||retryable||prepared)?`<div class="website-publication-actions">${retryable?`<button type="button" class="primary" data-retry-publish ${synthetic?'disabled':''}>Übertragung wiederholen</button>`:studio||prepared?`<button type="button" class="primary" data-publish-site ${synthetic?'disabled':''}>${prepared?'Fassung übertragen':'Zur Website übertragen'}</button>`:''}</div><p class="hint">${retryable?'Die Wiederholung verwendet genau die zuletzt vorbereitete Fassung.':'Dieser Button überträgt die vorbereitete Katalogfassung. Einzelne Entwürfe übernimmst du zuerst im jeweiligen Formular.'}</p>`:''}<details class="website-publication-details"><summary>Technische Details</summary><dl><div><dt>${blocked||prepared?'Bisherige Übertragungsfassung':'Fassung'}</dt><dd>${esc(publication?.revision??catalog.revision??'—')}</dd></div><div><dt>Prüfsumme</dt><dd><code>${esc(publication?.hash||'Noch keine')}</code></dd></div><div><dt>Letzter Übertragungsversuch</dt><dd>${esc(when(publication?.attemptedAt))}</dd></div><div><dt>Auf der Website aktiviert</dt><dd>${publication?.active===false?'Nein – vollständige Inhaltsübernahme steht aus':'Nicht bestätigt'}</dd></div>${publication?.detail&&status.state!=='failed'?`<div><dt>Empfangsprüfung</dt><dd>${esc(publication.detail)}</dd></div>`:''}</dl></details></section>`;
}
export async function mountWebsite(root,{api,synthetic=false,section='studio',toast,markSaved,registerRefresh}={}){
  if(!root)return;
  const token=crypto.randomUUID();root.dataset.mount=token;
  let catalog,tab='leistungen',selected=null,preview=null,error='',busy=false,aufgeklappt=false;
  const alive=()=>root.isConnected&&root.dataset.mount===token;
  const transferLabel=()=>catalog.preparation?.blocked?'Korrektur übernehmen':'Zur Website übertragen';
  const transferConfirmation=message=>catalog.preparation?.blocked?'Diese Änderung im Panel speichern und in die vorbereitete Katalogfassung übernehmen? Solange weitere Einträge ungültig sind, bleibt die Korrektur im Panel. Sobald alle Einträge gültig sind, wird die Fassung übertragen. Die öffentliche Website bleibt bis zur Übernahme des vollständigen Bestands unverändert.':message;
  const showError=message=>{
    error=String(message||'Die Anfrage konnte nicht abgeschlossen werden. Bitte erneut versuchen.');
    const alert=root.querySelector('[data-website-error]');
    if(alert){alert.textContent=error;alert.hidden=false;}
  };
  const lockControls=message=>{
    busy=true;root.setAttribute('aria-busy','true');
    const controls=[...root.querySelectorAll('button,input,textarea,select')].map(control=>[control,control.disabled]);
    for(const [control] of controls)control.disabled=true;
    const status=root.querySelector('[data-operation-state]');if(status)status.textContent=message;
    const alert=root.querySelector('[data-website-error]');if(alert){alert.textContent='';alert.hidden=true;}
    return ()=>{
      busy=false;if(!alive())return;root.removeAttribute('aria-busy');
      for(const [control,disabled] of controls)if(root.contains(control))control.disabled=disabled;
      const current=root.querySelector('[data-operation-state]');if(current)current.textContent='';
    };
  };
  const paint=()=>{
    if(!alive())return;
    const studio=section==='studio';
    const services=catalog.services.filter(item=>item.status!=='deleted'&&(studio||item.status!=='archived')&&(studio||selected||item.status!=='archived'));
    const visible=services.filter(item=>item.status!=='archived'||root.dataset.archive==='open');
    root.innerHTML=`<div class="website-editor"><div class="website-toolbar">${studio?['leistungen','seiten','medien','kontakt','seo'].map(id=>`<button type="button" class="${tab===id?'primary':''}" data-tab="${id}">${{leistungen:'Leistungen',seiten:'Seiten',medien:'Medien',kontakt:'Kontakt und Visitenkarte',seo:'SEO'}[id]}</button>`).join(''):'<strong>Leistungen auf der Website</strong>'}<button type="button" data-refresh class="refresh-control" aria-label="Aktualisieren" title="Aktualisieren"><span aria-hidden="true">↻</span></button></div>${publicationPanel(catalog,{synthetic,studio})}<p class="website-operation" data-operation-state role="status" aria-live="polite"></p><div class="error" data-website-error role="alert" ${error?'':'hidden'}>${esc(error)}</div><div data-content-preview>${previewPanel(preview)}</div><div data-panel></div></div>`;
    const panel=root.querySelector('[data-panel]');
    if(tab==='leistungen')panel.innerHTML=servicePanel(visible,studio);
    else if(tab==='seiten')panel.innerHTML=pagePanel();
    else if(tab==='medien')panel.innerHTML=`<section class="card"><h3>Verwendete Bilder</h3><p class="hint">Neue Dateien bleiben in der bestehenden optimierten Auslieferung der Website. Hier werden nur die Pfade gepflegt.</p><ul>${mediaList(catalog)}</ul></section>`;
    else if(tab==='kontakt')panel.innerHTML=settingsPanel('kontakt');
    else panel.innerHTML=settingsPanel('seo');
    // Der ältere Katalog ist zugeklappt. Eine offene oder gescheiterte Übertragung muss trotzdem sofort zu sehen sein.
    const klappe=root.closest('details');
    if(klappe&&!aufgeklappt&&root.querySelector('[data-retry-publish]')){aufgeklappt=true;klappe.open=true;}
    markSaved?.(root);
  };
  const servicePanel=(visible,studio)=>{
    if(selected?.kind==='service')return serviceForm(catalog.services.find(item=>item.id===selected.id));
    return `<div class="actions">${synthetic?'':`<button type="button" data-create>Neue Leistung</button>`}${studio?`<button type="button" data-archive-toggle>${root.dataset.archive==='open'?'Archiv ausblenden':'Archiv anzeigen'}</button>`:''}</div><div class="grid2">${visible.map(item=>`<section class="card"><h3>${esc(item.draft.name)}</h3><p>${esc(item.draft.summary||item.draft.scopeSummary||'')}</p><p class="hint">${esc(contentStatus(item.status))} · ${money(item.draft.priceCents)} · ${esc(item.slug)} · ${esc(when(item.updatedAt))}</p>${diffList(item.changes)}<button type="button" data-open="service" data-id="${esc(item.id)}">Bearbeiten</button></section>`).join('')||'<p>Keine Leistungen in dieser Ansicht.</p>'}</div>${selected?.kind==='new'?createForm():''}`;
  };
  const createForm=()=>`<form class="card formsection"><h3>Neue Leistung</h3>${field('Name','name','',{required:true})}${field('Kurzer Text','summary','')}${field('Öffentlicher Preis in €','priceCents',null,{kind:'cents',required:true})}${field('URL-Slug','slug','')}<div class="actions"><button type="button" class="primary" data-create-save>Als Entwurf speichern</button><button type="button" data-cancel>Abbrechen</button></div></form>`;
  const serviceForm=item=>{
    if(!item)return '<p>Leistung nicht gefunden.</p>';
    const d=item.draft,locked=Boolean(item.catalogId);
    return `<form class="card formsection" data-editor="service" data-id="${esc(item.id)}" data-version="${item.version}"><div class="actions"><button type="button" data-back>Zur Liste</button><button type="button" class="primary" data-save ${synthetic?'disabled':''}>Entwurf speichern</button><button type="button" class="primary" data-publish ${synthetic?'disabled':''}>${transferLabel()}</button><button type="button" data-preview ${synthetic?'disabled':''}>Inhaltsdaten</button><button type="button" data-cancel>Abbrechen</button></div><p class="hint">Entwurf gespeichert ${esc(when(item.updatedAt))}. Für die Übertragung vorbereitet ${esc(when(item.publishedAt))}. ${locked?'Der öffentliche Preis dieser Katalogleistung wird oben im Preisformular geändert.':''}</p>${diffList(item.changes)}<div class="grid2">${field('Name','name',d.name,{required:true})}${field('Kurztitel','shortTitle',d.shortTitle)}${field('Status in der Katalogfassung','status',d.status==='inactive'?'inactive':'active',{options:[['active','aufnehmen'],['inactive','ausblenden']]})}${field('Kategorie','category',d.category)}${field('Fahrzeugkategorie','vehicleCategory',d.vehicleCategory,{options:[['',''],['kompakt','Kompakt'],['suv','SUV-Limousine'],['transporter','Van-Transporter'],['alle','Alle']]})}${field('Dauer','duration',d.duration)}${field('Öffentlicher Preis in €','priceCents',d.priceCents,{kind:'cents',readonly:locked,hint:locked?'Änderung im Formular „Dienstleistungspreise“ darüber.':'Preis oder Preis ab, brutto.'})}${field('Interner Kalkulationspreis in €','internalPriceCents',d.internalPriceCents,{kind:'cents',hint:'Nur im Panel. Erscheint nicht auf der Website, in JSON-LD oder auf der Visitenkarte.'})}${field('URL-Slug','slug',d.slug)}${field('Landingpage','landingSlug',d.landingSlug,{hint:'Vorhandener Pfad unter /leistungen/…'})}${field('Icon','icon',d.icon)}${field('Sortierung folgt der Liste','sort','')}</div>${check('Preis als „ab“ zeigen', 'priceFrom', d.priceFrom!==false)}${check('Hervorheben','featured',d.featured)}<div class="grid2">${field('Kurzer Text','summary',d.summary,{kind:'area'})}${field('Ausführlicher Text','description',d.description,{kind:'area',rows:8})}${field('Leistungsumfang','scopeSummary',d.scopeSummary,{kind:'area'})}${field('Arbeitsschritte, eine Zeile je Schritt','steps',lines(d.steps),{kind:'area',list:'lines',rows:6})}${field('Zusatzleistungen, eine Zeile je Eintrag','addons',lines(d.addons),{kind:'area',list:'lines'})}${field('Interne Links, eine Zeile je Pfad','internalLinks',lines(d.internalLinks),{kind:'area',list:'lines'})}</div><div class="grid2">${field('Vorschaubild','previewImage',d.previewImage)}${field('Social-Media-Bild','socialImage',d.socialImage)}${field('Galerie: Pfad | Alt-Text','gallery',lines(d.gallery),{kind:'area',list:'gallery',rows:4})}${field('SEO-Titel','seoTitle',d.seoTitle)}${field('Meta-Beschreibung','metaDescription',d.metaDescription,{kind:'area'})}${field('Call-to-Action','ctaText',d.ctaText)}</div><input type="hidden" data-field="kind" value="${esc(d.kind)}"><div class="actions"><button type="button" data-duplicate ${synthetic?'disabled':''}>Duplizieren</button><button type="button" data-archive ${synthetic?'disabled':''}>Archivieren</button><button type="button" data-history>Frühere Fassungen</button></div><div data-history></div>${item.catalogId?'<p class="hint">Feste Katalogleistungen werden archiviert, nicht gelöscht. Bestehende Aufträge bleiben zugeordnet.</p>':`<label>Zum Löschen den Namen genau eingeben<input data-confirm value=""></label><button type="button" class="danger" data-delete ${synthetic?'disabled':''}>Endgültig löschen</button>`}</form>`;
  };
  const pagePanel=()=>{
    if(selected?.kind==='page')return pageForm(catalog.pages.find(item=>item.id===selected.id));
    return `<div class="actions"><button type="button" data-create-page ${synthetic?'disabled':''}>Neue Landingpage</button></div><div class="grid2">${catalog.pages.filter(item=>item.status!=='deleted').map(item=>`<section class="card"><h3>${esc(item.draft.title||item.slug)}</h3><p class="hint">${esc(contentStatus(item.status))} · /leistungen/${esc(item.slug)} · ${esc(when(item.updatedAt))}</p>${item.status==='draft'&&!item.publishedAt?'<p class="notice">Dieser Entwurf enthält bisher nur einen kurzen Auszug. Vor der Aktivierung wird der vollständige Inhalt der bestehenden Website übernommen.</p>':''}<button type="button" data-open="page" data-id="${esc(item.id)}">Bearbeiten</button></section>`).join('')}</div>`;
  };
  const pageForm=item=>{
    if(!item)return '<p>Seite nicht gefunden.</p>';
    const d=item.draft;
    return `<form class="card formsection" data-editor="page" data-id="${esc(item.id)}" data-version="${item.version}"><div class="actions"><button type="button" data-back>Zur Liste</button><button type="button" class="primary" data-save-page ${synthetic?'disabled':''}>Entwurf speichern</button><button type="button" class="primary" data-publish-page ${synthetic?'disabled':''}>${transferLabel()}</button><button type="button" data-preview-page ${synthetic?'disabled':''}>Inhaltsdaten</button><button type="button" data-cancel>Abbrechen</button></div><p class="hint">Stand ${esc(when(item.updatedAt))}. Vorgesehene Adresse: /leistungen/${esc(item.slug)}. Änderungen an der Adresse werden für die spätere Aktivierung vorbereitet.</p>${item.status==='draft'&&!item.published?'<p class="notice">Dieser Entwurf enthält bisher nur den kurzen Auszug. Die Übertragung speichert eine Lesekopie auf der Website. Die öffentliche Seite wird erst nach Übernahme des vollständigen Bestands aktiviert.</p>':''}${diffList(item.changes)}<div class="grid2">${field('Titel','title',d.title,{required:true})}${field('Überschrift','kicker',d.kicker)}${field('URL-Slug','slug',item.slug)}${field('Zugehörige Leistung','serviceId',item.serviceId??'',{options:[['', 'keine'],...catalog.services.filter(service=>service.status!=='deleted').map(service=>[service.id,service.draft.name])]})}</div>${field('Einleitung','lead',d.lead,{kind:'area'})}${field('Beschreibung','body',d.body,{kind:'area',rows:8})}<div class="grid2">${field('Vorteile, eine Zeile','advantages',lines(d.advantages),{kind:'area',list:'lines'})}${field('Ablauf: Titel | Text','stepPairs',(d.steps??[]).map(step=>step.title+' | '+step.text).join('\n'),{kind:'area',list:'pairs'})}${field('Preishinweis','priceNote',d.priceNote)}${field('FAQs: Frage | Antwort','faqPairs',(d.faqs??[]).map(faq=>faq.question+' | '+faq.answer).join('\n'),{kind:'area',list:'pairs'})}${field('Bilder: Pfad | Alt-Text','images',lines(d.images),{kind:'area',list:'gallery'})}${field('Vorher-Nachher: vorher | nachher | Alt-Text','beforePairs',(d.beforeAfter??[]).map(item=>item.before+' | '+item.after+' | '+item.alt).join('\n'),{kind:'area',list:'pairs'})}${field('Bewertungen: Zitat | Name','reviewPairs',(d.reviews??[]).map(item=>item.quote+' | '+item.author).join('\n'),{kind:'area',list:'pairs'})}${field('Interne Links','links',lines(d.links),{kind:'area',list:'lines'})}${field('Call-to-Action','ctaText',d.ctaText)}${field('SEO-Titel','seoTitle',d.seoTitle)}${field('Meta-Beschreibung','metaDescription',d.metaDescription,{kind:'area'})}${field('Social-Media-Bild','socialImage',d.socialImage)}</div>${check('Anfrageformular anzeigen','showForm',d.showForm!==false)}<div class="actions"><button type="button" data-duplicate-page ${synthetic?'disabled':''}>Vorlage duplizieren</button><button type="button" data-archive-page ${synthetic?'disabled':''}>Archivieren</button><button type="button" data-history-page>Frühere Fassungen</button></div><div data-history></div><label>Zum Löschen den Titel genau eingeben<input data-confirm value=""></label><button type="button" class="danger" data-delete-page ${synthetic?'disabled':''}>Endgültig löschen</button></form>`;
  };
  const settingsPanel=mode=>{
    const d=catalog.settings.draft,seo=mode==='seo';
    return `<form class="card formsection" data-editor="settings" data-version="${catalog.settings.version}"><div class="actions"><button type="button" class="primary" data-save-settings ${synthetic?'disabled':''}>Entwurf speichern</button><button type="button" class="primary" data-publish-settings ${synthetic?'disabled':''}>${transferLabel()}</button><button type="button" data-preview-settings ${synthetic?'disabled':''}>Inhaltsdaten</button><button type="button" data-cancel>Abbrechen</button></div><p class="hint">Stand ${esc(when(catalog.settings.updatedAt))}. Diese Angaben werden für Website und Visitenkarte vorbereitet. Die öffentliche Visitenkarte unter /visitenkarte.html wird in diesem Schritt noch nicht umgestellt.</p>${diffList(catalog.settings.changes)}<div class="grid2">${seo?`${field('SEO-Titel','seoTitle',d.seoTitle)}${field('Meta-Beschreibung','metaDescription',d.metaDescription,{kind:'area'})}${field('Social-Media-Bild','socialImage',d.socialImage)}`:`${field('Name','name',d.name,{required:true})}${field('Firmenname','legalName',d.legalName,{required:true})}${field('Inhaber','owner',d.owner)}${field('Telefon','phone',d.phone)}${field('E-Mail','email',d.email)}${field('Straße','street',d.street)}${field('PLZ','postalCode',d.postalCode)}${field('Ort','city',d.city)}${field('Leistungsstandort','serviceLocation',d.serviceLocation)}${field('Land','country',d.country)}${field('Website','website',d.website)}${field('Öffnungszeiten','hoursLabel',d.hoursLabel)}${field('WhatsApp','whatsapp',d.whatsapp)}${field('Instagram','instagram',d.instagram)}${field('Facebook','facebook',d.facebook,{hint:'Leer lassen, bis eine Profiladresse feststeht.'})}${field('Logo','logo',d.logo)}${field('Markenfarbe','brandColor',d.brandColor,{hint:'Hex-Farbe, z. B. #39495B'})}${field('Profilbild','profileImage',d.profileImage)}${field('Beschreibung','description',d.description,{kind:'area'})}${field('Call-to-Action','ctaText',d.ctaText)}${field('Impressum','imprintPath',d.imprintPath)}${field('Datenschutz','privacyPath',d.privacyPath)}`}</div>${seo?`<h3>SEO der Leistungen und Seiten</h3><ul>${catalog.services.filter(item=>item.status==='active').map(item=>`<li>${esc(item.draft.name)}: ${esc(item.draft.seoTitle||'ohne SEO-Titel')}</li>`).join('')}${catalog.pages.filter(item=>item.status!=='deleted').map(item=>`<li>${esc(item.draft.title||item.slug)}: ${esc(item.draft.seoTitle||'ohne SEO-Titel')}</li>`).join('')}</ul>`:''}</form>`;
  };
  async function send(payload,{confirmText}={}){
    if(synthetic||busy||!alive())return;
    if(confirmText&&!window.confirm(confirmText))return;
    error='';
    const unlock=lockControls(transferActions.has(payload.action)?'Übertragung wird geprüft …':'Anfrage wird bearbeitet …');
    try{
      const result=await api('website-catalog',payload);
      if(!alive())return result;
      if(result.catalog)catalog=result.catalog;
      if(result.snapshot&&payload.action==='preview'){
        preview=result.snapshot;root.querySelector('[data-content-preview]').innerHTML=previewPanel(preview);
        toast?.('Inhaltsdaten des gespeicherten Entwurfs geöffnet.');return result;
      }
      preview=null;
      const blocked=result.preparation?.blocked===true||result.catalog?.preparation?.blocked===true;
      const prepared=result.preparation?.pending===true||result.catalog?.preparation?.pending===true;
      const message=blocked||prepared?(result.message||(blocked?'Korrektur im Panel vorbereitet. Die Übertragung bleibt blockiert.':'Änderungen im Panel vorbereitet. Bitte die vorbereitete Fassung übertragen.')):transferActions.has(payload.action)?publicationStatus(result.catalog?.publication??result.publication).message:payload.action==='delete'||payload.action==='delete-page'?'Im Panel gelöscht. Die öffentliche Website bleibt unverändert.':result.message??'Gespeichert.';
      toast?.(message);
      if(payload.action==='create'||payload.action==='duplicate')selected={kind:'service',id:result.id};
      if(payload.action==='create-page'||payload.action==='duplicate-page'){tab='seiten';selected={kind:'page',id:result.id};}
      paint();return result;
    }
    catch(cause){if(alive())showError(cause.message);}
    finally{unlock();}
  }
  async function onClick(event){
    if(!alive()||busy)return;
    const button=event.target.closest('button');if(!button||!root.contains(button)||button.disabled)return;
    try{
    if(button.dataset.tab){tab=button.dataset.tab;selected=null;preview=null;paint();return;}
    if(button.hasAttribute('data-refresh')){
      const unlock=lockControls('Status wird geladen …');
      try{const next=await api('website-catalog');if(alive()){catalog=next;error='';paint();}}finally{unlock();}
      return;
    }
    if(button.dataset.archiveToggle!==undefined||button.hasAttribute('data-archive-toggle')){root.dataset.archive=root.dataset.archive==='open'?'':'open';paint();return;}
    if(button.dataset.create!==undefined||button.hasAttribute('data-create')){selected={kind:'new'};paint();return;}
    if(button.dataset.fixKind){
      const kind=button.dataset.fixKind;
      if(['service','page','settings'].includes(kind)){
        tab=kind==='settings'&&button.dataset.fixMode==='seo'?'seo':{service:'leistungen',page:'seiten',settings:'kontakt'}[kind];selected=kind==='settings'?null:{kind,id:button.dataset.fixId};preview=null;error='';paint();
        root.querySelector('[data-editor] [data-field]')?.focus();
      }
      return;
    }
    if(button.dataset.open){selected={kind:button.dataset.open,id:button.dataset.id};paint();return;}
    if(button.dataset.back!==undefined||button.hasAttribute('data-back')||button.hasAttribute('data-cancel')){if(button.hasAttribute('data-cancel')&&!window.confirm('Nicht gespeicherte Eingaben in diesem Formular verwerfen?'))return;selected=null;preview=null;paint();return;}
    const form=button.closest('form');
    if(button.hasAttribute('data-create-save')){const data=readFields(form);await send({action:'create',content:servicePayload({...data,priceFrom:true,vehicleCategory:'kompakt',kind:'custom',status:'inactive'}),sortOrder:999});return;}
    if(button.hasAttribute('data-create-page')){await send({action:'create-page',slug:'neue-seite',content:{title:'Neue Seite',showForm:true}});return;}
    if(button.hasAttribute('data-publish-site')){await send({action:'publish-site'},{confirmText:'Die vorbereitete Katalogfassung an die Website übertragen? Gespeicherte Entwürfe sind darin nicht enthalten. Die öffentliche Website bleibt bis zur Übernahme des vollständigen Bestands unverändert.'});return;}
    if(button.hasAttribute('data-retry-publish')){await send({action:'retry-publish',revision:catalog.publication.revision},{confirmText:'Dieselbe Katalogfassung erneut übertragen? Die öffentliche Website wird dadurch noch nicht aktiviert.'});return;}
    if(!form)return;
    const id=form.dataset.id,version=Number(form.dataset.version),data=readFields(form);
    if(form.dataset.editor==='service'){
      const content=servicePayload(data);
      if(button.hasAttribute('data-save'))await send({action:'save-draft',id,version,content,status:data.status});
      if(button.hasAttribute('data-publish'))await send({action:'publish',id,version,content,status:data.status},{confirmText:transferConfirmation('Diese Eingaben speichern und die Katalogfassung an die Website übertragen? Die öffentliche Website bleibt bis zur Übernahme des vollständigen Bestands unverändert.')});
      if(button.hasAttribute('data-preview'))await send({action:'preview',kind:'service',id});
      if(button.hasAttribute('data-duplicate'))await send({action:'duplicate',id,version});
      if(button.hasAttribute('data-archive'))await send({action:'archive',id,version},{confirmText:transferConfirmation('Leistung im Panel archivieren und die vorbereitete Katalogfassung übertragen? Die öffentliche Website wird dadurch noch nicht geändert.')});
      if(button.hasAttribute('data-delete'))await send({action:'delete',id,version,confirm:form.querySelector('[data-confirm]').value});
      if(button.hasAttribute('data-history')){const result=await api('website-catalog',{action:'history',kind:'service',id});form.querySelector('[data-history]').innerHTML=`<ul>${result.revisions.map(row=>`<li>${esc(revisionKind(row.kind))} · ${esc(when(row.created_at))} <button type="button" data-restore="${row.id}">Als Entwurf wiederherstellen</button></li>`).join('')}</ul>`;}
      if(button.dataset.restore)await send({action:'restore',id,version,revisionId:Number(button.dataset.restore)});
    }
    if(form.dataset.editor==='page'){
      const content=pagePayload(data);
      if(button.hasAttribute('data-save-page'))await send({action:'save-page',id,version,slug:data.slug,serviceId:data.serviceId,content});
      if(button.hasAttribute('data-publish-page'))await send({action:'publish-page',id,version,slug:data.slug,serviceId:data.serviceId,content},{confirmText:transferConfirmation('Diese Seiteneingaben speichern und die Katalogfassung an die Website übertragen? Die öffentliche Seite bleibt bis zur Übernahme des vollständigen Bestands unverändert.')});
      if(button.hasAttribute('data-preview-page'))await send({action:'preview',kind:'page',id});
      if(button.hasAttribute('data-duplicate-page'))await send({action:'duplicate-page',id,version});
      if(button.hasAttribute('data-archive-page'))await send({action:'archive-page',id,version},{confirmText:transferConfirmation('Landingpage im Panel archivieren und die vorbereitete Katalogfassung übertragen? Die öffentliche Seite wird dadurch noch nicht geändert.')});
      if(button.hasAttribute('data-delete-page'))await send({action:'delete-page',id,version,confirm:form.querySelector('[data-confirm]').value});
      if(button.hasAttribute('data-history-page')){const result=await api('website-catalog',{action:'history',kind:'page',id});form.querySelector('[data-history]').innerHTML=`<ul>${result.revisions.map(row=>`<li>${esc(revisionKind(row.kind))} · ${esc(when(row.created_at))} <button type="button" data-restore-page="${row.id}">Als Entwurf wiederherstellen</button></li>`).join('')}</ul>`;}
      if(button.dataset.restorePage)await send({action:'restore-page',id,version,revisionId:Number(button.dataset.restorePage)});
    }
    if(form.dataset.editor==='settings'){
      const content=settingsPayload(data,catalog.settings.draft);
      if(tab==='seo'){content.seoTitle=data.seoTitle??content.seoTitle;content.metaDescription=data.metaDescription??content.metaDescription;content.socialImage=data.socialImage??content.socialImage;}
      if(button.hasAttribute('data-save-settings'))await send({action:'save-settings',version,content});
      if(button.hasAttribute('data-publish-settings'))await send({action:'publish-settings',version,content},{confirmText:transferConfirmation('Diese Angaben speichern und die Katalogfassung an die Website übertragen? Website und Visitenkarte werden erst nach Übernahme des vollständigen Bestands umgestellt.')});
      if(button.hasAttribute('data-preview-settings'))await send({action:'preview',kind:'settings',id:'settings'});
    }
    }catch(cause){if(alive())showError(cause.message);}
  }
  root.addEventListener('click',onClick);
  root.addEventListener('submit',event=>{event.preventDefault();event.stopPropagation();});
  registerRefresh?.(async canRender=>{
    if(!alive()||busy||!catalog||!canRender())return false;
    const next=await api('website-catalog');
    if(!alive()||busy||!canRender())return false;
    catalog=next;preview=null;paint();return true;
  });
  try{catalog=await api('website-catalog');if(alive())paint();}catch(cause){if(alive())root.innerHTML=`<p class="error" role="alert">${esc(cause.message)}</p>`;}
}
