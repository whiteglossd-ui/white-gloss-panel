// Preise für die öffentliche Webseite: Der Betreiber ändert sie unter „Dienstleistungen“, prüft die Unterschiede und veröffentlicht.
// Jede Veröffentlichung ist eine neue, unveränderliche Fassung. Frühere Fassungen lassen sich wieder veröffentlichen.
// Die Webseite holt die neueste Fassung selbst ab (server-zu-server, signiert) und meldet, welche sie gerade zeigt.
// Unabhängig vom Datenkern und vom V10-Gate: Ohne Veröffentlichung ist „live“ null, die Webseite bleibt bei ihren eingebauten Preisen.
import {catalogPrice,extras,packages,websiteServicePrices} from '../src/catalog.mjs';
import {readServicePrices} from '../src/worker.mjs';
import {signFassung,websiteAccess} from './website-fassung.mjs';

export const WEBSEITE_PROTOCOL='white-gloss-webseite/v1';
export const WEBSEITE_SIGNATURE_HEADER='x-white-gloss-signatur';
export const WEBSEITE_REVISION_HEADER='x-white-gloss-revision';
const root='/api/webseite-live',HISTORY=12,SEEN_MS=5*60_000;

/** Schlüssel der Webseite (`src/data/prices.ts` dort), wo er von der Kennung im Panel abweicht. */
const WEBSITE_KEYS={'leder-repair':'lederRepair','stoff-loch':'stoffLoch'};
/** Preise, die nur auf der Webseite stehen (Tabelle Lederreparatur). Ausgangswert = heutiger Stand der Webseite in Euro. */
export const NUR_WEBSEITE=Object.freeze([
  {key:'naht',name:'Riss oder offene Naht',euro:159},
  {key:'lenkrad',name:'Lenkrad-Leder',euro:179},
  {key:'farbe',name:'Farbauffrischung Sitzfläche',euro:189}
]);
// Nicht buchbare und ausgelaufene Leistungen haben im Panel keinen änderbaren Preis; dort gilt der eingebaute Wert der Webseite.
const KATALOG=[...packages,...extras].filter(item=>item.requestable!==false&&!item.retired).map(item=>({key:WEBSITE_KEYS[item.id]??item.id,item}));

export const webseiteLiveSchema=[
  `CREATE TABLE IF NOT EXISTS webseite_fassungen(revision INTEGER PRIMARY KEY CHECK(revision>0),inhalt TEXT NOT NULL,published_at TEXT NOT NULL,aus_revision INTEGER)`,
  `CREATE TRIGGER IF NOT EXISTS webseite_fassung_unveraenderlich BEFORE UPDATE ON webseite_fassungen BEGIN SELECT RAISE(ABORT,'Veröffentlichte Fassungen sind unveränderlich'); END`,
  `CREATE TRIGGER IF NOT EXISTS webseite_fassung_bleibt BEFORE DELETE ON webseite_fassungen BEGIN SELECT RAISE(ABORT,'Veröffentlichte Fassungen werden nicht gelöscht'); END`,
  `CREATE TABLE IF NOT EXISTS webseite_abruf(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,seen_at TEXT NOT NULL)`
];
export async function prepareWebseiteLive(env){await env.DB.batch(webseiteLiveSchema.map(sql=>env.DB.prepare(sql)));}

const response=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
class LiveError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const need=(ok,message,status)=>{if(!ok)throw new LiveError(message,status);};
const parse=row=>row?{revision:row.revision,...JSON.parse(row.inhalt),publishedAt:row.published_at,ausRevision:row.aus_revision}:null;
const latest=async env=>parse(await env.DB.prepare('SELECT * FROM webseite_fassungen ORDER BY revision DESC LIMIT 1').first());

/** Preise, die die Webseite ohne Veröffentlichung zeigt (Cent). */
export function eingebautePreise(){
  return {...Object.fromEntries(KATALOG.map(({key,item})=>[key,websiteServicePrices[item.id]])),...Object.fromEntries(NUR_WEBSEITE.map(item=>[item.key,item.euro*100]))};
}
const wholeEuro=cents=>Number.isSafeInteger(cents)&&cents%100===0&&cents>=100&&cents<=2_000_000;

/** Alles, was die Oberfläche braucht: Zeilen mit „jetzt auf der Webseite“ und „im Panel“, Verlauf, Rückmeldung der Webseite. */
export async function readWebseiteLive(env){
  const [current,servicePrices,rows,seen]=await Promise.all([
    latest(env),readServicePrices(env),
    env.DB.prepare('SELECT * FROM webseite_fassungen ORDER BY revision DESC LIMIT ?').bind(HISTORY).all(),
    env.DB.prepare('SELECT revision,seen_at FROM webseite_abruf WHERE id=1').first()
  ]);
  const online={...eingebautePreise(),...current?.preise};
  return {
    revision:current?.revision??0,publishedAt:current?.publishedAt??null,preisVersion:servicePrices.version,
    preise:[
      ...KATALOG.map(({key,item})=>({key,name:item.name,online:online[key],panel:catalogPrice({...item,priceCents:websiteServicePrices[item.id]},servicePrices.prices),nurWebseite:false})),
      ...NUR_WEBSEITE.map(({key,name})=>({key,name,online:online[key],panel:null,nurWebseite:true}))
    ],
    verlauf:rows.results.map(parse).map(({revision,publishedAt,ausRevision,preise})=>({revision,publishedAt,ausRevision,preise})),
    webseite:seen?{revision:seen.revision,seenAt:seen.seen_at}:null
  };
}

async function publish(env,inhalt,basis,ausRevision=null){
  const now=new Date().toISOString();
  // Nur wenn seit dem Anzeigen niemand anders veröffentlicht hat. Prüfung und Eintrag sind ein einziger Schritt.
  const result=await env.DB.prepare('INSERT INTO webseite_fassungen(revision,inhalt,published_at,aus_revision) SELECT ?,?,?,? WHERE (SELECT COALESCE(MAX(revision),0) FROM webseite_fassungen)=?')
    .bind(basis+1,JSON.stringify(inhalt),now,ausRevision,basis).run();
  need(result.meta.changes>0,'Inzwischen wurde auf einem anderen Gerät veröffentlicht. Bitte neu laden und noch einmal prüfen.',409);
}

async function publishPrices(env,input){
  const state=await readWebseiteLive(env);
  need(input.preisVersion===state.preisVersion,'Die Preise wurden inzwischen geändert. Bitte neu laden und noch einmal prüfen.',409);
  const extra=input.nurWebseite;
  need(extra&&typeof extra==='object'&&!Array.isArray(extra)&&Object.keys(extra).sort().join()===NUR_WEBSEITE.map(item=>item.key).sort().join(),'Preise der Lederreparatur fehlen.');
  const preise={};
  for(const row of state.preise){
    const cents=row.nurWebseite?extra[row.key]:row.panel;
    need(wholeEuro(cents),`„${row.name}“: Auf der Webseite sind nur ganze Euro von 1 bis 20.000 möglich. Bitte zuerst den Preis ändern.`);
    preise[row.key]=cents;
  }
  need(state.preise.some(row=>row.online!==preise[row.key]),'Die Webseite zeigt diese Preise schon.',409);
  const {preise:_old,...rest}=await contentOf(env);
  await publish(env,{...rest,preise},input.revision);
}
/** Übrige Inhalte der aktuellen Fassung bleiben beim Veröffentlichen von Preisen erhalten. */
async function contentOf(env,revision=null){
  const row=revision===null?await env.DB.prepare('SELECT inhalt FROM webseite_fassungen ORDER BY revision DESC LIMIT 1').first():await env.DB.prepare('SELECT inhalt FROM webseite_fassungen WHERE revision=?').bind(revision).first();
  return row?JSON.parse(row.inhalt):{};
}

/** Nur für den angemeldeten Betreiber: Stand lesen, veröffentlichen, frühere Fassung wieder veröffentlichen. */
export async function handleWebseiteLive(env,request,isOwner){
  if(!isOwner)return response({error:'Nur für den Betreiber.'},403);
  try{
    if(request.method==='GET')return response(await readWebseiteLive(env));
    need(request.method==='POST','Methode nicht erlaubt.',405);
    need(request.headers.get('origin')===env.PANEL_ORIGIN&&request.headers.get('content-type')?.startsWith('application/json'),'Ungültiger Ursprung.',403);
    const raw=await request.text();need(raw.length<=16_000,'Anfrage zu groß.',413);
    let input;try{input=JSON.parse(raw);}catch{input=null;}
    need(input&&typeof input==='object'&&Number.isSafeInteger(input.revision)&&input.revision>=0,'Angezeigte Fassung fehlt.');
    if(input.action==='publish')await publishPrices(env,input);
    else if(input.action==='restore'){
      need(Number.isSafeInteger(input.aus)&&input.aus>=1&&input.aus<input.revision,'Diese Fassung ist nicht verfügbar.');
      const {preise}=await contentOf(env,input.aus);need(preise,'Diese Fassung ist nicht verfügbar.',404);
      await publish(env,{...await contentOf(env),preise},input.revision,input.aus);
    }else throw new LiveError('Unbekannte Aktion.');
    return response(await readWebseiteLive(env));
  }catch(error){if(error instanceof LiveError)return response({error:error.message},error.status);throw error;}
}
export const isWebseiteLivePath=path=>path===root;

/** Abruf durch die Webseite: signierter Text der neuesten Fassung. Preise dort in ganzen Euro. */
export async function handleWebseiteAbruf(env,request){
  const access=await websiteAccess(env,request,{datenkern:false});
  if(access instanceof Response)return access;
  const reported=Number(request.headers.get(WEBSEITE_REVISION_HEADER)??NaN),now=new Date();
  if(Number.isSafeInteger(reported)&&reported>=0)
    await env.DB.prepare('INSERT INTO webseite_abruf(id,revision,seen_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,seen_at=excluded.seen_at WHERE revision<>excluded.revision OR seen_at<?')
      .bind(reported,now.toISOString(),new Date(now.getTime()-SEEN_MS).toISOString()).run();
  const current=await latest(env);
  const live=current?{revision:current.revision,publishedAt:current.publishedAt,preise:Object.fromEntries(Object.entries(current.preise).map(([key,cents])=>[key,cents/100]))}:null;
  const raw=JSON.stringify({protocol:WEBSEITE_PROTOCOL,issuedAt:now.toISOString(),live});
  return new Response(raw,{status:200,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',[WEBSEITE_SIGNATURE_HEADER]:signFassung(raw,access.expected)}});
}
