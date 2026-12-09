import {need, paidCents, text} from '../src/domain.mjs';
import {receiptFolders} from './receipt-intake.mjs';
import {qontoAccess,qontoJSON,uuid,validDay} from './qonto.mjs';

const root='/api/accounting/qonto-overview', invoiceLimit=50, bankLimit=24;
const json=value=>Response.json(value,{headers:{'Cache-Control':'no-store'}});
const readTime=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?value:null;
const day=value=>validDay(value)?value:null;
const invoiceStatuses=new Set(['draft','unpaid','paid','canceled']);

export function showQontoInvoice(order,check,now=Date.now()){
  const invoice=order.invoice,status=invoiceStatuses.has(invoice.status)?invoice.status:null;
  const total=Number.isSafeInteger(invoice.totalCents)&&invoice.totalCents>=0?invoice.totalCents:null;
  const recorded=paidCents(order),paid=Number.isSafeInteger(recorded)&&recorded>=0?recorded:null, checkedAt=readTime(check?.checked_at);
  const mismatch=status==='unpaid'&&total!==null&&total>0&&paid!==null&&paid>=total;
  const open=status==='unpaid'&&total!==null&&paid!==null&&!mismatch?total-paid:status==='paid'?0:null;
  return {orderId:order.id,wg:order.wg,number:text(invoice.number??order.wg,100),status,checkedAt,
    checkState:check?.error?'failed':!checkedAt?'unknown':now-Date.parse(checkedAt)>24*3600000?'stale':'checked',
    dueDate:day(invoice.dueDate),totalCents:total,openCents:open,
    openSource:open!==null&&status==='unpaid'?'panel-recorded-payments':null,
    partial:status==='unpaid'&&open!==null&&paid>0,mismatch};
}

async function orgId(env){
  const row=await env.DB.prepare("SELECT value FROM settings WHERE key='qontoOrganizationId'").first();
  const id=row?JSON.parse(row.value):null;
  return uuid(id)?id:null;
}

export async function qontoOverview(env,{invoicePage=1,bankPage=1}={}){
  const selectedOrg=await orgId(env);
  const orderWhere="o.synthetic=0 AND json_extract(o.data,'$.trash.deletedAt') IS NULL AND COALESCE(json_extract(o.data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized') AND NOT EXISTS (SELECT 1 FROM customer_orders l LEFT JOIN customers customer ON customer.id=l.customer_id WHERE l.order_id=o.id AND (customer.id IS NULL OR customer.synthetic!=o.synthetic OR COALESCE(json_extract(customer.data,'$.recordsRestriction.status'),'') IN ('blocked','anonymized') OR EXISTS (SELECT 1 FROM customer_orders other_link JOIN orders other ON other.id=other_link.order_id WHERE other_link.customer_id=l.customer_id AND json_extract(other.data,'$.recordsRestriction.status') IN ('blocked','anonymized')))) AND json_extract(o.data,'$.invoice.provider')='qonto'";
  const rows=(await env.DB.prepare(`SELECT o.id,o.wg,o.data,c.checked_at,c.error FROM orders o
    LEFT JOIN invoice_checks c ON c.order_id=o.id WHERE ${orderWhere}
    ORDER BY CASE json_extract(o.data,'$.invoice.status') WHEN 'unpaid' THEN 0 ELSE 1 END,
    json_extract(o.data,'$.invoice.dueDate'),o.updated_at DESC,o.id LIMIT ? OFFSET ?`).bind(invoiceLimit+1,(invoicePage-1)*invoiceLimit).all()).results;
  const bank=selectedOrg?(await env.DB.prepare(`SELECT r.revision_id,r.status,r.side,r.amount_minor,r.currency,r.label,r.settled_at,r.received_at,r.raw_json,
    (SELECT status FROM accounting_bank_attachment_jobs WHERE bank_revision_id=r.revision_id ORDER BY at DESC LIMIT 1) upload_state
    FROM accounting_bank_revisions r WHERE r.organization_id=? AND EXISTS (SELECT 1 FROM settings s,json_each(s.value) a WHERE s.key='qontoAccounts' AND json_extract(a.value,'$.iban')=r.account_iban) AND r.revision_id IN
      (SELECT MAX(revision_id) FROM accounting_bank_revisions WHERE organization_id=? GROUP BY account_iban,provider_id)
    ORDER BY COALESCE(r.settled_at,r.provider_updated_at) DESC,r.revision_id DESC LIMIT ? OFFSET ?`).bind(selectedOrg,selectedOrg,bankLimit+1,(bankPage-1)*bankLimit).all()).results:[];
  const stamp=selectedOrg?await env.DB.prepare('SELECT last_sync_at FROM accounting_bank_automation_state WHERE id=1').first():null;
  const lastSyncAt=readTime(stamp?.last_sync_at);
  return {invoicePage,bankPage,invoices:rows.slice(0,invoiceLimit).map(row=>showQontoInvoice({...JSON.parse(row.data),id:row.id,wg:row.wg},row)),
    moreInvoices:rows.length>invoiceLimit,moreTransactions:bank.length>bankLimit,
    bank:{lastSyncAt,stale:!lastSyncAt||Date.now()-Date.parse(lastSyncAt)>12*3600000,items:bank.slice(0,bankLimit).map(row=>{
      const raw=JSON.parse(row.raw_json);
      return {revisionId:row.revision_id,status:row.status,side:row.side,amountCents:row.amount_minor,currency:row.currency,
        label:text(row.label,150),settledAt:readTime(row.settled_at),observedAt:readTime(row.received_at),
        cachedAttachmentCount:Array.isArray(raw.attachment_ids)?raw.attachment_ids.filter(uuid).length:null,
        attachmentRequested:raw.attachment_required===true,uploadState:['PENDING','ACCEPTED','FAILED','UNKNOWN'].includes(row.upload_state)?row.upload_state:null};
    })}};
}

async function transactionAttachments(env, revision){
  need(/^\d{1,15}$/.test(revision),'Umsatz nicht gefunden.',404);
  const config=await qontoAccess(env);
  const row=await env.DB.prepare(`SELECT r.provider_id,r.account_iban FROM accounting_bank_revisions r
    WHERE revision_id=? AND organization_id=? AND revision_id=(SELECT MAX(revision_id) FROM accounting_bank_revisions
    WHERE organization_id=r.organization_id AND account_iban=r.account_iban AND provider_id=r.provider_id)`).bind(Number(revision),config.qontoOrganizationId).first();
  need(row&&uuid(row.provider_id)&&config.qontoAccounts?.some(account=>account.iban===row.account_iban),'Umsatz nicht gefunden oder überholt.',404);
  const {transaction}=await qontoJSON(config,'/v2/transactions/'+row.provider_id+'?includes%5B%5D=attachments');
  need(transaction?.id===row.provider_id&&Array.isArray(transaction.attachments),'Qonto hat die Belege nicht bestätigt.',502);
  return [...new Map(transaction.attachments.filter(file=>uuid(file?.id)).map(file=>[file.id,file])).values()];
}

function originalLocation(file){
  let location;
  try{location=new URL(String(file.url??''));}catch{return null;}
  // Download only from Qonto or the Qonto-owned AWS buckets used in its signed-link documentation.
  // Never send the Qonto authorization header to the attachment host.
  const allowed=/(^|\.)qonto\.(?:com|co)$/i.test(location.hostname)||
    /^(?:qonto|qonto-prod(?:uction)?|qonto-dev)\.s3[.-]eu-central-1\.amazonaws\.com$/i.test(location.hostname);
  return location.protocol==='https:'&&allowed&&!location.username&&!location.password&&!location.port?location:null;
}

const supplierStatuses=new Set(['to_review','to_pay','to_approve','awaiting_payment','pending','scheduled','paid','archived','rejected','discarded']);
const isoMoney=amount=>typeof amount?.value==='string'&&/^-?\d{1,12}(?:\.\d{1,4})?$/.test(amount.value)&&/^[A-Z]{3}$/.test(amount.currency)?{value:amount.value,currency:amount.currency}:null;
const fridayStatuses=['to_review','to_pay','to_approve','awaiting_payment','pending','scheduled'];
const berlinDay=now=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
export function fridayTaskDates(now=new Date()){
  const today=berlinDay(now),midday=new Date(today+'T12:00:00Z'),days=(5-midday.getUTCDay()+7)%7;
  midday.setUTCDate(midday.getUTCDate()+days);
  return {today,friday:midday.toISOString().slice(0,10)};
}
function supplierItem(row,organizationId){
  need(uuid(row?.id)&&row.organization_id===organizationId,'Lieferantenbeleg ist nicht eindeutig diesem Qonto-Konto zugeordnet.',502);
  return {id:row.id,status:supplierStatuses.has(row.status)?row.status:null,
    label:text(row.supplier_name||row.issuer_name||row.file_name,160)||'Qonto-Dokument',
    number:text(row.invoice_number,100),dueDate:day(row.due_date),updatedAt:readTime(row.updated_at),
    total:isoMoney(row.total_amount),
    original:uuid(row.attachment_id),matched: Array.isArray(row.matched_transactions)?row.matched_transactions.some(x=>uuid(x?.transaction_id)):null,
    review:row.has_discrepancies===true||row.has_duplicates===true,
    eInvoice:['zugferd','xrechnung'].includes(row.e_invoice_type)?row.e_invoice_type:null};
}

function boundedPage(value){
  need(/^\d{1,4}$/.test(value)&&Number(value)>0,'Ungültige Seite.',400);
  return Number(value);
}

async function supplierList(env,value,{friday=false}={}){
  const page=boundedPage(value),config=await qontoAccess(env);
  const query=new URLSearchParams({page:String(page),per_page:'25',sort_by:'updated_at:desc'});
  if(friday)for(const status of fridayStatuses)query.append('filter[status][]',status);
  const data=await qontoJSON(config,'/v2/supplier_invoices?'+query);
  const meta=data?.meta;
  need(Array.isArray(data?.supplier_invoices)&&data.supplier_invoices.length<=25&&meta?.current_page===page&&
    (meta.next_page===null||meta.next_page===page+1),'Qonto-Lieferantenliste ist unvollständig.',502);
  const items=data.supplier_invoices.map(row=>{
    const item=supplierItem(row,config.qontoOrganizationId);
    if(!friday)return item;
    // A total is not an outstanding balance. Show only Qonto's payable value.
    const payable=isoMoney(row.payable_amount);
    const payableConfirmed=payable&&Number(payable.value)>0;
    const action=item.review||item.matched!==false||row.is_credit_note!==false||!payableConfirmed||item.status==='to_review'||!item.status?'review':
      item.status==='to_pay'?'open':item.status==='to_approve'?'approval':'pending';
    return {id:item.id,status:item.status,label:item.label,number:item.number,dueDate:item.dueDate,payable,action,original:item.original};
  });
  need(new Set(items.map(item=>item.id)).size===items.length,'Qonto-Lieferantenliste enthält doppelte Einträge.',502);
  return json({page,nextPage:meta.next_page,observedAt:new Date().toISOString(),items:friday?items.filter(item=>item.status===null||fridayStatuses.includes(item.status)):items});
}

async function supplierOriginal(env,id){
  need(uuid(id),'Lieferantenbeleg nicht gefunden.',404);
  const config=await qontoAccess(env);
  const {supplier_invoice:invoice}=await qontoJSON(config,'/v2/supplier_invoices/'+id);
  need(invoice?.id===id&&supplierItem(invoice,config.qontoOrganizationId).original,'Original für diesen Qonto-Beleg nicht verfügbar.',404);
  const {attachment:file}=await qontoJSON(config,'/v2/attachments/'+invoice.attachment_id);
  need(file?.id===invoice.attachment_id,'Qonto hat das zugehörige Original nicht bestätigt.',502);
  return originalResponse(file);
}

function originalResponse(file){
  const location=originalLocation(file);
  need(location,'Das Original bitte direkt in Qonto öffnen.',502);
  return new Response(null,{status:303,headers:{Location:location.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
}

async function previewOriginal(file){
  const location=originalLocation(file);
  need(location,'Das Original bitte direkt in Qonto öffnen.',502);
  const limit=12*1024*1024;
  const response=await fetch(location,{redirect:'error',signal:AbortSignal.timeout(15000)});
  const mime=(response.headers.get('content-type')??'').split(';')[0].toLowerCase();
  need(response.ok&&response.body&&Number(response.headers.get('content-length'))<=limit,'Vorschau nicht verfügbar.',502);
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.length;need(size<=limit,'Das Original ist zu groß für die Vorschau.',413);chunks.push(value);
    }
  }finally{await reader.cancel().catch(()=>{});}
  const bytes=Buffer.concat(chunks,size);
  const detected=bytes.subarray(0,5).toString()==='%PDF-'?'application/pdf':
    bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))?'image/png':
    bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))?'image/jpeg':null;
  need(detected&&(mime===detected||mime==='application/octet-stream'),'Vorschau nur für PDF, JPEG und PNG.',415);
  return new Response(bytes,{headers:{'Content-Type':detected,'Cache-Control':'no-store','Content-Disposition':'inline','X-Content-Type-Options':'nosniff'}});
}
export async function handleQontoOverview(env,request,isOwner){
  const url=new URL(request.url);
  if(url.pathname!==root&&!url.pathname.startsWith(root+'/'))return null;
  need(isOwner,'Nur für den Betreiber vorgesehen.',403);
  need(request.method==='GET','Nur lesender Zugriff vorgesehen.',405);
  need(url.searchParams.get('test')!=='true','Qonto-Finanzdaten gibt es nicht im Testbereich.',409);
  if(url.pathname===root)return json(await qontoOverview(env,{invoicePage:boundedPage(url.searchParams.get('invoicePage')??'1'),bankPage:boundedPage(url.searchParams.get('bankPage')??'1')}));
  if(url.pathname===root+'/friday'){
    const now=new Date();
    return json({...fridayTaskDates(now),receipts:await receiptFolders(env,+now),observedAt:now.toISOString()});
  }
  if(url.pathname===root+'/friday/suppliers')return supplierList(env,url.searchParams.get('page')??'1',{friday:true});
  if(url.pathname===root+'/supplier-invoices')return supplierList(env,url.searchParams.get('page')??'1');
  const supplier=url.pathname.slice(root.length).match(/^\/supplier-invoices\/([a-f0-9-]+)\/original$/i);
  if(supplier)return supplierOriginal(env,supplier[1]);
  const match=url.pathname.slice(root.length).match(/^\/transaction\/(\d{1,15})(?:\/attachment\/([a-f0-9-]+))?$/i);
  need(match,'Funktion nicht gefunden.',404);
  const attachments=await transactionAttachments(env,match[1]);
  if(!match[2])return json({observedAt:new Date().toISOString(),items:attachments.map(file=>({id:file.id,name:text(file.file_name,180)||'Qonto-Beleg'}))});
  need(uuid(match[2]),'Beleg nicht gefunden.',404);
  const file=attachments.find(entry=>entry.id===match[2]);
  need(file,'Beleg gehört nicht zu diesem Umsatz.',404);
  return url.searchParams.get('preview')==='true'?previewOriginal(file):originalResponse(file);
}
