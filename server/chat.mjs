import {phoneKey,emailKey} from '../src/customers.mjs';
import {stripCustomerPhoto} from './kundenfoto-metadaten.mjs';
import {suggestConversationReply} from './compose-ai.mjs';
import {communicationOrder,communicationPreferences,conversationStateSchema,setConversationDone} from './communication-preferences.mjs';
// Kundenchat: direkte Nachrichten zwischen Kunde und Betreiber mit Bildern, Videos und PDFs.
// Ein Chat gehört genau zu einem Auftrag. Kunden erreichen ihn über einen persönlichen Link
// und ihr dauerhaftes Passwortkonto; der Betreiber im Panel.
// Nachrichten werden nie verändert oder gelöscht. Dateien liegen privat im vorhandenen
// Speicher und stehen in der Tabelle assets, damit die tägliche Sicherung sie erfasst.
import {mediaBody,mediaExtension,validateDocument,MEDIA_BYTES} from './media-upload.mjs';
import {serveCleanImage} from './private-file.mjs';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {AppError,need} from '../src/domain.mjs';
import {COMPANY} from '../src/company.mjs';
import {configuration,getOrder,init,protect,setting,unprotect} from '../src/worker.mjs';
import {digest,customerAccountAccess,limited} from './auth.mjs';
import {recordOperationIssue,assertRecordOperation,assertCurrentRecordOperation} from '../src/record-compat.mjs';
import {isTrashedOrder} from '../src/order-trash.mjs';
import {notifyOwner} from './push.mjs';
import {whatsappUnreadCount} from './whatsapp.mjs';

export const CHAT_LIMITS=Object.freeze({text:4000,filesPerMessage:10,fileBytes:MEDIA_BYTES,pendingFiles:20,filesPerThread:1000,history:1000,waitSeconds:25});
const LINK_DAYS=365,UNSENT_HOURS=24;
const LIMIT_SQL="SELECT COALESCE(SUM(CASE WHEN sender=? AND message_id IS NULL AND created_at>? THEN 1 ELSE 0 END),0) AS pending,(SELECT COUNT(*) FROM chat_attachments WHERE thread_id=?) AS total FROM chat_attachments WHERE thread_id=?";
const OWNER_NOTIFY_PAUSE=10*60000,CUSTOMER_NOTIFY_PAUSE=30*60000,PRESENCE=60000;
const NOTIFY_LEASE=60000,NOTIFY_REPLAY_WINDOW=23*3600000;
const NOTIFY_HISTORY=14*86400000;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN=/^[a-f0-9]{64}$/;
const MIME={'image/jpeg':'Bild','image/png':'Bild','image/webp':'Bild','application/pdf':'PDF','video/mp4':'Video','video/quicktime':'Video'};
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const iso=ms=>new Date(ms).toISOString();
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function chatSchema(env){
  await conversationStateSchema(env);
  await init(env);
  await env.DB.batch([
    `CREATE TABLE IF NOT EXISTS chat_threads(id TEXT PRIMARY KEY,order_id TEXT UNIQUE NOT NULL,token_hash TEXT UNIQUE,token_sealed TEXT,token_expires_at TEXT,closed INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,last_at TEXT NOT NULL,owner_read_id INTEGER NOT NULL DEFAULT 0,customer_read_id INTEGER NOT NULL DEFAULT 0,owner_seen_at INTEGER NOT NULL DEFAULT 0,customer_seen_at INTEGER NOT NULL DEFAULT 0,owner_notified_id INTEGER NOT NULL DEFAULT 0,customer_notified_id INTEGER NOT NULL DEFAULT 0,owner_notified_at INTEGER NOT NULL DEFAULT 0,customer_notified_at INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS chat_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,thread_id TEXT NOT NULL,sender TEXT NOT NULL CHECK(sender IN ('owner','customer')),body TEXT NOT NULL,client_id TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(thread_id,client_id))`,
    'CREATE INDEX IF NOT EXISTS chat_messages_thread ON chat_messages(thread_id,id)',
    'CREATE TABLE IF NOT EXISTS chat_attachments(asset_id TEXT PRIMARY KEY,thread_id TEXT NOT NULL,sender TEXT NOT NULL,name TEXT NOT NULL,message_id INTEGER,created_at TEXT NOT NULL)',
    'CREATE INDEX IF NOT EXISTS chat_attachments_message ON chat_attachments(thread_id,message_id)',
    // A claim is not provider acceptance. Keep the exact encrypted payload for safe retries.
    "CREATE TABLE IF NOT EXISTS chat_notifications(thread_id TEXT NOT NULL,side TEXT NOT NULL CHECK(side IN ('owner','customer')),message_id INTEGER NOT NULL,state TEXT NOT NULL,first_attempt_at INTEGER NOT NULL,attempted_at INTEGER NOT NULL,payload_sealed TEXT NOT NULL,provider_id TEXT,uncertain INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(thread_id,side))",
    "CREATE TRIGGER IF NOT EXISTS no_chat_message_delete BEFORE DELETE ON chat_messages BEGIN SELECT RAISE(ABORT,'Chatnachrichten werden nicht gelöscht'); END",
    "CREATE TRIGGER IF NOT EXISTS no_chat_message_update BEFORE UPDATE ON chat_messages BEGIN SELECT RAISE(ABORT,'Chatnachrichten werden nicht verändert'); END",
    "CREATE TRIGGER IF NOT EXISTS no_chat_attachment_delete BEFORE DELETE ON chat_attachments WHEN OLD.message_id>0 BEGIN SELECT RAISE(ABORT,'Gesendete Chatdateien werden nicht gelöscht'); END"
  ].map(query=>env.DB.prepare(query)));
  // Ein vom Betreiber gesperrter Kundenlink darf das Kundenportal nicht wieder öffnen.
  const columns=(await env.DB.prepare('PRAGMA table_info(chat_threads)').all()).results.map(c=>c.name);
  // Bestehende Chats ohne gültigen Link gelten einmalig als gesperrt: Ein früher widerrufener Link
  // ist nicht von einem nie erstellten zu unterscheiden. „Kundenlink erstellen“ gibt ihn wieder frei.
  if(!columns.includes('link_revoked'))await env.DB.batch([env.DB.prepare('ALTER TABLE chat_threads ADD COLUMN link_revoked INTEGER NOT NULL DEFAULT 0'),env.DB.prepare('UPDATE chat_threads SET link_revoked=1 WHERE token_hash IS NULL')]);
  // Default zero preserves never-invited historical threads. New explicit replies persist
  // their access intent in the same transaction as the message, before background work.
  if(!columns.includes('reply_access_requested'))await env.DB.prepare('ALTER TABLE chat_threads ADD COLUMN reply_access_requested INTEGER NOT NULL DEFAULT 0').run();
}

// Customer paths that the application lets through for signed-in customers.
export const CUSTOMER_CHAT_PREFIXES=['/chat/','/api/kundenchat/'];

// --- Live updates: requests wait up to 25 seconds for a new message or read receipt. ---
const waiters=new Map();let waiting=0;
function wake(threadId){const set=waiters.get(threadId);if(!set)return;waiters.delete(threadId);for(const done of set)done();}
function waitFor(threadId,ms){
  if(ms<=0||waiting>=200||(waiters.get(threadId)?.size??0)>=20)return Promise.resolve();
  waiting++;
  return new Promise(resolve=>{
    let set=waiters.get(threadId);if(!set){set=new Set();waiters.set(threadId,set);}
    const done=()=>{clearTimeout(timer);set.delete(done);if(!set.size&&waiters.get(threadId)===set)waiters.delete(threadId);waiting--;resolve();};
    const timer=setTimeout(done,ms);timer.unref?.();set.add(done);
  });
}

// Email hints run after the answer to the sender; tests and shutdown can wait for them.
const inflight=new Set();
export async function chatNotificationsSettled(){await Promise.allSettled([...inflight]);}
function ownerPush(env,order,threadId){
  if(order.synthetic)return;
  const task=notifyOwner(env,'chat',{threadId}).catch(()=>({sent:0,failed:0,removed:0}));inflight.add(task);task.finally(()=>inflight.delete(task));
}

// --- Reading ---
async function threadById(env,id){need(UUID.test(id??''),'Chat nicht gefunden.',404);const row=await env.DB.prepare('SELECT * FROM chat_threads WHERE id=?').bind(id).first();need(row,'Chat nicht gefunden.',404);return row;}
async function threadByToken(env,token){
  need(TOKEN.test(token??''),'Chatlink ungültig.',404);
  const row=await env.DB.prepare('SELECT * FROM chat_threads WHERE token_hash=?').bind(digest(token)).first();
  need(row&&row.token_expires_at&&Date.parse(row.token_expires_at)>Date.now(),'Dieser Chatlink ist ungültig oder abgelaufen. Bitte White Gloss um einen neuen Link bitten.',404);
  return row;
}
async function latestId(env,threadId,sender=null){const row=await env.DB.prepare('SELECT COALESCE(MAX(id),0) AS id FROM chat_messages WHERE thread_id=?'+(sender?' AND sender=?':'')).bind(...(sender?[threadId,sender]:[threadId])).first();return Number(row.id);}

async function messagesAfter(env,threadId,after,fileUrl,only=null){
  const rows=(only===null?(await env.DB.prepare('SELECT id,sender,body,client_id,created_at FROM chat_messages WHERE thread_id=? AND id>? ORDER BY id DESC LIMIT ?').bind(threadId,after,CHAT_LIMITS.history).all()):(await env.DB.prepare('SELECT id,sender,body,client_id,created_at FROM chat_messages WHERE thread_id=? AND id=?').bind(threadId,only).all())).results.reverse();
  if(!rows.length)return [];
  const files=(await env.DB.prepare('SELECT c.asset_id,c.message_id,c.name,a.mime,a.size FROM chat_attachments c JOIN assets a ON a.id=c.asset_id WHERE c.thread_id=? AND c.message_id BETWEEN ? AND ? ORDER BY c.created_at,c.asset_id').bind(threadId,rows[0].id,rows[rows.length-1].id).all()).results;
  const byMessage=new Map();for(const file of files){const list=byMessage.get(file.message_id)??[];list.push({id:file.asset_id,name:file.name,mime:file.mime,size:Number(file.size),url:fileUrl(file.asset_id)});byMessage.set(file.message_id,list);}
  return rows.map(row=>({id:Number(row.id),clientId:row.client_id,sender:row.sender,text:row.body,at:row.created_at,files:byMessage.get(row.id)??[]}));
}

function orderSummary(order){return {orderId:order.id,wg:order.wg,name:order.source?.name??'',vehicle:[order.source?.vehicle,order.source?.plate].filter(Boolean).join(' · '),synthetic:order.synthetic===true};}

async function linkInfo(env,thread){
  const active=Boolean(thread.token_hash&&thread.token_expires_at&&Date.parse(thread.token_expires_at)>Date.now());
  if(!active)return {active:false,url:null,expiresAt:null};
  const token=await unprotect(env,thread.token_sealed);return {active:true,url:env.PANEL_ORIGIN+'/chat/'+token,expiresAt:thread.token_expires_at};
}

// Read receipts: a client confirms what it has received by asking for messages "after" that id.
// A request that was abandoned (closed tab, lost connection) therefore never marks new messages as read.
async function acknowledge(env,thread,side,after,now){
  const newest=await latestId(env,thread.id),upto=Math.min(after,newest),before=Number(thread[side+'_read_id']);
  await env.DB.prepare(`UPDATE chat_threads SET ${side}_read_id=MAX(${side}_read_id,?),${side}_seen_at=? WHERE id=?`).bind(upto,now,thread.id).run();
  if(upto>before)wake(thread.id);
}

async function conversation(env,threadId,side,{after,seen,wait,preview,fileUrl,now}){
  let thread=await threadById(env,threadId);
  if(!preview){await acknowledge(env,thread,side,after,now);thread=await threadById(env,threadId);}
  let messages=await messagesAfter(env,thread.id,after,fileUrl);
  const otherRead=t=>Number(side==='owner'?t.customer_read_id:t.owner_read_id);
  if(!messages.length&&wait>0&&otherRead(thread)===seen){
    await waitFor(thread.id,Math.min(wait,CHAT_LIMITS.waitSeconds)*1000);
    thread=await threadById(env,threadId);messages=await messagesAfter(env,thread.id,after,fileUrl);
  }
  return {thread,messages,read:{owner:Number(thread.owner_read_id),customer:Number(thread.customer_read_id)}};
}

function viewParams(url){
  const after=Number(url.searchParams.get('after')??0),seen=Number(url.searchParams.get('seen')??-1),wait=Number(url.searchParams.get('wait')??0);
  return {after:Number.isSafeInteger(after)&&after>=0?after:0,seen:Number.isSafeInteger(seen)?seen:-1,wait:Number.isFinite(wait)&&wait>0?wait:0};
}

// --- Writing ---
function sameOrigin(env,request){need(request.headers.get('origin')===env.PANEL_ORIGIN,'Ungültiger Ursprung.',403);}
async function readJSON(env,request,max=20000){
  sameOrigin(env,request);need(request.headers.get('content-type')?.startsWith('application/json'),'JSON-Eingabe erforderlich.',415);
  const raw=await request.text();need(raw.length<=max,'Anfrage zu groß.',413);
  try{const value=JSON.parse(raw);need(value&&typeof value==='object'&&!Array.isArray(value),'Ungültige Eingabe.');return value;}catch(error){if(error instanceof AppError)throw error;throw new AppError('Ungültige Eingabe.');}
}
function fileName(value,mime){
  const ending={'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','application/pdf':'.pdf','video/mp4':'.mp4','video/quicktime':'.mov'}[mime];
  let name=String(value??'').split(/[\\/]/).pop().normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,120);
  name=name.replace(/^\.+/,'').trim();
  if(!name)name=ending?MIME[mime]+ending:'Datei.'+mediaExtension(mime);
  return name;
}
function contentMatches(bytes,mime){
  const ascii=(start,end)=>Buffer.from(bytes.subarray(start,end)).toString('latin1');
  if(mime==='image/jpeg')return bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
  if(mime==='image/png')return ascii(0,8)==='\x89PNG\r\n\x1a\n';
  if(mime==='image/webp')return ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP';
  if(mime==='application/pdf')return ascii(0,5)==='%PDF-';
  return ascii(4,8)==='ftyp';
}

async function storeFile(env,thread,sender,request,now){
  const order=await getOrder(env,thread.order_id);assertRecordOperation(order,'chat');
  sameOrigin(env,request);need(env.BUCKET,'Geschützter Dateispeicher ist nicht gebunden.',503);
  need(!thread.closed,'Dieser Chat ist beendet. Es können keine Dateien mehr gesendet werden.',409);
  const mime=(request.headers.get('content-type')??'').split(';')[0].trim().toLowerCase();
  need(Object.hasOwn(MIME,mime)||mediaExtension(mime),'Bitte ein Foto, Video, PDF, Word-, Excel- oder Textdokument auswählen.',415);
  need(Number(request.headers.get('content-length')??0)<=CHAT_LIMITS.fileBytes,'Eine Datei darf höchstens 100 MB groß sein.',413);
  if(sender==='customer')need(!await limited(env,'chat-file:'+thread.id,now,80),'Zu viele Dateien in kurzer Zeit. Bitte später erneut versuchen.',429);
  const counts=await env.DB.prepare(LIMIT_SQL).bind(sender,iso(now-UNSENT_HOURS*3600000),thread.id,thread.id).first();
  need(Number(counts.pending??0)<CHAT_LIMITS.pendingFiles,'Zu viele vorbereitete Dateien. Bitte zuerst senden.',409);
  need(Number(counts.total??0)<CHAT_LIMITS.filesPerThread,'Für diesen Chat ist die Dateigrenze erreicht.',409);
  let bytes=await mediaBody(request);
  if(mime.startsWith('image/'))need(bytes.byteLength>50&&contentMatches(bytes,mime),'Dateiinhalt passt nicht zum Dateityp.',415);
  else validateDocument(bytes,mime);
  // Entscheidung Lars 22.12.2026: Fotos ohne EXIF (GPS, Kamera, Zeit) speichern. Videos und PDFs bleiben unverändert.
  if(mime.startsWith('image/'))bytes=stripCustomerPhoto(bytes,mime);
  const id=randomUUID(),at=iso(now),name=fileName(new URL(request.url).searchParams.get('name'),mime);
  await env.BUCKET.put(id,bytes,{httpMetadata:{contentType:mime}});
  try{
    assertCurrentRecordOperation(env,order,'chat');
    // The limits are checked again inside the transaction, so parallel uploads cannot exceed them.
    const [stored]=await env.DB.batch([
      env.DB.prepare(`INSERT INTO assets(id,order_id,kind,mime,hash,size,created_at) SELECT ?,?,?,?,?,?,? WHERE (SELECT pending<? AND total<? FROM (${LIMIT_SQL})) AND EXISTS(SELECT 1 FROM chat_threads WHERE id=? AND closed=0)`).bind(id,thread.order_id,'chat',mime,sha256(bytes),bytes.byteLength,at,CHAT_LIMITS.pendingFiles,CHAT_LIMITS.filesPerThread,sender,iso(now-UNSENT_HOURS*3600000),thread.id,thread.id,thread.id),
      env.DB.prepare('INSERT INTO chat_attachments(asset_id,thread_id,sender,name,message_id,created_at) SELECT ?,?,?,?,NULL,? WHERE EXISTS(SELECT 1 FROM assets WHERE id=?)').bind(id,thread.id,sender,name,at,id)
    ]);
    need(stored.meta.changes===1,(await threadById(env,thread.id)).closed?'Dieser Chat ist beendet. Es können keine Dateien mehr gesendet werden.':'Zu viele vorbereitete Dateien. Bitte zuerst senden.',409);
  }catch(error){await env.BUCKET.delete(id);throw error;}
  return {id,name,mime,size:bytes.byteLength};
}

async function postMessage(env,thread,sender,request,now,fileUrl,notify=true){
  return storeMessage(env,thread,sender,await readJSON(env,request),now,fileUrl,notify);
}
export async function sendMiraPortal(env,input){
  const order=await getOrder(env,input.orderId);assertRecordOperation(order,'chat');
  need(!order.synthetic,'Echte Kundennachrichten sind im Testbereich gesperrt.',409);
  const now=Date.now(),thread=await threadForOrder(env,order.id,now);
  need(!thread.closed&&!thread.link_revoked,'Dieser Kundenchat ist geschlossen.',409);
  const result=await storeMessage(env,thread,'owner',{text:input.text,clientId:input.requestId},now,id=>'/api/chats/t/'+thread.id+'/file/'+id,true);
  return {ok:true,reply:'Nachricht im Kundenportal gespeichert.',duplicate:'duplicate' in result&&result.duplicate};
}
async function storeMessage(env,thread,sender,input,now,fileUrl,notify){
  const order=await getOrder(env,thread.order_id);assertRecordOperation(order,'chat');
  need(!thread.closed,'Dieser Chat ist beendet. Bitte telefonisch oder per E-Mail Kontakt aufnehmen.',409);
  const text=String(input.text??'').replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').trim();
  need(text.length<=CHAT_LIMITS.text,'Eine Nachricht darf höchstens 4000 Zeichen lang sein.');
  const files=[...new Set(Array.isArray(input.files)?input.files:[])];
  need(files.length<=CHAT_LIMITS.filesPerMessage&&files.every(id=>typeof id==='string'&&UUID.test(id)),'Höchstens 10 Dateien pro Nachricht.');
  need(text||files.length,'Die Nachricht ist leer.');
  const clientId=typeof input.clientId==='string'&&/^[A-Za-z0-9-]{8,64}$/.test(input.clientId)?input.clientId:randomUUID();
  const replay=async row=>{
    const message=(await messagesAfter(env,thread.id,0,fileUrl,Number(row.id)))[0];
    need(message.sender===sender&&message.text===text&&JSON.stringify(message.files.map(file=>file.id).sort())===JSON.stringify([...files].sort()),'Diese Nachricht wurde mit anderen Angaben bereits gesendet. Bitte die neue Nachricht erneut senden.',409);
    return {message,duplicate:true,...(sender==='owner'?{notificationStatus:await customerNotificationStatus(env,order,await threadById(env,thread.id))}:{})};
  };
  const existing=await env.DB.prepare('SELECT id FROM chat_messages WHERE thread_id=? AND client_id=?').bind(thread.id,clientId).first();
  if(existing)return replay(existing);
  if(sender==='customer')need(!await limited(env,'chat-message:'+thread.id,now,120),'Zu viele Nachrichten in kurzer Zeit. Bitte später erneut versuchen.',429);
  if(files.length){
    const owned=await env.DB.prepare(`SELECT COUNT(*) AS n FROM chat_attachments WHERE thread_id=? AND sender=? AND message_id IS NULL AND asset_id IN (${files.map(()=>'?').join(',')})`).bind(thread.id,sender,...files).first();
    need(Number(owned.n)===files.length,'Eine Datei gehört nicht zu diesem Chat oder wurde bereits gesendet.',409);
  }
  const at=iso(now),column=sender==='owner'?'owner':'customer';
  const created='(SELECT id FROM chat_messages WHERE thread_id=? AND client_id=?)';
  // The message is written only if every file is still unsent at that moment, inside the same
  // transaction, so two parallel sends can never both claim (or silently lose) the same file.
  const list=files.map(()=>'?').join(','),unsent=`(SELECT COUNT(*) FROM chat_attachments WHERE thread_id=? AND sender=? AND message_id IS NULL AND asset_id IN (${list||"''"}))`;
  let inserted;
  try{
    [inserted]=await env.DB.batch([
      env.DB.prepare(`INSERT INTO chat_messages(thread_id,sender,body,client_id,created_at) SELECT ?,?,?,?,? WHERE ${unsent}=? AND EXISTS(SELECT 1 FROM chat_threads WHERE id=? AND closed=0)`).bind(thread.id,sender,text,clientId,at,thread.id,sender,...files,files.length,thread.id),
      ...(files.length?[env.DB.prepare(`UPDATE chat_attachments SET message_id=${created} WHERE thread_id=? AND sender=? AND message_id IS NULL AND asset_id IN (${list}) AND EXISTS${created}`).bind(thread.id,clientId,thread.id,sender,...files,thread.id,clientId)]:[]),
      env.DB.prepare(`UPDATE chat_threads SET last_at=?,${column}_read_id=${created},${column}_seen_at=?${sender==='owner'?',reply_access_requested=CASE WHEN link_revoked=0 THEN 1 ELSE reply_access_requested END':''} WHERE id=? AND EXISTS${created}`).bind(at,thread.id,clientId,now,thread.id,thread.id,clientId)
    ]);
  }catch(error){
    const again=await env.DB.prepare('SELECT id FROM chat_messages WHERE thread_id=? AND client_id=?').bind(thread.id,clientId).first();
    if(!again)throw error;
    return replay(again);
  }
  if(!inserted.meta.changes){
    const again=await env.DB.prepare('SELECT id FROM chat_messages WHERE thread_id=? AND client_id=?').bind(thread.id,clientId).first();
    need(again||!(await threadById(env,thread.id)).closed,'Dieser Chat ist beendet. Bitte telefonisch oder per E-Mail Kontakt aufnehmen.',409);
    need(again,'Eine Datei gehört nicht zu diesem Chat oder wurde bereits gesendet.',409);
    return replay(again);
  }
  const row=await env.DB.prepare('SELECT id FROM chat_messages WHERE thread_id=? AND client_id=?').bind(thread.id,clientId).first();
  wake(thread.id);
  const message=(await messagesAfter(env,thread.id,0,fileUrl,Number(row.id)))[0];
  if(sender==='customer')ownerPush(env,order,thread.id);
  if(notify){const task=notifyThread(env,thread.id,Date.now()).catch(error=>setting(env,'chatNotifyError',String(error?.message??error)).catch(()=>{}));inflight.add(task);task.finally(()=>inflight.delete(task));}
  return {message,...(sender==='owner'?{notificationStatus:await customerNotificationStatus(env,order,await threadById(env,thread.id))}:{})};
}

// Serves one chat file from disk without loading it completely into memory. Videos support byte
// ranges because mobile Safari plays MP4 only that way. PDFs are downloaded, never shown inline.
async function serveFile(env,thread,assetId,request,customer){
  need(UUID.test(assetId??''),'Datei nicht gefunden.',404);
  const row=await env.DB.prepare('SELECT c.sender,c.name,c.message_id,a.mime,a.size FROM chat_attachments c JOIN assets a ON a.id=c.asset_id WHERE c.asset_id=? AND c.thread_id=?').bind(assetId,thread.id).first();
  need(row&&Number(row.message_id??0)>=0&&(!customer||Number(row.message_id)>0||row.sender==='customer'),'Datei nicht gefunden.',404);
  // B-5: Fotos ohne Standort- und Kameradaten, auch Altbestand.
  return serveCleanImage(env.BUCKET,request,{...row,id:assetId},/^(?:video|image)\//.test(row.mime)?'inline':'attachment');
}

// --- Customer link and email ---
async function createLink(env,thread,renew,now){
  if(!renew){const info=await linkInfo(env,thread);if(info.active)return info;}
  const token=randomBytes(32).toString('hex');
  await env.DB.prepare('UPDATE chat_threads SET token_hash=?,token_sealed=?,token_expires_at=?,link_revoked=0 WHERE id=?').bind(digest(token),await protect(env,token),iso(now+LINK_DAYS*86400000),thread.id).run();
  return linkInfo(env,await threadById(env,thread.id));
}

// Automatic availability must never undo an explicit revocation, including a concurrent one.
async function ensureCustomerLink(env,thread,now){
  if(thread.link_revoked)return null;
  if(!thread.token_hash||Date.parse(thread.token_expires_at??'')<=now){
    const token=randomBytes(32).toString('hex'),sealed=await protect(env,token);
    await env.DB.prepare('UPDATE chat_threads SET token_hash=?,token_sealed=?,token_expires_at=? WHERE id=? AND link_revoked=0 AND (token_hash IS NULL OR token_expires_at<=?)').bind(digest(token),sealed,iso(now+LINK_DAYS*86400000),thread.id,iso(now)).run();
  }
  const current=await threadById(env,thread.id);
  return current.link_revoked?null:linkInfo(env,current);
}

// Read-only summaries must not create a thread, issue a link or acknowledge messages.
export async function orderChatSummary(env,order,side='owner'){
  const thread=await env.DB.prepare('SELECT * FROM chat_threads WHERE order_id=?').bind(order.id).first();
  const other=side==='owner'?'customer':'owner';
  const unread=thread?await env.DB.prepare('SELECT COUNT(*) AS n FROM chat_messages WHERE thread_id=? AND sender=? AND id>?').bind(thread.id,other,Number(thread[side+'_read_id'])).first():null;
  const last=thread?await env.DB.prepare('SELECT substr(body,1,160) AS text,created_at AS at,sender FROM chat_messages WHERE thread_id=? ORDER BY id DESC LIMIT 1').bind(thread.id).first():null;
  const hidden=side==='customer'&&thread?.link_revoked;
  return {threadId:thread?.id??null,unread:hidden?0:Number(unread?.n??0),last:!hidden&&last?{...last,text:last.text||'Anhang'}:null,closed:Boolean(thread?.closed),accessRevoked:Boolean(thread?.link_revoked),...(side==='owner'?{customerEmail:emailPattern.test(order.source?.email??''),notification:await customerNotificationStatus(env,order,thread)}:{})};
}

async function customerNotificationStatus(env,order,thread,now=Date.now()){
  const status=(ready,state,message)=>({ready,state,message});
  if(recordOperationIssue(order,'send'))return status(false,'restricted','Kundenkommunikation ist für diese Akte gesperrt.');
  if(order.synthetic)return status(false,'test','Testbereich: Es werden keine Kunden-E-Mails versendet.');
  if(!customerMailAllowed(order))return status(false,'no_email','Keine gültige Kunden-E-Mail hinterlegt. Nachrichten bleiben im Chat gespeichert.');
  if(thread?.link_revoked)return status(false,'revoked','Kundenzugang gesperrt. Nachrichten bleiben gespeichert; zum Antworten muss der Zugang ausdrücklich wieder freigegeben werden.');
  if(thread?.closed)return status(false,'closed','Der Chat ist beendet. Zum Antworten zuerst wieder öffnen.');
  const config=await configuration(env,['resendKey']);
  if(!config.resendKey||!config.emailVerified||!config.sendApproved||!config.sender)return status(false,'not_configured','E-Mail-Hinweise sind nicht freigegeben. Nachrichten bleiben im Kundenchat gespeichert. Bitte die E-Mail-Einstellungen prüfen.');
  if(thread&&!thread.reply_access_requested&&(!thread.token_hash||!(Date.parse(thread.token_expires_at??'')>now)))return status(false,'not_configured','Für diesen bisherigen Chat ist noch kein aktiver Kundenzugang eingerichtet. Eine neue Antwort richtet ihn ein; bisher ist kein E-Mail-Hinweis vorgesehen.');
  const latest=thread?await latestId(env,thread.id,'owner'):0;
  if(!latest)return status(true,'ready','Nachrichten erscheinen im Kundenbereich. Bei Abwesenheit wird der Kunde per E-Mail auf neue Nachrichten hingewiesen.');
  if(Number(thread.customer_read_id)>=latest)return status(true,'read','Der Kunde hat die Nachricht im Chat gelesen.');
  const notice=await env.DB.prepare("SELECT state,message_id,first_attempt_at FROM chat_notifications WHERE thread_id=? AND side='customer'").bind(thread.id).first();
  if(notice?.state==='accepted'&&Number(notice.message_id)>=latest)return status(true,'accepted','Nachricht gespeichert. E-Mail-Hinweis vom Versanddienst angenommen; Zustellung noch nicht bestätigt.');
  if(notice&&notice.state!=='accepted'){
    if(notice.state==='blocked')return status(false,'uncertain','Nachricht gespeichert. Der frühere E-Mail-Hinweis wurde nach einer Änderung des Kundenzugangs angehalten. Eine neue Nachricht kann einen neuen Hinweis mit aktuellem Zugang auslösen.');
    if(notice.state==='uncertain'||notice.state==='sending'&&Number(notice.first_attempt_at)<now-NOTIFY_REPLAY_WINDOW)return status(false,'uncertain',Number(notice.first_attempt_at)<=now-NOTIFY_REPLAY_WINDOW?'Nachricht gespeichert. Der frühere E-Mail-Versand bleibt unbestätigt und wird nicht wiederholt. Bitte den Versanddienst prüfen; eine neue Nachricht kann einen eigenen E-Mail-Hinweis auslösen.':'Nachricht gespeichert. E-Mail-Versand ist unbestätigt; der Hintergrunddienst versucht eine sichere Wiederholung. Keine Zustellung bestätigt.');
    if(notice.state==='failed')return status(true,'failed',Number(notice.first_attempt_at)<=now-NOTIFY_HISTORY||Date.parse(thread.last_at)<=now-NOTIFY_HISTORY?'Nachricht gespeichert. Die automatische Wiederholung des E-Mail-Hinweises ist beendet; eine neue Nachricht kann einen eigenen Hinweis auslösen.':'Nachricht gespeichert. E-Mail-Hinweis fehlgeschlagen; der Hintergrunddienst versucht den Versand erneut.');
  }
  if(Number(thread.customer_seen_at)>=now-PRESENCE)return status(true,'present','Nachricht gespeichert. Der Kunde war gerade im Chat; ein zusätzlicher E-Mail-Hinweis ist vorerst nicht nötig.');
  return status(true,'queued','Nachricht gespeichert. E-Mail-Hinweis vorgesehen; mehrere Nachrichten werden zusammengefasst. Zustellung noch nicht bestätigt.');
}

// --- Kundenportal ---
async function threadForOrder(env,orderId,now){
  await env.DB.prepare('INSERT OR IGNORE INTO chat_threads(id,order_id,created_at,last_at) VALUES(?,?,?,?)').bind(randomUUID(),orderId,iso(now),iso(now)).run();
  return env.DB.prepare('SELECT * FROM chat_threads WHERE order_id=?').bind(orderId).first();
}
// Der angemeldete Kunde erhält den Chat seines Auftrags. Ein gesperrter Link bleibt gesperrt.
export async function portalChat(env,orderId,now=Date.now()){
  const order=await getOrder(env,orderId);assertRecordOperation(order,'chat');
  const thread=await threadForOrder(env,orderId,now);
  if(thread.link_revoked)return {available:false,message:'Der Chat ist für diesen Auftrag derzeit nicht freigeschaltet. Bitte ruf uns an oder schreibe eine E-Mail.'};
  const link=await ensureCustomerLink(env,thread,now);
  if(!link?.active)return {available:false,message:'Der Chat ist für diesen Auftrag derzeit nicht freigeschaltet. Bitte ruf uns an oder schreibe eine E-Mail.'};
  const unread=await env.DB.prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE thread_id=? AND sender='owner' AND id>?").bind(thread.id,thread.customer_read_id).first();
  return {available:true,closed:Boolean(thread.closed),base:'/api/kundenchat/'+link.url.split('/').pop(),url:link.url,unread:Number(unread.n)};
}
// Hinweis aus dem Kundenportal (Zusatzleistung, Terminwunsch) als Kundennachricht im Chat,
// damit der Betreiber ihn im Posteingang sieht und wie gewohnt benachrichtigt wird.
export async function portalNotice(env,orderId,text,now=Date.now()){
  const order=await getOrder(env,orderId);assertRecordOperation(order,'chat');
  const thread=await threadForOrder(env,orderId,now);if(thread.closed)return false;
  const at=iso(now),clientId='portal-'+randomUUID(),body=String(text).slice(0,CHAT_LIMITS.text);
  const [inserted]=await env.DB.batch([
    env.DB.prepare("INSERT INTO chat_messages(thread_id,sender,body,client_id,created_at) SELECT ?,'customer',?,?,? WHERE EXISTS(SELECT 1 FROM chat_threads WHERE id=? AND closed=0)").bind(thread.id,body,clientId,at,thread.id),
    // Nur der Zeitpunkt: Der Kunde hat ungelesene Betreibernachrichten damit nicht gesehen.
    env.DB.prepare('UPDATE chat_threads SET last_at=? WHERE id=? AND EXISTS(SELECT 1 FROM chat_messages WHERE thread_id=? AND client_id=?)').bind(at,thread.id,thread.id,clientId)
  ]);
  if(!inserted.meta.changes)return false;
  wake(thread.id);ownerPush(env,order,thread.id);
  const task=notifyThread(env,thread.id,Date.now()).catch(error=>setting(env,'chatNotifyError',String(error?.message??error)).catch(()=>{}));inflight.add(task);task.finally(()=>inflight.delete(task));
  return true;
}

async function sendMail(config,{to,subject,text,key,beforeSend,from=config.sender}){
  if(beforeSend)beforeSend();
  const response=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+config.resendKey,'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify({from,to:[to],reply_to:COMPANY.email,subject,text})});
  const result=await response.json().catch(()=>null);
  if(!response.ok||typeof result?.id!=='string'){
    // Only an explicit rejection is safe to retry beyond the provider's idempotency window.
    throw Object.assign(new AppError('E-Mail-Versand wurde nicht bestätigt.',502),{providerRejected:[400,401,403,404,405,413,415,422].includes(response.status)});
  }
  return result.id;
}
const signature='\n\n'+COMPANY.name+' · '+COMPANY.owner+'\n'+COMPANY.street+', '+COMPANY.city+'\nTelefon '+COMPANY.phone+' · '+COMPANY.email;

function customerMailAllowed(order){return order&&!order.synthetic&&emailPattern.test(order.source?.email??'');}
function assertCurrentCustomerRecipient(env,order){
  assertCurrentRecordOperation(env,order,'send');
  const current=env.DB.sql.prepare('SELECT data FROM orders WHERE id=?').get(order.id);
  const email=value=>String(value??'').trim().toLowerCase();
  need(current&&email(JSON.parse(current.data).source?.email)===email(order.source?.email),'Kunden-E-Mail wurde geändert. Der Versand an die bisherige Adresse wurde gestoppt. Bitte die aktuelle Adresse prüfen.',409);
}

async function invite(env,thread,now){
  const order=await getOrder(env,thread.order_id);
  assertRecordOperation(order,'send');
  need(!order.synthetic,'Im Testbereich wird keine Kunden-E-Mail versendet.',409);
  need(customerMailAllowed(order),'Für diesen Auftrag ist keine gültige Kunden-E-Mail hinterlegt.',409);
  need(!thread.closed,'Der Chat ist beendet. Bitte zuerst wieder öffnen.',409);
  const config=await configuration(env,['resendKey']);
  need(config.resendKey&&config.emailVerified&&config.sendApproved&&config.sender,'E-Mail-Versand zuerst in den Einstellungen prüfen und freigeben.',409);
  need(!await limited(env,'chat-invite:'+thread.id,now,5),'Bitte später erneut einladen.',429);
  const link=await createLink(env,thread,false,now),token=link.url.slice(link.url.lastIndexOf('/')+1);
  const access=customerAccountAccess(env,'/chat/'+token);
  const id=await sendMail(config,{to:order.source.email,key:'wg-chat-invite-'+thread.id+'-'+digest(token+':'+String(order.source.email).trim().toLowerCase()),beforeSend:()=>assertCurrentCustomerRecipient(env,order),subject:'Dein direkter Chat mit White Gloss · '+order.wg,
    text:'Guten Tag '+(order.source.name||'')+',\n\nfür deinen Auftrag '+order.wg+' kannst du uns ab sofort direkt schreiben und Fotos, Videos oder PDF-Dateien senden – ganz ohne Telefon-Warteschleife.\n\nZum Chat:\n'+access.url+'\n\n'+access.hint+signature});
  return {ok:true,message:'Einladung zum persönlichen Kundenkonto an '+order.source.email+' vom Versanddienst angenommen. Die Zustellung ist noch nicht bestätigt.',providerId:id,link};
}

// The payload and idempotency key survive a lost response/restart. Acceptance is recorded
// separately from the lease; an uncertain old attempt must not be sent as a new email.
async function sendNotification(env,config,thread,side,messageId,mail,beforeSend,now){
  const previous=await env.DB.prepare('SELECT * FROM chat_notifications WHERE thread_id=? AND side=?').bind(thread.id,side).first();
  if(previous?.state==='accepted'&&Number(previous.message_id)>=messageId)return false;
  const superseded=previous&&messageId>Number(previous.message_id)&&stoppedNotification(previous,now);
  const retry=previous&&previous.state!=='accepted'&&Number(previous.message_id)>Number(thread[side+'_read_id'])&&!superseded;
  if(retry&&stoppedNotification(previous,now))return false;
  if(retry&&previous.state==='sending'&&Number(previous.attempted_at)>now-NOTIFY_LEASE)return false;
  if(retry&&previous.state!=='failed'&&Number(previous.first_attempt_at)<=now-NOTIFY_REPLAY_WINDOW)return false;
  const id=retry?Number(previous.message_id):messageId;
  const uncertain=Boolean(retry&&(previous.uncertain||['uncertain','sending'].includes(previous.state)));
  const payload=retry?JSON.parse(await unprotect(env,previous.payload_sealed)):{...mail,from:config.sender};
  const sealed=retry?previous.payload_sealed:await protect(env,JSON.stringify(payload));
  const first=retry?Number(previous.first_attempt_at):now;
  const claimed=previous?await env.DB.prepare('UPDATE chat_notifications SET message_id=?,state=\'sending\',first_attempt_at=?,attempted_at=?,payload_sealed=?,provider_id=NULL,uncertain=? WHERE thread_id=? AND side=? AND state=? AND attempted_at=?').bind(id,first,now,sealed,Number(uncertain),thread.id,side,previous.state,previous.attempted_at).run():await env.DB.prepare("INSERT OR IGNORE INTO chat_notifications(thread_id,side,message_id,state,first_attempt_at,attempted_at,payload_sealed) VALUES(?,?,?,'sending',?,?,?)").bind(thread.id,side,id,first,now,sealed).run();
  if(!claimed.meta.changes)return false;
  try{
    const providerId=await sendMail(config,{...payload,beforeSend:()=>beforeSend(payload)});
    await env.DB.batch([
      env.DB.prepare("UPDATE chat_notifications SET state='accepted',provider_id=?,uncertain=0 WHERE thread_id=? AND side=? AND message_id=? AND attempted_at=?").bind(providerId,thread.id,side,id,now),
      env.DB.prepare(`UPDATE chat_threads SET ${side}_notified_id=MAX(${side}_notified_id,?),${side}_notified_at=? WHERE id=?`).bind(id,now,thread.id)
    ]);
    return true;
  }catch(error){
    const remainsUncertain=uncertain||!error.providerRejected&&!error.notificationBlocked;
    await env.DB.prepare('UPDATE chat_notifications SET state=?,uncertain=? WHERE thread_id=? AND side=? AND message_id=? AND attempted_at=?').bind(error.notificationBlocked?'blocked':remainsUncertain?'uncertain':'failed',Number(remainsUncertain),thread.id,side,id,now).run();
    throw error;
  }
}

function stoppedNotification(notice,now){return notice.state==='blocked'||['uncertain','sending'].includes(notice.state)&&Number(notice.first_attempt_at)<=now-NOTIFY_REPLAY_WINDOW||notice.state==='failed'&&Number(notice.first_attempt_at)<=now-NOTIFY_HISTORY;}

// Sends at most one email per side and pause while the other side is away and messages are unread.
export async function notifyThread(env,threadId,now=Date.now()){
  const config=await configuration(env,['resendKey']);
  const thread=await threadById(env,threadId),order=await getOrder(env,thread.order_id),sent={owner:false,customer:false};
  if(recordOperationIssue(order,'send'))return sent;
  // Only a new explicit operator reply grants access automatically. A background run must
  // not turn historical, never-invited threads into a customer mailing after an upgrade.
  const link=customerMailAllowed(order)&&!thread.closed?(thread.reply_access_requested?await ensureCustomerLink(env,thread,now):await linkInfo(env,thread)):null;
  if(!config.resendKey||!config.emailVerified||!config.sender)return sent;
  const preview=async(sender,afterId)=>{
    const side=sender==='owner'?'customer':'owner';
    const previous=await env.DB.prepare('SELECT state,message_id,first_attempt_at FROM chat_notifications WHERE thread_id=? AND side=?').bind(thread.id,side).first();
    // A later message may start its own notice, but never replays an old uncertain email.
    if(previous&&stoppedNotification(previous,now))afterId=Math.max(afterId,Number(previous.message_id));
    const rows=(await env.DB.prepare('SELECT m.body,(SELECT COUNT(*) FROM chat_attachments c WHERE c.message_id=m.id) AS files FROM chat_messages m WHERE m.thread_id=? AND m.sender=? AND m.id>? ORDER BY m.id').bind(thread.id,sender,afterId).all()).results;
    const files=rows.reduce((sum,row)=>sum+Number(row.files),0),texts=rows.map(row=>row.body).filter(Boolean);
    const quote=texts.join('\n').slice(0,600);
    return (quote?'„'+quote+(texts.join('\n').length>600?' …':'')+'“':'')+(files?(quote?'\n':'')+'('+files+(files===1?' Datei':' Dateien')+' angehängt)':'');
  };
  const ownerAddress=digest(COMPANY.email)===env.OWNER_EMAIL_SHA256?COMPANY.email:null;
  const customerLatest=await latestId(env,thread.id,'customer');
  if(ownerAddress&&customerLatest>Number(thread.owner_read_id)&&customerLatest>Number(thread.owner_notified_id)&&Number(thread.owner_seen_at)<now-PRESENCE&&Number(thread.owner_notified_at)<now-OWNER_NOTIFY_PAUSE){
    const text=await preview('customer',Math.max(Number(thread.owner_read_id),Number(thread.owner_notified_id)));
    sent.owner=await sendNotification(env,config,thread,'owner',customerLatest,{to:ownerAddress,key:'wg-chat-owner-'+thread.id+'-'+customerLatest,subject:'Neue Kundennachricht · '+order.wg+' · '+(order.source?.name||'Kunde'),
      text:(order.source?.name||'Ein Kunde')+' hat dir im Kundenchat geschrieben:\n\n'+text+'\n\nIm Panel antworten:\n'+env.PANEL_ORIGIN+'/#chat='+thread.id},()=>assertCurrentRecordOperation(env,order,'send'),now);
  }
  const ownerLatest=await latestId(env,thread.id,'owner');
  if(customerMailAllowed(order)&&config.sendApproved&&!thread.closed&&link?.active&&ownerLatest>Number(thread.customer_read_id)&&ownerLatest>Number(thread.customer_notified_id)&&Number(thread.customer_seen_at)<now-PRESENCE&&Number(thread.customer_notified_at)<now-CUSTOMER_NOTIFY_PAUSE){
    const linkToken=link.url.split('/').pop(),access=customerAccountAccess(env,'/chat/'+linkToken);
    const text=await preview('owner',Math.max(Number(thread.customer_read_id),Number(thread.customer_notified_id)));
    sent.customer=await sendNotification(env,config,thread,'customer',ownerLatest,{to:order.source.email,key:'wg-chat-customer-'+thread.id+'-'+ownerLatest,tokenHash:digest(linkToken),subject:'Neue Nachricht von White Gloss · '+order.wg,
      text:'Guten Tag '+(order.source.name||'')+',\n\ndu hast eine neue Nachricht zu deinem Auftrag '+order.wg+':\n\n'+text+'\n\nZum Chat:\n'+access.url+'\n\n'+access.hint+signature},payload=>{
        assertCurrentCustomerRecipient(env,order);
        if(String(payload.to).trim().toLowerCase()!==String(order.source.email).trim().toLowerCase())throw Object.assign(new AppError('Kunden-E-Mail wurde geändert. Der bisherige E-Mail-Hinweis wird nicht erneut versendet.',409),{notificationBlocked:true});
        const current=env.DB.sql.prepare('SELECT link_revoked,closed,token_hash FROM chat_threads WHERE id=?').get(thread.id);
        need(current&&!current.link_revoked&&!current.closed,'Kundenzugang wurde gesperrt. E-Mail-Hinweis wird nicht versendet.',409);
        if(current.token_hash!==payload.tokenHash)throw Object.assign(new AppError('Kundenlink wurde geändert. Der bisherige E-Mail-Hinweis wird nicht erneut versendet.',409),{notificationBlocked:true});
      },now);
  }
  return sent;
}

// Background run: catches messages that stayed unread after the other side left the chat.
// Uploads that were never sent (closed tab, discarded message) are removed after 24 hours.
// First they are marked (message_id=-1) so no send can claim them any more; the records stay until
// the file itself is gone, so a failed deletion is retried in the next run.
export async function pruneUnsentUploads(env,now=Date.now()){
  await env.DB.prepare("UPDATE chat_attachments SET message_id=-1 WHERE message_id IS NULL AND created_at<? AND EXISTS(SELECT 1 FROM chat_threads t JOIN orders o ON o.id=t.order_id WHERE t.id=chat_attachments.thread_id AND json_extract(o.data,'$.trash.deletedAt') IS NULL)").bind(iso(now-UNSENT_HOURS*3600000)).run();
  const rows=(await env.DB.prepare("SELECT c.asset_id FROM chat_attachments c JOIN chat_threads t ON t.id=c.thread_id JOIN orders o ON o.id=t.order_id WHERE c.message_id=-1 AND json_extract(o.data,'$.trash.deletedAt') IS NULL LIMIT 200").all()).results;
  for(const row of rows){
    await env.BUCKET?.delete(row.asset_id);
    await env.DB.batch([env.DB.prepare("DELETE FROM assets WHERE id=? AND kind='chat'").bind(row.asset_id),env.DB.prepare('DELETE FROM chat_attachments WHERE asset_id=? AND message_id=-1').bind(row.asset_id)]);
  }
  return rows.length;
}

export async function chatBackground(env,now=Date.now()){
  await chatSchema(env);const errors=[];
  try{await pruneUnsentUploads(env,now);}catch(error){errors.push('Kundenchat-Aufräumen: '+(error?.message??'fehlgeschlagen'));}
  const rows=(await env.DB.prepare(`SELECT t.id FROM chat_threads t JOIN orders o ON o.id=t.order_id WHERE json_extract(o.data,'$.trash.deletedAt') IS NULL AND t.last_at>? AND (
      (SELECT COALESCE(MAX(id),0) FROM chat_messages m WHERE m.thread_id=t.id AND m.sender='customer')>MAX(t.owner_read_id,t.owner_notified_id)
      OR (SELECT COALESCE(MAX(id),0) FROM chat_messages m WHERE m.thread_id=t.id AND m.sender='owner')>MAX(t.customer_read_id,t.customer_notified_id))
    ORDER BY t.last_at ASC LIMIT 100`).bind(iso(now-NOTIFY_HISTORY)).all()).results;
  for(const row of rows){try{await notifyThread(env,row.id,now);}catch(error){errors.push('Kundenchat: '+(error?.message??'Benachrichtigung fehlgeschlagen.'));}}
  return errors.length?[errors[0]+(errors.length>1?' (+'+(errors.length-1)+' weitere)':'')]:[];
}

// --- Owner overview ---
async function threadList(env,synthetic){
  const rows=(await env.DB.prepare(`SELECT t.id,t.order_id,t.closed,t.last_at,t.token_hash IS NOT NULL AND t.token_expires_at>? AS linked,o.wg,o.data,
      (SELECT COUNT(*) FROM chat_messages m WHERE m.thread_id=t.id AND m.sender='customer' AND m.id>t.owner_read_id) AS unread,
      EXISTS(SELECT 1 FROM communication_done d WHERE d.channel='chat' AND d.synthetic=o.synthetic AND d.conversation=t.id
        AND d.last_inbound>=COALESCE((SELECT MAX(id) FROM chat_messages WHERE thread_id=t.id AND sender='customer'),0)) done,
      (SELECT json_object('id',m.id,'sender',m.sender,'text',substr(m.body,1,160),'at',m.created_at,'mime',(SELECT a.mime FROM chat_attachments c JOIN assets a ON a.id=c.asset_id WHERE c.message_id=m.id AND c.thread_id=t.id ORDER BY c.created_at,c.asset_id LIMIT 1),'files',(SELECT COUNT(*) FROM chat_attachments c WHERE c.message_id=m.id AND c.thread_id=t.id)) FROM chat_messages m WHERE m.thread_id=t.id ORDER BY m.id DESC LIMIT 1) AS last
    FROM chat_threads t JOIN orders o ON o.id=t.order_id WHERE o.synthetic=? AND json_extract(o.data,'$.trash.deletedAt') IS NULL ORDER BY t.last_at DESC LIMIT 500`).bind(iso(Date.now()),synthetic?1:0).all()).results;
  return rows.map(row=>{const data=JSON.parse(row.data);return {id:row.id,...orderSummary({...data,id:row.order_id,wg:row.wg}),closed:Boolean(row.closed),done:Boolean(row.done),linked:Boolean(row.linked),lastAt:row.last_at,unread:Number(row.unread),last:row.last?JSON.parse(row.last):null};});
}
export async function unreadCount(env,synthetic){
  const row=await env.DB.prepare("SELECT COUNT(*) AS n FROM chat_messages m JOIN chat_threads t ON t.id=m.thread_id JOIN orders o ON o.id=t.order_id WHERE m.sender='customer' AND m.id>t.owner_read_id AND o.synthetic=? AND json_extract(o.data,'$.trash.deletedAt') IS NULL").bind(synthetic?1:0).first();
  return Number(row.n);
}

// --- Routing ---
export async function handleChat(env,request,identity,isOwner){
  const url=new URL(request.url),path=url.pathname,now=Date.now();
  if(path.startsWith('/api/kundenchat/')){
    const [token,...rest]=path.slice('/api/kundenchat/'.length).split('/');
    const thread=await threadByToken(env,token),order=await getOrder(env,thread.order_id);
    assertRecordOperation(order,'customer-document');
    const email=String(identity??'').trim().toLowerCase();
    need(isOwner||(!order.synthetic&&email&&email===String(order.source?.email??'').trim().toLowerCase()),'Dieser Chat gehört zu einem anderen Kundenkonto.',403);
    const fileUrl=id=>'/api/kundenchat/'+token+'/file/'+id;
    if(request.method==='GET'&&rest.length===0){
      const view=await conversation(env,thread.id,'customer',{...viewParams(url),preview:isOwner,fileUrl,now});
      return json({wg:order.wg,vehicle:orderSummary(order).vehicle,customer:order.source?.name??'',closed:Boolean(view.thread.closed),ownerPreview:isOwner,company:{name:COMPANY.name,owner:COMPANY.owner,phone:COMPANY.phone,email:COMPANY.email},messages:view.messages,read:view.read,limits:{text:CHAT_LIMITS.text,files:CHAT_LIMITS.filesPerMessage,bytes:CHAT_LIMITS.fileBytes}});
    }
    if(request.method==='GET'&&rest[0]==='file'&&rest.length===2)return serveFile(env,thread,rest[1],request,!isOwner);
    need(request.method==='POST','Methode nicht erlaubt.',405);
    need(!isOwner,'Betreibervorschau: Bitte im Panel antworten.',403);
    if(rest[0]==='file'&&rest.length===1)return json(await storeFile(env,thread,'customer',request,now));
    if(rest[0]==='message'&&rest.length===1)return json(await postMessage(env,thread,'customer',request,now,fileUrl));
    throw new AppError('Funktion nicht gefunden.',404);
  }
  if(!path.startsWith('/api/chats'))return null;
  need(isOwner,'Nur der Betreiber darf alle Chats öffnen.',403);
  if(request.method==='GET'&&path==='/api/chats')return json({threads:await threadList(env,url.searchParams.get('test')==='true')});
  if(request.method==='GET'&&path==='/api/chats/summary'){
    const synthetic=url.searchParams.get('test')==='true';
    const [unread,whatsappUnread]=await Promise.all([unreadCount(env,synthetic),whatsappUnreadCount(env,synthetic)]);
    return json({unread,whatsappUnread});
  }
  const summary=/^\/api\/chats\/order\/([0-9a-f-]{36})\/summary$/.exec(path);
  if(request.method==='GET'&&summary){const order=await getOrder(env,summary[1]);assertRecordOperation(order,'chat');return json(await orderChatSummary(env,order));}
  if(request.method==='POST'&&path==='/api/chats/open'){
    const input=await readJSON(env,request);const order=await getOrder(env,String(input.orderId??''));
    assertRecordOperation(order,'chat');
    await env.DB.prepare('INSERT OR IGNORE INTO chat_threads(id,order_id,created_at,last_at) VALUES(?,?,?,?)').bind(randomUUID(),order.id,iso(now),iso(now)).run();
    const row=await env.DB.prepare('SELECT id FROM chat_threads WHERE order_id=?').bind(order.id).first();
    return json({id:row.id});
  }
  const match=/^\/api\/chats\/t\/([0-9a-f-]{36})(?:\/(.*))?$/.exec(path);need(match,'Funktion nicht gefunden.',404);
  const thread=await threadById(env,match[1]),rest=(match[2]??'').split('/').filter(Boolean),fileUrl=id=>'/api/chats/t/'+thread.id+'/file/'+id;
  if(request.method==='GET'&&rest.length===1&&rest[0]==='scope'){
    const order=await getOrder(env,thread.order_id);
    return json({synthetic:order.synthetic===true});
  }
  if(request.method==='GET'&&rest.length===0){
    const order=await getOrder(env,thread.order_id),view=await conversation(env,thread.id,'owner',{...viewParams(url),preview:isTrashedOrder(order),fileUrl,now});
    const done=await env.DB.prepare(`SELECT 1 FROM communication_done d WHERE channel='chat' AND synthetic=? AND conversation=?
      AND last_inbound>=COALESCE((SELECT MAX(id) FROM chat_messages WHERE thread_id=? AND sender='customer'),0)`).bind(Number(order.synthetic===true),thread.id,thread.id).first();
    const scope=Number(order.synthetic===true),email=emailKey(order.source?.email),phone=phoneKey(order.source?.phone);
    const mail=email?await env.DB.prepare("SELECT m.id FROM mail_messages m WHERE m.synthetic=? AND m.direction='INBOUND' AND lower(m.from_address)=? AND COALESCE((SELECT private_mode=0 FROM mailbox_automation_policy WHERE account_id=m.account_id),1) ORDER BY m.received_at DESC LIMIT 1").bind(scope,email).first():null;
    const wa=phone?await env.DB.prepare('SELECT conversation_key FROM whatsapp_messages WHERE synthetic=? AND conversation_key=? LIMIT 1').bind(scope,phone).first():null;
    const preferences=await communicationPreferences(env);
    return json({id:thread.id,...orderSummary(order),done:Boolean(done),templates:preferences.templates,businessName:preferences.name,orderContext:communicationOrder(order),mailMessageId:mail?.id??null,whatsapp:wa?.conversation_key??null,email:order.source?.email??'',phone:order.source?.phone??'',closed:Boolean(view.thread.closed),link:await linkInfo(env,view.thread),notificationStatus:await customerNotificationStatus(env,order,view.thread),messages:view.messages,read:view.read,limits:{text:CHAT_LIMITS.text,files:CHAT_LIMITS.filesPerMessage,bytes:CHAT_LIMITS.fileBytes}});
  }
  if(request.method==='GET'&&rest[0]==='file'&&rest.length===2)return serveFile(env,thread,rest[1],request,false);
  need(request.method==='POST','Methode nicht erlaubt.',405);
  assertRecordOperation(await getOrder(env,thread.order_id),'chat');
  if(rest[0]==='file'&&rest.length===1)return json(await storeFile(env,thread,'owner',request,now));
  if(rest[0]==='message'&&rest.length===1)return json(await postMessage(env,thread,'owner',request,now,fileUrl));
  if(rest[0]==='link'&&rest.length===1){
    const input=await readJSON(env,request);
    if(input.action==='revoke'){await env.DB.prepare('UPDATE chat_threads SET token_hash=NULL,token_sealed=NULL,token_expires_at=NULL,link_revoked=1 WHERE id=?').bind(thread.id).run();return json({link:{active:false,url:null,expiresAt:null}});}
    need(['create','renew'].includes(input.action),'Unbekannte Aktion.');
    return json({link:await createLink(env,thread,input.action==='renew',now)});
  }
  if(rest[0]==='invite'&&rest.length===1){await readJSON(env,request);return json(await invite(env,thread,now));}
  if(rest[0]==='reply-suggestion'&&rest.length===1){
    const input=await readJSON(env,request),order=await getOrder(env,thread.order_id);
    need(input.confirmed===true,'Bitte die Übertragung ausdrücklich bestätigen.');
    const {results}=await env.DB.prepare('SELECT sender,body,created_at FROM chat_messages WHERE thread_id=? ORDER BY id DESC LIMIT 12').bind(thread.id).all();
    const messages=results.reverse().map(row=>({from:row.sender,at:row.created_at,text:row.body}));
    return json(await suggestConversationReply(env,{channel:'whatsapp',style:input.style,messages,draft:input.draft,context:[communicationOrder(order)]},order.synthetic===true));
  }
  if(rest[0]==='done'&&rest.length===1){
    const {done}=await readJSON(env,request),order=await getOrder(env,thread.order_id);
    const last=await env.DB.prepare("SELECT COALESCE(MAX(id),0) id FROM chat_messages WHERE thread_id=? AND sender='customer'").bind(thread.id).first();
    return json(await setConversationDone(env,{channel:'chat',synthetic:order.synthetic===true,key:thread.id,done,lastInbound:last.id}));
  }
  if(rest[0]==='close'&&rest.length===1){
    const input=await readJSON(env,request);need(typeof input.closed==='boolean','Ungültige Eingabe.');
    await env.DB.prepare('UPDATE chat_threads SET closed=? WHERE id=?').bind(input.closed?1:0,thread.id).run();wake(thread.id);
    return json({closed:input.closed});
  }
  throw new AppError('Funktion nicht gefunden.',404);
}
