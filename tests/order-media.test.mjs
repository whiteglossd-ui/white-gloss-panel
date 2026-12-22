import test from 'node:test';import assert from 'node:assert/strict';
import {PHOTO_LIMIT,validatePhoto,handleOrderMedia,orderMediaSchema} from '../server/order-media.mjs';
import {PanelDatabase} from '../server/storage.mjs';
import {init} from '../src/worker.mjs';
test('gallery uses exact 100 MB and rejects disguised or oversized files',()=>{
 assert.equal(PHOTO_LIMIT,100000000);
 assert.throws(()=>validatePhoto(Buffer.from('<svg onload="alert(1)"></svg>'),'image/png'),/vollständiges/);
 assert.throws(()=>validatePhoto(Buffer.alloc(PHOTO_LIMIT+1),'image/jpeg'),/100 MB/);
 assert.throws(()=>validatePhoto(Buffer.from('ftypheic'),'image/heic'),/HEIC/);
});

test('Vorschaubild ohne Standortdaten: gleicher bereinigter Weg wie das Original, mit dem eigenen Dateityp',async t=>{
 const segment=(marker,payload)=>Buffer.concat([Buffer.from([0xFF,marker,(payload.length+2)>>8,(payload.length+2)&255]),payload]);
 const small=Buffer.concat([Buffer.from([0xFF,0xD8]),segment(0xE1,Buffer.from('Exif\0\0GPS-Standort','latin1')),segment(0xDA,Buffer.from([1,1,0,0,0x3F,0])),Buffer.from([0x12,0xFF,0xD9])]);
 const files=new Map([['vorschau',{body:small,httpMetadata:{contentType:'image/jpeg'}}]]);
 const env={DB:new PanelDatabase(':memory:'),PANEL_ORIGIN:'https://panel.example.invalid',BUCKET:{get:async id=>files.get(id)??null}};t.after(()=>env.DB.close());
 await init(env);await orderMediaSchema(env);
 const at='2026-12-22T08:00:00.000Z',order={id:'auftrag',wg:'WG-000001',synthetic:false,status:'In Arbeit',source:{name:'Synthetische Person',email:'kunde@example.invalid'}};
 env.DB.sql.prepare("INSERT INTO orders(id,wg,status,data,updated_at,actor,action) VALUES('auftrag','WG-000001','In Arbeit',?,?,'owner','Test')").run(JSON.stringify(order),at);
 const asset=env.DB.sql.prepare("INSERT INTO assets(id,order_id,kind,mime,hash,size,created_at) VALUES(?,'auftrag',?,?,?,?,?)");
 asset.run('foto','gallery','image/png','a'.repeat(64),10,at);asset.run('vorschau','gallery-preview','image/jpeg','b'.repeat(64),small.length,at);
 env.DB.sql.prepare("INSERT INTO order_media(asset_id,preview_id,order_id,stage,shared,role,name) VALUES('foto','vorschau','auftrag','work',1,'owner','Foto')").run();
 const response=await handleOrderMedia(env,new Request('https://panel.example.invalid/api/order-media/auftrag/foto?preview=true'),'kunde@example.invalid',false);
 const bytes=Buffer.from(await response.arrayBuffer());
 assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/jpeg','Dateityp der Vorschau, nicht des Originals');
 assert.ok(!bytes.includes(Buffer.from('GPS-Standort')),'keine Standortdaten in der Vorschau');
 assert.equal(response.headers.get('content-length'),String(bytes.length));assert.deepEqual([...bytes.subarray(-3)],[0x12,0xFF,0xD9],'Bilddaten unverändert');
 assert.equal(response.headers.get('cache-control'),'no-store');assert.match(response.headers.get('content-disposition'),/^inline/);
});
