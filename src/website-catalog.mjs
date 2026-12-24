import {AppError,need} from './domain.mjs';
import {extras,packages,websiteServicePrices} from './catalog.mjs';
import {WEBSITE_BASELINE} from './website-baseline.mjs';
import {normalizeCatalogReference} from './catalog-reference.mjs';

const ACTOR='owner';
const RESERVED=new Set(['admin','api','impressum','datenschutz','preise','kontakt','visitenkarte','agb','widerruf','faq','galerie','ratgeber','login','b2b']);
const VEHICLES=new Set(['','kompakt','suv','transporter','alle']);
const SERVICE_STATUSES=new Set(['active','inactive']);

function fail(error){
  if(String(error?.message??'').includes('CHECK constraint failed: ok'))throw new AppError('Diese Fassung wurde zwischenzeitlich geändert. Bitte neu laden und die Änderungen vergleichen.',409);
  throw error;
}
function plain(value,max,label,{required=false,html=false}={}){
  need(value==null||typeof value==='string',label+' ist ungültig.');
  const raw=String(value??'');
  need(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw),label+' darf keine Steuerzeichen enthalten.');
  const result=raw.trim();
  need(!required||result.length>0,'Bitte '+label+' angeben.');
  need(result.length<=max,label+' ist zu lang (höchstens '+max+' Zeichen).');
  need(html||!result.includes('<'),label+' darf kein HTML enthalten.');
  return result;
}
function centsField(value,label,{required=false}={}){
  if(value==null||value===''){need(!required,'Bitte '+label+' angeben.');return null;}
  need(Number.isSafeInteger(value)&&value>=0&&value<=10000000,label+' muss zwischen 0 und 100.000 Euro in ganzen Cent liegen.');
  return value;
}
function lines(value,max,label){
  const list=value==null||value===''?[]:Array.isArray(value)?value:String(value).split('\n');
  need(list.length<=max,label+' hat zu viele Einträge.');
  return list.map(item=>plain(item,300,label)).filter(Boolean);
}
function media(value,label){
  try{return normalizeCatalogReference(value??'');}
  catch{throw new AppError(label+' muss ein sicherer Website-Pfad oder eine https-Adresse ohne Zugangsdaten sein (höchstens 500 Zeichen).');}
}
function references(value,max,label){
  const list=value==null||value===''?[]:Array.isArray(value)?value:typeof value==='string'?value.split(/\r?\n/):null;
  need(Array.isArray(list)&&list.length<=max,label+' hat ungültige oder zu viele Einträge.');
  return list.map(item=>media(item,label)).filter(Boolean);
}
function sortOrderField(value){
  const order=value==null||value===''?999:value;
  need(Number.isSafeInteger(order)&&order>=0&&order<=1000000,'Die Sortierung muss eine ganze Zahl zwischen 0 und 1.000.000 sein.');
  return order;
}
function slugOf(value,fallback){
  const raw=plain(value||fallback,80,'URL-Slug').toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
  need(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(raw)&&raw.length<=80,'Bitte einen gültigen URL-Slug aus Buchstaben, Zahlen und Bindestrichen angeben.');
  need(!RESERVED.has(raw),'Dieser URL-Slug ist für eine bestehende Seite reserviert.');
  return raw;
}
function pairs(value,max,fields,label){
  const list=value==null?[]:value;
  need(Array.isArray(list)&&list.length<=max,label+' hat zu viele Einträge.');
  return list.map(item=>{
    need(item&&typeof item==='object'&&!Array.isArray(item),label+' ist ungültig.');
    return Object.fromEntries(fields.map(([key,itemLabel,limit,isReference])=>{
      const value=isReference?media(item[key],itemLabel):plain(item[key],limit,itemLabel,{required:true});
      need(value,'Bitte '+itemLabel+' angeben.');
      return [key,value];
    }));
  });
}
function gallery(value){
  const list=value==null?[]:value;
  need(Array.isArray(list)&&list.length<=24,'Höchstens 24 Bilder.');
  const seen=new Set();
  return list.map(item=>{
    const src=media(item?.src??item,'Bild');
    need(src,'Bitte für jedes Bild eine Adresse angeben.');
    need(!seen.has(src),'Ein Bild darf nicht mehrfach in derselben Galerie stehen.');
    seen.add(src);
    return {src,alt:plain(item?.alt,300,'Alt-Text',{required:true})};
  });
}
function serviceContent(input,{publishing}){
  need(input&&typeof input==='object'&&!Array.isArray(input),'Ungültige Leistung.');
  const content={
    name:plain(input.name,120,'Name der Leistung',{required:true}),
    shortTitle:plain(input.shortTitle,80,'Kurztitel'),
    summary:plain(input.summary,500,'kurze Beschreibung'),
    description:plain(input.description,20000,'ausführliche Beschreibung'),
    priceCents:centsField(input.priceCents,'Preis',{required:publishing}),
    priceFrom:input.priceFrom!==false,
    internalPriceCents:centsField(input.internalPriceCents,'interner Preis'),
    vehicleCategory:plain(input.vehicleCategory,20,'Fahrzeugkategorie'),
    scopeSummary:plain(input.scopeSummary,500,'Leistungsumfang'),
    steps:lines(input.steps,40,'Arbeitsschritte'),
    addons:lines(input.addons,40,'Zusatzleistungen'),
    duration:plain(input.duration,80,'Dauer'),
    previewImage:media(input.previewImage,'Vorschaubild'),
    gallery:gallery(input.gallery),
    icon:plain(input.icon,40,'Icon'),
    category:plain(input.category,80,'Kategorie'),
    featured:input.featured===true,
    landingSlug:input.landingSlug?slugOf(input.landingSlug):'',
    internalLinks:references(input.internalLinks,12,'Interne Verlinkung'),
    slug:slugOf(input.slug,input.name),
    seoTitle:plain(input.seoTitle,160,'SEO-Titel'),
    metaDescription:plain(input.metaDescription,320,'Meta-Beschreibung'),
    socialImage:media(input.socialImage,'Social-Media-Vorschaubild'),
    ctaText:plain(input.ctaText,80,'Call-to-Action'),
    kind:['package','extra','custom'].includes(input.kind)?input.kind:'custom',
    status:input.status==='inactive'?'inactive':'active'
  };
  need(content.name.length>=2,'Bitte den Namen der Leistung mit mindestens zwei Zeichen angeben.');
  need(VEHICLES.has(content.vehicleCategory),'Fahrzeugkategorie ist ungültig.');
  need(JSON.stringify(content).length<=100000,'Die Leistung ist zu umfangreich.');
  if(publishing&&content.gallery.some(image=>!image.alt))throw new AppError('Bitte für jedes Bild einen Alt-Text angeben.');
  return content;
}
function pageContent(input,{publishing}){
  need(input&&typeof input==='object'&&!Array.isArray(input),'Ungültige Seite.');
  const content={
    title:plain(input.title,200,'Seitentitel',{required:publishing}),
    kicker:plain(input.kicker,120,'Überschrift'),
    lead:plain(input.lead,4000,'Einleitung'),
    body:plain(input.body,20000,'Leistungsbeschreibung'),
    advantages:lines(input.advantages,24,'Vorteile'),
    steps:pairs(input.steps,24,[['title','Schritt',200],['text','Ablauf',2000]],'Ablauf'),
    priceNote:plain(input.priceNote,500,'Preishinweis'),
    faqs:pairs(input.faqs,24,[['question','Frage',300],['answer','Antwort',4000]],'FAQs'),
    images:gallery(input.images),
    beforeAfter:pairs(input.beforeAfter,12,[['before','Vorher-Bild',500,true],['after','Nachher-Bild',500,true],['alt','Alt-Text',300]],'Vorher-Nachher'),
    reviews:pairs(input.reviews,12,[['quote','Bewertung',1000],['author','Name',120]],'Kundenbewertungen'),
    ctaText:plain(input.ctaText,80,'Call-to-Action'),
    showForm:input.showForm!==false,
    seoTitle:plain(input.seoTitle,160,'SEO-Titel'),
    metaDescription:plain(input.metaDescription,320,'Meta-Beschreibung'),
    socialImage:media(input.socialImage,'Social-Media-Vorschaubild'),
    links:references(input.links,12,'Interne Verlinkung')
  };
  if(publishing)need(content.title.length>=2,'Bitte vor der Veröffentlichung einen Seitentitel angeben.');
  need(JSON.stringify(content).length<=100000,'Die Seite ist zu umfangreich.');
  return content;
}
function settingsContent(input){
  need(input&&typeof input==='object'&&!Array.isArray(input),'Ungültige Website-Einstellungen.');
  const content={
    name:plain(input.name,120,'Name',{required:true}),
    legalName:plain(input.legalName,160,'Firmenname',{required:true}),
    owner:plain(input.owner,160,'Inhaber'),
    phone:plain(input.phone,40,'Telefonnummer'),
    email:plain(input.email,180,'E-Mail-Adresse'),
    street:plain(input.street,160,'Straße'),
    postalCode:plain(input.postalCode,12,'Postleitzahl'),
    city:plain(input.city,80,'Ort'),
    ...(input.serviceLocation?{serviceLocation:plain(input.serviceLocation,100,'Leistungsstandort')}:{}),
    country:plain(input.country,80,'Land'),
    website:media(input.website,'Website'),
    hoursLabel:plain(input.hoursLabel,160,'Öffnungszeiten'),
    whatsapp:media(input.whatsapp,'WhatsApp'),
    instagram:media(input.instagram,'Instagram'),
    facebook:media(input.facebook,'Facebook'),
    ...(input.brandColor&&/^#[a-f0-9]{6}$/i.test(input.brandColor)?{brandColor:input.brandColor}:{}),
    logo:media(input.logo,'Logo'),
    profileImage:media(input.profileImage,'Profilbild'),
    description:plain(input.description,4000,'Beschreibung'),
    ctaText:plain(input.ctaText,80,'Call-to-Action'),
    imprintPath:input.imprintPath?media(input.imprintPath,'Impressum'):'',
    privacyPath:input.privacyPath?media(input.privacyPath,'Datenschutz'):'',
    seoTitle:plain(input.seoTitle,160,'SEO-Titel'),
    metaDescription:plain(input.metaDescription,320,'Meta-Beschreibung'),
    socialImage:media(input.socialImage,'Social-Media-Vorschaubild')
  };
  if(content.email)need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(content.email),'Bitte eine gültige E-Mail-Adresse angeben.');
  return content;
}
function changed(before,after){
  const keys=new Set([...Object.keys(before??{}),...Object.keys(after??{})]);
  return [...keys].filter(key=>JSON.stringify(before?.[key]??null)!==JSON.stringify(after?.[key]??null)).map(field=>({field,before:before?.[field]??null,after:after?.[field]??null}));
}
function parseRow(row,key){return row?.[key]?JSON.parse(row[key]):null;}
function withoutInternal(content){if(!content)return null;const {internalPriceCents:_hidden,...publicContent}=content;return publicContent;}
function serviceSlug(id){return {basis:'white-gloss-classic',premium:'white-gloss-signature',keramik:'white-gloss-ceramic',highend:'white-gloss-high-end'}[id]??id;}
function serviceStatus(item){if(item.retired)return 'archived';if(item.requestable===false)return 'inactive';return 'active';}
function seedService(item,sort){
  const page=WEBSITE_BASELINE.pages.find(entry=>entry.linkedCatalogId===item.id);
  const kind=packages.some(entry=>entry.id===item.id)?'package':'extra';
  return {name:item.name,shortTitle:item.name.replace(/^White-Gloss /,''),summary:item.scopeSummary??item.hint??'',description:(item.items??[]).join('\n'),priceCents:item.priceCents,priceFrom:true,internalPriceCents:null,vehicleCategory:'kompakt',scopeSummary:item.scopeSummary??item.hint??'',steps:item.items??[],addons:[],duration:item.duration??'',previewImage:page?.image??'',gallery:[],icon:'',category:item.group??(kind==='package'?'paket':'zusatz'),featured:item.id==='premium',landingSlug:page?.slug??'',internalLinks:[],slug:serviceSlug(item.id),seoTitle:page?.metaTitle??'',metaDescription:page?.teaser??'',socialImage:page?.image??'',ctaText:'Unverbindlich anfragen',kind,status:serviceStatus(item)};
}
function seedPage(page){
  return {title:page.title,kicker:page.nav,lead:page.teaser,body:page.teaser,advantages:[],steps:[],priceNote:'',faqs:[],images:page.image?[{src:page.image,alt:page.title}]:[],beforeAfter:[],reviews:[],ctaText:'Unverbindlich anfragen',showForm:page.slug!=='scheinwerferaufbereitung',seoTitle:page.metaTitle,metaDescription:page.teaser,socialImage:page.image??'',links:[]};
}
export async function ensureWebsiteCatalog(env){
  const existing=await env.DB.prepare('SELECT COUNT(*) AS n FROM website_services').first();
  if(Number(existing?.n)>0)return;
  const now=new Date().toISOString();
  const items=[...packages,...extras];
  const statements=[];
  items.forEach((item,index)=>{
    const content=seedService(item,(index+1)*10),status=serviceStatus(item),published=status==='archived'?null:JSON.stringify(content);
    statements.push(env.DB.prepare('INSERT OR IGNORE INTO website_services(id,catalog_id,slug,version,status,sort_order,draft,published,updated_at,published_at) VALUES(?,?,?,1,?,?,?,?,?,?)').bind('svc:'+item.id,item.id,content.slug,status,(index+1)*10,JSON.stringify(content),published,now,published?now:null));
    statements.push(env.DB.prepare('INSERT INTO website_service_revisions(service_id,version,kind,content,actor,created_at) VALUES(?,1,?,?,?,?)').bind('svc:'+item.id,'baseline',JSON.stringify(content),ACTOR,now));
  });
  WEBSITE_BASELINE.pages.forEach((page,index)=>{
    const content=seedPage(page),serviceId=page.linkedCatalogId?'svc:'+page.linkedCatalogId:null;
    statements.push(env.DB.prepare('INSERT OR IGNORE INTO website_pages(id,service_id,slug,version,status,draft,published,updated_at,published_at) VALUES(?,?,?,1,?,?,NULL,?,NULL)').bind('page:'+page.slug,serviceId,page.slug,'draft',JSON.stringify(content),now));
    statements.push(env.DB.prepare('INSERT INTO website_page_revisions(page_id,version,kind,content,actor,created_at) VALUES(?,1,?,?,?,?)').bind('page:'+page.slug,'baseline',JSON.stringify(content),ACTOR,now));
  });
  const settings=settingsContent(WEBSITE_BASELINE.contact);
  statements.push(env.DB.prepare('INSERT OR IGNORE INTO website_settings(id,version,draft,published,updated_at,published_at) VALUES(1,1,?,?,?,?)').bind(JSON.stringify(settings),JSON.stringify(settings),now,now));
  statements.push(env.DB.prepare('INSERT INTO website_settings_revisions(version,kind,content,actor,created_at) VALUES(1,?,?,?,?)').bind('baseline',JSON.stringify(settings),ACTOR,now));
  await env.DB.batch(statements);
}
async function services(env){await ensureWebsiteCatalog(env);return (await env.DB.prepare('SELECT * FROM website_services ORDER BY sort_order,id').all()).results;}
async function pages(env){await ensureWebsiteCatalog(env);return (await env.DB.prepare('SELECT * FROM website_pages ORDER BY slug').all()).results;}
async function settingsRow(env){await ensureWebsiteCatalog(env);return env.DB.prepare('SELECT * FROM website_settings WHERE id=1').first();}
function mapService(row){const draft=parseRow(row,'draft'),published=parseRow(row,'published');return {id:row.id,catalogId:row.catalog_id,slug:draft?.slug||row.slug,version:row.version,status:row.status,sortOrder:row.sort_order,updatedAt:row.updated_at,publishedAt:row.published_at,draft,published,changes:changed(published,draft)};}
function mapPage(row){const draft=parseRow(row,'draft'),published=parseRow(row,'published');return {id:row.id,serviceId:row.service_id,slug:draft?.slug||row.slug,version:row.version,status:row.status,updatedAt:row.updated_at,publishedAt:row.published_at,draft,published,changes:changed(published,draft)};}
function websitePublicationState(row,revision=0){
  return row?{revision:row.revision,hash:row.snapshot_hash??null,state:row.state,active:false,detail:row.detail,attemptedAt:row.attempted_at??null}:{revision,hash:null,state:'unpublished',active:false,detail:'Noch keine Fassung zur Übertragung vorbereitet.',attemptedAt:null};
}
export async function readWebsiteCatalog(env){
  await ensureWebsiteCatalog(env);
  const [serviceRows,pageRows,settings,meta,redirects,log,publication,preparationState]=await Promise.all([
    services(env),pages(env),settingsRow(env),env.DB.prepare('SELECT revision FROM website_catalog_meta WHERE id=1').first(),
    env.DB.prepare('SELECT source,target,created_at FROM website_redirects ORDER BY source').all(),
    env.DB.prepare('SELECT revision,snapshot_hash,pushed,detail,created_at FROM website_publish_log ORDER BY id DESC LIMIT 1').first(),
    env.DB.prepare('SELECT revision,snapshot_hash,state,detail,attempted_at FROM website_publications ORDER BY revision DESC LIMIT 1').first(),
    env.DB.prepare('SELECT pending FROM website_catalog_preparation WHERE id=1').first()
  ]);
  const current=parseRow(settings,'draft'),published=parseRow(settings,'published');
  return {revision:meta?.revision??0,services:serviceRows.map(mapService),pages:pageRows.map(mapPage),settings:{version:settings.version,updatedAt:settings.updated_at,publishedAt:settings.published_at,draft:current,published,changes:changed(published,current)},redirects:redirects.results,publish:log??null,publication:websitePublicationState(publication,meta?.revision??0),preparation:{...preparedCatalogState(serviceRows,pageRows,settings),pending:Boolean(preparationState?.pending)}};
}
export async function publicWebsiteSnapshot(env,{preview=null}={}){
  const catalog=await readWebsiteCatalog(env);
  if(!preview){const stored=await env.DB.prepare('SELECT payload FROM website_publications WHERE revision=?').bind(catalog.revision).first();if(stored)return JSON.parse(stored.payload);}
  const use=(row,kind)=>preview?.kind==='catalog'||(preview?.kind===kind&&(kind==='settings'||preview.id===row.id));
  const serviceRows=(await services(env)).filter(row=>row.status!=='deleted').map(row=>{
    const content=use(row,'service')?parseRow(row,'draft'):row.status==='active'?parseRow(row,'published'):null;
    return content?{...withoutInternal(content),id:row.id,catalogId:row.catalog_id,status:use(row,'service')?(content.status??row.status):row.status,sortOrder:row.sort_order,updatedAt:row.updated_at}:null;
  }).filter(row=>row&&(row.status==='active'||(preview?.kind==='service'&&row.id===preview.id)));
  const pageRows=(await pages(env)).filter(row=>row.status!=='deleted').map(row=>{
    const content=use(row,'page')?parseRow(row,'draft'):row.status==='active'?parseRow(row,'published'):null;
    return content?{...content,id:row.id,serviceId:row.service_id,slug:content.slug||row.slug,status:'active',updatedAt:row.updated_at}:null;
  }).filter(Boolean);
  const settings=await settingsRow(env);
  const settingsContent=use(settings,'settings')?parseRow(settings,'draft'):parseRow(settings,'published');
  return {source:'panel',revision:catalog.revision,publishedAt:new Date().toISOString(),preview:Boolean(preview),services:serviceRows,pages:pageRows,settings:settingsContent,redirects:catalog.redirects.map(({source,target})=>({source,target}))};
}
function websitePublicationStatement(env,requestId,now){
  // Freeze the public JSON in the same transaction as the content and revision.
  // A crash before delivery can therefore only retry these exact stored bytes.
  return env.DB.prepare(`INSERT INTO website_publications(revision,request_id,payload,published_at,state,active,detail)
    WITH RECURSIVE active_paths(path) AS (
      SELECT '/leistungen/'||json_extract(published,'$.slug') FROM website_services WHERE status='active' AND published IS NOT NULL
      UNION SELECT '/leistungen/'||COALESCE(NULLIF(json_extract(published,'$.slug'),''),slug) FROM website_pages WHERE status='active' AND published IS NOT NULL
    ), resolved_redirects(source,target,visited) AS (
      SELECT r.source,r.target,'|'||r.source||'|'||r.target||'|' FROM website_redirects r
      WHERE NOT EXISTS(SELECT 1 FROM active_paths a WHERE a.path=r.source)
      UNION ALL
      SELECT walk.source,r.target,walk.visited||r.target||'|' FROM resolved_redirects walk
      JOIN website_redirects r ON r.source=walk.target
      WHERE NOT EXISTS(SELECT 1 FROM active_paths a WHERE a.path=walk.target)
      AND instr(walk.visited,'|'||r.target||'|')=0
    )
    SELECT m.revision,?,json_object(
      'source','panel','revision',m.revision,'publishedAt',?,'preview',json('false'),
      'services',json((SELECT json_group_array(json(content)) FROM (
        SELECT json_set(json_remove(published,'$.internalPriceCents'),'$.id',id,'$.catalogId',catalog_id,'$.status',status,'$.sortOrder',sort_order,'$.updatedAt',updated_at) AS content
        FROM website_services WHERE status='active' AND published IS NOT NULL ORDER BY sort_order,id))),
      'pages',json((SELECT json_group_array(json(content)) FROM (
        SELECT json_set(published,'$.id',id,'$.serviceId',service_id,'$.slug',COALESCE(NULLIF(json_extract(published,'$.slug'),''),slug),'$.status','active','$.updatedAt',updated_at) AS content
        FROM website_pages WHERE status='active' AND published IS NOT NULL ORDER BY slug))),
      'settings',json((SELECT published FROM website_settings WHERE id=1)),
      'redirects',json((SELECT json_group_array(json(content)) FROM (
        SELECT json_object('source',r.source,'target',r.target) AS content FROM resolved_redirects r
        JOIN active_paths a ON a.path=r.target ORDER BY r.source)))
    ),?,'pending',0,? FROM website_catalog_meta m WHERE m.id=1`).bind(requestId,now,now,'Fassung vorbereitet. Die Übertragung steht noch aus; die Website ist unverändert.');
}
function preparedCatalogState(serviceRows,pageRows,settings,{skipServiceId=null,skipPageId=null,skipSettings=false}={}){
  const issues=[];
  const validate=(kind,id,name,check)=>{
    try{check();}catch(error){
      if(!(error instanceof AppError))throw error;
      issues.push({kind,id,name:String(name||id).replace(/[<>\u0000-\u001f\u007f]/g,'').slice(0,200),message:error.message});
    }
  };
  for(const row of serviceRows){
    if(row.id===skipServiceId||row.status!=='active'||!row.published)continue;
    const content=parseRow(row,'published');
    validate('service',row.id,content?.name,()=>{serviceContent(content,{publishing:true});sortOrderField(row.sort_order);});
  }
  for(const row of pageRows){
    if(row.id===skipPageId||row.status!=='active'||!row.published)continue;
    const content=parseRow(row,'published');
    validate('page',row.id,content?.title,()=>pageContent(content,{publishing:true}));
  }
  if(!skipSettings){const content=parseRow(settings,'published');validate('settings','settings',content?.name,()=>settingsContent(content));}
  return {blocked:issues.length>0,pending:false,issues};
}
async function readPreparedCatalogState(env,replaced){
  const [serviceRows,pageRows,settings]=await Promise.all([
    env.DB.prepare("SELECT id,status,published,sort_order FROM website_services WHERE status='active' AND published IS NOT NULL ORDER BY sort_order,id").all(),
    env.DB.prepare("SELECT id,status,published FROM website_pages WHERE status='active' AND published IS NOT NULL ORDER BY slug").all(),
    env.DB.prepare('SELECT published FROM website_settings WHERE id=1').first()
  ]);
  return preparedCatalogState(serviceRows.results,pageRows.results,settings,replaced);
}
async function commit(env,statements,{publication=false,allowBlockedPreparation=false,skipServiceId=null,skipPageId=null,skipSettings=false}={}){
  // Old invalid entries must not deadlock each other's repair. Explicit valid
  // single-entry changes may be prepared locally, with no revision/outbox/send.
  // Once every entry is valid, content and the frozen snapshot commit together.
  const preparation=publication?await readPreparedCatalogState(env,{skipServiceId,skipPageId,skipSettings}):{blocked:false,pending:false,issues:[]};
  need(!preparation.blocked||allowBlockedPreparation,'Übertragung blockiert: '+(preparation.issues[0]?.name??'Website')+'. '+(preparation.issues[0]?.message??'')+' Bitte die aufgeführten Einträge einzeln korrigieren und erneut übernehmen.');
  preparation.pending=preparation.blocked;
  const runnable=[];
  for(const statement of statements){
    if(statement.abort)runnable.push(env.DB.prepare('INSERT INTO website_version_guard(id,ok) VALUES(1,CASE WHEN changes()>0 THEN 1 ELSE 0 END) ON CONFLICT(id) DO UPDATE SET ok=excluded.ok'));
    else runnable.push(statement);
  }
  const requestId=publication&&!preparation.blocked?crypto.randomUUID():null;
  if(requestId)runnable.push(env.DB.prepare('UPDATE website_catalog_meta SET revision=revision+1 WHERE id=1'),websitePublicationStatement(env,requestId,new Date().toISOString()));
  // A durable marker also covers two devices that both saw the other's old
  // issue. Clearing it is atomic with the next successfully frozen snapshot.
  if(publication)runnable.push(env.DB.prepare('UPDATE website_catalog_preparation SET pending=? WHERE id=1').bind(preparation.pending?1:0));
  try{await env.DB.batch(runnable);return {requestId,preparation};}catch(error){fail(error);}
}
async function rememberRedirect(env,from,to,now){
  if(!from||from===to)return [];
  return [env.DB.prepare('INSERT INTO website_redirects(source,target,created_at) VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET target=excluded.target,created_at=excluded.created_at').bind('/leistungen/'+from,'/leistungen/'+to,now)];
}
async function requireService(env,id){const row=await env.DB.prepare('SELECT * FROM website_services WHERE id=?').bind(id).first();need(row,'Leistung nicht gefunden.',404);return row;}
async function requirePage(env,id){const row=await env.DB.prepare('SELECT * FROM website_pages WHERE id=?').bind(id).first();need(row,'Landingpage nicht gefunden.',404);return row;}
function sameVersion(row,version){need(Number.isSafeInteger(version)&&row.version===version,'Diese Fassung wurde zwischenzeitlich geändert. Bitte neu laden und die Änderungen vergleichen.',409);}
async function uniqueSlug(env,table,slug,id){
  const row=await env.DB.prepare(`SELECT id FROM ${table} WHERE slug=? AND id!=? AND status!='deleted'`).bind(slug,id??'').first();
  need(!row,'Dieser URL-Slug wird bereits verwendet. Bitte einen anderen wählen.',409);
}
async function landingExists(env,slug){if(!slug)return;need(await env.DB.prepare("SELECT id FROM website_pages WHERE slug=? AND status!='deleted'").bind(slug).first(),'Die zugehörige Landingpage wurde nicht gefunden.',409);}
// Die Preise der festen Katalogleistungen kommen nur von hier (geltende Preise aus readServicePrices). Texte speichern, veröffentlichen oder
// wiederherstellen ändert sie nie.
/**
 * Neue Katalogleistungen (zum Beispiel High End, 24.12.2026) in einem vorhandenen Bestand anlegen und Texte nachziehen, die noch genau
 * dem früheren Startwert entsprechen. Eigene Texte und gelöschte Leistungen bleiben, wie sie sind.
 */
async function followCatalogItems(env){
  const rows=await services(env),known=new Map(rows.map(row=>[row.catalog_id,row])),now=new Date().toISOString(),statements=[];
  const ohnePreis=content=>JSON.stringify({...content,priceCents:0});
  const start=new Map((await env.DB.prepare("SELECT service_id,content FROM website_service_revisions WHERE version=1 AND kind='baseline'").all()).results.map(row=>[row.service_id,row.content]));
  let vorher=0;
  for(const item of [...packages,...extras]){
    const row=known.get(item.id),content=seedService(item),status=serviceStatus(item);
    if(!row){
      const text=JSON.stringify(content);vorher+=1;
      statements.push(env.DB.prepare('INSERT OR IGNORE INTO website_services(id,catalog_id,slug,version,status,sort_order,draft,published,updated_at,published_at) VALUES(?,?,?,1,?,?,?,?,?,?)').bind('svc:'+item.id,item.id,content.slug,status,vorher,text,status==='archived'?null:text,now,status==='archived'?null:now));
      statements.push(env.DB.prepare('INSERT OR IGNORE INTO website_service_revisions(service_id,version,kind,content,actor,created_at) VALUES(?,1,?,?,?,?)').bind('svc:'+item.id,'baseline',text,ACTOR,now));
      continue;
    }
    vorher=row.sort_order;
    const draft=parseRow(row,'draft'),published=parseRow(row,'published'),alt=start.get(row.id);
    if(!alt||row.status==='deleted'||!published)continue;
    const frueher=ohnePreis(JSON.parse(alt));
    if(ohnePreis(draft)!==frueher||ohnePreis(published)!==frueher||ohnePreis(content)===frueher)continue;
    const text=JSON.stringify({...content,priceCents:draft.priceCents});
    statements.push(env.DB.prepare('UPDATE website_services SET draft=?,published=?,version=version+1,updated_at=? WHERE id=? AND version=?').bind(text,text,now,row.id,row.version));
    statements.push({abort:true});
    statements.push(env.DB.prepare('INSERT INTO website_service_revisions(service_id,version,kind,content,actor,created_at) VALUES(?,?,?,?,?,?)').bind(row.id,row.version+1,'catalog',text,ACTOR,now));
  }
  if(statements.length)await commit(env,statements);
}
export async function applyCatalogPrices(env,prices){
  await ensureWebsiteCatalog(env);
  await followCatalogItems(env);
  const rows=await services(env),now=new Date().toISOString(),statements=[];
  for(const row of rows){
    if(!row.catalog_id||!Object.hasOwn(websiteServicePrices,row.catalog_id))continue;
    const price=Object.hasOwn(prices,row.catalog_id)?prices[row.catalog_id]:websiteServicePrices[row.catalog_id];
    const draft=parseRow(row,'draft'),published=parseRow(row,'published');
    if(draft.priceCents===price&&(!published||published.priceCents===price))continue;
    draft.priceCents=price;if(published)published.priceCents=price;
    statements.push(env.DB.prepare('UPDATE website_services SET draft=?,published=?,version=version+1,updated_at=? WHERE id=? AND version=?').bind(JSON.stringify(draft),published?JSON.stringify(published):null,now,row.id,row.version));
    statements.push({abort:true});
    statements.push(env.DB.prepare('INSERT INTO website_service_revisions(service_id,version,kind,content,actor,created_at) VALUES(?,?,?,?,?,?)').bind(row.id,row.version+1,'price',JSON.stringify(draft),ACTOR,now));
  }
  if(statements.length)await commit(env,statements);
}
function websitePublicationResult(row){
  const publication=websitePublicationState(row);
  return {snapshot:JSON.parse(row.payload),publication,push:{pushed:row.state==='delivered',active:false,hash:row.snapshot_hash,detail:row.detail}};
}
async function deliverSnapshot(env,deliver,requestId){
  let row=await env.DB.prepare('SELECT * FROM website_publications WHERE request_id=?').bind(requestId).first();
  need(row,'Diese vorbereitete Website-Fassung wurde nicht gefunden.',409);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(row.payload)))).map(byte=>byte.toString(16).padStart(2,'0')).join('');
  need(!row.snapshot_hash||row.snapshot_hash===hash,'Die gespeicherte Website-Fassung stimmt nicht mit ihrem Inhaltsschlüssel überein.',409);
  if(!row.snapshot_hash)await env.DB.prepare('UPDATE website_publications SET snapshot_hash=? WHERE revision=? AND snapshot_hash IS NULL').bind(hash,row.revision).run();
  row=await env.DB.prepare('SELECT * FROM website_publications WHERE revision=?').bind(row.revision).first();
  if(row.state==='delivered')return websitePublicationResult(row);
  const now=Date.now(),at=new Date(now).toISOString(),lease=crypto.randomUUID();
  const claimed=await env.DB.prepare("UPDATE website_publications SET state='pending',detail=?,attempted_at=?,lease_token=?,lease_until=? WHERE revision=? AND state!='delivered' AND (lease_until IS NULL OR lease_until<=?)").bind('Übertragung läuft. Die Website ist noch nicht mit dieser Fassung aktiviert.',at,lease,now+60000,row.revision,now).run();
  if(!claimed.meta.changes)return websitePublicationResult(await env.DB.prepare('SELECT * FROM website_publications WHERE revision=?').bind(row.revision).first());
  let push={pushed:false,active:false,detail:'Die Fassung ist gespeichert. Die Übertragung ist noch nicht bestätigt; die Website bleibt unverändert.'};
  if(deliver){try{push=await deliver({snapshot:JSON.parse(row.payload),body:row.payload,revision:row.revision,hash,publishedAt:row.published_at});}catch{push={pushed:false,active:false,detail:'Die Übertragung konnte nicht bestätigt werden. Die gespeicherte Fassung kann erneut übertragen werden.'};}}
  const delivered=push.pushed===true&&push.active===false,detail=String(push.detail??'Übertragung ohne bestätigte Rückmeldung.').replace(/[<>]/g,'').slice(0,500);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO website_publish_log(revision,snapshot_hash,pushed,detail,created_at) SELECT revision,snapshot_hash,?,?,? FROM website_publications WHERE revision=? AND lease_token=?').bind(delivered?1:0,detail,new Date().toISOString(),row.revision,lease),
    env.DB.prepare('UPDATE website_publications SET state=?,detail=?,lease_token=NULL,lease_until=NULL WHERE revision=? AND lease_token=?').bind(delivered?'delivered':'failed',detail,row.revision,lease)
  ]);
  return websitePublicationResult(await env.DB.prepare('SELECT * FROM website_publications WHERE revision=?').bind(row.revision).first());
}
function messageFor(push,local){return local+' '+(push?.detail??'Die Website ist unverändert.');}
async function blockedPreparationResult(env,preparation,local,extra={}){
  return {message:local+' Nur lokal vorbereitet und nicht übertragen. Weitere ungültige Einträge blockieren die Übertragung. Bitte die aufgeführten Einträge korrigieren oder archivieren und erneut übernehmen.',catalog:await readWebsiteCatalog(env),preparation,...extra};
}
export async function mutateWebsiteCatalog(env,input,deliver,{auditDraft=null}={}){
  await ensureWebsiteCatalog(env);
  const action=input?.action,now=new Date().toISOString();
  if(action==='preview')return {snapshot:await publicWebsiteSnapshot(env,{preview:{kind:input.kind??'catalog',id:input.id??null}}),message:'Vorschau der unveröffentlichten Fassung. Die Website ist unverändert.'};
  if(action==='create'){
    const content=serviceContent(input.content,{publishing:false});
    const sortOrder=sortOrderField(input.sortOrder);
    await uniqueSlug(env,'website_services',content.slug,'');
    await landingExists(env,content.landingSlug);
    const id='svc:'+crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO website_services(id,catalog_id,slug,version,status,sort_order,draft,published,updated_at,published_at) VALUES(?,NULL,?,1,?,?,?,NULL,?,NULL)').bind(id,content.slug,'inactive',sortOrder,JSON.stringify(content),now),
      env.DB.prepare('INSERT INTO website_service_revisions(service_id,version,kind,content,actor,created_at) VALUES(?,1,?,?,?,?)').bind(id,'draft',JSON.stringify(content),ACTOR,now)
    ]);
    return {message:'Leistung als Entwurf angelegt. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env),id};
  }
  if(action==='save-draft'||action==='publish'||action==='archive'||action==='delete'||action==='duplicate'||action==='restore'){
    const row=await requireService(env,input.id);sameVersion(row,input.version);const draft=parseRow(row,'draft');
    if(action==='duplicate'){
      const copy={...draft,name:draft.name+' (Kopie)',slug:slugOf(draft.slug+'-kopie'),featured:false,kind:'custom'};
      let slug=copy.slug,n=2;while(await env.DB.prepare("SELECT id FROM website_services WHERE slug=? AND status!='deleted'").bind(slug).first())slug=slugOf(copy.slug+'-'+n++);
      copy.slug=slug;const id='svc:'+crypto.randomUUID();
      await env.DB.prepare('INSERT INTO website_services(id,catalog_id,slug,version,status,sort_order,draft,published,updated_at,published_at) VALUES(?,NULL,?,1,?,?,?,NULL,?,NULL)').bind(id,slug,'inactive',Math.min(sortOrderField(row.sort_order)+1,1000000),JSON.stringify(copy),now).run();
      return {message:'Kopie als inaktiver Entwurf angelegt. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env),id};
    }
    if(action==='delete'){
      need(input.confirm===draft.name,'Bitte den Namen der Leistung zur Bestätigung genau eingeben.');
      need(!row.catalog_id,'Feste Katalogleistungen werden archiviert, nicht gelöscht. Bestehende Aufträge bleiben so zuordenbar.');
      const {requestId:publicationId,preparation}=await commit(env,[env.DB.prepare("UPDATE website_services SET status='deleted',version=version+1,updated_at=? WHERE id=? AND version=?").bind(now,row.id,row.version),{abort:true},env.DB.prepare('INSERT INTO website_service_revisions(service_id,version,kind,content,actor,created_at) VALUES(?,?,?,?,?,?)').bind(row.id,row.version+1,'deleted',row.draft,ACTOR,now)],{publication:Boolean(row.published),allowBlockedPreparation:true,skipServiceId:row.id});
      if(!row.published)return {message:'Leistungsentwurf gelöscht. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env)};
      if(preparation.blocked)return blockedPreparationResult(env,preparation,'Leistung im Panel gelöscht.');
      const released=await deliverSnapshot(env,deliver,publicationId);
      return {message:messageFor(released.push,'Leistung im Panel gelöscht.'),catalog:await readWebsiteCatalog(env),...released};
    }
    if(action==='archive'){
      const {requestId:publicationId,preparation}=await commit(env,[env.DB.prepare("UPDATE website_services SET status='archived',version=version+1,updated_at=? WHERE id=? AND version=?").bind(now,row.id,row.version),{abort:true},env.DB.prepare('INSERT INTO website_service_revisions(service_id,version,kind,content,actor,created_at) VALUES(?,?,?,?,?,?)').bind(row.id,row.version+1,'archive',row.draft,ACTOR,now)],{publication:true,allowBlockedPreparation:true,skipServiceId:row.id});
      if(preparation.blocked)return blockedPreparationResult(env,preparation,'Leistung im Panel archiviert.');
      const released=await deliverSnapshot(env,deliver,publicationId);
      return {message:messageFor(released.push,'Leistung im Panel archiviert.'),catalog:await readWebsiteCatalog(env),...released};
    }
    if(action==='restore'){
      const stored=await env.DB.prepare('SELECT content FROM website_service_revisions WHERE service_id=? AND id=?').bind(row.id,input.revisionId).first();
      need(stored,'Diese Fassung wurde nicht gefunden.',404);
      const content=serviceContent(JSON.parse(stored.content),{publishing:false});
      if(row.catalog_id)content.priceCents=draft.priceCents;
      await uniqueSlug(env,'website_services',content.slug,row.id);
      await commit(env,[env.DB.prepare("UPDATE website_services SET draft=?,status=CASE WHEN status='archived' THEN 'inactive' ELSE status END,version=version+1,updated_at=? WHERE id=? AND version=?").bind(JSON.stringify(content),now,row.id,row.version),{abort:true},env.DB.prepare('INSERT INTO website_service_revisions(service_id,version,kind,content,actor,created_at) VALUES(?,?,?,?,?,?)').bind(row.id,row.version+1,'restore',JSON.stringify(content),ACTOR,now)]);
      return {message:'Frühere Fassung als Entwurf wiederhergestellt. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env)};
    }
    need(row.status!=='archived','Diese Leistung ist archiviert. Bitte zuerst eine Fassung als Entwurf wiederherstellen.');
    const publishing=action==='publish',content=serviceContent(input.content,{publishing});
    if(row.catalog_id){content.kind=draft.kind;content.priceCents=draft.priceCents;}
    await uniqueSlug(env,'website_services',content.slug,row.id);await landingExists(env,content.landingSlug);
    const nextStatus=publishing?(input.status==='inactive'?'inactive':'active'):row.status;
    if(publishing&&nextStatus==='active')sortOrderField(row.sort_order);
    need(!publishing||SERVICE_STATUSES.has(nextStatus),'Bitte die Leistung als aktiv oder inaktiv veröffentlichen.');
    const statements=[env.DB.prepare('UPDATE website_services SET draft=?,published=?,slug=?,status=?,version=version+1,updated_at=?,published_at=? WHERE id=? AND version=?').bind(JSON.stringify(content),publishing?JSON.stringify(content):row.published,publishing?content.slug:row.slug,nextStatus,now,publishing?now:row.published_at,row.id,row.version),{abort:true},env.DB.prepare('INSERT INTO website_service_revisions(service_id,version,kind,content,actor,created_at) VALUES(?,?,?,?,?,?)').bind(row.id,row.version+1,publishing?'published':'draft',JSON.stringify(content),ACTOR,now)];
    if(publishing)statements.push(...await rememberRedirect(env,parseRow(row,'published')?.slug,content.slug,now));
    const {requestId:publicationId,preparation}=await commit(env,statements,{publication:publishing,allowBlockedPreparation:true,skipServiceId:row.id});
    if(!publishing)return {message:'Entwurf gespeichert. Die Website ist unverändert.',changes:changed(parseRow(row,'published'),content),catalog:await readWebsiteCatalog(env)};
    if(preparation.blocked)return blockedPreparationResult(env,preparation,'Leistungsfassung im Panel übernommen.',{changes:changed(parseRow(row,'published'),content)});
    const released=await deliverSnapshot(env,deliver,publicationId);
    return {message:messageFor(released.push,'Leistungsfassung zur Übertragung vorbereitet.'),changes:changed(parseRow(row,'published'),content),catalog:await readWebsiteCatalog(env),...released};
  }
  if(action==='reorder'){
    need(Array.isArray(input.ids)&&input.ids.length===new Set(input.ids).size,'Die Sortierung ist ungültig.');
    const rows=await services(env);need(input.ids.length===rows.filter(row=>row.status!=='deleted').length,'Bitte alle Leistungen in der neuen Reihenfolge senden.');
    const statements=[];
    input.ids.forEach((id,index)=>{const row=rows.find(entry=>entry.id===id);need(row,'Leistung nicht gefunden.',404);sameVersion(row,input.versions?.[id]);statements.push(env.DB.prepare('UPDATE website_services SET sort_order=?,version=version+1,updated_at=? WHERE id=? AND version=?').bind((index+1)*10,now,id,row.version),{abort:true});});
    await commit(env,statements);
    return {message:'Reihenfolge gespeichert.',catalog:await readWebsiteCatalog(env)};
  }
  if(action==='create-page'||action==='save-page'||action==='publish-page'||action==='archive-page'||action==='delete-page'||action==='duplicate-page'||action==='restore-page'){
    if(action==='create-page'){
      const content=pageContent(input.content,{publishing:false}),slug=slugOf(input.slug,content.title||'seite');
      await uniqueSlug(env,'website_pages',slug,'');
      const id='page:'+crypto.randomUUID();
      await env.DB.prepare('INSERT INTO website_pages(id,service_id,slug,version,status,draft,published,updated_at,published_at) VALUES(?,?,?,1,?,?,NULL,?,NULL)').bind(id,input.serviceId||null,slug,'draft',JSON.stringify(content),now).run();
      return {message:'Landingpage als Entwurf angelegt. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env),id};
    }
    const row=await requirePage(env,input.id);sameVersion(row,input.version);const draft=parseRow(row,'draft');
    if(action==='duplicate-page'){
      let slug=slugOf(row.slug+'-kopie'),n=2;while(await env.DB.prepare("SELECT id FROM website_pages WHERE slug=? AND status!='deleted'").bind(slug).first())slug=slugOf(row.slug+'-kopie-'+n++);
      const copy={...draft,title:(draft.title||'Seite')+' (Kopie)'};const id='page:'+crypto.randomUUID();
      await env.DB.prepare('INSERT INTO website_pages(id,service_id,slug,version,status,draft,published,updated_at,published_at) VALUES(?,NULL,?,1,?,?,NULL,?,NULL)').bind(id,slug,'draft',JSON.stringify(copy),now).run();
      return {message:'Seitenvorlage als Entwurf dupliziert. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env),id};
    }
    if(action==='delete-page'){
      need(input.confirm===draft.title,'Bitte den Seitentitel zur Bestätigung genau eingeben.');
      const {requestId:publicationId,preparation}=await commit(env,[env.DB.prepare("UPDATE website_pages SET status='deleted',version=version+1,updated_at=? WHERE id=? AND version=?").bind(now,row.id,row.version),{abort:true},env.DB.prepare('INSERT INTO website_page_revisions(page_id,version,kind,content,actor,created_at) VALUES(?,?,?,?,?,?)').bind(row.id,row.version+1,'deleted',row.draft,ACTOR,now)],{publication:Boolean(row.published),allowBlockedPreparation:true,skipPageId:row.id});
      if(!row.published)return {message:'Seitenentwurf gelöscht. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env)};
      if(preparation.blocked)return blockedPreparationResult(env,preparation,'Landingpage im Panel gelöscht.');
      const released=await deliverSnapshot(env,deliver,publicationId);
      return {message:messageFor(released.push,'Landingpage im Panel gelöscht.'),catalog:await readWebsiteCatalog(env),...released};
    }
    if(action==='archive-page'){
      const {requestId:publicationId,preparation}=await commit(env,[env.DB.prepare("UPDATE website_pages SET status='archived',version=version+1,updated_at=? WHERE id=? AND version=?").bind(now,row.id,row.version),{abort:true}],{publication:true,allowBlockedPreparation:true,skipPageId:row.id});
      if(preparation.blocked)return blockedPreparationResult(env,preparation,'Landingpage im Panel archiviert.');
      const released=await deliverSnapshot(env,deliver,publicationId);
      return {message:messageFor(released.push,'Landingpage im Panel archiviert.'),catalog:await readWebsiteCatalog(env),...released};
    }
    if(action==='restore-page'){
      const stored=await env.DB.prepare('SELECT content FROM website_page_revisions WHERE page_id=? AND id=?').bind(row.id,input.revisionId).first();
      need(stored,'Diese Fassung wurde nicht gefunden.',404);
      const content=pageContent(JSON.parse(stored.content),{publishing:false});
      await commit(env,[env.DB.prepare("UPDATE website_pages SET draft=?,status=CASE WHEN status='archived' THEN 'draft' ELSE status END,version=version+1,updated_at=? WHERE id=? AND version=?").bind(JSON.stringify(content),now,row.id,row.version),{abort:true},env.DB.prepare('INSERT INTO website_page_revisions(page_id,version,kind,content,actor,created_at) VALUES(?,?,?,?,?,?)').bind(row.id,row.version+1,'restore',JSON.stringify(content),ACTOR,now)]);
      return {message:'Frühere Seitenfassung als Entwurf wiederhergestellt. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env)};
    }
    const publishing=action==='publish-page',content=pageContent(input.content,{publishing}),slug=slugOf(input.slug,content.title);
    content.slug=slug;
    await uniqueSlug(env,'website_pages',slug,row.id);
    const statements=[env.DB.prepare('UPDATE website_pages SET draft=?,published=?,slug=?,service_id=?,status=?,version=version+1,updated_at=?,published_at=? WHERE id=? AND version=?').bind(JSON.stringify(content),publishing?JSON.stringify(content):row.published,publishing?slug:row.slug,publishing?(input.serviceId||null):row.service_id,publishing?'active':row.status,now,publishing?now:row.published_at,row.id,row.version),{abort:true},env.DB.prepare('INSERT INTO website_page_revisions(page_id,version,kind,content,actor,created_at) VALUES(?,?,?,?,?,?)').bind(row.id,row.version+1,publishing?'published':'draft',JSON.stringify(content),ACTOR,now)];
    if(auditDraft&&!publishing&&action==='save-page')statements.push(auditDraft(row,{version:row.version+1,at:now}));
    if(publishing)statements.push(...await rememberRedirect(env,parseRow(row,'published')?.slug??row.slug,slug,now));
    const {requestId:publicationId,preparation}=await commit(env,statements,{publication:publishing,allowBlockedPreparation:true,skipPageId:row.id});
    if(!publishing)return {message:'Seitenentwurf gespeichert. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env)};
    if(preparation.blocked)return blockedPreparationResult(env,preparation,'Seitenfassung im Panel übernommen.');
    const released=await deliverSnapshot(env,deliver,publicationId);
    return {message:messageFor(released.push,'Seitenfassung zur Übertragung vorbereitet.'),catalog:await readWebsiteCatalog(env),...released};
  }
  if(action==='save-settings'||action==='publish-settings'){
    const row=await settingsRow(env);sameVersion(row,input.version);const content=settingsContent(input.content);const publishing=action==='publish-settings';
    const statements=[env.DB.prepare('UPDATE website_settings SET draft=?,published=?,version=version+1,updated_at=?,published_at=? WHERE id=1 AND version=?').bind(JSON.stringify(content),publishing?JSON.stringify(content):row.published,now,publishing?now:row.published_at,row.version),{abort:true},env.DB.prepare('INSERT INTO website_settings_revisions(version,kind,content,actor,created_at) VALUES(?,?,?,?,?)').bind(row.version+1,publishing?'published':'draft',JSON.stringify(content),ACTOR,now)];
    const {requestId:publicationId,preparation}=await commit(env,statements,{publication:publishing,allowBlockedPreparation:true,skipSettings:true});
    if(!publishing)return {message:'Entwurf gespeichert. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env)};
    if(preparation.blocked)return blockedPreparationResult(env,preparation,'Website-Einstellungen im Panel übernommen.');
    const released=await deliverSnapshot(env,deliver,publicationId);
    return {message:messageFor(released.push,'Website-Einstellungen zur Übertragung vorbereitet.'),catalog:await readWebsiteCatalog(env),...released};
  }
  if(action==='history'){
    if(input.kind==='service'){need(input.id,'Leistung fehlt.');return {revisions:(await env.DB.prepare('SELECT id,version,kind,created_at FROM website_service_revisions WHERE service_id=? ORDER BY id DESC LIMIT 30').bind(input.id).all()).results};}
    if(input.kind==='page'){need(input.id,'Landingpage fehlt.');return {revisions:(await env.DB.prepare('SELECT id,version,kind,created_at FROM website_page_revisions WHERE page_id=? ORDER BY id DESC LIMIT 30').bind(input.id).all()).results};}
    if(input.kind==='settings')return {revisions:(await env.DB.prepare('SELECT id,version,kind,created_at FROM website_settings_revisions ORDER BY id DESC LIMIT 30').all()).results};
    throw new AppError('Diese Website-Aktion ist unbekannt.');
  }
  if(action==='publish-site'){
    const {requestId:publicationId}=await commit(env,[],{publication:true});
    const released=await deliverSnapshot(env,deliver,publicationId);
    return {message:messageFor(released.push,'Fassung zur Übertragung vorbereitet.'),catalog:await readWebsiteCatalog(env),...released};
  }
  if(action==='retry-publish'){
    const meta=await env.DB.prepare('SELECT revision FROM website_catalog_meta WHERE id=1').first();
    need(Number.isSafeInteger(input.revision)&&input.revision>0&&input.revision===meta.revision,'Diese Fassung ist nicht mehr aktuell. Bitte die Website-Verwaltung neu laden.',409);
    const stored=await env.DB.prepare('SELECT request_id FROM website_publications WHERE revision=?').bind(input.revision).first();
    need(stored,'Es gibt noch keine gespeicherte Fassung für eine erneute Übertragung.',409);
    const released=await deliverSnapshot(env,deliver,stored.request_id);
    return {message:messageFor(released.push,'Gespeicherte Fassung geprüft.'),catalog:await readWebsiteCatalog(env),...released};
  }
  throw new AppError('Diese Website-Aktion ist unbekannt.');
}
export function baselineAllowsInternalPrice(snapshot){return !JSON.stringify(snapshot).includes('internalPriceCents');}

export async function restoreMiraPageDraft(env,entry){
  const before=JSON.parse(entry.before_state),after=JSON.parse(entry.after_state),at=new Date().toISOString();
  const written=await env.DB.batch([
    env.DB.prepare("UPDATE website_pages SET draft=?,version=version+1,updated_at=? WHERE id=? AND version=? AND status IN ('draft','active')")
      .bind(before.draft,at,entry.target,after.version),
    env.DB.prepare("INSERT INTO website_page_revisions(page_id,version,kind,content,actor,created_at) SELECT ?,?,'restore',?,?,? WHERE changes()>0")
      .bind(entry.target,after.version+1,before.draft,ACTOR,at),
    env.DB.prepare('UPDATE mira_object_actions SET undone_at=? WHERE id=? AND undone_at IS NULL AND changes()>0').bind(at,entry.id)
  ]);
  need(written[0].meta.changes>0,'Website-Entwurf wurde geändert oder veröffentlicht.',409);
  return {ok:true};
}
