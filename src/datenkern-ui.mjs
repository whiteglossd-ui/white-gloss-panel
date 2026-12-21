// Datenkern Etappe 2D: Oberfläche „Webseite & Preise“ im Panel. Eigenständiges Browser-Modul ohne Imports.
// Noch NICHT verdrahtet (2E): kein Menüeintrag, nicht im Build, nicht in public/. Die Rechte prüft der Server
// (server/datenkern-api.mjs); `role` steuert hier nur, was angezeigt wird. Die Oberfläche sendet nie eine Rolle.
// Regeln: Entwurf → Vorschau → Veröffentlichen (nur Lars), Papierkorb statt Löschen, Protokoll, Fotos nur mit Alt-Text.
// Alle Texte aus der Datenbank werden escaped (auch KI-Entwürfe), nichts wird als HTML ausgeführt.

/** Bereiche der Oberfläche. `tables`: Datenkern-Tabellen des Bereichs. `owner`: nur für den Betreiber sichtbar. */
export const DATENKERN_UI_SECTIONS=Object.freeze([
  {id:'uebersicht',label:'Übersicht'},
  {id:'preise',label:'Preise & Pakete',tables:['dk_packages','dk_vehicle_classes','dk_price_rules','dk_no_price_rules','dk_settings']},
  {id:'leistungen',label:'Leistungen',tables:['dk_services']},
  {id:'faq',label:'FAQ',tables:['dk_faq']},
  {id:'oeffnungszeiten',label:'Öffnungszeiten',tables:['dk_opening_hours']},
  {id:'orte',label:'Orte & Ortsseiten',tables:['dk_places','dk_location_pages']},
  {id:'inhalte',label:'Inhalte',tables:['dk_contents']},
  {id:'fotos',label:'Fotos',tables:['dk_media']},
  {id:'papierkorb',label:'Papierkorb',owner:true},
  {id:'protokoll',label:'Protokoll',owner:true}
].map(section=>Object.freeze(section)));

const SCHEMA_TYPES=[['WebPage','Seite (WebPage)'],['Service','Leistung (Service)'],['FAQPage','FAQ-Seite (FAQPage)'],['AutomotiveBusiness','Betrieb (AutomotiveBusiness, nur „/“)']];
const STAGES=[['mittel','mittel'],['stark','stark']];
/** @param {string} label @param {string} kind @param {Record<string,any>} [extra] */
const F=(label,kind,extra={})=>Object.freeze({label,kind,...extra});
const T=extra=>({public:true,...extra});
/** SEO-Felder (Pflicht bei Leistungen/Ortsseiten, optional bei Inhalten). @param {boolean} optional */
const seo=optional=>{const q=optional?'?':'';return {
  path:F('Pfad (z. B. /keramikversiegelung)','text'+q),seo_title:F('SEO-Titel (15–65 Zeichen)','text'+q,T()),
  seo_description:F('SEO-Beschreibung (50–160 Zeichen)','textarea'+q,T()),canonical_path:F('Canonical-Pfad (optional)','text?'),
  schema_type:F('Schema-Typ','select'+q,{options:SCHEMA_TYPES}),focus_keyword:F('Fokus-Suchbegriff','text'+q),llms_summary:F('Kurzfassung für KI-Suche (optional, ≤ 300)','textarea?',T())};};

/**
 * Felder je Tabelle. kind: text, textarea, select, time, int, euro, bool, list (Kommaliste), json, value; „?“ = optional.
 * `public`: öffentlicher Text, den der Faktenwächter prüft. `labelColumn`: Spalte für die Anzeige. Test gleicht mit DATENKERN_TABLES ab.
 */
export const DATENKERN_UI_FIELDS=Object.freeze({
  dk_packages:{title:'Pakete',labelColumn:'label',fixed:{},columns:{label:F('Name','text'),base_price_eur:F('Grundpreis (€)','euro'),
    lack_surcharge:F('Lack-Aufschlag möglich','bool'),listed_as_from:F('Als „ab“-Preis zeigen','bool'),durations:F('Dauer je Zustand (JSON, optional)','json?')}},
  dk_vehicle_classes:{title:'Fahrzeugklassen',labelColumn:'label',fixed:{},columns:{label:F('Name','text'),factor_percent:F('Größenfaktor in % (leer bei „nur nach Prüfung“)','int?'),
    price_mode:F('Preisart','select',{options:[['price','Preis online'],['inspection','Nur nach Prüfung']]})}},
  dk_price_rules:{title:'Aufschläge & Extras',labelColumn:'label',
    fixed:{kind:F('Art','select',{options:[['extra','Extra'],['aufschlag','Zustands-Aufschlag']]}),rule_key:F('Schlüssel (z. B. innen, tierhaare)','text'),stage:F('Stufe (leer = ohne Stufe)','select',{options:[['','ohne Stufe'],['leicht','leicht'],...STAGES]})},
    columns:{label:F('Name','text'),amount_eur:F('Betrag (€)','euro'),before_factor:F('Vor dem Größenfaktor','bool'),from_price:F('Als „ab“-Preis zeigen','bool'),
      guide_value:F('Nur Richtwert','bool'),only_for:F('Nur für Pakete (Komma, optional)','list?'),included_in:F('Enthalten in Paketen (Komma, optional)','list?'),
      rule_kind:F('Regelart','select',{options:[['extra','Extra'],['aufschlag','Aufschlag'],['schutzwechsel','Schutzwechsel']]})}},
  dk_no_price_rules:{title:'Kein Online-Preis',labelColumn:'id',fixed:{},columns:{vehicle_class_id:F('Fahrzeugklasse','text'),package_id:F('Paket','text'),
    condition_stage:F('Zustand','select',{options:STAGES}),protected:F('Geschützt (Faktenblatt)','bool'),note:F('Notiz (optional)','text?')}},
  dk_settings:{title:'Einstellungen',labelColumn:'label',fixed:{},columns:{label:F('Bezeichnung','text'),value:F('Wert (JSON)','value')}},
  dk_services:{title:'Leistungen',labelColumn:'label',fixed:{},columns:{label:F('Name','text',T()),summary:F('Kurzbeschreibung (10–300)','textarea',T()),
    body:F('Text','textarea',T()),package_id:F('Paket (optional)','text?'),media_ids:F('Fotos (Kennungen, Komma)','list'),...seo(false)}},
  dk_contents:{title:'Seiten & Bausteine',labelColumn:'title',fixed:{kind:F('Art','select',{options:[['baustein','Baustein'],['seite','Seite']]})},
    columns:{title:F('Titel','text',T()),body:F('Text','textarea',T()),media_ids:F('Fotos (Kennungen, Komma)','list'),...seo(true)}},
  dk_faq:{title:'Fragen & Antworten',labelColumn:'question',fixed:{},columns:{question:F('Frage (endet mit „?“)','text',T()),answer:F('Antwort','textarea',T()),
    shown_on:F('Gezeigt auf (Pfade, Komma)','list')}},
  dk_opening_hours:{title:'Öffnungszeiten',labelColumn:'label',fixed:{},columns:{label:F('Bezeichnung','text'),closed:F('Geschlossen','bool'),
    opens:F('Öffnet (optional)','time?'),closes:F('Schließt (optional)','time?'),phone_reachable:F('Telefonisch erreichbar','bool?'),note:F('Hinweis (optional)','text?',T())}},
  dk_places:{title:'Orte mit Hol- und Bringservice',labelColumn:'name',fixed:{},columns:{name:F('Ort','text'),
    pickup_mode:F('Abholung','select',{options:[['kostenlos','kostenlos'],['nach_pruefung','nach Prüfung']]}),postal_codes:F('Postleitzahlen (Komma)','list'),
    aliases:F('Schreibweisen und Teilorte (Komma)','list'),unconfirmed_aliases:F('Teilorte nur nach Prüfung (Komma)','list'),note:F('Notiz (optional)','text?')}},
  dk_location_pages:{title:'Ortsseiten',labelColumn:'name',fixed:{},columns:{place_id:F('Ort (Kennung, optional)','text?'),name:F('Name','text',T()),
    intro:F('Einleitung','textarea',T()),body:F('Text','textarea',T()),media_ids:F('Fotos (Kennungen, Komma)','list'),...seo(false)}},
  dk_media:{title:'Fotos',labelColumn:'file_name',
    fixed:{sha256:F('Prüfsumme','text'),mime:F('Format','text'),width:F('Breite (px)','int'),height:F('Höhe (px)','int'),byte_size:F('Größe (Bytes)','int'),
      origin:F('Herkunft','text'),metadata_removed:F('Metadaten entfernt','bool')},
    columns:{file_name:F('Dateiname','text'),alt_text:F('Alt-Text (Pflicht, 10–200)','textarea',T()),caption:F('Bildunterschrift (optional)','text?',T())}}
});

const STATUS={entwurf:['Entwurf','warn'],aktiv:['Aktiv','good'],inaktiv:['Inaktiv','']};
const ACTIONS={anlegen:'angelegt',aendern:'geändert',papierkorb:'in den Papierkorb gelegt',wiederherstellen:'wiederhergestellt',veroeffentlichen:'veröffentlicht',rueckgaengig:'rückgängig gemacht'};
const METADATA={exif:'EXIF',xmp:'XMP',iptc:'IPTC',kommentar:'Kommentar',appN:'Herstellerdaten',anhang:'Anhang nach dem Bild','jfif-vorschaubild':'Vorschaubild','jfxx-vorschaubild':'Vorschaubild'};
const tableTitle=table=>DATENKERN_UI_FIELDS[table]?.title??(table==='dk_releases'?'Freigaben':table);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const when=value=>{const date=new Date(value);return Number.isNaN(date.getTime())?'':new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'medium',timeStyle:'short'}).format(date);};
const who=(actor,kind)=>actor==='betreiber'||kind==='betreiber'&&!/^system:/.test(actor)?'Lars (Betreiber)':/^mitarbeiter:/.test(actor)||kind==='mitarbeiter'?'Mitarbeiter':/^ki:/.test(actor)||kind==='ki'?'KI':'System (Startwerte)';
const short=(text,max=90)=>{const value=String(text??'');return value.length>max?value.slice(0,max-1)+'…':value;};

/**
 * Client für /api/datenkern. Schickt nur JSON oder den Bild-Upload, nie eine Rolle. Fehler: Meldung des Servers, sonst klarer Hinweis.
 * @param {(url:string,init:RequestInit)=>Promise<Response>} fetchImpl im Browser: fetch.bind(window)
 */
export function createDatenkernClient(fetchImpl,{base='/api/datenkern'}={}){
  async function call(method,path,body){
    /** @type {Record<string,string>} */ const headers={accept:'application/json'};
    /** @type {RequestInit} */ const init={method,credentials:'same-origin',headers};
    if(body instanceof FormData)init.body=body;
    else if(body!==undefined){headers['content-type']='application/json';init.body=JSON.stringify(body);}
    let response;
    try{response=await fetchImpl(base+path,init);}
    catch(error){throw Object.assign(new Error('Verbindung unterbrochen. Ob gespeichert wurde, ist nicht bestätigt. Bitte neu laden.'),{status:0,cause:error});}
    const data=await response.json().catch(()=>null);
    if(!response.ok)throw Object.assign(new Error(typeof data?.error==='string'?data.error:'Unerwartete Antwort ('+response.status+'). Nichts bestätigt.'),{status:response.status});
    return data;
  }
  return Object.freeze({
    get:(/** @type {string} */path)=>call('GET',path),
    send:(/** @type {string} */method,/** @type {string} */path,body)=>call(method,path,body),
    upload:(/** @type {Record<string,string|Blob|null>} */fields)=>{
      const form=new FormData();
      for(const [key,value] of Object.entries(fields))if(value!==null&&value!==undefined)form.set(key,value);
      return call('POST','/medien',form);
    }
  });
}

// Unterschied zwischen zwei Freigabe-Ständen je Bereich (neu, geändert, entfernt), je Eintrag mit alten und neuen Werten.
// Kritisch (hervorgehoben): Preise, Abholung, Öffnungszeiten (Korrektur 5, QA Muse: nie blind bestätigen).
/** @type {[string,(p:any)=>any,boolean][]} */
const DIFF_PARTS=[
  ['Pakete',p=>p?.priceModel?.packages,true],['Fahrzeugklassen',p=>p?.priceModel?.vehicleClasses,true],['Aufschläge',p=>p?.priceModel?.surcharges,true],
  ['Extras',p=>p?.priceModel?.extras,true],['Kein Online-Preis',p=>p?.priceModel?.noPriceRules,true],
  ['Preis-Einstellungen',p=>p?.priceModel&&{version:p.priceModel.version,maxAmountGroups:p.priceModel.maxAmountGroups},true],
  ['Orte',p=>p?.pickup?.places,true],['Abholregeln',p=>p?.pickup&&{minInteriorOrderEur:p.pickup.minInteriorOrderEur,otherwise:p.pickup.otherwise},true],
  ['Leistungen',p=>p?.content?.services,false],['Inhalte',p=>p?.content?.contents,false],['FAQ',p=>p?.content?.faq,false],
  ['Öffnungszeiten',p=>p?.content?.openingHours&&[...(p.content.openingHours.week??[]),...(p.content.openingHours.specialDays??[])],true],
  ['Ortsseiten',p=>p?.content?.locationPages,false],['Fotos',p=>p?.content?.media,false]
];
const FIELD_LABELS={label:'Bezeichnung',name:'Name',basePriceEur:'Grundpreis (€)',lackSurcharge:'Lackaufschlag',listedAsFrom:'Ab-Preis',durations:'Dauer',
  factorPercent:'Faktor (%)',priceMode:'Preisart',mittel:'mittel (€)',stark:'stark (€)',stages:'Stufen (€)',guideStages:'Richtwert-Stufen',fromStages:'Ab-Stufen',
  priceEur:'Preis (€)',from:'Ab-Preis',onlyFor:'nur für',includedIn:'enthalten in',kind:'Art',vehicleClass:'Fahrzeugklasse',package:'Paket',conditionStage:'Zustand',
  version:'Version',maxAmountGroups:'Höchstbetrag-Gruppen',pickupMode:'Abholung',postalCodes:'PLZ',aliases:'Schreibweisen (kostenlos)',unconfirmedAliases:'Teilorte (nach Prüfung)',
  minInteriorOrderEur:'Mindestwert innen (€)',otherwise:'sonst',closed:'Geschlossen',opens:'Öffnet',closes:'Schließt',phoneReachable:'Telefonisch erreichbar',note:'Hinweis',
  question:'Frage',answer:'Antwort',title:'Titel',body:'Text',summary:'Kurztext',altText:'Alt-Text',caption:'Bildunterschrift'};
const HIDDEN_FIELDS=new Set(['id','day','date']);
const keyOf=item=>item?.id??item?.day??item?.date??(item?.vehicleClass?[item.vehicleClass,item.package,item.conditionStage].join(':'):JSON.stringify(item));
const nameOf=(item,key)=>String(item?.label??item?.name??item?.question??item?.title??item?.fileName??(item?.vehicleClass?[item.vehicleClass,item.package,item.conditionStage].join(' · '):key));
/** Wert lesbar: ja/nein, — für leer, Listen mit Komma, Objekte als „Schlüssel: Wert“. @returns {string} */
const show=value=>value===null||value===undefined?'—':value===true?'ja':value===false?'nein':Array.isArray(value)?(value.length?value.map(show).join(', '):'—')
  :typeof value==='object'?(Object.entries(value).map(([key,item])=>key+': '+show(item)).join(', ')||'—'):short(value,120);
/** @returns {Map<string,any>} */
function entries(value){
  if(Array.isArray(value))return new Map(value.map(item=>[String(keyOf(item)),item]));
  if(value&&typeof value==='object')return new Map(Object.entries(value).filter(([,item])=>item!==undefined));
  return new Map();
}
/** Feldweise alt → neu. all=true: auch unveränderte Felder (bei neuen/entfernten kritischen Einträgen). */
function fieldChanges(before,after,all=false){
  const isRecord=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
  if(!isRecord(before)&&!isRecord(after))return [{field:'wert',label:'Wert',before:show(before),after:show(after)}].filter(change=>all||change.before!==change.after);
  const a=isRecord(before)?before:{},b=isRecord(after)?after:{};
  const keys=[...new Set([...Object.keys(b),...Object.keys(a)])].filter(key=>!HIDDEN_FIELDS.has(key));
  return keys.filter(key=>all?(a[key]!==undefined||b[key]!==undefined):JSON.stringify(a[key])!==JSON.stringify(b[key]))
    .map(key=>({field:key,label:FIELD_LABELS[key]??key,before:show(a[key]),after:show(b[key])}));
}
/**
 * Unterschied je Bereich. before null = noch keine Freigabe (alles neu).
 * @returns {{label:string,critical:boolean,added:number,changed:number,removed:number,text:string,items:{key:string,name:string,kind:string,fields:{field:string,label:string,before:string,after:string}[]}[]}[]}
 */
export function releaseDiff(before,after){
  const result=[];
  for(const [label,pick,critical] of DIFF_PARTS){
    const a=entries(pick(before)),b=entries(pick(after));
    const items=[];
    for(const [key,value] of b){
      if(!a.has(key))items.push({key,name:nameOf(value,key),kind:'neu',fields:critical?fieldChanges(null,value,true).map(change=>({...change,before:'—'})):[]});
      else if(JSON.stringify(a.get(key))!==JSON.stringify(value))items.push({key,name:nameOf(value,key),kind:'geändert',fields:fieldChanges(a.get(key),value)});
    }
    for(const [key,value] of a)if(!b.has(key))items.push({key,name:nameOf(value,key),kind:'entfernt',fields:critical?fieldChanges(value,null,true).map(change=>({...change,after:'—'})):[]});
    const count=kind=>items.filter(item=>item.kind===kind).length;
    const added=count('neu'),changed=count('geändert'),removed=count('entfernt');
    if(items.length===0)continue;
    const parts=[added&&added+' neu',changed&&changed+' geändert',removed&&removed+' entfernt'].filter(Boolean);
    result.push({label,critical,added,changed,removed,text:label+': '+parts.join(', '),items});
  }
  return result;
}

// Umwandlung Formular ↔ Datenkern-Werte.
const baseKind=kind=>kind.replace('?','');
/** Wert aus der Datenbankzeile in API-Form (wie createEntry/updateEntry sie erwarten). */
function fromRow(kind,value){
  if(value===null||value===undefined)return null;
  switch(baseKind(kind)){
    case 'bool':return value===1||value===true;
    case 'list':case 'json':case 'value':return typeof value==='string'?JSON.parse(value):value;
    default:return value;
  }
}
/** Wert für das Eingabefeld. */
function toInput(kind,value){
  if(value===null||value===undefined)return '';
  switch(baseKind(kind)){
    case 'list':return Array.isArray(value)?value.join(', '):'';
    case 'json':case 'value':return JSON.stringify(value,null,1);
    case 'bool':return value?'1':'0';
    default:return String(value);
  }
}
/** Liest ein Feld aus dem Formular. Fehler = Meldung für den Nutzer. */
function readField(form,name,field){
  const element=form.elements.namedItem(name);
  const optional=field.kind.endsWith('?');
  const kind=baseKind(field.kind);
  if(kind==='bool'&&!optional)return element.checked;
  const raw=String(element.value??'').trim();
  if(raw===''&&optional)return null;
  switch(kind){
    case 'bool':return raw==='1';
    case 'int':case 'euro':{
      const number=Number(raw);
      if(raw===''||!Number.isInteger(number))throw new Error('„'+field.label+'“: bitte eine ganze Zahl.');
      return number;
    }
    case 'list':return raw.split(',').map(item=>item.trim()).filter(Boolean);
    case 'json':case 'value':
      try{return JSON.parse(raw);}catch{throw new Error('„'+field.label+'“: ungültiges JSON.');}
    case 'text':case 'textarea':case 'time':return element.value;
    default:return raw;
  }
}

/** @param {string} name @param {any} field @param {any} value @param {{readonly?:boolean}} [options] */
function fieldHTML(name,field,value,{readonly=false}={}){
  const kind=baseKind(field.kind),optional=field.kind.endsWith('?');
  const id='dk-field-'+name;
  const disabled=readonly?' disabled':'';
  if(kind==='bool'&&!optional)return `<label class="check dk-check-field"><input type="checkbox" name="${esc(name)}"${value?' checked':''}${disabled}> ${esc(field.label)}</label>`;
  let control;
  if(kind==='bool')control=`<select name="${esc(name)}" id="${id}"${disabled}>${[['','keine Angabe'],['1','ja'],['0','nein']].map(([v,l])=>`<option value="${v}"${toInput('bool?',value)===v&&value!==null||(v===''&&value===null)?' selected':''}>${l}</option>`).join('')}</select>`;
  else if(kind==='select')control=`<select name="${esc(name)}" id="${id}"${disabled}>${optional?'<option value="">–</option>':''}${field.options.map(([v,l])=>`<option value="${esc(v)}"${String(value??'')===v?' selected':''}>${esc(l)}</option>`).join('')}</select>`;
  else if(kind==='textarea'||kind==='json'||kind==='value')control=`<textarea name="${esc(name)}" id="${id}" rows="${kind==='textarea'?4:3}"${disabled}>${esc(toInput(field.kind,value))}</textarea>`;
  else{
    const type=kind==='time'?'time':kind==='int'||kind==='euro'?'number':'text';
    const extra=type==='number'?' step="1" inputmode="numeric"':'';
    control=`<input type="${type}" name="${esc(name)}" id="${id}" value="${esc(toInput(field.kind,value))}"${extra}${disabled}>`;
  }
  return `<label class="dk-field" for="${id}"><span>${esc(field.label)}</span>${control}</label>`;
}

const rowLabel=(table,row)=>String(row[DATENKERN_UI_FIELDS[table].labelColumn]??row.id);
/** Kurze Zusammenfassung je Eintrag (Liste). */
function rowSummary(table,row){
  const json=value=>{try{return JSON.parse(value);}catch{return null;}};
  switch(table){
    case 'dk_packages':return `${row.base_price_eur} €${row.listed_as_from?' (ab)':''}`;
    case 'dk_vehicle_classes':return row.price_mode==='inspection'?'nur nach Prüfung':`Faktor ${row.factor_percent} %`;
    case 'dk_price_rules':return `${row.kind==='aufschlag'?'Aufschlag':'Extra'} · ${row.rule_key}${row.stage?' · '+row.stage:''} · ${row.amount_eur} €${row.guide_value?' (Richtwert)':''}`;
    case 'dk_no_price_rules':return `${row.vehicle_class_id} · ${row.package_id} · ${row.condition_stage}${row.protected?' · geschützt':''}`;
    case 'dk_settings':return short(row.value,60);
    case 'dk_places':return `${row.pickup_mode==='kostenlos'?'kostenlos':'nach Prüfung'} · ${(json(row.postal_codes)??[]).join(', ')}`;
    case 'dk_opening_hours':return row.closed?`geschlossen${row.phone_reachable===1?' · telefonisch erreichbar':''}`:`${row.opens}–${row.closes}${row.phone_reachable===1?' · telefonisch erreichbar':''}`;
    case 'dk_faq':return short(row.answer);
    case 'dk_contents':return short(row.body);
    case 'dk_services':case 'dk_location_pages':return row.path;
    case 'dk_media':return `${row.width}×${row.height} px · ${short(row.alt_text,70)}`;
    default:return '';
  }
}

/**
 * Baut die Oberfläche in `root`. role: 'betreiber' | 'mitarbeiter' (nur Anzeige, Rechte prüft der Server).
 * @param {HTMLElement} root
 * @param {{client:ReturnType<typeof createDatenkernClient>,role:'betreiber'|'mitarbeiter'}} options
 */
export function mountDatenkernUi(root,{client,role}){
  const owner=role==='betreiber';
  const sections=DATENKERN_UI_SECTIONS.filter(section=>owner||!section.owner);
  /** @type {Set<Promise<any>>} */ const pending=new Set();
  const state={section:'uebersicht',gate:null,release:null,releases:[],deviations:[],ready:null,draft:null,preview:'vorschau',rows:{},creating:null,editing:null,history:null,trash:[],log:[],dialog:null,status:'',destroyed:false};
  root.innerHTML=`<section class="dk-ui" data-role="${owner?'betreiber':'mitarbeiter'}" aria-labelledby="dk-title">
    <header class="dk-head"><p class="eyebrow">Panel-Zentrale</p><h2 id="dk-title">Webseite &amp; Preise</h2>
      <p class="hint">Entwurf → Vorschau → Veröffentlichen. Änderungen landen zuerst im Arbeitsstand.${owner?'':' Veröffentlichen und Rückgängig macht nur Lars.'}</p></header>
    <div class="notice blue dk-gate" data-gate role="note"></div>
    <nav class="tabs dk-tabs" role="tablist" aria-label="Bereiche Webseite &amp; Preise">${sections.map(section=>`<button type="button" role="tab" data-section="${section.id}" aria-controls="dk-panel" aria-selected="false" tabindex="-1">${esc(section.label)}</button>`).join('')}</nav>
    <p class="dk-status" data-status role="status" aria-live="polite"></p>
    <div class="dk-body" id="dk-panel" data-body role="tabpanel" aria-live="polite"></div>
    <div class="dk-dialog" data-dialog hidden role="dialog" aria-modal="true" aria-labelledby="dk-dialog-title"></div>
  </section>`;
  const $=selector=>root.querySelector(selector);
  const body=$('[data-body]');

  function track(promise){pending.add(promise);promise.finally(()=>pending.delete(promise)).catch(()=>{});return promise;}
  const setStatus=text=>{state.status=text;$('[data-status]').textContent=text;};

  function renderGate(){
    const gate=state.gate;
    $('[data-gate]').innerHTML=gate?(gate.open
      ?`<div><strong>V10-Gate offen</strong><p>Die neueste Freigabe wirkt live.</p></div>`
      :`<div><strong>V10-Gate zu: Nichts aus dem Datenkern wirkt live.</strong><p>${esc(gate.reason)}</p></div>`):'<div><strong>Live-Stand wird geprüft …</strong></div>';
  }
  function renderTabs(){
    for(const button of root.querySelectorAll('[data-section]')){
      const active=/** @type {HTMLElement} */(button).dataset.section===state.section;
      button.setAttribute('aria-selected',String(active));button.setAttribute('tabindex',active?'0':'-1');button.classList.toggle('active',active);
    }
  }

  // ---------- Übersicht ----------
  /** Unterschied mit alten und neuen Werten je Eintrag; Preise, Abholung und Öffnungszeiten hervorgehoben. */
  function diffHTML(changes){
    return changes.map(part=>`<li class="dk-diff-part${part.critical?' dk-critical':''}"><p><strong>${esc(part.text)}</strong>${part.critical?' <span class="badge warn">Wichtig</span>':''}</p>
      <ul class="dk-diff-items">${part.items.map(item=>`<li data-diff-item="${esc(part.label+':'+item.key)}"><span class="dk-diff-name">${esc(item.name)}</span> <span class="dk-meta">(${esc(item.kind)})</span>${item.fields.length
        ?`<ul class="dk-diff-fields">${item.fields.map(field=>`<li>${esc(field.label)}: <span class="dk-old">${esc(field.before)}</span> → <span class="dk-new">${esc(field.after)}</span></li>`).join('')}</ul>`:''}</li>`).join('')}</ul></li>`).join('');
  }
  /** Abweichungen vom Faktenblatt: in der Übersicht als Hinweis, im Dialog je eine Pflicht-Bestätigung. */
  function deviationsHTML(list,{confirm=false}={}){
    if(!list.length)return '';
    return `<div class="dk-deviations" data-deviations><p><strong>Abweichungen vom Faktenblatt</strong> – ${confirm?'jede einzeln bestätigen:':'beim Veröffentlichen einzeln bestätigen.'}</p>
      <ul>${list.map(item=>confirm
        ?`<li><label class="dk-confirm"><input type="checkbox" name="bestaetigung" value="${esc(item.code)}"><span>${esc(item.text)}</span></label></li>`
        :`<li>${esc(item.text)}</li>`).join('')}</ul></div>`;
  }
  function overviewHTML(){
    const latest=state.release;
    const changes=releaseDiff(latest,state.ready);
    const drafts=releaseDiff(state.ready,state.draft);
    const releaseCard=`<section class="card dk-card"><div class="card-title"><h3>Letzte Freigabe</h3></div>${latest
      ?`<p><strong>Freigabe ${latest.revision}</strong> · ${esc(when(latest.publishedAt))}${latest.revertsTo?` · stellt Freigabe ${latest.revertsTo} wieder her`:''}</p>${latest.note?`<p class="hint">${esc(latest.note)}</p>`:''}`
      :'<p>Noch keine Freigabe.</p>'}</section>`;
    const diffCard=`<section class="card dk-card"><div class="card-title"><h3>Unterschied zur letzten Freigabe</h3></div>
      <ul class="dk-diff" data-diff>${changes.length?changes.map(item=>`<li>${esc(item.text)}</li>`).join(''):`<li>${latest?`Keine Änderung seit Freigabe ${latest.revision}.`:'Noch nichts freigabefähig.'}</li>`}</ul>
      <p class="hint">Veröffentlicht wird nur, was auf „Aktiv“ steht.</p>
      ${owner?deviationsHTML(state.deviations):''}
      ${drafts.length?`<p class="dk-drafts"><strong>Entwürfe (werden nicht veröffentlicht):</strong> ${esc(drafts.map(item=>item.text).join(' · '))}</p>`:''}
      ${owner?`<div class="actions"><button type="button" class="primary" data-action="veroeffentlichen-vorbereiten">Veröffentlichen …</button></div>`:'<p class="hint">Veröffentlichen und Rückgängig macht nur Lars.</p>'}</section>`;
    const releases=owner&&state.releases.length?`<section class="card dk-card"><div class="card-title"><h3>Freigaben</h3></div><ol class="dk-list" data-releases>${state.releases.map((item,index)=>`<li class="dk-row"><div class="dk-row-main"><strong>Freigabe ${item.revision}</strong><span class="dk-meta">${esc(when(item.published_at))}${item.reverts_to?` · stellt Freigabe ${item.reverts_to} wieder her`:''}${item.note?' · '+esc(item.note):''}</span></div>${index>0?`<div class="dk-row-actions"><button type="button" class="smallbtn" data-action="rueckgaengig-vorbereiten" data-revision="${item.revision}">Auf diesen Stand zurück …</button></div>`:''}</li>`).join('')}</ol></section>`:'';
    return `<div class="dk-grid">${releaseCard}${diffCard}</div>${previewHTML()}${releases}`;
  }
  function previewHTML(){
    const data=state.preview==='freigabe'?state.ready:state.draft;
    if(!data)return '';
    const packages=Object.values(data.priceModel?.packages??{}).map(item=>`<li><span>${esc(item.label)}</span><strong>${item.listedAsFrom?'ab ':''}${esc(item.basePriceEur)} €</strong></li>`).join('');
    const hours=(data.content?.openingHours?.week??[]).map(day=>`<li><span>${esc(day.label)}</span><strong>${day.closed?'geschlossen':esc(day.opens+'–'+day.closes)}</strong></li>`).join('');
    const faq=(data.content?.faq??[]).map(item=>`<li class="dk-faq"><strong>${esc(item.question)}</strong><span>${esc(item.answer)}</span></li>`).join('');
    const pages=[...(data.content?.services??[]).map(item=>[item.label,item.seo?.path]),...(data.content?.locationPages??[]).map(item=>[item.name,item.seo?.path])]
      .map(([name,path])=>`<li><span>${esc(name)}</span><strong>${esc(path)}</strong></li>`).join('');
    const blocks=(data.content?.contents??[]).filter(item=>item.kind==='baustein').map(item=>`<li><span>${esc(item.title)}</span><strong>${esc(item.body)}</strong></li>`).join('');
    return `<section class="card dk-card dk-preview" data-preview><div class="card-title"><h3>Vorschau</h3>
      <div class="dk-toggle" role="group" aria-label="Stand der Vorschau"><button type="button" class="smallbtn${state.preview==='vorschau'?' active':''}" data-action="vorschau" data-stand="vorschau" aria-pressed="${state.preview==='vorschau'}">mit Entwürfen</button><button type="button" class="smallbtn${state.preview==='freigabe'?' active':''}" data-action="vorschau" data-stand="freigabe" aria-pressed="${state.preview==='freigabe'}">nur Aktives</button></div></div>
      <p class="hint">Vorschau des Arbeitsstands. Wirkt nicht live.</p>
      <div class="dk-preview-grid"><div><h4>Pakete</h4><ul class="dk-pairs">${packages||'<li>–</li>'}</ul></div><div><h4>Öffnungszeiten</h4><ul class="dk-pairs">${hours||'<li>–</li>'}</ul></div>
      <div><h4>Seiten</h4><ul class="dk-pairs">${pages||'<li>Noch keine Leistungs- oder Ortsseiten.</li>'}</ul></div><div><h4>Bausteine</h4><ul class="dk-pairs">${blocks||'<li>–</li>'}</ul></div></div>
      <div><h4>FAQ</h4><ul class="dk-faqs">${faq||'<li>Noch keine FAQ.</li>'}</ul></div></section>`;
  }

  // ---------- Tabellen ----------
  // Fotos ändert nur Lars (Korrektur 7): Upload ist Betreiber-Sache, also auch Alt-Text, Bildunterschrift, Dateiname.
  function canEdit(row,table){return owner||(row.status==='entwurf'&&table!=='dk_media');}
  function rowHTML(table,row){
    const key=table+':'+row.id;
    const [statusText,tone]=STATUS[row.status]??[row.status,''];
    const editing=state.editing===key;
    const actions=[canEdit(row,table)&&!editing?`<button type="button" class="smallbtn" data-action="bearbeiten" data-table="${table}" data-id="${esc(row.id)}">Bearbeiten</button>`:'',
      owner?`<button type="button" class="smallbtn" data-action="verlauf" data-table="${table}" data-id="${esc(row.id)}">Verlauf</button>`:'',
      owner?`<button type="button" class="smallbtn" data-action="papierkorb" data-table="${table}" data-id="${esc(row.id)}">In den Papierkorb</button>`:''].join('');
    return `<li class="dk-row" data-row="${esc(key)}"><div class="dk-row-main"><strong>${esc(rowLabel(table,row))}</strong><span class="badge ${tone}">${statusText}</span>
      <span class="dk-meta">${esc(rowSummary(table,row))}${rowSummary(table,row)?' · ':''}Version ${row.version}</span></div>
      ${actions?`<div class="dk-row-actions">${actions}</div>`:''}
      ${canEdit(row,table)?'':`<p class="hint">${table==='dk_media'?'Fotos ändert nur Lars.':'Nur Lars ändert freigegebene Einträge.'}</p>`}
      ${editing?formHTML(table,'bearbeiten',row):''}${state.history?.key===key?historyHTML(table,row):''}</li>`;
  }
  function formHTML(table,mode,row=null){
    const spec=DATENKERN_UI_FIELDS[table];
    const fixed=Object.entries(spec.fixed).map(([name,field])=>fieldHTML(name,field,row?row[name]:field.kind==='bool'?false:'',{readonly:mode==='bearbeiten'})).join('');
    const columns=Object.entries(spec.columns).map(([name,field])=>fieldHTML(name,field,row?fromRow(field.kind,row[name]):null)).join('');
    const status=owner?`<label class="dk-field"><span>Status</span><select name="status">${Object.entries(STATUS).map(([value,[label]])=>`<option value="${value}"${(row?.status??'entwurf')===value?' selected':''}>${label}</option>`).join('')}</select></label>`:'';
    const id=mode==='neu'?`<label class="dk-field"><span>Kennung (a–z, 0–9, „-“)</span><input name="id" required pattern="[a-z0-9][a-z0-9:_-]{0,79}" autocomplete="off"></label>`:'';
    return `<form class="dk-form" data-form="${mode}" data-table="${table}"${row?` data-id="${esc(row.id)}"`:''} novalidate>
      <div class="dk-fields">${id}${fixed}${columns}${status}</div>
      <div class="dk-check" data-check aria-live="polite"></div><p class="error" role="alert" data-form-error></p>
      <div class="actions"><button type="submit" class="primary">${mode==='neu'?'Als Entwurf speichern':'Speichern'}</button>
      <button type="button" class="smallbtn" data-action="text-pruefen">Texte prüfen</button><button type="button" class="smallbtn" data-action="abbrechen">Abbrechen</button></div></form>`;
  }
  function historyHTML(table,row){
    const entries=state.history.entries;
    return `<div class="dk-history" data-history><h4>Verlauf</h4><ol class="dk-list">${entries.map(entry=>{
      const after=JSON.parse(entry.after_json??'null');
      const back=entry.entity_version<row.version&&after&&after.deleted_at===null;
      return `<li class="dk-row"><div class="dk-row-main"><strong>Version ${entry.entity_version}</strong><span class="dk-meta">${esc(when(entry.at))} · ${esc(who(entry.actor,entry.actor_kind))} · ${esc(ACTIONS[entry.action]??entry.action)}</span></div>
        ${back?`<div class="dk-row-actions"><button type="button" class="smallbtn" data-action="zuruecksetzen" data-table="${table}" data-id="${esc(row.id)}" data-to="${entry.entity_version}">Auf diesen Stand zurücksetzen …</button></div>`:''}</li>`;}).join('')}</ol></div>`;
  }
  function tableHTML(table){
    const rows=state.rows[table]??[];
    const creatable=table!=='dk_media';
    return `<section class="card dk-card" data-table-card="${table}"><div class="card-title"><h3>${esc(tableTitle(table))}</h3><span class="dk-count">${rows.length} ${rows.length===1?'Eintrag':'Einträge'}</span>
      ${creatable&&state.creating!==table?`<button type="button" class="smallbtn" data-action="neu" data-table="${table}">Neuer Entwurf</button>`:''}</div>
      ${state.creating===table?formHTML(table,'neu'):''}
      <ul class="dk-list">${rows.length?rows.map(row=>rowHTML(table,row)).join(''):'<li class="dk-empty">Noch keine Einträge.</li>'}</ul></section>`;
  }
  function uploadHTML(){
    if(!owner)return '<p class="notice dk-note">Fotos lädt nur Lars hoch (eigene Bilder, GPS- und Kameradaten werden entfernt). Alt-Text und Bildunterschrift kannst du als Entwurf verbessern.</p>';
    return `<form class="card dk-card dk-form" data-form="upload" novalidate><div class="card-title"><h3>Foto hochladen</h3></div>
      <p class="hint">Nur eigene Fotos von White-Gloss, nur JPEG oder PNG. GPS- und Kameradaten werden vor dem Speichern entfernt. Das Foto startet als Entwurf.</p>
      <div class="dk-fields"><label class="dk-field"><span>Foto (JPEG oder PNG)</span><input type="file" name="datei" accept="image/jpeg,image/png" required></label>
      <label class="dk-field"><span>Kennung (a–z, 0–9, „-“)</span><input name="kennung" required pattern="[a-z0-9][a-z0-9-]{0,79}" autocomplete="off" placeholder="werkstatt-01"></label>
      <label class="dk-field"><span>Dateiname (optional, sonst aus der Kennung)</span><input name="dateiname" autocomplete="off"></label>
      <label class="dk-field"><span>Alt-Text: was ist zu sehen? (Pflicht, 10–200 Zeichen)</span><textarea name="alt_text" required minlength="10" maxlength="200" rows="2"></textarea></label>
      <label class="dk-field"><span>Bildunterschrift (optional)</span><input name="bildunterschrift" maxlength="300"></label>
      <label class="check dk-check-field"><input type="checkbox" name="herkunft" value="eigen" required> Eigenes Foto von White-Gloss. Kennzeichen und Personen habe ich geprüft.</label></div>
      <p class="error" role="alert" data-form-error></p><div class="actions"><button type="submit" class="primary">Hochladen</button></div></form>`;
  }
  function trashHTML(){
    return `<section class="card dk-card"><div class="card-title"><h3>Papierkorb</h3></div><p class="hint">Einträge im Papierkorb bleiben vollständig erhalten und lassen sich wiederherstellen.</p>
      <ul class="dk-list">${state.trash.length?state.trash.map(item=>`<li class="dk-row" data-trash="${esc(item.entity+':'+item.id)}"><div class="dk-row-main"><strong>${esc(item.label??item.id)}</strong>
      <span class="dk-meta">${esc(tableTitle(item.entity))} · ${esc(when(item.deleted_at))} · Version ${item.version}</span></div>
      <div class="dk-row-actions"><button type="button" class="smallbtn" data-action="wiederherstellen" data-table="${esc(item.entity)}" data-id="${esc(item.id)}" data-version="${item.version}">Wiederherstellen</button></div></li>`).join(''):'<li class="dk-empty">Der Papierkorb ist leer.</li>'}</ul></section>`;
  }
  function logHTML(){
    const entries=state.log.slice(-200).reverse();
    return `<section class="card dk-card"><div class="card-title"><h3>Protokoll</h3><span class="dk-count">${entries.length===200?'die letzten 200':entries.length+' Einträge'}</span></div>
      <ol class="dk-list" data-log>${entries.map(entry=>`<li class="dk-row"><div class="dk-row-main"><strong>${esc(tableTitle(entry.entity))} · ${esc(entry.entity_id)}</strong>
      <span class="dk-meta">${esc(when(entry.at))} · ${esc(who(entry.actor,entry.actor_kind))} · ${esc(ACTIONS[entry.action]??entry.action)} · Version ${entry.entity_version}</span></div></li>`).join('')}</ol></section>`;
  }

  function render(){
    if(state.destroyed)return;
    renderGate();renderTabs();
    const section=DATENKERN_UI_SECTIONS.find(item=>item.id===state.section);
    let html;
    if(section.id==='uebersicht')html=overviewHTML();
    else if(section.id==='papierkorb')html=trashHTML();
    else if(section.id==='protokoll')html=logHTML();
    else html=(section.id==='fotos'?uploadHTML():'')+section.tables.map(tableHTML).join('');
    body.innerHTML=html;
    renderDialog();
  }
  function renderDialog(){
    const dialog=$('[data-dialog]');
    const content=state.dialog;
    dialog.hidden=!content;
    dialog.innerHTML=content?`<div class="dk-sheet"><h3 id="dk-dialog-title">${esc(content.title)}</h3>${content.html}
      <p class="error" role="alert" data-dialog-error>${esc(content.error??'')}</p>
      <div class="actions"><button type="button" class="primary" data-action="${content.confirm}"${content.disabled?' disabled':''}>${esc(content.confirmLabel)}</button><button type="button" class="smallbtn" data-action="dialog-schliessen">Abbrechen</button></div></div>`:'';
    // Fokus zuerst auf „Abbrechen“: Bestätigen braucht einen bewussten zweiten Schritt.
    if(content)/** @type {HTMLElement|null} */(dialog.querySelector('[data-action="dialog-schliessen"]'))?.focus();
  }

  // ---------- Laden ----------
  async function load(){
    const section=DATENKERN_UI_SECTIONS.find(item=>item.id===state.section);
    const live=await client.get('/live');state.gate=live.gate;
    if(section.id==='uebersicht'){
      const [release,ready,draft,releases,deviations]=await Promise.all([client.get('/freigabe'),client.get('/vorschau?stand=freigabe'),client.get('/vorschau?stand=vorschau'),
        owner?client.get('/freigaben'):Promise.resolve([]),owner?client.get('/abweichungen'):Promise.resolve({abweichungen:[]})]);
      Object.assign(state,{release,ready,draft,releases,deviations:deviations.abweichungen});
    }else if(section.id==='papierkorb')state.trash=await client.get('/papierkorb');
    else if(section.id==='protokoll')state.log=await client.get('/protokoll');
    else for(const table of section.tables)state.rows[table]=await client.get('/eintraege/'+table);
  }
  async function reload(){
    try{await load();}
    catch(error){setStatus('Laden fehlgeschlagen: '+error.message);}
    render();
  }
  const findRow=(table,id)=>(state.rows[table]??[]).find(row=>row.id===id);
  const gateText=()=>state.gate&&!state.gate.open?`<p class="dk-note">Live wirkt eine Freigabe erst, wenn das V10-Gate offen ist. ${esc(state.gate.reason)}</p>`:'';

  // ---------- Aktionen ----------
  async function save(form){
    const table=form.dataset.table,mode=form.dataset.form,spec=DATENKERN_UI_FIELDS[table];
    const error=form.querySelector('[data-form-error]');error.textContent='';
    try{
      if(mode==='neu'){
        const values={id:String(form.elements.namedItem('id').value).trim()};
        for(const [name,field] of Object.entries(spec.fixed))values[name]=readField(form,name,field);
        for(const [name,field] of Object.entries(spec.columns))values[name]=readField(form,name,field);
        if(owner)values.status=form.elements.namedItem('status').value;
        await client.send('POST','/eintraege/'+table,{values});
        state.creating=null;setStatus(`„${values.id}“ als ${owner&&values.status!=='entwurf'?STATUS[values.status][0]:'Entwurf'} gespeichert.`);
      }else{
        const row=findRow(table,form.dataset.id);
        /** @type {Record<string,any>} */ const changes={};
        for(const [name,field] of Object.entries(spec.columns)){
          const value=readField(form,name,field);
          if(JSON.stringify(value)!==JSON.stringify(fromRow(field.kind,row[name])))changes[name]=value;
        }
        if(owner){const status=form.elements.namedItem('status').value;if(status!==row.status)changes.status=status;}
        if(Object.keys(changes).length===0){error.textContent='Keine Änderung.';return;}
        const result=await client.send('PATCH',`/eintraege/${table}/${encodeURIComponent(row.id)}`,{version:row.version,changes});
        state.editing=null;setStatus(`„${rowLabel(table,row)}“ gespeichert (Version ${result.version}).`);
      }
      await reload();
    }catch(failure){error.textContent=failure.message;}
  }
  async function checkTexts(form){
    const table=form.dataset.table,spec=DATENKERN_UI_FIELDS[table],box=form.querySelector('[data-check]');
    const lines=[];
    for(const [name,field] of Object.entries(spec.columns)){
      if(!field.public)continue;
      const value=String(form.elements.namedItem(name)?.value??'').trim();
      if(!value)continue;
      const result=await client.send('POST','/text-pruefen',{text:value});
      for(const problem of result.problems)lines.push(`${field.label}: ${problem}`);
    }
    box.innerHTML=lines.length?`<ul>${lines.map(line=>`<li>${esc(line)}</li>`).join('')}</ul>`:'<p>Texte geprüft: keine Auffälligkeiten.</p>';
  }
  async function upload(form){
    const error=form.querySelector('[data-form-error]');error.textContent='';
    const file=form.elements.namedItem('datei').files?.[0];
    const id=String(form.elements.namedItem('kennung').value).trim();
    const alt=String(form.elements.namedItem('alt_text').value).trim();
    const fail=message=>{error.textContent=message;};
    if(!file)return fail('Bitte ein Foto auswählen.');
    if(!['image/jpeg','image/png'].includes(file.type))return fail('Nur JPEG oder PNG. HEIC- oder WebP-Fotos bitte vorher als JPEG exportieren.');
    if(!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id))return fail('Kennung: nur a–z, 0–9 und „-“.');
    if(alt.length<10||alt.length>200)return fail('Alt-Text ist Pflicht: 10–200 Zeichen, beschreibt, was zu sehen ist.');
    if(!form.elements.namedItem('herkunft').checked)return fail('Bitte bestätigen: eigenes Foto von White-Gloss, Kennzeichen und Personen geprüft.');
    const name=String(form.elements.namedItem('dateiname').value).trim()||id+(file.type==='image/png'?'.png':'.jpg');
    const caption=String(form.elements.namedItem('bildunterschrift').value).trim();
    try{
      const result=await client.upload({datei:file,kennung:id,dateiname:name,alt_text:alt,bildunterschrift:caption||null,herkunft:'eigen'});
      const removed=result.removed.map(kind=>kind==='exif'&&result.gpsRemoved?'EXIF (mit GPS)':METADATA[kind]??kind);
      const kept=(result.kept??[]).includes('farbprofil')?' Erhalten: Farbprofil (für richtige Farben).':'';
      setStatus(`Foto „${result.kennung}“ als Entwurf gespeichert. ${removed.length?'Metadaten entfernt: '+[...new Set(removed)].join(', ')+'.':'Keine Metadaten gefunden.'}${kept}`);
      await reload();
    }catch(failure){fail(failure.message);}
  }
  // Der Knopf, der die Bestätigung geöffnet hat, bekommt den Fokus zurück (Escape, Abbrechen).
  let trigger=null,returnFocus=null;
  function openDialog(content){returnFocus=trigger;state.dialog={error:'',...content};renderDialog();}
  function closeDialog(){state.dialog=null;renderDialog();if(returnFocus?.isConnected)returnFocus.focus();returnFocus=null;}
  function selectSection(id){state.section=id;state.creating=null;state.editing=null;state.history=null;state.dialog=null;setStatus('');track(reload());}
  /** Kennungen der angehakten Abweichungen im offenen Dialog. @returns {string[]} */
  function confirmedCodes(){return [...root.querySelectorAll('[data-dialog] input[name="bestaetigung"]:checked')].map(box=>/** @type {HTMLInputElement} */(box).value);}
  /** Bestätigen erst, wenn jede Abweichung angehakt ist (und es überhaupt eine Änderung gibt). */
  function updateConfirmButton(){
    const dialog=root.querySelector('[data-dialog]'),button=dialog?.querySelector(`[data-action="${state.dialog?.confirm}"]`);
    if(!button||!state.dialog)return;
    const boxes=[...dialog.querySelectorAll('input[name="bestaetigung"]')];
    /** @type {HTMLButtonElement} */(button).disabled=Boolean(state.dialog.blocked)||!boxes.every(box=>/** @type {HTMLInputElement} */(box).checked);
  }
  /**
   * Bestätigen. Bei 409 (Stand oder Freigabe hat sich geändert) lädt der Dialog frisch neu: neuer Alt→Neu-Vergleich,
   * neue Prüfsumme, alle Bestätigungen wieder leer. Nichts gilt als bestätigt.
   * @param {()=>Promise<void>} run @param {(()=>Promise<any>)|null} [refresh]
   */
  async function confirmDialog(run,refresh=null){
    try{await run();state.dialog=null;await reload();}
    catch(failure){
      let content=state.dialog;
      if(failure.status===409&&refresh){try{content=await refresh();}catch(again){failure=again;}}
      state.dialog={...content,error:failure.message};renderDialog();
    }
  }
  const noteField='<label class="dk-field"><span>Notiz (optional)</span><textarea name="note" rows="2" maxlength="500"></textarea></label>';
  /**
   * Veröffentlichen-Dialog nur aus GET /freigabe-pruefung (nie aus dem Stand vom letzten Laden der Übersicht).
   * Alt = neueste Freigabe, Neu = geprüfter Stand. Gesendet wird genau dessen Prüfsumme.
   * @param {{stand:any,pruefsumme:string,basisFreigabe:number,basisStand:any,abweichungen:any[]}} check
   */
  function publishDialog(check){
    const changes=releaseDiff(check.basisStand,check.stand),current=check.basisFreigabe;
    return {title:'Veröffentlichen',confirm:'veroeffentlichen',confirmLabel:'Jetzt veröffentlichen',blocked:changes.length===0,disabled:changes.length===0||check.abweichungen.length>0,
      payload:{expectedRevision:current,pruefsumme:check.pruefsumme},
      html:`<p>Neue Freigabe ${current+1} aus allen aktiven Einträgen. Bitte alte und neue Werte prüfen.</p><ul class="dk-diff">${changes.length?diffHTML(changes):`<li>Keine Änderung seit Freigabe ${current}.</li>`}</ul>
          ${deviationsHTML(check.abweichungen,{confirm:true})}${gateText()}${noteField}`};
  }
  /**
   * Rückgängig-Dialog: Alt = neueste Freigabe, Neu = Inhalt der Ziel-Freigabe. Gesendet wird deren Prüfsumme.
   * @param {{stand:any,pruefsumme:string,basisFreigabe:number,basisStand:any,abweichungen:any[]}} check @param {number} revision
   */
  function rollbackDialog(check,revision){
    const changes=releaseDiff(check.basisStand,check.stand),current=check.basisFreigabe;
    return {title:'Rückgängig',confirm:'rueckgaengig',confirmLabel:`Auf Freigabe ${revision} zurück`,blocked:changes.length===0,disabled:changes.length===0||check.abweichungen.length>0,
      payload:{toRevision:revision,expectedRevision:current,pruefsumme:check.pruefsumme},
      html:`<p>Es entsteht Freigabe ${current+1} mit dem Inhalt von Freigabe ${revision}. Der Arbeitsstand bleibt unverändert.</p><ul class="dk-diff">${changes.length?diffHTML(changes):`<li>Freigabe ${revision} entspricht der aktuellen Freigabe ${current}.</li>`}</ul>
          ${deviationsHTML(check.abweichungen,{confirm:true})}${gateText()}${noteField}`};
  }
  async function act(action,data,target){
    const table=data.table,id=data.id;
    switch(action){
      case 'neu':state.creating=table;state.editing=null;render();break;
      case 'bearbeiten':state.editing=table+':'+id;state.creating=null;state.history=null;render();break;
      case 'abbrechen':state.editing=null;state.creating=null;render();break;
      case 'text-pruefen':await checkTexts(target.closest('form'));break;
      case 'vorschau':state.preview=data.stand==='freigabe'?'freigabe':'vorschau';render();break;
      case 'verlauf':{
        const key=table+':'+id;
        if(state.history?.key===key){state.history=null;render();break;}
        state.history={key,entries:await client.get(`/protokoll?entity=${encodeURIComponent(table)}&id=${encodeURIComponent(id)}`)};render();break;
      }
      case 'zuruecksetzen':{
        const row=findRow(table,id),to=Number(data.to);
        openDialog({title:'Auf einen alten Stand zurücksetzen',html:`<p>„${esc(rowLabel(table,row))}“ bekommt wieder den Stand von Version ${to}. Es entsteht Version ${row.version+1}; nichts geht verloren.</p>`,
          confirm:'zuruecksetzen-bestaetigen',confirmLabel:'Zurücksetzen',payload:{table,id,version:row.version,toVersion:to}});break;
      }
      case 'zuruecksetzen-bestaetigen':{
        const {table:t,id:i,version,toVersion}=state.dialog.payload;
        await confirmDialog(async()=>{const result=await client.send('POST',`/eintraege/${t}/${encodeURIComponent(i)}/zuruecksetzen`,{version,toVersion});state.history=null;setStatus(`Zurückgesetzt auf den Stand von Version ${toVersion} (jetzt Version ${result.version}).`);});break;
      }
      case 'papierkorb':{
        const row=findRow(table,id);
        openDialog({title:'In den Papierkorb legen',html:`<p>„${esc(rowLabel(table,row))}“ in den Papierkorb legen? Der Eintrag bleibt vollständig erhalten und lässt sich wiederherstellen.</p>`,
          confirm:'papierkorb-bestaetigen',confirmLabel:'In den Papierkorb',payload:{table,id,version:row.version,label:rowLabel(table,row)}});break;
      }
      case 'papierkorb-bestaetigen':{
        const {table:t,id:i,version,label}=state.dialog.payload;
        await confirmDialog(async()=>{await client.send('POST',`/eintraege/${t}/${encodeURIComponent(i)}/papierkorb`,{version});state.editing=null;state.history=null;setStatus(`„${label}“ liegt im Papierkorb.`);});break;
      }
      case 'wiederherstellen':
        try{await client.send('POST',`/eintraege/${table}/${encodeURIComponent(id)}/wiederherstellen`,{version:Number(data.version)});setStatus('Wiederhergestellt.');}
        catch(failure){setStatus(failure.message);}
        await reload();break;
      case 'veroeffentlichen-vorbereiten':
        try{openDialog(publishDialog(await client.get('/freigabe-pruefung')));}catch(failure){setStatus(failure.message);}
        break;
      case 'veroeffentlichen':{
        const note=String($('[data-dialog] textarea[name="note"]')?.value??'').trim()||null;
        const confirmed=confirmedCodes();
        const {expectedRevision,pruefsumme}=state.dialog.payload;
        await confirmDialog(async()=>{const result=await client.send('POST','/veroeffentlichen',{expectedRevision,pruefsumme,note,...(confirmed.length?{bestaetigt:confirmed}:{})});setStatus(`Freigabe ${result.revision} gespeichert.${state.gate&&!state.gate.open?' Live wirkt sie erst, wenn das V10-Gate offen ist.':''}`);},
          async()=>publishDialog(await client.get('/freigabe-pruefung')));break;
      }
      case 'rueckgaengig-vorbereiten':{
        const revision=Number(data.revision);
        try{openDialog(rollbackDialog(await client.get('/freigabe-pruefung?freigabe='+revision),revision));}catch(failure){setStatus(failure.message);}
        break;
      }
      case 'rueckgaengig':{
        const note=String($('[data-dialog] textarea[name="note"]')?.value??'').trim()||null;
        const {toRevision,expectedRevision,pruefsumme}=state.dialog.payload;
        const confirmed=confirmedCodes();
        await confirmDialog(async()=>{const result=await client.send('POST','/rueckgaengig',{toRevision,expectedRevision,pruefsumme,note,...(confirmed.length?{bestaetigt:confirmed}:{})});setStatus(`Freigabe ${result.revision} stellt Freigabe ${toRevision} wieder her.`);},
          async()=>rollbackDialog(await client.get('/freigabe-pruefung?freigabe='+toRevision),toRevision));break;
      }
      case 'dialog-schliessen':closeDialog();break;
    }
  }

  const onClick=event=>{
    const target=/** @type {HTMLElement} */(event.target);
    const tab=/** @type {HTMLElement|null} */(target.closest?.('[data-section]'));
    if(tab&&root.contains(tab)){
      selectSection(tab.dataset.section);return;
    }
    const button=/** @type {HTMLElement|null} */(target.closest?.('[data-action]'));
    if(!button||!root.contains(button)||button.hasAttribute('disabled'))return;
    event.preventDefault();
    trigger=button;
    track(act(button.dataset.action,{...button.dataset},button).catch(failure=>setStatus(failure.message)));
  };
  const onSubmit=event=>{
    const form=/** @type {HTMLFormElement} */(event.target);
    if(!form.dataset?.form)return;
    event.preventDefault();
    track(form.dataset.form==='upload'?upload(form):save(form));
  };
  const onChange=event=>{if(/** @type {HTMLInputElement} */(event.target).name==='bestaetigung')updateConfirmButton();};
  root.addEventListener('click',onClick);
  root.addEventListener('change',onChange);
  // Tastatur: Pfeiltasten, Pos1 und Ende wechseln Bereiche (ein Reiter in der Tab-Reihenfolge).
  // In der Bestätigung bleibt Tab im Dialog, Escape schließt ohne zu senden.
  const onKeydown=event=>{
    const target=/** @type {HTMLElement} */(event.target);
    const dialog=$('[data-dialog]');
    if(state.dialog&&dialog.contains(target)){
      if(event.key==='Escape'){event.preventDefault();closeDialog();return;}
      if(event.key!=='Tab')return;
      const items=/** @type {HTMLElement[]} */([...dialog.querySelectorAll('button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled])')]);
      if(!items.length)return;
      const first=items[0],last=items[items.length-1];
      if(event.shiftKey&&target===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&target===last){event.preventDefault();first.focus();}
      return;
    }
    if(target.getAttribute?.('role')!=='tab'||!root.contains(target))return;
    const tabs=/** @type {HTMLElement[]} */([...root.querySelectorAll('[role="tab"]')]),index=tabs.indexOf(target);
    const next={ArrowRight:index+1,ArrowLeft:index-1,Home:0,End:tabs.length-1}[event.key];
    if(next===undefined)return;
    event.preventDefault();
    const tab=tabs[(next+tabs.length)%tabs.length];
    tab.focus();selectSection(tab.dataset.section);
  };
  root.addEventListener('submit',onSubmit);
  root.addEventListener('keydown',onKeydown);
  render();
  track(reload());
  return {
    /** Wartet, bis alle laufenden Aktionen fertig sind. */
    async idle(){while(pending.size)await Promise.allSettled([...pending]);},
    open(id){state.section=id;return track(reload());},
    destroy(){state.destroyed=true;root.removeEventListener('click',onClick);root.removeEventListener('change',onChange);root.removeEventListener('submit',onSubmit);root.removeEventListener('keydown',onKeydown);root.innerHTML='';}
  };
}
