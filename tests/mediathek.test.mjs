// Mediathek Etappe 2B: Metadaten (EXIF, GPS, XMP, Kommentare) finden und entfernen, nur eigene Bilder, Alt-Text Pflicht.
// Nur künstliche Testbytes: keine echten Fotos, keine Kundendaten.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {applyDatenkernSchema,seedDatenkern,createEntry} from '../src/datenkern.mjs';
import {MEDIA_LIMITS,inspectImage,stripImageMetadata,prepareMediaEntry} from '../src/mediathek.mjs';

const status=(code,pattern)=>error=>error.status===code&&(!pattern||pattern.test(error.message));
const latin=text=>Buffer.from(text,'latin1');
const empty=Buffer.alloc(0);

/** TIFF-Block wie in EXIF (Big Endian), IFD0 mit Kamerahersteller und optional GPS-Zeiger (Tag 0x8825). */
function tiff({gps=true,littleEndian=false}={}){
  const entries=[[0x010F,2,4,0x41424300],...(gps?[[0x8825,4,1,26]]:[])];
  const head=latin(littleEndian?'II*\0\x08\0\0\0':'MM\0*\0\0\0\x08');
  const ifd=Buffer.alloc(2+entries.length*12+4);
  const u16=littleEndian?ifd.writeUInt16LE.bind(ifd):ifd.writeUInt16BE.bind(ifd);
  const u32=littleEndian?ifd.writeUInt32LE.bind(ifd):ifd.writeUInt32BE.bind(ifd);
  u16(entries.length,0);
  entries.forEach(([tag,type,count,value],index)=>{const offset=2+index*12;u16(tag,offset);u16(type,offset+2);u32(count,offset+4);u32(value,offset+8);});
  return Buffer.concat([head,ifd,latin('GPSLatitude 48.46')]);
}
const segment=(marker,payload)=>{const length=payload.length+2;return Buffer.concat([Buffer.from([0xFF,marker,length>>8,length&255]),payload]);};
const SCAN=Buffer.from([0x12,0x34,0xFF,0x00,0x56,0xFF,0xD0,0x78]);
function jpeg({exif=true,xmp=true,comment=true,icc=true,iptc=false,tail=empty}={}){
  return Buffer.concat([Buffer.from([0xFF,0xD8]),
    segment(0xE0,latin('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),
    exif?segment(0xE1,Buffer.concat([latin('Exif\0\0'),tiff()])):empty,
    xmp?segment(0xE1,latin('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>GPS Standort</x:xmpmeta>')):empty,
    icc?segment(0xE2,latin('ICC_PROFILE\0\x01\x01Farbprofil')):empty,
    iptc?segment(0xED,latin('Photoshop 3.0\0IPTC Urheber')):empty,
    comment?segment(0xFE,latin('Kamera Seriennummer 123')):empty,
    segment(0xDB,Buffer.alloc(65,1)),
    segment(0xC0,Buffer.from([8,0x01,0xE0,0x02,0x80,3,1,0x22,0,2,0x11,1,3,0x11,1])),
    segment(0xDA,Buffer.from([3,1,0,2,0x11,3,0x11,0,0x3F,0])),
    SCAN,tail,Buffer.from([0xFF,0xD9])]);
}
// Echte PNG-Prüfsummen (CRC-32): Seit der Korrektur-Etappe lehnt die Mediathek CRC 0 als beschädigt ab.
const CRC_TABLE=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;return c>>>0;});
const crc32=bytes=>{let c=0xFFFFFFFF;for(const byte of bytes)c=CRC_TABLE[(c^byte)&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0;};
const chunk=(type,data)=>{const length=Buffer.alloc(4);length.writeUInt32BE(data.length);const sum=Buffer.alloc(4);sum.writeUInt32BE(crc32(Buffer.concat([latin(type),data])));return Buffer.concat([length,latin(type),data,sum]);};
function png({metadata=true,end=true}={}){
  const header=Buffer.alloc(13);header.writeUInt32BE(800,0);header.writeUInt32BE(600,4);header[8]=8;header[9]=6;
  return Buffer.concat([Buffer.from([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A]),chunk('IHDR',header),chunk('iCCP',latin('Farbprofil\0\0x')),
    ...(metadata?[chunk('eXIf',tiff({littleEndian:true})),chunk('tEXt',latin('Author\0Fremder')),chunk('iTXt',latin('XML:com.adobe.xmp\0\0\0\0\0GPS')),
      chunk('zTXt',latin('Comment\0\0x')),chunk('tIME',Buffer.alloc(7)),chunk('prVt',latin('Privat'))]:[]),
    chunk('IDAT',latin('BILDDATEN')),...(end?[chunk('IEND',empty)]:[])]);
}

test('JPEG: EXIF mit GPS, XMP, IPTC und Kommentar werden gefunden und entfernt; Bild und Farbprofil bleiben',()=>{
  const original=jpeg({iptc:true});
  const info=inspectImage(original);
  assert.deepEqual([info.format,info.mime,info.width,info.height],['jpeg','image/jpeg',640,480]);
  assert.deepEqual(info.metadata.map(entry=>entry.kind),['exif','xmp','iptc','kommentar']);
  assert.equal(info.metadata[0].gps,true,'GPS-Zeiger im EXIF erkannt');
  const clean=Buffer.from(stripImageMetadata(original));
  const after=inspectImage(clean);
  assert.deepEqual(after.metadata,[]);
  assert.deepEqual([after.width,after.height],[640,480]);
  for(const text of ['Exif','GPS','xmpmeta','Seriennummer','IPTC'])assert.ok(!clean.includes(text),text+' entfernt');
  assert.ok(clean.includes('ICC_PROFILE'),'Farbprofil bleibt');
  assert.ok(clean.includes('JFIF'),'JFIF bleibt');
  assert.ok(clean.includes(SCAN),'Bilddaten unverändert');
  assert.deepEqual(Buffer.from(stripImageMetadata(clean)),clean,'zweimal bereinigen ändert nichts');
  assert.equal(inspectImage(jpeg({exif:true,xmp:false,comment:false})).metadata[0].gps,true);
  const plain=jpeg({exif:false,xmp:false,comment:false});
  const trailer=Buffer.concat([plain,latin('Anhang Exif\0\0 Kamera')]);
  assert.deepEqual(inspectImage(trailer).metadata.map(entry=>entry.kind),['anhang'],'Anhang hinter dem Bildende erkannt');
  assert.deepEqual(Buffer.from(stripImageMetadata(trailer)),plain,'Anhang entfernt');
});

test('PNG: eXIf, Text-, Zeit- und Privat-Chunks werden entfernt; Farbprofil und Bilddaten bleiben',()=>{
  const info=inspectImage(png());
  assert.deepEqual([info.format,info.mime,info.width,info.height],['png','image/png',800,600]);
  assert.deepEqual(info.metadata.map(entry=>entry.kind),['eXIf','tEXt','iTXt','zTXt','tIME','prVt']);
  assert.equal(info.metadata[0].gps,true,'GPS-Zeiger im eXIf (Little Endian) erkannt');
  const clean=Buffer.from(stripImageMetadata(png()));
  assert.deepEqual(inspectImage(clean).metadata,[]);
  for(const text of ['eXIf','tEXt','Fremder','GPS','prVt'])assert.ok(!clean.includes(text),text+' entfernt');
  for(const text of ['IHDR','iCCP','BILDDATEN','IEND'])assert.ok(clean.includes(text),text+' bleibt');
  assert.deepEqual(clean,Buffer.from(stripImageMetadata(png({metadata:false}))));
});

test('Nur JPEG und PNG; leere, kaputte, zu große Dateien und versteckte Metadaten werden abgelehnt',()=>{
  for(const bytes of [latin('GIF89a\x01\0\x01\0'),latin('RIFF\x10\0\0\0WEBPVP8 '),latin('\0\0\0\x18ftypheic\0\0\0\0')])
    assert.throws(()=>inspectImage(bytes),status(415,/JPEG und PNG/));
  assert.throws(()=>inspectImage(empty),status(422,/leer/));
  assert.throws(()=>inspectImage(jpeg().subarray(0,30)),status(422,/beschädigt/));
  assert.throws(()=>inspectImage(png({end:false})),status(422,/beschädigt/));
  assert.throws(()=>inspectImage(Buffer.alloc(MEDIA_LIMITS.maxBytes+1)),status(413));
  const hidden=jpeg({exif:false,xmp:false,comment:false,tail:Buffer.concat([latin('Exif\0\0'),tiff()])});
  assert.ok(inspectImage(hidden).metadata.some(entry=>entry.kind==='nach-bilddaten'),'Metadaten hinter den Bilddaten erkannt');
  assert.throws(()=>stripImageMetadata(hidden),status(422,/hinter den Bilddaten/));
});

test('prepareMediaEntry: Alt-Text Pflicht, nur eigene Bilder, Prüfsumme der bereinigten Datei; Eintrag startet als Entwurf',async t=>{
  const input={id:'werkstatt-01',fileName:'werkstatt-01.jpg',altText:'Schwarzer Kombi nach der Aufbereitung',origin:'eigen'};
  await assert.rejects(prepareMediaEntry(jpeg(),{...input,altText:undefined}),status(422,/Alt-Text/));
  await assert.rejects(prepareMediaEntry(jpeg(),{...input,altText:'Bild'}),status(422,/Alt-Text/));
  await assert.rejects(prepareMediaEntry(jpeg(),{...input,altText:'Auto für 169 € poliert'}),status(422,/Preis/));
  await assert.rejects(prepareMediaEntry(jpeg(),{...input,origin:undefined}),status(422,/eigene Bilder/));
  await assert.rejects(prepareMediaEntry(jpeg(),{...input,origin:'stock'}),status(422,/eigene Bilder/));
  await assert.rejects(prepareMediaEntry(jpeg(),{...input,fileName:'werkstatt-01.png'}),status(422,/Dateiname/));
  const prepared=await prepareMediaEntry(jpeg(),input);
  assert.deepEqual(prepared.removed.map(entry=>entry.kind),['exif','xmp','kommentar']);
  assert.deepEqual(inspectImage(prepared.bytes).metadata,[]);
  assert.deepEqual(prepared.values,{id:'werkstatt-01',file_name:'werkstatt-01.jpg',mime:'image/jpeg',width:640,height:480,byte_size:prepared.bytes.length,
    sha256:createHash('sha256').update(prepared.bytes).digest('hex'),alt_text:input.altText,caption:null,origin:'eigen',metadata_removed:1});
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:'2026-12-21T01:00:00.000Z'});
  // B-2 (Lars 22.12.2026): Fotos legt nur Lars an. KI bekommt 403, der Betreiber-Eintrag startet als Entwurf.
  await assert.rejects(createEntry(db,{table:'dk_media',values:prepared.values,actor:'ki-assistent',actorKind:'ki',now:'2026-12-21T02:00:00.000Z'}),error=>error.status===403);
  assert.equal(await createEntry(db,{table:'dk_media',values:prepared.values,actor:'lars',actorKind:'betreiber',now:'2026-12-21T02:00:00.000Z'}),1);
  assert.equal((await db.prepare("SELECT status FROM dk_media WHERE id='werkstatt-01'").first()).status,'entwurf');
});
