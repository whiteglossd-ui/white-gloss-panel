import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {PDFDocument, StandardFonts} from 'pdf-lib';
import {assistantSchema} from '../server/assistant.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {cloudBackground, cloudSchema, extractPdfText, extractImageText, extractScanText, imagePixels, cleanName} from '../server/cloud.mjs';
import {PanelDatabase, PrivateBucket} from '../server/storage.mjs';
import {protect} from '../src/worker.mjs';

const origin = 'https://panel.example.invalid', owner = 'owner@example.invalid', at = '2026-11-02T11:00:00Z';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function pdf(text) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage().drawText(text, {x:40, y:700, size:12, font});
  return Buffer.from(await doc.save());
}

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'wg-cloud-'));
  const calls = [];
  const env = {
    PANEL_ORIGIN:origin, OWNER_EMAIL_SHA256:digest(owner), CONFIG_KEY:Buffer.alloc(32, 5).toString('base64'),
    DB:new PanelDatabase(':memory:'), BUCKET:new PrivateBucket(directory), ASSETS:{fetch:async () => new Response('shell')},
    ASSISTANT_ADAPTERS:{analyze:async (_config, payload) => { calls.push(payload); return {status:'completed', output:[{content:[{type:'output_text', text:JSON.stringify({keywords:['Police', 'Kfz'], folder:'versicherung'})}]}]}; }}
  };
  t.after(async () => { env.DB.close(); await rm(directory, {recursive:true, force:true}); });
  await assistantSchema(env);
  const app = await createApplication(env), db = env.DB.sql, cookie = {};
  for (const email of [owner, 'customer@example.invalid']) {
    const token = digest(randomUUID());
    db.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(token), email, Date.now() + 600_000, Date.now());
    cookie[email] = '__Host-wg-session=' + token;
  }
  const call = async (path, body, {email = owner, raw = false} = {}) => {
    const response = await app.fetch(new Request(origin + path, {method:body === undefined ? 'GET' : 'POST',
      headers:{origin, cookie:cookie[email], 'content-type':'application/json'}, body:body === undefined ? undefined : JSON.stringify(body)}));
    if (raw) return response;
    const value = await response.json();
    return {status:response.status, body:value};
  };
  const upload = async (folder, name, bytes, mime, query = '') => {
    const response = await app.fetch(new Request(origin + '/api/cloud/upload/' + folder + query, {method:'POST',
      headers:{origin, cookie:cookie[owner], 'content-type':mime, 'x-file-name':encodeURIComponent(name), 'content-length':String(bytes.length)}, body:bytes}));
    return {status:response.status, body:await response.json()};
  };
  return {app, env, db, call, upload, calls};
}

test('cloud shows fixed areas, accepts own folders and files and keeps them owner-only', async t => {
  const f = await fixture(t);
  const root = await f.call('/api/cloud/folder');
  assert.equal(root.status, 200);
  assert.deepEqual(root.body.folders.map(folder => folder.name), ['Belege', 'Rechnungen', 'Fotos', 'Behördenpost', 'Versicherung', 'Automatische PDFs']);
  const auto = await f.call('/api/cloud/folder?id=auto-pdf');
  assert.deepEqual(auto.body.folders.map(folder => folder.name), ['Auftragsbestätigungen', 'Annahmeprotokolle', 'Rückgabeprotokolle']);

  const created = await f.call('/api/cloud/folders', {parentId:'versicherung', name:'KFZ'});
  assert.equal(created.status, 201);
  assert.equal((await f.call('/api/cloud/folders', {parentId:'versicherung', name:'kfz'})).status, 409);
  assert.equal((await f.call('/api/cloud/folders', {parentId:'root', name:'Belege'})).status, 409);

  const bytes = await pdf('Versicherungspolice Kfz Allianz Nummer 4711');
  const first = await f.upload(created.body.id, 'Police.pdf', bytes, 'application/pdf');
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.mime, 'application/pdf');
  assert.equal(first.body.textStatus, 'done');
  const second = await f.upload(created.body.id, 'Police.pdf', bytes, 'application/pdf');
  assert.equal(second.body.name, 'Police (2).pdf');

  const folder = await f.call('/api/cloud/folder?id=' + created.body.id);
  assert.deepEqual(folder.body.path.map(p => p.name), ['Cloud', 'Versicherung', 'KFZ']);
  assert.deepEqual(folder.body.files.map(file => file.name), ['Police (2).pdf', 'Police.pdf']);

  const all=await f.call('/api/cloud/media?kind=files&sort=name&q=Police');
  assert.equal(all.status,200);assert.deepEqual(all.body.items.map(file=>file.name),['Police (2).pdf','Police.pdf']);
  assert.equal((await f.call('/api/cloud/media?kind=photos&q=Police')).body.total,0);
  assert.equal((await f.call('/api/cloud/media?test=true&q=Police')).body.total,0);
  const download = await f.call('/api/cloud/file/' + first.body.id + '?download=1', undefined, {raw:true});
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-disposition'), /^attachment/);
  assert.equal(hash(Buffer.from(await download.arrayBuffer())), hash(bytes));
  const preview = await f.call('/api/cloud/file/' + first.body.id + '?preview=1', undefined, {raw:true});
  assert.match(preview.headers.get('content-disposition'), /^inline/);
  assert.equal(preview.headers.get('x-frame-options'), 'SAMEORIGIN');

  // Customers never reach the cloud, test data stays separate.
  assert.equal((await f.call('/api/cloud/folder', undefined, {email:'customer@example.invalid'})).status, 403);
  assert.equal((await f.call('/api/cloud/folder?id=' + created.body.id + '&test=true')).status, 404);
  assert.equal((await f.call('/api/cloud/file/' + first.body.id + '?test=true', undefined, {raw:true})).status, 404);
});

test('cloud rejects disguised and active files and invalid names', async t => {
  const f = await fixture(t);
  const fake = await f.upload('belege', 'Beleg.pdf', Buffer.from('<html><script>alert(1)</script></html>'), 'application/pdf');
  assert.equal(fake.status, 201);
  assert.equal(fake.body.mime, 'application/octet-stream');
  const html = await f.upload('belege', 'Seite.html', Buffer.from('<html></html>'), 'text/html');
  assert.equal(html.body.mime, 'application/octet-stream');
  const served = await f.call('/api/cloud/file/' + html.body.id, undefined, {raw:true});
  assert.match(served.headers.get('content-disposition'), /^attachment/);
  assert.equal(cleanName(' a/b\\c\u0000.pdf '), 'abc.pdf');
  assert.throws(() => cleanName('..'));
  assert.equal((await f.upload('belege', 'leer.txt', Buffer.alloc(0), 'text/plain')).status, 400);
  assert.equal((await f.upload('unbekannt', 'x.txt', Buffer.from('x'), 'text/plain')).status, 404);
});

test('rename, move, trash, restore and permanent delete work like a file explorer', async t => {
  const f = await fixture(t);
  const a = (await f.call('/api/cloud/folders', {parentId:'root', name:'Steuer'})).body;
  const b = (await f.call('/api/cloud/folders', {parentId:a.id, name:'2026'})).body;
  const file = (await f.upload(b.id, 'notiz.txt', Buffer.from('Steuerberater Termin Januar'), 'text/plain')).body;
  assert.equal(file.textStatus, 'done');

  assert.equal((await f.call('/api/cloud/folders/' + a.id, {action:'move', parentId:b.id})).status, 409);
  assert.equal((await f.call('/api/cloud/folders/belege', {action:'rename', name:'X'})).status, 409);
  assert.equal((await f.call('/api/cloud/files/' + file.id, {action:'rename', name:'Termin.txt'})).body.name, 'Termin.txt');
  assert.equal((await f.call('/api/cloud/files/' + file.id, {action:'move', folderId:'versicherung'})).body.folderId, 'versicherung');
  await f.call('/api/cloud/files/' + file.id, {action:'move', folderId:b.id});

  assert.equal((await f.call('/api/cloud/folders/' + a.id, {action:'trash'})).status, 200);
  assert.equal((await f.call('/api/cloud/folder')).body.folders.some(folder => folder.id === a.id), false);
  assert.equal((await f.call('/api/cloud/search?q=Steuerberater')).body.results.length, 0);
  const trash = (await f.call('/api/cloud/folder?id=trash')).body;
  assert.deepEqual(trash.folders.map(folder => folder.name), ['Steuer']);
  assert.equal(trash.files.length, 0, 'files inside a trashed folder are restored with it');

  assert.equal((await f.call('/api/cloud/folders/' + a.id, {action:'restore'})).status, 200);
  assert.equal((await f.call('/api/cloud/folder?id=' + b.id)).body.files[0].name, 'Termin.txt');
  assert.equal((await f.call('/api/cloud/search?q=steuerberater')).body.results[0].location, 'Cloud / Steuer / 2026');

  await f.call('/api/cloud/files/' + file.id, {action:'trash'});
  assert.equal((await f.call('/api/cloud/files/' + file.id, {action:'rename', name:'x'})).status, 409);
  assert.equal((await f.call('/api/cloud/files/' + file.id, {action:'delete'})).status, 200);
  assert.equal(await f.env.BUCKET.get(file.id), null);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM cloud_search WHERE doc_key=?").get('cloud:' + file.id).n, 0);

  // Old trash is emptied automatically after 30 days.
  const old = (await f.upload('root', 'alt.txt', Buffer.from('alt'), 'text/plain')).body;
  await f.call('/api/cloud/files/' + old.id, {action:'trash'});
  f.db.prepare('UPDATE cloud_files SET deleted_at=? WHERE id=?').run('2026-01-01T00:00:00.000Z', old.id);
  await cloudBackground(f.env, Date.parse('2026-11-29T00:00:00Z'));
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM cloud_files WHERE id=?').get(old.id).n, 0);
});

test('panel documents appear in their fixed area and their PDF text becomes searchable', async t => {
  const f = await fixture(t);
  const orderId = randomUUID(), assetId = randomUUID(), bytes = await pdf('Annahmeprotokoll Porsche Cayenne Kratzer Heckklappe');
  const data = {id:orderId, wg:'WG-004711', status:'Angenommen', version:1, synthetic:false, source:{}, intake:{savedAt:at}};
  f.db.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').run(orderId, 'WG-004711', data.status, JSON.stringify(data), at, 'test', 'fixture');
  await f.env.BUCKET.put(assetId, bytes);
  f.db.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').run(assetId, orderId, 'protocol', 'application/pdf', hash(bytes), bytes.length, at);
  f.db.prepare("INSERT INTO protocol_deliveries(job_id,order_id,kind,snapshot_hash,recipient,copy_to,asset_id) VALUES(?,?,?,?,'','',?)").run(randomUUID(), orderId, 'intake', at, assetId);
  const receiptId = randomUUID(), receipt = await pdf('Tankquittung Aral');
  await f.env.BUCKET.put(receiptId, receipt);
  f.db.prepare('INSERT INTO accounting_documents VALUES(?,?,?,?,?,?,?,?)').run(receiptId, 0, 'Tankbeleg.pdf', 'application/pdf', hash(receipt), receipt.length, at, 'PANEL');

  const intake = (await f.call('/api/cloud/folder?id=annahmeprotokolle')).body;
  assert.equal(intake.auto.total, 1);
  assert.equal(intake.auto.items[0].wg, 'WG-004711');
  assert.equal(intake.auto.items[0].readonly, true);
  assert.equal((await f.call('/api/cloud/folder?id=belege')).body.auto.items[0].name, 'Tankbeleg.pdf');
  assert.equal((await f.call('/api/cloud/folder?id=rueckgabeprotokolle')).body.auto.total, 0);

  // Before indexing, names are found; after indexing also the PDF text.
  assert.equal((await f.call('/api/cloud/search?q=WG-004711')).body.results[0].location, 'Cloud / Automatische PDFs / Annahmeprotokolle');
  assert.equal((await f.call('/api/cloud/search?q=Heckklappe')).body.results.length, 0);
  await cloudBackground(f.env);
  const found = (await f.call('/api/cloud/search?q=heckklappe')).body.results;
  assert.equal(found.length, 1);
  assert.match(found[0].snippet, /\u0002Heckklappe\u0003/);
  assert.equal((await f.call('/api/cloud/search?q=aral')).body.results[0].name, 'Tankbeleg.pdf');

  // A restricted customer record loses its indexed text again.
  f.db.prepare("UPDATE orders SET data=json_set(data,'$.recordsRestriction.status','blocked'),version=version+1 WHERE id=?").run(orderId);
  await cloudBackground(f.env);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM cloud_search WHERE body LIKE '%Heckklappe%'").get().n, 0);
});

test('AI search is off by default and only sends the question, never document contents', async t => {
  const f = await fixture(t);
  await f.upload('versicherung', 'Allianz.pdf', await pdf('Police Kfz Allianz Fahrzeugversicherung'), 'application/pdf');
  const off = await f.call('/api/cloud/ai-search', {q:'Wo ist meine Autoversicherung?'});
  assert.equal(off.status, 409);
  assert.equal((await f.call('/api/cloud/settings')).body.aiSearch, false);
  assert.equal((await f.call('/api/cloud/settings', {aiSearch:true})).body.aiSearch, true);
  const missing = await f.call('/api/cloud/ai-search', {q:'Wo ist meine Autoversicherung?'});
  assert.equal(missing.status, 409);

  const key = await protect(f.env, 'synthetic-only');
  f.db.prepare("INSERT INTO assistant_settings(id,api_key,model,data_approved,verified_at,updated_at,provider) VALUES(1,?,'fixture-model',1,?,?,'openai')").run(key, at, at);
  const answer = await f.call('/api/cloud/ai-search', {q:'Wo ist meine Autoversicherung?'});
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  assert.equal(answer.body.results[0].name, 'Allianz.pdf');
  assert.equal(answer.body.folder, 'versicherung');
  assert.equal(f.calls.length, 1);
  const sent = JSON.stringify(f.calls[0]);
  assert.match(sent, /Autoversicherung/);
  assert.doesNotMatch(sent, /Fahrzeugversicherung|Allianz/);
});

test('review fixes: trashed hits do not hide live ones, crossing moves cannot form a cycle, big folders page, broken PDFs stop retrying', async t => {
  const f = await fixture(t);
  for (let i = 0; i < 85; i++) {
    const file = (await f.upload('root', 'alt' + i + '.txt', Buffer.from('Lackpflege alt'), 'text/plain')).body;
    await f.call('/api/cloud/files/' + file.id, {action:'trash'});
  }
  await f.upload('root', 'neu.txt', Buffer.from('Lackpflege neu'), 'text/plain');
  assert.deepEqual((await f.call('/api/cloud/search?q=lackpflege')).body.results.map(r => r.name), ['neu.txt']);

  const a = (await f.call('/api/cloud/folders', {parentId:'root', name:'A'})).body, b = (await f.call('/api/cloud/folders', {parentId:'root', name:'B'})).body;
  const moves = await Promise.all([f.call('/api/cloud/folders/' + a.id, {action:'move', parentId:b.id}), f.call('/api/cloud/folders/' + b.id, {action:'move', parentId:a.id})]);
  assert.deepEqual(moves.map(m => m.status).sort(), [200, 409]);

  const now = new Date().toISOString(), insert = f.db.prepare("INSERT INTO cloud_files(id,synthetic,folder_id,name,mime,size,sha256,created_at,updated_at,text_status) VALUES(?,0,'fotos',?,'text/plain',1,'x',?,?,'none')");
  for (let i = 0; i < 1003; i++) insert.run(randomUUID(), 'Bild ' + String(i).padStart(4, '0'), now, now);
  const page = (await f.call('/api/cloud/folder?id=fotos')).body;
  assert.equal(page.files.length, 1000); assert.equal(page.filesTotal, 1003);
  assert.equal((await f.call('/api/cloud/folder?id=fotos&fileOffset=1000')).body.files.length, 3);

  const orderId = randomUUID(), assetId = randomUUID(), broken = Buffer.from('%PDF-1.4 kaputt');
  const data = {id:orderId, wg:'WG-009999', status:'Angenommen', version:1, synthetic:false, source:{}, intake:{savedAt:at}};
  f.db.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').run(orderId, 'WG-009999', data.status, JSON.stringify(data), at, 'test', 'fixture');
  await f.env.BUCKET.put(assetId, broken);
  f.db.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').run(assetId, orderId, 'protocol', 'application/pdf', hash(broken), broken.length, at);
  f.db.prepare("INSERT INTO protocol_deliveries(job_id,order_id,kind,snapshot_hash,recipient,copy_to,asset_id) VALUES(?,?,?,?,'','',?)").run(randomUUID(), orderId, 'intake', at, assetId);
  for (let i = 0; i < 4; i++) await cloudBackground(f.env);
  assert.equal(f.db.prepare('SELECT attempts FROM cloud_catalog_text').get().attempts, 3);
});

test('PDF text extraction runs isolated and gives up on broken files', async () => {
  assert.match(await extractPdfText(await pdf('Rechnung Lackschutz Keramik')), /Lackschutz Keramik/);
  assert.equal(await extractPdfText(Buffer.from('%PDF-1.4 kaputt')), null);
});

test('photos and scans become searchable by their text, only in the background run', async t => {
  const f = await fixture(t);
  const photo = await readFile(new URL('./fixtures/ocr-quittung.png', import.meta.url));
  const own = await f.upload('belege', 'IMG_0815.png', photo, 'image/png');
  assert.equal(own.status, 201, JSON.stringify(own.body));
  // The upload itself never runs OCR; the background run does.
  assert.equal(own.body.textStatus, 'pending');
  assert.equal((await f.call('/api/cloud/search?q=waschanlage')).body.results.length, 0);

  // A receipt photo from the Belegablage is read too.
  const receiptId = randomUUID();
  await f.env.BUCKET.put(receiptId, photo);
  f.db.prepare('INSERT INTO accounting_documents VALUES(?,?,?,?,?,?,?,?)').run(receiptId, 0, 'Beleg-Foto.png', 'image/png', hash(photo), photo.length, at, 'PANEL');

  const result = await cloudBackground(f.env);
  assert.equal(result.ocr, 2);
  const found = (await f.call('/api/cloud/search?q=waschanlage')).body.results.map(r => r.name).sort();
  assert.deepEqual(found, ['Beleg-Foto.png', 'IMG_0815.png']);
  assert.equal(f.db.prepare('SELECT text_status s FROM cloud_files WHERE id=?').get(own.body.id).s, 'done');
  // Nothing is read twice.
  assert.equal((await cloudBackground(f.env)).ocr, 0);
});

test('OCR skips oversized or unknown images and stops after three unfinished tries', async t => {
  assert.equal(imagePixels(Buffer.from('kaputt')), 0);
  const photo = await readFile(new URL('./fixtures/ocr-quittung.png', import.meta.url));
  assert.equal(imagePixels(photo), 900 * 220);
  // A PNG header claiming 10000 × 10000 pixels is never decoded.
  const huge = Buffer.from(photo); huge.writeUInt32BE(10000, 16); huge.writeUInt32BE(10000, 20);
  assert.equal(await extractImageText(huge), '');
  assert.equal(await extractImageText(Buffer.from('kaputt')), '');
  const broken = Buffer.from(photo.subarray(0, 120));
  assert.equal(await extractImageText(broken), null);

  const f = await fixture(t);
  const own = (await f.upload('root', 'Scan.png', photo, 'image/png')).body;
  // Simulates three runs that were killed mid-OCR.
  f.db.prepare('UPDATE cloud_files SET text_attempts=3 WHERE id=?').run(own.id);
  assert.equal((await cloudBackground(f.env)).ocr, 0);
  assert.equal(f.db.prepare('SELECT text_status s FROM cloud_files WHERE id=?').get(own.id).s, 'failed');
});

test('review fixes: older photos are queued once for OCR and large receipt photos are read', async t => {
  const f = await fixture(t);
  const photo = await readFile(new URL('./fixtures/ocr-quittung.png', import.meta.url));
  const old = (await f.upload('root', 'Alt.png', photo, 'image/png')).body;
  // State before OCR existed: images were stored as "no text"; the backfill already ran for this DB.
  f.db.prepare("UPDATE cloud_files SET text_status='none' WHERE id=?").run(old.id);
  await cloudSchema(f.env);
  assert.equal(f.db.prepare('SELECT text_status s FROM cloud_files WHERE id=?').get(old.id).s, 'none');
  f.db.prepare("DELETE FROM cloud_meta WHERE key='ocr-backfill'").run();
  await cloudSchema(f.env);
  assert.equal(f.db.prepare('SELECT text_status s FROM cloud_files WHERE id=?').get(old.id).s, 'pending');

  // A 13-MB receipt photo (above the old 12-MB read limit) is still read.
  const big = Buffer.concat([photo, Buffer.alloc(13 * 1024 * 1024)]), receiptId = randomUUID();
  await f.env.BUCKET.put(receiptId, big);
  f.db.prepare('INSERT INTO accounting_documents VALUES(?,?,?,?,?,?,?,?)').run(receiptId, 0, 'Gross.png', 'image/png', hash(big), big.length, at, 'PANEL');
  await cloudBackground(f.env);
  assert.deepEqual((await f.call('/api/cloud/search?q=waschanlage')).body.results.map(r => r.name).sort(), ['Alt.png', 'Gross.png']);
});

async function scannedPdf(pages = 1) {
  const doc = await PDFDocument.create(), photo = await doc.embedPng(await readFile(new URL('./fixtures/ocr-quittung.png', import.meta.url)));
  for (let i = 0; i < pages; i++) doc.addPage([900, 220]).drawImage(photo, {x:0, y:0, width:900, height:220});
  return Buffer.from(await doc.save());
}

test('scanned PDFs without a text layer become searchable through OCR in the background run', async t => {
  const f = await fixture(t);
  const scan = await scannedPdf(2);
  assert.match(await extractScanText(scan), /Waschanlage[\s\S]*Waschanlage/);
  assert.equal(await extractScanText(Buffer.from('%PDF-1.4 kaputt')), null);

  const own = (await f.upload('belege', 'Scan_0001.pdf', scan, 'application/pdf')).body;
  // The upload reads the (missing) text layer at once and leaves OCR to the background run.
  assert.equal(own.textStatus, 'pending');
  assert.equal(f.db.prepare('SELECT text_attempts n FROM cloud_files WHERE id=?').get(own.id).n, 0);
  // A normal PDF is still searchable right after upload.
  assert.equal((await f.upload('root', 'Text.pdf', await pdf('Lackversiegelung Angebot'), 'application/pdf')).body.textStatus, 'done');

  const receiptId = randomUUID(), receipt = await scannedPdf();
  await f.env.BUCKET.put(receiptId, receipt);
  f.db.prepare('INSERT INTO accounting_documents VALUES(?,?,?,?,?,?,?,?)').run(receiptId, 0, 'Beleg-Scan.pdf', 'application/pdf', hash(receipt), receipt.length, at, 'PANEL');

  const result = await cloudBackground(f.env);
  assert.equal(result.ocr, 2);
  assert.deepEqual((await f.call('/api/cloud/search?q=waschanlage')).body.results.map(r => r.name).sort(), ['Beleg-Scan.pdf', 'Scan_0001.pdf']);
  assert.equal(f.db.prepare('SELECT text_status s FROM cloud_files WHERE id=?').get(own.id).s, 'done');
  assert.equal((await cloudBackground(f.env)).ocr, 0);
});

test('older scanned PDFs are queued once and wait for OCR budget without losing tries', async t => {
  const f = await fixture(t);
  const old = (await f.upload('root', 'Alt-Scan.pdf', await scannedPdf(), 'application/pdf')).body;
  f.db.prepare("UPDATE cloud_files SET text_status='none' WHERE id=?").run(old.id);
  f.db.prepare("DELETE FROM cloud_meta WHERE key='ocr-pdf-backfill'").run();
  await cloudSchema(f.env);
  assert.equal(f.db.prepare('SELECT text_status s FROM cloud_files WHERE id=?').get(old.id).s, 'pending');
  // Eight photos use up the OCR budget of one run; the scan waits without a counted try.
  const photo = await readFile(new URL('./fixtures/ocr-quittung.png', import.meta.url));
  for (let i = 0; i < 8; i++) await f.upload('root', `Foto${i}.png`, photo, 'image/png');
  f.db.prepare("UPDATE cloud_files SET created_at='2000-01-01T00:00:00Z' WHERE mime='image/png'").run();
  assert.equal((await cloudBackground(f.env)).ocr, 8);
  assert.deepEqual({...f.db.prepare('SELECT text_status s,text_attempts n FROM cloud_files WHERE id=?').get(old.id)}, {s:'pending', n:0});
  assert.equal((await cloudBackground(f.env)).ocr, 1);
  assert.equal(f.db.prepare('SELECT text_status s FROM cloud_files WHERE id=?').get(old.id).s, 'done');
});
