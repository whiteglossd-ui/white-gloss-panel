import {need,PROTOCOL_CHECKS} from '../../src/domain.mjs';
import {getOrder,saveOrder} from '../../src/worker.mjs';
import {recordOperationIssue} from '../../src/record-compat.mjs';
import {hash} from '../qonto.mjs';

function check(order,kind,synthetic){
  const final=order[kind],pending=order.pending?.[kind]?.content;
  need(order.synthetic===synthetic&&!recordOperationIssue(order,kind),'Auftrag in diesem Bereich nicht verfügbar.',404);
  need(!final?.customerSignature&&!final?.operatorSignature&&!pending?.customerSignature&&!pending?.operatorSignature,
    'Das unterschriebene Protokoll bleibt unverändert.',409);
}
export async function miraWorkshopUpdate(env,input,synthetic){
  const order=await getOrder(env,input.orderId),kind=input.kind;
  check(order,kind,synthetic);
  const old=await env.DB.prepare('SELECT * FROM mira_action_log WHERE id=?').bind(input.requestId).first();
  if(old){
    need(old.tool==='workshop.protocol.update'&&old.order_id===order.id&&JSON.parse(old.before_state).fingerprint===hash(input),
      'Diese Mira-Aktion gehört zu einem anderen Auftragsstand.',409);
    return {ok:true,actionId:input.requestId,alreadyApplied:true};
  }
  need(order.version===input.version,'Der Auftrag ist nicht mehr auf dem geprüften Stand.',409);
  need(input.note!==undefined||input.check!==undefined,'Notiz oder Checklistenpunkt erforderlich.');
  need(!input.check||PROTOCOL_CHECKS.includes(input.check)&&typeof input.checked==='boolean','Checklistenpunkt ungültig.');
  const at=new Date().toISOString(),before=order.workshop?.[kind]??null;
  const notes=[before?.notes,input.note].filter(Boolean).join('\n');
  need(notes.length<=4000,'Protokollnotizen sind zu lang.');
  const draft={...before,notes,savedAt:at};
  if(input.check)draft.checklist={...draft.checklist,[input.check]:input.checked};
  const next={...order,workshop:{...order.workshop,[kind]:draft}};
  await saveOrder(env,next,order.version,'Mira: Werkstattentwurf ergänzt','owner',[
    env.DB.prepare(`INSERT INTO mira_action_log SELECT ?,'workshop.protocol.update',?,?,?,?,?,?,NULL WHERE changes()=1`)
      .bind(input.requestId,order.id,Number(synthetic),order.version+1,JSON.stringify({kind,before,fingerprint:hash(input)}),hash(draft),at)
  ]);
  return {ok:true,actionId:input.requestId};
}

export async function undoMiraWorkshopUpdate(env,entry,synthetic){
  const order=await getOrder(env,entry.order_id),{kind,before}=JSON.parse(entry.before_state);
  check(order,kind,synthetic);
  if(entry.undone_at)return {ok:true,alreadyUndone:true};
  need(order.version===entry.resulting_version&&hash(order.workshop?.[kind]??null)===entry.after_hash,'Werkstattentwurf wurde seit der Mira-Aktion verändert.',409);
  const next={...order,workshop:{...order.workshop}};
  if(before===null)delete next.workshop[kind];else next.workshop[kind]=before;
  await saveOrder(env,next,order.version,'Mira: Werkstattentwurf wiederhergestellt','owner',[
    env.DB.prepare('UPDATE mira_action_log SET undone_at=? WHERE id=? AND undone_at IS NULL AND changes()=1').bind(new Date().toISOString(),entry.id)
  ]);
  return {ok:true};
}
