// Fotos der Webseite: Hochladen ohne Standortdaten, Entwurf, Veröffentlichung, Abruf durch die Webseite, Oberfläche.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {existsSync,mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {JSDOM} from 'jsdom';
import jpeg from 'jpeg-js';
import {createStorage} from '../server/storage.mjs';
import {backupData} from '../server/backup.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {FOTO_PLAETZE} from '../server/webseite-fotos.mjs';
import {protect,setting} from '../src/worker.mjs';
import {mountWebseiteFotos,webseiteFotosHTML} from '../dist/client/webseite-fotos.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid',secret='synthetic-hub-secret-with-at-least-32-characters';
const foto=(shade,width=600,height=400)=>new Uint8Array(jpeg.encode({width,height,data:Buffer.alloc(width*height*4,shade)},80).data);
/** EXIF-Block mit erkennbarem Text direkt hinter dem Dateianfang. */
function mitExif(bytes){const text=Buffer.from('Exif\0\0GPS 48.44 8.69'),head=Buffer.from([0xFF,0xE1,0,text.length+2]);return new Uint8Array(Buffer.concat([bytes.subarray(0,2),head,text,bytes.subarray(2)]));}

async function fixture(t){
  const directory=mkdtempSync(join(tmpdir(),'wg-webseite-fotos-')),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),...await createStorage(directory,'dist/client')};
  t.after(()=>{env.DB.close();rmSync(directory,{recursive:true,force:true});});
  const app=await createApplication(env);await setting(env,'hubKey',await protect(env,secret));
  const login=async(raw,email)=>{await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),email,Date.now()+600000,Date.now()).run();return '__Host-wg-session='+raw;};
  const cookie=await login('c'.repeat(64),owner);
  const upload=(bytes,headers={})=>app.fetch(new Request(origin+'/api/webseite-live/foto',{method:'POST',headers:{cookie,origin,'Content-Type':'image/jpeg',...headers},body:bytes}));
  const post=(data,headers={})=>app.fetch(new Request(origin+'/api/webseite-live',{method:'POST',headers:{cookie,origin,'Content-Type':'application/json',...headers},body:JSON.stringify(data)}));
  const get=(path,headers={cookie})=>app.fetch(new Request(origin+path,{headers}));
  const read=async()=>(await get('/api/webseite-live')).json(),server={authorization:'Bearer '+secret};
  const live=async()=>{const response=await get('/api/website/live',server),raw=await response.text();assert.equal(response.headers.get('x-white-gloss-signatur'),createHmac('sha256',secret).update(raw).digest('hex'));return JSON.parse(raw).live;};
  return {env,app,directory,login,upload,post,get,read,live,server};
}
const platz=(state,key)=>state.fotos.find(item=>item.key===key);

test('jeder Fotoplatz hat genau ein Vorschaubild, auch der Server liefert es als Bild aus',async t=>{
  assert.equal(new Set(FOTO_PLAETZE.map(item=>item.key)).size,FOTO_PLAETZE.length);
  for(const item of FOTO_PLAETZE)assert.ok(existsSync(`public/webseite-foto-${item.key}.webp`),item.key);
  assert.equal(readdirSync('public').filter(name=>name.startsWith('webseite-foto-')).length,FOTO_PLAETZE.length);
  const f=await fixture(t),response=await f.env.ASSETS.fetch(new Request(origin+'/webseite-foto-lack.webp'));
  assert.equal(response.headers.get('content-type'),'image/webp');
});

test('Hochladen und Verschieben bleiben Entwurf, erst Veröffentlichen erreicht die Webseite',async t=>{
  const f=await fixture(t),uploaded=await f.upload(mitExif(foto(90)));assert.equal(uploaded.status,200);
  const {sha256,width}=await uploaded.json();assert.equal(width,600);
  const save=async(key,value)=>{const {revision,fotoVersion}=await f.read();return f.post({action:'foto',revision,fotoVersion,platz:key,foto:value});};
  assert.equal((await save('lack',{sha256,fokus:[50,50],alt:''})).status,200);
  assert.equal((await save('lack',{sha256,fokus:[20,50],alt:'  Audi   nach der Politur '})).status,200);
  assert.equal(await f.live(),null);
  let state=await f.read();assert.deepEqual([platz(state,'lack').online,platz(state,'lack').geaendert,platz(state,'leder').geaendert],[null,true,false]);
  assert.deepEqual(platz(state,'lack').entwurf,{sha256,fokus:[20,50],alt:'Audi nach der Politur'});
  const done=await f.post({action:'fotos-veroeffentlichen',revision:0,fotoVersion:state.fotoVersion});assert.equal(done.status,200);
  const live=await f.live();assert.deepEqual(live.fotos,{lack:{sha256,fokus:[20,50],alt:'Audi nach der Politur'}});
  assert.equal(live.preise.naht,159,'Preise bleiben, wie sie sind');
  const image=await f.get('/api/website/foto/'+sha256,f.server),bytes=new Uint8Array(await image.arrayBuffer());
  assert.equal(createHash('sha256').update(bytes).digest('hex'),sha256);assert.equal(Buffer.from(bytes).includes('GPS'),false,'Standort ist entfernt');
  // Zweites Foto, danach Preise: Beides bleibt nebeneinander bestehen.
  const zweites=(await (await f.upload(foto(150))).json()).sha256;await save('lack',{sha256:zweites,fokus:[50,50],alt:'Zweites'});state=await f.read();
  assert.equal((await f.post({action:'fotos-veroeffentlichen',revision:1,fotoVersion:state.fotoVersion})).status,200);
  assert.equal(platz(await f.read(),'lack').vorher.sha256,sha256,'das vorige Foto ist erreichbar');
  assert.equal((await f.post({action:'publish',revision:2,preisVersion:0,nurWebseite:{naht:16900,lenkrad:17900,farbe:18900}})).status,200);
  const both=await f.live();assert.deepEqual([both.revision,both.preise.naht,both.fotos.lack.sha256],[3,169,zweites]);
  assert.deepEqual((await f.read()).verlauf.map(item=>item.revision),[3,2],'reine Foto-Fassungen stehen nicht im Preisverlauf');
  // Zurück zum ursprünglichen Foto.
  assert.equal((await save('lack',null)).status,200);state=await f.read();
  assert.equal((await f.post({action:'fotos-veroeffentlichen',revision:3,fotoVersion:state.fotoVersion})).status,200);
  assert.deepEqual((await f.live()).fotos,{});
  const root=mkdtempSync(join(tmpdir(),'wg-webseite-sicherung-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  assert.equal((await backupData(f.directory,root)).assets,2,'eigene Fotos sind in der Sicherung');
});

test('ungültige Fotos, veraltete Ansicht und fehlende Beschreibung werden abgelehnt',async t=>{
  const f=await fixture(t);
  assert.equal((await f.upload(foto(1,200,400))).status,422);
  assert.ok([415,422].includes((await f.upload(new TextEncoder().encode('kein Bild'))).status));
  assert.equal((await f.upload(foto(1),{'Content-Type':'image/png'})).status,415);
  assert.equal((await f.upload(foto(1),{origin:'https://other.invalid'})).status,415);
  const {sha256}=await (await f.upload(foto(1))).json(),gut={sha256,fokus:[50,50],alt:''},body={action:'foto',revision:0,fotoVersion:0,platz:'lack',foto:gut};
  for(const falsch of [{platz:'logo'},{foto:undefined},{foto:{...gut,sha256:'a'.repeat(64)}},{foto:{...gut,fokus:[50,101]}},{foto:{...gut,fokus:[1.5,2]}},{foto:{...gut,alt:'x'.repeat(201)}}])
    assert.equal((await f.post({...body,...falsch})).status,400,JSON.stringify(falsch));
  assert.equal((await f.post({action:'fotos-veroeffentlichen',revision:0,fotoVersion:0})).status,409,'nichts geändert');
  assert.equal((await f.post(body)).status,200);
  assert.equal((await f.post(body)).status,409,'anderes Gerät war schneller');
  const ohne=await f.post({action:'fotos-veroeffentlichen',revision:0,fotoVersion:1});assert.equal(ohne.status,400);assert.match((await ohne.json()).error,/Lack und Scheinwerfer.*beschreiben/);
  assert.equal((await f.read()).revision,0);
});

test('nur der Betreiber sieht und ändert Fotos, nur der Webseiten-Server ruft sie ab',async t=>{
  const f=await fixture(t),{sha256}=await (await f.upload(foto(1))).json(),customer=await f.login('d'.repeat(64),'customer@example.invalid');
  assert.equal((await f.upload(foto(2),{cookie:customer})).status,403);
  assert.equal((await f.upload(foto(2),{cookie:''})).status,401);
  assert.equal((await f.get('/api/webseite-live/foto/'+sha256)).status,200);
  assert.equal((await f.get('/api/webseite-live/foto/'+sha256,{cookie:customer})).status,403);
  assert.equal((await f.get('/api/webseite-live/foto/'+sha256,{})).status,401);
  assert.equal((await f.get('/api/webseite-live/foto/..%2F..%2Fx')).status,404);
  assert.equal((await f.get('/api/website/foto/'+sha256,{})).status,401);
  assert.equal((await f.get('/api/website/foto/'+sha256,{...f.server,origin})).status,403);
  assert.equal((await f.get('/api/website/foto/'+'b'.repeat(64),f.server)).status,404);
});

test('Oberfläche: Foto wählen, beschreiben, verwerfen, veröffentlichen',async t=>{
  const dom=new JSDOM('<section id="r"></section>'),root=dom.window.document.querySelector('#r');t.after(()=>dom.window.close());
  const lack={...FOTO_PLAETZE.find(item=>item.key==='lack'),online:null,entwurf:null,geaendert:false,vorher:null};
  let state={revision:0,fotoVersion:0,webseite:null,fotos:[lack]};const calls=[],sent=[],toasts=[];
  const api=async(path,body)=>{
    if(!body)return state;calls.push(body);
    if(body.action==='foto')state={...state,fotoVersion:state.fotoVersion+1,fotos:[{...lack,entwurf:body.foto,geaendert:Boolean(body.foto)}]};
    else state={...state,revision:1,fotos:state.fotos.map(item=>({...item,online:item.entwurf,geaendert:false}))};
    return state;
  };
  let answer=()=>Response.json({error:'Das Foto ist zu klein.'},{status:422});
  await mountWebseiteFotos(root,{api,toast:text=>toasts.push(text),prepare:async()=>new ArrayBuffer(3),fetch:async(...args)=>{sent.push(args);return answer();}});
  const settle=()=>new Promise(resolve=>setTimeout(resolve,5)),publish=()=>root.querySelector('[data-fotos-veroeffentlichen]');
  assert.equal(publish().disabled,true);assert.match(root.querySelector('img').src,/webseite-foto-lack\.webp$/);
  const choose=async()=>{const field=root.querySelector('[data-datei]');Object.defineProperty(field,'files',{value:[{name:'x.jpg'}]});field.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await settle();};
  await choose();assert.match(root.querySelector('[data-foto-fehler]').textContent,/zu klein/);assert.equal(calls.length,0);
  answer=()=>Response.json({sha256:'a'.repeat(64),width:500,height:400});await choose();
  assert.deepEqual([sent[1][0],calls[0].platz,calls[0].foto],['/api/webseite-live/foto','lack',{sha256:'a'.repeat(64),fokus:[50,50],alt:''}]);
  assert.match(toasts[0],/unscharf/);assert.match(root.textContent,/1 Foto wird auf der Webseite geändert/);
  const alt=root.querySelector('[data-alt]');alt.value='Mein Audi';alt.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await settle();
  assert.equal(calls[1].foto.alt,'Mein Audi');
  publish().click();await settle();assert.equal(calls[2].action,'fotos-veroeffentlichen');assert.match(root.textContent,/Dein Foto ist auf der Webseite/);assert.equal(publish().disabled,true);
  root.querySelector('[data-original]').click();await settle();assert.equal(calls[3].foto,null);
});

test('Oberfläche: Beschreibung wird sicher ausgegeben, Testbereich nur lesend',()=>{
  const html=webseiteFotosHTML({revision:1,webseite:{revision:1},fotos:[{...FOTO_PLAETZE[0],online:null,vorher:null,geaendert:true,entwurf:{sha256:'a'.repeat(64),fokus:[0,0],alt:'"><b>x'}}]},{synthetic:true});
  assert.doesNotMatch(html,/<b>x/);assert.match(html,/data-fotos-veroeffentlichen disabled/);assert.match(html,/data-waehlen[^>]*disabled/);
});

test('Fotos auf Plätzen, die gerade nicht in der Liste stehen, bleiben beim Veröffentlichen erhalten',async t=>{
  const f=await fixture(t),{sha256}=await (await f.upload(foto(90))).json();
  const save=async key=>{const {revision,fotoVersion}=await f.read();assert.equal((await f.post({action:'foto',revision,fotoVersion,platz:key,foto:{sha256,fokus:[50,50],alt:'Audi'}})).status,200);};
  const publish=async()=>{const {revision,fotoVersion}=await f.read();assert.equal((await f.post({action:'fotos-veroeffentlichen',revision,fotoVersion})).status,200);};
  const liste=key=>[{key,bereich:'Test',name:key,breite:1200,hoehe:800,hell:null,bild:'/media/test.webp'}];
  const mit=key=>{f.env.websiteFetch=async()=>new Response(JSON.stringify(liste(key)));};
  mit('nur-webseite');await save('nur-webseite');await publish();
  // Neustart ohne erreichbare Webseite: nur die mitgelieferte Liste.
  delete f.env.websiteFetch;await save('lack');await publish();
  assert.deepEqual(Object.keys((await f.live()).fotos).sort(),['lack','nur-webseite']);
});
