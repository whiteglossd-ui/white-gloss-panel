import {createHash,randomUUID} from 'node:crypto';
import {permitsMailReceipts} from './mailbox-policy.mjs';
import {financialMailAttachment,receiptAttachmentPrefilter} from './mail-finance.mjs';

export async function receiptHunterSchema(env){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS receipt_hunter_imports(
    source TEXT NOT NULL,source_id TEXT NOT NULL,document_id TEXT NOT NULL UNIQUE REFERENCES accounting_documents(id),
    created_at TEXT NOT NULL,PRIMARY KEY(source,source_id))`).run();
}
const wordList=s=>String(s??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().split(/[^a-z0-9]+/).filter(word=>word.length>=3&&!['zahlung','paypal','transfer','uberweisung','rechnung','card','bank','gmbh','ltd','the','and','von','fuer','fur','eur'].includes(word));
const cents=s=>{
  const result=new Set();
  for(const match of s.matchAll(/(?<![\d.,])(\d{1,8}|\d{1,3}(?:\.\d{3})+),(\d{2})(?!\d)|(?<![\d.,])(\d{1,8})\.(\d{2})(?![\d.])/g)){
    const value=Number((match[1]??match[3]).replaceAll('.',''))*100+Number(match[2]??match[4]);
    if(value>0)result.add(value);
  }
  return result;
};
const selects={
  mail:`SELECT a.id source_id,a.id storage_id,a.filename name,a.mime,a.size,a.sha256,m.received_at at,m.subject,m.from_address partner,
    substr(m.text_body,1,16000) body,a.inline
    FROM mail_attachments a JOIN mail_messages m ON m.id=a.message_id JOIN mailbox_accounts account ON account.id=m.account_id
    WHERE a.archived=1 AND a.inline=0 AND m.synthetic=0 AND m.direction='INBOUND' AND m.folder NOT IN ('Spam','Trash')
    AND a.document_id IS NULL AND ${permitsMailReceipts}`,
  whatsapp:`SELECT m.id source_id,f.asset_id storage_id,COALESCE(NULLIF(m.media_name,''),'WhatsApp-Beleg') name,f.mime,f.size,f.sha256,
    m.sent_at at,'' subject,m.profile_name partner,substr(m.body,1,16000) body,0 inline
    FROM whatsapp_attachment_files f JOIN whatsapp_messages m ON m.id=f.message_id
    WHERE m.synthetic=0 AND m.inbox_incoming=1 AND NOT EXISTS(SELECT 1 FROM whatsapp_document_imports i WHERE i.message_id=m.id AND i.document_id IS NOT NULL)`,
  cloud:`SELECT f.id source_id,f.id storage_id,f.name,f.mime,f.size,f.sha256,f.created_at at,'' subject,'' partner,
    COALESCE(substr(s.body,1,16000),'') body,0 inline
    FROM cloud_files f LEFT JOIN cloud_search s ON s.doc_key='cloud:'||f.id AND CAST(s.synthetic AS INTEGER)=0
    WHERE f.synthetic=0 AND f.deleted_at IS NULL`
};
function matches(context,row){
  const metadata=[row.name,row.subject,row.partner].join(' '),hay=[metadata,row.body].join(' ');
  if(!receiptAttachmentPrefilter({filename:row.name,subject:row.subject,size:row.size,mime:row.mime,inline:!!row.inline})||/\bWG-000\d{3}\b/i.test(hay))return false;
  const amount=cents(hay),words=new Set(wordList(hay)),date=Date.parse(row.at);
  if(!Number.isFinite(date))return false;
  const named=financialMailAttachment({filename:row.name,subject:row.subject,mime:row.mime,size:row.size});
  return context.some(bank=>{
    if(date<bank.date-46*86400000||date>bank.date+4*86400000)return false;
    const known=bank.words.some(word=>words.has(word));
    // Metadata only queues an original for verification. A model result or
    // parsed invoice must still confirm money, date and counterparty.
    return known&&(amount.has(bank.amount)||named);
  });
}
export async function collectReceiptHunterCandidates(env,config,{limit=12,revisionId=null}={}){
  const bank=(await env.DB.prepare(`SELECT r.label,r.reference,r.amount_minor,r.settled_at,r.raw_json FROM accounting_bank_revisions r
    WHERE r.organization_id=? AND r.account_iban IN (SELECT value FROM json_each(?)) AND (? IS NULL OR r.revision_id=?)
      AND COALESCE((SELECT action FROM accounting_bank_events e WHERE e.bank_revision_id=r.revision_id AND action IN ('RECEIPT_NOT_REQUIRED','RECEIPT_REQUIRED') ORDER BY id DESC LIMIT 1),'')!='RECEIPT_NOT_REQUIRED'
      AND r.status='completed' AND r.side='debit' AND r.currency='EUR' AND r.amount_minor>0
      AND r.revision_id=(SELECT MAX(x.revision_id) FROM accounting_bank_revisions x WHERE x.organization_id=r.organization_id AND x.account_iban=r.account_iban AND x.provider_id=r.provider_id)
      AND NOT EXISTS(SELECT 1 FROM accounting_bank_classifications c WHERE c.bank_revision_id=r.revision_id AND c.version=(SELECT MAX(version) FROM accounting_bank_classifications WHERE bank_revision_id=r.revision_id) AND (c.document_id IS NOT NULL OR c.category NOT IN ('OPERATING_EXPENSE','UNCLEAR')))
    ORDER BY r.settled_at DESC`).bind(config.qontoOrganizationId,JSON.stringify(config.qontoAccounts.map(account=>account.iban)),revisionId,revisionId).all()).results;
  const context=bank.filter(row=>{
    const provider=JSON.parse(row.raw_json);
    return provider.attachment_required!==false&&!provider.attachment_ids?.length&&!provider.attachments?.length;
  }).map(row=>({date:Date.parse(row.settled_at),amount:row.amount_minor,words:wordList(row.label+' '+row.reference)})).filter(row=>Number.isFinite(row.date)&&row.words.length);
  if(!context.length)return {searched:0,imported:0};
  const from=new Date(Math.min(...context.map(row=>row.date))-46*86400000).toISOString();
  const to=new Date(Math.max(...context.map(row=>row.date))+4*86400000).toISOString();
  let searched=0,imported=0;
  // Limit each channel independently, so a busy mailbox cannot starve the others.
  for(const [source,selection] of Object.entries(selects)){
    const batchSize=160,maxImports=Math.max(1,Math.min(12,Math.ceil(limit/3)));
    let channelImported=0,cursorAt=to,cursorId='\uffff';
    while(channelImported<maxImports){
      const rows=(await env.DB.prepare(`SELECT h.* FROM (${selection}) h WHERE at>=? AND at<=? AND
      mime IN ('application/pdf','image/jpeg','image/png') AND size BETWEEN 1 AND 12582912
      AND NOT EXISTS(SELECT 1 FROM accounting_documents d WHERE d.synthetic=0 AND d.sha256=h.sha256)
      AND NOT EXISTS(SELECT 1 FROM receipt_hunter_imports r WHERE r.source=? AND r.source_id=h.source_id)
      AND (at<? OR (at=? AND source_id<?))
      ORDER BY at DESC,source_id DESC LIMIT ?`).bind(from,to,source,cursorAt,cursorAt,cursorId,batchSize).all()).results;
      for(const row of rows){
        if(channelImported>=maxImports)break;
        searched++;
        if(!matches(context,row)||!/^[a-f0-9]{64}$/.test(row.sha256))continue;
        const file=await env.BUCKET.get(row.storage_id);
        if(!file?.body||file.body.byteLength!==row.size||createHash('sha256').update(file.body).digest('hex')!==row.sha256)continue;
        const id=randomUUID(),at=new Date().toISOString();
        await env.BUCKET.put(id,file.body,{httpMetadata:{contentType:row.mime}});
        try{
          const result=await env.DB.batch([
            env.DB.prepare(`INSERT INTO accounting_documents SELECT ?,0,?,?,?,?,?,'PANEL'
              WHERE NOT EXISTS(SELECT 1 FROM accounting_documents d WHERE d.synthetic=0 AND d.sha256=?)
              AND EXISTS(SELECT 1 FROM (${selection}) h WHERE h.source_id=? AND h.sha256=?)
              AND NOT EXISTS(SELECT 1 FROM receipt_hunter_imports WHERE source=? AND source_id=?)`)
              .bind(id,row.name.slice(0,180),row.mime,row.sha256,row.size,at,row.sha256,row.source_id,row.sha256,source,row.source_id),
            env.DB.prepare('INSERT INTO receipt_hunter_imports SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM accounting_documents WHERE id=?)')
              .bind(source,row.source_id,id,at,id),
            env.DB.prepare("INSERT INTO accounting_events(document_id,at,actor,action,payload) SELECT id,?,'receipt-hunter','RECEIVED',? FROM accounting_documents WHERE id=?")
              .bind(at,JSON.stringify({source,sha256:row.sha256}),id),
            env.DB.prepare("INSERT INTO accounting_events(document_id,at,actor,action,payload) SELECT id,?,'receipt-hunter','ADVISOR_WITHHELD','{}' FROM accounting_documents WHERE id=?")
              .bind(at,id)
          ]);
          if(result[0].meta.changes===1){imported++;channelImported++;}
          else await env.BUCKET.delete(id);
        }catch(error){await env.BUCKET.delete(id).catch(()=>{});throw error;}
      }
      if(rows.length<batchSize)break;
      const last=rows.at(-1);cursorAt=last.at;cursorId=last.source_id;
    }
  }
  return {searched,imported};
}
