// Datenkern Etappe 2E-3: Bildablage im vorhandenen privaten Speicher (env.BUCKET, Datenordner uploads/).
// Der Speicher verlangt eigene 36-Zeichen-Datei-IDs (UUID). Die Zuordnung Prüfsumme → Datei-ID steht in dk_media_files
// (Schema-Version 2). Sie wird nie geändert und nie gelöscht; server/backup.mjs sichert jede zugeordnete Datei.
// Reihenfolge: erst die Datei ablegen, dann die Zuordnung, danach legt die API den dk_media-Eintrag an. Scheitert ein späterer
// Schritt, bleibt höchstens eine zugeordnete Datei ohne Eintrag (ein zweiter Versuch nutzt sie), nie ein Eintrag ohne Datei.
// Geladen nur über server/datenkern-schalter.mjs, wenn PANEL_DATENKERN_ENABLED genau 'true' ist.
import {randomUUID} from 'node:crypto';

const SHA256=/^[0-9a-f]{64}$/;
const MIMES=new Set(['image/jpeg','image/png']);

/**
 * @param {any} db Panel-Datenbank mit Datenkern-Schema (Version 2)
 * @param {{put:(key:string,value:Uint8Array,options?:any)=>Promise<void>,get?:(key:string)=>Promise<{body:any}|null>}} bucket privater Speicher (env.BUCKET)
 * @param {{now?:()=>string}} [options]
 */
export function createMediaStore(db,bucket,{now=()=>new Date().toISOString()}={}){
  const find=async(/** @type {string} */sha256)=>/** @type {{file_id:string}|null} */(await db.prepare('SELECT file_id FROM dk_media_files WHERE sha256=?').bind(sha256).first());
  return Object.freeze({
    /**
     * Legt die bereinigte Datei ab. Gleiche Prüfsumme = gleiche Datei: keine zweite Datei, die vorhandene Datei-ID kommt zurück.
     * @param {string} sha256 @param {Uint8Array} bytes @param {string} mime @returns {Promise<string>} Datei-ID
     */
    async put(sha256,bytes,mime){
      if(!SHA256.test(sha256)||!(bytes instanceof Uint8Array)||bytes.byteLength===0||!MIMES.has(mime))throw Error('Ungültige Bildablage.');
      const known=await find(sha256);
      if(known)return known.file_id;
      const fileId=randomUUID();
      await bucket.put(fileId,bytes,{httpMetadata:{contentType:mime}});
      // Zwei gleichzeitige Uploads desselben Bildes: die erste Zuordnung gewinnt. Die zweite Datei bleibt unzugeordnet liegen
      // (nichts löschen); sie gehört zu keinem Eintrag und nicht in die Sicherung.
      await db.prepare('INSERT INTO dk_media_files(sha256,file_id,mime,byte_size,created_at) VALUES(?,?,?,?,?) ON CONFLICT(sha256) DO NOTHING')
        .bind(sha256,fileId,mime,bytes.byteLength,now()).run();
      return /** @type {{file_id:string}} */(await find(sha256)).file_id;
    },
    /**
     * Etappe 6: liest die bereinigte Datei für die Vorschau im Panel. Unbekannt oder fehlend: null. Die Prüfsumme prüft die API.
     * @param {string} sha256 @returns {Promise<{bytes:Uint8Array}|null>}
     */
    async get(sha256){
      if(!SHA256.test(sha256)||typeof bucket.get!=='function')return null;
      const known=await find(sha256);
      if(!known)return null;
      const file=await bucket.get(known.file_id);
      if(!file)return null;
      return {bytes:file.body instanceof Uint8Array?file.body:new Uint8Array(await new Response(file.body).arrayBuffer())};
    }
  });
}
