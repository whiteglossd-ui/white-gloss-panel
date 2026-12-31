// Fotos der öffentlichen Webseite austauschen. Der Betreiber lädt ein eigenes Foto hoch, wählt den Ausschnitt und veröffentlicht.
// Entwurf und veröffentlichte Fassung sind getrennt: Hochladen und Verschieben ändern an der Webseite nichts.
// Die Plätze (src/webseite-fotoplaetze.json) und die Vorschaubilder public/webseite-foto-*.webp entstehen aus der Webseite
// (dort `scripts/write-foto-plaetze.mjs --panel <Datei>`). Die Webseite übergeht Plätze, die sie nicht kennt.
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {inspectImage,stripImageMetadata} from '../src/mediathek.mjs';

/** @typedef {{key:string,bereich:string,name:string,breite:number,hoehe:number,hell:number|null}} Platz */
/** @typedef {{sha256:string,fokus:[number,number],alt:string}} Foto */
/** Mitgelieferte Liste: gilt, solange die Webseite ihre eigene nicht liefert. @type {(Platz&{bild:string})[]} */
const EINGEBAUT=JSON.parse(readFileSync(new URL('../src/webseite-fotoplaetze.json',import.meta.url),'utf8'));
export const FOTO_PLAETZE=EINGEBAUT.map(({bild:_bild,...platz})=>Object.freeze(platz));
const SHA256=/^[a-f0-9]{64}$/;

// Die Webseite liefert ihre Fotoplätze selbst (dort `scripts/write-foto-plaetze.mjs`). So zeigt das Panel nach einem
// Umbau der Webseite ohne eigene Änderung die richtigen Plätze.
export const WEBSEITE_URL='https://white-gloss.de';
export const PLAETZE_PATH='/panel-fotoplaetze.json';
const PLAETZE_TTL=10*60_000,PLAETZE_RETRY=60_000,PLAETZE_BYTES=256*1024,VORSCHAU_BYTES=2*1024*1024;
const BILD=/^\/media\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:webp|jpg)$/i;
const text=(/** @type {unknown} */value)=>typeof value==='string'&&value.length>0&&value.length<=100;
const mass=(/** @type {unknown} */value)=>Number.isInteger(value)&&Number(value)>=100&&Number(value)<=8000;
/** Nur eine vollständig gültige Liste zählt. @param {any} value @returns {(Platz&{bild:string})[]|null} */
export function pruefePlaetze(value){
  if(!Array.isArray(value)||!value.length||value.length>200)return null;
  const keys=new Set();
  for(const item of value){
    const {key,bereich,name,breite,hoehe,hell,bild}=item??{};
    if(typeof key!=='string'||!/^[a-z0-9-]{1,60}$/.test(key)||keys.has(key)||!text(bereich)||!text(name)||!mass(breite)||!mass(hoehe)
      ||!(hell===null||Number.isInteger(hell)&&hell>0&&hell<=255)||typeof bild!=='string'||!BILD.test(bild))return null;
    keys.add(key);
  }
  return value.map(({key,bereich,name,breite,hoehe,hell,bild})=>({key,bereich,name,breite,hoehe,hell,bild}));
}
/** @type {WeakMap<object,{until:number,liste:(Platz&{bild:string})[]}>} */
const geladen=new WeakMap();
/** @param {any} env ohne `websiteFetch` gilt die mitgelieferte Liste */
async function ladePlaetze(env){
  if(!env.websiteFetch)return EINGEBAUT;
  const alt=geladen.get(env);
  if(alt&&Date.now()<alt.until)return alt.liste;
  try{
    const antwort=await env.websiteFetch(WEBSEITE_URL+PLAETZE_PATH,{redirect:'error',signal:AbortSignal.timeout(4_000)});
    const raw=antwort.ok?await antwort.text():'',liste=raw.length<=PLAETZE_BYTES?pruefePlaetze(JSON.parse(raw)):null;
    if(!liste)throw Error('ungueltig');
    geladen.set(env,{until:Date.now()+PLAETZE_TTL,liste});return liste;
  }catch{
    // Hat ein paralleler Abruf inzwischen eine Liste geholt, bleibt diese.
    const jetzt=geladen.get(env);
    if(jetzt&&jetzt!==alt)return jetzt.liste;
    const liste=alt?.liste??EINGEBAUT;
    geladen.set(env,{until:Date.now()+PLAETZE_RETRY,liste});return liste;
  }
}
/** Plätze für die Oberfläche. `vorschau`: ursprüngliches Bild, mitgeliefert oder von der Webseite geholt. @param {any} env */
export async function fotoPlaetze(env){
  const bekannt=new Map(EINGEBAUT.map(platz=>[platz.key,platz.bild]));
  return (await ladePlaetze(env)).map(({bild,...platz})=>({...platz,vorschau:bekannt.get(platz.key)===bild?`/webseite-foto-${platz.key}.webp`:`/api/webseite-live/original/${platz.key}`}));
}
/** Ursprüngliches Bild eines Platzes von der Webseite, für Plätze ohne mitgelieferte Vorschau. @param {any} env @param {string} key */
export async function originalResponse(env,key){
  const platz=(await ladePlaetze(env)).find(item=>item.key===key),fehlt=()=>Response.json({error:'Foto nicht gefunden.'},{status:404,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  if(!platz||!env.websiteFetch)return fehlt();
  try{
    const antwort=await env.websiteFetch(WEBSEITE_URL+platz.bild,{redirect:'error',signal:AbortSignal.timeout(8_000)}),type=antwort.headers.get('content-type')?.split(';')[0]??'';
    if(!antwort.ok||!['image/webp','image/jpeg'].includes(type))return fehlt();
    const bytes=new Uint8Array(await antwort.arrayBuffer());
    if(bytes.byteLength>VORSCHAU_BYTES)return fehlt();
    return new Response(bytes,{headers:{'Content-Type':type,'Cache-Control':'private, max-age=3600','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
  }catch{return fehlt();}
}
/** Das Panel verkleinert vor dem Hochladen auf 2400 Pixel. Mehr nimmt auch die Webseite nicht an. */
export const FOTO_BYTES=8*1024*1024;
const MIN_SIDE=300;

export const webseiteFotoSchema=[
  `CREATE TABLE IF NOT EXISTS webseite_fotodateien(sha256 TEXT PRIMARY KEY CHECK(length(sha256)=64),file_id TEXT NOT NULL UNIQUE,byte_size INTEGER NOT NULL,width INTEGER NOT NULL,height INTEGER NOT NULL,created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS webseite_foto_entwurf(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,fotos TEXT NOT NULL)`
];

/** @param {any} env @param {Record<string,Foto>} online */
export async function readEntwurf(env,online){
  const row=await env.DB.prepare('SELECT version,fotos FROM webseite_foto_entwurf WHERE id=1').first();
  return {version:row?.version??0,/** @type {Record<string,Foto>} */fotos:row?JSON.parse(row.fotos):online};
}
/** Nur schreiben, wenn seit dem Anzeigen niemand anders geändert hat. @param {any} env @param {number} version @param {Record<string,Foto>} fotos @returns {Promise<boolean>} */
export async function saveEntwurf(env,version,fotos){
  const statement=version===0
    ?env.DB.prepare('INSERT INTO webseite_foto_entwurf(id,version,fotos) VALUES(1,1,?) ON CONFLICT(id) DO NOTHING').bind(JSON.stringify(fotos))
    :env.DB.prepare('UPDATE webseite_foto_entwurf SET version=version+1,fotos=? WHERE id=1 AND version=?').bind(JSON.stringify(fotos),version);
  return (await statement.run()).meta.changes>0;
}

/** @param {any} env @param {any} value @returns {Promise<Foto|string>} geprüftes Foto oder Meldung */
export async function checkFoto(env,value){
  const {sha256,fokus,alt}=value??{};
  if(typeof sha256!=='string'||!SHA256.test(sha256)||!await env.DB.prepare('SELECT 1 FROM webseite_fotodateien WHERE sha256=?').bind(sha256).first())return 'Foto nicht gefunden. Bitte noch einmal hochladen.';
  if(!Array.isArray(fokus)||fokus.length!==2||!fokus.every(part=>Number.isInteger(part)&&part>=0&&part<=100))return 'Ausschnitt ist ungültig.';
  const text=typeof alt==='string'?alt.replace(/\s+/g,' ').trim():'';
  if(text.length>200)return 'Die Beschreibung darf höchstens 200 Zeichen haben.';
  return {sha256,fokus:[fokus[0],fokus[1]],alt:text};
}
export const isPlatz=async(/** @type {any} */env,/** @type {unknown} */key)=>(await ladePlaetze(env)).some(platz=>platz.key===key);
export const gleichesFoto=(/** @type {Foto|undefined} */a,/** @type {Foto|undefined} */b)=>JSON.stringify(a?[a.sha256,a.fokus,a.alt]:null)===JSON.stringify(b?[b.sha256,b.fokus,b.alt]:null);

/** Bereinigt (ohne Standort und Kameradaten) ablegen. Dasselbe Foto wird nur einmal gespeichert. @param {any} env @param {Uint8Array} bytes */
export async function storeFoto(env,bytes){
  const info=inspectImage(bytes);
  if(info.mime!=='image/jpeg')throw Object.assign(Error('Bitte ein Foto als JPG verwenden.'),{status:415});
  if(Math.min(info.width,info.height)<MIN_SIDE)throw Object.assign(Error(`Das Foto ist zu klein. Jede Seite braucht mindestens ${MIN_SIDE} Pixel.`),{status:422});
  const clean=stripImageMetadata(bytes),sha256=createHash('sha256').update(clean).digest('hex');
  if(!await env.DB.prepare('SELECT 1 FROM webseite_fotodateien WHERE sha256=?').bind(sha256).first()){
    const id=randomUUID();await env.BUCKET.put(id,clean,{httpMetadata:{contentType:'image/jpeg'}});
    await env.DB.prepare('INSERT INTO webseite_fotodateien(sha256,file_id,byte_size,width,height,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(sha256) DO NOTHING').bind(sha256,id,clean.length,info.width,info.height,new Date().toISOString()).run();
  }
  return {sha256,width:info.width,height:info.height};
}
/** @param {any} env @param {string} sha256 @param {string} cache */
export async function fotoResponse(env,sha256,cache){
  const row=SHA256.test(sha256)?await env.DB.prepare('SELECT file_id FROM webseite_fotodateien WHERE sha256=?').bind(sha256).first():null,file=row&&await env.BUCKET.get(row.file_id);
  if(!file)return Response.json({error:'Foto nicht gefunden.'},{status:404,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  return new Response(file.body,{headers:{'Content-Type':'image/jpeg','Cache-Control':cache,'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
}
