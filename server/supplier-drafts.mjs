import {miraObjectSchema,miraObjectLog} from './ai/object-audit.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {ACCOUNTING_DOCUMENT_VISIBLE,validDay} from './accounting.mjs';
import {permitsReceiptAutomation} from './mailbox-policy.mjs';

export const normalizeInvoiceIban=value=>{
  if(typeof value!=='string')return null;
  const iban=value.replace(/\s/g,'').toUpperCase();
  if(!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban))return null;
  let remainder=0;
  for(const char of iban.slice(4)+iban.slice(0,4))
    remainder=(remainder*(/\d/.test(char)?10:100)+(/\d/.test(char)?Number(char):char.charCodeAt(0)-55))%97;
  return remainder===1?iban:null;
};
const canonical=value=>String(value??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');
export function supplierDraftIdentity(partner,invoiceNumber){
  return createHash('sha256').update(JSON.stringify([canonical(partner),canonical(invoiceNumber)])).digest('hex');
}
export async function supplierDraftSchema(env){
  await miraObjectSchema(env);
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS qonto_supplier_drafts(
    document_id TEXT PRIMARY KEY REFERENCES accounting_documents(id),semantic_key TEXT NOT NULL UNIQUE,
    draft TEXT NOT NULL,prepared_at TEXT NOT NULL)`).run();
}
export async function prepareSupplierDrafts(env,{limit=20}={}){
  if(env.QONTO_SUPPLIER_INTAKE_ENABLED!=='true')return {prepared:0};
  const rows=(await env.DB.prepare(`SELECT d.id,d.sha256,r.result_json FROM accounting_documents d JOIN accounting_ai_reviews r ON r.document_id=d.id
    WHERE d.synthetic=0 AND d.mime='application/pdf' AND r.status='READY' AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND ${permitsReceiptAutomation}
    AND json_extract(r.result_json,'$.kind')='invoice' AND json_extract(r.result_json,'$.iban') IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM qonto_supplier_drafts p WHERE p.document_id=d.id)
    AND NOT EXISTS(SELECT 1 FROM mira_dismissed_drafts m WHERE m.kind='supplier.document.dismissed' AND m.target=d.id)
    AND NOT EXISTS(SELECT 1 FROM accounting_bank_attachment_jobs j JOIN accounting_documents x ON x.id=j.document_id WHERE x.synthetic=0 AND x.sha256=d.sha256)
    AND NOT EXISTS(SELECT 1 FROM accounting_bank_classifications c JOIN accounting_documents x ON x.id=c.document_id
      JOIN accounting_bank_revisions b ON b.revision_id=c.bank_revision_id
      WHERE x.synthetic=0 AND x.sha256=d.sha256 AND b.side='debit' AND b.status='completed'
      AND b.revision_id=(SELECT MAX(revision_id) FROM accounting_bank_revisions WHERE organization_id=b.organization_id AND account_iban=b.account_iban AND provider_id=b.provider_id)
      AND c.version=(SELECT MAX(version) FROM accounting_bank_classifications WHERE bank_revision_id=b.revision_id))
    ORDER BY d.received_at,d.id LIMIT ?`).bind(Math.min(100,Math.max(1,limit))).all()).results;
  let prepared=0;
  for(const row of rows){
    const r=JSON.parse(row.result_json),iban=normalizeInvoiceIban(r.iban);
    if(!iban||r.currency!=='EUR'||r.confidence<0.95||!r.ready||r.payment==='cash'||r.payment==='card'||r.alreadyPaid===true
      ||!Number.isSafeInteger(r.amountMinor)||r.amountMinor<=0||!validDay(r.dueDate)||!validDay(r.documentDate)||r.dueDate<r.documentDate
      ||!(typeof r.partner==='string'&&r.partner.trim().length>=5)||!(typeof r.invoiceNumber==='string'&&r.invoiceNumber.length>=2&&r.invoiceNumber.length<=80)
      ||/\bWG-000\d{3}\b/i.test(r.invoiceNumber))continue;
    const draft={supplier:r.partner,invoiceNumber:r.invoiceNumber,iban,amountMinor:r.amountMinor,dueDate:r.dueDate,
      reference:typeof r.reference==='string'&&r.reference.trim()?r.reference.trim().slice(0,140):r.invoiceNumber,currency:'EUR'};
    const id=supplierDraftIdentity(draft.supplier,draft.invoiceNumber);
    const at=new Date().toISOString(),tool='supplier.draft.prepare';
    const [result]=await env.DB.batch([
      env.DB.prepare(`INSERT OR IGNORE INTO qonto_supplier_drafts SELECT ?,?,?,? WHERE EXISTS(
        SELECT 1 FROM accounting_documents d WHERE d.id=? AND d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND ${permitsReceiptAutomation})
        AND NOT EXISTS(SELECT 1 FROM mira_dismissed_drafts WHERE kind=? AND target=?)`).bind(row.id,id,JSON.stringify(draft),at,row.id,tool,id),
      miraObjectLog(env,tool,row.id,0,{requestId:randomUUID()},null,{updated_at:at,semantic:id,draft:JSON.stringify(draft)},at)
    ]);
    prepared+=result.meta.changes;
  }
  return {prepared};
}
