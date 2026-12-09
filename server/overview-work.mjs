// Operator-only, stored-state overview. Reading this endpoint never contacts a provider or sends mail.
import {getOrder} from '../src/worker.mjs';
import {deliveryStates,reminderPlan} from './qonto-billing.mjs';
import {recordOperationIssue} from '../src/record-compat.mjs';
import {need} from '../src/domain.mjs';
import {mailDeliveryProblems} from './mail-delivery-sync.mjs';
import {advisorQuestions} from './advisor-finance.mjs';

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
  const withdrawals=(await env.DB.prepare("SELECT w.id,w.order_id orderId,w.wg,w.customer_name name,w.received_at receivedAt FROM portal_withdrawals w JOIN orders o ON o.id=w.order_id LEFT JOIN portal_withdrawal_reviews r ON r.withdrawal_id=w.id WHERE r.withdrawal_id IS NULL AND o.synthetic=0 AND json_extract(o.data,'$.trash.deletedAt') IS NULL ORDER BY w.received_at DESC LIMIT 100").all()).results;
  const mail=await mailDeliveryProblems(env);
  return {dunning,withdrawals,dunningTruncated:rows.length>100,mailProblems:mail.problems,mailCheck:mail.check,advisorQuestions:(await advisorQuestions(env)).filter(row=>!row.reviewed_at)};
}

export async function reviewWithdrawal(env,request){
  need(request.headers.get('origin')===new URL(request.url).origin,'Ungültiger Ursprung.',403);
  need(request.headers.get('content-type')?.startsWith('application/json'),'JSON-Eingabe erforderlich.',415);
  const raw=await request.text();need(raw.length<1000,'Anfrage zu groß.',413);
  let input;try{input=JSON.parse(raw);}catch{input=null;}
  need(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(input?.id??''),'Widerruf nicht gefunden.',404);
  const row=await env.DB.prepare('SELECT id FROM portal_withdrawals WHERE id=?').bind(input.id).first();need(row,'Widerruf nicht gefunden.',404);
  await env.DB.prepare("INSERT OR IGNORE INTO portal_withdrawal_reviews(withdrawal_id,reviewed_at,actor) VALUES(?,?,'owner')").bind(input.id,new Date().toISOString()).run();
  return new Response(JSON.stringify({ok:true}),{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
}
