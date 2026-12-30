// KI-Zentrale, Schritt 5: n8n-Verbindung gegen ein nachgebautes n8n. Das Mock führt den Code aus der ausgelieferten Workflow-Datei aus.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import vm from 'node:vm';
import {auftrag,fixture,hubKey,json} from './ki-zentrale-hilfe.mjs';
import {kiZentraleLauf,sammleEreignisse} from '../server/ki-zentrale.mjs';
import {sendeWarteschlange,signiere} from '../server/ki-zentrale-n8n.mjs';
import {n8nWorkflow} from '../server/ki-zentrale-workflow.mjs';
import {oeffentlicheIp,pruefeAdresse,sendeHttps} from '../server/ki-zentrale-transport.mjs';
import {leseEinstellung,setzeSchalter} from '../server/ki-zentrale-speicher.mjs';
import {setting} from '../src/worker.mjs';

// Montags ab 7 Uhr (Berlin) kommt der Wochenbericht als zusätzliches Ereignis dazu.
// Damit die Zählungen an jedem Tag gleich sind, läuft diese Datei montags mit der Uhr vom Dienstag.
if(new Intl.DateTimeFormat('en-US',{timeZone:'Europe/Berlin',weekday:'short'}).format(new Date())==='Mon'){
  const Echt=Date,versatz=24*3600_000;
  globalThis.Date=class extends Echt{constructor(...a){if(a.length)super(...a);else super(Echt.now()+versatz);}static now(){return Echt.now()+versatz;}};
}

const geheimnis='test-geheimnis-nur-fuer-die-pruefung-0123456789',maske={adresse:'https://n8n.example.com',webhook:'https://n8n.example.com/webhook/white-gloss-panel',geheimnis};
const hmac=text=>createHmac('sha256',geheimnis).update(text).digest('hex');
/** Nachgebautes n8n: gleiche Knoten, gleiche Reihenfolge wie im Workflow. Wartezeiten entfallen. */
function mockN8n(f,{schluessel=geheimnis,zustand='an'}={}){
  const workflow=n8nWorkflow(f.origin),code=name=>workflow.nodes.find(node=>node.name===name).parameters.jsCode,mock={zustand,schluessel,briefe:[],rueck:[],zurueck:true,offen:[]};
  const lauf=(name,eingang,pruefen)=>vm.runInNewContext('(()=>{'+code(name)+'})()',{$input:{first:()=>({json:eingang})},$:()=>({first:()=>({json:pruefen})}),Date,JSON,Math,Number,String})[0].json;
  const rechne=text=>createHmac('sha256',mock.schluessel).update(text).digest('hex');
  mock.sendeRueck=async aufgabe=>{const {brief,text}=lauf('Rückmeldung',aufgabe);const antwort=await f.app.fetch(new Request(f.origin+'/api/n8n/eingang',{method:'POST',headers:{'Content-Type':'application/json','x-wg-signatur':rechne(text)},body:JSON.stringify(brief)}));mock.rueck.push({art:brief.art,status:antwort.status,brief,...await antwort.json()});};
  mock.fehler=()=>mock.sendeRueck(lauf('Aufgabe: Fehler melden',{execution:{id:7,lastNodeExecuted:'An das Panel'}}));
  f.env.N8N_ADAPTER=async(_adresse,{text,headers})=>{
    if(mock.zustand==='aus')throw Object.assign(Error('weg'),{code:'ECONNREFUSED'});
    if(mock.zustand==='langsam')throw Object.assign(Error('zeit'),{name:'TimeoutError'});
    if(mock.zustand==='fremd')return {status:200,text:'<html>ok</html>'};
    if(mock.zustand==='inaktiv')return {status:404,text:''};
    const body=JSON.parse(text),p=lauf('Prüfen',{body,headers});
    if(rechne(p.text)!==p.signatur||p.frisch!==true)return {status:401,text:'{"ok":false}'};
    mock.briefe.push(body);
    const regel=workflow.nodes.find(node=>node.name==='Ereignis').parameters.rules.values,i=regel.findIndex(item=>item.conditions.conditions[0].rightValue===body.art);
    let ziel=workflow.connections['Ereignis'].main[i][0].node;while(!ziel.startsWith('Aufgabe: '))ziel=workflow.connections[ziel].main[0][0].node;
    if(mock.zurueck)mock.offen.push(mock.sendeRueck(lauf(ziel,{},p)));
    return {status:200,text:JSON.stringify({ok:true,id:body.id})};
  };
  mock.fertig=async()=>{while(mock.offen.length)await mock.offen.shift();};
  return mock;
}
const api=f=>({get:()=>f.get('/api/ki-zentrale/n8n',f.owner).then(f.ok),post:(pfad,daten={})=>f.post('/api/ki-zentrale/n8n/'+pfad,f.owner,daten)});
async function verbunden(t,options){const f=await fixture(t),n8n=mockN8n(f,options),a=api(f);await f.ok(await a.post('speichern',maske));await f.ok(await a.post('testen'));await n8n.fertig();return {f,n8n,a};}

test('Maske: Geheimnis bleibt auf dem Server, Testadresse und interne Adressen werden abgelehnt',async t=>{
  const f=await fixture(t),a=api(f);
  for(const falsch of [{webhook:'https://n8n.example.com/webhook-test/white-gloss-panel'},{webhook:'http://n8n.example.com/webhook/x'},{webhook:'https://127.0.0.1/webhook/x'},{webhook:'https://192.168.1.4/x'},{webhook:'https://[::1]/x'},{webhook:'https://localhost/x'},{adresse:'quatsch'},{geheimnis:'kurz'},{geheimnis:''},{webhook:'https://a:b@n8n.example.com/x'}])assert.equal((await a.post('speichern',{...maske,...falsch})).status,400,JSON.stringify(falsch));
  const text=await (await a.post('speichern',maske)).text();assert.ok(!text.includes(geheimnis));assert.equal(JSON.parse(text).geheimnisHinterlegt,true);
  const gespeichert=JSON.stringify(await leseEinstellung(f.env,'n8n'))+JSON.stringify((await f.env.DB.prepare('SELECT * FROM kz_protokoll').all()).results);assert.ok(!gespeichert.includes(geheimnis),'nur verschlüsselt, nie im Protokoll');
  assert.equal((await f.ok(await a.post('speichern',{...maske,geheimnis:''}))).geheimnisHinterlegt,true,'leer lassen behält das alte Geheimnis');
  assert.equal((await a.post('automatik',{an:true})).status,409,'ohne Test keine Automatik');
});
test('Verbindungstest: beide Richtungen, falsches Geheimnis, aus, langsam, fremde Seite, Workflow inaktiv',async t=>{
  const {f,n8n,a}=await verbunden(t);let stand=await a.get();assert.deepEqual([stand.test.hin,stand.test.zurueck],[true,true]);assert.equal(n8n.rueck[0].status,200);
  assert.equal((await f.ok(await a.post('automatik',{an:true}))).automatik,true);
  for(const [aendere,grund] of [[()=>{n8n.schluessel='x'.repeat(40);},/Geheimnis stimmt nicht/],[()=>{n8n.schluessel=geheimnis;n8n.zustand='aus';},/nicht erreichbar/],[()=>{n8n.zustand='langsam';},/nicht rechtzeitig/],[()=>{n8n.zustand='fremd';},/nicht vom White-Gloss-Workflow/],[()=>{n8n.zustand='inaktiv';},/aktiv/]]){aendere();stand=await f.ok(await a.post('testen'));assert.equal(stand.test.hin,false);assert.match(stand.test.fehler,grund);}
  n8n.zustand='an';n8n.zurueck=false;stand=await f.ok(await a.post('testen'));assert.deepEqual([stand.test.hin,stand.test.zurueck],[true,false]);
  stand=await f.ok(await a.post('speichern',{...maske,geheimnis:geheimnis+'neu'}));assert.equal(stand.automatik,false,'neue Daten brauchen einen neuen Test');
});
test('Ereignisse: nur Neues seit dem Einschalten, jedes einmal, ohne Personendaten, Ergebnis ist nur ein Entwurf',async t=>{
  const {f,n8n,a}=await verbunden(t);await auftrag(f.env,{at:'2026-01-01T10:00:00.000Z'});await f.ok(await a.post('automatik',{an:true}));
  const morgen=new Date(Date.now()+12*86400000).toISOString(),bis=new Date(Date.now()+12*86400000+3600000).toISOString();
  const montag=new Date(Date.now()+86400000);montag.setUTCHours(8,0,0,0);while(montag.getUTCDay()!==1)montag.setTime(montag.getTime()+86400000);const frueh=montag.getTime();
  const neu=await auftrag(f.env),termin=await auftrag(f.env,{status:'Termin verbindlich',extra:{appointment:{start:morgen,end:bis}}}),fertig=await auftrag(f.env,{status:'Erledigt'}),porsche=await auftrag(f.env,{source:{vehicleMake:'Porsche',vehicleModel:'911',vehicle:'Porsche 911',vehicleClass:'Luxus',amountCents:0}});await auftrag(f.env,{synthetic:true});
  await f.env.DB.prepare('INSERT INTO appointments VALUES(?,?,?)').bind(termin.id,morgen,bis).run();await setting(f.env,'lastScheduledError','Postfach: kundin@example.invalid');
  const vorher=JSON.stringify((await f.env.DB.prepare('SELECT * FROM orders ORDER BY id').all()).results);
  await kiZentraleLauf(f.env,frueh);await n8n.fertig();await kiZentraleLauf(f.env,frueh+300_000);await n8n.fertig();
  const arten=n8n.briefe.map(brief=>brief.art).sort();assert.deepEqual(arten,['alarm.fehler','anfrage.neu','anfrage.neu','auftrag.fertig','auftrag.termin','fahrzeug.pruefen','verbindungstest','woche.bericht']);
  assert.ok(n8n.rueck.every(item=>item.status===200),JSON.stringify(n8n.rueck));
  // Zufällige Auftragskennung und WG-Nummer können selbst „0170“ enthalten; sie zählen nicht als Personeninhalt.
  const text=JSON.stringify(n8n.briefe).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,'').replace(/WG-[0-9a-f]{6}/gi,'');
  for(const wort of ['Erika','Muster','kundin@','0170','Golf'])assert.ok(!text.includes(wort),wort);
  assert.equal(JSON.stringify((await f.env.DB.prepare('SELECT * FROM orders ORDER BY id').all()).results),vorher,'kein Auftrag geändert');assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM jobs').first()).n,0,'nichts zum Senden');
  const entwuerfe=(await f.env.DB.prepare('SELECT order_id,art,status FROM kz_entwuerfe').all()).results,von=id=>entwuerfe.filter(item=>item.order_id===id).map(item=>item.art).sort();
  assert.deepEqual(von(neu.id),['antwort']);assert.deepEqual(von(termin.id),['checkliste','terminerinnerung']);assert.deepEqual(von(fertig.id),['bewertung','pflege']);assert.deepEqual(von(porsche.id),['antwort']);assert.ok(entwuerfe.every(item=>item.status==='entwurf'));
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM kz_berichte').first()).n,1);
});
test('n8n weg: Warteschlange behält alles, versucht es später und zeigt den Fehler',async t=>{
  const {f,n8n,a}=await verbunden(t);await f.ok(await a.post('automatik',{an:true}));n8n.zustand='aus';const o=await auftrag(f.env);let jetzt=Date.now()+1000;
  await kiZentraleLauf(f.env,jetzt);let stand=await a.get();assert.equal(stand.zahlen.wartet,1);assert.match(stand.ereignisse[0].fehler,/nicht erreichbar/);
  n8n.zustand='an';await sendeWarteschlange(f.env,jetzt+1000);assert.equal((await a.get()).zahlen.wartet,1,'wartet die Pause ab');await sendeWarteschlange(f.env,jetzt+61000);await n8n.fertig();assert.equal((await a.get()).zahlen.wartet,0);
  n8n.zustand='aus';await auftrag(f.env);for(let i=0;i<8;i++){jetzt+=13*3600_000;await sammleEreignisse(f.env,Date.now());await sendeWarteschlange(f.env,jetzt);}
  stand=await a.get();assert.equal(stand.zahlen.fehler,1);n8n.zustand='an';const kaputt=stand.ereignisse.find(item=>item.status==='fehler');stand=await f.ok(await a.post('wiederholen',{id:kaputt.id}));await n8n.fertig();assert.equal(stand.zahlen.fehler,0);assert.equal((await a.post('wiederholen',{id:kaputt.id})).status,409);assert.ok(o.id);
});
test('Not-Aus stoppt beide Richtungen sofort',async t=>{
  const {f,n8n,a}=await verbunden(t);await f.ok(await a.post('automatik',{an:true}));const anzahl=n8n.briefe.length;await f.ok(await a.post('notaus',{an:true}));await auftrag(f.env);await kiZentraleLauf(f.env,Date.now()+1000);
  assert.equal(n8n.briefe.length,anzahl);await n8n.sendeRueck({ereignis:'11111111-1111',aufgabe:'wochenbericht_erstellen',daten:{}});assert.equal(n8n.rueck.at(-1).status,503);
  await f.ok(await a.post('notaus',{an:false}));await kiZentraleLauf(f.env,Date.now()+2000);assert.equal(n8n.briefe.length,anzahl+1);
});
test('Eingang: falsche Signatur, alte Zeit, Wiederholung, verbotene Aufgabe, fremder Auftrag, Browser',async t=>{
  const {f,n8n,a}=await verbunden(t);await f.ok(await a.post('automatik',{an:true}));const o=await auftrag(f.env),fremd=await auftrag(f.env,{synthetic:true});let nr=0;
  const sende=(aenderung={},kopf={},richtung='n8n')=>{const brief={v:1,id:'pruefung-'+(++nr),zeit:Date.now(),art:'anfrage_zusammenfassen',daten:JSON.stringify({auftrag:o.id}),...aenderung};return f.app.fetch(new Request(f.origin+'/api/n8n/eingang',{method:'POST',headers:{'Content-Type':'application/json','x-wg-signatur':signiere(geheimnis,richtung,brief),...kopf},body:JSON.stringify(brief)}));};
  assert.equal((await sende()).status,200);
  assert.deepEqual(await json(await sende({id:'pruefung-1'})),{ok:true,doppelt:true});
  assert.equal((await sende({},{'x-wg-signatur':hmac('falsch')})).status,401);assert.equal((await sende({},{'x-wg-signatur':'kurz'})).status,401);assert.equal((await sende({},{},'panel')).status,401,'Ereignis lässt sich nicht als Antwort zurückspielen');
  assert.equal((await sende({zeit:Date.now()-6*60_000})).status,401);assert.equal((await sende({zeit:Date.now()+6*60_000})).status,401);
  for(const art of ['auftrag_loeschen','preis_aendern','nachricht_senden','veroeffentlichen','constructor'])assert.equal((await sende({art})).status,403,art);
  assert.equal((await sende({daten:JSON.stringify({auftrag:fremd.id})})).status,404);assert.equal((await sende({daten:JSON.stringify({auftrag:"' OR 1=1"})})).status,404);assert.equal((await sende({daten:'[]'})).status,422);
  assert.equal((await sende({},{origin:'https://boese.example'})).status,403);assert.equal((await f.get('/api/n8n/eingang')).status,405);assert.equal((await sende({daten:'x'.repeat(9000)})).status,413);
  await n8n.fehler();assert.equal(n8n.rueck.at(-1).status,200);const {pruefliste}=await f.ok(await f.get('/api/ki-zentrale/heute',f.owner));assert.match(pruefliste.find(item=>item.art==='technik').grund,/An das Panel/);
});
test('Webseiten-Anfrage kommt an, auch wenn n8n und KI-Zentrale ausfallen',async t=>{
  const {f,n8n,a}=await verbunden(t);await f.ok(await a.post('automatik',{an:true}));n8n.zustand='aus';await setting(f.env,'hubKey',await f.protect(hubKey));await setting(f.env,'numberAudit',true);
  const anfrage=id=>({inquiry:{intake_version:1,id,name:'Erika Muster',email:'kundin@example.invalid',phone:'',package:'classic',class_id:'kompakt',vehicle_make:'VW',vehicle_model:'Golf',note:'Test',requested_services:[],pickup_requested:false,request_kind:'konfigurator',total_cents:16900,extra_ids:[]}});
  const sende=id=>f.app.fetch(new Request(f.origin+'/api/website/intake',{method:'POST',headers:{authorization:'Bearer '+hubKey,'Content-Type':'application/json'},body:JSON.stringify(anfrage(id))}));
  assert.equal((await json(await sende(501))).saved,true);await f.env.kiZentraleLaeuft;assert.equal((await a.get()).zahlen.wartet,1);
  await f.env.DB.prepare('DROP TABLE kz_wert_speicher').run();await f.env.DB.prepare('ALTER TABLE kz_bewertungen RENAME TO weg').run();assert.equal((await json(await sende(502))).saved,true);await f.env.kiZentraleLaeuft;
});
test('Workflow-Datei: kein Geheimnis, nur Panel-Adresse, jede Rückmeldung ist eine erlaubte Aufgabe',()=>{
  const w=n8nWorkflow('https://panel.example.invalid'),text=JSON.stringify(w),namen=new Set(w.nodes.map(node=>node.name));
  assert.equal(namen.size,w.nodes.length);for(const [von,{main}] of Object.entries(w.connections)){assert.ok(namen.has(von));for(const ziel of main.flat())assert.ok(namen.has(ziel.node),ziel.node);}
  assert.deepEqual([...new Set(w.nodes.map(node=>node.type.split('.')[1]))].sort(),['code','crypto','errorTrigger','httpRequest','if','respondToWebhook','stickyNote','switch','wait','webhook'],'keine Mail-, Lösch- oder Bezahlknoten');
  assert.equal((text.match(/https:\/\//g)??[]).length,1);assert.equal(w.active,false);
});
test('Transport: interne Adressen sind gesperrt',async()=>{
  for(const ip of ['127.0.0.1','10.1.1.1','172.20.0.1','192.168.0.1','169.254.169.254','100.64.0.1','0.0.0.0','::1','fc00::1','fe80::1','::ffff:10.0.0.1','x'])assert.equal(oeffentlicheIp(ip),false,ip);
  for(const ip of ['93.184.216.34','2a00:1450:4001::1'])assert.equal(oeffentlicheIp(ip),true,ip);
  assert.throws(()=>pruefeAdresse('https://panel.local/x','A'));await assert.rejects(async()=>sendeHttps('https://10.0.0.1/x',{text:'{}'}));
});
