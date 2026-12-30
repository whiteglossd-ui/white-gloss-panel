import {communicationPreferences,saveCommunicationPreferences} from './communication-preferences.mjs';
import {mailIntakeSchema,mailIntakeView,createMailIntake} from './mail-intake.mjs';
import {disconnectGoogleMailbox,disconnectedGoogleMailbox,usesMailboxOAuth,oauthCredentials,googleMailboxSettings} from './mailbox-oauth.mjs';
import {mailOrderSchema,mailOrderTarget,guardMailOrder,mailOrderStatement} from './mail-order-link.mjs';
// Eigenes IMAP-/SMTP-Postfach. Eingänge werden lesend übernommen; Versand nur
// nach ausdrücklicher Betreiberaktion. Beleganhänge bleiben unklassifiziert.
import {createHash,randomUUID} from 'node:crypto';
import {protect,unprotect} from '../src/worker.mjs';
import {AppError,need,text} from '../src/domain.mjs';
import {UPLOAD_MIMES,validUpload,SAVED_MAIL_UPLOADS,mailCenterSchema,centerData,changeState,createFolder,deleteFolder,saveNote,deleteNote,saveTask,setTaskDone,deleteTask,inlineReply,saveInlineReply,saveDraft,deleteDraft,crmLinks,threadMessages,suggestReply,listQuery,listMessages,folderCounts,crmHints,resolveAttachments,storeUpload,deleteUpload,pruneUploads,ATTACHMENT_LIMITS} from './mailbox-center.mjs';
import {MAIL_INFORMATIONAL_SQL,MAIL_MARKETING_SQL,MAIL_CATEGORY_SQL,MAIL_CATEGORIES,MAIL_SMART_TABS,mailCategoryCounts,smartMailActionCount,smartMailCounts} from './mail-categories.mjs';
import {previousUserLogin,sessionIdentity} from './auth.mjs';
import {receiptTriageMailAttachment} from './mail-finance.mjs';
import {gmailHistorySchema,gmailMessage,gmailProfile,isGmailLocator,syncGmailHistory} from './gmail-history.mjs';
import {mailboxPolicySchema} from './mailbox-policy.mjs';
import {classifyPendingMail} from './mail-ai.mjs';
import {sanitizeInboundHtml,mailDocument,mailDocumentPolicy,sanitizeComposeHtml,htmlToText,outboundHtml} from './mail-html.mjs';
import {notifyOwner} from './push.mjs';

const {simpleParser,ImapFlow,nodemailer}=await import(new URL('../dist/runtime/mailbox.mjs',import.meta.url).href);
const ROOT='/api/mailbox';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HOST=/^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/;
const MIMES={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
const MAX_MAIL=25*1024*1024,MAX_ATTACHMENT=12*1024*1024;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const response=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const safeName=(value,fallback)=>text(value||fallback,180).replace(/[\\/\u0000-\u001f\u007f]/g,'_')||fallback;
const addresses=value=>(value?.value??[]).filter(item=>EMAIL.test(item.address??'')).map(item=>({name:text(item.name,180),address:text(item.address,320).toLowerCase()}));
const publicAccount=row=>row?{id:row.id,email:row.email,displayName:row.display_name,imapHost:row.imap_host,imapPort:row.imap_port,imapSecure:row.imap_secure===1,smtpHost:row.smtp_host,smtpPort:row.smtp_port,smtpSecure:row.smtp_secure===1,username:row.username,oauth:usesMailboxOAuth(row),disconnected:disconnectedGoogleMailbox(row),passwordConfigured:Boolean(row.password)&&!disconnectedGoogleMailbox(row),syncApproved:row.sync_approved===1,imapVerifiedAt:row.imap_verified_at,smtpVerifiedAt:row.smtp_verified_at,lastSyncAt:row.last_sync_at,lastSyncError:row.last_sync_error}:null;

const accountSchema=table=>`CREATE TABLE IF NOT EXISTS ${table}(
      id INTEGER PRIMARY KEY CHECK(id>0),email TEXT NOT NULL,display_name TEXT NOT NULL,
      imap_host TEXT NOT NULL,imap_port INTEGER NOT NULL,imap_secure INTEGER NOT NULL,
      smtp_host TEXT NOT NULL,smtp_port INTEGER NOT NULL,smtp_secure INTEGER NOT NULL,
      username TEXT NOT NULL,password TEXT NOT NULL,sync_approved INTEGER NOT NULL DEFAULT 0,
      imap_verified_at TEXT,smtp_verified_at TEXT,last_sync_at TEXT,last_sync_error TEXT,updated_at TEXT NOT NULL)`;
const inboundKey=(accountId,folder,validity,uid)=>`INBOUND:${accountId}:${folder}:${validity}:${uid}`;
const accountIdFor=(value,fallback=1)=>{
  if(value===undefined||value===null)return fallback;
  const id=Number(value);
  need(/^\d+$/.test(String(value))&&Number.isSafeInteger(id)&&id>0,'Postfach-ID ist ungültig.');
  return id;
};
const findAccount=(env,id)=>env.DB.prepare('SELECT * FROM mailbox_accounts WHERE id=?').bind(id).first();

export async function mailboxSchema(env){
  gmailHistorySchema(env);mailboxPolicySchema(env);
  await env.DB.batch([
    accountSchema('mailbox_accounts'),
    `CREATE TABLE IF NOT EXISTS mail_messages(
      id TEXT PRIMARY KEY,dedupe_key TEXT NOT NULL UNIQUE,synthetic INTEGER NOT NULL CHECK(synthetic IN (0,1)),
      direction TEXT NOT NULL CHECK(direction IN ('INBOUND','OUTBOUND')),folder TEXT NOT NULL,
      uid INTEGER,uid_validity TEXT,message_id_hash TEXT,from_name TEXT NOT NULL,from_address TEXT NOT NULL,
      to_json TEXT NOT NULL,subject TEXT NOT NULL,text_body TEXT NOT NULL,html_body TEXT NOT NULL DEFAULT '',received_at TEXT NOT NULL,imported_at TEXT NOT NULL)`,
    'CREATE INDEX IF NOT EXISTS mail_messages_inbox ON mail_messages(synthetic,received_at DESC)',
    `CREATE TABLE IF NOT EXISTS mail_attachments(
      id TEXT PRIMARY KEY,message_id TEXT NOT NULL REFERENCES mail_messages(id),filename TEXT NOT NULL,
      mime TEXT NOT NULL,size INTEGER NOT NULL,sha256 TEXT NOT NULL,archived INTEGER NOT NULL CHECK(archived IN (0,1)),
      document_id TEXT REFERENCES accounting_documents(id))`,
    'CREATE TABLE IF NOT EXISTS mail_attachment_restorations(attachment_id TEXT PRIMARY KEY REFERENCES mail_attachments(id),restored_at TEXT NOT NULL)',
    'CREATE INDEX IF NOT EXISTS mail_attachments_message ON mail_attachments(message_id)',
    'CREATE INDEX IF NOT EXISTS mail_attachments_document ON mail_attachments(document_id)',
    'CREATE TABLE IF NOT EXISTS mailbox_backfill(account_id INTEGER PRIMARY KEY,uid_validity TEXT NOT NULL,next_sequence INTEGER NOT NULL)',
    `CREATE TABLE IF NOT EXISTS mail_ai_classifications(
      message_id TEXT PRIMARY KEY REFERENCES mail_messages(id),category TEXT,status TEXT NOT NULL,
      confidence REAL,reason TEXT NOT NULL DEFAULT '',model TEXT NOT NULL DEFAULT '',
      attempted_at TEXT NOT NULL,completed_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS mail_deliveries(
      request_id TEXT PRIMARY KEY,message_id TEXT NOT NULL REFERENCES mail_messages(id),
      status TEXT NOT NULL CHECK(status IN ('PENDING','SENT','PARTIAL','FAILED','UNKNOWN')),
      accepted_count INTEGER NOT NULL DEFAULT 0,rejected_count INTEGER NOT NULL DEFAULT 0,
      provider_message_id TEXT,provider_response TEXT,error TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
    'CREATE INDEX IF NOT EXISTS mail_deliveries_message_status ON mail_deliveries(message_id,status)',
    ...['mail_messages','mail_attachments'].flatMap(table=>[
      `CREATE TRIGGER IF NOT EXISTS no_${table}_update BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT,'E-Mail-Nachweise sind unveränderlich'); END`,
      `CREATE TRIGGER IF NOT EXISTS no_${table}_delete BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT,'E-Mail-Nachweise werden nicht gelöscht'); END`
    ])
  ].map(sql=>env.DB.prepare(sql)));
  const aiColumns=(await env.DB.prepare('PRAGMA table_info(mail_ai_classifications)').all()).results;
  if(!aiColumns.some(column=>column.name==='summary_locale')){
    await env.DB.prepare('ALTER TABLE mail_ai_classifications ADD COLUMN summary_locale TEXT').run();
  }
  const accountTable=await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='mailbox_accounts'").first();
  if(/CHECK\s*\(\s*id\s*=\s*1\s*\)/i.test(accountTable.sql)){
    await env.DB.batch([
      accountSchema('mailbox_accounts_migration'),
      'INSERT INTO mailbox_accounts_migration SELECT * FROM mailbox_accounts',
      'DROP TABLE mailbox_accounts',
      'ALTER TABLE mailbox_accounts_migration RENAME TO mailbox_accounts'
    ].map(sql=>env.DB.prepare(sql)));
  }
  await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS mailbox_accounts_email ON mailbox_accounts(email)').run();
  const columns=(await env.DB.prepare('PRAGMA table_info(mail_messages)').all()).results.map(column=>column.name);
  // Zusätzliche Kopfdaten werden nur für neue Nachrichten befüllt; alte Nachweise bleiben unverändert.
  for(const [name,definition] of [['account_id','INTEGER NOT NULL DEFAULT 1'],['html_body',"TEXT NOT NULL DEFAULT ''"],['cc_json',"TEXT NOT NULL DEFAULT '[]'"],['bcc_json',"TEXT NOT NULL DEFAULT '[]'"],['reply_to_json',"TEXT NOT NULL DEFAULT '[]'"],['message_id_header','TEXT'],['references_header','TEXT'],['html_version','INTEGER NOT NULL DEFAULT 1']])if(!columns.includes(name))await env.DB.prepare(`ALTER TABLE mail_messages ADD COLUMN ${name} ${definition}`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS mail_message_id_lookup ON mail_messages(synthetic,account_id,message_id_hash) WHERE message_id_hash IS NOT NULL').run();
  const attachmentColumns=(await env.DB.prepare('PRAGMA table_info(mail_attachments)').all()).results.map(column=>column.name);
  if(!attachmentColumns.includes('inline'))await env.DB.prepare('ALTER TABLE mail_attachments ADD COLUMN inline INTEGER NOT NULL DEFAULT 0').run();
  // Ältere Nachrichten wurden beim Empfang strenger bereinigt (ohne Links und Bilder). Eine lesend aus dem
  // Postfach gewonnene Neuaufbereitung liegt getrennt; der unveränderliche Nachweis bleibt unberührt.
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS mail_message_render(
    message_id TEXT PRIMARY KEY REFERENCES mail_messages(id),html_body TEXT,cc_json TEXT,reply_to_json TEXT,message_id_header TEXT,references_header TEXT,fetched_at TEXT NOT NULL,error TEXT)`).run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS mail_list_metadata(message_id TEXT PRIMARY KEY REFERENCES mail_messages(id))').run();
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS mail_auto_metadata(message_id TEXT PRIMARY KEY REFERENCES mail_messages(id))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS mail_action_done(message_id TEXT PRIMARY KEY REFERENCES mail_messages(id),done_at TEXT NOT NULL)')
  ]);
  // Frühere Versionen legten jede PDF ungeprüft als Beleg an. Nur eindeutig
  // fachfremde Mailanhänge werden aus den Finanzansichten ausgeblendet;
  // Original und Audit-Trail bleiben unverändert erhalten.
  await env.DB.prepare(`INSERT INTO accounting_events(document_id,at,actor,action,payload)
    SELECT d.id,?,'migration','NON_FINANCIAL','{"reason":"order_confirmation"}'
    FROM accounting_documents d JOIN mail_attachments a ON a.document_id=d.id
    JOIN mail_messages m ON m.id=a.message_id
    WHERE NOT EXISTS(SELECT 1 FROM accounting_classifications c WHERE c.document_id=d.id)
      AND NOT EXISTS(SELECT 1 FROM accounting_events e WHERE e.document_id=d.id AND e.action='NON_FINANCIAL')
      AND (lower(a.filename) LIKE '%auftragsbestaetigung%' OR lower(a.filename) LIKE '%auftragsbestätigung%'
        OR lower(m.subject) LIKE '%auftragsbestaetigung%' OR lower(m.subject) LIKE '%auftragsbestätigung%')`).bind(new Date().toISOString()).run();
  await mailCenterSchema(env);await mailOrderSchema(env);await mailIntakeSchema(env);
}

async function bodyJSON(request,maximum=100000){
  need(request.headers.get('origin')===new URL(request.url).origin,'Ungültiger Ursprung.',403);
  need(request.headers.get('content-type')?.startsWith('application/json'),'JSON-Eingabe erforderlich.',415);
  need(Number(request.headers.get('content-length')??0)<=maximum,'Anfrage zu groß.',413);
  const raw=await request.text();need(raw.length<=maximum,'Anfrage zu groß.',413);
  try{const value=JSON.parse(raw);need(value&&typeof value==='object'&&!Array.isArray(value),'Ungültige Eingabe.');return value;}
  catch(error){if(error instanceof AppError)throw error;throw new AppError('Ungültige Eingabe.',400);}
}
function validAttachment(bytes,mime){
  if(!MIMES[mime]||bytes.length<=30||bytes.length>MAX_ATTACHMENT)return false;
  if(mime==='application/pdf')return bytes.subarray(0,5).toString()==='%PDF-';
  if(mime==='image/jpeg')return bytes[0]===0xff&&bytes[1]===0xd8&&bytes.at(-2)===0xff&&bytes.at(-1)===0xd9;
  if(mime==='image/png')return bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
  return bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
}
async function existingMessage(env,key){return env.DB.prepare('SELECT id FROM mail_messages WHERE dedupe_key=?').bind(key).first();}
export async function ingestMessage(env,raw,locator,{synthetic=false,notify=true,accountId=1}={}){
  const bytes=Buffer.from(raw);need(bytes.length>20&&bytes.length<=MAX_MAIL,'E-Mail ist leer oder größer als 25 MB.',413);
  const uid=Number(locator.uid),folder=text(locator.folder||'INBOX',180),uidValidity=text(locator.uidValidity||'0',80);
  need(Number.isSafeInteger(uid)&&uid>0&&folder&&uidValidity,'IMAP-Nachrichtenadresse ist ungültig.',502);
  const key=inboundKey(accountId,folder,uidValidity,uid),existing=await existingMessage(env,key);if(existing)return {id:existing.id,duplicate:true};
  let parsed;try{parsed=await simpleParser(bytes,{skipImageLinks:true,skipTextToHtml:true,skipTextLinks:true,maxHtmlLengthToParse:2000000});}
  catch{throw new AppError('E-Mail konnte nicht als MIME-Nachricht gelesen werden.',502);}
  need((parsed.attachments??[]).length<=30,'E-Mail enthält mehr als 30 Anhänge.',413);
  const id=randomUUID(),at=new Date().toISOString(),parsedDate=parsed.date&&Number.isFinite(parsed.date.getTime())?parsed.date.toISOString():at;
  const sender=addresses(parsed.from)[0]??{name:'',address:''},recipients=addresses(parsed.to),copies=addresses(parsed.cc),replyAddresses=addresses(parsed.replyTo);
  const messageIdHeader=/^<[^<>\s]{3,900}>$/.test(text(parsed.messageId,1000))?text(parsed.messageId,1000):null,referencesHeader=(Array.isArray(parsed.references)?parsed.references:parsed.references?[parsed.references]:[]).map(value=>text(value,900)).filter(value=>/^<[^<>\s]{3,900}>$/.test(value)).slice(-20).join(' ')||null;
  const subject=text(parsed.subject||'(Ohne Betreff)',500);
  const policy=env.DB.sql.prepare('SELECT receipt_scan,private_mode FROM mailbox_automation_policy WHERE account_id=?').get(accountId);
  const allowReceipt=!policy||policy.receipt_scan===1&&policy.private_mode===0;
  const attachments=await Promise.all((parsed.attachments??[]).map(async(part,index)=>{
    const content=Buffer.from(part.content??[]),mime=text(part.contentType,120).toLowerCase(),archived=await validIncoming(content,mime),attachmentId=randomUUID();
    const filename=safeName(part.filename,'Anhang-'+(index+1)+(MIMES[mime]?'.'+MIMES[mime]:''));
    const inline=Boolean(part.contentId&&/^image\/(png|jpeg|gif|webp)$/.test(mime)&&content.length<=2*1024*1024&&typeof parsed.html==='string'&&parsed.html.includes('cid:'+String(part.contentId).replace(/^<|>$/g,'')));
    return {id:attachmentId,filename,mime,size:content.length,sha256:hash(content),archived,content,contentId:text(part.contentId,300),inline,documentId:allowReceipt&&archived&&MIMES[mime]&&receiptTriageMailAttachment({subject,filename,inline,mime,size:content.length})?attachmentId:null};
  }));
  const stored=[];try{
    for(const attachment of attachments)if(attachment.archived){await env.BUCKET.put(attachment.id,attachment.content,{httpMetadata:{contentType:attachment.mime}});stored.push(attachment.id);}
    const inline=attachments.filter(item=>item.contentId&&/^image\/(png|jpeg|gif|webp)$/.test(item.mime)&&item.size<=2*1024*1024);
    const statements=[env.DB.prepare(`INSERT INTO mail_messages(
      id,dedupe_key,synthetic,direction,folder,uid,uid_validity,message_id_hash,from_name,from_address,to_json,subject,text_body,html_body,received_at,imported_at,cc_json,reply_to_json,message_id_header,references_header,html_version,account_id)
      VALUES(?,?,?,'INBOUND',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,2,?)`).bind(id,key,synthetic?1:0,folder,uid,uidValidity,parsed.messageId?hash(parsed.messageId):null,sender.name,sender.address,JSON.stringify(recipients),text(parsed.subject||'(Ohne Betreff)',500),text(parsed.text,200000),sanitizeInboundHtml(parsed.html,inline),parsedDate,at,JSON.stringify(copies),JSON.stringify(replyAddresses),messageIdHeader,referencesHeader,accountId)];
    if(parsed.headers.has('list-unsubscribe')||parsed.headers.has('list-id')||Boolean(parsed.headers.get('list')?.unsubscribe||parsed.headers.get('list')?.id)||/^(?:bulk|list|junk)$/i.test(String(parsed.headers.get('precedence')??'')))statements.push(env.DB.prepare('INSERT INTO mail_list_metadata VALUES(?)').bind(id));
    if(/^(?:auto-replied|auto-generated)(?:[;\s]|$)/i.test(String(parsed.headers.get('auto-submitted')??'').trim()))
      statements.push(env.DB.prepare('INSERT INTO mail_auto_metadata VALUES(?)').bind(id));
    for(const reference of [parsed.inReplyTo,...(Array.isArray(parsed.references)?parsed.references:[])])if(reference)statements.push(env.DB.prepare('INSERT OR IGNORE INTO mail_thread_links VALUES(?,?)').bind(id,hash(reference)));
    for(const attachment of attachments){
      if(attachment.documentId){
        statements.push(env.DB.prepare('INSERT INTO accounting_documents VALUES(?,?,?,?,?,?,?,?)').bind(attachment.documentId,synthetic?1:0,attachment.filename,attachment.mime,attachment.sha256,attachment.size,at,'PANEL'));
        statements.push(env.DB.prepare('INSERT INTO accounting_events(document_id,at,actor,action,payload) VALUES(?,?,?,?,?)').bind(attachment.documentId,at,'email','RECEIVED',JSON.stringify({sha256:attachment.sha256,size:attachment.size,mime:attachment.mime,source:'EMAIL',mailMessageId:id})));
      }
      statements.push(env.DB.prepare('INSERT INTO mail_attachments(id,message_id,filename,mime,size,sha256,archived,document_id,inline) VALUES(?,?,?,?,?,?,?,?,?)').bind(attachment.id,id,attachment.filename,attachment.mime,attachment.size,attachment.sha256,attachment.archived?1:0,attachment.documentId,attachment.inline?1:0));
    }
    await env.DB.batch(statements);
  }catch(error){
    const duplicate=await existingMessage(env,key);for(const storedId of stored)await env.BUCKET.delete(storedId).catch(()=>{});
    if(duplicate)return {id:duplicate.id,duplicate:true};throw error;
  }
  if(!synthetic&&notify)await notifyOwner(env,'mail',{badge:await unreadMailCount(env,0)}).catch(()=>({sent:0,failed:0,removed:0}));
  return {id,duplicate:false,attachments:attachments.filter(item=>item.documentId).length};
}

async function accountCredentials(env,accountId){
  const row=await findAccount(env,accountIdFor(accountId));need(row,'Postfach ist noch nicht eingerichtet.',409);
  if(usesMailboxOAuth(row))return {row,password:await oauthCredentials(env,row)};
  let password;try{password=await unprotect(env,row.password);}catch{throw new AppError('Postfachpasswort kann nicht entschlüsselt werden. Bitte erneut geschützt speichern.',503);}
  need(password,'Postfachpasswort fehlt. Bitte erneut geschützt speichern.',409);return {row,password};
}
/** @returns {import('imapflow').ImapFlowOptions} */
function imapConfig(row,password){return {host:row.imap_host,port:row.imap_port,secure:row.imap_secure===1,doSTARTTLS:row.imap_secure!==1,auth:typeof password==='string'?{user:row.username,pass:password}:{user:row.username,accessToken:password.accessToken},logger:false,connectionTimeout:15000,greetingTimeout:10000,socketTimeout:30000,maxLineLength:1024*1024,maxLiteralSize:MAX_MAIL+1024*1024,maxResponseSize:MAX_MAIL+5*1024*1024,maxResponseTokens:200000};}
function smtpConfig(row,password){return {host:row.smtp_host,port:row.smtp_port,secure:row.smtp_secure===1,requireTLS:row.smtp_secure!==1,opportunisticTLS:false,auth:typeof password==='string'?{user:row.username,pass:password}:{type:'OAuth2',user:row.username,accessToken:password.accessToken},connectionTimeout:15000,greetingTimeout:10000,socketTimeout:30000};}
function connectionError(kind,error){const code=text(error?.code??error?.name??'Verbindungsfehler',80).replace(/[\r\n]/g,' ');return new AppError(kind+'-Verbindung fehlgeschlagen ('+code+'). Zugangsdaten und Server prüfen.',502);}

export async function checkMailbox(env,kind,accountId,{diagnostic=false}={}){
  need(['imap','smtp'].includes(kind),'Unbekannte Postfachprüfung.');const {row,password}=await accountCredentials(env,accountId),at=new Date().toISOString();
  const viaGmail=kind==='imap'&&typeof password!=='string'&&env.DB.sql.prepare('SELECT 1 FROM mailbox_gmail_history WHERE account_id=?').get(row.id);
  try{
    if(viaGmail&&typeof password!=='string')await gmailProfile(password.accessToken,row.email);
    else if(env.MAILBOX_ADAPTERS?.[kind==='imap'?'verifyImap':'verifySmtp'])await env.MAILBOX_ADAPTERS[kind==='imap'?'verifyImap':'verifySmtp'](kind==='imap'?imapConfig(row,password):smtpConfig(row,password));
    else if(kind==='imap'){const client=new ImapFlow(imapConfig(row,password));try{await client.connect();need(client.authenticated,'IMAP-Anmeldung nicht bestätigt.',502);}finally{await client.logout().catch(()=>{});}}
    else{const transporter=nodemailer.createTransport(smtpConfig(row,password));try{await transporter.verify();}finally{transporter.close();}}
  }catch(error){if(!diagnostic)await env.DB.prepare(`UPDATE mailbox_accounts SET ${kind}_verified_at=NULL,updated_at=? WHERE id=? AND updated_at=?`).bind(at,row.id,row.updated_at).run();throw error instanceof AppError?error:connectionError(kind.toUpperCase(),error);}
  if(diagnostic)return {ok:true,message:'Verbindung geprüft.'};
  const saved=await env.DB.prepare(`UPDATE mailbox_accounts SET ${kind}_verified_at=?,updated_at=? WHERE id=? AND updated_at=?`).bind(at,at,row.id,row.updated_at).run();
  need(saved.meta.changes===1,'Postfach wurde zwischenzeitlich geändert. Bitte erneut prüfen.',409);
  return {ok:true,message:(viaGmail?'Gmail-Empfang':kind==='imap'?'IMAP-Empfang':'SMTP-Versand')+' erfolgreich geprüft. Es wurde keine E-Mail versendet.'};
}

const lastMailboxRange=new WeakMap();
/** @param {{automatic?: boolean, recentOnly?: boolean, accountId?: number|string}} [options] */
export async function syncMailbox(env,options={}){
  const {automatic=false,recentOnly=false,accountId}=options;
  const {row,password}=await accountCredentials(env,accountId);need(row.imap_verified_at,'IMAP-Verbindung zuerst prüfen.',409);if(automatic)need(row.sync_approved===1,'Automatischer Postfachabruf ist nicht freigegeben.',409);
  if(env.MAILBOX_ADAPTERS?.sync)return env.MAILBOX_ADAPTERS.sync(imapConfig(row,password),{automatic});
  if(typeof password!=='string'&&env.DB.sql.prepare('SELECT 1 FROM mailbox_gmail_history WHERE account_id=?').get(row.id)){
    try{
      const result=await syncGmailHistory(env,{row,accessToken:password.accessToken,append:async (id,read)=>{
        const locator={folder:'INBOX',uid:1,uidValidity:'gmail:'+id};
        if(await existingMessage(env,inboundKey(row.id,locator.folder,locator.uidValidity,locator.uid)))return false;
        const stillConnected=()=>env.DB.sql.prepare('SELECT 1 FROM mailbox_accounts WHERE id=? AND updated_at=? AND password=?').get(row.id,row.updated_at,row.password);
        need(stillConnected(),'Gmail-Postfach wurde inzwischen geändert. Abruf wurde beendet.',409);
        const original=await read();if(!original?.inbox||!original.bytes.length||original.bytes.length>MAX_MAIL)return false;
        need(stillConnected(),'Gmail-Postfach wurde inzwischen geändert. Abruf wurde beendet.',409);
        return !(await ingestMessage(env,original.bytes,locator,{notify:false,accountId:row.id})).duplicate;
      }});
      await env.DB.prepare('UPDATE mailbox_accounts SET last_sync_at=?,last_sync_error=NULL WHERE id=? AND updated_at=?').bind(new Date().toISOString(),row.id,row.updated_at).run();
      if(result.imported>0)await notifyOwner(env,'mail',{badge:await unreadMailCount(env,0)}).catch(()=>({sent:0,failed:0,removed:0}));
      return {...result,message:result.imported+' neue Gmail-Nachrichten übernommen.'+(result.more?' Weitere Seiten folgen beim nächsten Abruf.':'')};
    }catch(error){
      await env.DB.prepare('UPDATE mailbox_accounts SET last_sync_error=? WHERE id=? AND updated_at=?').bind(error instanceof AppError?error.message:'Gmail-Abruf fehlgeschlagen.',row.id,row.updated_at).run();
      throw error instanceof AppError?error:connectionError('Gmail-Abruf',error);
    }
  }
  const client=new ImapFlow(imapConfig(row,password));let checked=0,imported=0,skipped=0;
  try{
    await client.connect();const lock=await client.getMailboxLock('INBOX',{readOnly:true,acquireTimeout:10000});
    try{
      const mailbox=client.mailbox;if(!mailbox)throw new AppError('IMAP-Postfachstatus fehlt.',502);
      const total=mailbox.exists,uidValidity=String(mailbox.uidValidity??'0');
      let ranges=lastMailboxRange.get(env);
      if(!ranges){ranges=new Map();lastMailboxRange.set(env,ranges);}
      const range=uidValidity+':'+mailbox.uidNext+':'+row.updated_at;
      if(recentOnly&&!row.last_sync_error&&mailbox.uidNext&&ranges.get(row.id)===range)return {checked,imported,skipped,message:'Postfach ist aktuell.'};
      const recent=total?await client.fetchAll(`${Math.max(1,total-49)}:*`,{uid:true,size:true,envelope:true}):[];
      const cursor=await env.DB.prepare('SELECT uid_validity,next_sequence FROM mailbox_backfill WHERE account_id=?').bind(row.id).first();
      const next=cursor?.uid_validity===uidValidity?Math.min(total,Number(cursor.next_sequence)):Math.max(0,total-50);
      const older=!recentOnly&&next>0?await client.fetchAll(`${Math.max(1,next-49)}:${next}`,{uid:true,size:true,envelope:true}):[];
      const entries=[...new Map([...recent,...older].filter(item=>item.uid).map(item=>[item.uid,item])).values()];
      for(const entry of entries){
        checked++;if(!entry.uid||entry.size>MAX_MAIL){skipped++;continue;}
        if(await env.DB.prepare('SELECT id FROM mail_messages WHERE dedupe_key=?').bind(inboundKey(row.id,'INBOX',uidValidity,entry.uid)).first()){skipped++;continue;}
        const message=await client.fetchOne(entry.uid,{uid:true,source:true,size:true},{uid:true});
        if(!message||!message.source||message.size>MAX_MAIL){skipped++;continue;}
        await ingestMessage(env,message.source,{folder:'INBOX',uid:entry.uid,uidValidity},{notify:false,accountId:row.id});imported++;
      }
      if(!recentOnly)await env.DB.prepare('INSERT INTO mailbox_backfill(account_id,uid_validity,next_sequence) VALUES(?,?,?) ON CONFLICT(account_id) DO UPDATE SET uid_validity=excluded.uid_validity,next_sequence=excluded.next_sequence').bind(row.id,uidValidity,Math.max(0,next-50)).run();
      if(mailbox.uidNext)ranges.set(row.id,range);
    }finally{lock.release();}
    const at=new Date().toISOString();if(!recentOnly||imported||row.last_sync_error||!row.last_sync_at)await env.DB.prepare('UPDATE mailbox_accounts SET last_sync_at=?,last_sync_error=NULL WHERE id=? AND updated_at=?').bind(at,row.id,row.updated_at).run();
    if(imported>0)await notifyOwner(env,'mail',{badge:await unreadMailCount(env,0)}).catch(()=>({sent:0,failed:0,removed:0}));
    return {checked,imported,skipped,message:`${imported} neue E-Mail${imported===1?'':'s'} übernommen; ${skipped} bereits vorhanden oder übersprungen.`};
  }catch(error){
    const detail=text(error?.code??error?.name??'Abruffehler',100);await env.DB.prepare('UPDATE mailbox_accounts SET last_sync_error=? WHERE id=? AND updated_at=?').bind(detail,row.id,row.updated_at).run();throw error instanceof AppError?error:connectionError('IMAP-Abruf',error);
  }finally{await client.logout().catch(()=>{});}
}

async function saveAccount(env,input){
  const id=input.create===true?null:accountIdFor(input.accountId),old=id===null?null:await findAccount(env,id),email=text(input.email,320).toLowerCase(),username=text(input.username,320);
  if(id!==null&&id!==1)need(old,'Postfach nicht gefunden.',404);
  need(EMAIL.test(email),'Gültige Absenderadresse erforderlich.');need(username.length>0&&username.length<=320,'Postfach-Benutzername fehlt oder ist zu lang.');
  const values={displayName:text(input.displayName||old?.display_name||(await communicationPreferences(env)).name,180),imapHost:text(input.imapHost,253).toLowerCase(),smtpHost:text(input.smtpHost,253).toLowerCase(),imapPort:Number(input.imapPort),smtpPort:Number(input.smtpPort)};
  need(HOST.test(values.imapHost)&&HOST.test(values.smtpHost),'IMAP- und SMTP-Server müssen als Hostname angegeben werden.');
  for(const key of ['imapPort','smtpPort'])need(Number.isSafeInteger(values[key])&&values[key]>=1&&values[key]<=65535,'Serverport ist ungültig.');
  const password=text(input.password,500)?await protect(env,text(input.password,500)):old?.password??'';need(password,'Postfachpasswort fehlt.',400);
  const imapSecure=input.imapSecure===true,smtpSecure=input.smtpSecure===true,syncApproved=input.syncApproved===true,at=new Date().toISOString();
  if(usesMailboxOAuth(old))need(!input.password&&email===old.email&&googleMailboxSettings({email,username,imap_host:values.imapHost,smtp_host:values.smtpHost,imap_port:values.imapPort,smtp_port:values.smtpPort,imap_secure:imapSecure,smtp_secure:smtpSecure}),'Für Google OAuth sind Adresse und Server festgelegt.',409);
  const imapChanged=!old||old.imap_host!==values.imapHost||old.imap_port!==values.imapPort||old.imap_secure!==Number(imapSecure)||old.username!==username||Boolean(text(input.password,500));
  const smtpChanged=!old||old.smtp_host!==values.smtpHost||old.smtp_port!==values.smtpPort||old.smtp_secure!==Number(smtpSecure)||old.username!==username||Boolean(text(input.password,500));
  const duplicate=await env.DB.prepare('SELECT id FROM mailbox_accounts WHERE email=?').bind(email).first();
  need(!duplicate||duplicate.id===id,'Für diese Adresse ist bereits ein Postfach eingerichtet.',409);
  const saved=await env.DB.prepare(`INSERT INTO mailbox_accounts(
    id,email,display_name,imap_host,imap_port,imap_secure,smtp_host,smtp_port,smtp_secure,username,password,sync_approved,imap_verified_at,smtp_verified_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET email=excluded.email,display_name=excluded.display_name,imap_host=excluded.imap_host,imap_port=excluded.imap_port,imap_secure=excluded.imap_secure,smtp_host=excluded.smtp_host,smtp_port=excluded.smtp_port,smtp_secure=excluded.smtp_secure,username=excluded.username,password=excluded.password,sync_approved=excluded.sync_approved,imap_verified_at=excluded.imap_verified_at,smtp_verified_at=excluded.smtp_verified_at,updated_at=excluded.updated_at WHERE mailbox_accounts.updated_at=? ON CONFLICT(email) DO NOTHING RETURNING id`)
    .bind(id,email,values.displayName,values.imapHost,values.imapPort,Number(imapSecure),values.smtpHost,values.smtpPort,Number(smtpSecure),username,password,Number(syncApproved),imapChanged?null:old.imap_verified_at,smtpChanged?null:old.smtp_verified_at,at,old?.updated_at??null).first();
  need(saved,'Postfach wurde zwischenzeitlich geändert oder die Adresse ist bereits eingerichtet. Bitte neu laden.',409);
  return {ok:true,accountId:saved.id,message:'Postfach geschützt gespeichert. IMAP und SMTP separat prüfen.'};
}

function deliveryView(row){return {requestId:row.request_id,messageId:row.message_id,status:row.status,acceptedCount:row.accepted_count,rejectedCount:row.rejected_count,providerMessageId:row.provider_message_id,error:row.error,createdAt:row.created_at,updatedAt:row.updated_at};}
const parse=(value,fallback=[])=>{try{return JSON.parse(value??'')??fallback;}catch{return fallback;}};
// Empfängerfelder akzeptieren „Name <adresse>“, Komma, Semikolon oder Zeilenumbruch.
function recipientList(value,label){
  const items=String(value??'').split(/[,;\n]+/).map(item=>item.trim()).filter(Boolean).map(item=>{const match=/<([^<>]+)>\s*$/.exec(item);return (match?match[1]:item).trim().toLowerCase();});
  need(items.every(item=>item.length<=320&&EMAIL.test(item)),label+': mindestens eine Adresse ist ungültig.');return [...new Set(items)];
}
export async function sendMail(env,input,expectedSender=null,{expectedOrderVersion=null}={}){
  need(input.confirmed===true,'Versand muss ausdrücklich bestätigt werden.');need(UUID.test(input.requestId??''),'Versand-ID fehlt oder ist ungültig.');
  const recipients=recipientList(input.to,'Empfänger'),copies=recipientList(input.cc,'Cc'),blind=recipientList(input.bcc,'Bcc');
  need(recipients.length>=1,'Mindestens eine gültige Empfängeradresse erforderlich.');need(recipients.length+copies.length+blind.length<=20,'Höchstens 20 Empfänger insgesamt (An, Cc und Bcc).');
  const subject=text(input.subject,500),html=sanitizeComposeHtml(typeof input.html==='string'?input.html:''),body=text(input.text,50000)||text(htmlToText(html),50000);need(subject,'Betreff fehlt.');need(body,'Nachrichtentext fehlt.');
  const replyTo=input.replyTo?text(input.replyTo,36):null;need(!replyTo||UUID.test(replyTo),'Antwortbezug ist ungültig.');const original=replyTo?await env.DB.prepare('SELECT * FROM mail_messages WHERE id=? AND synthetic=0').bind(replyTo).first():null;if(replyTo)need(original,'Antwortbezug nicht gefunden.',404);
  const previous=await env.DB.prepare('SELECT * FROM mail_deliveries WHERE request_id=?').bind(input.requestId).first();
  if(previous){need(previous.status==='SENT'||previous.status==='PARTIAL','Dieser Versand ist noch ungeklärt. Kein automatischer Neuversuch; bitte zuerst das Postfach prüfen.',409);return {ok:true,status:previous.status,duplicate:true};}
  const {row,password}=await accountCredentials(env,accountIdFor(input.accountId,original?.account_id??1));need(row.smtp_verified_at,'SMTP-Verbindung zuerst erfolgreich prüfen.',409);
  if(expectedSender)need(row.email.trim().toLowerCase()===expectedSender,'Das Dot-Absenderpostfach wurde geändert.',409);
  const draftId=input.draftId?text(input.draftId,36):null;
  if(draftId)need(UUID.test(draftId),'Entwurfs-ID ist ungültig.');
  const target=await mailOrderTarget(env,input.orderId,recipients);
  need(expectedOrderVersion===null||target?.version===expectedOrderVersion,'Der Auftragsstand wurde vor dem Versand geändert.',409);
  const resolved=await resolveAttachments(env,input.attachments??[],0),files=[];
  for(const item of resolved){const file=await env.BUCKET.get(item.id);need(file&&hash(file.body)===item.sha256,'Anhang „'+item.filename+'“ ist nicht verfügbar oder beschädigt.',503);files.push({...item,content:Buffer.from(file.body),storedId:randomUUID()});}
  need(files.reduce((sum,item)=>sum+item.content.length,0)<=ATTACHMENT_LIMITS.totalBytes,'Anhänge sind zusammen größer als 15 MB.',413);
  const id=randomUUID(),at=new Date().toISOString(),key='OUTBOUND:'+input.requestId,providerId='<'+input.requestId+'@white-gloss.local>';
  const originalRender=original&&!original.message_id_header?await env.DB.prepare('SELECT message_id_header,references_header FROM mail_message_render WHERE message_id=?').bind(original.id).first():null;
  const inReplyTo=original?.message_id_header||originalRender?.message_id_header||null,references=inReplyTo?[original.references_header||originalRender?.references_header,inReplyTo].filter(Boolean).join(' ').split(/\s+/).slice(-20).join(' '):null;
  // Jeder Versandanhang erhält eine eigene Archivkopie. Uploads und ihre Bereinigung berühren den Nachweis nie.
  const copied=[];try{for(const file of files){await env.BUCKET.put(file.storedId,file.content,{httpMetadata:{contentType:file.mime}});copied.push(file.storedId);}}catch(error){for(const storedId of copied)await env.BUCKET.delete(storedId).catch(()=>{});throw error;}
  const statements=[
    env.DB.prepare(`INSERT INTO mail_messages(id,dedupe_key,synthetic,direction,folder,uid,uid_validity,message_id_hash,from_name,from_address,to_json,subject,text_body,html_body,received_at,imported_at,cc_json,bcc_json,message_id_header,references_header,account_id)
      VALUES(?,?,0,'OUTBOUND','Sent',NULL,NULL,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,key,hash(providerId),row.display_name,row.email,JSON.stringify(recipients.map(address=>({name:'',address}))),subject,body,html,at,at,JSON.stringify(copies.map(address=>({name:'',address}))),JSON.stringify(blind.map(address=>({name:'',address}))),providerId,references,row.id),
    env.DB.prepare("INSERT INTO mail_deliveries(request_id,message_id,status,created_at,updated_at) VALUES(?,?,'PENDING',?,?)").bind(input.requestId,id,at,at),
    ...mailOrderStatement(env,target,id,at),
    ...files.map(file=>env.DB.prepare('INSERT INTO mail_attachments(id,message_id,filename,mime,size,sha256,archived,document_id,inline) VALUES(?,?,?,?,?,?,1,NULL,0)').bind(file.storedId,id,file.filename,file.mime,file.content.length,file.sha256))
  ];if(original?.message_id_hash)statements.push(env.DB.prepare('INSERT INTO mail_thread_links VALUES(?,?)').bind(id,original.message_id_hash));
  if(draftId)statements.unshift(env.DB.prepare(`INSERT INTO mail_draft_send_claims(draft_id,request_id)
    VALUES((SELECT id FROM mail_drafts WHERE id=? AND synthetic=0),?)`).bind(draftId,input.requestId));
  try{await env.DB.batch(statements);}catch(error){for(const storedId of copied)await env.BUCKET.delete(storedId).catch(()=>{});throw error;}
  const message={from:row.display_name?`"${row.display_name.replace(/["\\\r\n]/g,'')}" <${row.email}>`:row.email,to:recipients.join(', '),...(copies.length?{cc:copies.join(', ')}:{}),...(blind.length?{bcc:blind.join(', ')}:{}),subject,text:body,...(html?{html:outboundHtml(html)}:{}),messageId:providerId,...(inReplyTo?{inReplyTo,references}:{}),...(files.length?{attachments:files.map(file=>({filename:file.filename,content:file.content,contentType:file.mime}))}:{})};
  // Recheck immediately before SMTP; a concurrent block/change cancels this attempt.
  try{guardMailOrder(env,target);}catch(error){await env.DB.prepare("UPDATE mail_deliveries SET status='FAILED',error=?,updated_at=? WHERE request_id=?").bind(error.message,new Date().toISOString(),input.requestId).run();throw error;}
  const transporter=env.MAILBOX_ADAPTERS?.sendMail?null:nodemailer.createTransport(smtpConfig(row,password));
  try{
    const result=transporter?await transporter.sendMail(message):await env.MAILBOX_ADAPTERS.sendMail(smtpConfig(row,password),message);
    const accepted=Array.isArray(result.accepted)?result.accepted:[],rejected=Array.isArray(result.rejected)?result.rejected:[],status=accepted.length&&rejected.length?'PARTIAL':accepted.length?'SENT':'FAILED',updatedAt=new Date().toISOString();
    await env.DB.prepare('UPDATE mail_deliveries SET status=?,accepted_count=?,rejected_count=?,provider_message_id=?,provider_response=?,error=?,updated_at=? WHERE request_id=?').bind(status,accepted.length,rejected.length,text(result.messageId,500)||null,text(result.response,500)||null,status==='FAILED'?'SMTP hat keinen Empfänger angenommen. Kein automatischer Neuversuch.':null,updatedAt,input.requestId).run();
    if(status==='SENT'||status==='PARTIAL'){if(input.draftId)await deleteDraft(env,text(input.draftId,36),0);for(const file of files.filter(item=>item.source==='upload'))await deleteUpload(env,{id:file.id},0).catch(()=>{});}
    return {ok:status!=='FAILED',status,acceptedCount:accepted.length,rejectedCount:rejected.length,messageId:id};
  }catch(error){
    const detail='SMTP-Ergebnis ungeklärt. Kein automatischer Neuversuch; bitte zuerst das Postfach prüfen.';
    await env.DB.prepare("UPDATE mail_deliveries SET status='UNKNOWN',error=?,updated_at=? WHERE request_id=?").bind(detail,new Date().toISOString(),input.requestId).run();throw new AppError(detail,502);
  }finally{transporter?.close();}
}

export async function sendDotOrderSignal(env,{accountId,expectedSender,to,requestId,subject,text:body}){
  return sendMail(env,{accountId,to,requestId,subject,text:body,confirmed:true},expectedSender);
}

function previewText(row){const raw=row.text_preview||htmlToText(row.html_preview??'');return String(raw).replace(/\s+/g,' ').trim().slice(0,220);}
function messageView(row,hint){
  return {id:row.id,accountId:row.account_id,direction:row.direction,folder:row.work_folder||row.folder,originalFolder:row.folder,fromName:row.from_name,fromAddress:row.from_address,to:parse(row.to_json),cc:parse(row.cc_json),subject:row.subject,preview:previewText(row),triageSummary:row.triage_summary??'',receivedAt:row.received_at,importedAt:row.imported_at,read:row.direction==='OUTBOUND'||Boolean(row.read_at),flagged:row.flagged===1,attachmentCount:row.attachment_count,receiptCount:row.receipt_count,isReply:Number(row.reference_count??0)>0,crm:hint??null};
}
const partner=row=>row.direction==='INBOUND'?row.from_address:String(parse(row.to_json)[0]?.address??'').toLowerCase();
async function mailboxView(env,synthetic,params){
  const unreadRows=(await env.DB.prepare(`SELECT m.account_id id,COUNT(*) n FROM mail_messages m LEFT JOIN mail_message_state s ON s.message_id=m.id
    WHERE m.synthetic=? AND m.direction='INBOUND' AND s.read_at IS NULL AND COALESCE(s.work_folder,m.folder) NOT IN ('Trash','Spam') GROUP BY m.account_id`).bind(synthetic).all()).results;
  const unreadByAccount=new Map(unreadRows.map(row=>[row.id,Number(row.n)]));
  const accounts=(await env.DB.prepare(`SELECT a.*,p.ai_sort,p.receipt_scan,p.private_mode,h.account_id AS gmail_history FROM mailbox_accounts a
    LEFT JOIN mailbox_automation_policy p ON p.account_id=a.id LEFT JOIN mailbox_gmail_history h ON h.account_id=a.id ORDER BY a.id`).all()).results.map(row=>({
      ...publicAccount(row),gmailHistory:Boolean(row.gmail_history),aiSort:row.ai_sort!==0,receiptScan:row.receipt_scan!==0,privateMode:row.private_mode===1,unread:unreadByAccount.get(row.id)??0}));
  const account=accounts.find(item=>item.id===1)??null,query={...listQuery(params),accountId:accountIdFor(params.get('accountId'),null)};
  const page=await listMessages(env,synthetic,query),hints=await crmHints(env,synthetic,page.messages.map(partner));
  const deliveries=(await env.DB.prepare('SELECT d.* FROM mail_deliveries d JOIN mail_messages m ON m.id=d.message_id WHERE m.synthetic=? ORDER BY d.created_at DESC LIMIT 50').bind(synthetic).all()).results.map(deliveryView);
  const counts=await folderCounts(env,synthetic,query.accountId);
  const categoryCounts=params.get('categories')==='true'||query.category?await mailCategoryCounts(env,synthetic,query.accountId):{};
  const totalUnread=(query.accountId===null?counts:await folderCounts(env,synthetic)).Unread.total;
  const smartCounts=await smartMailCounts(env,synthetic,query.accountId);
  const actionRequired=query.accountId===null?smartCounts.action:await smartMailActionCount(env,synthetic);
  const importantPage=await listMessages(env,synthetic,{view:'all',q:'',filter:'all',sort:'newest',offset:0,limit:12,accountId:query.accountId,important:true});
  const importantHints=await crmHints(env,synthetic,importantPage.messages.map(partner));
  const login=await loginMailSummary(env,synthetic,params.get('user')||null);
  return {account,accounts,totalUnread,actionRequired,smartCounts,smartTabs:MAIL_SMART_TABS,messages:page.messages.map(row=>messageView(row,hints.get(partner(row)))),total:page.total,offset:page.offset,limit:page.limit,query:{folder:query.view,q:query.q,filter:query.filter,sort:query.sort,category:query.category,smart:query.smart},counts,categories:MAIL_CATEGORIES,categoryCounts,deliveries,limits:{attachmentBytes:ATTACHMENT_LIMITS.fileBytes,totalBytes:ATTACHMENT_LIMITS.totalBytes,files:ATTACHMENT_LIMITS.files},important:importantPage.messages.map(row=>messageView(row,importantHints.get(partner(row)))),importantTotal:importantPage.total,...login,...await centerData(env,synthetic,query.accountId)};
}
async function unreadMailCount(env,synthetic){return (await folderCounts(env,synthetic)).Unread.total;}
async function loginMailSummary(env,synthetic,userKey){
  const previousLoginAt=userKey?await previousUserLogin(env,userKey):null;
  if(!previousLoginAt)return {previousLoginAt:null,newSinceLogin:0};
  const since=new Date(previousLoginAt).toISOString();
  const row=await env.DB.prepare(`SELECT COUNT(*) n FROM mail_messages m LEFT JOIN mail_message_state s ON s.message_id=m.id
    WHERE m.synthetic=? AND m.direction='INBOUND' AND COALESCE(s.work_folder,m.folder) NOT IN ('Trash','Spam') AND m.folder NOT IN ('Trash','Spam') AND m.received_at>?`).bind(synthetic,since).first();
  return {previousLoginAt,newSinceLogin:Number(row?.n??0)};
}
async function detailRow(env,id,synthetic){
  const row=await env.DB.prepare(`SELECT m.*,(CASE WHEN ${MAIL_INFORMATIONAL_SQL} OR ${MAIL_MARKETING_SQL} THEN NULL ELSE ${MAIL_CATEGORY_SQL} END) AS resolved_category,substr(m.text_body,1,600) text_preview,'' html_preview,s.read_at,s.flagged,s.work_folder,(SELECT COUNT(*) FROM mail_thread_links l WHERE l.message_id=m.id) reference_count FROM mail_messages m LEFT JOIN mail_message_state s ON s.message_id=m.id WHERE m.id=? AND m.synthetic=?`).bind(id,synthetic).first();
  need(row,'E-Mail nicht gefunden.',404);return row;
}
// Liest eine ältere Nachricht einmalig lesend aus dem Postfach und bereitet HTML und Kopfdaten neu auf.
const REFRESH_RETRY_MS=24*3600000;
async function renderRow(env,id){return env.DB.prepare('SELECT * FROM mail_message_render WHERE message_id=?').bind(id).first();}
function needsRefresh(row,render){
  if(row.direction!=='INBOUND'||row.synthetic===1||Number(row.html_version??1)>=2||!row.uid||!row.uid_validity)return false;
  if(!render)return true;return Boolean(render.error)&&Date.now()-Date.parse(render.fetched_at)>REFRESH_RETRY_MS;
}
async function fetchOriginal(env,row){
  const {row:account,password}=await accountCredentials(env,row.account_id);need(account.imap_verified_at,'IMAP-Verbindung zuerst prüfen.',409);
  if(typeof password!=='string'&&isGmailLocator(row.uid_validity)){
    const original=await gmailMessage(password.accessToken,row.uid_validity.slice(6));
    need(original,'Die Gmail-Originalnachricht ist nicht mehr verfügbar.',404);return original.bytes;
  }
  const config=imapConfig(account,password);
  if(env.MAILBOX_ADAPTERS?.fetchSource)return env.MAILBOX_ADAPTERS.fetchSource(config,{folder:row.folder,uid:row.uid,uidValidity:row.uid_validity});
  const client=new ImapFlow(config);
  try{
    await client.connect();const lock=await client.getMailboxLock(row.folder,{readOnly:true,acquireTimeout:10000});
    try{
      need(String(client.mailbox&&client.mailbox.uidValidity)===String(row.uid_validity),'Die Nachricht liegt nicht mehr unverändert im Postfach.',404);
      const message=await client.fetchOne(row.uid,{uid:true,source:true,size:true},{uid:true});need(message&&message.source&&message.size<=MAX_MAIL,'Die Nachricht liegt nicht mehr im Postfach.',404);return message.source;
    }finally{lock.release();}
  }finally{await client.logout().catch(()=>{});}
}
async function refreshRender(env,row){
  const at=new Date().toISOString();
  try{
    const source=await Promise.race([fetchOriginal(env,row),new Promise((resolve,reject)=>setTimeout(()=>reject(new AppError('Postfach antwortet nicht rechtzeitig.',504)),15000).unref?.())]);
    const parsed=await simpleParser(Buffer.from(source),{skipImageLinks:true,skipTextToHtml:true,skipTextLinks:true,maxHtmlLengthToParse:2000000});
    const inline=(parsed.attachments??[]).map(part=>({contentId:text(part.contentId,300),mime:text(part.contentType,120).toLowerCase(),content:Buffer.from(part.content??[])})).filter(item=>item.contentId&&/^image\/(png|jpeg|gif|webp)$/.test(item.mime)&&item.content.length<=2*1024*1024);
    const messageIdHeader=/^<[^<>\s]{3,900}>$/.test(text(parsed.messageId,1000))?text(parsed.messageId,1000):null,referencesHeader=(Array.isArray(parsed.references)?parsed.references:parsed.references?[parsed.references]:[]).map(value=>text(value,900)).filter(value=>/^<[^<>\s]{3,900}>$/.test(value)).slice(-20).join(' ')||null;
    await env.DB.prepare(`INSERT INTO mail_message_render(message_id,html_body,cc_json,reply_to_json,message_id_header,references_header,fetched_at,error) VALUES(?,?,?,?,?,?,?,NULL)
      ON CONFLICT(message_id) DO UPDATE SET html_body=excluded.html_body,cc_json=excluded.cc_json,reply_to_json=excluded.reply_to_json,message_id_header=excluded.message_id_header,references_header=excluded.references_header,fetched_at=excluded.fetched_at,error=NULL`)
      .bind(row.id,sanitizeInboundHtml(parsed.html,inline),JSON.stringify(addresses(parsed.cc)),JSON.stringify(addresses(parsed.replyTo)),messageIdHeader,referencesHeader,at).run();
  }catch(error){
    const detail=text(error instanceof AppError?error.message:error?.code??error?.name??'Abruf fehlgeschlagen',200);
    await env.DB.prepare(`INSERT INTO mail_message_render(message_id,fetched_at,error) VALUES(?,?,?) ON CONFLICT(message_id) DO UPDATE SET fetched_at=excluded.fetched_at,error=excluded.error`).bind(row.id,at,detail).run();
  }
  return renderRow(env,row.id);
}
// Effektive Darstellung: Neuaufbereitung (falls vorhanden) vor dem ursprünglich gespeicherten Text.
async function effectiveRow(env,row){
  let render=await renderRow(env,row.id);if(needsRefresh(row,render))render=await refreshRender(env,row);
  if(!render||render.error||render.html_body===null)return {row,render};
  return {row:{...row,html_body:render.html_body||row.html_body,cc_json:render.cc_json??row.cc_json,reply_to_json:render.reply_to_json??row.reply_to_json,message_id_header:row.message_id_header||render.message_id_header},render};
}
const incomingFormats=new Set([...Object.keys(UPLOAD_MIMES),'application/zip','application/json','application/msword','application/vnd.ms-excel','application/vnd.ms-powerpoint','application/vnd.oasis.opendocument.text','application/vnd.oasis.opendocument.spreadsheet','application/vnd.oasis.opendocument.presentation','image/gif','audio/mpeg','audio/ogg','audio/wav','audio/mp4','video/mp4','video/webm']);
async function validIncoming(bytes,mime){
  if(!bytes.length||bytes.length>MAX_ATTACHMENT||!incomingFormats.has(mime))return false;
  if(MIMES[mime])return validAttachment(bytes,mime);
  if(UPLOAD_MIMES[mime])return validUpload(bytes,mime);
  if(mime==='application/json'){try{JSON.parse(bytes.toString('utf8'));return true;}catch{return false;}}
  if(mime==='application/zip'||mime.startsWith('application/vnd.oasis.'))return bytes.subarray(0,4).equals(Buffer.from('504b0304','hex'));
  if(['application/msword','application/vnd.ms-excel','application/vnd.ms-powerpoint'].includes(mime))return bytes.subarray(0,8).equals(Buffer.from('d0cf11e0a1b11ae1','hex'));
  if(mime==='image/gif')return /^GIF8[79]a$/.test(bytes.toString('ascii',0,6));
  if(mime==='audio/ogg')return bytes.toString('ascii',0,4)==='OggS';
  if(mime==='audio/wav')return bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WAVE';
  if(mime==='audio/mpeg')return bytes.toString('ascii',0,3)==='ID3'||bytes[0]===255&&(bytes[1]&224)===224;
  if(mime==='video/webm')return bytes.subarray(0,4).equals(Buffer.from('1a45dfa3','hex'));
  return bytes.length>=16&&bytes.toString('ascii',4,8)==='ftyp';
}
function recoverable(item,row){
  return !row.synthetic&&row.direction==='INBOUND'&&Boolean(row.uid&&row.uid_validity)&&item.size>0&&item.size<=MAX_ATTACHMENT&&incomingFormats.has(item.mime)&&!MIMES[item.mime];
}
async function recoverOriginalAttachment(env,id,synthetic){
  if(synthetic)return null;
  const item=await env.DB.prepare('SELECT * FROM mail_attachments WHERE id=? AND archived=0').bind(id).first();
  if(!item)return null;
  const row=await detailRow(env,item.message_id,0);if(!recoverable(item,row))return null;
  const source=await fetchOriginal(env,row);need(source?.length&&source.length<=MAX_MAIL,'Originalnachricht nicht verfügbar.',404);
  const parsed=await simpleParser(Buffer.from(source),{skipImageLinks:true,skipHtmlToText:true,skipTextToHtml:true});
  for(const part of parsed.attachments??[]){
    if(part.contentType!==item.mime||part.content?.length!==item.size||hash(part.content)!==item.sha256)continue;
    if(!await validIncoming(part.content,item.mime))return null;
    await env.BUCKET.put(id,part.content,{httpMetadata:{contentType:item.mime}});
    await env.DB.prepare('INSERT OR IGNORE INTO mail_attachment_restorations(attachment_id,restored_at) VALUES(?,?)').bind(id,new Date().toISOString()).run();
    return item;
  }
  return null;
}
async function messageDetail(env,id,synthetic){
  const {row,render}=await effectiveRow(env,await detailRow(env,id,synthetic));
  const attachments=(await env.DB.prepare('SELECT a.*,r.attachment_id restored FROM mail_attachments a LEFT JOIN mail_attachment_restorations r ON r.attachment_id=a.id WHERE a.message_id=? ORDER BY a.filename').bind(id).all()).results.map(item=>({id:item.id,filename:item.filename,mime:item.mime,size:item.size,archived:item.archived===1||Boolean(item.restored),recoverable:item.archived!==1&&!item.restored&&recoverable(item,row),documentId:item.document_id,inline:item.inline===1}));
  const rendered=row.html_body?mailDocument(row.html_body,{images:false}):null;
  const intake=await mailIntakeView(env,row,synthetic);
  const automatedSender=/(?:^|[._-])no[._-]?reply(?:[+._-][^@]*)?@|mailer-daemon|donotreply/i.test(row.from_address??'');
  const hasReceiptDoc=attachments.some(item=>Boolean(item.documentId));
  const genuineInquiry=Boolean(intake)&&row.direction==='INBOUND'&&!automatedSender&&!hasReceiptDoc;
  return {intake:intake?.orderId||intake?.archived||genuineInquiry?intake:null,inlineReply:await inlineReply(env,id,synthetic),message:{actionDone:Boolean(await env.DB.prepare('SELECT 1 FROM mail_action_done WHERE message_id=?').bind(id).first()),...messageView({...row,attachment_count:attachments.length,receipt_count:attachments.filter(item=>item.documentId).length}),bcc:parse(row.bcc_json),replyTo:parse(row.reply_to_json),textBody:row.text_body,hasHtml:Boolean(row.html_body),htmlBody:rendered?rendered.html:'',blockedImages:rendered?rendered.blockedImages:0,threadable:Boolean(row.message_id_header),restored:Boolean(render&&!render.error&&render.html_body!==null),restoreError:render?.error??null},attachments,crm:await crmLinks(env,row,synthetic),thread:await threadMessages(env,row,synthetic)};
}
async function messageDocument(env,id,synthetic,images){
  const stored=await env.DB.prepare('SELECT m.html_body,r.html_body render_html FROM mail_messages m LEFT JOIN mail_message_render r ON r.message_id=m.id AND r.error IS NULL WHERE m.id=? AND m.synthetic=?').bind(id,synthetic).first();
  const html=stored?.render_html||stored?.html_body;need(html,'E-Mail nicht gefunden.',404);
  return new Response(mailDocument(html,{images}).html,{headers:{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':mailDocumentPolicy(images),'X-Frame-Options':'SAMEORIGIN','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
}
// Schlanke Zahl ungelesener Nachrichten für Menü und mobile Leiste.
async function mailboxSummary(env,synthetic,userKey=null){const counts=await folderCounts(env,synthetic);return {unread:counts.Unread.total,inboxUnread:counts.INBOX.unread,actionRequired:await smartMailActionCount(env,synthetic),...await loginMailSummary(env,synthetic,userKey)};}

export async function handleMailbox(env,request,isOwner){
  const url=new URL(request.url),path=url.pathname;if(path!==ROOT&&!path.startsWith(ROOT+'/'))return null;need(isOwner,'Nur für den Betreiber vorgesehen.',403);const synthetic=url.searchParams.get('test')==='true'?1:0;
  const userKey=await sessionIdentity(env,request,Date.now(),false);
  if(request.method==='GET'&&path===ROOT){url.searchParams.set('user',userKey??'');return response(await mailboxView(env,synthetic,url.searchParams));}
  if(request.method==='GET'&&path===ROOT+'/summary')return response(await mailboxSummary(env,synthetic,userKey));
  const view=/^\/api\/mailbox\/message\/([0-9a-f-]{36})\/view$/.exec(path);
  if(request.method==='GET'&&view){need(UUID.test(view[1]),'E-Mail nicht gefunden.',404);return messageDocument(env,view[1],synthetic,url.searchParams.get('images')==='1');}
  if(request.method==='GET'&&path.startsWith(ROOT+'/message/')){const id=path.slice((ROOT+'/message/').length);need(UUID.test(id),'E-Mail nicht gefunden.',404);return response(await messageDetail(env,id,synthetic));}
  if(request.method==='GET'&&path.startsWith(ROOT+'/attachment/')){
    const id=path.slice((ROOT+'/attachment/').length);need(UUID.test(id),'Anhang nicht gefunden.',404);const row=await env.DB.prepare(`SELECT a.filename,a.mime,a.sha256 FROM mail_attachments a JOIN mail_messages m ON m.id=a.message_id WHERE a.id=? AND (a.archived=1 OR EXISTS(SELECT 1 FROM mail_attachment_restorations WHERE attachment_id=a.id)) AND m.synthetic=? UNION ALL SELECT u.filename,u.mime,u.sha256 FROM (${SAVED_MAIL_UPLOADS}) u WHERE u.id=? AND u.synthetic=? LIMIT 1`).bind(id,synthetic,id,synthetic).first()??await recoverOriginalAttachment(env,id,synthetic);need(row,'Anhang nicht gefunden oder nicht unterstützt.',404);
    const file=await env.BUCKET.get(id);need(file&&hash(file.body)===row.sha256,'Anhang nicht verfügbar oder Integritätsprüfung fehlgeschlagen.',503);
    return new Response(file.body,{headers:{'Content-Type':row.mime,'Content-Disposition':(url.searchParams.get('download')==='1'?'attachment':'inline')+"; filename=\"Anhang\"; filename*=UTF-8''"+encodeURIComponent(row.filename),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
  if(request.method==='POST'&&path===ROOT+'/upload')return response(await storeUpload(env,request,synthetic));
  if(request.method==='POST'&&path===ROOT+'/upload/delete')return response(await deleteUpload(env,await bodyJSON(request),synthetic));
  if(request.method==='POST'&&path===ROOT+'/state')return response(await changeState(env,await bodyJSON(request),synthetic));
  if(request.method==='POST'&&path===ROOT+'/folder')return response(await createFolder(env,await bodyJSON(request)));
  // Ordner sind nicht nach Test- und Live-Bereich getrennt; Löschen ist daher nur im Live-Bereich möglich.
  if(request.method==='POST'&&path===ROOT+'/folder/delete'){const input=await bodyJSON(request);need(!synthetic,'Im Testbereich können keine Ordner entfernt werden.',409);return response(await deleteFolder(env,input));}
  if(request.method==='POST'&&path===ROOT+'/note')return response(await saveNote(env,await bodyJSON(request),synthetic));
  if(request.method==='POST'&&path===ROOT+'/note/delete')return response(await deleteNote(env,await bodyJSON(request),synthetic));
  if(request.method==='GET'&&path===ROOT+'/task-alarms'){
    const {results}=await env.DB.prepare("SELECT t.id,t.title,t.message_id AS messageId,t.whatsapp_message_id AS whatsappMessageId,t.due_date AS due,t.due_time AS time,t.important,o.wg FROM mail_tasks t LEFT JOIN orders o ON o.id=t.order_id WHERE t.synthetic=? AND t.done=0 AND t.remind=1 AND t.due_date BETWEEN date('now','-2 days') AND date('now','+2 days') ORDER BY t.due_date,t.due_time").bind(synthetic).all();
    return response({tasks:results.map(row=>({...row,important:Boolean(row.important),remind:true}))});
  }
  if(request.method==='POST'&&path===ROOT+'/task')return response(await saveTask(env,await bodyJSON(request),synthetic));
  if(request.method==='POST'&&path===ROOT+'/task/done')return response(await setTaskDone(env,await bodyJSON(request),synthetic));
  if(request.method==='POST'&&path===ROOT+'/task/delete')return response(await deleteTask(env,await bodyJSON(request),synthetic));
  if(request.method==='POST'&&path===ROOT+'/reply-draft')return response(await saveInlineReply(env,await bodyJSON(request,120000),synthetic));
  if(request.method==='POST'&&path===ROOT+'/draft'){const input=await bodyJSON(request,400000);const id=accountIdFor(input.accountId,null);if(id!==null)need(await findAccount(env,id),'Postfach nicht gefunden.',404);return response(await saveDraft(env,{...input,accountId:id},synthetic));}
  if(request.method==='POST'&&path===ROOT+'/draft/delete'){const input=await bodyJSON(request);return response(await deleteDraft(env,text(input.id,36),synthetic));}
  if(request.method==='POST'&&path===ROOT+'/intake')return response(await createMailIntake(env,await bodyJSON(request),synthetic));
  if(path===ROOT+'/communication-preferences'){
    if(request.method==='GET')return response(await communicationPreferences(env));
    if(request.method==='POST'){need(!synthetic,'Vorlagen im Livebereich verwalten.',409);return response(await saveCommunicationPreferences(env,await bodyJSON(request)));}
  }
  if(request.method==='POST'&&path===ROOT+'/link-order'){
    const {messageId,orderId}=await bodyJSON(request);
    const row=await detailRow(env,messageId,synthetic);
    need(row.direction==='INBOUND'&&orderId,'E-Mail oder Auftrag nicht gefunden.',404);
    need(!await env.DB.prepare('SELECT 1 FROM mailbox_automation_policy WHERE account_id=? AND private_mode=1').bind(row.account_id).first(),'Private Postfächer werden nicht mit Aufträgen verknüpft.',403);
    const target=await mailOrderTarget(env,orderId,[row.from_address.toLowerCase()],synthetic);
    guardMailOrder(env,target);
    await env.DB.prepare(`INSERT INTO mail_order_links VALUES(?,?,?,?) ON CONFLICT(message_id) DO NOTHING`).bind(row.id,target.id,target.email,new Date().toISOString()).run();
    const link=await env.DB.prepare('SELECT order_id FROM mail_order_links WHERE message_id=?').bind(row.id).first();
    need(link.order_id===target.id,'E-Mail ist bereits mit einem anderen Auftrag verknüpft.',409);
    return response({ok:true});
  }
  if(request.method==='POST'&&path===ROOT+'/action-done'){
    const {messageId,done}=await bodyJSON(request);
    need(typeof done==='boolean','Bitte einen Handlungsstatus wählen.');
    const row=await detailRow(env,messageId,synthetic);
    need(row?.direction==='INBOUND','E-Mail nicht gefunden.',404);
    if(done)await env.DB.prepare('INSERT OR IGNORE INTO mail_action_done VALUES(?,?)').bind(messageId,new Date().toISOString()).run();
    else await env.DB.prepare('DELETE FROM mail_action_done WHERE message_id=?').bind(messageId).run();
    const [actionRequired,smartCounts]=await Promise.all([smartMailActionCount(env,synthetic),smartMailCounts(env,synthetic,row.account_id)]);
    return response({done,actionRequired,accountAction:smartCounts.action,accountId:row.account_id});
  }
  if(request.method==='POST'&&path===ROOT+'/reply-suggestion')return suggestReply(env,await bodyJSON(request),synthetic);
  if(request.method==='POST'&&path===ROOT+'/settings')return response(await saveAccount(env,await bodyJSON(request,16000)));
  if(request.method==='POST'&&path===ROOT+'/google-disconnect'){
    need(!synthetic,'Postfachzugang bitte im Livebereich verwalten.',409);
    const data=await bodyJSON(request,1000),id=accountIdFor(data.accountId,null);
    need(id&&data.confirmed===true,'Trennen bitte ausdrücklich bestätigen.',400);
    return response(disconnectGoogleMailbox(env,id));
  }
  if(request.method==='POST'&&path===ROOT+'/automation'){
    need(!synthetic,'Postfachfreigaben bitte im Livebereich ändern.',409);
    const data=await bodyJSON(request,1000),id=accountIdFor(data.accountId,null);
    need(id&&await findAccount(env,id),'Postfach nicht gefunden.',404);
    need(['aiSort','receiptScan','privateMode'].every(key=>typeof data[key]==='boolean'),'Postfachfreigaben sind unvollständig.',400);
    const locked=Boolean(await env.DB.prepare('SELECT 1 FROM mailbox_gmail_history WHERE account_id=?').bind(id).first());
    need(!locked||data.privateMode===true,'Private Gmail-Konten bleiben privat. Automatik und Übernahme bleiben aus.',409);
    const privateMode=locked||data.privateMode;
    await env.DB.prepare(`INSERT INTO mailbox_automation_policy VALUES(?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET
      ai_sort=excluded.ai_sort,receipt_scan=excluded.receipt_scan,private_mode=excluded.private_mode`)
      .bind(id,Number(data.aiSort&&!privateMode),Number(data.receiptScan&&!privateMode),Number(privateMode)).run();
    return response({ok:true,message:'Postfachfreigaben gespeichert.'});
  }
  if(request.method==='POST'&&path===ROOT+'/check'){const input=await bodyJSON(request);return response(await checkMailbox(env,input.kind,input.accountId));}
  if(request.method==='POST'&&path===ROOT+'/sync'){const input=await bodyJSON(request);need(!synthetic,'Im Testbereich wird kein echtes Postfach abgerufen.',409);return response(await syncMailbox(env,{accountId:input.accountId}));}
  if(request.method==='POST'&&path===ROOT+'/send'){const input=await bodyJSON(request,400000);need(!synthetic,'Im Testbereich wird keine E-Mail versendet.',409);return response(await sendMail(env,input));}
  return response({error:'Funktion nicht gefunden.'},404);
}

export function berlinClock(now=new Date()){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).formatToParts(now).filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));
  return {day:`${parts.year}-${parts.month}-${parts.day}`,time:`${parts.hour}:${parts.minute}`};
}
export async function remindDueTasks(env,now=new Date()){
  const clock=berlinClock(now),at=new Date(now).toISOString(),stale=new Date(+now-10*60000).toISOString();
  await env.DB.prepare("UPDATE mail_tasks SET reminder_state='unknown',reminder_error='Der letzte Push-Versuch wurde nicht abgeschlossen. Bitte prüfen und bei Bedarf erneut vormerken.',reminder_claim=NULL WHERE reminder_state='sending' AND reminder_attempt_at<?").bind(stale).run();
  const claim=randomUUID();
  // Claim before any provider await: overlapping runs cannot emit the same reminder twice.
  await env.DB.prepare(`UPDATE mail_tasks SET reminder_state='sending',reminder_claim=?,reminder_attempt_at=?,reminder_error=NULL WHERE id IN
    (SELECT id FROM mail_tasks WHERE synthetic=0 AND done=0 AND remind=1 AND reminded_at IS NULL AND reminder_state='scheduled' AND due_date IS NOT NULL AND due_time IS NOT NULL AND (due_date<? OR (due_date=? AND due_time<=?)) ORDER BY due_date,due_time LIMIT 100)`).bind(claim,at,clock.day,clock.day,clock.time).run();
  const due=(await env.DB.prepare('SELECT t.id,t.title,t.important,t.message_id AS messageId,t.whatsapp_message_id AS whatsappMessageId,o.wg FROM mail_tasks t LEFT JOIN orders o ON o.id=t.order_id WHERE t.reminder_claim=? AND t.done=0 AND t.remind=1').bind(claim).all()).results;if(!due.length)return 0;
  for(const task of due){
    let result;try{result=await notifyOwner(env,'task',{...task,important:task.important===1});}catch{result=null;}
    const state=result?.sent>0?'accepted':result===null?'unknown':result.failed>0?'failed':'unavailable';
    const detail=state==='accepted'?(result.failed>0?'Mindestens ein Push-Dienst hat die Meldung angenommen; weitere Geräte konnten nicht bestätigt werden.':null):state==='failed'?'Kein Push-Dienst hat die Meldung bestätigt. Geräteverbindung prüfen und erneut vormerken.':state==='unavailable'?'Kein erreichbares Push-Gerät eingerichtet. Meldungen in den Einstellungen aktivieren und erneut vormerken.':'Push-Ergebnis ist unklar. Geräte prüfen, bevor die Erinnerung erneut vorgemerkt wird.';
    await env.DB.prepare('UPDATE mail_tasks SET reminder_state=?,reminder_error=?,reminded_at=?,reminder_claim=NULL WHERE id=? AND reminder_claim=? AND done=0 AND remind=1').bind(state,detail,state==='accepted'?at:null,task.id,claim).run();
  }
  return due.length;
}
export async function mailboxBackground(env){
  await pruneUploads(env).catch(()=>0);
  await remindDueTasks(env).catch(()=>0);
  const {results:accounts}=await env.DB.prepare('SELECT id FROM mailbox_accounts WHERE sync_approved=1 AND imap_verified_at IS NOT NULL ORDER BY id').all();
  const errors=[];
  for(const {id} of accounts){
    try{await syncMailbox(env,{automatic:true,accountId:id});}
    catch(error){errors.push(error.message);}
  }
  await classifyPendingMail(env).catch(error=>errors.push('KI-Zuordnung: '+error.message));
  if(errors.length)throw new Error(errors.join(' / '));
  return {skipped:accounts.length===0};
}
