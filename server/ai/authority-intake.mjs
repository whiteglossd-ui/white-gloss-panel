import {createHash} from 'node:crypto';
import {need} from '../../src/domain.mjs';

const issuer=/\b(?:finanzamt|hauptzollamt|zollamt|landratsamt|bundesamt|bürgeramt|ordnungsamt|gemeindeverwaltung|stadtverwaltung|stadtkasse|bundesagentur für arbeit|agentur für arbeit|jobcenter|deutsche rentenversicherung|berufsgenossenschaft|bundeszentralamt für steuern|amtsgericht|verwaltungsgericht|behördenpost)\b/iu;
const notice=/\b(?:bescheid|[\p{L}]+bescheid|anhörung|verfügung|verwaltungsakt|widerspruch|rechtsbehelfsbelehrung|festsetzung|aufforderung|aktenzeichen|gebühren)\b/iu;
const invoice=/^\s*(?:(?:umsatzsteuer|steuer|ust)[-. ]*id(?:nr)?\.?|rechnungs(?:nummer|datum|betrag)|(?:netto|brutto)summe|lieferschein)\s*[:#]/imu;
const receipt=/^\s*(?:rechnung|invoice|quittung|kassenbon|gutschrift)\s*(?:$|(?:nr\.?|nummer|#))/imu;
const monthNames=['januar','februar','märz','april','mai','juni','juli','august','september','oktober','november','dezember'];

export function classifyAuthorityText(text){
  if(typeof text!=='string')return null;
  text=text.normalize('NFKC').slice(0,48000);
  const municipal=/^\s*(?:stadt|gemeinde|kreisverwaltung|regierung|senatsverwaltung)\s+[\p{Lu}][\p{L}-]+(?:\s+[\p{Lu}][\p{L}-]+)?\s*$/mu;
  if((!issuer.test(text)&&!municipal.test(text))||receipt.test(text)||invoice.test(text))return null;
  const dates=new Set();
  const labels=/(?:\bbis(?:\s+spätestens)?|\bspätestens(?:\s+am)?|\bzahlbar\s+bis|\bfrist(?:ablauf)?\s*:|\bfällig(?:keit)?(?:\s+am|\s*:))\s*(?:(\d{1,2})\.\s*(\d{1,2}|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)[.\s]+(20\d{2})|(20\d{2})-(\d{2})-(\d{2}))\b/giu;
  let invalid=false;
  for(const match of text.matchAll(labels)){
    const [,d,m,y,isoYear,isoMonth,isoDay]=match;
    const month=m&&!/^\d+$/.test(m)?monthNames.indexOf(m.toLowerCase())+1:m??isoMonth;
    const value=(y??isoYear)+'-'+String(month).padStart(2,'0')+'-'+String(d??isoDay).padStart(2,'0');
    const day=new Date(value+'T00:00:00Z');
    if(Number.isFinite(+day)&&day.toISOString().slice(0,10)===value)dates.add(value);
    else invalid=true;
  }
  if(!notice.test(text)&&!dates.size)return null;
  return {category:'Behördenpost',due:!invalid&&dates.size===1?[...dates][0]:null};
}
export function authorityDeadline(text){return classifyAuthorityText(text)?.due??null;}
function taskId(hash){
  const h=createHash('sha256').update('mira-authority:'+hash).digest('hex');
  return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32);
}

export function authorityTaskStatement(env,{scope,sha,name,due,at}){
  return env.DB.prepare(`INSERT OR IGNORE INTO mail_tasks(id,synthetic,title,body,due_date,created_at,updated_at,task_type)
    SELECT ?,?,?,?,?,?,?,'task' WHERE changes()>0 AND ? IS NOT NULL`)
    .bind(taskId(scope+':'+sha),scope,'Behördenfrist prüfen: '+name.slice(0,165),'Frist aus dem Original in Cloud → Behördenpost. Bitte Datum und Zuständigkeit nachprüfen.',due,at,at,due);
}

// Use only the scoped, verified OCR/search index. Never trust a filename or
// a model-supplied date as evidence of a legal deadline.
export async function classifyIndexedAuthority(env,grant){
  if(!grant?.enabled)return;
  const {DOCUMENT_CATALOG_SQL}=await import('../document-library.mjs');
  const at=new Date().toISOString();
  const allowed='EXISTS(SELECT 1 FROM document_organization_settings WHERE id=1 AND enabled=1 AND generation=?)';
  const evidence=`(s.body LIKE '%amt%' OR s.body LIKE '%stadtverwaltung%' OR s.body LIKE '%gemeindeverwaltung%'
    OR s.body LIKE '%Stadt %' OR s.body LIKE '%Gemeinde %' OR s.body LIKE '%Kreisverwaltung%' OR s.body LIKE '%Senatsverwaltung%' OR s.body LIKE '%behördenpost%' OR s.body LIKE '%jobcenter%' OR s.body LIKE '%gericht%' OR s.body LIKE '%rentenversicherung%'
    OR s.body LIKE '%berufsgenossenschaft%' OR s.body LIKE '%agentur für arbeit%' OR s.body LIKE '%stadtkasse%')`;
  const own=(await env.DB.prepare(`SELECT f.id,f.folder_id,f.name,f.sha256,s.body FROM cloud_files f JOIN cloud_search s ON s.doc_key='cloud:'||f.id AND s.synthetic=0
    WHERE f.synthetic=0 AND f.deleted_at IS NULL AND f.text_status='done' AND f.folder_id IN ('root','belege','behoerdenpost')
      AND NOT EXISTS(SELECT 1 FROM document_organization o WHERE o.synthetic=0 AND o.document_key='cloud:'||f.id)
      AND ${evidence} ORDER BY f.created_at LIMIT 40`).all()).results;
  for(const file of own){
    const classification=classifyAuthorityText(file.body);
    // Record a rejected scan too, so older ambiguous text cannot starve the queue.
    const writes=[env.DB.prepare(`INSERT OR IGNORE INTO document_organization(synthetic,document_key,status,category,actor,basis)
      SELECT 0,'cloud:'||id,?,?,'source','authority-index' FROM cloud_files WHERE id=? AND sha256=? AND deleted_at IS NULL AND folder_id=? AND ${allowed}`)
      .bind(classification?'assigned':'review',classification?.category??'',file.id,file.sha256,file.folder_id,grant.generation)];
    if(classification){
      writes.push(env.DB.prepare("UPDATE cloud_files SET folder_id='behoerdenpost',updated_at=? WHERE id=? AND folder_id=? AND changes()>0").bind(at,file.id,file.folder_id),
        authorityTaskStatement(env,{scope:0,sha:file.sha256,name:file.name,due:classification.due,at}));
    }
    await env.DB.batch(writes);
  }
  const eligible=`SELECT d.id,d.sha256,d.name,s.body FROM (${DOCUMENT_CATALOG_SQL}) d
    JOIN cloud_catalog_text t ON t.document_key=d.id AND t.sha256=d.sha256 AND t.status='done'
    JOIN cloud_search s ON s.doc_key=d.id AND s.synthetic=0
    WHERE d.synthetic=0 AND d.aiEligible=1 AND d.orderId IS NULL AND d.url IS NOT NULL AND d.source IN ('mail','accounting','whatsapp')`;
  const rows=(await env.DB.prepare(`SELECT * FROM (${eligible} AND ${evidence}) d
    WHERE NOT EXISTS(SELECT 1 FROM document_organization o WHERE o.synthetic=0 AND o.document_key=d.id
      AND (o.actor='owner' OR o.basis IN ('authority-index','authority-screened') OR o.status='processing'))
    ORDER BY d.id LIMIT 40`).all()).results;
  for(const doc of rows){
    const c=classifyAuthorityText(doc.body);
    if(!c){
      await env.DB.prepare(`UPDATE document_organization SET basis='authority-screened' WHERE synthetic=0 AND document_key=? AND actor!='owner' AND status!='processing' AND ${allowed}`)
        .bind(doc.id,grant.generation).run();
      continue;
    }
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO document_organization(synthetic,document_key,category,actor,status,basis)
        SELECT 0,d.id,'Behördenpost','source','assigned','authority-index' FROM (${eligible} AND d.id=? AND d.sha256=? AND ${allowed}) d
        WHERE 1 ON CONFLICT(synthetic,document_key) DO UPDATE SET category='Behördenpost',actor='source',status='assigned',
        basis='authority-index',version=version+1,order_id=NULL
        WHERE actor!='owner' AND status!='processing' AND basis!='authority-index'`).bind(doc.id,doc.sha256,grant.generation),
      authorityTaskStatement(env,{scope:0,sha:doc.sha256,name:doc.name,due:c.due,at})
    ]);
  }
}

export async function registerAuthorityDocument(env,input,synthetic){
  const scope=Number(synthetic);
  const row=await env.DB.prepare("SELECT id,name,sha256,size FROM cloud_files WHERE id=? AND synthetic=? AND mime='application/pdf' AND deleted_at IS NULL")
    .bind(input.fileId,scope).first();
  need(row&&row.size>0&&row.size<=8*1024*1024,'Behörden-PDF nicht verfügbar.',404);
  const {body}=await env.BUCKET.get(row.id)??{};
  need(body&&createHash('sha256').update(body).digest('hex')===row.sha256,'Cloud-Original konnte nicht geprüft werden.',409);
  const {extractPdfText,miraCloudFile}=await import('../cloud.mjs');
  const content=await extractPdfText(body,5000),due=authorityDeadline(content);
  need(due,'Keine eindeutige absolute Frist in erkennbarer Behördenpost. Bitte manuell prüfen.',409);
  const {saveTask}=await import('../mailbox-center.mjs');
  const moved=await miraCloudFile(env,{fileId:row.id,folderId:'behoerdenpost',requestId:input.requestId},scope);
  const task=await saveTask(env,{createId:taskId(scope+':'+row.sha256),title:'Behördenfrist prüfen: '+row.name.slice(0,165),due,
    body:'Explizite Frist aus dem Original in Cloud → Behördenpost. Bitte Datum und Zuständigkeit nachprüfen.',type:'task'},scope);
  return {...moved,taskId:task.id,due};
}
