// Mediathek (Etappe 2B): Bilder für Webseite und Panel. Nur Lars' eigene Bilder, Alt-Text Pflicht.
// Vor dem Speichern werden Metadaten entfernt: EXIF (GPS-Standort, Kamera, Aufnahmezeit), XMP, IPTC, Kommentare,
// Text- und Zeit-Chunks, eingebettete Vorschaubilder (JFIF/JFXX) sowie Anhänge hinter dem Bildende. Die Bilddaten
// selbst bleiben Byte für Byte gleich (keine Neukompression, kein Qualitätsverlust). Reine Byte-Verarbeitung.
// Bewusst erhalten (Korrektur 6, QA Muse): technische Bildangaben, die für richtige Darstellung nötig sind –
// Farbprofil (ICC/iCCP), JFIF-Kopf ohne Vorschaubild, Adobe-Farbangabe, PNG-Farb- und Maßangaben. Das Ergebnis
// nennt das Farbprofil ausdrücklich (kept), statt „alle Metadaten entfernt“ zu behaupten.
// Unterstützt: JPEG und PNG. WebP und HEIC (iPhone-Standard) folgen mit der Upload-Strecke (Etappe 2C/2E).
// Noch nicht verdrahtet: kein Upload, keine Dateiablage, keine Live-Wirkung. Build-Falle: nicht in src/schema.mjs importieren.
import {MEDIA_MAX_BYTES,MEDIA_MAX_SIDE} from './datenkern-inhalte-schema.mjs';
import {ID_PATTERN} from './datenkern-schema.mjs';
import {mediaProblems} from './datenkern-inhalte.mjs';

export const MEDIA_LIMITS=Object.freeze({maxBytes:MEDIA_MAX_BYTES,maxSide:MEDIA_MAX_SIDE});

/** @param {string} message @param {number} status @returns {never} */
function fail(message,status){throw Object.assign(new Error(message),{status});}
/** @returns {never} */
const broken=()=>fail('Bilddatei ist beschädigt oder unvollständig. Bitte neu exportieren.',422);
const ascii=(/** @type {Uint8Array} */bytes,/** @type {number} */start,/** @type {number} */end)=>String.fromCharCode(...bytes.subarray(start,end));
const startsWith=(/** @type {Uint8Array} */bytes,/** @type {string} */text)=>bytes.length>=text.length&&ascii(bytes,0,text.length)===text;
const signature=(/** @type {string} */text)=>Uint8Array.from(text,char=>char.charCodeAt(0));
/** Kennungen von Metadaten, die nie in Bilddaten stehen dürfen. */
const HIDDEN=[signature('Exif\0\0'),signature('http://ns.adobe.com/xap/'),signature('Photoshop 3.0\0')];

/** @param {Uint8Array} bytes @param {Uint8Array} pattern */
function contains(bytes,pattern){
  outer:for(let index=0;index<=bytes.length-pattern.length;index++){
    for(let offset=0;offset<pattern.length;offset++)if(bytes[index+offset]!==pattern[offset])continue outer;
    return true;
  }
  return false;
}

/** Sucht im EXIF-Block (TIFF) den Verweis auf GPS-Daten (Tag 0x8825 in IFD0). @param {Uint8Array} tiff */
function tiffHasGps(tiff){
  if(tiff.length<8)return false;
  const little=tiff[0]===0x49&&tiff[1]===0x49;
  if(!little&&!(tiff[0]===0x4D&&tiff[1]===0x4D))return false;
  const view=new DataView(tiff.buffer,tiff.byteOffset,tiff.byteLength);
  const start=view.getUint32(4,little);
  if(start+2>tiff.length)return false;
  const count=view.getUint16(start,little);
  for(let index=0;index<count;index++){
    const entry=start+2+index*12;
    if(entry+12>tiff.length)break;
    if(view.getUint16(entry,little)===0x8825)return true;
  }
  return false;
}

/** @typedef {{kind:string,gps?:boolean}} Metadata */
/** @typedef {{format:'jpeg'|'png',mime:string,width:number,height:number,metadata:Metadata[],kept:string[],keep:([number,number]|Uint8Array)[],hidden:boolean}} Parsed */

const JPEG_FRAME=new Set([0xC0,0xC1,0xC2,0xC3,0xC5,0xC6,0xC7,0xC9,0xCA,0xCB,0xCD,0xCE,0xCF]);
/** Bleibt: JFIF-Kopf (ohne Vorschaubild), Farbprofil (ICC), Adobe-Farbangabe. Alles andere in APP0–APP15 und Kommentare wird entfernt. */
const keepJpegApp=(/** @type {number} */marker,/** @type {Uint8Array} */payload)=>(marker===0xE0&&startsWith(payload,'JFIF\0'))||
  (marker===0xE2&&startsWith(payload,'ICC_PROFILE\0'))||(marker===0xEE&&startsWith(payload,'Adobe'));
/** JFIF-Kopf ohne Vorschaubild: 14 Byte Angaben, Vorschau-Breite und -Höhe 0. */
const JFIF_HEADER_LENGTH=14;
/** @returns {Metadata} */
function jpegMetadata(/** @type {number} */marker,/** @type {Uint8Array} */payload){
  if(marker===0xFE)return {kind:'kommentar'};
  if(marker===0xE1&&startsWith(payload,'Exif\0\0'))return {kind:'exif',gps:tiffHasGps(payload.subarray(6))};
  if(marker===0xE1&&startsWith(payload,'http://ns.adobe.com/'))return {kind:'xmp'};
  if(marker===0xED&&startsWith(payload,'Photoshop 3.0'))return {kind:'iptc'};
  if(marker===0xE0&&startsWith(payload,'JFXX\0'))return {kind:'jfxx-vorschaubild'};
  return {kind:'app'+(marker-0xE0)};
}

/** @param {Uint8Array} bytes @returns {Parsed} */
function parseJpeg(bytes){
  /** @type {([number,number]|Uint8Array)[]} */ const keep=[[0,2]];
  /** @type {Metadata[]} */ const metadata=[];
  /** @type {Set<string>} */ const kept=new Set();
  let pos=2,width=0,height=0,scanned=false,hidden=false;
  for(;;){
    if(pos>=bytes.length||bytes[pos]!==0xFF)broken();
    const start=pos;
    while(bytes[pos]===0xFF)pos++;
    if(pos>=bytes.length)broken();
    const marker=bytes[pos++];
    if(marker===0xD9){
      if(!scanned)broken();
      keep.push([start,pos]);
      if(bytes.subarray(pos).some(byte=>byte!==0))metadata.push({kind:'anhang'});
      break;
    }
    if((marker>=0xD0&&marker<=0xD7)||marker===0x01){keep.push([start,pos]);continue;}
    if(pos+2>bytes.length)broken();
    const end=pos+((bytes[pos]<<8)|bytes[pos+1]);
    if(end<pos+2||end>bytes.length)broken();
    const payload=bytes.subarray(pos+2,end);
    if((marker>=0xE0&&marker<=0xEF)||marker===0xFE){
      if(!keepJpegApp(marker,payload))metadata.push(jpegMetadata(marker,payload));
      else if(marker===0xE0&&payload.length<JFIF_HEADER_LENGTH)broken();
      else if(marker===0xE0&&payload.length>JFIF_HEADER_LENGTH){
        // Vorschaubild im JFIF-Kopf: Kopf behalten, Vorschau (Breite × Höhe × 3 Byte) entfernen.
        metadata.push({kind:'jfif-vorschaubild'});
        const header=Uint8Array.from([0xFF,0xE0,0,JFIF_HEADER_LENGTH+2,...payload.subarray(0,JFIF_HEADER_LENGTH-2),0,0]);
        keep.push(header);
      }else{
        if(marker===0xE2)kept.add('farbprofil');
        keep.push([start,end]);
      }
    }else if((marker>=0xC0&&marker<=0xCF)||(marker>=0xDA&&marker<=0xDF)){
      if(JPEG_FRAME.has(marker)){if(payload.length<5)broken();height=(payload[1]<<8)|payload[2];width=(payload[3]<<8)|payload[4];}
      keep.push([start,end]);
    }else broken();
    pos=end;
    if(marker!==0xDA)continue;
    // Bilddaten bis zum nächsten echten Marker (FF00 und RST0–7 gehören zu den Daten).
    if(!width||!height)broken();
    scanned=true;
    const dataStart=pos;
    while(pos<bytes.length){
      if(bytes[pos]!==0xFF){pos++;continue;}
      const next=bytes[pos+1];
      if(next===0x00||(next>=0xD0&&next<=0xD7)){pos+=2;continue;}
      if(next===0xFF){pos++;continue;}
      break;
    }
    if(pos===dataStart)broken();
    const data=bytes.subarray(dataStart,pos);
    if(HIDDEN.some(pattern=>contains(data,pattern))){hidden=true;metadata.push({kind:'nach-bilddaten'});}
    keep.push([dataStart,pos]);
  }
  return {format:'jpeg',mime:'image/jpeg',width,height,metadata,kept:[...kept],keep,hidden};
}

const PNG_SIGNATURE=[0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A];
/** Bleibt: Bild- und Farbdaten (auch Animation). Alles andere (eXIf, tEXt, iTXt, zTXt, tIME, private Chunks) wird entfernt. */
const PNG_KEEP=new Set(['IHDR','PLTE','IDAT','IEND','tRNS','cHRM','gAMA','iCCP','sBIT','sRGB','bKGD','pHYs','cICP','mDCv','cLLi','acTL','fcTL','fdAT']);

const CRC_TABLE=Uint32Array.from({length:256},(_,index)=>{let value=index;for(let bit=0;bit<8;bit++)value=value&1?0xEDB88320^(value>>>1):value>>>1;return value>>>0;});
/** CRC-32 wie in PNG vorgeschrieben (über Chunk-Typ und Daten). @param {Uint8Array} bytes */
function crc32(bytes){let value=0xFFFFFFFF;for(const byte of bytes)value=CRC_TABLE[(value^byte)&255]^(value>>>8);return (value^0xFFFFFFFF)>>>0;}

/** @param {Uint8Array} bytes @returns {Parsed} */
function parsePng(bytes){
  /** @type {([number,number]|Uint8Array)[]} */ const keep=[[0,8]];
  /** @type {Metadata[]} */ const metadata=[];
  /** @type {Set<string>} */ const kept=new Set();
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let pos=8,width=0,height=0,ended=false,imageData=false;
  while(pos<bytes.length&&!ended){
    if(pos+12>bytes.length)broken();
    const length=view.getUint32(pos);
    const type=ascii(bytes,pos+4,pos+8);
    const end=pos+12+length;
    if(!/^[A-Za-z]{4}$/.test(type)||end>bytes.length)broken();
    // Korrektur 6: jede Prüfsumme muss stimmen (CRC 0 oder gekippte Bytes = beschädigt).
    if(crc32(bytes.subarray(pos+4,pos+8+length))!==view.getUint32(pos+8+length))broken();
    if(pos===8){if(type!=='IHDR'||length!==13)broken();width=view.getUint32(pos+8);height=view.getUint32(pos+12);}
    if(type==='IDAT')imageData=true;
    if(type==='IEND'&&(length!==0||!imageData))broken();
    if(type==='iCCP')kept.add('farbprofil');
    if(PNG_KEEP.has(type))keep.push([pos,end]);
    else if(type[0]===type[0].toUpperCase())broken();
    else metadata.push(type==='eXIf'?{kind:type,gps:tiffHasGps(bytes.subarray(pos+8,pos+8+length))}:{kind:type});
    ended=type==='IEND';
    pos=end;
  }
  if(!ended)broken();
  if(bytes.subarray(pos).some(byte=>byte!==0))metadata.push({kind:'anhang'});
  return {format:'png',mime:'image/png',width,height,metadata,kept:[...kept],keep,hidden:false};
}

/** @param {unknown} bytes @returns {Parsed} */
function parseImage(bytes){
  if(!(bytes instanceof Uint8Array))fail('Bilddatei fehlt.',400);
  if(bytes.length===0)fail('Bilddatei ist leer.',422);
  if(bytes.length>MEDIA_MAX_BYTES)fail('Bilddatei ist zu groß (höchstens 25 MB).',413);
  let parsed;
  if(bytes[0]===0xFF&&bytes[1]===0xD8&&bytes[2]===0xFF)parsed=parseJpeg(bytes);
  else if(PNG_SIGNATURE.every((byte,index)=>bytes[index]===byte))parsed=parsePng(bytes);
  else fail('Nur JPEG und PNG werden angenommen. WebP und HEIC (iPhone) folgen mit der Upload-Strecke.',415);
  const side=(/** @type {number} */value)=>Number.isInteger(value)&&value>=1&&value<=MEDIA_MAX_SIDE;
  if(!side(parsed.width)||!side(parsed.height))fail('Bildmaße ungültig.',422);
  return parsed;
}

/**
 * Liest Format, Maße, gefundene Metadaten (werden entfernt) und erhaltene technische Angaben (kept, z. B. Farbprofil). Ändert nichts.
 * @param {Uint8Array} bytes @returns {{format:'jpeg'|'png',mime:string,width:number,height:number,metadata:Metadata[],kept:string[]}}
 */
export function inspectImage(bytes){
  const {format,mime,width,height,metadata,kept}=parseImage(bytes);
  return {format,mime,width,height,metadata,kept};
}

/**
 * Entfernt Metadaten (EXIF mit GPS, XMP, IPTC, Kommentare, Text, Vorschaubilder, Anhänge). Bilddaten bleiben unverändert.
 * Erhalten bleiben nur technische Angaben für richtige Farben und Maße (Farbprofil, JFIF-Kopf, PNG-Farbangaben).
 * Metadaten mitten in den Bilddaten lassen sich nicht sicher entfernen: dann Ablehnung.
 * @param {Uint8Array} bytes @returns {Uint8Array}
 */
export function stripImageMetadata(bytes){
  const parsed=parseImage(bytes);
  if(parsed.hidden)fail('Metadaten hinter den Bilddaten gefunden. Diese Datei lässt sich nicht sicher bereinigen. Bitte das Bild neu exportieren.',422);
  const pieces=parsed.keep.map(piece=>piece instanceof Uint8Array?piece:bytes.subarray(piece[0],piece[1]));
  const output=new Uint8Array(pieces.reduce((sum,piece)=>sum+piece.length,0));
  let offset=0;
  for(const piece of pieces){output.set(piece,offset);offset+=piece.length;}
  if(parseImage(output).metadata.length>0)fail('Metadaten ließen sich nicht vollständig entfernen.',500);
  return output;
}

/** @param {Uint8Array} bytes */
async function sha256(bytes){
  const digest=await globalThis.crypto.subtle.digest('SHA-256',/** @type {Uint8Array<ArrayBuffer>} */(bytes));
  return [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}

/**
 * Bereitet ein Bild für die Mediathek vor: nur eigene Bilder, Metadaten entfernen, Alt-Text prüfen, Prüfsumme der
 * bereinigten Datei. Ergebnis: bereinigte Bytes und Werte für createEntry (Tabelle dk_media, startet als Entwurf).
 * @param {Uint8Array} bytes
 * @param {{id?:string,fileName?:string,altText?:string,caption?:string|null,origin?:string}} [input]
 */
export async function prepareMediaEntry(bytes,{id,fileName,altText,caption=null,origin}={}){
  if(origin!=='eigen')fail('Nur eigene Bilder von White-Gloss (Lars). Keine fremden Bilder, Stock- oder KI-Bilder.',422);
  if(typeof id!=='string'||!ID_PATTERN.test(id))fail('Kennung: nur a–z, 0–9, „:“, „_“, „-“, höchstens 80 Zeichen.',422);
  const info=inspectImage(bytes);
  const clean=stripImageMetadata(bytes);
  const values={id,file_name:fileName,mime:info.mime,width:info.width,height:info.height,byte_size:clean.length,sha256:await sha256(clean),
    alt_text:altText,caption,origin:'eigen',metadata_removed:1};
  const problems=mediaProblems({id,fileName,mime:values.mime,width:values.width,height:values.height,byteSize:values.byte_size,sha256:values.sha256,
    altText,caption,origin:'eigen',metadataRemoved:true});
  if(problems.length>0)fail(problems[0],422);
  return {bytes:clean,values,removed:info.metadata,kept:info.kept};
}
