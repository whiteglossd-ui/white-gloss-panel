import {configuration} from '../src/worker.mjs';
import {need} from '../src/domain.mjs';
import {authResponse,digest} from './auth.mjs';
import {inputFor} from './password-auth.mjs';

const statuses=['Angenommen','Termin verbindlich','In Arbeit','Erledigt','Bezahlt','Storniert'];
export function workflowMailSchema(env){
  env.DB.sql.exec(`CREATE TABLE IF NOT EXISTS workflow_mail_rules(status TEXT PRIMARY KEY,recipient TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS workflow_mail(id INTEGER PRIMARY KEY,order_id TEXT NOT NULL,version INTEGER NOT NULL,wg TEXT NOT NULL,
      status TEXT NOT NULL,recipient TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'queued',attempts INTEGER NOT NULL DEFAULT 0,
      next_try INTEGER NOT NULL DEFAULT 0,first_try INTEGER,sender TEXT,provider_id TEXT,detail TEXT,UNIQUE(order_id,version));
    CREATE INDEX IF NOT EXISTS workflow_mail_pending ON workflow_mail(state,next_try);
    CREATE TRIGGER IF NOT EXISTS workflow_mail_enqueue AFTER UPDATE OF status ON orders
    WHEN NEW.status<>OLD.status AND NEW.synthetic=0 AND json_extract(NEW.data,'$.trash.deletedAt') IS NULL
    BEGIN INSERT INTO workflow_mail(order_id,version,wg,status,recipient)
      SELECT NEW.id,NEW.version,NEW.wg,NEW.status,recipient FROM workflow_mail_rules WHERE status=NEW.status; END;`);
}
export async function workflowMailSettings(env,request,email){
  need(digest(email)===env.OWNER_EMAIL_SHA256,'Nur für den Betreiber.',403);
  const db=env.DB.sql;
  if(request.method==='GET'){
    const selected=db.prepare('SELECT status FROM workflow_mail_rules WHERE recipient=?').all(email).map(x=>x.status);
    const recent=db.prepare('SELECT wg,status,state,detail FROM workflow_mail WHERE recipient=? ORDER BY id DESC LIMIT 10').all(email);
    return authResponse({statuses,selected,email,recent});
  }
  need(request.method==='POST','Methode nicht erlaubt.',405);
  const {selected}=await inputFor(env,request);need(Array.isArray(selected)&&selected.length<=statuses.length&&selected.every(s=>statuses.includes(s)),'Ungültiger Status.');
  const config=await configuration(env,['resendKey']);
  need(!selected.length||config.resendKey&&config.sender&&config.emailVerified&&config.sendApproved,'E-Mail-Versand zuerst unter Allgemein prüfen und freigeben.',409);
  db.exec('BEGIN IMMEDIATE');
  try{
    db.prepare('DELETE FROM workflow_mail_rules').run();
    const insert=db.prepare('INSERT INTO workflow_mail_rules VALUES(?,?)');for(const status of new Set(selected))insert.run(status,email);
    db.prepare("UPDATE workflow_mail SET state='cancelled' WHERE state='queued' AND NOT EXISTS(SELECT 1 FROM workflow_mail_rules r WHERE r.status=workflow_mail.status AND r.recipient=workflow_mail.recipient)").run();
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  return authResponse({ok:true});
}
export async function deliverWorkflowMail(env,now=Date.now()){
  const db=env.DB.sql,rows=db.prepare("SELECT * FROM workflow_mail WHERE state='queued' AND next_try<=? ORDER BY id LIMIT 12").all(now);
  if(!rows.length)return;
  const config=await configuration(env,['resendKey']);if(!config.emailVerified||!config.sendApproved||!config.sender||!config.resendKey)return;
  for(const row of rows){
    if(digest(row.recipient)!==env.OWNER_EMAIL_SHA256)continue;
    if(row.first_try&&now-row.first_try>=23*3600000){
      db.prepare("UPDATE workflow_mail SET state='failed',detail='Versand unbestätigt; Wiederholungsfrist abgelaufen.' WHERE id=? AND state='queued' AND next_try<=?").run(row.id,now);continue;
    }
    const job=db.prepare(`UPDATE workflow_mail SET attempts=attempts+1,next_try=?,first_try=COALESCE(first_try,?),sender=COALESCE(sender,?)
      WHERE id=? AND state='queued' AND next_try<=? AND EXISTS(SELECT 1 FROM workflow_mail_rules WHERE status=workflow_mail.status AND recipient=workflow_mail.recipient)
      RETURNING sender,attempts`).get(now+60000,now,config.sender,row.id,now);
    if(!job)continue;
    let state='queued',detail='Versand unbestätigt. Erneuter Versuch geplant.',providerId=null;
    try{
      const payload={from:job.sender,to:[row.recipient],subject:row.wg+' · '+row.status,text:row.wg+' hat den Status „'+row.status+'“ erreicht.\n'+env.PANEL_ORIGIN+'/#auftrag='+encodeURIComponent(row.order_id)};
      const r=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+config.resendKey,'Content-Type':'application/json','Idempotency-Key':'wg-workflow-'+digest(row.order_id+':'+row.version)},body:JSON.stringify(payload)});
      const receipt=await r.json().catch(()=>null);
      if(r.ok&&typeof receipt?.id==='string'&&receipt.id){state='accepted';providerId=receipt.id;detail='Vom Versanddienst angenommen.';}
      else if(!r.ok&&r.status<500&&![408,409,429].includes(r.status)){state='failed';detail='Versanddienst meldet HTTP '+r.status+'.';}
    }catch{/* Retry the identical message within the provider idempotency window. */}
    db.prepare("UPDATE workflow_mail SET state=?,detail=?,provider_id=?,next_try=? WHERE id=? AND state='queued' AND attempts=?").run(state,detail,providerId,now+Math.min(3600000,60000*2**Math.min(job.attempts-1,6)),row.id,job.attempts);
  }
}
