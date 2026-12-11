import {undoStagedMiraApproval} from './approvals.mjs';
import {miraObjectSchema} from './object-audit.mjs';
import {need} from '../../src/domain.mjs';
import {getOrder} from '../../src/worker.mjs';
import {hash} from '../qonto.mjs';
import {recordOperationIssue} from '../../src/record-compat.mjs';

export async function miraAuditSchema(env){
  await miraObjectSchema(env);
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS mira_read_log(id INTEGER PRIMARY KEY,skill TEXT NOT NULL,skill_group TEXT NOT NULL,synthetic INTEGER NOT NULL,created_at TEXT NOT NULL,outcome TEXT NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS mira_read_log_scope ON mira_read_log(synthetic,id DESC)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS mira_action_log (
      id TEXT PRIMARY KEY, tool TEXT NOT NULL, order_id TEXT NOT NULL,
      synthetic INTEGER NOT NULL CHECK(synthetic IN (0,1)), resulting_version INTEGER NOT NULL,
      before_state TEXT NOT NULL, after_hash TEXT NOT NULL, created_at TEXT NOT NULL, undone_at TEXT)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS mira_action_log_scope ON mira_action_log(synthetic,created_at DESC)')
  ]);
}

// Commit the undo information in the same transaction as the successful order update.
export function invoiceDraftAudit(env,current,updated,operation,at){
  const before=JSON.stringify({draft:current.invoiceDraft??null,status:current.status});
  return env.DB.prepare(`INSERT INTO mira_action_log
    SELECT ?,'invoice.draft.addLine',?,?,?,?,?,?,NULL WHERE changes()=1`)
    .bind(operation.id,current.id,Number(current.synthetic),current.version+1,before,hash(updated.invoiceDraft),at);
}

export async function miraAuditList(env,synthetic,session=null){
  const {results}=await env.DB.prepare(`SELECT a.id,a.tool,a.order_id AS orderId,o.wg AS number,a.created_at AS createdAt,a.undone_at AS undoneAt,
    CASE WHEN a.undone_at IS NULL AND o.version=a.resulting_version THEN 1 ELSE 0 END AS reversible
    FROM mira_action_log a JOIN orders o ON o.id=a.order_id AND o.synthetic=a.synthetic
    WHERE a.synthetic=? AND json_extract(o.data,'$.trash.deletedAt') IS NULL
      AND COALESCE(json_extract(o.data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized')
    ORDER BY a.created_at DESC,a.id DESC LIMIT 50`).bind(Number(synthetic)).all();
  const objects=(await env.DB.prepare(`SELECT a.id,a.tool,(SELECT json_extract(p.input,'$.miraSkill.name') FROM mira_approvals p WHERE json_extract(p.input,'$.requestId')=a.id AND p.state='done' ORDER BY p.expires_at LIMIT 1) skill,'done' state,a.created_at AS createdAt,a.undone_at AS undoneAt,
    CASE WHEN a.undone_at IS NULL AND
      (CASE WHEN a.tool='cloud.file.organize' THEN EXISTS(
        SELECT 1 FROM cloud_files f WHERE f.id=a.target AND f.synthetic=a.synthetic AND f.deleted_at IS NULL AND f.updated_at=json_extract(a.after_state,'$.updated_at'))
       WHEN a.tool='mail.message.organize' THEN EXISTS(
        SELECT 1 FROM mail_message_state s WHERE s.message_id=a.target AND s.updated_at=json_extract(a.after_state,'$.updated_at'))
       WHEN a.tool='task.setDone' THEN EXISTS(SELECT 1 FROM mail_tasks t WHERE t.id=a.target AND t.synthetic=a.synthetic AND t.updated_at=json_extract(a.after_state,'$.updated_at'))
       WHEN a.tool='task.draft.save' THEN EXISTS(SELECT 1 FROM mail_tasks t WHERE t.id=a.target AND t.synthetic=a.synthetic AND t.updated_at=json_extract(a.after_state,'$.updated_at') AND t.reminder_claim IS NULL AND t.reminded_at IS NULL)
       WHEN a.tool='mail.reply.draft' THEN EXISTS(SELECT 1 FROM mail_drafts d WHERE d.id=a.target AND d.synthetic=a.synthetic AND d.updated_at=json_extract(a.after_state,'$.updated_at')) AND NOT EXISTS(SELECT 1 FROM mail_draft_send_claims c WHERE c.draft_id=a.target)
       WHEN a.tool='mail.category.correct' THEN EXISTS(SELECT 1 FROM mail_category_overrides c WHERE c.message_id=a.target AND c.synthetic=a.synthetic AND c.updated_at=json_extract(a.after_state,'$.updated_at'))
       WHEN a.tool='supplier.draft.prepare' THEN EXISTS(SELECT 1 FROM qonto_supplier_drafts d WHERE d.document_id=a.target AND d.prepared_at=json_extract(a.after_state,'$.updated_at') AND d.draft=json_extract(a.after_state,'$.draft'))
         AND NOT EXISTS(SELECT 1 FROM qonto_supplier_intake q JOIN accounting_documents s ON s.id=q.document_id JOIN accounting_documents t ON t.sha256=s.sha256 WHERE t.id=a.target)
       WHEN a.tool='invoice.reminder.draft' THEN EXISTS(SELECT 1 FROM invoice_reminder_drafts d WHERE d.invoice_id||':'||d.kind=a.target AND d.prepared_at=json_extract(a.after_state,'$.updated_at'))
         AND NOT EXISTS(SELECT 1 FROM jobs j WHERE j.order_id=json_extract(a.after_state,'$.orderId') AND j.kind='invoice-'||json_extract(a.after_state,'$.kind'))
       WHEN a.tool='whatsapp.reply.draft' THEN EXISTS(SELECT 1 FROM whatsapp_reply_drafts d WHERE d.id=a.target AND d.synthetic=a.synthetic AND d.updated_at=json_extract(a.after_state,'$.updated_at'))
         AND NOT EXISTS(SELECT 1 FROM whatsapp_outgoing WHERE request_id=a.target)
       WHEN a.tool='website.page.draft' THEN EXISTS(SELECT 1 FROM website_pages p WHERE p.id=a.target AND p.version=json_extract(a.after_state,'$.version') AND p.status IN ('draft','active'))
       ELSE 0 END) THEN 1 ELSE 0 END AS reversible
    FROM mira_object_actions a WHERE a.synthetic=? ORDER BY a.created_at DESC LIMIT 50`).bind(Number(synthetic)).all()).results;
  const approvals=(await env.DB.prepare(`SELECT id,tool,json_extract(input,'$.miraSkill.name') skill,json_extract(input,'$.miraSkill.group') skillGroup,COALESCE(json_extract(input,'$.miraSkill.summary'),json_extract(input,'$.approvalTitle')) summary,json_extract(input,'$.requestId') actionId,strftime('%Y-%m-%dT%H:%M:%fZ',expires_at/1000.0-300,'unixepoch') as createdAt,expires_at AS expiresAt,
    CASE WHEN state='pending' AND canceled_at IS NULL AND expires_at>? THEN 1 ELSE 0 END AS reversible,
    CASE WHEN state='done' THEN 1 ELSE 0 END AS irreversible, canceled_at AS undoneAt, state
    FROM mira_approvals WHERE synthetic=? AND ((state='done' AND NOT EXISTS(SELECT 1 FROM mira_action_log l WHERE l.id=json_extract(mira_approvals.input,'$.requestId'))
      AND NOT EXISTS(SELECT 1 FROM mira_object_actions a WHERE a.id=json_extract(mira_approvals.input,'$.requestId')) AND tool NOT IN ('invoice.followup.prepare','order.offer.draft')) OR (session_hash=? AND state='pending' AND (canceled_at IS NOT NULL OR expires_at>?)))
    ORDER BY state DESC,expires_at DESC LIMIT 100`).bind(Date.now(),Number(synthetic),session,Date.now()).all()).results;
  const reads=(await env.DB.prepare("SELECT 'read-'||id AS id,skill AS tool,skill,skill_group AS skillGroup,created_at AS createdAt,outcome AS summary,'done' state FROM mira_read_log WHERE synthetic=? ORDER BY id DESC LIMIT 50").bind(Number(synthetic)).all()).results;
  return {actions:[...results,...objects,...approvals,...reads].sort((a,b)=>Number(b.state==='pending'&&!b.undoneAt)-Number(a.state==='pending'&&!a.undoneAt)||Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,100)
    .map(row=>({...row,reversible:row.reversible===1}))};
}

export async function undoMiraAction(env,id,synthetic,session=null){
  need(typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id),'Ungültige Mira-Aktion.');

  const entry=await env.DB.prepare('SELECT * FROM mira_object_actions WHERE id=? AND synthetic=?').bind(id,Number(synthetic)).first();
  if(!entry){
    const orderEntry=await env.DB.prepare("SELECT * FROM mira_action_log WHERE id=? AND synthetic=? AND tool IN ('calendar.appointment.save','order.setStatus','workshop.protocol.update','invoice.followup.prepare','order.offer.draft')").bind(id,Number(synthetic)).first();
    if(orderEntry?.tool==='calendar.appointment.save')return (await import('./calendar.mjs')).undoMiraCalendar(env,orderEntry,synthetic);
    if(orderEntry?.tool==='order.offer.draft')return (await import('./business-writes.mjs')).undoMiraOfferDraft(env,orderEntry,synthetic);
    if(orderEntry?.tool==='invoice.followup.prepare')return (await import('./invoice-followups.mjs')).undoMiraFollowup(env,orderEntry,synthetic);
    if(orderEntry?.tool==='workshop.protocol.update')return (await import('./workshop-update.mjs')).undoMiraWorkshopUpdate(env,orderEntry,synthetic);
    if(orderEntry)return (await import('./order-status.mjs')).undoMiraOrderStatus(env,orderEntry,synthetic);
    if(session){
      const approval=await undoStagedMiraApproval(env,session,synthetic,id);
      if(approval)return approval;
    }
    return undoMiraInvoiceLine(env,id,synthetic);
  }
  if(entry.undone_at)return {ok:true,alreadyUndone:true};
  if(entry.tool==='cloud.file.organize')return (await import('../cloud.mjs')).undoMiraCloudFile(env,entry);
  if(entry.tool==='task.setDone')return (await import('../mailbox-center.mjs')).undoMiraTaskState(env,entry);
  if(entry.tool==='mail.message.organize')return (await import('../mailbox-center.mjs')).undoMiraMailFolder(env,entry);
  if(entry.tool==='website.page.draft')return (await import('../../src/website-catalog.mjs')).restoreMiraPageDraft(env,entry);
  const drafts=await import('./draft-actions.mjs');
  const draft=await drafts.undoDraftAction(env,entry)??await drafts.undoGeneratedDraft(env,entry);
  if(draft)return draft;
  need(false,'Diese Aktion kann nicht rückgängig gemacht werden.',409);
}

export async function undoMiraInvoiceLine(env,id,synthetic){
  need(typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id),'Ungültige Mira-Aktion.');
  const entry=await env.DB.prepare('SELECT * FROM mira_action_log WHERE id=? AND synthetic=?').bind(id,Number(synthetic)).first();
  need(entry?.tool==='invoice.draft.addLine','Mira-Aktion nicht gefunden.',404);
  const order=await getOrder(env,entry.order_id);
  need(order.synthetic===synthetic&&!recordOperationIssue(order,'invoice'),'Auftrag ist in diesem Bereich nicht verfügbar.',404);
  if(entry.undone_at)return {ok:true,alreadyUndone:true,orderId:order.id};
  need(order.version===entry.resulting_version&&order.invoiceDraft&&hash(order.invoiceDraft)===entry.after_hash,
    'Der Auftrag wurde seit der Mira-Aktion geändert. Bitte den Entwurf manuell prüfen.',409);
  need(!order.invoice||order.invoice.provider==='qonto'&&order.invoice.status==='canceled','Die Rechnung ist bereits festgeschrieben.',409);
  const before=JSON.parse(entry.before_state),at=new Date().toISOString();
  const updated={...order,status:before.status,updatedAt:at,
    invoiceDraftHistory:[...(order.invoiceDraftHistory??[]),{...order.invoiceDraft,replacedAt:at}]};
  if(before.draft)updated.invoiceDraft=before.draft;
  else delete updated.invoiceDraft;
  const [changed]=await env.DB.batch([
    env.DB.prepare(`UPDATE orders SET data=?,status=?,version=version+1,updated_at=?,actor='owner',action='Mira-Zusatzposition rückgängig'
      WHERE id=? AND version=? AND synthetic=?
      AND NOT EXISTS(SELECT 1 FROM jobs WHERE order_id=? AND kind='invoice' AND state='pending')
      AND NOT EXISTS(SELECT 1 FROM invoice_claims WHERE order_id=? AND stage NOT IN ('finalized','canceled'))
      AND NOT EXISTS(SELECT 1 FROM order_invoice_operations WHERE order_id=? AND status='open')`)
      .bind(JSON.stringify(updated),updated.status,at,order.id,order.version,Number(synthetic),order.id,order.id,order.id),
    env.DB.prepare('UPDATE mira_action_log SET undone_at=? WHERE id=? AND undone_at IS NULL AND changes()=1').bind(at,id)
  ]);
  need(changed.meta.changes>0,'Der Auftrag oder die Rechnung wurde inzwischen geändert. Rückgängig nicht möglich.',409);
  return {ok:true,orderId:order.id};
}
