// Startbestand der Webseite im Panel: die heutigen Texte, damit Lars sie bearbeiten kann, statt sie neu zu tippen.
// Die JSON-Datei entsteht im Webseiten-Repo. Nie von Hand ändern: Danach gälte ein unbearbeiteter Eintrag als geändert.
// Ändern sich die Texte der Webseite, kommt der bisherige Wortlaut in webseite-startbestand-frueher.json. Sonst gälte er in einer
// bestehenden Freigabe als Änderung von Lars, und die Webseite zeigte wieder den alten Text.
// Ausnahme seit 24.12.2026: Die Google-Beschreibung von /preise ist auf der Webseite länger als die hier erlaubten 160 Zeichen. Das
// Panel behält die kürzere Fassung davor.
// Hier steht nur, was das Panel daran anpassen muss, damit seine Regeln (ein Suchbegriff je Seite) gelten.
import {readFileSync} from 'node:fs';

/** @type {{leistungen:any[],seiten:any[],bausteine:any[],ortsseiten:any[],faq:any[],ausgelassen:{id:string,grund:string}[]}} */
const roh=JSON.parse(readFileSync(new URL('./webseite-startbestand.json',import.meta.url),'utf8'));

// „Fahrzeugaufbereitung Horb“ ist im Panel schon beim Preis-Konfigurator vergeben. Der Suchbegriff steht nirgends auf der Webseite.
const SUCHBEGRIFFE=new Map([['startseite','fahrzeugaufbereitung horb am neckar']]);
const seite=(/** @type {any} */item)=>SUCHBEGRIFFE.has(item.id)?{...item,seo:{...item.seo,focusKeyword:SUCHBEGRIFFE.get(item.id)}}:item;

/** @type {{leistungen:any[],seiten:any[],bausteine:any[],ortsseiten:any[],faq:any[]}} */
export const WEBSEITE_STARTBESTAND={leistungen:roh.leistungen,seiten:roh.seiten.map(seite),bausteine:roh.bausteine,ortsseiten:roh.ortsseiten,faq:roh.faq};

/** Seiten, die es auf der Webseite gibt, die das Panel aber noch nicht bearbeiten kann (feste Preise im Text). Fragen dürfen dort stehen. */
const eigene=new Set([...roh.leistungen,...roh.seiten,...roh.ortsseiten].map(item=>item.seo.path));
export const WEITERE_WEBSEITEN_PFADE=Object.freeze([...new Set(roh.faq.flatMap(item=>item.seiten))].filter(pfad=>!eigene.has(pfad)).sort());

/** Frühere eingebaute Fassungen: Teil → Kennung → Feld (SEO als „seo.title“) → Texte. @type {Record<string,Record<string,Record<string,string[]>>>} */
export const WEBSEITE_FRUEHER=JSON.parse(readFileSync(new URL('./webseite-startbestand-frueher.json',import.meta.url),'utf8'));

/**
 * Setzt in einem Eintrag jedes Feld, das noch wörtlich eine frühere eingebaute Fassung ist, auf den heutigen Text der Webseite.
 * Eigene Texte von Lars bleiben unberührt.
 * @template {Record<string,any>} T @param {string} teil @param {T} eintrag @param {readonly any[]} [heute] @returns {T}
 */
export function aufHeutigenStand(teil,eintrag,heute=/** @type {any} */(WEBSEITE_STARTBESTAND)[teil]){
  const frueher=WEBSEITE_FRUEHER[teil]?.[eintrag.id],start=heute?.find(item=>item.id===eintrag.id);
  if(!frueher||!start)return eintrag;
  /** @type {any} */ const neu={...eintrag,...(eintrag.seo?{seo:{...eintrag.seo}}:{})};
  for(const [feld,texte] of Object.entries(frueher)){
    const [ziel,quelle,key]=feld.startsWith('seo.')?[neu.seo,start.seo,feld.slice(4)]:[neu,start,feld];
    if(ziel&&texte.includes(ziel[key]))ziel[key]=quelle[key];
  }
  return neu;
}

/** Zeilen für den Datenkern in der Form der Tabellen. @returns {{table:string,values:Record<string,any>}[]} */
export function webseiteStartzeilen(){
  const seo=(/** @type {any} */value)=>({path:value.path,seo_title:value.title,seo_description:value.description,canonical_path:value.canonicalPath,
    schema_type:value.schemaType,focus_keyword:value.focusKeyword,llms_summary:value.llmsSummary});
  const {leistungen,seiten,bausteine,ortsseiten,faq}=WEBSEITE_STARTBESTAND,rang=(/** @type {number} */index)=>1000+index*10;
  return [
    ...leistungen.map((item,index)=>({table:'dk_services',values:{id:item.id,label:item.label,summary:item.summary,body:item.body,package_id:item.packageId,media_ids:'[]',sort_order:rang(index),...seo(item.seo)}})),
    ...seiten.map((item,index)=>({table:'dk_contents',values:{id:item.id,kind:'seite',title:item.title,body:item.body,media_ids:'[]',sort_order:rang(index),...seo(item.seo)}})),
    ...bausteine.map((item,index)=>({table:'dk_contents',values:{id:item.id,kind:'baustein',title:item.title,body:item.body,media_ids:'[]',sort_order:rang(seiten.length+index)}})),
    ...ortsseiten.map((item,index)=>({table:'dk_location_pages',values:{id:item.id,place_id:item.placeId,name:item.name,intro:item.intro,body:item.body,media_ids:'[]',sort_order:rang(index),...seo(item.seo)}})),
    ...faq.map((item,index)=>({table:'dk_faq',values:{id:item.id,question:item.frage,answer:item.antwort,shown_on:JSON.stringify(item.seiten),sort_order:rang(index)}}))
  ];
}
