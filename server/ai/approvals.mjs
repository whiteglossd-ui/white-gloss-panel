import {randomUUID} from 'node:crypto';
import {need} from '../../src/domain.mjs';
import {runMiraTool} from './tool-registry.mjs';

export async function miraApprovalSchema(env){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS mira_approvals(
    id TEXT PRIMARY KEY, session_hash TEXT NOT NULL, synthetic INTEGER NOT NULL CHECK(synthetic IN (0,1)),
    tool TEXT NOT NULL, input TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','running','done','review')),
    expires_at INTEGER NOT NULL, result TEXT)`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS mira_approval_expiry ON mira_approvals(expires_at)').run();
}

// Only server-assembled, typed proposals reach this queue. The confirmation
// endpoint accepts an opaque ID plus affirmative intent, not action arguments.
export async function stageMiraApproval(env,session,synthetic,tool,input){
  need(/^[a-f0-9]{64}$/.test(session??''),'Mira-Sitzung fehlt.',403);
  const id=randomUUID(),expiresAt=Date.now()+5*60000;
  await env.DB.prepare("DELETE FROM mira_approvals WHERE expires_at<? AND state IN ('pending','done')")
    .bind(Date.now()-86400000).run();
  await env.DB.prepare("INSERT INTO mira_approvals VALUES(?,?,?,?,?,'pending',?,NULL)")
    .bind(id,session,Number(synthetic),tool,JSON.stringify({...input,requestId:id}),expiresAt).run();
  return {id,expiresAt};
}

export async function confirmMiraApproval(env,session,synthetic,id){
  need(typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id),'Ungültige Mira-Freigabe.');
  const row=await env.DB.prepare('SELECT * FROM mira_approvals WHERE id=? AND session_hash=? AND synthetic=?').bind(id,session,Number(synthetic)).first();
  need(row,'Mira-Freigabe nicht gefunden.',404);
  if(row.state==='done')return JSON.parse(row.result);
  need(row.state==='pending'&&row.expires_at>Date.now(),'Mira-Freigabe ist abgelaufen, läuft bereits oder muss manuell abgeglichen werden.',409);
  const claimed=await env.DB.prepare("UPDATE mira_approvals SET state='running' WHERE id=? AND state='pending' AND expires_at>?")
    .bind(id,Date.now()).run();
  need(claimed.meta.changes>0,'Mira-Freigabe wurde bereits verarbeitet.',409);
  try{
    const result=await runMiraTool(env,row.tool,JSON.parse(row.input),{role:'owner',synthetic,approval:true});
    await env.DB.prepare("UPDATE mira_approvals SET state='done',result=? WHERE id=? AND state='running'").bind(JSON.stringify(result),id).run();
    return result;
  }catch(error){
    // After an ambiguous provider result, no automatic repeat or fresh request ID.
    await env.DB.prepare("UPDATE mira_approvals SET state='review' WHERE id=? AND state='running'").bind(id).run();
    throw error;
  }
}

export async function cancelMiraApproval(env,session,synthetic,id){
  await env.DB.prepare("DELETE FROM mira_approvals WHERE id=? AND session_hash=? AND synthetic=? AND state='pending'")
    .bind(id,session,Number(synthetic)).run();
}
