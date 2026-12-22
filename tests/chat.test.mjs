// Kundenchat: Zugriffsschutz, Nachrichten, Dateien, Lesebestätigung, Live-Abfrage und E-Mail-Hinweise.
// Alles läuft im Prozess gegen die echte Anwendung mit SQLite im Speicher; es wird kein Server gestartet.
import {stripCustomerPhoto} from '../server/kundenfoto-metadaten.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication,maintenance} from '../server/application.mjs';
import {chatNotificationsSettled,pruneUnsentUploads,notifyThread,chatSchema} from '../server/chat.mjs';
import {digest} from '../server/auth.mjs';
import {protect,setting} from '../src/worker.mjs';
import {COMPANY} from '../src/company.mjs';

const origin='https://panel.example.invalid',customer='kunde@example.invalid';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ypcAAAAASUVORK5CYII=','base64');
const image=Buffer.concat([png,Buffer.alloc(200)]);
const video=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypmp42'),Buffer.alloc(400,7)]);

function bucket(){const files=new Map();return {files,async put(id,bytes,o){files.set(id,{body:new Uint8Array(bytes),httpMetadata:o?.httpMetadata??{}});},async get(id){return files.get(id)??null;},async delete(id){files.delete(id);}};}
async function fixture(t,owner='owner@example.invalid'){
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,7).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:bucket(),ASSETS:{fetch:async()=>new Response('shell')}};
  t.after(()=>env.DB.close());
  const app=await createApplication(env);
  return {env,app,owner:await session(env,owner),customer:await session(env,customer),stranger:await session(env,'fremd@example.invalid')};
}
async function session(env,email){const raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),email,Date.now()+3600000,Date.now()).run();return '__Host-wg-session='+raw;}
async function order(env,{synthetic=false,email=customer,status='Angenommen',source={}}={}){
  const id=randomUUID(),wg=(synthetic?'TEST-':'WG-')+id.slice(0,6);
  const data={id,wg,version:1,status,synthetic,source:{name:'Erika Muster',email,phone:'0151 2345678',vehicle:'VW Golf',plate:'FDS-WG 1',...source},notes:[],payments:[],createdAt:new Date().toISOString()};
  await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,?)').bind(id,wg,data.status,JSON.stringify(data),new Date().toISOString(),'test','fixture',Number(synthetic)).run();
  return data;
}
const get=(app,path,cookie,extra={})=>app.fetch(new Request(origin+path,{headers:{...(cookie?{cookie}:{}),...extra}}));
const post=(app,path,cookie,data,extra={})=>app.fetch(new Request(origin+path,{method:'POST',headers:{origin,'Content-Type':'application/json',...(cookie?{cookie}:{}),...extra},body:JSON.stringify(data)}));
const upload=(app,path,cookie,bytes,type,name='bild.png')=>app.fetch(new Request(origin+path+'/file?name='+encodeURIComponent(name),{method:'POST',headers:{origin,'Content-Type':type,'content-length':String(bytes.length),cookie},body:bytes}));
const body=async response=>{const data=await response.json();return data;};
async function openChat(f,o){const opened=await body(await post(f.app,'/api/chats/open',f.owner,{orderId:o.id}));const link=(await body(await post(f.app,'/api/chats/t/'+opened.id+'/link',f.owner,{action:'create'}))).link;return {id:opened.id,link,token:link.url.split('/').pop()};}
async function configureMail(env){await setting(env,'resendKey',await protect(env,'re_synthetic'));await setting(env,'emailVerified',true);await setting(env,'sendApproved',true);await setting(env,'sender','White Gloss <buchung@example.invalid>');}

test('owner opens a chat per order, customer reaches it only with the matching signed-in email',async t=>{
  const f=await fixture(t),o=await order(f.env);
  const first=await openChat(f,o),again=await body(await post(f.app,'/api/chats/open',f.owner,{orderId:o.id}));
  assert.equal(again.id,first.id,'one chat per order');
  assert.match(first.link.url,new RegExp('^'+origin+'/chat/[a-f0-9]{64}$'));
  const page='/api/kundenchat/'+first.token;
  assert.equal((await get(f.app,page)).status,401,'not signed in');
  assert.equal((await get(f.app,page,f.stranger)).status,403,'other customer');
  assert.equal((await get(f.app,'/api/chats',f.customer)).status,403,'customer cannot list chats');
  assert.equal((await get(f.app,'/api/chats/t/'+first.id,f.customer)).status,403,'customer cannot open by id');
  const redirect=await get(f.app,'/chat/'+first.token);
  assert.equal(redirect.status,303);assert.equal(new URL(redirect.headers.get('location')).searchParams.get('returnTo'),'/chat/'+first.token);
  const view=await body(await get(f.app,page,f.customer));
  assert.equal(view.wg,o.wg);assert.equal(view.customer,'Erika Muster');assert.deepEqual(view.messages,[]);assert.equal(view.ownerPreview,false);
  assert.equal(view.orderId,undefined,'no internal ids for the customer');
  const stored=await f.env.DB.prepare('SELECT * FROM chat_threads WHERE id=?').bind(first.id).first();
  assert.notEqual(stored.token_hash,first.token);assert.ok(!JSON.stringify(stored).includes(first.token),'link token is stored only hashed and sealed');
});

test('messages flow both ways with unread counter, read receipts and idempotent retries',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o),page='/api/kundenchat/'+chat.token;
  const sent=await body(await post(f.app,page+'/message',f.customer,{text:'  Hallo, wann passt der Termin?  ',clientId:'client-0001'}));
  assert.equal(sent.message.text,'Hallo, wann passt der Termin?');assert.equal(sent.message.sender,'customer');
  const retry=await body(await post(f.app,page+'/message',f.customer,{text:'Hallo, wann passt der Termin?',clientId:'client-0001'}));
  assert.equal(retry.message.id,sent.message.id,'retry with the same client id creates no duplicate');
  assert.equal((await body(await get(f.app,'/api/chats/summary',f.owner))).unread,1);
  const list=await body(await get(f.app,'/api/chats',f.owner));
  assert.equal(list.threads.length,1);assert.equal(list.threads[0].unread,1);assert.equal(list.threads[0].last.text,'Hallo, wann passt der Termin?');assert.equal(list.threads[0].name,'Erika Muster');
  const ownerView=await body(await get(f.app,'/api/chats/t/'+chat.id,f.owner));
  assert.equal(ownerView.messages.length,1);assert.equal(ownerView.read.owner,0);
  assert.equal((await body(await get(f.app,'/api/chats/summary',f.owner))).unread,1,'delivered but not yet confirmed by the client');
  await get(f.app,'/api/chats/t/'+chat.id+'?after='+sent.message.id,f.owner);
  assert.equal((await body(await get(f.app,'/api/chats/summary',f.owner))).unread,0,'the next request confirms receipt');
  const reply=await body(await post(f.app,'/api/chats/t/'+chat.id+'/message',f.owner,{text:'Morgen um 9 Uhr passt.'}));
  const customerView=await body(await get(f.app,page+'?after='+sent.message.id,f.customer));
  assert.deepEqual(customerView.messages.map(m=>m.text),['Morgen um 9 Uhr passt.']);
  assert.equal(customerView.read.owner,reply.message.id,'customer sees that the owner read their message');
  assert.equal(customerView.read.customer,sent.message.id,'the reply counts as read only after the customer confirms it');
  await get(f.app,page+'?after='+reply.message.id,f.customer);
  assert.equal((await body(await get(f.app,'/api/chats/t/'+chat.id+'?after='+reply.message.id,f.owner))).read.customer,reply.message.id);
  assert.equal((await post(f.app,page+'/message',f.customer,{text:''})).status,400);
  assert.equal((await post(f.app,page+'/message',f.customer,{text:'x'.repeat(4001)})).status,400);
  assert.equal((await post(f.app,page+'/message',f.customer,{text:'Hallo'},{origin:'https://evil.example.invalid'})).status,403,'cross-origin post');
  await assert.rejects(f.env.DB.prepare('DELETE FROM chat_messages').run(),/nicht gelöscht/);
  await assert.rejects(f.env.DB.prepare("UPDATE chat_messages SET body='x'").run(),/nicht verändert/);
});

test('photos, videos and PDFs are checked, stored privately, backed up and only visible inside their chat',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o),page='/api/kundenchat/'+chat.token;
  assert.equal((await upload(f.app,page,f.customer,Buffer.from('<svg></svg>'.repeat(10)),'image/svg+xml')).status,415);
  assert.equal((await upload(f.app,page,f.customer,Buffer.concat([Buffer.from('<html>'),Buffer.alloc(100)]),'image/png')).status,415,'content must match the type');
  const photo=await body(await upload(f.app,page,f.customer,image,'image/png','../../Kratzer Tür.png'));
  assert.equal(photo.name,'Kratzer Tür.png','path parts are removed from the file name');
  const asset=await f.env.DB.prepare('SELECT * FROM assets WHERE id=?').bind(photo.id).first();
  assert.equal(asset.kind,'chat');assert.equal(asset.order_id,o.id);// Lars 22.12.2026: Kundenfotos ohne Metadaten; Daten hinter dem PNG-Ende fallen weg.
  const stored=stripCustomerPhoto(image,'image/png');assert.ok(stored.length<image.length);
  assert.equal(asset.hash,createHash('sha256').update(stored).digest('hex'),'backup checks the same hash');
  const message=await body(await post(f.app,page+'/message',f.customer,{text:'Hier der Kratzer',files:[photo.id]}));
  assert.equal(message.message.files.length,1);assert.equal(message.message.files[0].mime,'image/png');
  const download=await get(f.app,message.message.files[0].url,f.customer);
  assert.equal(download.status,200);assert.equal(download.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await download.arrayBuffer()),stored);
  assert.equal((await get(f.app,message.message.files[0].url,f.stranger)).status,403);
  assert.equal((await post(f.app,page+'/message',f.customer,{text:'nochmal',files:[photo.id]})).status,409,'a file is sent only once');
  // Owner files are hidden from the customer until they are sent.
  const draft=await body(await upload(f.app,'/api/chats/t/'+chat.id,f.owner,video,'video/mp4','vorher.mp4'));
  assert.equal((await get(f.app,page+'/file/'+draft.id,f.customer)).status,404);
  assert.equal((await post(f.app,page+'/message',f.customer,{files:[draft.id]})).status,409,'customer cannot send an owner file');
  await post(f.app,'/api/chats/t/'+chat.id+'/message',f.owner,{files:[draft.id]});
  const ranged=await get(f.app,page+'/file/'+draft.id,f.customer,{range:'bytes=0-9'});
  assert.equal(ranged.status,206);assert.equal(ranged.headers.get('content-range'),'bytes 0-9/'+video.length);assert.equal((await ranged.arrayBuffer()).byteLength,10);
  // Files of another chat are not reachable through this link.
  const other=await openChat(f,await order(f.env));const foreign=await body(await upload(f.app,'/api/kundenchat/'+other.token,f.customer,image,'image/png'));
  assert.equal((await get(f.app,page+'/file/'+foreign.id,f.customer)).status,404);
  assert.equal((await post(f.app,page+'/message',f.customer,{files:[foreign.id]})).status,409);
});

test('revoked, renewed and closed chats, synthetic orders and owner preview',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o),page='/api/kundenchat/'+chat.token;
  await post(f.app,'/api/chats/t/'+chat.id+'/message',f.owner,{text:'Vorschau'});
  const preview=await body(await get(f.app,page+'?after=999',f.owner));assert.equal(preview.ownerPreview,true);assert.equal(preview.read.customer,0,'owner preview never marks customer messages as read');
  assert.equal((await post(f.app,page+'/message',f.owner,{text:'als Kunde'})).status,403,'owner cannot write as customer');
  await post(f.app,'/api/chats/t/'+chat.id+'/close',f.owner,{closed:true});
  assert.equal((await body(await get(f.app,page,f.customer))).closed,true);
  assert.equal((await post(f.app,page+'/message',f.customer,{text:'Hallo'})).status,409);
  assert.equal((await upload(f.app,page,f.customer,image,'image/png')).status,409);
  await post(f.app,'/api/chats/t/'+chat.id+'/close',f.owner,{closed:false});
  assert.equal((await post(f.app,page+'/message',f.customer,{text:'Hallo'})).status,200);
  const renewed=(await body(await post(f.app,'/api/chats/t/'+chat.id+'/link',f.owner,{action:'renew'}))).link;
  assert.notEqual(renewed.url,chat.link.url);assert.equal((await get(f.app,page,f.customer)).status,404,'old link stops working');
  assert.equal((await get(f.app,'/api/kundenchat/'+renewed.url.split('/').pop(),f.customer)).status,200);
  await post(f.app,'/api/chats/t/'+chat.id+'/link',f.owner,{action:'revoke'});
  assert.equal((await get(f.app,'/api/kundenchat/'+renewed.url.split('/').pop(),f.customer)).status,404);
  const test=await order(f.env,{synthetic:true,email:customer}),testChat=await openChat(f,test);
  assert.equal((await get(f.app,'/api/kundenchat/'+testChat.token,f.customer)).status,403,'synthetic orders have no customer access');
  assert.equal((await body(await get(f.app,'/api/chats?test=true',f.owner))).threads.length,1);
  assert.equal((await body(await get(f.app,'/api/chats',f.owner))).threads.length,1,'test and real chats stay apart');
  await configureMail(f.env);
  assert.equal((await post(f.app,'/api/chats/t/'+testChat.id+'/invite',f.owner,{})).status,409,'no customer email from the test area');
});

test('waiting request returns as soon as the other side writes',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o);
  const started=Date.now();
  const waiting=get(f.app,'/api/chats/t/'+chat.id+'?after=0&seen=0&wait=5',f.owner).then(body);
  await new Promise(resolve=>setTimeout(resolve,80));
  await post(f.app,'/api/kundenchat/'+chat.token+'/message',f.customer,{text:'Bin unterwegs'});
  const view=await waiting;
  assert.deepEqual(view.messages.map(m=>m.text),['Bin unterwegs']);assert.ok(Date.now()-started<3000,'returned without waiting for the timeout');
});

test('an abandoned waiting request does not mark new messages as read',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o);
  const controller=new AbortController();
  const abandoned=f.app.fetch(new Request(origin+'/api/chats/t/'+chat.id+'?after=0&seen=0&wait=5',{headers:{cookie:f.owner},signal:controller.signal})).catch(()=>null);
  await new Promise(resolve=>setTimeout(resolve,50));controller.abort();
  await post(f.app,'/api/kundenchat/'+chat.token+'/message',f.customer,{text:'Sind Sie noch da?'});await abandoned;
  assert.equal((await body(await get(f.app,'/api/chats/summary',f.owner))).unread,1);
});

test('invitation and notifications use permanent password access, owner alert, pause and presence',async t=>{
  const f=await fixture(t,COMPANY.email),o=await order(f.env),chat=await openChat(f,o),mails=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{assert.equal(url,'https://api.resend.com/emails');mails.push(JSON.parse(options.body));return new Response(JSON.stringify({id:'synthetic-'+mails.length}));});
  assert.equal((await post(f.app,'/api/chats/t/'+chat.id+'/invite',f.owner,{})).status,409,'mail must be verified and approved first');
  await configureMail(f.env);
  const invited=await body(await post(f.app,'/api/chats/t/'+chat.id+'/invite',f.owner,{}));assert.match(invited.message,/Versanddienst angenommen/);
  const invitation=mails.at(-1);assert.deepEqual(invitation.to,[customer]);assert.equal(invitation.reply_to,COMPANY.email);
  const account=new URL(/https:\/\/\S+/.exec(invitation.text)[0]);assert.equal(account.pathname,'/auth/customer');assert.equal(account.searchParams.get('returnTo'),'/chat/'+chat.token);assert.doesNotMatch(invitation.text,/PIN|24 Stunden/);assert.match(invitation.text,/Passwort/);
  assert.equal((await f.env.DB.prepare('SELECT count(*) n FROM auth_tokens').first()).n,0);
  // Customer writes: the owner gets one email, a second message inside the pause gets none.
  await post(f.app,'/api/kundenchat/'+chat.token+'/message',f.customer,{text:'Kratzer an der Tür, Foto folgt.'});await chatNotificationsSettled();
  const alert=mails.at(-1);assert.deepEqual(alert.to,[COMPANY.email]);assert.match(alert.subject,/Neue Kundennachricht/);assert.match(alert.text,/Kratzer an der Tür/);assert.ok(alert.text.includes('/#chat='+chat.id));
  const count=mails.length;await post(f.app,'/api/kundenchat/'+chat.token+'/message',f.customer,{text:'Noch eine Frage'});await chatNotificationsSettled();assert.equal(mails.length,count,'pause between owner alerts');
  // Owner answers while the customer is away: one email to the same permanent account.
  await f.env.DB.prepare('UPDATE chat_threads SET customer_seen_at=0 WHERE id=?').bind(chat.id).run();
  await post(f.app,'/api/chats/t/'+chat.id+'/message',f.owner,{text:'Danke, sehen wir uns morgen an.'});await chatNotificationsSettled();
  const note=mails.at(-1);assert.deepEqual(note.to,[customer]);assert.match(note.text,/Danke, sehen wir uns morgen an/);assert.doesNotMatch(note.text,/PIN|24 Stunden/);assert.match(note.text,/auth\/customer/);assert.equal((await f.env.DB.prepare('SELECT count(*) n FROM auth_tokens').first()).n,0);
  const after=mails.length;await post(f.app,'/api/chats/t/'+chat.id+'/message',f.owner,{text:'Und bitte Schlüssel mitbringen.'});await chatNotificationsSettled();assert.equal(mails.length,after,'pause between customer emails');
  // A customer who is in the chat right now gets no email.
  await f.env.DB.prepare('UPDATE chat_threads SET customer_notified_at=0,customer_seen_at=? WHERE id=?').bind(Date.now(),chat.id).run();
  await post(f.app,'/api/chats/t/'+chat.id+'/message',f.owner,{text:'Bis gleich'});await chatNotificationsSettled();assert.equal(mails.length,after,'present customer');
  // The background run catches it once the customer has left.
  await f.env.DB.prepare('UPDATE chat_threads SET customer_seen_at=0 WHERE id=?').bind(chat.id).run();
  const result=await maintenance(f.env);assert.equal(result.deliveryError,null);assert.equal(mails.length,after+1);assert.match(mails.at(-1).text,/Bis gleich/);
  await maintenance(f.env);assert.equal(mails.length,after+1,'no repeat for the same messages');
});

test('a failed email gives its slot back; the background run delivers it later',async t=>{
  const f=await fixture(t,COMPANY.email),o=await order(f.env),chat=await openChat(f,o),mails=[];let fail=true;
  t.mock.method(globalThis,'fetch',async(url,options)=>{if(fail)return new Response(JSON.stringify({message:'synthetic outage'}),{status:500});mails.push(JSON.parse(options.body));return new Response(JSON.stringify({id:'ok-'+mails.length}));});
  await configureMail(f.env);
  const started=Date.now();await post(f.app,'/api/kundenchat/'+chat.token+'/message',f.customer,{text:'Hallo?'});assert.ok(Date.now()-started<2000,'sender does not wait for the mail provider');
  await chatNotificationsSettled();assert.equal(mails.length,0);
  assert.equal((await f.env.DB.prepare('SELECT owner_notified_id FROM chat_threads WHERE id=?').bind(chat.id).first()).owner_notified_id,0,'slot released');
  fail=false;await f.env.DB.prepare('UPDATE chat_threads SET owner_seen_at=0 WHERE id=?').bind(chat.id).run();
  await maintenance(f.env);assert.equal(mails.length,1);assert.match(mails[0].text,/Hallo\?/);
});

test('unsent uploads expire after a day and no longer block new attachments',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o),page='/api/kundenchat/'+chat.token;
  const ids=[];for(let i=0;i<20;i++)ids.push((await body(await upload(f.app,page,f.customer,image,'image/png'))).id);
  assert.equal((await upload(f.app,page,f.customer,image,'image/png')).status,409);
  const kept=await body(await upload(f.app,'/api/chats/t/'+chat.id,f.owner,image,'image/png'));await post(f.app,'/api/chats/t/'+chat.id+'/message',f.owner,{files:[kept.id]});
  await f.env.DB.prepare("UPDATE chat_attachments SET created_at='2020-01-01T00:00:00.000Z'").run();
  assert.equal(await pruneUnsentUploads(f.env),20);
  assert.equal(f.env.BUCKET.files.has(ids[0]),false);assert.equal(f.env.BUCKET.files.has(kept.id),true,'sent files stay');
  assert.equal((await f.env.DB.prepare("SELECT COUNT(*) n FROM assets WHERE kind='chat'").first()).n,1);
  assert.equal((await upload(f.app,page,f.customer,image,'image/png')).status,200);
});

test('chat files keep their sandbox policy and PDFs download instead of opening inline',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o),page='/api/kundenchat/'+chat.token;
  const pdf=Buffer.concat([Buffer.from('%PDF-1.7\n'),Buffer.alloc(200,32)]);
  const file=await body(await upload(f.app,page,f.customer,pdf,'application/pdf','Fahrzeugschein.pdf'));
  await post(f.app,page+'/message',f.customer,{files:[file.id]});
  const response=await get(f.app,page+'/file/'+file.id,f.customer);
  assert.match(response.headers.get('content-security-policy'),/^sandbox;/);assert.match(response.headers.get('content-disposition'),/^attachment; filename\*=UTF-8''Fahrzeugschein\.pdf$/);
  assert.equal(response.headers.get('x-frame-options'),'DENY');
});

test('two parallel sends of the same photo: exactly one message gets it, none loses it silently',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o),page='/api/kundenchat/'+chat.token;
  const photo=await body(await upload(f.app,page,f.customer,image,'image/png'));
  const results=await Promise.all(['send-aaaa-1','send-bbbb-2'].map(clientId=>post(f.app,page+'/message',f.customer,{text:'Foto',files:[photo.id],clientId})));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const rows=(await f.env.DB.prepare('SELECT m.id,(SELECT COUNT(*) FROM chat_attachments c WHERE c.message_id=m.id) AS files FROM chat_messages m').all()).results;
  assert.deepEqual(rows.map(r=>r.files),[1],'one message, with the photo');
});

test('a failed file deletion is retried in the next cleanup run',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o),page='/api/kundenchat/'+chat.token;
  const photo=await body(await upload(f.app,page,f.customer,image,'image/png'));
  await f.env.DB.prepare("UPDATE chat_attachments SET created_at='2020-01-01T00:00:00.000Z'").run();
  const remove=f.env.BUCKET.delete;f.env.BUCKET.delete=async()=>{throw Error('synthetic disk error');};
  await assert.rejects(pruneUnsentUploads(f.env),/synthetic disk error/);
  assert.equal((await post(f.app,page+'/message',f.customer,{files:[photo.id]})).status,409,'a file being removed cannot be sent');
  assert.equal((await get(f.app,page+'/file/'+photo.id,f.customer)).status,404);
  f.env.BUCKET.delete=remove;assert.equal(await pruneUnsentUploads(f.env),1);
  assert.equal(f.env.BUCKET.files.has(photo.id),false);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM chat_attachments').first()).n,0);
});

test('Rundum inquiry summaries are read-only before an offer and stay isolated and private after revocation',async t=>{
  const f=await fixture(t),o=await order(f.env,{status:'Preise prüfen',source:{requestKind:'rundum-service',requestedServices:['Smart Repair'],vehicleMake:'Audi',vehicleModel:'A3'}});
  const ownerPath='/api/chats/order/'+o.id+'/summary',customerPath='/api/portal/o/'+o.id+'/chat-summary';
  const empty=await body(await get(f.app,ownerPath,f.owner));assert.equal(empty.threadId,null);assert.equal(empty.unread,0);assert.equal(empty.last,null);assert.equal(empty.notification.state,'not_configured');
  assert.equal((await get(f.app,ownerPath,f.customer)).status,403);assert.equal((await get(f.app,customerPath,f.stranger)).status,403);assert.equal((await get(f.app,customerPath)).status,401);
  const customerEmpty=await body(await get(f.app,customerPath,f.customer));assert.equal(customerEmpty.threadId,null);assert.equal(customerEmpty.notification,undefined);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM chat_threads').first()).n,0);
  const chat=await body(await post(f.app,'/api/portal/o/'+o.id+'/chat',f.customer,{}));assert.equal(chat.available,true);
  const sent=await body(await post(f.app,chat.base+'/message',f.customer,{text:'Bitte um Beratung',clientId:'summary-customer'}));
  const summary=await body(await get(f.app,ownerPath,f.owner));assert.equal(summary.unread,1);assert.equal(summary.last.text,'Bitte um Beratung');assert.equal(summary.last.sender,'customer');assert.doesNotMatch(JSON.stringify(summary),/token|\/chat\/[a-f0-9]{64}|payload_sealed|provider_id/);
  const before=await f.env.DB.prepare('SELECT * FROM chat_threads WHERE id=?').bind(summary.threadId).first();
  await get(f.app,ownerPath,f.owner);await get(f.app,customerPath,f.customer);
  const after=await f.env.DB.prepare('SELECT * FROM chat_threads WHERE id=?').bind(summary.threadId).first();assert.deepEqual(after,before,'summaries change no read, presence or access fields');
  await post(f.app,'/api/chats/t/'+summary.threadId+'/message',f.owner,{text:'Gern, senden Sie uns ein Foto.'});await chatNotificationsSettled();
  const customerUnread=await body(await get(f.app,customerPath,f.customer));assert.equal(customerUnread.unread,1);assert.equal(customerUnread.last.sender,'owner');
  await post(f.app,'/api/chats/t/'+summary.threadId+'/link',f.owner,{action:'revoke'});
  const locked=await body(await get(f.app,customerPath,f.customer));assert.equal(locked.accessRevoked,true);assert.equal(locked.unread,0);assert.equal(locked.last,null,'a revoked customer link cannot leak new message previews');
  assert.equal((await body(await post(f.app,'/api/portal/o/'+o.id+'/chat',f.customer,{}))).available,false);
  assert.ok(sent.message.id);
});

test('first operator reply before customer portal visit creates access and one accepted notice without changing passwords',async t=>{
  const f=await fixture(t),o=await order(f.env,{status:'Preise prüfen'}),calls=[];await configureMail(f.env);
  await f.env.DB.prepare('INSERT INTO auth_customer_credentials VALUES(?,?,?,?,?)').bind(customer,'a'.repeat(64),'b'.repeat(128),'kept-revision',Date.now()).run();
  await f.env.DB.prepare('INSERT INTO auth_customer_sessions VALUES(?,?)').bind(digest(f.customer.split('=')[1]),'kept-revision').run();
  const credential=await f.env.DB.prepare('SELECT * FROM auth_customer_credentials WHERE email=?').bind(customer).first();
  t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push({key:options.headers['Idempotency-Key'],mail:JSON.parse(options.body)});return new Response(JSON.stringify({id:'provider-first'}));});
  const chat=await body(await post(f.app,'/api/chats/open',f.owner,{orderId:o.id})),base='/api/chats/t/'+chat.id;
  assert.equal((await f.env.DB.prepare('SELECT token_hash FROM chat_threads WHERE id=?').bind(chat.id).first()).token_hash,null);
  const payload={text:'Danke für Ihre Anfrage. Welche Stelle ist betroffen?',clientId:'first-reply'};
  const sent=await body(await post(f.app,base+'/message',f.owner,payload));assert.ok(sent.message.id);assert.ok(sent.notificationStatus);await chatNotificationsSettled();
  const summary=await body(await get(f.app,'/api/chats/order/'+o.id+'/summary',f.owner));assert.equal(summary.notification.state,'accepted');assert.match(summary.notification.message,/Zustellung noch nicht bestätigt/);
  assert.equal(calls.length,1);assert.deepEqual(calls[0].mail.to,[customer]);assert.match(calls[0].mail.text,/Erstmals einrichten/);assert.match(calls[0].mail.text,/Passwort vergessen/);assert.doesNotMatch(calls[0].mail.text,/PIN|24 Stunden/);
  const access=new URL(/https:\/\/\S+/.exec(calls[0].mail.text)[0]);assert.equal(access.pathname,'/auth/customer');assert.match(access.searchParams.get('returnTo'),/^\/chat\/[a-f0-9]{64}$/);
  assert.equal((await get(f.app,'/api/kundenchat/'+access.searchParams.get('returnTo').split('/').pop(),f.customer)).status,200);
  assert.deepEqual(await f.env.DB.prepare('SELECT * FROM auth_customer_credentials WHERE email=?').bind(customer).first(),credential);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM auth_tokens').first()).n,0);
  assert.equal((await body(await post(f.app,base+'/message',f.owner,payload))).duplicate,true);await chatNotificationsSettled();assert.equal(calls.length,1);
  const notice=await f.env.DB.prepare('SELECT * FROM chat_notifications WHERE thread_id=?').bind(chat.id).first();assert.equal(notice.state,'accepted');assert.equal(notice.provider_id,'provider-first');assert.ok(!JSON.stringify(notice).includes(access.href),'stored notification payload is sealed');
  await chatSchema(f.env);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM chat_messages').first()).n,1,'additive startup migration preserves messages');assert.equal(calls.length,1,'migration sends no mail');
});

test('operator replies respect revoked access and unavailable mail without losing the saved message',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o),base='/api/chats/t/'+chat.id;let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(JSON.stringify({id:'unused'}));});
  const without=await body(await post(f.app,base+'/message',f.owner,{text:'Erste Antwort'}));await chatNotificationsSettled();assert.equal(without.notificationStatus.state,'not_configured');assert.equal(calls,0);
  await configureMail(f.env);await post(f.app,base+'/link',f.owner,{action:'revoke'});
  const revoked=await body(await post(f.app,base+'/message',f.owner,{text:'Interne Rückfrage bleibt gesperrt'}));await chatNotificationsSettled();assert.equal(revoked.notificationStatus.state,'revoked');assert.equal(calls,0);
  const row=await f.env.DB.prepare('SELECT * FROM chat_threads WHERE id=?').bind(chat.id).first();assert.equal(row.link_revoked,1);assert.equal(row.token_hash,null);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM chat_messages').first()).n,2);
});

test('message idempotency rejects changed text, attachments and another sender, including parallel conflicts',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o),customerBase='/api/kundenchat/'+chat.token,ownerBase='/api/chats/t/'+chat.id;
  const photo=await body(await upload(f.app,customerBase,f.customer,image,'image/png'));
  const sent=await body(await post(f.app,customerBase+'/message',f.customer,{text:'Foto',files:[photo.id],clientId:'immutable-replay'}));
  assert.equal((await post(f.app,customerBase+'/message',f.customer,{text:'Geändert',files:[photo.id],clientId:'immutable-replay'})).status,409);
  assert.equal((await post(f.app,customerBase+'/message',f.customer,{text:'Foto',clientId:'immutable-replay'})).status,409);
  assert.equal((await post(f.app,ownerBase+'/message',f.owner,{text:'Foto',files:[photo.id],clientId:'immutable-replay'})).status,409);
  const repeated=await body(await post(f.app,customerBase+'/message',f.customer,{text:'Foto',files:[photo.id],clientId:'immutable-replay'}));assert.equal(repeated.message.id,sent.message.id);assert.equal(repeated.duplicate,true);
  const responses=await Promise.all(['A','B'].map(text=>post(f.app,customerBase+'/message',f.customer,{text,clientId:'parallel-conflict'})));assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM chat_messages').first()).n,2);await chatNotificationsSettled();
});

test('mail rejection and uncertain acceptance retain exact payload and separate acceptance from a claim',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o),base='/api/chats/t/'+chat.id,calls=[];await configureMail(f.env);let mode='reject';
  t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push({key:options.headers['Idempotency-Key'],body:options.body});if(mode==='reject')return new Response('{}',{status:422});if(mode==='timeout')throw Error('simulated lost provider response');return new Response(JSON.stringify({id:'accepted-after-retry'}));});
  const sent=await body(await post(f.app,base+'/message',f.owner,{text:'Unverbindliche Rückfrage',clientId:'mail-retry-one'}));await chatNotificationsSettled();
  let summary=await body(await get(f.app,'/api/chats/order/'+o.id+'/summary',f.owner));assert.equal(summary.notification.state,'failed');assert.equal((await f.env.DB.prepare('SELECT customer_notified_id FROM chat_threads WHERE id=?').bind(chat.id).first()).customer_notified_id,0);
  mode='timeout';await assert.rejects(notifyThread(f.env,chat.id),/simulated/);summary=await body(await get(f.app,'/api/chats/order/'+o.id+'/summary',f.owner));assert.equal(summary.notification.state,'uncertain');
  mode='reject';await assert.rejects(notifyThread(f.env,chat.id));assert.equal((await f.env.DB.prepare('SELECT state FROM chat_notifications WHERE thread_id=?').bind(chat.id).first()).state,'uncertain','a later rejection cannot disprove earlier acceptance');
  mode='ok';await notifyThread(f.env,chat.id);summary=await body(await get(f.app,'/api/chats/order/'+o.id+'/summary',f.owner));assert.equal(summary.notification.state,'accepted');assert.equal(calls.length,4);assert.ok(calls.every(call=>call.key===calls[0].key&&call.body===calls[0].body),'retry reuses the exact provider payload and key');
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM chat_messages WHERE id=?').bind(sent.message.id).first()).n,1);
});

test('uncertain attempts stop after the replay window; a new message sends only a new independent hint',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o),base='/api/chats/t/'+chat.id,calls=[];await configureMail(f.env);let fail=true;
  t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push({key:options.headers['Idempotency-Key'],mail:JSON.parse(options.body)});if(fail)throw Error('lost acknowledgement');return new Response(JSON.stringify({id:'new-notice'}));});
  await post(f.app,base+'/message',f.owner,{text:'ALTE UNKLARE NACHRICHT'});await chatNotificationsSettled();
  await f.env.DB.prepare('UPDATE chat_notifications SET first_attempt_at=?,attempted_at=? WHERE thread_id=?').bind(Date.now()-25*3600000,Date.now()-25*3600000,chat.id).run();
  fail=false;await notifyThread(f.env,chat.id);assert.equal(calls.length,1,'old uncertain mail never replayed outside the provider window');
  const stopped=await body(await get(f.app,'/api/chats/order/'+o.id+'/summary',f.owner));assert.equal(stopped.notification.state,'uncertain');assert.match(stopped.notification.message,/wird nicht wiederholt/);
  await post(f.app,base+'/message',f.owner,{text:'NEUE NACHRICHT MIT AKTUELLER RÜCKFRAGE'});await chatNotificationsSettled();assert.equal(calls.length,2);assert.notEqual(calls[0].key,calls[1].key);assert.match(calls[1].mail.text,/NEUE NACHRICHT/);assert.doesNotMatch(calls[1].mail.text,/ALTE UNKLARE/);
});

test('a restarted notification claim is not accepted and replays the same payload within its safe lease window',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o),base='/api/chats/t/'+chat.id,calls=[];await configureMail(f.env);let fail=true;
  t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push({key:options.headers['Idempotency-Key'],body:options.body});if(fail)throw Error('simulated process lost response');return new Response(JSON.stringify({id:'recovered'}));});
  await post(f.app,base+'/message',f.owner,{text:'Nachricht nach Neustart'});await chatNotificationsSettled();
  await f.env.DB.prepare("UPDATE chat_notifications SET state='sending',attempted_at=? WHERE thread_id=?").bind(Date.now(),chat.id).run();
  fail=false;await notifyThread(f.env,chat.id);assert.equal(calls.length,1,'active lease is not overrun');
  const summary=await body(await get(f.app,'/api/chats/order/'+o.id+'/summary',f.owner));assert.notEqual(summary.notification.state,'accepted');
  await f.env.DB.prepare('UPDATE chat_notifications SET attempted_at=? WHERE thread_id=?').bind(Date.now()-61000,chat.id).run();
  await Promise.all([notifyThread(f.env,chat.id),notifyThread(f.env,chat.id)]);assert.equal(calls.length,2);assert.deepEqual(calls[1],calls[0]);
  assert.equal((await f.env.DB.prepare('SELECT state FROM chat_notifications WHERE thread_id=?').bind(chat.id).first()).state,'accepted');
});

test('rotated links and reassigned customer email never replay an old payload; a new reply recovers with current access',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o),base='/api/chats/t/'+chat.id,calls=[];await configureMail(f.env);let fail=true;
  t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push(JSON.parse(options.body));if(fail)throw Error('lost response');return new Response(JSON.stringify({id:'new-access'}));});
  await post(f.app,base+'/message',f.owner,{text:'Alter Hinweis'});await chatNotificationsSettled();fail=false;
  const renewed=await body(await post(f.app,base+'/link',f.owner,{action:'renew'}));
  await assert.rejects(notifyThread(f.env,chat.id),/Kundenlink wurde geändert/);assert.equal(calls.length,1);assert.equal((await f.env.DB.prepare('SELECT state FROM chat_notifications WHERE thread_id=?').bind(chat.id).first()).state,'blocked');
  const old=await f.env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(o.id).first(),changed=JSON.parse(old.data);changed.source.email='neu@example.invalid';changed.version++;await f.env.DB.prepare('UPDATE orders SET data=?,version=version+1 WHERE id=?').bind(JSON.stringify(changed),o.id).run();
  await notifyThread(f.env,chat.id);assert.equal(calls.length,1,'blocked payload is not retried');
  await post(f.app,base+'/message',f.owner,{text:'Neue Rückfrage'});await chatNotificationsSettled();assert.equal(calls.length,2);assert.deepEqual(calls[1].to,['neu@example.invalid']);assert.doesNotMatch(calls[1].text,/Alter Hinweis/);assert.ok(calls[1].text.includes(encodeURIComponent('/chat/'+renewed.link.url.split('/').pop())));
});

test('startup and background do not activate or mail historical threads that were never invited',async t=>{
  const f=await fixture(t),o=await order(f.env);await configureMail(f.env);let mails=0;
  t.mock.method(globalThis,'fetch',async()=>{mails++;return new Response(JSON.stringify({id:'explicit-only'}));});
  const chat=await body(await post(f.app,'/api/chats/open',f.owner,{orderId:o.id}));
  await f.env.DB.prepare("INSERT INTO chat_messages(thread_id,sender,body,client_id,created_at) VALUES(?,'owner','Historische nicht eingeladene Antwort','historical-row',?)").bind(chat.id,new Date().toISOString()).run();
  await chatSchema(f.env);await maintenance(f.env);await chatNotificationsSettled();
  const row=await f.env.DB.prepare('SELECT token_hash,link_revoked FROM chat_threads WHERE id=?').bind(chat.id).first();assert.equal(row.token_hash,null);assert.equal(row.link_revoked,0);assert.equal(mails,0);
  const status=(await body(await get(f.app,'/api/chats/order/'+o.id+'/summary',f.owner))).notification;assert.equal(status.ready,false);assert.equal(status.state,'not_configured');assert.match(status.message,/Eine neue Antwort richtet ihn ein/);assert.match(status.message,/kein E-Mail-Hinweis vorgesehen/);
  await post(f.app,'/api/chats/t/'+chat.id+'/message',f.owner,{text:'Neue ausdrückliche Antwort'});await chatNotificationsSettled();assert.equal(mails,1);assert.ok((await f.env.DB.prepare('SELECT token_hash FROM chat_threads WHERE id=?').bind(chat.id).first()).token_hash);
});

test('new reply access intent survives a lost immediate task while historical replies stay inactive',async t=>{
  const f=await fixture(t),o=await order(f.env);await configureMail(f.env);let calls=0,failProtection=true;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(JSON.stringify({id:'recovered-access'}));});
  const protectOriginal=globalThis.crypto.subtle.encrypt.bind(globalThis.crypto.subtle);
  t.mock.method(globalThis.crypto.subtle,'encrypt',async(...args)=>{if(failProtection)throw Error('simulated interruption before access persistence');return protectOriginal(...args);});
  const chat=await body(await post(f.app,'/api/chats/open',f.owner,{orderId:o.id}));
  const sent=await body(await post(f.app,'/api/chats/t/'+chat.id+'/message',f.owner,{text:'Dauerhaft gesicherte erste Antwort',clientId:'durable-first-reply'}));await chatNotificationsSettled();
  const row=await f.env.DB.prepare('SELECT token_hash,reply_access_requested FROM chat_threads WHERE id=?').bind(chat.id).first();assert.equal(row.token_hash,null);assert.equal(row.reply_access_requested,1,'explicit reply and access intent commit together');assert.equal(calls,0);assert.ok(sent.message.id);
  failProtection=false;await maintenance(f.env);await chatNotificationsSettled();assert.equal(calls,1);assert.ok((await f.env.DB.prepare('SELECT token_hash FROM chat_threads WHERE id=?').bind(chat.id).first()).token_hash);
  const view=await body(await get(f.app,'/api/chats/t/'+chat.id,f.owner));assert.equal(view.messages[0].clientId,'durable-first-reply','poll can reconcile an unacknowledged send');assert.equal(view.notificationStatus.state,'accepted');
});

test('old definitive failures stop promising background delivery and a new message starts a fresh hint',async t=>{
  const f=await fixture(t),o=await order(f.env),chat=await openChat(f,o),base='/api/chats/t/'+chat.id,mails=[];await configureMail(f.env);let reject=true;
  t.mock.method(globalThis,'fetch',async(url,options)=>{mails.push(JSON.parse(options.body));return reject?new Response('{}',{status:422}):new Response(JSON.stringify({id:'fresh-after-old-rejection'}));});
  await post(f.app,base+'/message',f.owner,{text:'Alte abgelehnte Nachricht'});await chatNotificationsSettled();
  await f.env.DB.prepare('UPDATE chat_notifications SET first_attempt_at=? WHERE thread_id=?').bind(Date.now()-15*86400000,chat.id).run();
  const status=(await body(await get(f.app,'/api/chats/order/'+o.id+'/summary',f.owner))).notification;assert.equal(status.state,'failed');assert.match(status.message,/Wiederholung.*beendet/);assert.doesNotMatch(status.message,/versucht.*erneut/);
  reject=false;await notifyThread(f.env,chat.id);assert.equal(mails.length,1);
  await post(f.app,base+'/message',f.owner,{text:'Neue Rückfrage nach Pause'});await chatNotificationsSettled();assert.equal(mails.length,2);assert.match(mails[1].text,/Neue Rückfrage/);assert.doesNotMatch(mails[1].text,/Alte abgelehnte/);
});
