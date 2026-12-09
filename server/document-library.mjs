import {catalogLocation} from './cloud-catalog-folders.mjs';
import {createHash} from 'node:crypto';
import {need} from '../src/domain.mjs';
import {SAVED_MAIL_UPLOADS} from './mailbox-center.mjs';
import {readWhatsAppOriginal} from './whatsapp.mjs';
import {permitsMailReceipts,publicMailDocument} from './mailbox-policy.mjs';

const typeLabel = mime => `CASE WHEN ${mime} LIKE 'image/%' THEN 'Foto' WHEN ${mime} LIKE 'audio/%' THEN 'Audio' WHEN ${mime} LIKE 'video/%' THEN 'Video' ELSE 'Dokument' END`;
const restricted = alias => `COALESCE(json_extract(${alias}.data,'$.recordsRestriction.status'),'') IN ('blocked','anonymized')`;
const testSuffix = alias => `CASE WHEN ${alias}.synthetic=1 THEN '?test=true' ELSE '' END`;

// This is also the input to the organization worker. Stable IDs identify the source evidence.
// File copies with explicit import/assignment provenance appear under their originating channel.
export const DOCUMENT_CATALOG_SQL = `
WITH document_kinds(key,label) AS (VALUES
  ('offer','Angebot'),('acceptance','Auftragsbestätigung'),('intake','Annahmeprotokoll'),('return','Rückgabeprotokoll'),('invoice','Rechnung')
), issued AS (
  SELECT o.id order_id,k.key,k.label,o.synthetic,o.wg,o.updated_at,json_extract(o.data,'$.'||k.key) doc,
    CASE k.key
      WHEN 'acceptance' THEN (SELECT asset_id FROM acceptance_deliveries WHERE order_id=o.id AND acceptance_version=COALESCE(json_extract(o.data,'$.acceptance.confirmationId'),json_extract(o.data,'$.acceptance.at'),''))
      WHEN 'invoice' THEN (SELECT asset_id FROM invoice_documents WHERE order_id=o.id AND invoice_id=json_extract(o.data,'$.invoice.id'))
      ELSE (SELECT asset_id FROM protocol_deliveries WHERE order_id=o.id AND kind=k.key AND snapshot_hash=COALESCE(json_extract(o.data,'$.'||k.key||'.savedAt'),json_extract(o.data,'$.'||k.key||'.snapshotHash'),''))
    END asset_id
  FROM orders o CROSS JOIN document_kinds k WHERE json_type(o.data,'$.'||k.key)='object'
), history AS (
  SELECT o.id order_id,o.wg,o.synthetic,k.key,k.label,h.key version,h.value snapshot,
    CASE k.key WHEN 'acceptance' THEN json_extract(h.value,'$.acceptance') WHEN 'offer' THEN json_extract(h.value,'$.offer') ELSE h.value END doc
  FROM orders o CROSS JOIN document_kinds k JOIN json_each(o.data,'$.'||(CASE k.key WHEN 'acceptance' THEN 'offer' ELSE k.key END)||'History') h
), history_files AS (
  SELECT h.*,CASE h.key
    WHEN 'acceptance' THEN (SELECT a.asset_id FROM acceptance_deliveries a WHERE a.order_id=h.order_id AND a.acceptance_version=COALESCE(json_extract(h.doc,'$.confirmationId'),json_extract(h.doc,'$.at'),''))
    WHEN 'invoice' THEN (SELECT a.asset_id FROM invoice_document_history a WHERE a.order_id=h.order_id AND a.invoice_id=json_extract(h.doc,'$.id'))
  END asset_id FROM history h WHERE json_type(h.doc)='object'
), previews AS (
  SELECT o.id order_id,item.value id FROM orders o JOIN json_each(o.data) section
  JOIN json_each(CASE WHEN section.key IN ('returnHistory','intakeHistory') THEN section.value ELSE json_array(json(section.value)) END) doc
  JOIN json_each(doc.value,'$.photoPreviews') item WHERE section.type IN ('array','object') AND section.key IN ('return','intake','returnHistory','intakeHistory')
  UNION ALL SELECT o.id,item.value FROM orders o JOIN json_each(o.data,'$.pending') doc JOIN json_each(doc.value,'$.content.photoPreviews') item
), draft_uploads AS (${SAVED_MAIL_UPLOADS}),
restricted_customers AS (
  SELECT c.id FROM customers c WHERE ${restricted('c')}
    OR EXISTS (SELECT 1 FROM customer_orders l JOIN orders other ON other.id=l.order_id
      WHERE l.customer_id=c.id AND ${restricted('other')})
), restricted_orders AS (
  SELECT o.id FROM orders o LEFT JOIN customer_orders l ON l.order_id=o.id LEFT JOIN customers c ON c.id=l.customer_id
  WHERE json_extract(o.data,'$.trash.deletedAt') IS NOT NULL OR ${restricted('o')}
    OR (l.customer_id IS NOT NULL AND (c.id IS NULL OR c.synthetic!=o.synthetic OR c.id IN (SELECT id FROM restricted_customers)))
), bank_documents AS (
  SELECT document_id,bank_revision_id FROM accounting_bank_classifications WHERE document_id IS NOT NULL
  UNION SELECT document_id,bank_revision_id FROM accounting_bank_attachment_jobs
), bank_orders AS (
  SELECT DISTINCT evidence.document_id,m.order_id FROM bank_documents evidence
  JOIN accounting_bank_revisions r ON r.revision_id=evidence.bank_revision_id
  JOIN accounting_bank_revisions linked ON linked.organization_id=r.organization_id AND linked.account_iban=r.account_iban AND linked.provider_id=r.provider_id
  JOIN book_matches m ON m.bank_revision=linked.revision_id AND m.order_id IS NOT NULL
  WHERE NOT EXISTS (SELECT 1 FROM book_match_reversals v WHERE v.match_id=m.id)
), document_links(fileId,order_id) AS (
  SELECT 'whatsapp:'||w.message_id,w.order_id FROM whatsapp_media_assignments w
  UNION ALL SELECT 'mail-draft:'||u.id,u.orderId FROM draft_uploads u WHERE u.orderId IS NOT NULL
  UNION ALL SELECT 'mail:'||ma.id,l.order_id FROM mail_order_links l JOIN mail_attachments ma ON ma.message_id=l.message_id
  UNION ALL SELECT 'accounting:'||b.document_id,b.order_id FROM bank_orders b
  UNION ALL SELECT 'whatsapp:'||w.message_id,b.order_id FROM bank_orders b JOIN whatsapp_document_imports w ON w.document_id=b.document_id
  UNION ALL SELECT 'mail:'||m.id,b.order_id FROM bank_orders b JOIN mail_attachments m ON m.document_id=b.document_id
  UNION ALL SELECT x.document_key,b.order_id FROM bank_orders b JOIN receipt_auto_imports x ON x.document_id=b.document_id
), associations AS (
  SELECT l.fileId,min(o.id) orderId,count(DISTINCT l.order_id)>1 ambiguous,min(o.synthetic) minScope,max(o.synthetic) maxScope,
    max(o.id IS NULL OR r.id IS NOT NULL) blocked FROM document_links l
    LEFT JOIN orders o ON o.id=l.order_id LEFT JOIN restricted_orders r ON r.id=l.order_id GROUP BY l.fileId
), files(id,name,source,kind,mime,size,at,orderId,synthetic,url,contextUrl,accountingId,storageKey,sha256,customerId) AS (
  SELECT 'order:'||i.order_id||':'||i.key,i.label||' '||i.wg||CASE WHEN i.key='invoice' AND json_extract(i.doc,'$.number') IS NOT NULL THEN ' '||json_extract(i.doc,'$.number') ELSE '' END,
    'order',i.label,CASE WHEN i.key!='offer' THEN 'application/pdf' END,a.size,
    COALESCE(json_extract(i.doc,'$.signedAt'),json_extract(i.doc,'$.savedAt'),json_extract(i.doc,'$.at'),json_extract(i.doc,'$.createdAt'),i.updated_at),
    i.order_id,i.synthetic,CASE WHEN a.id IS NOT NULL THEN '/api/asset/'||a.id
      WHEN i.key='invoice' AND json_extract(i.doc,'$.provider')='qonto' AND json_extract(i.doc,'$.id') IS NOT NULL THEN '/api/invoice/pdf?id='||i.order_id
      WHEN i.key IN ('acceptance','intake','return') THEN '/api/protocol/pdf?id='||i.order_id||'&kind='||i.key END,
    '#auftrag='||i.order_id,NULL,a.id,a.hash,NULL
  FROM issued i LEFT JOIN assets a ON a.id=i.asset_id AND a.order_id=i.order_id

  UNION ALL SELECT 'order:'||h.order_id||':'||h.key||':history:'||h.version,
    h.label||' '||h.wg||' · Vorfassung '||(h.version+1),'order',h.label,a.mime,a.size,
    COALESCE(json_extract(h.snapshot,'$.replacedAt'),json_extract(h.doc,'$.signedAt'),json_extract(h.doc,'$.at'),json_extract(h.doc,'$.createdAt')),
    h.order_id,h.synthetic,CASE WHEN a.id IS NOT NULL THEN '/api/asset/'||a.id END,'#auftrag='||h.order_id,NULL,a.id,a.hash,NULL
  FROM history_files h LEFT JOIN assets a ON a.id=h.asset_id AND a.order_id=h.order_id

  UNION ALL SELECT 'asset:'||a.id,COALESCE(NULLIF(g.name,''),(SELECT NULLIF(b.name,'') FROM booking_photo_sources b WHERE b.order_id=a.order_id AND b.asset_id=a.id LIMIT 1),
    CASE a.kind WHEN 'receipt' THEN 'Zahlungsbeleg' WHEN 'invoice' THEN 'Rechnung' WHEN 'protocol' THEN 'Protokoll' WHEN 'booking' THEN 'Buchungsfoto' ELSE 'Auftragsfoto' END||' '||o.wg),
    'order',CASE a.kind WHEN 'receipt' THEN 'Zahlungsbeleg' WHEN 'invoice' THEN 'Rechnung' WHEN 'protocol' THEN 'Protokoll' ELSE 'Foto' END,
    a.mime,a.size,a.created_at,o.id,o.synthetic,'/api/asset/'||a.id,'#auftrag='||o.id,NULL,a.id,a.hash,NULL
  FROM assets a JOIN orders o ON o.id=a.order_id LEFT JOIN order_media g ON g.asset_id=a.id
  WHERE a.kind IN ('photo','gallery','booking','receipt','invoice','protocol')
    AND NOT EXISTS (SELECT 1 FROM whatsapp_media_assignments wa WHERE wa.order_id=a.order_id AND wa.asset_id=a.id)
    AND NOT EXISTS (SELECT 1 FROM issued i WHERE i.order_id=a.order_id AND i.asset_id=a.id)
    AND NOT EXISTS (SELECT 1 FROM history_files h WHERE h.order_id=a.order_id AND h.asset_id=a.id)
    AND (a.kind!='photo' OR NOT EXISTS (SELECT 1 FROM previews p WHERE p.order_id=a.order_id AND p.id=a.id))
    AND NOT EXISTS (SELECT 1 FROM order_media m WHERE m.order_id=a.order_id AND m.preview_id=a.id)

  UNION ALL SELECT 'accounting:'||d.id,d.filename,'accounting','Beleg',d.mime,d.size,d.received_at,NULL,d.synthetic,
    '/api/accounting/document/'||d.id||${testSuffix('d')},'#finance-receipts',d.id,d.id,d.sha256,NULL
  FROM accounting_documents d
  WHERE NOT EXISTS (SELECT 1 FROM mail_attachments m WHERE m.document_id=d.id)
    AND NOT EXISTS (SELECT 1 FROM whatsapp_document_imports w WHERE w.document_id=d.id)
    AND NOT EXISTS (SELECT 1 FROM receipt_auto_imports x WHERE x.document_id=d.id)

  UNION ALL SELECT 'mail:'||ma.id,ma.filename,'mail',${typeLabel('ma.mime')},ma.mime,ma.size,m.received_at,o.id,m.synthetic,
    CASE WHEN ma.archived=1 OR EXISTS(SELECT 1 FROM mail_attachment_restorations WHERE attachment_id=ma.id) THEN '/api/mailbox/attachment/'||ma.id||${testSuffix('m')} END,
    '#mail='||m.id,COALESCE(ma.document_id,(SELECT x.document_id FROM receipt_auto_imports x WHERE x.document_key='mail:'||ma.id)),CASE WHEN ma.archived=1 OR EXISTS(SELECT 1 FROM mail_attachment_restorations WHERE attachment_id=ma.id) THEN ma.id END,ma.sha256,NULL
  FROM mail_attachments ma JOIN mail_messages m ON m.id=ma.message_id
    LEFT JOIN mail_order_links l ON l.message_id=m.id LEFT JOIN orders o ON o.id=l.order_id AND o.synthetic=m.synthetic
  WHERE ${publicMailDocument}

  UNION ALL SELECT 'mail-draft:'||u.id,u.filename,'mail','Entwurfsanhang',u.mime,u.size,u.created_at,u.orderId,u.synthetic,
    '/api/mailbox/attachment/'||u.id||${testSuffix('u')},NULL,NULL,u.id,u.sha256,NULL
  FROM draft_uploads u WHERE u.draftId=(SELECT min(other.draftId) FROM draft_uploads other WHERE other.id=u.id)

  UNION ALL SELECT 'chat:'||a.id,ca.name,'chat',${typeLabel('a.mime')},a.mime,a.size,ca.created_at,o.id,o.synthetic,
    '/api/chats/t/'||t.id||'/file/'||a.id,'#chat='||t.id,NULL,a.id,a.hash,NULL
  FROM chat_attachments ca JOIN chat_messages m ON m.id=ca.message_id AND m.thread_id=ca.thread_id
    JOIN chat_threads t ON t.id=m.thread_id JOIN orders o ON o.id=t.order_id JOIN assets a ON a.id=ca.asset_id AND a.order_id=o.id

  UNION ALL SELECT 'whatsapp:'||w.id,COALESCE(NULLIF(w.media_name,''),d.filename,
    CASE w.message_type WHEN 'image' THEN 'WhatsApp-Foto' WHEN 'video' THEN 'WhatsApp-Video' WHEN 'audio' THEN 'WhatsApp-Audio' WHEN 'sticker' THEN 'WhatsApp-Sticker' ELSE 'WhatsApp-Dokument' END),
    'whatsapp',CASE w.message_type WHEN 'image' THEN 'Foto' WHEN 'video' THEN 'Video' WHEN 'audio' THEN 'Audio' WHEN 'sticker' THEN 'Sticker' ELSE 'Dokument' END,
    COALESCE(f.mime,d.mime,a.mime,w.media_mime),COALESCE(f.size,d.size,a.size),w.sent_at,o.id,w.synthetic,
    CASE WHEN NULLIF(w.media_id,'') IS NOT NULL THEN '/api/whatsapp/media/'||w.id||${testSuffix('w')} END,'#whatsapp='||w.conversation_key,COALESCE(d.id,(SELECT x.document_id FROM receipt_auto_imports x WHERE x.document_key='whatsapp:'||w.id)),NULL,NULL,NULL
  FROM whatsapp_messages w LEFT JOIN whatsapp_document_imports j ON j.message_id=w.id
    LEFT JOIN accounting_documents d ON d.id=j.document_id AND d.synthetic=w.synthetic
    LEFT JOIN whatsapp_attachment_files f ON f.message_id=w.id
    LEFT JOIN whatsapp_media_assignments wa ON wa.rowid=(SELECT link.rowid FROM whatsapp_media_assignments link WHERE link.message_id=w.id ORDER BY link.created_at,link.order_id LIMIT 1)
    LEFT JOIN orders o ON o.id=wa.order_id AND o.synthetic=w.synthetic LEFT JOIN assets a ON a.id=wa.asset_id AND a.order_id=o.id
  WHERE w.message_type IN ('audio','video','image','sticker','document') OR w.media_id IS NOT NULL

  UNION ALL SELECT 'business:'||p.id,'Fahrzeugfoto '||v.title,'business','Foto',p.mime,p.size,p.created_at,NULL,c.synthetic,
    '/api/portal/business/photo/'||p.id,'#business',NULL,p.id,p.sha256,c.id
  FROM business_vehicle_photos p JOIN business_completed_vehicles v ON v.id=p.vehicle_id JOIN customers c ON c.id=v.customer_id

  UNION ALL SELECT 'export:'||e.id,e.filename,'export','DATEV-Export','text/csv',NULL,c.at,NULL,0,
    '/api/books/download?id='||e.id,'/buchhaltung',NULL,NULL,NULL,NULL
  FROM book_exports e JOIN book_commands c ON c.id=e.command_id
)
SELECT f.id,f.name,f.source,f.kind,f.mime,f.size,f.at,f.synthetic,f.url,f.contextUrl,f.accountingId,f.storageKey,f.sha256,
  o.id orderId,o.wg,COALESCE(l.ambiguous,0) orderAmbiguous,
  CASE WHEN f.source='export' OR o.id IN (SELECT id FROM restricted_orders) OR f.customerId IN (SELECT id FROM restricted_customers)
    OR f.id LIKE 'mail:%' AND NOT EXISTS(SELECT 1 FROM mail_attachments ma JOIN mail_messages m ON m.id=ma.message_id WHERE f.id='mail:'||ma.id AND ${permitsMailReceipts})
    OR l.blocked=1 OR l.minScope!=f.synthetic OR l.maxScope!=f.synthetic THEN 0 ELSE 1 END aiEligible
FROM files f LEFT JOIN associations l ON l.fileId=f.id
LEFT JOIN orders o ON o.id=COALESCE(l.orderId,f.orderId) AND o.synthetic=f.synthetic AND COALESCE(l.ambiguous,0)=0`;

const sources = new Set(['order','accounting','chat','whatsapp','mail','business','export']);
const numberParam = (params,key,fallback,min,max) => {
  const raw=params.get(key);
  if(raw===null)return fallback;
  const n=Number(raw);
  need(/^\d+$/.test(raw)&&Number.isSafeInteger(n)&&n>=min&&n<=max,'Ungültige Dokumentseite.');
  return n;
};

export async function listDocuments(env,params){
  const synthetic=params.get('test')==='true'?1:0,source=params.get('source')||'',q=(params.get('q')||'').trim();
  need(!source||sources.has(source),'Unbekannte Dokumentquelle.');
  need(q.length<=160,'Der Suchbegriff ist zu lang.');
  const limit=numberParam(params,'limit',50,1,100),offset=numberParam(params,'offset',0,0,Number.MAX_SAFE_INTEGER);
  const criteria=['d.synthetic=?'],values=[synthetic];
  if(env.WHATSAPP_REVIEW_MODE==='true')criteria.push("d.source!='whatsapp'");
  const queue=params.get('queue')||'';
  need(['','ai','review'].includes(queue),'Unbekannte Zuordnungsansicht.');
  if(queue==='ai')criteria.push("a.actor='ai' AND a.status='assigned'");
  if(queue==='review')criteria.push("a.status IN ('review','failed')");
  if(source){criteria.push('d.source=?');values.push(source);}
  if(q){criteria.push("instr(lower(d.name||' '||d.kind||' '||COALESCE(d.wg,ao.wg,'')||' '||COALESCE(a.category,'')),lower(?))>0");values.push(q);}
  const from=` FROM (${DOCUMENT_CATALOG_SQL}) d
    LEFT JOIN document_organization a ON a.document_key=d.id AND a.synthetic=d.synthetic
    LEFT JOIN orders ao ON ao.id=a.order_id AND ao.synthetic=d.synthetic WHERE ${criteria.join(' AND ')}`;
  const fields=`d.id,d.name,d.source,d.kind,d.mime,d.size,d.at,d.wg,d.orderId,d.url,d.contextUrl,
    a.category,a.actor,a.status,a.basis,COALESCE(a.version,0) version,ao.wg assignedWg,ao.id assignedId`;
  const [{results:rows},count]=await Promise.all([
    env.DB.prepare('SELECT '+fields+from+' ORDER BY d.at DESC,d.id LIMIT ? OFFSET ?').bind(...values,limit,offset).all(),
    env.DB.prepare('SELECT COUNT(*) total'+from).bind(...values).first()
  ]);
  const {documentOrganizationStatus}=await import('./document-organization.mjs');
  return {documents:rows.map(({category,actor,status,basis,version,assignedWg,assignedId,...doc})=>({...doc,
    ...(queue?{location:catalogLocation({...doc,category})}:{}),
    organization:{category:category||'',actor:actor||'',status:status||'pending',basis:basis||'',version,wg:doc.wg||assignedWg||'',orderId:doc.orderId||assignedId||''}
  })),total:count.total,limit,offset,organization:await documentOrganizationStatus(env)};
}

const contentMimes=new Set(['application/pdf','image/jpeg','image/png','image/webp','image/gif']);
const maxOriginal=12*1024*1024;
// maxBytes: callers that only read text locally (cloud search) may allow larger originals.
export async function catalogOriginal(env,doc,{maxBytes=maxOriginal}={}){
  // Only a source ID and scope travel across this boundary. Never dereference a supplied path, key or URL.
  if(!doc||doc.synthetic!==0)return null;
  const row=await env.DB.prepare(`SELECT id,source,mime,size,storageKey,sha256,aiEligible FROM (${DOCUMENT_CATALOG_SQL}) WHERE id=? AND synthetic=0`).bind(doc.id).first();
  if(!row?.aiEligible||row.size>maxBytes||!contentMimes.has(row.mime))return null;
  if(row.source==='whatsapp')return readWhatsAppOriginal(env,row.id.slice('whatsapp:'.length),false,{maxBytes});
  if(!row.storageKey)return null;
  const file=await env.BUCKET.get(row.storageKey);
  need(file&&file.body.byteLength===row.size&&file.body.byteLength<=maxBytes&&createHash('sha256').update(file.body).digest('hex')===row.sha256,'Dokument fehlt oder die Integritätsprüfung ist fehlgeschlagen.',503);
  return {bytes:file.body,mime:row.mime};
}
