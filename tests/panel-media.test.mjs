import test from 'node:test';
import assert from 'node:assert/strict';
import {requestBodyLimit} from '../server/application.mjs';
import {MEDIA_BYTES,mediaBody,validateDocument} from '../server/media-upload.mjs';
import {checkUpload,uploadType} from '../public/media-upload.js';
import {shortSummary,unverifiedReply} from '../server/ai/guardrails.mjs';
import {panelNoticeRows} from '../public/task-alarms.js';

test('100 MB gelten für alle privaten Uploads und nur für diese',async()=>{
  for(const path of ['upload/a?kind=photo','chats/t/a/file?name=video.mov','kundenchat/a/file','order-media/a?stage=work','cloud/upload/fotos','accounting/document?name=scan.pdf'])
    assert.equal(requestBodyLimit('/api/'+path),100_000_000,path);
  assert.ok(requestBodyLimit('/api/portal/me')<MEDIA_BYTES);
  checkUpload({size:MEDIA_BYTES});
  assert.throws(()=>checkUpload({size:MEDIA_BYTES+1}),/100 MB/);
  const post=body=>new Request('https://panel.example.invalid',{method:'POST',body,duplex:'half'});
  const request=post(new ReadableStream({start(controller){controller.enqueue(new Uint8Array(MEDIA_BYTES));controller.close();}}));
  assert.equal((await mediaBody(request)).length,MEDIA_BYTES);
  const tooLarge=post(new ReadableStream({start(controller){
    const chunk=new Uint8Array(1_000_000);
    for(let i=0;i<100;i++)controller.enqueue(chunk);
    controller.enqueue(new Uint8Array(1));controller.close();
  }}));
  await assert.rejects(mediaBody(tooLarge),/100 MB/);
});

test('Kamera, Text und Office-Dateien werden nach Inhalt und Dateityp geprüft',()=>{
  for(const [name,data] of [
    ['film.mov','0000ftypqt   '],['film.webm','\x1a\x45\xdf\xa3'],['notiz.txt','Übergabe'],
    ['vertrag.doc','\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'],
    ['planung.xlsx','PK\x03\x04[Content_Types].xml xl/workbook.xml'],
    ['vertrag.docx','PK\x03\x04[Content_Types].xml word/document.xml']
  ]){
    const mime=uploadType({name,type:''});
    validateDocument(Buffer.from(data,'latin1'),mime);
    assert.throws(()=>validateDocument(Buffer.alloc(12),mime),/Dateiinhalt/);
  }
});

test('Mira meldet keinen unbestätigten Abschluss und begrenzt Zusammenfassungen',()=>{
  assert.equal(shortSummary('  '),'Nicht angegeben');
  assert.equal(shortSummary('1\n2\n3\n4'),'1\n2\n3');
  assert.equal(unverifiedReply('Der Termin wurde eingetragen.'),'Die Ausführung ist nicht bestätigt.');
  assert.equal(unverifiedReply('Welche Uhrzeit passt?'),'Welche Uhrzeit passt?');
});

test('Hinweise führen zu Anfragen, Nachträgen, Übergaben, Bewertungen und Zahlungen',()=>{
  const at=new Date().toISOString();
  const events=panelNoticeRows([{id:'a',wg:'WG-1',status:'Preise prüfen',createdAt:at},
    {id:'b',wg:'WG-2',acceptance:{at},offer:{amendment:true},handover:{return:{signature:'Test',at}}},
    {id:'c',status:'Preise prüfen',trash:{deletedAt:at}}],{ratings:[{id:'d',wg:'WG-4',stars:5,at}],payments:[{at,amount:14900,currency:'EUR'}]});
  assert.deepEqual(events.inquiries.map(item=>item.href),['#auftrag=a']);
  assert.deepEqual(events.confirmations.map(item=>item.href),['#auftrag=b','#auftrag=b','#auftrag=d']);
  assert.equal(events.payments[0].href,'#finance-bank');
});
