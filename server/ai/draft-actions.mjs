import {need} from '../../src/domain.mjs';
import {MAIL_CATEGORIES} from '../mail-categories.mjs';
import {hash} from '../qonto.mjs';
import {miraObjectLog,priorMiraObject} from './object-audit.mjs';
import {saveTask} from '../mailbox-center.mjs';

export const taskTool='task.draft.save';
export const categoryTool='mail.category.correct';
export const mailTool='mail.reply.draft';
export const whatsappTool='whatsapp.reply.draft';
const idRx='[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const email=/^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/;
const taskFields=['title','body','due_date','due_time','remind','reminded_at','done','important','order_id','message_id','created_at','updated_at','task_type',
  'reminder_state','reminder_error','reminder_claim','reminder_attempt_at','whatsapp_message_id'];

export async function previewDraftAction(env,command,synthetic){
  const task=new RegExp('^Aufgabenentwurf(?: ('+idRx+'))?: (.{1,200})$','iu').exec(command);
  const mail=new RegExp('^E-Mail-Antwortentwurf ('+idRx+'): (.{1,1600})$','iu').exec(command);
  const cat=new RegExp('^Smart-Tab korrigieren ('+idRx+'): ([a-z]+)$','iu').exec(command);
  const whatsapp=new RegExp('^WhatsApp-Antwortentwurf ('+idRx+'): (.{1,1600})$','iu').exec(command);
  if(whatsapp){
    const row=await env.DB.prepare("SELECT id,conversation_key FROM whatsapp_messages WHERE id=? AND synthetic=? AND inbox_incoming=1 AND message_type!='reaction'")
      .bind(whatsapp[1].toLowerCase(),Number(synthetic)).first();
    need(row?.conversation_key,'WhatsApp-Nachricht nicht gefunden.',404);
    return {tool:whatsappTool,input:{messageId:row.id,conversationKey:row.conversation_key,body:whatsapp[2]},
      summary:'WhatsApp-Antwort als Entwurf speichern. Es wird nichts versendet.',details:[whatsapp[2]]};
  }
  if(task){
    const row=task[1]?await env.DB.prepare('SELECT * FROM mail_tasks WHERE id=? AND synthetic=?').bind(task[1],Number(synthetic)).first():null;
    need(!task[1]||row,'Aufgabe nicht gefunden.',404);
    return {tool:taskTool,input:{title:task[2],...(row?{id:row.id,expectedHash:hash({...row})}:{})},
      summary:'Aufgabenentwurf speichern. Es wird nichts versendet.',details:[task[2]]};
  }
  if(!mail&&!cat)return null;
  const message=await env.DB.prepare("SELECT id,account_id,subject,from_address,reply_to_json FROM mail_messages WHERE id=? AND synthetic=? AND direction='INBOUND' AND folder NOT IN ('Spam','Trash')")
    .bind((mail??cat)[1].toLowerCase(),Number(synthetic)).first();
  need(message,'Nachricht nicht gefunden.',404);
  need(!await env.DB.prepare('SELECT 1 FROM mailbox_automation_policy WHERE account_id=? AND private_mode=1').bind(message.account_id).first(),'Dieses Postfach ist als privat geschützt.',403);
  if(mail){
    const sources=JSON.parse(message.reply_to_json??'[]');
    const to=sources.length===1?sources[0].address:sources.length===0?message.from_address:'';
    need(email.test(to),'Für den Antwortentwurf fehlt eine eindeutige Adresse.',409);
    return {tool:mailTool,input:{messageId:message.id,body:mail[2],targetHash:hash({...message})},
      summary:'E-Mail-Antwort als Entwurf speichern. Es wird nichts versendet.',details:[to,message.subject,mail[2]]};
  }
  need(MAIL_CATEGORIES.some(c=>c.id===cat[2]),'Kategorie ist ungültig.');
  const current=await env.DB.prepare('SELECT * FROM mail_category_overrides WHERE message_id=?').bind(message.id).first();
  return {tool:categoryTool,input:{messageId:message.id,category:cat[2],expectedHash:hash(current?{...current}:null)},
    summary:'Lokale Smart-Tab-Kategorie ändern. Originalordner und Lesestatus bleiben unverändert.',details:[message.subject,cat[2]]};
}

export async function runDraftAction(env,tool,input,synthetic){
  const scope=Number(synthetic),at=new Date().toISOString();
  if(tool===taskTool){
    const id=input.id??input.requestId;
    if(await priorMiraObject(env,input.requestId,tool,id,scope,input))return {ok:true,actionId:input.requestId,reply:'Aufgabe bereits verarbeitet.'};
    const before=await env.DB.prepare('SELECT * FROM mail_tasks WHERE id=? AND synthetic=?').bind(id,scope).first();
    need(input.id?before&&hash({...before})===input.expectedHash:!before,'Aufgabenstand wurde geändert.',409);
    const audit={input,tool,id,before,at};
    await saveTask(env,{...(input.id?{id}:{createId:id}),title:input.title,...(Object.hasOwn(input,'due')?{due:input.due}:{})},scope,audit);
    return {ok:true,actionId:input.requestId,reply:'Aufgabe gespeichert.'};
  }
  if(tool===whatsappTool){
    const id=input.requestId;
    if(await priorMiraObject(env,id,tool,id,scope,input))return {ok:true,actionId:id,reply:'Entwurf bereits verarbeitet.'};
    const [changed]=await env.DB.batch([
      env.DB.prepare(`INSERT INTO whatsapp_reply_drafts(id,synthetic,conversation_key,body,updated_at)
        SELECT ?,?,conversation_key,?,? FROM whatsapp_messages
        WHERE id=? AND synthetic=? AND inbox_incoming=1 AND message_type!='reaction' AND conversation_key=?`)
        .bind(id,scope,input.body,at,input.messageId,scope,input.conversationKey),
      miraObjectLog(env,tool,id,scope,input,null,{updated_at:at},at)
    ]);
    need(changed.meta.changes>0,'WhatsApp-Nachricht wurde geändert.',409);
    return {ok:true,actionId:id,reply:'WhatsApp-Entwurf im Chat gespeichert. Nichts versendet.'};
  }
  const msg=await env.DB.prepare("SELECT id,account_id,subject,from_address,reply_to_json FROM mail_messages WHERE id=? AND synthetic=? AND direction='INBOUND' AND folder NOT IN ('Spam','Trash')")
    .bind(input.messageId,scope).first();
  need(msg,'Nachricht nicht gefunden.',404);
  need(!await env.DB.prepare('SELECT 1 FROM mailbox_automation_policy WHERE account_id=? AND private_mode=1').bind(msg.account_id).first(),'Dieses Postfach ist als privat geschützt.',403);
  const id=tool===mailTool?input.requestId:msg.id;
  if(await priorMiraObject(env,input.requestId,tool,id,scope,input))return {ok:true,actionId:input.requestId,reply:'Aktion bereits verarbeitet.'};
  if(tool===mailTool){
    need(hash({...msg})===input.targetHash,'Nachricht wurde seit der Vorschau geändert.',409);
    const items=JSON.parse(msg.reply_to_json??'[]'),to=items.length===1?items[0].address:items.length===0?msg.from_address:'';
    need(email.test(to),'Nicht eindeutige Antwortadresse.',409);
    const result=await env.DB.batch([
      env.DB.prepare(`INSERT INTO mail_drafts(id,synthetic,recipient,subject,body,reply_to,created_at,updated_at,account_id,mode)
        SELECT ?,?,?,?,?,id,?,?,account_id,'reply' FROM mail_messages WHERE id=? AND synthetic=? AND direction='INBOUND' AND folder NOT IN ('Spam','Trash')`)
        .bind(id,scope,to,/^Re:/i.test(msg.subject)?msg.subject:'Re: '+msg.subject,input.body,at,at,msg.id,scope),
      miraObjectLog(env,tool,id,scope,input,null,{updated_at:at},at)
    ]);
    need(result[0].meta.changes>0,'Nachricht wurde geändert.',409);
    return {ok:true,actionId:input.requestId,reply:'Antwort im E-Mail-Entwurfsordner gespeichert. Nichts versendet.'};
  }
  need(MAIL_CATEGORIES.some(c=>c.id===input.category),'Kategorie ist ungültig.');
  const before=await env.DB.prepare('SELECT * FROM mail_category_overrides WHERE message_id=? AND synthetic=?').bind(id,scope).first();
  need(hash(before?{...before}:null)===input.expectedHash,'Kategorie wurde seit der Vorschau geändert.',409);
  const [written]=await env.DB.batch([
    env.DB.prepare(`INSERT INTO mail_category_overrides(message_id,synthetic,category,updated_at)
      SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM mail_messages WHERE id=? AND synthetic=? AND direction='INBOUND')
      ON CONFLICT(message_id) DO UPDATE SET category=excluded.category,updated_at=excluded.updated_at WHERE mail_category_overrides.updated_at=?`)
      .bind(id,scope,input.category,at,id,scope,before?.updated_at??''),
    miraObjectLog(env,tool,id,scope,input,before,{updated_at:at},at)
  ]);
  need(written.meta.changes>0,'Kategorie wurde geändert.',409);
  return {ok:true,actionId:input.requestId,reply:'Smart-Tab-Kategorie korrigiert.'};
}

export async function undoDraftAction(env,entry){
  const {tool,target,synthetic}=entry,before=JSON.parse(entry.before_state),after=JSON.parse(entry.after_state);
  const at=new Date().toISOString();
  let undo;
  if(tool===taskTool){
    // Claims and delivered reminders are external effects, not draft edits.
    const extra="AND reminder_claim IS NULL AND reminded_at IS NULL AND COALESCE(reminder_state,'scheduled')='scheduled'";
    undo=before?env.DB.prepare(`UPDATE mail_tasks SET ${taskFields.map(f=>f+'=?').join(',')} WHERE id=? AND synthetic=? AND updated_at=? ${extra}`)
      .bind(...taskFields.map(field=>field==='updated_at'?at:before[field]),target,synthetic,after.updated_at):
      env.DB.prepare(`DELETE FROM mail_tasks WHERE id=? AND synthetic=? AND updated_at=? ${extra}`).bind(target,synthetic,after.updated_at);
  }else if(tool===mailTool){
    undo=env.DB.prepare(`DELETE FROM mail_drafts WHERE id=? AND synthetic=? AND updated_at=?
      AND NOT EXISTS(SELECT 1 FROM mail_draft_send_claims WHERE draft_id=?)`).bind(target,synthetic,after.updated_at,target);
  }else if(tool===whatsappTool){
    undo=env.DB.prepare(`DELETE FROM whatsapp_reply_drafts WHERE id=? AND synthetic=? AND updated_at=?
      AND NOT EXISTS(SELECT 1 FROM whatsapp_outgoing WHERE request_id=?)`).bind(target,synthetic,after.updated_at,target);
  }else if(tool===categoryTool){
    undo=before?env.DB.prepare('UPDATE mail_category_overrides SET category=?,updated_at=? WHERE message_id=? AND synthetic=? AND updated_at=?')
      .bind(before.category,at,target,synthetic,after.updated_at):
      env.DB.prepare('DELETE FROM mail_category_overrides WHERE message_id=? AND synthetic=? AND updated_at=?').bind(target,synthetic,after.updated_at);
  }else return null;
  const [changed]=await env.DB.batch([undo,env.DB.prepare('UPDATE mira_object_actions SET undone_at=? WHERE id=? AND undone_at IS NULL AND changes()>0').bind(at,entry.id)]);
  need(changed.meta.changes>0,'Entwurf wurde geändert oder eine Aktion bereits ausgelöst.',409);
  return {ok:true};
}

export async function undoGeneratedDraft(env,entry){
  if(!['supplier.draft.prepare','invoice.reminder.draft'].includes(entry.tool))return null;
  need(!entry.synthetic,'Ein externer Entwurf gehört nicht zum Testbereich.',409);
  const after=JSON.parse(entry.after_state),at=new Date().toISOString(),supplier=entry.tool==='supplier.draft.prepare';
  const remove=supplier?env.DB.prepare(`DELETE FROM qonto_supplier_drafts
    WHERE document_id=? AND prepared_at=? AND draft=?
    AND NOT EXISTS(SELECT 1 FROM qonto_supplier_intake q JOIN accounting_documents original ON original.id=q.document_id
      JOIN accounting_documents target ON target.sha256=original.sha256 WHERE target.id=?)`)
    .bind(entry.target,after.updated_at,after.draft,entry.target):
    env.DB.prepare(`DELETE FROM invoice_reminder_drafts WHERE invoice_id=? AND kind=? AND order_id=? AND prepared_at=?
      AND NOT EXISTS(SELECT 1 FROM jobs WHERE order_id=? AND kind=?)`)
      .bind(after.invoiceId,after.kind,after.orderId,after.updated_at,after.orderId,'invoice-'+after.kind);
  const out=await env.DB.batch([remove,
    env.DB.prepare('INSERT OR IGNORE INTO mira_dismissed_drafts SELECT ?,?,? WHERE changes()>0')
      .bind(entry.tool,supplier?after.semantic:entry.target,at),
    env.DB.prepare('UPDATE mira_object_actions SET undone_at=? WHERE id=? AND undone_at IS NULL AND changes()>0').bind(at,entry.id),
    ...(supplier?[env.DB.prepare("INSERT OR IGNORE INTO mira_dismissed_drafts SELECT 'supplier.document.dismissed',?,? WHERE changes()>0").bind(entry.target,at)]:[])
  ]);
  need(out[0].meta.changes>0,'Entwurf wurde geändert oder bereits an den Anbieter übergeben.',409);
  return {ok:true};
}
