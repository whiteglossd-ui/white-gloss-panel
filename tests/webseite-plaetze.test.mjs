// Fotoplätze kommen von der Webseite: gültige Liste übernehmen, alles andere verwerfen.
import test from 'node:test';
import assert from 'node:assert/strict';
import {FOTO_PLAETZE,fotoPlaetze,isPlatz,originalResponse,pruefePlaetze} from '../server/webseite-fotos.mjs';

const neu={key:'neu-motiv',bereich:'Startseite',name:'Neues Motiv',breite:1200,hoehe:800,hell:null,bild:'/media/neu/motiv-800.webp'};
const seite=(liste,type='image/webp')=>({websiteFetch:async url=>url.endsWith('.json')?new Response(JSON.stringify(liste)):new Response('bild',{headers:{'Content-Type':type}})});

test('ohne Verbindung gilt die mitgelieferte Liste',async()=>{
  const offline={websiteFetch:async()=>{throw Error('offline');}};
  assert.equal((await fotoPlaetze({})).length,FOTO_PLAETZE.length);
  assert.equal((await fotoPlaetze(offline)).length,FOTO_PLAETZE.length);
});
test('die Liste der Webseite ersetzt die mitgelieferte, neue Plätze bekommen eine Vorschau',async()=>{
  const env=seite([neu]);
  assert.deepEqual((await fotoPlaetze(env)).map(p=>[p.key,p.vorschau]),[['neu-motiv','/api/webseite-live/original/neu-motiv']]);
  assert.equal(await isPlatz(env,'neu-motiv'),true);assert.equal(await isPlatz(env,'lack'),false);
  assert.equal((await originalResponse(env,'neu-motiv')).headers.get('content-type'),'image/webp');
  assert.equal((await originalResponse(env,'fremd')).status,404);
  assert.equal((await originalResponse(seite([neu],'text/html'),'neu-motiv')).status,404);
});
test('ungültige Listen werden verworfen',()=>{
  for(const liste of [null,[],{},[neu,neu],[{...neu,key:'../x'}],[{...neu,bild:'https://fremd.example/x.webp'}],[{...neu,bild:'/media/../geheim.webp'}],[{...neu,breite:'1'}]])assert.equal(pruefePlaetze(liste),null);
});
test('ein langsam gescheiterter Abruf überschreibt keine neuere Liste',async()=>{
  let scheitern;const env={websiteFetch:()=>new Promise((_,reject)=>{scheitern=reject;})};
  const langsam=fotoPlaetze(env),abbrechen=scheitern;
  env.websiteFetch=seite([neu]).websiteFetch;await fotoPlaetze(env);
  abbrechen(Error('Zeitüberschreitung'));
  assert.deepEqual((await langsam).map(p=>p.key),['neu-motiv']);
  assert.deepEqual((await fotoPlaetze(env)).map(p=>p.key),['neu-motiv']);
});
