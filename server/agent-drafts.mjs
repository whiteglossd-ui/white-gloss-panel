import {randomUUID,timingSafeEqual} from 'node:crypto';
import {digest} from './auth.mjs';
import {CATEGORIES,PAYMENT_PATHS,ACCOUNTING_DOCUMENT_VISIBLE,validDay} from './accounting.mjs';
import {visible} from './mcp-visibility.mjs';

const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function agentDraftSchema(env){
  await env.DB.batch([
    'CREATE TABLE IF NOT EXISTS agent_assignment_drafts(id TEXT PRIMARY KEY,document_id TEXT NOT NULL REFERENCES accounting_documents(id),request_hash TEXT NOT NULL UNIQUE,base_version INTEGER NOT NULL,payload TEXT NOT NULL,created_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS agent_assignment_decisions(draft_id TEXT PRIMARY KEY REFERENCES agent_assignment_drafts(id),decision TEXT NOT NULL,at TEXT NOT NULL,actor TEXT NOT NULL,classification_id TEXT)',
    ...['agent_assignment_drafts','agent_assignment_decisions'].flatMap(table=>[
      `CREATE TRIGGER IF NOT EXISTS no_${table}_update BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT,'Agentenentwürfe sind unveränderlich'); END`,
      `CREATE TRIGGER IF NOT EXISTS no_${table}_delete BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT,'Agentenentwürfe werden nicht gelöscht'); END`
    ])
  ].map(sql=>env.DB.prepare(sql)));
}
function draftToken(env,request){
  const expected=env.PANEL_AGENT_DRAFT_TOKEN_SHA256,token=/^Bearer ([^\s]{1,512})$/.exec(request.headers.get('authorization')??'')?.[1];
  return env.PANEL_AGENT_ENABLED==='true'&&env.PANEL_AGENT_DRAFT_ENABLED==='true'&&/^[a-f0-9]{64}$/.test(expected??'')&&token&&timingSafeEqual(Buffer.from(digest(token),'hex'),Buffer.from(expected,'hex'));
}
async function inputJSON(request){
  if(!request.headers.get('content-type')?.startsWith('application/json'))return null;
  const raw=await request.text();if(raw.length>4000)return null;
  try{return JSON.parse(raw);}catch{return null;}
}
export async function handleAgentDraftBridge(env,request){
  if(!draftToken(env,request))return json({error:'Ungültiger Entwurfszugang.'},401);
  if(request.method!=='POST')return json({error:'Nur POST erlaubt.'},405);
  const body=await inputJSON(request);
  if(!body||!UUID.test(body.requestId??'')||!UUID.test(body.documentId??'')||!CATEGORIES.includes(body.category)||!PAYMENT_PATHS.includes(body.paymentPath)||!Number.isInteger(body.version)||body.version<0||body.version>100000||body.amountMinor!==null&&body.amountMinor!==undefined&&(!Number.isSafeInteger(body.amountMinor)||body.amountMinor<0||body.amountMinor>1000000000)||body.documentDate&& !validDay(body.documentDate)||typeof body.partner!=='string'||body.partner.length>180||typeof body.note!=='string'||body.note.length>800)return json({error:'Ungültiger Zuordnungsentwurf.'},400);
  const payload={category:body.category,paymentPath:body.paymentPath,amountMinor:body.amountMinor??null,documentDate:body.documentDate??null,partner:body.partner,note:body.note};
  const hash=digest(JSON.stringify([body.documentId,body.version,payload]));
  const previous=await env.DB.prepare('SELECT request_hash FROM agent_assignment_drafts WHERE id=?').bind(body.requestId).first();
  if(previous)return previous.request_hash===hash?json({id:body.requestId,state:'draft'}):json({error:'Anfrage-ID hat anderen Inhalt.'},409);
  const doc=await env.DB.prepare(`SELECT d.id FROM accounting_documents d WHERE d.id=? AND d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND NOT EXISTS(SELECT 1 FROM mail_attachments attachment JOIN mail_order_links link ON link.message_id=attachment.message_id JOIN orders o ON o.id=link.order_id WHERE attachment.document_id=d.id AND NOT (${visible}))`).bind(body.documentId).first();
  if(!doc)return json({error:'Beleg nicht sichtbar.'},404);
  const version=(await env.DB.prepare('SELECT COALESCE(MAX(version),0) version FROM accounting_classifications WHERE document_id=?').bind(doc.id).first()).version;
  if(version!==body.version)return json({error:'Zuordnungsstand geändert.'},409);
  const at=new Date().toISOString();
  try{await env.DB.batch([
    env.DB.prepare('INSERT INTO agent_assignment_drafts VALUES(?,?,?,?,?,?)').bind(body.requestId,doc.id,hash,version,JSON.stringify(payload),at),
    env.DB.prepare("INSERT INTO accounting_events(document_id,at,actor,action,payload) VALUES(?,?,'agent','AGENT_DRAFT_CREATED',?)").bind(doc.id,at,JSON.stringify({draftId:body.requestId,version}))
  ]);}catch{return json({error:'Entwurf bereits vorhanden oder Speicherung fehlgeschlagen.'},409);}
  return json({id:body.requestId,state:'draft'});
}
export async function handleAgentDraftOwner(env,request){
  const path=new URL(request.url).pathname;
  if(request.method==='GET'&&path==='/api/agent/drafts'){
    const drafts=(await env.DB.prepare("SELECT d.id,d.document_id documentId,d.base_version version,d.payload,d.created_at createdAt,x.decision FROM agent_assignment_drafts d LEFT JOIN agent_assignment_decisions x ON x.draft_id=d.id ORDER BY d.created_at DESC LIMIT 50").all()).results;
    return json({drafts:drafts.map(d=>({...d,payload:JSON.parse(d.payload)}))});
  }
  if(request.method!=='POST'||path!=='/api/agent/drafts/decision')return json({error:'Methode nicht erlaubt.'},405);
  if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Ungültiger Ursprung.'},403);
  const body=await inputJSON(request);
  if(!body||!UUID.test(body.id??'')||!['accept','decline'].includes(body.decision))return json({error:'Ungültige Entscheidung.'},400);
  const draft=await env.DB.prepare('SELECT * FROM agent_assignment_drafts WHERE id=?').bind(body.id).first();
  if(!draft)return json({error:'Entwurf nicht gefunden.'},404);
  const visibleDocument=await env.DB.prepare(`SELECT d.id FROM accounting_documents d WHERE d.id=? AND d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND NOT EXISTS(SELECT 1 FROM mail_attachments attachment JOIN mail_order_links link ON link.message_id=attachment.message_id JOIN orders o ON o.id=link.order_id WHERE attachment.document_id=d.id AND NOT (${visible}))`).bind(draft.document_id).first();
  if(!visibleDocument)return json({error:'Beleg nicht mehr sichtbar.'},409);
  const decided=await env.DB.prepare('SELECT 1 FROM agent_assignment_decisions WHERE draft_id=?').bind(body.id).first();
  if(decided)return json({error:'Entwurf bereits entschieden.'},409);
  const at=new Date().toISOString(),classificationId=body.decision==='accept'?randomUUID():null,p=JSON.parse(draft.payload);
  const statements=[env.DB.prepare(`INSERT INTO agent_assignment_decisions(draft_id,decision,at,actor,classification_id) SELECT ?,?,?,'owner',? WHERE NOT EXISTS(SELECT 1 FROM agent_assignment_decisions WHERE draft_id=?) AND (SELECT COALESCE(MAX(version),0) FROM accounting_classifications WHERE document_id=?)=? AND EXISTS(SELECT 1 FROM accounting_documents d WHERE d.id=? AND d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND NOT EXISTS(SELECT 1 FROM mail_attachments attachment JOIN mail_order_links link ON link.message_id=attachment.message_id JOIN orders o ON o.id=link.order_id WHERE attachment.document_id=d.id AND NOT (${visible})))`).bind(draft.id,body.decision,at,classificationId,draft.id,draft.document_id,draft.base_version,draft.document_id)];
  if(classificationId)statements.push(env.DB.prepare("INSERT INTO accounting_classifications(id,document_id,version,category,payment_path,amount_minor,document_date,partner,note,created_at,actor) SELECT ?,?,?,?,?,?,?,?,?,?,'owner' WHERE changes()=1").bind(classificationId,draft.document_id,draft.base_version+1,p.category,p.paymentPath,p.amountMinor,p.documentDate,p.partner,p.note,at));
  statements.push(env.DB.prepare("INSERT INTO accounting_events(document_id,at,actor,action,payload) SELECT ?,?,'owner',?,? WHERE changes()=1").bind(draft.document_id,at,classificationId?'AGENT_DRAFT_ACCEPTED':'AGENT_DRAFT_DECLINED',JSON.stringify({draftId:draft.id,classificationId})));
  try{const result=await env.DB.batch(statements);if(result[0].meta.changes!==1)return json({error:'Entwurf bereits entschieden oder Zuordnungsstand geändert.'},409);}catch{return json({error:'Entscheidung konnte nicht gespeichert werden.'},409);}
  return json({ok:true,decision:body.decision,classificationId});
}
