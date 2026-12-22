// Etappe 5 (Kundenweg): Mit Schalter an legt die Eingangsbestätigung kein Passwort mehr an. Neue Kunden bekommen
// einen Einladungslink (24 Stunden, einmalig, nur als Hash gespeichert); das Konto entsteht erst mit dem Passwort
// des Kunden. Schalter aus: unverändert (Passwort in der Mail). Synthetische Daten, kein echter Versand.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {randomBytes} from 'node:crypto';
import {digest,sessionIdentity} from '../server/auth.mjs';
import {customerAuth} from '../server/customer-auth.mjs';
import {setting,protect} from '../src/worker.mjs';
import {chatNotificationsSettled} from '../server/chat.mjs';

const origin='https://panel.example.invalid',email='testkunde@example.invalid',password='Ein synthetisches Kundenpasswort 2026',hub='synthetic-hub-secret-with-at-least-32-characters';
const cookie=(response,name='session')=>response.headers.getSetCookie().find(value=>value.startsWith('__Host-wg-'+name+'='))?.split(';')[0];
const post=(path,input,cookies='')=>new Request(origin+path,{method:'POST',headers:{origin,'content-type':'application/json',...(cookies?{cookie:cookies}:{})},body:JSON.stringify(input)});
const auth=(action,input,cookies)=>post('/auth/customer/'+action,input,cookies);
const token=url=>new URLSearchParams(new URL(url).hash.slice(1)).get('setup');
const mailURL=mail=>/https:\/\/\S+/.exec(mail.text)?.[0];
const mailPassword=mail=>/^Passwort: ([A-Za-z2-9]{7})$/m.exec(mail.text)?.[1];
const inquiry=(id,address)=>({id,intake_version:1,customer_name:'Synthetischer Testkunde',phone:'',email:address,vehicle:'Testmarke Modell',vehicle_make:'Testmarke',vehicle_model:'Modell',package_id:'rundum-service',class_id:'',extra_ids:[],city_slug:'',note:'Synthetische Anfrage.',total_cents:0,pickup_cents:0,preferred_date:'',preferred_slot:'',address:'',review_email_consent:false,request_kind:'rundum-service',requested_services:['Smart Repair'],pickup_requested:true});
async function fixture(t,schalter){
 const env={DB:new PanelDatabase(':memory:'),PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,5).toString('base64'),ASSETS:{fetch:async()=>new Response('asset')},BUCKET:{get:async()=>null},...(schalter?{PANEL_DATENKERN_ENABLED:'true'}:{})};
 const app=await createApplication(env),mails=[];t.after(async()=>{await chatNotificationsSettled();env.DB.close();});
 for(const [key,value] of Object.entries({numberAudit:true,hubKey:await protect(env,hub),hubVerified:true,websiteBaseline:{maxId:0},resendKey:await protect(env,'synthetic-provider-key'),emailVerified:true,sendApproved:true,sender:'synthetic@example.invalid'}))await setting(env,key,value);
 t.mock.method(globalThis,'fetch',async(url,options)=>{assert.equal(url,'https://api.resend.com/emails');mails.push(JSON.parse(options.body));return Response.json({id:'synthetic-mail-'+mails.length});});
 const send=async(id,address=email)=>{const response=await app.fetch(new Request(origin+'/api/website/intake',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+hub},body:JSON.stringify({inquiry:inquiry(id,address)})}));assert.equal(response.status,200,await response.clone().text());return (await env.DB.prepare('SELECT order_id FROM website_intakes WHERE website_id=?').bind(String(id)).first()).order_id;};
 return {env,app,mails,send};
}
const links=env=>env.DB.prepare('SELECT * FROM auth_customer_setup_links').all().then(r=>r.results);
const credential=env=>env.DB.prepare('SELECT * FROM auth_customer_credentials WHERE email=?').bind(email).first();

test('K5.1 Schalter an: Einladungslink statt Passwort, Konto erst nach dem Passwort des Kunden',async t=>{
 const f=await fixture(t,true),first=await f.send(501),now=Date.now();
 const mail=f.mails[0],url=mailURL(mail),raw=token(url);
 assert.equal(mailPassword(mail),undefined,'kein Passwort in der Mail');assert.doesNotMatch(mail.text,/Passwort: /);
 assert.match(mail.text,/24 Stunden/);assert.match(raw,/^[a-f0-9]{64}$/);
 assert.equal(new URL(url).pathname,'/auth/customer');assert.equal(new URL(url).searchParams.get('step'),'link');assert.equal(new URL(url).searchParams.get('returnTo'),'/kunde#'+first);
 assert.ok(!new URL(url).search.includes(raw),'Token nur im URL-Hash');
 assert.equal(await credential(f.env),null,'vor dem Passwort-POST gibt es kein Konto');
 const [row]=await links(f.env);
 assert.equal(row.token_hash,digest(raw));assert.equal(row.token_sealed,'','keine entschlüsselbare Kopie');assert.ok(!JSON.stringify(row).includes(raw));
 assert.ok(row.expires_at-row.created_at===86400000&&row.created_at<=now);
 // Scanner/Vorschau: GET und HEAD verbrauchen nichts.
 assert.equal((await f.app.fetch(new Request(url))).status,200);assert.equal((await f.app.fetch(new Request(url,{method:'HEAD'}))).status,200);
 assert.equal((await links(f.env))[0].state,'active');assert.equal(await credential(f.env),null);
 // Bestätigung allein öffnet keine Kundendaten.
 const proof=await f.app.fetch(auth('link',{token:raw}));assert.equal(proof.status,200);const grant=cookie(proof,'setup');
 assert.equal((await f.app.fetch(new Request(origin+'/api/portal/me',{headers:{cookie:grant}}))).status,401);assert.equal(await credential(f.env),null);
 const saved=await f.app.fetch(auth('password',{password,confirmation:password},grant));assert.equal(saved.status,200);
 assert.ok(await credential(f.env),'Konto entsteht mit dem Passwort');assert.equal((await links(f.env))[0].state,'used');
 assert.equal((await f.app.fetch(auth('link',{token:raw}))).status===200&&(await (await f.app.fetch(auth('link',{token:raw}))).json()).login,true,'verbrauchter Link führt nur zum Login');
 // Mandantentrennung: nur eigene Anfragen.
 const foreign=await f.send(502,'fremd@example.invalid'),session=cookie(saved);
 assert.equal(await sessionIdentity(f.env,new Request(origin,{headers:{cookie:session}})),email);
 const me=await (await f.app.fetch(new Request(origin+'/api/portal/me',{headers:{cookie:session}}))).json();assert.deepEqual(me.orders.map(o=>o.id),[first]);
 assert.equal((await f.app.fetch(post('/api/portal/o/'+foreign+'/chat',{},session))).status,403);
 // Bestandskunde: nur Login-Link, kein neuer Einladungslink, Konto unverändert.
 const before=await credential(f.env),second=await f.send(503),again=f.mails.at(-1);
 assert.equal(new URL(mailURL(again)).hash,'');assert.equal(new URL(mailURL(again)).searchParams.get('returnTo'),'/kunde#'+second);assert.equal(mailPassword(again),undefined);
 assert.deepEqual(await credential(f.env),before);assert.equal((await links(f.env)).filter(r=>r.email===email).length,1);
});

test('K5.2 Einladung läuft nach 24 Stunden ab und ist ohne Hash wertlos',async t=>{
 const f=await fixture(t,true);await f.send(511);const raw=token(mailURL(f.mails[0])),[row]=await links(f.env);
 assert.equal((await customerAuth(f.env,auth('link',{token:raw}),row.expires_at)).status,401);
 assert.equal((await customerAuth(f.env,auth('link',{token:'0'.repeat(64)}),row.created_at)).status,401);
 assert.equal(await credential(f.env),null);
});

// B-1 (Lars 22.12.2026): Auch mit Schalter aus kein Passwort per Mail und kein vorab angelegtes Konto, nur der 24-Stunden-Link.
test('K5.3 Schalter aus (B-1): Eingangsbestätigung nur mit 24-Stunden-Einladungslink, kein Passwort, kein Vorab-Konto',async t=>{
 const f=await fixture(t,false);await f.send(521);
 assert.equal(mailPassword(f.mails[0]),undefined);assert.doesNotMatch(f.mails[0].text,/Passwort: /);
 assert.match(new URL(mailURL(f.mails[0])).hash,/^#setup=[a-f0-9]{64}$/);assert.match(f.mails[0].text,/24 Stunden gültig, nur einmal nutzbar/);
 assert.equal((await links(f.env)).length,1);assert.equal(await credential(f.env),null);
});

test('K5.4 Konfigurator-Testanfrage: Anfrage im Testbereich, Wunschtag, Kundenansicht nur dieser Auftrag, kein Konto',async t=>{
 const f=await fixture(t,true);
 const konfig=(id,wunschtag)=>({...inquiry(id,'echt@example.invalid'),test:true,request_kind:'konfigurator',package_id:'signature',class_id:'mittelklasse',extra_ids:[],requested_services:[],pickup_requested:false,preferred_date:wunschtag,note:'TEST · Konfigurator (Vorschau, kein echter Auftrag)\nZustand innen mittel, außen mittel, Lack mittel · Richtwert 649 €'});
 const send=async body=>{const r=await f.app.fetch(new Request(origin+'/api/website/intake',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+hub},body:JSON.stringify({inquiry:body})}));assert.equal(r.status,200,await r.clone().text());return r.json();};
 const one=await send(konfig(531,'2027-01-05')),two=await send(konfig(532,'2027-01-06'));
 assert.match(one.reference,/^TEST-[0-9a-f]{8}$/);
 const rows=(await f.env.DB.prepare("SELECT id,status,synthetic,data FROM orders WHERE wg=?").bind(one.reference).all()).results;assert.equal(rows.length,1);
 const order=JSON.parse(rows[0].data);
 assert.equal(rows[0].synthetic,1,'nur im Testbereich');assert.equal(rows[0].status,'Preise prüfen','erscheint als neue Anfrage');
 assert.equal(order.source.desiredDate,'2027-01-05','Wunschtag kommt als Terminwunsch an');assert.ok(!order.appointment,'kein Termin ohne Freigabe');
 assert.equal(f.mails.length,0);assert.equal((await links(f.env)).length,0);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM auth_customer_credentials').first()).n,0,'Testanfrage legt kein Konto an');
 assert.ok(!JSON.stringify(order).includes('echt@example.invalid'),'keine echte Adresse gespeichert');
 // Kundenansicht (Betreiber-Vorschau): Konfiguration und Status, nur dieser Testauftrag.
 const raw=randomBytes(32).toString('hex');await f.env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),'owner@example.invalid',Date.now()+3600000,Date.now()).run();
 const view=await f.app.fetch(new Request(origin+'/api/portal/me?vorschau='+rows[0].id,{headers:{cookie:'__Host-wg-session='+raw}}));assert.equal(view.status,200,await view.clone().text());
 const portal=await view.json();assert.equal(portal.preview,true);assert.deepEqual(portal.orders.map(o=>o.wg),[one.reference],'Mandantentrennung auch zwischen Testanfragen');
 const shown=portal.orders[0];assert.equal(shown.status,'Preise prüfen');assert.match(JSON.stringify(shown),/Zustand innen mittel/);assert.match(JSON.stringify(shown),/Konfigurator/);
 assert.notEqual(two.reference,one.reference);
});
