// Preise und Fotos der öffentlichen Webseite: Der Betreiber ändert sie im Panel, prüft die Unterschiede und veröffentlicht.
// Jede Veröffentlichung ist eine neue, unveränderliche Fassung. Frühere Fassungen lassen sich wieder veröffentlichen.
// Die Webseite holt die neueste Fassung selbst ab (server-zu-server, signiert) und meldet, welche sie gerade zeigt.
// Pakete, Größenfaktoren und die Extras des Preis-Konfigurators gehören nicht hierher: Sie kommen aus der Fassung unter „Webseite & Preise“,
// damit jeder Preis genau eine Quelle hat. Unabhängig vom Datenkern: Ohne Veröffentlichung ist „live“ null, die Webseite bleibt bei ihren eingebauten Preisen und Fotos.
import {catalogPrice,extras,fassungPriceIds,websiteServicePrices} from '../src/catalog.mjs';
import {readServicePrices} from '../src/worker.mjs';
import {signFassung,websiteAccess} from './website-fassung.mjs';
import {FOTO_BYTES,checkFoto,fotoPlaetze,fotoResponse,originalResponse,gleichesFoto,isPlatz,readEntwurf,saveEntwurf,storeFoto,webseiteFotoSchema} from './webseite-fotos.mjs';

export const WEBSEITE_PROTOCOL='white-gloss-webseite/v1';
export const WEBSEITE_SIGNATURE_HEADER='x-white-gloss-signatur';
export const WEBSEITE_REVISION_HEADER='x-white-gloss-revision';
const root='/api/webseite-live',fotoRoot=root+'/foto',originalRoot=root+'/original/',HISTORY=12,SEEN_MS=5*60_000;

/** Preise, die nur auf der Webseite stehen (Tabelle Lederreparatur). Ausgangswert = heutiger Stand der Webseite in Euro. */
export const NUR_WEBSEITE=Object.freeze([
  {key:'naht',name:'Riss oder offene Naht',euro:159},
  {key:'lenkrad',name:'Lenkrad-Leder',euro:179},
  {key:'farbe',name:'Farbauffrischung Sitzfläche',euro:189}
]);
// Nicht buchbare und ausgelaufene Leistungen haben im Panel keinen änderbaren Preis; dort gilt der eingebaute Wert der Webseite.
const KATALOG=extras.filter(item=>item.requestable!==false&&!item.retired&&!fassungPriceIds.includes(item.id)).map(item=>({key:item.id,item}));

export const webseiteLiveSchema=[
  `CREATE TABLE IF NOT EXISTS webseite_fassungen(revision INTEGER PRIMARY KEY CHECK(revision>0),inhalt TEXT NOT NULL,published_at TEXT NOT NULL,aus_revision INTEGER)`,
  `CREATE TRIGGER IF NOT EXISTS webseite_fassung_unveraenderlich BEFORE UPDATE ON webseite_fassungen BEGIN SELECT RAISE(ABORT,'Veröffentlichte Fassungen sind unveränderlich'); END`,
  `CREATE TRIGGER IF NOT EXISTS webseite_fassung_bleibt BEFORE DELETE ON webseite_fassungen BEGIN SELECT RAISE(ABORT,'Veröffentlichte Fassungen werden nicht gelöscht'); END`,
  `CREATE TABLE IF NOT EXISTS webseite_abruf(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,seen_at TEXT NOT NULL)`
];
export async function prepareWebseiteLive(env){await env.DB.batch([...webseiteLiveSchema,...webseiteFotoSchema].map(sql=>env.DB.prepare(sql)));}

const response=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
class LiveError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const need=(ok,message,status)=>{if(!ok)throw new LiveError(message,status);};
const parse=row=>row?{revision:row.revision,fotos:{},...JSON.parse(row.inhalt),publishedAt:row.published_at,ausRevision:row.aus_revision}:null;
const latest=async env=>parse(await env.DB.prepare('SELECT * FROM webseite_fassungen ORDER BY revision DESC LIMIT 1').first());

/** Preise, die die Webseite ohne Veröffentlichung zeigt (Cent). */
export function eingebautePreise(){
  return {...Object.fromEntries(KATALOG.map(({key,item})=>[key,websiteServicePrices[item.id]])),...Object.fromEntries(NUR_WEBSEITE.map(item=>[item.key,item.euro*100]))};
}
const wholeEuro=cents=>Number.isSafeInteger(cents)&&cents%100===0&&cents>=100&&cents<=2_000_000;

/** Alles, was die Oberfläche braucht: Zeilen mit „jetzt auf der Webseite“ und „im Panel“, Verlauf, Rückmeldung der Webseite. */
export async function readWebseiteLive(env){
  const [current,servicePrices,rows,seen,plaetze]=await Promise.all([
    latest(env),readServicePrices(env),
    env.DB.prepare('SELECT * FROM webseite_fassungen ORDER BY revision DESC LIMIT ?').bind(HISTORY).all(),
    env.DB.prepare('SELECT revision,seen_at FROM webseite_abruf WHERE id=1').first(),
    fotoPlaetze(env)
  ]);
  const online={...eingebautePreise(),...current?.preise},verlauf=rows.results.map(parse);
  const fotosOnline=current?.fotos??{},entwurf=await readEntwurf(env,fotosOnline);
  return {
    revision:current?.revision??0,publishedAt:current?.publishedAt??null,preisVersion:servicePrices.version,
    preise:[
      ...KATALOG.map(({key,item})=>({key,name:item.name,online:online[key],panel:catalogPrice({...item,priceCents:websiteServicePrices[item.id]},servicePrices.prices),nurWebseite:false})),
      ...NUR_WEBSEITE.map(({key,name})=>({key,name,online:online[key],panel:null,nurWebseite:true}))
    ],
    // Nur Fassungen mit anderen Preisen als die jeweils neuere: Reine Foto-Änderungen gehören nicht in die Preisliste.
    verlauf:verlauf.filter((item,index)=>index===0||JSON.stringify(item.preise)!==JSON.stringify(verlauf[index-1].preise)).map(({revision,publishedAt,ausRevision,preise})=>({revision,publishedAt,ausRevision,preise})),
    fotoVersion:entwurf.version,
    fotos:plaetze.map(platz=>{
      const jetzt=fotosOnline[platz.key],neu=entwurf.fotos[platz.key];
      return {...platz,online:jetzt??null,entwurf:neu??null,geaendert:!gleichesFoto(jetzt,neu),vorher:verlauf.map(item=>item.fotos[platz.key]).find(foto=>foto&&!gleichesFoto(foto,neu)&&!gleichesFoto(foto,jetzt))??null};
    }),

    webseite:seen?{revision:seen.revision,seenAt:seen.seen_at}:null
  };
}

async function publish(env,inhalt,basis,{ausRevision=null,preisVersion=null,fotoVersion=null}={}){
  const now=new Date().toISOString();
  // Nur wenn seit dem Anzeigen niemand anders veröffentlicht oder die geprüften Preise oder Fotos geändert hat.
  // Prüfung und Eintrag sind ein einziger Schritt.
  const result=await env.DB.prepare('INSERT INTO webseite_fassungen(revision,inhalt,published_at,aus_revision) SELECT ?,?,?,? WHERE (SELECT COALESCE(MAX(revision),0) FROM webseite_fassungen)=? AND (? IS NULL OR (SELECT version FROM service_prices WHERE id=1)=?) AND (? IS NULL OR COALESCE((SELECT version FROM webseite_foto_entwurf WHERE id=1),0)=?)')
    .bind(basis+1,JSON.stringify(inhalt),now,ausRevision,basis,preisVersion,preisVersion,fotoVersion,fotoVersion).run();
  need(result.meta.changes>0,'Inzwischen wurde auf einem anderen Gerät etwas geändert. Bitte neu laden und noch einmal prüfen.',409);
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
  await publish(env,{...rest,preise},input.revision,{preisVersion:state.preisVersion});
}
/** Übrige Inhalte der aktuellen Fassung bleiben beim Veröffentlichen von Preisen erhalten. */
async function contentOf(env,revision=null){
  const row=revision===null?await env.DB.prepare('SELECT inhalt FROM webseite_fassungen ORDER BY revision DESC LIMIT 1').first():await env.DB.prepare('SELECT inhalt FROM webseite_fassungen WHERE revision=?').bind(revision).first();
  return row?JSON.parse(row.inhalt):{};
}

/** Ein Platz im Entwurf: neues Foto, anderer Ausschnitt oder `null` für das eingebaute Bild. */
async function draftFoto(env,input){
  need(await isPlatz(env,input.platz),'Dieser Fotoplatz ist nicht bekannt.');
  const online=(await latest(env))?.fotos??{},entwurf=await readEntwurf(env,online),fotos={...entwurf.fotos};
  if(input.foto===null)delete fotos[input.platz];
  else{const foto=await checkFoto(env,input.foto);if(typeof foto==='string')throw new LiveError(foto);fotos[input.platz]=foto;}
  need(input.fotoVersion===entwurf.version&&await saveEntwurf(env,entwurf.version,fotos),'Die Fotos wurden auf einem anderen Gerät geändert. Bitte neu laden.',409);
}
async function publishFotos(env,input){
  const state=await readWebseiteLive(env),geaendert=state.fotos.filter(platz=>platz.geaendert);
  need(input.fotoVersion===state.fotoVersion,'Die Fotos wurden auf einem anderen Gerät geändert. Bitte neu laden.',409);
  need(geaendert.length>0,'Die Webseite zeigt diese Fotos schon.',409);
  const ohneText=geaendert.find(platz=>platz.entwurf&&!platz.entwurf.alt);
  need(!ohneText,`„${ohneText?.name}“: Bitte kurz beschreiben, was auf dem Foto zu sehen ist.`);
  // Plätze, die gerade nicht in der Liste stehen (z. B. Webseite nicht erreichbar), behalten ihr veröffentlichtes Foto.
  const bekannt=new Set(state.fotos.map(platz=>platz.key)),uebrige=Object.entries((await latest(env))?.fotos??{}).filter(([key])=>!bekannt.has(key));
  const fotos=Object.fromEntries([...uebrige,...state.fotos.filter(platz=>platz.entwurf).map(platz=>[platz.key,platz.entwurf])]);
  await publish(env,{preise:eingebautePreise(),...await contentOf(env),fotos},input.revision,{fotoVersion:state.fotoVersion});
}
async function upload(env,request){
  need(request.headers.get('origin')===env.PANEL_ORIGIN&&request.headers.get('content-type')==='image/jpeg','Bitte ein Foto als JPG hochladen.',415);
  const bytes=new Uint8Array(await request.arrayBuffer());need(bytes.length>0&&bytes.length<=FOTO_BYTES,'Das Foto ist zu groß.',413);
  try{return response(await storeFoto(env,bytes));}
  catch(error){if(error.status)return response({error:error.message},error.status);throw error;}
}

/** Nur für den angemeldeten Betreiber: Stand lesen, veröffentlichen, frühere Fassung wieder veröffentlichen, Fotos vorbereiten. */
export async function handleWebseiteLive(env,request,isOwner){
  if(!isOwner)return response({error:'Nur für den Betreiber.'},403);
  const path=new URL(request.url).pathname;
  try{
    if(path===fotoRoot&&request.method==='POST')return await upload(env,request);
    if(path.startsWith(originalRoot)&&request.method==='GET')return await originalResponse(env,path.slice(originalRoot.length));
    if(path!==root){need(request.method==='GET'&&path.startsWith(fotoRoot+'/'),'Nicht gefunden.',404);return await fotoResponse(env,path.slice(fotoRoot.length+1),'private, max-age=86400');}
    if(request.method==='GET')return response(await readWebseiteLive(env));
    need(request.method==='POST','Methode nicht erlaubt.',405);
    need(request.headers.get('origin')===env.PANEL_ORIGIN&&request.headers.get('content-type')?.startsWith('application/json'),'Ungültiger Ursprung.',403);
    const raw=await request.text();need(raw.length<=16_000,'Anfrage zu groß.',413);
    let input;try{input=JSON.parse(raw);}catch{input=null;}
    need(input&&typeof input==='object'&&Number.isSafeInteger(input.revision)&&input.revision>=0,'Angezeigte Fassung fehlt.');
    if(input.action==='publish')await publishPrices(env,input);
    else if(input.action==='foto')await draftFoto(env,input);
    else if(input.action==='fotos-veroeffentlichen')await publishFotos(env,input);
    else if(input.action==='restore'){
      need(Number.isSafeInteger(input.aus)&&input.aus>=1&&input.aus<input.revision,'Diese Fassung ist nicht verfügbar.');
      const {preise}=await contentOf(env,input.aus);need(preise,'Diese Fassung ist nicht verfügbar.',404);
      await publish(env,{...await contentOf(env),preise},input.revision,{ausRevision:input.aus});
    }else throw new LiveError('Unbekannte Aktion.');
    return response(await readWebseiteLive(env));
  }catch(error){if(error instanceof LiveError)return response({error:error.message},error.status);throw error;}
}
export const isWebseiteLivePath=path=>path===root||path===fotoRoot||path.startsWith(fotoRoot+'/')||path.startsWith(originalRoot);

/** Abruf durch die Webseite: signierter Text der neuesten Fassung. Preise dort in ganzen Euro. */
export async function handleWebseiteAbruf(env,request){
  const access=await websiteAccess(env,request,{datenkern:false});
  if(access instanceof Response)return access;
  const reported=Number(request.headers.get(WEBSEITE_REVISION_HEADER)??NaN),now=new Date();
  if(Number.isSafeInteger(reported)&&reported>=0)
    await env.DB.prepare('INSERT INTO webseite_abruf(id,revision,seen_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,seen_at=excluded.seen_at WHERE revision<>excluded.revision OR seen_at<?')
      .bind(reported,now.toISOString(),new Date(now.getTime()-SEEN_MS).toISOString()).run();
  // Ältere Fassungen nennen noch Preise, die inzwischen aus „Webseite & Preise“ kommen. Die gibt es hier nicht mehr, sonst gälten zwei Quellen.
  const current=await latest(env),erlaubt=eingebautePreise();
  const live=current?{revision:current.revision,publishedAt:current.publishedAt,preise:Object.fromEntries(Object.entries(current.preise).filter(([key])=>Object.hasOwn(erlaubt,key)).map(([key,cents])=>[key,cents/100])),fotos:current.fotos}:null;
  const raw=JSON.stringify({protocol:WEBSEITE_PROTOCOL,issuedAt:now.toISOString(),live});
  return new Response(raw,{status:200,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',[WEBSEITE_SIGNATURE_HEADER]:signFassung(raw,access.expected)}});
}
/** Ein Foto für den Webseiten-Server. Nur mit demselben Schlüssel wie der Abruf der Fassung. */
export const WEBSEITE_FOTO_PATH='/api/website/foto/';
export async function handleWebseiteFoto(env,request){
  const access=await websiteAccess(env,request,{datenkern:false});
  return access instanceof Response?access:fotoResponse(env,new URL(request.url).pathname.slice(WEBSEITE_FOTO_PATH.length),'no-store');
}
