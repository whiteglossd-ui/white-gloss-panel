// Operator-only, stored-state overview. Reading this endpoint never contacts a provider or sends mail.
import {getOrder} from '../src/worker.mjs';
import {deliveryStates,reminderPlan} from './qonto-billing.mjs';
import {recordOperationIssue} from '../src/record-compat.mjs';

export async function overviewWork(env,now=new Date()){
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  const rows=(await env.DB.prepare("SELECT id FROM orders WHERE synthetic=0 AND json_extract(data,'$.trash.deletedAt') IS NULL AND json_extract(data,'$.invoice.provider')='qonto' AND json_extract(data,'$.invoice.status')='unpaid' AND json_extract(data,'$.invoice.dueDate')<=? ORDER BY json_extract(data,'$.invoice.dueDate'),id LIMIT 101").bind(today).all()).results;
  const dunning=[];
  for(const row of rows.slice(0,100)){
    const order=await getOrder(env,row.id);
    if(recordOperationIssue(order,'send'))continue;
    const plan=reminderPlan(order,await deliveryStates(env,order.id),today);
    if(plan.due)dunning.push({orderId:order.id,wg:order.wg,name:order.source?.name??'',label:plan.due.label,on:plan.next.on});
  }
  const withdrawals=(await env.DB.prepare("SELECT w.id,w.order_id orderId,w.wg,w.customer_name name,w.received_at receivedAt FROM portal_withdrawals w JOIN orders o ON o.id=w.order_id WHERE o.synthetic=0 AND json_extract(o.data,'$.trash.deletedAt') IS NULL ORDER BY w.received_at DESC LIMIT 100").all()).results;
  return {dunning,withdrawals,dunningTruncated:rows.length>100};
}
