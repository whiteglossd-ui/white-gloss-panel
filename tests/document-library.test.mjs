import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID, createHash} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {BOOK_TOKEN} from '../server/bookkeeping-schema.mjs';
import {catalogOriginal, DOCUMENT_CATALOG_SQL} from '../server/document-library.mjs';
import {PanelDatabase, PrivateBucket} from '../server/storage.mjs';

const origin = 'https://panel.example.invalid';
const owner = 'owner@example.invalid';
const at = '2026-11-02T11:00:00Z';
const pdf = Buffer.from('%PDF-1.4\n% central catalog test fixture, contains no real records\n%%EOF');
const jpg = Buffer.from([255, 216, 255, 224, 0, 1, 0, 255, 217]);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'wg-catalog-'));
  const env = {
    PANEL_ORIGIN:origin, OWNER_EMAIL_SHA256:digest(owner), CONFIG_KEY:Buffer.alloc(32, 7).toString('base64'),
    DB:new PanelDatabase(':memory:'), BUCKET:new PrivateBucket(directory), ASSETS:{fetch:async () => new Response('shell')}
  };
  t.after(async () => { env.DB.close(); await rm(directory, {recursive:true, force:true}); });
  const app = await createApplication(env), db = env.DB.sql;
  const cookie = {};
  for (const email of [owner, 'customer@example.invalid']) {
    const token = digest(randomUUID());
    db.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(token), email, Date.now() + 600_000, Date.now());
    cookie[email] = '__Host-wg-session=' + token;
  }
  const get = (path, email = owner) => app.fetch(new Request(origin + path, {headers:{cookie:cookie[email] ?? ''}}));
  async function library(query = '') {
    const response = await get('/api/documents' + query);
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    return body;
  }
  return {app, db, env, get, library};
}

function order(db, wg, synthetic = 0, extra = {}) {
  const id = randomUUID(), data = {id, wg, status:'Anfrage', version:1, synthetic:!!synthetic, source:{}, ...extra};
  db.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,?)')
    .run(id, wg, data.status, JSON.stringify(data), at, 'test', 'fixture', synthetic);
  return id;
}

function receipt(db, name, synthetic = 0, id = randomUUID()) {
  db.prepare('INSERT INTO accounting_documents VALUES(?,?,?,?,?,?,?,?)')
    .run(id, synthetic, name, 'application/pdf', hash(pdf), pdf.length, at, 'PANEL');
  return id;
}

function asset(db, orderId, kind, bytes = jpg, mime = 'image/jpeg') {
  const id = randomUUID();
  db.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').run(id, orderId, kind, mime, hash(bytes), bytes.length, at);
  return id;
}

function mail(db, {name, synthetic = 0, archived = 1, documentId = null, inline = 0}) {
  const message = randomUUID(), attachment = documentId ?? randomUUID();
  db.prepare(`INSERT INTO mail_messages(id,dedupe_key,synthetic,direction,folder,from_name,from_address,to_json,subject,text_body,received_at,imported_at)
    VALUES(?,?,?,'INBOUND','INBOX','','example@example.invalid','[]','Nachricht','Inhalt des Postfachs',?,?)`)
    .run(message, message, synthetic, at, at);
  db.prepare('INSERT INTO mail_attachments(id,message_id,filename,mime,size,sha256,archived,document_id,inline) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(attachment, message, name, archived ? 'application/pdf' : 'application/zip', pdf.length, hash(pdf), archived, documentId, inline);
  return {message, attachment};
}

function whatsApp(db, name, type = 'document', synthetic = 0) {
  const id = randomUUID();
  db.prepare(`INSERT INTO whatsapp_messages(id,provider_message_id,synthetic,conversation_key,sender_phone,sender_key,profile_name,
      message_type,body,sent_at,received_at,phone_number_id,media_id,media_mime,media_name)
      VALUES(?,?,?,'015111111111','4915111111111','015111111111','',?,'',?,?,'666',?,?,?)`)
    .run(id, 'wamid.' + id, synthetic, type, at, at, type === 'text' ? null : 'private-provider-id', type === 'text' ? null : 'application/pdf', name);
  return id;
}

function chat(db, orderId) {
  const thread = randomUUID();
  db.prepare('INSERT INTO chat_threads(id,order_id,created_at,last_at) VALUES(?,?,?,?)').run(thread, orderId, at, at);
  const messageId = db.prepare("INSERT INTO chat_messages(thread_id,sender,body,client_id,created_at) VALUES(?,'customer','',?,?)")
    .run(thread, randomUUID(), at).lastInsertRowid;
  const attachment = asset(db, orderId, 'chat', pdf, 'application/pdf');
  const pending = asset(db, orderId, 'chat', pdf, 'application/pdf');
  const add = db.prepare('INSERT INTO chat_attachments(asset_id,thread_id,sender,name,message_id,created_at) VALUES(?,?,?,?,?,?)');
  add.run(attachment, thread, 'customer', 'Kundenchat.pdf', messageId, at);
  add.run(pending, thread, 'customer', 'Nicht-gesendet.pdf', null, at);
  return {attachment, thread, pending};
}

function businessPhoto(db, synthetic = 0) {
  const customer = randomUUID(), vehicle = randomUUID(), photo = randomUUID();
  db.prepare('INSERT INTO customers(id,data,search,synthetic,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(customer, '{}', '', synthetic, at, at);
  db.prepare('INSERT INTO business_completed_vehicles(id,customer_id,title,plate,completed_on,net_price_minor,note,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(vehicle, customer, 'Beispielfahrzeug', 'TEST', at.slice(0, 10), 0, '', at, at);
  db.prepare('INSERT INTO business_vehicle_photos(id,vehicle_id,mime,sha256,size,created_at) VALUES(?,?,?,?,?,?)')
    .run(photo, vehicle, 'image/jpeg', hash(jpg), jpg.length, at);
  return photo;
}

function bookkeepingExport(db) {
  const command = randomUUID(), file = randomUUID(), snapshot = JSON.stringify({evidence:{sources:[]}}), bytes = Buffer.from('TEST\r\n');
  db.prepare(`INSERT INTO book_commands VALUES(?,(${BOOK_TOKEN}),?,'export','test')`).run(command, at);
  const period = db.prepare("INSERT INTO book_periods(command_id,month,kind,snapshot,sha256) VALUES(?,'2026-11','close',?,?)").run(command, snapshot, hash(snapshot)).lastInsertRowid;
  db.prepare('INSERT INTO book_exports VALUES(?,?,?,?,?,?,?,?,?)')
    .run(file, command, period, '2026-11', 'EXTF-Test.csv', bytes.toString('base64'), hash(bytes), 1, hash('profile'));
  return file;
}

test('central catalog exposes historical documents from each source through owner-only panel routes', async t => {
  const {app, db, env, get, library} = await fixture(t);
  const orderId = order(db, 'WG-003210', 0, {offer:{totalCents:2000, services:'Innenreinigung'}, intake:{savedAt:at}});
  const photo = asset(db, orderId, 'photo');
  const chatFile = chat(db, orderId);
  const pay = receipt(db, 'Privater-Beleg.pdf'), email = mail(db, {name:'E-Mail-Anlage.pdf'});
  const wa = whatsApp(db, 'WhatsApp-Anlage.pdf'), business = businessPhoto(db), exp = bookkeepingExport(db);
  const files = [
    [photo, jpg, 'image/jpeg'], [chatFile.attachment, pdf, 'application/pdf'], [pay, pdf, 'application/pdf'],
    [email.attachment, pdf, 'application/pdf'], [business, jpg, 'image/jpeg']
  ];
  for (const [id, bytes, mime] of files) await env.BUCKET.put(id, bytes, {httpMetadata:{contentType:mime}});
  assert.equal((await get('/api/documents', null)).status, 401);
  assert.equal((await get('/api/documents?test=true', 'customer@example.invalid')).status, 403);
  const advisor = randomUUID(), session = digest(randomUUID());
  db.prepare('INSERT INTO advisor_accounts(id,company,email,enabled,revision,created_at,updated_at) VALUES(?,?,?,1,?,?,?)')
    .run(advisor, 'Testkanzlei', 'kanzlei@example.invalid', 'one', at, at);
  db.prepare('INSERT INTO advisor_sessions VALUES(?,?,?,?,?)').run(digest(session), advisor, 'one', Date.now() + 600_000, Date.now());
  const advisorRequest = path => app.fetch(new Request(origin + path, {headers:{cookie:'__Host-wg-advisor=' + session}}));
  assert.equal((await advisorRequest('/buchhaltung')).status, 200);
  assert.equal((await advisorRequest('/api/documents')).status, 401);
  const result = await library(), docs = result.documents;
  assert.deepEqual(new Set(docs.map(doc => doc.source)), new Set(['accounting', 'mail', 'chat', 'whatsapp', 'business', 'order', 'export']));
  assert.equal(result.total, docs.length);
  assert.equal(new Set(docs.map(doc => doc.id)).size, result.total);
  assert.ok(docs.find(doc => doc.url === '/api/asset/' + photo && doc.orderId === orderId));
  assert.ok(docs.find(doc => doc.url === '/api/chats/t/' + chatFile.thread + '/file/' + chatFile.attachment && doc.contextUrl === '#chat=' + chatFile.thread));
  assert.ok(docs.find(doc => doc.url === '/api/accounting/document/' + pay));
  assert.ok(docs.find(doc => doc.url === '/api/mailbox/attachment/' + email.attachment && doc.contextUrl === '#mail=' + email.message));
  assert.ok(docs.find(doc => doc.url === '/api/whatsapp/media/' + wa));
  assert.ok(docs.find(doc => doc.url === '/api/portal/business/photo/' + business));
  assert.ok(docs.find(doc => doc.url === '/api/books/download?id=' + exp));
  assert.ok(docs.find(doc => doc.url?.startsWith('/api/protocol/pdf?') && doc.url.includes('kind=intake')));
  assert.ok(docs.find(doc => doc.kind === 'Angebot' && doc.contextUrl === '#auftrag=' + orderId));
  assert.doesNotMatch(JSON.stringify(result), /Nicht-gesendet|private-provider-id|Inhalt des Postfachs/);
  for (const [url, bytes] of [
    ['/api/asset/' + photo, jpg],
    ['/api/chats/t/' + chatFile.thread + '/file/' + chatFile.attachment, pdf],
    ['/api/accounting/document/' + pay, pdf],
    ['/api/mailbox/attachment/' + email.attachment, pdf],
    ['/api/portal/business/photo/' + business, jpg],
    ['/api/books/download?id=' + exp, Buffer.from('TEST\r\n')]
  ]) {
    const opened = await get(url);
    assert.equal(opened.status, 200, url);
    assert.deepEqual(Buffer.from(await opened.arrayBuffer()), bytes, url);
  }
});

test('catalog pages are stable with ties, search and source filters apply before pagination, test records stay isolated', async t => {
  const {db, library} = await fixture(t);
  for (const name of ['Anlage Ost.pdf', 'Anlage Nord.pdf', 'Anlage Süd.pdf']) receipt(db, name);
  receipt(db, 'Testfall-Anlage.pdf', 1);
  mail(db, {name:'Andere Anlage.pdf'});
  const a = await library('?q=Anlage&source=accounting&limit=2&offset=0');
  const b = await library('?q=Anlage&source=accounting&limit=2&offset=2');
  const repeat = await library('?q=Anlage&source=accounting&limit=2&offset=0');
  assert.equal(a.total, 3); assert.equal(b.total, 3);
  assert.deepEqual([a.documents.length, b.documents.length, a.limit, b.offset], [2, 1, 2, 2]);
  assert.deepEqual(a.documents.map(d => d.id), repeat.documents.map(d => d.id));
  assert.deepEqual(new Set(a.documents.concat(b.documents).map(d => d.name)), new Set(['Anlage Ost.pdf', 'Anlage Nord.pdf', 'Anlage Süd.pdf']));
  assert.deepEqual((await library('?test=true')).documents.map(d => d.name), ['Testfall-Anlage.pdf']);
  assert.deepEqual((await library('?q=Nord')).documents.map(d => d.name), ['Anlage Nord.pdf']);
  assert.equal((await library('?q=NichtVorhanden')).total, 0);
});

test('imported copies keep their channel context and metadata-only mail keeps a route back to the message', async t => {
  const {db, library} = await fixture(t);
  const mailName = 'E-Mail-Rechnung.pdf', waName = 'WA-Rechnung.pdf';
  const email = mail(db, {name:mailName, documentId:receipt(db, mailName)});
  const unavailable = mail(db, {name:'Archiv.zip', archived:0});
  const messageId = whatsApp(db, waName), waReceipt = receipt(db, waName);
  const orderId = order(db, 'WG-001213'), waPhoto = asset(db, orderId, 'booking');
  db.prepare("INSERT INTO whatsapp_document_imports(message_id,document_id,mode,state,created_at,updated_at) VALUES(?,?,'manual','imported',?,?)")
    .run(messageId, waReceipt, at, at);
  db.prepare('INSERT INTO whatsapp_media_assignments VALUES(?,?,?,?)').run(messageId, orderId, waPhoto, at);
  whatsApp(db, 'Keine Datei', 'text');
  const result = await library(), byName = Object.fromEntries(result.documents.map(d => [d.name, d]));
  assert.equal(result.total, 3);
  assert.equal(byName[mailName].source, 'mail');
  assert.equal(byName[mailName].contextUrl, '#mail=' + email.message);
  assert.equal(byName[waName].source, 'whatsapp');
  assert.equal(byName[waName].orderId, orderId);
  assert.equal(byName['Archiv.zip'].url, null);
  assert.equal(byName['Archiv.zip'].contextUrl, '#mail=' + unavailable.message);
});

test('catalog original rechecks live eligibility, the canonical key, integrity and representation on every access', async t => {
  const {db, env, library} = await fixture(t);
  const id = receipt(db, 'Prüfbeleg.pdf');
  const testId = receipt(db, 'Synthetischer Beleg.pdf', 1);
  const orderId = order(db, 'WG-123123'), linked = chat(db, orderId), photo = businessPhoto(db);
  const signature = asset(db, orderId, 'signature');
  const wa = whatsApp(db, 'Scan.pdf'), cached = randomUUID();
  db.prepare('INSERT INTO whatsapp_attachment_files(message_id,asset_id,mime,size,sha256) VALUES(?,?,?,?,?)')
    .run(wa, cached, 'application/pdf', pdf.length, hash(pdf));
  for (const [key, bytes, mime] of [
    [id, pdf, 'application/pdf'], [linked.attachment, pdf, 'application/pdf'], [photo, jpg, 'image/jpeg'],
    [testId, pdf, 'application/pdf'], [cached, pdf, 'application/pdf']
  ]) await env.BUCKET.put(key, bytes, {httpMetadata:{contentType:mime}});
  const raw = key => catalogOriginal(env, {id:key, synthetic:0, storageKey:signature, url:'/api/asset/' + signature});
  for (const [key, expected, mime] of [
    ['accounting:' + id, pdf, 'application/pdf'], ['chat:' + linked.attachment, pdf, 'application/pdf'],
    ['business:' + photo, jpg, 'image/jpeg'], ['whatsapp:' + wa, pdf, 'application/pdf']
  ]) {
    const content = await raw(key);
    assert.equal(content.mime, mime, key);
    assert.deepEqual(Buffer.from(content.bytes), expected, key);
  }
  for (const key of ['asset:' + signature, 'accounting:' + testId, 'chat:' + linked.pending, 'https://example.invalid/file']) {
    assert.equal(await raw(key), null, key);
  }
  assert.equal(await catalogOriginal(env, {id:'accounting:' + testId, synthetic:1}), null);
  const mismatch = receipt(db, 'Beschädigt.pdf');
  await env.BUCKET.put(mismatch, Buffer.alloc(pdf.length), {httpMetadata:{contentType:'application/pdf'}});
  await assert.rejects(raw('accounting:' + mismatch));

  const restrict = db.prepare("UPDATE orders SET data=json_set(data,'$.recordsRestriction.status','blocked'),version=version+1 WHERE id=?");
  restrict.run(orderId);
  const retained = (await library()).documents.find(d => d.id === 'chat:' + linked.attachment);
  assert.ok(retained, 'Operator can still find retained evidence');
  assert.equal(await raw(retained.id), null, 'New restriction applies to a formerly eligible chat file');
});

test('a WhatsApp original linked to a second, restricted order is ineligible even when its first assignment is active', async t => {
  const {db, env} = await fixture(t);
  const wa = whatsApp(db, 'Fahrzeug.jpg'), first = order(db, 'WG-002345'), second = order(db, 'WG-002346', 0, {recordsRestriction:{status:'blocked'}});
  const link = db.prepare('INSERT INTO whatsapp_media_assignments VALUES(?,?,?,?)');
  link.run(wa, first, asset(db, first, 'booking'), at);
  link.run(wa, second, asset(db, second, 'booking'), '2026-11-03T11:00:00Z');
  const projected = db.prepare('SELECT id,aiEligible,orderAmbiguous,orderId,wg FROM (' + DOCUMENT_CATALOG_SQL + ') WHERE id=?');
  const row = projected.get('whatsapp:' + wa);
  assert.equal(row.aiEligible, 0);
  assert.equal(row.orderAmbiguous, 1);
  assert.equal(row.orderId, null);
  assert.equal(row.wg, null);
  assert.equal(await catalogOriginal(env, {id:row.id, synthetic:0}), null);
  const other = whatsApp(db, 'Einzelzuordnung.pdf'), testOrder = order(db, 'WG-009999', 1);
  link.run(other, testOrder, asset(db, testOrder, 'booking'), at);
  const mismatch = projected.get('whatsapp:' + other);
  assert.equal(mismatch.orderAmbiguous, 0);
  assert.equal(mismatch.orderId, null);
  assert.equal(mismatch.wg, null);
  assert.equal(mismatch.aiEligible, 0);
  assert.equal(await catalogOriginal(env, {id:mismatch.id, synthetic:0}), null);
});

test('bank-linked documents follow transaction revisions within the same organization and account until a match is reversed', async t => {
  const {db, env, library} = await fixture(t);
  const document = receipt(db, 'Bankbeleg.pdf'), key = 'accounting:' + document;
  const hidden = order(db, 'WG-001293', 0, {recordsRestriction:{status:'blocked'}}), other = order(db, 'WG-001294');
  const revision = (organization, iban, provider, status) => db.prepare(`INSERT INTO accounting_bank_revisions(
    organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at)
    VALUES(?,?,?,?,?,'credit',10000,'EUR','Zahlung','',?,?,'{}',?)`)
    .run(organization, iban, provider, hash(status), status, at, at, at).lastInsertRowid;
  const earlier = revision('Testbetrieb', 'DE-FIXTURE', 'provider-1', 'pending');
  const current = revision('Testbetrieb', 'DE-FIXTURE', 'provider-1', 'completed');
  db.prepare("INSERT INTO accounting_bank_classifications VALUES(?,?,1,'OTHER_INCOME',?,'',?,'owner')").run(randomUUID(), earlier, document, at);
  const command = randomUUID(), createMatch = db.prepare("INSERT INTO book_matches VALUES(?,?,?,?,'2026-11',10000,?,NULL,0,'fixture')");
  db.prepare(`INSERT INTO book_commands VALUES(?,(${BOOK_TOKEN}),?,'match','fixture')`).run(command, at);
  const contexts = [['Anderer Betrieb','DE-FIXTURE','provider-1'], ['Testbetrieb','DE-ANDERE','provider-1'], ['Testbetrieb','DE-FIXTURE','provider-2']];
  for (const context of contexts) {
    const separate = revision(...context, 'completed');
    createMatch.run(randomUUID(), command, 'bank:' + JSON.stringify(context), separate, other);
  }
  const projected = db.prepare('SELECT orderId,wg,orderAmbiguous,aiEligible FROM (' + DOCUMENT_CATALOG_SQL + ') WHERE id=?');
  assert.equal(projected.get(key).orderId, null);
  assert.equal(projected.get(key).aiEligible, 1);
  const match = randomUUID();
  createMatch.run(match, command, 'bank:' + JSON.stringify(['Testbetrieb','DE-FIXTURE','provider-1']), current, hidden);
  assert.deepEqual({...projected.get(key)}, {orderId:hidden, wg:'WG-001293', orderAmbiguous:0, aiEligible:0});
  assert.equal((await library('?source=accounting')).documents[0].orderId, hidden);
  assert.equal(await catalogOriginal(env, {id:key, synthetic:0}), null);
  db.prepare('INSERT INTO book_match_reversals VALUES(?,?)').run(match, command);
  assert.deepEqual({...projected.get(key)}, {orderId:null, wg:null, orderAmbiguous:0, aiEligible:1});
});

test('saved draft uploads stay discoverable and downloadable only while a draft in their scope refers to them', async t => {
  const {db, env, get, library} = await fixture(t);
  const file = randomUUID(), spare = randomUUID(), name = 'Entwurfsanlage.pdf', path = '/api/mailbox/attachment/' + file;
  const upload = db.prepare("INSERT INTO mail_uploads(id,synthetic,filename,mime,size,sha256,created_at) VALUES(?,0,?,'application/pdf',?,?,?)");
  upload.run(file, name, pdf.length, hash(pdf), at);
  upload.run(spare, 'Unbenutzt.pdf', pdf.length, hash(pdf), at);
  await env.BUCKET.put(file, pdf, {httpMetadata:{contentType:'application/pdf'}});
  const attachments = JSON.stringify([{source:'upload', id:file, filename:name, mime:'application/pdf',size:pdf.length}]);
  const save = db.prepare("INSERT INTO mail_drafts(id,synthetic,recipient,subject,body,created_at,updated_at,attachments_json) VALUES(?,?,'','','',?,?,?)");
  const wrongScope = randomUUID(), first = randomUUID(), second = randomUUID();
  save.run(wrongScope, 1, at, at, attachments);
  assert.equal((await library()).total, 0);
  assert.equal((await library('?test=true')).total, 0);
  assert.equal((await get(path)).status, 404);
  save.run(first, 0, at, at, attachments);
  save.run(second, 0, at, at, attachments);
  const catalog = await library('?source=mail');
  assert.equal(catalog.total, 1);
  const [doc] = catalog.documents;
  assert.equal(doc.id, 'mail-draft:' + file);
  assert.equal(doc.name, name);
  assert.equal(doc.url, path);
  assert.equal((await get(path, 'customer@example.invalid')).status, 403);
  assert.equal((await get(path + '?test=true')).status, 404);
  const response = await get(path);
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), pdf);
  assert.deepEqual(Buffer.from((await catalogOriginal(env, {id:doc.id, synthetic:0})).bytes), pdf);
  db.prepare('DELETE FROM mail_drafts WHERE id=?').run(first);
  assert.equal((await get(path)).status, 200);
  db.prepare("UPDATE mail_drafts SET attachments_json='[]' WHERE id=?").run(second);
  assert.equal((await get(path)).status, 404);
  assert.equal(await catalogOriginal(env, {id:doc.id, synthetic:0}), null);
  assert.equal((await library()).total, 0);
});

test('superseded order documents retain their own context while derived photo previews stay out of the document list', async t => {
  const {db, library} = await fixture(t);
  const orderId = order(db, 'WG-005321');
  const original = asset(db, orderId, 'photo'), historic = asset(db, orderId, 'photo'), galleryPreview = asset(db, orderId, 'photo');
  const preview = asset(db, orderId, 'photo'), historicPreview = asset(db, orderId, 'photo'), pendingPreview = asset(db, orderId, 'photo');
  const old = '2026-09-02T11:00:00Z';
  const snapshots = {
    offer:{createdAt:at}, offerHistory:[{offer:{createdAt:old}, acceptance:{at:old}, replacedAt:at}],
    intake:{savedAt:at, photos:[original], photoPreviews:{[original]:preview}},
    intakeHistory:[{savedAt:old, photos:[historic], photoPreviews:{[historic]:historicPreview}, replacedAt:at}],
    pending:{return:{content:{photos:[original], photoPreviews:{[original]:pendingPreview}}}}
  };
  db.prepare('UPDATE orders SET data=json_patch(data,?),version=version+1 WHERE id=?').run(JSON.stringify(snapshots), orderId);
  db.prepare("INSERT INTO order_media(asset_id,order_id,stage,role,name,preview_id) VALUES(?,?,'intake','owner','Galeriefoto',?)")
    .run(original, orderId, galleryPreview);
  const {documents} = await library('?q=WG-005321&source=order');
  const byId = new Map(documents.map(doc => [doc.id, doc]));
  const versions = ['offer', 'acceptance', 'intake'].map(kind => byId.get('order:' + orderId + ':' + kind + ':history:0'));
  for (const version of versions) {
    assert.ok(version);
    assert.match(version.name, /Vorfassung/);
    assert.equal(version.url, null);
    assert.equal(version.contextUrl, '#auftrag=' + orderId);
  }
  assert.deepEqual(documents.filter(doc => doc.id.startsWith('asset:')).map(doc => doc.id).sort(), [original, historic].map(id => 'asset:' + id).sort());
});

test('finance queues filter before pagination and show the actual Cloud folder',async t=>{
  const {db,library,get}=await fixture(t);
  for(const name of ['KI-Rechnung','Manuell','Offen','Fehler'])receipt(db,name+'.pdf');
  receipt(db,'Testbereich.pdf',1);
  const documents=(await library()).documents, assigned=db.prepare('INSERT INTO document_organization(synthetic,document_key,actor,status,category) VALUES(0,?,?,?,?)');
  for(const [name,actor,status] of [['KI-Rechnung','ai','assigned'],['Manuell','owner','assigned'],['Offen','ai','review'],['Fehler','ai','failed']]){
    assigned.run(documents.find(doc=>doc.name===name+'.pdf').id,actor,status,status==='assigned'?'Rechnung':'');
  }
  const ai=await library('?queue=ai');
  assert.equal(ai.total,1);assert.equal(ai.documents[0].name,'KI-Rechnung.pdf');assert.deepEqual(ai.documents[0].location,{id:'rechnungen',path:'Rechnungen'});
  const review=await library('?queue=review&limit=1&offset=1');
  assert.equal(review.total,2);assert.equal(review.documents.length,1);assert.equal(review.documents[0].location.id,'belege');
  assert.equal((await library('?queue=ai&test=true')).total,0);
  assert.equal((await get('/api/documents?queue=ai','customer@example.invalid')).status,403);
});
