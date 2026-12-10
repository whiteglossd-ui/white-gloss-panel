import {createHash} from 'node:crypto';
import {need} from '../../../src/domain.mjs';
import {authorityDeadline} from '../../ai/authority-intake.mjs';
import {extractPdfText} from '../../cloud.mjs';

export async function documentDeadlines(env,fileId,synthetic){
  const file=await env.DB.prepare('SELECT id,name,sha256,size,mime FROM cloud_files WHERE id=? AND synthetic=? AND deleted_at IS NULL').bind(fileId,Number(synthetic)).first();
  need(file,'Cloud-Datei nicht verfügbar.',404);
  const indexed=await env.DB.prepare('SELECT body FROM cloud_search WHERE doc_key=? AND synthetic=?').bind('cloud:'+fileId,Number(synthetic)).first();
  let body=String(indexed?.body??'').slice(0,32000);
  if(!body&&file.mime==='application/pdf'&&file.size<=8*1024*1024){
    const original=await env.BUCKET.get(file.id);
    need(original?.body&&createHash('sha256').update(original.body).digest('hex')===file.sha256,'Cloud-Original prüfen.',409);
    body=(await extractPdfText(original.body)??'').slice(0,32000);
  }
  const due=new Set(),official=authorityDeadline(body);
  if(official)due.add(official);
  for(const match of body.matchAll(/(?:Kündigungsfrist|Vertragsende|Verlängerungsfrist|Rückmeldefrist|Einreichungsfrist|Fristende)\s*(?::|am|bis(?: zum)?)?\s*(?:(20\d\d-\d\d-\d\d)|(\d{1,2})\.(\d{1,2})\.(20\d\d))\b/giu)){
    const day=match[1]??match[4]+'-'+match[3].padStart(2,'0')+'-'+match[2].padStart(2,'0');
    if(Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day)due.add(day);
  }
  need(due.size,'Keine ausdrückliche datierte Frist gefunden.',409);
  return {file,days:[...due].sort()};
}

export async function saveDeadlineTasks(env,input,synthetic){
  const {file,days}=await documentDeadlines(env,input.fileId,synthetic);
  need(file.sha256===input.sha256&&days.join(',')===input.days,'Dokument oder Fristen haben sich geändert.',409);
  const now=new Date().toISOString();
  await env.DB.batch(days.map(day=>{
    const hex=createHash('sha256').update(JSON.stringify([synthetic,file.id,file.sha256,day])).digest('hex');
    const id=[hex.slice(0,8),hex.slice(8,12),'4'+hex.slice(13,16),'8'+hex.slice(17,20),hex.slice(20,32)].join('-');
    return env.DB.prepare("INSERT OR IGNORE INTO mail_tasks(id,synthetic,title,body,due_date,created_at,updated_at,task_type) VALUES(?,?,?,?,?,?,?,'task')")
      .bind(id,Number(synthetic),'Frist · '+file.name,'Cloud-Dokument: '+file.name,day,now,now);
  }));
  return {ok:true,reply:'Fristen im Tagesplan: '+days.join(', ')};
}
