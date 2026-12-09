import {createHash,randomUUID} from 'node:crypto';
import {ACCOUNTING_DOCUMENT_VISIBLE} from './accounting.mjs';
import {permitsReceiptAutomation} from './mailbox-policy.mjs';
import {classifyAuthorityText,authorityTaskStatement} from './ai/authority-intake.mjs';
import {inspectReceiptPdf} from './ai/multimodal.mjs';

export const issuedInvoiceNumber=value=>String(value??'').match(/(?:^|[^a-z0-9])(WG-000\d{3})(?![a-z0-9])/i)?.[1]?.toUpperCase()??null;
export function isReceiptDecoration({filename,mime,size}){
  return mime?.startsWith('image/')&&size<15*1024&&/(?:^|[^a-z0-9])(?:logo\d*|avatar\d*|icon\d*|header\d*|banner\d*|image00\d|signatur)(?![a-z0-9])/i.test(filename);
}

const ruleVersion=2;
const eligible=`d.synthetic=? AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND ${permitsReceiptAutomation}
  AND NOT EXISTS(SELECT 1 FROM accounting_classifications c WHERE c.document_id=d.id AND c.category!='UNCLEAR')
  AND NOT EXISTS(SELECT 1 FROM accounting_bank_classifications b WHERE b.document_id=d.id)
  AND NOT EXISTS(SELECT 1 FROM accounting_events a WHERE a.document_id=d.id AND a.action='ADVISOR_SHARED')`;

export async function financeTriageSchema(env){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS finance_triage_runs(
    document_id TEXT NOT NULL REFERENCES accounting_documents(id), rule_version INTEGER NOT NULL,
    decision TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(document_id,rule_version))`).run();
}

async function ownMatch(env,number,scope){
  if(!number)return null;
  const rows=(await env.DB.prepare(`SELECT o.id FROM orders o WHERE o.synthetic=? AND
    (upper(json_extract(o.data,'$.invoice.number'))=? OR EXISTS(
      SELECT 1 FROM json_each(o.data,'$.supplementaryInvoices') i WHERE upper(json_extract(i.value,'$.number'))=?))
    LIMIT 2`).bind(scope,number,number).all()).results;
  return rows.length===1?rows[0].id:null;
}

async function verifiedOriginal(env,doc){
  const read=async id=>{if(!id)return null;const original=await env.BUCKET.get(id);const bytes=original&&Buffer.from(original.body);
    return bytes?.length===doc.size&&createHash('sha256').update(bytes).digest('hex')===doc.sha256?bytes:null;};
  const direct=await read(doc.id);
  if(direct)return direct;
  const {results}=await env.DB.prepare(`SELECT a.id id FROM mail_attachments a JOIN mail_messages m ON m.id=a.message_id
    WHERE m.synthetic=? AND a.sha256=? AND (a.document_id=? OR EXISTS(SELECT 1 FROM receipt_auto_imports x WHERE x.document_id=? AND x.document_key='mail:'||a.id)
      OR EXISTS(SELECT 1 FROM receipt_hunter_imports x WHERE x.document_id=? AND x.source='mail' AND x.source_id=a.id))
    UNION SELECT f.asset_id FROM whatsapp_attachment_files f JOIN whatsapp_messages w ON w.id=f.message_id
    WHERE w.synthetic=? AND f.sha256=? AND (EXISTS(SELECT 1 FROM whatsapp_document_imports x WHERE x.document_id=? AND x.message_id=f.message_id)
      OR EXISTS(SELECT 1 FROM receipt_auto_imports x WHERE x.document_id=? AND x.document_key='whatsapp:'||f.message_id)
      OR EXISTS(SELECT 1 FROM receipt_hunter_imports x WHERE x.document_id=? AND x.source='whatsapp' AND x.source_id=f.message_id))
    UNION SELECT id FROM cloud_files WHERE synthetic=? AND sha256=? AND deleted_at IS NULL
    LIMIT 12`).bind(doc.synthetic,doc.sha256,doc.id,doc.id,doc.id,doc.synthetic,doc.sha256,doc.id,doc.id,doc.id,doc.synthetic,doc.sha256).all();
  for(const entry of results){const bytes=await read(entry.id);if(bytes)return bytes;}
  return null;
}

export async function triageReceipts(env,{scope=0,limit=12,documentId=null,ignore=false,authorityConfirmed=false}={}){
  const rows=(await env.DB.prepare(`SELECT d.*,r.status ai_status,r.result_json FROM accounting_documents d
    LEFT JOIN accounting_ai_reviews r ON r.document_id=d.id WHERE ${eligible}
    AND ( (? IS NOT NULL AND d.id=?) OR (? IS NULL AND (r.status IN ('REVIEW','FAILED')
      OR r.status IS NULL OR EXISTS(SELECT 1 FROM accounting_classifications c WHERE c.document_id=d.id AND c.category='UNCLEAR'))
      AND NOT EXISTS(SELECT 1 FROM finance_triage_runs t WHERE t.document_id=d.id AND t.rule_version=${ruleVersion})))
    ORDER BY d.received_at,d.id LIMIT ?`).bind(scope,documentId,documentId,documentId,Math.max(1,Math.min(50,limit))).all()).results;
  const totals={checked:0,authority:0,decoration:0,invoice:0,review:0,ignored:0};
  for(let offset=0;offset<rows.length;offset+=4)await Promise.all(rows.slice(offset,offset+4).map(async doc=>{
    let decision='review',target=null,authority=null,cloud=null,bytes=null;
    const at=new Date().toISOString();
    if(ignore)decision='ignored';
    else if(isReceiptDecoration(doc))decision='decoration';
    else{
      const review=JSON.parse(doc.result_json??'{}');
      target=await ownMatch(env,issuedInvoiceNumber(review.invoiceNumber)||issuedInvoiceNumber(doc.filename),scope);
      if(target)decision='invoice';
      else if((doc.mime==='application/pdf'||doc.mime.startsWith('image/'))&&doc.size<=12*1024*1024){
        bytes=await verifiedOriginal(env,doc);
        if(!bytes)return;
        const pdf=doc.mime==='application/pdf'?await inspectReceiptPdf(bytes):null;
        authority=classifyAuthorityText(pdf?.text);
        if(!authority&&(authorityConfirmed||review.authority||/bescheid/i.test(doc.filename))){
          const {extractImageText,extractScanText}=await import('./cloud.mjs');
          const text=doc.mime==='application/pdf'?(pdf?await extractScanText(bytes,3500):null):await extractImageText(bytes,3500);
          authority=classifyAuthorityText(text);
        }
        if(!authority&&authorityConfirmed&&documentId===doc.id)authority={due:null};
        if(authority){
          decision='authority';
          cloud=await env.DB.prepare("SELECT id FROM cloud_files WHERE folder_id='behoerdenpost' AND sha256=? AND synthetic=? AND deleted_at IS NULL").bind(doc.sha256,scope).first();
          if(!cloud){
            cloud={id:randomUUID(),created:true};
            await env.BUCKET.put(cloud.id,bytes,{httpMetadata:{contentType:doc.mime}});
          }
        }
      }
    }
    const writes=[env.DB.prepare(`INSERT INTO finance_triage_runs(document_id,rule_version,decision,at)
      SELECT d.id,${ruleVersion},?,? FROM accounting_documents d WHERE d.id=? AND ${eligible}
      ON CONFLICT(document_id,rule_version) DO UPDATE SET decision=excluded.decision,at=excluded.at
      WHERE decision='review' AND excluded.decision!='review'`).bind(decision,at,doc.id,scope)];
    // Each write depends on the preceding write in the same SQLite transaction,
    // not on matching wall-clock timestamps across concurrent runs.
    if(cloud?.created)writes.push(env.DB.prepare(`INSERT INTO cloud_files(id,synthetic,folder_id,name,mime,size,sha256,created_at,updated_at)
      SELECT ?,?,'behoerdenpost',?,?,?,?,?,? WHERE changes()>0`).bind(cloud.id,scope,doc.filename,doc.mime,doc.size,doc.sha256,at,at));
    if(decision!=='review')writes.push(env.DB.prepare(`INSERT INTO accounting_events(document_id,at,actor,action,payload)
      SELECT ?,?,?, 'NON_FINANCIAL',? WHERE changes()>0`).bind(doc.id,at,ignore?'owner':'system',JSON.stringify({reason:decision,cloudId:cloud?.id??null,orderId:target})));
    if(decision==='authority'&&authority.due)writes.push(
      env.DB.prepare(`INSERT INTO accounting_events(document_id,at,actor,action,payload)
        SELECT ?,?,'system','AUTHORITY_ROUTED',? WHERE changes()>0`).bind(doc.id,at,JSON.stringify({cloudId:cloud.id,due:authority.due})),
      authorityTaskStatement(env,{scope,sha:doc.sha256,name:doc.filename,due:authority.due,at}));
    try{
      const result=await env.DB.batch(writes);
      if(cloud?.created&&!result[0].meta.changes)await env.BUCKET.delete?.(cloud.id);
      if(result[0].meta.changes){totals.checked++;totals[decision]++;}
    }catch(error){if(cloud?.created)await env.BUCKET.delete?.(cloud.id);throw error;}
  }));
  return totals;
}
