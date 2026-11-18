import {AppError,need} from './domain.mjs';
import {extras,packages,websiteServicePrices} from './catalog.mjs';
import {WEBSITE_BASELINE} from './website-baseline.mjs';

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
  const result=String(value??'').replace(/\u0000/g,'').trim();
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
  const src=plain(value,500,label);
  if(!src)return '';
  if(src.startsWith('/')&&!src.startsWith('//')&&!src.includes('..')&&!src.includes('<'))return src;
  let url;try{url=new URL(src);}catch{throw new AppError(label+' muss eine https-Adresse oder ein Website-Pfad sein.');}
  need(url.protocol==='https:',label+' muss eine https-Adresse oder ein Website-Pfad sein.');
  return src;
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
    return Object.fromEntries(fields.map(([key,itemLabel,limit])=>[key,plain(item[key],limit,itemLabel,{required:true})]));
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
    internalLinks:lines(input.internalLinks,12,'interne Verlinkung').map(link=>{need(link.startsWith('/')||link.startsWith('https://'),'Interne Verlinkung muss ein Website-Pfad oder eine https-Adresse sein.');return link;}),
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
    beforeAfter:pairs(input.beforeAfter,12,[['before','Vorher-Bild',500],['after','Nachher-Bild',500],['alt','Alt-Text',300]],'Vorher-Nachher').map(item=>({before:media(item.before,'Vorher-Bild'),after:media(item.after,'Nachher-Bild'),alt:item.alt})),
    reviews:pairs(input.reviews,12,[['quote','Bewertung',1000],['author','Name',120]],'Kundenbewertungen'),
    ctaText:plain(input.ctaText,80,'Call-to-Action'),
    showForm:input.showForm!==false,
    seoTitle:plain(input.seoTitle,160,'SEO-Titel'),
    metaDescription:plain(input.metaDescription,320,'Meta-Beschreibung'),
    socialImage:media(input.socialImage,'Social-Media-Vorschaubild'),
    links:lines(input.links,12,'interne Verlinkungen').map(link=>{need(link.startsWith('/')||link.startsWith('https://'),'Interne Verlinkung muss ein Website-Pfad oder eine https-Adresse sein.');return link;})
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
    country:plain(input.country,80,'Land'),
    website:media(input.website,'Website'),
    hoursLabel:plain(input.hoursLabel,160,'Öffnungszeiten'),
    whatsapp:media(input.whatsapp,'WhatsApp'),
    instagram:media(input.instagram,'Instagram'),
    facebook:media(input.facebook,'Facebook'),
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
function catalogItem(id){return [...packages,...extras].find(item=>item.id===id);}
function serviceSlug(id){return {basis:'white-gloss-classic',premium:'white-gloss-signature',keramik:'white-gloss-ceramic'}[id]??id;}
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
export async function readWebsiteCatalog(env){
  const [serviceRows,pageRows,settings,meta,redirects,log]=await Promise.all([
    services(env),pages(env),settingsRow(env),env.DB.prepare('SELECT revision FROM website_catalog_meta WHERE id=1').first(),
    env.DB.prepare('SELECT source,target,created_at FROM website_redirects ORDER BY source').all(),
    env.DB.prepare('SELECT revision,snapshot_hash,pushed,detail,created_at FROM website_publish_log ORDER BY id DESC LIMIT 1').first()
  ]);
  const current=parseRow(settings,'draft'),published=parseRow(settings,'published');
  return {revision:meta?.revision??0,services:serviceRows.map(mapService),pages:pageRows.map(mapPage),settings:{version:settings.version,updatedAt:settings.updated_at,publishedAt:settings.published_at,draft:current,published,changes:changed(published,current)},redirects:redirects.results,publish:log??null};
}
export async function publicWebsiteSnapshot(env,{preview=null}={}){
  const catalog=await readWebsiteCatalog(env);
  const use=(row,kind)=>preview?.kind==='catalog'||(preview?.kind===kind&&preview.id===row.id);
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
async function commit(env,statements){
  const runnable=[];
  for(const statement of statements){
    if(statement.abort)runnable.push(env.DB.prepare('INSERT INTO website_version_guard(id,ok) VALUES(1,CASE WHEN changes()>0 THEN 1 ELSE 0 END) ON CONFLICT(id) DO UPDATE SET ok=excluded.ok'));
    else runnable.push(statement);
  }
  try{return await env.DB.batch(runnable);}catch(error){fail(error);}
}
async function priceUpdate(env,catalogId,priceCents){
  const item=catalogItem(catalogId);
  if(!item||item.requestable===false||priceCents==null)return [];
  const row=await env.DB.prepare('SELECT version,prices FROM service_prices WHERE id=1').first();
  const current=JSON.parse(row.prices),next={...current};
  if(priceCents===websiteServicePrices[catalogId])delete next[catalogId];else next[catalogId]=priceCents;
  if(JSON.stringify(next)===JSON.stringify(current))return [];
  return [env.DB.prepare('UPDATE service_prices SET prices=?,version=version+1,updated_at=? WHERE id=1 AND version=?').bind(JSON.stringify(next),new Date().toISOString(),row.version),{abort:true}];
}
async function rememberRedirect(env,from,to,now){
  if(!from||from===to)return [];
  return [env.DB.prepare('INSERT INTO website_redirects(source,target,created_at) VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET target=excluded.target,created_at=excluded.created_at').bind('/leistungen/'+from,'/leistungen/'+to,now)];
}
async function bump(env){return env.DB.prepare('UPDATE website_catalog_meta SET revision=revision+1 WHERE id=1');}
async function requireService(env,id){const row=await env.DB.prepare('SELECT * FROM website_services WHERE id=?').bind(id).first();need(row,'Leistung nicht gefunden.',404);return row;}
async function requirePage(env,id){const row=await env.DB.prepare('SELECT * FROM website_pages WHERE id=?').bind(id).first();need(row,'Landingpage nicht gefunden.',404);return row;}
function sameVersion(row,version){need(Number.isSafeInteger(version)&&row.version===version,'Diese Fassung wurde zwischenzeitlich geändert. Bitte neu laden und die Änderungen vergleichen.',409);}
async function uniqueSlug(env,table,slug,id){
  const row=await env.DB.prepare(`SELECT id FROM ${table} WHERE slug=? AND id!=? AND status!='deleted'`).bind(slug,id??'').first();
  need(!row,'Dieser URL-Slug wird bereits verwendet. Bitte einen anderen wählen.',409);
}
async function landingExists(env,slug){if(!slug)return;need(await env.DB.prepare("SELECT id FROM website_pages WHERE slug=? AND status!='deleted'").bind(slug).first(),'Die zugehörige Landingpage wurde nicht gefunden.',409);}
export async function applyCatalogPrices(env,prices){
  await ensureWebsiteCatalog(env);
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
async function logPush(env,push,snapshot){
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(snapshot))))).map(byte=>byte.toString(16).padStart(2,'0')).join('');
  const detail=String(push.detail??'Übertragung ohne Rückmeldung.').replace(/[<>]/g,'').slice(0,500);
  await env.DB.prepare('INSERT INTO website_publish_log(revision,snapshot_hash,pushed,detail,created_at) VALUES(?,?,?,?,?)').bind(snapshot.revision,hash,push.pushed?1:0,detail,new Date().toISOString()).run();
  return {...push,hash};
}
async function deliverSnapshot(env,deliver){
  const snapshot=await publicWebsiteSnapshot(env);
  let push={pushed:false,detail:'Die Fassung ist im Panel veröffentlicht. Die Website behält den letzten Stand, bis der Hub-Zugang geprüft ist.'};
  if(deliver){try{push=await deliver(snapshot);}catch(error){push={pushed:false,detail:error instanceof AppError?error.message:'Die Website ist nicht erreichbar. Die letzte gültige Fassung dort bleibt aktiv.'};}}
  push=await logPush(env,push,snapshot);
  return {snapshot,push};
}
function messageFor(push,local){return push?.pushed?local+' Die Website hat die Fassung übernommen.':local+' '+(push?.detail??'');}
export async function mutateWebsiteCatalog(env,input,deliver){
  await ensureWebsiteCatalog(env);
  const action=input?.action,now=new Date().toISOString();
  if(action==='preview')return {snapshot:await publicWebsiteSnapshot(env,{preview:{kind:input.kind??'catalog',id:input.id??null}}),message:'Vorschau der unveröffentlichten Fassung. Die Website ist unverändert.'};
  if(action==='create'){
    const content=serviceContent(input.content,{publishing:false});
    await uniqueSlug(env,'website_services',content.slug,'');
    await landingExists(env,content.landingSlug);
    const id='svc:'+crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO website_services(id,catalog_id,slug,version,status,sort_order,draft,published,updated_at,published_at) VALUES(?,NULL,?,1,?,?,?,NULL,?,NULL)').bind(id,content.slug,'inactive',Number(input.sortOrder)||999,JSON.stringify(content),now),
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
      await env.DB.prepare('INSERT INTO website_services(id,catalog_id,slug,version,status,sort_order,draft,published,updated_at,published_at) VALUES(?,NULL,?,1,?,?,?,NULL,?,NULL)').bind(id,slug,'inactive',row.sort_order+1,JSON.stringify(copy),now).run();
      return {message:'Kopie als inaktiver Entwurf angelegt. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env),id};
    }
    if(action==='delete'){
      need(input.confirm===draft.name,'Bitte den Namen der Leistung zur Bestätigung genau eingeben.');
      need(!row.catalog_id,'Feste Katalogleistungen werden archiviert, nicht gelöscht. Bestehende Aufträge bleiben so zuordenbar.');
      await commit(env,[env.DB.prepare("UPDATE website_services SET status='deleted',version=version+1,updated_at=? WHERE id=? AND version=?").bind(now,row.id,row.version),{abort:true}]);
      return {message:'Leistung gelöscht. Sie erscheint nicht mehr auf der Website.',catalog:await readWebsiteCatalog(env)};
    }
    if(action==='archive'){
      await commit(env,[env.DB.prepare("UPDATE website_services SET status='archived',version=version+1,updated_at=? WHERE id=? AND version=?").bind(now,row.id,row.version),{abort:true},env.DB.prepare('INSERT INTO website_service_revisions(service_id,version,kind,content,actor,created_at) VALUES(?,?,?,?,?,?)').bind(row.id,row.version+1,'archive',row.draft,ACTOR,now),await bump(env)]);
      const released=await deliverSnapshot(env,deliver);
      return {message:messageFor(released.push,'Leistung archiviert.'),catalog:await readWebsiteCatalog(env),...released};
    }
    if(action==='restore'){
      const stored=await env.DB.prepare('SELECT content FROM website_service_revisions WHERE service_id=? AND id=?').bind(row.id,input.revisionId).first();
      need(stored,'Diese Fassung wurde nicht gefunden.',404);
      const content=serviceContent(JSON.parse(stored.content),{publishing:false});
      await uniqueSlug(env,'website_services',content.slug,row.id);
      await commit(env,[env.DB.prepare("UPDATE website_services SET draft=?,slug=?,status='inactive',version=version+1,updated_at=? WHERE id=? AND version=?").bind(JSON.stringify(content),content.slug,now,row.id,row.version),{abort:true},env.DB.prepare('INSERT INTO website_service_revisions(service_id,version,kind,content,actor,created_at) VALUES(?,?,?,?,?,?)').bind(row.id,row.version+1,'restore',JSON.stringify(content),ACTOR,now)]);
      return {message:'Frühere Fassung als Entwurf wiederhergestellt. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env)};
    }
    need(row.status!=='archived','Diese Leistung ist archiviert. Bitte zuerst eine Fassung als Entwurf wiederherstellen.');
    const publishing=action==='publish',content=serviceContent(input.content,{publishing});
    if(row.catalog_id){content.kind=draft.kind;content.priceCents=draft.priceCents;}
    await uniqueSlug(env,'website_services',content.slug,row.id);await landingExists(env,content.landingSlug);
    const nextStatus=publishing?(input.status==='inactive'?'inactive':'active'):row.status;
    need(!publishing||SERVICE_STATUSES.has(nextStatus),'Bitte die Leistung als aktiv oder inaktiv veröffentlichen.');
    const statements=[env.DB.prepare('UPDATE website_services SET draft=?,published=?,slug=?,status=?,version=version+1,updated_at=?,published_at=? WHERE id=? AND version=?').bind(JSON.stringify(content),publishing?JSON.stringify(content):row.published,publishing?content.slug:row.slug,nextStatus,now,publishing?now:row.published_at,row.id,row.version),{abort:true},env.DB.prepare('INSERT INTO website_service_revisions(service_id,version,kind,content,actor,created_at) VALUES(?,?,?,?,?,?)').bind(row.id,row.version+1,publishing?'published':'draft',JSON.stringify(content),ACTOR,now)];
    if(publishing)statements.push(...await rememberRedirect(env,parseRow(row,'published')?.slug,content.slug,now),...await priceUpdate(env,row.catalog_id,content.priceCents),await bump(env));
    await commit(env,statements);
    if(!publishing)return {message:'Entwurf gespeichert. Die Website ist unverändert.',changes:changed(parseRow(row,'published'),content),catalog:await readWebsiteCatalog(env)};
    const released=await deliverSnapshot(env,deliver);
    const priceRow=await env.DB.prepare('SELECT version,prices,updated_at FROM service_prices WHERE id=1').first();
    return {message:messageFor(released.push,'Leistung veröffentlicht.'),changes:changed(parseRow(row,'published'),content),catalog:await readWebsiteCatalog(env),servicePrices:{version:priceRow.version,prices:JSON.parse(priceRow.prices),updatedAt:priceRow.updated_at},...released};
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
      await commit(env,[env.DB.prepare("UPDATE website_pages SET status='deleted',version=version+1,updated_at=? WHERE id=? AND version=?").bind(now,row.id,row.version),{abort:true}]);
      return {message:'Landingpage gelöscht.',catalog:await readWebsiteCatalog(env)};
    }
    if(action==='archive-page'){
      await commit(env,[env.DB.prepare("UPDATE website_pages SET status='archived',version=version+1,updated_at=? WHERE id=? AND version=?").bind(now,row.id,row.version),{abort:true},await bump(env)]);
      const released=await deliverSnapshot(env,deliver);
      return {message:messageFor(released.push,'Landingpage archiviert.'),catalog:await readWebsiteCatalog(env),...released};
    }
    if(action==='restore-page'){
      const stored=await env.DB.prepare('SELECT content FROM website_page_revisions WHERE page_id=? AND id=?').bind(row.id,input.revisionId).first();
      need(stored,'Diese Fassung wurde nicht gefunden.',404);
      const content=pageContent(JSON.parse(stored.content),{publishing:false});
      await commit(env,[env.DB.prepare("UPDATE website_pages SET draft=?,status='draft',version=version+1,updated_at=? WHERE id=? AND version=?").bind(JSON.stringify(content),now,row.id,row.version),{abort:true}]);
      return {message:'Frühere Seitenfassung als Entwurf wiederhergestellt. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env)};
    }
    const publishing=action==='publish-page',content=pageContent(input.content,{publishing}),slug=slugOf(input.slug,content.title);
    content.slug=slug;
    await uniqueSlug(env,'website_pages',slug,row.id);
    const statements=[env.DB.prepare('UPDATE website_pages SET draft=?,published=?,slug=?,service_id=?,status=?,version=version+1,updated_at=?,published_at=? WHERE id=? AND version=?').bind(JSON.stringify(content),publishing?JSON.stringify(content):row.published,publishing?slug:row.slug,publishing?(input.serviceId||null):row.service_id,publishing?'active':row.status,now,publishing?now:row.published_at,row.id,row.version),{abort:true},env.DB.prepare('INSERT INTO website_page_revisions(page_id,version,kind,content,actor,created_at) VALUES(?,?,?,?,?,?)').bind(row.id,row.version+1,publishing?'published':'draft',JSON.stringify(content),ACTOR,now)];
    if(publishing)statements.push(...await rememberRedirect(env,parseRow(row,'published')?.slug??row.slug,slug,now),await bump(env));
    await commit(env,statements);
    if(!publishing)return {message:'Seitenentwurf gespeichert. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env)};
    const released=await deliverSnapshot(env,deliver);
    return {message:messageFor(released.push,'Landingpage veröffentlicht.'),catalog:await readWebsiteCatalog(env),...released};
  }
  if(action==='save-settings'||action==='publish-settings'){
    const row=await settingsRow(env);sameVersion(row,input.version);const content=settingsContent(input.content);const publishing=action==='publish-settings';
    const statements=[env.DB.prepare('UPDATE website_settings SET draft=?,published=?,version=version+1,updated_at=?,published_at=? WHERE id=1 AND version=?').bind(JSON.stringify(content),publishing?JSON.stringify(content):row.published,now,publishing?now:row.published_at,row.version),{abort:true},env.DB.prepare('INSERT INTO website_settings_revisions(version,kind,content,actor,created_at) VALUES(?,?,?,?,?)').bind(row.version+1,publishing?'published':'draft',JSON.stringify(content),ACTOR,now)];
    if(publishing)statements.push(await bump(env));
    await commit(env,statements);
    if(!publishing)return {message:'Entwurf gespeichert. Die Website ist unverändert.',catalog:await readWebsiteCatalog(env)};
    const released=await deliverSnapshot(env,deliver);
    return {message:messageFor(released.push,'Website-Einstellungen veröffentlicht.'),catalog:await readWebsiteCatalog(env),...released};
  }
  if(action==='history'){
    if(input.kind==='service'){need(input.id,'Leistung fehlt.');return {revisions:(await env.DB.prepare('SELECT id,version,kind,created_at FROM website_service_revisions WHERE service_id=? ORDER BY id DESC LIMIT 30').bind(input.id).all()).results};}
    if(input.kind==='page'){need(input.id,'Landingpage fehlt.');return {revisions:(await env.DB.prepare('SELECT id,version,kind,created_at FROM website_page_revisions WHERE page_id=? ORDER BY id DESC LIMIT 30').bind(input.id).all()).results};}
    if(input.kind==='settings')return {revisions:(await env.DB.prepare('SELECT id,version,kind,created_at FROM website_settings_revisions ORDER BY id DESC LIMIT 30').all()).results};
    throw new AppError('Diese Website-Aktion ist unbekannt.');
  }
  if(action==='publish-site'){
    await commit(env,[await bump(env)]);
    const released=await deliverSnapshot(env,deliver);
    return {message:messageFor(released.push,'Veröffentlichte Fassung übertragen.'),catalog:await readWebsiteCatalog(env),...released};
  }
  throw new AppError('Diese Website-Aktion ist unbekannt.');
}
export function baselineAllowsInternalPrice(snapshot){return !JSON.stringify(snapshot).includes('internalPriceCents');}
