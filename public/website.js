import {euroCents} from './pricing.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const when=value=>value?new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Berlin'}).format(new Date(value))+' Europe/Berlin':'noch nicht';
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
  const pair=(row,keys)=>data[row]?.map(parts=>Object.fromEntries(keys.map((key,index)=>[key,parts[index]??''])))??[];
  return {name:data.name,shortTitle:data.shortTitle,summary:data.summary,description:data.description,priceCents:data.priceCents,priceFrom:data.priceFrom!==false,internalPriceCents:data.internalPriceCents,vehicleCategory:data.vehicleCategory,scopeSummary:data.scopeSummary,steps:data.steps??[],addons:data.addons??[],duration:data.duration,previewImage:data.previewImage,gallery:data.gallery??[],icon:data.icon,category:data.category,featured:data.featured===true,landingSlug:data.landingSlug,internalLinks:data.internalLinks??[],slug:data.slug,seoTitle:data.seoTitle,metaDescription:data.metaDescription,socialImage:data.socialImage,ctaText:data.ctaText,kind:data.kind,status:data.status};
}
function pagePayload(data){
  return {title:data.title,kicker:data.kicker,lead:data.lead,body:data.body,advantages:data.advantages??[],steps:(data.stepPairs??[]).map(([title,text])=>({title,text})),priceNote:data.priceNote,faqs:(data.faqPairs??[]).map(([question,answer])=>({question,answer})),images:data.images??[],beforeAfter:(data.beforePairs??[]).map(([before,after,alt])=>({before,after,alt})),reviews:(data.reviewPairs??[]).map(([quote,author])=>({quote,author})),ctaText:data.ctaText,showForm:data.showForm!==false,seoTitle:data.seoTitle,metaDescription:data.metaDescription,socialImage:data.socialImage,links:data.links??[]};
}
function settingsPayload(data,current){const next={...current};for(const [key,value] of Object.entries(data))next[key]=value;return next;}
function diffList(changes){return changes?.length?`<ul class="website-diff">${changes.map(change=>`<li><strong>${esc(change.field)}</strong> geändert</li>`).join('')}</ul>`:'<p class="hint">Keine Abweichung zur veröffentlichten Fassung.</p>';}
function mediaList(catalog){
  const found=new Map();
  const add=(src,alt)=>src&&found.set(src,alt||found.get(src)||'');
  for(const service of catalog.services){const content=service.draft??{};add(content.previewImage,content.name);add(content.socialImage,content.seoTitle);for(const image of content.gallery??[])add(image.src,image.alt);}
  for(const page of catalog.pages){const content=page.draft??{};add(content.socialImage,content.title);for(const image of content.images??[])add(image.src,image.alt);}
  const settings=catalog.settings.draft??{};add(settings.logo,'Logo');add(settings.profileImage,'Profilbild');add(settings.socialImage,'Social-Media-Bild');
  return [...found].map(([src,alt])=>`<li><code>${esc(src)}</code>${alt?' · '+esc(alt):''}</li>`).join('')||'<li>Noch keine Bildpfade hinterlegt.</li>';
}
export async function mountWebsite(root,{api,synthetic=false,section='studio',toast,markSaved,onPrices}={}){
  if(!root)return;
  const token=crypto.randomUUID();root.dataset.mount=token;
  let catalog,tab=section==='leistungen'?'leistungen':'leistungen',selected=null,preview=null,error='';
  const alive=()=>root.isConnected&&root.dataset.mount===token;
  const paint=()=>{
    if(!alive())return;
    const studio=section==='studio';
    const services=catalog.services.filter(item=>item.status!=='deleted'&&(studio||item.status!=='archived')&&(studio||selected||item.status!=='archived'));
    const visible=services.filter(item=>item.status!=='archived'||root.dataset.archive==='open');
    root.innerHTML=`<div class="website-editor"><div class="website-toolbar">${studio?['leistungen','seiten','medien','kontakt','seo'].map(id=>`<button type="button" class="${tab===id?'primary':''}" data-tab="${id}">${{leistungen:'Leistungen',seiten:'Seiten',medien:'Medien',kontakt:'Kontakt und Visitenkarte',seo:'SEO'}[id]}</button>`).join(''):'<strong>Leistungen auf der Website</strong>'}<button type="button" data-refresh>Aktualisieren</button>${studio?'<button type="button" class="primary" data-publish-site '+ (synthetic?'disabled':'')+'>Veröffentlichte Fassung übertragen</button>':''}</div><p class="hint">Speichern hält den Entwurf im Panel. Die öffentliche Website, die Formulare und die Visitenkarte ändern sich erst nach „Veröffentlichen“. Letzte Übertragung: ${esc(catalog.publish?when(catalog.publish.created_at)+' · '+(catalog.publish.pushed?'übernommen':'Website behält die letzte Fassung'):'noch keine')}.</p><div class="error" role="alert">${esc(error)}</div>${preview?`<section class="card website-preview"><h3>Vorschau des Entwurfs</h3><p class="hint">Die bestehende Website setzt diese Inhalte in ihr Layout. Diese Vorschau ändert die Live-Seite nicht.</p><pre>${esc(JSON.stringify(preview,null,2))}</pre></section>`:''}<div data-panel></div></div>`;
    const panel=root.querySelector('[data-panel]');
    if(tab==='leistungen')panel.innerHTML=servicePanel(visible,studio);
    else if(tab==='seiten')panel.innerHTML=pagePanel();
    else if(tab==='medien')panel.innerHTML=`<section class="card"><h3>Verwendete Bilder</h3><p class="hint">Neue Dateien bleiben in der bestehenden optimierten Auslieferung der Website. Hier werden nur die Pfade gepflegt.</p><ul>${mediaList(catalog)}</ul></section>`;
    else if(tab==='kontakt')panel.innerHTML=settingsPanel('kontakt');
    else panel.innerHTML=settingsPanel('seo');
    markSaved?.(root);
  };
  const servicePanel=(visible,studio)=>{
    if(selected?.kind==='service')return serviceForm(catalog.services.find(item=>item.id===selected.id));
    return `<div class="actions">${synthetic?'':`<button type="button" data-create>Neue Leistung</button>`}${studio?`<button type="button" data-archive-toggle>${root.dataset.archive==='open'?'Archiv ausblenden':'Archiv anzeigen'}</button>`:''}</div><div class="grid2">${visible.map(item=>`<section class="card"><h3>${esc(item.draft.name)}</h3><p>${esc(item.draft.summary||item.draft.scopeSummary||'')}</p><p class="hint">${esc(item.status)} · ${money(item.draft.priceCents)} · ${esc(item.slug)} · ${esc(when(item.updatedAt))}</p>${diffList(item.changes)}<button type="button" data-open="service" data-id="${esc(item.id)}">Bearbeiten</button></section>`).join('')||'<p>Keine Leistungen in dieser Ansicht.</p>'}</div>${selected?.kind==='new'?createForm():''}`;
  };
  const createForm=()=>`<form class="card formsection"><h3>Neue Leistung</h3>${field('Name','name','',{required:true})}${field('Kurzer Text','summary','')}${field('Öffentlicher Preis in Cent-Eingabe €','priceCents',null,{kind:'cents',required:true})}${field('URL-Slug','slug','')}<div class="actions"><button type="button" class="primary" data-create-save>Als Entwurf speichern</button><button type="button" data-cancel>Abbrechen</button></div></form>`;
  const serviceForm=item=>{
    if(!item)return '<p>Leistung nicht gefunden.</p>';
    const d=item.draft,locked=Boolean(item.catalogId);
    return `<form class="card formsection" data-editor="service" data-id="${esc(item.id)}" data-version="${item.version}"><div class="actions"><button type="button" data-back>Zur Liste</button><button type="button" class="primary" data-save ${synthetic?'disabled':''}>Entwurf speichern</button><button type="button" class="primary" data-publish ${synthetic?'disabled':''}>Veröffentlichen</button><button type="button" data-preview ${synthetic?'disabled':''}>Vorschau</button><button type="button" data-cancel>Abbrechen</button></div><p class="hint">Stand ${esc(when(item.updatedAt))}. Veröffentlicht ${esc(when(item.publishedAt))}. ${locked?'Der öffentliche Preis dieser Katalogleistung wird oben im Preisformular geändert.':''}</p>${diffList(item.changes)}<div class="grid2">${field('Name','name',d.name,{required:true})}${field('Kurztitel','shortTitle',d.shortTitle)}${field('Status bei Veröffentlichung','status',d.status==='inactive'?'inactive':'active',{options:[['active','aktiv'],['inactive','inaktiv']]})}${field('Kategorie','category',d.category)}${field('Fahrzeugkategorie','vehicleCategory',d.vehicleCategory,{options:[['',''],['kompakt','Kompakt'],['suv','SUV / Limousine'],['transporter','Transporter'],['alle','Alle']]})}${field('Dauer','duration',d.duration)}${field('Öffentlicher Preis in €','priceCents',d.priceCents,{kind:'cents',readonly:locked,hint:locked?'Änderung im Formular „Dienstleistungspreise“ darüber.':'Preis oder Preis ab, brutto.'})}${field('Interner Kalkulationspreis in €','internalPriceCents',d.internalPriceCents,{kind:'cents',hint:'Nur im Panel. Erscheint nicht auf der Website, in JSON-LD oder auf der Visitenkarte.'})}${field('URL-Slug','slug',d.slug)}${field('Landingpage','landingSlug',d.landingSlug,{hint:'Vorhandener Pfad unter /leistungen/…'})}${field('Icon','icon',d.icon)}${field('Sortierung folgt der Liste','sort','')}</div>${check('Preis als „ab“ zeigen', 'priceFrom', d.priceFrom!==false)}${check('Hervorheben','featured',d.featured)}<div class="grid2">${field('Kurzer Text','summary',d.summary,{kind:'area'})}${field('Ausführlicher Text','description',d.description,{kind:'area',rows:8})}${field('Leistungsumfang','scopeSummary',d.scopeSummary,{kind:'area'})}${field('Arbeitsschritte, eine Zeile je Schritt','steps',lines(d.steps),{kind:'area',list:'lines',rows:6})}${field('Zusatzleistungen, eine Zeile je Eintrag','addons',lines(d.addons),{kind:'area',list:'lines'})}${field('Interne Links, eine Zeile je Pfad','internalLinks',lines(d.internalLinks),{kind:'area',list:'lines'})}</div><div class="grid2">${field('Vorschaubild','previewImage',d.previewImage)}${field('Social-Media-Bild','socialImage',d.socialImage)}${field('Galerie: Pfad | Alt-Text','gallery',lines(d.gallery),{kind:'area',list:'gallery',rows:4})}${field('SEO-Titel','seoTitle',d.seoTitle)}${field('Meta-Beschreibung','metaDescription',d.metaDescription,{kind:'area'})}${field('Call-to-Action','ctaText',d.ctaText)}</div><input type="hidden" data-field="kind" value="${esc(d.kind)}"><div class="actions"><button type="button" data-duplicate ${synthetic?'disabled':''}>Duplizieren</button><button type="button" data-archive ${synthetic?'disabled':''}>Archivieren</button><button type="button" data-history>Frühere Fassungen</button></div><div data-history></div>${item.catalogId?'<p class="hint">Feste Katalogleistungen werden archiviert, nicht gelöscht. Bestehende Aufträge bleiben zugeordnet.</p>':`<label>Zum Löschen den Namen genau eingeben<input data-confirm value=""></label><button type="button" class="danger" data-delete ${synthetic?'disabled':''}>Endgültig löschen</button>`}</form>`;
  };
  const pagePanel=()=>{
    if(selected?.kind==='page')return pageForm(catalog.pages.find(item=>item.id===selected.id));
    return `<div class="actions"><button type="button" data-create-page ${synthetic?'disabled':''}>Neue Landingpage</button></div><div class="grid2">${catalog.pages.filter(item=>item.status!=='deleted').map(item=>`<section class="card"><h3>${esc(item.draft.title||item.slug)}</h3><p class="hint">${esc(item.status)} · /leistungen/${esc(item.slug)} · ${esc(when(item.updatedAt))}</p>${item.status==='draft'&&!item.publishedAt?'<p class="notice">Dieser Entwurf ist der kurze Auszug. Die ausführliche öffentliche Seite bleibt, bis du diese Landingpage ausdrücklich veröffentlichst.</p>':''}<button type="button" data-open="page" data-id="${esc(item.id)}">Bearbeiten</button></section>`).join('')}</div>`;
  };
  const pageForm=item=>{
    if(!item)return '<p>Seite nicht gefunden.</p>';
    const d=item.draft;
    return `<form class="card formsection" data-editor="page" data-id="${esc(item.id)}" data-version="${item.version}"><div class="actions"><button type="button" data-back>Zur Liste</button><button type="button" class="primary" data-save-page ${synthetic?'disabled':''}>Entwurf speichern</button><button type="button" class="primary" data-publish-page ${synthetic?'disabled':''}>Veröffentlichen</button><button type="button" data-preview-page ${synthetic?'disabled':''}>Vorschau</button><button type="button" data-cancel>Abbrechen</button></div><p class="hint">Stand ${esc(when(item.updatedAt))}. Die Adresse bleibt unter /leistungen/${esc(item.slug)}. Ein geänderter Slug leitet die alte Adresse weiter.</p>${item.status==='draft'&&!item.published?'<p class="notice">Veröffentlichen ersetzt den öffentlichen Seitentext durch diesen Entwurf. Der erste Entwurf enthält nur den kurzen Auszug, nicht den vollständigen bisherigen Fließtext.</p>':''}${diffList(item.changes)}<div class="grid2">${field('Titel','title',d.title,{required:true})}${field('Überschrift','kicker',d.kicker)}${field('URL-Slug','slug',item.slug)}${field('Zugehörige Leistung','serviceId',item.serviceId??'',{options:[['', 'keine'],...catalog.services.filter(service=>service.status!=='deleted').map(service=>[service.id,service.draft.name])]})}</div>${field('Einleitung','lead',d.lead,{kind:'area'})}${field('Beschreibung','body',d.body,{kind:'area',rows:8})}<div class="grid2">${field('Vorteile, eine Zeile','advantages',lines(d.advantages),{kind:'area',list:'lines'})}${field('Ablauf: Titel | Text','stepPairs',(d.steps??[]).map(step=>step.title+' | '+step.text).join('\n'),{kind:'area',list:'pairs'})}${field('Preishinweis','priceNote',d.priceNote)}${field('FAQs: Frage | Antwort','faqPairs',(d.faqs??[]).map(faq=>faq.question+' | '+faq.answer).join('\n'),{kind:'area',list:'pairs'})}${field('Bilder: Pfad | Alt-Text','images',lines(d.images),{kind:'area',list:'gallery'})}${field('Vorher-Nachher: vorher | nachher | Alt-Text','beforePairs',(d.beforeAfter??[]).map(item=>item.before+' | '+item.after+' | '+item.alt).join('\n'),{kind:'area',list:'pairs'})}${field('Bewertungen: Zitat | Name','reviewPairs',(d.reviews??[]).map(item=>item.quote+' | '+item.author).join('\n'),{kind:'area',list:'pairs'})}${field('Interne Links','links',lines(d.links),{kind:'area',list:'lines'})}${field('Call-to-Action','ctaText',d.ctaText)}${field('SEO-Titel','seoTitle',d.seoTitle)}${field('Meta-Beschreibung','metaDescription',d.metaDescription,{kind:'area'})}${field('Social-Media-Bild','socialImage',d.socialImage)}</div>${check('Anfrageformular anzeigen','showForm',d.showForm!==false)}<div class="actions"><button type="button" data-duplicate-page ${synthetic?'disabled':''}>Vorlage duplizieren</button><button type="button" data-archive-page ${synthetic?'disabled':''}>Archivieren</button><button type="button" data-history-page>Frühere Fassungen</button></div><div data-history></div><label>Zum Löschen den Titel genau eingeben<input data-confirm value=""></label><button type="button" class="danger" data-delete-page ${synthetic?'disabled':''}>Endgültig löschen</button></form>`;
  };
  const settingsPanel=mode=>{
    const d=catalog.settings.draft,seo=mode==='seo';
    return `<form class="card formsection" data-editor="settings" data-version="${catalog.settings.version}"><div class="actions"><button type="button" class="primary" data-save-settings ${synthetic?'disabled':''}>Entwurf speichern</button><button type="button" class="primary" data-publish-settings ${synthetic?'disabled':''}>Veröffentlichen</button><button type="button" data-preview-settings ${synthetic?'disabled':''}>Vorschau</button><button type="button" data-cancel>Abbrechen</button></div><p class="hint">Stand ${esc(when(catalog.settings.updatedAt))}. Visitenkarte und Website lesen dieselben veröffentlichten Angaben. Die Adresse bleibt /visitenkarte.html.</p>${diffList(catalog.settings.changes)}<div class="grid2">${seo?`${field('SEO-Titel','seoTitle',d.seoTitle)}${field('Meta-Beschreibung','metaDescription',d.metaDescription,{kind:'area'})}${field('Social-Media-Bild','socialImage',d.socialImage)}`:`${field('Name','name',d.name,{required:true})}${field('Firmenname','legalName',d.legalName,{required:true})}${field('Inhaber','owner',d.owner)}${field('Telefon','phone',d.phone)}${field('E-Mail','email',d.email)}${field('Straße','street',d.street)}${field('PLZ','postalCode',d.postalCode)}${field('Ort','city',d.city)}${field('Land','country',d.country)}${field('Website','website',d.website)}${field('Öffnungszeiten','hoursLabel',d.hoursLabel)}${field('WhatsApp','whatsapp',d.whatsapp)}${field('Instagram','instagram',d.instagram)}${field('Facebook','facebook',d.facebook,{hint:'Leer lassen, bis eine Profiladresse feststeht.'})}${field('Logo','logo',d.logo)}${field('Profilbild','profileImage',d.profileImage)}${field('Beschreibung','description',d.description,{kind:'area'})}${field('Call-to-Action','ctaText',d.ctaText)}${field('Impressum','imprintPath',d.imprintPath)}${field('Datenschutz','privacyPath',d.privacyPath)}`}</div>${seo?`<h3>SEO der Leistungen und Seiten</h3><ul>${catalog.services.filter(item=>item.status==='active').map(item=>`<li>${esc(item.draft.name)}: ${esc(item.draft.seoTitle||'ohne SEO-Titel')}</li>`).join('')}${catalog.pages.filter(item=>item.status!=='deleted').map(item=>`<li>${esc(item.draft.title||item.slug)}: ${esc(item.draft.seoTitle||'ohne SEO-Titel')}</li>`).join('')}</ul>`:''}</form>`;
  };
  async function send(payload,{confirmText}={}){
    if(synthetic)return;
    if(confirmText&&!window.confirm(confirmText))return;
    error='';
    try{const result=await api('website-catalog',payload);if(result.catalog)catalog=result.catalog;if(result.servicePrices)onPrices?.(result.servicePrices);if(result.snapshot&&payload.action.startsWith('preview'))preview=result.snapshot;else if(!payload.action.startsWith('history'))preview=null;toast?.(result.message??'Gespeichert.');if(payload.action==='create'||payload.action==='duplicate')selected={kind:'service',id:result.id};if(payload.action==='create-page'||payload.action==='duplicate-page'){tab='seiten';selected={kind:'page',id:result.id};}paint();return result;}
    catch(cause){error=cause.message;paint();}
  }
  async function onClick(event){
    const button=event.target.closest('button');if(!button||!root.contains(button))return;
    if(button.dataset.tab){tab=button.dataset.tab;selected=null;preview=null;paint();return;}
    if(button.dataset.refresh){catalog=await api('website-catalog');error='';paint();return;}
    if(button.dataset.archiveToggle!==undefined||button.hasAttribute('data-archive-toggle')){root.dataset.archive=root.dataset.archive==='open'?'':'open';paint();return;}
    if(button.dataset.create!==undefined||button.hasAttribute('data-create')){selected={kind:'new'};paint();return;}
    if(button.dataset.open){selected={kind:button.dataset.open,id:button.dataset.id};paint();return;}
    if(button.dataset.back!==undefined||button.hasAttribute('data-back')||button.hasAttribute('data-cancel')){if(button.hasAttribute('data-cancel')&&!window.confirm('Nicht gespeicherte Eingaben in diesem Formular verwerfen?'))return;selected=null;preview=null;paint();return;}
    const form=button.closest('form');
    if(button.hasAttribute('data-create-save')){const data=readFields(form);await send({action:'create',content:servicePayload({...data,priceFrom:true,vehicleCategory:'kompakt',kind:'custom',status:'inactive'}),sortOrder:999});return;}
    if(button.hasAttribute('data-create-page')){await send({action:'create-page',slug:'neue-seite',content:{title:'Neue Seite',showForm:true}});return;}
    if(button.hasAttribute('data-publish-site')){await send({action:'publish-site'},{confirmText:'Die bereits veröffentlichten Leistungen, Seiten und Kontaktdaten jetzt an die Website übertragen?'});return;}
    if(!form)return;
    const id=form.dataset.id,version=Number(form.dataset.version),data=readFields(form);
    if(form.dataset.editor==='service'){
      const content=servicePayload(data);
      if(button.hasAttribute('data-save'))await send({action:'save-draft',id,version,content,status:data.status});
      if(button.hasAttribute('data-publish'))await send({action:'publish',id,version,content,status:data.status},{confirmText:'Diese Leistung jetzt veröffentlichen? Die Website übernimmt die veröffentlichte Fassung.'});
      if(button.hasAttribute('data-preview'))await send({action:'preview',kind:'service',id});
      if(button.hasAttribute('data-duplicate'))await send({action:'duplicate',id,version});
      if(button.hasAttribute('data-archive'))await send({action:'archive',id,version},{confirmText:'Leistung archivieren? Sie verschwindet aus der öffentlichen Fassung.'});
      if(button.hasAttribute('data-delete'))await send({action:'delete',id,version,confirm:form.querySelector('[data-confirm]').value});
      if(button.hasAttribute('data-history')){const result=await api('website-catalog',{action:'history',kind:'service',id});form.querySelector('[data-history]').innerHTML=`<ul>${result.revisions.map(row=>`<li>${esc(row.kind)} · ${esc(when(row.created_at))} <button type="button" data-restore="${row.id}">Wiederherstellen</button></li>`).join('')}</ul>`;}
      if(button.dataset.restore)await send({action:'restore',id,version,revisionId:Number(button.dataset.restore)});
    }
    if(form.dataset.editor==='page'){
      const content=pagePayload(data);
      if(button.hasAttribute('data-save-page'))await send({action:'save-page',id,version,slug:data.slug,serviceId:data.serviceId,content});
      if(button.hasAttribute('data-publish-page'))await send({action:'publish-page',id,version,slug:data.slug,serviceId:data.serviceId,content},{confirmText:'Diese Landingpage jetzt veröffentlichen? Der öffentliche Seitentext wird durch diesen Entwurf ersetzt.'});
      if(button.hasAttribute('data-preview-page'))await send({action:'preview',kind:'page',id});
      if(button.hasAttribute('data-duplicate-page'))await send({action:'duplicate-page',id,version});
      if(button.hasAttribute('data-archive-page'))await send({action:'archive-page',id,version},{confirmText:'Landingpage archivieren?'});
      if(button.hasAttribute('data-delete-page'))await send({action:'delete-page',id,version,confirm:form.querySelector('[data-confirm]').value});
      if(button.hasAttribute('data-history-page')){const result=await api('website-catalog',{action:'history',kind:'page',id});form.querySelector('[data-history]').innerHTML=`<ul>${result.revisions.map(row=>`<li>${esc(row.kind)} · ${esc(when(row.created_at))} <button type="button" data-restore-page="${row.id}">Wiederherstellen</button></li>`).join('')}</ul>`;}
      if(button.dataset.restorePage)await send({action:'restore-page',id,version,revisionId:Number(button.dataset.restorePage)});
    }
    if(form.dataset.editor==='settings'){
      const content=settingsPayload(data,catalog.settings.draft);
      if(tab==='seo'){content.seoTitle=data.seoTitle??content.seoTitle;content.metaDescription=data.metaDescription??content.metaDescription;content.socialImage=data.socialImage??content.socialImage;}
      if(button.hasAttribute('data-save-settings'))await send({action:'save-settings',version,content});
      if(button.hasAttribute('data-publish-settings'))await send({action:'publish-settings',version,content},{confirmText:'Kontakt, Visitenkarte und SEO-Standard jetzt veröffentlichen?'});
      if(button.hasAttribute('data-preview-settings'))await send({action:'preview',kind:'settings',id:'settings'});
    }
  }
  root.addEventListener('click',onClick);
  root.addEventListener('submit',event=>{event.preventDefault();event.stopPropagation();});
  try{catalog=await api('website-catalog');if(alive())paint();}catch(cause){if(alive())root.innerHTML=`<p class="error" role="alert">${esc(cause.message)}</p>`;}
}
