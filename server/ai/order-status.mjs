import {need,transition,appointmentConfirmed} from '../../src/domain.mjs';
import {getOrder,saveOrder} from '../../src/worker.mjs';
import {recordOperationIssue} from '../../src/record-compat.mjs';
import {hash} from '../qonto.mjs';

export async function miraSetOrderStatus(env,input,synthetic){
  const before=await getOrder(env,input.orderId);
  need(before.synthetic===synthetic&&!recordOperationIssue(before,'write'),'Auftrag ist in diesem Bereich nicht verfügbar.',404);
  const old=await env.DB.prepare('SELECT * FROM mira_action_log WHERE id=?').bind(input.requestId).first();
  if(old){
    need(old.tool==='order.setStatus'&&old.order_id===before.id&&JSON.parse(old.before_state).fingerprint===hash(input),'Diese Mira-Aktion gehört zu einem anderen Auftrag.',409);
    return {ok:true,actionId:input.requestId,alreadyApplied:true};
  }
  need(input.version===before.version,'Der Auftragsstand wurde geändert.',409);
  const steps={'Termin verbindlich':'In Arbeit','In Arbeit':'Erledigt'};
  need(steps[before.status]===input.status&&before.acceptance&&appointmentConfirmed(before),'Mira darf nur den nächsten Arbeitsschritt eines bereits verbindlich bestätigten Auftrags setzen.',409);
  const at=new Date().toISOString(),next=transition(before,'setStatus',{status:input.status,reason:input.reason},at);
  const audit=env.DB.prepare(`INSERT INTO mira_action_log SELECT ?,'order.setStatus',?,?,?,?,?,?,NULL WHERE changes()=1`)
    .bind(input.requestId,before.id,Number(synthetic),before.version+1,JSON.stringify({
      status:before.status,completedAt:before.completedAt??null,paidManually:before.paidManually??null,fingerprint:hash(input)
    }),hash(next.status),at);
  await saveOrder(env,next,before.version,'Mira: Arbeitsschritt gesetzt','owner',[audit]);
  return {ok:true,actionId:input.requestId,status:next.status};
}

export async function undoMiraOrderStatus(env,entry,synthetic){
  const order=await getOrder(env,entry.order_id);
  need(order.synthetic===synthetic&&!recordOperationIssue(order,'write'),'Auftrag ist in diesem Bereich nicht verfügbar.',404);
  if(entry.undone_at)return {ok:true,alreadyUndone:true,orderId:order.id};
  need(order.version===entry.resulting_version&&hash(order.status)===entry.after_hash,'Der Auftrag wurde seit der Mira-Aktion geändert.',409);
  const before=JSON.parse(entry.before_state),at=new Date().toISOString(),
    next=transition(order,'setStatus',{status:before.status,reason:'Mira-Aktion rückgängig'},at);
  if(before.completedAt===null)delete next.completedAt;else next.completedAt=before.completedAt;
  if(before.paidManually===null)delete next.paidManually;else next.paidManually=before.paidManually;
  await saveOrder(env,next,order.version,'Mira: Arbeitsschritt rückgängig','owner',[
    env.DB.prepare('UPDATE mira_action_log SET undone_at=? WHERE id=? AND undone_at IS NULL AND changes()=1').bind(at,entry.id)
  ]);
  return {ok:true,orderId:order.id};
}
