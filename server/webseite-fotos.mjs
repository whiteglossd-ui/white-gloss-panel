// Fotos der öffentlichen Webseite austauschen. Der Betreiber lädt ein eigenes Foto hoch, wählt den Ausschnitt und veröffentlicht.
// Entwurf und veröffentlichte Fassung sind getrennt: Hochladen und Verschieben ändern an der Webseite nichts.
// Die Plätze (src/webseite-fotoplaetze.json) und die Vorschaubilder public/webseite-foto-*.webp entstehen aus der Webseite
// (dort `scripts/write-foto-plaetze.mjs --panel <Datei>`). Die Webseite übergeht Plätze, die sie nicht kennt.
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {inspectImage,stripImageMetadata} from '../src/mediathek.mjs';

/** @typedef {{key:string,bereich:string,name:string,breite:number,hoehe:number,hell:number|null}} Platz */
/** @typedef {{sha256:string,fokus:[number,number],alt:string}} Foto */
/** @type {Platz[]} */
export const FOTO_PLAETZE=JSON.parse(readFileSync(new URL('../src/webseite-fotoplaetze.json',import.meta.url),'utf8')).map((/** @type {any} */{bild:_bild,...platz})=>Object.freeze(platz));
const KEYS=new Set(FOTO_PLAETZE.map(platz=>platz.key)),SHA256=/^[a-f0-9]{64}$/;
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
export const isPlatz=(/** @type {unknown} */key)=>typeof key==='string'&&KEYS.has(key);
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
