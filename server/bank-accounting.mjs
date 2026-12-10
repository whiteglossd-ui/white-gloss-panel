// Read-only Qonto bank inbox. Imports provider revisions and manual classifications;
// it never initiates a transfer or turns a classification into a journal entry.
import {createHash,randomUUID} from 'node:crypto';
import {AppError,need,text} from '../src/domain.mjs';
import {qontoAccess,qontoJSON,qontoRequest,uuid,observeQontoWrite} from './qonto.mjs';
import {ACCOUNTING_DOCUMENT_VISIBLE} from './accounting.mjs';
import {permitsReceiptAutomation} from './mailbox-policy.mjs';
import {collectReceiptHunterCandidates} from './receipt-hunter.mjs';
import {receiptAttachmentPrefilter} from './mail-finance.mjs';
import {confirmedVendorRule,learnVendorRule,vendorAlias} from './vendor-rules.mjs';

const ROOT='/api/accounting/bank';
export const CREDIT=['UNCLEAR','SERVICE_B2C','SERVICE_B2B','PRIVATE_CONTRIBUTION','TAX_REFUND','TRANSFER_IN','OTHER_INCOME'];
export const DEBIT=['UNCLEAR','OPERATING_EXPENSE','PRIVATE_WITHDRAWAL','TAX_PAYMENT','TRANSFER_OUT','CARD_FEE','OTHER_OUTGOING'];
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const validISO=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&value.length<=40;
const qontoAttachmentMime=mime=>['application/pdf','image/jpeg','image/png'].includes(mime);

export async function bankAccountingSchema(env){
  await env.DB.batch([
    `CREATE TABLE IF NOT EXISTS accounting_bank_revisions(
      revision_id INTEGER PRIMARY KEY AUTOINCREMENT,organization_id TEXT NOT NULL,account_iban TEXT NOT NULL,
      provider_id TEXT NOT NULL,sha256 TEXT NOT NULL,status TEXT NOT NULL,side TEXT NOT NULL,
      amount_minor INTEGER NOT NULL,currency TEXT NOT NULL,label TEXT NOT NULL,reference TEXT NOT NULL,
      settled_at TEXT,provider_updated_at TEXT NOT NULL,raw_json TEXT NOT NULL,received_at TEXT NOT NULL,
      UNIQUE(organization_id,account_iban,provider_id,sha256))`,
    'CREATE INDEX IF NOT EXISTS accounting_bank_lookup ON accounting_bank_revisions(organization_id,account_iban,provider_id,revision_id)',
    `CREATE TABLE IF NOT EXISTS accounting_bank_classifications(
      id TEXT PRIMARY KEY,bank_revision_id INTEGER NOT NULL REFERENCES accounting_bank_revisions(revision_id),
      version INTEGER NOT NULL,category TEXT NOT NULL,document_id TEXT REFERENCES accounting_documents(id),
      note TEXT NOT NULL,created_at TEXT NOT NULL,actor TEXT NOT NULL,
      UNIQUE(bank_revision_id,version))`,
    `CREATE TABLE IF NOT EXISTS accounting_bank_events(
      id INTEGER PRIMARY KEY AUTOINCREMENT,bank_revision_id INTEGER NOT NULL REFERENCES accounting_bank_revisions(revision_id),
      at TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,payload TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS accounting_bank_attachment_jobs(
      id TEXT PRIMARY KEY,bank_revision_id INTEGER NOT NULL REFERENCES accounting_bank_revisions(revision_id),
      document_id TEXT NOT NULL REFERENCES accounting_documents(id),status TEXT NOT NULL,
      at TEXT NOT NULL,detail TEXT NOT NULL,UNIQUE(bank_revision_id,document_id))`,
    `CREATE TABLE IF NOT EXISTS accounting_bank_attachment_retries(job_id TEXT PRIMARY KEY REFERENCES accounting_bank_attachment_jobs(id), attempts INTEGER NOT NULL, next_at INTEGER NOT NULL)`,
    'CREATE TABLE IF NOT EXISTS accounting_bank_automation_state(id INTEGER PRIMARY KEY CHECK(id=1),last_sync_at TEXT NOT NULL)',
    ...['accounting_bank_revisions','accounting_bank_classifications','accounting_bank_events'].flatMap(table=>[
      `CREATE TRIGGER IF NOT EXISTS no_${table}_update BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT,'Banknachweise sind unveränderlich'); END`,
      `CREATE TRIGGER IF NOT EXISTS no_${table}_delete BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT,'Banknachweise werden nicht gelöscht'); END`
    ])
  ].map(sql=>env.DB.prepare(sql)));
}

async function readJSON(request){need(request.headers.get('origin')===new URL(request.url).origin,'Ungültiger Ursprung.',403);need(request.headers.get('content-type')?.startsWith('application/json'),'JSON-Eingabe erforderlich.',415);const raw=await request.text();need(raw.length<=5000,'Anfrage zu groß.',413);try{const parsed=JSON.parse(raw);need(parsed&&typeof parsed==='object'&&!Array.isArray(parsed),'Ungültige Eingabe.');return parsed;}catch(error){if(error instanceof AppError)throw error;throw new AppError('Ungültige Eingabe.',400);}}

function financialDigest(row){return digest({id:row.id,status:row.status,side:row.side,amount:row.amount_cents,currency:row.currency,settledAt:row.settled_at??null,external:row.is_external_transaction,type:row.operation_type,transfer:row.transfer,income:row.income,attachments:row.attachment_ids,attachmentRequired:row.attachment_required});}
function zeroHold(row){return row.status==='pending'&&row.amount===0&&['card','direct_debit_hold'].includes(JSON.parse(row.raw).operation_type)&&row.label.trim().toUpperCase()==='TEMPORARY HOLD';}
function internalTransferCategory(row,ownAccounts){
  if(row.status!=='completed'||row.amount_minor<=0)return null;
  const raw=JSON.parse(row.raw_json),out=row.side==='debit'&&raw.operation_type==='transfer',incoming=row.side==='credit'&&raw.operation_type==='income';
  if(raw.is_external_transaction!==false||(!out&&!incoming))return null;
  const counterparty=out?raw.transfer:raw.income,iban=counterparty?.counterparty_account_number;
  if(counterparty?.counterparty_account_number_format!=='IBAN'||iban===row.account_iban||!ownAccounts.has(iban))return null;
  return out?'TRANSFER_OUT':'TRANSFER_IN';
}
async function classifyInternalTransfers(env,config){
  const own=new Set(config.qontoAccounts.map(account=>account.iban));
  const rows=(await env.DB.prepare(`SELECT r.* FROM accounting_bank_revisions r WHERE r.organization_id=? AND r.status='completed'
    AND r.account_iban IN (SELECT value FROM json_each(?))
    AND r.revision_id=(SELECT MAX(revision_id) FROM accounting_bank_revisions WHERE organization_id=r.organization_id AND account_iban=r.account_iban AND provider_id=r.provider_id)
    AND NOT EXISTS(SELECT 1 FROM accounting_bank_classifications c WHERE c.bank_revision_id=r.revision_id)`).bind(config.qontoOrganizationId,JSON.stringify([...own])).all()).results;
  let classified=0;
  for(const row of rows){
    const category=internalTransferCategory(row,own);if(!category)continue;
    const id=randomUUID(),at=new Date().toISOString();
    const result=await env.DB.batch([
      env.DB.prepare(`INSERT OR IGNORE INTO accounting_bank_classifications(id,bank_revision_id,version,category,document_id,note,created_at,actor)
        SELECT ?,?,1,?,NULL,'Qonto bestätigt beide Konten als eigene Konten.',?,'system'
        WHERE ?=(SELECT MAX(revision_id) FROM accounting_bank_revisions WHERE organization_id=? AND account_iban=? AND provider_id=?)`).bind(id,row.revision_id,category,at,row.revision_id,row.organization_id,row.account_iban,row.provider_id),
      env.DB.prepare(`INSERT INTO accounting_bank_events(bank_revision_id,at,actor,action,payload)
        SELECT ?,?,'system','AUTO_INTERNAL_TRANSFER',? WHERE changes()=1`).bind(row.revision_id,at,JSON.stringify({id,category}))
    ]);
    classified+=result[0].meta.changes;
  }
  return classified;
}
function normalize(row){
  need(row&&uuid(row.id),'Qonto-Umsatz ohne gültige Kennung.',502);
  need(['credit','debit'].includes(row.side)&&['pending','declined','completed','reversed'].includes(row.status),'Qonto-Umsatzstatus ungültig.',502);
  need(Number.isSafeInteger(row.amount_cents)&&row.amount_cents>=0&&row.amount_cents<=100000000000,'Qonto-Betrag ungültig.',502);
  need(typeof row.currency==='string'&&/^[A-Z]{3}$/.test(row.currency),'Qonto-Währung ungültig.',502);
  need(validISO(row.updated_at),'Qonto-Änderungszeit fehlt.',502);
  need(row.settled_at===null||row.settled_at===undefined||validISO(row.settled_at),'Qonto-Buchungszeit ungültig.',502);
  const raw=JSON.stringify(row);need(raw.length<=30000,'Qonto-Umsatz ist zu umfangreich.',502);
  return {id:row.id,status:row.status,side:row.side,amount:row.amount_cents,currency:row.currency,label:text(row.label,250),reference:text(row.reference,250),settledAt:row.settled_at??null,updatedAt:row.updated_at,raw,sha256:digest(row),financialSha256:financialDigest(row)};
}

async function fetchAccount(config,iban){
  const all=[],seen=new Set();let expected=null;
  for(let page=1;page<=100;page++){
    const params=new URLSearchParams({iban,page:String(page),per_page:'100'});
    for(const status of ['pending','declined','completed','reversed'])params.append('status[]',status);
    const data=await qontoJSON(config,'/v2/transactions?'+params);
    const meta=data.meta;need(Array.isArray(data.transactions)&&meta&&meta.current_page===page&&Number.isInteger(meta.total_pages)&&meta.total_pages>=0&&Number.isInteger(meta.total_count)&&meta.total_count>=0,'Qonto-Umsatzliste ist unvollständig.',502);
    if(expected===null)expected=meta.total_count;else need(expected===meta.total_count,'Qonto-Umsatzliste hat sich während des Abgleichs geändert. Bitte wiederholen.',409);
    for(const remote of data.transactions){const normalized=normalize(remote);need(!seen.has(normalized.id),'Qonto-Umsatz doppelt in der Antwort.',502);seen.add(normalized.id);all.push(normalized);}
    if(page>=Math.max(1,meta.total_pages)){need(all.length===expected,'Qonto-Umsatzliste ist nicht vollständig.',502);return all;}
  }
  throw new AppError('Qonto-Umsatzliste überschreitet die sichere Seitengrenze.',409);
}

export async function syncBankAccounting(env){
  const config=await qontoAccess(env),accounts=config.qontoAccounts;
  need(Array.isArray(accounts)&&accounts.length>0,'Bitte Qonto-Konten erneut prüfen.',409);
  const latest=await env.DB.prepare('SELECT * FROM accounting_bank_revisions WHERE revision_id IN (SELECT MAX(revision_id) FROM accounting_bank_revisions GROUP BY organization_id,account_iban,provider_id)').all();
  const known=new Map(latest.results.map(row=>[row.organization_id+'|'+row.account_iban+'|'+row.provider_id,financialDigest(JSON.parse(row.raw_json))]));
  const additions=[],at=new Date().toISOString();let checked=0;
  for(const account of accounts){need(typeof account.iban==='string'&&/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(account.iban),'Qonto-Konto ist nicht eindeutig.',409);const rows=await fetchAccount(config,account.iban);checked+=rows.length;for(const row of rows){const key=config.qontoOrganizationId+'|'+account.iban+'|'+row.id;if(!zeroHold(row)&&known.get(key)!==row.financialSha256)additions.push({account:account.iban,row});}}
  // All Qonto pages were validated before a single local mutation. A repeated sync
  // only stores changed provider snapshots (unique provider identity + content hash).
  const statements=[];
  for(const item of additions){const r=item.row,account=item.account;statements.push(
    env.DB.prepare(`INSERT OR IGNORE INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(config.qontoOrganizationId,account,r.id,r.sha256,r.status,r.side,r.amount,r.currency,r.label,r.reference,r.settledAt,r.updatedAt,r.raw,at),
    env.DB.prepare(`INSERT INTO accounting_bank_events(bank_revision_id,at,actor,action,payload)
      SELECT last_insert_rowid(),?,?,?,? WHERE changes()=1`).bind(at,'qonto','IMPORTED',JSON.stringify({organizationId:config.qontoOrganizationId,accountIban:account,providerId:r.id,sha256:r.sha256,status:r.status}))
  );}
  const result=statements.length?await env.DB.batch(statements):[];
  const imported=result.reduce((count,statement,index)=>count+(index%2===0?statement.meta.changes:0),0);
  const neutral=await classifyInternalTransfers(env,config),matched=await autoLinkBankDocuments(env,config);
  await env.DB.prepare('INSERT INTO accounting_bank_automation_state(id,last_sync_at) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET last_sync_at=excluded.last_sync_at').bind(new Date().toISOString()).run();
  return {ok:true,checked,imported,matched,neutral,accounts:accounts.length,message:`${checked} Qonto-Umsätze geprüft, ${imported} Stände gespeichert, ${neutral} interne Umbuchungen erkannt, ${matched} Belege zugeordnet. Keine Zahlung ausgelöst.`};
}
export async function bankAccountingBackground(env,now=Date.now()){
  await env.DB.prepare("UPDATE accounting_bank_attachment_jobs SET status='UNKNOWN',detail='Vorgang unterbrochen; Qonto-Anhang vor erneutem Versuch prüfen' WHERE status='PENDING' AND at<?").bind(new Date(now-30*60000).toISOString()).run();
  const due=await env.DB.prepare(`SELECT 1 FROM accounting_bank_attachment_retries r JOIN accounting_bank_attachment_jobs j ON j.id=r.job_id WHERE j.status='RETRYABLE' AND r.next_at<=? LIMIT 1`).bind(now).first();
  if(due){
    try{await retryQontoAttachments(env,await qontoAccess(env),now);}
    catch(error){if(!(error instanceof AppError&&error.status===409))throw error;}
  }
  const state=await env.DB.prepare('SELECT last_sync_at FROM accounting_bank_automation_state WHERE id=1').first();
  if(state&&Date.parse(state.last_sync_at)>now-6*3600000){
    // Receipts often arrive after the bank import. Reconcile local originals on the next background run.
    const candidates=await bankDocumentCandidates(env,bankAmountDateMatch);
    if(!candidates.some(item=>item.matches.length))return {skipped:true};
    const config=await qontoAccess(env);
    return {matched:await autoLinkBankDocuments(env,config)};
  }
  try{return await syncBankAccounting(env);}catch(error){if(error instanceof AppError&&error.status===409&&/Qonto zuerst/.test(error.message))return {skipped:true};throw error;}
}
export async function huntBankReceipts(env,revisionId){
  let config;
  try{config=await qontoAccess(env);}
  catch(error){if(error instanceof AppError&&error.status===409)return {searched:0,imported:0,matched:0,autoLinked:[],skipped:true};throw error;}
  const hunted=await collectReceiptHunterCandidates(env,config,{revisionId});
  const auto=await autoLinkBankDocumentsDetailed(env,config);
  const autoLinked=revisionId?auto.linked.filter(item=>item.revisionId===revisionId):auto.linked;
  return {...hunted,matched:auto.count,autoLinked};
}

const normalizeWords=value=>String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replaceAll('ß','ss').replace(/[^a-z0-9]+/g,' ').trim();
export function bankAmountDateMatch(bank,document,{strict=false}={}){
  if(bank.status!=='completed'||bank.side!=='debit'||bank.currency!=='EUR'||!bank.settled_at||!document.document_date)return false;
  if(!['application/pdf','image/jpeg','image/png','image/webp'].includes(document.mime))return false;
  if(document.payment_path==='AI_REVIEW'&&(document.payment==='cash'||(strict&&document.currency!=='EUR')))return false;
  if(!['QONTO_TRANSFER','QONTO_CARD','AI_REVIEW'].includes(document.payment_path)||!['CLEANING_SUPPLIES','RENT','OTHER_EXPENSE'].includes(document.category))return false;
  const days=(Date.parse(bank.settled_at.slice(0,10))-Date.parse(document.document_date))/86400000;if(!Number.isFinite(days)||Math.abs(days)>(strict?7:14))return false;
  if(!Number.isSafeInteger(document.amount_minor)||document.amount_minor<=0)return false;
  if((strict||document.currency==null||document.currency==='EUR')&&bank.amount_minor===document.amount_minor)return true;
  const alias=vendorAlias(document.partner);
  return !strict&&alias&&alias===vendorAlias(bank.label)&&((document.currency&&document.currency!=='EUR')||Math.abs(bank.amount_minor-document.amount_minor)<=Math.min(500,document.amount_minor*.02));
}
export function bankDocumentMatch(bank,document){
  if(!bankAmountDateMatch(bank,document,{strict:true}))return false;
  const alias=vendorAlias(document.partner);if(alias&&alias===vendorAlias(bank.label))return true;
  const details=normalizeWords(bank.label+' '+bank.reference),partner=normalizeWords(document.partner);
  const reference=normalizeWords(document.invoice_number);
  if(reference.length>=5&&/\d/.test(reference)&&(' '+normalizeWords(bank.reference)+' ').includes(' '+reference+' '))return true;
  const significant=partner.split(' ').filter(word=>word.length>=5&&!['gmbh','rechnung','the','und','firma'].includes(word)),words=new Set(details.split(' '));
  return significant.length>0&&significant.every(word=>words.has(word));
}
function verifiedBankDocumentMatch(bank,document){
  return bankDocumentMatch(bank,document)&&(document.payment_path!=='AI_REVIEW'||Number.isFinite(document.confidence)&&document.confidence>=0.95);
}
async function bankDocumentCandidates(env,match=bankDocumentMatch){
  const bank=(await env.DB.prepare(`SELECT r.*,COALESCE(last.version,0) prior_version,last.note prior_note FROM accounting_bank_revisions r
    LEFT JOIN accounting_bank_classifications last ON last.id=(SELECT id FROM accounting_bank_classifications WHERE bank_revision_id=r.revision_id ORDER BY version DESC LIMIT 1) WHERE r.revision_id IN
    (SELECT MAX(revision_id) FROM accounting_bank_revisions GROUP BY organization_id,account_iban,provider_id)
    AND r.status='completed' AND r.side='debit' AND r.currency='EUR'
    AND (last.id IS NULL OR (last.category='OPERATING_EXPENSE' AND last.document_id IS NULL))
    AND COALESCE((SELECT e.action FROM accounting_bank_events e WHERE e.bank_revision_id=r.revision_id AND e.action IN ('RECEIPT_NOT_REQUIRED','RECEIPT_REQUIRED') ORDER BY e.id DESC LIMIT 1),'')!='RECEIPT_NOT_REQUIRED'
    ORDER BY r.revision_id DESC`).all()).results;
  const documents=(await env.DB.prepare(`SELECT d.*,COALESCE(c.amount_minor,json_extract(ai.result_json,'$.amountMinor')) amount_minor,
      COALESCE(c.document_date,json_extract(ai.result_json,'$.documentDate')) document_date,
      COALESCE(NULLIF(c.partner,''),json_extract(ai.result_json,'$.partner')) partner,
      json_extract(ai.result_json,'$.kind') standard_type,
      json_extract(ai.result_json,'$.netMinor') net_minor,json_extract(ai.result_json,'$.taxMinor') tax_minor,
      json_extract(ai.result_json,'$.currency') currency,json_extract(ai.result_json,'$.payment') payment,
      json_extract(ai.result_json,'$.invoiceNumber') invoice_number,json_extract(ai.result_json,'$.confidence') confidence,
      COALESCE(c.category,'OTHER_EXPENSE') category,COALESCE(c.payment_path,'AI_REVIEW') payment_path
    FROM accounting_documents d LEFT JOIN accounting_classifications c ON c.id=(SELECT id FROM accounting_classifications WHERE document_id=d.id ORDER BY version DESC LIMIT 1)
    LEFT JOIN accounting_ai_reviews ai ON ai.document_id=d.id
    WHERE d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND ${permitsReceiptAutomation} AND (c.id IS NOT NULL OR ai.status='READY' OR (ai.status='REVIEW' AND json_extract(ai.result_json,'$.currency')!='EUR'
      AND json_extract(ai.result_json,'$.confidence')>=0.9 AND json_extract(ai.result_json,'$.incomingInvoice') IS NOT 0
      AND json_extract(ai.result_json,'$.kind') IN ('invoice','receipt')))
    AND NOT EXISTS(SELECT 1 FROM accounting_bank_classifications bc WHERE bc.document_id=d.id)
    ORDER BY d.received_at DESC`).all()).results;
  const byAmount=new Map(),byAlias=new Map();
  for(const doc of documents){
    if(!receiptAttachmentPrefilter({filename:doc.filename,mime:doc.mime,size:doc.size})||/\bWG-000\d{3}\b/i.test(doc.invoice_number??''))continue;
    if(!byAmount.has(doc.amount_minor))byAmount.set(doc.amount_minor,[]);
    byAmount.get(doc.amount_minor).push(doc);
    const alias=vendorAlias(doc.partner);
    if(alias){if(!byAlias.has(alias))byAlias.set(alias,[]);byAlias.get(alias).push(doc); }
  }
  return bank.map(row=>({row,matches:[...new Set([...(byAmount.get(row.amount_minor)??[]),...(byAlias.get(vendorAlias(row.label))??[])])].filter(doc=>match(row,doc))}));
}
export function bankMatchExceptions(candidates){
  const count=new Map(),blocked=new Set();
  for(const {matches} of candidates)for(const doc of matches){
    count.set(doc.id,(count.get(doc.id)??0)+1);
    if(matches.length>1)blocked.add(doc.id);
  }
  return new Map([...count].flatMap(([id,n])=>n>1?[[id,'Mehrere passende Qonto-Abbuchungen']]:blocked.has(id)?[[id,'Mehrere Belege passen zur gleichen Qonto-Abbuchung']]:[]));
}
export async function bankReview(env,candidates){
  candidates??=await bankDocumentCandidates(env,bankAmountDateMatch);
  const exceptions=bankMatchExceptions(candidates);
  return candidates.filter(({row,matches})=>matches.length&&(matches.some(doc=>exceptions.has(doc.id)||!qontoAttachmentMime(doc.mime))||!verifiedBankDocumentMatch(row,matches[0])))
    .map(({row,matches})=>({revisionId:row.revision_id,version:row.prior_version,label:row.label,reference:row.reference,date:row.settled_at,amount:row.amount_minor,
      reason:matches.length>1?'Betrag und Zeitraum passen zu '+matches.length+' Belegen.':exceptions.has(matches[0].id)?'Dieser Beleg passt zu mehreren Abbuchungen.':bankDocumentMatch(row,matches[0])?'Die KI-Belegprüfung liegt unter 95 %. Bitte das Original prüfen.':
        matches[0].amount_minor!==row.amount_minor||matches[0].currency&&matches[0].currency!==row.currency?'Abweichender Betrag oder Fremdwährung. Bitte Wechselkurs und Gebühren abgleichen.':'Zeitraum oder Zahlungspartner bitte abgleichen.',
      documents:matches.map(d=>({id:d.id,name:d.filename,partner:d.partner,date:d.document_date,amount:d.amount_minor,mime:d.mime}))}));
}
export async function receiptBankExceptions(env){
  return bankMatchExceptions(await bankDocumentCandidates(env));
}
function retryDelay(value,now){
  const wait=value&&/^\d+$/.test(value)?Number(value)*1000:value?Date.parse(value)-now:NaN;
  return Math.min(6*3600000,Math.max(30000,Number.isFinite(wait)?wait:15*60000));
}
async function sendBankAttachment(env,config,row,doc,jobId,attempt=1,now=Date.now()){
  const finish=(status,detail)=>env.DB.prepare('UPDATE accounting_bank_attachment_jobs SET status=?,detail=? WHERE id=? AND status=\'PENDING\'').bind(status,detail,jobId).run();
  try{
    const file=await env.BUCKET.get(doc.id);if(!file)throw Error('Belegdatei fehlt.');
    const bytes=Buffer.from(file.body);if(createHash('sha256').update(bytes).digest('hex')!==doc.sha256)throw Error('Belegprüfung fehlgeschlagen.');
    const eligible=await env.DB.prepare(`SELECT 1 FROM accounting_documents d JOIN accounting_bank_attachment_jobs j ON j.document_id=d.id
      JOIN accounting_bank_revisions r ON r.revision_id=j.bank_revision_id
      WHERE j.id=? AND j.status='PENDING' AND d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND ${permitsReceiptAutomation}
      AND r.revision_id=(SELECT MAX(revision_id) FROM accounting_bank_revisions WHERE organization_id=r.organization_id AND account_iban=r.account_iban AND provider_id=r.provider_id)
      AND j.document_id=(SELECT document_id FROM accounting_bank_classifications WHERE bank_revision_id=r.revision_id ORDER BY version DESC LIMIT 1)`).bind(jobId).first();
    if(!eligible){await finish('FAILED','Zuordnung oder Freigabe wurde geändert. Kein Upload.');return;}
    const form=new FormData();form.append('file',new Blob([bytes],{type:doc.mime}),doc.filename);
    const response=await qontoRequest(config,'/v2/transactions/'+encodeURIComponent(row.provider_id)+'/attachments',{method:'POST',body:form,headers:{'X-Qonto-Idempotency-Key':jobId}});
    void response.body?.cancel().catch(()=>{});
    if(response.status===429&&attempt<3){
      const nextAt=now+retryDelay(response.headers.get('retry-after'),now);
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO accounting_bank_attachment_retries VALUES(?,?,?) ON CONFLICT(job_id) DO UPDATE SET attempts=excluded.attempts,next_at=excluded.next_at`).bind(jobId,attempt,nextAt),
        env.DB.prepare("UPDATE accounting_bank_attachment_jobs SET status='RETRYABLE',detail=? WHERE id=? AND status='PENDING'").bind('Qonto-Limit. Wiederholung frühestens '+new Date(nextAt).toISOString(),jobId)
      ]);
    }else{
      await finish(response.ok?'ACCEPTED':response.status>=500?'UNKNOWN':'FAILED','Qonto HTTP '+response.status);
      await observeQontoWrite(env,config,'attachment.write',response.ok?200:response.status).catch(()=>{});
    }
  }catch(error){await finish('UNKNOWN',String(error?.message??'Upload unklar').slice(0,300));}
}

export async function retryQontoAttachments(env,config,now=Date.now()){
  if(!config.qontoOrganizationId||!Array.isArray(config.qontoAccounts))return 0;
  const rows=(await env.DB.prepare(`SELECT j.id AS job_id,t.attempts,r.provider_id,d.id,d.filename,d.mime,d.sha256
    FROM accounting_bank_attachment_retries t JOIN accounting_bank_attachment_jobs j ON j.id=t.job_id
    JOIN accounting_bank_revisions r ON r.revision_id=j.bank_revision_id JOIN accounting_documents d ON d.id=j.document_id
    WHERE j.status='RETRYABLE' AND t.next_at<=? AND t.attempts<3 AND r.organization_id=? AND r.account_iban IN (SELECT value FROM json_each(?))
    ORDER BY t.next_at,j.id LIMIT 8`).bind(now,config.qontoOrganizationId,JSON.stringify(config.qontoAccounts.map(a=>a.iban))).all()).results;
  let attempted=0;
  for(const row of rows){
    const claim=await env.DB.prepare(`UPDATE accounting_bank_attachment_jobs SET status='PENDING',at=? WHERE id=? AND status='RETRYABLE'
      AND EXISTS(SELECT 1 FROM accounting_bank_attachment_retries t WHERE t.job_id=? AND t.attempts=? AND t.next_at<=?)`).bind(new Date(now).toISOString(),row.job_id,row.job_id,row.attempts,now).run();
    if(!claim.meta.changes)continue;
    await sendBankAttachment(env,config,row,row,row.job_id,row.attempts+1,now);attempted++;
  }
  return attempted;
}
export async function autoLinkBankDocumentsDetailed(env,config,candidates){
  if(!candidates){
    const possible=await bankDocumentCandidates(env,bankAmountDateMatch);
    candidates=[];
    for(const entry of possible){
      const learnt=new Set();
      for(const doc of entry.matches)if(bankAmountDateMatch(entry.row,doc,{strict:true})&&await confirmedVendorRule(env,entry.row,doc))learnt.add(doc.id);
      candidates.push({...entry,learnt,matches:entry.matches.filter(doc=>bankDocumentMatch(entry.row,doc)||learnt.has(doc.id))});
    }
  }
  if(config.qontoOrganizationId)candidates=candidates.filter(({row})=>row.organization_id===config.qontoOrganizationId&&config.qontoAccounts?.some(a=>a.iban===row.account_iban));
  const exceptions=bankMatchExceptions(candidates);
  const linked=[];
  for(const {row,matches,learnt} of candidates){if(matches.length!==1||exceptions.has(matches[0].id)||(!verifiedBankDocumentMatch(row,matches[0])&&!learnt?.has(matches[0].id)))continue;
    const provider=JSON.parse(row.raw_json);
    if(provider.attachment_required===false||provider.attachment_ids?.length||provider.attachments?.length)continue;
    const doc=matches[0];if(!qontoAttachmentMime(doc.mime))continue;
    const at=new Date().toISOString(),id=randomUUID(),jobId=randomUUID(),nextVersion=row.prior_version+1;
    const result=await env.DB.batch([
      env.DB.prepare(`INSERT INTO accounting_bank_classifications(id,bank_revision_id,version,category,document_id,note,created_at,actor)
        SELECT ?,?,?,'OPERATING_EXPENSE',?,?,?,'system'
        WHERE COALESCE((SELECT MAX(version) FROM accounting_bank_classifications WHERE bank_revision_id=?),0)=?
        AND ?=(SELECT MAX(revision_id) FROM accounting_bank_revisions WHERE organization_id=? AND account_iban=? AND provider_id=?)
        AND NOT EXISTS(SELECT 1 FROM accounting_bank_classifications WHERE document_id=?)
        AND NOT EXISTS(SELECT 1 FROM qonto_supplier_intake WHERE organization_id=? AND sha256=?)
        AND NOT EXISTS(SELECT 1 FROM accounting_bank_attachment_jobs j JOIN accounting_documents d ON d.id=j.document_id JOIN accounting_bank_revisions r ON r.revision_id=j.bank_revision_id WHERE r.organization_id=? AND d.sha256=?)`).bind(id,row.revision_id,nextVersion,doc.id,row.prior_note||'Automatisch nach Betrag, Datum und Originalbeleg zugeordnet',at,row.revision_id,row.prior_version,row.revision_id,row.organization_id,row.account_iban,row.provider_id,doc.id,row.organization_id,doc.sha256,row.organization_id,doc.sha256),
      env.DB.prepare(`INSERT INTO accounting_bank_events(bank_revision_id,at,actor,action,payload)
        SELECT ?,?,'system','AUTO_MATCHED',? WHERE changes()=1`).bind(row.revision_id,at,JSON.stringify({documentId:doc.id,amountMinor:row.amount_minor})),
      env.DB.prepare(`INSERT INTO accounting_bank_attachment_jobs(id,bank_revision_id,document_id,status,at,detail)
        SELECT ?,?,?,'PENDING',?,'Upload vorbereitet' WHERE changes()=1`).bind(jobId,row.revision_id,doc.id,at)
    ]);
    if(!result[0].meta.changes)continue;
    linked.push({revisionId:row.revision_id,documentId:doc.id,version:nextVersion,partner:doc.partner||row.label,amountMinor:row.amount_minor,label:row.label,filename:doc.filename});
    // Der Upload ist extern und damit nicht atomar mit SQLite. Unklare Ergebnisse
    // werden niemals still erneut gesendet.
    await sendBankAttachment(env,config,row,doc,jobId);
  }
  return {count:linked.length,linked};
}
export async function autoLinkBankDocuments(env,config,candidates){
  return (await autoLinkBankDocumentsDetailed(env,config,candidates)).count;
}
export async function undoAutoLinkedBankDocuments(env,input){
  const list=Array.isArray(input?.items)?input.items:(input?.revisionId?[{revisionId:input.revisionId,documentId:input.documentId}]:[]);
  need(list.length>0&&list.length<=20,'Keine Zuordnung zum Rückgängigmachen angegeben.');
  let undone=0;
  for(const entry of list){
    const revision=Number(entry?.revisionId),documentId=entry?.documentId??null;
    need(Number.isSafeInteger(revision)&&revision>0,'Umsatzkennung ungültig.');
    if(documentId!==null)need(uuid(documentId),'Belegkennung ungültig.');
    const latest=await env.DB.prepare('SELECT version,document_id FROM accounting_bank_classifications WHERE bank_revision_id=? ORDER BY version DESC LIMIT 1').bind(revision).first();
    if(!latest||!latest.document_id||(documentId&&latest.document_id!==documentId))continue;
    const at=new Date().toISOString(),id=randomUUID();
    const res=await env.DB.batch([
      env.DB.prepare(`INSERT INTO accounting_bank_classifications(id,bank_revision_id,version,category,document_id,note,created_at,actor)
        SELECT ?,?,?,'UNCLEAR',NULL,'Automatische Zuordnung rückgängig gemacht',?,'owner'
        WHERE COALESCE((SELECT MAX(version) FROM accounting_bank_classifications WHERE bank_revision_id=?),0)=?`).bind(id,revision,latest.version+1,at,revision,latest.version),
      env.DB.prepare(`INSERT INTO accounting_bank_events(bank_revision_id,at,actor,action,payload)
        SELECT ?,?,'owner','AUTO_MATCH_UNDONE',? WHERE changes()=1`).bind(revision,at,JSON.stringify({id,previousDocumentId:latest.document_id}))
    ]);
    undone+=res[0].meta.changes;
  }
  need(undone>0,'Zuordnung wurde bereits geändert und konnte nicht rückgängig gemacht werden.',409);
  return {ok:true,undone};
}

export async function listBankTransactions(env,ledger=null){
  const rows=(await env.DB.prepare(`SELECT r.* FROM accounting_bank_revisions r WHERE r.revision_id IN
    (SELECT MAX(revision_id) FROM accounting_bank_revisions GROUP BY organization_id,account_iban,provider_id)
    ${ledger?'AND r.organization_id=? AND r.account_iban IN (SELECT value FROM json_each(?))':''}
    ORDER BY COALESCE(r.settled_at,r.provider_updated_at) DESC LIMIT 200`).bind(...(ledger?[ledger.id,ledger.ibans]:[])).all()).results;
  const items=[];for(const r of rows){const c=await env.DB.prepare('SELECT * FROM accounting_bank_classifications WHERE bank_revision_id=? ORDER BY version DESC LIMIT 1').bind(r.revision_id).first(),attachment=await env.DB.prepare('SELECT status,detail FROM accounting_bank_attachment_jobs WHERE bank_revision_id=? ORDER BY at DESC,id DESC LIMIT 1').bind(r.revision_id).first();items.push({revisionId:r.revision_id,accountIban:r.account_iban,providerId:r.provider_id,status:r.status,side:r.side,amountMinor:r.amount_minor,currency:r.currency,label:r.label,reference:r.reference,settledAt:r.settled_at,updatedAt:r.provider_updated_at,classification:c?{version:c.version,category:c.category,documentId:c.document_id,note:c.note,createdAt:c.created_at,actor:c.actor}:null,attachment:attachment??null});}return {items};
}

export async function listTeamBank(env){
  const {items}=await listBankTransactions(env);
  const documents=(await env.DB.prepare(`SELECT d.id,d.filename FROM accounting_documents d WHERE d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE} ORDER BY d.received_at DESC LIMIT 200`).all()).results;
  return {items,documents};
}

export async function classifyBank(env,request,authorize=()=>'owner',review=false){
  const input=await readJSON(request),revision=Number(input.revisionId);need(Number.isSafeInteger(revision)&&revision>0,'Umsatz nicht gefunden.',404);
  const row=await env.DB.prepare('SELECT * FROM accounting_bank_revisions WHERE revision_id=?').bind(revision).first();need(row,'Umsatz nicht gefunden.',404);
  const latest=await env.DB.prepare('SELECT MAX(revision_id) AS id FROM accounting_bank_revisions WHERE organization_id=? AND account_iban=? AND provider_id=?').bind(row.organization_id,row.account_iban,row.provider_id).first();
  need(latest.id===revision,'Qonto-Umsatz wurde geändert. Bitte neu prüfen.',409);
  need((row.side==='credit'?CREDIT:DEBIT).includes(input.category),'Kategorie passt nicht zur Umsatzrichtung.');
  const documentId=input.documentId||null;if(documentId){need(uuid(documentId),'Beleg nicht gefunden.',404);need(await env.DB.prepare(`SELECT d.id FROM accounting_documents d WHERE d.id=? AND d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE}`).bind(documentId).first(),'Beleg nicht gefunden.',404);}
  const attach=input.attach===true;
  need(!attach||review,'Upload ist nur beim bestätigten Belegvorschlag möglich.',403);
  const prior=review&&input.note==null?await env.DB.prepare('SELECT note FROM accounting_bank_classifications WHERE bank_revision_id=? ORDER BY version DESC LIMIT 1').bind(revision).first():null;
  const note=text(input.note??prior?.note,800),at=new Date().toISOString(),id=randomUUID(),version=Number(input.version??0);
  need(Number.isSafeInteger(version)&&version>=0,'Version ungültig.');
  if(review){
    need(documentId&&input.category==='OPERATING_EXPENSE','Unzulässige Zuordnung.');
    const options=await bankReview(env);
    need(options.some(item=>item.revisionId===revision&&item.version===version&&item.documents.some(d=>d.id===documentId)),'Vorschlag wurde geändert. Bitte erneut prüfen.',409);
  }
  let config=null,doc=null,jobId=null;
  if(attach){
    const remote=JSON.parse(row.raw_json);
    need(!remote.attachment_ids?.length&&!remote.attachments?.length,'Qonto führt bereits einen Anhang. Bitte zuerst abgleichen.',409);
    config=await qontoAccess(env);
    need(config.qontoOrganizationId===row.organization_id&&config.qontoAccounts?.some(account=>account.iban===row.account_iban),'Umsatz gehört nicht zur aktiven Qonto-Verbindung.',409);
    doc=await env.DB.prepare(`SELECT d.* FROM accounting_documents d WHERE d.id=? AND d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND ${permitsReceiptAutomation}`).bind(documentId).first();
    need(doc&&qontoAttachmentMime(doc.mime)&&/^[a-f0-9]{64}$/.test(doc.sha256),'Qonto akzeptiert PDF, JPEG oder PNG. Beleg oder Freigabe prüfen.',409);
    jobId=randomUUID();
  }
  const actor=authorize();
  const result=await env.DB.batch([
    env.DB.prepare(`INSERT INTO accounting_bank_classifications(id,bank_revision_id,version,category,document_id,note,created_at,actor)
      SELECT ?,?,COALESCE(MAX(version),0)+1,?,?,?,?,? FROM accounting_bank_classifications WHERE bank_revision_id=?
      HAVING COALESCE(MAX(version),0)=? AND ?=(SELECT MAX(revision_id) FROM accounting_bank_revisions WHERE organization_id=? AND account_iban=? AND provider_id=?) AND (?=0 OR NOT EXISTS(SELECT 1 FROM accounting_bank_classifications WHERE document_id=?))
        AND (?=0 OR (NOT EXISTS(SELECT 1 FROM qonto_supplier_intake WHERE organization_id=? AND sha256=?)
        AND NOT EXISTS(SELECT 1 FROM accounting_bank_attachment_jobs j JOIN accounting_documents d ON d.id=j.document_id JOIN accounting_bank_revisions r ON r.revision_id=j.bank_revision_id WHERE r.organization_id=? AND d.sha256=?)))`)
        .bind(id,revision,input.category,documentId,note,at,actor,revision,version,revision,row.organization_id,row.account_iban,row.provider_id,Number(review),documentId,
          Number(attach),row.organization_id,doc?.sha256??null,row.organization_id,doc?.sha256??null),
    env.DB.prepare(`INSERT INTO accounting_bank_events(bank_revision_id,at,actor,action,payload)
      SELECT ?,?,?,?,? WHERE changes()=1`).bind(revision,at,actor,'CLASSIFIED',JSON.stringify({id,category:input.category,documentId,note})),
    ...(jobId?[env.DB.prepare(`INSERT INTO accounting_bank_attachment_jobs(id,bank_revision_id,document_id,status,at,detail)
      SELECT ?,?,?,'PENDING',?,'Vom Betreiber freigegeben' WHERE changes()=1`).bind(jobId,revision,documentId,at)]:[])
  ]);
  need(result[0].meta.changes===1,'Umsatz wurde zwischenzeitlich zugeordnet. Bitte neu laden.',409);
  if(actor==='owner'&&documentId){
    const evidence=await env.DB.prepare(`SELECT c.partner,ai.result_json FROM accounting_documents d
      LEFT JOIN accounting_ai_reviews ai ON ai.document_id=d.id
      LEFT JOIN accounting_classifications c ON c.document_id=d.id AND c.version=(SELECT MAX(x.version) FROM accounting_classifications x WHERE x.document_id=d.id)
      WHERE d.id=? AND ${permitsReceiptAutomation}`).bind(documentId).first();
    if(evidence)await learnVendorRule(env,row,evidence,{category:input.category,neutral:['TRANSFER_IN','TRANSFER_OUT'].includes(input.category),bankClassificationId:id});
  }
  if(!jobId)return json({ok:true,id,version:version+1});
  await sendBankAttachment(env,config,row,doc,jobId);
  const job=await env.DB.prepare('SELECT status,detail FROM accounting_bank_attachment_jobs WHERE id=?').bind(jobId).first();
  return json({ok:true,id,version:version+1,attachment:job});
}

// Compare metadata only: a same-name, same-size attachment is not proof of
// the same original. Never download URLs, change job state or retry a POST here.
async function inspectUnclearAttachment(env,input){
  const revision=Number(input.revisionId);
  need(Number.isSafeInteger(revision)&&revision>0,'Umsatz nicht gefunden.',404);
  const local=await env.DB.prepare(`SELECT r.provider_id,r.organization_id,r.account_iban,d.filename,d.size,d.mime
    FROM accounting_bank_revisions r
    JOIN accounting_bank_attachment_jobs j ON j.bank_revision_id=r.revision_id
    JOIN accounting_documents d ON d.id=j.document_id
    WHERE r.revision_id=? AND r.status='completed' AND j.status='UNKNOWN'
    AND j.id=(SELECT id FROM accounting_bank_attachment_jobs WHERE bank_revision_id=r.revision_id ORDER BY at DESC,id DESC LIMIT 1)
    AND j.document_id=(SELECT document_id FROM accounting_bank_classifications WHERE bank_revision_id=r.revision_id ORDER BY version DESC LIMIT 1)
    AND r.revision_id=(SELECT MAX(revision_id) FROM accounting_bank_revisions WHERE organization_id=r.organization_id AND account_iban=r.account_iban AND provider_id=r.provider_id)
    AND d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE}`).bind(revision).first();
  need(local&&uuid(local.provider_id),'Keine aktuelle unklare Qonto-Übergabe zu diesem Umsatz.',409);
  const config=await qontoAccess(env);
  need(config.qontoOrganizationId===local.organization_id&&config.qontoAccounts?.some(account=>account.iban===local.account_iban),'Qonto-Umsatz gehört nicht zur aktiven Kontoverbindung.',409);
  let result;
  try{result=await qontoJSON(config,'/v2/transactions/'+encodeURIComponent(local.provider_id)+'/attachments');}
  catch(error){
    if([401,403].includes(error?.providerStatus))throw new AppError('Qonto verweigert den lesenden Zugriff auf Umsatzanhänge.',409);
    throw new AppError('Qonto-Anhänge sind gerade nicht prüfbar. Der Uploadstatus bleibt unverändert.',502);
  }
  need(Array.isArray(result.attachments)&&result.attachments.every(item=>item&&uuid(item.id))
    &&new Set(result.attachments.map(item=>item.id)).size===result.attachments.length,
  'Qonto-Anhangliste konnte nicht geprüft werden.',502);
  const count=result.attachments.filter(item=>item.file_name===local.filename&&
    (typeof item.file_size==='number'||typeof item.file_size==='string'&&/^\d+$/.test(item.file_size))&&
    Number(item.file_size)===local.size&&item.file_content_type===local.mime).length;
  return {attachedCount:result.attachments.length,metadataMatches:count,message:
    count===1?'Ein Anhang passt nach Name, Größe und Dateityp. Bitte Original in Qonto vergleichen.':
    count>1?'Mehrere Anhänge passen anhand der Dateidaten. Bitte Original in Qonto vergleichen.':
    'Kein Anhang mit denselben Dateidaten gefunden. Bitte Qonto prüfen und nicht erneut hochladen.'};
}

export async function handleBankAccounting(env,request,isOwner){
  const path=new URL(request.url).pathname;if(path!==ROOT&&!path.startsWith(ROOT+'/'))return null;
  need(isOwner,'Nur für den Betreiber vorgesehen.',403);
  if(path===ROOT+'/review'){
    const synthetic=new URL(request.url).searchParams.get('test')==='true';
    if(request.method==='GET'){
      if(synthetic)return json({items:[],missing:[],missingCount:0});
      const candidates=await bankDocumentCandidates(env,bankAmountDateMatch);
      const missing=candidates.filter(({row,matches})=>{
        if(matches.length)return false;
        const provider=JSON.parse(row.raw_json);
        return provider.attachment_required!==false&&!provider.attachment_ids?.length&&!provider.attachments?.length;
      });
      return json({items:await bankReview(env,candidates),missingCount:missing.length,missing:missing.slice(0,100).map(({row})=>({label:row.label,reference:row.reference,date:row.settled_at,amount:row.amount_minor,revisionId:row.revision_id}))});
    }
    if(request.method==='POST'){need(!synthetic,'Testbereich enthält keine Bankumsätze.',409);return classifyBank(env,request,undefined,true);}
  }
  if(path===ROOT&&request.method==='GET')return json(await listBankTransactions(env));
  if(path===ROOT+'/hunt'&&request.method==='POST'){
    const input=await readJSON(request);need(new URL(request.url).searchParams.get('test')!=='true','Im Testbereich stehen keine Bankumsätze zur Verfügung.',409);
    need(input.revisionId===undefined||Number.isSafeInteger(input.revisionId)&&input.revisionId>0,'Umsatzkennung ungültig.');
    return json(await huntBankReceipts(env,input.revisionId));
  }
  if(path===ROOT+'/undo'&&request.method==='POST')return json(await undoAutoLinkedBankDocuments(env,await readJSON(request)));
  if(path===ROOT+'/attachment-inspection'&&request.method==='POST')return json(await inspectUnclearAttachment(env,await readJSON(request)));
  if(path===ROOT+'/sync'&&request.method==='POST'){await readJSON(request);return json(await syncBankAccounting(env));}
  if(path===ROOT+'/classify'&&request.method==='POST')return classifyBank(env,request);
  return json({error:'Funktion nicht gefunden.'},404);
}
