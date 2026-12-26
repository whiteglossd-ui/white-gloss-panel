// Copilot-Pipeline: Hauptmodell mit Unterchats, Qualitätsprüfung, Grenze je Aufgabe, Live-Stand,
// Werkzeuge mit Rechten, Anhänge und Gedächtnis. Alles im Prozess, mit nachgebauten Modellen. Keine Kosten.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {fixture} from './ki-zentrale-hilfe.mjs';
import {projekt,gedaechtnis,gedaechtnisAuswahl,merke} from '../server/copilot-speicher.mjs';
import {selbstTest} from '../server/copilot-ablauf.mjs';
import {START_MODELLE,START_ROLLEN} from '../server/copilot-router.mjs';
import {darf,erlaubteAdresse,nutzeWerkzeug,seitenText} from '../server/copilot-werkzeuge.mjs';
import {ANHANG_GRENZEN,leseAnhaenge,mitAnhaengen} from '../server/copilot-dateien.mjs';
import {brecheLaeufeAb,letzterLauf,starteLauf} from '../server/copilot-lauf.mjs';
import {holeHttps} from '../server/ki-zentrale-transport.mjs';

const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64').toString('base64');
const b64=t=>Buffer.from(t).toString('base64');
const name=id=>START_MODELLE.find(m=>m.id===id).name;
const unterchatRolle=system=>/Unterchat im Copiloten \((.+?)\)/.exec(system)?.[1]??'';
const istPruefung=system=>system.startsWith('Du prüfst die Antwort');

/** Nachgebauter Router: `regel` sieht Systemtext und Anfrage und antwortet wie ein Modell. */
function modell(f,regel){
  const rufe=[];
  f.env.KI_ROUTER_ADAPTER=async(url,o={})=>{
    if(url.endsWith('/health'))return new Response('{}');
    const body=JSON.parse(o.body),system=typeof body.messages[0]?.content==='string'?body.messages[0].content:'';
    rufe.push({...body,system});
    const text=await regel(system,body,rufe.length),[provider,...rest]=body.model.split('/');
    return Response.json({choices:[{message:{content:typeof text==='string'?text:JSON.stringify(text)}}],usage:{prompt_tokens:1000,completion_tokens:500},extra_fields:{routing_info:{provider,model:rest.join('/')}}});
  };
  return rufe;
}
const sprich=async(f,text,extra={})=>f.ok(await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',text,...extra}));
const letzte=s=>s.verlauf.at(-1);
const PLAN={aktion:'agenten',agenten:[{rolle:'helfer',titel:'Text',auftrag:'Schreib zwei Sätze zur Keramik.'},{rolle:'recherche',titel:'Quellen',auftrag:'Suche Pflegehinweise mit Quelle.'},{rolle:'chef',titel:'Falsche Rolle',auftrag:'x'}]};

test('Hauptmodell startet Unterchats, Claude prüft, jeder Schritt zeigt Modell, Status und Kosten',async t=>{
  const f=await fixture(t);let koordinator=0;
  const rufe=modell(f,system=>{
    if(istPruefung(system))return {ok:true,urteil:'Passt.'};
    const rolle=unterchatRolle(system);if(rolle)return 'Ergebnis '+rolle;
    return ++koordinator===1?PLAN:{aktion:'antwort',text:'Fertig: beides liegt vor.',merken:[{text:'Keramik immer mit Pflegehinweis',art:'entscheidung'}]};
  });
  const s=await sprich(f,'Mach mir einen Keramiktext mit Quellen');
  assert.equal(letzte(s).text,'Fertig: beides liegt vor.');assert.equal(s.arbeitet,false);
  const d=letzte(s).daten;
  assert.deepEqual(d.schritte.map(x=>[x.art,x.titel,x.status]),[['agent','Text','fertig'],['agent','Quellen','fertig'],['pruefung','Qualitätsprüfung','fertig']]);
  assert.deepEqual(d.schritte.map(x=>x.modell),[name(START_ROLLEN.helfer[0]),name(START_ROLLEN.recherche[0]),name(START_ROLLEN.pruefer[0])]);
  assert.ok(d.schritte.every(x=>x.dollar>0));assert.equal(d.pruefung.ok,true);assert.equal(d.schritte.at(-1).ergebnis,'Bestanden. Passt.');
  assert.equal(rufe.length,5,'zweimal Koordinator, zwei Unterchats, eine Prüfung; die falsche Rolle startet nichts');
  const {lauf,arbeitet}=await f.ok(await f.get('/api/copilot/lauf?projekt=white-gloss',f.owner));
  assert.equal(arbeitet,false);assert.equal(lauf.status,'fertig');assert.equal(lauf.id,d.lauf);
  assert.deepEqual(lauf.schritte.map(x=>x.art),['modell','agent','agent','modell','pruefung']);
  assert.ok(lauf.dollar>0);assert.ok(Math.abs(lauf.dollar-lauf.schritte.reduce((n,x)=>n+x.dollar,0))<1e-5,'Kosten je Aufgabe sind die Summe der Schritte');assert.equal(d.dollar,lauf.dollar);
  const vorschlag=s.gedaechtnis.find(g=>g.text==='Keramik immer mit Pflegehinweis');assert.deepEqual([vorschlag.art,vorschlag.status],['entscheidung','offen']);
});

test('Prüfung nicht bestanden: eine Nachbesserung, dann gilt die neue Antwort',async t=>{
  const f=await fixture(t);let koordinator=0,pruefungen=0;
  const rufe=modell(f,system=>{
    if(istPruefung(system)){pruefungen++;return {ok:false,urteil:'Die Quelle fehlt.'};}
    if(unterchatRolle(system))return 'Ergebnis';
    return [PLAN,{aktion:'antwort',text:'Erster Entwurf.'},{aktion:'antwort',text:'Zweiter Entwurf mit Quelle.'}][koordinator++];
  });
  const s=await sprich(f,'Bitte mit Quelle');
  assert.equal(letzte(s).text,'Zweiter Entwurf mit Quelle.');assert.equal(pruefungen,1);
  assert.equal(letzte(s).daten.pruefung.nachgebessert,true);
  assert.ok(JSON.stringify(rufe.at(-1).messages).includes('Die Quelle fehlt.'),'die Kritik geht an das Hauptmodell zurück');
});

test('Selbsttest der Kette: Unterchats und Prüfung, ohne Gespräch, Gedächtnis und Aufträge, höchstens alle 10 Minuten',async t=>{
  const f=await fixture(t);let koordinator=0;
  const rufe=modell(f,system=>{
    if(istPruefung(system))return {ok:true,urteil:'Gut.'};
    if(unterchatRolle(system))return 'Ergebnis';
    return [{aktion:'auftrag',text:'x',titel:'x',ziel:'x',schritte:[{wer:'helfer',titel:'a',anweisung:'b'}]},PLAN,{aktion:'antwort',text:'Zwei Ergebnisse liegen vor.',merken:'Test nicht merken'}][koordinator++];
  });
  const e=await selbstTest(f.env);
  assert.deepEqual([e.ok,e.pruefung,e.schritte.length,e.antwort],[true,true,3,'Zwei Ergebnisse liegen vor.']);
  const s=await f.ok(await f.get('/api/copilot/stand?projekt=white-gloss',f.owner));
  assert.deepEqual([s.verlauf.length,s.gedaechtnis.length,s.auftraege.length],[0,0,0]);
  const anzahl=rufe.length;assert.equal((await selbstTest(f.env)).zeit,e.zeit);assert.equal(rufe.length,anzahl,'kein zweiter bezahlter Lauf');
});

test('Grenze je Aufgabe: Unterchats starten nicht mehr und Lars sieht warum',async t=>{
  const f=await fixture(t);
  await f.ok(await f.post('/api/copilot/rolle',f.owner,{rolle:'koordinator',liste:['openrouter/anthropic/claude-opus-5.6']}));
  const e=await f.ok(await f.post('/api/copilot/grenzen',f.owner,{grenzen:{copilot:500,berichte:200,programmierung:300,foto:200,kunde:500},aufgabeCent:1}));assert.equal(e.aufgabeCent,1);
  const rufe=modell(f,()=>PLAN);
  const s=await sprich(f,'Große Aufgabe');
  assert.equal(rufe.length,1,'nach der Grenze kostet nichts mehr');
  assert.match(letzte(s).text,/Grenze je Aufgabe \(0,01 \$\) ist erreicht/);
  assert.match(letzte(s).text,/nicht gestartet/);
  assert.equal((await f.post('/api/copilot/grenzen',f.owner,{grenzen:{copilot:500,berichte:200,programmierung:300,foto:200,kunde:500},aufgabeCent:0})).status,400);
});

test('Live-Stand: Während der Arbeit sichtbar, keine zweite Nachricht, nach Neustart „abgebrochen“',async t=>{
  const f=await fixture(t);f.env.COPILOT_WARTE_MS=0;let weiter;const tor=new Promise(r=>{weiter=r;});
  modell(f,async()=>{await tor;return {aktion:'antwort',text:'Jetzt fertig.'};});
  const s=await sprich(f,'Denk länger nach');
  assert.equal(s.arbeitet,true);assert.equal(s.lauf.status,'laeuft');assert.deepEqual(s.lauf.schritte.map(x=>[x.titel,x.status]),[['Koordinator plant','laeuft']]);
  assert.equal(s.lauf.schritte[0].modell,name(START_ROLLEN.koordinator[0]));
  assert.equal((await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',text:'Noch was'})).status,409);
  weiter();
  let stand;for(let i=0;i<100;i++){stand=await f.ok(await f.get('/api/copilot/lauf?projekt=white-gloss',f.owner));if(!stand.arbeitet)break;await new Promise(r=>setTimeout(r,20));}
  assert.deepEqual([stand.arbeitet,stand.lauf.status],[false,'fertig']);
  assert.equal(letzte(await f.ok(await f.get('/api/copilot/stand?projekt=white-gloss',f.owner))).text,'Jetzt fertig.');
  const lauf=await starteLauf(f.env,'white-gloss');await lauf.beginne('modell','Koordinator plant');await brecheLaeufeAb(f.env);
  assert.equal((await letzterLauf(f.env,'white-gloss')).status,'abgebrochen');
  assert.throws(()=>f.env.DB.sql.prepare('DELETE FROM cp_laeufe').run(),/nicht gelöscht/);
});

test('Werkzeuge: nur mit Recht des Projekts, ohne Kundendaten, mit Protokoll',async t=>{
  const f=await fixture(t),p=await projekt(f.env,'white-gloss'),ohne={...p,werkzeuge:['webseite_pruefen']};
  assert.equal(darf(p,'post'),true);assert.equal(darf(ohne,'post'),false);assert.equal(darf(p,'loeschen'),false);assert.equal(darf(ohne,'kosten'),true);
  assert.deepEqual(await nutzeWerkzeug(f.env,ohne,'post',''),{ok:false,text:'Dieses Werkzeug ist für das Projekt nicht erlaubt.'});
  assert.match((await nutzeWerkzeug(f.env,p,'loeschen','')).text,/gibt es nicht/);
  const rufe=[];f.env.WEB_ADAPTER=async url=>{rufe.push(url);
    if(url.startsWith('https://api.github.com/'))return {status:200,typ:'application/json',text:url.includes('/pulls')?'[{"number":7,"title":"Test"}]':url.includes('check-runs')?'{"check_runs":[{"name":"check","conclusion":"success"}]}':'[{"sha":"abcdef0123456","commit":{"message":"Fix\\nmehr"}}]'};
    return {status:200,typ:'text/html; charset=utf-8',adresse:url,text:'<html><head><title>Preise</title><script>boese()</script></head><body><h1>Classic</h1><p>169&nbsp;&euro;</p></body></html>'};};
  const gh=await nutzeWerkzeug(f.env,p,'github','white-gloss-panel');assert.match(gh.text,/#7 Test/);assert.match(gh.text,/check=success/);
  assert.match((await nutzeWerkzeug(f.env,p,'github','fremd/repo')).text,/gehört nicht zum Projekt/);assert.ok(rufe.every(u=>!u.includes('fremd')));
  const seite=await nutzeWerkzeug(f.env,p,'seite','https://white-gloss.de/preise');assert.match(seite.text,/Classic\n169 €/);assert.ok(!seite.text.includes('boese'));
  assert.equal((await nutzeWerkzeug(f.env,p,'seite','https://fremd.example/x')).ok,false);
  assert.equal((await nutzeWerkzeug(f.env,p,'seite','https://fremd.example/x',{nachricht:'lies https://fremd.example/x bitte'})).ok,true);
  assert.equal(erlaubteAdresse('https://white-gloss.de.fremd.example/','x'),false);assert.equal(erlaubteAdresse('http://white-gloss.de/','x'),false);assert.equal(erlaubteAdresse('https://lars:geheim@white-gloss.de/',''),false);
  for(const adresse of ['https://127.0.0.1/','https://[::1]/','https://169.254.169.254/latest','https://localhost/','https://server.internal/'])await assert.rejects(holeHttps(adresse),/nicht erreichbar/,adresse);
  assert.equal(seitenText('<p>a &#228; &#x41;</p>'),'a ä A');
  const post=await nutzeWerkzeug(f.env,p,'post','');assert.ok(/ungelesene Mails|nicht eingerichtet/.test(post.text));
  const zeilen=(await f.env.DB.prepare("SELECT bezug,daten FROM kz_protokoll WHERE was='Werkzeug genutzt' ORDER BY id").all()).results;
  assert.deepEqual(zeilen.map(z=>z.bezug),['github','github','seite','seite','seite','post'],'abgelehnte Rechte und unbekannte Namen führen nichts aus');
  assert.ok(zeilen.every(z=>!z.daten.includes('169')),'im Protokoll stehen keine Inhalte');
});

test('Anhänge: am Inhalt geprüft, Schlüssel entfernt, nichts gespeichert, Bilder gehen nur mit dieser Frage mit',async t=>{
  const f=await fixture(t);f.env.PDF_TEXT=async()=>'Rechnung 12 über 40 Euro';
  const geheim='sk-or-v1-abcdefabcdefabcdefabcdef';
  const a=await leseAnhaenge(f.env,[{name:'bild.png',daten:PNG},{name:'notiz.txt',daten:b64('Schlüssel '+geheim+' und Mail erika@example.invalid')},{name:'r.pdf',daten:b64('%PDF-1.4 x')}]);
  assert.deepEqual(a.namen,['bild.png','notiz.txt','r.pdf']);assert.equal(a.bilder.length,1);assert.ok(a.bilder[0].url.startsWith('data:image/png;base64,'));
  assert.equal((await leseAnhaenge(f.env,[{name:'erika@example.invalid.txt',daten:b64('x')}])).namen[0],'[E-Mail]');
  assert.ok(!a.texte[0].text.includes(geheim));assert.ok(!a.texte[0].text.includes('erika@'));assert.match(a.texte[1].text,/Rechnung 12/);
  const inhalt=mitAnhaengen('Was ist das?',a);assert.equal(inhalt.length,2);assert.equal(inhalt[1].type,'image_url');
  const word=async xml=>(await new JSZip().file('word/document.xml',xml).generateAsync({type:'nodebuffer',compression:'DEFLATE'})).toString('base64');
  assert.equal((await leseAnhaenge(f.env,[{name:'a.docx',daten:await word('<w:p><w:t>Angebot &amp; Preis</w:t></w:p>')}])).texte[0].text.trim(),'Angebot & Preis');
  await assert.rejects(leseAnhaenge(f.env,[{name:'bombe.docx',daten:await word('<w:t>'+'a'.repeat(9*1024*1024)+'</w:t>')}]),/zu groß/);
  await assert.rejects(leseAnhaenge(f.env,[{name:'x.exe',daten:b64('MZ\u0000\u0000')}]),/nicht unterstützt/);
  await assert.rejects(leseAnhaenge(f.env,[{name:'x.png',daten:'kein base64!'}]),/beschädigt/);
  await assert.rejects(leseAnhaenge(f.env,Array(ANHANG_GRENZEN.anzahl+1).fill({name:'a.txt',daten:b64('a')})),/Höchstens/);
  const gross=Buffer.concat([Buffer.from([0xff,0xd8,0xff]),Buffer.alloc(ANHANG_GRENZEN.bildZeichen)]).toString('base64');
  await assert.rejects(leseAnhaenge(f.env,[{name:'gross.jpg',daten:gross}]),/zusammen zu groß/);
  const rufe=modell(f,()=>({aktion:'antwort',text:'Ein Punkt.'}));
  const s=await sprich(f,'Was ist auf dem Bild?',{anhaenge:[{name:'bild.png',daten:PNG}]});
  assert.equal(rufe[0].messages.at(-1).content[1].type,'image_url');
  assert.deepEqual(s.verlauf.at(-2).daten.anhaenge,['bild.png']);
  assert.ok(!JSON.stringify(f.env.DB.sql.prepare('SELECT * FROM cp_verlauf').all()).includes(PNG.slice(0,40)),'das Bild steht nicht in der Datenbank');
});

test('Gedächtnis: Suche findet Umlaute, nur Bestätigtes geht an die KI, Art bleibt erhalten',async t=>{
  const f=await fixture(t),id='white-gloss';
  await f.ok(await f.post('/api/copilot/gedaechtnis/merken',f.owner,{projekt:id,text:'Öffnungszeiten Montag bis Freitag',art:'entscheidung'}));
  await merke(f.env,{projekt:id,text:'Unbestätigter Vorschlag zu Öffnungszeiten',quelle:'copilot'});
  const p=await projekt(f.env,id),w=await nutzeWerkzeug(f.env,p,'gedaechtnis','oeffnungszeiten');
  assert.match(w.text,/Öffnungszeiten Montag/);assert.ok(!w.text.includes('Unbestätigter'));
  const alle=await gedaechtnis(f.env,id);assert.ok(!gedaechtnisAuswahl(alle,'Öffnungszeiten').includes('Unbestätigter'));
  assert.equal(alle.find(e=>e.text.startsWith('Öffnungszeiten')).art,'entscheidung');
  const e=await f.ok(await f.post('/api/copilot/rolle',f.owner,{rolle:'helfer',liste:[START_ROLLEN.stark[0]]}));assert.equal(e.eigeneRollen,true);
  const zurueck=await f.ok(await f.post('/api/copilot/rollen/standard',f.owner,{}));assert.equal(zurueck.eigeneRollen,false);assert.deepEqual(zurueck.rollen.find(r=>r.id==='helfer').modelle,START_ROLLEN.helfer);
});

test('Unterchats: eigener Verlauf, gleiches Gedächtnis, Ergebnis in den Hauptchat, Schließen löscht nichts',async t=>{
  const f=await fixture(t);
  const rufe=modell(f,(system,body)=>{
    if(istPruefung(system))return {ok:true,urteil:'Gut.'};
    const frage=body.messages.findLast(m=>m.role==='user').content;
    return {aktion:'antwort',text:system.includes('im Unterchat „Winterflyer“')?'Antwort im Unterchat auf: '+frage:'Antwort im Hauptchat auf: '+frage};
  });
  const post=async(name,body)=>f.ok(await f.post('/api/copilot/'+name,f.owner,{projekt:'white-gloss',...body}));
  await sprich(f,'Nur im Hauptchat');
  const neu=await post('unterchat/anlegen',{titel:'Winterflyer',text:'Drei Ideen bitte'});
  const chat=neu.chat;
  assert.ok(chat);assert.deepEqual(neu.unterchats,[{id:chat,titel:'Winterflyer'}]);
  assert.deepEqual(neu.verlauf.map(v=>v.text),['Drei Ideen bitte','Antwort im Unterchat auf: Drei Ideen bitte']);
  const zweite=await sprich(f,'Und eine vierte',{chat});
  assert.equal(zweite.verlauf.length,4);
  assert.ok(!JSON.stringify(rufe.at(-1).messages).includes('Nur im Hauptchat'),'der Unterchat kennt den Hauptverlauf nicht');
  const haupt=await f.ok(await f.get('/api/copilot/stand?projekt=white-gloss',f.owner));
  assert.equal(haupt.chat,'');assert.deepEqual(haupt.verlauf.map(v=>v.text),['Nur im Hauptchat','Antwort im Hauptchat auf: Nur im Hauptchat']);
  const vorUebergabe=rufe.length,danach=await post('unterchat/uebergeben',{chat});
  assert.equal(rufe.length,vorUebergabe,'Übergabe kostet keinen KI-Aufruf');
  assert.equal(danach.chat,'');assert.ok(letzte(danach).text.startsWith('Ergebnis aus dem Unterchat „Winterflyer“:'));assert.ok(letzte(danach).text.includes('Und eine vierte'));
  const zu=await post('unterchat/schliessen',{chat});
  assert.deepEqual(zu.unterchats,[]);
  assert.equal((await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',chat,text:'noch da?'})).status,404);
  assert.equal((await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',chat:'fremd',text:'x'})).status,404);
  assert.equal((await f.env.DB.prepare("SELECT count(*) n FROM cp_verlauf WHERE json_extract(daten,'$.chat')=?").bind(chat).first()).n,4,'Schließen löscht den Verlauf nicht');
});
