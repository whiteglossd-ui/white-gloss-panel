import {SYSTEM_FOLDERS,autoFolderOf} from './cloud-catalog-folders.mjs';
export {SYSTEM_FOLDERS} from './cloud-catalog-folders.mjs';
// Firmen-Cloud: private owner storage with fixed areas, own folders and search.
// Panel documents (PDFs, receipts, photos) are shown as read-only views on the
// central catalog, so nothing is stored twice. Own uploads live in env.BUCKET,
// which is the only storage interface used here (local disk today, S3 later).
import {randomUUID, createHash} from 'node:crypto';
import {statfs} from 'node:fs/promises';
import {Worker} from 'node:worker_threads';
import {AppError, need} from '../src/domain.mjs';
import {DOCUMENT_CATALOG_SQL, catalogOriginal} from './document-library.mjs';
import {servePrivateFile} from './private-file.mjs';
import {assistantCredentials, completeAssistant} from './assistant.mjs';

export const CLOUD_LIMITS = {
  fileBytes:50 * 1024 * 1024, folderDepth:12, pageSize:50, folderFiles:1000,
  pdfTextBytes:25 * 1024 * 1024, previewPdfBytes:15 * 1024 * 1024, textChars:200_000, textPages:200, textTimeoutMs:20_000,
  reserveBytes:2 * 1024 * 1024 * 1024, reserveShare:0.05, trashDays:30,
  // Texterkennung in Fotos/Scans: bis 25 MP (24-MP-Handyfotos), eins nach dem anderen, nur im Hintergrundlauf.
  ocrBytes:25 * 1024 * 1024, ocrPixels:25_000_000, ocrTimeoutMs:60_000, ocrPerRun:8, ocrBudgetMs:240_000,
  // Gescannte PDFs: erste 12 Seiten, 150 s je PDF (gemessen: 10 Seiten A4 ≈ 520 MB, 14 s). Unter 10 Zeichen echter Text gilt ein PDF als Scan; Bilder unter 0,1 MP (Logos) werden übersprungen.
  scanPages:12, scanTimeoutMs:150_000, scanMinPixels:100_000, scanTextChars:10
};
// Tesseract reads these formats directly. GIF/HEIC stay name-only.
export const OCR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ROOT = 'root', TRASH = 'trash';
const system = new Map(SYSTEM_FOLDERS.map(folder => [folder.id, folder]));
const invoice = "(d.kind='Rechnung' OR COALESCE(a.category,'')='Rechnung')";
// Which catalog documents appear automatically in which fixed area.
const AUTO = {
  behoerdenpost:"a.category='Behördenpost' AND a.status='assigned'",
  rechnungen:invoice,
  belege:`(d.source='accounting' OR d.kind='Zahlungsbeleg' OR COALESCE(a.category,'') IN ('Quittung','Zahlungsbeleg')) AND COALESCE(a.category,'')!='Behördenpost' AND NOT ${invoice}`,
  fotos:"d.kind='Foto' AND d.source IN ('order','business')",
  auftragsbestaetigungen:"d.source='order' AND d.kind='Auftragsbestätigung'",
  annahmeprotokolle:"d.source='order' AND d.kind='Annahmeprotokoll'",
  rueckgabeprotokolle:"d.source='order' AND d.kind='Rückgabeprotokoll'"
};
const CATALOG_FROM = `FROM (${DOCUMENT_CATALOG_SQL}) d LEFT JOIN document_organization a ON a.document_key=d.id AND a.synthetic=d.synthetic`;
const CATALOG_FIELDS = 'd.id,d.name,d.source,d.kind,d.mime,d.size,d.at,d.wg,d.orderId,d.url,d.contextUrl,a.category';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const PREVIEW = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif']);
// Active content is always stored as an opaque download.
const UNSAFE = /^(?:text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/xml|application\/xml|text\/javascript|application\/javascript)$/;
const EXTENSIONS = {
  pdf:'application/pdf', jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp', gif:'image/gif', heic:'image/heic',
  txt:'text/plain', csv:'text/csv', doc:'application/msword', docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls:'application/vnd.ms-excel', xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip:'application/zip',
  mp4:'video/mp4', mov:'video/quicktime', mp3:'audio/mpeg', m4a:'audio/mp4'
};

export async function cloudSchema(env) {
  for (const query of [
    `CREATE TABLE IF NOT EXISTS cloud_folders(
      id TEXT PRIMARY KEY, synthetic INTEGER NOT NULL CHECK(synthetic IN (0,1)), parent_id TEXT NOT NULL, name TEXT NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, trashed_with TEXT)`,
    'CREATE INDEX IF NOT EXISTS cloud_folders_parent ON cloud_folders(synthetic,parent_id)',
    `CREATE TABLE IF NOT EXISTS cloud_files(
      id TEXT PRIMARY KEY, synthetic INTEGER NOT NULL CHECK(synthetic IN (0,1)), folder_id TEXT NOT NULL, name TEXT NOT NULL,
      mime TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      deleted_at TEXT, trashed_with TEXT, text_status TEXT NOT NULL DEFAULT 'pending', text_attempts INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS cloud_file_labels(file_id TEXT PRIMARY KEY REFERENCES cloud_files(id) ON DELETE CASCADE,labels TEXT NOT NULL)`,
    'CREATE INDEX IF NOT EXISTS cloud_files_folder ON cloud_files(synthetic,folder_id)',
    `CREATE VIRTUAL TABLE IF NOT EXISTS cloud_search USING fts5(doc_key UNINDEXED, synthetic UNINDEXED, name, body,
      tokenize="unicode61 remove_diacritics 2")`,
    'CREATE TABLE IF NOT EXISTS cloud_catalog_text(document_key TEXT PRIMARY KEY, sha256 TEXT, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS cloud_settings(id INTEGER PRIMARY KEY CHECK(id=1), ai_search INTEGER NOT NULL DEFAULT 0, updated_at TEXT)',
    'INSERT OR IGNORE INTO cloud_settings(id,ai_search) VALUES(1,0)',
    'CREATE TABLE IF NOT EXISTS cloud_meta(key TEXT PRIMARY KEY, at TEXT NOT NULL)'
  ]) await env.DB.prepare(query).run();
  // Once: photos/scans uploaded before OCR existed were stored as "no text". Queue them again,
  // and re-read panel files that were skipped as too large for the old 12-MB read limit.
  if (!await env.DB.prepare("SELECT 1 FROM cloud_meta WHERE key='ocr-backfill'").first()) {
    await env.DB.batch([
      env.DB.prepare(`UPDATE cloud_files SET text_status='pending',text_attempts=0 WHERE text_status='none' AND mime IN (${[...OCR_TYPES].map(type => `'${type}'`).join(',')})`),
      env.DB.prepare("DELETE FROM cloud_catalog_text WHERE status='none'"),
      env.DB.prepare("INSERT OR IGNORE INTO cloud_meta(key,at) VALUES('ocr-backfill',?)").bind(new Date().toISOString())
    ]);
  }
  // Once: PDFs without a text layer (scans) were stored as "no text". Queue them for scan OCR.
  if (!await env.DB.prepare("SELECT 1 FROM cloud_meta WHERE key='ocr-pdf-backfill'").first()) {
    await env.DB.batch([
      env.DB.prepare("UPDATE cloud_files SET text_status='pending',text_attempts=0 WHERE text_status='none' AND mime='application/pdf'"),
      env.DB.prepare("DELETE FROM cloud_catalog_text WHERE status='none'"),
      env.DB.prepare("INSERT OR IGNORE INTO cloud_meta(key,at) VALUES('ocr-pdf-backfill',?)").bind(new Date().toISOString())
    ]);
  }
}

const json = (value, status = 200) => Response.json(value, {status, headers:{'Cache-Control':'no-store'}});
const now = () => new Date().toISOString();
export function cleanName(value) {
  const name = String(value ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f/\\]/g, '').replace(/\s+/g, ' ').trim();
  need(name && name !== '.' && name !== '..', 'Bitte einen Namen eingeben.');
  need(name.length <= 180, 'Der Name darf höchstens 180 Zeichen lang sein.');
  return name;
}
async function readJson(request, env) {
  need(request.headers.get('origin') === env.PANEL_ORIGIN, 'Ungültiger Ursprung.', 403);
  need(request.headers.get('content-type')?.startsWith('application/json'), 'JSON-Eingabe erforderlich.', 415);
  const raw = await request.text(); need(raw.length <= 8000, 'Eingabe zu groß.', 413);
  try { const data = JSON.parse(raw); if (data && typeof data === 'object' && !Array.isArray(data)) return data; } catch { /* below */ }
  throw new AppError('Ungültige Eingabe.', 400);
}

async function userFolder(env, id, synthetic) {
  if (!uuid.test(id ?? '')) return null;
  return env.DB.prepare('SELECT * FROM cloud_folders WHERE id=? AND synthetic=? AND deleted_at IS NULL').bind(id, synthetic).first();
}
// A place that can hold files and folders: the root, a fixed area or a live own folder.
async function requirePlace(env, id, synthetic) {
  if (id === ROOT || system.has(id)) return {id, name:id === ROOT ? 'Cloud' : system.get(id).name, parent:id === ROOT ? null : system.get(id).parent, fixed:true};
  const folder = await userFolder(env, id, synthetic);
  need(folder, 'Ordner nicht gefunden.', 404);
  return {id:folder.id, name:folder.name, parent:folder.parent_id, fixed:false};
}
async function ancestry(env, id, synthetic) {
  const path = [];
  let current = id;
  for (let depth = 0; current && current !== ROOT && depth <= CLOUD_LIMITS.folderDepth + 2; depth++) {
    const place = await requirePlace(env, current, synthetic).catch(() => null);
    if (!place) break;
    path.unshift({id:place.id, name:place.name});
    current = place.parent;
  }
  return [{id:ROOT, name:'Cloud'}, ...path];
}
async function ensureFolderName(env, synthetic, parentId, name, exceptId = '') {
  const fixed = SYSTEM_FOLDERS.some(folder => folder.parent === parentId && folder.name.toLowerCase() === name.toLowerCase());
  const taken = fixed || await env.DB.prepare('SELECT 1 FROM cloud_folders WHERE synthetic=? AND parent_id=? AND deleted_at IS NULL AND lower(name)=lower(?) AND id!=?').bind(synthetic, parentId, name, exceptId).first();
  need(!taken, 'In diesem Ordner gibt es schon einen Ordner mit diesem Namen.', 409);
}
// Same behaviour as Windows: "Rechnung.pdf" becomes "Rechnung (2).pdf".
async function freeFileName(env, synthetic, folderId, name, exceptId = '') {
  const dot = name.lastIndexOf('.'), base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  for (let n = 1; n < 1000; n++) {
    const candidate = n === 1 ? name : `${base} (${n})${ext}`;
    const hit = await env.DB.prepare('SELECT 1 FROM cloud_files WHERE synthetic=? AND folder_id=? AND deleted_at IS NULL AND lower(name)=lower(?) AND id!=?').bind(synthetic, folderId, candidate, exceptId).first();
    if (!hit) return candidate.slice(0, 200);
  }
  throw new AppError('Zu viele Dateien mit diesem Namen.', 409);
}
async function depthOf(env, id, synthetic) { return (await ancestry(env, id, synthetic)).length - 1; }
async function descendants(env, id, synthetic, live = true) {
  return (await env.DB.prepare(`WITH RECURSIVE tree(id) AS (SELECT ? UNION SELECT f.id FROM cloud_folders f JOIN tree t ON f.parent_id=t.id
    WHERE f.synthetic=? ${live ? 'AND f.deleted_at IS NULL' : ''}) SELECT id FROM tree`).bind(id, synthetic).all()).results.map(row => row.id);
}

const fileView = row => ({id:row.id, name:row.name, mime:row.mime, size:row.size, at:row.updated_at, createdAt:row.created_at,
  deletedAt:row.deleted_at ?? null, folderId:row.folder_id, textStatus:row.text_status,
  preview:PREVIEW.has(row.mime) && (row.mime !== 'application/pdf' || row.size <= CLOUD_LIMITS.previewPdfBytes)});
const folderView = row => ({id:row.id, name:row.name, parentId:row.parent_id, fixed:false, at:row.updated_at, deletedAt:row.deleted_at ?? null});
const catalogView = row => ({id:row.id, name:row.name, source:row.source, kind:row.kind, mime:row.mime, size:row.size, at:row.at,
  wg:row.wg, orderId:row.orderId, url:row.url, contextUrl:row.contextUrl, folderId:autoFolderOf(row), readonly:true});
const reviewFilter = env => env.WHATSAPP_REVIEW_MODE === 'true' ? " AND d.source!='whatsapp'" : '';

async function mediaPage(env,synthetic,params){
  const offset=Number(params.get('offset')||0);
  need(Number.isSafeInteger(offset)&&offset>=0,'Ungültige Seite.');
  const images=params.get('kind')==='photos',query=(params.get('q')||'').trim();
  need(query.length<=200,'Der Suchbegriff ist zu lang.');
  const where=" WHERE mime LIKE 'image/%' ",order=params.get('sort')==='size'?'size DESC':params.get('sort')==='name'?'name COLLATE NOCASE':'at DESC';
  const sql=`WITH media AS (
    SELECT id,name,mime,size,updated_at at,NULL wg,NULL url,NULL contextUrl,'cloud' source,'Datei' kind,folder_id albumId,
      (SELECT name FROM cloud_folders WHERE id=folder_id) albumName
    FROM cloud_files WHERE synthetic=? AND deleted_at IS NULL
    UNION ALL SELECT d.id,d.name,d.mime,d.size,d.at,d.wg,d.url,d.contextUrl,d.source,d.kind,coalesce(d.orderId,d.source),d.wg
    ${CATALOG_FROM} WHERE d.synthetic=? AND d.url IS NOT NULL${reviewFilter(env)}
  ) SELECT *,COUNT(*) OVER() total,COUNT(*) OVER(PARTITION BY albumId) albumCount FROM media ${images?where:'WHERE 1=1'}
    AND (?='' OR instr(lower(name||' '||COALESCE(wg,'')),lower(?))>0)
    ORDER BY ${order},source,id LIMIT ? OFFSET ?`;
  const rows=(await env.DB.prepare(sql).bind(synthetic,synthetic,query,query,CLOUD_LIMITS.pageSize,offset).all()).results;
  return {items:rows.map(row=>({...row,preview:PREVIEW.has(row.mime)&&(row.mime!=='application/pdf'||row.size<=CLOUD_LIMITS.previewPdfBytes)})),total:rows[0]?.total??0};
}

export async function listFolder(env, id, synthetic, offset = 0, fileOffset = 0, sort = null) {
  const fileOrder=sort==='size'?'size DESC':sort==='recent'?'updated_at DESC':'name COLLATE NOCASE';
  const catalogOrder=sort==='size'?'d.size DESC':sort==='name'?'d.name COLLATE NOCASE':'d.at DESC';
  if (id === TRASH) {
    const [folders, files] = await Promise.all([
      env.DB.prepare('SELECT * FROM cloud_folders WHERE synthetic=? AND deleted_at IS NOT NULL AND trashed_with=id ORDER BY deleted_at DESC').bind(synthetic).all(),
      env.DB.prepare('SELECT * FROM cloud_files WHERE synthetic=? AND deleted_at IS NOT NULL AND trashed_with=id ORDER BY deleted_at DESC').bind(synthetic).all()
    ]);
    return {folder:{id:TRASH, name:'Papierkorb', fixed:true, trash:true}, path:[{id:ROOT, name:'Cloud'}, {id:TRASH, name:'Papierkorb'}],
      folders:folders.results.map(folderView), files:files.results.map(fileView), auto:null};
  }
  const place = await requirePlace(env, id, synthetic);
  const [path, own, files, fileCount] = await Promise.all([
    ancestry(env, id, synthetic),
    env.DB.prepare('SELECT * FROM cloud_folders WHERE synthetic=? AND parent_id=? AND deleted_at IS NULL ORDER BY name COLLATE NOCASE').bind(synthetic, id).all(),
    env.DB.prepare(`SELECT * FROM cloud_files WHERE synthetic=? AND folder_id=? AND deleted_at IS NULL ORDER BY ${fileOrder},id LIMIT ? OFFSET ?`).bind(synthetic, id, CLOUD_LIMITS.folderFiles, fileOffset).all(),
    env.DB.prepare('SELECT COUNT(*) total FROM cloud_files WHERE synthetic=? AND folder_id=? AND deleted_at IS NULL').bind(synthetic, id).first()
  ]);
  const folders = [...SYSTEM_FOLDERS.filter(folder => folder.parent === id).map(folder => ({id:folder.id, name:folder.name, parentId:folder.parent, fixed:true, auto:Boolean(AUTO[folder.id])})), ...own.results.map(folderView)];
  let auto = null;
  if (AUTO[id]) {
    const where = `WHERE d.synthetic=? AND d.url IS NOT NULL AND ${AUTO[id]}${reviewFilter(env)}`;
    const [rows, count] = await Promise.all([
      env.DB.prepare(`SELECT ${CATALOG_FIELDS} ${CATALOG_FROM} ${where} ORDER BY ${catalogOrder},d.id LIMIT ? OFFSET ?`).bind(synthetic, CLOUD_LIMITS.pageSize, offset).all(),
      env.DB.prepare(`SELECT COUNT(*) total ${CATALOG_FROM} ${where}`).bind(synthetic).first()
    ]);
    auto = {items:rows.results.map(catalogView), total:count.total, offset, limit:CLOUD_LIMITS.pageSize};
  }
  return {folder:{id:place.id, name:place.name, fixed:place.fixed, auto:Boolean(AUTO[id])}, path, folders, files:files.results.map(fileView),
    filesTotal:fileCount.total, fileOffset, fileLimit:CLOUD_LIMITS.folderFiles, auto};
}

// All places a file or folder can be moved to, with their readable path.
export async function folderTree(env, synthetic) {
  const own = (await env.DB.prepare('SELECT id,parent_id,name FROM cloud_folders WHERE synthetic=? AND deleted_at IS NULL').bind(synthetic).all()).results;
  const nodes = new Map([[ROOT, {id:ROOT, parent:null, name:'Cloud'}], ...SYSTEM_FOLDERS.map(f => [f.id, {id:f.id, parent:f.parent, name:f.name}]), ...own.map(f => [f.id, {id:f.id, parent:f.parent_id, name:f.name}])]);
  const label = node => { const names = []; for (let current = node, depth = 0; current && depth < 20; current = nodes.get(current.parent), depth++) names.unshift(current.name); return names.join(' / '); };
  return [...nodes.values()].map(node => ({id:node.id, path:label(node)})).sort((a, b) => a.path.localeCompare(b.path, 'de'));
}

export async function cloudStorage(env) {
  let disk = null;
  const directory = env.BUCKET?.directory;
  if (directory) {
    try { const s = await statfs(directory); disk = {total:Number(s.blocks) * Number(s.bsize), free:Number(s.bavail) * Number(s.bsize)}; } catch { disk = null; }
  }
  const own = await env.DB.prepare('SELECT COUNT(*) files,COALESCE(SUM(size),0) bytes FROM cloud_files WHERE synthetic=0').first();
  const reserve = disk ? Math.max(CLOUD_LIMITS.reserveBytes, Math.round(disk.total * CLOUD_LIMITS.reserveShare)) : CLOUD_LIMITS.reserveBytes;
  return {disk, cloud:{files:own.files, bytes:own.bytes}, reserveBytes:reserve, fileBytes:CLOUD_LIMITS.fileBytes};
}

function detectMime(bytes, declared, name) {
  let mime = String(declared ?? '').split(';')[0].trim().toLowerCase();
  if (!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime) || mime === 'application/octet-stream') mime = EXTENSIONS[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = {
    'application/pdf':() => b.subarray(0, 5).toString('latin1') === '%PDF-',
    'image/jpeg':() => b[0] === 0xff && b[1] === 0xd8,
    'image/png':() => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
    'image/webp':() => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
    'image/gif':() => b.toString('ascii', 0, 4) === 'GIF8'
  };
  if (magic[mime] && !magic[mime]()) return 'application/octet-stream';
  return UNSAFE.test(mime) ? 'application/octet-stream' : mime;
}
async function readUpload(request) {
  const max = CLOUD_LIMITS.fileBytes;
  need(Number(request.headers.get('content-length') ?? 0) <= max, 'Eine Datei darf höchstens 50 MB groß sein.', 413);
  const reader = request.body?.getReader(); need(reader, 'Datei fehlt.');
  const chunks = []; let size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); throw new AppError('Eine Datei darf höchstens 50 MB groß sein.', 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  need(size > 0, 'Die Datei ist leer.');
  return Buffer.concat(chunks);
}

export async function uploadFile(env, request, folderId, synthetic) {
  need(request.headers.get('origin') === env.PANEL_ORIGIN, 'Ungültiger Ursprung.', 403);
  await requirePlace(env, folderId, synthetic);
  let rawName; try { rawName = decodeURIComponent(request.headers.get('x-file-name') ?? ''); } catch { rawName = ''; }
  const bytes = await readUpload(request), name = cleanName(rawName || 'Datei');
  const storage = await cloudStorage(env);
  need(!storage.disk || storage.disk.free - bytes.length >= storage.reserveBytes, 'Der Server-Speicher ist fast voll. Bitte Speicher erweitern oder alte Dateien löschen.', 507);
  const id = randomUUID(), mime = detectMime(bytes, request.headers.get('content-type'), name), at = now();
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  await env.BUCKET.put(id, bytes, {httpMetadata:{contentType:mime}});
  try {
    const finalName = await freeFileName(env, synthetic, folderId, name);
    await env.DB.batch([
      env.DB.prepare('INSERT INTO cloud_files(id,synthetic,folder_id,name,mime,size,sha256,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(id, synthetic, folderId, finalName, mime, bytes.length, sha256, at, at),
      env.DB.prepare('INSERT INTO cloud_search(doc_key,synthetic,name,body) VALUES(?,?,?,?)').bind('cloud:' + id, synthetic, finalName, '')
    ]);
  } catch (error) { await env.BUCKET.delete(id).catch(() => {}); throw error; }
  // Text is read right away so a fresh upload is searchable at once; failures retry in the background.
  await indexOwnFile(env, id).catch(() => {});
  return fileView(await env.DB.prepare('SELECT * FROM cloud_files WHERE id=?').bind(id).first());
}

export function extractPdfText(bytes, timeoutMs = CLOUD_LIMITS.textTimeoutMs) {
  return new Promise(resolve => {
    const copy = new Uint8Array(bytes);
    let worker;
    try {
      worker = new Worker(new URL('./cloud-text-worker.mjs', import.meta.url), {
        workerData:{bytes:copy, maxChars:CLOUD_LIMITS.textChars, maxPages:CLOUD_LIMITS.textPages}, transferList:[copy.buffer],
        resourceLimits:{maxOldGenerationSizeMb:192}, stdout:true, stderr:true
      });
    } catch { resolve(null); return; }
    worker.stdout.resume(); worker.stderr.resume();
    const done = value => { clearTimeout(timer); resolve(value); void worker.terminate(); };
    const timer = setTimeout(() => done(null), timeoutMs);
    worker.once('message', message => done(typeof message?.text === 'string' ? message.text : null));
    worker.once('error', () => done(null));
    worker.once('exit', () => done(null));
  });
}
// Width × height from the file header, without decoding. 0 = unknown (then no OCR).
export function imagePixels(b) {
  try {
    if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return b.readUInt32BE(16) * b.readUInt32BE(20);
    if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
      const kind = b.toString('ascii', 12, 16);
      if (kind === 'VP8X') return (b.readUIntLE(24, 3) + 1) * (b.readUIntLE(27, 3) + 1);
      if (kind === 'VP8 ') return (b.readUInt16LE(26) & 0x3fff) * (b.readUInt16LE(28) & 0x3fff);
      if (kind === 'VP8L') { const v = b.readUInt32LE(21); return ((v & 0x3fff) + 1) * (((v >> 14) & 0x3fff) + 1); }
      return 0;
    }
    if (b[0] === 0xff && b[1] === 0xd8) {
      for (let at = 2; at + 9 < b.length;) {
        if (b[at] !== 0xff) return 0;
        const marker = b[at + 1];
        if (marker === 0xff) { at++; continue; }
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
        // Start-of-frame markers (not DHT 0xc4, JPG 0xc8, DAC 0xcc) carry the size.
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return b.readUInt16BE(at + 5) * b.readUInt16BE(at + 7);
        if (marker === 0xda || marker === 0xd9) return 0;
        at += 2 + b.readUInt16BE(at + 2);
      }
    }
  } catch { /* broken header */ }
  return 0;
}
export function extractImageText(bytes, timeoutMs = CLOUD_LIMITS.ocrTimeoutMs) {
  const pixels = imagePixels(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  // Too large or unknown: stays searchable by name only. Protects the 512-MB-class memory limits.
  if (!pixels || pixels > CLOUD_LIMITS.ocrPixels || bytes.byteLength > CLOUD_LIMITS.ocrBytes) return Promise.resolve('');
  return new Promise(resolve => {
    const copy = new Uint8Array(bytes);
    let worker;
    try {
      worker = new Worker(new URL('./cloud-ocr-worker.mjs', import.meta.url), {
        workerData:{bytes:copy, maxChars:CLOUD_LIMITS.textChars}, transferList:[copy.buffer],
        resourceLimits:{maxOldGenerationSizeMb:128}, stdout:true, stderr:true
      });
    } catch { resolve(null); return; }
    worker.stdout.resume(); worker.stderr.resume();
    const done = value => { clearTimeout(timer); resolve(value); void worker.terminate(); };
    const timer = setTimeout(() => done(null), timeoutMs);
    worker.once('message', message => done(typeof message?.text === 'string' ? message.text : null));
    worker.once('error', () => done(null));
    worker.once('exit', () => done(null));
  });
}
// Scanned PDFs: page pictures are read with OCR. Partial text survives a timeout.
export function extractScanText(bytes, timeoutMs = CLOUD_LIMITS.scanTimeoutMs) {
  return new Promise(resolve => {
    const copy = new Uint8Array(bytes), pages = [];
    let worker;
    try {
      worker = new Worker(new URL('./cloud-scan-worker.mjs', import.meta.url), {
        workerData:{bytes:copy, maxPages:CLOUD_LIMITS.scanPages, maxPixels:CLOUD_LIMITS.ocrPixels, minPixels:CLOUD_LIMITS.scanMinPixels},
        transferList:[copy.buffer], resourceLimits:{maxOldGenerationSizeMb:256}, stdout:true, stderr:true
      });
    } catch { resolve(null); return; }
    worker.stdout.resume(); worker.stderr.resume();
    const partial = () => pages.length ? pages.join('\n\n').trim().slice(0, CLOUD_LIMITS.textChars) : null;
    const done = value => { clearTimeout(timer); resolve(value); void worker.terminate(); };
    const timer = setTimeout(() => done(partial()), timeoutMs);
    worker.on('message', message => {
      if (typeof message?.text === 'string') pages.push(message.text);
      else if (message?.done) done(partial() ?? '');
      else if (message?.error) done(partial());
    });
    worker.once('error', () => done(partial()));
    worker.once('exit', () => done(partial()));
  });
}
const looksScanned = text => text.replace(/\s+/g, '').length < CLOUD_LIMITS.scanTextChars;

// Reads the searchable text of a file. OCR (photos, scanned PDFs) runs only when `ocr` is set;
// otherwise the file is deferred to the background run. `claim` is called right before OCR starts,
// so a run that is killed mid-OCR still counts as a try.
async function readText(bytes, mime, {ocr, claim}) {
  if (OCR_TYPES.has(mime)) {
    if (!ocr) return {deferred:true};
    await claim();
    return {text:await extractImageText(bytes), ran:true};
  }
  if (mime === 'application/pdf') {
    if (bytes.byteLength > CLOUD_LIMITS.pdfTextBytes) return {text:''};
    const text = await extractPdfText(bytes);
    if (text === null || !looksScanned(text)) return {text};
    if (!ocr) return {deferred:true};
    await claim();
    const scan = await extractScanText(bytes);
    return {text:scan === null ? null : scan || text, ran:true};
  }
  if (mime === 'text/plain' || mime === 'text/csv') return {text:new TextDecoder('utf-8', {fatal:false}).decode(bytes.subarray(0, CLOUD_LIMITS.textChars * 2)).slice(0, CLOUD_LIMITS.textChars)};
  return {text:''};
}
async function setSearchText(env, key, synthetic, name, body) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM cloud_search WHERE doc_key=?').bind(key),
    env.DB.prepare('INSERT INTO cloud_search(doc_key,synthetic,name,body) VALUES(?,?,?,?)').bind(key, synthetic, name, body)
  ]);
}
// Images are read only in the background run (ocr=true): OCR needs CPU and memory
// and must never slow down an upload. Returns true when an OCR run was started.
// OCR needs CPU and memory, so it runs only in the background run (ocr=true), never during an
// upload. Returns true when OCR actually ran (counts against the per-run OCR budget).
async function indexOwnFile(env, id, {ocr = false} = {}) {
  const row = await env.DB.prepare("SELECT * FROM cloud_files WHERE id=? AND text_status='pending'").bind(id).first();
  if (!row) return false;
  if (OCR_TYPES.has(row.mime) && !ocr) return false;
  let claimed = false;
  const claim = async () => { claimed = true; await env.DB.prepare('UPDATE cloud_files SET text_attempts=text_attempts+1 WHERE id=?').bind(id).run(); };
  const file = await env.BUCKET.get(id);
  const result = file ? await readText(file.body, row.mime, {ocr, claim}) : {text:null};
  if (result.deferred) return false;
  if (result.text === null) {
    if (!claimed) await claim();
    await env.DB.prepare("UPDATE cloud_files SET text_status=CASE WHEN text_attempts>=3 THEN 'failed' ELSE 'pending' END WHERE id=?").bind(id).run();
    return Boolean(result.ran);
  }
  await setSearchText(env, 'cloud:' + id, row.synthetic, row.name, result.text);
  await env.DB.prepare('UPDATE cloud_files SET text_status=? WHERE id=?').bind(result.text ? 'done' : 'none', id).run();
  return Boolean(result.ran);
}

async function trashFolder(env, id, synthetic) {
  const ids = await descendants(env, id, synthetic), at = now(), marks = ids.map(() => '?').join(',');
  await env.DB.batch([
    env.DB.prepare(`UPDATE cloud_folders SET deleted_at=?,trashed_with=? WHERE synthetic=? AND id IN (${marks}) AND deleted_at IS NULL`).bind(at, id, synthetic, ...ids),
    env.DB.prepare(`UPDATE cloud_files SET deleted_at=?,trashed_with=? WHERE synthetic=? AND folder_id IN (${marks}) AND deleted_at IS NULL`).bind(at, id, synthetic, ...ids)
  ]);
}
async function restoreFolder(env, row, synthetic) {
  const parentLive = row.parent_id === ROOT || system.has(row.parent_id) || await userFolder(env, row.parent_id, synthetic);
  const parentId = parentLive ? row.parent_id : ROOT;
  let name = row.name;
  try { await ensureFolderName(env, synthetic, parentId, name, row.id); } catch { name = cleanName(row.name.slice(0, 160) + ' (wiederhergestellt)'); await ensureFolderName(env, synthetic, parentId, name, row.id); }
  await env.DB.batch([
    env.DB.prepare('UPDATE cloud_folders SET deleted_at=NULL,trashed_with=NULL WHERE synthetic=? AND trashed_with=?').bind(synthetic, row.id),
    env.DB.prepare('UPDATE cloud_files SET deleted_at=NULL,trashed_with=NULL WHERE synthetic=? AND trashed_with=?').bind(synthetic, row.id),
    env.DB.prepare('UPDATE cloud_folders SET parent_id=?,name=?,updated_at=? WHERE id=?').bind(parentId, name, now(), row.id)
  ]);
}
async function purgeFiles(env, rows) {
  for (const row of rows) {
    await env.BUCKET.delete(row.id);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM cloud_search WHERE doc_key=?').bind('cloud:' + row.id),
      env.DB.prepare('DELETE FROM cloud_files WHERE id=?').bind(row.id)
    ]);
  }
}
async function purgeTrashRoot(env, rootId, synthetic) {
  const files = (await env.DB.prepare('SELECT id FROM cloud_files WHERE synthetic=? AND trashed_with=? AND deleted_at IS NOT NULL').bind(synthetic, rootId).all()).results;
  await purgeFiles(env, files);
  await env.DB.prepare('DELETE FROM cloud_folders WHERE synthetic=? AND trashed_with=? AND deleted_at IS NOT NULL').bind(synthetic, rootId).run();
}

async function folderAction(env, id, synthetic, body) {
  const row = await env.DB.prepare('SELECT * FROM cloud_folders WHERE id=? AND synthetic=?').bind(id, synthetic).first();
  need(row, system.has(id) ? 'Feste Bereiche können nicht geändert werden.' : 'Ordner nicht gefunden.', system.has(id) ? 409 : 404);
  const action = body.action;
  if (action === 'restore' || action === 'delete') {
    need(row.deleted_at && row.trashed_with === row.id, 'Der Ordner liegt nicht im Papierkorb.', 409);
    if (action === 'restore') await restoreFolder(env, row, synthetic); else await purgeTrashRoot(env, row.id, synthetic);
    return {ok:true};
  }
  need(!row.deleted_at, 'Der Ordner liegt im Papierkorb.', 409);
  if (action === 'rename') {
    const name = cleanName(body.name); await ensureFolderName(env, synthetic, row.parent_id, name, id);
    await env.DB.prepare('UPDATE cloud_folders SET name=?,updated_at=? WHERE id=?').bind(name, now(), id).run();
  } else if (action === 'move') {
    const parentId = String(body.parentId ?? '');
    await requirePlace(env, parentId, synthetic);
    need(!(await descendants(env, id, synthetic)).includes(parentId), 'Ein Ordner kann nicht in sich selbst verschoben werden.', 409);
    // Moving must keep the whole subtree within the depth limit.
    const depth = await depthOf(env, parentId, synthetic), below = await subtreeHeight(env, id, synthetic);
    need(depth + 1 + below <= CLOUD_LIMITS.folderDepth, 'So tief verschachtelte Ordner sind nicht möglich.', 409);
    await ensureFolderName(env, synthetic, parentId, row.name, id);
    // The cycle check is part of the single UPDATE, so two crossing moves cannot both succeed.
    const moved = await env.DB.prepare(`UPDATE cloud_folders SET parent_id=?,updated_at=? WHERE id=? AND ? NOT IN (
      WITH RECURSIVE tree(id) AS (SELECT ? UNION SELECT f.id FROM cloud_folders f JOIN tree t ON f.parent_id=t.id WHERE f.synthetic=?) SELECT id FROM tree)`)
      .bind(parentId, now(), id, parentId, id, synthetic).run();
    need(moved.meta.changes === 1, 'Ein Ordner kann nicht in sich selbst verschoben werden.', 409);
  } else if (action === 'trash') await trashFolder(env, id, synthetic);
  else throw new AppError('Unbekannte Aktion.', 400);
  return folderView(await env.DB.prepare('SELECT * FROM cloud_folders WHERE id=?').bind(id).first());
}
async function subtreeHeight(env, id, synthetic) {
  const row = await env.DB.prepare(`WITH RECURSIVE tree(id,level) AS (SELECT ?,0 UNION SELECT f.id,t.level+1 FROM cloud_folders f JOIN tree t ON f.parent_id=t.id
    WHERE f.synthetic=? AND f.deleted_at IS NULL AND t.level<50) SELECT MAX(level) height FROM tree`).bind(id, synthetic).first();
  return row?.height ?? 0;
}
async function fileAction(env, id, synthetic, body) {
  const row = await env.DB.prepare('SELECT * FROM cloud_files WHERE id=? AND synthetic=?').bind(id, synthetic).first();
  need(row, 'Datei nicht gefunden.', 404);
  const action = body.action, at = now();
  if (action === 'restore' || action === 'delete') {
    need(row.deleted_at && row.trashed_with === row.id, 'Die Datei liegt nicht im Papierkorb.', 409);
    if (action === 'delete') { await purgeFiles(env, [row]); return {ok:true}; }
    const folderLive = row.folder_id === ROOT || system.has(row.folder_id) || await userFolder(env, row.folder_id, synthetic);
    const folderId = folderLive ? row.folder_id : ROOT, name = await freeFileName(env, synthetic, folderId, row.name, id);
    await env.DB.prepare('UPDATE cloud_files SET deleted_at=NULL,trashed_with=NULL,folder_id=?,name=?,updated_at=? WHERE id=?').bind(folderId, name, at, id).run();
  } else {
    need(!row.deleted_at, 'Die Datei liegt im Papierkorb.', 409);
    if (action === 'rename') {
      const name = await freeFileName(env, synthetic, row.folder_id, cleanName(body.name), id);
      await env.DB.batch([
        env.DB.prepare('UPDATE cloud_files SET name=?,updated_at=? WHERE id=?').bind(name, at, id),
        env.DB.prepare('UPDATE cloud_search SET name=? WHERE doc_key=?').bind(name, 'cloud:' + id)
      ]);
    } else if (action === 'move') {
      const folderId = String(body.folderId ?? '');
      await requirePlace(env, folderId, synthetic);
      const name = await freeFileName(env, synthetic, folderId, row.name, id);
      await env.DB.prepare('UPDATE cloud_files SET folder_id=?,name=?,updated_at=? WHERE id=?').bind(folderId, name, at, id).run();
    } else if (action === 'trash') {
      await env.DB.prepare('UPDATE cloud_files SET deleted_at=?,trashed_with=id WHERE id=?').bind(at, id).run();
    } else throw new AppError('Unbekannte Aktion.', 400);
  }
  return fileView(await env.DB.prepare('SELECT * FROM cloud_files WHERE id=?').bind(id).first());
}

const tokens = q => [...new Set(String(q ?? '').normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].filter(t => t.length <= 60).slice(0, 8);
const ftsQuery = (words, any) => words.map(word => `"${word}"*`).join(any ? ' OR ' : ' ');
export async function searchCloud(env, synthetic, q, {any = false} = {}) {
  const words = tokens(q);
  if (!words.length) return [];
  const hits = (await env.DB.prepare(`SELECT doc_key,snippet(cloud_search,3,'\u0002','\u0003','…',14) snip FROM cloud_search
    WHERE cloud_search MATCH ? AND synthetic=?
    AND doc_key NOT IN (SELECT 'cloud:'||id FROM cloud_files WHERE deleted_at IS NOT NULL) ORDER BY bm25(cloud_search,0,0,5,1) LIMIT 80`).bind(ftsQuery(words, any), synthetic).all()).results;
  const tagged=(await env.DB.prepare(`SELECT f.id FROM cloud_file_labels l JOIN cloud_files f ON f.id=l.file_id
    WHERE f.synthetic=? AND f.deleted_at IS NULL AND (${words.map(()=>"instr(lower(l.labels),?)>0").join(any?' OR ':' AND ')}) ORDER BY f.updated_at DESC LIMIT 80`).bind(synthetic,...words).all()).results;
  for(const file of tagged)if(!hits.some(hit=>hit.doc_key==='cloud:'+file.id))hits.push({doc_key:'cloud:'+file.id,snip:''});
  const ownIds = hits.filter(h => h.doc_key.startsWith('cloud:')).map(h => h.doc_key.slice(6));
  const docIds = hits.filter(h => !h.doc_key.startsWith('cloud:')).map(h => h.doc_key);
  const snippets = new Map(hits.map(h => [h.doc_key, h.snip]));
  const own = ownIds.length ? (await env.DB.prepare(`SELECT * FROM cloud_files WHERE synthetic=? AND deleted_at IS NULL AND id IN (${ownIds.map(() => '?').join(',')})`).bind(synthetic, ...ownIds).all()).results : [];
  // Names of panel documents are always searchable, even before their text was read.
  const nameMatch = words.map(() => "instr(lower(d.name||' '||d.kind||' '||COALESCE(d.wg,'')||' '||COALESCE(a.category,'')),?)>0").join(any ? ' OR ' : ' AND ');
  const docs = (await env.DB.prepare(`SELECT ${CATALOG_FIELDS} ${CATALOG_FROM} WHERE d.synthetic=? AND d.url IS NOT NULL${reviewFilter(env)}
    AND (${docIds.length ? `d.id IN (${docIds.map(() => '?').join(',')}) OR ` : ''}(${nameMatch})) ORDER BY d.at DESC LIMIT 80`).bind(synthetic, ...docIds, ...words).all()).results;
  const order = new Map(hits.map((h, index) => [h.doc_key, index]));
  const paths = new Map();
  const results = [];
  for (const row of own) {
    if (!paths.has(row.folder_id)) paths.set(row.folder_id, (await ancestry(env, row.folder_id, synthetic)).map(p => p.name).join(' / '));
    results.push({type:'file', ...fileView(row), location:paths.get(row.folder_id), snippet:snippets.get('cloud:' + row.id) || '', rank:order.get('cloud:' + row.id)});
  }
  for (const row of docs) {
    const folder = autoFolderOf(row), location = folder ? (await ancestry(env, folder, synthetic)).map(p => p.name).join(' / ') : 'Alle Dokumente';
    results.push({type:'document', ...catalogView(row), location, snippet:snippets.get(row.id) || '', rank:order.get(row.id) ?? 1000});
  }
  return results.sort((a, b) => a.rank - b.rank).slice(0, 80).map(({rank, ...rest}) => rest);
}

async function aiSettings(env) {
  const [settings, assistant] = await Promise.all([
    env.DB.prepare('SELECT ai_search,updated_at FROM cloud_settings WHERE id=1').first(),
    env.DB.prepare('SELECT api_key,data_approved,verified_at FROM assistant_settings WHERE id=1').first().catch(() => null)
  ]);
  return {aiSearch:settings?.updated_at?settings.ai_search===1:Boolean(assistant?.api_key&&assistant?.data_approved&&assistant?.verified_at), providerConfigured:Boolean(assistant?.api_key), providerVerified:Boolean(assistant?.verified_at), dataApproved:assistant?.data_approved === 1};
}
const aiSchema = {type:'object', additionalProperties:false, required:['keywords', 'folder'],
  properties:{keywords:{type:'array', items:{type:'string'}}, folder:{type:'string', enum:['', ...SYSTEM_FOLDERS.map(f => f.id)]}}};
// Only the typed question goes to the provider. Document contents never leave the server.
export async function aiSearch(env, synthetic, q) {
  const question = String(q ?? '').trim();
  need(question.length >= 2 && question.length <= 300, 'Bitte eine Suchfrage mit 2 bis 300 Zeichen eingeben.');
  const state = await aiSettings(env);
  need(state.aiSearch, 'Die KI-Suche ist ausgeschaltet. Du kannst sie unter „Einstellungen → KI & Mira“ einschalten.', 409);
  const {row, config} = await assistantCredentials(env);
  need(row.data_approved === 1 && row.verified_at, 'Bitte zuerst die KI-Verbindung in den KI-Einstellungen prüfen und freigeben.', 409);
  const prompt = 'Du hilfst bei der Suche in der Firmenablage eines Dienstleistungsbetriebs (Belege, Rechnungen, Fotos, Versicherung, '
    + 'Auftragsbestätigungen, Annahme- und Rückgabeprotokolle). Wandle die Suchfrage in höchstens 8 kurze deutsche Suchwörter um, '
    + 'inklusive naheliegender Synonyme und Schreibweisen (z. B. Kfz/Auto, Police/Versicherung). Keine Sätze. '
    + 'Wähle als folder den passendsten Bereich oder einen leeren Text. Suchfrage: ' + question;
  const answer = await completeAssistant(env, config, {model:config.model, store:false, input:[{role:'user', content:[{type:'input_text', text:prompt}]}],
    text:{format:{type:'json_schema', name:'cloud_search', strict:true, schema:aiSchema}}, max_output_tokens:200}, {timeoutMs:30000});
  need(answer?.status === 'completed', 'KI-Suche unvollständig. Bitte erneut versuchen.', 502);
  const raw = answer.output?.flatMap(item => item.content ?? []).filter(item => item.type === 'output_text').map(item => item.text).join('');
  let value; try { value = JSON.parse(raw); } catch { throw new AppError('Ungültige KI-Antwort.', 502); }
  need(Array.isArray(value?.keywords) && typeof value.folder === 'string', 'Ungültige KI-Antwort.', 502);
  const keywords = tokens([question, ...value.keywords.filter(k => typeof k === 'string')].join(' '));
  const folder = system.has(value.folder) ? value.folder : '';
  const results = await searchCloud(env, synthetic, keywords.join(' '), {any:true});
  if (folder) results.sort((a, b) => Number(b.folderId === folder) - Number(a.folderId === folder));
  return {keywords, folder, results};
}

// Every 15 minutes: read text of new files, index panel PDFs, empty the old trash.
export async function cloudBackground(env, at = Date.now()) {
  const cutoff = new Date(at - CLOUD_LIMITS.trashDays * 86400000).toISOString();
  for (const kind of ['cloud_folders', 'cloud_files']) {
    const roots = (await env.DB.prepare(`SELECT id,synthetic FROM ${kind} WHERE deleted_at IS NOT NULL AND trashed_with=id AND deleted_at<?`).bind(cutoff).all()).results;
    for (const root of roots) await purgeTrashRoot(env, root.id, root.synthetic);
  }
  // Tries that never finished (process ended) count as failed after three starts.
  await env.DB.prepare("UPDATE cloud_files SET text_status='failed' WHERE text_status='pending' AND text_attempts>=3").run();
  const ocrStart = Date.now(); let ocrRuns = 0;
  const ocrAllowed = () => ocrRuns < CLOUD_LIMITS.ocrPerRun && Date.now() - ocrStart < CLOUD_LIMITS.ocrBudgetMs;
  const pending = (await env.DB.prepare(`SELECT id,mime FROM cloud_files WHERE text_status='pending' AND deleted_at IS NULL
    ORDER BY created_at LIMIT 200`).all()).results;
  let documents = 0;
  for (const row of pending) {
    const image = OCR_TYPES.has(row.mime);
    if (image ? !ocrAllowed() : documents >= 20) continue;
    if (!image) documents++;
    // Scanned PDFs without OCR budget left stay pending for the next run.
    if (await indexOwnFile(env, row.id, {ocr:ocrAllowed()}).catch(() => false)) ocrRuns++;
  }
  // Panel PDFs: only live, unrestricted documents. Revoked ones lose their text again.
  const eligible = (await env.DB.prepare(`SELECT d.id,d.name,d.sha256,d.mime,d.storageKey,d.source,d.kind,a.category,
    t.sha256 indexed_sha,t.status indexed_status,t.attempts indexed_attempts ${CATALOG_FROM}
    LEFT JOIN cloud_catalog_text t ON t.document_key=d.id WHERE d.synthetic=0 AND d.aiEligible=1`).all()).results;
  const keep = new Set(eligible.map(row => row.id));
  const stale = (await env.DB.prepare("SELECT document_key FROM cloud_catalog_text").all()).results.filter(row => !keep.has(row.document_key));
  for (const row of stale) await env.DB.batch([
    env.DB.prepare('DELETE FROM cloud_search WHERE doc_key=?').bind(row.document_key),
    env.DB.prepare('DELETE FROM cloud_catalog_text WHERE document_key=?').bind(row.document_key)
  ]);
  let indexed = 0;
  for (const doc of eligible) {
    if (indexed >= 10) break;
    // Photos: only receipts and invoices (Belege/Rechnungen). Car photos have no text worth reading.
    const image = OCR_TYPES.has(doc.mime) && (['belege', 'rechnungen'].includes(autoFolderOf(doc)) ||
      ['mail','whatsapp','accounting'].includes(doc.source));
    if ((doc.mime !== 'application/pdf' && !image) || !doc.storageKey || !doc.sha256) continue;
    // Unreadable files get three tries per version, then stay name-only and stop blocking the queue.
    if (doc.indexed_sha === doc.sha256 && (doc.indexed_status !== 'failed' || doc.indexed_attempts >= 3)) continue;
    if (image && !ocrAllowed()) continue;
    indexed++;
    // A failed try is recorded before OCR starts (success overwrites it), so a killed run still counts.
    let claimed = false;
    const claim = async () => {
      claimed = true;
      await env.DB.prepare(`INSERT INTO cloud_catalog_text(document_key,sha256,status,attempts,at) VALUES(?,?,'failed',1,?)
        ON CONFLICT(document_key) DO UPDATE SET attempts=CASE WHEN sha256=excluded.sha256 AND status='failed' THEN attempts+1 ELSE 1 END,
        sha256=excluded.sha256,status='failed',at=excluded.at`).bind(doc.id, doc.sha256, new Date(at).toISOString()).run();
    };
    let result;
    try {
      const original = await catalogOriginal(env, {id:doc.id, synthetic:0}, {maxBytes:image ? CLOUD_LIMITS.ocrBytes : CLOUD_LIMITS.pdfTextBytes});
      result = original ? await readText(original.bytes, doc.mime, {ocr:ocrAllowed(), claim}) : {text:''};
    } catch { result = {text:null}; }
    if (result.ran) ocrRuns++;
    if (result.deferred) continue;
    if (result.text === null) { if (!claimed) await claim(); continue; }
    const text = result.text;
    await setSearchText(env, doc.id, 0, doc.name, text);
    await env.DB.prepare('INSERT INTO cloud_catalog_text(document_key,sha256,status,at) VALUES(?,?,?,?) ON CONFLICT(document_key) DO UPDATE SET sha256=excluded.sha256,status=excluded.status,attempts=0,at=excluded.at')
      .bind(doc.id, doc.sha256, text ? 'done' : 'none', new Date(at).toISOString()).run();
  }
  return {indexed, ocr:ocrRuns};
}

export async function handleCloud(env, request, isOwner) {
  const url = new URL(request.url), path = url.pathname;
  if (path !== '/api/cloud' && !path.startsWith('/api/cloud/')) return null;
  need(isOwner, 'Nur für den Betreiber vorgesehen.', 403);
  const synthetic = url.searchParams.get('test') === 'true' ? 1 : 0, method = request.method;
  if(path==='/api/cloud/media'&&method==='GET')return json(await mediaPage(env,synthetic,url.searchParams));
  if (path === '/api/cloud/folder' && method === 'GET') {
    const offset = Number(url.searchParams.get('offset') ?? 0);
    need(Number.isSafeInteger(offset) && offset >= 0, 'Ungültige Seite.');
    const fileOffset = Number(url.searchParams.get('fileOffset') ?? 0);
    need(Number.isSafeInteger(fileOffset) && fileOffset >= 0, 'Ungültige Seite.');
    return json(await listFolder(env, url.searchParams.get('id') || ROOT, synthetic, offset, fileOffset,url.searchParams.get('sort')));
  }
  if (path === '/api/cloud/search' && method === 'GET') {
    const q = url.searchParams.get('q') ?? ''; need(q.length <= 200, 'Der Suchbegriff ist zu lang.');
    return json({results:await searchCloud(env, synthetic, q)});
  }
  if (path === '/api/cloud/storage' && method === 'GET') return json(await cloudStorage(env));
  if (path === '/api/cloud/tree' && method === 'GET') return json({folders:await folderTree(env, synthetic)});
  if (path === '/api/cloud/settings') {
    if (method === 'POST') {
      const body = await readJson(request, env);
      need(!synthetic, 'Einstellungen bitte im Livebereich ändern.', 409);
      need(typeof body.aiSearch === 'boolean', 'Bitte KI-Suche ein- oder ausschalten.');
      await env.DB.prepare('UPDATE cloud_settings SET ai_search=?,updated_at=? WHERE id=1').bind(Number(body.aiSearch), now()).run();
    } else need(method === 'GET', 'Nur GET oder POST erlaubt.', 405);
    return json(await aiSettings(env));
  }
  if (path === '/api/cloud/ai-search' && method === 'POST') {
    const body = await readJson(request, env);
    return json(await aiSearch(env, synthetic, body.q));
  }
  if (path === '/api/cloud/folders' && method === 'POST') {
    const body = await readJson(request, env), parentId = String(body.parentId ?? ROOT);
    await requirePlace(env, parentId, synthetic);
    need(await depthOf(env, parentId, synthetic) < CLOUD_LIMITS.folderDepth, 'So tief verschachtelte Ordner sind nicht möglich.', 409);
    const name = cleanName(body.name); await ensureFolderName(env, synthetic, parentId, name);
    const id = randomUUID(), at = now();
    await env.DB.prepare('INSERT INTO cloud_folders(id,synthetic,parent_id,name,created_at,updated_at) VALUES(?,?,?,?,?,?)').bind(id, synthetic, parentId, name, at, at).run();
    return json(folderView(await env.DB.prepare('SELECT * FROM cloud_folders WHERE id=?').bind(id).first()), 201);
  }
  let match = /^\/api\/cloud\/folders\/([a-z0-9-]{1,40})$/.exec(path);
  if (match && method === 'POST') return json(await folderAction(env, match[1], synthetic, await readJson(request, env)));
  match = /^\/api\/cloud\/upload\/([a-z0-9-]{1,40})$/.exec(path);
  if (match && method === 'POST') return json(await uploadFile(env, request, match[1], synthetic), 201);
  match = /^\/api\/cloud\/files\/([a-f0-9-]{36})$/.exec(path);
  if (match && method === 'POST') return json(await fileAction(env, match[1], synthetic, await readJson(request, env)));
  match = /^\/api\/cloud\/file\/([a-f0-9-]{36})$/.exec(path);
  if (match && method === 'GET') {
    const row = await env.DB.prepare('SELECT * FROM cloud_files WHERE id=? AND synthetic=?').bind(match[1], synthetic).first();
    need(row, 'Datei nicht gefunden.', 404);
    const inline = url.searchParams.get('download') !== '1' && PREVIEW.has(row.mime);
    return servePrivateFile(env.BUCKET, request, row, inline ? 'inline' : 'attachment');
  }
  throw new AppError('Unbekannte Cloud-Anfrage.', 404);
}

export async function miraCloudFile(env,input,synthetic){
  const {priorMiraObject,miraObjectLog}=await import('./ai/object-audit.mjs');
  const tool='cloud.file.organize',id=input.fileId;
  if(await priorMiraObject(env,input.requestId,tool,id,synthetic,input))return {ok:true,actionId:input.requestId,alreadyApplied:true};
  const row=await env.DB.prepare('SELECT name,folder_id,updated_at FROM cloud_files WHERE id=? AND synthetic=? AND deleted_at IS NULL').bind(id,Number(synthetic)).first();
  need(row,'Datei nicht gefunden.',404);
  const place=input.folderId??row.folder_id;
  await requirePlace(env,place,Number(synthetic));
  const name=await freeFileName(env,Number(synthetic),place,input.name===undefined?row.name:cleanName(input.name),id);
  const at=new Date(Math.max(Date.now(),Date.parse(row.updated_at)+1)).toISOString();
  const labels=input.tag?JSON.parse((await env.DB.prepare('SELECT labels FROM cloud_file_labels WHERE file_id=?').bind(id).first())?.labels??'[]'):null;
  const next={name,folder_id:place,updated_at:at,...(labels?{labels:[...new Set([...labels,input.tag.trim()])]}:{})};
  const [changed]=await env.DB.batch([
    env.DB.prepare(`UPDATE cloud_files SET name=?,folder_id=?,updated_at=? WHERE id=? AND synthetic=? AND deleted_at IS NULL AND updated_at=?
      AND NOT EXISTS(SELECT 1 FROM cloud_files WHERE synthetic=? AND folder_id=? AND name=? AND id<>? AND deleted_at IS NULL)`)
      .bind(name,place,at,id,Number(synthetic),row.updated_at,Number(synthetic),place,name,id),
    miraObjectLog(env,tool,id,synthetic,input,{...row,...(labels?{labels}:{})},next,at),
    ...(labels?[env.DB.prepare('INSERT INTO cloud_file_labels(file_id,labels) SELECT ?,? WHERE EXISTS(SELECT 1 FROM mira_object_actions WHERE id=?) ON CONFLICT(file_id) DO UPDATE SET labels=excluded.labels').bind(id,JSON.stringify(next.labels),input.requestId)]:[]),
    env.DB.prepare("UPDATE cloud_search SET name=? WHERE doc_key=? AND EXISTS(SELECT 1 FROM mira_object_actions WHERE id=?)").bind(name,'cloud:'+id,input.requestId)
  ]);
  need(changed.meta.changes>0,'Die Datei oder der Zielname wurde inzwischen geändert.',409);
  return {ok:true,actionId:input.requestId,name};
}

export async function undoMiraCloudFile(env,entry){
  const {miraObjectUndone}=await import('./ai/object-audit.mjs');
  const before=JSON.parse(entry.before_state),after=JSON.parse(entry.after_state),at=now();
  await requirePlace(env,before.folder_id,entry.synthetic);
  const [changed]=await env.DB.batch([
    env.DB.prepare(`UPDATE cloud_files SET name=?,folder_id=?,updated_at=? WHERE id=? AND synthetic=? AND deleted_at IS NULL
      AND updated_at=? AND name=? AND folder_id=?
      AND NOT EXISTS(SELECT 1 FROM cloud_files WHERE synthetic=? AND folder_id=? AND name=? AND id<>? AND deleted_at IS NULL)`)
      .bind(before.name,before.folder_id,at,entry.target,entry.synthetic,after.updated_at,after.name,after.folder_id,
        entry.synthetic,before.folder_id,before.name,entry.target),
    miraObjectUndone(env,entry.id,at),
    ...(before.labels?[env.DB.prepare('UPDATE cloud_file_labels SET labels=? WHERE file_id=? AND EXISTS(SELECT 1 FROM mira_object_actions WHERE id=? AND undone_at=?)').bind(JSON.stringify(before.labels),entry.target,entry.id,at)]:[]),
    env.DB.prepare("UPDATE cloud_search SET name=? WHERE doc_key=? AND EXISTS(SELECT 1 FROM mira_object_actions WHERE id=? AND undone_at=?)")
      .bind(before.name,'cloud:'+entry.target,entry.id,at)
  ]);
  need(changed.meta.changes>0,'Datei oder ursprünglicher Ordner wurden zwischenzeitlich geändert.',409);
  return {ok:true};
}
