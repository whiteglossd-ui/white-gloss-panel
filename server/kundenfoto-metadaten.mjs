// Entscheidung Lars 22.12.2026 (Sicherheitsprüfung Antigravity): Kundenfotos ohne EXIF speichern (GPS-Standort, Kamera,
// Aufnahmezeit, Vorschaubilder). Gilt für Fotos aus der Webseiten-Anfrage, dem Kunden-Chat und dem Geschäftskunden-Portal.
// Nachsichtig gebaut (anders als die Mediathek): Nur Metadaten-Abschnitte fallen weg, Bilddaten bleiben Byte für Byte gleich,
// damit ungewöhnliche, aber saubere Kundenbilder nicht abgelehnt werden. JPEG: APP1 (EXIF, XMP), APP3–APP13, APP15, Kommentare
// und alles hinter dem Bildende (z. B. angehängte Bewegtbilder) fallen weg; JFIF, Farbprofil (APP2) und Adobe (APP14) bleiben.
// Die Ausrichtung bleibt als einziger EXIF-Wert, sonst stünden Handyfotos quer. PNG: eXIf, tEXt, zTXt, iTXt, tIME fallen weg.
// WebP: EXIF- und XMP-Abschnitte fallen weg. Videos und andere Dateien bleiben unverändert.
// Lässt sich ein Bild nicht lesen und trägt es erkennbar Metadaten, wird es abgelehnt statt mit Standort gespeichert.
import {AppError} from '../src/domain.mjs';

const fail=message=>{throw new AppError(message,422);};

/** Ausrichtung (Tag 0x0112) aus dem ersten EXIF-Block eines JPEG lesen. 1 = normal, sonst 2–8. */
export function jpegOrientation(bytes){
  let offset=2;
  while(offset+4<=bytes.length&&bytes[offset]===0xFF){
    const marker=bytes[offset+1];
    if(marker===0xDA||marker===0xD9)break;
    const length=(bytes[offset+2]<<8)|bytes[offset+3];
    const start=offset+4,end=offset+2+length;
    if(end>bytes.length)break;
    if(marker===0xE1&&end-start>14&&String.fromCharCode(...bytes.subarray(start,start+6))==='Exif\0\0'){
      const tiff=bytes.subarray(start+6,end),little=tiff[0]===0x49;
      const u16=at=>little?tiff[at]|(tiff[at+1]<<8):(tiff[at]<<8)|tiff[at+1];
      const u32=at=>little?(tiff[at]|(tiff[at+1]<<8)|(tiff[at+2]<<16))+tiff[at+3]*16777216:tiff[at]*16777216+((tiff[at+1]<<16)|(tiff[at+2]<<8)|tiff[at+3]);
      if(tiff.length<8)return 1;
      const ifd=u32(4);if(ifd+2>tiff.length)return 1;
      const count=u16(ifd);
      for(let index=0;index<count;index++){
        const entry=ifd+2+index*12;if(entry+12>tiff.length)break;
        if(u16(entry)===0x0112){const value=u16(entry+8);return value>=1&&value<=8?value:1;}
      }
      return 1;
    }
    offset=end;
  }
  return 1;
}

/** Kleinster EXIF-Block nur mit der Ausrichtung (Big Endian), direkt hinter SOI. */
function withOrientation(bytes,orientation){
  if(orientation===1)return bytes;
  const app1=Uint8Array.from([0xFF,0xE1,0x00,0x22,0x45,0x78,0x69,0x66,0x00,0x00,0x4D,0x4D,0x00,0x2A,0x00,0x00,0x00,0x08,
    0x00,0x01,0x01,0x12,0x00,0x03,0x00,0x00,0x00,0x01,0x00,orientation,0x00,0x00,0x00,0x00,0x00,0x00]);
  const output=new Uint8Array(bytes.length+app1.length);
  output.set(bytes.subarray(0,2),0);output.set(app1,2);output.set(bytes.subarray(2),2+app1.length);
  return output;
}

/** WebP (RIFF): EXIF- und XMP-Abschnitte entfernen, Hinweise im VP8X-Kopf löschen. */
export function stripWebpMetadata(bytes){
  const tag=at=>String.fromCharCode(...bytes.subarray(at,at+4));
  if(bytes.length<12||tag(0)!=='RIFF'||tag(8)!=='WEBP')fail('WebP-Datei ist beschädigt.');
  const parts=[];let offset=12;
  while(offset+8<=bytes.length){
    const fourcc=tag(offset),size=bytes[offset+4]|(bytes[offset+5]<<8)|(bytes[offset+6]<<16)|(bytes[offset+7]*16777216);
    const end=offset+8+size+(size&1);
    if(offset+8+size>bytes.length)fail('WebP-Datei ist beschädigt.');
    if(fourcc!=='EXIF'&&fourcc!=='XMP '){
      const chunk=bytes.slice(offset,Math.min(end,bytes.length));
      if(fourcc==='VP8X'&&chunk.length>8)chunk[8]&=~0x0C;
      parts.push(chunk);
    }
    offset=end;
  }
  const total=4+parts.reduce((sum,part)=>sum+part.length,0),output=new Uint8Array(8+total);
  output.set(bytes.subarray(0,4),0);
  output[4]=total&255;output[5]=(total>>8)&255;output[6]=(total>>16)&255;output[7]=(total>>>24)&255;
  output.set(bytes.subarray(8,12),8);
  let at=12;for(const part of parts){output.set(part,at);at+=part.length;}
  return output;
}

const concat=parts=>{const output=new Uint8Array(parts.reduce((sum,part)=>sum+part.length,0));let at=0;for(const part of parts){output.set(part,at);at+=part.length;}return output;};
const KEEP_APP=new Set([0xE0,0xE2,0xEE]);
// Marken, die nach einem Durchgang kommen dürfen: Tabellen, nächster Durchgang, Bildende, APP0–15, Kommentar. Alles andere (FF 00,
// Neustart-Marken, Füllbytes, Lesefehler) gehört zu den Bilddaten und bleibt unverändert.
const AFTER_SCAN=new Set([0xC4,0xCC,0xD9,0xDA,0xDB,0xDC,0xDD,0xFE,...Array.from({length:16},(_,index)=>0xE0+index)]);

/** JPEG: Metadaten-Segmente weg. null = Aufbau nicht lesbar. */
export function stripJpegMetadata(bytes){
  if(bytes.length<4||bytes[0]!==0xFF||bytes[1]!==0xD8)return null;
  const parts=[bytes.subarray(0,2)];let offset=2;
  while(offset+2<=bytes.length){
    if(bytes[offset]!==0xFF)return null;
    const marker=bytes[offset+1];
    if(marker===0xFF){offset++;continue;}
    if(marker===0xD9){parts.push(bytes.subarray(offset,offset+2));return concat(parts);}
    if(marker>=0xD0&&marker<=0xD7||marker===0x01){parts.push(bytes.subarray(offset,offset+2));offset+=2;continue;}
    if(offset+4>bytes.length)return null;
    const length=(bytes[offset+2]<<8)|bytes[offset+3],end=offset+2+length;
    if(length<2||end>bytes.length)return null;
    if(marker===0xDA){
      // Bilddaten eines Durchgangs. Fortschreitende JPEGs haben mehrere; zwischen ihnen können wieder Metadaten stehen (Codex #123).
      let next=bytes.indexOf(0xFF,end);
      while(next!==-1&&next+1<bytes.length&&!AFTER_SCAN.has(bytes[next+1]))next=bytes.indexOf(0xFF,next+1);
      if(next===-1||next+1>=bytes.length)return null;
      parts.push(bytes.subarray(offset,next));offset=next;continue;
    }
    const metadata=marker===0xFE||marker>=0xE1&&marker<=0xEF&&!KEEP_APP.has(marker);
    if(!metadata)parts.push(bytes.subarray(offset,end));
    offset=end;
  }
  return null;
}

/** PNG: Text-, Zeit- und EXIF-Abschnitte weg, nichts hinter IEND. null = Aufbau nicht lesbar. */
export function stripPngMetadata(bytes){
  const signature=[0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A];
  if(bytes.length<8||!signature.every((byte,index)=>bytes[index]===byte))return null;
  const parts=[bytes.subarray(0,8)];let offset=8;
  while(offset+12<=bytes.length){
    const length=((bytes[offset]<<24)>>>0)+((bytes[offset+1]<<16)|(bytes[offset+2]<<8)|bytes[offset+3]);
    const type=String.fromCharCode(...bytes.subarray(offset+4,offset+8)),end=offset+12+length;
    if(end>bytes.length)return null;
    if(!['eXIf','tEXt','zTXt','iTXt','tIME'].includes(type))parts.push(bytes.subarray(offset,end));
    if(type==='IEND')return concat(parts);
    offset=end;
  }
  return null;
}

const METADATA_SIGNS=['Exif\0\0','eXIf','<x:xmpmeta','http://ns.adobe.com/xap/'].map(sign=>Buffer.from(sign,'latin1'));
function unreadable(bytes){
  if(METADATA_SIGNS.some(sign=>Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength).includes(sign)))fail('Das Foto enthält Standort- oder Kameradaten und lässt sich nicht sicher bereinigen. Bitte das Foto neu speichern oder als Bildschirmfoto senden.');
  return bytes;
}

/**
 * Kundenfoto vor dem Speichern bereinigen. Gibt die bereinigten Bytes zurück (Buffer), andere Typen unverändert.
 * Lässt sich ein Bild nicht sicher bereinigen, wird es abgelehnt (422) statt mit Standortdaten gespeichert.
 * @param {Uint8Array} bytes @param {string} mime @returns {Buffer}
 */
export function stripCustomerPhoto(bytes,mime){
  const input=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  if(mime==='image/jpeg'){const clean=stripJpegMetadata(input);return Buffer.from(clean?withOrientation(clean,jpegOrientation(input)):unreadable(input));}
  if(mime==='image/png'){const clean=stripPngMetadata(input);return Buffer.from(clean??unreadable(input));}
  if(mime==='image/webp')return Buffer.from(stripWebpMetadata(input));
  return Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
}
