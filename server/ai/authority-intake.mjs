import {createHash} from 'node:crypto';
import {need} from '../../src/domain.mjs';

export function authorityDeadline(text){
  if(typeof text!=='string'||!/(?:finanzamt|hauptzollamt|landratsamt|bundesamt|behördenpost|steuerbescheid|verwaltungsbescheid|bußgeldbescheid)/iu.test(text))return null;
  const dates=new Set();
  for(const match of text.matchAll(/\b(?:bis spätestens|zahlbar bis|frist(?:ablauf)?\s*:)\s*(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/giu)){
    const value=match[3]+'-'+match[2].padStart(2,'0')+'-'+match[1].padStart(2,'0'),day=new Date(value+'T00:00:00Z');
    if(Number.isFinite(+day)&&day.toISOString().slice(0,10)===value)dates.add(value);
  }
  return dates.size===1?[...dates][0]:null;
}
function taskId(hash){
  const h=createHash('sha256').update('mira-authority:'+hash).digest('hex');
  return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32);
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
