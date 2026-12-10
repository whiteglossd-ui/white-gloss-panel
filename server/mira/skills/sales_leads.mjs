import {group,string,day,integer} from './shared.mjs';
import {berlinISO,need} from '../../../src/domain.mjs';
import {packages,extras,catalogPrice,catalogQuote} from '../../../src/catalog.mjs';
import {readServicePrices} from '../../../src/worker.mjs';
const skill=group('sales_leads');
export const sales=[
  skill('search_customers_and_orders','read',{query:string(120)},async(env,{query},scope)=>{
    const {findCustomers}=await import('../../ki-assistent.mjs');
    return {customers:await findCustomers(env,query,scope)};
  }),
  skill('get_service_catalog','read',{},async env=>{
    const {prices}=await readServicePrices(env);
    return {items:[...packages,...extras].map(item=>({id:item.id,name:item.name,amountCents:catalogPrice(item,prices)}))};
  }),
  skill('create_lead_draft','write',{name:string()},async(_env,{name})=>({tool:'order.record.create',input:{value:name},summary:'Anfrage anlegen',details:[name]})),
  skill('calculate_quote_draft','read',{packageId:string(),classId:string()},async(env,input)=>{
    const {prices}=await readServicePrices(env);
    return catalogQuote({...input,delivery:'Kunde bringt',extraIds:[]},prices);
  }),
  skill('suggest_free_slots','read',{day,duration:integer(15,480)},async(env,input,synthetic)=>{
    const start=berlinISO(input.day+'T08:00'),end=berlinISO(input.day+'T18:00');
    need(new Date(start).toISOString().slice(0,10)===input.day,'Kalendertag ungültig.');
    const busy=(await env.DB.prepare('SELECT start,end FROM appointments a JOIN orders o ON o.id=a.order_id WHERE o.synthetic=? AND a.start<? AND a.end>?')
      .bind(Number(synthetic),end,start).all()).results;
    const entries=(await env.DB.prepare('SELECT start,end FROM day_planner_entries WHERE synthetic=? AND day<=? AND COALESCE(end_day,day)>=? AND kind=?')
      .bind(Number(synthetic),input.day,input.day,'event').all()).results;
    for(const entry of entries)busy.push({start:entry.start?berlinISO(input.day+'T'+entry.start):start,end:entry.end?berlinISO(input.day+'T'+entry.end):end});
    if(!synthetic)busy.push(...(await env.DB.prepare('SELECT e.start,e.end,e.all_day FROM calendar_cached_events e JOIN calendar_sources s ON s.id=e.source_id WHERE s.enabled=1 AND substr(e.start,1,10)<=? AND substr(e.end,1,10)>=?')
      .bind(input.day,input.day).all()).results.map(e=>e.all_day?{start:berlinISO(e.start+'T00:00'),end:berlinISO(e.end+'T00:00')}:e));
    const slots=[];
    for(let time=Math.max(Date.parse(start),Math.ceil(Date.now()/1800000)*1800000);time+input.duration*60000<=Date.parse(end);time+=1800000){
      const until=time+input.duration*60000;
      if(!busy.some(item=>Date.parse(item.start)<until&&Date.parse(item.end)>time))slots.push(new Date(time).toISOString());
    }
    return {day:input.day,duration:input.duration,slots};
  })
];
