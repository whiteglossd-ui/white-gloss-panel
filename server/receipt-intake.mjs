// Automatic receipt intake and the Friday folders.
// The document organizer has already read the original under its own grant.
// A confidently recognized incoming invoice or receipt becomes an unreviewed
// receipt original here. Classification, posting, payment and advisor release
// stay with the operator.
import {createHash,randomUUID} from 'node:crypto';
import {ACCOUNTING_DOCUMENT_VISIBLE} from './accounting.mjs';
import {permitsMailReceipts} from './mailbox-policy.mjs';
import {receiptHunterSchema} from './receipt-hunter.mjs';

export const RECEIPT_CATEGORIES=['Rechnung','Quittung','Zahlungsbeleg'];
const MIMES=new Set(['application/pdf','image/jpeg','image/png','image/webp']);
const MAX=12*1024*1024;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

export async function receiptIntakeSchema(env){
  await receiptHunterSchema(env);
  await env.DB.batch([
    `CREATE TABLE IF NOT EXISTS receipt_auto_imports(
      document_key TEXT PRIMARY KEY,document_id TEXT NOT NULL UNIQUE REFERENCES accounting_documents(id),
      source TEXT NOT NULL CHECK(source IN ('mail','whatsapp')),category TEXT NOT NULL,created_at TEXT NOT NULL)`,
    "CREATE TRIGGER IF NOT EXISTS no_receipt_auto_imports_update BEFORE UPDATE ON receipt_auto_imports BEGIN SELECT RAISE(ABORT,'Importnachweis ist unveränderlich'); END",
    "CREATE TRIGGER IF NOT EXISTS no_receipt_auto_imports_delete BEFORE DELETE ON receipt_auto_imports BEGIN SELECT RAISE(ABORT,'Importnachweise werden nicht gelöscht'); END",
    `CREATE TABLE IF NOT EXISTS friday_receipt_reminders(
      day TEXT PRIMARY KEY,created_at TEXT NOT NULL,invoices INTEGER NOT NULL,cash INTEGER NOT NULL,review INTEGER NOT NULL,
      push_status TEXT NOT NULL,email_status TEXT NOT NULL,email_detail TEXT NOT NULL)`
  ].map(sql=>env.DB.prepare(sql)));
}

// Only incoming mail and WhatsApp files qualify. Own issued documents, outgoing
// mail, test data and byte-identical receipts already in the inbox are skipped.
async function incoming(env,doc){
  if(doc.source==='whatsapp'&&doc.id.startsWith('whatsapp:'))return Boolean(await env.DB.prepare("SELECT 1 FROM whatsapp_messages w WHERE w.id=? AND w.synthetic=0 AND w.inbox_incoming=1 AND NOT EXISTS(SELECT 1 FROM whatsapp_document_imports j WHERE j.message_id=w.id AND j.document_id IS NOT NULL)").bind(doc.id.slice('whatsapp:'.length)).first());
  if(doc.source==='mail'&&doc.id.startsWith('mail:'))return Boolean(await env.DB.prepare(`SELECT 1 FROM mail_attachments a JOIN mail_messages m ON m.id=a.message_id WHERE a.id=? AND m.synthetic=0 AND m.direction='INBOUND' AND a.document_id IS NULL AND ${permitsMailReceipts}`).bind(doc.id.slice('mail:'.length)).first());
  return false;
}

export async function importRecognizedReceipt(env,doc,original,category){
  if(!RECEIPT_CATEGORIES.includes(category)||doc.synthetic!==0||doc.accountingId||!['mail','whatsapp'].includes(doc.source))return null;
  const bytes=original?.bytes&&Buffer.from(original.bytes);
  if(!bytes?.length||bytes.length>MAX||!MIMES.has(original.mime)||original.mime!==doc.mime)return null;
  if(!await incoming(env,doc))return null;
  const digest=hash(bytes);
  if(await env.DB.prepare('SELECT 1 FROM accounting_documents WHERE sha256=? AND synthetic=0').bind(digest).first())return null;
  const id=randomUUID(),at=new Date().toISOString();
  const name=String(doc.name||'Beleg').slice(0,180).replace(/[\\/\u0000-\u001f\u007f]/g,'_');
  await env.BUCKET.put(id,bytes,{httpMetadata:{contentType:original.mime}});
  try{
    const results=await env.DB.batch([
      env.DB.prepare(`INSERT INTO accounting_documents SELECT ?,0,?,?,?,?,?,'PANEL'
        WHERE NOT EXISTS(SELECT 1 FROM receipt_auto_imports WHERE document_key=?)
          AND NOT EXISTS(SELECT 1 FROM accounting_documents WHERE sha256=? AND synthetic=0)`).bind(id,name,original.mime,digest,bytes.length,at,doc.id,digest),
      env.DB.prepare("INSERT INTO accounting_events(document_id,at,actor,action,payload) SELECT id,?,'ai','RECEIVED',? FROM accounting_documents WHERE id=?")
        .bind(at,JSON.stringify({source:doc.source==='mail'?'EMAIL':'WHATSAPP',documentKey:doc.id,category,sha256:digest,size:bytes.length,mime:original.mime}),id),
      // Automatic intake never shares with the tax advisor; the operator releases it.
      env.DB.prepare("INSERT INTO accounting_events(document_id,at,actor,action,payload) SELECT id,?,'ai','ADVISOR_WITHHELD','{}' FROM accounting_documents WHERE id=?").bind(at,id),
      env.DB.prepare('INSERT INTO receipt_auto_imports SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM accounting_documents WHERE id=?)').bind(doc.id,id,doc.source,category,at,id)
    ]);
    if(results[0].meta.changes!==1){await env.BUCKET.delete?.(id)?.catch?.(()=>{});return null;}
    return id;
  }catch(error){await env.BUCKET.delete?.(id)?.catch?.(()=>{});throw error;}
}

// One rule for the panel view and the Friday reminder.
// done: operator classified it · invoices / cash: AI read amount, date and partner
// review: AI unsure, failed, or no AI result after one day · pending: AI still running.
export function receiptFolder({classification,review,receivedAt,now=Date.now()}){
  if(classification&&classification.category!=='UNCLEAR')return 'done';
  if(review?.status==='READY')return review.payment==='cash'?'cash':'invoices';
  if(review&&['REVIEW','FAILED'].includes(review.status))return 'review';
  return now-Date.parse(receivedAt)>24*3600000?'review':'pending';
}

export async function receiptFolders(env,now=Date.now()){
  const rows=(await env.DB.prepare(`SELECT d.received_at,c.category,r.status,r.result_json FROM accounting_documents d
    LEFT JOIN accounting_classifications c ON c.document_id=d.id AND c.version=(SELECT MAX(version) FROM accounting_classifications x WHERE x.document_id=d.id)
    LEFT JOIN accounting_ai_reviews r ON r.document_id=d.id
    WHERE d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE}`).all()).results;
  const counts={invoices:0,cash:0,review:0,pending:0,done:0};
  for(const row of rows){
    let result={};try{result=JSON.parse(row.result_json??'{}');}catch{/* An unreadable result counts as open review. */}
    counts[receiptFolder({classification:row.category?{category:row.category}:null,review:row.status?{status:row.status,...result}:null,receivedAt:row.received_at,now})]++;
  }
  return counts;
}
