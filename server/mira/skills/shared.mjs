import {need} from '../../../src/domain.mjs';
import {getOrder} from '../../../src/worker.mjs';
import {recordOperationIssue} from '../../../src/record-compat.mjs';

export const string=(maxLength=180)=>({type:'string',minLength:1,maxLength});
export const id={...string(36),pattern:'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$'};
export const day={...string(10),pattern:'^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'};
export const integer=(minimum,maximum)=>({type:'integer',minimum,maximum});
export const choice=(...values)=>({type:'string',enum:values});
export function group(skillGroup){
  return (name,mode,properties,execute,required=Object.keys(properties))=>({
    name,skillGroup,mode,parameters:{type:'object',properties,required,additionalProperties:false},execute,
    previewSummary:result=>[result.summary??result.reply,...(result.details??[])].filter(Boolean).join('\n')
  });
}
export async function orderContext(env,orderId,synthetic){
  const order=await getOrder(env,orderId);
  need(order.synthetic===synthetic&&!order.trash?.deletedAt&&!recordOperationIssue(order,'write'),'Auftrag nicht verfügbar.',404);
  return order;
}
export async function agingOrders(env,synthetic,days,offers=false){
  const query=offers?"status='Angebot offen'":"status NOT IN ('Erledigt','Storniert','Abgelehnt','Abgelaufen')";
  return (await env.DB.prepare(`SELECT id,wg,status,updated_at, json_extract(data,'$.source.name') name,
    json_extract(data,'$.source.email') email FROM orders WHERE synthetic=? AND ${query}
    AND julianday(updated_at)<=julianday('now')-? AND json_extract(data,'$.trash.deletedAt') IS NULL
    AND COALESCE(json_extract(data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized')
    ORDER BY updated_at,id LIMIT 50`).bind(Number(synthetic),days).all()).results;
}
