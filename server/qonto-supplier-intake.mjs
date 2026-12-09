import {createHash,randomUUID} from 'node:crypto';
import {AppError,need} from '../src/domain.mjs';
import {ACCOUNTING_DOCUMENT_VISIBLE} from './accounting.mjs';
import {permitsReceiptAutomation} from './mailbox-policy.mjs';
import {supplierDraftSchema} from './supplier-drafts.mjs';
import {qontoAccess,qontoJSON,uuid,observeQontoWrite} from './qonto.mjs';

const MAX_PDF=10*1024*1024;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const enabled=env=>env.QONTO_SUPPLIER_INTAKE_ENABLED==='true';
const reply=data=>Response.json(data,{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});

export async function qontoSupplierIntakeSchema(env){
  await supplierDraftSchema(env);
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS qonto_supplier_intake(
    id TEXT PRIMARY KEY,organization_id TEXT NOT NULL,sha256 TEXT NOT NULL,
    document_id TEXT NOT NULL REFERENCES accounting_documents(id),
    state TEXT NOT NULL CHECK(state IN ('PENDING','ACCEPTED','REJECTED','UNKNOWN')),
    supplier_invoice_id TEXT,created_at TEXT NOT NULL,checked_at TEXT,
    UNIQUE(organization_id,sha256))`).run();
}

const stateLabel={
  PENDING:'Übergabe läuft oder wurde unterbrochen. Bitte zuerst in Qonto prüfen.',
  ACCEPTED:'Lieferantenrechnung in Qonto für die Prüfung erfasst. Keine Zahlung ausgelöst.',
  REJECTED:'Qonto hat die Übergabe abgelehnt. Bitte Original und Qonto-Zugang prüfen.',
  UNKNOWN:'Nicht eindeutig bestätigt. Bitte zuerst in Qonto prüfen und nicht erneut hochladen.'
};
function stateResult(state){return {status:state,message:stateLabel[state]};}

async function list(env){
  if(!enabled(env))return reply({enabled:false});
  const config=await qontoAccess(env);
  const documents=(await env.DB.prepare(`SELECT d.id,d.sha256,p.draft FROM accounting_documents d LEFT JOIN qonto_supplier_drafts p ON p.document_id=d.id
    WHERE d.synthetic=0 AND d.mime='application/pdf' AND d.size BETWEEN 1 AND ?
    AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND ${permitsReceiptAutomation} ORDER BY d.received_at DESC LIMIT 200`).bind(MAX_PDF).all()).results;
  const stored=(await env.DB.prepare(`SELECT j.sha256,j.state FROM qonto_supplier_intake j
    WHERE j.organization_id=? AND j.sha256 IN
    (SELECT d.sha256 FROM accounting_documents d WHERE d.synthetic=0 AND d.mime='application/pdf'
      AND d.size BETWEEN 1 AND ? AND ${ACCOUNTING_DOCUMENT_VISIBLE} ORDER BY d.received_at DESC LIMIT 200)`).bind(config.qontoOrganizationId,MAX_PDF).all()).results;
  const states=new Map(stored.map(job=>[job.sha256,job.state]));
  return reply({enabled:true,documents:documents.map(doc=>({id:doc.id,state:states.get(doc.sha256)??null,...(doc.draft?{draft:JSON.parse(doc.draft)}:{})}))});
}

// A provider search is an additional stop, not proof that an unindexed document
// does not exist. The operator must still check Qonto and approve this one original.
async function assertNoSupplierSearchHit(config,invoiceNumber){
  const search=new URLSearchParams({query:invoiceNumber,query_fields:'invoice_number,file_name',page:'1',per_page:'1'});
  let result;
  try{result=await qontoJSON(config,'/v2/supplier_invoices?'+search);}
  catch{throw new AppError('Qonto-Dublettenprüfung nicht erreichbar. Kein Upload erfolgt.',502);}
  const rows=result?.supplier_invoices,meta=result?.meta;
  need(Array.isArray(rows)&&meta?.current_page===1,'Qonto-Dublettenprüfung nicht eindeutig. Kein Upload erfolgt.',502);
  need(rows.length===0,'Qonto hat einen möglichen Treffer zur Rechnungsnummer gefunden. Bitte vorhandenen Beleg prüfen. Kein Upload erfolgt.',409);
  need(meta?.total_count===0&&meta.next_page===null,'Qonto-Dublettenprüfung unvollständig. Kein Upload erfolgt.',502);
}

async function submit(env,request){
  need(enabled(env),'Qonto-Lieferantenimport ist nicht aktiviert.',409);
  need(request.headers.get('origin')===env.PANEL_ORIGIN,'Ungültiger Ursprung.',403);
  need(request.headers.get('content-type')?.startsWith('application/json'),'JSON-Eingabe erforderlich.',415);
  const raw=await request.text();need(raw.length<=1500,'Anfrage zu groß.',413);
  let input;
  try{input=JSON.parse(raw);}catch{throw new AppError('Ungültige Eingabe.',400);}
  return reply(await submitQontoSupplier(env,input));
}

export async function previewQontoSupplier(env,documentId){
  need(enabled(env),'Qonto-Lieferantenimport ist nicht aktiviert.',409);
  const config=await qontoAccess(env);
  const row=await env.DB.prepare(`SELECT d.id,d.sha256,d.filename,p.draft FROM accounting_documents d JOIN qonto_supplier_drafts p ON p.document_id=d.id
    WHERE d.id=? AND d.synthetic=0 AND d.mime='application/pdf' AND d.size BETWEEN 1 AND ?
    AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND ${permitsReceiptAutomation}
    AND NOT EXISTS(SELECT 1 FROM qonto_supplier_intake qi WHERE qi.organization_id=? AND qi.sha256=d.sha256)`)
    .bind(documentId,MAX_PDF,config.qontoOrganizationId).first();
  need(row,'Kein unbearbeiteter Lieferantenentwurf verfügbar.',404);
  const draft=JSON.parse(row.draft);
  return {input:{documentId:row.id,invoiceNumber:draft.invoiceNumber,reviewHash:hash(Buffer.from(JSON.stringify([row.sha256,row.draft,config.qontoOrganizationId])))},
    draft,filename:row.filename};
}

export async function submitQontoSupplier(env,input,{reviewHash=null}={}){
  need(enabled(env),'Qonto-Lieferantenimport ist nicht aktiviert.',409);
  need(input?.confirmedUnpaid===true&&uuid(input?.documentId),'Bitte den Originalbeleg und die unbezahlte Lieferantenrechnung bestätigen.',400);
  const invoiceNumber=typeof input.invoiceNumber==='string'?input.invoiceNumber.normalize('NFKC').trim():'';
  need(invoiceNumber.length>=2&&invoiceNumber.length<=80&&/[\p{L}\p{N}]/u.test(invoiceNumber)&&!/\p{C}/u.test(invoiceNumber),
    'Bitte die Rechnungsnummer aus dem Original eingeben.',400);
  const document=await env.DB.prepare(`SELECT d.* FROM accounting_documents d
    WHERE d.id=? AND d.synthetic=0 AND d.mime='application/pdf' AND d.size BETWEEN 1 AND ?
    AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND ${permitsReceiptAutomation}`).bind(input.documentId,MAX_PDF).first();
  need(document&&/^[a-f0-9]{64}$/.test(document.sha256),'Kein geeignetes echtes PDF vorhanden.',404);
  const prepared=await env.DB.prepare('SELECT draft FROM qonto_supplier_drafts WHERE document_id=?').bind(document.id).first();
  if(prepared)need(JSON.parse(prepared.draft).invoiceNumber===invoiceNumber,'Rechnungsnummer weicht vom vorbereiteten Entwurf ab. Bitte Original prüfen.',409);
  const config=await qontoAccess(env),organization=config.qontoOrganizationId;
  const validateReview=()=>!reviewHash||prepared&&hash(Buffer.from(JSON.stringify([document.sha256,prepared.draft,organization])))===reviewHash;
  need(validateReview(),'Lieferantenentwurf oder Qonto-Organisation wurde seit der Vorschau geändert.',409);
  const existing=()=>env.DB.prepare('SELECT state FROM qonto_supplier_intake WHERE organization_id=? AND sha256=?').bind(organization,document.sha256).first();
  const prior=await existing();
  if(prior)return stateResult(prior.state);
  const object=await env.BUCKET.get(document.id),bytes=object&&Buffer.from(object.body);
  need(bytes&&bytes.length===document.size&&bytes.subarray(0,5).toString()==='%PDF-'&&hash(bytes)===document.sha256,'Originaldatei fehlt oder stimmt nicht mit dem PDF überein.',409);
  // Skip network use if a bank path already reserved the same bytes. The
  // conditional insert below checks again so a racing bank match cannot win.
  const bank=await env.DB.prepare(`SELECT 1 FROM accounting_bank_attachment_jobs j
    JOIN accounting_bank_revisions r ON r.revision_id=j.bank_revision_id
    JOIN accounting_documents d ON d.id=j.document_id
    WHERE r.organization_id=? AND d.sha256=? LIMIT 1`).bind(organization,document.sha256).first();
  need(!bank,'Beleg bereits für einen Qonto-Umsatz vorgesehen.',409);
  await assertNoSupplierSearchHit(config,invoiceNumber);
  const id=randomUUID();
  const claim=await env.DB.prepare(`INSERT INTO qonto_supplier_intake(id,organization_id,sha256,document_id,state,created_at)
    SELECT ?,?,?,?,'PENDING',? WHERE EXISTS(SELECT 1 FROM accounting_documents d
      WHERE d.id=? AND d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND ${permitsReceiptAutomation})
    AND NOT EXISTS(SELECT 1 FROM accounting_bank_attachment_jobs j
      JOIN accounting_bank_revisions r ON r.revision_id=j.bank_revision_id
      JOIN accounting_documents d ON d.id=j.document_id
      WHERE r.organization_id=? AND d.sha256=?)
    ON CONFLICT(organization_id,sha256) DO NOTHING`)
    .bind(id,organization,document.sha256,document.id,new Date().toISOString(),document.id,organization,document.sha256).run();
  if(!claim.meta.changes){
    const duplicate=await existing();
    if(duplicate)return stateResult(duplicate.state);
    throw new AppError('Beleg bereits für einen Qonto-Umsatz vorgesehen oder inzwischen nicht mehr verfügbar.',409);
  }
  let state='UNKNOWN',supplierId=null,writeStatus=null;
  try{
    const form=new FormData();
    form.append('supplier_invoices[][file]',new Blob([bytes],{type:'application/pdf'}),document.filename.replace(/[\\/\u0000-\u001f\u007f]/g,'_'));
    form.append('supplier_invoices[][idempotency_key]',id);
    form.append('skip_attachment_matcher','true');
    const remote=await qontoJSON(config,'/v2/supplier_invoices/bulk',{method:'POST',body:form,beforeSend:async()=>{
      const latest=await qontoAccess(env);
      need(enabled(env)&&latest.qontoOrganizationId===organization&&latest.qontoLogin===config.qontoLogin&&latest.qontoKey===config.qontoKey,
        'Qonto-Verbindung wurde geändert.',409);
      if(reviewHash){
        const current=await env.DB.prepare('SELECT draft FROM qonto_supplier_drafts WHERE document_id=?').bind(document.id).first();
        need(current?.draft===prepared?.draft,'Lieferantenentwurf wurde seit der Vorschau geändert.',409);
      }
      need(await env.DB.prepare(`SELECT 1 FROM accounting_documents d WHERE d.id=? AND d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND ${permitsReceiptAutomation}`).bind(document.id).first(),
        'Datei oder Freigabe wurde geändert. Kein Upload erfolgt.',409);
    }});
    const rows=remote.supplier_invoices,errors=remote.errors;
    if(Array.isArray(errors)&&Array.isArray(rows)){
      if(!errors.length&&rows.length===1&&uuid(rows[0]?.id)&&rows[0].organization_id===organization&&rows[0].status==='to_review'){
        state='ACCEPTED';supplierId=rows[0].id;writeStatus=200;
      }else if(errors.length&&rows.length===0)state='REJECTED';
    }
  }catch(error){if([400,401,403,413,415,422].includes(error?.providerStatus))state='REJECTED';writeStatus=error?.providerStatus;}
  await env.DB.prepare("UPDATE qonto_supplier_intake SET state=?,supplier_invoice_id=?,checked_at=? WHERE id=? AND state='PENDING'")
    .bind(state,supplierId,new Date().toISOString(),id).run();
  await observeQontoWrite(env,config,'supplier_invoice.write',writeStatus).catch(()=>{});
  return stateResult(state);
}

export async function handleQontoSupplierIntake(env,request,isOwner){
  need(isOwner,'Nur für den Betreiber vorgesehen.',403);
  need(new URL(request.url).searchParams.get('test')!=='true','Testbereich hat keinen Zugriff auf Qonto.',403);
  if(request.method==='GET')return list(env);
  if(request.method==='POST')return submit(env,request);
  throw new AppError('Methode nicht unterstützt.',405);
}
