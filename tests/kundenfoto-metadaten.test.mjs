// Entscheidung Lars 22.12.2026 (Antigravity): Kundenfotos ohne EXIF. Synthetische Bilder, keine echten Fotos, keine Kundendaten.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripCustomerPhoto,jpegOrientation,stripWebpMetadata} from '../server/kundenfoto-metadaten.mjs';

const segment=(marker,payload)=>Buffer.concat([Buffer.from([0xFF,marker,(payload.length+2)>>8,(payload.length+2)&255]),payload]);
/** EXIF (Big Endian) mit Ausrichtung, GPS-Zeiger und Kameraname. */
function exif(orientation){
  const tiff=Buffer.alloc(8+2+3*12+4+16);
  tiff.write('MM',0,'latin1');tiff.writeUInt16BE(42,2);tiff.writeUInt32BE(8,4);tiff.writeUInt16BE(3,8);
  const entry=(index,tag,type,count,value)=>{const at=10+index*12;tiff.writeUInt16BE(tag,at);tiff.writeUInt16BE(type,at+2);tiff.writeUInt32BE(count,at+4);tiff.writeUInt32BE(value,at+8);};
  entry(0,0x0112,3,1,orientation<<16);entry(1,0x8825,4,1,0);entry(2,0x010F,2,12,50);
  tiff.write('KameraTest01',50,'latin1');
  return segment(0xE1,Buffer.concat([Buffer.from('Exif\0\0','latin1'),tiff]));
}
function jpeg(orientation){
  return Buffer.concat([Buffer.from([0xFF,0xD8]),segment(0xE0,Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0','latin1')),exif(orientation),
    segment(0xC0,Buffer.from([8,0,48,0,64,3,1,0x22,0,2,0x11,1,3,0x11,1])),segment(0xDA,Buffer.from([3,1,0,2,0x11,3,0x11,0,0x3F,0])),Buffer.from([0x12,0x34,0xFF,0xD9])]);
}
function webp(){
  const chunk=(fourcc,data)=>{const head=Buffer.alloc(8);head.write(fourcc,0,'latin1');head.writeUInt32LE(data.length,4);return Buffer.concat([head,data,data.length&1?Buffer.alloc(1):Buffer.alloc(0)]);};
  const vp8x=Buffer.alloc(10);vp8x[0]=0x0C;
  const body=Buffer.concat([Buffer.from('WEBP','latin1'),chunk('VP8X',vp8x),chunk('VP8L',Buffer.from([0x2F,1,2,3,4])),chunk('EXIF',Buffer.from('MM\0*GPS-Kamera','latin1')),chunk('XMP ',Buffer.from('<x:xmpmeta>Ort</x:xmpmeta>','latin1'))]);
  const head=Buffer.alloc(8);head.write('RIFF',0,'latin1');head.writeUInt32LE(body.length,4);
  return Buffer.concat([head,body]);
}

test('JPEG: EXIF mit GPS und Kamera weg, nur die Ausrichtung bleibt (Handyfotos stehen nicht quer)',()=>{
  const input=jpeg(6);assert.equal(jpegOrientation(input),6);
  const output=stripCustomerPhoto(input,'image/jpeg');
  assert.ok(!output.includes(Buffer.from('KameraTest01')),'Kameraname entfernt');
  assert.equal(jpegOrientation(output),6,'Ausrichtung erhalten');
  assert.equal(output.indexOf(Buffer.from([0x88,0x25])),-1,'kein GPS-Zeiger mehr');
  assert.deepEqual([...output.subarray(-4)],[0x12,0x34,0xFF,0xD9],'Bilddaten unverändert');
  const normal=stripCustomerPhoto(jpeg(1),'image/jpeg');
  assert.equal(normal.indexOf(Buffer.from('Exif\0\0','latin1')),-1,'normale Ausrichtung: gar kein EXIF');
});

test('WebP: EXIF- und XMP-Abschnitte weg, VP8X-Hinweise gelöscht, RIFF-Größe stimmt',()=>{
  const output=stripCustomerPhoto(webp(),'image/webp');
  assert.ok(!output.includes(Buffer.from('EXIF'))&&!output.includes(Buffer.from('XMP ')),'Abschnitte entfernt');
  assert.ok(!output.includes(Buffer.from('GPS-Kamera'))&&!output.includes(Buffer.from('Ort')));
  assert.equal(output.readUInt32LE(4),output.length-8);
  assert.equal(output[20]&0x0C,0,'VP8X meldet kein EXIF/XMP mehr');
  assert.throws(()=>stripWebpMetadata(Buffer.from('RIFF\x10\0\0\0WEBPVP8L\xff\0\0\0','latin1')),/beschädigt/);
});

test('Videos und PDFs bleiben unverändert; unlesbare Bilder mit Standortdaten werden abgelehnt statt gespeichert',()=>{
  const video=Buffer.from('synthetic-video');
  assert.equal(stripCustomerPhoto(video,'video/mp4'),video);
  // Unlesbar und mit EXIF/XMP: Ablehnung (422). Unlesbar ohne Metadaten: unverändert, weil nichts zu entfernen ist.
  const brokenWithExif=Buffer.concat([Buffer.from([0xFF,0xD8,0xFF,0xE1,0x00]),Buffer.from('Exif\0\0MM','latin1')]);
  assert.throws(()=>stripCustomerPhoto(brokenWithExif,'image/jpeg'),error=>error.status===422&&/Standort/.test(error.message));
  assert.throws(()=>stripCustomerPhoto(Buffer.concat([Buffer.from([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A,0,0,0,9]),Buffer.from('eXIf','latin1')]),'image/png'),/Standort/);
  const brokenPlain=Buffer.from([0xFF,0xD8,0xFF,0xE0,0,0,1,1]);
  assert.deepEqual(stripCustomerPhoto(brokenPlain,'image/jpeg'),brokenPlain);
});

/** Fortschreitendes JPEG: mehrere Durchgänge, dazwischen Tabellen und (selten) Metadaten. */
function progressive(){
  const scan=data=>Buffer.concat([segment(0xDA,Buffer.from([1,1,0,0,0x3F,0])),Buffer.from(data)]);
  return Buffer.concat([Buffer.from([0xFF,0xD8]),segment(0xC2,Buffer.from([8,0,48,0,64,1,1,0x11,0])),
    scan([0x11,0xFF,0x00,0x22,0xFF,0xD0,0x33]),
    segment(0xE1,Buffer.from('Exif\0\0GPS-Zwischenlage','latin1')),segment(0xFE,Buffer.from('Kommentar mit Ort')),segment(0xC4,Buffer.from([0x10,1,2,3])),
    scan([0x44,0xFF,0xFF,0x00,0x55]),segment(0xED,Buffer.from('Photoshop IPTC Ort')),scan([0x66]),Buffer.from([0xFF,0xD9]),Buffer.from('Anhang Exif')]);
}

test('JPEG mit mehreren Durchgängen: auch Metadaten zwischen den Bilddaten fallen weg, alle Durchgänge bleiben',()=>{
  const output=stripCustomerPhoto(progressive(),'image/jpeg');
  for(const text of ['GPS-Zwischenlage','Kommentar','IPTC','Anhang'])assert.ok(!output.includes(Buffer.from(text)),text+' entfernt');
  assert.equal(output.filter((byte,index)=>byte===0xFF&&output[index+1]===0xDA).length,3,'alle drei Durchgänge erhalten');
  assert.ok(output.includes(Buffer.from([0x11,0xFF,0x00,0x22,0xFF,0xD0,0x33])),'Datenbyte FF 00 und Neustart-Marke gehören zum Bild');
  assert.ok(output.includes(Buffer.from([0x44,0xFF,0xFF,0x00,0x55])),'Füllbytes bleiben');
  assert.ok(output.includes(segment(0xC4,Buffer.from([0x10,1,2,3]))),'Tabellen zwischen den Durchgängen bleiben');
  assert.deepEqual([...output.subarray(-3)],[0x66,0xFF,0xD9]);
  assert.deepEqual(stripCustomerPhoto(output,'image/jpeg'),output,'zweimal bereinigen ändert nichts');
  // Abgeschnitten nach dem ersten Durchgang und mit Standortdaten: Ablehnung statt Auslieferung.
  assert.throws(()=>stripCustomerPhoto(progressive().subarray(0,60),'image/jpeg'),/Standort/);
});

test('Alle drei Kunden-Eingänge bereinigen vor dem Speichern',()=>{
  for(const file of ['server/chat.mjs','server/business-portal.mjs','server/booking-photos.mjs']){
    const source=readFileSync(file,'utf8');
    const strip=source.indexOf('stripCustomerPhoto('),put=source.indexOf('env.BUCKET.put(',strip-400);
    assert.ok(strip>0,file+': bereinigt');
    assert.ok(put>strip,file+': erst bereinigen, dann speichern');
  }
});
