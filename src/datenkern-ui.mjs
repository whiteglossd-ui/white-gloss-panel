// Datenkern Etappe 2D: Oberfläche „Webseite & Preise“ im Panel. Eigenständiges Browser-Modul ohne Imports.
// Die Rechte prüft der Server
// (server/datenkern-api.mjs); `role` steuert hier nur, was angezeigt wird. Die Oberfläche sendet nie eine Rolle.
// Regeln: Entwurf → Vorschau → Veröffentlichen (nur Lars), Papierkorb statt Löschen, Protokoll, Fotos nur mit Alt-Text.
// Alle Texte aus der Datenbank werden escaped (auch KI-Entwürfe), nichts wird als HTML ausgeführt.

/**
 * Bereiche der Oberfläche. `tables`: Datenkern-Tabellen des Bereichs. `owner`: nur für den Betreiber sichtbar.
 * `more`: seltener gebraucht, steht für den Betreiber hinter „Mehr“ (App-Aufbau, Lars 23.12.2026).
 */
export const DATENKERN_UI_SECTIONS=Object.freeze([
  {id:'uebersicht',label:'Start'},
  // Etappe 6: Editor nach Lars' Vorlage. Ohne eigene Tabellen: zeigt alle Preise und alle Foto-Plätze aus den Bereichen unten.
  // B-2 (Antigravity, Lars 22.12.2026): Editor strikt nur Betreiber. Der Server lehnt Preise, Foto-Zuordnung und Editor-Bausteine
  // von Mitarbeitern und KI ohnehin ab (Engine); die Oberfläche bietet den Bereich deshalb gar nicht erst an.
  {id:'bearbeiten',label:'Preise',owner:true},
  // Lars, 23.12.2026: Konfigurator wie ein Gutachter. Bausteine mit eigenem Preis, dazu Fragen, Stufen und Ziele.
  {id:'konfigurator',label:'Konfigurator',owner:true},
  {id:'preise',label:'Preisregeln',more:true,tables:['dk_packages','dk_vehicle_classes','dk_price_rules','dk_no_price_rules','dk_bausteine','dk_settings']},
  {id:'leistungen',label:'Leistungen',tables:['dk_services']},
  {id:'faq',label:'Fragen',tables:['dk_faq']},
  {id:'oeffnungszeiten',label:'Zeiten',tables:['dk_opening_hours']},
  {id:'orte',label:'Orte',tables:['dk_places','dk_location_pages']},
  {id:'inhalte',label:'Seiten & Texte',more:true,tables:['dk_contents']},
  {id:'fotos',label:'Mediathek',more:true,tables:['dk_media']},
  {id:'papierkorb',label:'Papierkorb',owner:true,more:true},
  {id:'protokoll',label:'Protokoll',owner:true,more:true}
].map(section=>Object.freeze(section)));

const SCHEMA_TYPES=[['WebPage','Seite (WebPage)'],['Service','Leistung (Service)'],['FAQPage','FAQ-Seite (FAQPage)'],['AutomotiveBusiness','Betrieb (AutomotiveBusiness, nur „/“)']];
/** Gleich BEREICHE, ZIELE und PAKETE in src/konfigurator-bausteine.mjs (Test vergleicht beide). */
export const BAUSTEIN_BEREICHE=[['innen','Innenraum'],['aussen','Außen'],['lack','Lack'],['schutz','Schutz'],['extra','Extras'],['reparatur','Reparaturen'],['partner','Partnerleistungen']];
export const BAUSTEIN_ZIELE=[['alltag','Sauber für den Alltag'],['wie_neu','Wie neu'],['lackglanz','Lack zum Glänzen bringen'],['schutz','Lack schützen'],['leasing','Leasingauto zurückgeben'],['verkauf','Verkauf vorbereiten']];
/** Gleich ANGABEN in src/konfigurator-bausteine.mjs (Test vergleicht). @type {[string,string,[string,string][]][]} */
export const BAUSTEIN_ANGABEN=Object.entries({innen:['Innenraum',{leicht:'leicht',mittel:'mittel',stark:'stark'}],sitze:['Sitzflecken',{leicht:'keine',mittel:'einzelne',stark:'stark'}],
  material:['Sitze aus',{stoff:'Stoff',leder:'Leder',alcantara:'Alcantara'}],tierhaare:['Tierhaare',{keine:'keine',leicht:'wenig',mittel:'viel',stark:'extrem'}],
  geruch:['Geruch',{keine:'keiner',deutlich:'leicht',stark:'stark'}],dachhimmel:['Dachhimmel',{keine:'sauber',leicht:'leicht',flecken:'Flecken',stark:'stark'}],
  aussen:['Außen',{leicht:'leicht',mittel:'mittel',stark:'stark'}],felgen:['Felgen',{leicht:'leicht',mittel:'mittel',stark:'stark'}],
  lack:['Lack',{leicht:'gut erhalten',mittel:'Waschspuren',stark:'stark beansprucht',unsicher:'unsicher'}],versiegelung:['Schutz bisher',{unbekannt:'weiß nicht',keine:'keiner',wachs:'Wachs',keramik:'Keramik'}],
  leasing:['Leasingrückgabe',{nein:'nein',ja:'ja'}],
  sitzart:['Sitze im Zusammenspiel',{stoff_mittel:'Stoff, einzelne Flecken',stoff_stark:'Stoff, stark',leder_mittel:'Leder, leicht abgegriffen',leder_stark:'Leder, stark',alcantara_mittel:'Alcantara, einzelne Flecken',alcantara_stark:'Alcantara, stark'}]}).map(([key,[label,stufen]])=>/** @type {[string,string,[string,string][]]} */([key,/** @type {string} */(label),Object.entries(stufen)]));
const EMPFEHLUNGEN_MAX=6;
/** Gleich PFLICHT: hängen an den Pflichtfragen, der Server lehnt den Papierkorb ab. */
export const BAUSTEIN_PFLICHT=['innenreinigung','aussenwaesche','tierhaare','geruch','dachhimmel'];
export const BAUSTEIN_PAKETE=[['classic','Classic'],['signature','Signature'],['ceramic','Ceramic'],['leasing','Leasing']];
const BAUSTEIN_MATERIAL=[['stoff','Stoff'],['leder','Leder'],['alcantara','Alcantara']];
/** Abhängigkeiten eines Bausteins: eigener Klappbereich im Editor. */
const BAUSTEIN_ABHAENGIG=['braucht','enthalten_in','ausschluss'];
const ABHAENGIG_TEXT={braucht:'Braucht dazu',enthalten_in:'Ist schon enthalten in (kostet dann nichts extra)',ausschluss:'Geht nicht zusammen mit'};
const STAGES=[['mittel','mittel'],['stark','stark']];
/** @param {string} label @param {string} kind @param {Record<string,any>} [extra] */
const F=(label,kind,extra={})=>Object.freeze({label,kind,...extra});
const T=extra=>({public:true,...extra});
// Lars-Regel (23.12.2026): 9 Orte kostenlos, alle anderen nach Entfernung ab Horb. Gespeichert bleibt die Kennung „nach_pruefung“.
const ABHOLUNG_SONST='Preis nach Entfernung ab Horb, kein Festpreis';
/** SEO-Felder (Pflicht bei Leistungen/Ortsseiten, optional bei Inhalten). @param {boolean} optional */
const seo=optional=>{const q=optional?'?':'';return {
  path:F('Pfad (z. B. /keramikversiegelung)','text'+q),seo_title:F('SEO-Titel (15–65 Zeichen)','text'+q,T()),
  seo_description:F('SEO-Beschreibung (50–160 Zeichen)','textarea'+q,T()),canonical_path:F('Canonical-Pfad (optional)','text?'),
  schema_type:F('Schema-Typ','select'+q,{options:SCHEMA_TYPES}),focus_keyword:F('Fokus-Suchbegriff','text'+q),llms_summary:F('Kurzfassung für KI-Suche (optional, ≤ 300)','textarea?',T())};};

/**
 * Felder je Tabelle. kind: text, textarea, select, time, int, euro, bool, list (Kommaliste), zeilen (Liste, eine Zeile je Punkt), auswahl (Häkchen), empfehlungen (Regeln des Ratgebers),
 * json, value; „?“ = optional. `verborgen`: nicht im Formular.
 * `public`: öffentlicher Text, den der Faktenwächter prüft. `labelColumn`: Spalte für die Anzeige. Test gleicht mit DATENKERN_TABLES ab.
 */
export const DATENKERN_UI_FIELDS=Object.freeze({
  dk_packages:{title:'Pakete',labelColumn:'label',fixed:{},columns:{label:F('Name','text'),base_price_eur:F('Grundpreis (€)','euro'),
    lack_surcharge:F('Lack-Aufschlag möglich','bool'),listed_as_from:F('Als „ab“-Preis zeigen','bool'),durations:F('Zeitangabe (seit 23.12.2026 nicht mehr gezeigt)','json?',{verborgen:true})}},
  dk_vehicle_classes:{title:'Fahrzeugklassen',labelColumn:'label',fixed:{},columns:{label:F('Name','text'),factor_percent:F('Größenfaktor in % (leer bei „nur nach Prüfung“)','int?'),
    price_mode:F('Preisart','select',{options:[['price','Preis online'],['inspection','Nur nach Prüfung']]})}},
  dk_price_rules:{title:'Aufschläge & Extras',labelColumn:'label',
    fixed:{kind:F('Art','select',{options:[['extra','Extra'],['aufschlag','Zustands-Aufschlag']]}),rule_key:F('Schlüssel (z. B. innen, tierhaare)','text'),stage:F('Stufe (leer = ohne Stufe)','select',{options:[['','ohne Stufe'],['leicht','leicht'],...STAGES]})},
    columns:{label:F('Name','text'),amount_eur:F('Betrag (€)','euro'),before_factor:F('Vor dem Größenfaktor','bool'),from_price:F('Als „ab“-Preis zeigen','bool'),
      guide_value:F('Nur Richtwert','bool'),only_for:F('Nur für Pakete (Komma, optional)','list?'),included_in:F('Enthalten in Paketen (Komma, optional)','list?'),
      rule_kind:F('Regelart','select',{options:[['extra','Extra'],['aufschlag','Aufschlag'],['schutzwechsel','Schutzwechsel']]})}},
  dk_no_price_rules:{title:'Kein Online-Preis',labelColumn:'id',fixed:{},columns:{vehicle_class_id:F('Fahrzeugklasse','text'),package_id:F('Paket','text'),
    condition_stage:F('Zustand','select',{options:STAGES}),protected:F('Geschützt (Faktenblatt)','bool'),note:F('Notiz (optional)','text?')}},
  dk_bausteine:{title:'Bausteine des Konfigurators',labelColumn:'label',fixed:{},columns:{label:F('Name','text',T()),bereich:F('Bereich','select',{options:BAUSTEIN_BEREICHE}),
    preis_art:F('Woher kommt der Preis?','select',{options:[['eigen','Eigener Preis'],['rest','Ergibt sich aus dem Paketpreis'],['extra','Preis des Extras aus den Preisregeln'],['partner','Ohne eigenen Preis (Partner oder inklusive)']]}),
    preis_eur:F('Eigener Preis (€, sonst leer)','int?'),preis_quelle:F('Paket oder Extra, aus dem der Preis kommt (sonst leer)','text?'),faktor:F('Größenfaktor gilt','bool'),ab:F('Als „ab“-Preis zeigen','bool'),
    richtwert:F('Nur Richtwert','bool'),zustand:F('Zustand bestimmt den Aufschlag','select?',{options:[['innen','Innenraum'],['aussen','Außen'],['lack','Lack']]}),grundlage:F('Gehört zum Grundpreis','bool'),
    braucht:F('Braucht diese Bausteine (Komma)','list'),enthalten_in:F('Schon enthalten in (Komma)','list'),nur_material:F('Nur bei diesem Sitzbezug (kein Haken: immer)','auswahl',{options:BAUSTEIN_MATERIAL}),ausschluss:F('Geht nicht zusammen mit (Komma)','list'),gruppe:F('Gruppe, aus der nur einer geht (optional)','text?'),
    regel_paket:F('Kein-Preis-Regeln von Paket (optional)','text?'),pakete:F('Gehört zum Paketpreis von (nur interner Abgleich)','auswahl',{options:BAUSTEIN_PAKETE}),empfehlungen:F('Ratgeber empfiehlt das','empfehlungen'),
    bestaetigt:F('Preis bestätigt (sonst Vorschlag)','bool'),text:F('Kurzer Satz auf der Karte (10–160)','textarea',T()),tipp:F('Tipp (5–160)','textarea',T()),details:F('Details, eine Zeile je Punkt (höchstens 8)','zeilen',T()),
    media_ids:F('Fotos (Kennungen, Komma)','list')}},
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
    pickup_mode:F('Abholung','select',{options:[['kostenlos','kostenlos'],['nach_pruefung',ABHOLUNG_SONST]]}),postal_codes:F('Postleitzahlen (Komma)','list'),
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
// ---------- Editor „Preise, Texte & Fotos“ (Etappe 6, Aufbau nach Lars' Vorlage, echte Datenkern-Logik) ----------
/** Kennung der Bausteine (dk_contents, Art „baustein“) mit Erklärung und Foto zu einem Preis. Das Preismodell bleibt streng: keine Texte, keine Fotos. */
export const EDITOR_TEXT_PREFIX='preistext:';
/** Tabellen, die der Editor lädt: alle Preise und alle Foto-Plätze der Webseite. */
export const EDITOR_TABLES=Object.freeze(['dk_packages','dk_vehicle_classes','dk_price_rules','dk_bausteine','dk_services','dk_location_pages','dk_contents','dk_media']);
/** Kennungen der Fragen, Stufen und Ziele des Konfigurators (dk_contents). */
const FRAGE_ID=/^konfigurator:(?:frage|option):/,ZIEL_ID=/^konfigurator:ziel:/;
/** Bereiche mit dem Karten-Editor. */
const EDITOR_SECTIONS=['bearbeiten','konfigurator'];
const ZONE_NAMES={innen:'Innenraum',aussen:'Außen',lack:'Lack'};
const flag=value=>value===1||value===true;
const capital=text=>String(text).charAt(0).toUpperCase()+String(text).slice(1);
/** @returns {string[]} */
const mediaIdsOf=value=>{
  if(Array.isArray(value))return value.filter(item=>typeof item==='string');
  try{const list=JSON.parse(String(value??'[]'));return Array.isArray(list)?list.filter(item=>typeof item==='string'):[];}catch{return [];}
};
/** Preis lesbar wie auf der Webseite: „ab 349 €“, „mittel +60 €“, „stark Richtwert 99 €“, „125 %“. Ganze Euro, keine Cent. */
export function editorPricePart(price,value){
  if(price.stage&&!price.plus&&Number(value)===0&&String(value).trim()!=='')return price.stage+' inklusive';
  return price.unit==='%'?`${value} %`:`${price.stage?price.stage+' ':''}${price.guide?'Richtwert ':''}${price.from?'ab ':''}${price.plus?'+':''}${value} €`;
}
/** @typedef {{key:string,area:string,label:string,priceText:string,emptyPrice:string,name:any,prices:any[],text:any,photo:any,members:any[],status:string,felder?:any[],vorschlag?:boolean}} EditorEntry */
/**
 * Bereiche des Editors. Jeder Eintrag nennt seine Zeilen (members): Preise, Bausteine, Inhalte, Fotos. Geändert wird nur über die
 * normalen Datenkern-Wege (Entwurf, Version, Protokoll); veröffentlicht wird nur über „Veröffentlichen“.
 * @param {Record<string,any[]>} rows Zeilen je Tabelle ohne Papierkorb (GET /eintraege/:table)
 * @param {any} published letzte Freigabe (GET /freigabe) oder null; liefert das Originalbild
 * @param {Record<string,number>} [betraege] Beträge der Bausteine, die sich aus einem Paketpreis ergeben (GET /vorschau)
 * @returns {{id:string,section:string,label:string,hint:string,entries:EditorEntry[]}[]}
 */
export function buildEditorAreas(rows,published=null,betraege={}){
  const get=table=>rows?.[table]??[];
  const blocks=new Map(get('dk_contents').filter(row=>row.id.startsWith(EDITOR_TEXT_PREFIX)).map(row=>[row.id,row]));
  /** Foto der veröffentlichten Fassung je Eintrag. Fehlt der Eintrag in der Fassung: kein Originalbild (undefined). */
  const live=new Map();
  for(const [table,list] of [['dk_services',published?.content?.services],['dk_contents',published?.content?.contents],['dk_location_pages',published?.content?.locationPages],
    ['dk_bausteine',published?.bausteine?.map(item=>({id:item.id,mediaIds:item.foto?[item.foto.id]:[]}))]])
    for(const item of list??[])live.set(table+':'+item.id,mediaIdsOf(item.mediaIds)[0]??null);
  const member=(table,row)=>({table,id:row.id,version:row.version,status:row.status});
  const statusOf=list=>list.some(item=>item.status==='entwurf')?'entwurf':list.every(item=>item.status==='aktiv')?'aktiv':list[0]?.status??'entwurf';
  const priced=(area,key,label,list,{table,nameColumn,prices,emptyPrice='',blockId})=>{
    const block=blocks.get(blockId)??null,photos=block?mediaIdsOf(block.media_ids):[];
    const members=[...list.map(row=>member(table,row)),...(block?[member('dk_contents',block)]:[])];
    return {key,area,label,priceText:prices.length?prices.map(price=>editorPricePart(price,price.value)).join(' · '):emptyPrice,emptyPrice,
      name:{value:label,column:nameColumn,targets:nameColumn?list.map(row=>member(table,row)):[]},prices,
      text:{source:'baustein',label:'Erklärung',value:block?.body??'',id:blockId,title:block?.title??null,row:block?member('dk_contents',block):null,column:'body'},
      photo:{value:photos[0]??null,published:live.get('dk_contents:'+blockId),rest:photos.slice(1)},members,status:statusOf(list)};
  };
  const packages=get('dk_packages').map(row=>priced('pakete','dk_packages:'+row.id,row.label,[row],{table:'dk_packages',nameColumn:'label',blockId:EDITOR_TEXT_PREFIX+'paket:'+row.id,
    prices:[{table:'dk_packages',id:row.id,column:'base_price_eur',label:flag(row.listed_as_from)?'Ab-Preis (€)':'Grundpreis (€)',value:row.base_price_eur,unit:'€',from:flag(row.listed_as_from)}]}));
  const classes=get('dk_vehicle_classes').map(row=>priced('fahrzeuge','dk_vehicle_classes:'+row.id,row.label,[row],{table:'dk_vehicle_classes',nameColumn:'label',blockId:EDITOR_TEXT_PREFIX+'klasse:'+row.id,
    prices:row.factor_percent===null?[]:[{table:'dk_vehicle_classes',id:row.id,column:'factor_percent',label:'Größenfaktor (%)',value:row.factor_percent,unit:'%'}],
    emptyPrice:row.factor_percent===null?'Preis nach Prüfung':''}));
  const groups=kind=>{
    /** @type {Map<string,any[]>} */ const byKey=new Map();
    for(const row of get('dk_price_rules').filter(row=>row.kind===kind))byKey.set(row.rule_key,[...(byKey.get(row.rule_key)??[]),row]);
    return [...byKey].map(([ruleKey,list])=>{
      const zone=kind==='aufschlag';
      return priced(zone?'zustand':'extras',`regel:${kind}:${ruleKey}`,zone?(ZONE_NAMES[ruleKey]??ruleKey):list[0].label,list,{table:'dk_price_rules',nameColumn:zone?null:'label',
        blockId:`${EDITOR_TEXT_PREFIX}${kind}:${ruleKey}`,
        prices:list.map(row=>({table:'dk_price_rules',id:row.id,column:'amount_eur',value:row.amount_eur,unit:'€',stage:row.stage,plus:zone,from:flag(row.from_price),guide:flag(row.guide_value),
          label:(row.stage?capital(row.stage)+': ':'')+(zone?'Aufschlag (€)':flag(row.from_price)?'ab (€)':flag(row.guide_value)?'Richtwert (€)':'Preis (€)')}))});
    });
  };
  const content=(area,table,row,nameColumn,textColumn,textLabel)=>{
    const photos=mediaIdsOf(row.media_ids);
    return {key:table+':'+row.id,area,label:row[nameColumn],priceText:'',emptyPrice:'',name:{value:row[nameColumn],column:nameColumn,targets:[member(table,row)]},prices:[],
      text:{source:'spalte',label:textLabel,value:row[textColumn]??'',column:textColumn,row:member(table,row)},
      photo:{value:photos[0]??null,published:live.get(table+':'+row.id),rest:photos.slice(1),seite:table!=='dk_contents'||row.kind==='seite'},members:[member(table,row)],status:row.status};
  };
  // Baustein des Konfigurators: Der Preis steht genau einmal. Eigener Preis hier, Extra bei seiner Preisregel, Rest im Paketpreis.
  const packageName=id=>get('dk_packages').find(row=>row.id===id)?.label??id;
  const bausteinRows=get('dk_bausteine'),bausteinName=id=>bausteinRows.find(row=>row.id===id)?.label??id;
  /** Bausteine zum Ankreuzen. Ein Verweis auf einen Baustein im Papierkorb bleibt sichtbar, damit Speichern ihn nicht still entfernt. */
  const andere=(row,value)=>[...new Set([...bausteinRows.filter(item=>item.id!==row.id&&item.bereich!=='partner').map(item=>item.id),...value])].map(id=>[id,bausteinName(id)]);
  const gruppen=[...new Set(bausteinRows.map(row=>row.gruppe).filter(Boolean))].map(gruppe=>[gruppe,bausteinRows.filter(row=>row.gruppe===gruppe).map(row=>row.label).join(' / ')]);
  const baustein=row=>{
    const inklusive=row.preis_art==='partner'&&row.bereich!=='partner',ohneSumme=['reparatur','partner'].includes(row.bereich);
    const rules=row.preis_art==='extra'?get('dk_price_rules').filter(rule=>rule.kind==='extra'&&rule.rule_key===row.preis_quelle):[];
    const prices=row.preis_art==='eigen'?[{table:'dk_bausteine',id:row.id,column:'preis_eur',label:flag(row.ab)?'Ab-Preis (€)':'Preis (€)',value:row.preis_eur,unit:'€',from:flag(row.ab),guide:flag(row.richtwert)&&!flag(row.ab)}]
      :rules.map(rule=>({table:'dk_price_rules',id:rule.id,column:'amount_eur',value:rule.amount_eur,unit:'€',stage:rule.stage,plus:false,from:flag(rule.from_price),guide:flag(rule.guide_value),label:(rule.stage?capital(rule.stage)+': ':'')+'Preis (€)'}));
    const betrag=betraege[row.id],emptyPrice=row.preis_art==='rest'?(betrag===undefined?'':betrag+' €'):inklusive?'inklusive':row.preis_art==='partner'?'Preis vom Partner':'Extra ohne Preis';
    const photos=mediaIdsOf(row.media_ids),spec=DATENKERN_UI_FIELDS.dk_bausteine.columns;
    return {key:'dk_bausteine:'+row.id,area:'bs-'+row.bereich,label:row.label,priceText:prices.length?prices.map(price=>editorPricePart(price,price.value)).join(' · '):emptyPrice,emptyPrice,
      priceHint:row.preis_art==='rest'?`Der Betrag ergibt sich aus dem Paketpreis von ${packageName(row.preis_quelle)} minus den übrigen Bausteinen. Ändern: Paketpreis unter „Preise“ oder einen der anderen Bausteine.`
        :inklusive?`Kostet nie extra: steckt in ${pathsOf(row.braucht).map(id=>'„'+bausteinName(id)+'“').join(' und ')}. Mit dem Auto wächst dort auch dieser Anteil.`
        :row.preis_art==='partner'?'Partnerleistungen stehen ohne Preis in der Liste und zählen nie in die Summe.':row.bereich==='reparatur'?'Reparaturen sind ein Richtwert nach Prüfung und zählen nie in die Summe.'
        :flag(row.faktor)?'Betrag für Kompaktklasse. Größere Autos rechnet der Größenfaktor.':'',
      name:{value:row.label,column:'label',targets:[member('dk_bausteine',row)]},prices,vorschlag:!flag(row.bestaetigt)&&row.preis_art!=='partner',papierkorb:BAUSTEIN_PFLICHT.includes(row.id)?null:member('dk_bausteine',row),
      text:{source:'spalte',label:'Kurzer Satz auf der Karte (10–160 Zeichen)',value:row.text??'',column:'text',row:member('dk_bausteine',row)},
      felder:[...['tipp','details',...(ohneSumme?[]:['empfehlungen']),...(['eigen','extra'].includes(row.preis_art)?['ab',...(ohneSumme?[]:['faktor'])]:[]),...(row.preis_art==='partner'?[]:['bestaetigt'])].map(column=>({column,field:spec[column]})),
        ...(ohneSumme?[]:[...BAUSTEIN_ABHAENGIG.map(column=>({column,abhaengig:true,field:F(ABHAENGIG_TEXT[column],'auswahl',{options:andere(row,pathsOf(row[column]))})})),
          {column:'nur_material',abhaengig:true,field:spec.nur_material},{column:'gruppe',abhaengig:true,field:F('Nur einer aus dieser Gruppe ist wählbar','select?',{options:gruppen})}])]
        .map(item=>({...item,value:row[item.column],row:member('dk_bausteine',row)})),
      photo:{value:photos[0]??null,published:live.get('dk_bausteine:'+row.id),rest:photos.slice(1)},members:[member('dk_bausteine',row),...rules.map(rule=>member('dk_price_rules',rule))],status:row.status};
  };
  const bausteine=get('dk_bausteine').map(baustein),imBaustein=new Set(get('dk_bausteine').filter(row=>row.preis_art==='extra').map(row=>row.preis_quelle));
  // Titel der Fragen und Stufen stehen fest auf der Webseite, weil die Rechnung daran hängt. Änderbar sind Satz und Foto.
  const frage=(area,row)=>{const entry=content(area,'dk_contents',row,'title','body','Erklärungssatz');entry.name.targets=[];return entry;};
  const media=get('dk_media').map(row=>({key:'dk_media:'+row.id,area:'fotos',label:row.file_name,priceText:'',emptyPrice:'',
    name:{value:row.file_name,column:'file_name',targets:[member('dk_media',row)]},prices:[],
    text:{source:'spalte',label:'Bildunterschrift (optional)',value:row.caption??'',column:'caption',row:member('dk_media',row),optional:true},
    photo:{value:row.id,published:undefined,rest:[],fixed:true},members:[member('dk_media',row)],status:row.status}));
  /** @type {{id:string,section?:string,label:string,hint:string,entries:EditorEntry[]}[]} */
  const areas=[
    {id:'pakete',label:'Pakete',hint:'Grundpreise inkl. 19 % MwSt. Erklärung und Foto gehören zur Paketkarte.',entries:packages},
    {id:'fahrzeuge',label:'Fahrzeugklassen',hint:'Größenfaktor in Prozent. Luxus und Oldtimer: Preis nach Prüfung.',entries:classes},
    {id:'zustand',label:'Zustand & Aufschläge',hint:'Aufschläge je Zustand. Faktor und Rundung rechnet die Preis-Engine V10.',entries:groups('aufschlag')},
    {id:'extras',label:'Extras',hint:'Zusatzleistungen, die kein Baustein im Konfigurator sind. Alle anderen stehen unter „Konfigurator“.',entries:groups('extra').filter(entry=>!imBaustein.has(entry.key.split(':').pop()))},
    {id:'leistungen',label:'Leistungen',hint:'Leistungsseiten der Webseite.',entries:get('dk_services').map(row=>content('leistungen','dk_services',row,'label','summary','Kurztext'))},
    {id:'orte',label:'Ortsseiten',hint:'Seiten je Ort.',entries:get('dk_location_pages').map(row=>content('orte','dk_location_pages',row,'name','intro','Einleitung'))},
    {id:'inhalte',label:'Seiten & Textbausteine',hint:'Seiten und Bausteine wie der Slogan.',
      entries:get('dk_contents').filter(row=>!row.id.startsWith(EDITOR_TEXT_PREFIX)&&!FRAGE_ID.test(row.id)&&!ZIEL_ID.test(row.id)).map(row=>content('inhalte','dk_contents',row,'title','body','Text'))},
    {id:'fotos',label:'Mediathek',hint:'Alle Fotos der Webseite. Neue Fotos lädt nur Lars hoch.',entries:media},
    ...BAUSTEIN_BEREICHE.map(([id,label])=>({id:'bs-'+id,section:'konfigurator',label,hint:id==='partner'?'Ohne Preis, nie in der Summe.':id==='reparatur'?'Richtwerte nach Prüfung, nie in der Summe.':'Jede Zeile ist eine Karte im Konfigurator.',
      entries:bausteine.filter(entry=>entry.area==='bs-'+id)})),
    {id:'fragen',section:'konfigurator',label:'Fragen zum Auto',hint:'Erklärungssatz und Beispielfoto je Frage und Stufe.',entries:get('dk_contents').filter(row=>FRAGE_ID.test(row.id)).map(row=>frage('fragen',row))},
    {id:'ziele',section:'konfigurator',label:'Ziele',hint:'Was möchte der Kunde erreichen? Was der Ratgeber dazu empfiehlt und warum, stellst du am Baustein ein.',entries:get('dk_contents').filter(row=>ZIEL_ID.test(row.id)).map(row=>frage('ziele',row))}
  ];
  return areas.map(area=>Object.freeze({section:'bearbeiten',...area}));
}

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
    /** Bild für die Vorschau im Panel (angemeldet, GET /medien/:id). Kennungen sind schon pfadsicher (a–z, 0–9, „:“, „_“, „-“). */
    mediaUrl:(/** @type {string} */id)=>base+'/medien/'+id,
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
  ['Pakete',p=>p?.priceModel?.packages&&Object.fromEntries(Object.entries(p.priceModel.packages).map(([key,{durations:_ohne,...item}])=>[key,item])),true],['Fahrzeugklassen',p=>p?.priceModel?.vehicleClasses,true],['Aufschläge',p=>p?.priceModel?.surcharges,true],
  ['Extras',p=>p?.priceModel?.extras,true],['Bausteine',p=>p?.bausteine,true],['Kein Online-Preis',p=>p?.priceModel?.noPriceRules,true],
  ['Preis-Einstellungen',p=>p?.priceModel&&{version:p.priceModel.version,maxAmountGroups:p.priceModel.maxAmountGroups},true],
  ['Orte',p=>p?.pickup?.places,true],['Abholregeln',p=>p?.pickup&&{minInteriorOrderEur:p.pickup.minInteriorOrderEur,otherwise:p.pickup.otherwise},true],
  ['Leistungen',p=>p?.content?.services,false],['Inhalte',p=>p?.content?.contents,false],['FAQ',p=>p?.content?.faq,false],
  ['Öffnungszeiten',p=>p?.content?.openingHours&&[...(p.content.openingHours.week??[]),...(p.content.openingHours.specialDays??[])],true],
  ['Ortsseiten',p=>p?.content?.locationPages,false],['Fotos',p=>p?.content?.media,false]
];
const FIELD_LABELS={label:'Bezeichnung',name:'Name',basePriceEur:'Grundpreis (€)',lackSurcharge:'Lackaufschlag',listedAsFrom:'Ab-Preis',
  factorPercent:'Faktor (%)',priceMode:'Preisart',mittel:'mittel (€)',stark:'stark (€)',stages:'Stufen (€)',guideStages:'Richtwert-Stufen',fromStages:'Ab-Stufen',
  priceEur:'Preis (€)',from:'Ab-Preis',onlyFor:'nur für',includedIn:'enthalten in',kind:'Art',vehicleClass:'Fahrzeugklasse',package:'Paket',conditionStage:'Zustand',
  version:'Version',maxAmountGroups:'Höchstbetrag-Gruppen',pickupMode:'Abholung',postalCodes:'PLZ',aliases:'Schreibweisen (kostenlos)',unconfirmedAliases:'Teilorte (nach Prüfung)',
  minInteriorOrderEur:'Mindestwert innen (€)',otherwise:'Alle anderen Orte',closed:'Geschlossen',opens:'Öffnet',closes:'Schließt',phoneReachable:'Telefonisch erreichbar',note:'Hinweis',
  question:'Frage',answer:'Antwort',title:'Titel',body:'Text',summary:'Kurztext',altText:'Alt-Text',caption:'Bildunterschrift',
  bereich:'Bereich',preisArt:'Preisart',preisEur:'Preis (€)',preisQuelle:'Preis aus',faktor:'Größenfaktor',ab:'Ab-Preis',richtwert:'Richtwert',zustand:'Zustand',grundlage:'Grundpreis',braucht:'braucht',enthaltenIn:'enthalten in',
  ausschluss:'nicht zusammen mit',gruppe:'Gruppe',regelPaket:'Kein-Preis-Regel',pakete:'Paket-Abgleich',empfehlungen:'Empfehlungen',weil:'Begründung',status:'Preis-Stand',text:'Text',tipp:'Tipp',details:'Details',foto:'Foto'};
const HIDDEN_FIELDS=new Set(['id','day','date']);
const keyOf=item=>item?.id??item?.day??item?.date??(item?.vehicleClass?[item.vehicleClass,item.package,item.conditionStage].join(':'):JSON.stringify(item));
const nameOf=(item,key)=>String(item?.label??item?.name??item?.question??item?.title??item?.fileName??(item?.vehicleClass?[item.vehicleClass,item.package,item.conditionStage].join(' · '):item!==null&&typeof item==='object'?key:FIELD_LABELS[key]??key));
/** Wert lesbar: ja/nein, — für leer, Listen mit Komma, Objekte als „Schlüssel: Wert“. @returns {string} */
const show=value=>value===null||value===undefined?'—':value==='nach_pruefung'?ABHOLUNG_SONST:value===true?'ja':value===false?'nein':Array.isArray(value)?(value.length?value.map(show).join(', '):'—')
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
 * wieWebseite: Kennungen je Bereich, die genau dem heutigen Webseitentext entsprechen. Ob sie neu dabei sind oder fehlen, ändert
 * auf der Webseite nichts, deshalb stehen sie nicht im Unterschied.
 * @param {any} before @param {any} after @param {Record<string,string[]>} [wieWebseite]
 * @returns {{label:string,critical:boolean,added:number,changed:number,removed:number,text:string,items:{key:string,name:string,kind:string,fields:{field:string,label:string,before:string,after:string}[]}[]}[]}
 */
export function releaseDiff(before,after,wieWebseite={}){
  const result=[];
  for(const [label,pick,critical] of DIFF_PARTS){
    const a=entries(pick(before)),b=entries(pick(after));
    for(const key of wieWebseite?.[label]??[])if(a.has(key)!==b.has(key)){a.delete(key);b.delete(key);}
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
    case 'list':case 'zeilen':case 'auswahl':case 'empfehlungen':case 'json':case 'value':return typeof value==='string'?JSON.parse(value):value;
    default:return value;
  }
}
/** Wert für das Eingabefeld. */
function toInput(kind,value){
  if(value===null||value===undefined)return '';
  switch(baseKind(kind)){
    case 'list':return Array.isArray(value)?value.join(', '):'';
    case 'zeilen':return Array.isArray(value)?value.join('\n'):'';
    case 'json':case 'value':return JSON.stringify(value,null,1);
    case 'bool':return value?'1':'0';
    default:return String(value);
  }
}
/** Liest ein Feld aus dem Formular. Fehler = Meldung für den Nutzer. */
function readField(form,name,field){
  if(baseKind(field.kind)==='empfehlungen'){
    // Leere Begründung = Regel entfernt. Der Server prüft Ziele, Zustände und Text noch einmal.
    const an=name=>Boolean(form.elements.namedItem(name)?.checked);
    return Array.from({length:EMPFEHLUNGEN_MAX},(_leer,index)=>{
      const vor=name+'-'+index+'-',weil=form.elements.namedItem(vor+'weil');
      return weil&&weil.value.trim()?{ziele:BAUSTEIN_ZIELE.map(([key])=>key).filter(key=>an(vor+'ziel-'+key)),zustand:BAUSTEIN_ANGABEN.flatMap(([key,,stufen])=>stufen.map(([stufe])=>key+':'+stufe)).filter(key=>an(vor+'zustand-'+key)),weil:weil.value.trim()}:null;
    }).filter(Boolean);
  }
  if(baseKind(field.kind)==='auswahl')return field.options.map(([value])=>value).filter(value=>form.elements.namedItem(name+'-'+value)?.checked);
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
    case 'zeilen':return raw.split('\n').map(item=>item.trim()).filter(Boolean);
    case 'list':return raw.split(',').map(item=>item.trim()).filter(Boolean);
    case 'json':case 'value':
      try{return JSON.parse(raw);}catch{throw new Error('„'+field.label+'“: ungültiges JSON.');}
    case 'text':case 'textarea':case 'time':return element.value;
    default:return raw;
  }
}

/** Regel in einem Satz, zum Beispiel „Ziel Wie neu oder Lackglanz, und Lack: stark“. */
export function empfehlungText({ziele,zustand}){
  const ziel=ziele.map(key=>BAUSTEIN_ZIELE.find(([id])=>id===key)?.[1]??key).join(' oder ');
  const angaben=zustand.map(item=>{const [key,stufe]=item.split(':'),feld=BAUSTEIN_ANGABEN.find(([id])=>id===key);return feld?`${feld[1]} ${feld[2].find(([id])=>id===stufe)?.[1]??stufe}`:item;}).join(' oder ');
  return [ziel?`Ziel ${ziel}`:'',angaben].filter(Boolean).join(', dazu ')||'Immer';
}
function empfehlungenHTML(name,field,regeln,disabled){
  const haken=(id,label,an)=>`<label class="check dk-check-field"><input type="checkbox" name="${esc(id)}"${an?' checked':''}${disabled}> ${esc(label)}</label>`;
  const block=(regel,index)=>{
    const vor=`${name}-${index}-`,neu=!regel;
    return `<details class="dk-regel"${neu?'':' data-regel'}><summary>${neu?'＋ Weitere Empfehlung':`<b>${esc(empfehlungText(regel))}</b><span>Empfohlen, weil ${esc(regel.weil)}.</span>`}</summary><div class="dk-regel-body">
      <label class="dk-field"><span>Begründung: „Empfohlen, weil …“</span><input name="${esc(vor)}weil" value="${esc(regel?.weil??'')}" maxlength="160" placeholder="z. B. dein Lack Waschspuren zeigt"${disabled}></label>
      <fieldset class="dk-auswahl"><legend>Bei welchem Ziel? Kein Haken heißt: bei jedem.</legend><div>${BAUSTEIN_ZIELE.map(([key,label])=>haken(`${vor}ziel-${key}`,label,regel?.ziele.includes(key))).join('')}</div></fieldset>
      <fieldset class="dk-auswahl"><legend>Bei welchem Zustand? Ein Treffer genügt, kein Haken heißt: egal.</legend>${BAUSTEIN_ANGABEN.map(([key,label,stufen])=>`<div class="dk-angabe"><span>${esc(label)}</span><div>${stufen.map(([stufe,text])=>haken(`${vor}zustand-${key}:${stufe}`,text,regel?.zustand.includes(key+':'+stufe))).join('')}</div></div>`).join('')}</fieldset>
      ${neu?'':'<p class="hint">Begründung leeren und speichern entfernt diese Empfehlung.</p>'}</div></details>`;
  };
  return `<div class="dk-regeln"><h4>${esc(field.label)}</h4>${regeln.length?'<p class="hint">Es gilt die erste Regel, die passt.</p>':'<p class="hint">Der Ratgeber empfiehlt diesen Baustein noch nicht. Der Kunde kann ihn trotzdem wählen.</p>'}${regeln.map(block).join('')}${disabled||regeln.length>=EMPFEHLUNGEN_MAX?'':block(null,regeln.length)}</div>`;
}
/** @param {string} name @param {any} field @param {any} value @param {{readonly?:boolean}} [options] */
function fieldHTML(name,field,value,{readonly=false}={}){
  const kind=baseKind(field.kind),optional=field.kind.endsWith('?');
  const id='dk-field-'+name;
  const disabled=readonly?' disabled':'';
  if(kind==='empfehlungen')return empfehlungenHTML(name,field,value??[],disabled);
  if(kind==='auswahl')return `<fieldset class="dk-auswahl"><legend>${esc(field.label)}</legend><div>${field.options.map(([v,l])=>`<label class="check dk-check-field"><input type="checkbox" name="${esc(name+'-'+v)}"${(value??[]).includes(v)?' checked':''}${disabled}> ${esc(l)}</label>`).join('')}</div></fieldset>`;
  if(kind==='bool'&&!optional)return `<label class="check dk-check-field"><input type="checkbox" name="${esc(name)}"${value?' checked':''}${disabled}> ${esc(field.label)}</label>`;
  let control;
  if(kind==='bool')control=`<select name="${esc(name)}" id="${id}"${disabled}>${[['','keine Angabe'],['1','ja'],['0','nein']].map(([v,l])=>`<option value="${v}"${toInput('bool?',value)===v&&value!==null||(v===''&&value===null)?' selected':''}>${l}</option>`).join('')}</select>`;
  else if(kind==='select')control=`<select name="${esc(name)}" id="${id}"${disabled}>${optional?'<option value="">–</option>':''}${field.options.map(([v,l])=>`<option value="${esc(v)}"${String(value??'')===v?' selected':''}>${esc(l)}</option>`).join('')}</select>`;
  else if(['textarea','zeilen','json','value'].includes(kind))control=`<textarea name="${esc(name)}" id="${id}" rows="${kind==='textarea'||kind==='zeilen'?4:3}"${disabled}>${esc(toInput(field.kind,value))}</textarea>`;
  else{
    const type=kind==='time'?'time':kind==='int'||kind==='euro'?'number':'text';
    const extra=type==='number'?' step="1" inputmode="numeric"':'';
    control=`<input type="${type}" name="${esc(name)}" id="${id}" value="${esc(toInput(field.kind,value))}"${extra}${disabled}>`;
  }
  return `<label class="dk-field" for="${id}"><span>${esc(field.label)}</span>${control}</label>`;
}

/** Was die Webseite aus einem Bereich übernimmt und was nicht. Ehrlich an der Stelle, an der Lars es wissen muss. */
const PLATZHALTER_HINT='Preise schreibst du als {preis:classic}, {preis:signature}, {preis:ceramic} oder {preis:leasing}. Die Webseite setzt den aktuellen Preis ein.';
const FEST='Eine ganz neue Adresse muss erst auf der Webseite angelegt werden.';
const TABLE_HINTS={dk_services:`Texte der Leistungsseiten. ${PLATZHALTER_HINT} ${FEST}`,dk_location_pages:`Texte der Ortsseiten. ${FEST}`,dk_contents:`Überschrift, Einleitung und Google-Texte der Seiten. ${PLATZHALTER_HINT} ${FEST}`,
  dk_faq:'Geänderte und neue Fragen erscheinen nach dem Veröffentlichen auf den angegebenen Seiten.'};
/** Fest in die Webseite eingebaut: Der Papierkorb im Panel nimmt den Eintrag dort nicht weg. */
const isBuiltIn=(table,id)=>['dk_services','dk_location_pages'].includes(table)||(table==='dk_contents'&&!/^(?:preistext:|konfigurator)/.test(id))||(table==='dk_faq'&&id.startsWith('web-'));
/** @returns {string[]} */
const pathsOf=value=>{try{const list=typeof value==='string'?JSON.parse(value):value;return Array.isArray(list)?list:[];}catch{return [];}};
const PAGE_NAMES={'':'Ohne Seite','/':'Startseite','/faq':'Häufige Fragen','/b2b':'Geschäftskunden','/dellen-druecken':'Dellen drücken','/leistungen/leasingrueckgabe':'Leasingrückgabe',
  '/freudenstadt-lossburg':'Freudenstadt und Loßburg','/preise':'Preise','/smart-repair':'Smart Repair'};
/** Seiten zuerst: Sie sind der Normalfall, die vielen kleinen Texte des Konfigurators stehen dahinter. */
const CONTENT_GROUPS=['Seiten der Webseite','Texte im Preis-Konfigurator','Karten der Pakete und Extras','Weitere Texte'];
const contentRank=row=>/^konfigurator/.test(row.id)?1:row.id.startsWith(EDITOR_TEXT_PREFIX)?2:row.kind==='seite'?0:3;
const pageName=pfad=>CONTENT_GROUPS.includes(pfad)?pfad:PAGE_NAMES[pfad]??capital(pfad.split('/').pop().replace(/-/g,' ')||pfad);

/** Felder, die im Formular stehen. */
const sichtbar=spec=>Object.entries(spec.columns).filter(([,field])=>!field.verborgen);
const rowLabel=(table,row)=>String(row[DATENKERN_UI_FIELDS[table].labelColumn]??row.id);
/** Kurze Zusammenfassung je Eintrag (Liste). */
/** @param {unknown} text @param {any[]} pakete */
// In der Liste steht der heutige Preis statt des Platzhalters. Beim Bearbeiten bleibt der Platzhalter sichtbar.
const mitPreisen=(text,pakete)=>String(text??'').replace(/\{preis:([a-z]+)\}/g,(marke,id)=>{
  const paket=pakete.find(row=>row.id===id);
  return paket?`${paket.base_price_eur} €`:marke;
});
function rowSummary(table,row,pakete=[]){
  const json=value=>{try{return JSON.parse(value);}catch{return null;}};
  switch(table){
    case 'dk_packages':return `${row.base_price_eur} €${row.listed_as_from?' (ab)':''}`;
    case 'dk_vehicle_classes':return row.price_mode==='inspection'?'nur nach Prüfung':`Faktor ${row.factor_percent} %`;
    case 'dk_price_rules':return `${row.kind==='aufschlag'?'Aufschlag':'Extra'} · ${row.rule_key}${row.stage?' · '+row.stage:''} · ${row.amount_eur} €${row.guide_value?' (Richtwert)':''}`;
    case 'dk_bausteine':return `${BAUSTEIN_BEREICHE.find(([id])=>id===row.bereich)?.[1]??row.bereich} · ${row.preis_art==='eigen'?(row.ab?'ab ':'')+row.preis_eur+' €':row.preis_art==='partner'?(row.bereich==='partner'?'Partner':'inklusive'):'Preis aus '+row.preis_quelle}${row.bestaetigt||row.preis_art==='partner'?'':' · Vorschlag'}`;
    case 'dk_no_price_rules':return `${row.vehicle_class_id} · ${row.package_id} · ${row.condition_stage}${row.protected?' · geschützt':''}`;
    case 'dk_settings':return json(row.value)==='nach_pruefung'?ABHOLUNG_SONST:short(row.value,60);
    case 'dk_places':return `${row.pickup_mode==='kostenlos'?'kostenlos':ABHOLUNG_SONST} · ${(json(row.postal_codes)??[]).join(', ')}`;
    case 'dk_opening_hours':return row.closed?`geschlossen${row.phone_reachable===1?' · telefonisch erreichbar':''}`:`${row.opens}–${row.closes}${row.phone_reachable===1?' · telefonisch erreichbar':''}`;
    case 'dk_faq':return short(mitPreisen(row.answer,pakete));
    case 'dk_contents':return short(mitPreisen(row.body,pakete));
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
  const state={section:'uebersicht',more:false,previewOpen:false,gate:null,release:null,releases:[],deviations:[],ready:null,draft:null,preview:'vorschau',rows:{},creating:null,editing:null,history:null,trash:[],log:[],dialog:null,status:'',destroyed:false,
    betraege:{},editor:{open:new Set(),neu:false,entry:null,foto:undefined,values:null,picker:false,verlauf:null,error:''},suche:{},gruppen:new Set()};
  root.innerHTML=`<section class="dk-ui" data-role="${owner?'betreiber':'mitarbeiter'}" aria-labelledby="dk-title">
    <header class="dk-head"><h2 id="dk-title">Webseite &amp; Preise</h2>
      <p class="hint">Ändern, ansehen, veröffentlichen. Vorher sieht niemand etwas davon.${owner?'':' Nur ansehen: Ändern, Veröffentlichen und Rückgängig macht nur Lars.'}</p></header>
    <div class="notice blue dk-gate" data-gate role="note"></div>
    <div class="dk-nav"><nav class="tabs dk-tabs" role="tablist" aria-label="Bereiche Webseite &amp; Preise">${sections.map(section=>`<button type="button" role="tab" data-section="${section.id}" aria-controls="dk-panel" aria-selected="false" tabindex="-1">${esc(section.label)}</button>`).join('')}</nav>${owner?'<button type="button" class="dk-mehr" data-action="mehr" aria-expanded="false">Mehr</button>':''}</div>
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
      ?`<div><strong>Mit der Webseite verbunden</strong><p>Was du veröffentlichst, erscheint dort.</p></div>`
      :`<div><strong>V10-Gate zu: Nichts aus dem Datenkern wirkt live.</strong><p>${esc(gate.reason)}</p></div>`):'<div><strong>Live-Stand wird geprüft …</strong></div>';
  }
  /** Seltene Bereiche stehen hinter „Mehr“. Ist einer davon offen, bleibt die Reihe aufgeklappt. */
  const isMore=id=>owner&&DATENKERN_UI_SECTIONS.find(section=>section.id===id)?.more===true;
  function renderTabs(){
    const open=state.more||isMore(state.section),more=$('.dk-mehr');
    if(more){more.setAttribute('aria-expanded',String(open));more.textContent=open?'Weniger':'Mehr';more.hidden=isMore(state.section);}
    for(const button of root.querySelectorAll('[data-section]')){
      const active=/** @type {HTMLElement} */(button).dataset.section===state.section;
      button.setAttribute('aria-selected',String(active));button.setAttribute('tabindex',active?'0':'-1');button.classList.toggle('active',active);
      /** @type {HTMLElement} */(button).hidden=!open&&isMore(/** @type {HTMLElement} */(button).dataset.section);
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
    const changes=releaseDiff(latest,state.ready,state.ready?.wieWebseite);
    const drafts=releaseDiff(state.ready,state.draft);
    const since=latest?`Zuletzt veröffentlicht: Freigabe ${latest.revision} · ${esc(when(latest.publishedAt))}${latest.revertsTo?` · stellt Freigabe ${latest.revertsTo} wieder her`:''}`:'Noch keine Freigabe.';
    const statusCard=`<section class="card dk-card dk-start"><div class="card-title"><h3>${changes.length?'Noch nicht veröffentlicht':'Alles veröffentlicht'}</h3></div>
      <ul class="dk-diff" data-diff>${changes.length?changes.map(item=>`<li>${esc(item.text)}</li>`).join(''):`<li>${latest?`Keine Änderung seit Freigabe ${latest.revision}.`:'Noch nichts freigabefähig.'}</li>`}</ul>
      ${owner?deviationsHTML(state.deviations):''}
      ${drafts.length?`<p class="dk-drafts"><strong>Entwürfe (werden nicht veröffentlicht):</strong> ${esc(drafts.map(item=>item.text).join(' · '))}</p>`:''}
      ${owner?`<div class="actions"><button type="button" class="primary" data-action="veroeffentlichen-vorbereiten">Veröffentlichen …</button></div>`:'<p class="hint">Veröffentlichen und Rückgängig macht nur Lars.</p>'}
      <p class="hint">${since}${latest?.note?' · '+esc(latest.note):''}</p></section>`;
    const releases=owner&&state.releases.length?`<details class="card dk-card dk-klapp"><summary>Frühere Freigaben</summary><ol class="dk-list" data-releases>${state.releases.map((item,index)=>`<li class="dk-row"><div class="dk-row-main"><strong>Freigabe ${item.revision}</strong><span class="dk-meta">${esc(when(item.published_at))}${item.reverts_to?` · stellt Freigabe ${item.reverts_to} wieder her`:''}${item.note?' · '+esc(item.note):''}</span></div>${index>0?`<div class="dk-row-actions"><button type="button" class="smallbtn" data-action="rueckgaengig-vorbereiten" data-revision="${item.revision}">Auf diesen Stand zurück …</button></div>`:''}</li>`).join('')}</ol></details>`:'';
    return `${statusCard}${owner?tilesHTML():''}${previewHTML()}${releases}`;
  }
  /** Kacheln: Was willst du ändern? Jede führt genau an die Stelle und zeigt den heutigen Stand. */
  function tilesHTML(){
    const data=state.draft??{},content=data.content??{},packages=Object.values(data.priceModel?.packages??{}),week=content.openingHours?.week??[],open=week.filter(day=>!day.closed);
    const count=(list,one,many)=>{const n=(list??[]).length;return n===0?'Noch leer':n===1?`1 ${one}`:`${n} ${many}`;};
    const pages=(content.contents??[]).filter(item=>!item.id.startsWith(EDITOR_TEXT_PREFIX)&&!FRAGE_ID.test(item.id)&&!ZIEL_ID.test(item.id));
    const same=open.length>0&&open.every(day=>day.opens===open[0].opens&&day.closes===open[0].closes);
    /** @type {[string,string,string,string][]} */ const tiles=[
      ['bearbeiten','pakete','Preise & Pakete',packages.map(item=>`${item.label} ${item.basePriceEur} €`).join(' · ')],
      ['konfigurator','','Konfigurator',data.bausteine?`${data.bausteine.length} Bausteine, Fragen und Ziele`:'Bausteine, Fragen und Ziele'],
      ['','','Fotos','Jedes Bild der Webseite tauschen'],
      ['leistungen','','Leistungen',count(content.services,'Leistung','Leistungen')],
      ['faq','','Fragen & Antworten',count(content.faq,'Frage','Fragen')],
      ['oeffnungszeiten','','Öffnungszeiten',open.length===0?'Geschlossen':same?`${open.length} Tage, ${open[0].opens}–${open[0].closes}`:`${open.length} Tage geöffnet`],
      ['orte','','Orte & Abholung',count(Object.values(data.pickup?.places??{}),'Ort','Orte')],
      ['inhalte','','Seiten & Texte',count(pages,'Text','Texte')]];
    return `<section class="dk-kacheln" aria-labelledby="dk-kacheln-titel"><h3 id="dk-kacheln-titel">Was willst du ändern?</h3><div>${tiles.map(([id,area,label,hint])=>{
      const text=`<strong>${esc(label)}</strong><span>${esc(hint)}</span>`;
      return id?`<button type="button" class="dk-kachel" data-action="bereich" data-id="${id}"${area?` data-area-id="${area}"`:''}>${text}</button>`:`<a class="dk-kachel" href="/#website">${text}</a>`;}).join('')}</div></section>`;
  }
  /** Preis eines Bausteins in der Vorschau (Kompaktklasse, guter Zustand). */
  function bausteinPreisText(item,data){
    if(item.preisArt==='partner')return 'Preis vom Partner';
    if(item.preisArt==='inklusive')return 'inklusive';
    const extra=item.preisArt==='extra'?data.priceModel.extras[item.preisQuelle]:null;
    const eur=extra?extra.priceEur??Math.min(...Object.values(extra.stages).filter(value=>value>0)):data.bausteinBetraege?.[item.id]??item.preisEur;
    return `${item.ab||extra?.from||extra?.stages?'ab ':''}${eur??'–'} €${item.richtwert?' (Richtwert)':''}`;
  }
  function previewHTML(){
    const data=state.preview==='freigabe'?state.ready:state.draft;
    if(!data)return '';
    const packages=Object.values(data.priceModel?.packages??{}).map(item=>`<li><span>${esc(item.label)}</span><strong>${item.listedAsFrom?'ab ':''}${esc(item.basePriceEur)} €</strong></li>`).join('');
    const hours=(data.content?.openingHours?.week??[]).map(day=>`<li><span>${esc(day.label)}</span><strong>${day.closed?'geschlossen':esc(day.opens+'–'+day.closes)}</strong></li>`).join('');
    const faq=(data.content?.faq??[]).map(item=>`<li class="dk-faq"><strong>${esc(item.question)}</strong><span>${esc(item.answer)}</span></li>`).join('');
    const pages=[...(data.content?.services??[]).map(item=>[item.label,item.seo?.path]),...(data.content?.locationPages??[]).map(item=>[item.name,item.seo?.path])]
      .map(([name,path])=>`<li><span>${esc(name)}</span><strong>${esc(path)}</strong></li>`).join('');
    const blocks=(data.content?.contents??[]).filter(item=>item.kind==='baustein'&&!FRAGE_ID.test(item.id)&&!ZIEL_ID.test(item.id)).map(item=>`<li><span>${esc(item.title)}</span><strong>${esc(item.body)}</strong></li>`).join('');
    const bausteine=(data.bausteine??[]).map(item=>`<li><span>${esc(item.label)}${item.status==='vorschlag'?' <em>(Preis-Vorschlag)</em>':''}</span><strong>${esc(bausteinPreisText(item,data))}</strong></li>`).join('');
    return `<details class="card dk-card dk-klapp dk-preview" data-preview${state.previewOpen?' open':''}><summary>Vorschau</summary><div class="dk-klapp-kopf">
      <div class="dk-toggle" role="group" aria-label="Stand der Vorschau"><button type="button" class="smallbtn${state.preview==='vorschau'?' active':''}" data-action="vorschau" data-stand="vorschau" aria-pressed="${state.preview==='vorschau'}">mit Entwürfen</button><button type="button" class="smallbtn${state.preview==='freigabe'?' active':''}" data-action="vorschau" data-stand="freigabe" aria-pressed="${state.preview==='freigabe'}">nur Aktives</button></div></div>
      <p class="hint">Vorschau des Arbeitsstands. Wirkt nicht live.</p>
      <div class="dk-preview-grid"><div><h4>Pakete</h4><ul class="dk-pairs">${packages||'<li>–</li>'}</ul></div><div><h4>Öffnungszeiten</h4><ul class="dk-pairs">${hours||'<li>–</li>'}</ul></div>
      <div><h4>Seiten</h4><ul class="dk-pairs">${pages||'<li>Noch keine Leistungs- oder Ortsseiten.</li>'}</ul></div><div><h4>Bausteine im Konfigurator</h4><ul class="dk-pairs">${bausteine||'<li>Die eingebauten Bausteine der Webseite.</li>'}</ul></div>
      <div><h4>Texte</h4><ul class="dk-pairs">${blocks||'<li>–</li>'}</ul></div></div>
      <div><h4>FAQ</h4><ul class="dk-faqs">${faq||'<li>Noch keine FAQ.</li>'}</ul></div></details>`;
  }

  // ---------- Tabellen ----------
  // Fotos ändert nur Lars (Korrektur 7): Upload ist Betreiber-Sache, also auch Alt-Text, Bildunterschrift, Dateiname.
  // B-6 (Antigravity, Lars 22.12.2026): Mitarbeiter sehen nur; ändern und anlegen macht nur Lars. Der Server lehnt es ohnehin ab.
  function canEdit(_row,_table){return owner;}
  function rowHTML(table,row){
    const key=table+':'+row.id;
    const [statusText,tone]=STATUS[row.status]??[row.status,''],zeile=rowSummary(table,row,state.rows.dk_packages);
    const editing=state.editing===key;
    // Eine klare Aktion je Zeile. Verlauf und Papierkorb liegen unter „Mehr“, damit niemand sie aus Versehen trifft.
    const actions=(canEdit(row,table)&&!editing?`<button type="button" class="smallbtn" data-action="bearbeiten" data-table="${table}" data-id="${esc(row.id)}">Bearbeiten</button>`:'')+
      (owner?`<details class="dk-row-more"><summary aria-label="Mehr zu ${esc(rowLabel(table,row))}">⋯</summary><div><button type="button" class="smallbtn" data-action="verlauf" data-table="${table}" data-id="${esc(row.id)}">Verlauf</button>
        <button type="button" class="smallbtn" data-action="papierkorb" data-table="${table}" data-id="${esc(row.id)}">In den Papierkorb</button></div></details>`:'');
    return `<li class="dk-row" data-row="${esc(key)}"><div class="dk-row-main"><strong>${esc(rowLabel(table,row))}</strong><span class="badge ${tone}">${statusText}</span>
      <span class="dk-meta">${zeile?esc(zeile)+' · ':''}Version ${row.version}</span></div>
      ${actions?`<div class="dk-row-actions">${actions}</div>`:''}
      ${canEdit(row,table)?'':`<p class="hint">${table==='dk_media'?'Fotos ändert nur Lars.':'Nur Lars ändert Inhalte der Webseite.'}</p>`}
      ${editing?formHTML(table,'bearbeiten',row):''}${state.history?.key===key?historyHTML(table,row):''}</li>`;
  }
  function formHTML(table,mode,row=null){
    const spec=DATENKERN_UI_FIELDS[table];
    const fixed=Object.entries(spec.fixed).map(([name,field])=>fieldHTML(name,field,row?row[name]:field.kind==='bool'?false:'',{readonly:mode==='bearbeiten'})).join('');
    const columns=sichtbar(spec).map(([name,field])=>fieldHTML(name,field,row?fromRow(field.kind,row[name]):null)).join('');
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
    const creatable=owner&&table!=='dk_media';
    return `<section class="card dk-card" data-table-card="${table}"><div class="card-title"><h3>${esc(tableTitle(table))}</h3><span class="dk-count">${rows.length} ${rows.length===1?'Eintrag':'Einträge'}</span>
      ${creatable&&state.creating!==table?`<button type="button" class="smallbtn" data-action="neu" data-table="${table}">Neuer Entwurf</button>`:''}</div>
      ${TABLE_HINTS[table]?`<p class="hint">${TABLE_HINTS[table]}</p>`:''}
      ${rows.length>12?`<label class="dk-suche"><input type="search" aria-label="${esc(tableTitle(table))} durchsuchen" data-suche="${table}" value="${esc(state.suche[table]??'')}" placeholder="${esc(tableTitle(table))} durchsuchen" autocomplete="off"></label>`:''}
      ${state.creating===table?formHTML(table,'neu'):''}
      <div data-liste="${table}">${listHTML(table)}</div></section>`;
  }
  /** Zeilen einer Tabelle. Fragen stehen je Seite zusammen, zugeklappt; beim Suchen erscheinen nur die Treffer. */
  function listHTML(table){
    const rows=state.rows[table]??[],words=String(state.suche[table]??'').toLowerCase().split(/\s+/).filter(Boolean);
    const offen=row=>[state.editing,state.history?.key].includes(table+':'+row.id);
    const treffer=words.length?rows.filter(row=>offen(row)||words.every(word=>Object.values(row).some(value=>typeof value==='string'&&value.toLowerCase().includes(word)))):rows;
    const list=items=>`<ul class="dk-list">${items.map(row=>rowHTML(table,row)).join('')}</ul>`;
    if(!rows.length)return '<ul class="dk-list"><li class="dk-empty">Noch keine Einträge.</li></ul>';
    if(!treffer.length)return '<ul class="dk-list"><li class="dk-empty">Nichts gefunden.</li></ul>';
    if(!['dk_faq','dk_contents'].includes(table)||words.length||rows.length<=12)return list(treffer);
    /** @type {Map<string,any[]>} */ const seiten=new Map();
    for(const row of table==='dk_contents'?[...rows].sort((a,b)=>contentRank(a)-contentRank(b)):rows){const pfad=table==='dk_contents'?CONTENT_GROUPS[contentRank(row)]:pathsOf(row.shown_on)[0]??'';seiten.set(pfad,[...(seiten.get(pfad)??[]),row]);}
    return [...seiten].map(([pfad,items])=>`<details class="dk-klapp dk-gruppe" data-gruppe="${esc(pfad)}"${state.gruppen.has(pfad)||items.some(offen)?' open':''}><summary><span>${esc(pageName(pfad))}</span><span class="dk-count">${items.length}</span></summary>${list(items)}</details>`).join('');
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

  // ---------- Preise, Texte & Fotos (Etappe 6) ----------
  // Übernehmen speichert in den Arbeitsstand: neue Bausteine als Entwurf, Änderungen mit Version und Protokoll.
  // Live wirkt erst „Veröffentlichen“ (nur Lars, Prüfsumme) bei offenem V10-Gate. Rechte prüft immer der Server.
  const alleBereiche=()=>buildEditorAreas(state.rows,state.release,state.betraege);
  const editorAreas=()=>alleBereiche().filter(area=>area.section===state.section);
  const editorEntry=key=>alleBereiche().flatMap(area=>area.entries).find(entry=>entry.key===key)??null;
  const editableMember=member=>{const row=findRow(member.table,member.id);return Boolean(row)&&canEdit(row,member.table);};
  const nameEditable=entry=>entry.name.targets.length>0&&entry.name.targets.every(editableMember);
  const textEditable=entry=>entry.text.source==='baustein'?(!entry.text.row||editableMember(entry.text.row)):editableMember(entry.text.row);
  const photoEditable=entry=>!entry.photo.fixed&&!entry.photo.seite&&textEditable(entry);
  const currentFoto=entry=>state.editor.foto===undefined?entry.photo.value:state.editor.foto;
  const mediaSrc=id=>typeof client.mediaUrl==='function'?client.mediaUrl(id):'';
  const EDITOR_JOB_LABELS={dk_packages:'Paket',dk_vehicle_classes:'Fahrzeugklasse',dk_price_rules:'Preis',dk_bausteine:'Baustein',dk_contents:'Text',dk_services:'Leistung',dk_location_pages:'Ortsseite',dk_media:'Foto-Angaben'};
  const thumbHTML=(id,alt='')=>id?`<img src="${esc(mediaSrc(id))}" alt="${esc(alt)}" loading="lazy" decoding="async">`:'<span class="dk-ed-nophoto" aria-hidden="true"></span>';
  /** Werte der offenen Eintragsansicht. */
  function readEditor(form,entry){
    const value=name=>String(form.elements.namedItem(name)?.value??'');
    const live=form.elements.namedItem('live');
    return {name:value('name'),text:value('text'),alt:value('alt'),prices:entry.prices.map((_,index)=>value('preis-'+index)),felder:Object.fromEntries((entry.felder??[]).map(item=>[item.column,readField(form,'feld-'+item.column,item.field)])),live:live?Boolean(live.checked):null};
  }
  /** Eingaben merken, bevor neu gezeichnet wird (Foto wählen, Originalbild, Hochladen): nichts Getipptes geht verloren. */
  function captureEditor(){
    const form=/** @type {HTMLFormElement|null} */(root.querySelector('form[data-form="editor"]'));
    const entry=form?editorEntry(form.dataset.entry):null;
    if(!entry)return;
    const view=readEditor(form,entry),foto=currentFoto(entry);
    state.editor.values={name:view.name,text:view.text,prices:view.prices,felder:view.felder,live:view.live,alt:{...(state.editor.values?.alt??{}),...(foto?{[foto]:view.alt}:{})}};
  }
  const cardPrice=(entry,raw)=>entry.prices.length?entry.prices.map((price,index)=>editorPricePart(price,String(raw[index]??price.value).trim()||'—')).join(' · '):entry.emptyPrice;
  function cardHTML({name,text,priceText,foto,alt}){
    return `<article class="dk-ed-card" data-ed-card><div class="dk-ed-card-media">${foto?`<img src="${esc(mediaSrc(foto))}" alt="${esc(alt)}">`:'<span class="dk-ed-card-empty">Kein Foto</span>'}</div>
      <div class="dk-ed-card-body"><h4 data-ed-card-name>${esc(name)}</h4><p class="dk-ed-card-price" data-ed-card-price${priceText?'':' hidden'}>${esc(priceText)}</p>
      <p class="dk-ed-card-text" data-ed-card-text>${esc(text)}</p></div></article>`;
  }
  function itemHTML(entry){
    const [statusText,tone]=STATUS[entry.status]??[entry.status,''];
    return `<li><button type="button" class="dk-ed-item" data-action="editor-oeffnen" data-entry="${esc(entry.key)}">
      <span class="dk-ed-thumb">${thumbHTML(entry.photo.value)}</span>
      <span class="dk-ed-item-main"><strong>${esc(entry.label)}</strong><span class="dk-meta">${esc(short(entry.text.value,90)||'Noch kein Text.')}</span></span>
      ${entry.priceText?`<span class="dk-ed-price">${esc(entry.priceText)}</span>`:''}${entry.vorschlag?'<span class="badge warn">Preis-Vorschlag</span>':entry.felder&&entry.status==='aktiv'?'':`<span class="badge ${tone}">${esc(statusText)}</span>`}<span class="dk-ed-pen" aria-hidden="true">✎</span></button></li>`;
  }
  function pickerHTML(foto){
    const list=state.rows.dk_media??[];
    return `<div class="dk-ed-picker" data-ed-picker><p class="hint">Aus der Mediathek wählen.${owner?' Neues Foto: unten hochladen.':''}</p><ul class="dk-ed-grid">${list.map(row=>{
      const [statusText,tone]=STATUS[row.status]??[row.status,''];
      return `<li><button type="button" class="dk-ed-pick" data-action="editor-foto" data-media="${esc(row.id)}" aria-pressed="${row.id===foto}"><span class="dk-ed-thumb">${thumbHTML(row.id)}</span>
        <span class="dk-ed-pick-name">${esc(row.file_name)}</span><span class="badge ${tone}">${esc(statusText)}</span></button></li>`;}).join('')}
      <li><button type="button" class="dk-ed-pick dk-ed-pick-none" data-action="editor-foto" data-media="" aria-pressed="${!foto}"><span class="dk-ed-thumb">${thumbHTML(null)}</span><span class="dk-ed-pick-name">Kein Foto</span></button></li></ul></div>`;
  }
  /** Weitere Felder eines Bausteins. Abhängigkeiten liegen zugeklappt darunter, weil man sie selten braucht. */
  function felderHTML(entry,values){
    const feld=item=>fieldHTML('feld-'+item.column,item.field,values?.felder?values.felder[item.column]:fromRow(item.field.kind,item.value),{readonly:!editableMember(item.row)});
    const felder=entry.felder??[],abhaengig=felder.filter(item=>item.abhaengig);
    return felder.filter(item=>!item.abhaengig).map(feld).join('')+(abhaengig.length?`<details class="dk-regel dk-abhaengig" data-abhaengigkeiten><summary><b>Abhängigkeiten</b><span>Was dazugehört, was schon enthalten ist und was sich ausschließt.</span></summary><div class="dk-regel-body">${abhaengig.map(feld).join('')}</div></details>`:'');
  }
  function entryHTML(entry){
    const values=state.editor.values,foto=currentFoto(entry),media=foto?findRow('dk_media',foto):null;
    const name=values?.name??entry.name.value,text=values?.text??entry.text.value,alt=values?.alt?.[foto]??media?.alt_text??'';
    const prices=entry.prices.map((price,index)=>values?.prices?.[index]??String(price.value??''));
    const liveRow=entry.text.row,live=values?.live??(liveRow?liveRow.status==='aktiv':false);
    const [statusText,tone]=STATUS[entry.status]??[entry.status,''];
    const locked=!owner&&entry.members.some(item=>!editableMember(item));
    const original=entry.photo.published!==undefined&&entry.photo.published!==foto;
    const changedFoto=state.editor.foto!==undefined&&state.editor.foto!==entry.photo.value;
    const photo=entry.photo.fixed?'':entry.photo.seite?'<p class="dk-note">Die Fotos dieser Seite tauschst du unter <a href="/#website">Fotos der Webseite</a>.</p>':`<div class="dk-ed-photo"><span class="dk-ed-thumb dk-ed-thumb-lg">${thumbHTML(foto,alt)}</span><div class="dk-ed-photo-actions">
      <div class="actions"><button type="button" class="smallbtn" data-action="editor-foto-waehlen" aria-expanded="${state.editor.picker}"${photoEditable(entry)?'':' disabled'}>Foto wählen</button>
      <button type="button" class="smallbtn" data-action="editor-originalbild" title="Foto der veröffentlichten Fassung"${original&&photoEditable(entry)?'':' disabled'}>Originalbild</button></div>
      <p class="hint">${changedFoto?'Anderes Foto gewählt, noch nicht übernommen.':'Nur eigene Fotos (JPEG oder PNG). GPS- und Kameradaten werden beim Hochladen entfernt.'}</p></div></div>
      ${state.editor.picker&&photoEditable(entry)?pickerHTML(foto):''}`;
    return `<div class="dk-ed-entry" data-ed-entry="${esc(entry.key)}"><div class="dk-ed-bar"><button type="button" class="smallbtn" data-action="editor-zurueck">‹ Alle Bereiche</button>
      ${owner?'<button type="button" class="smallbtn" data-action="editor-verlauf">Verlauf</button>':''}${owner&&entry.papierkorb?`<button type="button" class="smallbtn" data-action="papierkorb" data-table="${entry.papierkorb.table}" data-id="${esc(entry.papierkorb.id)}">In den Papierkorb</button>`:''}</div>
      <div class="dk-ed-layout"><aside class="dk-ed-aside" aria-label="Vorschau-Karte"><p class="eyebrow">Vorschau-Karte</p>
        ${cardHTML({name,text,priceText:cardPrice(entry,prices),foto,alt})}<p class="hint">So sieht der Eintrag als Karte aus. Wirkt nicht live.</p></aside>
      <div class="dk-ed-main"><form class="card dk-card dk-form dk-ed-form" data-form="editor" data-entry="${esc(entry.key)}" novalidate>
        <div class="card-title"><h3>${esc(entry.label)}</h3><span class="badge ${tone}">${esc(statusText)}</span></div>
        ${locked?`<p class="notice dk-note">${entry.photo.fixed?'Fotos ändert nur Lars.':'Nur Lars ändert freigegebene Einträge.'}${textEditable(entry)&&!entry.photo.fixed?' Eine Erklärung kannst du als Entwurf vorschlagen.':''}</p>`:''}
        <div class="dk-fields"><label class="dk-field"><span>Name</span><input name="name" value="${esc(name)}" maxlength="120" autocomplete="off"${nameEditable(entry)?'':' disabled'}></label>
        ${entry.prices.map((price,index)=>`<label class="dk-field"><span>${esc(price.label)}</span><input name="preis-${index}" value="${esc(prices[index])}" inputmode="numeric" autocomplete="off"${editableMember(price)?'':' disabled'}></label>`).join('')}
        ${!entry.prices.length&&entry.emptyPrice?`<p class="dk-field dk-ed-static"><span>Preis</span><strong>${esc(entry.emptyPrice)}</strong></p>`:''}
        ${entry.priceHint?`<p class="hint dk-ed-wide">${esc(entry.priceHint)}</p>`:''}
        <label class="dk-field dk-ed-wide"><span>${esc(entry.text.label)}</span><textarea name="text" rows="4"${textEditable(entry)?'':' disabled'}>${esc(text)}</textarea></label>
        ${felderHTML(entry,values)}</div>
        ${photo}
        ${entry.photo.seite?'':`<label class="dk-field dk-ed-wide"><span>Alt-Text: was ist auf dem Foto zu sehen? (10–200 Zeichen)</span><textarea name="alt" rows="2" maxlength="200"${foto&&owner?'':' disabled'}>${esc(alt)}</textarea></label>`}
        ${owner?`<label class="check dk-check-field"><input type="checkbox" name="live"${live?' checked':''}> Mit der nächsten Veröffentlichung live (Status „Aktiv“). Sonst bleibt es ein Entwurf.</label>`:''}
        <div class="dk-check" data-check aria-live="polite"></div><p class="error" role="alert" data-form-error>${esc(state.editor.error)}</p>
        <div class="actions dk-ed-actions"><button type="button" class="smallbtn" data-action="editor-verwerfen">Verwerfen</button>
        <button type="button" class="smallbtn" data-action="editor-text-pruefen">Texte prüfen</button><button type="submit" class="primary">Übernehmen</button></div></form>
        ${state.editor.picker&&owner&&photoEditable(entry)?uploadHTML():''}</div></div></div>`;
  }
  const HISTORY_FIELDS={label:'Name',title:'Name',name:'Name',file_name:'Dateiname',base_price_eur:'Grundpreis (€)',factor_percent:'Größenfaktor (%)',amount_eur:'Betrag (€)',
    body:'Text',text:'Text',tipp:'Tipp',details:'Details',empfehlungen:'Empfehlungen',preis_eur:'Preis (€)',ab:'Ab-Preis',faktor:'Größenfaktor',bestaetigt:'Preis bestätigt',braucht:'Braucht dazu',enthalten_in:'Enthalten in',ausschluss:'Geht nicht mit',nur_material:'Nur bei Sitzbezug',gruppe:'Gruppe',summary:'Kurztext',intro:'Einleitung',caption:'Bildunterschrift',alt_text:'Alt-Text',media_ids:'Foto',status:'Status'};
  const historyValue=(column,value)=>value===null||value===undefined?'—':column==='media_ids'?(mediaIdsOf(value).join(', ')||'kein Foto')
    :column==='status'?(STATUS[value]?.[0]??String(value)):short(value,60);
  function historyDiff(item){
    let before=null,after=null;
    try{before=JSON.parse(item.before_json??'null');after=JSON.parse(item.after_json??'null');}catch{return [];}
    if(!before||!after)return [];
    return Object.entries(HISTORY_FIELDS).filter(([column])=>column in after&&JSON.stringify(before[column])!==JSON.stringify(after[column]))
      .map(([column,label])=>`${label}: ${historyValue(column,before[column])} → ${historyValue(column,after[column])}`);
  }
  function verlaufHTML(entry){
    const {releases,changes}=state.editor.verlauf,latest=releases[0]?.revision;
    return `<section class="card dk-card dk-ed-verlauf" data-ed-verlauf><div class="card-title"><h3>${entry?'Verlauf: '+esc(entry.label):'Verlauf &amp; Fassungen'}</h3>
      <button type="button" class="smallbtn" data-action="editor-verlauf-schliessen">${entry?'‹ Zurück zum Eintrag':'‹ Alle Bereiche'}</button></div>
      <h4>Gespeicherte Versionen</h4><ol class="dk-list">${changes.length?changes.map(item=>{
        const row=findRow(item.entity,item.entity_id),diff=historyDiff(item);
        let after=null;try{after=JSON.parse(item.after_json??'null');}catch{after=null;}
        const back=owner&&row&&item.entity_version<row.version&&after&&after.deleted_at===null;
        return `<li class="dk-row"><div class="dk-row-main"><strong>${esc(tableTitle(item.entity))} · ${esc(item.entity_id)} · Version ${item.entity_version}</strong>
          <span class="dk-meta">${esc(when(item.at))} · ${esc(who(item.actor,item.actor_kind))} · ${esc(ACTIONS[item.action]??item.action)}</span>
          ${diff.length?`<ul class="dk-diff-fields">${diff.map(line=>`<li>${esc(line)}</li>`).join('')}</ul>`:''}</div>
          ${back?`<div class="dk-row-actions"><button type="button" class="smallbtn" data-action="zuruecksetzen" data-table="${esc(item.entity)}" data-id="${esc(item.entity_id)}" data-to="${item.entity_version}">Diese Version wiederherstellen …</button></div>`:''}</li>`;}).join('')
        :'<li class="dk-empty">Noch keine Änderungen.</li>'}</ol>
      <h4>Fassungen (Veröffentlichungen)</h4><ol class="dk-list" data-ed-fassungen>${releases.length?releases.map(item=>`<li class="dk-row"><div class="dk-row-main"><strong>Fassung ${item.revision}</strong>
        <span class="dk-meta">${esc(when(item.published_at))}${item.reverts_to?` · stellt Fassung ${item.reverts_to} wieder her`:''}${item.note?' · '+esc(short(item.note,80)):''}</span></div>
        ${item.revision!==latest?`<div class="dk-row-actions"><button type="button" class="smallbtn" data-action="rueckgaengig-vorbereiten" data-revision="${item.revision}">Diese Fassung wiederherstellen …</button></div>`:'<span class="badge good">aktuelle Fassung</span>'}</li>`).join('')
        :'<li class="dk-empty">Noch keine Fassung veröffentlicht.</li>'}</ol>
      <p class="hint">Wiederherstellen legt eine neue Version an, nichts geht verloren. Eine Fassung wirkt live erst bei offenem V10-Gate.</p></section>`;
  }
  /** Neuer Baustein mit den fünf Angaben, die zählen. Alles Weitere stellt Lars danach am Eintrag ein. */
  function neuerBausteinHTML(){
    return `<form class="card dk-card dk-form" data-form="baustein" novalidate><div class="card-title"><h3>Neuer Baustein</h3></div>
      <div class="dk-fields"><label class="dk-field"><span>Name</span><input name="label" maxlength="60" autocomplete="off" required></label>
      <label class="dk-field"><span>Bereich</span><select name="bereich">${BAUSTEIN_BEREICHE.map(([id,label])=>`<option value="${id}">${esc(label)}</option>`).join('')}</select></label>
      <label class="dk-field"><span>Preis (€, bei Partnerleistungen leer)</span><input name="preis" inputmode="numeric" autocomplete="off"></label>
      <fieldset class="dk-auswahl"><legend>Preis-Art</legend><div><label class="check dk-check-field"><input type="checkbox" name="ab"> Als „ab“-Preis zeigen</label><label class="check dk-check-field"><input type="checkbox" name="faktor"> Größere Autos kosten mehr (Größenfaktor)</label></div></fieldset>
      <label class="dk-field dk-ed-wide"><span>Kurzer Satz auf der Karte (10–160 Zeichen)</span><textarea name="text" rows="2" maxlength="160"></textarea></label>
      <label class="dk-field dk-ed-wide"><span>Tipp (5–160 Zeichen)</span><textarea name="tipp" rows="2" maxlength="160"></textarea></label></div>
      <p class="hint">Startet als Entwurf. Foto, Details und Empfehlungen ergänzt du danach.</p><p class="error" role="alert" data-form-error></p>
      <div class="actions"><button type="submit" class="primary">Als Entwurf speichern</button><button type="button" class="smallbtn" data-action="baustein-abbrechen">Abbrechen</button></div></form>`;
  }
  async function bausteinAnlegen(form){
    const feld=name=>String(form.elements.namedItem(name).value).trim(),an=name=>form.elements.namedItem(name).checked,error=form.querySelector('[data-form-error]');error.textContent='';
    const label=feld('label'),bereich=feld('bereich'),preis=feld('preis'),partner=bereich==='partner';
    const id=label.toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40);
    if(!id){error.textContent='Bitte einen Namen eintragen.';return;}
    if(partner?preis!=='':!/^[1-9]\d{0,5}$/.test(preis)){error.textContent=partner?'Partnerleistungen haben hier keinen Preis. Bitte das Feld leer lassen.':'Preis: ganze Euro ab 1.';return;}
    try{
      await client.send('POST','/eintraege/dk_bausteine',{values:{id,label,bereich,preis_art:partner?'partner':'eigen',preis_eur:partner?null:Number(preis),ab:!partner&&an('ab'),faktor:!partner&&bereich!=='reparatur'&&an('faktor'),
        richtwert:bereich==='reparatur',bestaetigt:true,text:feld('text'),tipp:feld('tipp'),sort_order:Math.max(0,...(state.rows.dk_bausteine??[]).map(row=>row.sort_order))+10}});
    }catch(failure){error.textContent=failure.message;return;}
    state.editor.neu=false;state.editor.entry='dk_bausteine:'+id;
    setStatus(`„${label}“ als Entwurf angelegt. Live erst, wenn du ihn unten auf „live“ stellst und veröffentlichst.`);
    await reload();
  }
  function editorHTML(){
    const entry=state.editor.entry?editorEntry(state.editor.entry):null;
    if(state.editor.verlauf)return verlaufHTML(entry);
    if(entry)return entryHTML(entry);
    const konfigurator=state.section==='konfigurator';
    if(konfigurator&&state.editor.neu)return neuerBausteinHTML();
    return `<section class="card dk-card dk-ed" data-editor><div class="card-title"><h3>${konfigurator?'Konfigurator':'Preise, Texte &amp; Fotos'}</h3>${konfigurator&&owner?'<button type="button" class="smallbtn" data-action="baustein-neu">Neuer Baustein</button>':''}</div>
      <p class="hint">${konfigurator?'Der Ratgeber fragt erst nach dem Zustand, dann nach dem Ziel, und empfiehlt daraus Bausteine. ':''}Eintrag antippen, ändern, übernehmen. Übernommen wird in den Arbeitsstand. Live erst nach Veröffentlichen${owner?'':' durch Lars'}.</p>
      <div class="dk-ed-groups">${editorAreas().map(area=>`<details class="dk-ed-group" data-area="${area.id}"${state.editor.open.has(area.id)?' open':''}>
        <summary data-action="editor-bereich" data-area-id="${area.id}"><span class="dk-ed-group-title">${esc(area.label)}</span><span class="dk-count">${area.entries.length}</span></summary>
        <p class="hint">${esc(area.hint)}</p><ul class="dk-ed-items">${area.entries.length?area.entries.map(itemHTML).join(''):'<li class="dk-empty">Noch keine Einträge.</li>'}</ul></details>`).join('')}</div>
      ${owner?'<div class="actions"><button type="button" class="smallbtn" data-action="editor-verlauf">Verlauf &amp; Fassungen</button></div>':''}</section>`;
  }
  async function loadEditorHistory(){
    const entry=state.editor.entry?editorEntry(state.editor.entry):null;
    const [releases,changes]=await Promise.all([client.get('/freigaben'),entry
      ?Promise.all(entry.members.map(item=>client.get(`/protokoll?entity=${item.table}&id=${encodeURIComponent(item.id)}`))).then(lists=>lists.flat())
      :client.get('/protokoll').then(list=>list.filter(item=>EDITOR_TABLES.includes(item.entity)).slice(-40))]);
    state.editor.verlauf={releases,changes:[...changes].sort((a,b)=>b.id-a.id)};
  }
  /** Übernehmen: nur geänderte Felder, je Zeile ein PATCH mit Version; neue Erklärung als Baustein (Entwurf, außer Lars hakt „live“ an). */
  async function editorSave(form){
    state.editor.error='';
    const entry=editorEntry(form.dataset.entry);
    const error=form.querySelector('[data-form-error]');error.textContent='';
    const problem=message=>{error.textContent=message;};
    if(!entry)return problem('Eintrag nicht mehr vorhanden. Bitte neu laden.');
    const view=readEditor(form,entry),foto=currentFoto(entry);
    /** @type {Map<string,{table:string,id:string,changes:Record<string,any>}>} */ const patches=new Map();
    const change=(item,column,value)=>{const key=item.table+':'+item.id;const next=patches.get(key)??{table:item.table,id:item.id,changes:{}};next.changes[column]=value;patches.set(key,next);};
    const name=view.name.trim();
    if(nameEditable(entry)&&name!==entry.name.value){
      if(name.length<1||name.length>120)return problem('Name: 1–120 Zeichen.');
      for(const target of entry.name.targets)change(target,entry.name.column,name);
    }
    for(const [index,price] of entry.prices.entries()){
      if(!editableMember(price))continue;
      const raw=view.prices[index].trim();
      if(!/^\d{1,6}$/.test(raw))return problem(price.unit==='%'?`${price.label}: nur ganze Prozent.`:`${price.label}: nur ganze Euro ab 0 (keine Centpreise).`);
      if(Number(raw)!==price.value)change(price,price.column,Number(raw));
    }
    for(const item of entry.felder??[]){
      if(!editableMember(item.row))continue;
      const value=view.felder[item.column],vergleich=liste=>JSON.stringify(item.field.kind==='auswahl'&&Array.isArray(liste)?[...liste].sort():liste);
      if(vergleich(value)!==vergleich(fromRow(item.field.kind,item.value)))change(item.row,item.column,value);
    }
    // Ändert Lars einen Vorschlagspreis selbst, ist er damit bestätigt.
    const preisNeu=entry.prices.some(price=>patches.get(price.table+':'+price.id)?.changes[price.column]!==undefined);
    if(preisNeu&&entry.vorschlag&&entry.key.startsWith('dk_bausteine:'))change({table:'dk_bausteine',id:entry.key.slice('dk_bausteine:'.length)},'bestaetigt',true);
    const text=view.text.trim(),live=owner?view.live:null;
    const photoChanged=!entry.photo.fixed&&foto!==entry.photo.value;
    const photos=foto?[foto,...entry.photo.rest.filter(id=>id!==foto)]:[...entry.photo.rest];
    /** @type {{method:string,path:string,body:any,label:string}[]} */ const posts=[];
    const statusChange=row=>{if(live!==null&&live!==(row.status==='aktiv'))change(row,'status',live?'aktiv':'entwurf');};
    if(entry.text.source==='spalte'){
      const row=entry.text.row;
      if(textEditable(entry)){
        if(text!==entry.text.value){if(!text&&!entry.text.optional)return problem(`${entry.text.label}: darf nicht leer sein.`);change(row,entry.text.column,text||null);}
        if(photoChanged)change(row,'media_ids',photos);
      }
      statusChange(row);
    }else{
      const block=entry.text.row,title=nameEditable(entry)&&name?name:entry.label;
      if(block){
        if(textEditable(entry)){
          if(text!==entry.text.value){if(!text)return problem('Erklärung darf nicht leer sein. Entfernen geht über den Papierkorb (nur Lars).');change(block,'body',text);}
          if(title!==entry.text.title)change(block,'title',title);
          if(photoChanged)change(block,'media_ids',photos);
        }
        statusChange(block);
      }else if(text||foto){
        if(!text)return problem('Für ein Foto bitte auch eine Erklärung eintragen.');
        /** @type {Record<string,any>} */ const values={id:entry.text.id,kind:'baustein',title,body:text,media_ids:foto?[foto]:[]};
        if(live)values.status='aktiv';
        posts.push({method:'POST',path:'/eintraege/dk_contents',body:{values},label:'Erklärung'});
      }
    }
    if(owner&&foto){
      const picture=findRow('dk_media',foto),alt=view.alt.trim();
      if(picture&&alt!==picture.alt_text){if(alt.length<10||alt.length>200)return problem('Alt-Text: 10–200 Zeichen, beschreibt, was zu sehen ist.');change({table:'dk_media',id:foto},'alt_text',alt);}
    }
    const jobs=[...[...patches.values()].map(item=>({method:'PATCH',path:`/eintraege/${item.table}/${item.id}`,body:{version:findRow(item.table,item.id)?.version,changes:item.changes},
      label:EDITOR_JOB_LABELS[item.table]??item.table})),...posts];
    if(!jobs.length)return problem('Keine Änderung.');
    const done=[];
    try{for(const job of jobs){await client.send(job.method,job.path,job.body);done.push(job.label);}}
    catch(failure){
      captureEditor();
      state.editor.error=failure.message+(done.length?' Schon übernommen: '+done.join(', ')+'.':' Nichts übernommen.');
      await reload();state.editor.error='';return;
    }
    Object.assign(state.editor,{values:null,foto:undefined,picker:false});
    setStatus(`„${entry.label}“ übernommen (${done.join(', ')}). Gespeichert im Arbeitsstand. Live erst nach Veröffentlichen${owner?'':' durch Lars'}.`);
    await reload();
  }
  async function editorCheck(form){
    const box=form.querySelector('[data-check]'),lines=[];
    for(const [label,name] of [['Name','name'],['Text','text'],['Tipp','feld-tipp'],['Details','feld-details']]){
      const value=String(form.elements.namedItem(name)?.value??'').trim();
      if(!value)continue;
      const result=await client.send('POST','/text-pruefen',{text:value});
      for(const item of result.problems)lines.push(`${label}: ${item}`);
    }
    box.innerHTML=lines.length?`<ul>${lines.map(line=>`<li>${esc(line)}</li>`).join('')}</ul>`:'<p>Texte geprüft: keine Auffälligkeiten.</p>';
  }

  function render(){
    if(state.destroyed)return;
    renderGate();renderTabs();
    const section=DATENKERN_UI_SECTIONS.find(item=>item.id===state.section);
    let html;
    if(section.id==='uebersicht')html=overviewHTML();
    else if(section.id==='papierkorb')html=trashHTML();
    else if(section.id==='protokoll')html=logHTML();
    else if(EDITOR_SECTIONS.includes(section.id))html=editorHTML();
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
    else if(EDITOR_SECTIONS.includes(section.id)){
      const [release,vorschau,...lists]=await Promise.all([client.get('/freigabe'),section.id==='konfigurator'?client.get('/vorschau?stand=vorschau'):Promise.resolve(null),...EDITOR_TABLES.map(table=>client.get('/eintraege/'+table))]);
      state.release=release;state.betraege=vorschau?.bausteinBetraege??state.betraege;EDITOR_TABLES.forEach((table,index)=>{state.rows[table]=lists[index];});
      if(owner&&state.editor.verlauf)await loadEditorHistory();
    }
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
        for(const [name,field] of sichtbar(spec))values[name]=readField(form,name,field);
        if(owner)values.status=form.elements.namedItem('status').value;
        await client.send('POST','/eintraege/'+table,{values});
        state.creating=null;setStatus(`„${values.id}“ als ${owner&&values.status!=='entwurf'?STATUS[values.status][0]:'Entwurf'} gespeichert.`);
      }else{
        const row=findRow(table,form.dataset.id);
        /** @type {Record<string,any>} */ const changes={};
        for(const [name,field] of sichtbar(spec)){
          const value=readField(form,name,field);
          if(JSON.stringify(value)!==JSON.stringify(fromRow(field.kind,row[name])))changes[name]=value;
        }
        if(owner){const status=form.elements.namedItem('status').value;if(status!==row.status)changes.status=status;}
        if(Object.keys(changes).length===0){error.textContent='Keine Änderung.';return;}
        const result=await client.send('PATCH',`/eintraege/${table}/${row.id}`,{version:row.version,changes});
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
    if(EDITOR_SECTIONS.includes(state.section))captureEditor();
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
      if(EDITOR_SECTIONS.includes(state.section)&&state.editor.entry)Object.assign(state.editor,{foto:result.kennung,picker:false});
      setStatus(`Foto „${result.kennung}“ als Entwurf gespeichert. ${removed.length?'Metadaten entfernt: '+[...new Set(removed)].join(', ')+'.':'Keine Metadaten gefunden.'}${kept}`);
      await reload();
    }catch(failure){fail(failure.message);}
  }
  // Der Knopf, der die Bestätigung geöffnet hat, bekommt den Fokus zurück (Escape, Abbrechen).
  let trigger=null,returnFocus=null;
  function openDialog(content){returnFocus=trigger;state.dialog={error:'',...content};renderDialog();}
  function closeDialog(){state.dialog=null;renderDialog();if(returnFocus?.isConnected)returnFocus.focus();returnFocus=null;}
  function selectSection(id){Object.assign(state.editor,{entry:null,foto:undefined,values:null,picker:false,verlauf:null,neu:false});state.section=id;state.creating=null;state.editing=null;state.history=null;state.dialog=null;setStatus('');track(reload());}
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
  // Ehrlich sagen, wo Preise gelten: Seit dem V10-Livegang rechnen alle Seiten der Webseite mit der veröffentlichten Fassung.
  const priceText='<p class="dk-note">Preise gelten danach auf der ganzen Webseite, im Preis-Konfigurator und für neue Angebote und Aufträge im Panel. Die Webseite übernimmt sie normalerweise innerhalb weniger Minuten. Bestehende Aufträge bleiben unverändert.</p>';
  /** Preise, die noch ein Vorschlag sind, gehen nie unbemerkt online. */
  const vorschlagHTML=stand=>{
    const offen=(stand?.bausteine??[]).filter(item=>item.status==='vorschlag');
    return offen.length?`<details class="dk-note" data-vorschlaege><summary>${offen.length} Preise sind noch Vorschläge und gehen mit online</summary><ul>${offen.map(item=>`<li>${esc(item.label)}: ${esc(bausteinPreisText(item,{priceModel:stand.priceModel,bausteinBetraege:state.betraege}))}</li>`).join('')}</ul><p>Bestätigen oder ändern: unter „Konfigurator“ am Baustein.</p></details>`:'';
  };
  /** Diese Preise zeigen auch die Leistungsseiten. Dort gehen sie über „Weitere Preise auf der Webseite“ online (public/webseite-live.js). */
  const einzelpreisHTML=(alt,neu)=>{
    const vorher=new Map((alt?.bausteine??[]).map(item=>[item.id,item.preisEur]));
    const namen=(neu?.bausteine??[]).filter(item=>['motorraum','glas','lederreparatur','textilreparatur'].includes(item.id)&&vorher.has(item.id)&&vorher.get(item.id)!==item.preisEur).map(item=>item.label);
    return namen.length?`<p class="dk-note" data-einzelpreise>${esc(namen.join(', '))}: Der neue Preis gilt sofort im Konfigurator und im Panel. Für die Leistungsseiten danach noch unter „Dienstleistungen“ bei „Weitere Preise auf der Webseite“ veröffentlichen.</p>`:'';
  };
  /**
   * Veröffentlichen-Dialog nur aus GET /freigabe-pruefung (nie aus dem Stand vom letzten Laden der Übersicht).
   * Alt = neueste Freigabe, Neu = geprüfter Stand. Gesendet wird genau dessen Prüfsumme.
   * @param {{stand:any,pruefsumme:string,basisFreigabe:number,basisStand:any,abweichungen:any[],wieWebseite?:Record<string,string[]>}} check
   */
  function publishDialog(check){
    const changes=releaseDiff(check.basisStand,check.stand,check.wieWebseite),current=check.basisFreigabe;
    return {title:'Veröffentlichen',confirm:'veroeffentlichen',confirmLabel:'Jetzt veröffentlichen',blocked:changes.length===0,disabled:changes.length===0||check.abweichungen.length>0,
      payload:{expectedRevision:current,pruefsumme:check.pruefsumme},
      html:`<p>Neue Freigabe ${current+1} aus allen aktiven Einträgen. Bitte alte und neue Werte prüfen.</p><ul class="dk-diff">${changes.length?diffHTML(changes):`<li>Keine Änderung seit Freigabe ${current}.</li>`}</ul>
          ${deviationsHTML(check.abweichungen,{confirm:true})}${vorschlagHTML(check.stand)}${priceText}${einzelpreisHTML(check.basisStand,check.stand)}${gateText()}${noteField}`};
  }
  /**
   * Rückgängig-Dialog: Alt = neueste Freigabe, Neu = Inhalt der Ziel-Freigabe. Gesendet wird deren Prüfsumme.
   * @param {{stand:any,pruefsumme:string,basisFreigabe:number,basisStand:any,abweichungen:any[],wieWebseite?:Record<string,string[]>}} check @param {number} revision
   */
  function rollbackDialog(check,revision){
    const changes=releaseDiff(check.basisStand,check.stand,check.wieWebseite),current=check.basisFreigabe;
    return {title:'Rückgängig',confirm:'rueckgaengig',confirmLabel:`Auf Freigabe ${revision} zurück`,blocked:changes.length===0,disabled:changes.length===0||check.abweichungen.length>0,
      payload:{toRevision:revision,expectedRevision:current,pruefsumme:check.pruefsumme},
      html:`<p>Es entsteht Freigabe ${current+1} mit dem Inhalt von Freigabe ${revision}. Der Arbeitsstand bleibt unverändert.</p><ul class="dk-diff">${changes.length?diffHTML(changes):`<li>Freigabe ${revision} entspricht der aktuellen Freigabe ${current}.</li>`}</ul>
          ${deviationsHTML(check.abweichungen,{confirm:true})}${priceText}${gateText()}${noteField}`};
  }
  async function act(action,data,target){
    const table=data.table,id=data.id;
    switch(action){
      case 'mehr':state.more=!state.more;renderTabs();break;
      case 'bereich':if(data.areaId)state.editor.open.add(String(data.areaId));selectSection(String(data.id));root.scrollIntoView?.({block:'start'});break;
      case 'neu':state.creating=table;state.editing=null;render();break;
      case 'bearbeiten':state.editing=table+':'+id;state.creating=null;state.history=null;render();break;
      case 'abbrechen':state.editing=null;state.creating=null;render();break;
      case 'text-pruefen':await checkTexts(target.closest('form'));break;
      case 'vorschau':state.previewOpen=true;state.preview=data.stand==='freigabe'?'freigabe':'vorschau';render();break;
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
        await confirmDialog(async()=>{const result=await client.send('POST',`/eintraege/${t}/${i}/zuruecksetzen`,{version,toVersion});state.history=null;setStatus(`Zurückgesetzt auf den Stand von Version ${toVersion} (jetzt Version ${result.version}).`);});break;
      }
      case 'papierkorb':{
        const row=findRow(table,id);
        openDialog({title:'In den Papierkorb legen',html:`<p>„${esc(rowLabel(table,row))}“ in den Papierkorb legen? Der Eintrag bleibt vollständig erhalten und lässt sich wiederherstellen.</p>${isBuiltIn(table,id)?'<p class="dk-note">Auf der Webseite bleibt er trotzdem stehen, dort ist er fest eingebaut. Dann gilt wieder der ursprüngliche Text.</p>':''}`,
          confirm:'papierkorb-bestaetigen',confirmLabel:'In den Papierkorb',payload:{table,id,version:row.version,label:rowLabel(table,row)}});break;
      }
      case 'papierkorb-bestaetigen':{
        const {table:t,id:i,version,label}=state.dialog.payload;
        await confirmDialog(async()=>{await client.send('POST',`/eintraege/${t}/${i}/papierkorb`,{version});state.editing=null;state.history=null;setStatus(`„${label}“ liegt im Papierkorb.`);});break;
      }
      case 'wiederherstellen':
        try{await client.send('POST',`/eintraege/${table}/${id}/wiederherstellen`,{version:Number(data.version)});setStatus('Wiederhergestellt.');}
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
      case 'baustein-neu':state.editor.neu=true;setStatus('');render();break;
      case 'baustein-abbrechen':state.editor.neu=false;render();break;
      case 'editor-bereich':{const area=String(data.areaId);if(state.editor.open.has(area))state.editor.open.delete(area);else state.editor.open.add(area);render();break;}
      case 'editor-oeffnen':Object.assign(state.editor,{entry:data.entry,foto:undefined,values:null,picker:false,verlauf:null,error:''});setStatus('');render();break;
      case 'editor-zurueck':Object.assign(state.editor,{entry:null,foto:undefined,values:null,picker:false,verlauf:null,error:''});render();break;
      case 'editor-verwerfen':Object.assign(state.editor,{foto:undefined,values:null,picker:false,error:''});render();setStatus('Änderungen verworfen. Nichts gespeichert.');break;
      case 'editor-foto-waehlen':captureEditor();state.editor.picker=!state.editor.picker;render();break;
      case 'editor-foto':captureEditor();state.editor.foto=data.media||null;state.editor.picker=false;render();break;
      case 'editor-originalbild':{captureEditor();const entry=editorEntry(state.editor.entry);if(entry&&entry.photo.published!==undefined)state.editor.foto=entry.photo.published;render();break;}
      case 'editor-text-pruefen':await editorCheck(target.closest('form'));break;
      case 'editor-verlauf':captureEditor();await loadEditorHistory();render();break;
      case 'editor-verlauf-schliessen':state.editor.verlauf=null;render();break;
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
    track(form.dataset.form==='upload'?upload(form):form.dataset.form==='editor'?editorSave(form):form.dataset.form==='baustein'?bausteinAnlegen(form):save(form));
  };
  const onChange=event=>{if(/** @type {HTMLInputElement} */(event.target).name==='bestaetigung')updateConfirmButton();};
  /** Vorschau-Karte folgt der Eingabe sofort (ohne neu zu zeichnen). */
  const onInput=event=>{
    const suche=/** @type {HTMLInputElement} */(event.target);
    if(suche.dataset?.suche){
      const table=suche.dataset.suche;state.suche[table]=suche.value;
      root.querySelector(`[data-liste="${table}"]`).innerHTML=listHTML(table);return;
    }
    const form=/** @type {HTMLElement} */(event.target).closest?.('form[data-form="editor"]');
    const card=root.querySelector('[data-ed-card]');
    const entry=form&&card?editorEntry(/** @type {HTMLFormElement} */(form).dataset.entry):null;
    if(!entry)return;
    const view=readEditor(form,entry);
    card.querySelector('[data-ed-card-name]').textContent=view.name;
    card.querySelector('[data-ed-card-text]').textContent=view.text;
    const price=/** @type {HTMLElement} */(card.querySelector('[data-ed-card-price]'));price.textContent=cardPrice(entry,view.prices);price.hidden=!price.textContent;
    const img=card.querySelector('img');if(img)img.setAttribute('alt',view.alt);
  };
  /** Aufgeklappte Seiten der Fragen bleiben nach dem Speichern offen. */
  const onToggle=event=>{
    const gruppe=/** @type {HTMLDetailsElement} */(event.target);
    if(gruppe.dataset?.gruppe===undefined)return;
    state.gruppen[gruppe.open?'add':'delete'](gruppe.dataset.gruppe);
  };
  root.addEventListener('toggle',onToggle,true);
  root.addEventListener('click',onClick);
  root.addEventListener('change',onChange);
  root.addEventListener('input',onInput);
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
    if(tab.hidden){state.more=true;renderTabs();}
    tab.focus();selectSection(tab.dataset.section);
  };
  root.addEventListener('submit',onSubmit);
  root.addEventListener('keydown',onKeydown);
  render();
  track(reload());
  return {
    /** Wartet, bis alle laufenden Aktionen fertig sind. */
    async idle(){while(pending.size)await Promise.allSettled([...pending]);},
    open(id){const section=DATENKERN_UI_SECTIONS.find(item=>item.id===id);if(!section||section.owner&&role!=='betreiber')return track(Promise.resolve());state.section=id;return track(reload());},
    destroy(){state.destroyed=true;root.removeEventListener('toggle',onToggle,true);root.removeEventListener('click',onClick);root.removeEventListener('change',onChange);root.removeEventListener('input',onInput);root.removeEventListener('submit',onSubmit);root.removeEventListener('keydown',onKeydown);root.innerHTML='';}
  };
}
