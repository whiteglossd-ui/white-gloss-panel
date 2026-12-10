// Beleg-Inbox und manuelle, unverbindliche Zuordnungsentwürfe. Keine Journalbuchung,
// Steuerfestsetzung, Zahlung oder DATEV-Ausgabe wird durch diese Endpunkte ausgelöst.
import {createHash,randomUUID} from 'node:crypto';
import {AppError,need,text} from '../src/domain.mjs';
import {receiptFolder} from './receipt-intake.mjs';
import {receiptBankExceptions} from './bank-accounting.mjs';

const ROOT='/api/accounting';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MIMES={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
export const CATEGORIES=['UNCLEAR','SERVICE_INCOME','PRIVATE_CONTRIBUTION','PRIVATE_WITHDRAWAL','CLEANING_SUPPLIES','RENT','OTHER_EXPENSE','PRIVATE_PAID_EXPENSE'];
export const PAYMENT_PATHS=['UNKNOWN','QONTO_TRANSFER','QONTO_CARD','CASH','CUSTOMER_CARD','PRIVATE','UNPAID'];
export const ACCOUNTING_DOCUMENT_VISIBLE="NOT EXISTS(SELECT 1 FROM accounting_events hidden WHERE hidden.document_id=d.id AND hidden.action='NON_FINANCIAL')";
// Deliberate receipt uploads remain shared; automatic email attachments need release.
// The outer accounting_documents table must use alias d.
export const ADVISOR_DOCUMENT_VISIBLE=`(${ACCOUNTING_DOCUMENT_VISIBLE} AND COALESCE((SELECT e.action='ADVISOR_SHARED' FROM accounting_events e
  WHERE e.document_id=d.id AND e.action IN ('ADVISOR_SHARED','ADVISOR_WITHHELD') ORDER BY e.id DESC LIMIT 1),
  NOT EXISTS(SELECT 1 FROM mail_attachments ma WHERE ma.document_id=d.id)))`;
const response=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

export async function accountingSchema(env){
  await env.DB.batch([
    `CREATE TABLE IF NOT EXISTS accounting_profile(
      id INTEGER PRIMARY KEY CHECK(id=1),legal_form TEXT NOT NULL,profit_method TEXT NOT NULL,
      vat_regime TEXT NOT NULL,vat_timing TEXT NOT NULL,vat_timing_evidence TEXT NOT NULL,
      reserve_mode TEXT NOT NULL CHECK(reserve_mode IN ('OFF','READY')),
      reserve_target_account_id TEXT,reserve_policy TEXT NOT NULL,datev_target TEXT NOT NULL,
      owner_name TEXT NOT NULL,vat_id TEXT NOT NULL)`,
    `INSERT OR IGNORE INTO accounting_profile(id,legal_form,profit_method,vat_regime,vat_timing,vat_timing_evidence,reserve_mode,reserve_target_account_id,reserve_policy,datev_target,owner_name,vat_id) VALUES(1,'SOLE_PROPRIETOR','EUR','REGULAR','IST','USER_CONFIRMED_OFFICIAL_EVIDENCE_PENDING','OFF',NULL,'VAT_COMPONENT_OF_SETTLED_INCOME','DATEV','Lars Marco Hägele','DE465024196')`,
    `CREATE TABLE IF NOT EXISTS accounting_vat_period(
      id INTEGER PRIMARY KEY REFERENCES accounting_profile(id),period TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS accounting_documents(
      id TEXT PRIMARY KEY,synthetic INTEGER NOT NULL CHECK(synthetic IN (0,1)),
      filename TEXT NOT NULL,mime TEXT NOT NULL,sha256 TEXT NOT NULL,size INTEGER NOT NULL,
      received_at TEXT NOT NULL,source TEXT NOT NULL CHECK(source='PANEL'))`,
    'CREATE INDEX IF NOT EXISTS accounting_documents_hash ON accounting_documents(sha256,synthetic)',
    `CREATE TABLE IF NOT EXISTS accounting_classifications(
      id TEXT PRIMARY KEY,document_id TEXT NOT NULL REFERENCES accounting_documents(id),
      version INTEGER NOT NULL CHECK(version>0),category TEXT NOT NULL,payment_path TEXT NOT NULL,
      amount_minor INTEGER,document_date TEXT,partner TEXT NOT NULL,note TEXT NOT NULL,
      created_at TEXT NOT NULL,actor TEXT NOT NULL,UNIQUE(document_id,version))`,
    `CREATE TABLE IF NOT EXISTS accounting_events(
      id INTEGER PRIMARY KEY AUTOINCREMENT,document_id TEXT NOT NULL REFERENCES accounting_documents(id),
      at TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,payload TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS accounting_ai_reviews(
      document_id TEXT PRIMARY KEY REFERENCES accounting_documents(id),status TEXT NOT NULL,
      result_json TEXT NOT NULL DEFAULT '{}',model TEXT NOT NULL DEFAULT '',attempted_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS accounting_ai_content_cache(cache_key TEXT PRIMARY KEY, result_json TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS accounting_cash_entries(
      id TEXT PRIMARY KEY,synthetic INTEGER NOT NULL,kind TEXT NOT NULL CHECK(kind='INCOME'),
      amount_minor INTEGER NOT NULL CHECK(amount_minor>0),entry_date TEXT NOT NULL,
      description TEXT NOT NULL,created_at TEXT NOT NULL,actor TEXT NOT NULL)`,
    ...['accounting_documents','accounting_classifications','accounting_events','accounting_cash_entries'].flatMap(table=>[
      `CREATE TRIGGER IF NOT EXISTS no_${table}_update BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT,'Buchhaltungsnachweise sind unveränderlich'); END`,
      `CREATE TRIGGER IF NOT EXISTS no_${table}_delete BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT,'Buchhaltungsnachweise werden nicht gelöscht'); END`
    ])
  ].map(sql=>env.DB.prepare(sql)));
  // Keep the 12-column profile compatible with the previous release during rollback.
  const inlinePeriod=await env.DB.prepare("SELECT 1 FROM pragma_table_info('accounting_profile') WHERE name='vat_period'").first();
  const period=inlinePeriod?'vat_period':"'MONTHLY'";
  await env.DB.prepare('INSERT OR IGNORE INTO accounting_vat_period(id,period) SELECT id,'+period+' FROM accounting_profile').run();
}

async function bodyJSON(request){
  need(request.headers.get('origin')===new URL(request.url).origin,'Ungültiger Ursprung.',403);
  need(request.headers.get('content-type')?.startsWith('application/json'),'JSON-Eingabe erforderlich.',415);
  const raw=await request.text();need(raw.length<=12000,'Anfrage zu groß.',413);
  try{const value=JSON.parse(raw);need(value&&typeof value==='object'&&!Array.isArray(value),'Ungültige Eingabe.');return value;}
  catch(error){if(error instanceof AppError)throw error;throw new AppError('Ungültige Eingabe.',400);}
}
export const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
async function fileBytes(request){
  need(request.headers.get('origin')===new URL(request.url).origin,'Ungültiger Ursprung.',403);
  const mime=request.headers.get('content-type');need(MIMES[mime],'PDF, JPEG, PNG oder WebP erforderlich.',415);
  const maximum=12*1024*1024;need(Number(request.headers.get('content-length')??0)<=maximum,'Beleg ist zu groß.',413);
  const reader=request.body?.getReader();need(reader,'Belegdatei fehlt.');let size=0;const chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maximum){await reader.cancel();throw new AppError('Beleg darf höchstens 12 MB groß sein.',413);}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}
  const bytes=Buffer.concat(chunks);need(bytes.length>30,'Beleg ist leer oder beschädigt.');
  const valid=mime==='application/pdf'?bytes.subarray(0,5).toString()==='%PDF-':mime==='image/jpeg'?bytes[0]===0xff&&bytes[1]===0xd8&&bytes.at(-2)===0xff&&bytes.at(-1)===0xd9:mime==='image/png'?bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')):bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
  need(valid,'Dateiinhalt passt nicht zum Dateityp.',415);return {bytes,mime};
}
function classification(row){return row?{id:row.id,version:row.version,category:row.category,paymentPath:row.payment_path,amountMinor:row.amount_minor,documentDate:row.document_date,partner:row.partner,note:row.note,createdAt:row.created_at,actor:row.actor}:null;}

export async function handleAccounting(env,request,isOwner){
  const url=new URL(request.url),path=url.pathname;if(path!==ROOT&&!path.startsWith(ROOT+'/'))return null;
  need(isOwner,'Nur für den Betreiber vorgesehen.',403);
  if(path===ROOT+'/cash'&&request.method==='GET'){
    const synthetic=url.searchParams.get('test')==='true'?1:0;
    const entries=(await env.DB.prepare('SELECT id,kind,amount_minor amountMinor,entry_date entryDate,description,created_at createdAt FROM accounting_cash_entries WHERE synthetic=? ORDER BY entry_date DESC,created_at DESC LIMIT 300').bind(synthetic).all()).results;
    const orders=(await env.DB.prepare('SELECT id,wg,data FROM orders WHERE synthetic=? AND json_extract(data,\'$.trash.deletedAt\') IS NULL').bind(synthetic).all()).results;
    const payments=orders.flatMap(row=>{const order=JSON.parse(row.data);return (order.payments??[]).filter(p=>p.method==='Bar'&&!p.cancelledAt).map(p=>({id:p.id,orderId:row.id,wg:row.wg,amountMinor:p.amountCents,entryDate:String(p.at??'').slice(0,10),description:'Barzahlung '+row.wg}));}).sort((a,b)=>b.entryDate.localeCompare(a.entryDate));
    return response({entries,payments});
  }
  if(path===ROOT+'/cash'&&request.method==='POST'){
    const input=await bodyJSON(request),synthetic=url.searchParams.get('test')==='true'?1:0;
    need(UUID.test(input.id??''),'Vorgangs-ID fehlt.');need(input.kind==='INCOME','Nur Bareinnahmen können hier erfasst werden.');
    const amount=Number(input.amountMinor),date=input.entryDate,description=text(input.description,500);
    need(Number.isSafeInteger(amount)&&amount>0&&amount<=1000000000,'Betrag muss centgenau und positiv sein.');need(validDay(date),'Datum ungültig.');need(description.length>=5,'Beschreibung mit mindestens 5 Zeichen erforderlich.');
    const existing=await env.DB.prepare('SELECT * FROM accounting_cash_entries WHERE id=?').bind(input.id).first();
    if(existing){need(existing.synthetic===synthetic&&existing.amount_minor===amount&&existing.entry_date===date&&existing.description===description,'Vorgangs-ID wurde bereits anders verwendet.',409);return response({ok:true,id:input.id,duplicate:true});}
    await env.DB.prepare('INSERT INTO accounting_cash_entries VALUES(?,?,?,?,?,?,?,?)').bind(input.id,synthetic,'INCOME',amount,date,description,new Date().toISOString(),'owner').run();return response({ok:true,id:input.id});
  }
  if(request.method==='POST'&&path===ROOT+'/profile'){
    const {values,previous}=await bodyJSON(request);
    const fields={
      legalForm:['legal_form',['SOLE_PROPRIETOR','PARTNERSHIP','GBR','OHG','KG','CORPORATION','GMBH','UG','FREELANCER']],
      profitMethod:['profit_method',['EUR','CASH_BASIS','BALANCE_SHEET','ACCRUAL']],
      vatRegime:['vat_regime',['REGULAR','STANDARD','SMALL_BUSINESS','EXEMPT']],
      vatTiming:['vat_timing',['IST','CASH','SOLL','ACCRUAL']],
      vatPeriod:['vat_period',['MONTHLY','QUARTERLY','ANNUAL','NONE']],
      vatTimingEvidence:['vat_timing_evidence',['USER_CONFIRMED_OFFICIAL_EVIDENCE_PENDING','OFFICIAL_EVIDENCE_VERIFIED','CONFIRMED','PENDING','UNCONFIRMED']]
    };
    const keys=Object.keys(fields);
    need(values&&previous&&keys.every(key=>fields[key][1].includes(values[key])&&typeof previous[key]==='string'),'Steuerprofil ist unvollständig.');
    const profileKeys=keys.filter(key=>key!=='vatPeriod'),columns=profileKeys.map(key=>fields[key][0]+'=?');
    const [changed]=await env.DB.batch([
      env.DB.prepare('UPDATE accounting_profile SET '+columns.join(',')+' WHERE id=1 AND '+columns.join(' AND ')+
        ' AND EXISTS(SELECT 1 FROM accounting_vat_period WHERE id=1 AND period=?)')
        .bind(...profileKeys.map(k=>values[k]),...profileKeys.map(k=>previous[k]),previous.vatPeriod),
      env.DB.prepare('UPDATE accounting_vat_period SET period=? WHERE id=1 AND changes()=1').bind(values.vatPeriod)
    ]);
    need(changed.meta.changes===1,'Steuerprofil wurde zwischenzeitlich geändert. Bitte neu öffnen.',409);
    return response({ok:true});
  }
  if(request.method==='GET'&&path===ROOT){
    const synthetic=url.searchParams.get('test')==='true'?1:0;
    const profile=await env.DB.prepare('SELECT p.*,v.period AS current_period FROM accounting_profile p JOIN accounting_vat_period v USING(id) WHERE p.id=1').first();
    const docs=(await env.DB.prepare(`SELECT d.*,${ADVISOR_DOCUMENT_VISIBLE} AS advisor_shared,ma.message_id AS mail_message_id, (SELECT COUNT(*) FROM accounting_documents duplicate WHERE duplicate.sha256=d.sha256 AND duplicate.synthetic=d.synthetic) AS duplicate_count,(SELECT x.source FROM receipt_auto_imports x WHERE x.document_id=d.id) AS auto_source
      FROM accounting_documents d LEFT JOIN mail_attachments ma ON ma.document_id=d.id WHERE d.synthetic=? AND ${ACCOUNTING_DOCUMENT_VISIBLE} ORDER BY d.received_at DESC LIMIT 200`).bind(synthetic).all()).results;
    const archive=url.searchParams.get('archive')==='true'?(await env.DB.prepare(`SELECT d.id,d.filename,d.mime,d.received_at receivedAt,d.source,json_extract(e.payload,'$.reason') reason,
      json_extract(e.payload,'$.orderId') orderId,json_extract(e.payload,'$.cloudId') cloudFileId FROM accounting_documents d JOIN accounting_events e ON e.id=(
      SELECT e.id FROM accounting_events e WHERE e.document_id=d.id AND e.action='NON_FINANCIAL' ORDER BY e.id DESC LIMIT 1)
      WHERE d.synthetic=? AND json_extract(e.payload,'$.reason') IN ('invoice','authority','ignored') ORDER BY d.received_at DESC LIMIT 200`).bind(synthetic).all()).results:[];
    const bankExceptions=url.searchParams.get('exceptions')==='true'&&!synthetic?await receiptBankExceptions(env):new Map();
    const result=[];for(const doc of docs){const last=await env.DB.prepare('SELECT * FROM accounting_classifications WHERE document_id=? ORDER BY version DESC LIMIT 1').bind(doc.id).first(),review=await env.DB.prepare('SELECT status,result_json FROM accounting_ai_reviews WHERE document_id=?').bind(doc.id).first();result.push({id:doc.id,filename:doc.filename,mime:doc.mime,size:doc.size,sha256:doc.sha256,receivedAt:doc.received_at,source:doc.mail_message_id||doc.auto_source==='mail'?'EMAIL':doc.auto_source==='whatsapp'||(await env.DB.prepare("SELECT 1 FROM accounting_events WHERE document_id=? AND actor='whatsapp' AND action='RECEIVED' LIMIT 1").bind(doc.id).first())?'WHATSAPP':doc.source,autoImported:Boolean(doc.auto_source),mailMessageId:doc.mail_message_id??null,advisorShared:!!doc.advisor_shared,duplicateCount:doc.duplicate_count,classification:classification(last),aiReview:review?{status:review.status,...JSON.parse(review.result_json)}:null});const item=result.at(-1);Object.assign(item,{bankException:bankExceptions.get(doc.id)??null,folder:bankExceptions.has(doc.id)?'review':receiptFolder({classification:item.classification,review:item.aiReview,receivedAt:item.receivedAt})});}
    return response({profile:{legalForm:profile.legal_form,profitMethod:profile.profit_method,vatRegime:profile.vat_regime,vatTiming:profile.vat_timing,vatPeriod:profile.current_period,vatTimingEvidence:profile.vat_timing_evidence,reserveMode:profile.reserve_mode,reserveTargetAccountId:profile.reserve_target_account_id,reservePolicy:profile.reserve_policy,datevTarget:profile.datev_target,ownerName:profile.owner_name,vatId:profile.vat_id},documents:result,archive});
  }
  if(request.method==='GET'&&path.startsWith(ROOT+'/document/')){
    const id=path.slice((ROOT+'/document/').length);need(UUID.test(id),'Beleg nicht gefunden.',404);
    const row=await env.DB.prepare('SELECT mime,sha256 FROM accounting_documents WHERE id=?').bind(id).first();need(row,'Beleg nicht gefunden.',404);
    const file=await env.BUCKET.get(id);need(file,'Belegarchiv nicht verfügbar.',503);
    need(hash(file.body)===row.sha256,'Belegprüfung fehlgeschlagen.',503);
    return new Response(file.body,{headers:{'Content-Type':row.mime,'Content-Disposition':'inline','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
  if(request.method==='POST'&&path===ROOT+'/document'){
    const {bytes,mime}=await fileBytes(request),id=randomUUID(),at=new Date().toISOString(),digest=hash(bytes),synthetic=url.searchParams.get('test')==='true'?1:0;
    const name=text(url.searchParams.get('name')||'Beleg.'+MIMES[mime],180).replace(/[\\/\u0000-\u001f\u007f]/g,'_');
    await env.BUCKET.put(id,bytes,{httpMetadata:{contentType:mime}});
    try{await env.DB.batch([
      env.DB.prepare('INSERT INTO accounting_documents VALUES(?,?,?,?,?,?,?,?)').bind(id,synthetic,name,mime,digest,bytes.length,at,'PANEL'),
      env.DB.prepare('INSERT INTO accounting_events(document_id,at,actor,action,payload) VALUES(?,?,?,?,?)').bind(id,at,'owner','RECEIVED',JSON.stringify({sha256:digest,size:bytes.length,mime,source:'PANEL'}))
    ]);}catch(error){await env.BUCKET.delete(id).catch(()=>{});throw error;}
    return response({ok:true,id,sha256:digest});
  }
  if(request.method==='POST'&&path===ROOT+'/advisor-share'){
    const input=await bodyJSON(request);need(UUID.test(input.documentId??''),'Beleg nicht gefunden.',404);
    need(typeof input.shared==='boolean','Freigabe muss ausdrücklich gewählt werden.');
    const doc=await env.DB.prepare('SELECT id FROM accounting_documents WHERE id=?').bind(input.documentId).first();need(doc,'Beleg nicht gefunden.',404);
    await env.DB.prepare('INSERT INTO accounting_events(document_id,at,actor,action,payload) VALUES(?,?,?,?,?)')
      .bind(doc.id,new Date().toISOString(),'owner',input.shared?'ADVISOR_SHARED':'ADVISOR_WITHHELD','{}').run();
    return response({ok:true,shared:input.shared});
  }
  if(request.method==='POST'&&path===ROOT+'/classify'){
    const input=await bodyJSON(request);need(UUID.test(input.documentId??''),'Beleg nicht gefunden.',404);
    const doc=await env.DB.prepare('SELECT id FROM accounting_documents WHERE id=?').bind(input.documentId).first();need(doc,'Beleg nicht gefunden.',404);
    need(CATEGORIES.includes(input.category),'Kategorie ungültig.');need(PAYMENT_PATHS.includes(input.paymentPath),'Zahlungsweg ungültig.');
    const amount=input.amountMinor===null||input.amountMinor===''||input.amountMinor===undefined?null:Number(input.amountMinor);
    need(amount===null||(Number.isSafeInteger(amount)&&amount>=0&&amount<=1000000000),'Betrag muss centgenau sein.');
    const date=input.documentDate||null;need(date===null||validDay(date),'Belegdatum ungültig.');
    const partner=text(input.partner,180),note=text(input.note,800),at=new Date().toISOString(),id=randomUUID();
    // INSERT ... SELECT makes the optimistic version check and event insertion atomic.
    const result=await env.DB.batch([
      env.DB.prepare(`INSERT INTO accounting_classifications(id,document_id,version,category,payment_path,amount_minor,document_date,partner,note,created_at,actor)
        SELECT ?,?,COALESCE(MAX(version),0)+1,?,?,?,?,?,? ,?,'owner' FROM accounting_classifications WHERE document_id=?
        HAVING COALESCE(MAX(version),0)=?`).bind(id,doc.id,input.category,input.paymentPath,amount,date,partner,note,at,doc.id,input.version??0),
      env.DB.prepare(`INSERT INTO accounting_events(document_id,at,actor,action,payload)
        SELECT ?,?,?,?,? WHERE changes()=1`).bind(doc.id,at,'owner','CLASSIFIED',JSON.stringify({classificationId:id,category:input.category,paymentPath:input.paymentPath,amountMinor:amount,documentDate:date,partner,note}))
    ]);
    need(result[0].meta.changes===1,'Zuordnung wurde zwischenzeitlich geändert. Bitte neu laden.',409);
    return response({ok:true,id,version:(input.version??0)+1});
  }
  return response({error:'Funktion nicht gefunden.'},404);
}
