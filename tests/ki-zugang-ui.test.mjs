// Karte „ChatGPT“ auf der KI-Seite: zeigt Verbindungen, sperrt Kundendaten als Voreinstellung, trennt nur nach Rückfrage.
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {kiZugangHTML,mountKiZugang} from '../public/ki-zugang.js';

const stand=(extra={})=>({eingerichtet:true,adresse:'https://panel.example.invalid/mcp',entwuerfe:true,kundendaten:false,verbindungen:[{id:'abcdefghijkl',art:'webseite',bis:'2027-01-20T10:00:00Z'}],...extra});
async function setup({antwort=stand(),fehler,ja=true}={}){
  const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.getElementById('root'),sent=[],fragen=[];
  const api=async(path,data)=>{assert.equal(path,'ki/zugang');if(data===undefined)return antwort;sent.push(data);if(fehler)throw Error(fehler);
    return data.trennen?{...antwort,verbindungen:[]}:{...antwort,kundendaten:data.kundendaten};};
  await mountKiZugang(root,{api,confirm:text=>{fragen.push(text);return ja;}});
  const tick=()=>new Promise(done=>setTimeout(done));
  const schalter=async on=>{const field=root.querySelector('[data-ki-kundendaten]');field.checked=on;field.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await tick();};
  const click=async selector=>{root.querySelector(selector).click();await tick();};
  return {root,sent,fragen,schalter,click};
}

test('Kundendaten sind zuerst gesperrt und gehen nur nach Rückfrage auf, zu ohne Rückfrage',async()=>{
  const f=await setup();
  assert.equal(f.root.querySelector('[data-ki-kundendaten]').checked,false);
  assert.match(f.root.textContent,/Namen, Kontakte und Nachrichten sind gesperrt/);
  await f.schalter(true);
  assert.equal(f.fragen.length,1);assert.deepEqual(f.sent,[{kundendaten:true}]);
  assert.match(f.root.textContent,/Kundendaten sind freigegeben/);
  await f.schalter(false);
  assert.equal(f.fragen.length,1,'Sperren braucht keine Rückfrage');assert.deepEqual(f.sent.at(-1),{kundendaten:false});
});
test('Abgelehnte Rückfrage sendet nichts, ein Fehler stellt den Stand vom Server wieder her',async()=>{
  const nein=await setup({ja:false});
  await nein.schalter(true);await nein.click('[data-ki-trennen]');
  assert.deepEqual(nein.sent,[]);assert.equal(nein.root.querySelector('[data-ki-kundendaten]').checked,false);
  const kaputt=await setup({fehler:'Server nicht erreichbar.'});
  await kaputt.schalter(true);
  assert.equal(kaputt.root.querySelector('[data-ki-kundendaten]').checked,false);
  assert.match(kaputt.root.querySelector('[data-ki-status]').textContent,/Server nicht erreichbar/);
});
test('Trennen meldet die Kurzkennung, ohne Einrichtung gibt es keinen Schalter, Texte werden maskiert',async()=>{
  const f=await setup();
  await f.click('[data-ki-trennen]');
  assert.deepEqual(f.sent,[{trennen:'abcdefghijkl'}]);assert.match(f.root.textContent,/Nicht verbunden/);
  assert.doesNotMatch(kiZugangHTML(stand({eingerichtet:false})),/data-ki-kundendaten/);
  assert.doesNotMatch(kiZugangHTML(stand({adresse:'<img src=x>'})),/<img/);
});
