// Antigravity B-6 und B-7 (Lars 22.12.2026): Editor strikt nur Lars, auch für Texte und FAQ; KI überschreibt keine fremden Entwürfe.
// Synthetische Daten, keine Kundendaten.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {applyDatenkernSchema,seedDatenkern,createEntry,updateEntry} from '../src/datenkern.mjs';

const owner={actor:'betreiber@example.invalid',actorKind:'betreiber'};
const ki={actor:'ki-assistent',actorKind:'ki'};
const kiZwei={actor:'ki:mcp-zweiter-client',actorKind:'ki'};
const staff={actor:'mitarbeiter@example.invalid',actorKind:'mitarbeiter'};
const T=minute=>`2026-12-22T06:${String(minute).padStart(2,'0')}:00.000Z`;
const faq=(id,values={})=>({id,question:'Wie lange dauert eine Innenreinigung?',answer:'Das hängt vom Zustand ab. Wir sagen es dir nach der Prüfung.',shown_on:[],...values});
const status=(code,pattern)=>error=>error.status===code&&(!pattern||pattern.test(error.message));
async function fixture(t){
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:T(1)});
  return db;
}

test('B-6: Mitarbeiter legen auch für Texte und FAQ keine Entwürfe an und ändern keine',async t=>{
  const db=await fixture(t);
  await assert.rejects(createEntry(db,{table:'dk_faq',values:faq('mitarbeiter-faq'),...staff,now:T(2)}),status(403,/nur Lars/));
  await assert.rejects(createEntry(db,{table:'dk_contents',values:{id:'mitarbeiter-text',kind:'baustein',title:'Hinweis',body:'Ein kurzer Text.'},...staff,now:T(2)}),status(403,/nur Lars/));
  const version=await createEntry(db,{table:'dk_faq',values:faq('lars-faq'),...owner,now:T(3)});
  await assert.rejects(updateEntry(db,{table:'dk_faq',id:'lars-faq',version,changes:{answer:'Geändert vom Mitarbeiter.'},...staff,now:T(4)}),status(403,/nur Lars/));
  assert.equal(await updateEntry(db,{table:'dk_faq',id:'lars-faq',version,changes:{answer:'Geändert von Lars.'},...owner,now:T(5)}),version+1,'Lars bleibt frei');
});

test('B-7: KI ändert nur eigene Entwürfe, nie die von Lars, System oder einer anderen KI',async t=>{
  const db=await fixture(t);
  // Entwurf von Lars
  const lars=await createEntry(db,{table:'dk_faq',values:faq('lars-entwurf'),...owner,now:T(2)});
  await assert.rejects(updateEntry(db,{table:'dk_faq',id:'lars-entwurf',version:lars,changes:{answer:'KI überschreibt Lars.'},...ki,now:T(3)}),status(403,/eigene Entwürfe/));
  // eigener Entwurf der KI: erlaubt
  const eigen=await createEntry(db,{table:'dk_faq',values:faq('ki-entwurf'),...ki,now:T(4)});
  const neu=await updateEntry(db,{table:'dk_faq',id:'ki-entwurf',version:eigen,changes:{answer:'KI verbessert den eigenen Entwurf.'},...ki,now:T(5)});
  assert.equal(neu,eigen+1);
  // andere KI darf ihn nicht überschreiben
  await assert.rejects(updateEntry(db,{table:'dk_faq',id:'ki-entwurf',version:neu,changes:{answer:'Zweite KI überschreibt.'},...kiZwei,now:T(6)}),status(403,/eigene Entwürfe/));
  // hat Lars den KI-Entwurf angefasst, ist er nicht mehr der KI
  const larsDanach=await updateEntry(db,{table:'dk_faq',id:'ki-entwurf',version:neu,changes:{answer:'Lars hat nachgebessert.'},...owner,now:T(7)});
  await assert.rejects(updateEntry(db,{table:'dk_faq',id:'ki-entwurf',version:larsDanach,changes:{answer:'KI überschreibt Lars.'},...ki,now:T(8)}),status(403,/eigene Entwürfe/));
});

test('B-7: KI überschreibt keine vom System angelegten Entwürfe (Textpaket #125)',async t=>{
  const db=await fixture(t);
  const systemEntwurf=await createEntry(db,{table:'dk_faq',values:faq('system-entwurf'),actor:'system:vorlage',actorKind:'system',now:T(2)});
  await assert.rejects(updateEntry(db,{table:'dk_faq',id:'system-entwurf',version:systemEntwurf,changes:{answer:'KI überschreibt die Vorlage.'},...ki,now:T(3)}),status(403,/eigene Entwürfe/));
});

// B-5 (Antigravity, Lars 22.12.2026): Fotos werden beim Ausliefern bereinigt, auch Altbestand. Gespeicherte Datei bleibt unverändert.
import {readFileSync} from 'node:fs';
import {serveCleanImage} from '../server/private-file.mjs';
const segment=(marker,body)=>Buffer.concat([Buffer.from([0xFF,marker,(body.length+2)>>8,(body.length+2)&255]),body]);
const exifJpeg=Buffer.concat([Buffer.from([0xFF,0xD8]),segment(0xE1,Buffer.from('Exif\0\0MM\0*\0\0\0\x08GPS-Kamera-Probe','latin1')),
  segment(0xC0,Buffer.from([8,0,8,0,8,1,1,0x11,0])),segment(0xDA,Buffer.from([1,1,0,0,0x3F,0])),Buffer.alloc(40,7),Buffer.from([0xFF,0xD9])]);

test('B-5: serveCleanImage liefert Fotos ohne EXIF, Bereich (Range) passt, Datei im Speicher bleibt unverändert, PDF unverändert',async()=>{
  const files=new Map([['foto',{body:Buffer.from(exifJpeg)}],['beleg',{body:Buffer.from('%PDF-1.7\nsynthetisch\n%%EOF')}]]);
  const bucket={get:async id=>files.get(id)};
  const request=(range)=>new Request('https://panel.example.invalid/x',range?{headers:{range}}:{});
  const full=await serveCleanImage(bucket,request(),{id:'foto',mime:'image/jpeg',size:exifJpeg.length,name:'Foto.jpg'},'inline');
  const bytes=Buffer.from(await full.arrayBuffer());
  assert.equal(full.status,200);assert.ok(!bytes.includes('Exif')&&!bytes.includes('GPS-Kamera'),'keine Metadaten');
  assert.ok(bytes.includes(Buffer.alloc(40,7)),'Bilddaten bleiben');
  assert.equal(full.headers.get('content-length'),String(bytes.length));assert.equal(full.headers.get('cache-control'),'no-store');
  const part=await serveCleanImage(bucket,request('bytes=2-5'),{id:'foto',mime:'image/jpeg',size:exifJpeg.length,name:'Foto.jpg'},'inline');
  assert.equal(part.status,206);assert.deepEqual(Buffer.from(await part.arrayBuffer()),bytes.subarray(2,6));
  assert.deepEqual(files.get('foto').body,exifJpeg,'Original im Speicher unverändert (Beleg, Prüfsumme)');
  const pdf=await serveCleanImage(bucket,request(),{id:'beleg',mime:'application/pdf',size:files.get('beleg').body.length,name:'Beleg.pdf'},'attachment');
  assert.deepEqual(Buffer.from(await pdf.arrayBuffer()),files.get('beleg').body,'PDF Byte für Byte');
});

test('B-5: alle Foto-Auslieferungen an Kunden und im Panel laufen über die Bereinigung',()=>{
  const src=file=>readFileSync(new URL('../server/'+file,import.meta.url),'utf8');
  assert.match(src('whatsapp-media.mjs'),/return serveCleanImage\(env\.BUCKET,request,\{\.\.\.file,name\},disposition\)/,'WhatsApp-Archiv');
  assert.match(src('order-media.mjs'),/if\(!preview\)return serveCleanImage\(/,'Auftragsfotos (Buchung, Galerie, Kundenportal)');
  assert.doesNotMatch(src('order-media.mjs'),/servePrivateFile/);
  assert.match(src('chat.mjs'),/return serveCleanImage\(env\.BUCKET,request,\{\.\.\.row,id:assetId\}/,'Chat');
  assert.match(src('business-portal.mjs'),/new Response\(new Uint8Array\(stripCustomerPhoto\(file\.body,row\.mime\)\)/,'Geschäftskundenportal');
  assert.match(src('portal.mjs'),/new Response\(new Uint8Array\(stripCustomerPhoto\(file\.body,asset\.mime\)\)/,'Befundfotos im Kundenportal');
  // Buchhaltung liest weiter das unveränderte Original mit Prüfsumme.
  assert.match(src('whatsapp-media.mjs'),/export async function readStoredWhatsAppOriginal/);
});
